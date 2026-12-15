import express from 'express';
import { query, logAudit } from '../../db.js';
import { authenticateToken, requireAdminRole, requireActiveSubscription } from '../../middleware/auth.js';
import { ensurePhonePeColumns, encryptPhonePeSecret } from '../../services/phonepe.js';
import { clearRestoResolveCache, clearMenuBundleCache } from '../api.js';

const router = express.Router();

// GET /api/admin/phonepe-settings - Read masked PhonePe PG credentials for the current business
router.get('/phonepe-settings', authenticateToken, requireAdminRole, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    await ensurePhonePeColumns();
    const rows = await query(
      `SELECT id, slug, phonepe_client_id, phonepe_client_secret, phonepe_client_version,
              phonepe_env, phonepe_webhook_username, phonepe_webhook_password
       FROM restaurants WHERE id = $1 LIMIT 1`,
      [targetId]
    );
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Restaurant not found' });
    const row = rows[0];
    return res.json({
      phonepe_client_id: row.phonepe_client_id || '',
      phonepe_client_version: row.phonepe_client_version || '1',
      phonepe_env: row.phonepe_env || 'sandbox',
      phonepe_webhook_username: row.phonepe_webhook_username || '',
      phonepe_secret_configured: Boolean(row.phonepe_client_secret && String(row.phonepe_client_secret).trim()),
      phonepe_webhook_password_configured: Boolean(row.phonepe_webhook_password && String(row.phonepe_webhook_password).trim()),
      phonepe_configured: Boolean(row.phonepe_client_id && row.phonepe_client_secret)
    });
  } catch (err) {
    console.error('Fetch PhonePe settings error:', err);
    return res.status(500).json({ error: 'Failed to fetch PhonePe settings' });
  }
});

// PUT /api/admin/phonepe-settings - Save per-business PhonePe Standard Checkout v2 credentials
router.put('/phonepe-settings', authenticateToken, requireAdminRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    await ensurePhonePeColumns();

    const clearAll = req.body?.clear === true;
    if (clearAll) {
      await query(
        `UPDATE restaurants
         SET phonepe_client_id = NULL,
             phonepe_client_secret = NULL,
             phonepe_client_version = '1',
             phonepe_env = 'sandbox',
             phonepe_webhook_username = NULL,
             phonepe_webhook_password = NULL
         WHERE id = $1`,
        [targetId]
      );
    } else {
      const cleanClientId = String(req.body?.phonepe_client_id || '').trim().slice(0, 200);
      const cleanClientSecret = req.body?.phonepe_client_secret !== undefined ? String(req.body.phonepe_client_secret || '').trim().slice(0, 255) : '';
      const cleanClientVersion = String(req.body?.phonepe_client_version || '1').trim().slice(0, 20) || '1';
      const rawEnv = String(req.body?.phonepe_env || 'sandbox').trim().toLowerCase();
      const cleanEnv = rawEnv === 'production' || rawEnv === 'prod' ? 'production' : 'sandbox';
      const cleanWhUser = String(req.body?.phonepe_webhook_username || '').trim().slice(0, 200);
      const cleanWhPass = req.body?.phonepe_webhook_password !== undefined ? String(req.body.phonepe_webhook_password || '').trim().slice(0, 255) : '';

      const existingRows = await query(
        'SELECT phonepe_client_secret, phonepe_webhook_password FROM restaurants WHERE id = $1 LIMIT 1',
        [targetId]
      );
      if (!existingRows || existingRows.length === 0) return res.status(404).json({ error: 'Restaurant not found' });

      const finalSecret = cleanClientSecret
        ? encryptPhonePeSecret(cleanClientSecret)
        : (existingRows[0].phonepe_client_secret || null);
      const finalWhPass = cleanWhPass
        ? encryptPhonePeSecret(cleanWhPass)
        : (existingRows[0].phonepe_webhook_password || null);

      await query(
        `UPDATE restaurants
         SET phonepe_client_id = $1,
             phonepe_client_secret = $2,
             phonepe_client_version = $3,
             phonepe_env = $4,
             phonepe_webhook_username = $5,
             phonepe_webhook_password = $6
         WHERE id = $7`,
        [cleanClientId || null, finalSecret, cleanClientVersion, cleanEnv, cleanWhUser || null, finalWhPass, targetId]
      );
    }

    clearRestoResolveCache(targetId);
    const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]).catch(() => []);
    if (slugRows?.[0]?.slug) clearMenuBundleCache(slugRows[0].slug);

    await logAudit(
      targetId,
      req.user?.role || 'restaurant_admin',
      clearAll ? 'CLEAR_PHONEPE_SETTINGS' : 'UPDATE_PHONEPE_SETTINGS',
      clearAll ? 'Cleared business PhonePe PG credentials' : 'Updated business PhonePe PG credentials'
    ).catch(() => { });

    const updatedRows = await query(
      `SELECT phonepe_client_id, phonepe_client_secret, phonepe_client_version,
              phonepe_env, phonepe_webhook_username, phonepe_webhook_password
       FROM restaurants WHERE id = $1 LIMIT 1`,
      [targetId]
    );
    const r = updatedRows?.[0] || {};
    return res.json({
      success: true,
      phonepe_client_id: r.phonepe_client_id || '',
      phonepe_client_version: r.phonepe_client_version || '1',
      phonepe_env: r.phonepe_env || 'sandbox',
      phonepe_webhook_username: r.phonepe_webhook_username || '',
      phonepe_secret_configured: Boolean(r.phonepe_client_secret && String(r.phonepe_client_secret).trim()),
      phonepe_webhook_password_configured: Boolean(r.phonepe_webhook_password && String(r.phonepe_webhook_password).trim()),
      phonepe_configured: Boolean(r.phonepe_client_id && r.phonepe_client_secret)
    });
  } catch (err) {
    console.error('Update PhonePe settings error:', err);
    return res.status(500).json({ error: 'Failed to update PhonePe settings' });
  }
});

export default router;
