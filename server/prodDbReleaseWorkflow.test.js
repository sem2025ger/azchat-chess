'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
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
  assert.match(jobs[1], /if: inputs\.mode == 'apply' && inputs\.confirm == 'APPLY 266d5c8'/);
  assert.match(jobs[1], /needs: backup_and_rehearse/);
  assert.match(jobs[1], /APPLY_MODE: \$\{\{ inputs\.mode \}\}/);
  assert.match(jobs[1], /APPLY_CONFIRM: \$\{\{ inputs\.confirm \}\}/);
  assert.match(jobs[1], /test "\$APPLY_MODE" = apply && test "\$APPLY_CONFIRM" = 'APPLY 266d5c8'/);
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
