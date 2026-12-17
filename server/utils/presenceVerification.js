import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config/jwt.js';
import { normalizeSpaceType, normalizeSpaceNumber } from './qrSecurity.js';

export const VERIFICATION_MODES = Object.freeze({
  QR_ONLY: 'QR_ONLY',
  GPS_ONLY: 'GPS_ONLY',
  GPS_WITH_STAFF_FALLBACK: 'GPS_WITH_STAFF_FALLBACK',
  STAFF_ONLY: 'STAFF_ONLY'
});

export const ALL_VERIFICATION_MODES = Object.freeze([
  VERIFICATION_MODES.QR_ONLY,
  VERIFICATION_MODES.GPS_ONLY,
  VERIFICATION_MODES.GPS_WITH_STAFF_FALLBACK,
  VERIFICATION_MODES.STAFF_ONLY
]);

export const DEFAULT_VERIFICATION_MODE = VERIFICATION_MODES.GPS_WITH_STAFF_FALLBACK;

export const VALID_VERIFICATION_METHODS = Object.freeze(['GPS', 'STAFF', 'QR']);
export const VALID_VERIFICATION_STATUSES = Object.freeze(['pending', 'verified', 'rejected', 'expired']);

/**
 * Validates if the given value is an exact supported verification mode.
 * @param {string} value
 * @returns {boolean}
 */
export function isValidVerificationMode(value) {
  if (!value || typeof value !== 'string') return false;
  const clean = value.trim().toUpperCase();
  return ALL_VERIFICATION_MODES.includes(clean);
}

/**
 * Normalizes a verification mode safely. Invalid values safely fall back to GPS_WITH_STAFF_FALLBACK.
 * @param {string} value
 * @param {string} fallback
 * @returns {string}
 */
export function normalizeVerificationMode(value, fallback = DEFAULT_VERIFICATION_MODE) {
  if (!value || typeof value !== 'string') return fallback;
  const clean = value.trim().toUpperCase();
  if (ALL_VERIFICATION_MODES.includes(clean)) {
    return clean;
  }
  return fallback;
}

/**
 * Generates an anti-tamper hash binding the presence verification to the exact scanned physical QR context.
 * @param {string} slug
 * @param {string} spaceType
 * @param {string|number} spaceNumber
 * @param {string} qrToken
 * @returns {string} SHA256 hex string
 */
export function generateQrContextHash(slug, spaceType, spaceNumber, qrToken) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const cleanType = normalizeSpaceType(spaceType);
  const cleanNum = normalizeSpaceNumber(spaceNumber);
  const cleanTkn = String(qrToken || '').trim();
  const str = `${cleanSlug}:${cleanType}:${cleanNum}:${cleanTkn}`;
  return crypto.createHash('sha256').update(str).digest('hex');
}

/**
 * Determines whether a restaurant has configured and initialized valid GPS coordinates.
 * @param {Object} resto
 * @returns {boolean}
 */
export function hasRestaurantConfiguredGps(resto = {}) {
  if (!resto || typeof resto !== 'object') return false;
  const lat = Number(resto.latitude);
  const lng = Number(resto.longitude);
  const isLocInitialized = Boolean(
    resto.location_initialized === true ||
    resto.location_initialized === 1 ||
    resto.location_initialized === 'true'
  );
  return Boolean(
    isLocInitialized &&
    resto.latitude != null && resto.longitude != null &&
    !isNaN(lat) && !isNaN(lng) &&
    lat !== 0 && lng !== 0
  );
}

/**
 * Resolves the authoritative effective verification policy across SuperAdmin global controls,
 * plan permissions, and tenant GPS readiness.
 *
 * @param {Object} params
 * @param {boolean} [params.directOrderingEnabled=true] - Authoritative resolved direct ordering capability
 * @param {Object} [params.planPermissions] - SaaS plan permissions object
 * @param {Object} [params.resto] - Restaurant object
 * @param {number} [params.staffTimeoutSeconds=120] - Configured staff timeout seconds
 * @returns {Object} Effective structured policy
 */
export function resolveEffectiveVerificationPolicy({
  directOrderingEnabled,
  planPermissions = {},
  resto = {},
  staffTimeoutSeconds = 120
} = {}) {
  let isEnabled = true;

  if (typeof directOrderingEnabled === 'boolean') {
    isEnabled = directOrderingEnabled;
  } else {
    const isPlanEnabled = planPermissions?.direct_ordering_enabled !== 0 &&
      planPermissions?.direct_ordering_enabled !== false &&
      planPermissions?.direct_ordering_enabled !== '0' &&
      planPermissions?.direct_ordering_enabled !== 'false';

    const isRestoEnabled = resto?.direct_ordering_enabled !== 0 &&
      resto?.direct_ordering_enabled !== false &&
      resto?.direct_ordering_enabled !== '0' &&
      resto?.direct_ordering_enabled !== 'false';

    isEnabled = Boolean(isPlanEnabled && isRestoEnabled);
  }

  const boundedTimeout = Math.min(600, Math.max(30, parseInt(staffTimeoutSeconds, 10) || 120));

  if (!isEnabled) {
    return {
      enabled: false,
      mode: VERIFICATION_MODES.QR_ONLY,
      allowedModes: [VERIFICATION_MODES.QR_ONLY],
      allowedMethods: ['QR'],
      staffFallbackAllowed: false,
      staffTimeoutSeconds: boundedTimeout,
      source: {
        applied: 'direct_ordering_disabled',
        directOrderingEnabled: false
      }
    };
  }

  const parseMenuPreferences = (r) => {
    if (!r) return {};
    const raw = r.menu_preferences;
    if (raw && typeof raw === 'object') return raw;
    if (typeof raw === 'string' && raw.trim()) {
      try { return JSON.parse(raw); } catch (_) { return {}; }
    }
    return {};
  };
  const prefs = parseMenuPreferences(resto);
  const readFlag = (key, defaultVal) => {
    const val = resto?.[key] !== undefined ? resto[key] : prefs?.[key];
    if (val === undefined || val === null) return defaultVal;
    return !(val === false || val === 'false' || val === 0 || val === '0');
  };
  const requireLocationVerification = readFlag('require_location_verification', true);
  const verifyBeforeTableOrdering = readFlag('verify_before_table_ordering', true);
  const showPermissionExplanation = readFlag('show_permission_explanation', true);
  const rawAllowOutside = resto?.allow_outside_geofence !== undefined ? resto.allow_outside_geofence : prefs?.allow_outside_geofence;
  const allowOutsideGeofence = rawAllowOutside === true || rawAllowOutside === 'true' || rawAllowOutside === 1 || rawAllowOutside === '1';
  const rawOutsideAction = String(
    (resto?.outside_geofence_action !== undefined ? resto.outside_geofence_action : prefs?.outside_geofence_action) || ''
  ).trim().toLowerCase();
  const outsideGeofenceAction = allowOutsideGeofence || rawOutsideAction === 'allow'
    ? 'allow'
    : (rawOutsideAction === 'warn' ? 'warn' : 'block');

  const configuredMode = normalizeVerificationMode(resto?.table_verification_mode);
  const hasGps = hasRestaurantConfiguredGps(resto);

  if (!requireLocationVerification || !verifyBeforeTableOrdering) {
    return {
      enabled: true,
      mode: VERIFICATION_MODES.QR_ONLY,
      allowedModes: [VERIFICATION_MODES.QR_ONLY],
      allowedMethods: ['QR'],
      staffFallbackAllowed: false,
      staffTimeoutSeconds: boundedTimeout,
      outsideGeofenceAction,
      showPermissionExplanation,
      source: {
        applied: 'location_verification_disabled',
        directOrderingEnabled: true,
        hasGps
      }
    };
  }

  if (configuredMode === VERIFICATION_MODES.QR_ONLY) {
    return {
      enabled: true,
      mode: VERIFICATION_MODES.QR_ONLY,
      allowedModes: [VERIFICATION_MODES.QR_ONLY],
      allowedMethods: ['QR'],
      staffFallbackAllowed: false,
      staffTimeoutSeconds: boundedTimeout,
      outsideGeofenceAction,
      showPermissionExplanation,
      source: {
        applied: 'configured_qr_only',
        directOrderingEnabled: true,
        hasGps
      }
    };
  }

  if (configuredMode === VERIFICATION_MODES.STAFF_ONLY) {
    return {
      enabled: true,
      mode: VERIFICATION_MODES.STAFF_ONLY,
      allowedModes: [VERIFICATION_MODES.STAFF_ONLY],
      allowedMethods: ['STAFF'],
      staffFallbackAllowed: true,
      staffTimeoutSeconds: boundedTimeout,
      outsideGeofenceAction,
      showPermissionExplanation,
      source: {
        applied: 'configured_staff_only',
        directOrderingEnabled: true,
        hasGps
      }
    };
  }

  if (!hasGps) {
    return {
      enabled: true,
      mode: VERIFICATION_MODES.QR_ONLY,
      allowedModes: [VERIFICATION_MODES.QR_ONLY],
      allowedMethods: ['QR', 'STAFF', 'GPS'],
      staffFallbackAllowed: true,
      staffTimeoutSeconds: boundedTimeout,
      outsideGeofenceAction,
      showPermissionExplanation,
      source: {
        applied: 'restaurant_gps_unconfigured',
        directOrderingEnabled: true,
        hasGps: false
      }
    };
  }

  if (configuredMode === VERIFICATION_MODES.GPS_ONLY) {
    return {
      enabled: true,
      mode: VERIFICATION_MODES.GPS_ONLY,
      allowedModes: [VERIFICATION_MODES.GPS_ONLY],
      allowedMethods: ['GPS'],
      staffFallbackAllowed: false,
      staffTimeoutSeconds: boundedTimeout,
      outsideGeofenceAction,
      showPermissionExplanation,
      source: {
        applied: 'configured_gps_only',
        directOrderingEnabled: true,
        hasGps: true
      }
    };
  }

  return {
    enabled: true,
    mode: VERIFICATION_MODES.GPS_WITH_STAFF_FALLBACK,
    allowedModes: [VERIFICATION_MODES.GPS_WITH_STAFF_FALLBACK],
    allowedMethods: ['GPS', 'STAFF'],
    staffFallbackAllowed: true,
    staffTimeoutSeconds: boundedTimeout,
    outsideGeofenceAction,
    showPermissionExplanation,
    source: {
      applied: 'direct_ordering_active',
      directOrderingEnabled: true,
      hasGps: true
    }
  };
}

/**
 * Signs an authoritative, short-lived opaque Presence Token.
 *
 * @param {Object} params
 * @param {string} params.verificationToken - The unique verification token ID
 * @param {number|string} params.restaurantId - Restaurant ID
 * @param {string} params.slug - Restaurant unique slug
 * @param {string} params.spaceType - Space type ('table', 'cabin', 'room', 'vip')
 * @param {string|number} params.spaceNumber - Space / Table number
 * @param {string} params.verificationMethod - 'GPS' | 'STAFF' | 'QR'
 * @param {string} [params.qrContextHash] - Context hash binding to physical QR scan
 * @param {string} [params.sessionId] - Active Customer Session ID (if established)
 * @param {number} [params.expiryMinutes=20] - Expiration window in minutes
 * @param {string} [params.jwtSecret=JWT_SECRET] - Server signing secret
 * @returns {string} Signed JWT presence authorization token
 */
export function generatePresenceToken({
  verificationToken,
  restaurantId,
  slug,
  spaceType,
  spaceNumber,
  verificationMethod = 'GPS',
  qrContextHash = '',
  sessionId = null,
  expiryMinutes = 20,
  jwtSecret = JWT_SECRET
}) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const cleanType = normalizeSpaceType(spaceType);
  const cleanNum = normalizeSpaceNumber(spaceNumber);
  const cleanMethod = VALID_VERIFICATION_METHODS.includes(String(verificationMethod).toUpperCase())
    ? String(verificationMethod).toUpperCase()
    : 'GPS';

  const payload = {
    vtoken: String(verificationToken || ''),
    restaurant_id: Number(restaurantId),
    slug: cleanSlug,
    space_type: cleanType,
    space_number: cleanNum,
    method: cleanMethod,
    qr_hash: String(qrContextHash || ''),
    session_id: sessionId ? String(sessionId) : null,
    iss_at: Date.now()
  };

  const parsedMinutes = (expiryMinutes !== undefined && expiryMinutes !== null && expiryMinutes !== '')
    ? Number(expiryMinutes)
    : 20;
  const ttlSeconds = Number.isFinite(parsedMinutes) ? Math.round(parsedMinutes * 60) : 1200;
  return jwt.sign(payload, jwtSecret, { expiresIn: ttlSeconds });
}

export const GPS_TOLERANCE = Object.freeze({
  MIN_BUFFER_METERS: 5,
  MAX_BUFFER_METERS: 40,
  ACCURACY_SCALE_FACTOR: 0.35,
  MAX_REJECT_ACCURACY_METERS: 600
});

/**
 * Calculates a bounded, progressive GPS tolerance buffer based on client accuracy.
 * Never allows unbounded accuracy to bypass geofencing.
 *
 * @param {number} accuracyMeters - Client-reported GPS accuracy radius in meters
 * @returns {number} Bounded tolerance in meters
 */
export function calculateEffectiveGpsTolerance(accuracyMeters) {
  const acc = Number(accuracyMeters);
  if (isNaN(acc) || acc <= 0) return GPS_TOLERANCE.MIN_BUFFER_METERS;
  const scaled = acc * GPS_TOLERANCE.ACCURACY_SCALE_FACTOR;
  return Math.min(Math.max(scaled, GPS_TOLERANCE.MIN_BUFFER_METERS), GPS_TOLERANCE.MAX_BUFFER_METERS);
}

/**
 * Authoritatively verifies a Presence Token on the server against the incoming request context.
 *
 * @param {Object} params
 * @param {string} params.presenceToken - The JWT presence token
 * @param {number|string} params.restaurantId - Expected restaurant ID
 * @param {string} params.slug - Expected restaurant slug
 * @param {string} params.spaceType - Expected space type
 * @param {string|number} params.spaceNumber - Expected space number
 * @param {string} [params.qrToken] - Expected physical QR token (if binding check requested)
 * @param {Array<string>} [params.allowedMethods] - Allowed verification methods (e.g. ['GPS'], ['GPS', 'STAFF'])
 * @param {string} [params.jwtSecret=JWT_SECRET] - Server signing secret
 * @returns {{ valid: boolean, reason: string|null, method?: string, allowedMethods?: Array<string>, payload?: Object }}
 */
export function verifyPresenceToken({
  presenceToken,
  restaurantId,
  slug,
  spaceType,
  spaceNumber,
  qrToken = '',
  allowedMethods = null,
  jwtSecret = JWT_SECRET
}) {
  if (!presenceToken || typeof presenceToken !== 'string') {
    return { valid: false, reason: 'missing_presence_token' };
  }

  try {
    const decoded = jwt.verify(presenceToken.trim(), jwtSecret);
    if (!decoded || typeof decoded !== 'object') {
      return { valid: false, reason: 'malformed_presence_token' };
    }

    // 1. Restaurant Tenant Isolation Check
    if (Number(decoded.restaurant_id) !== Number(restaurantId)) {
      return { valid: false, reason: 'tenant_mismatch' };
    }

    if (slug && decoded.slug && String(decoded.slug).toLowerCase() !== String(slug).toLowerCase()) {
      return { valid: false, reason: 'slug_mismatch' };
    }

    // 2. Space Type & Table Number Binding Check
    const tokenSpaceType = normalizeSpaceType(decoded.space_type);
    const expectedSpaceType = normalizeSpaceType(spaceType);
    if (tokenSpaceType !== expectedSpaceType) {
      return { valid: false, reason: 'space_type_mismatch' };
    }

    const tokenSpaceNum = normalizeSpaceNumber(decoded.space_number);
    const expectedSpaceNum = normalizeSpaceNumber(spaceNumber);
    if (tokenSpaceNum !== expectedSpaceNum) {
      return { valid: false, reason: 'table_number_mismatch' };
    }

    const method = String(decoded.method || 'GPS').toUpperCase();

    // 3. Physical QR Context Hash Binding Check (Anti-Replay / Anti-Tamper)
    // For QR verification method, both physical qrToken and qr_hash are strictly mandatory.
    if (method === 'QR') {
      if (!decoded.qr_hash) {
        return { valid: false, reason: 'missing_qr_context_hash' };
      }
      if (!qrToken) {
        return { valid: false, reason: 'missing_qr_token' };
      }
      const expectedHash = generateQrContextHash(slug, spaceType, spaceNumber, qrToken);
      if (decoded.qr_hash !== expectedHash) {
        return { valid: false, reason: 'qr_context_mismatch' };
      }
    } else if (qrToken && decoded.qr_hash) {
      const expectedHash = generateQrContextHash(slug, spaceType, spaceNumber, qrToken);
      if (decoded.qr_hash !== expectedHash) {
        return { valid: false, reason: 'qr_context_mismatch' };
      }
    }

    // 4. Allowed Verification Method Check (GPS vs STAFF vs QR)
    if (Array.isArray(allowedMethods) && allowedMethods.length > 0) {
      const normalizedAllowed = allowedMethods.map(m => String(m).toUpperCase());
      if (!normalizedAllowed.includes(method)) {
        return { valid: false, reason: 'method_not_allowed', method, allowedMethods: normalizedAllowed };
      }
    }

    return { valid: true, reason: null, payload: decoded };
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return { valid: false, reason: 'presence_token_expired' };
    }
    return { valid: false, reason: 'invalid_presence_token' };
  }
}

export default {
  VERIFICATION_MODES,
  ALL_VERIFICATION_MODES,
  DEFAULT_VERIFICATION_MODE,
  VALID_VERIFICATION_METHODS,
  VALID_VERIFICATION_STATUSES,
  GPS_TOLERANCE,
  isValidVerificationMode,
  normalizeVerificationMode,
  generateQrContextHash,
  hasRestaurantConfiguredGps,
  resolveEffectiveVerificationPolicy,
  generatePresenceToken,
  verifyPresenceToken,
  calculateEffectiveGpsTolerance
};
