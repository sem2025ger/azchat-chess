'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

// Ensure test environment before loading server
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://fake-test.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'fake-anon-key';

const { io: ioClient } = require('socket.io-client');
const {
  server,
  activeRooms,
  socketToRoom,
  setTokenVerifier,
  setMatchPersistenceAdapter,
  finalizeGame,
  cleanupRoom,
  checkRoomTimeouts,
} = require('./index');

function connectClient(port, userId) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      auth: { accessToken: userId },
      reconnection: false,
    });

    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(err));
  });
}

function waitForEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for event "${eventName}" on socket ${socket.id}`));
    }, timeoutMs);

    socket.once(eventName, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

test('INT-1 to INT-10: Socket.IO Integration Harness with 2 Authenticated Clients', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  // Set up mock token verifier that parses accessToken as the user ID
  setTokenVerifier(async (token) => {
    if (!token || typeof token !== 'string') return null;
    return { id: token, email: `${token}@test.local` };
  });

  const persistedMatches = [];
  setMatchPersistenceAdapter({
    async persistCompletedMatch(record) {
      persistedMatches.push(record);
      return { id: record.id };
    },
  });

  // Start HTTP server on an ephemeral port
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;

  const user1Id = '11111111-1111-4111-8111-111111111111';
  const user2Id = '22222222-2222-4222-8222-222222222222';

  let client1 = null;
  let client2 = null;
  let roomId = null;
  let whiteSocket = null;
  let blackSocket = null;

  try {
    // 1. Two different users connect with valid credentials
    client1 = await connectClient(port, user1Id);
    client2 = await connectClient(port, user2Id);
    assert.ok(client1.connected);
    assert.ok(client2.connected);

    // 2. Both join queue and game starts
    const matchFoundPromise1 = waitForEvent(client1, 'match_found');
    const matchFoundPromise2 = waitForEvent(client2, 'match_found');
    const gameStartPromise1 = waitForEvent(client1, 'game_start');
    const gameStartPromise2 = waitForEvent(client2, 'game_start');

    client1.emit('join_queue');
    client2.emit('join_queue');

    const [matchData1, matchData2] = await Promise.all([matchFoundPromise1, matchFoundPromise2]);
    for (const start of await Promise.all([gameStartPromise1, gameStartPromise2])) {
      assert.deepEqual(start, { whiteTime: 600, blackTime: 600, whiteTimeMs: 600000, blackTimeMs: 600000 });
    }

    assert.equal(matchData1.roomId, matchData2.roomId);
    assert.notEqual(matchData1.color, matchData2.color);

    roomId = matchData1.roomId;
    whiteSocket = matchData1.color === 'w' ? client1 : client2;
    blackSocket = matchData1.color === 'b' ? client1 : client2;

    const room = activeRooms.get(roomId);
    assert.ok(room);
    assert.equal(room.status, 'active');

    // 3. Legal move accepted
    t.mock.timers.tick(375);
    const updatePromise = waitForEvent(blackSocket, 'update_board');
    whiteSocket.emit('make_move', { roomId, move: { from: 'e2', to: 'e4' } });
    const updateData = await updatePromise;

    assert.ok(updateData.fen.startsWith('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR'));
    assert.equal(room.game.turn(), 'b');
    assert.equal(updateData.whiteTimeMs, 599625);
    assert.equal(updateData.blackTimeMs, 600000);
    assert.equal(updateData.whiteTime, 600);
    assert.equal(updateData.blackTime, 600);

    // 4. Illegal move rejected without mutating clocks or state
    const preMoveBlackTime = room.blackTimeMs;
    const preMoveTimestamp = room.lastMoveTimestamp;

    const rejectPromise = waitForEvent(blackSocket, 'move_rejected');
    // Illegal move: pawn cannot move to e2
    blackSocket.emit('make_move', { roomId, move: { from: 'e7', to: 'e2' } });
    const rejectData = await rejectPromise;

    assert.equal(rejectData.reason, 'illegal_move');
    // Verify stored clock state was not corrupted
    assert.equal(room.blackTimeMs, preMoveBlackTime);
    assert.equal(room.lastMoveTimestamp, preMoveTimestamp);
    assert.equal(room.game.turn(), 'b');

    // 5. Both players disconnect independently -> independent grace timers
    client1.disconnect();
    client2.disconnect();

    // Give server event loop a brief moment to process disconnects
    await new Promise((r) => setTimeout(r, 100));

    assert.ok(room.disconnects.w.disconnectedAt !== null);
    assert.ok(room.disconnects.w.timer !== null);
    assert.ok(room.disconnects.b.disconnectedAt !== null);
    assert.ok(room.disconnects.b.timer !== null);

    // 6 & 7. White reconnects with new socket -> clears only White's timer; Black's timer remains active
    const whiteUserId = room.userIds.w;
    const reconnectedWhiteClient = await connectClient(port, whiteUserId);

    t.mock.timers.tick(750);
    const reconnectSuccessPromise = waitForEvent(reconnectedWhiteClient, 'reconnect_success');
    reconnectedWhiteClient.emit('reconnect_game', { roomId });
    const reconnectData = await reconnectSuccessPromise;

    assert.equal(reconnectData.color, 'w');
    assert.equal(reconnectData.roomId, roomId);
    assert.equal(reconnectData.whiteTimeMs, 599625);
    assert.equal(reconnectData.blackTimeMs, 599250);
    assert.equal(reconnectData.whiteTime, 600);
    assert.equal(reconnectData.blackTime, 600);

    // Check that White timer was cleared and Black timer remains intact
    assert.equal(room.disconnects.w.timer, null);
    assert.equal(room.disconnects.w.disconnectedAt, null);
    assert.ok(room.disconnects.b.timer !== null);
    assert.ok(room.disconnects.b.disconnectedAt !== null);

    // 8. Timeout ends game once with terminationReason: 'timeout'
    const gameOverPromise = waitForEvent(reconnectedWhiteClient, 'game_over');
    t.mock.timers.tick(599250);
    checkRoomTimeouts();
    const gameOverData = await gameOverPromise;

    assert.equal(gameOverData.reason, 'timeout');
    assert.equal(gameOverData.result, '1-0');
    assert.equal(gameOverData.whiteTimeMs, 599625);
    assert.equal(gameOverData.blackTimeMs, 0);
    // Model an old client: read only the legacy clocks and terminal reason.
    // game_over historically carries no whole-second clock fields.
    const legacyClock = ({ whiteTime, blackTime }) => [whiteTime, blackTime];
    assert.deepEqual([updateData, reconnectData].map(legacyClock), [[600, 600], [600, 600]]);
    assert.equal(gameOverData.whiteTime, undefined);
    assert.equal(gameOverData.blackTime, undefined);
    assert.equal(room.status, 'ended');
    assert.equal(persistedMatches.length, 1);
    assert.equal(persistedMatches[0].terminationReason, 'timeout');
    assert.equal(persistedMatches[0].winnerColor, 'w');

    // 9 & 10. Duplicate finalize attempt is ignored and returns false
    const duplicateFinalize = finalizeGame(roomId, {
      reason: 'resignation',
      result: '0-1',
      winnerColor: 'b',
    });
    assert.equal(duplicateFinalize, false);
    assert.equal(persistedMatches.length, 1);

    // Clean up reconnected client
    reconnectedWhiteClient.disconnect();
  } finally {
    if (client1?.connected) client1.disconnect();
    if (client2?.connected) client2.disconnect();
    if (roomId) {
      const r = activeRooms.get(roomId);
      if (r) cleanupRoom(roomId, r);
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Private invitations preserve all selected clocks, increments and legacy defaults', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  setTokenVerifier(async token => token ? { id: token } : null);
  setMatchPersistenceAdapter({ async persistCompletedMatch(record) { return { id: record.id }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const clients = [];
  const rooms = [];
  const connect = async id => {
    const client = await connectClient(port, id);
    clients.push(client);
    return client;
  };
  try {
    const cases = [
      ['1+0', 60, 0], ['1+1', 60, 1], ['2+1', 120, 1],
      ['3+0', 180, 0], ['3+2', 180, 2], ['5+0', 300, 0],
      ['10+0', 600, 0], ['15+10', 900, 10], ['30+0', 1800, 0],
      [undefined, 600, 0],
    ];
    for (const [timeControl, initialTime, increment] of cases) {
      const host = await connect(`host-${timeControl}`);
      const guest = await connect(`guest-${timeControl}`);
      const created = waitForEvent(host, 'private_room_created');
      if (timeControl === undefined) host.emit('create_private_room');
      else host.emit('create_private_room', { timeControl });
      const invitation = await created;
      rooms.push(invitation.roomId);
      const room = activeRooms.get(invitation.roomId);
      assert.equal(room.status, 'pending');
      assert.equal(room.timeControl, timeControl ?? '10+0');
      assert.equal(invitation.timeControl, room.timeControl);
      assert.equal(room.initialTime, initialTime);
      assert.equal(room.increment, increment);
      assert.equal(room.whiteTimeMs, initialTime * 1000);
      assert.equal(room.blackTimeMs, initialTime * 1000);
      assert.equal(room.lastMoveTimestamp, null, 'clock does not run while waiting');

      const duplicate = waitForEvent(host, 'private_room_created');
      host.emit('create_private_room', { timeControl: '1+0' });
      assert.deepEqual(await duplicate, invitation, 'retry cannot change a shared room');

      const hostMatch = waitForEvent(host, 'match_found');
      const guestMatch = waitForEvent(guest, 'match_found');
      const starts = Promise.all([waitForEvent(host, 'game_start'), waitForEvent(guest, 'game_start')]);
      guest.emit('join_private_room', { roomId: invitation.roomId });
      const [hostData, guestData] = await Promise.all([hostMatch, guestMatch]);
      assert.notEqual(hostData.color, guestData.color);
      assert.equal(hostData.roomId, guestData.roomId);
      for (const start of await starts) assert.deepEqual(start, {
        whiteTime: initialTime, blackTime: initialTime, whiteTimeMs: initialTime * 1000, blackTimeMs: initialTime * 1000,
      });
      const white = hostData.color === 'w' ? host : guest;
      const update = waitForEvent(guest, 'update_board');
      white.emit('make_move', { roomId: invitation.roomId, move: { from: 'e2', to: 'e4' } });
      await update;
      assert.equal(room.game.turn(), 'b');
      assert.ok(room.whiteTimeMs <= (initialTime + increment) * 1000);
      assert.ok(room.whiteTimeMs >= (initialTime + increment - 1) * 1000, 'legal move receives the chosen increment');
      cleanupRoom(invitation.roomId, room);
      host.disconnect(); guest.disconnect();
    }
    for (const value of ['3+999', '-1+0', 180, null, {}, 'not-a-clock']) {
      const host = await connect(`invalid-${JSON.stringify(value)}`);
      const failure = waitForEvent(host, 'join_failed');
      host.emit('create_private_room', { timeControl: value });
      assert.equal((await failure).reason, 'invalid_time_control');
      assert.equal(socketToRoom.has(host.id), false);
      host.disconnect();
    }
    const host = await connect('cancel-host');
    const created = waitForEvent(host, 'private_room_created');
    host.emit('create_private_room', { timeControl: '3+2' });
    const invitation = await created;
    rooms.push(invitation.roomId);
    host.emit('cancel_matchmaking');
    const guest = await connect('cancel-guest');
    const failure = waitForEvent(guest, 'join_failed');
    guest.emit('join_private_room', { roomId: invitation.roomId });
    assert.equal((await failure).reason, 'room_not_found');
  } finally {
    for (const roomId of rooms) {
      const room = activeRooms.get(roomId);
      if (room) cleanupRoom(roomId, room);
    }
    for (const client of clients) client.disconnect();
    await new Promise(resolve => server.close(resolve));
  }
});

