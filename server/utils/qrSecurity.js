import crypto from 'crypto';
import { query } from '../db.js';
import { resolveBusinessProfile } from '../config/businessTaxonomy.js';

/**
 * Generates an authoritative HMAC-SHA256 QR token bound to tenant identity,
 * canonical space type, and canonical space identifier.
 *
 * @param {string} slug - Restaurant unique slug
 * @param {string} type - Space type ('table', 'cabin', 'room', 'vip', 'cinema_seat')
 * @param {string|number} num - Space / Table number or cinema seat code
 * @param {string} secret - Restaurant private cryptographically secure signing secret
 * @returns {string} 64-character hexadecimal HMAC-SHA256 signature
 */
export function generateHmacQrToken(slug, type, num, secret) {
  if (!slug || !type || !num || !secret) {
    return '';
  }
  const cleanSlug = String(slug).trim().toLowerCase();
  const cleanType = normalizeSpaceType(type);
  const cleanNum = normalizeSpaceNumber(num);
  const cleanSecret = String(secret).trim();

  if (!cleanSlug || !cleanType || !cleanNum || !cleanSecret) {
    return '';
  }

  const payload = `${cleanSlug}:${cleanType}:${cleanNum}`;
  return crypto.createHmac('sha256', cleanSecret).update(payload, 'utf8').digest('hex');
}

/**
 * Legacy 32-bit TouchQR hash algorithm retained exclusively for migration verification
 * of existing printed physical QR codes during the transition grace period.
 *
 * @param {string} slug
 * @param {string} type
 * @param {string|number} num
 * @param {string} secret
 * @returns {string} 8-character hex token
 */
export function generateLegacyQrToken(slug, type, num, secret) {
  try {
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const cleanType = normalizeSpaceType(type);
    const cleanNum = normalizeSpaceNumber(num);
    const cleanSecret = String(secret || '');

    if (!cleanSlug || !cleanType || !cleanNum || !cleanSecret) return '';

    let hash = 0;
    const str = `${cleanSlug}:${cleanType}:${cleanNum}:${cleanSecret}`;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  } catch (err) {
    return '';
  }
}

/**
 * Primary token generator export defaulting to genuine HMAC-SHA256.
 */
export function generateQrToken(slug, type, num, secret) {
  return generateHmacQrToken(slug, type, num, secret);
}

/**
 * Generates a cryptographically secure 256-bit random signing secret for a restaurant.
 * @returns {string} 64-character hex secret
 */
export function generateRestaurantQrSecret() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Canonical space type normalizer ('table', 'cabin', 'room', 'vip', 'cinema_seat').
 *
 * @param {string} type
 * @returns {string}
 */
export function normalizeSpaceType(type) {
  const t = String(type || '').trim().toLowerCase();
  if (t === 'counter' || t === 'counter_ordering' || t.includes('counter')) return 'counter';
  if (t.includes('cinema') || t.includes('seat')) return 'cinema_seat';
  if (t.includes('cabin')) return 'cabin';
  if (t.includes('room')) return 'room';
  if (t.includes('vip')) return 'vip';
  return 'table';
}

/**
 * Resolves space type prioritizing explicit space_type param, then explicit keywords in
 * rawTable (cinema/seat/cabin/room/vip/counter), then tenant table_prefix, defaulting to 'table'.
 */
export function resolveRequestSpaceType(spaceType, rawTable, resto = {}) {
  const explicit = String(spaceType || '').trim();
  if (explicit) {
    return normalizeSpaceType(explicit);
  }
  const tableStr = String(rawTable || '').trim();
  if (/^(?:screen\s*\d+|s?\d+[\-_:,][a-z0-9]+[\-_:,]\d+)/i.test(tableStr)) {
    return 'cinema_seat';
  }
  if (/(?:table|tbl|cinema|seat|cabin|room|vip|counter)/i.test(tableStr)) {
    return normalizeSpaceType(tableStr);
  }
  const profile = resolveBusinessProfile({
    business_type: resto?.business_type,
    service_model: resto?.service_model
  });
  if (profile.service_model === 'hotel') return 'room';
  if (profile.service_model === 'cinema') return 'cinema_seat';

  const prefix = String(resto?.table_prefix || '').trim();
  if (prefix) {
    return normalizeSpaceType(prefix);
  }
  return 'table';
}

/**
 * Canonical space number / identifier normalizer.
 * Preserves supported alphanumeric identifiers, standardizes cinema seat codes,
 * and normalizes numeric values without defaulting empty inputs to '1'.
 *
 * @param {string|number} num
 * @returns {string}
 */
export function normalizeSpaceNumber(num) {
  if (num === undefined || num === null) return '';
  const s = String(num).trim();
  if (!s) return '';

  const strippedEmoji = s.replace(/^(?:🍽️|🛋️|🏨|👑|🎬|🧾|\s)+/gu, '').trim();
  if (/^counter(?:\s*[:#\-]\s*counter)?$/i.test(strippedEmoji)) return 'COUNTER';

  // Standardize cinema seat pattern: Screen 1 - Row A - Seat 12, S1-A-12, Screen 1, Row A, Seat 12 (supports alphanumeric rows like A1)
  const cinemaMatch = strippedEmoji.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:]([a-zA-Z0-9]+)[\-_:](\d+))/i);
  if (cinemaMatch) {
    const screen = String(parseInt(cinemaMatch[1] || cinemaMatch[4], 10));
    const row = (cinemaMatch[2] || cinemaMatch[5]).toUpperCase();
    const seat = String(parseInt(cinemaMatch[3] || cinemaMatch[6], 10));
    return `S${screen}-${row}-${seat}`;
  }

  // Strip common label prefixes at word/delimiter boundaries (avoids corrupting names like "Seattle" or "T-Lounge")
  const cleaned = s.replace(/^(?:(?:vip\s+lounge|hotel\s+room|private\s+cabin|table|cabin|room|vip|counter|tbl|seat|t(?=[-.\s#]*\d))(?:[\s#.\-:]+|(?=\d|$))|#(?=\d)|🍽️|🛋️|🏨|👑|🎬|🧾|\s)+/i, '').trim();
  if (!cleaned) return '';

  // If numeric, strip leading zeroes (e.g. "05" -> "5")
  if (/^\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }

  return cleaned;
}

function normalizeSpaceNumberLegacy(num) {
  if (num === undefined || num === null) return '';
  const s = String(num).trim();
  if (!s) return '';
  if (s.toLowerCase() === 'counter') return 'COUNTER';
  const cinemaMatch = s.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:]([a-zA-Z0-9]+)[\-_:](\d+))/i);
  if (cinemaMatch) {
    const screen = String(parseInt(cinemaMatch[1] || cinemaMatch[4], 10));
    const row = (cinemaMatch[2] || cinemaMatch[5]).toUpperCase();
    const seat = String(parseInt(cinemaMatch[3] || cinemaMatch[6], 10));
    return `S${screen}-${row}-${seat}`;
  }
  const cleaned = s.replace(/^(?:(?:table|cabin|room|vip|counter|tbl|seat)(?:[\s#.\-:]+|(?=\d|$))|#(?=\d)|🍽️|🛋️|🏨|👑|🎬|🧾|\s)+/i, '').trim();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return String(parseInt(cleaned, 10));
  }
  return cleaned;
}

/**
 * Authoritatively verifies a QR token against tenant identity and space identity.
 * Rejects tampered, cross-tenant, and cross-space tokens using timing-safe comparison.
 *
 * @param {string} slug - Restaurant unique slug
 * @param {string} type - Space type ('table', 'cabin', 'room', 'vip', 'cinema_seat')
 * @param {string|number} num - Space number / seat identifier
 * @param {string} secret - Restaurant private signing secret
 * @param {string} token - The QR token supplied in request (?tkn=...)
 * @param {object} [options={}] - Optional verification flags
 * @param {boolean} [options.allowLegacy] - Explicit legacy migration control
 * @returns {{ valid: boolean, reason: string|null, legacy?: boolean }}
 */
export function verifyQrToken(slug, type, num, secret, token, options = {}) {
  try {
    // 1. Missing Token Check
    if (token === undefined || token === null || String(token).trim() === '') {
      return { valid: false, reason: 'missing_token' };
    }

    const tokenStr = String(token).trim();

    // 2. Missing Identity Inputs or Secret Check
    if (!slug || !type || !num || !secret) {
      return { valid: false, reason: 'invalid_input' };
    }

    const cleanSlug = String(slug).trim().toLowerCase();
    const cleanType = normalizeSpaceType(type);
    const cleanNum = normalizeSpaceNumber(num);
    const cleanSecret = String(secret).trim();

    if (!cleanSlug || !cleanType || !cleanNum || !cleanSecret) {
      return { valid: false, reason: 'invalid_input' };
    }

    // 3. Format Validation (HMAC-SHA256: 64 hex characters; Legacy: 8-32 hex characters)
    if (!/^[0-9a-fA-F]{8,64}$/.test(tokenStr)) {
      return { valid: false, reason: 'malformed_token' };
    }

    const rawInputNum = options && options.rawSpaceNumber ? String(options.rawSpaceNumber).trim() : String(num).trim();
    const verificationCandidates = [cleanNum];
    const addEquivalentCandidate = (cand) => {
      const c = String(cand || '').trim();
      if (c && !verificationCandidates.includes(c) && normalizeSpaceNumber(c) === cleanNum) {
        verificationCandidates.push(c);
      }
    };
    addEquivalentCandidate(rawInputNum);
    addEquivalentCandidate(rawInputNum.replace(/^(?:table|cabin|room|vip|counter|tbl|seat)\s*/i, '').trim());
    addEquivalentCandidate(normalizeSpaceNumberLegacy(rawInputNum));
    addEquivalentCandidate(normalizeSpaceNumberLegacy(num));

    // 4. Primary: HMAC-SHA256 Verification (64 hex characters)
    if (tokenStr.length === 64) {
      const bufToken = Buffer.from(tokenStr.toLowerCase(), 'hex');
      const matchesWithSecret = (secretCandidate) => {
        if (!secretCandidate) return false;
        for (const candidateNum of verificationCandidates) {
          const payload = `${cleanSlug}:${cleanType}:${candidateNum}`;
          const expectedToken = crypto.createHmac('sha256', String(secretCandidate).trim()).update(payload, 'utf8').digest('hex');
          const bufExpected = Buffer.from(expectedToken.toLowerCase(), 'hex');
          if (bufToken.length === bufExpected.length && crypto.timingSafeEqual(bufToken, bufExpected)) {
            return true;
          }
        }
        return false;
      };

      if (matchesWithSecret(cleanSecret)) {
        return { valid: true, reason: null, legacy: false };
      }

      const prevSecret = options?.previousSecret ? String(options.previousSecret).trim() : '';
      if (prevSecret) {
        const graceHours = Number(options?.gracePeriodHours) > 0 ? Number(options.gracePeriodHours) : 24;
        let withinGrace = true;
        if (options?.secretRotatedAt) {
          const rotatedMs = new Date(options.secretRotatedAt).getTime();
          if (Number.isFinite(rotatedMs)) {
            withinGrace = (Date.now() - rotatedMs) <= (graceHours * 3600 * 1000);
          }
        }
        if (withinGrace && matchesWithSecret(prevSecret)) {
          return { valid: true, reason: null, legacy: false, gracePeriod: true };
        }
      }

      return { valid: false, reason: 'invalid_token' };
    }

    // 5. Strict Security: When modern HMAC is required (all security-sensitive operations:
    // orders, presence verification, waiter/staff requests, table order queries),
    // any legacy/non-64 token MUST be rejected immediately.
    if (options.requireHmac === true) {
      return {
        valid: false,
        reason: 'legacy_token_deprecated',
        legacy: true,
        message: 'Legacy QR token format is deprecated. Modern HMAC-SHA256 QR code is required.'
      };
    }

    // 6. Non-sensitive fallback check (only when requireHmac is false AND grace period is explicitly enabled).
    // Note: NEVER use predictable public metadata secrets (e.g. `${restoId}_${slug}_tq`). Only server cleanSecret is tested.
    const isGracePeriodActive = options.allowLegacy === true && process.env.ENABLE_LEGACY_QR_GRACE_PERIOD !== 'false';
    if (!isGracePeriodActive) {
      return { valid: false, reason: 'legacy_token_deprecated', legacy: true };
    }

    const tokenNormalized = tokenStr.toLowerCase().padStart(8, '0');

    let isLegacyMatch = false;
    for (const candidateNum of verificationCandidates) {
      const legacyStr = `${cleanSlug}:${cleanType}:${candidateNum}:${cleanSecret}`;
      let legacyHash = 0;
      for (let idx = 0; idx < legacyStr.length; idx++) {
        const ch = legacyStr.charCodeAt(idx);
        legacyHash = ((legacyHash << 5) - legacyHash) + ch;
        legacyHash = legacyHash & legacyHash;
      }
      const legacyExpected = Math.abs(legacyHash).toString(16).padStart(8, '0');
      if (legacyExpected && tokenNormalized.length === legacyExpected.length) {
        try {
          if (crypto.timingSafeEqual(Buffer.from(tokenNormalized, 'utf8'), Buffer.from(legacyExpected.toLowerCase(), 'utf8'))) {
            isLegacyMatch = true;
            break;
          }
        } catch {
          if (tokenNormalized === legacyExpected.toLowerCase()) {
            isLegacyMatch = true;
            break;
          }
        }
      }
    }

    if (isLegacyMatch) {
      return { valid: true, reason: null, legacy: true };
    }

    return { valid: false, reason: 'invalid_token' };
  } catch (err) {
    return { valid: false, reason: 'invalid_token' };
  }
}

/**
 * Strict database-backed validation of physical space configuration and capacity.
 * Ensures nonexistent, unconfigured, or inactive cinema seats and dining spaces are rejected.
 *
 * @param {object} resto - Restaurant record
 * @param {string} resolvedSpaceType - Canonical space type ('table', 'cabin', 'room', 'vip', 'cinema_seat')
 * @param {string} resolvedSpaceNum - Canonical space identifier
 * @returns {Promise<{ valid: boolean, error?: string, message?: string }>}
 */
export async function validateSpaceCapacity(resto, resolvedSpaceType, resolvedSpaceNum, planPermissions = null) {
  if (!resto || !resolvedSpaceType || !resolvedSpaceNum) {
    return {
      valid: false,
      error: 'invalid_table_number',
      message: 'Space type and number are required'
    };
  }

  // 0. Counter Ordering Validation: Server-authoritative capability check
  if (resolvedSpaceType === 'counter') {
    if (resolvedSpaceNum !== 'COUNTER') {
      return {
        valid: false,
        error: 'invalid_table_number',
        message: 'Invalid counter identifier. Expected "COUNTER".'
      };
    }
    const isCounterEnabled = Boolean(
      resto.counter_ordering_enabled === 1 ||
      resto.counter_ordering_enabled === true ||
      resto.counter_ordering_enabled === '1'
    );
    if (!isCounterEnabled) {
      return {
        valid: false,
        error: 'counter_ordering_disabled',
        message: 'Counter QR ordering is disabled for this restaurant.'
      };
    }
    return { valid: true };
  }

  const isComplimentary = Boolean(planPermissions?.isComplimentary) ||
    String(resto.subscription_type || '').toUpperCase() === 'ADMIN_GRANTED' ||
    String(resto.mandate_status || '').toLowerCase() === 'admin_granted';
  const isEnabled = (val, def = true) => {
    if (val === undefined || val === null) return def;
    return val === 1 || val === true || val === '1' || String(val).trim().toLowerCase() === 'true';
  };
  const clampByPlanLimit = (baseMax, planLimitVal) => {
    if (planLimitVal === undefined || planLimitVal === null || planLimitVal === '') return baseMax;
    const n = Number(planLimitVal);
    if (!Number.isFinite(n) || n < 0) return baseMax;
    return Math.min(baseMax, n);
  };

  // 1. Cinema Seat Validation: Authoritative database check against configured screens & seats
  if (resolvedSpaceType === 'cinema_seat') {
    if (planPermissions && !isComplimentary) {
      if (!isEnabled(planPermissions.screens_enabled, true) || !isEnabled(planPermissions.seats_enabled, true)) {
        return {
          valid: false,
          error: 'invalid_table_number',
          message: 'Cinema screens or seat ordering is not enabled on the current plan.'
        };
      }
    }

    const isDbBoolActive = (val) => val !== false && val !== 0 && val !== '0' && String(val).toLowerCase() !== 'false' && String(val).toLowerCase() !== 'f';
    const cMatch = String(resolvedSpaceNum).match(/^S?(\d+)-([A-Za-z0-9]+)-(\d+)$/i);
    if (!cMatch) {
      // Count-only Cinema fallback: allow numeric "Seat N" ONLY when no explicit screens/seats exist
      if (/^\d+$/.test(String(resolvedSpaceNum).trim())) {
        const seatOnlyNum = parseInt(String(resolvedSpaceNum).trim(), 10);
        const totalSeatsCap = Math.max(0, Number(resto?.total_seats ?? 0) || 0);
        if (seatOnlyNum > 0 && seatOnlyNum <= totalSeatsCap) {
          try {
            const cfgCounts = await query(`
              SELECT
                (SELECT COUNT(*) FROM restaurant_cinema_screens WHERE restaurant_id = $1) AS screen_count,
                (SELECT COUNT(*) FROM restaurant_cinema_seats WHERE restaurant_id = $1) AS seat_count
            `, [resto.id]);
            const hasExplicitCfg = (Number(cfgCounts?.[0]?.screen_count || 0) > 0) || (Number(cfgCounts?.[0]?.seat_count || 0) > 0);
            if (!hasExplicitCfg) {
              return { valid: true };
            }
          } catch (_) { }
        }
      }
      return {
        valid: false,
        error: 'invalid_table_number',
        message: `Cinema seat "${resolvedSpaceNum}" format is invalid. Expected format e.g. Screen 1, Row A, Seat 12.`
      };
    }

    const dbScreenNum = parseInt(cMatch[1], 10);
    const dbRowLabel = cMatch[2].toUpperCase();
    const dbSeatNum = parseInt(cMatch[3], 10);

    if (planPermissions && !isComplimentary) {
      const maxPlanScreens = Number(planPermissions.max_screens);
      if (planPermissions.max_screens !== undefined && planPermissions.max_screens !== null && planPermissions.max_screens !== '' && Number.isFinite(maxPlanScreens) && maxPlanScreens >= 0 && dbScreenNum > maxPlanScreens) {
        return {
          valid: false,
          error: 'invalid_table_number',
          message: `Screen ${dbScreenNum} exceeds the active plan limit of ${maxPlanScreens} screen(s).`
        };
      }
    }

    try {
      const seatCheck = await query(`
        SELECT s.id, s.active, sc.active as screen_active
        FROM restaurant_cinema_seats s
        JOIN restaurant_cinema_screens sc ON s.screen_id = sc.id
        WHERE s.restaurant_id = $1 AND sc.screen_number = $2 AND UPPER(s.row_label) = $3 AND s.seat_number = $4
      `, [resto.id, dbScreenNum, dbRowLabel, dbSeatNum]);

      if (!seatCheck || seatCheck.length === 0) {
        return {
          valid: false,
          error: 'invalid_table_number',
          message: `Cinema seat Screen ${dbScreenNum} Row ${dbRowLabel} Seat ${dbSeatNum} does not exist in this cinema.`
        };
      }

      if (!isDbBoolActive(seatCheck[0].active) || !isDbBoolActive(seatCheck[0].screen_active)) {
        return {
          valid: false,
          error: 'invalid_table_number',
          message: `Cinema seat Screen ${dbScreenNum} Row ${dbRowLabel} Seat ${dbSeatNum} is currently inactive.`
        };
      }

      return { valid: true };
    } catch (dbErr) {
      console.error('Cinema seat database verification error:', dbErr);
      return {
        valid: false,
        error: 'seat_validation_failed',
        message: 'Failed to validate cinema seat against database configuration.'
      };
    }
  }

  // 2. Physical Dining Space Capacity Validation: No fallback to total_tables!
  let maxAllowed = 0;
  if (resolvedSpaceType === 'cabin') {
    maxAllowed = Number(resto.total_cabins) || 0;
    if (planPermissions && !isComplimentary) {
      if (!isEnabled(planPermissions.cabins_enabled, true)) maxAllowed = 0;
      else maxAllowed = clampByPlanLimit(maxAllowed, planPermissions.max_cabins);
    }
  } else if (resolvedSpaceType === 'room') {
    maxAllowed = Number(resto.total_rooms) || 0;
    if (planPermissions && !isComplimentary) {
      if (!isEnabled(planPermissions.rooms_enabled, true)) maxAllowed = 0;
      else maxAllowed = clampByPlanLimit(maxAllowed, planPermissions.max_rooms);
    }
  } else if (resolvedSpaceType === 'vip') {
    maxAllowed = Number(resto.total_vip) || 0;
    if (planPermissions && !isComplimentary) {
      if (!isEnabled(planPermissions.vip_enabled, true)) maxAllowed = 0;
      else maxAllowed = clampByPlanLimit(maxAllowed, planPermissions.max_vip);
    }
  } else {
    maxAllowed = Number(resto.total_tables) || 0;
    if (planPermissions && !isComplimentary) {
      if (!isEnabled(planPermissions.tables_enabled, true)) maxAllowed = 0;
      else maxAllowed = clampByPlanLimit(maxAllowed, planPermissions.max_tables);
    }
  }

  if (maxAllowed <= 0) {
    return {
      valid: false,
      error: 'invalid_table_number',
      message: `This restaurant does not have ${resolvedSpaceType} spaces configured.`
    };
  }

  if (!/^\d+$/.test(String(resolvedSpaceNum))) {
    return {
      valid: false,
      error: 'invalid_table_number',
      message: `${resolvedSpaceType} #${resolvedSpaceNum} is not registered for this restaurant.`
    };
  }
  const spaceNum = parseInt(resolvedSpaceNum, 10);
  if (isNaN(spaceNum) || spaceNum < 1 || spaceNum > maxAllowed) {
    return {
      valid: false,
      error: 'invalid_table_number',
      message: `${resolvedSpaceType} #${resolvedSpaceNum} is not registered for this restaurant.`
    };
  }

  return { valid: true };
}

/**
 * Validates whether token string conforms to supported hex token format
 * (supports both 64-character HMAC-SHA256 signatures and 8-32 character legacy migration tokens).
 *
 * @param {string} token
 * @returns {boolean}
 */
export function isValidQrTokenFormat(token) {
  if (!token || typeof token !== 'string') return false;
  return /^[0-9a-fA-F]{8,64}$/.test(token.trim());
}

/**
 * Strict validator for modern 64-character HMAC-SHA256 signatures.
 *
 * @param {string} token
 * @returns {boolean}
 */
export function isValidHmacTokenFormat(token) {
  if (!token || typeof token !== 'string') return false;
  return /^[0-9a-fA-F]{64}$/.test(token.trim());
}

export const RESERVED_PLATFORM_SLUGS = new Set([
  'menu', 'admin', 'superadmin', 'super-admin', 'register', 'billing', 'kitchen',
  'api', 'uploads', 'assets', 'images', 'static', 'favicon', 'robots', 'sitemap',
  'touchqr-demo', 'default', 'null', 'undefined', 'home', 'index', 'login', 'logout',
  'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'security', 'contact',
  'r', 'auth', 'setup', 'onboarding'
]);

export function sanitizeTenantSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function isReservedSlug(rawSlug) {
  const clean = sanitizeTenantSlug(rawSlug);
  return !clean || clean.length < 2 || RESERVED_PLATFORM_SLUGS.has(clean);
}

export default {
  generateHmacQrToken,
  generateLegacyQrToken,
  generateQrToken,
  generateRestaurantQrSecret,
  normalizeSpaceType,
  normalizeSpaceNumber,
  verifyQrToken,
  validateSpaceCapacity,
  isValidQrTokenFormat,
  isValidHmacTokenFormat,
  RESERVED_PLATFORM_SLUGS,
  sanitizeTenantSlug,
  isReservedSlug
};

