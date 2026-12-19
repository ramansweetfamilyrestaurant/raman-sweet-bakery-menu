import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { query } from '../db.js';
import { JWT_SECRET } from '../config/jwt.js';
import { resolveCanonicalSubscriptionState } from '../services/subscriptionState.js';

// Fast In-Memory Cache for Subscription Status & Token Version (15s TTL, bounded to prevent unbounded memory growth)
const subStatusCache = new Map();
const SUB_CACHE_TTL_MS = 15000;
const MAX_SUB_CACHE_ENTRIES = 2000;
const tokenVersionCache = new Map(); // adminId -> { version, exists, timestamp }
const TOKEN_VERSION_TTL_MS = 15000;
let publicCacheInvalidator = null;

export function clearTokenVersionCache(adminId) {
  if (adminId) {
    tokenVersionCache.delete(Number(adminId));
  } else {
    tokenVersionCache.clear();
  }
}

// Bounded In-Memory Registry for Revoked Support Impersonation Sessions (2h max TTL)
const revokedImpersonationJtis = new Map();
const IMPERSONATION_REVOKE_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_REVOKED_IMPERSONATIONS = 2000;

export function revokeImpersonationSession(jti) {
  const cleanJti = String(jti || '').trim();
  if (!cleanJti) return false;
  const now = Date.now();
  if (revokedImpersonationJtis.size >= MAX_REVOKED_IMPERSONATIONS) {
    for (const [k, exp] of revokedImpersonationJtis.entries()) {
      if (exp <= now) revokedImpersonationJtis.delete(k);
    }
    if (revokedImpersonationJtis.size >= MAX_REVOKED_IMPERSONATIONS) {
      const oldest = revokedImpersonationJtis.keys().next().value;
      if (oldest !== undefined) revokedImpersonationJtis.delete(oldest);
    }
  }
  revokedImpersonationJtis.set(cleanJti, now + IMPERSONATION_REVOKE_TTL_MS);
  return true;
}

export function isImpersonationRevoked(jti) {
  const cleanJti = String(jti || '').trim();
  if (!cleanJti) return false;
  const exp = revokedImpersonationJtis.get(cleanJti);
  if (!exp) return false;
  if (exp <= Date.now()) {
    revokedImpersonationJtis.delete(cleanJti);
    return false;
  }
  return true;
}

function setSubStatusCacheEntry(restaurantId, payload) {
  if (subStatusCache.size >= MAX_SUB_CACHE_ENTRIES) {
    const oldestKey = subStatusCache.keys().next().value;
    if (oldestKey !== undefined) subStatusCache.delete(oldestKey);
  }
  subStatusCache.set(Number(restaurantId), { payload, timestamp: Date.now() });
}

export function registerPublicCacheInvalidator(fn) {
  if (typeof fn === 'function') publicCacheInvalidator = fn;
}

export function clearSubStatusCache(restaurantId) {
  if (restaurantId) {
    subStatusCache.delete(Number(restaurantId));
  } else {
    subStatusCache.clear();
  }
  if (publicCacheInvalidator) {
    try { publicCacheInvalidator(); } catch (_) { }
  }
}

export async function checkSubscriptionStatus(restaurantId) {
  if (!restaurantId) return { status: 'unknown', active: false };
  
  const rId = Number(restaurantId);
  if (!Number.isInteger(rId) || rId <= 0) {
    return { status: 'invalid', active: false };
  }
  const cached = subStatusCache.get(rId);
  if (cached && (Date.now() - cached.timestamp < SUB_CACHE_TTL_MS)) {
    return cached.payload;
  }

  try {
    const rows = await query('SELECT * FROM restaurants WHERE id = $1', [restaurantId]);
    if (!rows || rows.length === 0) {
      const res = { status: 'not_found', active: false };
      setSubStatusCacheEntry(rId, res);
      return res;
    }
    const resto = rows[0];

    // Explicit Super Admin Suspension check - MUST override all trial & granted access!
    const rawActive = resto.active;
    const isExplicitlySuspended = rawActive === false || rawActive === 0 || rawActive === '0' || String(rawActive).toLowerCase() === 'false';
    if (isExplicitlySuspended) {
      const res = { status: 'suspended', active: false, resto, sub: null, isComplimentary: false };
      setSubStatusCacheEntry(rId, res);
      return res;
    }

    const subRows = await query(
      `SELECT * FROM subscriptions
       WHERE restaurant_id = $1
       ORDER BY CASE
         WHEN status IN ('active', 'trialing', 'awaiting_charge') THEN 0
         WHEN status IN ('paused', 'payment_failed') THEN 1
         WHEN status = 'pending' THEN 2
         ELSE 3
       END ASC, id DESC LIMIT 1`,
      [restaurantId]
    );
    const sub = subRows[0] || null;

    const canonical = resolveCanonicalSubscriptionState({ resto, sub, now: new Date() });
    const payload = {
      status: canonical.status,
      active: canonical.active,
      resto,
      sub,
      isComplimentary: canonical.isComplimentary,
      inGracePeriod: canonical.inGracePeriod,
      accessUntil: canonical.accessUntil,
      badge: canonical.badge
    };

    setSubStatusCacheEntry(rId, payload);
    return payload;
  } catch (err) {
    console.error('Subscription status check error:', err.message);
    return { status: 'unknown', active: false };
  }
}

export function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader))
    ? authHeader.replace(/^Bearer\s+/i, '').trim()
    : '';

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }, async (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token.' });
    }
    try {
      if (user && user.is_impersonated && user.impersonation_jti && isImpersonationRevoked(user.impersonation_jti)) {
        return res.status(401).json({
          error: 'IMPERSONATION_REVOKED',
          message: 'Support impersonation session has been ended. Please start a new session if needed.'
        });
      }

      req.user = user;

      // Enforce token_version invalidation when admin password changes & revoke deleted staff sessions
      if (user && user.id && user.role !== 'superadmin') {
        try {
          const aid = Number(user.id);
          const nowTs = Date.now();
          let cachedTv = tokenVersionCache.get(aid);
          if (!cachedTv || (nowTs - cachedTv.timestamp >= TOKEN_VERSION_TTL_MS)) {
            const tvRows = await query('SELECT COALESCE(token_version, 1) AS token_version FROM admins WHERE id = $1', [aid]);
            cachedTv = (tvRows && tvRows.length > 0)
              ? { exists: true, version: Number(tvRows[0].token_version ?? 1), timestamp: nowTs }
              : { exists: false, version: null, timestamp: nowTs };
            if (tokenVersionCache.size >= MAX_SUB_CACHE_ENTRIES) {
              const oldest = tokenVersionCache.keys().next().value;
              if (oldest !== undefined) tokenVersionCache.delete(oldest);
            }
            tokenVersionCache.set(aid, cachedTv);
          }
          if (cachedTv.exists) {
            const tokVersion = Number(user.token_version ?? 1);
            if (tokVersion !== cachedTv.version) {
              return res.status(401).json({ error: 'Session expired because your password was changed. Please log in again.' });
            }
          } else if (['manager', 'cashier'].includes(String(user.role || '').toLowerCase())) {
            return res.status(401).json({ error: 'Staff session revoked or account removed. Please log in again.' });
          }
        } catch (_) {
          // Ignore if column doesn't exist yet during early boot
        }
      }

      // Attach subscription status for tenant admins without failing open on missing restaurant_id
      if (user && user.role === 'superadmin') {
        req.subscriptionStatus = 'active';
        req.subscriptionActive = true;
      } else if (user && user.restaurant_id) {
        const subInfo = await checkSubscriptionStatus(user.restaurant_id);
        req.restaurant = subInfo.resto;
        req.subscriptionStatus = subInfo.status;
        req.subscriptionActive = subInfo.active;
      } else {
        req.subscriptionStatus = 'unknown';
        req.subscriptionActive = false;
      }

      return next();
    } catch (authErr) {
      return next(authErr);
    }
  });
}

export function requireActiveSubscription(req, res, next) {
  // Super Admin always retains master access
  if (req.user && req.user.role === 'superadmin') {
    return next();
  }

  const status = req.subscriptionStatus || 'unknown';
  const blockedStatuses = ['expired', 'suspended', 'pending', 'bank_approval_pending', 'paused', 'cancelled', 'payment_failed', 'initialized', 'unknown', 'not_found', 'invalid'];
  const isActive = req.subscriptionActive === true && !blockedStatuses.includes(status);
  if (!isActive) {
    return res.status(403).json({
      error: 'SUBSCRIPTION_EXPIRED',
      message: 'Your free trial or SaaS subscription is inactive or has expired. Please renew your subscription to continue using operational features.'
    });
  }

  next();
}

export function requireAdminRole(req, res, next) {
  const allowedRoles = ['restaurant_admin', 'admin', 'superadmin', 'manager', 'cashier'];
  if (req.user && allowedRoles.includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({
    error: 'ADMIN_ROLE_REQUIRED',
    message: 'Access denied. Administrative role required.'
  });
}

export function requireOwnerRole(req, res, next) {
  const ownerRoles = ['restaurant_admin', 'admin', 'superadmin'];
  if (req.user && ownerRoles.includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({
    error: 'OWNER_ROLE_REQUIRED',
    message: 'Access denied. Only the business owner can perform this action.'
  });
}

export function requireManagerOrOwnerRole(req, res, next) {
  const allowedRoles = ['restaurant_admin', 'admin', 'superadmin', 'manager'];
  if (req.user && allowedRoles.includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({
    error: 'MANAGER_ROLE_REQUIRED',
    message: 'Access denied. Manager or Owner role required.'
  });
}

export function requireSuperAdmin(req, res, next) {
  if (req.user && req.user.role === 'superadmin') {
    return next();
  }
  return res.status(403).json({ error: 'Access denied. Superadmin role required.' });
}

export function requireNonImpersonatedAdmin(req, res, next) {
  if (req.user && req.user.is_impersonated) {
    return res.status(403).json({
      error: 'IMPERSONATION_RESTRICTED',
      message: 'This sensitive account or billing action is blocked during a support impersonation session.'
    });
  }
  return next();
}

