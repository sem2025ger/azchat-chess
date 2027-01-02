'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');
const url = process.env.DURABLE_TEST_DATABASE_URL;
const dir = join(__dirname, '../supabase/migrations');
const own = '20270102150000_profile_country_not_preset.sql';
// Superseded by 20261015232121, as in prodCatchupBundle.test.js.
const legacy = ['20260713_completed_match_persistence_contract.sql', '20260725000000_bootstrap_production_schema.sql', '20260915000000_allow_timeout_termination_reason.sql'];
const stub = readFileSync(join(__dirname, 'prodCatchupBundle.test.js'), 'utf8').match(/const stub = `([\s\S]*?)`;/)[1];

test('a country is never preset: old presets are cleared, new accounts start without one', { skip: !url, timeout: 60000 }, async t => {
  const target = new URL(url);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) && target.pathname.startsWith('/durable_test'), 'disposable loopback database');
  const admin = new Client({ connectionString: url }); await admin.connect();
  const name = 'durable_test_' + randomUUID().replaceAll('-', ''); await admin.query('CREATE DATABASE ' + name);
  target.pathname = '/' + name;
  const db = new Client({ connectionString: target.toString() }); await db.connect();
  t.after(async () => { await db.end(); await admin.query('DROP DATABASE ' + name + ' WITH (FORCE)'); await admin.end(); });
  const apply = file => db.query(readFileSync(join(dir, file), 'utf8'));
  const files = readdirSync(dir).filter(f => f.endsWith('.sql') && !legacy.includes(f)).sort();
  const signUp = async () => { const id = randomUUID(); await db.query('INSERT INTO auth.users(id) VALUES($1)', [id]); return id; };
  const country = async id => (await db.query('SELECT country_code FROM public.profiles WHERE id=$1', [id])).rows[0].country_code;

  await db.query(stub);
  for (const file of files.filter(f => f < own)) await apply(file);
  const preset = await signUp(), other = await signUp();
  await db.query("UPDATE public.profiles SET country_code='DE' WHERE id=$1", [other]);
  assert.equal(await country(preset), 'AZ');

  await apply(own);
  assert.equal(await country(preset), null);
  assert.equal(await country(other), 'DE');
  assert.equal(await country(await signUp()), null);

  for (const file of files.filter(f => f > own)) await apply(file);
  const choose = async (user, code, role = 'authenticated') => {
    await db.query('BEGIN');
    try {
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [user ?? '', JSON.stringify(user ? { sub: user } : {})]);
      await db.query('SET LOCAL ROLE ' + role);
      await db.query('SELECT public.set_my_country($1)', [code]);
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  };
  await choose(preset, 'tr');
  assert.equal(await country(preset), 'TR');
  assert.equal(await country(other), 'DE', 'only the own account changes');
  for (const wrong of ['XX', 'Germany', 'D', 'DE AT', '🇩🇪']) await assert.rejects(choose(preset, wrong), /unknown_country/, wrong);
  assert.equal(await country(preset), 'TR');
  await choose(preset, null);
  assert.equal(await country(preset), null);
  await assert.rejects(choose(null, 'DE'), /not_allowed/);
  await assert.rejects(choose(preset, 'DE', 'anon'), /permission denied/);
  await db.query("UPDATE public.profiles SET role='deleted' WHERE id=$1", [preset]);
  await assert.rejects(choose(preset, 'DE'), /not_allowed/);
  assert.equal(await country(preset), null);
});

test('the site and the database know the same countries', () => {
  const list = text => text.match(/'(AD AE [A-Z ]+)'/)[1];
  assert.equal(list(readFileSync(join(__dirname, '../tmp/src/utils/country.ts'), 'utf8')),
    list(readFileSync(join(dir, '20270102160000_profile_set_country.sql'), 'utf8')));
});
