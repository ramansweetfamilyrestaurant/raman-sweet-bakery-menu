import express from 'express';
import { query, logAudit } from '../../db.js';
import { authenticateToken, requireActiveSubscription, requireManagerOrOwnerRole, clearSubStatusCache } from '../../middleware/auth.js';
import { clearRestoResolveCache } from '../api.js';
import {
  generateRestaurantQrSecret,
  generateHmacQrToken,
  normalizeSpaceType,
  normalizeSpaceNumber
} from '../../utils/qrSecurity.js';

const router = express.Router();

// ======================================================================
// 🔐 AUTHORITATIVE SERVER-SIDE QR CODE TOKEN GENERATION & SIGNING
// ======================================================================

// POST /api/admin/qr/generate - Authoritative HMAC-SHA256 token generation
router.post('/qr/generate', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity missing from authentication context' });
    req.body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};

    // Ensure authorized admin cannot sign tokens for another tenant
    if (req.body.restaurant_id && Number(req.body.restaurant_id) !== Number(targetId) && req.user?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Unauthorized to generate QR tokens for another restaurant' });
    }

    const restos = await query('SELECT id, slug, qr_secret, custom_domain, counter_ordering_enabled FROM restaurants WHERE id = $1', [targetId]);
    if (!restos || restos.length === 0) return res.status(404).json({ error: 'Restaurant not found' });
    const resto = restos[0];

    // Auto-initialize cryptographically secure random secret if empty
    if (!resto.qr_secret || String(resto.qr_secret).trim() === '') {
      resto.qr_secret = generateRestaurantQrSecret();
      await query('UPDATE restaurants SET qr_secret = $1 WHERE id = $2', [resto.qr_secret, resto.id]);
      clearSubStatusCache(targetId);
      clearRestoResolveCache();
    }

    const generateSingle = (rawType, rawNum) => {
      const canonicalType = normalizeSpaceType(rawType || 'table');
      const canonicalNum = normalizeSpaceNumber(canonicalType === 'counter' ? (rawNum || 'COUNTER') : rawNum);
      if (!canonicalNum) {
        return { error: 'Invalid space identifier' };
      }
      // Canonical token generation for space (counter, table, room, cabin, etc.)
      const token = generateHmacQrToken(resto.slug, canonicalType, canonicalNum, resto.qr_secret);
      const urlParam = canonicalType === 'counter' ? 'counter' : (canonicalType === 'cinema_seat' ? 'cinema' : (canonicalType === 'cabin' ? 'cabin' : canonicalType === 'room' ? 'room' : canonicalType === 'vip' ? 'vip' : 'table'));
      const relativeUrl = `/${resto.slug}?${urlParam}=${encodeURIComponent(canonicalNum)}&tkn=${token}`;
      return {
        canonical_space_type: canonicalType,
        canonical_space_number: canonicalNum,
        param_name: urlParam,
        token,
        relative_url: relativeUrl
      };
    };

    const { space_type, space_number, spaces } = req.body;

    if (Array.isArray(spaces)) {
      if (spaces.length === 0) {
        return res.status(400).json({ error: 'At least one space is required to generate QR tokens.' });
      }
      if (spaces.length > 200) {
        return res.status(400).json({ error: 'Cannot generate more than 200 QR tokens in a single batch.' });
      }
      const results = spaces.map(sp => {
        const safeSp = (sp && typeof sp === 'object') ? sp : {};
        const item = generateSingle(safeSp.space_type || safeSp.spaceType, safeSp.space_number || safeSp.spaceNumber || safeSp.identifier);
        return {
          ...item,
          original_space_type: safeSp.space_type || safeSp.spaceType,
          original_space_number: safeSp.space_number || safeSp.spaceNumber || safeSp.identifier
        };
      });
      return res.json({ success: true, count: results.length, items: results });
    }

    const singleResult = generateSingle(space_type, space_number);
    if (singleResult.error) {
      return res.status(400).json({ error: singleResult.error });
    }
    return res.json({ success: true, ...singleResult });
  } catch (err) {
    console.error('QR generation error:', err);
    res.status(500).json({ error: 'Failed to generate secure QR signature' });
  }
});

// POST /api/admin/qr/rotate-secret - Rotate signing secret with admin authorization
router.post('/qr/rotate-secret', authenticateToken, requireManagerOrOwnerRole, requireActiveSubscription, async (req, res) => {
  try {
    const targetId = req.user?.restaurant_id;
    if (!targetId) return res.status(401).json({ error: 'Restaurant identity missing' });

    const immediate = req.body?.immediate === true || req.body?.immediate === 'true';
    const existingRows = await query('SELECT qr_secret FROM restaurants WHERE id = $1', [targetId]);
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const prevSecret = immediate ? null : (existingRows[0].qr_secret || null);
    const newSecret = generateRestaurantQrSecret();

    try {
      await query(
        `UPDATE restaurants
         SET qr_secret = $1,
             previous_qr_secret = $2,
             qr_secret_rotated_at = $3
         WHERE id = $4`,
        [newSecret, prevSecret, immediate ? null : new Date().toISOString(), targetId]
      );
    } catch (colErr) {
      await query('UPDATE restaurants SET qr_secret = $1 WHERE id = $2', [newSecret, targetId]);
    }
    clearSubStatusCache(targetId);
    clearRestoResolveCache();

    await logAudit(
      targetId,
      req.user?.role || 'restaurant_admin',
      'SECURITY_ROTATE_QR_SECRET',
      `Rotated QR signing secret (${immediate ? 'immediate invalidation' : 'with 24h grace period'}) for restaurant ID ${targetId}`
    );

    res.json({
      success: true,
      immediate,
      grace_period_hours: immediate ? 0 : 24,
      message: immediate
        ? 'QR signing secret rotated immediately. Previously printed QR codes have been invalidated.'
        : 'QR signing secret rotated successfully. Previously printed QR codes remain valid during the 24-hour grace period.'
    });
  } catch (err) {
    console.error('Rotate QR secret error:', err);
    res.status(500).json({ error: 'Failed to rotate QR secret' });
  }
});

export default router;
