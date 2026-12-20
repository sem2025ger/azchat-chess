import type { ClubMessage } from './Moderation';
import type { V2Extras } from './v2/data';

type Profile = { id: string; username: string };
export type RoomSnapshot = {
  clubId: string;
  roles: { moderator: boolean; canPin: boolean; privateAdmin: boolean; canInvite: boolean };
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

// Public club ids by slug (chess_clubs is readable for open clubs). Lets a room start
// its RLS-protected reads without waiting for a slug lookup first.
const clubIds = new Map<string, string>();
export function rememberClubId(slug: string, id: string) { clubIds.set(slug, id); }
export function knownClubId(slug: string) { return clubIds.get(slug); }

// A per-room denial invalidates only its key. An auth change purges the whole tab.
export function clearRoomSnapshots(scope?: string | null | { key: string }) {
  if (scope && typeof scope === 'object') { rooms.delete(scope.key); return; }
  if (scope !== undefined) {
    if (scope === authUserId) return;
    const firstIdentity = authUserId === undefined && scope !== null;
    authUserId = scope;
    if (firstIdentity) {
      // The first resolved session is not an identity change: keep this user's rooms and
      // let reads already in flight for this user finish. Other users' keys are dropped.
      for (const key of [...rooms.keys()]) if (!key.startsWith(scope + ':')) rooms.delete(key);
      return;
    }
  }
  rooms.clear();
  clubIds.clear();
  epoch++;
}
