import express from 'express';
import { query } from '../../db.js';
import { authenticateToken, requireActiveSubscription } from '../../middleware/auth.js';
import { parseDbTimestampUtcMs } from '../api.js';
import { publishOrderLiveEvent } from '../../utils/orderLiveBus.js';
import { resolveRequestSpaceType } from '../../utils/qrSecurity.js';
import { resolveBusinessProfile } from '../../config/businessTaxonomy.js';

const router = express.Router();

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : null;
}
// GET Live Table Service Requests / Waiter Calls (OPERATIONAL ROUTE)
router.get('/service-requests', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const [requests, srRestoRows] = await Promise.all([
      query(
        "SELECT * FROM service_requests WHERE restaurant_id = $1 AND status = 'pending' ORDER BY id DESC LIMIT 50",
        [targetId]
      ),
      query('SELECT business_type, service_model, table_prefix, total_tables FROM restaurants WHERE id = $1', [targetId])
    ]);
    const srResto = srRestoRows?.[0] || {};
    const srProfile = resolveBusinessProfile({ business_type: srResto.business_type, service_model: srResto.service_model });
    const defaultSrNote = srProfile.service_model === 'hotel'
      ? 'Customer is requesting room presence verification to place order.'
      : srProfile.service_model === 'cinema'
        ? 'Customer is requesting seat presence verification to place order.'
        : 'Customer is requesting table presence verification to place order.';

    // Enrich presence verification requests with expiration, space type, and sanitized note
    const enriched = await Promise.all((requests || []).map(async (r) => {
      const hasImplicitTableDefault =
        (srProfile.service_model === 'hotel' || srProfile.service_model === 'cinema') &&
        Number(srResto.total_tables || 0) === 0 &&
        String(r.space_type || '').toLowerCase() === 'table' &&
        !/^table\b/i.test(String(r.table_number || ''));
      const inferredType = resolveRequestSpaceType(hasImplicitTableDefault ? '' : (r.space_type || ''), r.table_number, srResto);
      if (r.request_type === 'presence_verification') {
        let tokenMatch = r.note ? r.note.match(/(?:pv_staff_|tq_staff_)[a-z0-9_]+/i) : null;
        let vToken = tokenMatch ? tokenMatch[0] : null;
        let verifRows = [];
        try {
          if (vToken) {
            verifRows = await query(
              'SELECT expires_at, space_type, space_number, status as verif_status FROM table_location_verifications WHERE verification_token = $1 AND restaurant_id = $2',
              [vToken, targetId]
            );
          } else {
            verifRows = await query(
              "SELECT expires_at, space_type, space_number, status as verif_status FROM table_location_verifications WHERE restaurant_id = $1 AND (table_number = $2 OR space_number = $2) AND verification_method = 'STAFF' AND status = 'pending' ORDER BY id DESC LIMIT 1",
              [targetId, r.table_number]
            );
          }
        } catch (e) { }

        const vRecord = verifRows && verifRows.length > 0 ? verifRows[0] : null;
        const expStr = vRecord?.expires_at ? String(vRecord.expires_at).trim() : '';
        const expMs = expStr
          ? new Date(/Z$|[+-]\d{2}:?\d{2}$/i.test(expStr) ? expStr : `${expStr.replace(' ', 'T')}Z`).getTime()
          : NaN;
        const isExpired = Number.isFinite(expMs) ? (expMs <= Date.now()) : false;

        return {
          ...r,
          verification_token: vToken,
          note: r.note || defaultSrNote,
          expires_at: vRecord ? vRecord.expires_at : null,
          space_type: vRecord ? (vRecord.space_type || inferredType) : inferredType,
          space_number: vRecord ? (vRecord.space_number || r.table_number) : r.table_number,
          is_expired: isExpired
        };
      }
      return {
        ...r,
        space_type: inferredType
      };
    }));

    res.json(enriched);
  } catch (err) {
    console.error('Fetch service requests error:', err);
    res.status(500).json({ error: 'Failed to fetch service requests' });
  }
});

// PATCH Resolve Service Request (OPERATIONAL ROUTE)
router.patch('/service-requests/:id/resolve', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'invalid_id', message: 'Valid service request ID is required' });
    }
    const existingRows = await query(
      'SELECT id, request_type FROM service_requests WHERE id = $1 AND restaurant_id = $2',
      [id, targetId]
    );
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'service_request_not_found', message: 'Service request not found' });
    }
    if (String(existingRows[0].request_type || '').toLowerCase() === 'presence_verification') {
      return res.status(400).json({
        error: 'use_presence_action',
        message: 'Use approve-presence or reject-presence to decide presence verification requests.'
      });
    }
    await query(
      "DELETE FROM service_requests WHERE id = $1 AND restaurant_id = $2",
      [id, targetId]
    );
    publishOrderLiveEvent(targetId, { eventType: 'service_request_resolved' });
    res.json({ success: true, id, status: 'resolved', deleted: true });
  } catch (err) {
    console.error('Resolve service request error:', err);
    res.status(500).json({ error: 'Failed to resolve service request' });
  }
});

// PATCH Approve Table Presence Verification Request (TENANT-ISOLATED)
router.patch('/service-requests/:id/approve-presence', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'invalid_id', message: 'Valid service request ID is required' });
    }

    // 1. Fetch Service Request scoped to tenant
    const srRows = await query(
      "SELECT * FROM service_requests WHERE id = $1 AND restaurant_id = $2 AND request_type = 'presence_verification'",
      [id, targetId]
    );
    if (!srRows || srRows.length === 0) {
      return res.status(404).json({ error: 'service_request_not_found', message: 'Presence verification service request not found' });
    }
    const sr = srRows[0];
    if (String(sr.status || '').toLowerCase() !== 'pending') {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        message: 'This presence verification request has already been decided.'
      });
    }

    // 2. Extract verification token from note (or fallback to space/table search)
    let tokenMatch = sr.note ? sr.note.match(/(?:pv_staff_|tq_staff_)[a-z0-9_]+/i) : null;
    let vToken = tokenMatch ? tokenMatch[0] : null;

    let verifQuery = vToken
      ? 'SELECT * FROM table_location_verifications WHERE verification_token = $1 AND restaurant_id = $2'
      : 'SELECT * FROM table_location_verifications WHERE restaurant_id = $1 AND (table_number = $2 OR space_number = $2) AND verification_method = \'STAFF\' AND status = \'pending\' ORDER BY id DESC LIMIT 1';
    let verifParams = vToken ? [vToken, targetId] : [targetId, sr.table_number];

    const verifRows = await query(verifQuery, verifParams);
    if (!verifRows || verifRows.length === 0) {
      return res.status(404).json({ error: 'verification_record_not_found', message: 'Linked presence verification record not found' });
    }
    const verifRecord = verifRows[0];
    if (String(verifRecord.status || '').toLowerCase() !== 'pending') {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        current_status: verifRecord.status,
        message: `This presence verification request was already ${verifRecord.status}.`
      });
    }

    // 3. Check expiration using UTC-safe timestamp parser
    const verifExpiresMs = parseDbTimestampUtcMs(verifRecord.expires_at);
    if (!Number.isFinite(verifExpiresMs) || verifExpiresMs <= Date.now()) {
      await query("UPDATE table_location_verifications SET status = 'expired' WHERE id = $1 AND status = 'pending'", [verifRecord.id]);
      await query("UPDATE service_requests SET status = 'resolved' WHERE id = $1 AND restaurant_id = $2", [id, targetId]);
      return res.status(400).json({ error: 'request_expired', message: 'This presence verification request has already expired.' });
    }

    // 4. Atomically approve only if still pending
    const nowIso = new Date().toISOString();
    const approvedRows = await query(
      `UPDATE table_location_verifications 
       SET status = 'verified', verification_method = 'STAFF', approved_by_admin_id = $1, verified_at = $2
       WHERE id = $3 AND restaurant_id = $4 AND status = 'pending'
       RETURNING id`,
      [req.user.id || null, nowIso, verifRecord.id, targetId]
    );
    if (!approvedRows || approvedRows.length === 0) {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        message: 'This presence verification request has already been decided by another action.'
      });
    }

    // 5. Resolve service request(s) linked to this verification
    if (vToken || verifRecord.verification_token) {
      const activeTok = vToken || verifRecord.verification_token;
      await query("UPDATE service_requests SET status = 'resolved' WHERE (id = $1 OR note LIKE $2) AND restaurant_id = $3", [id, `%${activeTok}%`, targetId]);
    } else {
      await query("UPDATE service_requests SET status = 'resolved' WHERE id = $1 AND restaurant_id = $2", [id, targetId]);
    }

    publishOrderLiveEvent(targetId, {
      eventType: 'service_request_resolved',
      tableNumber: verifRecord.table_number,
      spaceType: verifRecord.space_type || 'table'
    });

    const apprSpacePrefix = verifRecord.space_type === 'room'
      ? 'Room'
      : verifRecord.space_type === 'cinema_seat'
        ? 'Seat'
        : verifRecord.space_type === 'cabin'
          ? 'Cabin'
          : verifRecord.space_type === 'vip'
            ? 'VIP'
            : 'Table';
    return res.json({
      success: true,
      id,
      status: 'verified',
      table_number: verifRecord.table_number,
      space_type: verifRecord.space_type || 'table',
      message: `✓ ${apprSpacePrefix} ${verifRecord.table_number} presence approved successfully.`
    });
  } catch (err) {
    console.error('Approve presence verification error:', err);
    res.status(500).json({ error: 'Failed to approve presence verification' });
  }
});

// PATCH Reject Table Presence Verification Request (TENANT-ISOLATED)
router.patch('/service-requests/:id/reject-presence', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'invalid_id', message: 'Valid service request ID is required' });
    }
    const { rejection_reason } = req.body || {};

    const srRows = await query(
      "SELECT * FROM service_requests WHERE id = $1 AND restaurant_id = $2 AND request_type = 'presence_verification'",
      [id, targetId]
    );
    if (!srRows || srRows.length === 0) {
      return res.status(404).json({ error: 'service_request_not_found', message: 'Presence verification service request not found' });
    }
    const sr = srRows[0];
    if (String(sr.status || '').toLowerCase() !== 'pending') {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        message: 'This presence verification request has already been decided.'
      });
    }

    let tokenMatch = sr.note ? sr.note.match(/(?:pv_staff_|tq_staff_)[a-z0-9_]+/i) : null;
    let vToken = tokenMatch ? tokenMatch[0] : null;

    let verifQuery = vToken
      ? 'SELECT * FROM table_location_verifications WHERE verification_token = $1 AND restaurant_id = $2'
      : 'SELECT * FROM table_location_verifications WHERE restaurant_id = $1 AND (table_number = $2 OR space_number = $2) AND verification_method = \'STAFF\' AND status = \'pending\' ORDER BY id DESC LIMIT 1';
    let verifParams = vToken ? [vToken, targetId] : [targetId, sr.table_number];

    const verifRows = await query(verifQuery, verifParams);
    if (verifRows && verifRows.length > 0) {
      const verifRecord = verifRows[0];
      if (String(verifRecord.status || '').toLowerCase() !== 'pending') {
        return res.status(409).json({
          error: 'presence_request_already_decided',
          current_status: verifRecord.status,
          message: `This presence verification request was already ${verifRecord.status}.`
        });
      }
      const rejectedRows = await query(
        `UPDATE table_location_verifications 
         SET status = 'rejected', rejection_reason = $1, approved_by_admin_id = $2
         WHERE id = $3 AND restaurant_id = $4 AND status = 'pending'
         RETURNING id`,
        [rejection_reason || 'Rejected by staff', req.user.id || null, verifRecord.id, targetId]
      );
      if (!rejectedRows || rejectedRows.length === 0) {
        return res.status(409).json({
          error: 'presence_request_already_decided',
          message: 'This presence verification request has already been decided by another action.'
        });
      }
    } else {
      const resolvedRows = await query(
        "UPDATE service_requests SET status = 'resolved' WHERE id = $1 AND restaurant_id = $2 AND status = 'pending' RETURNING id",
        [id, targetId]
      );
      if (!resolvedRows || resolvedRows.length === 0) {
        return res.status(409).json({
          error: 'presence_request_already_decided',
          message: 'This presence verification request has already been decided.'
        });
      }
    }

    if (vToken) {
      await query("UPDATE service_requests SET status = 'resolved' WHERE (id = $1 OR note LIKE $2) AND restaurant_id = $3", [id, `%${vToken}%`, targetId]);
    } else {
      await query("UPDATE service_requests SET status = 'resolved' WHERE id = $1 AND restaurant_id = $2", [id, targetId]);
    }
    publishOrderLiveEvent(targetId, { eventType: 'service_request_resolved', tableNumber: sr.table_number });

    return res.json({
      success: true,
      id,
      status: 'rejected',
      message: `Presence verification rejected for ${sr.table_number}.`
    });
  } catch (err) {
    console.error('Reject presence verification error:', err);
    res.status(500).json({ error: 'Failed to reject presence verification' });
  }
});

// PATCH Direct Token Approve (TENANT-ISOLATED)
router.patch('/presence-verifications/:token/approve', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Unauthorized' });
    const { token } = req.params;

    const rows = await query('SELECT * FROM table_location_verifications WHERE verification_token = $1 AND restaurant_id = $2', [token, targetId]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'verification_not_found' });
    const record = rows[0];

    if (String(record.status || '').toLowerCase() !== 'pending') {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        current_status: record.status,
        message: `This presence verification request was already ${record.status}.`
      });
    }

    const expStr = record.expires_at ? String(record.expires_at).trim() : '';
    const expMs = expStr
      ? new Date(/Z$|[+-]\d{2}:?\d{2}$/i.test(expStr) ? expStr : `${expStr.replace(' ', 'T')}Z`).getTime()
      : NaN;
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      await query("UPDATE table_location_verifications SET status = 'expired' WHERE id = $1 AND status = 'pending'", [record.id]);
      return res.status(400).json({ error: 'request_expired', message: 'Verification request has expired.' });
    }

    const nowIso = new Date().toISOString();
    const updatedRows = await query(
      "UPDATE table_location_verifications SET status = 'verified', verification_method = 'STAFF', approved_by_admin_id = $1, verified_at = $2 WHERE id = $3 AND restaurant_id = $4 AND status = 'pending' RETURNING id",
      [req.user.id || null, nowIso, record.id, targetId]
    );
    if (!updatedRows || updatedRows.length === 0) {
      return res.status(409).json({ error: 'presence_request_already_decided', message: 'This presence verification request has already been decided.' });
    }
    await query("UPDATE service_requests SET status = 'resolved' WHERE note LIKE $1 AND restaurant_id = $2", [`%${token}%`, targetId]);
    publishOrderLiveEvent(targetId, { eventType: 'service_request_resolved', tableNumber: record.table_number, spaceType: record.space_type || 'table' });

    res.json({ success: true, status: 'verified', message: 'Approved successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to approve verification' });
  }
});

// PATCH Direct Token Reject (TENANT-ISOLATED)
router.patch('/presence-verifications/:token/reject', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Unauthorized' });
    const { token } = req.params;
    const { rejection_reason, reason } = req.body || {};
    const finalReason = String(rejection_reason || reason || 'Rejected by staff').trim();

    const rows = await query('SELECT * FROM table_location_verifications WHERE verification_token = $1 AND restaurant_id = $2', [token, targetId]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'verification_not_found' });
    const record = rows[0];

    if (String(record.status || '').toLowerCase() !== 'pending') {
      return res.status(409).json({
        error: 'presence_request_already_decided',
        current_status: record.status,
        message: `This presence verification request was already ${record.status}.`
      });
    }

    const updatedRows = await query(
      "UPDATE table_location_verifications SET status = 'rejected', rejection_reason = $1, approved_by_admin_id = $2 WHERE id = $3 AND restaurant_id = $4 AND status = 'pending' RETURNING id",
      [finalReason, req.user.id || null, record.id, targetId]
    );
    if (!updatedRows || updatedRows.length === 0) {
      return res.status(409).json({ error: 'presence_request_already_decided', message: 'This presence verification request has already been decided.' });
    }
    await query("UPDATE service_requests SET status = 'resolved' WHERE note LIKE $1 AND restaurant_id = $2", [`%${token}%`, targetId]);
    publishOrderLiveEvent(targetId, { eventType: 'service_request_resolved', tableNumber: record.table_number, spaceType: record.space_type || 'table' });

    res.json({ success: true, status: 'rejected', message: 'Rejected successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to reject verification' });
  }
});


export default router;
