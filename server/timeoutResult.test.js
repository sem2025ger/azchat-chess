'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
process.env.NODE_ENV = 'test'; process.env.SUPABASE_URL = 'https://fake-test.supabase.co'; process.env.SUPABASE_ANON_KEY = 'local-test-anon';
const { Chess } = require('chess.js');
const { io: connect } = require('socket.io-client');
const { canStillMate, timeoutOutcome } = require('./timeoutResult');
const { createDurableGames } = require('./durableGames');
const { server, io, activeRooms, socketToRoom, cleanupRoom, checkRoomTimeouts, setMatchPersistenceAdapter, setTokenVerifier } = require('./index');

// [position, White can still mate, Black can still mate], compared with python-chess has_insufficient_material.
const cases = [
  ['8/8/8/4k3/8/8/4K2Q/8 w - - 0 1', true, false], // king alone
  ['8/8/8/4k3/8/8/4K3/8 w - - 0 1', false, false],
  ['8/8/8/4k3/8/7p/4K3/8 w - - 0 1', false, true], // a pawn is enough
  ['8/8/8/4k3/8/7N/4K2p/8 w - - 0 1', true, true], // a knight mates with a piece in the way
  ['8/8/8/4k3/8/7N/4K3/8 w - - 0 1', false, false],
  ['8/8/7q/4k3/8/7N/4K3/8 w - - 0 1', false, true],
  ['8/8/8/4k3/8/6NN/4K3/8 w - - 0 1', true, false],
  ['8/8/8/4k3/8/7B/4K3/8 w - - 0 1', false, false],
  ['8/8/7b/4k3/8/7B/4K3/8 w - - 0 1', true, true], // bishops of both colours
  ['7b/8/8/4k3/7B/8/4K3/8 w - - 0 1', false, false], // bishops of one colour
  ['8/7p/8/4k3/8/7B/4K3/8 w - - 0 1', true, true],
  ['8/7r/8/4k3/8/7B/4K3/8 w - - 0 1', false, true],
];
test('who can still give mate, for both colours', () => {
  for (const [fen, white, black] of cases) {
    const game = new Chess(fen, { skipValidation: true }); assert.deepEqual([canStillMate(game, 'w'), canStillMate(game, 'b')], [white, black], fen);
    for (const [flagged, wins] of [['b', white], ['w', black]]) {
      const winner = flagged === 'w' ? 'b' : 'w';
      assert.deepEqual(timeoutOutcome(game, flagged), wins ? { reason: 'timeout', result: winner === 'w' ? '1-0' : '0-1', winnerColor: winner, endedBy: flagged }
        : { reason: 'draw', result: '1/2-1/2', winnerColor: null, endedBy: flagged }, fen + flagged);
    }
  }
});

const [white, black] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
// The side with the queen runs out of time against the bare king; the other way round it stays a win.
const endings = [
  { flagged: 'w', fen: '4k3/8/8/8/8/8/7Q/K7 b - - 0 1', move: 'Kd8', result: '1/2-1/2' },
  { flagged: 'b', fen: '4k3/7q/8/8/8/8/8/K7 w - - 0 1', move: 'Ka2', result: '1/2-1/2' },
  { flagged: 'w', fen: '4k3/7q/8/8/8/8/8/K7 b - - 0 1', move: 'Kd8', result: '0-1' },
  { flagged: 'b', fen: '4k3/8/8/8/8/8/7Q/K7 w - - 0 1', move: 'Ka2', result: '1-0' },
];
function roomFor({ fen, move, flagged }, roomId = randomUUID()) {
  const game = new Chess(fen); game.move(move); const at = Date.now();
  return { roomId, game, status: 'active', userIds: { w: white, b: black }, players: { w: 'sw', b: 'sb' }, socketIds: new Set(['sw', 'sb']), initialFen: fen,
    startedAt: new Date(at - 60000).toISOString(), timeControl: '3+2', initialTime: 180, increment: 2, whiteTimeMs: flagged === 'w' ? 1000 : 60000, blackTimeMs: flagged === 'b' ? 1000 : 60000,
    lastMoveTimestamp: at - 5000, drawOfferBy: null, persisted: false, disconnects: { w: { timer: null, disconnectedAt: null, deadline: null }, b: { timer: null, disconnectedAt: null, deadline: null } } };
}
const check = (saved, { result, flagged }) => {
  assert.equal(saved.result, result); assert.equal(saved.terminationReason, result === '1/2-1/2' ? 'draw' : 'timeout');
  assert.equal(saved.winnerColor, result === '1/2-1/2' ? null : flagged === 'w' ? 'b' : 'w'); assert.equal(saved.winnerId, result === '1/2-1/2' ? null : flagged === 'w' ? black : white);
};

test('clock check once a second', async () => {
  for (const ending of endings) {
    const saved = []; setMatchPersistenceAdapter({ persistCompletedMatch: async record => { saved.push(record); return { id: record.id }; } });
    const room = roomFor(ending); activeRooms.set(room.roomId, room); checkRoomTimeouts(); await room.persistencePromise;
    assert.equal(room.status, 'ended'); assert.equal(room[ending.flagged === 'w' ? 'whiteTimeMs' : 'blackTimeMs'], 0); assert.equal(saved.length, 1); check(saved[0], ending); cleanupRoom(room.roomId, room);
  }
});

test('games stored in the database, also when the time ran out while the server was down', async () => {
  for (const ending of endings) {
    const room = roomFor(ending), ownerId = randomUUID(), logs = [];
    const state = { userIds: room.userIds, initialFen: room.initialFen, moves: room.game.history(), timeControl: '3+2', initialTime: 180, increment: 2, whiteTimeMs: room.whiteTimeMs, blackTimeMs: room.blackTimeMs,
      lastMoveTimestamp: room.lastMoveTimestamp, startedAt: room.startedAt, status: 'active', drawOfferBy: null, disconnects: { w: { disconnectedAt: null, deadline: null }, b: { disconnectedAt: null, deadline: null } } };
    let row = { room_id: room.roomId, match_id: randomUUID(), owner_id: ownerId, revision: 0, fence: 1, lease_until: new Date(Date.now() + 15000).toISOString(), state, result_saved: false };
    const rooms = new Map(); let committed;
    const games = createDurableGames({ enabled: true, rooms, socketToRoom: new Map(), naturalGameOver: () => null, log: entry => logs.push(entry),
      io: { sockets: { sockets: new Map(), adapter: { rooms: new Map() } }, to: () => ({ emit() {} }) },
      getMatchPersistence: () => ({}),
      store: { ownerId, scan: async () => row.result_saved ? [] : [row], read: async () => row, claim: async () => row, renew: async () => row, completedMatch: async () => null,
        write: async (operation, before, next) => { if (operation === 'commit') committed = next; return row = { ...before, state: next ?? before.state, revision: Number(before.revision) + 1, result_saved: operation === 'complete' }; } } });
    await games.recover(); for (let i = 0; i < 100 && !row.result_saved; i++) await new Promise(resolve => setTimeout(resolve, 10));
    const draw = ending.result === '1/2-1/2';
    assert.deepEqual(committed.outcome, { reason: draw ? 'draw' : 'timeout', result: ending.result, winnerColor: draw ? null : ending.flagged === 'w' ? 'b' : 'w', endedBy: ending.flagged }, JSON.stringify([ending, logs]));
    assert.equal(committed[ending.flagged === 'w' ? 'whiteTimeMs' : 'blackTimeMs'], 0);
    assert.equal(row.result_saved, true, 'accepted as a result: ' + JSON.stringify(logs));
  }
});

test('a move that arrives after the time is up', async () => {
  setTokenVerifier(async token => ({ id: token })); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const sockets = [];
  try {
    for (const id of [white, black]) { const socket = connect('http://127.0.0.1:' + server.address().port, { transports: ['websocket'], reconnection: false, auth: { accessToken: id } }); sockets.push(socket); await new Promise(resolve => socket.once('connect', resolve)); }
    for (const ending of endings) {
      const saved = []; setMatchPersistenceAdapter({ persistCompletedMatch: async record => { saved.push(record); return { id: record.id }; } });
      const room = roomFor(ending); room.players = { w: sockets[0].id, b: sockets[1].id }; room.socketIds = new Set(Object.values(room.players));
      const mover = sockets[ending.flagged === 'w' ? 0 : 1], over = new Promise(resolve => mover.on('game_over', data => { if (data.roomId === room.roomId) resolve(data); }));
      for (const id of room.socketIds) { socketToRoom.set(id, room.roomId); io.sockets.sockets.get(id).join(room.roomId); }
      activeRooms.set(room.roomId, room); mover.emit('make_move', { roomId: room.roomId, move: room.game.moves()[0] });
      const data = await over; assert.equal(data.result, ending.result); assert.equal(data.endedBy, ending.flagged); await room.persistencePromise; check(saved[0], ending);
      cleanupRoom(room.roomId, room); for (const id of room.socketIds) socketToRoom.delete(id);
    }
  } finally { for (const socket of sockets) socket.disconnect(); for (const [id, room] of activeRooms) cleanupRoom(id, room); await new Promise(resolve => io.close(resolve)); }
});
