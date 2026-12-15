import express from 'express';
import { query, withTransaction, logAudit } from '../../db.js';
import { authenticateToken } from '../../middleware/auth.js';
import { supportTicketCreateRateLimiter, supportTicketReplyRateLimiter } from '../../middleware/rateLimiters.js';
import { generateTicketReference, validateTicketInput, validateReplyInput, VALID_STATUSES } from '../../services/supportTicketService.js';
import { sendNewTicketAlertEmail } from '../../services/emailService.js';

const router = express.Router();

// =========================================================================
// TENANT SUPPORT TICKET ENDPOINTS
// Note: Intentionally guarded by authenticateToken ONLY (NOT requireActiveSubscription)
// Expired / billing-troubled accounts MUST be able to open tickets to get support.
// =========================================================================

// GET /api/admin/support/tickets - List current tenant's tickets (paginated)
router.get('/support/tickets', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.restaurant_id;
    if (!tenantId) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Tenant identity is missing from authentication token.' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const statusFilter = String(req.query.status || '').trim().toLowerCase();

    let sql = 'SELECT * FROM support_tickets WHERE restaurant_id = $1';
    const params = [tenantId];

    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      sql += ' AND status = $2';
      params.push(statusFilter);
    }

    // Count total
    let countSql = 'SELECT COUNT(*) as total FROM support_tickets WHERE restaurant_id = $1';
    const countParams = [tenantId];
    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      countSql += ' AND status = $2';
      countParams.push(statusFilter);
    }
    const countRes = await query(countSql, countParams);
    const total = parseInt(countRes[0]?.total || 0, 10);

    sql += ' ORDER BY updated_at DESC, id DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
    params.push(limit, offset);

    const tickets = await query(sql, params);
    const totalPages = Math.ceil(total / limit) || 1;

    let supportWhatsapp = '919876543210';
    try {
      const swRow = await query("SELECT value FROM system_settings WHERE key = 'support_whatsapp'");
      if (swRow && swRow[0] && swRow[0].value) supportWhatsapp = swRow[0].value;
    } catch (_) { }

    res.json({
      tickets: tickets || [],
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      support_whatsapp: supportWhatsapp
    });
  } catch (err) {
    console.error('Fetch tenant support tickets error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to fetch support tickets.' });
  }
});

// POST /api/admin/support/tickets - Create new support ticket atomically
router.post('/support/tickets', authenticateToken, supportTicketCreateRateLimiter, async (req, res) => {
  try {
    const tenantId = req.user?.restaurant_id;
    if (!tenantId) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Tenant identity is missing from authentication token.' });
    }

    // Validate inputs
    const validation = validateTicketInput(req.body || {});
    if (!validation.isValid) {
      return res.status(400).json({
        error: validation.code || 'VALIDATION_FAILED',
        code: validation.code || 'VALIDATION_FAILED',
        message: validation.errors.join(' ')
      });
    }

    const { subject, category, message, priority } = validation.data;
    const senderName = req.user?.username || 'Tenant Admin';
    const senderId = req.user?.id || null;

    // Atomic transaction: Insert ticket + initial conversation message
    const createdTicket = await withTransaction(async (txQuery) => {
      // Collision-resistant unique ticket reference generation with retry
      let ticketRef = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateTicketReference();
        const check = await txQuery('SELECT id FROM support_tickets WHERE ticket_ref = $1', [candidate]);
        const checkRows = check.rows || check;
        if (!checkRows || checkRows.length === 0) {
          ticketRef = candidate;
          break;
        }
      }
      if (!ticketRef) {
        throw new Error('Failed to generate unique ticket reference. Please try again.');
      }

      // 1. Insert support_tickets
      const insertTicketSql = `
        INSERT INTO support_tickets (
          restaurant_id, ticket_ref, subject, category, message, status, priority, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, 'open', $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        ) RETURNING id, restaurant_id, ticket_ref, subject, category, message, status, priority, created_at, updated_at
      `;
      const ticketRes = await txQuery(insertTicketSql, [tenantId, ticketRef, subject, category, message, priority]);
      const ticketRows = ticketRes.rows || ticketRes;
      const ticket = ticketRows[0] || (await txQuery('SELECT * FROM support_tickets WHERE ticket_ref = $1', [ticketRef]))[0];

      if (!ticket || !ticket.id) {
        throw new Error('Failed to persist support ticket record.');
      }

      // 2. Insert initial message into support_ticket_messages
      const insertMsgSql = `
        INSERT INTO support_ticket_messages (
          ticket_id, sender_type, sender_id, sender_name, message, created_at
        ) VALUES (
          $1, 'tenant', $2, $3, $4, CURRENT_TIMESTAMP
        ) RETURNING id, ticket_id, sender_type, sender_id, sender_name, message, created_at
      `;
      await txQuery(insertMsgSql, [ticket.id, senderId, senderName, message]);

      return ticket;
    });

    await logAudit(tenantId, 'tenant_admin', 'SUPPORT_TICKET_CREATED', `Created ticket ${createdTicket.ticket_ref}: "${createdTicket.subject}"`);

    (async () => {
      try {
        const rRows = await query('SELECT name FROM restaurants WHERE id = $1 LIMIT 1', [tenantId]);
        await sendNewTicketAlertEmail({
          businessName: rRows?.[0]?.name || req.user?.username || 'Tenant',
          ticketRef: createdTicket.ticket_ref,
          subject: createdTicket.subject,
          message,
          priority: createdTicket.priority
        });
      } catch (eErr) {
        console.warn('[EMAIL] New ticket alert warning:', eErr?.message || eErr);
      }
    })();

    res.status(201).json({
      success: true,
      ticket: createdTicket
    });
  } catch (err) {
    console.error('Create support ticket error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to create support ticket. Please try again.' });
  }
});

// GET /api/admin/support/tickets/:id - Get ticket details with full message thread
router.get('/support/tickets/:id', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.restaurant_id;
    if (!tenantId) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Tenant identity is missing from authentication token.' });
    }

    const rawId = String(req.params.id || '').trim();
    const ticketId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : NaN;
    if (!ticketId || isNaN(ticketId)) {
      return res.status(400).json({ error: 'INVALID_ID', message: 'Invalid ticket identifier.' });
    }

    // Strict tenant isolation: ticket MUST belong to req.user.restaurant_id
    const ticketRes = await query('SELECT * FROM support_tickets WHERE id = $1 AND restaurant_id = $2', [ticketId, tenantId]);
    const ticketRows = ticketRes.rows || ticketRes;
    if (!ticketRows || ticketRows.length === 0) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Support ticket not found.' });
    }
    const ticket = ticketRows[0];

    // Fetch canonical conversation thread
    const msgRes = await query('SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY id ASC, created_at ASC', [ticket.id]);
    const messages = msgRes.rows || msgRes;

    res.json({
      ticket,
      messages: messages || []
    });
  } catch (err) {
    console.error('Fetch tenant ticket details error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to fetch ticket details.' });
  }
});

// POST /api/admin/support/tickets/:id/reply - Post tenant follow-up message to the thread
router.post('/support/tickets/:id/reply', authenticateToken, supportTicketReplyRateLimiter, async (req, res) => {
  try {
    const tenantId = req.user?.restaurant_id;
    if (!tenantId) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Tenant identity is missing from authentication token.' });
    }

    const rawId = String(req.params.id || '').trim();
    const ticketId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : NaN;
    if (!ticketId || isNaN(ticketId)) {
      return res.status(400).json({ error: 'INVALID_ID', message: 'Invalid ticket identifier.' });
    }

    // Ownership check
    const ticketRes = await query('SELECT * FROM support_tickets WHERE id = $1 AND restaurant_id = $2', [ticketId, tenantId]);
    const ticketRows = ticketRes.rows || ticketRes;
    if (!ticketRows || ticketRows.length === 0) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Support ticket not found.' });
    }
    const ticket = ticketRows[0];

    // Closed ticket guard
    if (ticket.status === 'closed') {
      return res.status(400).json({
        error: 'TICKET_CLOSED',
        code: 'TICKET_CLOSED',
        message: 'This ticket is closed and cannot receive replies. Please open a new support ticket.'
      });
    }

    const validation = validateReplyInput(req.body?.message);
    if (!validation.isValid) {
      return res.status(400).json({ error: 'VALIDATION_FAILED', message: validation.error });
    }

    const replyText = validation.data;
    const senderName = req.user?.username || 'Tenant Admin';
    const senderId = req.user?.id || null;

    const replyResult = await withTransaction(async (txQuery) => {
      // Lock ticket row first to preserve parent->child lock order and inspect committed status on every retry attempt
      const txTicketRes = await txQuery(
        'SELECT id, status FROM support_tickets WHERE id = $1 AND restaurant_id = $2 FOR UPDATE',
        [ticket.id, tenantId]
      );
      const txTicketRows = txTicketRes.rows || txTicketRes;
      const txTicket = txTicketRows && txTicketRows[0];
      if (!txTicket) {
        const notFoundErr = new Error('Support ticket not found.');
        notFoundErr.httpStatus = 404;
        notFoundErr.code = 'NOT_FOUND';
        throw notFoundErr;
      }
      if (txTicket.status === 'closed') {
        const closedErr = new Error('This ticket is closed and cannot receive replies. Please open a new support ticket.');
        closedErr.httpStatus = 400;
        closedErr.code = 'TICKET_CLOSED';
        throw closedErr;
      }

      // Derive status transition from committed transactional state: if waiting_on_tenant -> in_progress; if resolved -> open
      const txUpdatedStatus = txTicket.status === 'waiting_on_tenant'
        ? 'in_progress'
        : (txTicket.status === 'resolved' ? 'open' : txTicket.status);

      // Insert message
      const msgRes = await txQuery(`
        INSERT INTO support_ticket_messages (
          ticket_id, sender_type, sender_id, sender_name, message, created_at
        ) VALUES (
          $1, 'tenant', $2, $3, $4, CURRENT_TIMESTAMP
        ) RETURNING id, ticket_id, sender_type, sender_id, sender_name, message, created_at
      `, [txTicket.id, senderId, senderName, replyText]);
      const msgRows = msgRes.rows || msgRes;

      // Update ticket updated_at and status
      await txQuery(`
        UPDATE support_tickets 
        SET status = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
      `, [txUpdatedStatus, txTicket.id]);

      const message = msgRows[0] || (await txQuery('SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY id DESC LIMIT 1', [txTicket.id]))[0];
      return { message, updatedStatus: txUpdatedStatus };
    });

    await logAudit(tenantId, 'tenant_admin', 'SUPPORT_TICKET_REPLY', `Posted reply on ticket ${ticket.ticket_ref}`);

    res.status(201).json({
      success: true,
      message: replyResult.message,
      ticket_status: replyResult.updatedStatus
    });
  } catch (err) {
    if (err && err.httpStatus) {
      return res.status(err.httpStatus).json({ error: err.code || 'REQUEST_FAILED', code: err.code || 'REQUEST_FAILED', message: err.message });
    }
    console.error('Post tenant reply error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to post reply message.' });
  }
});

// =========================================================================
// WEB PUSH NOTIFICATION SUBSCRIPTION ROUTES (Background / Closed Tab Alerts)
// =========================================================================
router.get('/push/vapid-public-key', authenticateToken, async (req, res) => {
  try {
    const publicKey = await getVapidPublicKey();
    return res.json({ publicKey: publicKey || null, configured: Boolean(publicKey) });
  } catch (err) {
    console.error('Get VAPID public key error:', err.message);
    return res.json({ publicKey: null, configured: false });
  }
});

router.post('/push/subscribe', authenticateToken, async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id || req.user?.restaurantId;
    const adminId = req.user?.id || null;
    const { subscription, client_ts } = req.body || {};
    if (!restaurantId || !subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return res.status(400).json({ error: 'Valid push subscription is required' });
    }
    const ua = req.headers['user-agent'] || '';
    const result = await savePushSubscription(restaurantId, adminId, subscription, ua, client_ts);
    res.json(result);
  } catch (err) {
    console.error('Push subscribe error:', err.message);
    const status = Number(err?.httpStatus) === 400 ? 400 : 500;
    res.status(status).json({ error: status === 400 ? err.message : 'Failed to save push subscription', detail: err.message });
  }
});

router.post('/push/unsubscribe', authenticateToken, async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id || req.user?.restaurantId;
    const { endpoint, client_ts } = req.body || {};
    if (!restaurantId || !endpoint) {
      return res.status(400).json({ error: 'Endpoint is required' });
    }
    await deletePushSubscription(restaurantId, endpoint, client_ts);
    res.json({ success: true });
  } catch (err) {
    console.error('Push unsubscribe error:', err.message);
    res.status(500).json({ error: 'Failed to remove push subscription' });
  }
});

// ======================================================================
// 💬 ADMIN PRIVATE FEEDBACK INBOX (1-3 STAR ANONYMOUS FEEDBACK)
// ======================================================================

router.get('/private-feedback', authenticateToken, async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id || req.user?.restaurantId;
    if (!restaurantId) {
      return res.status(401).json({ error: 'Restaurant identity missing' });
    }
    const rows = await query(
      `SELECT id, rating, feedback_text, customer_name, customer_phone, space_label, ordered_items, status, created_at
         FROM private_feedback
        WHERE restaurant_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT 100`,
      [restaurantId]
    );
    return res.json({ items: Array.isArray(rows) ? rows : [] });
  } catch (err) {
    console.error('Fetch private feedback error:', err.message);
    return res.status(500).json({ error: 'Failed to load private feedback' });
  }
});

router.patch('/private-feedback/:id', authenticateToken, async (req, res) => {
  try {
    const restaurantId = req.user?.restaurant_id || req.user?.restaurantId;
    const feedbackId = Number(req.params.id);
    if (!restaurantId) {
      return res.status(401).json({ error: 'Restaurant identity missing' });
    }
    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      return res.status(400).json({ error: 'Invalid feedback id' });
    }
    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    if (nextStatus !== 'new' && nextStatus !== 'resolved') {
      return res.status(400).json({ error: 'Status must be new or resolved' });
    }
    const existing = await query(
      'SELECT id FROM private_feedback WHERE id = $1 AND restaurant_id = $2 LIMIT 1',
      [feedbackId, restaurantId]
    );
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'Feedback not found' });
    }
    await query(
      'UPDATE private_feedback SET status = $1 WHERE id = $2 AND restaurant_id = $3',
      [nextStatus, feedbackId, restaurantId]
    );
    return res.json({ success: true, id: feedbackId, status: nextStatus });
  } catch (err) {
    console.error('Update private feedback error:', err.message);
    return res.status(500).json({ error: 'Failed to update feedback status' });
  }
});

export default router;
