'use strict';
const { createHmac, randomBytes } = require('node:crypto');
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const berlin = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const day = (ms) => berlin.format(ms);
function midnight(now) {
  let a = now - 26 * 3600000,
    b = now;
  while (a + 1 < b) {
    const m = Math.floor((a + b) / 2);
    if (day(m) === day(now)) b = m;
    else a = m;
  }
  return b;
}
function metrics(rooms, sockets) {
  const playing = new Set(),
    online = new Set();
  let games = 0;
  for (const s of sockets.values()) if (s.data?.userId) online.add(s.data.userId);
  for (const r of rooms.values())
    if (r.status === 'active') {
      games++;
      for (const id of [r.userIds?.w, r.userIds?.b]) if (id) playing.add(id);
    }
  return { online: online.size, playing: playing.size, games };
}
async function rows(query, limit = 500, truncate = false) {
  const { data, error } = await query
    .limit(truncate ? limit : limit + 1)
    .abortSignal(AbortSignal.timeout(4000));
  if (error || !Array.isArray(data) || data.length > limit) throw Error('unavailable');
  return data;
}
// Only paired QA accounts in a shared club may appear by name. Never return room IDs.
function createPulse({ db, rooms, sockets, verify, owner, participants, now = Date.now }) {
  const accounts = [
    ...new Set(
      participants
        .split(',')
        .map((s) => s.trim())
        .filter((id) => uuid.test(id) && id !== owner),
    ),
  ];
  const secret = randomBytes(32);
  const key = (id) => createHmac('sha256', secret).update(String(id)).digest('hex');
  const delay = new Map();
  let cleanup;
  function expire() {
    clearTimeout(cleanup);
    cleanup = setTimeout(() => delay.clear(), 61000);
    cleanup.unref();
  }
  let bucket = 0,
    hits = 0,
    busy = 0;
  async function snapshot() {
    const time = now(),
      start = midnight(time),
      prev = midnight(start - 1);
    const count = async (from, to) => {
      const { count, error } = await db
        .from('matches')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'completed')
        .gte('completed_at', new Date(from).toISOString())
        .lt('completed_at', new Date(to).toISOString())
        .abortSignal(AbortSignal.timeout(4000));
      if (error || !Number.isSafeInteger(count)) throw Error('unavailable');
      return count;
    };
    const [today, yesterday] = await Promise.all([count(start, time + 1), count(prev, start)]);
    const base = { ...metrics(rooms, sockets), today, yesterday, at: time, items: [] };
    if (accounts.length < 2 || accounts.length > 32) return base;
    const members = await rows(
      db
        .from('chess_club_members')
        .select('club_id,user_id')
        .in('user_id', [owner, ...accounts]),
    );
    const clubs = new Set(members.filter((x) => x.user_id === owner).map((x) => x.club_id));
    const allowed = [
      ...new Set(
        members.filter((x) => clubs.has(x.club_id) && accounts.includes(x.user_id)).map((x) => x.user_id),
      ),
    ];
    if (allowed.length < 2) {
      delay.clear();
      return base;
    }
    const [names, history, hidden] = await Promise.all([
      rows(db.from('profiles').select('id,username').in('id', allowed)),
      rows(
        db
          .from('matches')
          .select('id,white_id,black_id,time_control,result,completed_at,source_room_id')
          .eq('status', 'completed')
          .in('game_kind', ['matchmaking', 'challenge'])
          .in('white_id', allowed)
          .in('black_id', allowed)
          .gte('completed_at', new Date(time - 30 * 86400000).toISOString())
          .lte('completed_at', new Date(time).toISOString())
          .order('completed_at', { ascending: false })
          .order('id', { ascending: false }),
        100,
        true,
      ),
      rows(db.from('chess_chat_settings').select('user_id').in('user_id', allowed).eq('hide_games', true)),
    ]);
    const visible = new Map(
      names
        .filter((x) => x.username && allowed.includes(x.id) && !hidden.some((h) => h.user_id === x.id))
        .map((x) => [x.id, x.username]),
    );
    function pair(w, b) {
      if (!visible.has(w) || !visible.has(b) || w === b) return null;
      return { white: { id: w, name: visible.get(w) }, black: { id: b, name: visible.get(b) } };
    }
    const active = new Set();
    expire();
    for (const [id, r] of rooms) {
      if (r.status !== 'active' || r.isPrivate !== undefined || !r.game) continue;
      const players = pair(r.userIds?.w, r.userIds?.b);
      if (!players) continue;
      const k = key(id);
      active.add(k);
      let buffer = delay.get(k) || [];
      if (!buffer.length || time - buffer.at(-1).time >= 4000) buffer.push({ time: now(), fen: r.game.fen() });
      buffer = buffer.filter((x) => time - x.time <= 60000);
      delay.set(k, buffer);
      const past = buffer.filter((x) => time - x.time >= 30000).at(-1);
      base.items.push({ ...players, key: k, control: r.timeControl, fen: past?.fen ?? null, match: null });
    }
    for (const k of delay.keys()) if (!active.has(k)) delay.delete(k);
    for (const h of history) {
      const players = pair(h.white_id, h.black_id);
      if (players && ['1-0','0-1','1/2-1/2'].includes(h.result))
        base.items.push({
          ...players,
          key: key(h.source_room_id || h.id),
          match: h.id,
          control: h.time_control,
          result: h.result,
          at: Date.parse(h.completed_at),
        });
    }
    return base;
  }
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const token = /^Bearer (\S{1,8192})$/.exec(req.headers.authorization || '')?.[1];
    if (!token || !uuid.test(owner)) return res.sendStatus(403);
    const tick = Math.floor(now() / 60000);
    if (bucket !== tick) {
      bucket = tick;
      hits = 0;
    }
    if (++hits > 90 || busy >= 4) return res.sendStatus(429);
    busy++;
    try {
      const actor = await verify(token);
      if (!actor || actor.id !== owner || actor.is_anonymous !== false) return res.sendStatus(403);
      if (req.path.endsWith('/access')) return res.json({ owner: true });
      return res.json(await snapshot());
    } catch {
      return res.sendStatus(503);
    } finally {
      busy--;
    }
  };
}
module.exports = { createPulse, midnight, metrics };
