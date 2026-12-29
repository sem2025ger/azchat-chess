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
    const gone = next(anna, 'disconnect'); accountGate.close(a); await gone;
    const again = open(a), refused = next(again, 'connect_error'); assert.equal((await refused).message, 'unauthorized');
    assert.equal(bob.connected, true, 'other players stay connected');
  } finally { for (const socket of sockets) socket.disconnect(); for (const [id, room] of activeRooms) cleanupRoom(id, room); await new Promise(resolve => io.close(resolve)); }
});
