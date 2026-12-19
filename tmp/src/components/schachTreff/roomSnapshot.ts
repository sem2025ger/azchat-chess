import type { ClubMessage } from './Moderation';
import type { V2Extras } from './v2/data';

type Profile = { id: string; username: string };
export type RoomSnapshot = {
  clubId: string;
  pin: { body: string; author: string | null } | null;
  messages: ClubMessage[];
  profiles: Profile[];
  roster: string[];
  v2Data: V2Extras | null;
};

const rooms = new Map<string, RoomSnapshot>();
const capacity = 12;
let authUserId: string | null | undefined;
let epoch = 0;

export function getRoomSnapshotEpoch() { return epoch; }

function ownsKey(key: string) {
  return authUserId === undefined || (authUserId !== null && key.startsWith(authUserId + ':'));
}

export function getRoomSnapshot(key: string): RoomSnapshot | undefined {
  if (!ownsKey(key)) return;
  const snapshot = rooms.get(key);
  if (!snapshot) return;
  rooms.delete(key);
  rooms.set(key, snapshot);
  return snapshot;
}

export function setRoomSnapshot(key: string, snapshot: RoomSnapshot, expectedEpoch = epoch) {
  if (expectedEpoch !== epoch || !ownsKey(key)) return;
  rooms.delete(key);
  rooms.set(key, snapshot);
  if (rooms.size > capacity) {
    const oldest = rooms.keys().next();
    if (!oldest.done) rooms.delete(oldest.value);
  }
}

// A per-room denial invalidates only its key. An auth change purges the whole tab.
export function clearRoomSnapshots(scope?: string | null | { key: string }) {
  if (scope && typeof scope === 'object') { rooms.delete(scope.key); return; }
  if (scope !== undefined) {
    if (scope === authUserId) return;
    authUserId = scope;
  }
  rooms.clear();
  epoch++;
}
