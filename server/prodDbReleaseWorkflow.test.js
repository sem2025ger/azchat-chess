'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { resolve } = require('node:path');
const { test } = require('node:test');

const root = resolve(__dirname, '..');
const workflow = readFileSync(resolve(root, '.github/workflows/prod-db-release.yml'), 'utf8');

test('Production DB workflow is manually dispatched, pinned and gated', () => {
  const trigger = workflow.match(/^on:\n([\s\S]*?)(?=^\S)/m)[1];
  assert.deepEqual([...trigger.matchAll(/^  ([a-z_]+):/gm)].map(m => m[1]), ['workflow_dispatch']);
  const jobs = workflow.split(/^jobs:\n/m)[1].split(/^  (?=backup_and_rehearse:|apply:)/m).filter(Boolean);
  assert.equal(jobs.length, 2);
  for (const job of jobs) {
    assert.match(job, /^    environment: production-db$/m);
    assert.match(job, /^    steps:\n      - name: Main ref guard\n        run: test "\$GITHUB_REF" = refs\/heads\/main/m);
  }
  const hash = workflow.match(/^  BUNDLE_SHA256: ([a-f0-9]{64})$/m)[1];
  const path = workflow.match(/^  BUNDLE: (\S+)$/m)[1];
  assert.equal(hash, createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex'));
  assert.doesNotMatch(workflow, /set\s+-x|\blatest\b/);
  const uses = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)];
  assert.ok(uses.length >= 3);
  for (const [, action] of uses) assert.match(action, /@[a-f0-9]{40}$/);
  const upload = [...workflow.matchAll(/uses: actions\/upload-artifact@/g)];
  assert.equal(upload.length, 1);
  assert.ok(workflow.indexOf('gpg --batch --pinentry-mode loopback --symmetric') < upload[0].index);
  assert.match(workflow, /path: \$\{\{ env\.WORK \}\}\/backup\.tar\.gpg/);
  assert.match(jobs[1], /if: inputs\.mode == 'apply' && inputs\.confirm == 'APPLY d72c7ca'/);
  assert.match(jobs[1], /needs: backup_and_rehearse/);
  assert.match(jobs[1], /APPLY_MODE: \$\{\{ inputs\.mode \}\}/);
  assert.match(jobs[1], /APPLY_CONFIRM: \$\{\{ inputs\.confirm \}\}/);
  assert.match(jobs[1], /test "\$APPLY_MODE" = apply && test "\$APPLY_CONFIRM" = 'APPLY d72c7ca'/);
  assert.ok(jobs[1].indexOf('Exact apply confirmation') < jobs[1].indexOf('Checkout'));
  let inRun = false;
  for (const line of workflow.split('\n')) {
    if (/^        run:/.test(line)) inRun = true;
    else if (/^ {0,8}\S/.test(line)) inRun = false;
    if (inRun) assert.doesNotMatch(line, /\$\{\{\s*secrets\./);
  }
});

test('Backup preserves and verifies the ChessAZ signup trigger omitted by the CLI', () => {
  const signupTrigger = readFileSync(resolve(root, 'scripts/prod-db/signup_trigger.sql'), 'utf8');
  assert.match(signupTrigger, /^BEGIN READ ONLY;$/m);
  assert.match(signupTrigger, /tgrelid = 'auth\.users'::regclass/);
  assert.match(signupTrigger, /tgenabled = 'O'/);
  assert.match(signupTrigger, /tgfoid = 'private\.handle_new_user\(\)'::regprocedure/);
  assert.match(signupTrigger, /pg_get_triggerdef\(oid\)/);
  assert.match(workflow, /signup_trigger >"\$WORK\/signup_trigger\.sql" 2>/);
  assert.match(workflow, /cat "\$WORK\/signup_trigger\.sql" >> "\$WORK\/schema\.sql"/);
  assert.match(workflow, /cmp -s "\$WORK\/signup_trigger\.sql" "\$WORK\/signup_trigger_restored\.sql"/);
  assert.ok(workflow.indexOf('Signup trigger restore mismatch') < workflow.indexOf('Restore PASS'));
});

test('Role settings are restored as the local superuser, never against production', () => {
  const run = (url, ...args) => {
    const bin = mkdtempSync(resolve(tmpdir(), 'prod-db-psql-'));
    try {
      writeFileSync(resolve(bin, 'docker'), '#!/bin/sh\nprintf "user=%s host=%s\\n" "$PGUSER" "$PGHOST"\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
      return spawnSync('bash', [resolve(root, 'scripts/prod-db/psql.sh'), ...args], { encoding: 'utf8', env: {
        PATH: `${bin}:${process.env.PATH}`, PGURL: url, PROJECT_REF: 'abc', PG_IMAGE: 'postgres:17', GITHUB_WORKSPACE: root, WORK: bin,
      } });
    } finally { rmSync(bin, { recursive: true, force: true }); }
  };
  const local = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  const production = 'postgresql://postgres.abc:secret@aws-0-eu.pooler.supabase.com:5432/postgres';
  const admin = run(local, '--local-admin', '-f', '/b/roles.sql');
  assert.equal(admin.status, 0, admin.stderr);
  assert.match(admin.stdout, /^user=supabase_admin host=127\.0\.0\.1$/m);
  assert.doesNotMatch(admin.stdout, /--local-admin/);
  assert.match(run(local, '-c', 'SELECT 1').stdout, /^user=postgres host=127\.0\.0\.1$/m);
  assert.match(run(production, '-c', 'SELECT 1').stdout, /^user=postgres\.abc /m);
  const refused = run(production, '--local-admin', '-f', '/b/roles.sql');
  assert.notEqual(refused.status, 0);
  assert.equal(refused.stdout, '');
  assert.deepEqual([...workflow.matchAll(/--local-admin.*$/gm)].map(match => match[0]),
    ['--local-admin -v VERBOSITY=sqlstate --single-transaction -f /b/roles.sql >"$WORK/restore_roles.out"']);
  assert.doesNotMatch(workflow.split(/^  apply:/m)[1], /--local-admin/);
});

test('Rehearsal skips only empty Supabase service tables', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'prod-db-skip-'));
  try {
    const source = resolve(dir, 'data.sql');
    const target = resolve(dir, 'rehearsal_data.sql');
    const kept = [
      'COPY "auth"."users" ("id", "note") FROM stdin;',
      '1\tCOPY "auth"."sessions" ("id") FROM stdin;',
      'COPY "auth"."sessions" ("id") FROM stdin;',
      '\\.',
      'COPY "public"."profiles" ("id") FROM stdin;',
      '\\.',
    ];
    const empty = ['COPY "auth"."custom_oauth_providers" ("id") FROM stdin;', '\\.'];
    writeFileSync(source, [...empty, ...kept, 'RESET ALL;', ''].join('\n'));
    const run = spawnSync('python3', [resolve(root, 'scripts/prod-db/skip_empty_service_tables.py'), source, target]);
    assert.equal(run.status, 0, String(run.stderr));
    assert.equal(readFileSync(target, 'utf8'), ['', '', ...kept, 'RESET ALL;', ''].join('\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.match(workflow, /tar -cf backup\.tar roles\.sql schema\.sql data\.sql counts_before\.tsv/);
});
