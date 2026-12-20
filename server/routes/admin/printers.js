import express from 'express';
import { query, withTransaction } from '../../db.js';
import { authenticateToken, requireActiveSubscription, requireManagerOrOwnerRole, clearSubStatusCache } from '../../middleware/auth.js';
import { clearRestoResolveCache } from '../api.js';
import { isFlagEnabled } from '../../utils/comboHelper.js';

function parsePositiveInt(val) {
  const num = Number(val);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function createPrintersRouter({ resolvePlanPrinterPermissions }) {
  const router = express.Router();
router.get('/printers', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const [restoRows, printerRows] = await Promise.all([
      query('SELECT id, name, plan_tier, subscription_type, mandate_status, feature_overrides, printer_mode, auto_print_kot, auto_print_bill, printer_paper_width FROM restaurants WHERE id = $1', [targetId]),
      query('SELECT id, role, name, connection_type, target_address, paper_width, auto_print_kot, auto_print_bill, active FROM restaurant_printers WHERE restaurant_id = $1 ORDER BY id ASC', [targetId])
    ]);

    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }

    const resto = restoRows[0];
    const { planTier, isDualAllowed, isBluetoothAllowed } = await resolvePlanPrinterPermissions(query, resto);

    let printers = printerRows || [];
    if (printers.length === 0) {
      printers = [
        {
          id: null,
          role: 'single',
          name: `${resto.name || 'Main'} Receipt Printer`,
          connection_type: 'browser_dialog',
          target_address: '',
          paper_width: resto.printer_paper_width || '80mm',
          auto_print_kot: Number(resto.auto_print_kot) || 0,
          auto_print_bill: Number(resto.auto_print_bill) || 0,
          active: 1
        }
      ];
    }

    res.json({
      success: true,
      restaurant_id: targetId,
      plan_tier: planTier,
      dual_printer_allowed: isDualAllowed,
      bluetooth_kot_allowed: isBluetoothAllowed,
      printer_mode: isDualAllowed ? (resto.printer_mode || 'single') : 'single',
      auto_print_kot: Number(resto.auto_print_kot) || 0,
      auto_print_bill: Number(resto.auto_print_bill) || 0,
      printer_paper_width: resto.printer_paper_width || '80mm',
      printers
    });
  } catch (err) {
    console.error('Fetch printers error:', err);
    res.status(500).json({ error: 'Failed to fetch printer settings' });
  }
});

// POST /api/admin/printers - Save or update printer configuration
const handleSavePrinters = async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const { printer_mode, auto_print_kot, auto_print_bill, printer_paper_width, printers } = req.body || {};

    const restoRows = await query(
      'SELECT id, plan_tier, subscription_type, mandate_status, feature_overrides, printer_mode, auto_print_kot, auto_print_bill, printer_paper_width FROM restaurants WHERE id = $1',
      [targetId]
    );
    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const existingResto = restoRows[0];

    const { isDualAllowed, isBluetoothAllowed } = await resolvePlanPrinterPermissions(query, existingResto);

    // Strict SaaS plan enforcement: Block dual mode or kitchen/billing role profiles if not allowed
    const requestedDualRoles = Array.isArray(printers) && printers.some(p => {
      const r = String(p?.role || '').toLowerCase().trim();
      return r === 'kitchen' || r === 'billing';
    });
    if ((printer_mode === 'dual' || requestedDualRoles) && !isDualAllowed) {
      return res.status(403).json({
        error: 'feature_locked',
        feature: 'dual_printer_enabled',
        message: 'Dual separate printer routing is not included in your current SaaS plan. Please upgrade to VIP Ultra Plan to enable separate Kitchen and Billing printers.'
      });
    }

    // Strict SaaS plan enforcement: Block Bluetooth / RawBT thermal printers if not allowed on plan
    const requestedBluetooth = Array.isArray(printers) && printers.some(p => {
      const pActive = p?.active === undefined ? true : isFlagEnabled(p.active, true);
      const pConn = String(p?.connection_type || '').toLowerCase().trim();
      return pActive && ['bluetooth', 'rawbt'].includes(pConn);
    });
    if (requestedBluetooth && !isBluetoothAllowed) {
      return res.status(403).json({
        error: 'feature_locked',
        feature: 'bluetooth_kot_enabled',
        message: 'Bluetooth / RawBT direct thermal printing is not included in your current SaaS plan. Please upgrade your plan to unlock wireless thermal printers.'
      });
    }

    const VALID_PRINTER_ROLES = ['single', 'main', 'kitchen', 'billing'];
    const VALID_CONN_TYPES = ['browser_dialog', 'direct_esc', 'bluetooth', 'rawbt', 'usb'];
    if (printers !== undefined && !Array.isArray(printers)) {
      return res.status(400).json({ error: 'printers must be an array' });
    }
    if (Array.isArray(printers)) {
      if (printers.length > 10) {
        return res.status(400).json({ error: 'Maximum of 10 printer profiles allowed.' });
      }
      for (const p of printers) {
        const rawRole = String(p?.role || '').toLowerCase().trim();
        if (!VALID_PRINTER_ROLES.includes(rawRole)) {
          return res.status(400).json({ error: `Invalid printer role '${p?.role || ''}'. Allowed roles: single, kitchen, billing.` });
        }
        if (p?.connection_type !== undefined) {
          const rawConn = String(p.connection_type || '').toLowerCase().trim();
          if (!VALID_CONN_TYPES.includes(rawConn)) {
            return res.status(400).json({ error: `Invalid printer connection_type '${p.connection_type}'.` });
          }
        }
      }
    }

    const effectiveMode = printer_mode !== undefined
      ? ((printer_mode === 'dual' && isDualAllowed) ? 'dual' : 'single')
      : (existingResto.printer_mode === 'dual' && isDualAllowed ? 'dual' : 'single');
    const cleanAutoKot = auto_print_kot !== undefined
      ? (isFlagEnabled(auto_print_kot, false) ? 1 : 0)
      : (isFlagEnabled(existingResto.auto_print_kot, false) ? 1 : 0);
    const cleanAutoBill = auto_print_bill !== undefined
      ? (isFlagEnabled(auto_print_bill, false) ? 1 : 0)
      : (isFlagEnabled(existingResto.auto_print_bill, false) ? 1 : 0);
    const cleanPaperWidth = printer_paper_width !== undefined
      ? (printer_paper_width === '58mm' ? '58mm' : '80mm')
      : (existingResto.printer_paper_width === '58mm' ? '58mm' : '80mm');

    await withTransaction(async (txQuery) => {
      await txQuery(`
        UPDATE restaurants
        SET printer_mode = $1, auto_print_kot = $2, auto_print_bill = $3, printer_paper_width = $4
        WHERE id = $5
      `, [effectiveMode, cleanAutoKot, cleanAutoBill, cleanPaperWidth, targetId]);

      // Upsert individual printer roles atomically
      if (Array.isArray(printers)) {
        for (const p of printers) {
          const rawRole = String(p.role).toLowerCase().trim();
          const pRole = rawRole === 'main' ? 'single' : rawRole;
          const pName = p.name ? String(p.name).trim().slice(0, 80) : (pRole === 'kitchen' ? 'Kitchen KOT Printer' : pRole === 'billing' ? 'Customer Bill Printer' : 'Main Receipt Printer');
          const rawConn = String(p.connection_type || 'browser_dialog').toLowerCase().trim();
          const pConn = VALID_CONN_TYPES.includes(rawConn) ? rawConn : 'browser_dialog';
          const pTarget = p.target_address ? String(p.target_address).trim().slice(0, 120) : '';
          const pWidth = p.paper_width === '58mm' ? '58mm' : '80mm';
          const pAutoKot = p.auto_print_kot !== undefined ? (isFlagEnabled(p.auto_print_kot, false) ? 1 : 0) : 0;
          const pAutoBill = p.auto_print_bill !== undefined ? (isFlagEnabled(p.auto_print_bill, false) ? 1 : 0) : 0;
          const pActive = p.active !== undefined ? (isFlagEnabled(p.active, true) ? 1 : 0) : 1;

          const existingRows = await txQuery(
            'SELECT id FROM restaurant_printers WHERE restaurant_id = $1 AND role = $2',
            [targetId, pRole]
          );
          if (existingRows && existingRows.length > 0) {
            await txQuery(`
              UPDATE restaurant_printers
              SET name = $1, connection_type = $2, target_address = $3, paper_width = $4,
                  auto_print_kot = $5, auto_print_bill = $6, active = $7, updated_at = CURRENT_TIMESTAMP
              WHERE restaurant_id = $8 AND role = $9
            `, [pName, pConn, pTarget, pWidth, pAutoKot, pAutoBill, pActive, targetId, pRole]);
          } else {
            await txQuery(`
              INSERT INTO restaurant_printers (restaurant_id, role, name, connection_type, target_address, paper_width, auto_print_kot, auto_print_bill, active)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            `, [targetId, pRole, pName, pConn, pTarget, pWidth, pAutoKot, pAutoBill, pActive]);
          }
        }
      }
    });

    try {
      await query(
        'INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, $2, $3, $4)',
        [
          targetId,
          req.user?.role || 'restaurant_admin',
          'PRINTER_CONFIG_UPDATED',
          JSON.stringify({
            printer_mode: effectiveMode,
            auto_print_kot: cleanAutoKot,
            auto_print_bill: cleanAutoBill,
            paper_width: cleanPaperWidth,
            updated_by: req.user?.username || req.user?.id || 'admin',
            timestamp: new Date().toISOString()
          })
        ]
      );
    } catch (_) { }

    clearSubStatusCache(targetId);
    clearRestoResolveCache();

    res.json({
      success: true,
      message: 'Printer configuration saved successfully!',
      printer_mode: effectiveMode
    });
  } catch (err) {
    console.error('Save printers error:', err);
    res.status(500).json({ error: 'Failed to save printer settings' });
  }
};

router.post('/printers', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, handleSavePrinters);
router.put('/printers', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, handleSavePrinters);

// POST /api/admin/print/log - Record a print job attempt and resolve reprint status
router.post('/print/log', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const { order_id, session_id, round_number, print_type, printer_role, status, error_message } = req.body || {};
    const validOrderId = parsePositiveInt(order_id);
    if (!validOrderId || !print_type) {
      return res.status(400).json({ error: 'Valid positive integer order_id and print_type are required' });
    }

    const cleanType = String(print_type).toLowerCase().trim();
    if (!['kot', 'bill', 'test'].includes(cleanType)) {
      return res.status(400).json({ error: "print_type must be 'kot', 'bill', or 'test'" });
    }
    const cleanRole = ['single', 'kitchen', 'billing'].includes(String(printer_role || '').toLowerCase().trim())
      ? String(printer_role).toLowerCase().trim()
      : 'single';
    const cleanStatus = status ? String(status).toLowerCase().trim() : 'printed';
    if (!['printed', 'failed', 'pending'].includes(cleanStatus)) {
      return res.status(400).json({ error: "status must be 'printed', 'failed', or 'pending'" });
    }
    const cleanRound = Math.min(Math.max(1, parseInt(round_number, 10) || 1), 1000000);

    const ordCheck = await query('SELECT id FROM orders WHERE id = $1 AND restaurant_id = $2', [validOrderId, targetId]);
    if (!ordCheck || ordCheck.length === 0) {
      return res.status(404).json({ error: 'Order not found or does not belong to this restaurant' });
    }

    // Check prior successful print & insert atomically to prevent concurrent reprint race
    const { insertRes, printCount, isReprint } = await withTransaction(async (txQuery) => {
      const prevPrints = await txQuery(`
        SELECT COUNT(*) as count
        FROM print_jobs
        WHERE restaurant_id = $1 AND order_id = $2 AND print_type = $3 AND status = 'printed'
      `, [targetId, validOrderId, cleanType]);

      const count = parseInt(prevPrints[0]?.count || 0, 10);
      const reprintFlag = count > 0 ? 1 : 0;

      const inserted = await txQuery(`
        INSERT INTO print_jobs (restaurant_id, printer_role, order_id, session_id, round_number, print_type, is_reprint, status, error_message, printed_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $8 = 'printed' THEN CURRENT_TIMESTAMP ELSE NULL END)
        RETURNING id, is_reprint
      `, [targetId, cleanRole, validOrderId, session_id ? String(session_id).slice(0, 100) : null, cleanRound, cleanType, reprintFlag, cleanStatus, error_message ? String(error_message).slice(0, 240) : null]);

      return { insertRes: inserted, printCount: count, isReprint: reprintFlag };
    });

    res.json({
      success: true,
      job_id: insertRes[0]?.id || null,
      is_reprint: isReprint,
      print_count: printCount + (cleanStatus === 'printed' ? 1 : 0)
    });
  } catch (err) {
    console.error('Print job log error:', err);
    res.status(500).json({ success: false, error: 'Failed to log print job', is_reprint: 0 });
  }
});

// GET /api/admin/print/status/:orderId - Check print status of an order
router.get('/print/status/:orderId', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const validOrderId = parsePositiveInt(req.params.orderId);
    if (!validOrderId) {
      return res.status(400).json({ error: 'Invalid numeric orderId parameter' });
    }

    const ordCheck = await query('SELECT id FROM orders WHERE id = $1 AND restaurant_id = $2', [validOrderId, targetId]);
    if (!ordCheck || ordCheck.length === 0) {
      return res.status(404).json({ error: 'Order not found or does not belong to this restaurant' });
    }

    const jobs = await query(`
      SELECT print_type, is_reprint, status, COUNT(*) as count
      FROM print_jobs
      WHERE restaurant_id = $1 AND order_id = $2 AND status = 'printed'
      GROUP BY print_type, is_reprint, status
    `, [targetId, validOrderId]);

    let kotPrintedCount = 0;
    let billPrintedCount = 0;

    (jobs || []).forEach(j => {
      if (j.print_type === 'kot') kotPrintedCount += parseInt(j.count, 10);
      if (j.print_type === 'bill') billPrintedCount += parseInt(j.count, 10);
    });

    res.json({
      success: true,
      order_id: validOrderId,
      kot_printed: kotPrintedCount > 0,
      kot_print_count: kotPrintedCount,
      bill_printed: billPrintedCount > 0,
      bill_print_count: billPrintedCount
    });
  } catch (err) {
    console.error('Fetch print status error:', err);
    res.status(500).json({ error: 'Failed to fetch print status' });
  }
});

// POST /api/admin/printers/test - Test printer route
router.post('/printers/test', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    const { role, paper_width } = req.body || {};
    const rawRole = role === undefined ? 'single' : String(role).toLowerCase().trim();
    if (!['single', 'kitchen', 'billing'].includes(rawRole)) {
      return res.status(400).json({ error: "role must be 'single', 'kitchen', or 'billing'" });
    }
    if (paper_width !== undefined && !['58mm', '80mm'].includes(String(paper_width).trim())) {
      return res.status(400).json({ error: "paper_width must be '58mm' or '80mm'" });
    }
    const cleanRole = rawRole;
    const cleanWidth = paper_width === '58mm' ? '58mm' : '80mm';

    const restoRows = await query('SELECT name, address, phone, gstin_number, fssai_lic_no, currency_symbol, plan_tier, subscription_type, mandate_status, feature_overrides FROM restaurants WHERE id = $1', [targetId]);
    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const resto = restoRows[0];

    const { isDualAllowed } = await resolvePlanPrinterPermissions(query, resto);
    if ((cleanRole === 'kitchen' || cleanRole === 'billing') && !isDualAllowed) {
      return res.status(403).json({
        error: 'feature_locked',
        feature: 'dual_printer_enabled',
        message: 'Dual printer testing is not included in your current SaaS plan.'
      });
    }

    const testPayload = {
      test: true,
      role: cleanRole,
      paper_width: cleanWidth,
      restaurant_name: resto.name || 'Sample Restaurant',
      ticket_type: cleanRole === 'kitchen' ? 'KOT' : 'BILL',
      timestamp: new Date().toISOString()
    };

    res.json({
      success: true,
      message: `Test print generated for ${cleanRole.toUpperCase()} printer (${cleanWidth})`,
      payload: testPayload
    });
  } catch (err) {
    console.error('Test print error:', err);
    res.status(500).json({ error: 'Failed to generate test print' });
  }
});

// Change Admin Username / Password (supports both POST /change-password and PUT /change-credentials)
  return router;
}
