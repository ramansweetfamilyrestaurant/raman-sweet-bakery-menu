import express from 'express';
import { query } from '../../db.js';
import { authenticateToken, requireActiveSubscription } from '../../middleware/auth.js';

export function createDayClosingRouter({ computeDayClosingReport }) {
  const router = express.Router();
// GET /api/admin/day-closing/summary
router.get('/day-closing/summary', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const { date: qDate } = req.query;
    const { targetDate, resto, isCinema, isHotel, isGst, summary } = await computeDayClosingReport(targetId, qDate);

    const prevClosingRows = await query(`
      SELECT * FROM day_closings
      WHERE restaurant_id = $1 AND closing_date = $2
      ORDER BY id DESC LIMIT 1
    `, [targetId, targetDate]);

    const latestClosing = prevClosingRows[0] || null;

    return res.json({
      success: true,
      date: targetDate,
      restaurant: {
        id: resto.id,
        name: resto.name || 'Restaurant',
        service_model: resto.service_model || 'dine_in',
        business_type: resto.business_type || '',
        is_cinema: isCinema,
        is_hotel: isHotel,
        phone: resto.phone || '',
        whatsapp_number: resto.whatsapp_number || resto.phone || '',
        gst_enabled: isGst,
        gstin_number: resto.gstin_number || ''
      },
      summary,
      latest_closing: latestClosing
    });
  } catch (err) {
    console.error('Error fetching day-closing summary:', err);
    return res.status(500).json({ error: 'Failed to fetch day closing summary' });
  }
});

// POST /api/admin/day-closing/submit
router.post('/day-closing/submit', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const {
      closing_date,
      shift_name = 'Full Day',
      closed_by,
      actual_cash_counted = 0,
      notes = ''
    } = req.body || {};

    const cleanClosingDate = typeof closing_date === 'string' ? closing_date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanClosingDate)) {
      return res.status(400).json({ error: 'Valid closing_date (YYYY-MM-DD) is required' });
    }
    const parsedCash = Number(actual_cash_counted ?? 0);
    if (!Number.isFinite(parsedCash) || parsedCash < 0) {
      return res.status(400).json({ error: 'actual_cash_counted must be a finite non-negative number' });
    }

    const { summary } = await computeDayClosingReport(targetId, cleanClosingDate);

    const countedCash = Math.round(parsedCash * 100) / 100;
    const expectedCash = summary.cash_sales;
    const cashDiscrepancy = Math.round((countedCash - expectedCash) * 100) / 100;
    const cleanShiftName = String(shift_name || 'Full Day').trim().slice(0, 50) || 'Full Day';
    const callerName = String(closed_by || req.user?.username || 'Staff').trim().slice(0, 100) || 'Staff';
    const cleanNotes = String(notes || '').slice(0, 1000);

    const insertResult = await query(`
      INSERT INTO day_closings (
        restaurant_id, closing_date, shift_name, closed_by,
        total_orders, gross_sales, cash_sales, upi_sales, card_sales, other_sales,
        tax_amount, discount_amount, actual_cash_counted, cash_discrepancy,
        dine_in_sales, dine_in_orders, takeaway_sales, takeaway_orders,
        delivery_sales, delivery_orders, room_sales, room_orders,
        cinema_sales, cinema_orders,
        notes, top_items_json
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26
      ) RETURNING *
    `, [
      targetId,
      cleanClosingDate,
      cleanShiftName,
      callerName,
      summary.total_orders,
      summary.gross_sales,
      expectedCash,
      summary.upi_sales,
      summary.card_sales,
      summary.other_sales,
      summary.tax_amount,
      summary.discount_amount,
      countedCash,
      cashDiscrepancy,
      summary.dine_in_sales,
      summary.dine_in_orders,
      summary.takeaway_sales,
      summary.takeaway_orders,
      summary.delivery_sales,
      summary.delivery_orders,
      summary.room_sales,
      summary.room_orders,
      summary.cinema_sales,
      summary.cinema_orders,
      cleanNotes,
      JSON.stringify(summary.top_items)
    ]);

    return res.json({
      success: true,
      record: insertResult[0] || null
    });
  } catch (err) {
    console.error('Error submitting day-closing:', err);
    return res.status(500).json({ error: 'Failed to record day closing' });
  }
});

// GET /api/admin/day-closing/history
router.get('/day-closing/history', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const history = await query(`
      SELECT * FROM day_closings
      WHERE restaurant_id = $1
      ORDER BY id DESC
      LIMIT 30
    `, [targetId]);

    return res.json({
      success: true,
      history: history || []
    });
  } catch (err) {
    console.error('Error fetching day-closing history:', err);
    return res.status(500).json({ error: 'Failed to fetch day closing history' });
  }
});

  return router;
}
