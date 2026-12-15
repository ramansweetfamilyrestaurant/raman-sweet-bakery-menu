import express from 'express';
import { query, logAudit, getDbType } from '../../db.js';
import { authenticateToken, requireActiveSubscription, clearSubStatusCache } from '../../middleware/auth.js';
import { clearRestoResolveCache, clearMenuBundleCache, ensureOrderColumns } from '../api.js';
import { isAuthoritativeComplimentaryTenant, fetchSaasPlanForResto } from '../../services/subscriptionState.js';
import { resolveBusinessProfile } from '../../config/businessTaxonomy.js';

const router = express.Router();

const isPlanFlagDisabled = (val) => val === 0 || val === false || val === '0' || String(val || '').toLowerCase() === 'false';

function parsePositiveInt(val) {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ======================================================================
// 🎬 STEP 3.32: CINEMA & THEATRE SEAT QR SUPPORT API ENDPOINTS
// ======================================================================

// GET /api/admin/cinema/screens - List all screens for tenant
router.get('/cinema/screens', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity is missing' });

    const screens = await query(`
      SELECT s.id, s.restaurant_id, s.screen_number, s.name, s.active, s.created_at,
             COALESCE(COUNT(st.id), 0) as seat_count
      FROM restaurant_cinema_screens s
      LEFT JOIN restaurant_cinema_seats st ON st.screen_id = s.id AND st.restaurant_id = s.restaurant_id
      WHERE s.restaurant_id = $1
      GROUP BY s.id, s.restaurant_id, s.screen_number, s.name, s.active, s.created_at
      ORDER BY s.screen_number ASC
    `, [targetId]);

    const normalized = (screens || []).map(s => ({
      ...s,
      seat_count: Number(s.seat_count) || 0
    }));
    res.json({ success: true, screens: normalized });
  } catch (err) {
    console.error('Fetch cinema screens error:', err);
    res.status(500).json({ error: 'Failed to fetch cinema screens' });
  }
});

// Helper: invalidate tenant resolve & menu bundle caches after cinema structural mutations
export async function invalidateTenantCinemaCache(targetId) {
  try {
    const activeCond = getDbType() === 'postgres' ? 'active IS NOT FALSE' : '(active = 1 OR active IS NULL)';
    const seatActiveCond = getDbType() === 'postgres'
      ? 's.active IS NOT FALSE AND sc.active IS NOT FALSE'
      : '(s.active = 1 OR s.active IS NULL) AND (sc.active = 1 OR sc.active IS NULL)';
    await query(
      `UPDATE restaurants
       SET total_screens = (SELECT COUNT(*) FROM restaurant_cinema_screens WHERE restaurant_id = $1 AND ${activeCond}),
           total_seats = (SELECT COUNT(*) FROM restaurant_cinema_seats s JOIN restaurant_cinema_screens sc ON s.screen_id = sc.id WHERE s.restaurant_id = $1 AND ${seatActiveCond})
       WHERE id = $1`,
      [targetId]
    );
  } catch (_) { }
  clearSubStatusCache(targetId);
  clearRestoResolveCache();
  try {
    const slugRows = await query('SELECT slug FROM restaurants WHERE id = $1', [targetId]);
    if (slugRows?.[0]?.slug) {
      clearMenuBundleCache(slugRows[0].slug);
    }
  } catch (_) { }
}

// POST /api/admin/cinema/screens - Create a new screen
router.post('/cinema/screens', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity is missing' });

    const { screen_number, name } = (req.body && typeof req.body === 'object') ? req.body : {};
    const num = parseInt(screen_number, 10);
    if (isNaN(num) || num <= 0 || num > 999) {
      return res.status(400).json({ error: 'invalid_screen_number', message: 'Screen number must be a positive integer between 1 and 999' });
    }
    const cleanName = ((name !== undefined && name !== null && String(name).trim()) || `Screen ${num}`).trim().substring(0, 100);

    // 🛡️ AUTHORITATIVE SAAS PLAN MAX_SCREENS QUOTA CHECK
    const restoRows = await query('SELECT plan_tier, subscription_type, mandate_status, business_type, service_model FROM restaurants WHERE id = $1', [targetId]);
    const currentResto = restoRows[0] || {};
    const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
    const planTier = (currentResto.plan_tier || 'cinema_pro').toLowerCase();
    const isUnlimitedCinema = isComplimentary || planTier.includes('enterprise') || planTier === 'vip' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan';
    const cinemaProfile = resolveBusinessProfile({ business_type: currentResto.business_type, service_model: currentResto.service_model });
    const isCinemaVenue = cinemaProfile.service_model === 'cinema' || planTier.startsWith('cinema_');
    if (!isCinemaVenue) {
      return res.status(403).json({
        success: false,
        error: 'feature_locked',
        feature: 'screens_enabled',
        message: 'Cinema management is only available for Cinema & Theatre tenants.'
      });
    }

    if (!isUnlimitedCinema) {
      const planRow = await fetchSaasPlanForResto(query, currentResto);
      if (isPlanFlagDisabled(planRow.screens_enabled)) {
        return res.status(403).json({
          success: false,
          error: 'feature_locked',
          feature: 'screens_enabled',
          message: 'Cinema screens are disabled in your current SaaS plan. Please upgrade your plan to unlock screens.'
        });
      }
      const maxScreensAllowed = (currentResto.max_screens !== undefined && currentResto.max_screens !== null)
        ? Number(currentResto.max_screens)
        : ((planRow.max_screens !== undefined && planRow.max_screens !== null) ? Number(planRow.max_screens) : 9999);
      const countRes = await query('SELECT COUNT(*) as count FROM restaurant_cinema_screens WHERE restaurant_id = $1 AND active = true', [targetId]);
      const activeScreens = Number(countRes[0]?.count) || 0;

      if (activeScreens >= maxScreensAllowed) {
        return res.status(403).json({
          success: false,
          error: 'plan_limit_reached',
          resource: 'screens',
          limit: maxScreensAllowed,
          current_count: activeScreens,
          message: `Your current SaaS plan allows a maximum of ${maxScreensAllowed} Audi Screen${maxScreensAllowed > 1 ? 's' : ''}. You currently have ${activeScreens} active screen${activeScreens > 1 ? 's' : ''}. Please upgrade your plan to add more screens.`
        });
      }
    }

    const existing = await query(
      'SELECT id FROM restaurant_cinema_screens WHERE restaurant_id = $1 AND screen_number = $2',
      [targetId, num]
    );
    if (existing && existing.length > 0) {
      return res.status(400).json({ error: 'duplicate_screen', message: `Screen ${num} already exists for this cinema.` });
    }

    const result = await query(`
      INSERT INTO restaurant_cinema_screens (restaurant_id, screen_number, name, active)
      VALUES ($1, $2, $3, true)
      RETURNING *
    `, [targetId, num, cleanName]);

    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SCREEN_CREATED', `Created Screen ${num} (${cleanName})`);

    res.json({ success: true, screen: result[0] });
  } catch (err) {
    console.error('Create cinema screen error:', err);
    res.status(500).json({ error: 'Failed to create cinema screen' });
  }
});

// PUT /api/admin/cinema/screens/:id - Update screen
router.put('/cinema/screens/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const screenId = parsePositiveInt(req.params.id);
    if (!screenId) return res.status(400).json({ error: 'Valid screen ID is required' });
    const { name, active } = (req.body && typeof req.body === 'object') ? req.body : {};

    let activeBool = null;
    if (active !== undefined && active !== null) {
      if (active === true || active === 1 || active === '1' || String(active).toLowerCase() === 'true') {
        activeBool = true;
      } else if (active === false || active === 0 || active === '0' || String(active).toLowerCase() === 'false') {
        activeBool = false;
      } else {
        return res.status(400).json({ error: 'invalid_input', message: 'Screen active flag must be a boolean' });
      }
    }

    const existingRows = await query(
      'SELECT * FROM restaurant_cinema_screens WHERE id = $1 AND restaurant_id = $2',
      [screenId, targetId]
    );
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Screen not found' });
    }
    const existingScreen = existingRows[0];
    const wasActive = existingScreen.active === true || existingScreen.active === 1 || existingScreen.active === '1' || String(existingScreen.active).toLowerCase() === 'true';

    if (activeBool === true && !wasActive) {
      const restoRows = await query('SELECT plan_tier, subscription_type, mandate_status, business_type, service_model FROM restaurants WHERE id = $1', [targetId]);
      const currentResto = restoRows[0] || {};
      const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
      const planTier = (currentResto.plan_tier || 'cinema_pro').toLowerCase();
      const isUnlimitedCinema = isComplimentary || planTier.includes('enterprise') || planTier === 'vip' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan';
      if (!isUnlimitedCinema) {
        const planRow = await fetchSaasPlanForResto(query, currentResto);
        if (isPlanFlagDisabled(planRow.screens_enabled)) {
          return res.status(403).json({
            success: false,
            error: 'feature_locked',
            feature: 'screens_enabled',
            message: 'Cinema screens are disabled in your current SaaS plan.'
          });
        }
        const maxScreensAllowed = (currentResto.max_screens !== undefined && currentResto.max_screens !== null)
          ? Number(currentResto.max_screens)
          : ((planRow.max_screens !== undefined && planRow.max_screens !== null) ? Number(planRow.max_screens) : 9999);
        const countRes = await query('SELECT COUNT(*) as count FROM restaurant_cinema_screens WHERE restaurant_id = $1 AND active = true AND id != $2', [targetId, screenId]);
        const activeScreens = Number(countRes[0]?.count) || 0;
        if (activeScreens >= maxScreensAllowed) {
          return res.status(403).json({
            success: false,
            error: 'plan_limit_reached',
            resource: 'screens',
            limit: maxScreensAllowed,
            current_count: activeScreens,
            message: `Your current SaaS plan allows a maximum of ${maxScreensAllowed} active Audi Screen${maxScreensAllowed > 1 ? 's' : ''}.`
          });
        }
      }
    }

    if (activeBool === false && wasActive) {
      await ensureOrderColumns();
      const screenNum = existingScreen.screen_number;
      const activeOrders = await query(
        `SELECT id, table_number FROM orders
         WHERE restaurant_id = $1
           AND (
             UPPER(COALESCE(table_number, '')) LIKE $2 OR
             UPPER(COALESCE(table_number, '')) LIKE $3 OR
             UPPER(COALESCE(table_number, '')) LIKE $4 OR
             UPPER(COALESCE(table_number, '')) LIKE $5 OR
             UPPER(COALESCE(table_number, '')) LIKE $6
           )
           AND LOWER(COALESCE(status, 'pending')) NOT IN ('completed', 'cancelled', 'rejected')
           AND (payment_status IS NULL OR payment_status != 'awaiting_pg')
         LIMIT 1`,
        [targetId, `S${screenNum}-%`, `S${screenNum}_%`, `S${screenNum},%`, `SCREEN ${screenNum} - %`, `SCREEN ${screenNum},%`]
      );
      if (activeOrders && activeOrders.length > 0) {
        return res.status(409).json({
          error: 'active_orders_exist',
          message: `Cannot deactivate Screen ${existingScreen.screen_number} while active unsettled orders exist on ${activeOrders[0].table_number}.`
        });
      }
    }

    const cleanName = (name !== undefined && name !== null && String(name).trim() !== '')
      ? String(name).trim().substring(0, 100)
      : null;

    const nextScreenActive = activeBool !== null ? activeBool : existingScreen.active;
    const result = await query(`
      UPDATE restaurant_cinema_screens
      SET name = COALESCE($1, name),
          active = $2,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $3 AND restaurant_id = $4
      RETURNING *
    `, [cleanName, nextScreenActive, screenId, targetId]);

    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SCREEN_UPDATED', `Updated Screen ${existingScreen.screen_number} (ID: ${screenId})`);

    res.json({ success: true, screen: result[0] });
  } catch (err) {
    console.error('Update cinema screen error:', err);
    res.status(500).json({ error: 'Failed to update cinema screen' });
  }
});

// DELETE /api/admin/cinema/screens/:id - Delete screen and cascading seats
router.delete('/cinema/screens/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const screenId = parsePositiveInt(req.params.id);
    if (!screenId) return res.status(400).json({ error: 'Valid screen ID is required' });

    const existingRows = await query(
      'SELECT id, screen_number, name FROM restaurant_cinema_screens WHERE id = $1 AND restaurant_id = $2',
      [screenId, targetId]
    );
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Screen not found' });
    }
    const existingScreen = existingRows[0];

    await ensureOrderColumns();
    const screenNum = existingScreen.screen_number;
    const activeOrders = await query(
      `SELECT id, table_number FROM orders
       WHERE restaurant_id = $1
         AND (
           UPPER(COALESCE(table_number, '')) LIKE $2 OR
           UPPER(COALESCE(table_number, '')) LIKE $3 OR
           UPPER(COALESCE(table_number, '')) LIKE $4 OR
           UPPER(COALESCE(table_number, '')) LIKE $5 OR
           UPPER(COALESCE(table_number, '')) LIKE $6
         )
         AND LOWER(COALESCE(status, 'pending')) NOT IN ('completed', 'cancelled', 'rejected')
         AND (payment_status IS NULL OR payment_status != 'awaiting_pg')
       LIMIT 1`,
      [targetId, `S${screenNum}-%`, `S${screenNum}_%`, `S${screenNum},%`, `SCREEN ${screenNum} - %`, `SCREEN ${screenNum},%`]
    );
    if (activeOrders && activeOrders.length > 0) {
      return res.status(409).json({
        error: 'active_orders_exist',
        message: `Cannot delete Screen ${existingScreen.screen_number} while active unsettled orders exist on ${activeOrders[0].table_number}.`
      });
    }

    const result = await query(
      'DELETE FROM restaurant_cinema_screens WHERE id = $1 AND restaurant_id = $2 RETURNING id',
      [screenId, targetId]
    );

    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'Screen not found' });
    }

    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SCREEN_DELETED', `Deleted Screen ${existingScreen.screen_number} (${existingScreen.name || screenId})`);

    res.json({ success: true, message: 'Screen and seats deleted successfully' });
  } catch (err) {
    console.error('Delete cinema screen error:', err);
    res.status(500).json({ error: 'Failed to delete cinema screen' });
  }
});

// GET /api/admin/cinema/seats - List seats for a screen
router.get('/cinema/seats', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const screenId = req.query.screen_id ? parsePositiveInt(req.query.screen_id) : null;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    if (req.query.screen_id !== undefined && !screenId) {
      return res.status(400).json({ error: 'Valid screen_id is required' });
    }

    let sql = `
      SELECT st.id, st.restaurant_id, st.screen_id, st.row_label, st.seat_number, st.seat_code, st.active,
             sc.screen_number, sc.name as screen_name, sc.active as screen_active
      FROM restaurant_cinema_seats st
      JOIN restaurant_cinema_screens sc ON st.screen_id = sc.id
      WHERE st.restaurant_id = $1
    `;
    const params = [targetId];

    if (screenId) {
      sql += ' AND st.screen_id = $2';
      params.push(screenId);
    }
    sql += ' ORDER BY sc.screen_number ASC, LENGTH(st.row_label) ASC, st.row_label ASC, st.seat_number ASC';

    const seats = await query(sql, params);
    res.json({ success: true, seats: seats || [] });
  } catch (err) {
    console.error('Fetch cinema seats error:', err);
    res.status(500).json({ error: 'Failed to fetch cinema seats' });
  }
});

// POST /api/admin/cinema/seats/batch - Batch add seats for a screen
router.post('/cinema/seats/batch', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const { screen_id, row_label, seat_start = 1, seat_end = 10 } = (req.body && typeof req.body === 'object') ? req.body : {};
    const sid = parseInt(screen_id, 10);
    const row = String(row_label || '').trim().toUpperCase();
    const start = parseInt(seat_start, 10);
    const end = parseInt(seat_end, 10);

    if (!sid || !row || !/^[A-Z0-9]{1,8}$/.test(row) || isNaN(start) || isNaN(end) || start > end || start < 1 || end > 100) {
      return res.status(400).json({ error: 'invalid_input', message: 'Valid screen, alphanumeric row label (e.g. A, max 8 chars), and seat range (1 to 100) required.' });
    }

    const screenCheck = await query(
      'SELECT id, screen_number FROM restaurant_cinema_screens WHERE id = $1 AND restaurant_id = $2',
      [sid, targetId]
    );
    if (!screenCheck || screenCheck.length === 0) {
      return res.status(404).json({ error: 'Screen not found' });
    }
    const screenNum = screenCheck[0].screen_number;

    // 🛡️ AUTHORITATIVE SAAS PLAN MAX_SEATS QUOTA CHECK
    const restoRows = await query('SELECT plan_tier, subscription_type, mandate_status, business_type, service_model FROM restaurants WHERE id = $1', [targetId]);
    const currentResto = restoRows[0] || {};
    const isComplimentary = isAuthoritativeComplimentaryTenant(currentResto);
    const planTier = (currentResto.plan_tier || 'cinema_pro').toLowerCase();
    const isUnlimitedSeats = isComplimentary || planTier.includes('enterprise') || planTier === 'vip' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan';
    const seatProfile = resolveBusinessProfile({ business_type: currentResto.business_type, service_model: currentResto.service_model });
    const isCinemaVenue = seatProfile.service_model === 'cinema' || planTier.startsWith('cinema_');
    if (!isCinemaVenue) {
      return res.status(403).json({
        success: false,
        error: 'feature_locked',
        feature: 'seats_enabled',
        message: 'Cinema seat management is only available for Cinema & Theatre tenants.'
      });
    }

    if (!isUnlimitedSeats) {
      const planRow = await fetchSaasPlanForResto(query, currentResto);
      if (isPlanFlagDisabled(planRow.seats_enabled)) {
        return res.status(403).json({
          success: false,
          error: 'feature_locked',
          feature: 'seats_enabled',
          message: 'Auditorium seat ordering is disabled in your current SaaS plan. Please upgrade your plan to unlock seat ordering.'
        });
      }
      const maxSeatsAllowed = (currentResto.max_seats !== undefined && currentResto.max_seats !== null)
        ? Number(currentResto.max_seats)
        : ((planRow.max_seats !== undefined && planRow.max_seats !== null) ? Number(planRow.max_seats) : 9999);
      const countRes = await query('SELECT COUNT(*) as count FROM restaurant_cinema_seats WHERE restaurant_id = $1 AND active = true', [targetId]);
      const activeSeats = Number(countRes[0]?.count) || 0;
      const seatsToConfigure = (end - start + 1);

      const existingRangeRes = await query(
        'SELECT COUNT(*) as count FROM restaurant_cinema_seats WHERE restaurant_id = $1 AND screen_id = $2 AND UPPER(row_label) = $3 AND seat_number >= $4 AND seat_number <= $5 AND active = true',
        [targetId, sid, row, start, end]
      );
      const existingInBatch = Number(existingRangeRes[0]?.count) || 0;
      const netNewSeats = Math.max(0, seatsToConfigure - existingInBatch);

      if (activeSeats + netNewSeats > maxSeatsAllowed) {
        return res.status(403).json({
          success: false,
          error: 'plan_limit_reached',
          resource: 'seats',
          limit: maxSeatsAllowed,
          current_count: activeSeats,
          requested_count: activeSeats + netNewSeats,
          message: `Your current SaaS plan allows a maximum of ${maxSeatsAllowed} total seats. You currently have ${activeSeats} active seats and requested adding ${netNewSeats} new seats. Please upgrade your plan to configure more seats.`
        });
      }
    }

    let addedCount = 0;
    for (let s = start; s <= end; s++) {
      const seatCode = `S${screenNum}-${row}-${s}`;
      const ins = await query(`
        INSERT INTO restaurant_cinema_seats (restaurant_id, screen_id, row_label, seat_number, seat_code, active)
        VALUES ($1, $2, $3, $4, $5, true)
        ON CONFLICT (restaurant_id, screen_id, row_label, seat_number) DO UPDATE SET active = true
        RETURNING id
      `, [targetId, sid, row, s, seatCode]);
      if (ins && ins.length > 0) addedCount++;
    }

    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SEATS_BATCH_ADDED', `Configured ${addedCount} seats in Screen ${screenNum} Row ${row} (${start}-${end})`);

    res.json({ success: true, message: `Successfully configured ${addedCount} seats in Row ${row}.` });
  } catch (err) {
    console.error('Batch add cinema seats error:', err);
    res.status(500).json({ error: 'Failed to configure cinema seats' });
  }
});

// DELETE /api/admin/cinema/seats/:id - Delete individual seat
router.delete('/cinema/seats/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const seatId = parsePositiveInt(req.params.id);
    if (!seatId) return res.status(400).json({ error: 'Valid seat ID is required' });

    const existingRows = await query(
      `SELECT st.id, st.seat_code, st.row_label, st.seat_number, sc.screen_number
       FROM restaurant_cinema_seats st
       JOIN restaurant_cinema_screens sc ON st.screen_id = sc.id
       WHERE st.id = $1 AND st.restaurant_id = $2`,
      [seatId, targetId]
    );
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Seat not found' });
    }
    const seatRow = existingRows[0];
    const rowLabelUpper = String(seatRow.row_label || '').toUpperCase();
    const canonicalCode = `S${seatRow.screen_number}-${rowLabelUpper}-${seatRow.seat_number}`;
    const formattedSeatCode = `SCREEN ${seatRow.screen_number} - ROW ${rowLabelUpper} - SEAT ${seatRow.seat_number}`;

    await ensureOrderColumns();
    const activeOrders = await query(
      `SELECT id, table_number FROM orders
       WHERE restaurant_id = $1
         AND UPPER(COALESCE(table_number, '')) IN ($2, $3, $4)
         AND LOWER(COALESCE(status, 'pending')) NOT IN ('completed', 'cancelled', 'rejected')
         AND (payment_status IS NULL OR payment_status != 'awaiting_pg')
       LIMIT 1`,
      [targetId, canonicalCode.toUpperCase(), String(seatRow.seat_code || canonicalCode).toUpperCase(), formattedSeatCode]
    );
    if (activeOrders && activeOrders.length > 0) {
      return res.status(409).json({
        error: 'active_orders_exist',
        message: `Cannot delete seat ${canonicalCode} while an active unsettled order exists.`
      });
    }

    const result = await query(
      'DELETE FROM restaurant_cinema_seats WHERE id = $1 AND restaurant_id = $2 RETURNING id',
      [seatId, targetId]
    );

    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'Seat not found' });
    }

    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SEAT_DELETED', `Deleted seat ${canonicalCode} (ID: ${seatId})`);

    res.json({ success: true, message: 'Seat deleted successfully' });
  } catch (err) {
    console.error('Delete cinema seat error:', err);
    res.status(500).json({ error: 'Failed to delete cinema seat' });
  }
});

// PUT /api/admin/cinema/seats/:id - Toggle single seat active/paused status
router.put('/cinema/seats/:id', authenticateToken, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    const seatId = parsePositiveInt(req.params.id);
    if (!seatId) return res.status(400).json({ error: 'Valid seat ID is required' });

    const existingRows = await query(
      `SELECT st.id, st.seat_code, st.row_label, st.seat_number, st.active, sc.screen_number
       FROM restaurant_cinema_seats st
       JOIN restaurant_cinema_screens sc ON st.screen_id = sc.id
       WHERE st.id = $1 AND st.restaurant_id = $2`,
      [seatId, targetId]
    );
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Seat not found' });
    }
    const seatRow = existingRows[0];
    const nextActive = (req.body?.active === true || req.body?.active === 1 || req.body?.active === '1') ? 1 : 0;
    const rowLabelUpper = String(seatRow.row_label || '').toUpperCase();
    const canonicalCode = `S${seatRow.screen_number}-${rowLabelUpper}-${seatRow.seat_number}`;
    const formattedSeatCode = `SCREEN ${seatRow.screen_number} - ROW ${rowLabelUpper} - SEAT ${seatRow.seat_number}`;

    if (nextActive === 0) {
      await ensureOrderColumns();
      const activeOrders = await query(
        `SELECT id FROM orders
         WHERE restaurant_id = $1
           AND UPPER(COALESCE(table_number, '')) IN ($2, $3, $4)
           AND LOWER(COALESCE(status, 'pending')) NOT IN ('completed', 'cancelled', 'rejected')
           AND (payment_status IS NULL OR payment_status != 'awaiting_pg')
         LIMIT 1`,
        [targetId, canonicalCode.toUpperCase(), String(seatRow.seat_code || canonicalCode).toUpperCase(), formattedSeatCode]
      );
      if (activeOrders && activeOrders.length > 0) {
        return res.status(409).json({
          error: 'active_orders_exist',
          message: `Cannot pause seat ${canonicalCode} while an active order exists.`
        });
      }
    }

    const updated = await query(
      'UPDATE restaurant_cinema_seats SET active = $1 WHERE id = $2 AND restaurant_id = $3 RETURNING *',
      [nextActive, seatId, targetId]
    );
    await invalidateTenantCinemaCache(targetId);
    await logAudit(targetId, req.user?.role || 'restaurant_admin', 'CINEMA_SEAT_TOGGLED', `${nextActive ? 'Activated' : 'Paused'} seat ${canonicalCode} (ID: ${seatId})`);

    return res.json({ success: true, seat: updated?.[0] || { ...seatRow, active: nextActive } });
  } catch (err) {
    console.error('Update cinema seat error:', err);
    return res.status(500).json({ error: 'Failed to update cinema seat' });
  }
});

export default router;
