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
    history: (token) => ({
      rpc(method, { p_user }) {
        assert.equal(token, 'ok');
        assert.equal(method, 'schachspur_summary');
        (state.calls ||= []).push(p_user);
        return { abortSignal: () => state.results?.[p_user] ?? { data: { state: 'ok', name: p_user, today: 0 } } };
      },
    }),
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
  return { state, room, call, visit: (userId, pulseAnonymous) => handler.observe({ data: { userId, pulseAnonymous } }) };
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
test('count guest connections only, ignore unknown status and unlisted users', async () => {
  const { call, visit } = fixture();
  visit(outsider, true);
  visit(outsider, true);
  visit(outsider, false);
  visit(w, undefined);
  const x = await call();
  assert.equal(x.guests, 2);
  assert.deepEqual(x.items, []);
  assert.doesNotMatch(JSON.stringify(x), /secret-room|previous|00000000-/);
});
test('deduplicate visits without games and recheck privacy on each read', async () => {
  const { call, state, room, visit } = fixture();
  room.status = 'ended';
  visit(w, false);
  visit(w, false);
  assert.deepEqual((await call()).items, [{ id: w, name: w, today: 0 }]);
  state.hidden = [w];
  assert.deepEqual((await call()).items, []);
  state.hidden = [];
  state.fail = 'chess_chat_settings';
  assert.equal(await call(), 503);
  state.members = [w, b];
  assert.deepEqual((await call()).items, []);
});
test('Berlin midnight drops names and guest counts', async () => {
  const { call, state, visit } = fixture();
  visit(w, false);
  visit(b, true);
  state.time = Date.parse('2026-12-30T23:00Z');
  const x = await call();
  assert.equal(x.guests, 0);
  assert.deepEqual(x.items, []);
});
test('bound burst', async () => {
  const { call } = fixture();
  for (let i = 0; i < 90; i++) assert.equal((await call('Bearer ok', '/api/pulse/access')).owner, true);
  assert.equal(await call(), 429);
});
test('socket authentication overrides any client guest claim', async () => {
  const { createSocketAuthMiddleware } = require('./socketAuth');
  const before = process.env.CHESSAZ_PULSE_QA;
  try {
    process.env.CHESSAZ_PULSE_QA = 'true';
    const { call, visit } = fixture();
    const socket = { handshake: { auth: { accessToken: 'test', is_anonymous: false } }, data: {} };
    const auth = createSocketAuthMiddleware(async () => ({ id: w, is_anonymous: true }));
    await auth(socket, assert.ifError);
    visit(socket.data.userId, socket.data.pulseAnonymous);
    const x = await call();
    assert.equal(x.guests, 1);
    assert.deepEqual(x.items, []);
  } finally {
    if (before === undefined) delete process.env.CHESSAZ_PULSE_QA;
    else process.env.CHESSAZ_PULSE_QA = before;
  }
});

test('one row per visible account, sorted by Berlin history count, no opponent data', async () => {
  const { visit, call, state } = fixture();
  visit(w, false);
  visit(b, false);
  visit(w, false);
  visit(outsider, true);
  state.results = {
    [w]: { data: { state: 'ok', name: 'A', today: 1, opponents: [outsider] } },
    [b]: { data: { state: 'ok', name: 'B', today: 5 } },
  };
  assert.deepEqual((await call()).items, [{ id: b, name: 'B', today: 5 }, { id: w, name: 'A', today: 1 }]);
  assert.deepEqual(state.calls, [w, b]);
  state.hidden = [b];
  state.results[w] = { data: { state: 'hidden' } };
  assert.deepEqual((await call()).items, []);
  assert.deepEqual(state.calls, [w, b, w]);
});
test('failed or invalid history counts never become zero', async () => {
  const { visit, call, state } = fixture();
  visit(w, false);
  for (const result of [{ error: true }, { data: { state: 'ok', today: -1 } }, { data: null }]) {
    state.results = { [w]: result };
    assert.equal(await call(), 503);
  }
});

test('live names only for two currently visible consenting public matchmaking players', async () => {
  const {visit,call,room,state}=fixture();
  visit(w,false); visit(b,false);
  room.searchIds={w:'pair-w',b:'pair-b'};
  assert.equal((await call()).items.filter(p=>p.playing).length,2);
  for (const kind of [true,'challenge','tournament',false,'unknown']) {
    room.isPrivate=kind;
    assert.equal((await call()).items.filter(p=>p.playing).length,0);
  }
  delete room.isPrivate;
  state.hidden=[b]; assert.equal((await call()).items.some(p=>p.playing),false);
  state.hidden=[]; state.members=[owner,w]; assert.equal((await call()).items.some(p=>p.playing),false);
  state.members=[owner,w,b]; state.results={[b]:{data:{state:'hidden'}}};
  assert.equal((await call()).items.some(p=>p.playing),false);
  state.results={}; delete room.searchIds; assert.equal((await call()).items.some(p=>p.playing),false);
});
