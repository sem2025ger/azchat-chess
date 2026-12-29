'use strict';

const express = require('express');
const refusals = new Set(['confirmation_mismatch', 'active_game', 'active_tournament', 'manual_review']);
const FRESH_SECONDS = 5 * 60;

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
  const attempts = new Map(), running = new Set(), unswept = new Set();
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
  // Second step, safe to repeat. Soft delete: the row must stay for finished games,
  // its personal values do not. The sweep clears what was written in between.
  async function finish(id) {
    gate.close(id);
    const removed = await client.auth.admin.deleteUser(id, true);
    if (removed.error) { logError('auth_delete_failed'); return false; }
    unswept.add(id);
    await sweep(id);
    try { await cleanVoice(); } catch { logError('voice_cleanup_pending'); }
    return true;
  }
  async function sweep(id) {
    try {
      const { error } = await client.rpc('erase_account', { p_user: id, p_confirm: '' });
      if (!error) unswept.delete(id);
      else logError('final_erase_failed');
    } catch { logError('final_erase_failed'); }
  }
  async function resume() {
    try {
      for (const id of [...unswept]) await sweep(id);
      const open = await client.rpc('unfinished_account_deletions');
      if (open.error) return logError('resume_failed');
      for (const id of open.data ?? []) if (!running.has(id)) {
        running.add(id);
        try { await finish(id); } finally { running.delete(id); }
      }
      await cleanVoice();
    } catch { logError('resume_failed'); }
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
    if (!(passwordAge(token, now()) <= FRESH_SECONDS)) return res.status(403).json({ code: 'password_required' });
    const confirm = req.body?.confirm;
    if (typeof confirm !== 'string' || !confirm || confirm.length > 200) return res.status(400).json({ code: 'confirmation_mismatch' });
    if (running.has(user.id)) return res.status(503).json({ code: 'retry' });
    running.add(user.id);
    let erased = false;
    try {
      if (!gate.hold(user.id)) return res.status(409).json({ code: 'active_game' });
      const result = await client.rpc('erase_account', { p_user: user.id, p_confirm: confirm });
      if (result.error) {
        const code = refusals.has(result.error.message) ? result.error.message : null;
        if (!code) logError('erase_failed');
        return res.status(code ? 409 : 503).json({ code: code ?? 'unavailable' });
      }
      erased = true;
      // The account is already anonymous and blocked; resume() finishes a failed step.
      return await finish(user.id) ? res.json({ deleted: true }) : res.status(503).json({ code: 'retry' });
    } catch {
      logError('unavailable');
      return res.status(503).json({ code: 'unavailable' });
    } finally {
      running.delete(user.id);
      if (!erased) gate.release(user.id);
    }
  });
  app.use('/api/account', (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ code: 'invalid_input' });
  });
  return { resume };
}

module.exports = { installAccountDeletion };
