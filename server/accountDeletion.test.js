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
  const api = installAccountDeletion(app, { logError: code => logs.push(code), now: () => NOW, cleanVoice, verifyToken: async token => token.endsWith('.s') ? user : null,
    gate: { hold: id => { gate.push('hold ' + id); return hold(id); }, release: id => gate.push('release ' + id), close: id => gate.push('close ' + id) },
    client: { rpc: async (...a) => { calls.push(['rpc', ...a]); return rpc(...a); }, auth: { admin: { deleteUser: async (...a) => { calls.push(['deleteUser', ...a]); return remove(...a); } } } } });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); t.after(() => server.close());
  const send = async (body, token = good) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/account/delete`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return [r.status, await r.json()]; };
  return { calls, logs, gate, send, ...api };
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
  const { send, logs } = await serve(t, { rpc: async name => name === 'account_is_closed' ? { data: false, error: null } : { error: { message: 'secret detail' } } });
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
    rpc: async (name, args) => {
      if (name === 'erase_account') { db.row = { user_id: 'user-1', auth_deleted: false }; return { error: null }; }
      if (name === 'unfinished_account_deletions') return { data: db.row && !args.p_after ? [db.row] : [], error: null };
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
  third.calls.length = 0; await third.resume(); assert.deepEqual(third.calls, [['rpc', 'unfinished_account_deletions', { p_after: null }]]);
});
test('Storage is down: closed account, honest answer, finished later', async t => {
  let down = true, files = 1;
  const { send, logs, resume } = await serve(t, { cleanVoice: async () => { if (down) throw Error('storage'); files = 0; },
    rpc: async (name, args) => name === 'complete_account_deletion' ? { data: files === 0, error: null } : { data: name === 'unfinished_account_deletions' ? args.p_after ? [] : [{ user_id: 'user-1', auth_deleted: true }] : null, error: null } });
  assert.deepEqual(await send({ confirm: 'Anna' }), [202, { deleted: true, pending: true }]); assert.deepEqual(logs, ['voice_cleanup_pending']);
  down = false; await resume(); assert.equal(files, 0); assert.equal(logs.length, 1);
});
test('an unreachable database at the start is reported, not fatal', async t => {
  const { restore, resume, logs } = await serve(t, { rpc: async () => { throw Error('down'); } });
  await restore(); await resume(); assert.deepEqual(logs, ['restore_failed', 'restore_failed']);
});
test('a lost answer: the database decides, and without a decision the account stays closed', async t => {
  const lost = { error: { message: 'fetch failed' } };
  for (const [state, status, body, released] of [[true, 200, { deleted: true }, false], [false, 503, { code: 'unavailable' }, true], [null, 503, { code: 'unavailable' }, false]]) {
    const { send, gate } = await serve(t, { rpc: async name => name === 'erase_account' ? lost : name === 'account_is_closed' ? state === null ? lost : { data: state, error: null } : { data: true, error: null } });
    assert.deepEqual(await send({ confirm: 'Anna' }), [status, body]); assert.equal(gate.includes('release user-1'), released, String(state));
  }
  // Thrown instead of returned, and cleared up later.
  let known = null;
  const { send, gate, resume, pendingCheck } = await serve(t, { rpc: async name => { if (name === 'erase_account') throw Error('socket hang up'); if (name === 'unfinished_account_deletions') return { data: [], error: null }; return known === null ? lost : { data: known, error: null }; } });
  assert.equal((await send({ confirm: 'Anna' }))[0], 503); assert.ok(!gate.includes('release user-1')); assert.equal(pendingCheck(), true);
  await resume(); assert.ok(!gate.includes('release user-1')); assert.equal(pendingCheck(), true, 'still unclear');
  known = false; await resume(); assert.ok(gate.includes('release user-1')); assert.equal(pendingCheck(), false);
});
test('fifty stuck deletions do not hide the next ones, and all accounts are closed', async t => {
  const ids = Array.from({ length: 230 }, (_, i) => 'user-' + String(i).padStart(3, '0')), done = [];
  const { resume, gate } = await serve(t, { remove: async id => ({ error: id < 'user-050' ? { message: 'x' } : null }), rpc: async (name, args) => {
    if (name === 'complete_account_deletion') { done.push(args.p_user); return { data: true, error: null }; }
    return { data: ids.filter(id => !args.p_after || id > args.p_after).slice(0, 100).map(id => ({ user_id: id, auth_deleted: false })), error: null };
  } });
  await resume(); assert.deepEqual(done, ids.slice(50)); assert.equal(new Set(gate).size, 230);
});
test('before the list is loaded the database answers for each account, no answer means closed', async t => {
  let down = true;
  const { restore, restored, isClosed } = await serve(t, { rpc: async (name, args) => { if (down) throw Error('down'); return { data: name === 'account_is_closed' ? args.p_user === 'gone' : [], error: null }; } });
  await restore(); assert.equal(restored(), false); assert.equal(await isClosed('any'), true);
  down = false; assert.deepEqual([await isClosed('gone'), await isClosed('bob')], [true, false]); await restore(); assert.equal(restored(), true);
});
test('invalid input and too many attempts', async t => {
  const { calls, send } = await serve(t);
  assert.equal((await send('{'))[0], 400); assert.equal((await send({}))[0], 400); assert.equal((await send({ confirm: 5 }))[0], 400);
  assert.deepEqual(calls, []);
  await send({}); await send({}); await send({}); assert.equal((await send({ confirm: 'Anna' }))[0], 429); assert.deepEqual(calls, []);
});
