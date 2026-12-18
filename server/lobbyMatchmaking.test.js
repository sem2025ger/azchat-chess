'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL ||= 'https://fake-test.supabase.co';
process.env.SUPABASE_ANON_KEY ||= 'fake-anon-key';
const { io: connect } = require('socket.io-client');
const { server, activeRooms, setTokenVerifier, setMatchPersistenceAdapter, cleanupRoom, lobbyPresence } = require('./index');

function once(socket, name, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out: ' + name)), timeout);
    socket.once(name, data => { clearTimeout(timer); resolve(data); });
  });
}
async function client(port, identity) {
  const socket = connect('http://127.0.0.1:' + port, {
    transports: ['websocket'], auth: { accessToken: identity }, reconnection: false
  });
  await once(socket, 'connect');
  return socket;
}
test('lobby: matching respects chosen clocks and direct challenges restrict recipients', async () => {
  setTokenVerifier(async token => token ? { id: token, email: 'test@example.invalid' } : null);
  setMatchPersistenceAdapter(null);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const sockets = [];
  try {
    const a = await client(port, 'player-a'); sockets.push(a);
    const b = await client(port, 'player-b'); sockets.push(b);
    const c = await client(port, 'player-c'); sockets.push(c);
    const d = await client(port, 'player-d'); sockets.push(d);
    const aMatch = once(a, 'match_found');
    const cMatch = once(c, 'match_found');
    a.emit('join_queue', { timeControl: '3+2' });
    b.emit('join_queue', { timeControl: '10+0' });
    c.emit('join_queue', { timeControl: '3+2' });
    const [am, cm] = await Promise.all([aMatch, cMatch]);
    assert.equal(am.roomId, cm.roomId);
    assert.notEqual(am.color, cm.color);
    const rapid = once(b, 'match_found');
    const rapidSecond = once(d, 'match_found');
    d.emit('join_queue', { timeControl: '10+0' });
    const [bm, dm] = await Promise.all([rapid, rapidSecond]);
    assert.equal(bm.roomId, dm.roomId);
    assert.notEqual(am.roomId, bm.roomId);
    assert.equal(activeRooms.get(am.roomId).timeControl, '3+2');
    assert.equal(activeRooms.get(am.roomId).initialTime, 180);
    assert.equal(activeRooms.get(am.roomId).increment, 2);
    assert.equal(activeRooms.get(bm.roomId).timeControl, '10+0');
    cleanupRoom(am.roomId, activeRooms.get(am.roomId));
    cleanupRoom(bm.roomId, activeRooms.get(bm.roomId));

    const host = await client(port, 'host-player'); sockets.push(host);
    const recipient = await client(port, 'target-player'); sockets.push(recipient);
    const stranger = await client(port, 'stranger-player'); sockets.push(stranger);
    const presence = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No target in presence')), 4000);
      const handler = value => {
        if (!value?.userIds?.includes('target-player')) return;
        clearTimeout(timer);
        host.off('lobby_presence', handler);
        resolve(value);
      };
      host.on('lobby_presence', handler);
    });
    host.emit('lobby_presence_enter');
    recipient.emit('lobby_presence_enter');
    stranger.emit('lobby_presence_enter');
    recipient.emit('lobby_ready_set', { ready: true });
    await presence;
    const created = once(host, 'private_room_created');
    host.emit('create_private_room', { timeControl: '3+2' });
    const { roomId } = await created;
    const invitation = once(recipient, 'lobby_game_invitation');
    host.emit('invite_lobby_player', { roomId, targetUserId: 'target-player' });
    const offer = await invitation;
    assert.equal(offer.fromUserId, 'host-player');
    assert.equal(offer.timeControl, '3+2');
    const rejected = once(stranger, 'join_failed');
    stranger.emit('join_private_room', { roomId });
    assert.equal((await rejected).reason, 'invitation_not_for_you');
    const hostMatch = once(host, 'match_found');
    const targetMatch = once(recipient, 'match_found');
    recipient.emit('join_private_room', { roomId });
    const [hm, tm] = await Promise.all([hostMatch, targetMatch]);
    assert.equal(hm.roomId, roomId);
    assert.equal(tm.roomId, roomId);
    assert.equal(activeRooms.get(roomId).timeControl, '3+2');
    cleanupRoom(roomId, activeRooms.get(roomId));
  } finally {
    for (const socket of sockets) socket.disconnect();
    lobbyPresence.clear();
    for (const [id, room] of activeRooms) cleanupRoom(id, room);
    await new Promise(resolve => server.close(resolve));
  }
});

test('1+0 waits for both clients, replays a lost match only to its owner and never resets clocks', async () => {
  setTokenVerifier(async id => ({ id }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const sockets = [];
  async function phone(id) {
    const peer = await client(server.address().port,id);
    sockets.push(peer);
    return peer;
  }
  try {
    const a = await phone('android'), b = await phone('iphone');
    const first = {timeControl:'1+0', searchId:crypto.randomUUID()};
    const second = {timeControl:'1+0', searchId:crypto.randomUUID()};
    a.on('queue_ready', (id, ack) => ack(id === first.searchId));
    const waiting = new Promise(resolve => b.once('queue_ready', (id,ack) => resolve(ack)));
    const found = once(a,'match_found');
    a.emit('join_queue',first);
    b.emit('join_queue',second);
    const ready = await waiting;
    assert.equal(activeRooms.size,0);
    const before = Date.now();
    ready(true);
    const {roomId,color} = await found;
    const room = activeRooms.get(roomId);
    assert.ok(room.lastMoveTimestamp >= before);
    assert.equal(room.whiteTimeMs,60000);
    assert.equal(room.blackTimeMs,60000);
    const start = room.lastMoveTimestamp;
    b.disconnect();
    const replacement = await phone('iphone');
    const replay = once(replacement,'match_found');
    replacement.emit('join_queue',second);
    const match = await replay;
    assert.equal(match.roomId,roomId);
    assert.notEqual(match.color,color);
    const sync = once(replacement,'reconnect_success');
    replacement.emit('reconnect_game',{roomId});
    assert.equal((await sync).color,match.color);
    assert.equal(room.lastMoveTimestamp,start);
    assert.equal(activeRooms.size,1);
    const other = await phone('third');
    const denied = once(other,'reconnect_failed');
    other.emit('reconnect_game',{roomId});
    assert.equal((await denied).reason,'not_a_player');
    cleanupRoom(roomId,room);
    const c = await phone('cancel'), d = await phone('waiting');
    c.once('queue_ready',(_,ack)=>{c.emit('cancel_matchmaking');ack(true);});
    d.once('queue_ready',(_,ack)=>ack(true));
    const failure = once(d,'join_failed');
    c.emit('join_queue',first);
    d.emit('join_queue',second);
    assert.equal((await failure).reason,'player_unavailable');
    assert.equal(activeRooms.size,0);
  } finally {
    for (const socket of sockets) socket.disconnect();
    for (const [id,room] of activeRooms) cleanupRoom(id,room);
    await new Promise(resolve => server.close(resolve));
  }
});
