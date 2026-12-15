import express from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../../db.js';
import { authenticateToken, requireActiveSubscription } from '../../middleware/auth.js';

const router = express.Router();

function parsePositiveInt(val) {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function normalizeAssignedScreens(raw) {
  const s = String(raw || 'all').trim().toLowerCase();
  if (!s || s === 'all') return 'all';
  const nums = Array.from(new Set(s.split(',').map((v) => parseInt(v.trim(), 10)).filter((n) => n > 0 && n <= 50))).sort((a, b) => a - b);
  return nums.length > 0 ? nums.join(',') : 'all';
}

function sanitizeRunnerRow(r) {
  return {
    id: r.id,
    name: r.name,
    assigned_screens: r.assigned_screens || 'all',
    is_active: Number(r.is_active) !== 0,
    auth_version: Number(r.auth_version || 1),
    is_logged_in: Boolean(r.active_device_id),
    failed_attempts: Number(r.failed_attempts || 0),
    locked_until: r.locked_until || null,
    last_seen_at: r.last_seen_at || null,
    created_at: r.created_at || null
  };
}

// GET /api/admin/cinema/runners - List all cinema runners for this venue
router.get('/cinema/runners', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const rows = await query(
      `SELECT id, name, assigned_screens, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at
       FROM cinema_runners
       WHERE restaurant_id = $1
       ORDER BY LOWER(name) ASC`,
      [targetId]
    );
    const completedRows = await query(
      `SELECT LOWER(TRIM(runner_name)) AS rname, COALESCE(terminal_at, updated_at, created_at) AS done_at
       FROM orders
       WHERE restaurant_id = $1
         AND LOWER(COALESCE(status, '')) = 'completed'
         AND runner_name IS NOT NULL
         AND TRIM(runner_name) != ''`,
      [targetId]
    ).catch(() => []);
    const todayStr = new Date().toDateString();
    const todayCountMap = {};
    for (const o of (completedRows || [])) {
      if (o.done_at && new Date(o.done_at).toDateString() === todayStr) {
        todayCountMap[o.rname] = (todayCountMap[o.rname] || 0) + 1;
      }
    }
    return res.json({
      success: true,
      runners: (rows || []).map((r) => ({
        ...sanitizeRunnerRow(r),
        delivered_today: todayCountMap[String(r.name || '').trim().toLowerCase()] || 0
      }))
    });
  } catch (err) {
    console.error('List cinema runners error:', err);
    return res.status(500).json({ error: 'Failed to load runners' });
  }
});

// POST /api/admin/cinema/runners - Create a new cinema runner with individual PIN
router.post('/cinema/runners', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const cleanName = String(req.body?.name || '').trim().slice(0, 60);
    const cleanPin = String(req.body?.pin || '').trim();
    const assignedScreens = normalizeAssignedScreens(req.body?.assigned_screens);

    if (!cleanName) {
      return res.status(400).json({ error: 'Runner name is required.' });
    }
    if (!/^\d{4,6}$/.test(cleanPin)) {
      return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
    }

    const dup = await query(
      'SELECT id FROM cinema_runners WHERE restaurant_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
      [targetId, cleanName]
    );
    if (dup && dup.length > 0) {
      return res.status(409).json({ error: `Runner "${cleanName}" already exists.` });
    }

    const pinHash = await bcrypt.hash(cleanPin, 10);
    const inserted = await query(
      `INSERT INTO cinema_runners (restaurant_id, name, pin_hash, assigned_screens, is_active, auth_version)
       VALUES ($1, $2, $3, $4, 1, 1)
       RETURNING id, name, assigned_screens, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [targetId, cleanName, pinHash, assignedScreens]
    );
    return res.status(201).json({ success: true, runner: sanitizeRunnerRow(inserted[0]) });
  } catch (err) {
    console.error('Create cinema runner error:', err);
    return res.status(500).json({ error: 'Failed to create runner' });
  }
});

// PATCH /api/admin/cinema/runners/:id - Update runner name, screens, status, or reset PIN
router.patch('/cinema/runners/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const runnerId = parsePositiveInt(req.params.id);
    if (!runnerId) return res.status(400).json({ error: 'Valid runner ID is required' });

    const existing = await query('SELECT * FROM cinema_runners WHERE id = $1 AND restaurant_id = $2 LIMIT 1', [runnerId, targetId]);
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'Runner not found' });
    }
    const cur = existing[0];

    const nextName = req.body?.name !== undefined ? String(req.body.name || '').trim().slice(0, 60) : cur.name;
    if (!nextName) return res.status(400).json({ error: 'Runner name cannot be empty.' });

    const nextScreens = req.body?.assigned_screens !== undefined
      ? normalizeAssignedScreens(req.body.assigned_screens)
      : (cur.assigned_screens || 'all');

    const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(cur.is_active);
    let nextPinHash = cur.pin_hash;
    let nextAuthVersion = Number(cur.auth_version || 1);
    let nextDeviceId = cur.active_device_id || '';
    let nextFailed = Number(cur.failed_attempts || 0);
    let nextLocked = cur.locked_until || null;

    if (req.body?.pin !== undefined && String(req.body.pin).trim() !== '') {
      const cleanPin = String(req.body.pin).trim();
      if (!/^\d{4,6}$/.test(cleanPin)) {
        return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
      }
      nextPinHash = await bcrypt.hash(cleanPin, 10);
      nextAuthVersion += 1;
      nextDeviceId = '';
      nextFailed = 0;
      nextLocked = null;
    }

    if (req.body?.unlock === true || nextActive === 0) {
      nextFailed = 0;
      nextLocked = null;
      if (nextActive === 0) {
        nextAuthVersion += 1;
        nextDeviceId = '';
      }
    }

    const updated = await query(
      `UPDATE cinema_runners
       SET name = $1, pin_hash = $2, assigned_screens = $3, is_active = $4,
           auth_version = $5, active_device_id = $6, failed_attempts = $7, locked_until = $8
       WHERE id = $9 AND restaurant_id = $10
       RETURNING id, name, assigned_screens, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [nextName, nextPinHash, nextScreens, nextActive, nextAuthVersion, nextDeviceId, nextFailed, nextLocked, runnerId, targetId]
    );
    return res.json({ success: true, runner: sanitizeRunnerRow(updated[0]) });
  } catch (err) {
    console.error('Update cinema runner error:', err);
    return res.status(500).json({ error: 'Failed to update runner' });
  }
});

// POST /api/admin/cinema/runners/:id/logout - 1-Click Force Logout single runner
router.post('/cinema/runners/:id/logout', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const runnerId = parsePositiveInt(req.params.id);
    if (!runnerId) return res.status(400).json({ error: 'Valid runner ID is required' });

    const updated = await query(
      `UPDATE cinema_runners
       SET auth_version = COALESCE(auth_version, 1) + 1, active_device_id = ''
       WHERE id = $1 AND restaurant_id = $2
       RETURNING id, name, assigned_screens, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [runnerId, targetId]
    );
    if (!updated || updated.length === 0) return res.status(404).json({ error: 'Runner not found' });
    return res.json({ success: true, runner: sanitizeRunnerRow(updated[0]) });
  } catch (err) {
    console.error('Force logout runner error:', err);
    return res.status(500).json({ error: 'Failed to force logout runner' });
  }
});

// POST /api/admin/cinema/runners/logout-all - 1-Click Force Logout all runners (shift end)
router.post('/cinema/runners/logout-all', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    await query(
      `UPDATE cinema_runners
       SET auth_version = COALESCE(auth_version, 1) + 1, active_device_id = ''
       WHERE restaurant_id = $1`,
      [targetId]
    );
    return res.json({ success: true });
  } catch (err) {
    console.error('Force logout all runners error:', err);
    return res.status(500).json({ error: 'Failed to logout all runners' });
  }
});

// DELETE /api/admin/cinema/runners/:id - Delete runner
router.delete('/cinema/runners/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const runnerId = parsePositiveInt(req.params.id);
    if (!runnerId) return res.status(400).json({ error: 'Valid runner ID is required' });
    const del = await query('DELETE FROM cinema_runners WHERE id = $1 AND restaurant_id = $2 RETURNING id', [runnerId, targetId]);
    if (!del || del.length === 0) return res.status(404).json({ error: 'Runner not found' });
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete cinema runner error:', err);
    return res.status(500).json({ error: 'Failed to delete runner' });
  }
});

export default router;
