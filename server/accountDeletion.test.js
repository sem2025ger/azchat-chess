'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { installAccountDeletion } = require('./accountDeletion');

const NOW = Date.parse('2026-12-30T12:00:00Z');
const jwt = amr => 'h.' + Buffer.from(JSON.stringify({ sub: 'user-1', amr })).toString('base64url') + '.s';
const entered = (seconds, method = 'password') => jwt([{ method, timestamp: NOW / 1000 - seconds }]);
const good = entered(10);

async function serve(t, { rpc = async () => ({ error: null, data: true }), remove = async () => ({ error: null }), user = { id: 'user-1' }, hold = () => true, cleanVoice } = {}) {
  const calls = [], logs = [], gate = [];
  const app = express();
  const { resume, restore } = installAccountDeletion(app, { logError: code => logs.push(code), now: () => NOW, cleanVoice, verifyToken: async token => token.endsWith('.s') ? user : null,
    gate: { hold: id => { gate.push('hold ' + id); return hold(id); }, release: id => gate.push('release ' + id), close: id => gate.push('close ' + id) },
    client: { rpc: async (...a) => { calls.push(['rpc', ...a]); return rpc(...a); }, auth: { admin: { deleteUser: async (...a) => { calls.push(['deleteUser', ...a]); return remove(...a); } } } } });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const send = async (body, token = good) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/account/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };
  return { calls, logs, gate, send, resume, restore };
}
const erase = (confirm, id = 'user-1') => ['rpc', 'erase_account', { p_user: id, p_confirm: confirm }];
const complete = (id = 'user-1') => ['rpc', 'complete_account_deletion', { p_user: id }];

test('deletes the account of the token, never one named in the request', async t => {
  const { calls, gate, send } = await serve(t);
  assert.deepEqual(await send({ confirm: 'Anna', id: 'victim', user: 'victim' }), [200, { deleted: true }]);
  assert.deepEqual(calls, [erase('Anna'), ['deleteUser', 'user-1', true], complete()]);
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
  for (const token of [entered(301), entered(10, 'otp'), entered(10, 'token_refresh'), jwt(undefined), jwt([{ method: 'password' }]), entered(-61), 'not-a-token.s']) {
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
  const { calls, send } = await serve(t, { rpc: async () => { await wait; return { error: null, data: true }; } });
  const first = send({ confirm: 'Anna' }); while (!calls.length) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(await send({ confirm: 'Anna' }), [503, { code: 'retry' }]); go(); assert.equal((await first)[0], 200);
  assert.equal(calls.filter(call => call[0] === 'deleteUser').length, 1);
});
// The database remembers an open deletion; every server object below knows nothing of the one before.
test('each failed step stays open, the player is told so, and a restarted server finishes it', async t => {
  const db = { row: null, authFails: true, completeFails: true, files: 120 };
  const options = {
    remove: async () => { if (db.authFails) return { error: { message: 'x' } }; db.row.auth_deleted = true; return { error: null }; },
    cleanVoice: async () => { db.files = Math.max(0, db.files - 50); },
    rpc: async name => {
      if (name === 'erase_account') { db.row = { user_id: 'user-1', auth_deleted: false }; return { error: null }; }
      if (name === 'unfinished_account_deletions') return { data: db.row ? [db.row] : [], error: null };
      if (db.completeFails) return { error: { message: 'x' } };
      if (db.files || !db.row.auth_deleted) return { data: false, error: null };
      db.row = null; return { data: true, error: null };
    },
  };
  const first = await serve(t, options);
  assert.deepEqual(await first.send({ confirm: 'Anna' }), [202, { deleted: true, pending: true }]);
  assert.deepEqual(first.logs, ['auth_delete_failed']); assert.ok(!first.gate.includes('release user-1'), 'stays closed');
  const second = await serve(t, options); await second.restore(); assert.deepEqual(second.gate, ['close user-1'], 'closed again before players connect');
  db.authFails = false; await second.resume(); assert.deepEqual(second.logs, ['completion_failed']); assert.ok(db.row, 'still open');
  const third = await serve(t, options); db.completeFails = false; await third.resume();
  assert.equal(db.files, 0, 'all rounds of voice files'); assert.equal(db.row, null);
  assert.ok(!third.calls.some(call => call[0] === 'deleteUser'), 'the finished step is not repeated');
  third.calls.length = 0; await third.resume(); assert.deepEqual(third.calls, [['rpc', 'unfinished_account_deletions']]);
});
test('Storage is down: closed account, honest answer, finished later', async t => {
  let down = true, files = 1;
  const { send, logs, resume } = await serve(t, { cleanVoice: async () => { if (down) throw Error('storage'); files = 0; },
    rpc: async name => name === 'complete_account_deletion' ? { data: files === 0, error: null } : { data: name === 'unfinished_account_deletions' ? [{ user_id: 'user-1', auth_deleted: true }] : null, error: null } });
  assert.deepEqual(await send({ confirm: 'Anna' }), [202, { deleted: true, pending: true }]); assert.deepEqual(logs, ['voice_cleanup_pending']);
  down = false; await resume(); assert.equal(files, 0); assert.equal(logs.length, 1);
});
test('an unreachable database at the start is reported, not fatal', async t => {
  const { restore, resume, logs } = await serve(t, { rpc: async () => { throw Error('down'); } });
  await restore(); await resume(); assert.deepEqual(logs, ['restore_failed', 'resume_failed']);
});
test('invalid input and too many attempts', async t => {
  const { calls, send } = await serve(t);
  assert.equal((await send('{'))[0], 400); assert.equal((await send({}))[0], 400); assert.equal((await send({ confirm: 5 }))[0], 400);
  assert.deepEqual(calls, []);
  await send({}); await send({}); await send({}); assert.equal((await send({ confirm: 'Anna' }))[0], 429); assert.deepEqual(calls, []);
});
