import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/utils/guestEntry.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { guestEntryOpen, enterAsGuest, visibleSince } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

const qa = 'https://iukmpcytsuofqhxsumbu.supabase.co';
const production = 'https://kmwfvvliundhuovoakoa.supabase.co';
const until = '2026-12-30T00:00:00+01:00';
const during = Date.parse('2026-12-29T12:00:00Z');

test('guest entry is off by default, after its end and outside the QA database', () => {
  assert.equal(guestEntryOpen(until, qa, during), true);
  assert.equal(guestEntryOpen(undefined, qa, during), false);
  assert.equal(guestEntryOpen('', qa, during), false);
  assert.equal(guestEntryOpen('soon', qa, during), false);
  assert.equal(guestEntryOpen(until, production, during), false);
  assert.equal(guestEntryOpen(until, undefined, during), false);
  assert.equal(guestEntryOpen(until, qa, Date.parse(until)), false);
});

function client(signIn) {
  const calls = { signIn: 0, inserts: [] };
  return { calls, auth: { signInAnonymously: async () => { calls.signIn++; return signIn; } },
    from: table => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'club' }, error: null }) }) }),
      insert: async row => { calls.inserts.push([table, row]); return { error: null }; },
    }) };
}

test('two simultaneous entries create one guest, who joins Schach-Treff as a member', async () => {
  const c = client({ data: { user: { id: 'g1' } }, error: null });
  assert.deepEqual(await Promise.all([enterAsGuest(c), enterAsGuest(c)]), [true, true]);
  assert.equal(c.calls.signIn, 1);
  assert.deepEqual(c.calls.inserts, [['chess_club_members', { club_id: 'club', user_id: 'g1', role: 'member' }]]);
});

test('a refused guest sign-in reports failure and writes nothing', async () => {
  const c = client({ data: { user: null }, error: { message: 'Anonymous sign-ins are disabled' } });
  assert.equal(await enterAsGuest(c), false);
  assert.equal(c.calls.inserts.length, 0);
});

test('chat history is cut only on the QA guest copy', () => {
  const since = '2026-12-28T17:20:00+01:00';
  assert.equal(visibleSince(since, qa), '2026-12-28T16:20:00.000Z');
  assert.equal(visibleSince(undefined, qa), null);
  assert.equal(visibleSince('soon', qa), null);
  assert.equal(visibleSince(since, production), null);
});
