'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { isolatedPostgres } = require('./test-support/durablePostgres.cjs');

const url = process.env.DURABLE_TEST_DATABASE_URL;
test('Voice review RLS', { timeout: 30000 }, async (t) => {
  const db = await isolatedPostgres(url);
  t.after(() => db.close());
  const [alice, bob, carol, dave, outsider] = Array.from({ length: 5 }, randomUUID);

  async function as(role, user, sql, args = []) {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ' + role);
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user ?? '']);
      const result = await client.query(sql, args);
      await client.query('COMMIT');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  const authed = (user, sql, args) => as('authenticated', user, sql, args);
  const rpc = (user, fn, args) =>
    authed(
      user,
      'SELECT * FROM public.' + fn + '(' + args.map((_, i) => '$' + (i + 1)).join(',') + ')',
      args,
    );
  const denied = (error) => error.code === '42501';

  await db.pool.query(`
    ALTER TABLE public.profiles ADD COLUMN username text;
    CREATE SCHEMA extensions;
    CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const [id, name] of [
    [alice, 'Alice'],
    [bob, 'Bob'],
    [carol, 'Carol'],
    [dave, 'Dave'],
    [outsider, 'Olaf'],
  ]) {
    await db.pool.query('INSERT INTO public.profiles(id,username) VALUES($1,$2)', [id, name]);
  }
  for (const file of [
    '20261021000000_chessaz_deutsch_community_foundation.sql',
    '20261026140945_schach_treff_challenges.sql',
    '20261026142707_schach_treff_private_rooms.sql',
    '20261026145050_schach_treff_summary_and_challenge_recovery.sql',
    '20261026145100_schach_treff_invite_limits.sql',
    '20261105154705_schach_treff_moderation.sql',
    '20261112050000_schach_treff_v2_reactions_threads_feedback.sql',
    '20261112070000_schach_treff_v2_stage2_dm_positions_results.sql',
  ])
    await db.pool.query(readFileSync(join(__dirname, '../supabase/migrations', file), 'utf8'));

  const [{ id: general }] = (
    await db.pool.query("SELECT id FROM public.chess_clubs WHERE slug='chessaz-deutsch'")
  ).rows;
  for (const user of [alice, bob, carol, dave]) {
    await db.pool.query('insert into public.chess_club_members(club_id,user_id) values($1,$2)', [
      general,
      user,
    ]);
  }
  await db.pool.query(`
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text primary key);
    grant usage on schema storage to authenticated,anon;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
    alter table storage.objects enable row level security;
  `);
  const sql = readFileSync(
    join(__dirname, '../supabase/migrations/20261215010000_schach_treff_voice_review.sql'),
    'utf8',
  );
  await db.pool.query(sql);
  await db.pool.query(sql);
  // Other permissive policies must not undo the private bucket's checks.
  await db.pool.query(`
    create policy fixture_other_bucket on storage.objects to authenticated,anon using (true) with check (true);
    insert into storage.objects values ('other-bucket','fixtures/unchanged');
  `);
  assert.deepEqual(await as('anon', null, "select name from storage.objects where bucket_id='other-bucket'"), [
    { name: 'fixtures/unchanged' },
  ]);
  assert.deepEqual(await authed(outsider, "select name from storage.objects where bucket_id='other-bucket'"), [
    { name: 'fixtures/unchanged' },
  ]);
  const path = general + '/' + alice + '/' + randomUUID() + '.webm';
  const voice = {
    audio_path: path,
    start_fen: require('chess.js').DEFAULT_POSITION,
    moves: [],
    duration_ms: 2300,
    mime: 'audio/webm;codecs=opus',
  };
  await as('service_role', null, 'insert into public.schach_voice_files(path) values ($1)', [path]);
  const insert = (u) => authed(u, "insert into storage.objects values ('schach-treff-voice',$1)", [path]);
  await assert.rejects(insert(bob), denied);
  await assert.rejects(insert(outsider), denied);
  await insert(alice);
  const post =
    "insert into public.chess_club_messages(club_id,author_id,kind,body,voice) values ($1,$2,'voice','🎙',$3) returning id";
  await assert.rejects(authed(alice, post, [general, alice, voice]), denied);
  const [{ id }] = await as('service_role', null, post, [general, alice, voice]);
  // Two API workers can race with the same message key and separate reservations.
  const secondPath = general + '/' + alice + '/' + randomUUID() + '.webm';
  await as('service_role', null, 'insert into public.schach_voice_files(path) values ($1)', [secondPath]);
  await assert.rejects(as('service_role', null,
    "insert into public.chess_club_messages(id,club_id,author_id,kind,body,voice) values ($1,$2,$3,'voice','🎙',$4)",
    [id, general, alice, { ...voice, audio_path: secondPath }]), error => error.code === '23505');
  const reservation = await db.pool.query(
    'select published, expires_at is not null as pending from public.schach_voice_files where path=$1', [secondPath]);
  assert.deepEqual(reservation.rows, [{ published: false, pending: true }]);
  const read = (u) => authed(u, "select name from storage.objects where bucket_id='schach-treff-voice'");
  assert.deepEqual(await read(bob), [{ name: path }]);
  assert.deepEqual(await read(outsider), []);
  assert.deepEqual(await as('anon', null, "select name from storage.objects where bucket_id='schach-treff-voice'"), []);
  assert.deepEqual(await authed(alice, "update storage.objects set name='renamed' where name=$1 returning name", [path]), []);
  assert.deepEqual(await authed(bob, "delete from storage.objects where bucket_id='schach-treff-voice' returning name"), []);
  await rpc(bob, 'report_club_message', [id, 'other']);
  await db.pool.query("update public.chess_club_members set role='moderator' where user_id=$1", [carol]);
  await db.pool.query('update public.chess_club_messages set hidden_at=now() where id=$1', [id]);
  assert.deepEqual(await read(bob), []);
  assert.deepEqual(await read(carol), [{ name: path }]);
  await db.pool.query('update public.chess_club_messages set hidden_at=null where id=$1', [id]);
  // Roll back Storage deletions so the soft-delete path is exercised with a real row.
  for (const user of [alice, carol]) {
    const client = await db.pool.connect();
    try {
      await client.query('begin;set local role authenticated');
      await client.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
      assert.deepEqual((await client.query("delete from storage.objects where bucket_id='schach-treff-voice' returning name")).rows, [
        { name: path },
      ]);
    } finally {
      await client.query('rollback');
      client.release();
    }
  }

  await rpc(alice, 'delete_club_message', [id]);
  assert.deepEqual(await read(bob), []);
  assert.deepEqual(await read(carol), []);
  assert.deepEqual(await authed(bob, 'select voice from public.chess_club_messages where id=$1', [id]), [
    { voice: null },
  ]);
  assert.equal(
    (await db.pool.query('select path from public.schach_voice_files where expires_at<=now()')).rows[0].path,
    path,
  );
  const [{ create_club_room: privateRoom }] = await rpc(alice, 'create_club_room', ['Voice lifecycle fixture']);
  const roomPath = privateRoom + '/' + alice + '/' + randomUUID() + '.webm';
  await as('service_role', null, 'insert into public.schach_voice_files(path) values ($1)', [roomPath]);
  await authed(alice, "insert into storage.objects values ('schach-treff-voice',$1)", [roomPath]);
  const [{ id: roomMessage }] = await as('service_role', null, post, [
    privateRoom, alice, { ...voice, audio_path: roomPath },
  ]);
  assert.deepEqual(await read(alice), [{ name: roomPath }]);
  await assert.rejects(rpc(bob, 'clear_club_chat', [privateRoom]), denied);
  await rpc(alice, 'clear_club_chat', [privateRoom]);
  assert.deepEqual(await read(alice), []);
  assert.deepEqual(await authed(alice, 'select voice from public.chess_club_messages where id=$1', [roomMessage]), [
    { voice: null },
  ]);
  assert.deepEqual(
    (await db.pool.query('select path from public.schach_voice_files where path=$1 and expires_at<=now()', [roomPath])).rows,
    [{ path: roomPath }],
  );

});
