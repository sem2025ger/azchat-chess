'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { installAccountDeletion } = require('./accountDeletion');

const NOW = Date.parse('2026-12-30T12:00:00Z');
const jwt = amr => 'h.' + Buffer.from(JSON.stringify({ sub: 'user-1', amr })).toString('base64url') + '.s';
const entered = (seconds, method = 'password') => jwt([{ method, timestamp: NOW / 1000 - seconds }]);
const good = entered(10);

async function serve(t, { rpc = async () => ({ error: null }), remove = async () => ({ error: null }), user = { id: 'user-1' }, hold = () => true, cleanVoice } = {}) {
  const calls = [], logs = [], gate = [];
  const app = express();
  const { resume } = installAccountDeletion(app, { logError: code => logs.push(code), now: () => NOW, cleanVoice, verifyToken: async token => token.endsWith('.s') ? user : null,
    gate: { hold: id => { gate.push('hold ' + id); return hold(id); }, release: id => gate.push('release ' + id), close: id => gate.push('close ' + id) },
    client: { rpc: async (...a) => { calls.push(['rpc', ...a]); return rpc(...a); }, auth: { admin: { deleteUser: async (...a) => { calls.push(['deleteUser', ...a]); return remove(...a); } } } } });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const send = async (body, token = good) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/account/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };
  return { calls, logs, gate, send, resume };
}
const erase = (confirm, id = 'user-1') => ['rpc', 'erase_account', { p_user: id, p_confirm: confirm }];

test('deletes the account of the token, never one named in the request', async t => {
  const { calls, gate, send } = await serve(t);
  assert.deepEqual(await send({ confirm: 'Anna', id: 'victim', user: 'victim' }), [200, { deleted: true }]);
  assert.deepEqual(calls, [erase('Anna'), ['deleteUser', 'user-1', true], erase('')]);
  assert.deepEqual(gate, ['hold user-1', 'close user-1']);
});
test('no token, a wrong token and guests change nothing', async t => {
  const { calls, send } = await serve(t);
  for (const token of [null, 'bad']) assert.deepEqual(await send({ confirm: 'Anna' }, token), [401, { code: 'authentication_required' }]);
  const guest = await serve(t, { user: { id: 'g', is_anonymous: true } });
  assert.equal((await guest.send({ confirm: 'x' }))[0], 401); assert.deepEqual([...calls, ...guest.calls], []);
});
test('a refusal is reported and the sign-in stays', async t => {
  for (const code of ['confirmation_mismatch', 'active_game', 'active_tournament', 'manual_review']) {
    const { calls, send } = await serve(t, { rpc: async () => ({ error: { message: code } }) });
    assert.deepEqual(await send({ confirm: 'Anna' }), [409, { code }]); assert.equal(calls.length, 1);
  }
  const { send, logs } = await serve(t, { rpc: async () => ({ error: { message: 'secret detail' } }) });
  assert.deepEqual(await send({ confirm: 'Anna' }), [503, { code: 'unavailable' }]); assert.deepEqual(logs, ['erase_failed']);
});
test('a stolen session is not enough: the password must have been entered in the last five minutes', async t => {
  for (const token of [entered(301), entered(10, 'otp'), entered(10, 'token_refresh'), jwt(undefined), jwt([{ method: 'password' }]), 'not-a-token.s']) {
    const { calls, gate, send } = await serve(t);
    assert.deepEqual(await send({ confirm: 'Anna' }, token), [403, { code: 'password_required' }]); assert.deepEqual([calls, gate], [[], []]);
  }
  const { send } = await serve(t); assert.equal((await send({ confirm: 'Anna' }, entered(299)))[0], 200);
});
test('a running game refuses, and every refusal opens the account again', async t => {
  const playing = await serve(t, { hold: () => false });
  assert.deepEqual(await playing.send({ confirm: 'Anna' }), [409, { code: 'active_game' }]); assert.deepEqual(playing.calls, []);
  const refused = await serve(t, { rpc: async () => ({ error: { message: 'manual_review' } }) });
  await refused.send({ confirm: 'Anna' }); assert.deepEqual(refused.gate, ['hold user-1', 'release user-1']);
});
test('two requests at once run the deletion once', async t => {
  let go; const wait = new Promise(resolve => { go = resolve; });
  const { calls, send } = await serve(t, { rpc: async () => { await wait; return { error: null }; } });
  const first = send({ confirm: 'Anna' }); while (!calls.length) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(await send({ confirm: 'Anna' }), [503, { code: 'retry' }]); go(); assert.equal((await first)[0], 200);
  assert.equal(calls.filter(call => call[0] === 'deleteUser').length, 1);
});
test('a failed second step is never reported as success, keeps the account closed and is finished later', async t => {
  let fail = true;
  const { send, logs, gate, calls, resume } = await serve(t, { remove: async () => ({ error: fail ? { message: 'x' } : null }),
    rpc: async name => name === 'unfinished_account_deletions' ? { data: ['user-1'], error: null } : { error: null } });
  assert.deepEqual(await send({ confirm: 'Anna' }), [503, { code: 'retry' }]); assert.deepEqual(logs, ['auth_delete_failed']);
  assert.ok(!gate.includes('release user-1'));
  fail = false; calls.length = 0; await resume();
  assert.deepEqual(calls, [['rpc', 'unfinished_account_deletions'], ['deleteUser', 'user-1', true], erase('')]);
});
test('a failed last sweep is repeated, voice files are cleaned without the voice function', async t => {
  let fail = true, cleaned = 0;
  const { send, logs, calls, resume } = await serve(t, { cleanVoice: async () => { cleaned++; }, rpc: async (name, args) => name === 'unfinished_account_deletions' ? { data: [], error: null } : { error: fail && args.p_confirm === '' ? { message: 'x' } : null } });
  assert.equal((await send({ confirm: 'Anna' }))[0], 200); assert.deepEqual(logs, ['final_erase_failed']); assert.equal(cleaned, 1);
  fail = false; calls.length = 0; await resume(); assert.deepEqual(calls[0], erase('')); assert.equal(cleaned, 2);
  calls.length = 0; await resume(); assert.deepEqual(calls, [['rpc', 'unfinished_account_deletions']]);
});
test('invalid input and too many attempts', async t => {
  const { calls, send } = await serve(t);
  assert.equal((await send('{'))[0], 400); assert.equal((await send({}))[0], 400); assert.equal((await send({ confirm: 5 }))[0], 400);
  assert.deepEqual(calls, []);
  await send({}); await send({}); await send({}); assert.equal((await send({ confirm: 'Anna' }))[0], 429); assert.deepEqual(calls, []);
});
