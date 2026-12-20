import express from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../../db.js';
import { authenticateToken, requireActiveSubscription } from '../../middleware/auth.js';
import { isFlagEnabled } from '../../utils/comboHelper.js';
import { parseFeatureOverrides } from '../../services/subscriptionState.js';

const router = express.Router();

function parsePositiveInt(val) {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function sanitizeWaiterRow(w) {
  return {
    id: w.id,
    name: w.name,
    is_active: Number(w.is_active) !== 0,
    auth_version: Number(w.auth_version || 1),
    is_logged_in: Boolean(w.active_device_id),
    failed_attempts: Number(w.failed_attempts || 0),
    locked_until: w.locked_until || null,
    last_seen_at: w.last_seen_at || null,
    created_at: w.created_at || null
  };
}

async function assertWaiterAppPlanEnabled(req, res) {
  const targetId = req.user?.restaurant_id;
  const rRows = await query('SELECT plan_tier, feature_overrides FROM restaurants WHERE id = $1 LIMIT 1', [targetId]);
  const wOverrides = parseFeatureOverrides(rRows?.[0]?.feature_overrides);
  let enabled;
  if (Object.prototype.hasOwnProperty.call(wOverrides, 'waiter_app_enabled')) {
    enabled = Boolean(wOverrides.waiter_app_enabled);
  } else {
    const planKey = String(rRows?.[0]?.plan_tier || 'pro').toLowerCase().trim();
    const altKey = planKey === 'vip_ultra' ? 'vip_ultra_plan' : (planKey === 'vip_ultra_plan' ? 'vip_ultra' : planKey);
    const pRows = await query('SELECT waiter_app_enabled FROM saas_plans WHERE LOWER(key) IN (LOWER($1), LOWER($2)) LIMIT 1', [planKey, altKey]);
    enabled = Boolean(pRows && pRows.length > 0 && isFlagEnabled(pRows[0].waiter_app_enabled, false));
  }
  if (!enabled) {
    res.status(403).json({
      success: false,
      error: 'feature_locked',
      feature: 'waiter_app_enabled',
      message: 'Waiter Web App is disabled in your current SaaS plan.'
    });
    return false;
  }
  return true;
}

// GET /api/admin/waiters
router.get('/waiters', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    const rows = await query(
      `SELECT id, name, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at
       FROM waiter_staff WHERE restaurant_id = $1 ORDER BY LOWER(name) ASC`,
      [targetId]
    );
    const todayStr = new Date().toDateString();
    const doneCounts = {};
    const foodRows = await query(
      `SELECT LOWER(TRIM(runner_name)) AS sname, COALESCE(terminal_at, updated_at, created_at) AS done_at
       FROM orders WHERE restaurant_id = $1 AND LOWER(COALESCE(status, '')) IN ('served', 'completed') AND runner_name IS NOT NULL AND TRIM(runner_name) != ''`,
      [targetId]
    ).catch(() => []);
    for (const o of (foodRows || [])) {
      if (o.done_at && new Date(o.done_at).toDateString() === todayStr) {
        doneCounts[o.sname] = (doneCounts[o.sname] || 0) + 1;
      }
    }
    const srRows = await query(
      `SELECT LOWER(TRIM(assigned_staff_name)) AS sname, COALESCE(resolved_at, created_at) AS done_at
       FROM service_requests WHERE restaurant_id = $1 AND LOWER(COALESCE(status, '')) = 'resolved' AND assigned_staff_name IS NOT NULL AND TRIM(assigned_staff_name) != ''`,
      [targetId]
    ).catch(() => []);
    for (const r of (srRows || [])) {
      if (r.done_at && new Date(r.done_at).toDateString() === todayStr) {
        doneCounts[r.sname] = (doneCounts[r.sname] || 0) + 1;
      }
    }
    return res.json({
      success: true,
      waiters: (rows || []).map((w) => ({
        ...sanitizeWaiterRow(w),
        done_today: doneCounts[String(w.name || '').trim().toLowerCase()] || 0
      }))
    });
  } catch (err) {
    console.error('List waiters error:', err);
    return res.status(500).json({ error: 'Failed to load waiter staff' });
  }
});

// POST /api/admin/waiters
router.post('/waiters', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    const cleanName = String(req.body?.name || '').trim().slice(0, 60);
    const cleanPin = String(req.body?.pin || '').trim();
    if (!cleanName) return res.status(400).json({ error: 'Waiter name is required.' });
    if (!/^\d{4,6}$/.test(cleanPin)) return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });

    const dup = await query('SELECT id FROM waiter_staff WHERE restaurant_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1', [targetId, cleanName]);
    if (dup && dup.length > 0) return res.status(409).json({ error: `Waiter "${cleanName}" already exists.` });

    const pinHash = await bcrypt.hash(cleanPin, 10);
    const inserted = await query(
      `INSERT INTO waiter_staff (restaurant_id, name, pin_hash, is_active, auth_version)
       VALUES ($1, $2, $3, 1, 1)
       RETURNING id, name, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [targetId, cleanName, pinHash]
    );
    return res.status(201).json({ success: true, waiter: sanitizeWaiterRow(inserted[0]) });
  } catch (err) {
    console.error('Create waiter error:', err);
    return res.status(500).json({ error: 'Failed to create waiter' });
  }
});

// PATCH /api/admin/waiters/:id
router.patch('/waiters/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    const waiterId = parsePositiveInt(req.params.id);
    if (!waiterId) return res.status(400).json({ error: 'Valid waiter ID is required' });
    const existingRows = await query('SELECT * FROM waiter_staff WHERE id = $1 AND restaurant_id = $2 LIMIT 1', [waiterId, targetId]);
    if (!existingRows || existingRows.length === 0) return res.status(404).json({ error: 'Waiter not found' });
    const cur = existingRows[0];

    const nextName = req.body?.name !== undefined ? String(req.body.name || '').trim().slice(0, 60) : cur.name;
    if (!nextName) return res.status(400).json({ error: 'Waiter name cannot be empty.' });
    const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(cur.is_active);
    let nextPinHash = cur.pin_hash;
    let bumpVersion = false;
    let clearDevice = false;

    if (req.body?.pin !== undefined && String(req.body.pin).trim() !== '') {
      const cleanPin = String(req.body.pin).trim();
      if (!/^\d{4,6}$/.test(cleanPin)) return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
      nextPinHash = await bcrypt.hash(cleanPin, 10);
      bumpVersion = true;
      clearDevice = true;
    }
    if (nextActive === 0 && Number(cur.is_active) !== 0) {
      bumpVersion = true;
      clearDevice = true;
    }
    const nextVer = Number(cur.auth_version || 1) + (bumpVersion ? 1 : 0);
    const nextDevice = clearDevice ? '' : (cur.active_device_id || '');
    const resetLock = req.body?.unlock || bumpVersion;

    const updated = await query(
      `UPDATE waiter_staff
       SET name = $1, pin_hash = $2, is_active = $3, auth_version = $4, active_device_id = $5,
           failed_attempts = CASE WHEN $6 THEN 0 ELSE failed_attempts END,
           locked_until = CASE WHEN $6 THEN NULL ELSE locked_until END
       WHERE id = $7 AND restaurant_id = $8
       RETURNING id, name, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [nextName, nextPinHash, nextActive, nextVer, nextDevice, Boolean(resetLock), waiterId, targetId]
    );
    return res.json({ success: true, waiter: sanitizeWaiterRow(updated[0]) });
  } catch (err) {
    console.error('Update waiter error:', err);
    return res.status(500).json({ error: 'Failed to update waiter' });
  }
});

// POST /api/admin/waiters/:id/logout
router.post('/waiters/:id/logout', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    const waiterId = parsePositiveInt(req.params.id);
    if (!waiterId) return res.status(400).json({ error: 'Valid waiter ID is required' });
    const updated = await query(
      `UPDATE waiter_staff SET active_device_id = '', auth_version = COALESCE(auth_version, 1) + 1
       WHERE id = $1 AND restaurant_id = $2
       RETURNING id, name, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [waiterId, targetId]
    );
    if (!updated || updated.length === 0) return res.status(404).json({ error: 'Waiter not found' });
    return res.json({ success: true, waiter: sanitizeWaiterRow(updated[0]) });
  } catch (err) {
    console.error('Force logout waiter error:', err);
    return res.status(500).json({ error: 'Failed to force logout waiter' });
  }
});

// POST /api/admin/waiters/logout-all
router.post('/waiters/logout-all', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    await query(
      `UPDATE waiter_staff SET active_device_id = '', auth_version = COALESCE(auth_version, 1) + 1 WHERE restaurant_id = $1`,
      [targetId]
    );
    return res.json({ success: true });
  } catch (err) {
    console.error('Force logout all waiters error:', err);
    return res.status(500).json({ error: 'Failed to logout all waiters' });
  }
});

// DELETE /api/admin/waiters/:id
router.delete('/waiters/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    if (!(await assertWaiterAppPlanEnabled(req, res))) return;
    const targetId = req.user?.restaurant_id;
    const waiterId = parsePositiveInt(req.params.id);
    if (!waiterId) return res.status(400).json({ error: 'Valid waiter ID is required' });
    const del = await query('DELETE FROM waiter_staff WHERE id = $1 AND restaurant_id = $2 RETURNING id', [waiterId, targetId]);
    if (!del || del.length === 0) return res.status(404).json({ error: 'Waiter not found' });
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete waiter error:', err);
    return res.status(500).json({ error: 'Failed to delete waiter' });
  }
});

export default router;
