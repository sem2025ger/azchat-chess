const { test } = require('node:test');
const assert = require('node:assert/strict');
const { midnight, createPulse, metrics } = require('./sitePulse');
const [owner, w, b, outsider] = [1, 2, 3, 4].map((n) => '00000000-0000-4000-8000-00000000000' + n);
function fixture() {
  const state = { actor: owner, hidden: [], time: Date.parse('2026-12-30T12:00Z'), members: [owner, w, b] };
  const room = { status: 'active', game: { fen: () => state.fen || 'previous' }, userIds: { w, b } };
  const db = {
    from(table) {
      const q = {
        select(_, opts) {
          this.head = opts?.head;
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        gte() {
          return this;
        },
        lt() {
          return this;
        },
        lte() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        abortSignal() {
          if (table === state.fail) return { error: true };
          if (this.head) return { count: 2 };
          return {
            data: {
              chess_club_members: state.members.map((user_id) => ({ user_id, club_id: 1 })),
              profiles: [w, b].map((id) => ({ id, username: id })),
              matches: state.matches || [],
              chess_chat_settings: state.hidden.map((user_id) => ({ user_id })),
            }[table],
          };
        },
      };
      return q;
    },
  };
  const handler = createPulse({
    db,
    rooms: new Map([['secret-room', room]]),
    sockets: new Map(),
    owner,
    participants: [w, b].join(','),
    now: () => state.time,
    verify: async () => ({ id: state.actor, is_anonymous: !!state.anon }),
  });
  async function call(token = 'Bearer ok', path = '/api/pulse') {
    return handler(
      { headers: { authorization: token }, path },
      {
        set(k, v) {
          assert.match(v, /no-store/);
        },
        sendStatus: (s) => s,
        json: (x) => x,
      },
    );
  }
  return { state, room, call };
}
test('Berlin calendar includes both DST changes', () => {
  for (const [d, hours] of [
    ['03-29', 23],
    ['10-25', 25],
  ]) {
    const start = midnight(Date.parse('2026-' + d + 'T12:00Z'));
    assert.equal(midnight(start + 26 * 3600000) - start, hours * 3600000);
  }
});
test('deduplicate accounts, ignore pending rooms', () => {
  const s = { data: { userId: w } };
  assert.deepEqual(metrics([{ status: 'active', userIds: { w, b } }, { status: 'pending' }], [s, s]), {
    games: 1,
    playing: 2,
    online: 1,
  });
});
test('deny missing credentials, non-owner and anonymous owner', async () => {
  const { state, call } = fixture();
  assert.equal(await call(''), 403);
  state.actor = outsider;
  assert.equal(await call(), 403);
  state.actor = owner;
  state.anon = true;
  assert.equal(await call(), 403);
});
test('delay positions and never disclose room handles', async () => {
  const { call, state } = fixture();
  const first = await call();
  assert.equal(first.items[0].fen, null);
  state.fen = 'latest';
  state.time += 30001;
  const next = await call();
  assert.equal(next.items[0].fen, 'previous');
  assert.doesNotMatch(JSON.stringify(next), /secret-room|latest/);
});
test('no private, challenge or tournament live boards', async () => {
  const { call, room } = fixture();
  for (const kind of [true, 'challenge', 'tournament', null]) {
    room.isPrivate = kind;
    assert.deepEqual((await call()).items, []);
  }
});
test('same key after completion, either opt-out, lost membership, failed settings read', async () => {
  const { call, state, room } = fixture();
  const k = (await call()).items[0].key;
  room.status = 'ended';
  state.matches = [
    {
      id: 'm',
      source_room_id: 'secret-room',
      white_id: w,
      black_id: b,
      result: '1-0',
      completed_at: new Date(state.time).toISOString(),
    },
  ];
  assert.equal((await call()).items[0].key, k);
  for (const id of [w, b]) {
    state.hidden = [id];
    assert.deepEqual((await call()).items, []);
  }
  state.hidden = [];
  state.fail = 'chess_chat_settings';
  assert.equal(await call(), 503);
  state.members = [w, b];
  assert.deepEqual((await call()).items, []);
});
test('bound burst', async () => {
  const { call } = fixture();
  for (let i = 0; i < 90; i++) assert.equal((await call('Bearer ok', '/api/pulse/access')).owner, true);
  assert.equal(await call(), 429);
});
