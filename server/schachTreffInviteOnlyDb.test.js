'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs'), { join } = require('node:path');
const { Client } = require('pg');
const url = process.env.DURABLE_TEST_DATABASE_URL, root = join(__dirname, '../supabase');
const legacy = ['20260713_completed_match_persistence_contract.sql', '20260725000000_bootstrap_production_schema.sql', '20260915000000_allow_timeout_termination_reason.sql'];
const stub = readFileSync(join(__dirname, 'prodCatchupBundle.test.js'), 'utf8').match(/const stub = `([\s\S]*?)`;/)[1];

test('Schach-Treff by invitation on the complete schema', { skip: !url, timeout: 60000 }, async t => {
  const target = new URL(url); assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && target.pathname.startsWith('/durable_test'), 'disposable loopback database');
  const admin = new Client({ connectionString: url }); await admin.connect(); const name = 'durable_test_' + randomUUID().replaceAll('-', ''); await admin.query('CREATE DATABASE ' + name); target.pathname = '/' + name;
  const db = new Client({ connectionString: target.toString() }); await db.connect();
  t.after(async () => { await db.end(); await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)'); await admin.end(); });
  await db.query(stub); await db.query('ALTER TABLE auth.users ADD COLUMN deleted_at timestamptz');
  for (const file of readdirSync(join(root, 'migrations')).filter(f => f.endsWith('.sql') && !legacy.includes(f)).sort()) await db.query(readFileSync(join(root, 'migrations', file), 'utf8'));
  const close = () => db.query(readFileSync(join(root, 'releases/schach_treff_invite_only.sql'), 'utf8')).catch(async error => { await db.query('ROLLBACK'); throw error; });
  const as = async (role, user, sql, args = []) => { await db.query('BEGIN'); try { await db.query('SET LOCAL ROLE ' + role); await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user ?? '']); const result = await db.query(sql, args); await db.query('COMMIT'); return result.rows; } catch (error) { await db.query('ROLLBACK'); throw error; } };
  const player = async username => { const id = randomUUID(); await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,$2,jsonb_build_object('username',$3::text))", [id, username + '@example.test', username]); return id; };
  const id = async slug => (await db.query('SELECT id FROM public.chess_clubs WHERE slug=$1', [slug])).rows[0].id;
  const [club, world] = [await id('chessaz-deutsch'), await id('world-chat')], [boss, helper, old, guest, stranger] = [await player('BossBoss'), await player('HelperOne'), await player('OldMember'), await player('GuestOne'), await player('StrangerOne')];
  const enter = (user, room) => as('authenticated', user, "INSERT INTO public.chess_club_members(club_id,user_id,role) VALUES($1,$2,'member')", [room, user]);
  const invite = user => as('authenticated', user, 'SELECT public.create_club_invite($1) token', [club]).then(rows => rows[0].token);
  const redeem = (user, token) => as('authenticated', user, 'SELECT public.join_club_by_invite($1) room', [token]).then(rows => rows[0].room);
  const sees = async (role, user, room = club) => ({ room: (await as(role, user, 'SELECT id FROM public.chess_clubs WHERE id=$1', [room])).length,
    ...(role === 'anon' ? {} : { members: (await as(role, user, 'SELECT user_id FROM public.chess_club_members WHERE club_id=$1', [room])).length, messages: (await as(role, user, 'SELECT id FROM public.chess_club_messages WHERE club_id=$1', [room])).length }) });

  // Open, as today: everybody may join, links are neither needed nor possible.
  await enter(old, club); await enter(boss, club); await enter(helper, club); await as('authenticated', old, "INSERT INTO public.chess_club_messages(club_id,author_id,body) VALUES($1,$2,'Hallo')", [club, old]);
  await assert.rejects(close(), /no admin yet/); assert.equal((await db.query('SELECT is_open FROM public.chess_clubs WHERE id=$1', [club])).rows[0].is_open, true);
  await db.query("UPDATE public.chess_club_members SET role=CASE user_id WHEN $1 THEN 'admin' WHEN $2 THEN 'moderator' ELSE role END WHERE club_id=$3", [boss, helper, club]);
  await assert.rejects(invite(boss), /not_allowed/); await close(); await close();

  // Closed: a stranger gets nothing, members notice nothing, World Chat is open.
  assert.deepEqual(await sees('authenticated', stranger), { room: 0, members: 0, messages: 0 }); assert.deepEqual(await sees('anon', null), { room: 0 });
  await assert.rejects(enter(stranger, club), { code: '42501' }); assert.deepEqual(await sees('authenticated', old), { room: 1, members: 3, messages: 1 });
  await as('authenticated', old, "INSERT INTO public.chess_club_messages(club_id,author_id,body) VALUES($1,$2,'Weiter')", [club, old]);
  await enter(stranger, world); assert.equal((await sees('authenticated', stranger, world)).room, 1);
  for (const user of [old, stranger]) await assert.rejects(invite(user), /not_allowed/);
  await db.query("UPDATE public.chess_club_members SET role='admin' WHERE club_id=$1 AND user_id=$2", [world, stranger]);
  await assert.rejects(as('authenticated', stranger, 'SELECT public.create_club_invite($1)', [world]), /not_allowed/);

  const token = await invite(boss); assert.equal(await redeem(guest, token), club); assert.equal((await sees('authenticated', guest)).messages, 2); assert.equal(await redeem(guest, token), club, 'a second click is harmless');
  assert.match(await invite(helper), /^[0-9a-f]{32}$/);
  await assert.rejects(as('authenticated', helper, 'SELECT public.revoke_club_invites($1)', [club]), /not_allowed/);
  await as('authenticated', boss, 'SELECT public.revoke_club_invites($1)', [club]); await assert.rejects(redeem(stranger, token), /invite_expired/); assert.equal((await sees('authenticated', guest)).room, 1, 'members stay');
  await assert.rejects(redeem(stranger, 'f'.repeat(32)), /invite_invalid/);

  // Private rooms keep their links.
  const room = (await as('authenticated', old, "SELECT public.create_club_room('Privat') id"))[0].id;
  assert.match((await as('authenticated', old, 'SELECT public.create_club_invite($1) token', [room]))[0].token, /^[0-9a-f]{32}$/); await as('authenticated', old, 'SELECT public.revoke_club_invites($1)', [room]);
  assert.equal((await db.query("SELECT has_function_privilege('anon','public.create_club_invite(uuid)','EXECUTE') OR has_function_privilege('anon','public.revoke_club_invites(uuid)','EXECUTE') OR has_function_privilege('authenticated','private.invites_allowed(text,text,boolean)','EXECUTE') open")).rows[0].open, false);
});
