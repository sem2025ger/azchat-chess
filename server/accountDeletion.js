'use strict';

const express = require('express');
const refusals = new Set(['confirmation_mismatch', 'active_game', 'active_tournament', 'manual_review']);
const FRESH_SECONDS = 5 * 60, CLOCK_SKEW_SECONDS = 60;

/** Seconds since the password was entered. Refreshing a session does not renew this time. */
function passwordAge(token, now) {
  try {
    const { amr } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const times = amr.filter(entry => entry?.method === 'password' && Number.isFinite(entry.timestamp)).map(entry => entry.timestamp);
    return times.length ? now / 1000 - Math.max(...times) : Infinity;
  } catch { return Infinity; }
}

/**
 * The caller can delete only the account of the verified access token, and only right
 * after entering the password. The gate belongs to the game server: hold() refuses while
 * the player is in a game and blocks new ones, close() ends all connections for good.
 */
function installAccountDeletion(app, { client, verifyToken, gate, cleanVoice = async () => {}, logError = () => {}, now = Date.now }) {
  const attempts = new Map(), running = new Set(), unclear = new Set();
  function allow(key, max) {
    const minute = Math.floor(Date.now() / 60000);
    if (attempts.size >= 5000) for (const [k, v] of attempts) if (v.minute !== minute) attempts.delete(k);
    let entry = attempts.get(key);
    if (entry?.minute !== minute) {
      if (!entry && attempts.size >= 5000) return false;
      attempts.set(key, entry = { minute, count: 0 });
    }
    return ++entry.count <= max;
  }
  // Everything after erase_account, safe to repeat. Soft delete: the row must stay for
  // finished games, its personal values do not. True only when nothing is left.
  async function finish(id, authDeleted = false) {
    gate.close(id);
    if (!authDeleted) {
      const removed = await client.auth.admin.deleteUser(id, true);
      if (removed.error) { logError('auth_delete_failed'); return false; }
    }
    // One round cleans up to 50 voice files of the shared queue.
    for (let round = 0; round < 20; round++) {
      const completed = await client.rpc('complete_account_deletion', { p_user: id });
      if (completed.error) { logError('completion_failed'); return false; }
      if (completed.data === true) return true;
      try { await cleanVoice(); } catch { logError('voice_cleanup_pending'); return false; }
    }
    return false;
  }
  async function unfinished() {
    const open = [];
    for (let after = null; ;) {
      const { data, error } = await client.rpc('unfinished_account_deletions', { p_after: after });
      if (error || !Array.isArray(data)) throw new Error('unfinished_account_deletions');
      if (!data.length) return open;
      open.push(...data);
      after = data.at(-1).user_id;
    }
  }
  /** True also when the database gives no answer: an unknown account is treated as closed. */
  async function isClosed(id) {
    try {
      const { data, error } = await client.rpc('account_is_closed', { p_user: id });
      return error ? true : data !== false;
    } catch { return true; }
  }
  let loaded = false, resuming = null;
  /** Before the server accepts players: accounts with an open deletion stay closed. */
  async function restore() {
    try {
      const open = await unfinished();
      for (const { user_id: id } of open) gate.close(id);
      loaded = true;
      return open;
    } catch { logError('restore_failed'); return null; }
  }
  async function run() {
    const open = await restore();
    if (!open) return;
    // The answer of erase_account was lost: closed until the database says otherwise.
    for (const id of [...unclear]) {
      if (running.has(id)) continue;
      if (open.some(row => row.user_id === id)) { unclear.delete(id); continue; }
      const { data, error } = await client.rpc('account_is_closed', { p_user: id });
      if (error) { logError('unclear_result'); continue; }
      unclear.delete(id);
      if (data === false) gate.release(id);
    }
    for (const { user_id: id, auth_deleted: authDeleted } of open) if (!running.has(id)) {
      running.add(id);
      try { await finish(id, authDeleted); } catch { logError('resume_failed'); } finally { running.delete(id); }
    }
  }
  function resume() {
    resuming ??= run().catch(() => { logError('resume_failed'); }).finally(() => { resuming = null; });
    return resuming;
  }
  app.post('/api/account/delete', express.json({ limit: '1kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!allow('ip:' + req.ip, 30)) return res.status(429).json({ code: 'rate_limit' });
    const token = /^Bearer (\S{1,8192})$/i.exec(req.get('authorization') ?? '')?.[1];
    let user = null;
    try { user = token ? await verifyToken(token) : null; } catch { /* Authentication fails closed. */ }
    if (!user?.id || user.is_anonymous) return res.status(401).json({ code: 'authentication_required' });
    if (!allow(user.id, 5)) return res.status(429).json({ code: 'rate_limit' });
    // The token is genuine at this point, so its contents can be trusted.
    const age = passwordAge(token, now());
    if (!(age >= -CLOCK_SKEW_SECONDS && age <= FRESH_SECONDS)) return res.status(403).json({ code: 'password_required' });
    const confirm = req.body?.confirm;
    if (typeof confirm !== 'string' || !confirm || confirm.length > 200) return res.status(400).json({ code: 'confirmation_mismatch' });
    if (running.has(user.id)) return res.status(503).json({ code: 'retry' });
    running.add(user.id);
    let state = 'untouched';
    try {
      if (!gate.hold(user.id)) return res.status(409).json({ code: 'active_game' });
      state = 'unclear';
      const result = await client.rpc('erase_account', { p_user: user.id, p_confirm: confirm });
      if (!result.error) state = 'closed';
      else {
        const code = refusals.has(result.error.message) ? result.error.message : null;
        if (code) { state = 'open'; return res.status(409).json({ code }); }
        logError('erase_failed');
        // The answer can be lost after the database has already closed the account.
        const { data, error } = await client.rpc('account_is_closed', { p_user: user.id });
        if (!error && data === false) { state = 'open'; return res.status(503).json({ code: 'unavailable' }); }
        if (error || data !== true) return res.status(503).json({ code: 'unavailable' });
        state = 'closed';
      }
      // From here on the account is anonymous and closed. What is left is recorded in the
      // database, and resume() goes on with it, also after a restart.
      return await finish(user.id) ? res.json({ deleted: true }) : res.status(202).json({ deleted: true, pending: true });
    } catch {
      logError('unavailable');
      if (state === 'closed') return res.status(202).json({ deleted: true, pending: true });
      return res.status(503).json({ code: 'unavailable' });
    } finally {
      running.delete(user.id);
      if (state === 'open') gate.release(user.id);
      else if (state === 'unclear') unclear.add(user.id);
    }
  });
  app.use('/api/account', (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ code: 'invalid_input' });
  });
  return { restore, resume, isClosed, restored: () => loaded, pendingCheck: () => !loaded || unclear.size > 0 };
}

module.exports = { installAccountDeletion };
