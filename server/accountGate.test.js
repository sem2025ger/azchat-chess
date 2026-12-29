'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
process.env.NODE_ENV = 'test'; process.env.SUPABASE_URL = 'https://fake-test.supabase.co'; process.env.SUPABASE_ANON_KEY = 'local-test-anon';
const { io: connect } = require('socket.io-client');
const { server, io, activeRooms, cleanupRoom, setTokenVerifier, accountGate } = require('./index');
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const next = (socket, event) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Missing ' + event)), 4000); socket.once(event, value => { clearTimeout(timer); resolve(value); }); });

// Memory-only games: DURABLE_ACTIVE_GAMES is off here, so the database knows nothing about them.
test('account gate: no deletion during a search or game, no game during or after a deletion', async () => {
  setTokenVerifier(async token => ({ id: token })); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const sockets = [], open = user => { const socket = connect('http://127.0.0.1:' + server.address().port, { transports: ['websocket'], reconnection: false, auth: { accessToken: user } }); sockets.push(socket); return socket; };
  try {
    const [anna, bob] = [open(a), open(b)]; await Promise.all([next(anna, 'connect'), next(bob, 'connect')]);
    const settle = async () => { await new Promise(resolve => setTimeout(resolve, 80)); };
    anna.emit('join_queue', { timeControl: '3+2' }); await settle();
    assert.equal(accountGate.hold(a), false, 'searching for an opponent');
    const found = Promise.all([next(anna, 'match_found'), next(bob, 'match_found')]); bob.emit('join_queue', { timeControl: '3+2' }); const [{ roomId }] = await found;
    assert.equal(accountGate.hold(a), false, 'playing'); assert.equal(accountGate.hold(b), false);
    cleanupRoom(roomId, activeRooms.get(roomId));

    assert.equal(accountGate.hold(a), true);
    anna.emit('join_queue', { timeControl: '3+2' }); anna.emit('create_private_room', { timeControl: '3+2' }); await settle();
    assert.equal(activeRooms.size, 0, 'nothing starts while the deletion runs');
    accountGate.release(a);
    const created = next(anna, 'private_room_created'); anna.emit('create_private_room', { timeControl: '3+2' }); const room = (await created).roomId;
    assert.equal(accountGate.hold(a), false, 'an open invitation'); cleanupRoom(room, activeRooms.get(room));

    assert.equal(accountGate.hold(a), true); const second = open(a); assert.equal((await next(second, 'connect_error')).message, 'unauthorized', 'no new connection');
    // An invitation to a closed account is cancelled, and nobody can send a new one.
    accountGate.release(a);
    for (const socket of [anna, bob]) socket.emit('lobby_presence_enter'); await settle(); anna.emit('lobby_ready_set', { ready: true });
    const hosted = next(bob, 'private_room_created'); bob.emit('create_private_room', { timeControl: '3+2' }); const { roomId: invite } = await hosted; await settle();
    const received = next(anna, 'lobby_game_invitation'); bob.emit('invite_lobby_player', { targetUserId: a, roomId: invite }); await received;
    assert.equal(accountGate.hold(a), true, 'an incoming invitation does not prevent the deletion');
    const declined = next(bob, 'invitation_declined');
    const gone = next(anna, 'disconnect'); accountGate.close(a); await gone; assert.equal((await declined).roomId, invite);
    const failed = next(bob, 'invitation_failed'); bob.emit('invite_lobby_player', { targetUserId: a, roomId: invite }); assert.equal((await failed).reason, 'player_unavailable');
    const again = open(a), refused = next(again, 'connect_error'); assert.equal((await refused).message, 'unauthorized');
    assert.equal(bob.connected, true, 'other players stay connected');
  } finally { for (const socket of sockets) socket.disconnect(); for (const [id, room] of activeRooms) cleanupRoom(id, room); await new Promise(resolve => io.close(resolve)); }
});

test('a player who loses the connection while the game is being stored still counts as starting', async () => {
  const { durableGames, reserveTournamentPlayers } = require('./index'); const c = '33333333-3333-4333-8333-333333333333', d = '44444444-4444-4444-8444-444444444444';
  const sockets = [c, d].map(userId => ({ id: 's-' + userId, connected: true, data: { userId } })), original = io.sockets.sockets;
  assert.ok(durableGames); io.sockets.sockets = new Map(sockets.map(socket => [socket.id, socket]));
  try {
    const reservation = reserveTournamentPlayers(c, d, null); assert.ok(reservation);
    io.sockets.sockets = new Map(); assert.equal(accountGate.hold(c), false); assert.equal(accountGate.hold(d), false);
    reservation.release(); assert.equal(accountGate.hold(c), true); accountGate.release(c);
  } finally { io.sockets.sockets = original; }
});

test('no server request is accepted for a closed account', async () => {
  const { verifyTokenProxy } = require('./index'); setTokenVerifier(async token => ({ id: token }));
  assert.equal((await verifyTokenProxy(b)).id, b); accountGate.close(b);
  assert.equal(await verifyTokenProxy(b), null); accountGate.release(b); assert.equal((await verifyTokenProxy(b)).id, b);
});

test('a refused game of a deleted account does not stop the games of everyone else', async () => {
  const { createDurableGames } = require('./durableGames'), { DurableError } = require('./durableStore');
  let code = 'ACDEL';
  const games = createDurableGames({ enabled: true, rooms: new Map(), socketToRoom: new Map(), io: {}, getMatchPersistence: () => ({}), naturalGameOver: () => null, log: () => {},
    store: { ownerId: 'x', scan: async () => [], write: async () => { throw new DurableError(code); } } });
  await games.recover(); assert.equal(games.ready(), true);
  const { Chess } = require('chess.js'), room = () => ({ roomId: 'r', game: new Chess(), userIds: { w: a, b }, status: 'active', timeControl: '3+2', disconnects: { w: {}, b: {} } });
  await assert.rejects(games.start(room()), { code: 'ACDEL' }); assert.equal(games.ready(), true, 'others can start');
  code = '08006'; await assert.rejects(games.start(room()), { code: '08006' }); assert.equal(games.ready(), false, 'a real failure still counts');
});
