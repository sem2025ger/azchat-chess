'use strict';

// Owner, 27.12.2026: the clocks start with the first move.
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://fake-test.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'fake-anon-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { io: ioClient } = require('socket.io-client');
const { Chess } = require('chess.js');
const { server, activeRooms, setTokenVerifier, setMatchPersistenceAdapter, cleanupRoom, checkRoomTimeouts, io } = require('./index');
const { createDurableGames, snapshot } = require('./durableGames');

const once = (socket, name) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${name}`)), 4000);
  socket.once(name, data => { clearTimeout(timer); resolve(data); });
});

test('live game: the first move is free, without one in 30 seconds the game is cancelled, off keeps the old start', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => { delete process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED; io.close(); server.close(); });
  setTokenVerifier(async token => ({ id: token, email: `${token}@test.local` }));
  setMatchPersistenceAdapter({ async persistCompletedMatch(record) { saved.push(record); return { id: record.id }; } });
  const saved = [];
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const start = async () => {
    const pair = [];
    for (let i = 0; i < 2; i++) {
      const socket = ioClient(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], auth: { accessToken: randomUUID() }, reconnection: false });
      await once(socket, 'connect'); pair.push(socket);
    }
    const found = pair.map(socket => once(socket, 'match_found')), started = once(pair[0], 'game_start');
    for (const socket of pair) socket.emit('join_queue', { timeControl: '1+0' });
    const seats = await Promise.all(found);
    return { roomId: seats[0].roomId, clock: await started, white: pair[seats.findIndex(seat => seat.color === 'w')], pair,
      close() { cleanupRoom(seats[0].roomId, activeRooms.get(seats[0].roomId)); for (const socket of pair) socket.close(); } };
  };

  process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED = 'true';
  const quick = await start();
  assert.deepEqual([quick.clock.whiteTimeMs, quick.clock.blackTimeMs, quick.clock.clockDelayMs], [60000, 60000, 30000]);
  t.mock.timers.setTime(Date.now() + 20000);
  let update = once(quick.white, 'update_board');
  quick.white.emit('make_move', { roomId: quick.roomId, move: 'e4' });
  let board = await update;
  assert.equal(board.whiteTimeMs, 60000, 'Twenty seconds before the first move cost nothing');
  assert.equal('clockDelayMs' in board, false, 'Black runs at once');
  t.mock.timers.setTime(Date.now() + 5000);
  update = once(quick.white, 'update_board');
  quick.pair.find(socket => socket !== quick.white).emit('make_move', { roomId: quick.roomId, move: 'e5' });
  assert.equal((await update).blackTimeMs, 55000);
  quick.close();

  // Nobody moved: as on Chess.com and Lichess the game is cancelled, nobody loses and nothing is stored.
  const stored = saved.length;
  const idle = await start();
  t.mock.timers.setTime(Date.now() + 29000);
  checkRoomTimeouts();
  assert.equal(activeRooms.get(idle.roomId).status, 'active');
  t.mock.timers.setTime(Date.now() + 1500);
  const over = idle.pair.map(socket => once(socket, 'game_over'));
  checkRoomTimeouts();
  for (const { reason, result, winnerColor, endedBy, whiteTimeMs } of await Promise.all(over)) {
    assert.deepEqual({ reason, result, winnerColor, endedBy, whiteTimeMs }, { reason: 'aborted', result: null, winnerColor: null, endedBy: null, whiteTimeMs: 60000 });
  }
  assert.equal(saved.length, stored);
  idle.close();

  delete process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED;
  const old = await start();
  assert.equal('clockDelayMs' in old.clock, false);
  t.mock.timers.setTime(Date.now() + 5000);
  update = once(old.white, 'update_board');
  old.white.emit('make_move', { roomId: old.roomId, move: 'e4' });
  assert.equal((await update).whiteTimeMs, 55000);
  old.close();
});

function storedGame(isPrivate) {
  let at = Date.now();
  const roomId = randomUUID(), ownerId = randomUUID(), users = { w: randomUUID(), b: randomUUID() };
  const socket = { id: 'white', events: [], data: { userId: users.w, limiter: { allow: () => true } }, connected: true,
    emit(name, data) { this.events.push({ name, data }); }, join() {}, leave() {} };
  const empty = () => ({ disconnectedAt: null, deadline: null });
  const room = { roomId, game: new Chess(), durable: true, status: 'active', userIds: users, players: { w: 'white', b: 'black' },
    socketIds: new Set(['white']), initialFen: new Chess().fen(), startedAt: new Date(at).toISOString(), timeControl: '1+0',
    initialTime: 60, increment: 0, whiteTimeMs: 60000, blackTimeMs: 60000, lastMoveTimestamp: at + 30000, drawOfferBy: null, isPrivate,
    disconnects: { w: empty(), b: empty() } };
  room.durableRow = { room_id: roomId, match_id: randomUUID(), owner_id: ownerId, revision: 0, fence: 1,
    lease_until: new Date(at + 1e6).toISOString(), state: snapshot(room), result_saved: false };
  const writes = [], results = [];
  const store = { ownerId, scan: async () => [], read: async () => room.durableRow, renew: async row => row,
    write: async (operation, row, state) => { writes.push(operation); if (operation === 'complete') results.push(state);
      return { ...row, state: state.status ? state : row.state, revision: row.revision + 1, result_saved: operation === 'complete' }; },
    discard: async row => { writes.push('discard'); return { ...row, result_saved: true, state: { userIds: row.state.userIds, status: 'ended', outcome: row.state.outcome } }; } };
  const rooms = new Map([[roomId, room]]);
  const manager = createDurableGames({ enabled: true, rooms, socketToRoom: new Map([['white', roomId]]), now: () => at, log() {}, store,
    io: { sockets: { sockets: new Map([['white', socket]]) }, to: () => ({ emit: (name, data) => socket.emit(name, data) }) },
    getMatchPersistence: () => ({}), naturalGameOver: () => null });
  return { room, rooms, roomId, socket, manager, writes, wait(ms) { at += ms; }, now: () => at,
    last: name => socket.events.findLast(event => event.name === name)?.data };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test('stored game: the same rule survives a reconnect, a missing first move and a restart', async t => {
  process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED = 'true';
  t.after(() => { delete process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED; });
  const played = storedGame();
  played.wait(10000);
  await played.manager.reconnect(played.socket, played.roomId);
  const seen = played.last('reconnect_success');
  assert.deepEqual([seen.whiteTimeMs, seen.whiteTime, seen.clockDelayMs], [60000, 60, 20000]);
  await played.manager.action(played.socket, 'make_move', { roomId: played.roomId, move: 'e4' });
  assert.equal(played.room.whiteTimeMs, 60000);
  assert.equal(played.room.lastMoveTimestamp, played.now(), 'Black runs from the first move');
  played.wait(61000); await played.manager.tick(); await settle();
  assert.deepEqual(played.room.outcome, { reason: 'timeout', result: '1-0', winnerColor: 'w', endedBy: 'b' }, 'After a move the usual rules apply');

  const idle = storedGame();
  await idle.manager.disconnect(idle.roomId, 'w', 'white'); // White left before moving
  idle.wait(29000); await idle.manager.tick();
  assert.equal(idle.room.status, 'active');
  idle.wait(1000); await idle.manager.tick(); await settle();
  const cancelled = { reason: 'aborted', result: null, winnerColor: null, endedBy: null };
  assert.deepEqual(idle.room.outcome, cancelled);
  assert.equal(idle.last('game_over').result, null);
  assert.deepEqual(idle.writes, ['commit', 'commit', 'discard'], 'No result is stored');
  assert.equal(idle.manager.ready(), true);
  // A later visit reads the closed row: the start position and the same answer.
  idle.rooms.clear(); idle.socket.events.length = 0; idle.socket.data.limiter = { allow: () => true };
  await idle.manager.reconnect({ ...idle.socket, id: 'again' }, idle.roomId);
  const back = idle.last('reconnect_success');
  assert.deepEqual([back.status, back.fen, back.history, back.outcome], ['ended', new Chess().fen(), [], cancelled]);
});

test('a tournament board without moves still gets a result', async t => {
  process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED = 'true';
  t.after(() => { delete process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED; });
  const board = storedGame('tournament');
  board.wait(31000); await board.manager.tick();
  assert.equal(board.room.status, 'active');
  board.wait(60000); await board.manager.tick(); await settle();
  assert.deepEqual(board.room.outcome, { reason: 'timeout', result: '0-1', winnerColor: 'b', endedBy: 'w' });
  assert.ok(!board.writes.includes('discard'));
});
