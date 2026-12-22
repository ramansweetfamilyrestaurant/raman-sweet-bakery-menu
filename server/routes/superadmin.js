import crypto from 'crypto';
import express from 'express';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query, runAutoDataSummarization, logAudit, saveR2ImageToDb, saveImageToDb, purgeLocalR2DiskCache, withTransaction, getDbType, ensureSaasCouponsTable } from '../db.js';
import { authenticateToken, clearSubStatusCache, revokeImpersonationSession } from '../middleware/auth.js';
import { clearRestoResolveCache, clearMenuBundleCache } from './api.js';
import { fetchBoundedExternalImageBuffer } from './admin.js';
import { isR2Active, uploadImageToR2, deleteImageFromR2 } from '../services/r2ImageService.js';
import { createCashfreeSubscriptionSession, getCashfreeConfigAsync } from '../services/cashfree.js';
import { JWT_SECRET } from '../config/jwt.js';
import { superAdminLoginRateLimiter, supportTicketReplyRateLimiter } from '../middleware/rateLimiters.js';
import { resolveCanonicalSubscriptionState, isAuthoritativeComplimentaryTenant, resolveAuthoritativeEntitlements, resolveTenantSubscriptions, parseFeatureOverrides, hasCustomPlanPrice } from '../services/subscriptionState.js';
import { resolveBusinessCategoryFromType, resolveBusinessProfile } from '../config/businessTaxonomy.js';
import { validateReplyInput, validateStatusTransition, VALID_STATUSES, VALID_PRIORITIES, VALID_CATEGORIES, normalizeCategory } from '../services/supportTicketService.js';
import { fetchPlatformAuditLogs } from '../services/auditLogService.js';
import { generateRestaurantQrSecret, isReservedSlug, sanitizeTenantSlug } from '../utils/qrSecurity.js';
import { normalizeVerificationMode } from '../utils/presenceVerification.js';
import { buildLoginLockKey, checkAccountLockout, recordFailedLogin, clearLoginFailures } from '../utils/authSecurity.js';
import auditArchivesRouter from './auditArchives.js';
import { sendSupportReplyEmail, sendTestEmail, isEmailConfigured } from '../services/emailService.js';
import { addVercelDomain, removeVercelDomain } from '../utils/vercelDomains.js';

const parsePositiveInt = (val) => {
  const s = String(val ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
};

function getAppBaseUrl(req) {
  if (process.env.APP_BASE_URL && !process.env.APP_BASE_URL.includes('onrender.com')) {
    return process.env.APP_BASE_URL.replace(/\/$/, '');
  }
  const host = String(req?.headers?.host || '').trim().toLowerCase();
  const hostName = host.split(':')[0];
  if (host && (hostName === 'localhost' || hostName === '127.0.0.1' || hostName === 'touchqr.in' || hostName.endsWith('.touchqr.in') || hostName.endsWith('.vercel.app'))) {
    const proto = (hostName === 'localhost' || hostName === '127.0.0.1') ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://touchqr.in';
}

function matchesPlanSubscriber(resto, plan) {
  if (!resto || !plan) return false;
  const rTier = String(resto.plan_tier || 'pro').toLowerCase().trim();
  const pKey = String(plan.key || '').toLowerCase().trim();
  const planInd = String(plan.industry || (pKey.startsWith('hotel') ? 'hotel' : pKey.startsWith('cinema') ? 'cinema' : 'restaurant')).toLowerCase();

  const profile = resolveBusinessProfile(resto || {});
  const sModel = String(profile.service_model || '').toLowerCase();
  const bCat = String(resto.business_category || '').toLowerCase();

  const isHotel = sModel === 'hotel' || bCat === 'hotel';
  const isCinema = sModel === 'cinema' || bCat === 'cinema';
  const bizInd = isHotel ? 'hotel' : (isCinema ? 'cinema' : 'restaurant');

  if (bizInd !== planInd) return false;
  if (rTier === pKey) return true;

  if (bizInd === 'hotel') {
    if (rTier === 'basic' && pKey === 'hotel_basic') return true;
    if (rTier === 'pro' && pKey === 'hotel_pro') return true;
    if ((rTier === 'enterprise' || rTier.includes('vip')) && pKey === 'hotel_enterprise') return true;
  } else if (bizInd === 'cinema') {
    if (rTier === 'basic' && pKey === 'cinema_basic') return true;
    if (rTier === 'pro' && pKey === 'cinema_pro') return true;
    if ((rTier === 'enterprise' || rTier.includes('vip')) && pKey === 'cinema_enterprise') return true;
  } else {
    if (rTier === 'vip_ultra_plan' && pKey === 'vip_ultra_plan') return true;
    if (rTier === 'enterprise' && pKey === 'enterprise') return true;
    if (rTier === 'vip' && (pKey === 'vip_ultra_plan' || pKey === 'enterprise')) return true;
  }

  return false;
}

function projectTenantSummary(r, sub, countMap, adminMap, planMap, paidSub = null, todayScansMap = {}, orders10dMap = {}) {
  const isSuspended = r.active === false || r.active === 0 || r.active === '0' || r.active === 'false';
  const effectiveSub = (sub && (sub.subscription_type === 'ADMIN_GRANTED' || sub.gateway === 'admin_granted') && sub.status !== 'active' && paidSub && paidSub.status === 'active')
    ? paidSub
    : sub;
  const isVip = isAuthoritativeComplimentaryTenant(r, effectiveSub);
  const canonicalState = resolveCanonicalSubscriptionState({ resto: r, sub: effectiveSub, now: new Date() });
  const tierKey = (r.plan_tier || 'pro').toLowerCase().trim();
  const profile = resolveBusinessProfile(r || {});
  const sModel = (profile.service_model || '').toLowerCase();
  const isHotel = sModel === 'hotel';
  const isCinema = sModel === 'cinema';

  let resolvedTierKey = tierKey;
  if (isHotel && !resolvedTierKey.startsWith('hotel_')) {
    if (resolvedTierKey === 'basic') resolvedTierKey = 'hotel_basic';
    else if (resolvedTierKey === 'pro') resolvedTierKey = 'hotel_pro';
    else if (resolvedTierKey === 'enterprise' || resolvedTierKey.includes('vip')) resolvedTierKey = 'hotel_enterprise';
  } else if (isCinema && !resolvedTierKey.startsWith('cinema_')) {
    if (resolvedTierKey === 'basic') resolvedTierKey = 'cinema_basic';
    else if (resolvedTierKey === 'pro') resolvedTierKey = 'cinema_pro';
    else if (resolvedTierKey === 'enterprise' || resolvedTierKey.includes('vip')) resolvedTierKey = 'cinema_enterprise';
  }

  const matchedPlan = planMap ? (planMap[resolvedTierKey] || planMap[tierKey]) : null;

  const basePlanName = matchedPlan?.name || (r.plan_name || `${tierKey.toUpperCase()} Plan`);
  const effectivePlanName = isVip
    ? (tierKey === "enterprise" ? "Enterprise VIP Access" : (basePlanName.includes("VIP") ? basePlanName : `${basePlanName} (VIP Access)`))
    : basePlanName;

  const rawPrice = hasCustomPlanPrice(r)
    ? Number(r.custom_plan_price)
    : ((r.plan_price !== undefined && r.plan_price !== null && r.plan_price !== '')
      ? Number(r.plan_price)
      : (effectiveSub && effectiveSub.amount !== undefined && effectiveSub.amount !== null && effectiveSub.amount !== ''
          ? Number(effectiveSub.amount)
          : (matchedPlan ? Number(matchedPlan.price) : 999)));

  const effectivePlanPrice = isVip ? 0 : (isNaN(rawPrice) ? 999 : rawPrice);
  const effectivePlanTier = tierKey;
  const effectiveStatus = isSuspended ? 'suspended' : canonicalState.status;

  const isVipSub = effectiveSub && (effectiveSub.subscription_type === 'ADMIN_GRANTED' || effectiveSub.gateway === 'admin_granted');
  const vipExpiry = (r.plan_expires_at !== undefined && r.plan_expires_at !== null && String(r.plan_expires_at).trim() !== '')
    ? r.plan_expires_at
    : (isVipSub ? (effectiveSub.current_period_end || null) : null);
  const parsedYear = vipExpiry && !isNaN(new Date(vipExpiry).getFullYear()) ? new Date(vipExpiry).getFullYear() : null;
  const isLifetime = isVip && (!vipExpiry || String(vipExpiry).toLowerCase() === 'lifetime' || (parsedYear !== null && parsedYear > 2030));

  const effectiveAccessUntil = isVip
    ? (isLifetime ? 'Lifetime' : vipExpiry)
    : (canonicalState.accessUntil || effectiveSub?.current_period_end || r.trial_ends_at || r.plan_expires_at || null);

  const { qr_secret, ...safeR } = r;

  const underlyingPaidSub = paidSub || (effectiveSub && effectiveSub.subscription_type === 'PAID' && effectiveSub.gateway !== 'admin_granted' ? effectiveSub : null);
  const underlyingAutoRenew = underlyingPaidSub
    ? (underlyingPaidSub.auto_renew !== undefined ? Number(underlyingPaidSub.auto_renew) : 1)
    : (effectiveSub?.auto_renew !== undefined ? Number(effectiveSub.auto_renew) : (r.auto_debit_enabled ? Number(r.auto_debit_enabled) : 0));

  const effectiveAutoRenew = isVip ? 0 : underlyingAutoRenew;
  const hasUnderlyingPaidSub = Boolean(
    underlyingPaidSub && (
      underlyingPaidSub.status === 'active' ||
      (underlyingPaidSub.status === 'cancelled' && underlyingPaidSub.current_period_end && new Date(underlyingPaidSub.current_period_end) >= new Date())
    ) && underlyingPaidSub.status !== 'pending'
  );

  return {
    ...safeR,
    business_type: profile.business_type,
    service_model: profile.service_model,
    business_category: profile.business_category || resolveBusinessCategoryFromType(profile.business_type),
    food_type: profile.food_type,
    is_pure_veg: profile.is_pure_veg,
    active: !isSuspended,
    dish_count: countMap[r.id] || 0,
    today_scans: todayScansMap[r.id] || 0,
    owner_username: adminMap[r.id] || 'N/A',
    plan_name: effectivePlanName,
    is_complimentary: isVip,
    is_vip: isVip,
    custom_domain_enabled: r.custom_domain_enabled === 1 || r.custom_domain_enabled === true || r.custom_domain_enabled === '1' || String(r.custom_domain_enabled || '').trim().toLowerCase() === 'true',
    feature_overrides: parseFeatureOverrides(r.feature_overrides),
    custom_plan_price: (r.custom_plan_price !== undefined && r.custom_plan_price !== null && Number(r.custom_plan_price) > 0) ? Number(r.custom_plan_price) : null,
    effective_plan_tier: effectivePlanTier,
    effective_plan_price: effectivePlanPrice,
    subscription_status: effectiveStatus,
    underlying_subscription_status: hasUnderlyingPaidSub ? underlyingPaidSub.status : (isVip ? 'none' : (underlyingPaidSub ? underlyingPaidSub.status : (sub?.status || canonicalState.status))),
    access_until: effectiveAccessUntil,
    billing_cycle: sub?.billing_cycle || 'monthly',
    recurring_amount: isVip
      ? 0
      : (String(sub?.billing_cycle || '').toLowerCase() === 'yearly'
        ? (Number(sub?.amount) >= effectivePlanPrice * 5
          ? Number(sub.amount)
          : ((!hasCustomPlanPrice(r) && Number(saasPlan?.yearly_price) > 0) ? Number(saasPlan.yearly_price) : effectivePlanPrice * 10))
        : effectivePlanPrice),
    cancel_requested_at: sub?.cancel_requested_at || null,
    auto_renew: effectiveAutoRenew,
    underlying_auto_renew: underlyingAutoRenew,
    has_underlying_paid_subscription: hasUnderlyingPaidSub,
    scheduled_plan_key: sub?.scheduled_plan_key || null,
    plan_change_effective_at: sub?.plan_change_effective_at || null,
    cancellation_reason: sub?.cancellation_reason || null,
    orders_10d_count: orders10dMap[r.id] || 0
  };
}

let sharpModule = null;
async function getSharp() {
  if (!sharpModule) {
    try {
      const m = await import('sharp');
      sharpModule = m.default || m;
    } catch (e) {
      console.warn('Sharp module import notice in superadmin route:', e.message);
    }
  }
  return sharpModule;
}

const router = express.Router();

// Helper middleware to restrict endpoints to superadmin role only
function requireSuperAdmin(req, res, next) {
  if (req.user && req.user.role === 'superadmin') {
    next();
  } else {
    res.status(403).json({ error: 'Access denied. Master Super Admin privileges required.' });
  }
}



// Super Admin Login
router.post('/login', superAdminLoginRateLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const trimmedUser = username.trim();
    const superLockKey = buildLoginLockKey(trimmedUser, '__superadmin__');
    const lockState = checkAccountLockout(superLockKey);
    if (lockState.locked) {
      return res.status(429).json({
        error: 'ACCOUNT_LOCKED',
        message: lockState.message,
        retry_after_seconds: lockState.remainingSeconds
      });
    }

    // STRICT ROLE SECURITY: Reject Restaurant Owner attempts on Super Admin login
    const ownerCheck = await query("SELECT id FROM admins WHERE LOWER(username) = LOWER($1) AND role != 'superadmin'", [trimmedUser]);
    if (ownerCheck && ownerCheck.length > 0) {
      return res.status(403).json({
        error: 'ACCESS_DENIED_ROLE_MISMATCH',
        message: 'Restaurant Owner credentials cannot be used for Super Admin login. Please log in at your restaurant owner portal.'
      });
    }

    const admins = await query("SELECT * FROM admins WHERE LOWER(username) = LOWER($1) AND role = 'superadmin'", [trimmedUser]);
    if (!admins || admins.length === 0) {
      const failState = recordFailedLogin(superLockKey);
      await logAudit(null, 'superadmin', 'SECURITY_SUPERADMIN_LOGIN_FAILED', 'Failed Super Admin login attempt (account not found)');
      if (failState.locked) {
        return res.status(429).json({
          error: 'ACCOUNT_LOCKED',
          message: 'Too many failed login attempts. Please try again in 15 minutes.'
        });
      }
      return res.status(401).json({ error: 'Invalid Super Admin credentials' });
    }

    const admin = admins[0];
    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      const failState = recordFailedLogin(superLockKey);
      await logAudit(null, 'superadmin', 'SECURITY_SUPERADMIN_LOGIN_FAILED', `Failed Super Admin login attempt for '${admin.username}' (invalid password)`);
      if (failState.locked) {
        return res.status(429).json({
          error: 'ACCOUNT_LOCKED',
          message: 'Too many failed login attempts. Please try again in 15 minutes.'
        });
      }
      return res.status(401).json({ error: 'Invalid Super Admin credentials' });
    }

    clearLoginFailures(superLockKey);

    const token = jwt.sign(
      { id: admin.id, username: admin.username, role: 'superadmin', restaurant_id: admin.restaurant_id },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    await logAudit(null, 'superadmin', 'Super Admin Login', `Master user '${username}' logged in successfully`);

    res.json({ token, username: admin.username, role: 'superadmin' });
  } catch (err) {
    console.error('Super Admin login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET All Tenant Restaurants with stats & subscription lifecycle details (Supports Safe Pagination & Search)
router.get('/restaurants', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const isPaginatedReq = req.query.page !== undefined || req.query.limit !== undefined || req.query.search !== undefined || req.query.paginated === 'true';
    const page = Math.max(1, parseInt(req.query.page || 1, 10));
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit || 50, 10)));
    const search = String(req.query.search || '').trim().toLowerCase();
    const offset = (page - 1) * limit;

    let restoSql = 'SELECT * FROM restaurants';
    const sqlParams = [];
    if (search) {
      const escapedSearch = search.replace(/[\\%_]/g, '\\$&');
      restoSql += " WHERE LOWER(name) LIKE $1 ESCAPE '\\' OR LOWER(slug) LIKE $1 ESCAPE '\\' OR LOWER(COALESCE(phone, '')) LIKE $1 ESCAPE '\\' OR LOWER(COALESCE(owner_email, '')) LIKE $1 ESCAPE '\\'";
      sqlParams.push(`%${escapedSearch}%`);
    }
    restoSql += ' ORDER BY id DESC';

    if (isPaginatedReq) {
      const countSql = search
        ? "SELECT COUNT(*) as count FROM restaurants WHERE LOWER(name) LIKE $1 ESCAPE '\\' OR LOWER(slug) LIKE $1 ESCAPE '\\' OR LOWER(COALESCE(phone, '')) LIKE $1 ESCAPE '\\' OR LOWER(COALESCE(owner_email, '')) LIKE $1 ESCAPE '\\'"
        : 'SELECT COUNT(*) as count FROM restaurants';
      const countRows = await query(countSql, sqlParams);
      const totalCount = parseInt(countRows[0]?.count || 0, 10);

      restoSql += ` LIMIT $${sqlParams.length + 1} OFFSET $${sqlParams.length + 2}`;
      sqlParams.push(limit, offset);

      const todayISTMidnight = `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())} 00:00:00`;
      const tenDaysAgoIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      const [restaurants, dishesCount, adminsList, subsList, saasPlans, todayScansRows, orders10dRows] = await Promise.all([
        query(restoSql, sqlParams),
        query('SELECT restaurant_id, COUNT(*) as count FROM dishes GROUP BY restaurant_id'),
        query("SELECT id, restaurant_id, username FROM admins WHERE role = 'restaurant_admin'"),
        query('SELECT * FROM subscriptions ORDER BY id DESC').catch(() => []),
        query('SELECT * FROM saas_plans ORDER BY price ASC').catch(() => []),
        query('SELECT restaurant_id, COUNT(*) as count FROM qr_scan_events WHERE created_at >= $1 GROUP BY restaurant_id', [todayISTMidnight]).catch(() => []),
        query('SELECT restaurant_id, COUNT(*) as count FROM orders WHERE created_at >= $1 GROUP BY restaurant_id', [tenDaysAgoIso]).catch(() => [])
      ]);

      const countMap = {};
      dishesCount.forEach(row => { countMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
      const todayScansMap = {};
      (todayScansRows || []).forEach(row => { todayScansMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
      const orders10dMap = {};
      (orders10dRows || []).forEach(row => { orders10dMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
      const adminMap = {};
      adminsList.forEach(a => { adminMap[a.restaurant_id] = a.username; });
      const subsByResto = {};
      (subsList || []).forEach(s => {
        if (!subsByResto[s.restaurant_id]) subsByResto[s.restaurant_id] = [];
        subsByResto[s.restaurant_id].push(s);
      });
      const planMap = {};
      (saasPlans || []).forEach(p => { planMap[(p.key || '').toLowerCase()] = p; });

      const result = restaurants.map(r => {
        const { effectiveSub, paidSub } = resolveTenantSubscriptions(subsByResto[r.id] || [], r);
        return projectTenantSummary(r, effectiveSub, countMap, adminMap, planMap, paidSub, todayScansMap, orders10dMap);
      });

      return res.json({
        data: result,
        pagination: {
          total: totalCount,
          page,
          limit,
          totalPages: Math.ceil(totalCount / limit)
        }
      });
    }

    // Default backward-compatible unpaginated list
    const todayISTMidnight = `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())} 00:00:00`;
    const tenDaysAgoIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const [restaurants, dishesCount, adminsList, subsList, saasPlans, todayScansRows, orders10dRows] = await Promise.all([
      query('SELECT * FROM restaurants ORDER BY id DESC'),
      query('SELECT restaurant_id, COUNT(*) as count FROM dishes GROUP BY restaurant_id'),
      query("SELECT id, restaurant_id, username FROM admins WHERE role = 'restaurant_admin'"),
      query('SELECT * FROM subscriptions ORDER BY id DESC').catch(() => []),
      query('SELECT * FROM saas_plans ORDER BY price ASC').catch(() => []),
      query('SELECT restaurant_id, COUNT(*) as count FROM qr_scan_events WHERE created_at >= $1 GROUP BY restaurant_id', [todayISTMidnight]).catch(() => []),
      query('SELECT restaurant_id, COUNT(*) as count FROM orders WHERE created_at >= $1 GROUP BY restaurant_id', [tenDaysAgoIso]).catch(() => [])
    ]);

    const countMap = {};
    dishesCount.forEach(row => { countMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
    const todayScansMap = {};
    (todayScansRows || []).forEach(row => { todayScansMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
    const orders10dMap = {};
    (orders10dRows || []).forEach(row => { orders10dMap[row.restaurant_id] = parseInt(row.count || 0, 10); });
    const adminMap = {};
    adminsList.forEach(a => { adminMap[a.restaurant_id] = a.username; });
    const subsByResto = {};
    (subsList || []).forEach(s => {
      if (!subsByResto[s.restaurant_id]) subsByResto[s.restaurant_id] = [];
      subsByResto[s.restaurant_id].push(s);
    });
    const planMap = {};
    (saasPlans || []).forEach(p => { planMap[(p.key || '').toLowerCase()] = p; });

    const result = restaurants.map(r => {
      const { effectiveSub, paidSub } = resolveTenantSubscriptions(subsByResto[r.id] || [], r);
      return projectTenantSummary(r, effectiveSub, countMap, adminMap, planMap, paidSub, todayScansMap, orders10dMap);
    });

    res.json(result);
  } catch (err) {
    console.error('Fetch restaurants error:', err);
    res.status(500).json({ error: 'Failed to fetch tenant restaurants' });
  }
});

// GET /api/superadmin/pending-registrations - Audit pending pre-registrations (Super Admin only)
router.get('/pending-registrations', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const rows = await query('SELECT id, name, phone, owner_username, plan_key, plan_price, cashfree_subscription_id, mandate_status, status, created_at, expires_at, completed_at FROM pending_registrations ORDER BY created_at DESC LIMIT 100');
    res.json(rows || []);
  } catch (err) {
    console.error('Fetch pending registrations error:', err);
    res.status(500).json({ error: 'Failed to fetch pending registrations' });
  }
});

// GET /api/superadmin/restaurants/:id/360 — Complete Consolidated Tenant 360° Profile
router.get('/restaurants/:id/360', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const restoId = parsePositiveInt(req.params.id);
    if (!restoId) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }

    // 1. Fetch Restaurant
    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [restoId]);
    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Tenant restaurant not found' });
    }
    const resto = restoRows[0];

    // 2. Fetch Admin / Owner User (Excluding password_hash)
    const adminRows = await query("SELECT id, username, role, created_at FROM admins WHERE restaurant_id = $1 AND role = 'restaurant_admin' ORDER BY id ASC LIMIT 1", [restoId]);
    const adminUser = adminRows[0] || null;

    // 3. Fetch Subscription & Canonical Status (Multi-Subscription Resolution)
    const allSubRows = await query('SELECT * FROM subscriptions WHERE restaurant_id = $1 ORDER BY id DESC', [restoId]);
    const { effectiveSub, paidSub } = resolveTenantSubscriptions(allSubRows || [], resto);
    const sub = effectiveSub;
    const canonicalState = resolveCanonicalSubscriptionState({ resto, sub: effectiveSub, now: new Date() });

    // 4. Fetch Authoritative SaaS Plan for this tenant's tier
    const rawPlanTier = (resto.plan_tier || 'pro').toLowerCase().trim();
    const sModel = (resto.service_model || '').toLowerCase();
    const bType = (resto.business_type || '').toLowerCase();
    const isHotel = sModel === 'hotel' || bType.includes('hotel');
    const isCinema = sModel === 'cinema' || sModel === 'seat_service' || bType.includes('cinema') || bType.includes('theatre');

    let planTierKey = rawPlanTier;
    if (isHotel && !planTierKey.startsWith('hotel_')) {
      if (planTierKey === 'basic') planTierKey = 'hotel_basic';
      else if (planTierKey === 'pro') planTierKey = 'hotel_pro';
      else if (planTierKey === 'enterprise' || planTierKey.includes('vip')) planTierKey = 'hotel_enterprise';
    } else if (isCinema && !planTierKey.startsWith('cinema_')) {
      if (planTierKey === 'basic') planTierKey = 'cinema_basic';
      else if (planTierKey === 'pro') planTierKey = 'cinema_pro';
      else if (planTierKey === 'enterprise' || planTierKey.includes('vip')) planTierKey = 'cinema_enterprise';
    }

    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [planTierKey]);
    const saasPlan = planRows[0] || (planTierKey !== rawPlanTier ? (await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [rawPlanTier]))[0] : null) || {
      key: planTierKey,
      name: `${planTierKey.toUpperCase()} Plan`,
      price: resto.plan_price || 999,
      dish_limit: 500,
      category_limit: 50,
      table_limit: 100
    };

    // 4b. Resolve canonical business profile and authoritative entitlements
    const profile = resolveBusinessProfile(resto || {});
    const entitlements = resolveAuthoritativeEntitlements({ resto, sub: effectiveSub, saasPlan });
    const isSuspended = resto.active === false || resto.active === 0 || resto.active === '0' || resto.active === 'false';

    // 5. Fetch Usage Counts
    const [dishCountRow, catCountRow, orderCountRow] = await Promise.all([
      query('SELECT COUNT(*) as count FROM dishes WHERE restaurant_id = $1', [restoId]),
      query('SELECT COUNT(*) as count FROM categories WHERE restaurant_id = $1', [restoId]),
      query('SELECT COUNT(*) as count FROM orders WHERE restaurant_id = $1', [restoId])
    ]);

    const dishCount = parseInt(dishCountRow[0]?.count || 0, 10);
    const categoryCount = parseInt(catCountRow[0]?.count || 0, 10);
    const orderCount = parseInt(orderCountRow[0]?.count || 0, 10);

    // 6. Fetch Payments & Billing Summary (Clean projection: zero secrets)
    const paymentRows = await query(
      `SELECT id, amount, currency, status, payment_type, gateway, paid_at, created_at 
       FROM payments 
       WHERE restaurant_id = $1 
       ORDER BY created_at DESC, id DESC 
       LIMIT 50`,
      [restoId]
    );

    let totalSuccessfulAmount = 0;
    let totalSuccessfulCount = 0;
    let totalFailedCount = 0;
    let latestPayment = null;

    for (const p of paymentRows) {
      if (p.status === 'SUCCESS' || p.status === 'COMPLETED' || p.status === 'PAID') {
        totalSuccessfulCount++;
        totalSuccessfulAmount += parseFloat(p.amount || 0);
        if (!latestPayment) latestPayment = p;
      } else if (p.status === 'FAILED' || p.status === 'ERROR' || p.status === 'CANCELLED') {
        totalFailedCount++;
      }
    }

    // 7. Fetch Activity Timeline / Audit Logs
    const auditRows = await query(
      `SELECT id, actor_role, action, details, created_at 
       FROM audit_logs 
       WHERE restaurant_id = $1 
       ORDER BY created_at DESC, id DESC 
       LIMIT 50`,
      [restoId]
    );

    // Assembly of Safe Response Payload
    res.json({
      tenant: {
        id: resto.id,
        name: resto.name,
        slug: resto.slug,
        tagline: resto.tagline || '',
        logo: resto.logo || '',
        phone: resto.phone || '',
        address: resto.address || '',
        fssai_lic_no: resto.fssai_lic_no || '',
        theme_color: resto.theme_color || 'gold',
        business_type: profile.business_type,
        food_type: profile.food_type,
        service_model: profile.service_model,
        is_pure_veg: profile.is_pure_veg,
        active: !isSuspended,
        created_at: resto.created_at || null,
        onboarding_completed: resto.onboarding_completed !== false,
        location_initialized: Boolean(resto.location_initialized),
        custom_domain: resto.custom_domain || null,
        custom_domain_enabled: resto.custom_domain_enabled === 1 || resto.custom_domain_enabled === true || resto.custom_domain_enabled === '1' || String(resto.custom_domain_enabled || '').trim().toLowerCase() === 'true',
        feature_overrides: parseFeatureOverrides(resto.feature_overrides),
        custom_plan_price: (resto.custom_plan_price !== undefined && resto.custom_plan_price !== null && Number(resto.custom_plan_price) > 0) ? Number(resto.custom_plan_price) : null,
        business_category: profile.business_category || resolveBusinessCategoryFromType(profile.business_type),
        scan_count: resto.scan_count || 0,
        total_tables: Number(resto.total_tables || 0),
        total_rooms: Number(resto.total_rooms || 0),
        total_screens: Number(resto.total_screens || 0),
        total_seats: Number(resto.total_seats || 0),
        total_cabins: Number(resto.total_cabins || 0),
        total_vip: Number(resto.total_vip || 0),
        owner_username: adminUser?.username || resto.owner_username || '',
        owner_email: resto.owner_email || '',
        whatsapp_number: resto.whatsapp_number || '',
        order_retention_days: resto.order_retention_days || 90,
        whatsapp_enabled: resto.whatsapp_enabled !== 0 && resto.whatsapp_enabled !== false && resto.whatsapp_enabled !== '0',
        direct_ordering_enabled: Boolean(resto.direct_ordering_enabled && resto.direct_ordering_enabled !== '0'),
        google_reviews_enabled: resto.google_reviews_enabled !== 0 && resto.google_reviews_enabled !== false && resto.google_reviews_enabled !== '0',
        counter_ordering_enabled: resto.counter_ordering_enabled !== 0 && resto.counter_ordering_enabled !== false && resto.counter_ordering_enabled !== '0',
        seat_assistance_enabled: (resto.seat_assistance_enabled === undefined || resto.seat_assistance_enabled === null)
          ? null
          : !(resto.seat_assistance_enabled === 0 || resto.seat_assistance_enabled === false || resto.seat_assistance_enabled === '0' || resto.seat_assistance_enabled === 'false'),
        plan_tier: resto.plan_tier || 'pro',
        plan_price: hasCustomPlanPrice(resto)
          ? Number(resto.custom_plan_price)
          : (resto.plan_price !== undefined && resto.plan_price !== null ? Number(resto.plan_price) : entitlements.plan_price),
        plan_expires_at: resto.plan_expires_at || null,
        trial_ends_at: resto.trial_ends_at || null,
        is_vip: canonicalState.isComplimentary,
        is_complimentary: canonicalState.isComplimentary
      },
      owner: {
        owner_name: resto.owner_name || null,
        phone: resto.phone || null,
        owner_email: resto.owner_email || null,
        username: adminUser?.username || resto.owner_username || 'admin',
        created_at: adminUser?.created_at || null
      },
      subscription: {
        plan_tier: resto.plan_tier || 'pro',
        effective_plan_tier: entitlements.plan_tier,
        plan_name: entitlements.plan_name,
        plan_price: entitlements.plan_price,
        effective_plan_price: entitlements.plan_price,
        billing_cycle: effectiveSub?.billing_cycle || sub?.billing_cycle || 'monthly',
        amount: effectiveSub?.amount !== undefined && effectiveSub?.amount !== null ? Number(effectiveSub.amount) : null,
        subscription_type: canonicalState.isComplimentary ? 'ADMIN_GRANTED' : (resto.subscription_type === 'ADMIN_GRANTED' ? 'PAID' : (sub?.gateway === 'cashfree' ? 'CASHFREE_MANDATE' : (resto.subscription_type || 'PAID'))),
        status: isSuspended ? 'suspended' : canonicalState.status,
        underlying_subscription_status: paidSub ? paidSub.status : (canonicalState.isComplimentary ? 'none' : (sub?.status || resto.mandate_status || 'none')),
        canonical_active: canonicalState.active,
        is_complimentary: canonicalState.isComplimentary,
        is_vip: canonicalState.isComplimentary,
        is_lifetime: Boolean(canonicalState.isComplimentary && canonicalState.accessUntil === 'Lifetime'),
        in_grace_period: canonicalState.inGracePeriod,
        badge: isSuspended ? { label: 'Account Suspended', color: '#EF4444', icon: '⚫' } : canonicalState.badge,
        trial_start: sub?.trial_start || resto.trial_started_at || null,
        trial_end: sub?.trial_end || resto.trial_ends_at || null,
        current_period_start: effectiveSub?.current_period_start || null,
        current_period_end: canonicalState.isComplimentary ? (canonicalState.accessUntil === 'Lifetime' ? null : canonicalState.accessUntil) : (effectiveSub?.current_period_end || resto.plan_expires_at || null),
        access_until: canonicalState.accessUntil,
        auto_renew: canonicalState.isComplimentary ? false : (paidSub && paidSub.status === 'active' ? (paidSub.auto_renew !== undefined ? (paidSub.auto_renew === 1 || paidSub.auto_renew === true || paidSub.auto_renew === '1') : true) : (effectiveSub?.auto_renew !== undefined ? (effectiveSub.auto_renew === 1 || effectiveSub.auto_renew === true || effectiveSub.auto_renew === '1') : (resto.auto_debit_enabled === 1))),
        underlying_auto_renew: paidSub ? (paidSub.auto_renew !== undefined ? (paidSub.auto_renew === 1 || paidSub.auto_renew === true || paidSub.auto_renew === '1') : true) : (effectiveSub?.auto_renew !== undefined ? (effectiveSub.auto_renew === 1 || effectiveSub.auto_renew === true || effectiveSub.auto_renew === '1') : (resto.auto_debit_enabled === 1)),
        has_underlying_paid_subscription: Boolean(
          paidSub && (
            paidSub.status === 'active' ||
            (paidSub.status === 'cancelled' && paidSub.current_period_end && new Date(paidSub.current_period_end) >= new Date())
          ) && paidSub.status !== 'pending'
        ),
        underlying_subscription: (paidSub && (paidSub.status === 'active' || (paidSub.status === 'cancelled' && paidSub.current_period_end && new Date(paidSub.current_period_end) >= new Date())) && paidSub.status !== 'pending') ? {
          id: paidSub.id,
          plan_id: paidSub.plan_id,
          status: paidSub.status,
          amount: paidSub.amount,
          current_period_end: paidSub.current_period_end,
          auto_renew: paidSub.auto_renew !== undefined ? (paidSub.auto_renew === 1 || paidSub.auto_renew === true || paidSub.auto_renew === '1') : true
        } : null,
        mandate_status: canonicalState.isComplimentary ? 'admin_granted' : (resto.mandate_status === 'admin_granted' ? (effectiveSub?.status || 'none') : (resto.mandate_status || effectiveSub?.status || 'none')),
        cancel_requested_at: effectiveSub?.cancel_requested_at || null,
        scheduled_plan_key: effectiveSub?.scheduled_plan_key || null,
        previous_billing_snapshot: effectiveSub?.previous_billing_snapshot || null
      },
      billing: {
        total_successful_payments: totalSuccessfulCount,
        total_successful_amount: totalSuccessfulAmount,
        total_failed_payments: totalFailedCount,
        latest_payment: latestPayment ? {
          amount: parseFloat(latestPayment.amount || 0),
          currency: latestPayment.currency || 'INR',
          status: latestPayment.status,
          paid_at: latestPayment.paid_at || latestPayment.created_at,
          payment_type: latestPayment.payment_type
        } : null,
        transactions: paymentRows.map(p => ({
          id: p.id,
          amount: parseFloat(p.amount || 0),
          currency: p.currency || 'INR',
          status: p.status,
          payment_type: p.payment_type || 'subscription',
          gateway: p.gateway || 'cashfree',
          paid_at: p.paid_at || p.created_at
        }))
      },
      usage: {
        dishes: {
          current: dishCount,
          limit: entitlements.quotas.dishes,
          percentage: (entitlements.quotas.dishes && entitlements.quotas.dishes < 9999) ? Math.min(100, Math.round((dishCount / entitlements.quotas.dishes) * 100)) : 0
        },
        categories: {
          current: categoryCount,
          limit: entitlements.quotas.categories,
          percentage: (entitlements.quotas.categories && entitlements.quotas.categories < 9999) ? Math.min(100, Math.round((categoryCount / entitlements.quotas.categories) * 100)) : 0
        },
        tables: {
          current: Number(resto.total_tables || 0),
          limit: entitlements.quotas.tables,
          percentage: (entitlements.quotas.tables && entitlements.quotas.tables < 9999) ? Math.min(100, Math.round((Number(resto.total_tables || 0) / entitlements.quotas.tables) * 100)) : 0
        },
        rooms: {
          current: Number(resto.total_rooms || 0),
          limit: entitlements.quotas.rooms,
          percentage: (entitlements.quotas.rooms && entitlements.quotas.rooms < 9999) ? Math.min(100, Math.round((Number(resto.total_rooms || 0) / entitlements.quotas.rooms) * 100)) : 0
        },
        seats: {
          current: Number(resto.total_seats || 0),
          limit: entitlements.quotas.seats,
          percentage: (entitlements.quotas.seats && entitlements.quotas.seats < 9999) ? Math.min(100, Math.round((Number(resto.total_seats || 0) / entitlements.quotas.seats) * 100)) : 0
        },
        screens: {
          current: Number(resto.total_screens || 0),
          limit: entitlements.quotas.screens,
          percentage: (entitlements.quotas.screens && entitlements.quotas.screens < 9999) ? Math.min(100, Math.round((Number(resto.total_screens || 0) / entitlements.quotas.screens) * 100)) : 0
        },
        primarySpace: profile.service_model === 'hotel' ? 'rooms' : profile.service_model === 'cinema' ? 'seats' : 'tables',
        space_type: profile.service_model === 'hotel' ? 'rooms' : profile.service_model === 'cinema' ? 'seats' : 'tables',
        space_label: profile.service_model === 'hotel' ? 'Hotel Rooms' : profile.service_model === 'cinema' ? 'Auditorium Seats' : 'Dining Tables',
        cabins: Number(resto.total_cabins || 0),
        vip_tables: Number(resto.total_vip || 0),
        orders: orderCount,
        scan_count: resto.scan_count || 0,
        entitlements: entitlements.capabilities,
        feature_matrix: entitlements.feature_matrix
      },
      activity: auditRows.map(a => ({
        id: a.id,
        action: a.action,
        actor: a.actor_role || 'system',
        details: a.details,
        timestamp: a.created_at
      })),
      security: {
        account_status: !isSuspended ? 'ACTIVE' : 'SUSPENDED',
        impersonation_allowed: true,
        mandate_active: resto.mandate_status === 'active' || (!['one_time', 'admin_granted', 'cancelled', 'revoked', 'failed'].includes(String(resto.mandate_status || '').toLowerCase()) && Boolean(sub && sub.status === 'active')),
        auto_renew_enabled: sub?.auto_renew !== undefined ? (sub.auto_renew === 1 || sub.auto_renew === true || sub.auto_renew === '1') : (resto.auto_debit_enabled === 1),
        last_impersonation: null
      },
      support: await (async () => {
        try {
          const statsRows = await query(`
            SELECT 
              COUNT(*) as total_tickets,
              SUM(CASE WHEN status IN ('open', 'in_progress', 'waiting_on_tenant') THEN 1 ELSE 0 END) as active_tickets,
              SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as resolved_tickets,
              MAX(created_at) as last_ticket_at
            FROM support_tickets 
            WHERE restaurant_id = $1
          `, [restoId]);
          const stats = statsRows[0] || {};
          const recentTickets = await query(`
            SELECT id, ticket_ref, subject, category, status, priority, created_at, updated_at
            FROM support_tickets
            WHERE restaurant_id = $1
            ORDER BY created_at DESC LIMIT 5
          `, [restoId]);
          return {
            total_tickets: parseInt(stats.total_tickets || 0, 10),
            active_tickets: parseInt(stats.active_tickets || 0, 10),
            open_tickets: parseInt(stats.active_tickets || 0, 10),
            resolved_tickets: parseInt(stats.resolved_tickets || 0, 10),
            last_ticket_at: stats.last_ticket_at || null,
            recent_tickets: recentTickets || []
          };
        } catch (e) {
          return {
            total_tickets: 0,
            active_tickets: 0,
            open_tickets: 0,
            resolved_tickets: 0,
            last_ticket_at: null,
            recent_tickets: []
          };
        }
      })()
    });
  } catch (err) {
    console.error('Fetch Tenant 360 error:', err);
    res.status(500).json({ error: 'Failed to fetch complete Tenant 360 data' });
  }
});

// POST Create New Tenant Restaurant
// POST Create New Tenant Business / Restaurant (Multi-Step Onboarding V2)
router.post('/restaurants', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { 
      name, slug, owner_username, owner_password, phone, address, tagline, 
      plan_tier, plan_price, plan_expires_at, whatsapp_number, theme_color, 
      business_type, service_model, business_category, owner_email, gstin_number,
      onboarding_mode, trial_days, total_tables, total_cabins, total_vip, total_rooms, total_seats, total_screens,
      owner_name, city, state, pincode, trade_license_number, fssai_lic_no, table_verification_mode, seat_assistance_enabled
    } = req.body;

    if (!name || !String(name).trim() || !slug || !String(slug).trim() || !owner_username || !String(owner_username).trim() || !owner_password || !String(owner_password).trim()) {
      return res.status(400).json({ error: 'Business Name, URL Slug, Owner Username and Password are required' });
    }

    // Clean & sanitize slug (lowercase, hyphenated)
    const cleanSlug = sanitizeTenantSlug(slug);
    if (isReservedSlug(cleanSlug)) {
      return res.status(400).json({ error: `URL Slug '${cleanSlug || slug}' is invalid or reserved for platform routes.` });
    }

    const cleanOwnerUsername = owner_username.trim();

    // Validate canonical business category / service_model
    const createProfile = resolveBusinessProfile({
      business_type: business_type || undefined,
      service_model: service_model || business_category || undefined
    });
    const effectiveBiz = createProfile.business_type;
    const cleanCategory = createProfile.service_model;

    // Check if slug or username already exists
    const slugCheck = await query('SELECT id FROM restaurants WHERE LOWER(slug) = LOWER($1)', [cleanSlug]);
    if (slugCheck.length > 0) {
      return res.status(400).json({ error: `URL Slug '${cleanSlug}' is already taken by another business!` });
    }

    const adminCheck = await query('SELECT id FROM admins WHERE LOWER(username) = LOWER($1)', [cleanOwnerUsername]);
    if (adminCheck.length > 0) {
      return res.status(400).json({ error: `Owner Username '${cleanOwnerUsername}' is already taken!` });
    }

    // 1. Resolve Plan & Expiry Date based on Onboarding Mode
    const effectivePlanTier = (plan_tier || 'pro').toLowerCase().trim();
    const isTrial = (onboarding_mode === 'trial');
    const isVip = (onboarding_mode === 'vip');

    let expiryDate = plan_expires_at;
    if (!expiryDate) {
      if (isTrial) {
        const tDays = parseInt(trial_days, 10);
        expiryDate = new Date(Date.now() + (tDays > 0 ? tDays : 16) * 24 * 60 * 60 * 1000).toISOString();
      } else if (isVip) {
        expiryDate = null;
      } else {
        expiryDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      }
    }

    // Resolve authoritative catalog price from saas_plans (reject unknown plan keys)
    const saasPlanRows = await query('SELECT id, key, price, industry FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [effectivePlanTier]);
    const matchedPlan = saasPlanRows && saasPlanRows[0];
    if (!matchedPlan) {
      return res.status(400).json({ error: `Unknown subscription plan tier '${effectivePlanTier}'.` });
    }
    const targetPlanInd = String(matchedPlan.industry || '').trim().toLowerCase();
    if (targetPlanInd && !effectivePlanTier.includes('vip')) {
      if ((targetPlanInd !== cleanCategory) && (cleanCategory === 'cinema' || cleanCategory === 'hotel' || targetPlanInd === 'cinema' || targetPlanInd === 'hotel')) {
        return res.status(400).json({
          error: `Plan tier '${effectivePlanTier}' (${targetPlanInd}) is not compatible with vertical '${cleanCategory}'.`
        });
      }
    }
    const defaultCatalogPrice = Number(matchedPlan.price);
    
    // For VIP or Trial, subscription amount is 0; otherwise authoritatively catalog price
    const effectivePlanPrice = (isTrial || isVip) 
      ? 0 
      : defaultCatalogPrice;

    // Hash admin password prior to transaction
    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(owner_password, salt);

    // Atomic Transaction: restaurant + subscription + admin + audit log
    const createdTenant = await withTransaction(async (txQuery) => {
      // 1. Create Restaurant Entry
      const effectiveMandateStatus = isVip ? 'admin_granted' : (isTrial ? 'pending' : 'active');
      const trialStartedAt = isTrial ? new Date().toISOString() : null;
      const trialEndsAt = isTrial ? expiryDate : null;
      const generatedQrSecret = generateRestaurantQrSecret();

      const defaultVerificationMode = table_verification_mode
        ? normalizeVerificationMode(table_verification_mode)
        : ((cleanCategory === 'cinema' || effectiveBiz === 'cinema_theatre')
          ? 'QR_ONLY'
          : 'GPS_WITH_STAFF_FALLBACK');

      const defaultSeatAssistOverride = (seat_assistance_enabled === undefined || seat_assistance_enabled === null || seat_assistance_enabled === '' || String(seat_assistance_enabled).trim().toLowerCase() === 'inherit')
        ? null
        : (seat_assistance_enabled === true || seat_assistance_enabled === 1 || seat_assistance_enabled === '1' || String(seat_assistance_enabled).trim().toLowerCase() === 'true' ? 1 : 0);

      const restoRes = await txQuery(`
        INSERT INTO restaurants (
          name, slug, tagline, logo, phone, address, opening_hours, plan_tier, plan_price, plan_expires_at, whatsapp_number, theme_color, business_type, service_model, business_category, active, owner_email, gstin_number, subscription_type, mandate_status, auto_debit_enabled,
          total_tables, total_cabins, total_vip, total_rooms, total_seats, total_screens, trial_started_at, trial_ends_at, qr_secret,
          owner_name, city, state, pincode, fssai_lic_no, table_verification_mode, seat_assistance_enabled
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37) RETURNING id
      `, [
        name,
        cleanSlug,
        tagline || '100% Quality Food & Customer Service',
        '/images/default-logo.webp',
        phone || '',
        address || '',
        '8:00 AM - 10:30 PM',
        effectivePlanTier,
        effectivePlanPrice,
        expiryDate,
        whatsapp_number || phone || '',
        theme_color || 'gold',
        effectiveBiz,
        cleanCategory,
        cleanCategory,
        true,
        owner_email || null,
        gstin_number || null,
        isVip ? 'ADMIN_GRANTED' : (isTrial ? 'TRIAL' : 'PAID'),
        effectiveMandateStatus,
        isVip ? 0 : 1,
        Math.max(0, Math.min(9999, parseInt(total_tables, 10) || 0)),
        Math.max(0, Math.min(9999, parseInt(total_cabins, 10) || 0)),
        Math.max(0, Math.min(9999, parseInt(total_vip, 10) || 0)),
        Math.max(0, Math.min(9999, parseInt(total_rooms, 10) || 0)),
        Math.max(0, Math.min(9999, parseInt(total_seats, 10) || 0)),
        Math.max(0, Math.min(9999, parseInt(total_screens, 10) || 0)),
        trialStartedAt,
        trialEndsAt,
        generatedQrSecret,
        owner_name || null,
        city || null,
        state || null,
        pincode || null,
        fssai_lic_no || trade_license_number || '',
        defaultVerificationMode,
        defaultSeatAssistOverride
      ]);

      const newRestoId = restoRes[0]?.id || restoRes.lastInsertRowid;

      // 2. Create Matching Subscription Record
      const subStatus = isTrial ? 'trialing' : 'active';
      await txQuery(`
        INSERT INTO subscriptions (
          restaurant_id, plan_id, gateway, status, amount, currency, billing_cycle,
          current_period_start, current_period_end, subscription_type, auto_renew
        ) VALUES ($1, $2, $3, $4, $5, 'INR', 'monthly', CURRENT_TIMESTAMP, $6, $7, $8)
      `, [
        newRestoId, 
        matchedPlan?.id || null,
        isVip ? 'admin_granted' : 'none',
        subStatus, 
        effectivePlanPrice, 
        expiryDate,
        isVip ? 'ADMIN_GRANTED' : (isTrial ? 'TRIAL' : 'PAID'),
        isVip ? 0 : 1
      ]);

      // 3. Create Owner Admin User
      await txQuery(`
        INSERT INTO admins (restaurant_id, username, password_hash, role)
        VALUES ($1, $2, $3, $4)
      `, [newRestoId, cleanOwnerUsername, hash, 'restaurant_admin']);

      // 4. Create Audit Log in the same transaction
      await txQuery(`
        INSERT INTO audit_logs (restaurant_id, actor_role, action, details)
        VALUES ($1, $2, $3, $4)
      `, [newRestoId, 'superadmin', 'Create Tenant', `Created business '${name}' (Slug: ${cleanSlug}, Owner: ${cleanOwnerUsername}, Plan: ${effectivePlanTier}, Mode: ${onboarding_mode || 'active'}, Price: ₹${effectivePlanPrice})`]);

      return { id: newRestoId, slug: cleanSlug };
    });

    clearSubStatusCache(createdTenant.id);

    res.json({
      success: true,
      id: createdTenant.id,
      slug: createdTenant.slug,
      name: name,
      plan_tier: effectivePlanTier,
      owner_username: owner_username,
      subscription_type: isVip ? 'ADMIN_GRANTED' : (isTrial ? 'TRIAL' : 'PAID'),
      message: `Business '${name}' created and provisioned successfully with slug '/r/${createdTenant.slug}'!`
    });
  } catch (err) {
    console.error('Create restaurant error:', err);
    res.status(500).json({ error: err.message || 'Failed to create tenant business' });
  }
});

// POST /api/superadmin/checkout-business (Initiates Cashfree Sandbox Subscription Session for SuperAdmin Paid Onboarding)
router.post('/checkout-business', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { 
      name, slug, owner_username, owner_password, phone, address, tagline, 
      plan_tier, whatsapp_number, theme_color, business_type, service_model, 
      owner_email, gstin_number, owner_name,
      total_tables, total_rooms, total_seats, total_screens
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Business Name is required!' });
    }
    if (!slug || !slug.trim()) {
      return res.status(400).json({ error: 'URL Slug is required!' });
    }
    if (!owner_username || !owner_username.trim()) {
      return res.status(400).json({ error: 'Owner Username is required!' });
    }
    if (!owner_password || owner_password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long!' });
    }

    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');
    const cleanSlug = sanitizeTenantSlug(slug);
    if (isReservedSlug(cleanSlug)) {
      return res.status(400).json({ error: `URL Slug '${cleanSlug || slug}' is invalid or reserved for platform routes.` });
    }

    const cleanOwnerUsername = owner_username.trim();

    // Check slug or username collision
    const slugCheck = await query('SELECT id FROM restaurants WHERE LOWER(slug) = LOWER($1)', [cleanSlug]);
    if (slugCheck.length > 0) {
      return res.status(400).json({ error: `URL Slug '${cleanSlug}' is already taken by another business!` });
    }

    const adminCheck = await query('SELECT id FROM admins WHERE LOWER(username) = LOWER($1)', [cleanOwnerUsername]);
    if (adminCheck.length > 0) {
      return res.status(400).json({ error: `Owner Username '${cleanOwnerUsername}' is already taken!` });
    }

    // Resolve authoritative catalog price from saas_plans
    const effectivePlanTier = (plan_tier || 'pro').toLowerCase();
    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [effectivePlanTier]);
    const dbPlan = planRows[0] || { id: 2, key: 'pro', name: 'Pro Luxury Plan', price: 999 };

    const sysRows = await query("SELECT value FROM system_settings WHERE key = 'default_trial_days'");
    const canonicalTrialDays = sysRows.length > 0 && parseInt(sysRows[0].value, 10) ? parseInt(sysRows[0].value, 10) : 16;
    const isTrial = (req.body.onboarding_mode === 'trial' || req.body.onboarding_mode === 'cashfree_trial');
    const requestedTrialDays = parseInt(req.body.trial_days, 10);
    const trialDays = isTrial ? (requestedTrialDays > 0 ? requestedTrialDays : canonicalTrialDays) : 0;
    const trialEndISO = isTrial 
      ? new Date(Date.now() + trialDays * 86400 * 1000).toISOString()
      : new Date(Date.now() + 30 * 86400 * 1000).toISOString();

    const regId = `reg_sa_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
    const baseUrl = getAppBaseUrl(req);
    const returnUrl = `${baseUrl}/api/payment/register-return?reg_id=${regId}`;

    const tempRestoId = Math.floor(100000 + Math.random() * 900000);
    const cfResult = await createCashfreeSubscriptionSession({
      restaurantId: tempRestoId,
      planKey: dbPlan.key,
      planName: dbPlan.name,
      planPrice: Number(dbPlan.price) || 999,
      trialEndISO,
      customerName: (owner_name || name).trim(),
      customerPhone: cleanPhone || '9876543210',
      returnUrl
    });

    if (!cfResult.configured || !cfResult.success) {
      return res.status(400).json({
        error: cfResult.message || 'Cashfree Payment Gateway is currently unavailable in Sandbox mode.'
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(owner_password, salt);

    const checkoutProfile = resolveBusinessProfile({
      business_type: business_type || undefined,
      service_model: service_model || undefined
    });
    const clampCap = (val) => Math.max(0, Math.min(9999, parseInt(val, 10) || 0));

    const regPayload = {
      name: name.trim(),
      slug: cleanSlug,
      owner_name: (owner_name || '').trim(),
      owner_email: owner_email || null,
      phone: cleanPhone,
      whatsapp_number: whatsapp_number || cleanPhone,
      address: address || '',
      tagline: tagline || '100% Quality Food & Customer Service',
      theme_color: theme_color || 'gold',
      business_type: checkoutProfile.business_type,
      service_model: checkoutProfile.service_model,
      gstin_number: gstin_number || null,
      owner_username: owner_username.trim(),
      plan_tier: dbPlan.key,
      plan_price: dbPlan.price,
      subscription_id: cfResult.subscription_id,
      customer_id: cfResult.customer_id,
      onboarding_mode: isTrial ? 'trial' : 'active',
      subscription_type: isTrial ? 'TRIAL' : 'PAID',
      trial_days: trialDays,
      total_tables: clampCap(total_tables ?? req.body.total_tables),
      total_rooms: clampCap(total_rooms ?? req.body.total_rooms),
      total_seats: clampCap(total_seats ?? req.body.total_seats),
      total_screens: clampCap(total_screens ?? req.body.total_screens)
    };

    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    await query(
      `INSERT INTO pending_registrations (
        id, payload, name, phone, owner_username, password_hash, plan_key, plan_price, trial_days, cashfree_subscription_id, cashfree_subscription_session_id, mandate_status, status, expires_at, owner_email
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        regId,
        JSON.stringify(regPayload),
        name.trim(),
        cleanPhone,
        owner_username.trim(),
        passwordHash,
        dbPlan.key,
        dbPlan.price,
        trialDays,
        cfResult.subscription_id,
        cfResult.subscription_session_id || cfResult.payment_session_id || null,
        'pending',
        'checkout_started',
        expiresAt,
        owner_email || null
      ]
    );

    await logAudit(null, 'superadmin', 'Initiate Business Checkout', `SuperAdmin initiated Cashfree Sandbox checkout for '${name}' (Plan: ${dbPlan.key}, Price: ₹${dbPlan.price}, Mode: ${isTrial ? 'trial' : 'paid'})`);

    res.json({
      success: true,
      subscription_id: cfResult.subscription_id,
      subscription_session_id: cfResult.subscription_session_id || cfResult.payment_session_id,
      auth_url: cfResult.auth_url || cfResult.auth_link || cfResult.payment_link,
      environment: cfResult.environment || 'sandbox',
      plan_name: dbPlan.name,
      plan_price: Number(dbPlan.price)
    });
  } catch (err) {
    console.error('SuperAdmin checkout-business error:', err);
    res.status(500).json({ error: err.message || 'Failed to initialize Cashfree checkout' });
  }
});

// PATCH / POST Toggle Restaurant Active Status (Suspend/Activate Subscription)
const handleToggleRestaurantActive = async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const { active } = req.body || {};
    if (active === undefined || active === null) {
      return res.status(400).json({ error: 'Explicit active boolean is required' });
    }
    const existingRows = await query('SELECT id, slug FROM restaurants WHERE id = $1', [id]);
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant tenant not found' });
    }
    const activeBool = active === true || active === 1 || active === '1' || active === 'true';

    await query('UPDATE restaurants SET active = $1 WHERE id = $2', [activeBool, id]);
    clearSubStatusCache(id);
    if (existingRows[0].slug) {
      clearRestoResolveCache(existingRows[0].slug);
      clearMenuBundleCache(existingRows[0].slug);
    }
    await logAudit(id, 'superadmin', activeBool ? 'Activate Tenant' : 'Suspend Tenant', `Tenant ID ${id} active status set to ${activeBool}`);
    res.json({ success: true, active: activeBool });
  } catch (err) {
    console.error('Toggle restaurant active error:', err);
    res.status(500).json({ error: 'Failed to toggle restaurant status' });
  }
};

router.patch('/restaurants/:id/toggle', authenticateToken, requireSuperAdmin, handleToggleRestaurantActive);
router.post('/restaurants/:id/toggle', authenticateToken, requireSuperAdmin, handleToggleRestaurantActive);
router.post('/restaurants/:id/toggle-active', authenticateToken, requireSuperAdmin, handleToggleRestaurantActive);

// POST Impersonate Tenant (Restricted Support Impersonation with Mandatory Reason & 2h Expiry)
router.post('/restaurants/:id/impersonate', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const cleanReason = String(req.body?.reason || '').trim().slice(0, 300);
    if (cleanReason.length < 5) {
      return res.status(400).json({
        error: 'IMPERSONATION_REASON_REQUIRED',
        message: 'A valid impersonation reason (at least 5 characters) is required for audit compliance.'
      });
    }

    const restos = await query('SELECT * FROM restaurants WHERE id = $1', [id]);
    if (!restos || restos.length === 0) {
      return res.status(404).json({ error: 'Restaurant tenant not found' });
    }

    const resto = restos[0];
    const admins = await query('SELECT * FROM admins WHERE restaurant_id = $1 ORDER BY id ASC LIMIT 1', [id]);
    if (!admins || admins.length === 0) {
      return res.status(404).json({ error: 'No admin account configured for this restaurant tenant.' });
    }
    const ownerAdmin = admins[0];
    const impersonationJti = crypto.randomUUID();

    // Generate restricted JWT token scoped to this tenant with max 2-hour expiry
    const token = jwt.sign(
      {
        id: ownerAdmin.id,
        username: ownerAdmin.username,
        role: 'restaurant_admin',
        restaurant_id: resto.id,
        token_version: Number(ownerAdmin.token_version ?? 1),
        is_impersonated: true,
        impersonation_scope: 'support_restricted',
        impersonation_jti: impersonationJti,
        impersonation_reason: cleanReason,
        superadmin_username: req.user.username
      },
      JWT_SECRET,
      { expiresIn: '2h' }
    );

    await logAudit(
      resto.id,
      'superadmin',
      'IMPERSONATION_STARTED',
      `Super Admin '${req.user.username}' started restricted impersonation for tenant '${resto.name}' (JTI: ${impersonationJti}). Reason: ${cleanReason}`
    );

    const { password_hash: _ph, qr_secret: _qs, previous_qr_secret: _pqs, qr_secret_rotated_at: _qsr, kds_pin_hash: _kph, ...safeResto } = resto;
    res.json({
      success: true,
      token,
      username: ownerAdmin.username,
      restaurant: safeResto,
      is_impersonated: true,
      impersonation_scope: 'support_restricted',
      impersonation_jti: impersonationJti,
      impersonation_reason: cleanReason,
      expires_in_seconds: 7200
    });
  } catch (err) {
    console.error('Impersonate tenant error:', err);
    res.status(500).json({ error: 'Failed to impersonate tenant' });
  }
});

// POST Exit Impersonation (Revokes session JTI & logs IMPERSONATION_ENDED)
router.post('/restaurants/:id/exit-impersonation', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const targetJti = String(req.body?.impersonation_jti || '').trim();
    if (targetJti) {
      revokeImpersonationSession(targetJti);
    }

    const restos = await query('SELECT id, name FROM restaurants WHERE id = $1', [id]);
    const restoName = (restos && restos.length > 0) ? restos[0].name : `Tenant ${id}`;

    await logAudit(
      id,
      'superadmin',
      'IMPERSONATION_ENDED',
      `Super Admin '${req.user.username}' ended impersonation for tenant '${restoName}'${targetJti ? ` (JTI: ${targetJti})` : ''}`
    );

    res.json({ success: true, message: 'Impersonation ended and session invalidated successfully' });
  } catch (err) {
    console.error('Exit impersonation error:', err);
    res.status(500).json({ error: 'Failed to record exit impersonation' });
  }
});

// PUT Update Tenant Restaurant Details & Reset Owner Credentials
router.put('/restaurants/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const {
      name, tagline, logo, phone, address, fssai_lic_no, owner_username, owner_password,
      plan_tier, plan_price, plan_expires_at, trial_ends_at, trial_days, whatsapp_number, whatsapp_enabled,
      direct_ordering_enabled, google_reviews_enabled, theme_color, order_retention_days,
      custom_domain, owner_name, owner_email, business_type, service_model, business_category,
      total_tables, total_cabins, total_vip, total_rooms, total_seats, total_screens, counter_ordering_enabled,
      table_verification_mode, seat_assistance_enabled, custom_domain_enabled,
      feature_overrides, custom_plan_price
    } = req.body || {};

    // Fetch existing restaurant FIRST for audit comparison & avoid TDZ ReferenceError
    const existingRestoRows = await query('SELECT * FROM restaurants WHERE id = $1', [id]);
    if (!existingRestoRows || existingRestoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    const currentResto = existingRestoRows[0];

    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      return res.status(400).json({ error: 'Restaurant name must be a non-empty string' });
    }

    const hasFeatureOverridesMutation = feature_overrides !== undefined;
    let cleanFeatureOverridesJson = null;
    if (hasFeatureOverridesMutation && feature_overrides !== null) {
      if (typeof feature_overrides !== 'object' && typeof feature_overrides !== 'string') {
        return res.status(400).json({ error: 'feature_overrides must be an object or JSON string' });
      }
      const parsedOv = parseFeatureOverrides(feature_overrides);
      cleanFeatureOverridesJson = Object.keys(parsedOv).length > 0 ? JSON.stringify(parsedOv) : null;
    }

    const hasCustomPriceMutation = custom_plan_price !== undefined;
    let cleanCustomPlanPrice = null;
    if (hasCustomPriceMutation && custom_plan_price !== null && String(custom_plan_price).trim() !== '') {
      if (typeof custom_plan_price === 'boolean') {
        return res.status(400).json({ error: 'Custom plan price must be a positive number' });
      }
      const parsedCp = Number(custom_plan_price);
      if (!Number.isFinite(parsedCp) || parsedCp < 1 || parsedCp > 1000000) {
        return res.status(400).json({ error: 'Custom plan price must be between ₹1 and ₹10,00,000' });
      }
      cleanCustomPlanPrice = Math.round(parsedCp * 100) / 100;
    }

    let validPlanPrice = null;
    if (plan_price !== undefined && plan_price !== null && String(plan_price).trim() !== '') {
      if (typeof plan_price === 'boolean') {
        return res.status(400).json({ error: 'Plan price must be a non-negative number' });
      }
      const parsedPrice = Number(plan_price);
      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ error: 'Plan price must be a non-negative number' });
      }
      validPlanPrice = parsedPrice;
    }

    // Validate capacity bounds & owner credential changes BEFORE mutating DB
    const parseOptCapacity = (val, label) => {
      if (val === undefined || val === null) return undefined;
      if (typeof val === 'boolean') {
        const e = new Error(`${label} must be a non-negative integer`);
        e.httpStatus = 400;
        throw e;
      }
      if (typeof val === 'string' && val.trim() === '') return undefined;
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        const e = new Error(`${label} must be a non-negative integer`);
        e.httpStatus = 400;
        throw e;
      }
      return n;
    };
    const validTables = parseOptCapacity(total_tables, 'Total tables');
    const validCabins = parseOptCapacity(total_cabins, 'Total cabins');
    const validVip = parseOptCapacity(total_vip, 'Total VIP booths');
    const validRooms = parseOptCapacity(total_rooms, 'Total rooms');
    const validSeats = parseOptCapacity(total_seats, 'Total seats');
    const validScreens = parseOptCapacity(total_screens, 'Total screens');
    const validVerifMode = (table_verification_mode !== undefined && table_verification_mode !== null && String(table_verification_mode).trim() !== '')
      ? normalizeVerificationMode(table_verification_mode)
      : null;

    let cleanOwnerUser = null;
    if (owner_username !== undefined && owner_username !== null && !(typeof owner_username === 'string' && owner_username.trim() === '')) {
      if (typeof owner_username !== 'string') {
        return res.status(400).json({ error: 'Owner username must be a valid string' });
      }
      cleanOwnerUser = owner_username.trim();
      const userCheck = await query('SELECT id FROM admins WHERE LOWER(username) = LOWER($1) AND (restaurant_id IS NULL OR restaurant_id != $2)', [cleanOwnerUser, id]);
      if (userCheck && userCheck.length > 0) {
        return res.status(400).json({ error: `Username '${cleanOwnerUser}' is already taken by another restaurant owner!` });
      }
    }
    let cleanOwnerPassHash = null;
    if (owner_password !== undefined && owner_password !== null && !(typeof owner_password === 'string' && owner_password.trim() === '')) {
      if (typeof owner_password !== 'string') {
        return res.status(400).json({ error: 'Reset password must be a valid string' });
      }
      const trimmedPass = owner_password.trim();
      if (trimmedPass.length < 6) {
        return res.status(400).json({ error: 'Reset password must be at least 6 characters long' });
      }
      const salt = await bcrypt.genSalt(10);
      cleanOwnerPassHash = await bcrypt.hash(trimmedPass, salt);
    }

    let cleanDomain = null;
    if (custom_domain !== undefined) {
      cleanDomain = (custom_domain || '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').replace(/\.+$/, '');
      if (cleanDomain) {
        const blockedDomainRoots = ['touchqr.in', 'touchqr.com', 'touchqr.app', 'localhost', '127.0.0.1', 'onrender.com', 'vercel.app'];
        const fqdnRegex = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
        if (!fqdnRegex.test(cleanDomain) || blockedDomainRoots.some(root => cleanDomain === root || cleanDomain.endsWith(`.${root}`))) {
          return res.status(400).json({ error: 'Please enter a valid external custom domain (e.g. menu.yourrestaurant.com).' });
        }
        const domainCheck = await query('SELECT id FROM restaurants WHERE (LOWER(custom_domain) = $1 OR LOWER(custom_domain) = $2) AND id != $3', [cleanDomain, `www.${cleanDomain}`, id]);
        if (domainCheck && domainCheck.length > 0) {
          return res.status(400).json({ error: `Domain '${cleanDomain}' is already mapped to another restaurant!` });
        }
      }
    }

    let cleanBusinessType = undefined;
    let cleanCategory = undefined;
    if (business_type !== undefined || business_category !== undefined || service_model !== undefined) {
      const requestedServiceModel = service_model !== undefined ? service_model : business_category;
      const resolved = resolveBusinessProfile({
        business_type: business_type !== undefined ? business_type : (requestedServiceModel !== undefined ? undefined : currentResto.business_type),
        service_model: requestedServiceModel !== undefined ? requestedServiceModel : (currentResto.service_model || currentResto.business_category),
        food_type: currentResto.food_type,
        resto_type: currentResto.resto_type
      });
      cleanBusinessType = resolved.business_type;
      cleanCategory = resolved.service_model;
    }

    let cleanOwnerEmail = undefined;
    if (owner_email !== undefined) {
      if (owner_email === null || owner_email === '') {
        cleanOwnerEmail = null;
      } else if (typeof owner_email === 'string') {
        const trimmed = owner_email.trim().toLowerCase();
        if (trimmed.length > 255) {
          return res.status(400).json({ error: 'Email address cannot exceed 255 characters!' });
        }
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(trimmed)) {
          return res.status(400).json({ error: 'Please enter a valid email address (e.g. owner@example.com)!' });
        }
        cleanOwnerEmail = trimmed;
      }
    }

    let requestedPlanTier = null;
    let matchedPlanCatalogPrice = null;
    if (typeof plan_tier === 'string' && plan_tier.trim() !== '') {
      requestedPlanTier = plan_tier.trim().toLowerCase();
      const saasRows = await query('SELECT id, key, price, industry FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [requestedPlanTier]);
      const matchedPlanRow = saasRows && saasRows[0];
      if (!matchedPlanRow) {
        return res.status(400).json({ error: `Unknown subscription plan tier '${requestedPlanTier}'.` });
      }
      const targetIndustry = String(matchedPlanRow.industry || '').trim().toLowerCase();
      const effectiveVerticalModel = String(
        cleanCategory ||
        resolveBusinessProfile({
          business_type: currentResto.business_type,
          service_model: currentResto.service_model || currentResto.business_category
        }).service_model || ''
      ).toLowerCase();
      const normalizedVertical = (effectiveVerticalModel === 'cinema' || effectiveVerticalModel === 'seat_service')
        ? 'cinema'
        : (effectiveVerticalModel === 'hotel' || effectiveVerticalModel === 'in_room_dining')
          ? 'hotel'
          : 'restaurant';
      if (targetIndustry && !requestedPlanTier.includes('vip') && targetIndustry !== normalizedVertical) {
        return res.status(400).json({
          error: `Plan tier '${requestedPlanTier}' (${targetIndustry}) is not compatible with vertical '${normalizedVertical}'.`
        });
      }
      matchedPlanCatalogPrice = Number(matchedPlanRow.price);
    }

    let effectiveTrialEndsAt = currentResto.trial_ends_at;
    if (trial_ends_at !== undefined) {
      effectiveTrialEndsAt = trial_ends_at || null;
    } else if (trial_days !== undefined && !isNaN(parseInt(trial_days, 10)) && parseInt(trial_days, 10) > 0) {
      effectiveTrialEndsAt = new Date(Date.now() + parseInt(trial_days, 10) * 86400 * 1000).toISOString();
    }

    const effectiveUpdatedTier = requestedPlanTier || String(currentResto.plan_tier || 'pro').toLowerCase();
    const prevTier = String(currentResto.plan_tier || 'pro').toLowerCase();
    const planTierChanged = Boolean(requestedPlanTier && requestedPlanTier !== prevTier);
    // Switching a tenant's plan tier without explicitly supplying new custom deal values resets
    // stale custom pricing and feature overrides from the previous tier.
    const effectiveHasFeatureOverridesMutation = hasFeatureOverridesMutation || planTierChanged;
    const effectiveCleanFeatureOverridesJson = hasFeatureOverridesMutation ? cleanFeatureOverridesJson : null;
    const effectiveHasCustomPriceMutation = hasCustomPriceMutation || planTierChanged;
    const effectiveCleanCustomPlanPrice = hasCustomPriceMutation ? cleanCustomPlanPrice : null;
    const resolvedPlanPrice = validPlanPrice !== null
      ? validPlanPrice
      : (requestedPlanTier && requestedPlanTier !== String(currentResto.plan_tier || 'pro').toLowerCase()
        ? (currentResto.subscription_type === 'ADMIN_GRANTED' || requestedPlanTier.includes('vip') ? 0 : (Number.isFinite(matchedPlanCatalogPrice) ? matchedPlanCatalogPrice : 999))
        : (currentResto.plan_price !== undefined && currentResto.plan_price !== null && !Number.isNaN(Number(currentResto.plan_price))
          ? Number(currentResto.plan_price)
          : (currentResto.subscription_type === 'ADMIN_GRANTED' ? 0 : 999)));

    const hasSeatAssistanceMutation = seat_assistance_enabled !== undefined;
    const cleanSeatAssistanceOverride = (seat_assistance_enabled === null || seat_assistance_enabled === '' || String(seat_assistance_enabled).trim().toLowerCase() === 'inherit')
      ? null
      : (seat_assistance_enabled === true || seat_assistance_enabled === 1 || seat_assistance_enabled === '1' || String(seat_assistance_enabled).trim().toLowerCase() === 'true' ? 1 : 0);

    // Update restaurant info, subscriptions & admin user atomically
    await withTransaction(async (txQuery) => {
      await txQuery(`
        UPDATE restaurants
        SET name = $1, tagline = $2, logo = $3, phone = $4, address = $5, fssai_lic_no = $6,
            plan_tier = $7, plan_price = $8, plan_expires_at = $9, whatsapp_number = $10,
            whatsapp_enabled = $11, direct_ordering_enabled = $12, google_reviews_enabled = $13, theme_color = $14,
            order_retention_days = $15, custom_domain = $16,
            owner_name = COALESCE($17, owner_name),
            owner_email = CASE WHEN $18::boolean THEN $19 ELSE owner_email END,
            service_model = COALESCE($20, service_model),
            business_category = COALESCE($20, business_category),
            business_type = COALESCE($21, business_type),
            total_tables = COALESCE($22, total_tables),
            total_cabins = COALESCE($23, total_cabins),
            total_vip = COALESCE($24, total_vip),
            total_rooms = COALESCE($25, total_rooms),
            total_seats = COALESCE($26, total_seats),
            total_screens = COALESCE($27, total_screens),
            trial_ends_at = COALESCE($28, trial_ends_at),
            counter_ordering_enabled = COALESCE($29, counter_ordering_enabled),
            table_verification_mode = COALESCE($30, table_verification_mode),
            seat_assistance_enabled = CASE WHEN $31::boolean THEN $32 ELSE seat_assistance_enabled END,
            custom_domain_enabled = COALESCE($33, custom_domain_enabled),
            feature_overrides = CASE WHEN $34::boolean THEN $35 ELSE feature_overrides END,
            custom_plan_price = CASE WHEN $36::boolean THEN $37 ELSE custom_plan_price END
        WHERE id = $38
      `, [
        (typeof name === 'string' && name.trim()) ? name.trim() : currentResto.name,
        tagline !== undefined ? tagline : (currentResto.tagline || ''),
        (logo !== undefined && logo !== null && logo !== '') ? logo : (currentResto.logo || ''),
        phone !== undefined ? phone : (currentResto.phone || ''),
        address !== undefined ? address : (currentResto.address || ''),
        fssai_lic_no !== undefined ? fssai_lic_no : (currentResto.fssai_lic_no || ''),
        effectiveUpdatedTier,
        resolvedPlanPrice,
        plan_expires_at !== undefined ? (plan_expires_at || null) : (currentResto.plan_expires_at || null),
        whatsapp_number !== undefined ? (whatsapp_number || phone || '') : (currentResto.whatsapp_number || phone || ''),
        whatsapp_enabled !== undefined ? (whatsapp_enabled !== false && whatsapp_enabled !== 0 && whatsapp_enabled !== 'false' ? 1 : 0) : (currentResto.whatsapp_enabled !== undefined && currentResto.whatsapp_enabled !== null ? (currentResto.whatsapp_enabled ? 1 : 0) : 1),
        direct_ordering_enabled !== undefined ? (direct_ordering_enabled !== false && direct_ordering_enabled !== 0 && direct_ordering_enabled !== 'false' ? 1 : 0) : (currentResto.direct_ordering_enabled ? 1 : 0),
        google_reviews_enabled !== undefined ? (google_reviews_enabled !== false && google_reviews_enabled !== 0 && google_reviews_enabled !== 'false' ? 1 : 0) : (currentResto.google_reviews_enabled !== undefined && currentResto.google_reviews_enabled !== null ? (currentResto.google_reviews_enabled ? 1 : 0) : 1),
        theme_color || currentResto.theme_color || 'gold',
        order_retention_days ? parseInt(order_retention_days, 10) : (currentResto.order_retention_days || 90),
        cleanDomain !== null ? cleanDomain : (custom_domain !== undefined ? '' : currentResto.custom_domain || null),
        owner_name !== undefined ? owner_name : null,
        cleanOwnerEmail !== undefined,
        cleanOwnerEmail !== undefined ? cleanOwnerEmail : null,
        cleanCategory !== undefined ? cleanCategory : null,
        cleanBusinessType !== undefined ? cleanBusinessType : null,
        validTables !== undefined ? validTables : null,
        validCabins !== undefined ? validCabins : null,
        validVip !== undefined ? validVip : null,
        validRooms !== undefined ? validRooms : null,
        validSeats !== undefined ? validSeats : null,
        validScreens !== undefined ? validScreens : null,
        effectiveTrialEndsAt,
        counter_ordering_enabled !== undefined ? (counter_ordering_enabled !== false && counter_ordering_enabled !== 0 && counter_ordering_enabled !== 'false' ? 1 : 0) : null,
        validVerifMode,
        hasSeatAssistanceMutation,
        cleanSeatAssistanceOverride,
        custom_domain_enabled !== undefined ? (custom_domain_enabled !== false && custom_domain_enabled !== 0 && custom_domain_enabled !== 'false' && custom_domain_enabled !== '0' ? 1 : 0) : null,
        effectiveHasFeatureOverridesMutation,
        effectiveCleanFeatureOverridesJson,
        effectiveHasCustomPriceMutation,
        effectiveCleanCustomPlanPrice,
        id
      ]);

      // Keep active subscriptions table record in sync ONLY for fields that actually changed,
      // preserving yearly 10x amounts and custom deal prices during unrelated profile edits.
      const effectiveTier = effectiveUpdatedTier;
      const isVipTier = effectiveTier.includes('vip') || currentResto.subscription_type === 'ADMIN_GRANTED';
      const prevPlanPrice = (currentResto.plan_price !== undefined && currentResto.plan_price !== null && currentResto.plan_price !== '' && !Number.isNaN(Number(currentResto.plan_price)))
        ? Number(currentResto.plan_price)
        : null;
      const prevCustomPrice = hasCustomPlanPrice(currentResto) ? Number(currentResto.custom_plan_price) : null;
      const customPriceChanged = effectiveHasCustomPriceMutation && effectiveCleanCustomPlanPrice !== prevCustomPrice;
      const planPriceChanged = validPlanPrice !== null && validPlanPrice !== prevPlanPrice;
      const planExpiryChanged = plan_expires_at !== undefined && (plan_expires_at || null) !== (currentResto.plan_expires_at || null);
      const trialEndChanged = (trial_ends_at !== undefined || trial_days !== undefined) && (effectiveTrialEndsAt || null) !== (currentResto.trial_ends_at || null);

      if (!isVipTier && (planTierChanged || planPriceChanged || customPriceChanged || planExpiryChanged || trialEndChanged)) {
        const shouldUpdateSubAmount = planTierChanged || planPriceChanged || customPriceChanged;
        const effectiveSubMonthlyBase = effectiveHasCustomPriceMutation
          ? (effectiveCleanCustomPlanPrice !== null ? effectiveCleanCustomPlanPrice : resolvedPlanPrice)
          : (prevCustomPrice !== null ? prevCustomPrice : resolvedPlanPrice);
        const effectiveMonthlyPrice = Math.round(Number(effectiveSubMonthlyBase) * 100) / 100;
        const effectiveYearlyPrice = Math.round(Number(effectiveSubMonthlyBase) * 1000) / 100;
        const targetPlanRows = planTierChanged
          ? await txQuery('SELECT id FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [effectiveTier])
          : [];
        const targetPlanId = targetPlanRows.length > 0 ? targetPlanRows[0].id : null;
        const toValidIsoTimestamp = (val) => {
          if (!val || String(val).trim().toLowerCase() === 'lifetime') return null;
          const d = new Date(val);
          return isNaN(d.getTime()) ? null : d.toISOString();
        };
        const clearPeriodEnd = planExpiryChanged && (plan_expires_at === null || plan_expires_at === '');
        const syncPeriodEnd = planExpiryChanged ? toValidIsoTimestamp(plan_expires_at) : null;
        const syncTrialEnd = trialEndChanged ? toValidIsoTimestamp(effectiveTrialEndsAt) : null;
        await txQuery(`
          UPDATE subscriptions
          SET amount = CASE
                WHEN $7::boolean THEN CASE WHEN LOWER(COALESCE(billing_cycle, 'monthly')) IN ('yearly', 'annual') THEN $8 ELSE $1 END
                ELSE amount
              END,
              plan_id = COALESCE($2, plan_id),
              current_period_end = CASE WHEN $5::boolean THEN NULL ELSE COALESCE($3, current_period_end) END,
              trial_end = COALESCE($4, trial_end),
              updated_at = CURRENT_TIMESTAMP
          WHERE restaurant_id = $6 AND status IN ('active', 'trialing')
        `, [effectiveMonthlyPrice, targetPlanId, syncPeriodEnd, syncTrialEnd, clearPeriodEnd, id, shouldUpdateSubAmount, effectiveYearlyPrice]);
      }

      if (cleanOwnerUser) {
        if (cleanOwnerPassHash) {
          await txQuery(`
            UPDATE admins SET username = $1, password_hash = $2 WHERE restaurant_id = $3 AND role = 'restaurant_admin'
          `, [cleanOwnerUser, cleanOwnerPassHash, id]);
        } else {
          await txQuery(`
            UPDATE admins SET username = $1 WHERE restaurant_id = $2 AND role = 'restaurant_admin'
          `, [cleanOwnerUser, id]);
        }
      } else if (cleanOwnerPassHash) {
        await txQuery(`
          UPDATE admins SET password_hash = $1 WHERE restaurant_id = $2 AND role = 'restaurant_admin'
        `, [cleanOwnerPassHash, id]);
      }
    });

    // Sync custom domain with Vercel Domains API if configured (non-blocking)
    const prevSaDomain = String(currentResto.custom_domain || '').trim().toLowerCase();
    const isDisablingDomain = custom_domain_enabled === false || custom_domain_enabled === 0 || custom_domain_enabled === 'false' || custom_domain_enabled === '0';
    const isEnablingDomain = custom_domain_enabled === true || custom_domain_enabled === 1 || custom_domain_enabled === 'true' || custom_domain_enabled === '1';
    const prevDomainEnabled = currentResto.custom_domain_enabled === 1 || currentResto.custom_domain_enabled === true || currentResto.custom_domain_enabled === '1' || String(currentResto.custom_domain_enabled || '').trim().toLowerCase() === 'true';
    if (isDisablingDomain && prevSaDomain) {
      removeVercelDomain(prevSaDomain).catch(() => {});
    } else if (cleanDomain !== null && cleanDomain !== prevSaDomain) {
      if (cleanDomain && (isEnablingDomain || (prevDomainEnabled && !isDisablingDomain))) {
        addVercelDomain(cleanDomain).catch(() => {});
      }
      if (prevSaDomain) removeVercelDomain(prevSaDomain).catch(() => {});
    } else if (isEnablingDomain && !prevDomainEnabled && prevSaDomain) {
      addVercelDomain(prevSaDomain).catch(() => {});
    }

    // Invalidate subscription status & public catalog caches for immediate consistency
    clearSubStatusCache(id);
    if (currentResto.slug) {
      clearRestoResolveCache(currentResto.slug);
      clearMenuBundleCache(currentResto.slug);
    }

    if (cleanOwnerEmail !== undefined && cleanOwnerEmail !== (currentResto.owner_email || null)) {
      await logAudit(id, 'superadmin', 'OWNER_EMAIL_UPDATED', `Owner email updated from '${currentResto.owner_email || 'none'}' to '${cleanOwnerEmail || 'none'}' for tenant ID ${id}`);
    } else {
      await logAudit(id, 'superadmin', 'Update Tenant', `Updated details for tenant ID ${id} (${name || currentResto.name})`);
    }

    res.json({ success: true, message: 'Tenant restaurant details updated successfully' });
  } catch (err) {
    if (err?.httpStatus === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('Update tenant restaurant error:', err);
    res.status(500).json({ error: 'Failed to update tenant restaurant' });
  }
});

// POST Grant Free Sponsored Access (Super Admin Only - No Cashfree charge)
router.post('/restaurants/:id/grant-free-access', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const { plan_key, plan_id, duration_days, valid_until, is_lifetime, notes, admin_notes, extend_mode } = req.body || {};
    const noteText = notes || admin_notes || 'Super Admin granted free sponsored access';

    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [id]);
    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant tenant not found' });
    }
    const currentResto = restoRows[0];
    const currentSubRows = await query('SELECT * FROM subscriptions WHERE restaurant_id = $1 ORDER BY id DESC', [id]);
    const { effectiveSub, vipSub } = resolveTenantSubscriptions(currentSubRows || [], currentResto);
    const currentSub = vipSub || effectiveSub;

    let targetPlan = null;
    if (plan_id) {
      const pRows = await query('SELECT * FROM saas_plans WHERE id = $1', [plan_id]);
      targetPlan = pRows[0];
    }
    if (!targetPlan && plan_key) {
      const pRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [plan_key.toLowerCase().trim()]);
      targetPlan = pRows[0];
    }
    if (!targetPlan) {
      targetPlan = { id: 2, key: 'pro', name: 'Pro Plan', price: 999 };
    }

    const isLifetimeGrant = Boolean(
      is_lifetime === true ||
      is_lifetime === 'true' ||
      duration_days === 'lifetime' ||
      duration_days === 99999 ||
      duration_days === '99999'
    );

    let expiryDate = null;
    if (isLifetimeGrant) {
      expiryDate = null; // Explicit lifetime grant: Access Until: Lifetime, with no finite expiry
    } else if (valid_until) {
      const rawValidUntil = String(valid_until).trim();
      const parsedValidUntil = /^\d{4}-\d{2}-\d{2}$/.test(rawValidUntil)
        ? new Date(`${rawValidUntil}T23:59:59.999Z`)
        : new Date(rawValidUntil);
      if (isNaN(parsedValidUntil.getTime())) {
        return res.status(400).json({ error: 'Invalid custom expiry date provided.' });
      }
      expiryDate = parsedValidUntil.toISOString();
    } else if (duration_days && String(duration_days).toLowerCase() !== 'custom') {
      const dDays = Math.max(1, parseInt(duration_days, 10) || 30);
      const currentExpTime = (currentResto?.plan_expires_at && !isNaN(new Date(currentResto.plan_expires_at).getTime()))
        ? new Date(currentResto.plan_expires_at).getTime()
        : null;
      const baseTime = (extend_mode === 'extend' && currentExpTime && currentExpTime > Date.now())
        ? currentExpTime
        : Date.now();
      expiryDate = new Date(baseTime + dDays * 86400 * 1000).toISOString();
    } else {
      expiryDate = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    }

    const nowISO = new Date().toISOString();

    const previousSnapshot = {
      previous_plan_tier: currentResto?.plan_tier || 'pro',
      previous_plan_price: currentResto?.plan_price !== undefined ? Number(currentResto.plan_price) : 999,
      previous_subscription_type: currentResto?.subscription_type || 'TRIAL',
      previous_subscription_status: currentSub?.status || 'trialing',
      previous_auto_renew: currentSub?.auto_renew || 0,
      previous_plan_expires_at: currentResto?.plan_expires_at || null,
      previous_trial_started_at: currentResto?.trial_started_at || null,
      previous_trial_ends_at: currentResto?.trial_ends_at || null,
      previous_current_period_end: currentSub?.current_period_end || null
    };

    // Update restaurant tenant record:
    // auto_debit_enabled is set to 0 for complimentary VIP; active is preserved/true
    await query(`
      UPDATE restaurants
      SET plan_tier = $1, plan_price = 0, plan_expires_at = $2,
          subscription_type = 'ADMIN_GRANTED', mandate_status = 'admin_granted',
          auto_debit_enabled = 0, active = true, admin_notes = $3
      WHERE id = $4
    `, [targetPlan.key, expiryDate, noteText, id]);

    // Upsert or insert subscriptions record:
    // If the latest subscription was already an ADMIN_GRANTED subscription, update it in place.
    // If the latest subscription was a PAID or TRIAL subscription, do NOT overwrite it! Preserve it and insert a new ADMIN_GRANTED record.
    if (currentSub && (currentSub.subscription_type === 'ADMIN_GRANTED' || currentSub.gateway === 'admin_granted')) {
      await query(`
        UPDATE subscriptions
        SET plan_id = $1, gateway = 'admin_granted', status = 'active', amount = 0,
            subscription_type = 'ADMIN_GRANTED', current_period_end = $2, auto_renew = 0,
            admin_notes = $3, updated_at = $4
        WHERE id = $5
      `, [targetPlan.id, expiryDate, noteText, nowISO, currentSub.id]);
    } else {
      await query(`
        INSERT INTO subscriptions (
          restaurant_id, plan_id, gateway, status, amount, currency, billing_cycle,
          subscription_type, current_period_start, current_period_end, auto_renew, admin_notes
        ) VALUES ($1, $2, 'admin_granted', 'active', 0, 'INR', 'monthly', 'ADMIN_GRANTED', $3, $4, 0, $5)
      `, [id, targetPlan.id, nowISO, expiryDate, noteText]);
    }

    const auditExpiryLabel = isLifetimeGrant ? 'Lifetime' : new Date(expiryDate).toLocaleDateString('en-IN');
    await logAudit(
      id,
      'superadmin',
      'GRANT_ADMIN_ACCESS',
      `Granted free ${targetPlan.name} access until ${auditExpiryLabel} (${noteText}) | Snapshot: ${JSON.stringify(previousSnapshot)}`
    );

    clearSubStatusCache(id);
    if (currentResto.slug) {
      clearRestoResolveCache(currentResto.slug);
      clearMenuBundleCache(currentResto.slug);
    }

    res.json({
      success: true,
      subscription_type: 'ADMIN_GRANTED',
      plan_name: targetPlan.name,
      plan_key: targetPlan.key,
      amount: 0,
      auto_renew: 0,
      mandate_status: 'admin_granted',
      access_until: isLifetimeGrant ? 'Lifetime' : expiryDate,
      message: `Granted complimentary ${targetPlan.name} access to restaurant #${id} until ${auditExpiryLabel}`
    });
  } catch (err) {
    console.error('Grant free access error:', err);
    res.status(500).json({ error: 'Failed to grant free access' });
  }
});

// POST Revoke Free Access (Super Admin Only)
router.post('/restaurants/:id/revoke-free-access', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    const nowISO = new Date().toISOString();

    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [id]);
    if (!restoRows || restoRows.length === 0) {
      return res.status(404).json({ error: 'Restaurant tenant not found' });
    }
    const currentResto = restoRows[0];

    // Cancel active complimentary admin_granted subscriptions
    await query(`
      UPDATE subscriptions 
      SET status = 'cancelled', updated_at = $1 
      WHERE restaurant_id = $2 
        AND status = 'active' 
        AND (subscription_type = 'ADMIN_GRANTED' OR gateway = 'admin_granted')
    `, [nowISO, id]);

    // Check for preserved underlying paid or trial subscriptions (strictly excluding pending checkouts)
    const prevSubRows = await query(`
      SELECT s.*, p.key as plan_key, p.price as plan_catalog_price, p.name as plan_catalog_name
      FROM subscriptions s
      LEFT JOIN saas_plans p ON s.plan_id = p.id
      WHERE s.restaurant_id = $1
        AND (s.subscription_type IS NULL OR s.subscription_type != 'ADMIN_GRANTED')
        AND (s.gateway IS NULL OR s.gateway != 'admin_granted')
        AND s.status != 'pending'
      ORDER BY s.id DESC
      LIMIT 1
    `, [id]);
    const prevSub = prevSubRows[0] || null;

    let postRevokeState = 'RENEWAL_REQUIRED';

    const prevSubEndMs = prevSub?.current_period_end ? new Date(prevSub.current_period_end).getTime() : NaN;
    const isPrevSubUnexpired = Boolean(!prevSub?.current_period_end || (Number.isFinite(prevSubEndMs) && prevSubEndMs > Date.now()));
    const isPaidSubActive = Boolean(
      prevSub &&
      (prevSub.subscription_type === 'PAID' || prevSub.gateway === 'cashfree') &&
      prevSub.status === 'active' &&
      isPrevSubUnexpired
    );
    if (prevSub && prevSub.status === 'active' && !isPrevSubUnexpired) {
      await query("UPDATE subscriptions SET status = 'expired', updated_at = $1 WHERE id = $2", [nowISO, prevSub.id]);
    }

    if (isPaidSubActive) {
      postRevokeState = 'PAID_ACTIVE';
      const restoredTier = prevSub.plan_key || 'basic';
      const isPrevYearly = String(prevSub.billing_cycle || '').toLowerCase() === 'yearly';
      const isPrevOneTime = isPrevYearly || /^(yr_|ren_)/.test(String(prevSub.gateway_subscription_id || ''));
      const restoredCatalogMonthly = prevSub.plan_catalog_price !== undefined && prevSub.plan_catalog_price !== null
        ? Number(prevSub.plan_catalog_price)
        : 499;
      const restoredPrice = isPrevYearly
        ? restoredCatalogMonthly
        : (prevSub.amount !== undefined && prevSub.amount !== null ? Number(prevSub.amount) : restoredCatalogMonthly);
      const restoredMandateStatus = isPrevOneTime ? 'one_time' : 'active';
      const restoredAutoRenew = isPrevOneTime
        ? 0
        : (prevSub.auto_renew !== undefined ? (prevSub.auto_renew === 1 || prevSub.auto_renew === true || prevSub.auto_renew === '1' ? 1 : 0) : 1);

      await query(`
        UPDATE restaurants
        SET plan_tier = $1, plan_price = $2, plan_expires_at = $3,
            subscription_type = 'PAID', mandate_status = $6,
            mandate_id = COALESCE($7, mandate_id),
            auto_debit_enabled = $4
        WHERE id = $5
      `, [restoredTier, restoredPrice, prevSub.current_period_end, restoredAutoRenew, id, restoredMandateStatus, prevSub.gateway_subscription_id || null]);
    } else if (currentResto.trial_ends_at && new Date(currentResto.trial_ends_at) > new Date()) {
      postRevokeState = 'TRIAL_ACTIVE';
      await query(`
        UPDATE restaurants
        SET subscription_type = 'TRIAL',
            mandate_status = 'pending',
            plan_expires_at = $1
        WHERE id = $2
      `, [currentResto.trial_ends_at, id]);
    } else {
      postRevokeState = 'RENEWAL_REQUIRED';
      const revokeProfile = resolveBusinessProfile({
        business_type: currentResto.business_type,
        service_model: currentResto.service_model || currentResto.business_category
      });
      const currentTierLower = String(currentResto.plan_tier || '').trim().toLowerCase();
      const isGenericVipTier = !currentTierLower || currentTierLower === 'vip' || currentTierLower === 'vip_ultra' || currentTierLower === 'vip_ultra_plan';
      const defaultVerticalTier = revokeProfile.service_model === 'cinema'
        ? 'cinema_pro'
        : (revokeProfile.service_model === 'hotel' ? 'hotel_pro' : 'pro');
      const renewalTier = isGenericVipTier ? defaultVerticalTier : currentTierLower;
      let catalogPrice = revokeProfile.service_model === 'cinema' ? 2999 : (revokeProfile.service_model === 'hotel' ? 1999 : 999);
      try {
        const pRows = await query('SELECT price FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [renewalTier]);
        if (pRows && pRows[0] && Number(pRows[0].price) > 0) {
          catalogPrice = Number(pRows[0].price);
        }
      } catch (_) { }
      const renewalPrice = Number(currentResto.plan_price || 0) > 0 ? Number(currentResto.plan_price) : catalogPrice;
      await query(`
        UPDATE restaurants
        SET plan_tier = $1,
            plan_price = $2,
            subscription_type = 'PAID',
            mandate_status = 'cancelled',
            plan_expires_at = $3,
            auto_debit_enabled = 0
        WHERE id = $4
      `, [renewalTier, renewalPrice, nowISO, id]);
    }

    clearSubStatusCache(id);
    if (currentResto.slug) {
      clearRestoResolveCache(currentResto.slug);
      clearMenuBundleCache(currentResto.slug);
    }

    const revokeMetadata = {
      previous_plan_tier: currentResto.plan_tier || 'pro',
      previous_plan_price: Number(currentResto.plan_price || 0),
      previous_subscription_status: currentResto.mandate_status || 'admin_granted',
      previous_auto_renew: 0,
      post_revoke_state: postRevokeState,
      data_preserved: true
    };

    await logAudit(
      id,
      'superadmin',
      'VIP_ACCESS_REVOKED',
      `Revoked complimentary VIP access for tenant #${id} (${currentResto.name}). Post-state: ${postRevokeState} | Metadata: ${JSON.stringify(revokeMetadata)}`
    );

    res.json({
      success: true,
      message: `Revoked free access for restaurant #${id}`,
      post_revoke_state: postRevokeState,
      data_preserved: true
    });
  } catch (err) {
    console.error('Revoke free access error:', err);
    res.status(500).json({ error: 'Failed to revoke free access' });
  }
});

// DELETE Restaurant Tenant (Full Automatic Cleanup & URL Purge)
router.delete('/restaurants/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid tenant ID' });
    }
    if (id === 1) {
      return res.status(400).json({ error: 'Primary default restaurant cannot be deleted!' });
    }

    const targetResto = await query('SELECT slug, name FROM restaurants WHERE id = $1', [id]);
    if (!targetResto || targetResto.length === 0) {
      return res.status(404).json({ error: 'Restaurant tenant not found' });
    }
    const deletedSlug = targetResto[0]?.slug || '';
    const deletedName = targetResto[0]?.name || '';

    // Cascade delete all restaurant child data + tenant atomically
    await withTransaction(async (txQuery) => {
      for (const delSql of [
        'DELETE FROM orders WHERE restaurant_id = $1',
        'DELETE FROM service_requests WHERE restaurant_id = $1',
        'DELETE FROM restaurant_cinema_seats WHERE restaurant_id = $1',
        'DELETE FROM restaurant_cinema_screens WHERE restaurant_id = $1',
        'DELETE FROM push_subscriptions WHERE restaurant_id = $1',
        'DELETE FROM day_closings WHERE restaurant_id = $1',
        'DELETE FROM print_jobs WHERE restaurant_id = $1',
        'DELETE FROM restaurant_printers WHERE restaurant_id = $1',
        'DELETE FROM coupon_redemptions WHERE restaurant_id = $1',
        'DELETE FROM dishes WHERE restaurant_id = $1',
        'DELETE FROM categories WHERE restaurant_id = $1',
        'DELETE FROM combos WHERE restaurant_id = $1',
        'DELETE FROM offer_items WHERE restaurant_id = $1',
        'DELETE FROM offers WHERE restaurant_id = $1',
        'DELETE FROM daily_sales_summaries WHERE restaurant_id = $1',
        'DELETE FROM table_location_verifications WHERE restaurant_id = $1',
        'DELETE FROM stored_images WHERE restaurant_id = $1',
        'DELETE FROM qr_scan_events WHERE restaurant_id = $1',
        'DELETE FROM support_ticket_messages WHERE ticket_id IN (SELECT id FROM support_tickets WHERE restaurant_id = $1)',
        'DELETE FROM support_tickets WHERE restaurant_id = $1',
        'DELETE FROM payments WHERE restaurant_id = $1',
        'DELETE FROM subscriptions WHERE restaurant_id = $1',
        'DELETE FROM admins WHERE restaurant_id = $1',
        'DELETE FROM restaurants WHERE id = $1'
      ]) {
        await txQuery(delSql, [id]);
      }
    });
    clearSubStatusCache(id);
    if (deletedSlug) {
      clearRestoResolveCache(deletedSlug);
      clearMenuBundleCache(deletedSlug);
    }

    await logAudit(id, 'superadmin', 'Delete Tenant', `Deleted tenant "${deletedName}" (slug: ${deletedSlug})`);
    res.json({ success: true, message: `Tenant "${deletedName}" (${deletedSlug}) deleted completely.` });
  } catch (err) {
    console.error('Delete restaurant error:', err);
    res.status(500).json({ error: 'Failed to delete restaurant' });
  }
});

// GET Global System Announcements (All history)
router.get('/announcements', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const list = await query('SELECT * FROM announcements ORDER BY id DESC');
    res.json(list);
  } catch (err) {
    console.error('Fetch announcements error:', err);
    res.status(500).json({ error: 'Failed to fetch announcements' });
  }
});

// POST Create Global System Announcement
router.post('/announcements', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { message, type, audience } = req.body || {};
    const cleanMsg = typeof message === 'string' ? message.trim() : '';
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Announcement message is required' });
    }
    if (cleanMsg.length > 500) {
      return res.status(400).json({ error: 'Announcement message cannot exceed 500 characters' });
    }
    const allowedTypes = new Set(['info', 'success', 'warning', 'error']);
    const cleanType = allowedTypes.has(String(type || 'info').toLowerCase()) ? String(type || 'info').toLowerCase() : 'info';
    const allowedAudiences = new Set(['all', 'active', 'trial']);
    const cleanAudience = allowedAudiences.has(String(audience || 'all').toLowerCase()) ? String(audience || 'all').toLowerCase() : 'all';

    try {
      await query('INSERT INTO announcements (message, type, audience, active) VALUES ($1, $2, $3, 1)', [cleanMsg, cleanType, cleanAudience]);
    } catch {
      await query('INSERT INTO announcements (message, type, active) VALUES ($1, $2, 1)', [cleanMsg, cleanType]);
    }
    await logAudit(null, 'superadmin', 'Post Announcement', `Posted announcement: "${cleanMsg.substring(0, 50)}..."`);
    res.json({ success: true, message: 'System announcement broadcasted successfully!' });
  } catch (err) {
    console.error('Post announcement error:', err);
    res.status(500).json({ error: 'Failed to post announcement' });
  }
});

// DELETE Single Announcement
router.delete('/announcements/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid announcement ID' });
    }
    const existing = await query('SELECT id FROM announcements WHERE id = $1', [id]);
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'Announcement not found' });
    }
    await query('DELETE FROM announcements WHERE id = $1', [id]);
    await logAudit(null, 'superadmin', 'Delete Announcement', `Deleted announcement ID ${id}`);
    res.json({ success: true, message: 'Announcement deleted successfully' });
  } catch (err) {
    console.error('Delete announcement error:', err);
    res.status(500).json({ error: 'Failed to delete announcement' });
  }
});

// DELETE Clear All Active Announcements
router.delete('/announcements', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    await query('DELETE FROM announcements');
    await logAudit(null, 'superadmin', 'Clear All Announcements', 'Cleared all system announcements');
    res.json({ success: true, message: 'All system announcements cleared successfully' });
  } catch (err) {
    console.error('Clear announcements error:', err);
    res.status(500).json({ error: 'Failed to clear announcements' });
  }
});

// High-Speed In-Memory Cache for Super Admin Read-Heavy Endpoints
let plansCache = null;
let plansCacheTime = 0;
const PLANS_CACHE_TTL = 30 * 1000; // 30 seconds

let settingsCache = null;
let settingsCacheTime = 0;
const SETTINGS_CACHE_TTL = 60 * 1000; // 60 seconds

let operationsStatsCache = null;
let operationsStatsCacheTime = 0;
const OPERATIONS_CACHE_TTL = 45 * 1000; // 45 seconds

function invalidatePlansCache() {
  plansCache = null;
  plansCacheTime = 0;
}

function invalidateSettingsCache() {
  settingsCache = null;
  settingsCacheTime = 0;
}

// GET All SaaS Plans (with restaurant count per plan)
router.get('/plans', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    if (plansCache && (Date.now() - plansCacheTime < PLANS_CACHE_TTL) && !req.query.force) {
      return res.json(plansCache);
    }

    const [plans, restaurants] = await Promise.all([
      query('SELECT * FROM saas_plans ORDER BY price ASC'),
      query('SELECT id, business_type, service_model, business_category, plan_tier FROM restaurants')
    ]);

    const isTrue = (val, def = true) => val !== undefined && val !== null ? (val === 1 || val === true || val === '1' || val === 'true') : def;

    const result = (plans || []).map(p => ({
      ...p,
      whatsapp_enabled: isTrue(p.whatsapp_ordering_enabled ?? p.whatsapp_enabled, true),
      whatsapp_ordering_enabled: isTrue(p.whatsapp_ordering_enabled ?? p.whatsapp_enabled, true),
      direct_ordering_enabled: isTrue(p.direct_ordering_enabled, false),
      counter_ordering_enabled: isTrue(p.counter_ordering_enabled, true),
      google_reviews_enabled: isTrue(p.google_reviews_enabled, true),
      modifiers_enabled: isTrue(p.modifiers_enabled, true),
      staff_roles_enabled: isTrue(p.staff_roles_enabled, true),
      audio_alarm_enabled: isTrue(p.audio_alarm_enabled, true),
      order_status_whatsapp_enabled: isTrue(p.order_status_whatsapp_enabled, true),
      kds_enabled: isTrue(p.kds_enabled, true),
      bluetooth_kot_enabled: isTrue(p.bluetooth_kot_enabled, true),
      ai_review_enabled: isTrue(p.ai_review_enabled, true),
      stories_enabled: isTrue(p.stories_enabled, true),
      gst_invoice_enabled: isTrue(p.gst_invoice_enabled, true),
      analytics_export_enabled: isTrue(p.analytics_export_enabled, true),
      multi_language_enabled: isTrue(p.multi_language_enabled, true),
      watermark_removal_enabled: isTrue(p.watermark_removal_enabled, false),
      custom_domain_enabled: isTrue(p.custom_domain_enabled, true),
      dual_printer_enabled: isTrue(p.dual_printer_enabled, false),
      waiter_app_enabled: isTrue(p.waiter_app_enabled, false),
      presence_verification_enabled: isTrue(p.presence_verification_enabled, true),
      seat_assistance_enabled: isTrue(p.seat_assistance_enabled, String(p.industry || '').toLowerCase() !== 'cinema' && !String(p.key || '').toLowerCase().startsWith('cinema_')),
      allowed_verification_modes: p.allowed_verification_modes || 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY',
      theme_color: p.theme_color || 'gold',
      allowed_themes: p.allowed_themes || 'ALL',
      enrolled_count: (restaurants || []).filter(r => matchesPlanSubscriber(r, p)).length
    }));
    plansCache = result;
    plansCacheTime = Date.now();
    res.json(result);
  } catch (err) {
    console.error('Fetch SaaS plans error:', err);
    res.status(500).json({ error: 'Failed to fetch SaaS plans' });
  }
});

// POST Create New Custom SaaS Plan
router.post('/plans', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { 
      key, name, price, yearly_price, original_price, badge, description, 
      whatsapp_enabled, whatsapp_ordering_enabled, direct_ordering_enabled, counter_ordering_enabled, google_reviews_enabled, 
      presence_verification_enabled, allowed_verification_modes,
      theme_color, allowed_themes, industry, max_tables, max_rooms, max_screens, max_seats,
      tables_enabled, cabins_enabled, max_cabins, vip_enabled, max_vip, rooms_enabled, screens_enabled, seats_enabled,
      max_dishes, max_categories, max_combos, max_staff_accounts, order_retention_days,
      modifiers_enabled, staff_roles_enabled, audio_alarm_enabled, order_status_whatsapp_enabled,
      kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, ai_review_enabled, stories_enabled,
      gst_invoice_enabled, analytics_export_enabled, multi_language_enabled, watermark_removal_enabled,
      custom_domain_enabled, amenities_booking_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, waiter_app_enabled
    } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Plan name is required' });

    const cleanKey = (key || name.toLowerCase().replace(/[^a-z0-9]/g, '_')).trim().toLowerCase();
    if (!cleanKey) return res.status(400).json({ error: 'Valid plan key is required' });

    const duplicateRows = await query('SELECT id FROM saas_plans WHERE LOWER(key) = LOWER($1) LIMIT 1', [cleanKey]);
    if (duplicateRows && duplicateRows.length > 0) {
      return res.status(400).json({ error: `SaaS Plan with key '${cleanKey}' already exists` });
    }

    const numericPrice = (price !== undefined && price !== null && price !== '') ? Number(price) : 999;
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      return res.status(400).json({ error: 'Plan price must be a non-negative number' });
    }
    let numericYearlyPrice = null;
    if (yearly_price !== undefined && yearly_price !== null && yearly_price !== '') {
      const parsedY = Number(yearly_price);
      if (!Number.isFinite(parsedY) || parsedY < 0) {
        return res.status(400).json({ error: 'Plan yearly price must be a non-negative number' });
      }
      numericYearlyPrice = parsedY > 0 ? Math.round(parsedY * 100) / 100 : null;
    }
    const numericOriginalPrice = (original_price !== undefined && original_price !== null && original_price !== '')
      ? Number(original_price)
      : (numericPrice > 0 ? numericPrice * 2 - 1 : 0);
    if (!Number.isFinite(numericOriginalPrice) || numericOriginalPrice < 0) {
      return res.status(400).json({ error: 'Plan original price must be a non-negative number' });
    }

    const toBoolInt = (val, def = 1) => {
      if (val === undefined || val === null) return def;
      return (val === 1 || val === true || val === '1' || val === 'true') ? 1 : 0;
    };
    const wVal = toBoolInt(whatsapp_ordering_enabled !== undefined ? whatsapp_ordering_enabled : whatsapp_enabled, 1);

    await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS yearly_price NUMERIC DEFAULT NULL;').catch(() => {});

    await query(`
      INSERT INTO saas_plans (
        key, name, price, yearly_price, original_price, badge, description, 
        whatsapp_enabled, whatsapp_ordering_enabled, direct_ordering_enabled, counter_ordering_enabled,
        google_reviews_enabled, presence_verification_enabled, allowed_verification_modes,
        theme_color, allowed_themes, industry, max_tables, max_rooms, max_screens, max_seats,
        tables_enabled, cabins_enabled, max_cabins, vip_enabled, max_vip, rooms_enabled, screens_enabled, seats_enabled,
        max_dishes, max_categories, max_combos, max_staff_accounts, order_retention_days,
        modifiers_enabled, staff_roles_enabled, audio_alarm_enabled, order_status_whatsapp_enabled,
        kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, ai_review_enabled, stories_enabled,
        gst_invoice_enabled, analytics_export_enabled, multi_language_enabled, watermark_removal_enabled,
        custom_domain_enabled, amenities_booking_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, waiter_app_enabled
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
        $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41,
        $42, $43, $44, $45, $46, $47, $48, $49, $50, $51, $52, $53
      )
    `, [
      cleanKey,
      name.trim(),
      numericPrice,
      numericYearlyPrice,
      numericOriginalPrice,
      badge || '👑 CUSTOM',
      description || '',
      wVal,
      wVal,
      toBoolInt(direct_ordering_enabled, 0),
      toBoolInt(counter_ordering_enabled, 1),
      toBoolInt(google_reviews_enabled, 1),
      toBoolInt(presence_verification_enabled, 1),
      allowed_verification_modes || 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY',
      theme_color || 'gold',
      allowed_themes || 'ALL',
      industry || 'restaurant',
      max_tables !== undefined ? parseInt(max_tables, 10) : 9999,
      max_rooms !== undefined ? parseInt(max_rooms, 10) : 9999,
      max_screens !== undefined ? parseInt(max_screens, 10) : 9999,
      max_seats !== undefined ? parseInt(max_seats, 10) : 9999,
      toBoolInt(tables_enabled, 1),
      toBoolInt(cabins_enabled, 0),
      max_cabins !== undefined ? parseInt(max_cabins, 10) : 0,
      toBoolInt(vip_enabled, 0),
      max_vip !== undefined ? parseInt(max_vip, 10) : 0,
      toBoolInt(rooms_enabled, 1),
      toBoolInt(screens_enabled, 1),
      toBoolInt(seats_enabled, 1),
      max_dishes !== undefined ? parseInt(max_dishes, 10) : 9999,
      max_categories !== undefined ? parseInt(max_categories, 10) : 9999,
      max_combos !== undefined ? parseInt(max_combos, 10) : 10,
      max_staff_accounts !== undefined ? parseInt(max_staff_accounts, 10) : 9999,
      order_retention_days !== undefined ? parseInt(order_retention_days, 10) : 365,
      toBoolInt(modifiers_enabled, 1),
      toBoolInt(staff_roles_enabled, 1),
      toBoolInt(audio_alarm_enabled, 1),
      toBoolInt(order_status_whatsapp_enabled, 1),
      toBoolInt(kds_enabled, 1),
      toBoolInt(bluetooth_kot_enabled, 1),
      toBoolInt(dual_printer_enabled, 0),
      toBoolInt(ai_review_enabled, 1),
      toBoolInt(stories_enabled, 1),
      toBoolInt(gst_invoice_enabled, 1),
      toBoolInt(analytics_export_enabled, 1),
      toBoolInt(multi_language_enabled, 1),
      toBoolInt(watermark_removal_enabled, 0),
      toBoolInt(custom_domain_enabled, 1),
      toBoolInt(amenities_booking_enabled, 1),
      toBoolInt(seat_runner_dispatch_enabled, 1),
      toBoolInt(interval_rush_mode_enabled, 1),
      toBoolInt(seat_assistance_enabled, String(industry || 'restaurant').toLowerCase() === 'cinema' ? 0 : 1),
      toBoolInt(waiter_app_enabled, 0)
    ]);

    invalidatePlansCache();
    await logAudit(null, 'superadmin', 'Create SaaS Plan', `Created plan '${name}' (${cleanKey}) with theme '${theme_color || 'gold'}'`);
    res.json({ success: true, message: `SaaS Plan '${name}' created successfully!` });
  } catch (err) {
    console.error('Create SaaS plan error:', err);
    res.status(500).json({ error: err.message || 'Failed to create SaaS plan' });
  }
});

// PUT Batch Update Multiple SaaS Plans (High-Speed Concurrent Update)
router.put('/plans/batch', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { plans } = req.body;
    if (!Array.isArray(plans) || plans.length === 0) {
      return res.status(400).json({ error: 'Array of plans is required' });
    }

    const toBoolInt = (val, fallback = 0) => {
      if (val === undefined || val === null) return (fallback === 1 || fallback === true || fallback === '1' || fallback === 'true') ? 1 : 0;
      return (val === 1 || val === true || val === '1' || val === 'true') ? 1 : 0;
    };

    const allExistingPlans = await query('SELECT * FROM saas_plans');
    const planMap = new Map();
    (allExistingPlans || []).forEach(p => {
      if (p.key) planMap.set(p.key.toLowerCase(), p);
    });

    for (const p of plans) {
      if (p && p.price !== undefined && p.price !== null && p.price !== '') {
        const numP = Number(p.price);
        if (!Number.isFinite(numP) || numP < 0) {
          return res.status(400).json({ error: `Invalid negative or non-numeric price for plan '${p.key || 'unknown'}'` });
        }
      }
      if (p && p.yearly_price !== undefined && p.yearly_price !== null && p.yearly_price !== '') {
        const numY = Number(p.yearly_price);
        if (!Number.isFinite(numY) || numY < 0) {
          return res.status(400).json({ error: `Invalid negative or non-numeric yearly price for plan '${p.key || 'unknown'}'` });
        }
      }
    }

    // Execute all plan updates concurrently in parallel
    const updateSinglePlanSql = `
      UPDATE saas_plans
      SET name = $1, price = $2, badge = $3, description = $4,
          max_dishes = $5, max_categories = $6, max_combos = $7, max_tables = $8, max_staff_accounts = $9, order_retention_days = $10,
          modifiers_enabled = $11, staff_roles_enabled = $12, whatsapp_ordering_enabled = $13, whatsapp_enabled = $13, direct_ordering_enabled = $14,
          audio_alarm_enabled = $15, order_status_whatsapp_enabled = $16, kds_enabled = $17, bluetooth_kot_enabled = $18,
          google_reviews_enabled = $19, ai_review_enabled = $20, stories_enabled = $21, gst_invoice_enabled = $22,
          analytics_export_enabled = $23, multi_language_enabled = $24, watermark_removal_enabled = $25, custom_domain_enabled = $26,
          dual_printer_enabled = $27, presence_verification_enabled = $28, allowed_verification_modes = $29,
          theme_color = $30, allowed_themes = $31, industry = $32, max_rooms = $33, max_screens = $34, max_seats = $35,
          tables_enabled = $36, cabins_enabled = $37, max_cabins = $38, vip_enabled = $39, max_vip = $40,
          rooms_enabled = $41, screens_enabled = $42, seats_enabled = $43,
          amenities_booking_enabled = $44, seat_runner_dispatch_enabled = $45, interval_rush_mode_enabled = $46,
          seat_assistance_enabled = $47, counter_ordering_enabled = $48, waiter_app_enabled = $49, yearly_price = $50
      WHERE id = $51
    `;
    let batchSchemaHealed = false;
    await Promise.all(plans.map(async (p) => {
      if (!p || !p.key) return;
      const existingPlan = planMap.get(p.key.toLowerCase());
      if (!existingPlan) return;

      const queryParams = [
        p.name || existingPlan.name || p.key,
        p.price !== undefined ? parseFloat(p.price) : (existingPlan.price ?? 999),
        p.badge || existingPlan.badge || '👑 PRO',
        p.description !== undefined ? p.description : (existingPlan.description || ''),
        p.max_dishes !== undefined ? parseInt(p.max_dishes, 10) : (existingPlan.max_dishes ?? 9999),
        p.max_categories !== undefined ? parseInt(p.max_categories, 10) : (existingPlan.max_categories ?? 9999),
        p.max_combos !== undefined ? parseInt(p.max_combos, 10) : (existingPlan.max_combos ?? 9999),
        p.max_tables !== undefined ? parseInt(p.max_tables, 10) : (existingPlan.max_tables ?? 9999),
        p.max_staff_accounts !== undefined ? parseInt(p.max_staff_accounts, 10) : (existingPlan.max_staff_accounts ?? 9999),
        p.order_retention_days !== undefined ? parseInt(p.order_retention_days, 10) : (existingPlan.order_retention_days ?? 365),
        toBoolInt(p.modifiers_enabled, existingPlan.modifiers_enabled),
        toBoolInt(p.staff_roles_enabled, existingPlan.staff_roles_enabled),
        toBoolInt(p.whatsapp_ordering_enabled !== undefined ? p.whatsapp_ordering_enabled : p.whatsapp_enabled, existingPlan.whatsapp_ordering_enabled ?? existingPlan.whatsapp_enabled),
        toBoolInt(p.direct_ordering_enabled, existingPlan.direct_ordering_enabled),
        toBoolInt(p.audio_alarm_enabled, existingPlan.audio_alarm_enabled),
        toBoolInt(p.order_status_whatsapp_enabled, existingPlan.order_status_whatsapp_enabled),
        toBoolInt(p.kds_enabled, existingPlan.kds_enabled),
        toBoolInt(p.bluetooth_kot_enabled, existingPlan.bluetooth_kot_enabled),
        toBoolInt(p.google_reviews_enabled, existingPlan.google_reviews_enabled),
        toBoolInt(p.ai_review_enabled, existingPlan.ai_review_enabled),
        toBoolInt(p.stories_enabled, existingPlan.stories_enabled),
        toBoolInt(p.gst_invoice_enabled, existingPlan.gst_invoice_enabled),
        toBoolInt(p.analytics_export_enabled, existingPlan.analytics_export_enabled),
        toBoolInt(p.multi_language_enabled, existingPlan.multi_language_enabled),
        toBoolInt(p.watermark_removal_enabled, existingPlan.watermark_removal_enabled),
        toBoolInt(p.custom_domain_enabled, existingPlan.custom_domain_enabled),
        toBoolInt(p.dual_printer_enabled, existingPlan.dual_printer_enabled),
        p.presence_verification_enabled !== undefined ? toBoolInt(p.presence_verification_enabled, 1) : (existingPlan.presence_verification_enabled ?? 1),
        p.allowed_verification_modes !== undefined ? String(p.allowed_verification_modes) : (existingPlan.allowed_verification_modes || 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY'),
        p.theme_color || existingPlan.theme_color || 'gold',
        p.allowed_themes || existingPlan.allowed_themes || 'ALL',
        p.industry !== undefined ? p.industry : (existingPlan.industry || 'restaurant'),
        p.max_rooms !== undefined ? parseInt(p.max_rooms, 10) : (existingPlan.max_rooms ?? 9999),
        p.max_screens !== undefined ? parseInt(p.max_screens, 10) : (existingPlan.max_screens ?? 9999),
        p.max_seats !== undefined ? parseInt(p.max_seats, 10) : (existingPlan.max_seats ?? 9999),
        toBoolInt(p.tables_enabled, existingPlan.tables_enabled ?? 1),
        toBoolInt(p.cabins_enabled, existingPlan.cabins_enabled ?? 0),
        p.max_cabins !== undefined ? parseInt(p.max_cabins, 10) : (existingPlan.max_cabins ?? 0),
        toBoolInt(p.vip_enabled, existingPlan.vip_enabled ?? 0),
        p.max_vip !== undefined ? parseInt(p.max_vip, 10) : (existingPlan.max_vip ?? 0),
        toBoolInt(p.rooms_enabled, existingPlan.rooms_enabled ?? 1),
        toBoolInt(p.screens_enabled, existingPlan.screens_enabled ?? 1),
        toBoolInt(p.seats_enabled, existingPlan.seats_enabled ?? 1),
        toBoolInt(p.amenities_booking_enabled, existingPlan.amenities_booking_enabled ?? 1),
        toBoolInt(p.seat_runner_dispatch_enabled, existingPlan.seat_runner_dispatch_enabled ?? 1),
        toBoolInt(p.interval_rush_mode_enabled, existingPlan.interval_rush_mode_enabled ?? 1),
        toBoolInt(p.seat_assistance_enabled, existingPlan.seat_assistance_enabled ?? ((String(existingPlan.industry || '').toLowerCase() === 'cinema' || String(existingPlan.key || '').toLowerCase().startsWith('cinema_')) ? 0 : 1)),
        toBoolInt(p.counter_ordering_enabled, existingPlan.counter_ordering_enabled ?? 0),
        toBoolInt(p.waiter_app_enabled, existingPlan.waiter_app_enabled ?? 0),
        p.yearly_price !== undefined
          ? (p.yearly_price === null || p.yearly_price === '' || Number(p.yearly_price) <= 0 ? null : Math.round(Number(p.yearly_price) * 100) / 100)
          : (existingPlan.yearly_price ?? null),
        existingPlan.id
      ];

      try {
        await query(updateSinglePlanSql, queryParams);
      } catch (batchItemErr) {
        if (!batchSchemaHealed) {
          batchSchemaHealed = true;
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS yearly_price NUMERIC DEFAULT NULL;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT 1;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS amenities_booking_enabled INT DEFAULT 1;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_runner_dispatch_enabled INT DEFAULT 1;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS interval_rush_mode_enabled INT DEFAULT 1;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS counter_ordering_enabled INT DEFAULT 1;').catch(() => {});
          await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS waiter_app_enabled INT DEFAULT 0;').catch(() => {});
        }
        await query(updateSinglePlanSql, queryParams);
      }

      const oldCounterVal = existingPlan.counter_ordering_enabled ?? 0;
      const newCounterVal = toBoolInt(p.counter_ordering_enabled, oldCounterVal);
      if (p.counter_ordering_enabled !== undefined && newCounterVal !== oldCounterVal) {
        await query('UPDATE restaurants SET counter_ordering_enabled = $1 WHERE LOWER(plan_tier) = LOWER($2)', [
          newCounterVal,
          existingPlan.key
        ]).catch(() => {});
      }
    }));

    clearSubStatusCache();
    clearRestoResolveCache();
    clearMenuBundleCache();
    invalidatePlansCache();
    logAudit(null, 'superadmin', 'Batch Update SaaS Plans', `Batch saved matrix permissions for ${plans.length} plans`).catch(() => {});
    res.json({ success: true, message: `All ${plans.length} SaaS plans updated successfully!` });
  } catch (err) {
    console.error('Batch update SaaS plans error:', err);
    res.status(500).json({ error: err.message || 'Failed to batch update SaaS plans' });
  }
});

// PUT Update SaaS Plan Details & 24-Point Feature Matrix
router.put('/plans/:key', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const existingPlanRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = LOWER($1)', [key]);
    if (!existingPlanRows || existingPlanRows.length === 0) {
      return res.status(404).json({ error: `SaaS Plan '${key}' not found` });
    }
    const existingPlan = existingPlanRows[0];

    const {
      name, price, yearly_price, badge, description,
      max_dishes, max_categories, max_combos, max_tables, max_staff_accounts, order_retention_days,
      modifiers_enabled, staff_roles_enabled, whatsapp_ordering_enabled, direct_ordering_enabled,
      audio_alarm_enabled, order_status_whatsapp_enabled, kds_enabled, bluetooth_kot_enabled,
      google_reviews_enabled, ai_review_enabled, stories_enabled, gst_invoice_enabled,
      analytics_export_enabled, multi_language_enabled, watermark_removal_enabled, custom_domain_enabled, dual_printer_enabled,
      presence_verification_enabled, allowed_verification_modes, theme_color, allowed_themes,
      industry, max_rooms, max_screens, max_seats,
      tables_enabled, cabins_enabled, max_cabins, vip_enabled, max_vip, rooms_enabled, screens_enabled, seats_enabled,
      amenities_booking_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, counter_ordering_enabled, waiter_app_enabled
    } = req.body;

    const toBoolInt = (val, fallback = 0) => {
      if (val === undefined || val === null) return (fallback === 1 || fallback === true || fallback === '1' || fallback === 'true') ? 1 : 0;
      return (val === 1 || val === true || val === '1' || val === 'true') ? 1 : 0;
    };

    let resolvedPrice = existingPlan.price ?? 999;
    if (price !== undefined) {
      if (price === null || price === '' || typeof price === 'boolean') {
        return res.status(400).json({ error: 'Plan price must be a non-negative number' });
      }
      const parsedP = Number(price);
      if (!Number.isFinite(parsedP) || parsedP < 0) {
        return res.status(400).json({ error: 'Plan price must be a non-negative number' });
      }
      resolvedPrice = parsedP;
    }

    let resolvedYearlyPrice = existingPlan.yearly_price ?? null;
    if (yearly_price !== undefined) {
      if (yearly_price === null || yearly_price === '') {
        resolvedYearlyPrice = null;
      } else {
        const parsedY = Number(yearly_price);
        if (!Number.isFinite(parsedY) || parsedY < 0) {
          return res.status(400).json({ error: 'Plan yearly price must be a non-negative number' });
        }
        resolvedYearlyPrice = parsedY > 0 ? Math.round(parsedY * 100) / 100 : null;
      }
    }

    const queryParams = [
      name || existingPlan.name || key,
      resolvedPrice,
      badge || existingPlan.badge || '👑 PRO',
      description !== undefined ? description : (existingPlan.description || ''),
      max_dishes !== undefined ? parseInt(max_dishes, 10) : (existingPlan.max_dishes ?? 9999),
      max_categories !== undefined ? parseInt(max_categories, 10) : (existingPlan.max_categories ?? 9999),
      max_combos !== undefined ? parseInt(max_combos, 10) : (existingPlan.max_combos ?? 9999),
      max_tables !== undefined ? parseInt(max_tables, 10) : (existingPlan.max_tables ?? 9999),
      max_staff_accounts !== undefined ? parseInt(max_staff_accounts, 10) : (existingPlan.max_staff_accounts ?? 9999),
      order_retention_days !== undefined ? parseInt(order_retention_days, 10) : (existingPlan.order_retention_days ?? 365),
      toBoolInt(modifiers_enabled, existingPlan.modifiers_enabled),
      toBoolInt(staff_roles_enabled, existingPlan.staff_roles_enabled),
      toBoolInt(whatsapp_ordering_enabled !== undefined ? whatsapp_ordering_enabled : req.body.whatsapp_enabled, existingPlan.whatsapp_ordering_enabled ?? existingPlan.whatsapp_enabled),
      toBoolInt(direct_ordering_enabled, existingPlan.direct_ordering_enabled),
      toBoolInt(audio_alarm_enabled, existingPlan.audio_alarm_enabled),
      toBoolInt(order_status_whatsapp_enabled, existingPlan.order_status_whatsapp_enabled),
      toBoolInt(kds_enabled, existingPlan.kds_enabled),
      toBoolInt(bluetooth_kot_enabled, existingPlan.bluetooth_kot_enabled),
      toBoolInt(google_reviews_enabled, existingPlan.google_reviews_enabled),
      toBoolInt(ai_review_enabled, existingPlan.ai_review_enabled),
      toBoolInt(stories_enabled, existingPlan.stories_enabled),
      toBoolInt(gst_invoice_enabled, existingPlan.gst_invoice_enabled),
      toBoolInt(analytics_export_enabled, existingPlan.analytics_export_enabled),
      toBoolInt(multi_language_enabled, existingPlan.multi_language_enabled),
      toBoolInt(watermark_removal_enabled, existingPlan.watermark_removal_enabled),
      toBoolInt(custom_domain_enabled, existingPlan.custom_domain_enabled),
      toBoolInt(dual_printer_enabled, existingPlan.dual_printer_enabled),
      presence_verification_enabled !== undefined ? toBoolInt(presence_verification_enabled, 1) : (existingPlan.presence_verification_enabled ?? 1),
      allowed_verification_modes !== undefined ? String(allowed_verification_modes) : (existingPlan.allowed_verification_modes || 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY'),
      theme_color || existingPlan.theme_color || 'gold',
      allowed_themes || existingPlan.allowed_themes || 'ALL',
      industry !== undefined ? industry : (existingPlan.industry || 'restaurant'),
      max_rooms !== undefined ? parseInt(max_rooms, 10) : (existingPlan.max_rooms ?? 9999),
      max_screens !== undefined ? parseInt(max_screens, 10) : (existingPlan.max_screens ?? 9999),
      max_seats !== undefined ? parseInt(max_seats, 10) : (existingPlan.max_seats ?? 9999),
      toBoolInt(tables_enabled, existingPlan.tables_enabled ?? 1),
      toBoolInt(cabins_enabled, existingPlan.cabins_enabled ?? 0),
      max_cabins !== undefined ? parseInt(max_cabins, 10) : (existingPlan.max_cabins ?? 0),
      toBoolInt(vip_enabled, existingPlan.vip_enabled ?? 0),
      max_vip !== undefined ? parseInt(max_vip, 10) : (existingPlan.max_vip ?? 0),
      toBoolInt(rooms_enabled, existingPlan.rooms_enabled ?? 1),
      toBoolInt(screens_enabled, existingPlan.screens_enabled ?? 1),
      toBoolInt(seats_enabled, existingPlan.seats_enabled ?? 1),
      toBoolInt(amenities_booking_enabled, existingPlan.amenities_booking_enabled ?? 1),
      toBoolInt(seat_runner_dispatch_enabled, existingPlan.seat_runner_dispatch_enabled ?? 1),
      toBoolInt(interval_rush_mode_enabled, existingPlan.interval_rush_mode_enabled ?? 1),
      toBoolInt(seat_assistance_enabled, existingPlan.seat_assistance_enabled ?? ((String(existingPlan.industry || '').toLowerCase() === 'cinema' || String(existingPlan.key || '').toLowerCase().startsWith('cinema_')) ? 0 : 1)),
      toBoolInt(counter_ordering_enabled, existingPlan.counter_ordering_enabled ?? 0),
      toBoolInt(waiter_app_enabled, existingPlan.waiter_app_enabled ?? 0),
      resolvedYearlyPrice,
      existingPlan.id
    ];

    try {
      await query(`
        UPDATE saas_plans
        SET name = $1, price = $2, badge = $3, description = $4,
            max_dishes = $5, max_categories = $6, max_combos = $7, max_tables = $8, max_staff_accounts = $9, order_retention_days = $10,
            modifiers_enabled = $11, staff_roles_enabled = $12, whatsapp_ordering_enabled = $13, whatsapp_enabled = $13, direct_ordering_enabled = $14,
            audio_alarm_enabled = $15, order_status_whatsapp_enabled = $16, kds_enabled = $17, bluetooth_kot_enabled = $18,
            google_reviews_enabled = $19, ai_review_enabled = $20, stories_enabled = $21, gst_invoice_enabled = $22,
            analytics_export_enabled = $23, multi_language_enabled = $24, watermark_removal_enabled = $25, custom_domain_enabled = $26,
            dual_printer_enabled = $27, presence_verification_enabled = $28, allowed_verification_modes = $29,
            theme_color = $30, allowed_themes = $31, industry = $32, max_rooms = $33, max_screens = $34, max_seats = $35,
            tables_enabled = $36, cabins_enabled = $37, max_cabins = $38, vip_enabled = $39, max_vip = $40,
            rooms_enabled = $41, screens_enabled = $42, seats_enabled = $43,
            amenities_booking_enabled = $44, seat_runner_dispatch_enabled = $45, interval_rush_mode_enabled = $46,
            seat_assistance_enabled = $47, counter_ordering_enabled = $48, waiter_app_enabled = $49, yearly_price = $50
        WHERE id = $51
      `, queryParams);
    } catch (dbErr) {
      console.warn('[SAAS PLAN MATRIX] Auto-healing table schema for missing columns...', dbErr.message);
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS yearly_price NUMERIC DEFAULT NULL;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT 1;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS dual_printer_enabled INT DEFAULT 0;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS bluetooth_kot_enabled INT DEFAULT 1;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS gst_invoice_enabled INT DEFAULT 1;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS ai_review_enabled INT DEFAULT 1;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS google_reviews_enabled INT DEFAULT 1;').catch(() => {});
      await query('ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS presence_verification_enabled INT DEFAULT 1;').catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS allowed_verification_modes VARCHAR(255) DEFAULT 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY';").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS theme_color VARCHAR(50) DEFAULT 'gold';").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS allowed_themes VARCHAR(255) DEFAULT 'ALL';").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS industry VARCHAR(50) DEFAULT 'restaurant';").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_rooms INT DEFAULT 9999;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_screens INT DEFAULT 9999;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_seats INT DEFAULT 9999;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS tables_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS cabins_enabled INT DEFAULT 0;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_cabins INT DEFAULT 0;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS vip_enabled INT DEFAULT 0;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_vip INT DEFAULT 0;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS rooms_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS screens_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seats_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS amenities_booking_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_runner_dispatch_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS interval_rush_mode_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS counter_ordering_enabled INT DEFAULT 1;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS waiter_app_enabled INT DEFAULT 0;").catch(() => {});
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS yearly_price NUMERIC DEFAULT NULL;").catch(() => {});
      
      await query(`
        UPDATE saas_plans
        SET name = $1, price = $2, badge = $3, description = $4,
            max_dishes = $5, max_categories = $6, max_combos = $7, max_tables = $8, max_staff_accounts = $9, order_retention_days = $10,
            modifiers_enabled = $11, staff_roles_enabled = $12, whatsapp_ordering_enabled = $13, whatsapp_enabled = $13, direct_ordering_enabled = $14,
            audio_alarm_enabled = $15, order_status_whatsapp_enabled = $16, kds_enabled = $17, bluetooth_kot_enabled = $18,
            google_reviews_enabled = $19, ai_review_enabled = $20, stories_enabled = $21, gst_invoice_enabled = $22,
            analytics_export_enabled = $23, multi_language_enabled = $24, watermark_removal_enabled = $25, custom_domain_enabled = $26,
            dual_printer_enabled = $27, presence_verification_enabled = $28, allowed_verification_modes = $29,
            theme_color = $30, allowed_themes = $31, industry = $32, max_rooms = $33, max_screens = $34, max_seats = $35,
            tables_enabled = $36, cabins_enabled = $37, max_cabins = $38, vip_enabled = $39, max_vip = $40,
            rooms_enabled = $41, screens_enabled = $42, seats_enabled = $43,
            amenities_booking_enabled = $44, seat_runner_dispatch_enabled = $45, interval_rush_mode_enabled = $46,
            seat_assistance_enabled = $47, counter_ordering_enabled = $48, waiter_app_enabled = $49, yearly_price = $50
        WHERE id = $51
      `, queryParams);
    }

    // Keep tenant restaurants in exact sync with Super Admin plan setting if counter ordering flag changed
    const oldCounterVal = existingPlan.counter_ordering_enabled ?? 0;
    const newCounterVal = toBoolInt(counter_ordering_enabled, oldCounterVal);
    if (counter_ordering_enabled !== undefined && newCounterVal !== oldCounterVal) {
      await query('UPDATE restaurants SET counter_ordering_enabled = $1 WHERE LOWER(plan_tier) = LOWER($2)', [
        newCounterVal,
        existingPlan.key
      ]).catch(() => {});
    }

    clearSubStatusCache();
    clearRestoResolveCache();
    clearMenuBundleCache();
    invalidatePlansCache();
    logAudit(null, 'superadmin', 'Update SaaS Plan Matrix', `Updated 24-point plan matrix for '${key}'`).catch(() => {});
    res.json({ success: true, message: `SaaS Plan '${name || key}' matrix updated successfully!` });
  } catch (err) {
    console.error('Update SaaS plan matrix error:', err);
    res.status(500).json({ error: err.message || 'Failed to update SaaS plan matrix' });
  }
});

// DELETE Custom SaaS Plan
router.delete('/plans/:key', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const protectedPlans = ['basic', 'pro', 'enterprise', 'hotel_basic', 'hotel_pro', 'hotel_enterprise', 'cinema_basic', 'cinema_pro', 'cinema_enterprise'];
    if (protectedPlans.includes(key.toLowerCase())) {
      return res.status(400).json({ error: 'Standard system plans cannot be deleted.' });
    }

    const targetPlanRows = await query('SELECT industry, name FROM saas_plans WHERE LOWER(key) = LOWER($1)', [key]);
    if (!targetPlanRows || targetPlanRows.length === 0) {
      return res.status(404).json({ error: `SaaS Plan '${key}' not found` });
    }
    const planIndustry = (targetPlanRows[0]?.industry || 'restaurant').toLowerCase();
    const fallbackTier = planIndustry === 'hotel' ? 'hotel_pro' : (planIndustry === 'cinema' ? 'cinema_pro' : 'pro');

    // Safely migrate any business on this custom plan back to the industry-appropriate Pro plan
    await query("UPDATE restaurants SET plan_tier = $1 WHERE LOWER(plan_tier) = LOWER($2)", [fallbackTier, key]);
    await query('DELETE FROM saas_plans WHERE LOWER(key) = LOWER($1)', [key]);
    invalidatePlansCache();
    clearSubStatusCache();
    clearRestoResolveCache();
    clearMenuBundleCache();
    await logAudit(null, 'superadmin', 'Delete SaaS Plan', `Deleted SaaS Plan '${key}' (businesses migrated to '${fallbackTier}')`);
    res.json({ success: true, message: `Plan '${key}' deleted successfully. Assigned businesses safely migrated to ${fallbackTier} plan.` });
  } catch (err) {
    console.error('Delete SaaS plan error:', err);
    res.status(500).json({ error: 'Failed to delete SaaS plan' });
  }
});



// GET Platform Audit Logs with Safe Server-Side Pagination & Filtering
router.get('/audit-logs', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const result = await fetchPlatformAuditLogs(query, req.query);
    res.json(result);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Fetch audit logs error:', err);
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

// Mount Super Admin Cold Storage Archive Vault Routes
router.use('/audit-logs/archives', auditArchivesRouter);

// GET Comprehensive Real-Time Database Health & System Telemetry
router.get('/operations/stats', authenticateToken, requireSuperAdmin, async (req, res) => {
  if (operationsStatsCache && (Date.now() - operationsStatsCacheTime < OPERATIONS_CACHE_TTL) && !req.query.force) {
    return res.json(operationsStatsCache);
  }
  const startPing = Date.now();
  try {
    const isPg = getDbType() === 'postgres';

    // 1. Live Postgres/SQLite Ping & Version
    let pgVersion = isPg ? 'PostgreSQL Serverless' : 'SQLite Local';
    let pingMs = 0;
    let dbConnected = false;
    try {
      const pingSql = isPg ? 'SELECT 1 AS ping, version()' : 'SELECT 1 AS ping, sqlite_version() AS version';
      const pingRes = await query(pingSql);
      pingMs = Date.now() - startPing;
      dbConnected = true;
      if (pingRes && pingRes[0]) {
        if (isPg) {
          pgVersion = pingRes[0].version ? pingRes[0].version.split(' on ')[0] : 'PostgreSQL Serverless';
        } else {
          pgVersion = 'SQLite ' + (pingRes[0].version || '3.x');
        }
      }
    } catch (e) {
      pingMs = Date.now() - startPing;
      dbConnected = false;
    }

    // 2. Database Total Size
    let dbSizePretty = 'Serverless Pool';
    let dbSizeBytes = 0;
    let dbSizeMB = 0;
    try {
      if (isPg) {
        const sizeRes = await query('SELECT pg_size_pretty(pg_database_size(current_database())) AS size, pg_database_size(current_database()) AS bytes');
        if (sizeRes && sizeRes[0]) {
          dbSizePretty = sizeRes[0].size;
          dbSizeBytes = parseInt(sizeRes[0].bytes, 10) || 0;
          dbSizeMB = parseFloat((dbSizeBytes / (1024 * 1024)).toFixed(2));
        }
      } else {
        const dbPath = path.resolve('menu.db');
        if (fs.existsSync(dbPath)) {
          const stats = fs.statSync(dbPath);
          dbSizeBytes = stats.size;
          dbSizeMB = parseFloat((dbSizeBytes / (1024 * 1024)).toFixed(2));
          dbSizePretty = `${dbSizeMB} MB`;
        } else {
          dbSizePretty = '< 1 MB';
        }
      }
    } catch (e) {
      console.warn('DB size query warning:', e.message);
    }

    // 2b. Stored Media Forensic Metrics
    let storedImagesCount = 0;
    let storedImagesBinaryBytes = 0;
    let storedImagesBinaryPretty = '0 B';
    try {
      if (isPg) {
        const imgRes = await query(`
          SELECT 
            COUNT(*)::int AS total_count,
            COALESCE(SUM(octet_length(data)), 0)::bigint AS binary_bytes,
            pg_size_pretty(COALESCE(SUM(octet_length(data)), 0)::bigint) AS binary_pretty
          FROM stored_images
        `);
        if (imgRes && imgRes[0]) {
          storedImagesCount = imgRes[0].total_count || 0;
          storedImagesBinaryBytes = parseInt(imgRes[0].binary_bytes, 10) || 0;
          storedImagesBinaryPretty = imgRes[0].binary_pretty || '0 B';
        }
      } else {
        const imgRes = await query(`
          SELECT 
            COUNT(*) AS total_count,
            COALESCE(SUM(LENGTH(data)), 0) AS binary_bytes
          FROM stored_images
        `);
        if (imgRes && imgRes[0]) {
          storedImagesCount = imgRes[0].total_count || 0;
          storedImagesBinaryBytes = parseInt(imgRes[0].binary_bytes, 10) || 0;
          storedImagesBinaryPretty = (storedImagesBinaryBytes / (1024 * 1024)).toFixed(2) + ' MB';
        }
      }
    } catch (e) {
      console.warn('Stored images telemetry notice:', e.message);
    }

    // 2c. Active Sessions Telemetry (Open unsettled dining sessions across all tenants)
    let activeSessionsCount = 0;
    let activeOrdersCount = 0;
    try {
      const sessSql = isPg
        ? `SELECT 
             COUNT(DISTINCT COALESCE(session_id, restaurant_id::text || '_' || table_number::text))::int AS active_sessions,
             COUNT(*)::int AS active_orders
           FROM orders
           WHERE LOWER(status) NOT IN ('completed', 'cancelled', 'rejected') 
             AND (is_settled = 0 OR is_settled IS NULL)`
        : `SELECT 
             COUNT(DISTINCT COALESCE(session_id, CAST(restaurant_id AS TEXT) || '_' || CAST(table_number AS TEXT))) AS active_sessions,
             COUNT(*) AS active_orders
           FROM orders
           WHERE LOWER(status) NOT IN ('completed', 'cancelled', 'rejected') 
             AND (is_settled = 0 OR is_settled IS NULL)`;
      const sessRes = await query(sessSql);
      if (sessRes && sessRes[0]) {
        activeSessionsCount = sessRes[0].active_sessions || 0;
        activeOrdersCount = sessRes[0].active_orders || 0;
      }
    } catch (e) {
      console.warn('Active sessions query notice:', e.message);
    }

    // 2d. Dishes Hosted Telemetry (Total dishes across all tenant menus)
    let totalDishesHosted = 0;
    let availableDishesHosted = 0;
    try {
      const dishSql = isPg
        ? `SELECT 
             COUNT(*)::int AS total_dishes,
             COUNT(CASE WHEN available IS NOT FALSE THEN 1 END)::int AS available_dishes
           FROM dishes`
        : `SELECT 
             COUNT(*) AS total_dishes,
             COUNT(CASE WHEN available = 1 OR available IS NULL THEN 1 END) AS available_dishes
           FROM dishes`;
      const dishRes = await query(dishSql);
      if (dishRes && dishRes[0]) {
        totalDishesHosted = dishRes[0].total_dishes || 0;
        availableDishesHosted = dishRes[0].available_dishes || 0;
      }
    } catch (e) {
      console.warn('Dishes hosted query notice:', e.message);
    }

    // 2e. QR Scans Telemetry (Platform all-time scans vs daily live tracking)
    let totalLifetimeScans = 0;
    let todayPlatformScans = 0;
    try {
      const scanSql = isPg
        ? `SELECT COALESCE(SUM(scan_count), 0)::bigint AS total_scans FROM restaurants`
        : `SELECT COALESCE(SUM(scan_count), 0) AS total_scans FROM restaurants`;
      const scanRes = await query(scanSql);
      if (scanRes && scanRes[0]) {
        totalLifetimeScans = parseInt(scanRes[0].total_scans, 10) || 0;
      }

      const todayISTMidnight = `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())} 00:00:00`;
      const todayScanRes = await query(
        `SELECT COUNT(*) as today_scans FROM qr_scan_events WHERE created_at >= $1`,
        [todayISTMidnight]
      ).catch(() => []);
      if (todayScanRes && todayScanRes[0]) {
        todayPlatformScans = parseInt(todayScanRes[0].today_scans, 10) || 0;
      }
    } catch (e) {
      console.warn('Scan count query notice:', e.message);
    }

    // 3. Active Connections Count
    let activeConnections = 1;
    if (isPg) {
      try {
        const connRes = await query('SELECT count(*)::int AS total FROM pg_stat_activity WHERE datname = current_database()');
        if (connRes && connRes[0]) {
          activeConnections = connRes[0].total;
        }
      } catch (e) {
        activeConnections = 1;
      }
    }

    // 4. Detailed Table Breakdown (Executed Concurrently via Promise.all)
    const targetTables = [
      'restaurants', 'dishes', 'categories', 'orders',
      'payments', 'audit_logs', 'admins', 'saas_plans', 'support_tickets',
      'support_ticket_messages', 'stored_images', 'system_settings'
    ];

    const tableStats = await Promise.all(targetTables.map(async (t) => {
      try {
        const countSql = isPg ? `SELECT count(*)::int AS total FROM ${t}` : `SELECT count(*) AS total FROM ${t}`;
        const [countRes, tSizeRes] = await Promise.all([
          query(countSql),
          isPg ? query(`SELECT pg_size_pretty(pg_total_relation_size('${t}')) AS size`).catch(() => []) : Promise.resolve([])
        ]);
        const totalRows = countRes && countRes[0] ? countRes[0].total : 0;
        let sizePretty = (tSizeRes && tSizeRes[0] && tSizeRes[0].size) || '< 1 MB';

        return {
          table_name: t,
          row_count: totalRows,
          size_pretty: sizePretty,
          status: 'HEALTHY'
        };
      } catch (err) {
        return {
          table_name: t,
          row_count: 0,
          size_pretty: 'N/A',
          status: 'UNAVAILABLE'
        };
      }
    }));

    // 5. System Memory & Process Stats
    const mem = process.memoryUsage();
    const heapUsedMB = Math.round(mem.heapUsed / 1024 / 1024);
    const heapTotalMB = Math.round(mem.heapTotal / 1024 / 1024);
    const rssMB = Math.round(mem.rss / 1024 / 1024);
    const uptimeSec = Math.floor(process.uptime());
    const uptimeHours = (uptimeSec / 3600).toFixed(1);

    // 6. Settings check for external services
    let settings = {};
    try {
      const settingsRows = await query('SELECT * FROM system_settings');
      (settingsRows || []).forEach(r => { settings[r.key] = r.value; });
    } catch (e) {
      console.warn('System settings query notice:', e.message);
    }

    const payload = {
      success: dbConnected,
      timestamp: new Date().toISOString(),
      database: {
        status: dbConnected ? 'CONNECTED' : 'DISCONNECTED',
        provider: isPg ? 'Neon PostgreSQL (Serverless)' : 'SQLite Local (Embedded)',
        version: pgVersion,
        ping_ms: pingMs,
        total_size: dbSizePretty,
        total_size_bytes: dbSizeBytes,
        total_size_mb: dbSizeMB,
        active_connections: activeConnections,
        tables: tableStats
      },
      storage: {
        database_size_bytes: dbSizeBytes,
        database_size_mb: dbSizeMB,
        database_size_pretty: (dbSizeBytes / (1024 * 1024)).toFixed(2) + ' MB',
        stored_images_count: storedImagesCount,
        stored_images_binary_bytes: storedImagesBinaryBytes,
        stored_images_binary_pretty: storedImagesBinaryPretty,
        r2_usage_bytes: null,
        r2_usage_status: 'not_metered',
        quota_bytes: null,
        quota_status: 'not_enforced'
      },
      telemetry: {
        active_sessions: {
          value: activeSessionsCount,
          active_orders_count: activeOrdersCount,
          status: 'live'
        },
        dishes_hosted: {
          value: totalDishesHosted,
          available_dishes: availableDishesHosted,
          status: 'live'
        },
        qr_scans_today: {
          value: todayPlatformScans,
          total_all_time: totalLifetimeScans,
          status: 'live'
        }
      },
      system: {
        node_version: process.version,
        environment: process.env.NODE_ENV || 'production',
        uptime_seconds: uptimeSec,
        uptime_hours: uptimeHours,
        memory: {
          heap_used_mb: heapUsedMB,
          heap_total_mb: heapTotalMB,
          rss_mb: rssMB,
          usage_percent: heapTotalMB > 0 ? Math.min(100, Math.round((heapUsedMB / heapTotalMB) * 100)) : 0
        },
        platform: process.platform
      },
      services: {
        cashfree: {
          configured: !!(settings.cashfree_app_id && (settings.cashfree_secret_key || settings.cashfree_client_secret)),
          env: (settings.cashfree_environment || settings.cashfree_env || 'sandbox').toUpperCase(),
          status: 'ACTIVE'
        },
        cloudflare_r2: {
          status: isR2Active() ? 'ACTIVE' : 'FALLBACK_DB',
          engine: isR2Active() ? 'Cloudflare R2 Object Storage' : 'PostgreSQL Base64 Proxy'
        },
        gemini_ai: {
          status: 'OPERATIONAL',
          model: 'Google Gemini 1.5 Flash'
        },
        subscription_cron: {
          status: 'SCHEDULED',
          interval: 'Every 60 Minutes (Automated)'
        }
      }
    };

    if (dbConnected) {
      operationsStatsCache = payload;
      operationsStatsCacheTime = Date.now();
    } else {
      operationsStatsCache = null;
      operationsStatsCacheTime = 0;
    }
    res.json(payload);
  } catch (err) {
    console.error('Operations stats fetch error:', err);
    res.status(500).json({ error: 'Failed to retrieve operations telemetry', details: err.message });
  }
});

// POST Global Database Optimization & Archival (Super Admin)
router.post('/optimize-db', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const rawDaysOld = req.body?.daysOld ?? 90;
    const daysOld = Number(rawDaysOld);
    if (!Number.isInteger(daysOld) || daysOld < 1 || daysOld > 3650) {
      return res.status(400).json({ error: 'invalid_days_old', message: 'daysOld must be an integer between 1 and 3650' });
    }
    const result = await runAutoDataSummarization(daysOld, null);
    operationsStatsCache = null;
    operationsStatsCacheTime = 0;
    res.json(result);
  } catch (err) {
    console.error('Superadmin DB optimization error:', err);
    res.status(500).json({ error: 'Failed to run database optimization' });
  }
});

// PUT Change Super Admin Username & Password
router.put('/change-credentials', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const { currentPassword, newUsername, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ error: 'Current password is required to verify identity' });
    }

    const admins = await query("SELECT * FROM admins WHERE id = $1 AND role = 'superadmin'", [req.user.id]);
    if (!admins || admins.length === 0) {
      return res.status(404).json({ error: 'Super Admin account not found' });
    }

    const admin = admins[0];
    const valid = await bcrypt.compare(currentPassword, admin.password_hash);
    if (!valid) {
      return res.status(400).json({ error: 'Incorrect current password' });
    }

    let updatedUsername = admin.username;
    if (newUsername !== undefined && newUsername !== null && !(typeof newUsername === 'string' && newUsername.trim() === '')) {
      if (typeof newUsername !== 'string') {
        return res.status(400).json({ error: 'Username must be a valid string' });
      }
      updatedUsername = newUsername.trim();
      if (updatedUsername !== admin.username) {
        const existingUser = await query('SELECT id FROM admins WHERE LOWER(username) = LOWER($1) AND id != $2', [updatedUsername, admin.id]);
        if (existingUser && existingUser.length > 0) {
          return res.status(400).json({ error: `Username '${updatedUsername}' is already taken!` });
        }
      }
    }

    let updatedHash = admin.password_hash;
    if (newPassword !== undefined && newPassword !== null && !(typeof newPassword === 'string' && newPassword.trim() === '')) {
      if (typeof newPassword !== 'string') {
        return res.status(400).json({ error: 'New password must be a valid string' });
      }
      const cleanNewPass = newPassword.trim();
      if (cleanNewPass.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long' });
      }
      const salt = await bcrypt.genSalt(10);
      updatedHash = await bcrypt.hash(cleanNewPass, salt);
    }

    await query(
      "UPDATE admins SET username = $1, password_hash = $2 WHERE id = $3 AND role = 'superadmin'",
      [updatedUsername, updatedHash, req.user.id]
    );

    const token = jwt.sign(
      { id: admin.id, username: updatedUsername, role: 'superadmin', restaurant_id: admin.restaurant_id },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    await logAudit(null, 'superadmin', 'Change Credentials', `Super Admin updated credentials (New Username: ${updatedUsername})`);

    res.json({
      message: 'Master credentials updated successfully!',
      token,
      username: updatedUsername
    });
  } catch (err) {
    console.error('Change superadmin credentials error:', err);
    res.status(500).json({ error: 'Failed to update credentials' });
  }
});

async function mirrorExternalLogoToR2(externalUrl) {
  if (!externalUrl || typeof externalUrl !== 'string') return externalUrl;
  const url = externalUrl.trim();
  if (!url.startsWith('http://') && !url.startsWith('https://')) return url;
  if (url.includes('/api/r2-proxy/')) return url;

  let inputBuffer;
  try {
    inputBuffer = await fetchBoundedExternalImageBuffer(url);
  } catch (err) {
    if (err?.isSsrfBlocked) {
      throw err;
    }
    console.warn('[MIRROR LOGO NOTICE] External logo fetch notice:', err.message);
    return url;
  }
  if (!inputBuffer || inputBuffer.length === 0) return url;

  try {
    const timestamp = Date.now();
    const filename = `logo-external-${timestamp}.webp`;
    const sharp = await getSharp();

    if (isR2Active()) {
      let uploadBuf = inputBuffer;
      let uploadMime = 'image/jpeg';
      if (sharp) {
        uploadBuf = await sharp(inputBuffer)
          .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 85 })
          .toBuffer();
        uploadMime = 'image/webp';
      }

      const r2Result = await uploadImageToR2({
        buffer: uploadBuf,
        mimeType: uploadMime,
        restaurantId: null,
        entityType: 'superadmin'
      });

      if (r2Result && r2Result.objectKey) {
        const proxyUrl = `/api/r2-proxy/${r2Result.objectKey}?v=${timestamp}`;
        await saveR2ImageToDb(filename, uploadMime, r2Result.objectKey, `/api/r2-proxy/${r2Result.objectKey}`, null, uploadBuf);
        console.log('[MIRROR LOGO SUCCESS] Saved external logo URL to R2 and Neon DB:', proxyUrl);
        return proxyUrl;
      }
    } else {
      await saveImageToDb(filename, 'image/jpeg', inputBuffer);
      const localUrl = `/uploads/${filename}`;
      console.log('[MIRROR LOGO SUCCESS] Saved external logo URL to local uploads and Neon DB:', localUrl);
      return localUrl;
    }
  } catch (err) {
    console.warn('[MIRROR LOGO NOTICE] External logo mirror notice:', err.message);
  }
  return url;
}

// Helper: Identify sensitive setting keys for response masking
const SENSITIVE_SETTING_KEYS = [
  'cashfree_secret_key',
  'cashfree_client_secret',
  'cashfree_secret',
  'jwt_secret',
  'database_url',
  'cron_secret',
  'r2_secret_access_key',
  'password',
  'token',
  'private_key',
  'api_secret'
];

function isSensitiveSettingKey(key) {
  if (!key || typeof key !== 'string') return false;
  const k = key.toLowerCase();
  return SENSITIVE_SETTING_KEYS.some(s => k.includes(s) || k.endsWith('_secret') || (k.endsWith('_key') && k.includes('secret')));
}

// GET System Settings for Super Admin (Server-side Secret Masking & Live Security Telemetry)
router.get('/settings', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    if (settingsCache && (Date.now() - settingsCacheTime < SETTINGS_CACHE_TTL) && !req.query.force) {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      return res.json(settingsCache);
    }
    const rows = await query('SELECT * FROM system_settings');
    const settings = {};
    (rows || []).forEach(r => {
      if (['webhook_evidence', '_saved_env', 'db_status', 'r2_status'].includes(r.key)) return;
      if (isSensitiveSettingKey(r.key)) {
        settings[r.key] = (r.value && r.value.trim()) ? '••••••••' : '';
      } else {
        settings[r.key] = r.value;
      }
    });

    // Provide complete transparency on runtime environment vs saved setting
    const runtimeEnv = (process.env.CASHFREE_ENVIRONMENT || '').toLowerCase().trim();
    settings._runtime_cashfree_env = runtimeEnv || settings.cashfree_env || settings.cashfree_environment || 'sandbox';
    settings._runtime_env_source = runtimeEnv ? 'environment_variable' : 'system_settings';
    settings._is_secret_configured = Boolean(
      (process.env.CASHFREE_CLIENT_SECRET && process.env.CASHFREE_CLIENT_SECRET.trim()) ||
      (rows || []).some(r => isSensitiveSettingKey(r.key) && r.value && r.value.trim())
    );

    // Live Webhook Telemetry Evidence (Strictly SuperAdmin-only, zero secret disclosure)
    let webhookEvidence = {
      configured: settings._is_secret_configured,
      production_verified: false,
      last_event_at: null,
      last_event_type: null,
      total_events: 0
    };

    try {
      const webhookRows = await query(`
        SELECT event_type, created_at, processed 
        FROM webhook_events 
        WHERE gateway = 'cashfree' AND processed = true 
        ORDER BY id DESC LIMIT 1
      `);
      if (webhookRows && webhookRows.length > 0) {
        const lastEvt = webhookRows[0];
        // Production verification requires runtime production env and an authenticated live processed webhook event
        const isProdEvent = Boolean(runtimeEnv === 'production' && lastEvt.processed);
        webhookEvidence = {
          configured: settings._is_secret_configured,
          production_verified: isProdEvent,
          last_event_at: lastEvt.created_at,
          last_event_type: lastEvt.event_type,
          total_events: webhookRows.length
        };
      }
    } catch (whErr) {
      console.warn('Notice querying webhook_events for telemetry:', whErr.message);
    }
    settings.webhook_evidence = webhookEvidence;

    // Truthful Database and Storage Connectivity Status
    settings.db_status = 'connected';
    settings.r2_status = isR2Active() ? 'active' : 'fallback';

    settingsCache = settings;
    settingsCacheTime = Date.now();
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json(settings);
  } catch (err) {
    console.error('Fetch system settings error:', err);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// POST Update System Settings for Super Admin (Safe Secret & Protected Production Switch)
router.post('/settings', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const payload = req.body || {};

    // 1. Protected Operation: Check BOTH cashfree_env and cashfree_environment before any writes
    const envCandidates = [payload.cashfree_environment, payload.cashfree_env]
      .filter((v) => v !== undefined && v !== null)
      .map((v) => (typeof v === 'string' ? v.toLowerCase().trim() : '__INVALID__'));
    if (envCandidates.includes('__INVALID__') || envCandidates.some((v) => v !== '' && v !== 'sandbox' && v !== 'production')) {
      return res.status(400).json({ error: 'INVALID_ENV', message: 'Cashfree environment must be sandbox or production.' });
    }

    const switchingToProduction = envCandidates.includes('production');
    let productionSwitchAuditNeeded = false;
    if (switchingToProduction) {
      const existingEnvRows = await query(
        "SELECT key, value FROM system_settings WHERE key IN ('cashfree_environment', 'cashfree_env') ORDER BY CASE WHEN key = 'cashfree_environment' THEN 0 ELSE 1 END LIMIT 1"
      );
      const currentDbEnv = (existingEnvRows[0]?.value || 'sandbox').toLowerCase().trim();

      if (currentDbEnv !== 'production') {
        if (typeof payload.currentPassword !== 'string' || !payload.currentPassword) {
          return res.status(400).json({
            error: 'PASSWORD_REQUIRED',
            message: 'Super Admin password verification is required to switch Cashfree payment gateway to Production mode.'
          });
        }

        const adminRows = await query("SELECT password_hash FROM admins WHERE id = $1 AND role = 'superadmin'", [req.user.id]);
        if (!adminRows || adminRows.length === 0) {
          return res.status(403).json({ error: 'UNAUTHORIZED', message: 'Super Admin account not found.' });
        }

        const isPasswordValid = await bcrypt.compare(payload.currentPassword, adminRows[0].password_hash);
        if (!isPasswordValid) {
          return res.status(400).json({
            error: 'INVALID_PASSWORD',
            message: 'Incorrect Super Admin password. Production environment switch rejected.'
          });
        }

        if (payload.confirm_production_switch !== true && payload.confirm_production_switch !== 'true') {
          return res.status(400).json({
            error: 'CONFIRMATION_REQUIRED',
            message: 'Explicit confirmation checkbox is required to enable Cashfree production payments.'
          });
        }

        productionSwitchAuditNeeded = true;
      }
    }

    const ignoredKeys = new Set([
      'currentPassword',
      'confirm_production_switch',
      '_runtime_cashfree_env',
      '_runtime_env_source',
      '_is_secret_configured',
      '_saved_env',
      'webhook_evidence',
      'db_status',
      'r2_status'
    ]);
    const ALLOWED_SYSTEM_SETTINGS_KEYS = new Set([
      'cashfree_app_id',
      'cashfree_secret_key',
      'cashfree_client_secret',
      'cashfree_env',
      'cashfree_environment',
      'support_whatsapp',
      'support_phone',
      'support_email',
      'default_trial_days',
      'global_order_retention_days',
      'platform_logo_url',
      'supplier_gst_registered',
      'supplier_gstin',
      'supplier_legal_name',
      'supplier_address',
      'supplier_state',
      'supplier_state_code',
      'supplier_sac_code',
      'supplier_gst_rate',
      'supplier_gst_effective_date'
    ]);

    let updatedPaymentKeys = false;
    let shouldPurgeLogoAssets = false;
    const validatedUpdates = [];

    // 2. Validate & transform ALL inputs BEFORE touching system_settings or R2
    for (const [k, v] of Object.entries(payload)) {
      if (ignoredKeys.has(k) || !ALLOWED_SYSTEM_SETTINGS_KEYS.has(k)) continue;
      if (v === undefined || v === null || typeof v === 'object') continue;

      let strVal = String(v).trim().replace(/^['"]+|['"]+$/g, '');

      if (isSensitiveSettingKey(k)) {
        if (strVal === '••••••••' || strVal.includes('••••') || strVal === '') {
          continue;
        }
        updatedPaymentKeys = true;
      }

      if (k === 'cashfree_env' || k === 'cashfree_environment') {
        strVal = strVal.toLowerCase();
        if (strVal !== 'sandbox' && strVal !== 'production') {
          return res.status(400).json({ error: 'INVALID_ENV', message: 'Cashfree environment must be sandbox or production.' });
        }
      }

      if (k === 'default_trial_days') {
        const parsedDays = Number(strVal);
        if (!strVal || !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
          return res.status(400).json({ error: 'INVALID_TRIAL_DAYS', message: 'Default free trial duration must be an integer between 1 and 365 days.' });
        }
        strVal = String(parsedDays);
      }

      if (k === 'global_order_retention_days') {
        const parsedRet = Number(strVal);
        if (!strVal || !Number.isInteger(parsedRet) || parsedRet < 1 || parsedRet > 3650) {
          return res.status(400).json({ error: 'INVALID_RETENTION_DAYS', message: 'Global order retention must be an integer between 1 and 3650 days.' });
        }
        strVal = String(parsedRet);
      }

      if (k === 'support_whatsapp') {
        const digits = strVal.replace(/[^0-9]/g, '');
        if (digits.length === 10 && /^[6-9]/.test(digits)) {
          strVal = `91${digits}`;
        } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
          strVal = digits;
        } else {
          return res.status(400).json({
            error: 'INVALID_PHONE',
            message: 'Enter a valid 10-digit Indian mobile number.'
          });
        }
      }

      if (k === 'supplier_gst_registered') {
        strVal = (strVal.toLowerCase() === 'true' || strVal === '1') ? 'true' : 'false';
      }

      if (k === 'supplier_gstin') {
        strVal = strVal.toUpperCase();
        if (strVal && !/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/.test(strVal)) {
          return res.status(400).json({ error: 'INVALID_GSTIN', message: 'Supplier GSTIN must be a valid 15-character GSTIN.' });
        }
      }

      if (k === 'supplier_gst_rate') {
        const r = Number(strVal);
        if (!Number.isFinite(r) || r < 0 || r > 28) {
          return res.status(400).json({ error: 'INVALID_GST_RATE', message: 'GST rate must be between 0 and 28%.' });
        }
        strVal = String(r);
      }

      if (k === 'supplier_gst_effective_date' && strVal) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(strVal)) {
          return res.status(400).json({ error: 'INVALID_EFFECTIVE_DATE', message: 'GST effective date must be YYYY-MM-DD.' });
        }
      }

      if (k === 'platform_logo_url') {
        if (strVal !== '') {
          const isExternalHttp = strVal.startsWith('http://') || strVal.startsWith('https://');
          const isSafeRelative = strVal.startsWith('/');
          if (!isExternalHttp && !isSafeRelative) {
            return res.status(400).json({ error: 'INVALID_LOGO_URL', message: 'Platform logo URL must be a valid HTTP(S) or relative image path.' });
          }
          if (isExternalHttp) {
            try {
              strVal = await mirrorExternalLogoToR2(strVal);
            } catch (logoErr) {
              return res.status(400).json({
                error: 'INVALID_LOGO_URL',
                message: logoErr.message || 'Blocked unsafe external logo URL.'
              });
            }
          } else {
            const [cleanPath, rawQuery = ''] = strVal.split('?');
            const verMatch = rawQuery.match(/(?:^|&)((?:v|t)=\d+)/);
            if (cleanPath.startsWith('/api/r2-proxy/superadmin/branding/')) {
              strVal = `${cleanPath}?${verMatch ? verMatch[1] : `v=${Date.now()}`}`;
            } else {
              strVal = cleanPath;
            }
          }
          purgeLocalR2DiskCache('logo.webp');
          purgeLocalR2DiskCache('superadmin/branding/logo.webp');
          purgeLocalR2DiskCache('superadmin/branding/logo.svg');
          purgeLocalR2DiskCache(strVal);
        } else {
          purgeLocalR2DiskCache('logo.webp');
          purgeLocalR2DiskCache('superadmin/branding/logo.webp');
          purgeLocalR2DiskCache('superadmin/branding/logo.svg');
          shouldPurgeLogoAssets = true;
        }
      }

      validatedUpdates.push([k, strVal]);
    }

    // 3. Persist validated updates atomically inside a transaction
    if (validatedUpdates.length > 0) {
      await withTransaction(async (txQuery) => {
        for (const [k, strVal] of validatedUpdates) {
          await txQuery(
            'INSERT INTO system_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
            [k, strVal]
          );
        }
      });
    }

    if (shouldPurgeLogoAssets) {
      try {
        if (isR2Active()) {
          await deleteImageFromR2('superadmin/branding/logo.webp');
          await deleteImageFromR2('superadmin/branding/logo.svg');
        }
      } catch (r2DelErr) {
        console.warn('Notice deleting superadmin logo from R2:', r2DelErr.message);
      }
      try {
        await query("DELETE FROM stored_images WHERE image_key LIKE 'superadmin/%' OR filename LIKE 'logo-external-%'");
      } catch (dbDelErr) {
        console.warn('Notice purging superadmin logo from stored_images DB:', dbDelErr.message);
      }
    }

    invalidateSettingsCache();

    if (productionSwitchAuditNeeded) {
      await logAudit(null, 'superadmin', 'CASHFREE_ENVIRONMENT_CHANGED', 'Switched Cashfree gateway environment from sandbox to production');
    }

    if (updatedPaymentKeys) {
      await logAudit(null, 'superadmin', 'UPDATE_PAYMENT_API_KEYS', 'Updated Payment Gateway API Credentials');
    } else {
      await logAudit(null, 'superadmin', 'Update System Settings', 'Updated System Settings');
    }

    res.json({ success: true, message: 'System Settings & API Keys updated successfully!' });
  } catch (err) {
    console.error('Update system settings error:', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// =========================================================================
// SUPER ADMIN SUPPORT TICKET MANAGEMENT ENDPOINTS
// =========================================================================

// GET /api/superadmin/support/operators - List eligible Super Admin operators for assignment
router.get('/support/operators', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const operators = await query("SELECT id, username, role FROM admins WHERE role = 'superadmin' ORDER BY username ASC");
    res.json({ operators: operators || [] });
  } catch (err) {
    console.error('Fetch support operators error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to fetch support operators.' });
  }
});

// GET /api/superadmin/support/tickets - View, search and filter all tenant tickets with KPIs
router.get('/support/tickets', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const statusFilter = String(req.query.status || '').trim().toLowerCase();
    const priorityFilter = String(req.query.priority || '').trim().toLowerCase();
    const categoryFilter = String(req.query.category || '').trim().toLowerCase();
    const businessTypeFilter = String(req.query.business_type || '').trim().toLowerCase();
    const rawRestaurantId = String(req.query.restaurant_id || '').trim();
    const restaurantIdFilter = /^\d+$/.test(rawRestaurantId) ? parseInt(rawRestaurantId, 10) : null;
    const search = String(req.query.search || '').trim().toLowerCase();

    let whereConditions = [];
    let params = [];

    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      params.push(statusFilter);
      whereConditions.push(`st.status = $${params.length}`);
    }

    if (priorityFilter && VALID_PRIORITIES.includes(priorityFilter)) {
      params.push(priorityFilter);
      whereConditions.push(`st.priority = $${params.length}`);
    }

    if (categoryFilter) {
      const cleanCat = normalizeCategory(categoryFilter);
      if (cleanCat) {
        params.push(cleanCat);
        whereConditions.push(`st.category = $${params.length}`);
      }
    }

    if (restaurantIdFilter) {
      params.push(restaurantIdFilter);
      whereConditions.push(`st.restaurant_id = $${params.length}`);
    }

    if (businessTypeFilter && businessTypeFilter !== 'all') {
      if (businessTypeFilter === 'hotel' || businessTypeFilter === 'hotel_resort') {
        whereConditions.push(`(LOWER(COALESCE(r.business_type, '')) IN ('hotel', 'hotel_resort') OR LOWER(COALESCE(r.service_model, '')) = 'hotel')`);
      } else if (businessTypeFilter === 'cinema' || businessTypeFilter === 'cinema_theatre') {
        whereConditions.push(`(LOWER(COALESCE(r.business_type, '')) IN ('cinema', 'cinema_theatre') OR LOWER(COALESCE(r.service_model, '')) IN ('cinema', 'seat_service'))`);
      } else if (businessTypeFilter === 'restaurant') {
        whereConditions.push(`(LOWER(COALESCE(r.business_type, 'restaurant')) NOT IN ('hotel', 'hotel_resort', 'cinema', 'cinema_theatre') AND LOWER(COALESCE(r.service_model, 'dine_in')) NOT IN ('hotel', 'cinema', 'seat_service'))`);
      } else {
        params.push(businessTypeFilter);
        whereConditions.push(`LOWER(COALESCE(r.business_type, '')) = $${params.length}`);
      }
    }

    if (search) {
      const cleanSearch = search.startsWith('#') ? search.slice(1).trim() : search;
      params.push(`%${cleanSearch}%`);
      const pIdx = params.length;
      whereConditions.push(`(
        LOWER(st.ticket_ref) LIKE $${pIdx} OR 
        LOWER(st.subject) LIKE $${pIdx} OR 
        CAST(st.id AS TEXT) LIKE $${pIdx} OR
        LOWER(r.name) LIKE $${pIdx} OR 
        LOWER(r.slug) LIKE $${pIdx} OR
        LOWER(COALESCE(r.owner_email, '')) LIKE $${pIdx} OR
        LOWER(COALESCE(r.phone, '')) LIKE $${pIdx}
      )`);
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    // Total Count
    const countSql = `
      SELECT COUNT(*) as total 
      FROM support_tickets st 
      JOIN restaurants r ON r.id = st.restaurant_id 
      ${whereClause}
    `;
    const countRes = await query(countSql, params);
    const countRows = countRes.rows || countRes;
    const total = parseInt(countRows[0]?.total || 0, 10);

    // Fetch Tickets
    const dataSql = `
      SELECT 
        st.id,
        st.restaurant_id,
        st.ticket_ref,
        st.subject,
        st.category,
        st.message,
        st.status,
        st.priority,
        st.assigned_to_admin_id,
        st.assigned_to_admin_id as assigned_to,
        st.assigned_to_name,
        st.assigned_to_name as assigned_operator_username,
        st.created_at,
        st.updated_at,
        st.resolved_at,
        st.closed_at,
        r.name as restaurant_name,
        r.slug as restaurant_slug,
        r.business_type,
        r.phone as restaurant_phone
      FROM support_tickets st
      JOIN restaurants r ON r.id = st.restaurant_id
      ${whereClause}
      ORDER BY st.updated_at DESC, st.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;
    const queryParams = [...params, limit, offset];
    const ticketRes = await query(dataSql, queryParams);
    const tickets = ticketRes.rows || ticketRes;

    // Rollup KPIs across all tickets
    const kpiSql = `
      SELECT 
        COUNT(*) as total_all,
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as total_open,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as total_in_progress,
        SUM(CASE WHEN status = 'waiting_on_tenant' THEN 1 ELSE 0 END) as total_waiting_tenant,
        SUM(CASE WHEN priority = 'urgent' AND status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) as total_urgent,
        SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) as total_resolved,
        SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) as total_closed
      FROM support_tickets
    `;
    const kpiRes = await query(kpiSql);
    const kpiRows = kpiRes.rows || kpiRes;
    const kpiRow = kpiRows[0] || {};
    const kpis = {
      total_all: parseInt(kpiRow.total_all || 0, 10),
      total_open: parseInt(kpiRow.total_open || 0, 10),
      total_in_progress: parseInt(kpiRow.total_in_progress || 0, 10),
      total_waiting_tenant: parseInt(kpiRow.total_waiting_tenant || 0, 10),
      total_urgent: parseInt(kpiRow.total_urgent || 0, 10),
      total_resolved: parseInt(kpiRow.total_resolved || 0, 10),
      total_closed: parseInt(kpiRow.total_closed || 0, 10),
      open: parseInt(kpiRow.total_open || 0, 10),
      in_progress: parseInt(kpiRow.total_in_progress || 0, 10),
      waiting_on_tenant: parseInt(kpiRow.total_waiting_tenant || 0, 10),
      urgent: parseInt(kpiRow.total_urgent || 0, 10),
      resolved: parseInt(kpiRow.total_resolved || 0, 10),
      total: parseInt(kpiRow.total_all || 0, 10)
    };

    const totalPages = Math.ceil(total / limit) || 1;

    res.json({
      tickets: tickets || [],
      pagination: {
        page,
        limit,
        total,
        totalPages
      },
      metrics: kpis,
      kpis
    });
  } catch (err) {
    console.error('Super Admin fetch tickets error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to fetch tickets.' });
  }
});

// GET /api/superadmin/support/tickets/:id - Get full ticket details with conversation thread
router.get('/support/tickets/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const rawId = String(req.params.id || '').trim();
    const ticketId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : NaN;
    if (!ticketId || isNaN(ticketId)) {
      return res.status(400).json({ error: 'INVALID_ID', message: 'Invalid ticket identifier.' });
    }

    const ticketRes = await query(`
      SELECT 
        st.*,
        st.assigned_to_admin_id as assigned_to,
        st.assigned_to_name as assigned_operator_username,
        r.name as restaurant_name,
        r.slug as restaurant_slug,
        r.business_type,
        r.phone as restaurant_phone,
        r.address as restaurant_address
      FROM support_tickets st
      JOIN restaurants r ON r.id = st.restaurant_id
      WHERE st.id = $1
    `, [ticketId]);
    const ticketRows = ticketRes.rows || ticketRes;

    if (!ticketRows || ticketRows.length === 0) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Support ticket not found.' });
    }
    const ticket = ticketRows[0];

    const msgRes = await query('SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY id ASC, created_at ASC', [ticket.id]);
    const messages = msgRes.rows || msgRes;

    res.json({
      ticket,
      messages: messages || []
    });
  } catch (err) {
    console.error('Super Admin fetch ticket details error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to fetch ticket details.' });
  }
});

// PATCH /api/superadmin/support/tickets/:id - Update status, priority, or operator assignment
router.patch('/support/tickets/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const rawId = String(req.params.id || '').trim();
    const ticketId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : NaN;
    if (!ticketId || isNaN(ticketId)) {
      return res.status(400).json({ error: 'INVALID_ID', message: 'Invalid ticket identifier.' });
    }

    const ticketRes = await query('SELECT * FROM support_tickets WHERE id = $1', [ticketId]);
    const ticketRows = ticketRes.rows || ticketRes;
    if (!ticketRows || ticketRows.length === 0) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Support ticket not found.' });
    }
    const currentTicket = ticketRows[0];

    const { status, priority } = req.body || {};
    const assignedIdInput = req.body?.assigned_to !== undefined ? req.body.assigned_to : req.body?.assigned_to_admin_id;

    let targetStatus = currentTicket.status;
    let targetPriority = currentTicket.priority;
    let targetAssignedId = currentTicket.assigned_to_admin_id;
    let targetAssignedName = currentTicket.assigned_to_name;
    let resolvedAt = currentTicket.resolved_at;
    let closedAt = currentTicket.closed_at;

    // 1. Status Validation & State Transition
    if (status !== undefined && status !== currentTicket.status) {
      const cleanStatus = String(status).toLowerCase().trim();
      const transition = validateStatusTransition(currentTicket.status, cleanStatus);
      if (!transition.isValid) {
        return res.status(400).json({ error: 'INVALID_STATUS_TRANSITION', message: transition.error });
      }
      targetStatus = cleanStatus;

      // Handle resolution timestamp
      if (targetStatus === 'resolved') {
        resolvedAt = new Date().toISOString();
      } else if (currentTicket.status === 'resolved' && targetStatus !== 'closed') {
        resolvedAt = null;
      }

      // Handle closure timestamp
      if (targetStatus === 'closed') {
        closedAt = new Date().toISOString();
      } else if (currentTicket.status === 'closed') {
        closedAt = null;
      }
    }

    // 2. Priority Validation
    if (priority !== undefined && priority !== currentTicket.priority) {
      const cleanPriority = String(priority).toLowerCase().trim();
      if (!VALID_PRIORITIES.includes(cleanPriority)) {
        return res.status(400).json({
          error: 'INVALID_PRIORITY',
          code: 'INVALID_PRIORITY',
          message: `Priority must be one of: ${VALID_PRIORITIES.join(', ')}.`
        });
      }
      targetPriority = cleanPriority;
    }

    // 3. Operator Assignment Validation
    if (assignedIdInput !== undefined) {
      if (!assignedIdInput || assignedIdInput === 0 || assignedIdInput === 'none' || assignedIdInput === '') {
        targetAssignedId = null;
        targetAssignedName = null;
      } else {
        const rawOpId = String(assignedIdInput).trim();
        const opId = /^\d+$/.test(rawOpId) ? parseInt(rawOpId, 10) : NaN;
        if (!opId || isNaN(opId)) {
          return res.status(400).json({
            error: 'INVALID_OPERATOR',
            code: 'INVALID_OPERATOR',
            message: 'Assigned operator must be an active Super Admin account.'
          });
        }
        const opRes = await query("SELECT id, username, role FROM admins WHERE id = $1 AND role = 'superadmin'", [opId]);
        const opCheck = opRes.rows || opRes;
        if (!opCheck || opCheck.length === 0) {
          return res.status(400).json({
            error: 'INVALID_OPERATOR',
            code: 'INVALID_OPERATOR',
            message: 'Assigned operator must be an active Super Admin account.'
          });
        }
        targetAssignedId = opCheck[0].id;
        targetAssignedName = opCheck[0].username;
      }
    }

    // Execute update
    await query(`
      UPDATE support_tickets
      SET 
        status = $1,
        priority = $2,
        assigned_to_admin_id = $3,
        assigned_to_name = $4,
        resolved_at = $5,
        closed_at = $6,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
    `, [targetStatus, targetPriority, targetAssignedId, targetAssignedName, resolvedAt, closedAt, ticketId]);

    const updatedRes = await query(`
      SELECT 
        st.*,
        st.assigned_to_name as assigned_operator_username,
        st.assigned_to_admin_id as assigned_to,
        r.name as restaurant_name,
        r.slug as restaurant_slug,
        r.business_type,
        r.phone as restaurant_phone
      FROM support_tickets st
      JOIN restaurants r ON r.id = st.restaurant_id
      WHERE st.id = $1
    `, [ticketId]);
    const updatedRows = updatedRes.rows || updatedRes;

    await logAudit(
      currentTicket.restaurant_id,
      'superadmin',
      'SUPPORT_TICKET_UPDATED',
      `Updated ticket ${currentTicket.ticket_ref}: status='${targetStatus}', priority='${targetPriority}', assigned_to='${targetAssignedName || 'unassigned'}'`
    );

    res.json({
      success: true,
      ticket: updatedRows[0]
    });
  } catch (err) {
    console.error('Super Admin update ticket error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to update ticket.' });
  }
});

// POST /api/superadmin/support/tickets/:id/reply - Post official Super Admin reply
router.post('/support/tickets/:id/reply', authenticateToken, requireSuperAdmin, supportTicketReplyRateLimiter, async (req, res) => {
  try {
    const rawId = String(req.params.id || '').trim();
    const ticketId = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : NaN;
    if (!ticketId || isNaN(ticketId)) {
      return res.status(400).json({ error: 'INVALID_ID', message: 'Invalid ticket identifier.' });
    }

    const ticketRes = await query('SELECT * FROM support_tickets WHERE id = $1', [ticketId]);
    const ticketRows = ticketRes.rows || ticketRes;
    if (!ticketRows || ticketRows.length === 0) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Support ticket not found.' });
    }
    const ticket = ticketRows[0];

    // Closed ticket check
    if (ticket.status === 'closed') {
      return res.status(400).json({
        error: 'TICKET_CLOSED',
        code: 'TICKET_CLOSED',
        message: 'This ticket is closed. Please reopen it before sending replies.'
      });
    }

    const validation = validateReplyInput(req.body?.message);
    if (!validation.isValid) {
      return res.status(400).json({ error: 'VALIDATION_FAILED', message: validation.error });
    }

    const replyText = validation.data;
    const senderName = req.user?.username || 'TouchQR Support';
    const senderId = req.user?.id || null;

    // Transition status to 'waiting_on_tenant' unless ticket was already 'in_progress' and caller explicitly kept it
    const targetStatus = req.body?.status === 'in_progress' ? 'in_progress' : 'waiting_on_tenant';

    const replyResult = await withTransaction(async (txQuery) => {
      // Lock ticket row first and verify non-closed state on each attempt
      const txTicketRes = await txQuery(
        'SELECT id, status FROM support_tickets WHERE id = $1 FOR UPDATE',
        [ticket.id]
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
        const closedErr = new Error('This ticket is closed. Please reopen it before sending replies.');
        closedErr.httpStatus = 400;
        closedErr.code = 'TICKET_CLOSED';
        throw closedErr;
      }

      const msgRes = await txQuery(`
        INSERT INTO support_ticket_messages (
          ticket_id, sender_type, sender_id, sender_name, message, created_at
        ) VALUES (
          $1, 'superadmin', $2, $3, $4, CURRENT_TIMESTAMP
        ) RETURNING id, ticket_id, sender_type, sender_id, sender_name, message, created_at
      `, [txTicket.id, senderId, senderName, replyText]);
      const msgRows = msgRes.rows || msgRes;

      await txQuery(`
        UPDATE support_tickets 
        SET status = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
      `, [targetStatus, txTicket.id]);

      return msgRows[0] || (await txQuery('SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY id DESC LIMIT 1', [txTicket.id]))[0];
    });

    await logAudit(
      ticket.restaurant_id,
      'superadmin',
      'SUPPORT_TICKET_REPLY',
      `Super Admin '${senderName}' replied on ticket ${ticket.ticket_ref}`
    );

    if (ticket.restaurant_id) {
      (async () => {
        try {
          const rRows = await query('SELECT name, owner_email FROM restaurants WHERE id = $1 LIMIT 1', [ticket.restaurant_id]);
          const rInfo = rRows?.[0];
          if (!rInfo?.owner_email) return;
          await sendSupportReplyEmail({
            to: rInfo.owner_email,
            businessName: rInfo.name,
            ticketRef: ticket.ticket_ref,
            ticketSubject: ticket.subject,
            replyText
          });
        } catch (eErr) {
          console.warn('[EMAIL] Support reply email warning:', eErr?.message || eErr);
        }
      })();
    }

    res.status(201).json({
      success: true,
      message: replyResult,
      ticket_status: targetStatus
    });
  } catch (err) {
    if (err && err.httpStatus) {
      return res.status(err.httpStatus).json({ error: err.code || 'REQUEST_FAILED', code: err.code || 'REQUEST_FAILED', message: err.message });
    }
    console.error('Super Admin post reply error:', err.message);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to post reply.' });
  }
});

// POST /api/superadmin/email/test - Verify Resend/DNS setup
router.post('/email/test', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const to = String(req.body?.to || '').trim();
    if (!to || !to.includes('@')) {
      return res.status(400).json({ error: 'INVALID_EMAIL', message: 'Valid recipient email is required.' });
    }
    if (!isEmailConfigured()) {
      return res.status(400).json({
        error: 'EMAIL_NOT_CONFIGURED',
        message: 'No email provider configured (set RESEND_API_KEY, BREVO_API_KEY, or MAILJET_API_KEY + MAILJET_SECRET_KEY).'
      });
    }
    const result = await sendTestEmail({ to });
    if (!result.sent) {
      return res.status(502).json({ error: 'EMAIL_SEND_FAILED', message: result.error || 'Failed to send test email.' });
    }
    return res.json({ success: true, id: result.id, provider: result.provider || null, message: `Test email sent to ${to} via ${result.provider || 'email provider'}` });
  } catch (err) {
    console.error('Super Admin test email error:', err.message);
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Failed to send test email.' });
  }
});

// ==================== SAAS PROMO COUPONS MANAGEMENT ====================
router.get('/coupons', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    await ensureSaasCouponsTable();
    const rows = await query('SELECT * FROM saas_coupons ORDER BY id DESC');
    return res.json(rows || []);
  } catch (err) {
    console.error('Fetch coupons error:', err.message);
    return res.status(500).json({ error: `Failed to fetch coupons: ${err.message}` });
  }
});

router.post('/coupons', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    await ensureSaasCouponsTable();
    const cleanCode = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const discountType = String(req.body?.discount_type || 'percent').toLowerCase() === 'flat' ? 'flat' : 'percent';
    const discountVal = Number(req.body?.discount_value);
    const maxUses = Math.max(0, parseInt(req.body?.max_uses || 0, 10) || 0);
    const expiresAtRaw = String(req.body?.expires_at || '').trim();
    let expiresAt = null;
    if (expiresAtRaw) {
      const parsedExp = new Date(expiresAtRaw);
      if (Number.isNaN(parsedExp.getTime())) {
        return res.status(400).json({ error: 'Invalid expiry date format.' });
      }
      expiresAt = parsedExp.toISOString();
    }

    if (!cleanCode || cleanCode.length < 3 || cleanCode.length > 32) {
      return res.status(400).json({ error: 'Coupon code must be 3–32 alphanumeric characters.' });
    }
    if (!Number.isFinite(discountVal) || discountVal <= 0 || (discountType === 'percent' && discountVal > 95)) {
      return res.status(400).json({ error: discountType === 'percent' ? 'Percent discount must be between 1 and 95.' : 'Flat discount must be greater than 0.' });
    }

    const existing = await query('SELECT id FROM saas_coupons WHERE UPPER(code) = $1', [cleanCode]);
    if (existing && existing.length > 0) {
      return res.status(409).json({ error: `Coupon '${cleanCode}' already exists.` });
    }

    const ins = await query(
      `INSERT INTO saas_coupons (code, discount_type, discount_value, max_uses, expires_at, is_active)
       VALUES ($1, $2, $3, $4, $5, 1) RETURNING id`,
      [cleanCode, discountType, discountVal, maxUses, expiresAt]
    );
    return res.status(201).json({ success: true, id: ins?.[0]?.id || ins?.lastInsertRowid, code: cleanCode });
  } catch (err) {
    console.error('Create coupon error:', err.message);
    return res.status(500).json({ error: `Failed to create coupon: ${err.message}` });
  }
});

router.patch('/coupons/:id/toggle', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    await ensureSaasCouponsTable();
    const id = parseInt(req.params.id, 10);
    if (!id || id <= 0) return res.status(400).json({ error: 'Invalid coupon id' });
    const rows = await query('SELECT id, is_active FROM saas_coupons WHERE id = $1', [id]);
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Coupon not found' });
    const nextActive = Number(rows[0].is_active) === 1 ? 0 : 1;
    await query('UPDATE saas_coupons SET is_active = $1 WHERE id = $2', [nextActive, id]);
    return res.json({ success: true, is_active: nextActive });
  } catch (err) {
    console.error('Toggle coupon error:', err.message);
    return res.status(500).json({ error: 'Failed to toggle coupon' });
  }
});

router.delete('/coupons/:id', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    await ensureSaasCouponsTable();
    const id = parseInt(req.params.id, 10);
    if (!id || id <= 0) return res.status(400).json({ error: 'Invalid coupon id' });
    await query('DELETE FROM saas_coupons WHERE id = $1', [id]);
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete coupon error:', err.message);
    return res.status(500).json({ error: 'Failed to delete coupon' });
  }
});

export default router;

