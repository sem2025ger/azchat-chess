'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const { Client } = require('pg');

const root = resolve(__dirname, '..');
const generator = resolve(root, 'supabase/releases/buildProdCatchup.cjs');
const bundle = readFileSync(resolve(root, 'supabase/releases/prod_catchup_d72c7ca.sql'));
const sql = bundle.toString('utf8');
const readMigration = file => readFileSync(resolve(root, 'supabase/migrations', file), 'utf8');
// Execute the same query as psql, using a driver parameter for its baseline variable.
const historyScript = readFileSync(resolve(root, 'scripts/prod-db/verify_catchup.sql'), 'utf8');
const historyCheck = historyScript
  .match(/^WITH additions[\s\S]+?(?=^\\gset)/m)[0]
  .replace(":'baseline_json'", '$1');
const connectionString = process.env.DURABLE_TEST_DATABASE_URL;
const databaseTest = { skip: connectionString === undefined, timeout: 60000 };
const historyInsert = 'INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES';
const schemas = ['private', 'public', 'spieler_admin', 'supabase_migrations'];

// Independently enumerated from git ls-tree at d72c7ca, not from generator output.
const baseline = [
  '20261015232121_production_bootstrap_private_trigger.sql',
  '20261015232213_add_fk_covering_indexes.sql',
  '20261015232736_restrict_browser_table_privileges.sql',
  '20261021000000_chessaz_deutsch_community_foundation.sql',
  '20261022004847_chessaz_deutsch_tournament_calendar.sql',
  '20261025164000_schach_treff_private_usernames.sql',
];
const legacy = [
  '20260713_completed_match_persistence_contract.sql',
  '20260725000000_bootstrap_production_schema.sql',
  '20260915000000_allow_timeout_termination_reason.sql',
];
const selected = [
  '20261019215514_durable_active_games.sql',
  '20261025173000_schach_treff_username_available.sql',
  '20261025184000_schach_treff_pinned_message.sql',
  '20261026140945_schach_treff_challenges.sql',
  '20261026142707_schach_treff_private_rooms.sql',
  '20261026145050_schach_treff_summary_and_challenge_recovery.sql',
  '20261026145100_schach_treff_invite_limits.sql',
  '20261026184317_spieler_v1.sql',
  '20261026201936_spieler_review_privacy.sql',
  '20261026210344_spieler_hide_abuse_limits.sql',
  '20261026224500_clubs_nrw_v1.sql',
  '20261027001000_spieler_clubs_nrw_fk.sql',
  '20261027003816_spieltag_v1.sql',
  '20261027015306_vorbereitung_v1.sql',
  '20261027024137_vorbereitung_names_v1.sql',
  '20261105154705_schach_treff_moderation.sql',
  '20261105221809_team_tournaments_m1.sql',
  '20261106034400_team_tournaments_m3_foundation.sql',
  '20261111030000_team_tournaments_open_create.sql',
  '20261112050000_schach_treff_v2_reactions_threads_feedback.sql',
  '20261112070000_schach_treff_v2_stage2_dm_positions_results.sql',
  '20261122230000_team_tournaments_online_foundation.sql',
  '20261122233000_team_tournaments_online_play.sql',
  '20261124045000_individual_tournament_drafts.sql',
  '20261124060000_individual_tournament_lifecycle.sql',
  '20261214230000_world_chat_room.sql',
  '20261215010000_schach_treff_voice_review.sql',
  '20261216010000_klubbrett.sql',
];
// CREATE TABLE targets from those 28 source files, in catalog-name order.
const expectedTables = [
  'private.team_tournament_m3_create_requests',
  'public.chess_chat_settings',
  'public.chess_club_challenges',
  'public.chess_club_invites',
  'public.chess_club_message_reactions',
  'public.chess_club_message_reports',
  'public.chess_club_read_state',
  'public.chess_user_blocks',
  'public.chessaz_feedback',
  'public.clubs_nrw',
  'public.clubs_nrw_calendar',
  'public.clubs_nrw_duels',
  'public.clubs_nrw_league_rows',
  'public.clubs_nrw_members',
  'public.clubs_nrw_roles',
  'public.clubs_nrw_room_links',
  'public.durable_games',
  'public.individual_tournament_drafts',
  'public.individual_tournament_events',
  'public.individual_tournament_pairings',
  'public.individual_tournament_players',
  'public.kb_days',
  'public.kb_entries',
  'public.kb_players',
  'public.kb_seasons',
  'public.kb_solves',
  'public.schach_voice_files',
  'public.spieler_broadcast_games',
  'public.spieler_claims',
  'public.spieler_opt_out',
  'public.spieler_players',
  'public.spieler_twic_games',
  'public.spieltag_boards',
  'public.spieltag_matches',
  'public.spieltag_team_members',
  'public.spieltag_teams',
  'public.team_tournament_board_results',
  'public.team_tournament_m3_action_audit',
  'public.team_tournament_m3_board_reports',
  'public.team_tournament_m3_board_states',
  'public.team_tournament_m3_config',
  'public.team_tournament_m3_entries',
  'public.team_tournament_m3_invites',
  'public.team_tournament_m3_lineups',
  'public.team_tournament_m3_online_boards',
  'public.team_tournament_m3_revision_lineups',
  'public.team_tournament_matches',
  'public.team_tournament_organizers',
  'public.team_tournament_result_audit',
  'public.team_tournament_roles',
  'public.team_tournament_rounds',
  'public.team_tournament_rulesets',
  'public.team_tournament_teams',
  'public.team_tournaments',
  'spieler_admin.review_events',
];
const versionName = file => {
  const [version, ...name] = file.slice(0, -4).split('_');
  return { version, name: name.join('_') };
};

// As in durablePostgres.cjs, cluster-wide concurrent CREATE ROLE can raise
// duplicate_object or unique_violation. Do not remove these shared test roles.
const stub = `
DO $$ BEGIN
  BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
  BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
  BEGIN CREATE ROLE service_role BYPASSRLS; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
  IF NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role') THEN
    ALTER ROLE service_role BYPASSRLS;
  END IF;
END $$;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  raw_user_meta_data jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);
CREATE TABLE auth.identities (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.role', true), '')
$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;
GRANT USAGE ON SCHEMA auth, extensions TO anon, authenticated, service_role;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
CREATE TABLE storage.objects (bucket_id text, name text PRIMARY KEY);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations (
  version text PRIMARY KEY, name text, statements text[]
);
`;

function localDatabaseUrl() {
  let url;
  try { url = new URL(connectionString); } catch { /* Fail without echoing the URL. */ }
  // Reject query parameters: pg may use them to override the validated host/database.
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)
      || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || !/^\/durable_test[A-Za-z0-9_]*$/.test(url.pathname)
      || url.search || url.hash) {
    throw new Error('Disposable loopback durable_test database required');
  }
  return url;
}

function dbError(file, error) {
  return new Error(`${file}: SQLSTATE ${error.code ?? 'unknown'}: ${error.message}`, { cause: error });
}

async function withBaseline(t, run) {
  const url = localDatabaseUrl();
  const clientFor = u => new Client({
    connectionString: u.toString(),
    connectionTimeoutMillis: 5000,
  });
  const admin = clientFor(url);
  const name = 'durable_test_catchup_' + randomUUID().replaceAll('-', '');
  let client, created = false;
  t.after(async () => {
    try {
      try { await client?.end(); } finally {
        if (created) {
          const deadline = Date.now() + 5000;
          while ((await admin.query('SELECT 1 FROM pg_stat_activity WHERE datname = $1', [name])).rowCount) {
            if (Date.now() >= deadline) throw new Error('Isolated test database connections did not close');
            await delay(25);
          }
          await admin.query('DROP DATABASE ' + name);
        }
      }
    } finally { await admin.end(); }
  });

  await admin.connect();
  await admin.query('CREATE DATABASE ' + name);
  created = true;
  url.pathname = '/' + name;
  client = clientFor(url);
  await client.connect();
  await client.query(stub);
  for (const [i, file] of baseline.entries()) {
    try { await client.query(readMigration(file)); }
    catch (error) { throw dbError(file, error); }
    const { version, name } = versionName(file);
    // Three deliberately synthetic alias versions, not production version claims.
    await client.query(
      'INSERT INTO supabase_migrations.schema_migrations VALUES ($1, $2, $3)',
      [i < 3 ? `2000010100000${i}` : version, name, ['baseline sentinel']],
    );
  }
  await run(client);
}

const markers = [...sql.matchAll(/^-- ===== migration ([^\n]+) =====$/gm)];

async function applyBundle(client) {
  try {
    // No values or prepared-statement name: pg sends one simple-protocol Query.
    await client.query(sql);
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.message.startsWith('PREFLIGHT:')) throw dbError('preflight', error);
    const index = error.position ? [...sql].slice(0, Number(error.position) - 1).join('').length : -1;
    const historyIndex = sql.indexOf(historyInsert);
    if (index >= historyIndex) throw dbError('history/commit', error);
    const marker = markers.findLast(entry => entry.index <= index);
    if (marker) throw dbError(marker[1], error);

    if (!error.position) {
      // Some PostgreSQL DDL errors omit a position. Replay increasing prefixes
      // only on this disposable DB, with no history INSERT or COMMIT.
      for (let i = 0; i < markers.length; i++) {
        const prefix = sql.slice(0, markers[i + 1]?.index ?? historyIndex);
        try { await client.query(prefix); }
        catch (cause) {
          if (cause.code === error.code && cause.message === error.message) throw dbError(markers[i][1], error);
          throw dbError('bundle (diagnostic replay diverged at ' + markers[i][1] + ')', error);
        } finally { await client.query('ROLLBACK'); }
      }
    }
    throw dbError('bundle preflight/history or unidentified statement', error);
  }
}

async function tables(client) {
  const { rows } = await client.query(`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p')`, [schemas]);
  return rows.map(({ name }) => name).sort();
}

async function history(client) {
  const { rows } = await client.query(
    'SELECT version, name, statements FROM supabase_migrations.schema_migrations ORDER BY version');
  return rows;
}

async function snapshot(client) {
  const { rows: counts } = await client.query(`
    SELECT n.nspname, count(*)::int AS objects
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = ANY($1) GROUP BY n.nspname ORDER BY n.nspname`, [schemas]);
  return { counts, history: await history(client) };
}

async function clubs(client) {
  return (await client.query('SELECT to_jsonb(c) AS club FROM public.chess_clubs c ORDER BY slug')).rows.map(row => row.club);
}

async function expectApplied(client, beforeTables, beforeHistory) {
  const after = await tables(client);
  assert.deepEqual(after.filter(name => !beforeTables.includes(name)), expectedTables);
  assert.ok(after.includes('private.username_backfill_log'));
  const { rows } = await client.query(`
    SELECT to_regprocedure('public.durable_game_transition(text,uuid,uuid,uuid,bigint,bigint,uuid,jsonb)') IS NOT NULL AS present`);
  assert.equal(rows[0].present, true);
  const entries = [...beforeHistory, ...[...legacy, ...selected].map(file => ({
    ...versionName(file), statements: null,
  }))].sort((a, b) => a.version.localeCompare(b.version));
  assert.deepEqual(await history(client), entries);
}

test('A. Generator is current', () => {
  const generate = () => execFileSync(process.execPath, [generator, '--stdout']);
  const first = generate();
  assert.deepEqual(generate(), first);
  assert.deepEqual(first, bundle);
  assert.equal(selected.length, 28);
  assert.deepEqual(markers.map(entry => entry[1]), selected);
  assert.equal(expectedTables.length, 55);
  assert.deepEqual(sql.match(/^[ \t]*(?:BEGIN|COMMIT|ROLLBACK)[ \t]*;/gim), ['BEGIN;', 'COMMIT;']);
  assert.match(sql, /^(?:--[^\n]*\n)+BEGIN;\nSET LOCAL lock_timeout = '10s';\n/);
  assert.ok(sql.endsWith('\nCOMMIT;\n'));
  assert.ok(!sql.includes('\r'));
});

test('B. Bundle applies', databaseTest, t => withBaseline(t, async client => {
  const beforeTables = await tables(client);
  const beforeHistory = await history(client);
  const beforeClubs = (await clubs(client)).map(club => club.slug);
  await applyBundle(client);
  await expectApplied(client, beforeTables, beforeHistory);
  // The release workflow expects exactly this one additional row in an existing table.
  assert.deepEqual((await clubs(client)).map(club => club.slug).filter(slug => !beforeClubs.includes(slug)), ['world-chat']);
  assert.equal((await clubs(client)).length, beforeClubs.length + 1);
  const { rows: [bucket] } = await client.query("SELECT public FROM storage.buckets WHERE id = 'schach-treff-voice'");
  assert.equal(bucket.public, false);
}));

test('C. Repeat is safe', databaseTest, t => withBaseline(t, async client => {
  await applyBundle(client);
  const before = await snapshot(client);
  await assert.rejects(client.query(sql), {
    code: 'P0001', message: /PREFLIGHT:.*public\.durable_games/,
  });
  await client.query('ROLLBACK');
  assert.deepEqual(await snapshot(client), before);
}));

test('D. Failure is atomic', databaseTest, t => withBaseline(t, async client => {
  const before = await snapshot(client);
  const beforeTables = await tables(client);
  assert.equal(sql.split(historyInsert).length, 2);
  const broken = sql.replace(historyInsert, 'SELECT 1/0;\n' + historyInsert);
  await assert.rejects(client.query(broken), { code: '22012', message: /division by zero/ });
  await client.query('ROLLBACK');
  assert.deepEqual(await snapshot(client), before);
  assert.deepEqual(await tables(client), beforeTables);
  await applyBundle(client);
  await expectApplied(client, beforeTables, before.history);
}));

test('Release transaction freezes, rolls back and verifies before commit', databaseTest, t => withBaseline(t, async client => {
  const before = await snapshot(client);
  const beforeTables = await tables(client);
  const work = mkdtempSync(resolve(tmpdir(), 'chessaz-catchup-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const bodyPath = resolve(work, 'catchup-body.sql');
  const body = execFileSync(process.execPath, [generator, '--transaction-body'], { encoding: 'utf8' });
  writeFileSync(bodyPath, body);

  function runTransaction(commit = false) {
    const result = spawnSync('psql', [
      '-Xwq', '-v', 'VERBOSITY=verbose', '-v', 'bundle_body=' + bodyPath,
      ...(commit ? ['-v', 'commit_catchup=on'] : []),
      '-f', resolve(root, 'scripts/prod-db/catchup_transaction.sql'),
    ], {
      env: {
        ...process.env,
        PGHOST: client.host,
        PGPORT: String(client.port),
        PGUSER: client.user,
        PGPASSWORD: client.password,
        PGDATABASE: client.database,
        PGCONNECT_TIMEOUT: '5',
      },
      encoding: 'utf8',
      timeout: 15000,
    });
    if (result.error) throw result.error;
    return result;
  }

  await client.query('BEGIN; LOCK TABLE auth.identities IN ROW EXCLUSIVE MODE;');
  try {
    const blocked = runTransaction();
    assert.equal(blocked.status, 3, blocked.stderr);
    assert.match(blocked.stderr, /55P03/);
  } finally { await client.query('ROLLBACK'); }

  const dryRun = runTransaction();
  assert.equal(dryRun.status, 0, dryRun.stderr);
  assert.deepEqual(await snapshot(client), before);
  assert.deepEqual(await tables(client), beforeTables);

  writeFileSync(bodyPath, body + "UPDATE supabase_migrations.schema_migrations SET name = 'wrong' WHERE version = '20260713';\n");
  const failed = runTransaction(true);
  assert.equal(failed.status, 3, failed.stderr);
  assert.match(failed.stderr, /Migration history differs from the original six rows and 31 expected pairs/);
  assert.deepEqual(await snapshot(client), before);
  assert.deepEqual(await tables(client), beforeTables);

  writeFileSync(bodyPath, body);
  const applied = runTransaction(true);
  assert.equal(applied.status, 0, applied.stderr);
  await expectApplied(client, beforeTables, before.history);
}));

test('E. Legacy guard', databaseTest, t => withBaseline(t, async client => {
  await assert.rejects(client.query(readMigration(legacy[0])), {
    code: '42710', message: /constraint "matches_result_allowed_check" for relation "matches" already exists/,
  });
}));

async function verifyHistory(client, original = []) {
  const { rows: [result] } = await client.query(historyCheck, [JSON.stringify(original)]);
  return result;
}

test('F. Migration history validation checks exact pairs and original rows', databaseTest, t => withBaseline(t, async client => {
  // psql executes these statements only on failure, so validate the error paths too.
  const failStatements = historyScript.split('\n').filter(line => line.trimStart().startsWith('DO '));
  assert.equal(failStatements.length, 3);
  for (const statement of failStatements) {
    await assert.rejects(client.query(statement), { code: 'P0001' });
  }
  const historyTable = 'supabase_migrations.schema_migrations';
  const captured = await verifyHistory(client);
  assert.equal(captured.baseline_ok, true);
  assert.equal(captured.history_json.length, 6);
  const original = captured.history_json;
  const [first, second] = original;
  const newPair = versionName(selected[0]);

  async function withChangedHistory(statement, params, check) {
    await client.query('BEGIN');
    try {
      await client.query(statement, params);
      await check();
    } finally {
      await client.query('ROLLBACK');
    }
  }

  await t.test('rejects a baseline with a bundle version even when the count is six', async () => {
    await withChangedHistory(
      'UPDATE ' + historyTable + ' SET version = $1 WHERE version = $2',
      [newPair.version, first.version],
      async () => assert.equal((await verifyHistory(client)).baseline_ok, false),
    );
  });

  await applyBundle(client);
  const applied = await verifyHistory(client, original);
  assert.equal(applied.history_ok, true);
  assert.equal(applied.tables_ok, true);
  assert.equal(applied.history_json.length, 37);

  const invalid = [
    ['incorrect new name',
      'SET name = $1 WHERE version = $2', ['incorrect_name', newPair.version], 37],
    ['correct new name under an incorrect version',
      'SET version = $1 WHERE version = $2', ['19990101000000', newPair.version], 37],
    ['swapped original names',
      'SET name = CASE version WHEN $1 THEN $3 ELSE $4 END WHERE version IN ($1, $2)',
      [first.version, second.version, second.name, first.name], 37],
    ['changed statements on an original record',
      "SET statements = ARRAY['changed'] WHERE version = $1", [first.version], 37],
  ];

  for (const [label, update, params, count] of invalid) {
    await t.test('rejects ' + label, async () => {
      await withChangedHistory('UPDATE ' + historyTable + ' ' + update, params, async () => {
        const result = await verifyHistory(client, original);
        assert.equal(result.history_json.length, count);
        assert.equal(result.history_ok, false);
      });
    });
  }

  await t.test('rejects a missing pair', async () => {
    await withChangedHistory('DELETE FROM ' + historyTable + ' WHERE version = $1', [newPair.version], async () => {
      const result = await verifyHistory(client, original);
      assert.equal(result.history_json.length, 36);
      assert.equal(result.history_ok, false);
    });
  });

  await t.test('rejects an unexpected extra pair', async () => {
    await withChangedHistory(
      'INSERT INTO ' + historyTable + ' (version, name) VALUES ($1, $2)', ['19990101000000', 'extra_history'],
      async () => {
        const result = await verifyHistory(client, original);
        assert.equal(result.history_json.length, 38);
        assert.equal(result.history_ok, false);
      },
    );
  });
}));
