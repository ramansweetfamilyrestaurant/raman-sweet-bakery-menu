import { resolveBusinessProfile, getAvailableSpaceTypesForBusiness } from '../config/businessTaxonomy.js';
import { classifyPlanTier, resolvePlanAllowedThemes } from '../config/themes.js';

export const OVERRIDEABLE_FEATURE_KEYS = Object.freeze([
  'direct_ordering_enabled',
  'counter_ordering_enabled',
  'whatsapp_ordering_enabled',
  'kds_enabled',
  'bluetooth_kot_enabled',
  'dual_printer_enabled',
  'waiter_app_enabled',
  'gst_invoice_enabled',
  'analytics_export_enabled',
  'modifiers_enabled',
  'google_reviews_enabled',
  'ai_review_enabled',
  'watermark_removal_enabled',
  'staff_roles_enabled',
  'stories_enabled',
  'multi_language_enabled',
  'amenities_booking_enabled',
  'seat_runner_dispatch_enabled',
  'interval_rush_mode_enabled'
]);

const OVERRIDEABLE_KEY_SET = new Set(OVERRIDEABLE_FEATURE_KEYS);

export function parseFeatureOverrides(raw) {
  if (!raw) return {};
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(parsed)) {
    const normKey = k === 'whatsapp_enabled' ? 'whatsapp_ordering_enabled' : k;
    if (!OVERRIDEABLE_KEY_SET.has(normKey)) continue;
    if (v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true') {
      clean[normKey] = true;
    } else if (v === false || v === 0 || v === '0' || String(v).toLowerCase() === 'false') {
      clean[normKey] = false;
    }
  }
  return clean;
}

export function applyFeatureOverrides(baseObj = {}, rawOverrides = null, { numericFlags = false } = {}) {
  const overrides = parseFeatureOverrides(rawOverrides);
  const keys = Object.keys(overrides);
  if (keys.length === 0) return baseObj;
  const out = { ...baseObj };
  for (const k of keys) {
    const val = numericFlags ? (overrides[k] ? 1 : 0) : Boolean(overrides[k]);
    out[k] = val;
    if (k === 'whatsapp_ordering_enabled') {
      out.whatsapp_enabled = val;
    }
  }
  return out;
}

export function hasCustomPlanPrice(resto = {}) {
  const val = resto?.custom_plan_price;
  if (val === undefined || val === null || val === '') return false;
  const num = Number(val);
  return Number.isFinite(num) && num > 0;
}

export function resolveEffectiveMonthlyPrice(resto = {}, dbPlan = null, targetPlanKey = null) {
  const catalogPrice = Number(dbPlan?.price ?? resto?.plan_price ?? 999);
  const currentTier = String(resto?.plan_tier || '').toLowerCase().trim();
  const reqTier = String(targetPlanKey || currentTier).toLowerCase().trim();
  if (reqTier && currentTier && reqTier === currentTier && hasCustomPlanPrice(resto)) {
    return Number(resto.custom_plan_price);
  }
  return catalogPrice;
}

export function resolveEffectiveYearlyPrice(resto = {}, dbPlan = null, targetPlanKey = null) {
  const monthlyBase = resolveEffectiveMonthlyPrice(resto, dbPlan, targetPlanKey);
  const currentTier = String(resto?.plan_tier || '').toLowerCase().trim();
  const reqTier = String(targetPlanKey || currentTier).toLowerCase().trim();
  if (reqTier && currentTier && reqTier === currentTier && hasCustomPlanPrice(resto)) {
    return Math.round(monthlyBase * 1000) / 100;
  }
  const customYearly = Number(dbPlan?.yearly_price);
  if (dbPlan?.yearly_price !== undefined && dbPlan?.yearly_price !== null && dbPlan?.yearly_price !== '' && Number.isFinite(customYearly) && customYearly > 0) {
    return Math.round(customYearly * 100) / 100;
  }
  return Math.round(monthlyBase * 1000) / 100;
}

/**
 * Maps a tenant's raw plan_tier + industry vertical to the canonical saas_plans.key
 * (matching SuperAdmin SaaS Plans Matrix grouping for Hotels, Cinemas & VIP tenants).
 */
export function resolveEffectiveSaasPlanKey(resto = {}) {
  const rawTier = String(resto?.plan_tier || 'pro').toLowerCase().trim() || 'pro';
  const profile = resolveBusinessProfile(resto || {});
  const sModel = String(profile.service_model || '').toLowerCase();
  const isHotel = sModel === 'hotel';
  const isCinema = sModel === 'cinema';

  if (isHotel && !rawTier.startsWith('hotel_')) {
    if (rawTier === 'basic') return 'hotel_basic';
    if (rawTier === 'pro') return 'hotel_pro';
    if (rawTier === 'enterprise' || rawTier.includes('vip')) return 'hotel_enterprise';
  }
  if (isCinema && !rawTier.startsWith('cinema_')) {
    if (rawTier === 'basic') return 'cinema_basic';
    if (rawTier === 'pro') return 'cinema_pro';
    if (rawTier === 'enterprise' || rawTier.includes('vip')) return 'cinema_enterprise';
  }
  if (!isHotel && !isCinema && (rawTier === 'vip' || rawTier === 'vip_ultra' || rawTier === 'vip_ultra_plan')) {
    return 'enterprise';
  }
  return rawTier;
}

export async function fetchSaasPlanForResto(queryFn, resto = {}) {
  const rawKey = String(resto?.plan_tier || 'pro').toLowerCase().trim() || 'pro';
  const effKey = resolveEffectiveSaasPlanKey(resto);
  try {
    const rows = effKey !== rawKey
      ? await queryFn('SELECT * FROM saas_plans WHERE LOWER(key) IN ($1, $2)', [rawKey, effKey])
      : await queryFn('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [effKey]);
    if (!rows || rows.length === 0) return {};
    const preferEff = effKey.startsWith('hotel_') || effKey.startsWith('cinema_') || rawKey === 'vip' || rawKey === 'vip_ultra';
    const primaryKey = preferEff ? effKey : rawKey;
    const secondaryKey = preferEff ? rawKey : effKey;
    const basePlan = rows.find(p => String(p.key || '').toLowerCase() === primaryKey)
      || rows.find(p => String(p.key || '').toLowerCase() === secondaryKey)
      || rows[0]
      || {};
    return applyFeatureOverrides(basePlan, resto?.feature_overrides, { numericFlags: true });
  } catch {
    return {};
  }
}

/**
 * CANONICAL SUBSCRIPTION STATE MACHINE & RESOLUTION HELPER
 * TouchQR Billing System — Canonical Source of Truth
 */

export const SUBSCRIPTION_STATES = Object.freeze({
  PENDING: 'pending',
  INITIALIZED: 'initialized',
  BANK_APPROVAL_PENDING: 'bank_approval_pending',
  TRIALING: 'trialing',
  ACTIVE: 'active',
  PAYMENT_FAILED: 'payment_failed',
  CANCELLED: 'cancelled',
  PAUSED: 'paused',
  EXPIRED: 'expired',
  ADMIN_GRANTED: 'admin_granted',
  SUSPENDED: 'suspended'
});

/**
 * Parses timestamps from PostgreSQL Date objects, ISO strings, SQLite CURRENT_TIMESTAMP
 * ('YYYY-MM-DD HH:MM:SS'), or bare YYYY-MM-DD strings (treated as end-of-day UTC).
 */
export function parseFlexibleDate(rawVal) {
  if (!rawVal) return null;
  if (rawVal instanceof Date) {
    return isNaN(rawVal.getTime()) ? null : rawVal;
  }
  const str = String(rawVal).trim();
  if (!str || str.toLowerCase() === 'lifetime') return null;

  let normalized = str;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    normalized = `${str}T23:59:59Z`;
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(str)) {
    normalized = `${str.replace(' ', 'T')}Z`;
  }
  const parsed = new Date(normalized);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Authoritatively determines if a restaurant tenant has complimentary VIP / Admin-granted access.
 * Derives strictly from trusted database records (restaurants table, subscriptions table).
 * Handles both canonical and legacy historical records safely.
 *
 * @param {Object} resto - Restaurant record from DB
 * @param {Object|null} [sub] - Optional subscription record from DB
 * @returns {boolean}
 */
export function isAuthoritativeComplimentaryTenant(resto, sub = null, now = new Date()) {
  if (!resto) return false;

  const subType = String(resto.subscription_type || '').toUpperCase().trim();
  const mandate = String(resto.mandate_status || '').toLowerCase().trim();
  const planTier = String(resto.plan_tier || '').toLowerCase().trim();
  const subRecType = sub ? String(sub.subscription_type || '').toUpperCase().trim() : '';
  const subGateway = sub ? String(sub.gateway || '').toLowerCase().trim() : '';

  let hasComplimentaryMarker = false;
  // Canonical admin-granted markers in restaurants table
  if (subType === 'ADMIN_GRANTED' || subType === 'COMPLIMENTARY' || subType === 'VIP') {
    hasComplimentaryMarker = true;
  } else if (mandate === 'admin_granted' || mandate === 'complimentary') {
    hasComplimentaryMarker = true;
  } else if (
    (subRecType === 'ADMIN_GRANTED' || subGateway === 'admin_granted') &&
    sub &&
    sub.status !== 'cancelled' &&
    sub.status !== 'expired'
  ) {
    hasComplimentaryMarker = true;
  } else if ((planTier === 'vip' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan') && Number(resto.plan_price || 0) === 0 && mandate !== 'active') {
    hasComplimentaryMarker = true;
  }

  if (!hasComplimentaryMarker) {
    return false;
  }

  // Check if this complimentary grant has a finite expiry that has passed!
  // If sub is specifically an admin_granted subscription, check both resto and sub.
  // If sub is a preserved underlying paid/trial subscription, only resto.plan_expires_at defines the VIP expiry.
  const isVipSub = sub && (sub.subscription_type === 'ADMIN_GRANTED' || sub.gateway === 'admin_granted');
  const rawExpiry = (resto.plan_expires_at !== undefined && resto.plan_expires_at !== null && String(resto.plan_expires_at).trim() !== '')
    ? resto.plan_expires_at
    : (isVipSub ? (sub.current_period_end || null) : null);

  if (rawExpiry && String(rawExpiry).toLowerCase() !== 'lifetime') {
    const expDate = parseFlexibleDate(rawExpiry);
    if (expDate) {
      const refTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
      if (expDate.getTime() < refTime) {
        // Finite VIP grant has expired! Must no longer be treated as active complimentary access.
        return false;
      }
    }
  }

  return true;
}

/**
 * Resolves the canonical subscription state and access decision for a tenant.
 *
 * @param {Object} params
 * @param {Object} params.resto - Restaurant record from DB
 * @param {Object|null} params.sub - Latest subscription record from DB
 * @param {Date} [params.now=new Date()] - Reference date for evaluation
 * @returns {{
 *   status: string,
 *   active: boolean,
 *   isComplimentary: boolean,
 *   inGracePeriod: boolean,
 *   accessUntil: string|null,
 *   badge: { label: string, color: string, icon: string }
 * }}
 */
export function resolveCanonicalSubscriptionState({ resto, sub, now = new Date() }) {
  if (!resto) {
    return {
      status: SUBSCRIPTION_STATES.EXPIRED,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: null,
      badge: { label: 'Expired', color: '#EF4444', icon: '🔴' }
    };
  }

  // Explicit Super Admin Suspension check:
  // An explicitly suspended tenant (restaurants.active false/0) must NEVER be shown as active
  // merely because the payment gateway subscription still says active or tenant has VIP access.
  const isSuspended = resto.active === false || resto.active === 0 || resto.active === '0' || resto.active === 'false';
  if (isSuspended) {
    const isComplimentary = isAuthoritativeComplimentaryTenant(resto, sub, now);
    return {
      status: SUBSCRIPTION_STATES.SUSPENDED,
      active: false,
      isComplimentary,
      inGracePeriod: false,
      accessUntil: resto.plan_expires_at || (sub?.current_period_end || null),
      badge: { label: 'Account Suspended', color: '#EF4444', icon: '⚫' }
    };
  }

  // 1. Super Admin Complimentary Access (Active Lifetime or Active Finite Grant)
  if (isAuthoritativeComplimentaryTenant(resto, sub, now)) {
    const isVipSub = sub && (sub.subscription_type === 'ADMIN_GRANTED' || sub.gateway === 'admin_granted');
    const vipExpiry = (resto.plan_expires_at !== undefined && resto.plan_expires_at !== null && String(resto.plan_expires_at).trim() !== '')
      ? resto.plan_expires_at
      : (isVipSub ? (sub.current_period_end || null) : null);
    const parsedYear = vipExpiry && !isNaN(new Date(vipExpiry).getFullYear()) ? new Date(vipExpiry).getFullYear() : null;
    const isLifetime = !vipExpiry || String(vipExpiry).toLowerCase() === 'lifetime' || (parsedYear !== null && parsedYear > 2030);

    return {
      status: SUBSCRIPTION_STATES.ACTIVE,
      active: true,
      isComplimentary: true,
      inGracePeriod: false,
      accessUntil: isLifetime ? 'Lifetime' : vipExpiry,
      badge: { label: isLifetime ? 'Complimentary Lifetime Access' : 'Complimentary Access Active', color: '#3B82F6', icon: '🎁' }
    };
  }

  // 2. Check Trial End Date
  let isTrialing = false;
  let trialEnd = null;
  if (resto.trial_ends_at) {
    const trialExp = parseFlexibleDate(resto.trial_ends_at);
    if (trialExp) {
      trialEnd = trialExp;
      if (trialExp >= now) {
        isTrialing = true;
      }
    }
  }

  // 3. Check Plan Expiration Date
  let isPlanActive = false;
  let planEnd = null;
  if (resto.plan_expires_at) {
    const planExp = parseFlexibleDate(resto.plan_expires_at);
    if (planExp) {
      planEnd = planExp;
      if (planExp >= now) {
        isPlanActive = true;
      }
    }
  }

  // 4. Legitimate Trial Active (Trial access policy is independent from mandate status)
  // Legitimate trial access is preserved even if mandate is pending, bank_approval_pending, failed, or cancelled
  if (isTrialing) {
    if (sub && sub.cancel_requested_at) {
      return {
        status: SUBSCRIPTION_STATES.TRIALING,
        active: true,
        isComplimentary: false,
        inGracePeriod: false,
        accessUntil: resto.trial_ends_at,
        badge: { label: 'Free Trial Active (Auto-Renew Off)', color: '#86EFAC', icon: '🎁' }
      };
    }
    return {
      status: SUBSCRIPTION_STATES.TRIALING,
      active: true,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: resto.trial_ends_at,
      badge: { label: 'Free Trial Active', color: '#86EFAC', icon: '🎁' }
    };
  }

  // 5. Explicitly handle Paused subscriptions (fail closed: paused mandates never grant active entitlement)
  if (sub && sub.status === 'paused') {
    return {
      status: SUBSCRIPTION_STATES.PAUSED,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: sub.current_period_end || resto.plan_expires_at || null,
      badge: { label: 'Subscription Paused', color: '#EAB308', icon: '⏸️' }
    };
  }

  // 5b. Check Active Paid Subscription in subscriptions table
  if (sub && sub.status === 'active') {
    const periodEnd = parseFlexibleDate(sub.current_period_end);
    if (sub.cancel_requested_at && periodEnd) {
      if (periodEnd >= now) {
        return {
          status: SUBSCRIPTION_STATES.CANCELLED,
          active: true,
          isComplimentary: false,
          inGracePeriod: false,
          accessUntil: sub.current_period_end,
          badge: { label: 'Auto-Renew Off (Active until period end)', color: '#F97316', icon: '🟠' }
        };
      }
    } else if (resto.mandate_status === 'active' || resto.mandate_status === 'one_time') {
      const hasValidPeriod = periodEnd ? (periodEnd >= now || isPlanActive) : (!resto.plan_expires_at || isPlanActive);
      if (hasValidPeriod) {
        return {
          status: SUBSCRIPTION_STATES.ACTIVE,
          active: true,
          isComplimentary: false,
          inGracePeriod: false,
          accessUntil: sub.current_period_end || resto.plan_expires_at,
          badge: { label: 'Subscription Active', color: '#22C55E', icon: '🟢' }
        };
      }
    }
  }

  // 6. Payment Failed or Explicit Grace Period with Active Grace Window
  if (sub && (sub.status === 'payment_failed' || sub.status === 'grace_period')) {
    const graceExp = parseFlexibleDate(resto.grace_period_expires_at || sub.grace_period_expires_at);
    const hasGraceWindow = Boolean((graceExp && graceExp >= now) || isPlanActive || (sub.status === 'grace_period' && !graceExp));
    if (hasGraceWindow) {
      return {
        status: SUBSCRIPTION_STATES.PAYMENT_FAILED,
        active: true,
        isComplimentary: false,
        inGracePeriod: true,
        accessUntil: resto.grace_period_expires_at || sub.grace_period_expires_at || resto.plan_expires_at || (sub.current_period_end || null),
        badge: { label: 'Payment Failed (Grace Period Active)', color: '#EAB308', icon: '🟡' }
      };
    }
  }

  // 7. Cancelled Subscription with remaining paid period
  if (sub && sub.cancel_requested_at && sub.current_period_end) {
    const periodEnd = parseFlexibleDate(sub.current_period_end);
    if (periodEnd && periodEnd >= now) {
      return {
        status: SUBSCRIPTION_STATES.CANCELLED,
        active: true,
        isComplimentary: false,
        inGracePeriod: false,
        accessUntil: sub.current_period_end,
        badge: { label: 'Auto-Renew Off (Active until period end)', color: '#F97316', icon: '🟠' }
      };
    }
  }

  // 8. General Plan Active — ONLY if confirmed mandate_status === 'active' or paid 'one_time' annual order
  // Failed, rejected, cancelled, missing, unknown, or pending mandates NEVER grant active paid status!
  if (isPlanActive && (resto.mandate_status === 'active' || resto.mandate_status === 'one_time')) {
    return {
      status: SUBSCRIPTION_STATES.ACTIVE,
      active: true,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: resto.plan_expires_at,
      badge: { label: 'Subscription Active', color: '#22C55E', icon: '🟢' }
    };
  }

  // 9. Bank Approval Pending (Trial expired or not trialing)
  if (resto.mandate_status === 'bank_approval_pending') {
    return {
      status: SUBSCRIPTION_STATES.BANK_APPROVAL_PENDING,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: resto.trial_ends_at || null,
      badge: { label: 'Bank Approval Pending', color: '#EAB308', icon: '⏳' }
    };
  }

  // 10. Mandate Pending / Initialized on new onboarding
  if (resto.mandate_status === 'pending' || resto.mandate_status === 'initialized') {
    return {
      status: SUBSCRIPTION_STATES.PENDING,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: null,
      badge: { label: 'Authorization Pending', color: '#EAB308', icon: '🟡' }
    };
  }

  // 11. Mandate Failed or Rejected
  if (resto.mandate_status === 'failed' || resto.mandate_status === 'rejected') {
    return {
      status: SUBSCRIPTION_STATES.PAYMENT_FAILED,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: resto.plan_expires_at || resto.trial_ends_at || null,
      badge: { label: 'Payment Authorization Failed', color: '#EF4444', icon: '❌' }
    };
  }

  // 12. Mandate Cancelled
  if (resto.mandate_status === 'cancelled') {
    return {
      status: SUBSCRIPTION_STATES.CANCELLED,
      active: false,
      isComplimentary: false,
      inGracePeriod: false,
      accessUntil: resto.plan_expires_at || resto.trial_ends_at || null,
      badge: { label: 'Subscription Cancelled', color: '#F97316', icon: '🟠' }
    };
  }

  // 13. Expired / Missing / Unknown Fallback (Never grants unauthorized paid entitlement)
  return {
    status: SUBSCRIPTION_STATES.EXPIRED,
    active: false,
    isComplimentary: false,
    inGracePeriod: false,
    accessUntil: resto.plan_expires_at || resto.trial_ends_at || null,
    badge: { label: 'Subscription Expired', color: '#EF4444', icon: '🔴' }
  };
}

/**
 * Resolves authoritative SaaS entitlements and quotas for a tenant.
 * Guarantees that complimentary VIP tenants receive Enterprise VIP capabilities and unlimited quotas (9999).
 *
 * @param {Object} params
 * @param {Object} params.resto - Restaurant record
 * @param {Object|null} [params.sub] - Optional subscription record
 * @param {Object|null} [params.saasPlan] - Optional SaaS plan record
 * @returns {{
 *   isComplimentary: boolean,
 *   quotas: {
 *     max_dishes: number,
 *     max_categories: number,
 *     max_combos: number,
 *     max_tables: number,
 *     max_staff_accounts: number,
 *     order_retention_days: number
 *   },
 *   capabilities: {
 *     direct_ordering_enabled: boolean,
 *     whatsapp_ordering_enabled: boolean,
 *     kds_enabled: boolean,
 *     bluetooth_kot_enabled: boolean,
 *     dual_printer_enabled: boolean,
 *     gst_invoice_enabled: boolean,
 *     analytics_export_enabled: boolean,
 *     modifiers_enabled: boolean,
 *     google_reviews_enabled: boolean,
 *     ai_review_enabled: boolean,
 *     watermark_removal_enabled: boolean,
 *     custom_domain_enabled: boolean,
 *     staff_roles_enabled: boolean,
 *     allowed_themes: string
 *   }
 * }}
 */
export function resolveAuthoritativeEntitlements({ resto, sub = null, saasPlan = null, now = new Date() }) {
  const isComplimentary = isAuthoritativeComplimentaryTenant(resto, sub, now);
  const tierKey = (resto?.plan_tier || 'pro').toLowerCase().trim();
  const plan = saasPlan || {};

  const profile = resolveBusinessProfile(resto || {});
  const businessType = profile.business_type || 'restaurant';
  const serviceModel = profile.service_model || 'dine_in';
  const isHotel = serviceModel === 'hotel' || businessType === 'hotel_resort';
  const isCinema = serviceModel === 'cinema' || businessType === 'cinema_theatre';
  const isBakeryOrSweet = businessType === 'bakery_confectionery' || businessType === 'sweet_shop';
  const isCatering = businessType === 'catering';

  const isValTrue = (val, def = true) => (val !== undefined && val !== null ? (val === 1 || val === true || val === '1' || val === 'true') : def);
  const { isUnlimitedPlan, isBasicPlan } = classifyPlanTier(tierKey);

  // Option B: Quotas strictly respect the granted plan tier and preserve explicit limits
  const maxDishes = isUnlimitedPlan ? 9999 : ((resto?.max_dishes !== undefined && resto?.max_dishes !== null) ? Number(resto.max_dishes) : ((plan.max_dishes !== undefined && plan.max_dishes !== null) ? Number(plan.max_dishes) : ((plan.dish_limit !== undefined && plan.dish_limit !== null) ? Number(plan.dish_limit) : (isBasicPlan ? 50 : 500))));
  const maxCategories = isUnlimitedPlan ? 9999 : ((resto?.max_categories !== undefined && resto?.max_categories !== null) ? Number(resto.max_categories) : ((plan.max_categories !== undefined && plan.max_categories !== null) ? Number(plan.max_categories) : ((plan.category_limit !== undefined && plan.category_limit !== null) ? Number(plan.category_limit) : (isBasicPlan ? 10 : 50))));
  const maxCombos = isUnlimitedPlan ? 9999 : ((resto?.max_combos !== undefined && resto?.max_combos !== null) ? Number(resto.max_combos) : ((plan.max_combos !== undefined && plan.max_combos !== null) ? Number(plan.max_combos) : (isBasicPlan ? ((isHotel || isCinema) ? 5 : 3) : ((isHotel || isCinema) ? 20 : 10))));
  const maxTables = isUnlimitedPlan ? 9999 : ((resto?.max_tables !== undefined && resto?.max_tables !== null) ? Number(resto.max_tables) : ((plan.max_tables !== undefined && plan.max_tables !== null) ? Number(plan.max_tables) : ((plan.table_limit !== undefined && plan.table_limit !== null) ? Number(plan.table_limit) : (isBasicPlan ? 20 : 100))));
  const maxRooms = isHotel ? (isUnlimitedPlan ? 9999 : ((resto?.max_rooms !== undefined && resto?.max_rooms !== null) ? Number(resto.max_rooms) : ((plan.max_rooms !== undefined && plan.max_rooms !== null) ? Number(plan.max_rooms) : ((plan.room_limit !== undefined && plan.room_limit !== null) ? Number(plan.room_limit) : (isBasicPlan ? 20 : 60))))) : null;
  const maxScreens = isCinema ? (isUnlimitedPlan ? 9999 : ((resto?.max_screens !== undefined && resto?.max_screens !== null) ? Number(resto.max_screens) : ((plan.max_screens !== undefined && plan.max_screens !== null) ? Number(plan.max_screens) : ((plan.screen_limit !== undefined && plan.screen_limit !== null) ? Number(plan.screen_limit) : (isBasicPlan ? 1 : 3))))) : null;
  const maxSeats = isCinema ? (isUnlimitedPlan ? 9999 : ((resto?.max_seats !== undefined && resto?.max_seats !== null) ? Number(resto.max_seats) : ((plan.max_seats !== undefined && plan.max_seats !== null) ? Number(plan.max_seats) : ((plan.seat_limit !== undefined && plan.seat_limit !== null) ? Number(plan.seat_limit) : (isBasicPlan ? 200 : 800))))) : null;
  const maxStaff = isUnlimitedPlan ? 9999 : ((resto?.max_staff_accounts !== undefined && resto?.max_staff_accounts !== null) ? Number(resto.max_staff_accounts) : ((plan.max_staff_accounts !== undefined && plan.max_staff_accounts !== null) ? Number(plan.max_staff_accounts) : (isBasicPlan ? 2 : 5)));
  const retentionDays = isUnlimitedPlan ? 365 : ((resto?.order_retention_days !== undefined && resto?.order_retention_days !== null) ? Number(resto.order_retention_days) : ((plan.order_retention_days !== undefined && plan.order_retention_days !== null) ? Number(plan.order_retention_days) : (isBasicPlan ? 30 : 90)));

  const quotas = {
    dishes: maxDishes,
    categories: maxCategories,
    combos: maxCombos,
    tables: maxTables,
    rooms: maxRooms,
    screens: maxScreens,
    seats: maxSeats,
    staff_accounts: maxStaff,
    max_dishes: maxDishes,
    max_categories: maxCategories,
    max_combos: maxCombos,
    max_tables: maxTables,
    max_rooms: maxRooms,
    max_screens: maxScreens,
    max_seats: maxSeats,
    max_staff_accounts: maxStaff,
    order_retention_days: retentionDays
  };

  // Industry applicability
  const isKdsApplicable = !isCinema && !isCatering && !isBakeryOrSweet;
  const isKotApplicable = !isCinema && !isCatering;

  // Option B: Capabilities strictly respect the granted plan tier
  const capabilities = {
    direct_ordering_enabled: isBasicPlan ? false : isValTrue(plan.direct_ordering_enabled, isUnlimitedPlan),
    counter_ordering_enabled: (() => {
      if (resto?.counter_ordering_enabled !== undefined && resto?.counter_ordering_enabled !== null) {
        if (resto.counter_ordering_enabled === 0 || resto.counter_ordering_enabled === false || resto.counter_ordering_enabled === '0' || resto.counter_ordering_enabled === 'false') {
          return false;
        }
        if (resto.counter_ordering_enabled === 1 || resto.counter_ordering_enabled === true || resto.counter_ordering_enabled === '1' || resto.counter_ordering_enabled === 'true') {
          return true;
        }
      }
      if (plan.counter_ordering_enabled !== undefined && plan.counter_ordering_enabled !== null) {
        return isValTrue(plan.counter_ordering_enabled, false);
      }
      return !isBasicPlan;
    })(),
    whatsapp_ordering_enabled: isValTrue(plan.whatsapp_ordering_enabled ?? plan.whatsapp_enabled, !isBasicPlan),
    kds_enabled: (isBasicPlan || !isKdsApplicable) ? false : isValTrue(plan.kds_enabled, isUnlimitedPlan),
    bluetooth_kot_enabled: (isBasicPlan || !isKotApplicable) ? false : isValTrue(plan.bluetooth_kot_enabled, isUnlimitedPlan),
    dual_printer_enabled: (isBasicPlan || !isKotApplicable) ? false : isValTrue(plan.dual_printer_enabled, isUnlimitedPlan),
    cinema_ordering_enabled: (isBasicPlan || !isCinema) ? false : isValTrue(plan.cinema_ordering_enabled ?? plan.direct_ordering_enabled, isUnlimitedPlan),
    room_ordering_enabled: (isBasicPlan || !isHotel) ? false : isValTrue(plan.room_ordering_enabled ?? plan.direct_ordering_enabled, isUnlimitedPlan),
    amenities_booking_enabled: isHotel ? isValTrue(plan.amenities_booking_enabled, true) : false,
    seat_runner_dispatch_enabled: (isBasicPlan || !isCinema) ? false : isValTrue(plan.seat_runner_dispatch_enabled, true),
    interval_rush_mode_enabled: (isBasicPlan || !isCinema) ? false : isValTrue(plan.interval_rush_mode_enabled, true),
    seat_assistance_enabled: (() => {
      if (resto?.seat_assistance_enabled === 0 || resto?.seat_assistance_enabled === false || resto?.seat_assistance_enabled === '0' || resto?.seat_assistance_enabled === 'false') {
        return false;
      }
      if (resto?.seat_assistance_enabled === 1 || resto?.seat_assistance_enabled === true || resto?.seat_assistance_enabled === '1' || resto?.seat_assistance_enabled === 'true') {
        return true;
      }
      if (plan.seat_assistance_enabled !== undefined && plan.seat_assistance_enabled !== null) {
        if (isCinema && plan.industry && String(plan.industry).toLowerCase() !== 'cinema') {
          return false;
        }
        return isValTrue(plan.seat_assistance_enabled, !isCinema);
      }
      return !isCinema;
    })(),
    gst_invoice_enabled: isValTrue(plan.gst_invoice_enabled, true),
    analytics_export_enabled: isValTrue(plan.analytics_export_enabled, true),
    modifiers_enabled: isValTrue(plan.modifiers_enabled, true),
    google_reviews_enabled: isValTrue(plan.google_reviews_enabled, !isBasicPlan),
    ai_review_enabled: isValTrue(plan.ai_review_enabled, true),
    watermark_removal_enabled: isValTrue(plan.watermark_removal_enabled, false),
    // Strictly per-business opt-in controlled by Super Admin on restaurants.custom_domain_enabled (never plan-level)
    custom_domain_enabled: isValTrue(resto?.custom_domain_enabled, false),
    staff_roles_enabled: isValTrue(plan.staff_roles_enabled, true),
    allowed_themes: resolvePlanAllowedThemes(plan, tierKey)
  };
  const parsedOverrides = parseFeatureOverrides(resto?.feature_overrides);
  for (const [ok, ov] of Object.entries(parsedOverrides)) {
    if (Object.prototype.hasOwnProperty.call(capabilities, ok)) {
      capabilities[ok] = Boolean(ov);
    }
    if (ok === 'whatsapp_ordering_enabled') {
      capabilities.whatsapp_enabled = Boolean(ov);
    }
    if (ok === 'direct_ordering_enabled') {
      if (isCinema) capabilities.cinema_ordering_enabled = Boolean(ov);
      if (isHotel) capabilities.room_ordering_enabled = Boolean(ov);
    }
  }

  const feature_matrix = {
    counter_ordering_enabled: {
      label: 'Counter Quick POS & Token Billing',
      enabled: capabilities.counter_ordering_enabled,
      applicable: true,
      status: capabilities.counter_ordering_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    direct_ordering_enabled: {
      label: isHotel ? 'In-Room QR Dining' : isCinema ? 'Cinema Seat QR Ordering' : 'Direct Table / Space Ordering',
      enabled: capabilities.direct_ordering_enabled,
      applicable: true,
      status: capabilities.direct_ordering_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    whatsapp_ordering_enabled: {
      label: 'WhatsApp Direct Ordering',
      enabled: capabilities.whatsapp_ordering_enabled,
      applicable: true,
      status: capabilities.whatsapp_ordering_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    kds_enabled: {
      label: 'Kitchen Display System (KDS)',
      enabled: capabilities.kds_enabled,
      applicable: isKdsApplicable,
      status: isKdsApplicable ? (capabilities.kds_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: isCinema ? 'Not applicable for cinema concessions' : isBakeryOrSweet ? 'Retail counter service (No live cookline)' : 'Not applicable for catering'
    },
    bluetooth_kot_enabled: {
      label: 'Bluetooth KOT & Thermal Printing',
      enabled: capabilities.bluetooth_kot_enabled,
      applicable: isKotApplicable,
      status: isKotApplicable ? (capabilities.bluetooth_kot_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: isCinema ? 'Not applicable for cinema multiplex' : 'Not applicable for catering'
    },
    dual_printer_enabled: {
      label: 'Dual Kitchen & Counter Routing',
      enabled: capabilities.dual_printer_enabled,
      applicable: isKotApplicable,
      status: isKotApplicable ? (capabilities.dual_printer_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: isCinema ? 'Not applicable for cinema multiplex' : 'Not applicable for catering'
    },
    cinema_ordering_enabled: {
      label: 'Multiplex Seat QR Ordering',
      enabled: capabilities.cinema_ordering_enabled,
      applicable: isCinema,
      status: isCinema ? (capabilities.cinema_ordering_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: 'Applicable to Cinema & Multiplex only'
    },
    room_ordering_enabled: {
      label: 'Hotel Guest In-Room Dining',
      enabled: capabilities.room_ordering_enabled,
      applicable: isHotel,
      status: isHotel ? (capabilities.room_ordering_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: 'Applicable to Hotel & Resort only'
    },
    amenities_booking_enabled: {
      label: 'Hotel Amenities & Housekeeping Requests',
      enabled: capabilities.amenities_booking_enabled,
      applicable: isHotel,
      status: isHotel ? (capabilities.amenities_booking_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: 'Applicable to Hotel & Resort only'
    },
    seat_runner_dispatch_enabled: {
      label: 'Cinema Seat Runner Dispatch Routing',
      enabled: capabilities.seat_runner_dispatch_enabled,
      applicable: isCinema,
      status: isCinema ? (capabilities.seat_runner_dispatch_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: 'Applicable to Cinema & Multiplex only'
    },
    interval_rush_mode_enabled: {
      label: 'Interval Express Rush Queue',
      enabled: capabilities.interval_rush_mode_enabled,
      applicable: isCinema,
      status: isCinema ? (capabilities.interval_rush_mode_enabled ? 'AVAILABLE' : 'LOCKED') : 'UNSUPPORTED',
      inapplicable_reason: 'Applicable to Cinema & Multiplex only'
    },
    seat_assistance_enabled: {
      label: isCinema ? 'Call Staff / Seat Usher Assistance' : 'Call Staff / Waiter Service Alerts',
      enabled: capabilities.seat_assistance_enabled,
      applicable: true,
      status: capabilities.seat_assistance_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    gst_invoice_enabled: {
      label: '5% GST Tax Invoicing',
      enabled: capabilities.gst_invoice_enabled,
      applicable: true,
      status: capabilities.gst_invoice_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    analytics_export_enabled: {
      label: 'Analytics CSV Export',
      enabled: capabilities.analytics_export_enabled,
      applicable: true,
      status: capabilities.analytics_export_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    modifiers_enabled: {
      label: 'Item Modifiers & Variations',
      enabled: capabilities.modifiers_enabled,
      applicable: true,
      status: capabilities.modifiers_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    google_reviews_enabled: {
      label: 'Google Reviews Redirect',
      enabled: capabilities.google_reviews_enabled,
      applicable: true,
      status: capabilities.google_reviews_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    ai_review_enabled: {
      label: 'AI Smart Review Assistant',
      enabled: capabilities.ai_review_enabled,
      applicable: true,
      status: capabilities.ai_review_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    watermark_removal_enabled: {
      label: 'White-Label Branding',
      enabled: capabilities.watermark_removal_enabled,
      applicable: true,
      status: capabilities.watermark_removal_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    custom_domain_enabled: {
      label: 'Custom Web Domain',
      enabled: capabilities.custom_domain_enabled,
      applicable: true,
      status: capabilities.custom_domain_enabled ? 'AVAILABLE' : 'LOCKED'
    },
    staff_roles_enabled: {
      label: 'Staff Account Roles',
      enabled: capabilities.staff_roles_enabled,
      applicable: true,
      status: capabilities.staff_roles_enabled ? 'AVAILABLE' : 'LOCKED'
    }
  };

  const effectivePlanTier = tierKey;
  const basePlanName = plan.name || (resto?.plan_name ? resto.plan_name : `${tierKey.toUpperCase()} Plan`);
  const effectivePlanName = isComplimentary
    ? (tierKey === 'enterprise' ? 'Enterprise VIP Access' : (basePlanName.includes('VIP') ? basePlanName : `${basePlanName} (VIP Access)`))
    : basePlanName;
  const rawPrice = hasCustomPlanPrice(resto)
    ? Number(resto.custom_plan_price)
    : ((resto?.plan_price !== undefined && resto?.plan_price !== null && resto?.plan_price !== '')
      ? Number(resto.plan_price)
      : (sub && sub.amount !== undefined && sub.amount !== null && sub.amount !== ''
        ? Number(sub.amount)
        : (plan.price !== undefined && plan.price !== null ? Number(plan.price) : 999)));
  const effectivePlanPrice = isComplimentary ? 0 : (isNaN(rawPrice) ? 999 : rawPrice);

  return {
    isComplimentary,
    is_vip: isComplimentary,
    plan_tier: effectivePlanTier,
    plan_name: effectivePlanName,
    plan_price: effectivePlanPrice,
    business_type: businessType,
    service_model: serviceModel,
    quotas,
    capabilities,
    feature_matrix
  };
}

/**
 * Calculates authoritative normalized monthly recurring revenue (MRR) for a tenant.
 *
 * Rules:
 * - Excludes complimentary VIP accounts (₹0 MRR).
 * - Excludes suspended, expired, trialing, pending or non-paying accounts.
 * - Preserves custom/negotiated pricing (e.g. ₹799, ₹299) rather than forcing catalog list prices.
 * - Normalizes yearly/annual subscriptions by dividing by 12.
 *
 * @param {Object} tenant - Tenant restaurant record with subscription metadata
 * @returns {number} Normalized MRR in INR
 */
export function calculateTenantMrr(tenant) {
  if (!tenant) return 0;

  // 1. Explicitly suspended tenants must never contribute to recurring MRR
  const isSuspended = tenant.active === false || tenant.active === 0 || tenant.active === '0' || tenant.active === 'false' || tenant.subscription_status === 'suspended';
  if (isSuspended) return 0;

  // 2. Complimentary VIP tenants have ₹0 recurring revenue
  const isVip = isAuthoritativeComplimentaryTenant(tenant, null);
  if (isVip) return 0;

  // 3. Exclude non-active / non-paying states (trials, expired, cancelled, failed, awaiting charge)
  // Only operational active paid accounts count towards recurring paid revenue
  const status = String(tenant.subscription_status || '').toLowerCase();
  if (status && status !== 'active') {
    return 0;
  }

  // 4. Resolve the authoritative actual recurring price (preserving custom/negotiated pricing like ₹799, ₹299)
  let rawAmount = 0;
  if (tenant.recurring_amount !== undefined && tenant.recurring_amount !== null && tenant.recurring_amount !== '') {
    rawAmount = Number(tenant.recurring_amount);
  } else if (tenant.effective_plan_price !== undefined && tenant.effective_plan_price !== null && tenant.effective_plan_price !== '') {
    rawAmount = Number(tenant.effective_plan_price);
  } else if (tenant.plan_price !== undefined && tenant.plan_price !== null && tenant.plan_price !== '') {
    rawAmount = Number(tenant.plan_price);
  }

  if (isNaN(rawAmount) || rawAmount <= 0) return 0;

  // 5. Normalize billing periods (e.g. annual subscriptions / 12)
  const cycle = String(tenant.billing_cycle || tenant.billing_frequency || '').toLowerCase();
  if (cycle.includes('year') || cycle.includes('annual')) {
    return Math.round((rawAmount / 12) * 100) / 100;
  }

  return rawAmount;
}

/**
 * Authoritatively formats tenant plan display labels across Directory, Cards, Subscriptions, and 360 views.
 *
 * Rules:
 * 1. For a tenant with authoritative complimentary VIP access, uses 'Enterprise VIP Access' as the primary plan label.
 * 2. Retains stored base tier only as secondary information (e.g. 'Base: BASIC' / 'Base: PRO') if different from enterprise.
 * 3. Never displays 'BASIC' or 'PRO' as the primary effective plan label for VIP accounts.
 * 4. Preserves ₹0 price and VIP badge.
 * 5. Ordinary paid and trial tenants display their catalog/custom plan name and price accurately.
 *
 * @param {Object} tenant
 * @returns {{ primaryLabel: string, secondaryLabel: string, badgeText: string|null, fullDisplay: string }}
 */
export function formatTenantPlanDisplay(tenant, now = new Date()) {
  if (!tenant) {
    return {
      primaryLabel: 'Pro Plan',
      secondaryLabel: '₹999/mo',
      badgeText: null,
      fullDisplay: 'Pro Plan (₹999/mo)'
    };
  }

  const isVip = isAuthoritativeComplimentaryTenant(tenant, null, now);

  if (isVip) {
    const rawBase = (tenant.effective_plan_tier || tenant.plan_tier || 'pro').trim().toLowerCase();
    if (rawBase === 'enterprise') {
      return {
        primaryLabel: 'Enterprise VIP Access',
        secondaryLabel: '₹0/mo',
        badgeText: '★ VIP',
        fullDisplay: 'Enterprise VIP Access (₹0/mo)'
      };
    }
    const baseName = tenant.plan_name || (rawBase === 'basic' ? 'Basic Plan' : rawBase === 'pro' ? 'Pro Plan' : `${rawBase.toUpperCase()} Plan`);
    const primaryLabel = baseName.includes('VIP') ? baseName : `${baseName} (VIP Access)`;
    const baseTier = rawBase.toUpperCase();

    return {
      primaryLabel,
      secondaryLabel: `₹0/mo (Base: ${baseTier})`,
      badgeText: '★ VIP',
      fullDisplay: `${primaryLabel} (₹0/mo • Base: ${baseTier})`
    };
  }

  const primaryLabel = tenant.plan_name || (tenant.plan_tier ? `${tenant.plan_tier.toUpperCase()} Plan` : 'Pro Plan');
  const price = (tenant.effective_plan_price !== undefined && tenant.effective_plan_price !== null)
    ? tenant.effective_plan_price
    : (tenant.plan_price !== undefined && tenant.plan_price !== null ? tenant.plan_price : 999);
  const secondaryLabel = `₹${price}/mo`;

  return {
    primaryLabel,
    secondaryLabel,
    badgeText: null,
    fullDisplay: `${primaryLabel} (${secondaryLabel})`
  };
}

/**
 * Authoritative Multi-Subscription Resolution Engine for TouchQR Tenants.
 *
 * Distinguishes between:
 * 1. Active Admin-Granted / Complimentary VIP subscriptions (gateway = 'admin_granted', status = 'active')
 * 2. Active Paid subscriptions (gateway = 'cashfree', status = 'active')
 * 3. Cancelled Paid subscriptions (status = 'cancelled' or cancel_requested_at)
 * 4. Abandoned / Pending checkout attempts (status = 'pending')
 * 5. Expired historical subscriptions (status = 'expired')
 *
 * Guarantees:
 * - A 'pending' checkout attempt must NEVER supersede an 'active' subscription.
 * - If tenant has active VIP, effectiveSub is the active VIP subscription.
 * - Underlying paid subscription is strictly a genuine paid subscription, NOT an uncompleted checkout attempt.
 * - Preserves multi-tenant and multi-industry architecture.
 *
 * @param {Array<Object>} tenantSubs - All subscription rows for the tenant
 * @param {Object|null} resto - Restaurant tenant row
 * @returns {{ effectiveSub: Object|null, paidSub: Object|null, vipSub: Object|null }}
 */
export function resolveTenantSubscriptions(tenantSubs = [], resto = null, now = new Date()) {
  if (!Array.isArray(tenantSubs) || tenantSubs.length === 0) {
    return { effectiveSub: null, paidSub: null, vipSub: null };
  }
  const refNow = now instanceof Date ? now : new Date(now);

  // Sort by id DESC (newest first)
  const sorted = [...tenantSubs].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));

  // 1. VIP / Admin-granted subscriptions
  const activeVipSub = sorted.find(s =>
    (s.subscription_type === 'ADMIN_GRANTED' || s.gateway === 'admin_granted') &&
    s.status === 'active'
  );
  const anyVipSub = sorted.find(s =>
    (s.subscription_type === 'ADMIN_GRANTED' || s.gateway === 'admin_granted')
  );
  const vipSub = activeVipSub || anyVipSub || null;

  // 2. Paid subscriptions (Must NOT be 'pending' checkout attempts or expired historical records)
  const activePaidSub = sorted.find(s =>
    (s.subscription_type === 'PAID' || s.gateway === 'cashfree') &&
    s.status === 'active'
  );
  const validCancelledPaidSub = sorted.find(s => {
    if (!((s.subscription_type === 'PAID' || s.gateway === 'cashfree') &&
      (s.status === 'cancelled' || s.cancel_requested_at) &&
      s.status !== 'pending')) {
      return false;
    }
    const endDt = parseFlexibleDate(s.current_period_end);
    return Boolean(endDt && endDt >= refNow);
  });
  const anyNonPendingPaidSub = sorted.find(s =>
    (s.subscription_type === 'PAID' || s.gateway === 'cashfree') &&
    s.status !== 'pending'
  );

  // paidSub is the genuine underlying paid subscription (active > valid unexpired cancelled)
  const paidSub = activePaidSub || validCancelledPaidSub || null;

  // 3. Determine the primary/effective subscription
  const isVipResto = resto && (
    resto.is_vip ||
    resto.is_complimentary ||
    resto.subscription_type === 'ADMIN_GRANTED' ||
    resto.mandate_status === 'admin_granted'
  );

  let effectiveSub = null;
  if (activeVipSub) {
    effectiveSub = activeVipSub;
  } else if (isVipResto && vipSub) {
    effectiveSub = vipSub;
  } else if (activePaidSub) {
    effectiveSub = activePaidSub;
  } else if (sorted.find(s => s.status === 'active')) {
    effectiveSub = sorted.find(s => s.status === 'active');
  } else if (sorted.find(s => s.status === 'trialing')) {
    effectiveSub = sorted.find(s => s.status === 'trialing');
  } else if (validCancelledPaidSub) {
    effectiveSub = validCancelledPaidSub;
  } else if (anyNonPendingPaidSub) {
    effectiveSub = anyNonPendingPaidSub;
  } else {
    // If only pending checkout attempts exist, fall back to newest
    effectiveSub = sorted[0];
  }

  return { effectiveSub, paidSub, vipSub };
}

