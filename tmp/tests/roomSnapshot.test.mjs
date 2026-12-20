import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearRoomSnapshots, getRoomSnapshot, getRoomSnapshotEpoch, knownClubId, rememberClubId, setRoomSnapshot,
} from '../src/components/schachTreff/roomSnapshot.ts';

const memberRoles = { moderator: false, canPin: false, privateAdmin: false, canInvite: false };
const room = (clubId, roles = memberRoles) => ({ clubId, roles, pin: null, messages: [], profiles: [], roster: [], v2Data: null });

test('room snapshots isolate user and room keys and can be cleared', () => {
  const adminRoles = { moderator: true, canPin: true, privateAdmin: true, canInvite: true };
  const shax = room('shax', adminRoles);
  setRoomSnapshot('alice:shax', shax);
  setRoomSnapshot('bob:shax', room('other'));
  assert.equal(getRoomSnapshot('alice:shax'), shax);
  assert.deepEqual(getRoomSnapshot('alice:shax')?.roles, adminRoles);
  assert.deepEqual(getRoomSnapshot('bob:shax')?.roles, memberRoles);
  assert.equal(getRoomSnapshot('bob:shax')?.clubId, 'other');
  assert.equal(getRoomSnapshot('alice:general'), undefined);
  clearRoomSnapshots();
  assert.equal(getRoomSnapshot('alice:shax'), undefined);
  assert.equal(getRoomSnapshot('bob:shax'), undefined);
  assert.equal(getRoomSnapshot('alice:shax')?.roles, undefined);
});

test('LRU keeps only 12 and read/write refresh recency', () => {
  for (let i = 0; i < 12; i++) setRoomSnapshot('alice:' + i, room(String(i)));
  assert.equal(getRoomSnapshot('alice:0')?.clubId, '0');
  setRoomSnapshot('alice:1', room('replacement'));
  setRoomSnapshot('alice:12', room('12'));
  assert.equal(getRoomSnapshot('alice:2'), undefined);
  assert.equal(getRoomSnapshot('alice:1')?.clubId, 'replacement');
  assert.equal(getRoomSnapshot('alice:0')?.clubId, '0');
  const present = Array.from({ length: 13 }, (_, i) => getRoomSnapshot('alice:' + i)).filter(Boolean);
  assert.equal(present.length, 12);
  clearRoomSnapshots({ key: 'alice:0' });
  assert.equal(getRoomSnapshot('alice:0'), undefined);
  assert.equal(getRoomSnapshot('alice:12')?.clubId, '12');
  clearRoomSnapshots();
});

test('the first resolved session keeps in-flight reads valid; known club ids are dropped on identity change', () => {
  // Runs before any identity is set in this module instance.
  const before = getRoomSnapshotEpoch();
  setRoomSnapshot('carol:general', room('community'));
  setRoomSnapshot('dave:general', room('other-user'));
  rememberClubId('chessaz-deutsch', 'community');
  clearRoomSnapshots('carol');
  assert.equal(getRoomSnapshotEpoch(), before, 'first session must not abort the first room refresh');
  assert.equal(getRoomSnapshot('carol:general')?.clubId, 'community');
  assert.equal(getRoomSnapshot('dave:general'), undefined, 'another user\'s room never survives');
  assert.equal(knownClubId('chessaz-deutsch'), 'community');
  clearRoomSnapshots('erin');
  assert.ok(getRoomSnapshotEpoch() > before);
  assert.equal(getRoomSnapshot('carol:general'), undefined);
  assert.equal(knownClubId('chessaz-deutsch'), undefined);
  clearRoomSnapshots();
});

test('auth changes purge snapshots and old delayed writes cannot recreate them', () => {
  clearRoomSnapshots('alice');
  const first = getRoomSnapshotEpoch();
  setRoomSnapshot('alice:general', room('community'), first);
  clearRoomSnapshots('alice'); // Token refresh is not an identity change.
  assert.equal(getRoomSnapshot('alice:general')?.clubId, 'community');
  clearRoomSnapshots(null);
  assert.equal(getRoomSnapshot('alice:general'), undefined);
  clearRoomSnapshots('alice');
  setRoomSnapshot('alice:general', room('stale'), first);
  assert.equal(getRoomSnapshot('alice:general'), undefined);
  setRoomSnapshot('alice:general', room('new'));
  clearRoomSnapshots('bob');
  setRoomSnapshot('alice:general', room('wrong-account'));
  assert.equal(getRoomSnapshot('alice:general'), undefined);
  assert.equal(getRoomSnapshot('bob:general'), undefined);
  setRoomSnapshot('bob:general', room('community'));
  assert.equal(getRoomSnapshot('bob:general')?.clubId, 'community');
});
