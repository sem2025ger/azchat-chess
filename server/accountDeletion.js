'use strict';

const express = require('express');
const refusals = new Set(['confirmation_mismatch', 'active_game', 'active_tournament', 'manual_review']);

/** The caller can delete only the account of the verified access token. */
function installAccountDeletion(app, { client, verifyToken, logError = () => {} }) {
  const attempts = new Map();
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
  app.post('/api/account/delete', express.json({ limit: '1kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!allow('ip:' + req.ip, 30)) return res.status(429).json({ code: 'rate_limit' });
    const token = /^Bearer (\S{1,8192})$/i.exec(req.get('authorization') ?? '')?.[1];
    let user = null;
    try { user = token ? await verifyToken(token) : null; } catch { /* Authentication fails closed. */ }
    if (!user?.id || user.is_anonymous) return res.status(401).json({ code: 'authentication_required' });
    if (!allow(user.id, 5)) return res.status(429).json({ code: 'rate_limit' });
    const confirm = req.body?.confirm;
    if (typeof confirm !== 'string' || !confirm || confirm.length > 200) return res.status(400).json({ code: 'confirmation_mismatch' });
    try {
      const erased = await client.rpc('erase_account', { p_user: user.id, p_confirm: confirm });
      if (erased.error) {
        const code = refusals.has(erased.error.message) ? erased.error.message : null;
        if (!code) logError('erase_failed');
        return res.status(code ? 409 : 503).json({ code: code ?? 'unavailable' });
      }
      // Soft delete: the row must stay for finished games, its personal values do not.
      const removed = await client.auth.admin.deleteUser(user.id, true);
      if (removed.error) {
        // The account is already anonymous. A repeated request finishes this step.
        logError('auth_delete_failed');
        return res.status(503).json({ code: 'retry' });
      }
      return res.json({ deleted: true });
    } catch {
      logError('unavailable');
      return res.status(503).json({ code: 'unavailable' });
    }
  });
  app.use('/api/account', (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ code: 'invalid_input' });
  });
}

module.exports = { installAccountDeletion };
