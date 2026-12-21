import { resolveBusinessProfile } from './businessTaxonomy.js';

/**
 * TouchQR Canonical Plan Capability & Feature State Resolver
 * 
 * Provides unified, data-driven capability resolution for the Tenant Admin Dashboard.
 * Resolves feature availability across plans and business types.
 */

export const FEATURE_STATES = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  AVAILABLE_EMPTY: 'AVAILABLE_EMPTY',
  LOCKED: 'LOCKED',
  UNSUPPORTED: 'UNSUPPORTED',
  LOADING: 'LOADING',
  ERROR: 'ERROR'
});

export const FEATURE_METADATA = Object.freeze({
  direct_ordering_enabled: {
    name: 'Direct Table / Space QR Ordering',
    benefit: 'Allow customers to scan physical table/space QR codes and place orders directly from their smartphones into your live dashboard.',
    icon: '🧾',
    minTier: 'Enterprise'
  },
  counter_ordering_enabled: {
    name: 'Counter Quick POS & Token Billing',
    benefit: 'Fast cashier counter ordering, instant takeaway token generation (TK-01), and thermal bill printing.',
    icon: '⚡',
    minTier: 'Pro'
  },
  whatsapp_ordering_enabled: {
    name: 'WhatsApp Direct Ordering',
    benefit: 'Customers can place food orders directly via structured WhatsApp chat messages.',
    icon: '💬',
    minTier: 'Pro'
  },
  kds_enabled: {
    name: 'Kitchen Display System (KDS)',
    benefit: 'Digital kitchen ticket display for chefs with PIN protection and live order prep tracking.',
    icon: '🍳',
    minTier: 'Pro'
  },
  bluetooth_kot_enabled: {
    name: 'Bluetooth Thermal KOT & Bill Printing',
    benefit: 'Print physical kitchen order tickets (KOT) and customer thermal receipts wirelessly via 58mm/80mm ESC/POS printers.',
    icon: '🖨️',
    minTier: 'Enterprise'
  },
  dual_printer_enabled: {
    name: 'Dual Printer Routing',
    benefit: 'Route kitchen tickets to kitchen thermal printer and final customer receipts to billing printer automatically.',
    icon: '🖨️',
    minTier: 'VIP'
  },
  waiter_app_enabled: {
    name: 'Waiter Web App (PIN-Locked)',
    benefit: 'Mobile web app for dining waiters to receive Ready order alerts, table service requests, and mark items served with 1 tap.',
    icon: '🧑‍🍳',
    minTier: 'Pro'
  },
  gst_invoice_enabled: {
    name: '5% GST Tax Billing',
    benefit: 'Enable 5% GST calculation and professional tax invoice generation on all customer orders.',
    icon: '🏛️',
    minTier: 'Basic'
  },
  analytics_export_enabled: {
    name: 'Analytics CSV Report Export',
    benefit: 'Download complete sales reports, order archives, and revenue telemetry in CSV spreadsheet format.',
    icon: '📊',
    minTier: 'Pro'
  },
  modifiers_enabled: {
    name: 'Dish Modifiers & Add-ons',
    benefit: 'Offer customizable dish toppings, crusts, portion sizes, and optional add-ons to increase average order value.',
    icon: '✨',
    minTier: 'Basic'
  },
  google_reviews_enabled: {
    name: 'Google Reviews Smart Redirect',
    benefit: 'Automatically direct satisfied diners to your Google Maps review page to boost search rankings.',
    icon: '⭐',
    minTier: 'Basic'
  },
  ai_review_enabled: {
    name: 'AI Smart Review Assistant',
    benefit: 'Generate AI-suggested review highlights and customer sentiment analytics automatically.',
    icon: '🤖',
    minTier: 'Basic'
  },
  watermark_removal_enabled: {
    name: 'White-Label Branding',
    benefit: 'Remove TouchQR footer branding and present a 100% white-labeled digital menu experience.',
    icon: '👑',
    minTier: 'Pro'
  },
  presence_verification_enabled: {
    name: 'GPS Geofence Presence Verification',
    benefit: 'Ensure diners are physically present on-premise before they can submit QR orders.',
    icon: '📍',
    minTier: 'Basic'
  },
  seat_assistance_enabled: {
    name: 'Seat Assistance (Call Staff / Usher)',
    benefit: 'Let seated guests ping ushers or service staff directly for water, cleanup, seat help, or bill requests.',
    icon: '🛎️',
    minTier: 'SuperAdmin'
  }
});

/**
 * Resolves full tenant plan capabilities from live restaurantInfo.
 */
export function resolveTenantCapabilities(restaurantInfo = {}, settingsForm = {}, subscriptionStatus = {}) {
  const actualResto = restaurantInfo?.restaurant || restaurantInfo || {};
  const actualSub = restaurantInfo?.subscription || subscriptionStatus || {};
  const actualSettings = settingsForm || {};

  const rawTier = actualResto?.plan_tier || actualSub?.plan_tier || actualSettings?.plan_tier || '';
  const planTier = (rawTier || 'pro').toLowerCase();
  // Merge public restaurant permissions with authenticated subscription-status permissions,
  // ensuring authoritative SaaS plan permissions (actualSub) always override public /api/info flags.
  const perms = {
    ...(actualResto?.permissions || {}),
    ...(actualSub?.matrixPermissions || {}),
    ...(actualSub?.permissions || {})
  };
  const rawPrice = actualResto?.plan_price !== undefined && actualResto?.plan_price !== null && actualResto?.plan_price !== ''
    ? actualResto.plan_price
    : (actualSub?.plan_price !== undefined && actualSub?.plan_price !== null && actualSub?.plan_price !== ''
        ? actualSub.plan_price
        : (actualSettings?.plan_price !== undefined && actualSettings?.plan_price !== null && actualSettings?.plan_price !== ''
            ? actualSettings.plan_price
            : null));

  const priceNum = rawPrice !== null ? Number(rawPrice) : null;
  const isZeroPrice = priceNum === 0 || priceNum === null || isNaN(priceNum);

  const hasLegacyVipAlias = (
    planTier === 'vip' || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan'
  ) && isZeroPrice;

  const explicitVipFlag = (actualResto?.is_vip !== undefined)
    ? Boolean(actualResto.is_vip)
    : (actualSub?.is_vip !== undefined)
      ? Boolean(actualSub.is_vip)
      : null;

  const rawExp = actualResto?.plan_expires_at || actualSub?.access_until || actualSub?.current_period_end;
  const isExpired = rawExp && String(rawExp).toLowerCase() !== 'lifetime' && new Date(rawExp) < new Date();

  const isComplimentary = (explicitVipFlag !== null)
    ? (explicitVipFlag && !isExpired)
    : !isExpired && Boolean(
        actualResto?.subscription_type === 'ADMIN_GRANTED' ||
        actualResto?.mandate_status === 'admin_granted' ||
        actualSub?.subscription_type === 'ADMIN_GRANTED' ||
        actualSub?.mandate_status === 'admin_granted' ||
        actualSettings?.subscription_type === 'ADMIN_GRANTED' ||
        actualResto?.is_complimentary === true ||
        actualResto?.is_complimentary === 1 ||
        actualResto?.is_complimentary === '1' ||
        actualSub?.is_complimentary === true ||
        actualSub?.is_complimentary === 1 ||
        actualSub?.is_complimentary === '1' ||
        hasLegacyVipAlias
      );

  const isBoolTrue = (val, fallback = false) => {
    if (val === undefined || val === null) return fallback;
    return val === 1 || val === true || val === '1' || String(val).trim().toLowerCase() === 'true';
  };

  const getNum = (val, fallback = 9999) => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    return isNaN(n) ? fallback : n;
  };

  const formatTierLabel = (tier) => {
    if (!tier) return 'Pro Plan';
    return `${tier.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} Plan`;
  };

  const isUnlimitedPlan = planTier.includes('enterprise') || planTier.includes('vip') || planTier === 'vip_ultra' || planTier === 'vip_ultra_plan';
  const isBasic = planTier === 'basic' || planTier.endsWith('_basic') || planTier.endsWith('basic');

  const defaultPlanName = isComplimentary
    ? (isUnlimitedPlan ? 'Enterprise VIP Access' : (rawTier ? `${formatTierLabel(rawTier)} (VIP Access)` : 'VIP Access'))
    : (rawTier ? formatTierLabel(rawTier) : 'Pro Plan');

  const planPrice = isComplimentary ? 0 : (rawPrice !== null ? getNum(rawPrice, 999) : 999);
  const rawSubStatus = actualSub?.status || actualResto?.subscription_status || 'active';
  const subStatus = isComplimentary ? 'active' : rawSubStatus;

  const bizProfile = resolveBusinessProfile({
    business_type: actualResto?.business_type,
    service_model: actualResto?.service_model
  });
  const isHotel = bizProfile.service_model === 'hotel' || planTier.startsWith('hotel_');
  const isCinema = bizProfile.service_model === 'cinema' || planTier.startsWith('cinema_');

  const rawOv = actualSub?.feature_overrides ?? actualResto?.feature_overrides ?? perms?.feature_overrides;
  let ovObj = {};
  if (rawOv && typeof rawOv === 'object' && !Array.isArray(rawOv)) {
    ovObj = rawOv;
  } else if (typeof rawOv === 'string' && rawOv.trim()) {
    try {
      const parsedOv = JSON.parse(rawOv);
      if (parsedOv && typeof parsedOv === 'object' && !Array.isArray(parsedOv)) ovObj = parsedOv;
    } catch {}
  }
  const hasOv = (k) => Object.prototype.hasOwnProperty.call(ovObj, k);
  const resolveOv = (k, defFn) => (hasOv(k) ? Boolean(ovObj[k]) : defFn());

  return {
    plan_tier: planTier,
    plan_name: actualResto?.plan_name || actualSub?.plan_name || defaultPlanName,
    plan_price: planPrice,
    subscription_status: subStatus,
    is_complimentary: isComplimentary,
    is_vip: isComplimentary || hasLegacyVipAlias,
    business_type: bizProfile.business_type,
    service_model: bizProfile.service_model,

    // Features (Option B: constrained to the granted plan tier, overridden by Super Admin feature_overrides)
    direct_ordering_enabled: resolveOv('direct_ordering_enabled', () => {
      if (actualResto?.direct_ordering_enabled !== undefined && actualResto?.direct_ordering_enabled !== null) {
        if (actualResto.direct_ordering_enabled === 0 || actualResto.direct_ordering_enabled === false || actualResto.direct_ordering_enabled === '0' || actualResto.direct_ordering_enabled === 'false') {
          return false;
        }
      }
      if (perms?.direct_ordering_enabled !== undefined && perms?.direct_ordering_enabled !== null) {
        return isBoolTrue(perms.direct_ordering_enabled, false);
      }
      if (actualSub?.direct_ordering_enabled !== undefined && actualSub?.direct_ordering_enabled !== null) {
        return isBoolTrue(actualSub.direct_ordering_enabled, false);
      }
      if (actualResto?.direct_ordering_enabled !== undefined && actualResto?.direct_ordering_enabled !== null) {
        return isBoolTrue(actualResto.direct_ordering_enabled, false);
      }
      return isBasic && !isComplimentary ? false : isBoolTrue(perms?.direct_ordering_enabled, isUnlimitedPlan);
    }),
    counter_ordering_enabled: resolveOv('counter_ordering_enabled', () => {
      // 1. Authoritative SaaS plan permission from Super Admin (via permissions or matrixPermissions)
      // Must take precedence over restaurants.counter_ordering_enabled (which also gates opt-in Counter QR standee).
      if (perms?.counter_ordering_enabled !== undefined && perms?.counter_ordering_enabled !== null) {
        return isBoolTrue(perms.counter_ordering_enabled, false);
      }
      if (actualSub?.counter_ordering_enabled !== undefined && actualSub?.counter_ordering_enabled !== null) {
        return isBoolTrue(actualSub.counter_ordering_enabled, false);
      }
      if (actualResto?.permissions?.counter_ordering_enabled !== undefined && actualResto?.permissions?.counter_ordering_enabled !== null) {
        return isBoolTrue(actualResto.permissions.counter_ordering_enabled, false);
      }

      // 2. If no SaaS plan permissions provided, check fallback restaurant-level flag
      if (actualResto?.counter_ordering_enabled !== undefined && actualResto?.counter_ordering_enabled !== null) {
        if (actualResto.counter_ordering_enabled === 0 || actualResto.counter_ordering_enabled === false || actualResto.counter_ordering_enabled === '0' || actualResto.counter_ordering_enabled === 'false') {
          return false;
        }
      }

      if (isBasic) {
        return false;
      }
      return true;
    }),
    whatsapp_ordering_enabled: resolveOv('whatsapp_ordering_enabled', () =>
      isBoolTrue(perms?.whatsapp_ordering_enabled ?? perms?.whatsapp_enabled ?? actualResto?.whatsapp_ordering_enabled, !isBasic)
    ),
    kds_enabled: resolveOv('kds_enabled', () =>
      isBasic ? false : isBoolTrue(perms?.kds_enabled ?? actualResto?.kds_enabled, isUnlimitedPlan || isHotel || isCinema)
    ),
    bluetooth_kot_enabled: resolveOv('bluetooth_kot_enabled', () =>
      isBasic ? false : isBoolTrue(perms?.bluetooth_kot_enabled ?? actualResto?.bluetooth_kot_enabled, isUnlimitedPlan || isHotel || isCinema)
    ),
    dual_printer_enabled: resolveOv('dual_printer_enabled', () =>
      isBasic ? false : isBoolTrue(perms?.dual_printer_enabled ?? actualResto?.dual_printer_enabled, isUnlimitedPlan)
    ),
    custom_domain_enabled: isBoolTrue(
      perms?.custom_domain_enabled ?? actualSub?.custom_domain_enabled ?? actualResto?.custom_domain_enabled,
      false
    ),
    waiter_app_enabled: (isHotel || isCinema)
      ? false
      : resolveOv('waiter_app_enabled', () => isBoolTrue(perms?.waiter_app_enabled ?? actualSub?.waiter_app_enabled ?? actualResto?.waiter_app_enabled, false)),
    cinema_ordering_enabled: isCinema
      ? resolveOv('direct_ordering_enabled', () => isBasic ? false : isBoolTrue(perms?.cinema_ordering_enabled ?? actualResto?.cinema_ordering_enabled, isUnlimitedPlan || isCinema))
      : false,
    room_ordering_enabled: isHotel
      ? resolveOv('direct_ordering_enabled', () => isBasic ? false : isBoolTrue(perms?.room_ordering_enabled ?? actualResto?.room_ordering_enabled, isUnlimitedPlan || isHotel))
      : false,
    amenities_booking_enabled: isHotel
      ? resolveOv('amenities_booking_enabled', () => isBoolTrue(perms?.amenities_booking_enabled ?? actualResto?.amenities_booking_enabled, true))
      : false,
    interval_rush_mode_enabled: isCinema
      ? resolveOv('interval_rush_mode_enabled', () => isBasic ? false : isBoolTrue(perms?.interval_rush_mode_enabled ?? actualResto?.interval_rush_mode_enabled, true))
      : false,
    seat_runner_dispatch_enabled: isCinema
      ? resolveOv('seat_runner_dispatch_enabled', () => isBasic ? false : isBoolTrue(perms?.seat_runner_dispatch_enabled ?? actualResto?.seat_runner_dispatch_enabled, true))
      : false,
    seat_assistance_enabled: (() => {
      const hasOverrideField = Boolean(actualResto && Object.prototype.hasOwnProperty.call(actualResto, 'seat_assistance_override'));
      if (hasOverrideField) {
        const ov = actualResto.seat_assistance_override;
        if (ov === 0 || ov === false || ov === '0' || ov === 'false') return false;
        if (ov === 1 || ov === true || ov === '1' || ov === 'true') return true;
        // Inherit mode (null): authoritative subscriptionStatus permissions win over potentially cached info booleans
        if (perms?.seat_assistance_enabled !== undefined && perms?.seat_assistance_enabled !== null) {
          return isBoolTrue(perms.seat_assistance_enabled, !isCinema);
        }
        if (actualSub?.seat_assistance_enabled !== undefined && actualSub?.seat_assistance_enabled !== null) {
          return isBoolTrue(actualSub.seat_assistance_enabled, !isCinema);
        }
        if (actualResto?.permissions?.seat_assistance_enabled !== undefined && actualResto?.permissions?.seat_assistance_enabled !== null) {
          return isBoolTrue(actualResto.permissions.seat_assistance_enabled, !isCinema);
        }
        if (actualResto?.seat_assistance_enabled !== undefined && actualResto?.seat_assistance_enabled !== null) {
          return isBoolTrue(actualResto.seat_assistance_enabled, !isCinema);
        }
        return !isCinema;
      }
      if (actualResto?.seat_assistance_enabled === 0 || actualResto?.seat_assistance_enabled === false || actualResto?.seat_assistance_enabled === '0' || actualResto?.seat_assistance_enabled === 'false') {
        return false;
      }
      if (actualResto?.seat_assistance_enabled === 1 || actualResto?.seat_assistance_enabled === true || actualResto?.seat_assistance_enabled === '1' || actualResto?.seat_assistance_enabled === 'true') {
        return true;
      }
      if (perms?.seat_assistance_enabled !== undefined && perms?.seat_assistance_enabled !== null) {
        return isBoolTrue(perms.seat_assistance_enabled, !isCinema);
      }
      if (actualSub?.seat_assistance_enabled !== undefined && actualSub?.seat_assistance_enabled !== null) {
        return isBoolTrue(actualSub.seat_assistance_enabled, !isCinema);
      }
      if (actualResto?.permissions?.seat_assistance_enabled !== undefined && actualResto?.permissions?.seat_assistance_enabled !== null) {
        return isBoolTrue(actualResto.permissions.seat_assistance_enabled, !isCinema);
      }
      return !isCinema;
    })(),
    gst_invoice_enabled: resolveOv('gst_invoice_enabled', () =>
      isBoolTrue(perms?.gst_invoice_enabled ?? actualResto?.gst_invoice_enabled, true)
    ),
    analytics_export_enabled: resolveOv('analytics_export_enabled', () =>
      isComplimentary
        ? true
        : isBoolTrue(
            actualSub?.analytics_export_enabled ??
            actualSub?.permissions?.analytics_export_enabled ??
            perms?.analytics_export_enabled ??
            actualResto?.analytics_export_enabled,
            true
          )
    ),
    modifiers_enabled: resolveOv('modifiers_enabled', () =>
      isBoolTrue(perms?.modifiers_enabled ?? actualResto?.modifiers_enabled, true)
    ),
    google_reviews_enabled: resolveOv('google_reviews_enabled', () =>
      isBoolTrue(perms?.google_reviews_enabled ?? actualResto?.google_reviews_enabled, !isBasic)
    ),
    ai_review_enabled: resolveOv('ai_review_enabled', () =>
      isBoolTrue(perms?.ai_review_enabled ?? actualResto?.ai_review_enabled, true)
    ),
    watermark_removal_enabled: resolveOv('watermark_removal_enabled', () =>
      isBoolTrue(perms?.watermark_removal_enabled ?? actualResto?.watermark_removal_enabled, false)
    ),
    presence_verification_enabled: isBoolTrue(actualResto?.presence_verification_enabled ?? perms?.presence_verification_enabled, true),
    allowed_themes: isComplimentary ? 'ALL' : (actualResto?.allowed_themes || perms?.allowed_themes || (isBasic ? 'gold' : !isUnlimitedPlan ? 'gold,emerald,crimson,navy' : 'ALL')),

    // Space Type Activation Toggles (Super-Admin Authoritative)
    tables_enabled: isBoolTrue(actualResto?.tables_enabled ?? perms?.tables_enabled, true),
    cabins_enabled: isUnlimitedPlan ? true : isBoolTrue(actualResto?.cabins_enabled ?? perms?.cabins_enabled, !isBasic),
    vip_enabled: isUnlimitedPlan ? true : isBoolTrue(actualResto?.vip_enabled ?? perms?.vip_enabled, !isBasic),
    rooms_enabled: isHotel ? isBoolTrue(actualResto?.rooms_enabled ?? perms?.rooms_enabled, true) : false,
    screens_enabled: isCinema ? isBoolTrue(actualResto?.screens_enabled ?? perms?.screens_enabled, true) : false,
    seats_enabled: isCinema ? isBoolTrue(actualResto?.seats_enabled ?? perms?.seats_enabled, true) : false,

    // Quotas (Option B: aligned with server entitlements)
    max_dishes: getNum(actualResto?.max_dishes ?? perms?.max_dishes ?? actualSub?.max_dishes, isUnlimitedPlan ? 9999 : (isBasic ? 50 : 500)),
    max_categories: getNum(actualResto?.max_categories ?? perms?.max_categories ?? actualSub?.max_categories, isUnlimitedPlan ? 9999 : (isBasic ? 10 : 50)),
    max_combos: getNum(actualResto?.max_combos ?? perms?.max_combos ?? actualSub?.max_combos, isUnlimitedPlan ? 9999 : (isBasic ? (isHotel || isCinema ? 5 : 3) : (isHotel || isCinema ? 20 : 10))),
    max_tables: getNum(actualResto?.max_tables ?? perms?.max_tables ?? actualSub?.max_tables, isUnlimitedPlan ? 9999 : (isBasic ? 20 : 100)),
    max_cabins: getNum(actualResto?.max_cabins ?? perms?.max_cabins ?? actualSub?.max_cabins, isUnlimitedPlan ? 9999 : (isBasic ? 0 : 4)),
    max_vip: getNum(actualResto?.max_vip ?? perms?.max_vip ?? actualSub?.max_vip, isUnlimitedPlan ? 9999 : (isBasic ? 0 : 2)),
    max_rooms: isHotel ? getNum(actualResto?.max_rooms ?? perms?.max_rooms ?? actualSub?.max_rooms, isUnlimitedPlan ? 9999 : (isBasic ? 20 : 60)) : null,
    max_screens: isCinema ? getNum(actualResto?.max_screens ?? perms?.max_screens ?? actualSub?.max_screens, isUnlimitedPlan ? 9999 : (isBasic ? 1 : 3)) : null,
    max_seats: isCinema ? getNum(actualResto?.max_seats ?? perms?.max_seats ?? actualSub?.max_seats, isUnlimitedPlan ? 9999 : (isBasic ? 200 : 800)) : null,
    max_staff_accounts: getNum(actualResto?.max_staff_accounts ?? perms?.max_staff_accounts, isUnlimitedPlan ? 9999 : (isBasic ? 2 : 5)),
    order_retention_days: getNum(actualResto?.order_retention_days ?? perms?.order_retention_days, isUnlimitedPlan ? 365 : (isBasic ? 30 : 90))
  };
}

/**
 * Determines feature state (AVAILABLE, LOCKED, UNSUPPORTED, etc.)
 */
export function getFeatureState(featureKey, capabilities = {}, businessType = 'restaurant', serviceModel = null) {
  const bizProfile = resolveBusinessProfile({
    business_type: businessType,
    service_model: serviceModel
  });
  const isHotel = bizProfile.service_model === 'hotel';
  const isCinema = bizProfile.service_model === 'cinema';

  if (featureKey === 'cinema_management' || featureKey === 'cinema_ordering_enabled') {
    if (!isCinema) {
      return FEATURE_STATES.UNSUPPORTED;
    }
  }

  if (featureKey === 'room_ordering_enabled') {
    if (!isHotel) {
      return FEATURE_STATES.UNSUPPORTED;
    }
  }

  if (featureKey === 'seat_assistance_enabled') {
    return capabilities?.seat_assistance_enabled !== false ? FEATURE_STATES.AVAILABLE : FEATURE_STATES.LOCKED;
  }

  const isEnabled = Boolean(capabilities[featureKey]);
  return isEnabled ? FEATURE_STATES.AVAILABLE : FEATURE_STATES.LOCKED;
}

/**
 * Format quota displays (e.g. "42 / 9999" -> "42 / Unlimited" or "2 / 3")
 */
export function formatQuota(count = 0, limit = 9999) {
  const numLimit = (limit === null || limit === undefined) ? 9999 : Number(limit);
  const isUnlimited = !Number.isFinite(numLimit) || numLimit >= 9999;
  return {
    count,
    limit: numLimit,
    isUnlimited,
    display: `${count} / ${isUnlimited ? 'Unlimited' : numLimit}`,
    isNearLimit: !isUnlimited && count >= Math.floor(numLimit * 0.8) && count < numLimit,
    isAtLimit: !isUnlimited && count >= numLimit
  };
}
