'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');
const url = process.env.DURABLE_TEST_DATABASE_URL;
const dir = join(__dirname, '../supabase/migrations');
// Superseded by 20261015232121, as in prodCatchupBundle.test.js.
const legacy = ['20260713_completed_match_persistence_contract.sql', '20260725000000_bootstrap_production_schema.sql', '20260915000000_allow_timeout_termination_reason.sql'];
const stub = readFileSync(join(__dirname, 'prodCatchupBundle.test.js'), 'utf8').match(/const stub = `([\s\S]*?)`;/)[1];

// Every column that points to an account, and why it is safe after erase_account.
// A new table with such a column fails this test until erase_account covers it.
const cleared = `chat_messages.player_id chess_chat_settings.user_id chess_club_event_participants.user_id chess_club_invites.created_by
 chess_club_members.user_id chess_club_message_reactions.user_id chess_club_message_reports.reporter_id chess_club_read_state.user_id
 chess_club_tournament_entries.user_id chess_clubs.created_by chess_clubs.pinned_by chess_user_blocks.blocked_id chess_user_blocks.blocker_id
 chessaz_feedback.user_id clubs_nrw_members.user_id clubs_nrw_roles.user_id individual_tournament_players.user_id matchmaking_queue.player_id
 review_events.user_id spieler_claims.user_id spieltag_team_members.user_id team_tournament_organizers.user_id team_tournament_roles.user_id username_backfill_log.user_id`.split(/\s+/);
const refused = ['spieler_opt_out.user_id'];
// These rows only keep the random id of the anonymous placeholder.
const pseudonymous = `chess_club_challenges.accepted_by chess_club_challenges.created_by chess_club_challenges.target_user_id chess_club_events.created_by
 chess_club_messages.author_id clubs_nrw_calendar.created_by clubs_nrw_calendar.updated_by clubs_nrw_duels.created_by clubs_nrw_league_rows.updated_by
 individual_tournament_drafts.organizer_id matches.black_id matches.white_id matches.winner_id moves.player_id profiles.id
 spieltag_matches.created_by spieltag_matches.updated_by team_tournament_m3_action_audit.actor_id team_tournament_m3_board_reports.actor_id
 team_tournament_m3_create_requests.creator team_tournament_m3_entries.captain_id team_tournament_m3_invites.redeemed_by team_tournament_m3_lineups.player_id
 team_tournament_m3_online_boards.black_id team_tournament_m3_online_boards.white_id team_tournament_m3_revision_lineups.player_id`.split(/\s+/);

test('erase_account on the complete schema', { skip: !url, timeout: 60000 }, async t => {
  const target = new URL(url);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && target.pathname.startsWith('/durable_test'), 'disposable loopback database');
  const admin = new Client({ connectionString: url }); await admin.connect();
  const name = 'durable_test_' + randomUUID().replaceAll('-', ''); await admin.query('CREATE DATABASE ' + name);
  target.pathname = '/' + name;
  const db = new Client({ connectionString: target.toString() }); await db.connect();
  t.after(async () => { await db.end(); await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)'); await admin.end(); });
  await db.query(stub); await db.query('ALTER TABLE auth.users ADD COLUMN deleted_at timestamptz');
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql') && !legacy.includes(f)).sort()) await db.query(readFileSync(join(dir, file), 'utf8'));
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const count = async (sql, args = []) => Number((await one('SELECT count(*) n FROM ' + sql, args)).n);
  const player = async username => { const id = randomUUID(); await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,jsonb_build_object('username',$3::text))", [id, username + '@example.test', username]); return id; };
  const erase = (id, confirm) => db.query('SELECT public.erase_account($1,$2)', [id, confirm]);
  const club = (await one("SELECT id FROM public.chess_clubs WHERE slug='chessaz-deutsch'")).id;
  const join_ = (room, user, role = 'member') => db.query('INSERT INTO public.chess_club_members(club_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(club_id,user_id) DO UPDATE SET role=excluded.role', [room, user, role]);
  const message = async (room, author, body) => (await one('INSERT INTO public.chess_club_messages(club_id,author_id,body) VALUES($1,$2,$3) RETURNING id', [room, author, body])).id;
  const game = (white, black) => one(`INSERT INTO public.matches(white_id,black_id,winner_id,winner_color,status,result,termination_reason,time_control,initial_time,pgn,completed_at)
    VALUES($1,$2,$1,'w','completed','1-0','checkmate','3+2',180,'1. e4 e5',now()) RETURNING id`, [white, black]);

  await t.test('every reference to an account is classified', async () => {
    const { rows } = await db.query(`SELECT t.relname||'.'||a.attname AS ref FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_class f ON f.oid=c.confrelid
      JOIN pg_namespace n ON n.oid=f.relnamespace JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=ANY(c.conkey)
      WHERE c.contype='f' AND ((n.nspname='public' AND f.relname='profiles') OR (n.nspname='auth' AND f.relname='users'))`);
    assert.deepEqual([...new Set(rows.map(r => r.ref))].sort(), [...cleared, ...refused, ...pseudonymous].sort());
  });

  await t.test('personal values are gone, the opponent keeps the game, a second call changes nothing', async () => {
    const [anna, bob] = [await player('AnnaMuster'), await player('Bobby')];
    for (const user of [anna, bob]) await join_(club, user);
    const room = (await one("INSERT INTO public.chess_clubs(slug,name,description,country_code,is_open,kind,created_by) VALUES('zimmer-1','Raum von annamuster','Gruppe von AnnaMuster','DE',false,'room',$1) RETURNING id", [anna])).id;
    await join_(room, anna, 'admin'); await join_(room, bob);
    const mine = await message(club, anna, 'Ich wohne in Bochum'), his = await message(club, bob, 'Hallo Anna');
    await db.query('INSERT INTO public.chess_club_message_reactions(message_id,user_id,reaction) VALUES($1,$2,$3)', [his, anna, '!!']);
    await db.query('INSERT INTO public.chess_club_message_reports(message_id,reporter_id,reason) VALUES($1,$2,$4),($3,$5,$4)', [his, anna, mine, 'spam', bob]);
    await db.query("UPDATE public.chess_clubs SET pinned_body='Anna: Hallo',pinned_by=$1,pinned_at=now() WHERE id=$2", [anna, room]);
    await db.query('INSERT INTO public.chess_user_blocks(blocker_id,blocked_id) VALUES($1,$2)', [bob, anna]);
    await db.query("INSERT INTO public.chessaz_feedback(user_id,body) VALUES($1,'von Anna')", [anna]);
    await db.query("INSERT INTO private.username_backfill_log(user_id,old_username,new_username) VALUES($1,'anna@example.test','AnnaMuster')", [anna]);
    const match = await game(anna, bob);
    const audio = room + '/' + anna + '/' + randomUUID() + '.webm';
    await db.query('INSERT INTO public.schach_voice_files(path) VALUES($1)', [audio]);
    await db.query("INSERT INTO public.chess_club_messages(club_id,author_id,kind,body,voice) VALUES($1,$2,'voice','Analyse von Anna',$3)", [room, anna,
      { moves: [], duration_ms: 1000, mime: 'audio/webm;codecs=opus', start_fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', audio_path: audio }]);
    const event = randomUUID();
    await db.query("INSERT INTO public.individual_tournament_drafts(id,organizer_id,name,starts_at,max_players) VALUES($1,$2,'Blitz',now()+interval '1 day',8)", [event, bob]);
    await db.query("INSERT INTO public.individual_tournament_events(id,status,round_no) VALUES($1,'playing',1)", [event]);
    await db.query("INSERT INTO public.individual_tournament_players(event_id,player_no,user_id,name) VALUES($1,1,$2,'AnnaMuster'),($1,2,$3,'Bobby'),($1,3,NULL,'GELOESCHT 1')", [event, anna, bob]);
    // The board of the club, a review of a player claim, and a room that only she uses.
    await db.query("INSERT INTO public.kb_seasons VALUES('2026-12-01','{}',(SELECT jsonb_agg(n) FROM generate_series(1,18) n)) ON CONFLICT DO NOTHING"); await db.query("INSERT INTO public.kb_entries VALUES('2026-12-01',$1)", [room]);
    await db.query("INSERT INTO public.kb_players VALUES('2026-12-01',$1,$2)", [anna, room]);
    await db.query("INSERT INTO public.kb_solves VALUES('2026-12-05',$1,$2,'2026-12-01',1,'{}')", [anna, room]);
    await db.query("INSERT INTO spieler_admin.review_events(user_id,fide_id,kind,decision,previous_status,new_status) VALUES($1,4600001,'claim','approve','pending','verified')", [anna]);
    const alone = (await one("INSERT INTO public.chess_clubs(slug,name,description,country_code,is_open,kind,created_by) VALUES('nur-anna','Nur ich','x','DE',false,'room',$1) RETURNING id", [anna])).id;
    await join_(alone, anna, 'admin'); await message(alone, anna, 'Notiz');
    await db.query('INSERT INTO public.individual_tournament_pairings(event_id,round_no,board_no,white_no,black_no) VALUES($1,1,1,1,2)', [event]);
    for (const [table, column] of [['chess_club_message_reactions', 'user_id'], ['chess_club_message_reports', 'reporter_id'], ['chess_user_blocks', 'blocked_id'], ['chessaz_feedback', 'user_id'], ['individual_tournament_players', 'user_id']]) assert.equal(await count('public.' + table + ' WHERE ' + column + '=$1', [anna]), 1, table + ' is filled before');
    await db.query("INSERT INTO public.chess_club_events(club_id,created_by,title) VALUES($1,$2,'AnnaMuster Cup'),($1,$2,'Winterblitz')", [club, anna]);
    const unused = room + '/' + anna + '/' + randomUUID() + '.webm'; await db.query('INSERT INTO public.schach_voice_files(path) VALUES($1)', [unused]);
    await assert.rejects(erase(bob, 'Bobby'), /active_tournament/);

    await assert.rejects(erase(anna, 'annamuster'), /confirmation_mismatch/);
    assert.equal((await one('SELECT username FROM public.profiles WHERE id=$1', [anna])).username, 'AnnaMuster', 'a refused call changes nothing');
    await erase(anna, 'AnnaMuster');

    const profile = await one('SELECT * FROM public.profiles WHERE id=$1', [anna]);
    assert.match(profile.username, /^Geloescht_[0-9a-f]{10}$/);
    assert.deepEqual([profile.role, profile.country_code, profile.rating_blitz, profile.rating_rapid, profile.rating_bullet, profile.created_at], ['deleted', null, null, null, null, null]);
    for (const ref of cleared.filter(r => r !== 'chess_chat_settings.user_id')) {
      const [table, column] = ref.split('.');
      assert.equal(await count(({ username_backfill_log: 'private.', review_events: 'spieler_admin.' }[table] ?? 'public.') + table + ' WHERE ' + column + '=$1', [anna]), 0, ref);
    }
    const settings = await one('SELECT dm_policy,hide_games FROM public.chess_chat_settings WHERE user_id=$1', [anna]);
    assert.deepEqual(settings, { dm_policy: 'none', hide_games: true });
    const text = await one('SELECT body,fen,voice,deleted_at IS NOT NULL AS gone FROM public.chess_club_messages WHERE id=$1', [mine]);
    assert.deepEqual(text, { body: null, fen: null, voice: null, gone: true });
    assert.equal((await one('SELECT body FROM public.chess_club_messages WHERE id=$1', [his])).body, 'Hallo Anna');
    assert.equal((await one('SELECT role FROM public.chess_club_members WHERE club_id=$1 AND user_id=$2', [room, bob])).role, 'admin', 'the room keeps an admin');
    assert.equal((await one('SELECT pinned_body FROM public.chess_clubs WHERE id=$1', [room])).pinned_body, null);
    assert.equal(await count('public.matches WHERE id=$1 AND white_id=$2 AND black_id=$3', [match.id, anna, bob]), 1, 'the game stays');
    assert.equal((await one('SELECT username FROM public.profiles WHERE id=$1', [bob])).username, 'Bobby');
    assert.equal(await count('public.schach_voice_files WHERE path=ANY($1) AND expires_at<=now()', [[audio, unused]]), 2, 'the audio files are queued for removal');
    assert.deepEqual(await one('SELECT name,description FROM public.chess_clubs WHERE id=$1', [room]), { name: 'Schachraum', description: '' });
    assert.deepEqual((await db.query('SELECT title FROM public.chess_club_events WHERE created_by=$1 ORDER BY title', [anna])).rows.map(r => r.title), ['Turnier', 'Winterblitz'], 'only a title with her name changes');
    const names = (await db.query('SELECT name FROM public.individual_tournament_players WHERE event_id=$1 ORDER BY player_no', [event])).rows.map(r => r.name);
    assert.deepEqual(names, [names[0], 'Bobby', 'GELOESCHT 1']);
    assert.match(names[0], /^Geloescht 1 [0-9a-f]{8}$/, 'the name is taken, so it gets an addition');
    assert.equal(await count('public.chess_clubs WHERE id=$1', [alone]), 0, 'a room without members is gone');
    assert.equal(await count('public.chess_clubs WHERE id=$1', [room]), 1);
    assert.equal(await count("public.kb_solves s JOIN public.kb_players p USING(season,actor,club) WHERE s.club=$1 AND s.slot=1 AND s.actor<>$2", [room, anna]), 1, 'the board stays');
    // Her id is left only where a finished game or a deleted message needs the placeholder.
    const left = [];
    for (const { s, t: table } of (await db.query("SELECT table_schema s,table_name t FROM information_schema.tables WHERE table_type='BASE TABLE' AND table_schema IN('public','private','spieler_admin')")).rows)
      if (await count(`"${s}"."${table}" x WHERE x::text LIKE '%' || $1 || '%'`, [anna])) left.push(table);
    assert.deepEqual(left.sort(), ['account_deletions', 'chess_chat_settings', 'chess_club_events', 'chess_club_messages', 'matches', 'profiles', 'schach_voice_files']);
    assert.equal(await count('public.individual_tournament_pairings WHERE event_id=$1', [event]), 1, 'the pairing stays');

    // No text or JSON value anywhere still contains the old name or her words.
    const { rows } = await db.query("SELECT table_schema s,table_name t,column_name c FROM information_schema.columns JOIN information_schema.tables USING(table_schema,table_name) WHERE table_type='BASE TABLE' AND table_schema IN('public','private','spieler_admin') AND data_type IN('text','jsonb','character varying')");
    for (const { s, t: table, c } of rows) assert.equal(await count(`"${s}"."${table}" WHERE "${c}"::text ~* 'AnnaMuster|anna@|in Bochum|von Anna|Analyse von|Anna: Hallo'`), 0, table + '.' + c);

    // Written by a request that was authorised before: the database refuses it.
    for (const late of [() => db.query('INSERT INTO public.schach_voice_files(path) VALUES($1)', [room + '/' + anna + '/' + randomUUID() + '.webm']), () => join_(club, anna), () => message(club, anna, 'zu spaet'), () => db.query("INSERT INTO public.chessaz_feedback(user_id,body) VALUES($1,'zu spaet')", [anna]),
      () => db.query('INSERT INTO public.chess_chat_settings(user_id,dm_policy,hide_games) VALUES($1,$2,false) ON CONFLICT (user_id) DO UPDATE SET hide_games=false', [anna, 'all'])]) await assert.rejects(late(), { code: 'ACDEL' });
    const complete = async () => (await one('SELECT public.complete_account_deletion($1) ok', [anna])).ok;
    assert.equal(await complete(), false, 'sign-in data and files are still there');
    await db.query('UPDATE auth.users SET deleted_at=now() WHERE id=$1', [anna]); assert.equal(await complete(), false, 'files are still there');
    await db.query("DELETE FROM public.schach_voice_files WHERE expires_at<=now()"); assert.equal(await complete(), true); assert.equal(await complete(), true, 'repeatable');
    assert.equal(await count('private.account_deletions WHERE user_id=$1 AND finished_at IS NOT NULL', [anna]), 1);
    assert.equal(await count("public.chess_club_messages WHERE body='zu spaet'") + await count("public.chessaz_feedback WHERE user_id=$1", [anna]) + await count('public.chess_club_members WHERE user_id=$1', [anna]), 0);
    assert.equal((await one('SELECT username FROM public.profiles WHERE id=$1', [anna])).username, profile.username, 'repeatable');
    assert.equal((await one("SELECT public.username_available('AnnaMuster') ok")).ok, true);
  });

  await t.test('refusals leave the account untouched', async () => {
    const [carl, dora] = [await player('CarlCarl'), await player('DoraDora')];
    const state = { userIds: { w: carl, b: dora }, initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: [], whiteTimeMs: 180000, blackTimeMs: 180000, lastMoveTimestamp: Date.now(), startedAt: new Date().toISOString(), timeControl: '3+2', initialTime: 180, increment: 2, status: 'active', disconnects: { w: {}, b: {} } };
    const room = randomUUID();
    await db.query("INSERT INTO public.durable_games(room_id,match_id,owner_id,lease_until,last_request,state) VALUES($1,$2,$3,now()+interval '1 minute',$4,$5)", [room, randomUUID(), randomUUID(), randomUUID(), state]);
    for (const [id, name_] of [[carl, 'CarlCarl'], [dora, 'DoraDora']]) await assert.rejects(erase(id, name_), /active_game/);
    await db.query('DELETE FROM public.durable_games WHERE room_id=$1', [room]);
    await db.query("UPDATE public.chess_club_members SET role='member' WHERE club_id=$1", [club]); await join_(club, carl, 'admin');
    await assert.rejects(erase(carl, 'CarlCarl'), /manual_review/);
    await join_(club, dora, 'admin'); await erase(carl, 'CarlCarl');
    assert.equal(await count("public.profiles WHERE id=$1 AND role='deleted'", [carl]), 1);
    await assert.rejects(erase(randomUUID(), 'x'), /account_not_found/);
  });

  await t.test('an old access token can do nothing, an unfinished deletion is found', async () => {
    const [fay, gus] = [await player('FayFayFay'), await player('GusGusGus')]; await erase(fay, 'FayFayFay');
    const as = async (id, sql) => { await db.query('BEGIN'); try { await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]); await db.query('SET LOCAL ROLE authenticated'); await db.query(sql); } finally { await db.query('ROLLBACK'); } };
    await assert.rejects(as(fay, 'SELECT public.refuse_deleted_account()'), /account_deleted/);
    await as(gus, 'SELECT public.refuse_deleted_account()'); await as('', 'SELECT public.refuse_deleted_account()');
    await assert.rejects(as(gus, 'SELECT public.unfinished_account_deletions()'), { code: '42501' });
    const open = async () => (await db.query('SELECT * FROM public.unfinished_account_deletions()')).rows.find(row => row.user_id === fay);
    const closed = async id => (await one('SELECT public.account_is_closed($1) c', [id])).c;
    assert.deepEqual([await closed(fay), await closed(gus), await closed(randomUUID())], [true, false, false]);
    assert.equal((await db.query('SELECT * FROM public.unfinished_account_deletions($1)', [fay])).rows.some(row => row.user_id <= fay), false, 'next page');
    assert.deepEqual(await open(), { user_id: fay, auth_deleted: false });
    // The failed last step of the audit: the sign-in data is gone, the rest is not. It must stay on the list.
    await db.query('UPDATE auth.users SET deleted_at=now() WHERE id=$1', [fay]); assert.deepEqual(await open(), { user_id: fay, auth_deleted: true });
    await db.query('SELECT public.complete_account_deletion($1)', [fay]); assert.equal(await open(), undefined);
    await assert.rejects(db.query('SELECT public.complete_account_deletion($1)', [gus]), /no_deletion/);
  });

  await t.test('a new game and a deletion at the same moment: one waits for the other and is refused', async () => {
    const other = new Client({ connectionString: target.toString() }); await other.connect();
    try {
      const start = (client, w, b) => client.query("INSERT INTO public.durable_games(room_id,match_id,owner_id,lease_until,last_request,state) VALUES($1,$2,$3,now()+interval '1 minute',$4,$5)", [randomUUID(), randomUUID(), randomUUID(), randomUUID(),
        { userIds: { w, b }, initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: [], whiteTimeMs: 180000, blackTimeMs: 180000, lastMoveTimestamp: Date.now(), startedAt: new Date().toISOString(), timeControl: '3+2', initialTime: 180, increment: 2, status: 'active', disconnects: { w: {}, b: {} } }]);
      const waits = async promise => assert.equal(await Promise.race([promise.then(() => 'done', () => 'done'), new Promise(resolve => setTimeout(resolve, 200, 'waiting'))]), 'waiting');
      const [hal, ina, joe] = [await player('HalHalHal'), await player('InaInaIna'), await player('JoeJoeJoe')];
      // The game is first: the deletion waits and then sees it.
      await other.query('BEGIN'); await start(other, hal, ina); const late = erase(hal, 'HalHalHal'); late.catch(() => {}); await waits(late); await other.query('COMMIT');
      await assert.rejects(late, /active_game/);
      // The deletion is first: the game waits and is refused.
      await other.query('BEGIN'); await other.query('SELECT public.erase_account($1,$2)', [joe, 'JoeJoeJoe']); const game_ = start(db, joe, ina); game_.catch(() => {}); await waits(game_); await other.query('COMMIT');
      await assert.rejects(game_, { code: 'ACDEL' });
      // A tournament registration that was authorised before the deletion and waited for the event.
      const [kim, leo] = [await player('KimKimKim'), await player('LeoLeoLeo')], event = randomUUID();
      await db.query("INSERT INTO public.individual_tournament_drafts(id,organizer_id,name,starts_at,max_players) VALUES($1,$2,'Rapid',now()+interval '1 day',8)", [event, leo]);
      await db.query("INSERT INTO public.individual_tournament_events(id,status,round_no) VALUES($1,'registration',0)", [event]);
      const register = client => client.query("INSERT INTO public.individual_tournament_players(event_id,player_no,user_id,name) VALUES($1,1,$2,'KimKimKim')", [event, kim]);
      await other.query('BEGIN'); await other.query('SELECT public.erase_account($1,$2)', [kim, 'KimKimKim']); const entry = register(db); entry.catch(() => {}); await waits(entry); await other.query('COMMIT');
      await assert.rejects(entry, { code: 'ACDEL' }); assert.equal(await count("public.individual_tournament_players WHERE name='KimKimKim'"), 0);
      // Two admins of the community leave at the same moment: one of them has to stay.
      const [mia, noa] = [await player('MiaMiaMia'), await player('NoaNoaNoa')];
      await db.query("UPDATE public.chess_club_members SET role='member' WHERE club_id=$1", [club]); await join_(club, mia, 'admin'); await join_(club, noa, 'admin');
      await other.query('BEGIN'); await other.query('SELECT public.erase_account($1,$2)', [mia, 'MiaMiaMia']); const second = erase(noa, 'NoaNoaNoa'); second.catch(() => {}); await waits(second); await other.query('COMMIT');
      await assert.rejects(second, /manual_review/); assert.equal(await count("public.chess_club_members WHERE club_id=$1 AND role='admin'", [club]), 1);
    } finally { await other.end(); }
  });

  await t.test('only the server role can call it', async () => {
    const eve = await player('EveEveEve');
    for (const role of ['anon', 'authenticated']) {
      await db.query('BEGIN'); await db.query('SET LOCAL ROLE ' + role);
      await assert.rejects(erase(eve, 'EveEveEve'), { code: '42501' }); await db.query('ROLLBACK');
    }
    await db.query('BEGIN'); await db.query('SET LOCAL ROLE service_role'); await erase(eve, 'EveEveEve'); await db.query('SELECT public.complete_account_deletion($1)', [eve]); await db.query('SELECT * FROM public.unfinished_account_deletions()'); await db.query('COMMIT');
  });
});

test('every column that erase_account clears is also guarded against late writes', () => {
  const sql = readFileSync(join(dir, '20261229120000_account_deletion.sql'), 'utf8');
  for (const ref of cleared.filter(name => name !== 'username_backfill_log.user_id')) assert.ok(sql.includes(`.${ref}'`), ref);
});
