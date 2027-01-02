'use strict';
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
async function rows(query, limit = 500) {
  const { data, error } = await query
    .limit(limit + 1)
    .abortSignal(AbortSignal.timeout(4000));
  if (error || !Array.isArray(data) || data.length > limit) throw Error('unavailable');
  return data;
}
// Only allowlisted QA accounts in a shared club may appear by name. Never return room IDs.
function ownerHistory(token) {
  const { createClient } = require('@supabase/supabase-js');
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    accessToken: async () => token,
  });
}
function createPulse({ db, rooms, sockets, verify, owner, participants, now = Date.now, history = ownerHistory }) {
  const accounts = [
    ...new Set(
      participants
        .split(',')
        .map((s) => s.trim())
        .filter((id) => uuid.test(id) && id !== owner),
    ),
  ];
  // One QA process. No guest identifier, timestamp log or browser storage.
  const seen = new Set();
  let guests = 0;
  let since = now();
  let expiry;
  function rotate(time) {
    if (day(time) === day(since)) return;
    seen.clear();
    guests = 0;
    since = midnight(time);
    clearTimeout(expiry);
    expiry = undefined;
  }
  function observe(socket) {
    if (!uuid.test(owner)) return;
    const time = now();
    rotate(time);
    const { userId, pulseAnonymous } = socket.data;
    if (pulseAnonymous === true) guests++;
    else if (pulseAnonymous === false && accounts.length <= 32 && accounts.includes(userId)) seen.add(userId);
    else return;
    if (!expiry) {
      // Noon UTC tomorrow always falls on the next Berlin date.
      const tomorrow = Date.parse(day(time) + 'T12:00Z') + 86400000;
      expiry = setTimeout(() => rotate(now()), midnight(tomorrow) - time + 1);
      expiry.unref();
    }
  }
  let bucket = 0,
    hits = 0,
    busy = 0;
  async function snapshot(token) {
    const time = now();
    rotate(time);
    const base = { ...metrics(rooms, sockets), guests, since, at: time, items: [] };
    const visited = [...seen];
    const { count, error } = await db.from('matches')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'completed')
      .gte('completed_at', new Date(midnight(time)).toISOString())
      .lt('completed_at', new Date(time + 1).toISOString())
      .abortSignal(AbortSignal.timeout(4000));
    if (error || !Number.isSafeInteger(count)) throw Error('unavailable');
    base.today = count;
    if (!visited.length) return base;
    const members = await rows(
      db
        .from('chess_club_members')
        .select('club_id,user_id')
        .in('user_id', [owner, ...visited]),
    );
    const clubs = new Set(members.filter((x) => x.user_id === owner).map((x) => x.club_id));
    const allowed = [
      ...new Set(
        members.filter((x) => clubs.has(x.club_id) && visited.includes(x.user_id)).map((x) => x.user_id),
      ),
    ];
    if (!allowed.length) return base;
    const [names, hidden] = await Promise.all([
      rows(db.from('profiles').select('id,username').in('id', allowed)),
      rows(db.from('chess_chat_settings').select('user_id').in('user_id', allowed).eq('hide_games', true)),
    ]);
    const visible = names.filter(x => x.username && allowed.includes(x.id) && !hidden.some(h => h.user_id === x.id));
    if (!visible.length) return base;
    // Use the viewer's JWT, never the service role. Reuse both players' history privacy rules.
    const client = history(token);
    const signal = AbortSignal.timeout(5000);
    for (let i = 0; i < visible.length; i += 4) {
      const batch = await Promise.all(visible.slice(i, i + 4).map(async ({ id }) => {
        const { data, error } = await client.rpc('schachspur_summary', { p_user: id }).abortSignal(signal);
        if (error) throw Error('unavailable');
        if (data?.state === 'hidden' || data?.state === 'unavailable') return null;
        if (data?.state !== 'ok' || !Number.isSafeInteger(data.today) || data.today < 0)
          throw Error('unavailable');
        if (typeof data.name !== 'string' || !data.name.trim()) return null;
        return { id, name: data.name, today: data.today, ...(['total','wins','draws','losses'].every(k => Number.isSafeInteger(data[k]) && data[k] >= 0) ? {total:data.total,wins:data.wins,draws:data.draws,losses:data.losses} : {}) };
      }));
      base.items.push(...batch.filter(Boolean));
    }
    // Only freshly paired public matchmaking with both players actually visible in one shared club.
    const returnedIds = new Set(base.items.map(p => p.id));
    const liveIds = new Set();
    for (const room of rooms.values()) {
      const w = room.userIds?.w, b = room.userIds?.b;
      if (room.status !== 'active' || room.isPrivate !== undefined || !w || !b || w === b ||
          !returnedIds.has(w) || !returnedIds.has(b) || !room.searchIds?.w || !room.searchIds?.b) continue;
      if (![...clubs].some(club => members.some(m => m.club_id === club && m.user_id === w) &&
          members.some(m => m.club_id === club && m.user_id === b))) continue;
      liveIds.add(w); liveIds.add(b);
    }
    for (const p of base.items) if (liveIds.has(p.id)) p.playing = true;
    base.items.sort((a, b) => b.today - a.today || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return base;
  }
  const handler = async (req, res) => {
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
      const result = await snapshot(token);
      if (day(result.at) !== day(now())) return res.sendStatus(503);
      return res.json(result);
    } catch {
      return res.sendStatus(503);
    } finally {
      busy--;
    }
  };
  return Object.assign(handler, { observe });
}
module.exports = { createPulse, midnight, metrics };
