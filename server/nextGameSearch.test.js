'use strict';
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = 'https://fake-test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'fake-anon-key';
process.env.DURABLE_ACTIVE_GAMES = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { io: connect } = require('socket.io-client');
const { server, io, activeRooms, cleanupRoom, setTokenVerifier, setMatchPersistenceAdapter } = require('./index');

const next = (socket, name) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${name}`)), 3000);
  socket.once(name, data => { clearTimeout(timer); resolve(data); });
});

test('players can look for the next game right after the last one, and its cleanup leaves the new game alone', async () => {
  setTokenVerifier(async token => ({ id: token }));
  setMatchPersistenceAdapter(null);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const sockets = [];
  try {
    for (const timeControl of ['1+0', '3+0']) {
      const pair = [];
      for (let i = 0; i < 2; i += 1) {
        const socket = connect(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], forceNew: true, auth: { accessToken: randomUUID() } });
        socket.on('queue_ready', (id, ack) => ack(true));
        sockets.push(socket); pair.push(socket);
        await next(socket, 'connect');
      }
      const search = async () => {
        const found = pair.map(socket => next(socket, 'match_found'));
        for (const socket of pair) socket.emit('join_queue', { timeControl, searchId: randomUUID() });
        const games = await Promise.all(found);
        assert.equal(games[0].roomId, games[1].roomId);
        return games;
      };
      const first = await search();
      // A request during the game changes nothing.
      pair[0].emit('join_queue', { timeControl, searchId: timeControl === '1+0' ? undefined : randomUUID() });
      const over = next(pair[1], 'game_over');
      pair[0].emit('resign_game', { roomId: first[0].roomId });
      assert.equal((await over).roomId, first[0].roomId);

      const second = await search();
      assert.notEqual(second[0].roomId, first[0].roomId);
      cleanupRoom(first[0].roomId, activeRooms.get(first[0].roomId));
      const white = pair[second.findIndex(game => game.color === 'w')], black = pair[second.findIndex(game => game.color === 'b')];
      const moved = next(black, 'update_board');
      white.emit('make_move', { roomId: second[0].roomId, move: { from: 'e2', to: 'e4' } });
      await moved;
    }
  } finally {
    for (const socket of sockets) socket.close();
    for (const [id, room] of activeRooms) cleanupRoom(id, room);
    await new Promise(resolve => io.close(resolve));
  }
});
