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

test('live game: the first move is free, an idle White runs after 30 seconds, off keeps the old start', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => { delete process.env.CLOCK_AFTER_FIRST_MOVE_ENABLED; io.close(); server.close(); });
  setTokenVerifier(async token => ({ id: token, email: `${token}@test.local` }));
  setMatchPersistenceAdapter({ async persistCompletedMatch(record) { return { id: record.id }; } });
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

  const idle = await start();
  t.mock.timers.setTime(Date.now() + 89000);
  checkRoomTimeouts();
  assert.equal(activeRooms.get(idle.roomId).status, 'active');
  t.mock.timers.setTime(Date.now() + 1500);
  const over = once(idle.white, 'game_over');
  checkRoomTimeouts();
  assert.deepEqual((({ reason, result }) => ({ reason, result }))(await over), { reason: 'timeout', result: '0-1' });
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

test('stored game: the same rule survives a reconnect and the timeout check', async () => {
  let at = Date.now();
  const roomId = randomUUID(), ownerId = randomUUID(), users = { w: randomUUID(), b: randomUUID() };
  const socket = { id: 'white', events: [], data: { userId: users.w, limiter: { allow: () => true } }, connected: true,
    emit(name, data) { this.events.push({ name, data }); }, join() {}, leave() {} };
  const empty = () => ({ disconnectedAt: null, deadline: null });
  const room = { roomId, game: new Chess(), durable: true, status: 'active', userIds: users, players: { w: 'white', b: 'black' },
    socketIds: new Set(['white']), initialFen: new Chess().fen(), startedAt: new Date(at).toISOString(), timeControl: '1+0',
    initialTime: 60, increment: 0, whiteTimeMs: 60000, blackTimeMs: 60000, lastMoveTimestamp: at + 30000, drawOfferBy: null,
    disconnects: { w: empty(), b: empty() } };
  room.durableRow = { room_id: roomId, match_id: randomUUID(), owner_id: ownerId, revision: 0, fence: 1,
    lease_until: new Date(at + 1e6).toISOString(), state: snapshot(room), result_saved: false };
  const manager = createDurableGames({ enabled: true, rooms: new Map([[roomId, room]]), socketToRoom: new Map([['white', roomId]]), now: () => at, log() {},
    store: { ownerId, scan: async () => [], read: async () => room.durableRow, write: async (_, row, state) => ({ ...row, state: state.status ? state : row.state, revision: row.revision + 1 }) },
    io: { sockets: { sockets: new Map([['white', socket]]) }, to: () => ({ emit: (name, data) => socket.emit(name, data) }) },
    getMatchPersistence: () => ({}), naturalGameOver: () => null });
  at += 10000;
  await manager.reconnect(socket, roomId);
  const seen = socket.events.find(event => event.name === 'reconnect_success').data;
  assert.deepEqual([seen.whiteTimeMs, seen.whiteTime, seen.clockDelayMs], [60000, 60, 20000]);
  await manager.action(socket, 'make_move', { roomId, move: 'e4' });
  assert.equal(room.whiteTimeMs, 60000);
  assert.equal(room.lastMoveTimestamp, at, 'Black runs from the first move');
});
