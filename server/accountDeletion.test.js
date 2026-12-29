'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { installAccountDeletion } = require('./accountDeletion');

async function serve(t, { rpc = async () => ({ error: null }), remove = async () => ({ error: null }), user = { id: 'user-1' } } = {}) {
  const calls = [], logs = [];
  const app = express();
  installAccountDeletion(app, { logError: code => logs.push(code), verifyToken: async token => token === 'good' ? user : null,
    client: { rpc: async (...a) => { calls.push(['rpc', ...a]); return rpc(...a); }, auth: { admin: { deleteUser: async (...a) => { calls.push(['deleteUser', ...a]); return remove(...a); } } } } });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const send = async (body, token = 'good') => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/account/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };
  return { calls, logs, send };
}

test('deletes the account of the token, never one named in the request', async t => {
  const { calls, send } = await serve(t);
  assert.deepEqual(await send({ confirm: 'Anna', id: 'victim', user: 'victim' }), [200, { deleted: true }]);
  assert.deepEqual(calls, [['rpc', 'erase_account', { p_user: 'user-1', p_confirm: 'Anna' }], ['deleteUser', 'user-1', true]]);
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
test('a failed second step is never reported as success and can be repeated', async t => {
  let fail = true;
  const { send, logs } = await serve(t, { remove: async () => ({ error: fail ? { message: 'x' } : null }) });
  assert.deepEqual(await send({ confirm: 'Anna' }), [503, { code: 'retry' }]); assert.deepEqual(logs, ['auth_delete_failed']);
  fail = false; assert.equal((await send({ confirm: 'Anna' }))[0], 200);
});
test('invalid input and too many attempts', async t => {
  const { calls, send } = await serve(t);
  assert.equal((await send('{'))[0], 400); assert.equal((await send({}))[0], 400); assert.equal((await send({ confirm: 5 }))[0], 400);
  assert.deepEqual(calls, []);
  await send({}); await send({}); await send({}); assert.equal((await send({ confirm: 'Anna' }))[0], 429); assert.deepEqual(calls, []);
});
