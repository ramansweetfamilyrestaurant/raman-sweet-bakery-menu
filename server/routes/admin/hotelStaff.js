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

const ALLOWED_HOTEL_STAFF_ROLES = new Set(['all', 'room_service', 'housekeeping']);

function normalizeHotelStaffRole(raw) {
  const r = String(raw || 'all').trim().toLowerCase();
  return ALLOWED_HOTEL_STAFF_ROLES.has(r) ? r : 'all';
}

function sanitizeHotelStaffRow(s) {
  return {
    id: s.id,
    name: s.name,
    role: normalizeHotelStaffRole(s.role),
    is_active: Number(s.is_active) !== 0,
    auth_version: Number(s.auth_version || 1),
    is_logged_in: Boolean(s.active_device_id),
    failed_attempts: Number(s.failed_attempts || 0),
    locked_until: s.locked_until || null,
    last_seen_at: s.last_seen_at || null,
    created_at: s.created_at || null
  };
}

// GET /api/admin/hotel/staff
router.get('/hotel/staff', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const rows = await query(
      `SELECT id, name, role, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at
       FROM hotel_staff WHERE restaurant_id = $1 ORDER BY LOWER(name) ASC`,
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
      staff: (rows || []).map((s) => ({
        ...sanitizeHotelStaffRow(s),
        done_today: doneCounts[String(s.name || '').trim().toLowerCase()] || 0
      }))
    });
  } catch (err) {
    console.error('List hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to load hotel staff' });
  }
});

// POST /api/admin/hotel/staff
router.post('/hotel/staff', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const cleanName = String(req.body?.name || '').trim().slice(0, 60);
    const cleanPin = String(req.body?.pin || '').trim();
    const role = normalizeHotelStaffRole(req.body?.role);
    if (!cleanName) return res.status(400).json({ error: 'Staff name is required.' });
    if (!/^\d{4,6}$/.test(cleanPin)) return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });

    const dup = await query('SELECT id FROM hotel_staff WHERE restaurant_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1', [targetId, cleanName]);
    if (dup && dup.length > 0) return res.status(409).json({ error: `Staff "${cleanName}" already exists.` });

    const pinHash = await bcrypt.hash(cleanPin, 10);
    const inserted = await query(
      `INSERT INTO hotel_staff (restaurant_id, name, pin_hash, role, is_active, auth_version)
       VALUES ($1, $2, $3, $4, 1, 1)
       RETURNING id, name, role, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [targetId, cleanName, pinHash, role]
    );
    return res.status(201).json({ success: true, staff: sanitizeHotelStaffRow(inserted[0]) });
  } catch (err) {
    console.error('Create hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to create hotel staff' });
  }
});

// PATCH /api/admin/hotel/staff/:id
router.patch('/hotel/staff/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const staffId = parsePositiveInt(req.params.id);
    if (!staffId) return res.status(400).json({ error: 'Valid staff ID is required' });
    const existing = await query('SELECT * FROM hotel_staff WHERE id = $1 AND restaurant_id = $2 LIMIT 1', [staffId, targetId]);
    if (!existing || existing.length === 0) return res.status(404).json({ error: 'Staff not found' });
    const cur = existing[0];

    const nextName = req.body?.name !== undefined ? String(req.body.name || '').trim().slice(0, 60) : cur.name;
    if (!nextName) return res.status(400).json({ error: 'Staff name cannot be empty.' });
    const nextRole = req.body?.role !== undefined ? normalizeHotelStaffRole(req.body.role) : normalizeHotelStaffRole(cur.role);
    const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(cur.is_active);
    let nextPinHash = cur.pin_hash;
    let nextAuthVersion = Number(cur.auth_version || 1);
    let nextDeviceId = cur.active_device_id || '';
    let nextFailed = Number(cur.failed_attempts || 0);
    let nextLocked = cur.locked_until || null;

    if (req.body?.pin !== undefined && String(req.body.pin).trim() !== '') {
      const cleanPin = String(req.body.pin).trim();
      if (!/^\d{4,6}$/.test(cleanPin)) return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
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
      `UPDATE hotel_staff
       SET name = $1, pin_hash = $2, role = $3, is_active = $4,
           auth_version = $5, active_device_id = $6, failed_attempts = $7, locked_until = $8
       WHERE id = $9 AND restaurant_id = $10
       RETURNING id, name, role, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [nextName, nextPinHash, nextRole, nextActive, nextAuthVersion, nextDeviceId, nextFailed, nextLocked, staffId, targetId]
    );
    return res.json({ success: true, staff: sanitizeHotelStaffRow(updated[0]) });
  } catch (err) {
    console.error('Update hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to update hotel staff' });
  }
});

// POST /api/admin/hotel/staff/:id/logout
router.post('/hotel/staff/:id/logout', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const staffId = parsePositiveInt(req.params.id);
    if (!staffId) return res.status(400).json({ error: 'Valid staff ID is required' });
    const updated = await query(
      `UPDATE hotel_staff SET auth_version = COALESCE(auth_version, 1) + 1, active_device_id = ''
       WHERE id = $1 AND restaurant_id = $2
       RETURNING id, name, role, is_active, auth_version, active_device_id, failed_attempts, locked_until, last_seen_at, created_at`,
      [staffId, targetId]
    );
    if (!updated || updated.length === 0) return res.status(404).json({ error: 'Staff not found' });
    return res.json({ success: true, staff: sanitizeHotelStaffRow(updated[0]) });
  } catch (err) {
    console.error('Force logout hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to logout staff' });
  }
});

// POST /api/admin/hotel/staff/logout-all
router.post('/hotel/staff/logout-all', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    await query(`UPDATE hotel_staff SET auth_version = COALESCE(auth_version, 1) + 1, active_device_id = '' WHERE restaurant_id = $1`, [targetId]);
    return res.json({ success: true });
  } catch (err) {
    console.error('Force logout all hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to logout all staff' });
  }
});

// DELETE /api/admin/hotel/staff/:id
router.delete('/hotel/staff/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const staffId = parsePositiveInt(req.params.id);
    if (!staffId) return res.status(400).json({ error: 'Valid staff ID is required' });
    const del = await query('DELETE FROM hotel_staff WHERE id = $1 AND restaurant_id = $2 RETURNING id', [staffId, targetId]);
    if (!del || del.length === 0) return res.status(404).json({ error: 'Staff not found' });
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete hotel staff error:', err);
    return res.status(500).json({ error: 'Failed to delete hotel staff' });
  }
});

export default router;
