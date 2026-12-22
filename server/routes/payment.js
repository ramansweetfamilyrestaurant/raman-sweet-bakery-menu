import express from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { query, withTransaction, getDbType, ensureSaasCouponsTable } from '../db.js';
import { authenticateToken, requireOwnerRole, clearSubStatusCache, requireNonImpersonatedAdmin } from '../middleware/auth.js';
import { createCashfreeSubscriptionSession, fetchCashfreeSubscriptionStatus, createCashfreeOrderSession, fetchCashfreeOrderStatus, getCashfreeConfig, getCashfreeConfigAsync, verifyCashfreeWebhookSignature, verifyCashfreeWebhookSignatureAsync } from '../services/cashfree.js';
import { getPhonePeConfigForRestaurant, createPhonePePayment, fetchPhonePeOrderStatus, verifyPhonePeWebhookAuth } from '../services/phonepe.js';
import { createOneTimeAuthCode } from '../services/authCodeService.js';
import { JWT_SECRET } from '../config/jwt.js';
import { registrationRateLimiter, publicTrackingRateLimiter } from '../middleware/rateLimiters.js';
import { validateStrongPassword, verifyTurnstileToken, validateIndianMobile, validateEmailQuality, verifyGoogleIdToken, generateUniqueOwnerUsername } from '../utils/authSecurity.js';
import { ensureOrderColumns } from './api.js';
import { resolveBusinessCategoryFromType, resolveBusinessProfile } from '../config/businessTaxonomy.js';
import { isAuthoritativeComplimentaryTenant, parseFlexibleDate, resolveEffectiveMonthlyPrice, resolveEffectiveYearlyPrice, hasCustomPlanPrice } from '../services/subscriptionState.js';
import { generateRestaurantQrSecret, isReservedSlug, sanitizeTenantSlug, RESERVED_PLATFORM_SLUGS } from '../utils/qrSecurity.js';
import { sendPaymentSuccessEmail, sendPaymentFailedEmail, sendWelcomeEmail, sendSubscriptionCancelledEmail, sendNewSignupAlertEmail } from '../services/emailService.js';
import { issueOwnerEmailVerification } from '../services/emailVerification.js';
import { publishOrderLiveEvent } from '../utils/orderLiveBus.js';
import { dispatchRestaurantPushSafe } from '../services/pushService.js';
import { allocateRestaurantOrderNumbers } from '../utils/orderNumbering.js';
import {
  ensureInvoiceForPayment,
  backfillMissingInvoicesForRestaurant,
  getSupplierGstConfig,
  recordPlanHistory,
  resolveStateCode,
  round2
} from '../services/billingService.js';
import { generateInvoicePdfBuffer } from '../utils/pdfGenerator.js';

async function ensureSettledCounterToken(orderId, restaurantId) {
  try {
    const rows = await query(
      'SELECT id, order_type, table_number, token_number, token_display FROM orders WHERE id = $1 AND restaurant_id = $2 LIMIT 1',
      [orderId, restaurantId]
    );
    const o = rows && rows[0];
    if (!o) return;
    const isTakeaway = String(o.order_type || '').toLowerCase() === 'takeaway' || String(o.table_number || '').trim().toLowerCase() === 'counter';
    if (!isTakeaway || o.token_number || o.token_display) return;
    const { tokenNumber, tokenDisplay } = await allocateRestaurantOrderNumbers(query, restaurantId, {
      isTakeaway: true,
      dbType: getDbType()
    });
    if (tokenNumber || tokenDisplay) {
      await query(
        'UPDATE orders SET token_number = $1, token_display = $2 WHERE id = $3 AND restaurant_id = $4 AND token_number IS NULL',
        [tokenNumber, tokenDisplay, orderId, restaurantId]
      );
    }
  } catch (e) {
    console.error('[Payment] ensureSettledCounterToken error:', e?.message || e);
  }
}

const router = express.Router();

const SUBSCRIPTION_PRIORITY_ORDER = `
  CASE
    WHEN status IN ('active', 'trialing', 'awaiting_charge') THEN 0
    WHEN status IN ('paused', 'payment_failed') THEN 1
    WHEN status = 'pending' THEN 2
    ELSE 3
  END ASC, id DESC
`;

export function normalizeGatewayPaymentId(id) {
  if (id === null || id === undefined) return null;
  const trimmed = String(id).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveAuthorizedSubStatus(trialEndValue, fallbackExpiryValue) {
  const trialDt = parseFlexibleDate(trialEndValue);
  if (trialDt) {
    return trialDt.getTime() >= Date.now() ? 'trialing' : 'awaiting_charge';
  }
  const fallbackDt = parseFlexibleDate(fallbackExpiryValue);
  if (fallbackDt && fallbackDt.getTime() < Date.now()) {
    return 'awaiting_charge';
  }
  return 'trialing';
}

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

async function isAllowedClientReturnUrl(rawUrl, req) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const baseHost = new URL(getAppBaseUrl(req)).hostname.toLowerCase();
    const envVercelHost = String(process.env.VERCEL_URL || '').trim().toLowerCase().split(':')[0];
    if (host === baseHost || host === 'localhost' || host === '127.0.0.1' || host === 'touchqr.in' || host.endsWith('.touchqr.in') || (envVercelHost && host === envVercelHost)) {
      return true;
    }
    const cleanHost = host.replace(/^www\./, '');
    const match = await query('SELECT 1 FROM restaurants WHERE LOWER(custom_domain) = $1 OR LOWER(custom_domain) = $2 LIMIT 1', [cleanHost, `www.${cleanHost}`]);
    return Boolean(match && match.length > 0);
  } catch {
    return false;
  }
}

// Helper to log payment audit trail
async function logPaymentAudit(restaurantId, action, details, txQuery = null) {
  try {
    const exec = txQuery || query;
    await exec(
      'INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, $2, $3, $4)',
      [restaurantId || null, 'payment_gateway', action, typeof details === 'object' ? JSON.stringify(details) : String(details)]
    );
  } catch (err) {
    console.warn('Audit log write error:', err.message);
  }
}

// GET /api/payment/config-status (Backend status check for Cashfree Sandbox)
router.get('/config-status', async (req, res) => {
  const config = await getCashfreeConfigAsync();
  res.json({
    configured: config.isConfigured,
    environment: config.environment,
    is_sandbox: config.isSandbox,
    client_id_present: Boolean(config.clientId)
  });
});



// Public pre-registration coupon preview (rate-limited, read-only validation)
router.post('/checkout-pre-register/validate-coupon', registrationRateLimiter, async (req, res) => {
  try {
    const planKey = String(req.body?.plan_tier || 'pro').trim().toLowerCase();
    const billingCycle = String(req.body?.billing_cycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
    const planRows = await query('SELECT key, price, yearly_price, name FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [planKey]);
    if (!planRows || planRows.length === 0) {
      return res.status(400).json({ valid: false, error: 'Selected plan not found.' });
    }
    const restoRows = req.user?.restaurant_id
      ? await query('SELECT plan_tier, plan_price, custom_plan_price FROM restaurants WHERE id = $1 LIMIT 1', [req.user.restaurant_id])
      : [];
    const monthlyBase = resolveEffectiveMonthlyPrice(restoRows[0] || {}, planRows[0], planKey);
    const basePrice = billingCycle === 'yearly' ? resolveEffectiveYearlyPrice(restoRows[0] || {}, planRows[0], planKey) : monthlyBase;
    const result = await resolveValidSaasCoupon(req.body?.code, basePrice);
    if (result.error) {
      return res.status(400).json({ valid: false, error: result.error });
    }
    return res.json({
      valid: true,
      code: result.code,
      discount_type: result.discount_type,
      discount_value: result.discount_value,
      original_price: basePrice,
      discount_amount: result.discount_amount,
      final_price: result.final_price
    });
  } catch (err) {
    return res.status(500).json({ valid: false, error: 'Failed to validate coupon.' });
  }
});

// Validates registration form inputs and initiates Cashfree Subscription Checkout BEFORE creating any database record!
router.post('/checkout-pre-register', registrationRateLimiter, async (req, res) => {
  try {
    const { name, phone, owner_username, owner_password, plan_tier, owner_name, owner_email, business_type, total_rooms, total_screens, total_seats, total_tables, billing_cycle, coupon_code, turnstile_token, google_id_token } = req.body;
    const billingCycle = String(billing_cycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';

    const turnstileCheck = await verifyTurnstileToken(turnstile_token, req.ip);
    if (!turnstileCheck.ok) {
      return res.status(400).json({ error: turnstileCheck.message });
    }

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Restaurant Name is required!' });
    }

    const mobileCheck = validateIndianMobile(phone);
    if (!mobileCheck.valid) {
      return res.status(400).json({ error: mobileCheck.message });
    }
    const cleanPhone = mobileCheck.cleanPhone;

    if (RESERVED_PLATFORM_SLUGS.has(sanitizeTenantSlug(name))) {
      return res.status(400).json({
        error: 'reserved_business_name',
        message: 'Business Name cannot use a reserved platform route name (e.g. Admin, Menu, Kitchen, Register).'
      });
    }

    let verifiedGoogleEmail = null;
    if (google_id_token) {
      const gRes = await verifyGoogleIdToken(google_id_token);
      if (!gRes.ok) {
        return res.status(400).json({ error: gRes.message });
      }
      verifiedGoogleEmail = gRes.email;
    }

    let effectivePassword = owner_password;
    if (verifiedGoogleEmail && (!owner_password || String(owner_password) === '')) {
      effectivePassword = crypto.randomBytes(18).toString('base64url') + 'A1';
    } else {
      const pwdCheck = validateStrongPassword(owner_password);
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.message });
      }
    }

    const emailCheckRes = await validateEmailQuality(verifiedGoogleEmail || owner_email);
    if (!emailCheckRes.valid) {
      return res.status(400).json({ error: emailCheckRes.message });
    }
    const cleanOwnerEmail = emailCheckRes.cleanEmail;

    // 1. Check if phone or owner username is ALREADY in the database
    const phoneCheck = await query('SELECT id FROM restaurants WHERE phone = $1', [cleanPhone]);
    if (phoneCheck.length > 0) {
      return res.status(400).json({ error: `Mobile number '${phone}' is already registered with another restaurant!` });
    }

    let cleanOwnerUsername = owner_username && typeof owner_username === 'string' ? owner_username.trim() : '';
    if (cleanOwnerUsername) {
      const adminCheck = await query('SELECT id FROM admins WHERE LOWER(username) = LOWER($1)', [cleanOwnerUsername]);
      if (adminCheck.length > 0) {
        return res.status(400).json({ error: `Username '${owner_username}' is already taken! Please choose a different username.` });
      }
    } else {
      cleanOwnerUsername = await generateUniqueOwnerUsername(query, name, cleanPhone);
    }

    if (cleanOwnerEmail) {
      const emailCheck = await query('SELECT id FROM restaurants WHERE LOWER(owner_email) = LOWER($1)', [cleanOwnerEmail]);
      if (emailCheck.length > 0) {
        return res.status(400).json({ error: `Email '${cleanOwnerEmail}' is already registered with another business! Please sign in or use a different email.` });
      }
    }

    const selectedPlanKey = (plan_tier || 'pro').toLowerCase().trim();

    // 2. Resolve Plan Details (strictly from saas_plans catalog — reject unknown or inactive plans)
    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [selectedPlanKey]);
    const dbPlan = planRows[0];
    if (!dbPlan || dbPlan.is_active === 0 || dbPlan.is_active === false) {
      return res.status(400).json({
        error: 'invalid_plan',
        message: `Selected subscription plan '${selectedPlanKey}' is invalid or currently unavailable.`
      });
    }

    // 🛡️ Validate Plan Industry against Business Vertical
    const preRegProfile = resolveBusinessProfile({
      business_type: business_type || undefined,
      service_model: req.body.service_model || undefined
    });
    const cleanBizType = preRegProfile.business_type;
    const planIndustry = (dbPlan.industry || 'restaurant').toLowerCase();
    const expectedIndustry = preRegProfile.service_model === 'hotel'
      ? 'hotel'
      : preRegProfile.service_model === 'cinema'
        ? 'cinema'
        : 'restaurant';

    if (planIndustry !== expectedIndustry) {
      return res.status(400).json({
        error: 'plan_industry_mismatch',
        message: `Plan '${dbPlan.name}' (${planIndustry}) does not match your business vertical '${cleanBizType}' (${expectedIndustry}). Please choose an appropriate plan.`
      });
    }

    // 🛡️ Validate Venue Capacities (Non-negative integers within Plan Quotas)
    const parseCapField = (val) => {
      if (val === undefined || val === null || val === '') return 0;
      if (typeof val === 'boolean') return NaN;
      return Number(val);
    };
    const reqTables = parseCapField(total_tables);
    const reqCabins = parseCapField(req.body.total_cabins);
    const reqRooms = parseCapField(total_rooms);
    const reqVip = parseCapField(req.body.total_vip);
    const reqScreens = parseCapField(total_screens);
    const reqSeats = parseCapField(total_seats);

    if ([reqTables, reqCabins, reqRooms, reqVip, reqScreens, reqSeats].some(n => !Number.isInteger(n) || n < 0 || n > 9999)) {
      return res.status(400).json({
        error: 'invalid_capacity',
        message: 'Space capacities must be valid non-negative whole numbers between 0 and 9999.'
      });
    }

    if (expectedIndustry === 'hotel' && (reqTables > 0 || reqCabins > 0 || reqVip > 0 || reqScreens > 0 || reqSeats > 0)) {
      return res.status(400).json({
        error: 'invalid_capacity',
        message: 'Tables, cabins, VIP spaces, and cinema fields cannot be configured for a Hotel & Resort account.'
      });
    }
    if (expectedIndustry === 'cinema' && (reqTables > 0 || reqCabins > 0 || reqVip > 0 || reqRooms > 0)) {
      return res.status(400).json({
        error: 'invalid_capacity',
        message: 'Tables, cabins, VIP spaces, and hotel rooms cannot be configured for a Cinema & Theatre account.'
      });
    }
    if (expectedIndustry === 'restaurant' && (reqRooms > 0 || reqScreens > 0 || reqSeats > 0)) {
      return res.status(400).json({
        error: 'invalid_capacity',
        message: 'Hotel rooms and cinema auditorium spaces cannot be configured for a Restaurant account.'
      });
    }

    if (expectedIndustry === 'hotel') {
      const maxRooms = dbPlan.max_rooms !== undefined && dbPlan.max_rooms !== null ? Number(dbPlan.max_rooms) : 9999;
      if (reqRooms > maxRooms) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxRooms} rooms. Requested: ${reqRooms} rooms.`
        });
      }
    } else if (expectedIndustry === 'cinema') {
      const maxScreens = dbPlan.max_screens !== undefined && dbPlan.max_screens !== null ? Number(dbPlan.max_screens) : 9999;
      const maxSeats = dbPlan.max_seats !== undefined && dbPlan.max_seats !== null ? Number(dbPlan.max_seats) : 9999;
      if (reqScreens > maxScreens) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxScreens} screen(s). Requested: ${reqScreens} screens.`
        });
      }
      if (reqSeats > maxSeats) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxSeats} seats. Requested: ${reqSeats} seats.`
        });
      }
    } else {
      const maxTables = dbPlan.max_tables !== undefined && dbPlan.max_tables !== null ? Number(dbPlan.max_tables) : 9999;
      const maxCabins = dbPlan.max_cabins !== undefined && dbPlan.max_cabins !== null ? Number(dbPlan.max_cabins) : 0;
      const maxVip = dbPlan.max_vip !== undefined && dbPlan.max_vip !== null ? Number(dbPlan.max_vip) : 0;
      if (reqTables > maxTables) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxTables} dining tables. Requested: ${reqTables} tables.`
        });
      }
      if (reqCabins > maxCabins) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxCabins} cabins. Requested: ${reqCabins} cabins.`
        });
      }
      if (reqVip > maxVip) {
        return res.status(400).json({
          error: 'capacity_exceeds_plan',
          message: `Selected plan '${dbPlan.name}' supports up to ${maxVip} VIP spaces. Requested: ${reqVip} VIP spaces.`
        });
      }
    }

    const sysRows = await query("SELECT value FROM system_settings WHERE key = 'default_trial_days'");
    const trialDays = Math.max(1, parseInt(sysRows[0]?.value || '16', 10));
    const trialEndISO = new Date(Date.now() + trialDays * 86400 * 1000).toISOString();

    const regId = `reg_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
    const baseUrl = getAppBaseUrl(req);
    const returnUrl = `${baseUrl}/api/payment/register-return?reg_id=${regId}`;

    const monthlyBasePrice = Number(dbPlan.price) || 999;
    const originalCyclePrice = billingCycle === 'yearly' ? resolveEffectiveYearlyPrice({}, dbPlan, cleanPlanKey) : monthlyBasePrice;
    let checkoutCyclePrice = originalCyclePrice;
    let appliedPreRegCoupon = null;
    if (coupon_code && String(coupon_code).trim()) {
      const cRes = await resolveValidSaasCoupon(coupon_code, originalCyclePrice);
      if (cRes.error) {
        return res.status(400).json({ error: cRes.error });
      }
      appliedPreRegCoupon = cRes;
      checkoutCyclePrice = cRes.final_price;
    }

    // 3. Branch by billing cycle:
    //    - Yearly: Direct Cashfree One-Time Payment Order (no RBI ₹15k UPI e-mandate limit, 365 days access)
    //    - Monthly: Cashfree Subscription Session (UPI AutoPay Mandate + Free Trial)
    const tempRestoId = Math.floor(100000 + Math.random() * 900000);
    const isYearlyOneTime = billingCycle === 'yearly';
    let cfOrder = null;
    let cfResult = null;
    let yearlyOrderId = null;

    if (isYearlyOneTime) {
      if (checkoutCyclePrice <= 0) {
        return res.status(400).json({ error: 'Yearly payment amount must be greater than ₹0.' });
      }
      yearlyOrderId = `yr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const yearlyReturnUrl = `${baseUrl}/api/payment/register-return?reg_id=${regId}&order_id=${encodeURIComponent(yearlyOrderId)}`;
      cfOrder = await createCashfreeOrderSession({
        orderId: yearlyOrderId,
        orderAmount: checkoutCyclePrice,
        customerId: `cust_${tempRestoId}`,
        customerName: (owner_name || name).trim(),
        customerPhone: cleanPhone,
        customerEmail: cleanOwnerEmail || 'owner@touchqr.in',
        returnUrl: yearlyReturnUrl,
        orderNote: `TouchQR ${dbPlan.name} (Yearly One-Time Plan)`
      });

      if (!cfOrder.success || !cfOrder.payment_session_id) {
        return res.status(400).json({
          error: cfOrder.message || 'Payment Gateway is currently unavailable. Please contact support.'
        });
      }
    } else {
      cfResult = await createCashfreeSubscriptionSession({
        restaurantId: tempRestoId,
        planKey: dbPlan.key,
        planName: dbPlan.name,
        planPrice: checkoutCyclePrice,
        trialEndISO,
        customerName: (owner_name || name).trim(),
        customerPhone: cleanPhone,
        customerEmail: cleanOwnerEmail || undefined,
        returnUrl,
        billingCycle
      });

      if (!cfResult.configured || !cfResult.success) {
        return res.status(400).json({
          error: cfResult.message || 'Payment Gateway is currently unavailable. Please contact support.'
        });
      }
    }

    if (appliedPreRegCoupon?.coupon?.id) {
      await query(
        'UPDATE saas_coupons SET used_count = COALESCE(used_count, 0) + 1 WHERE id = $1 AND (COALESCE(max_uses, 0) = 0 OR COALESCE(used_count, 0) < max_uses)',
        [appliedPreRegCoupon.coupon.id]
      ).catch(() => {});
    }

    // Securely hash password before storing in pending registration
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(effectivePassword, salt);

    const authoritativeGatewayRef = isYearlyOneTime ? yearlyOrderId : cfResult.subscription_id;
    const authoritativeSessionId = isYearlyOneTime
      ? cfOrder.payment_session_id
      : (cfResult.subscription_session_id || cfResult.payment_session_id || null);

    const regPayload = {
      name: name.trim(),
      owner_name: (owner_name || '').trim(),
      owner_email: cleanOwnerEmail,
      email_verified: Boolean(verifiedGoogleEmail),
      phone: cleanPhone,
      owner_username: cleanOwnerUsername,
      plan_tier: dbPlan.key,
      plan_price: checkoutCyclePrice,
      billing_cycle: billingCycle,
      trial_days: isYearlyOneTime ? 0 : trialDays,
      ...(isYearlyOneTime ? { mode: 'one_time_order', order_id: yearlyOrderId, onboarding_mode: 'active', subscription_type: 'PAID' } : {}),
      subscription_id: authoritativeGatewayRef,
      customer_id: isYearlyOneTime ? `cust_${tempRestoId}` : cfResult.customer_id,
      business_type: cleanBizType,
      service_model: resolveBusinessCategoryFromType(cleanBizType),
      total_tables: reqTables,
      total_cabins: reqCabins,
      total_rooms: reqRooms,
      total_vip: reqVip,
      total_screens: reqScreens,
      total_seats: reqSeats
    };

    // Store registration payload in pending_registrations table with explicit columns & secure hash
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
        isYearlyOneTime ? 0 : trialDays,
        authoritativeGatewayRef,
        authoritativeSessionId,
        'pending',
        'checkout_started',
        expiresAt,
        cleanOwnerEmail
      ]
    );

    if (isYearlyOneTime) {
      return res.json({
        success: true,
        mode: 'one_time_order',
        order_id: yearlyOrderId,
        payment_session_id: cfOrder.payment_session_id,
        amount: checkoutCyclePrice,
        billing_cycle: 'yearly',
        environment: cfOrder.environment || 'sandbox'
      });
    }

    res.json({
      success: true,
      subscription_id: cfResult.subscription_id,
      subscription_session_id: cfResult.subscription_session_id || cfResult.payment_session_id,
      auth_url: cfResult.auth_url || cfResult.auth_link || cfResult.payment_link,
      environment: cfResult.environment || 'sandbox'
    });

  } catch (err) {
    console.error('Checkout pre-register error:', err);
    res.status(500).json({ error: 'Failed to initialize subscription checkout' });
  }
});

/**
 * Dedicated server-side finalization function for pending registrations.
 * Uses a single database transaction to guarantee atomic creation of restaurant, subscription, & admin.
 * Fully idempotent — safe against duplicate webhooks & user page refreshes.
 */
export async function finalizePendingRegistration(reg_id, inputSubId = null, outerTxQuery = null) {
  const preQuery = outerTxQuery || query;
  const regRows = await preQuery('SELECT payload, restaurant_id, created_slug, created_jwt, created_user, status, expires_at, cashfree_subscription_id, password_hash FROM pending_registrations WHERE id = $1', [reg_id]);
  if (!regRows || regRows.length === 0) {
    throw new Error('Registration session expired or invalid');
  }

  const regRecord = regRows[0];
  let regData = {};
  try {
    regData = typeof regRecord.payload === 'string' ? JSON.parse(regRecord.payload) : (regRecord.payload || {});
  } catch (err) {
    console.error('Failed to parse registration payload:', err);
    throw new Error('Corrupted registration session payload');
  }

  // Idempotent Check: Return existing result if already finalized
  if (regRecord.created_jwt && regRecord.created_slug && regRecord.restaurant_id) {
    console.log('[REGISTRATION] Already finalized for session:', reg_id);
    const restoActiveRows = await preQuery('SELECT active FROM restaurants WHERE id = $1 LIMIT 1', [regRecord.restaurant_id]);
    const restoRow = restoActiveRows[0];
    const isRestoActive = restoRow && restoRow.active !== 0 && restoRow.active !== false && restoRow.active !== '0' && restoRow.active !== 'false';
    const regExpExisting = parseFlexibleDate(regRecord.expires_at);
    const isSessionExpired = regRecord.status === 'expired' || (regExpExisting && regExpExisting.getTime() < Date.now());
    return {
      already_completed: true,
      can_claim_auth_code: Boolean(regRecord.created_jwt !== 'CLAIMED' && !isSessionExpired && isRestoActive),
      is_suspended: Boolean(restoRow && !isRestoActive),
      newRestoId: regRecord.restaurant_id,
      cleanSlug: regRecord.created_slug,
      username: regRecord.created_user || regData.owner_username
    };
  }

  if (regRecord.status === 'expired') {
    throw new Error('Registration session expired or invalid');
  }
  const regExp = parseFlexibleDate(regRecord.expires_at);
  if (regExp && regExp.getTime() < Date.now()) {
    await preQuery("UPDATE pending_registrations SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [reg_id]);
    throw new Error('Registration session expired or invalid');
  }

  // Authoritative server-issued subscription ID from pending_registrations record
  const authoritativeSubId = regRecord.cashfree_subscription_id || regData.subscription_id;

  if (!authoritativeSubId) {
    console.warn('[REGISTRATION] verification failed — missing authoritative subscription_id in DB record');
    throw new Error('Payment session verification failed. Missing authoritative subscription ID in registration record.');
  }

  // Enforce ownership: reject if client callback supplies a mismatched subscription ID
  if (inputSubId && String(inputSubId).trim() !== String(authoritativeSubId).trim()) {
    console.warn(`[REGISTRATION] Security Violation: Client callback subscription ID '${inputSubId}' does not match authoritative ID '${authoritativeSubId}'`);
    throw new Error('Subscription reference mismatch: The callback subscription identifier does not match this registration session.');
  }

  const targetSubId = authoritativeSubId;
  const isOneTimeOrder = regData.mode === 'one_time_order' || String(targetSubId).startsWith('yr_');

  // Server-side Cashfree API Verification
  console.log(`[REGISTRATION] verification started for ${isOneTimeOrder ? 'orderId' : 'subId'}:`, targetSubId);
  const cfStatus = isOneTimeOrder
    ? await fetchCashfreeOrderStatus(targetSubId)
    : await fetchCashfreeSubscriptionStatus(targetSubId);
  console.log('[REGISTRATION] Cashfree API response status:', cfStatus);

  const statusStr = isOneTimeOrder
    ? String(cfStatus.order_status || '').toUpperCase()
    : (cfStatus.subscription_status || cfStatus.status || '').toUpperCase();
  const isAuthorized = isOneTimeOrder
    ? Boolean(cfStatus.success && statusStr === 'PAID')
    : (cfStatus.success && ['ACTIVE', 'BANK_APPROVAL_PENDING', 'COMPLETED'].includes(statusStr));

  if (!isAuthorized) {
    console.warn(`[REGISTRATION] verification failed — status '${statusStr}' not authorized`);
    await preQuery("UPDATE pending_registrations SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [reg_id]);
    throw new Error(isOneTimeOrder
      ? `Yearly plan payment was not completed (Status: ${statusStr || 'FAILED'})`
      : `Subscription payment was not authorized (Status: ${statusStr || 'FAILED'})`);
  }

  if (isOneTimeOrder && cfStatus.order_amount !== undefined && cfStatus.order_amount !== null) {
    const expectedAmt = Number(regData.plan_price || 0);
    const paidAmt = Number(cfStatus.order_amount);
    if (expectedAmt > 0 && Number.isFinite(paidAmt) && paidAmt < expectedAmt - 0.5) {
      console.warn(`[REGISTRATION] Security Alert: Yearly order amount mismatch! Expected ₹${expectedAmt}, received ₹${paidAmt}`);
      await preQuery("UPDATE pending_registrations SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [reg_id]);
      throw new Error('Payment amount mismatch for yearly plan registration.');
    }
  }

  // Validate customer phone from Cashfree against registration data if present
  const cfPhone = (cfStatus.customer_details?.customer_phone || '').replace(/[^0-9]/g, '').slice(-10);
  const regPhone = (regData.phone || '').replace(/[^0-9]/g, '').slice(-10);
  if (cfPhone && regPhone && cfPhone !== regPhone) {
    console.warn(`[REGISTRATION] Security Alert: Customer phone mismatch! Cashfree has '${cfPhone}', registration has '${regPhone}'`);
    throw new Error('Customer identity mismatch between registration session and payment gateway mandate.');
  }

  console.log('[REGISTRATION] verification successful for subId:', targetSubId);

  const runAtomicFinalize = async (txQuery) => {
    const cleanOwnerUsername = String(regData.owner_username || '').trim();
    const phoneCheck = await txQuery('SELECT id, slug, mandate_id FROM restaurants WHERE phone = $1', [regData.phone]);
    const adminCheck = await txQuery('SELECT id, username, restaurant_id FROM admins WHERE LOWER(username) = LOWER($1)', [cleanOwnerUsername]);

    // Only treat as idempotent recovery if this exact Cashfree mandate created both records
    if (phoneCheck.length > 0 && phoneCheck[0].mandate_id && String(phoneCheck[0].mandate_id) === String(targetSubId)) {
      if (adminCheck.length > 0 && Number(adminCheck[0].restaurant_id) === Number(phoneCheck[0].id)) {
        const cleanSlug = phoneCheck[0].slug;
        await txQuery(
          "UPDATE pending_registrations SET status = 'completed', completed_at = CURRENT_TIMESTAMP, restaurant_id = $1, created_slug = $2, created_jwt = 'ISSUED', created_user = $3 WHERE id = $4",
          [phoneCheck[0].id, cleanSlug, adminCheck[0].username, reg_id]
        );
        return { newRestoId: phoneCheck[0].id, cleanSlug, username: adminCheck[0].username, can_claim_auth_code: true };
      }
    }

    if (phoneCheck.length > 0) throw new Error('Mobile number already registered');
    if (adminCheck.length > 0) throw new Error('Username already taken');

    let baseSlug = sanitizeTenantSlug(regData.slug || regData.name);
    if (!baseSlug || baseSlug.length < 2 || isReservedSlug(baseSlug)) {
      baseSlug = (baseSlug && !isReservedSlug(baseSlug)) ? baseSlug : `resto-${Math.floor(1000 + Math.random() * 9000)}`;
    }
    let cleanSlug = baseSlug;
    let counter = 1;
    while (true) {
      if (!isReservedSlug(cleanSlug)) {
        const existing = await txQuery('SELECT id FROM restaurants WHERE LOWER(slug) = LOWER($1)', [cleanSlug]);
        if (existing.length === 0) break;
      }
      cleanSlug = `${baseSlug}-${counter}`;
      counter++;
    }

    const planRows = await txQuery('SELECT * FROM saas_plans WHERE LOWER(key) = LOWER($1)', [regData.plan_tier || 'pro']);
    const dbPlan = planRows[0] || { id: 2, key: 'pro', name: 'Pro Luxury Plan', price: 999 };

    const now = new Date();
    const isTrialMode = !isOneTimeOrder && (regData.subscription_type === 'TRIAL' || regData.onboarding_mode === 'trial' || (regData.trial_days && Number(regData.trial_days) > 0 && regData.onboarding_mode !== 'active'));
    const subType = isOneTimeOrder ? 'PAID' : (isTrialMode ? 'TRIAL' : 'PAID');
    const subStatus = isOneTimeOrder ? 'active' : (isTrialMode ? 'trialing' : 'awaiting_charge');
    const trialDays = isTrialMode ? (Number(regData.trial_days) || 16) : null;
    const trialStartedAt = isTrialMode ? now.toISOString() : null;
    const trialEndsAt = isTrialMode ? new Date(now.getTime() + (trialDays || 16) * 86400 * 1000).toISOString() : null;
    const expiryDateISO = isOneTimeOrder
      ? new Date(now.getTime() + 365 * 86400 * 1000).toISOString()
      : (isTrialMode ? trialEndsAt : new Date(now.getTime() + 30 * 86400 * 1000).toISOString());
    const nowISO = now.toISOString();

    const finProfile = resolveBusinessProfile({
      business_type: regData.business_type || undefined,
      service_model: regData.service_model || undefined
    });
    const effectiveBiz = finProfile.business_type;
    const regCategory = finProfile.service_model;

    const isMandateActive = !isOneTimeOrder && (statusStr === 'ACTIVE' || statusStr === 'COMPLETED');
    const mandateStatus = isOneTimeOrder ? 'one_time' : (isMandateActive ? 'active' : 'bank_approval_pending');
    const autoDebitEnabled = isMandateActive ? 1 : 0;
    const qrSecret = generateRestaurantQrSecret();
    const cfCustomerId = cfStatus.customer_details?.customer_id || regData.customer_id || null;

    const defaultVerifMode = (regCategory === 'cinema' || effectiveBiz === 'cinema_theatre')
      ? 'QR_ONLY'
      : 'GPS_WITH_STAFF_FALLBACK';

    const restoPlanPrice = isOneTimeOrder ? Number(dbPlan.price) : (regData.plan_price || dbPlan.price);
    const isEmailVerified = Boolean(regData.email_verified);
    const restoRes = await txQuery(`
      INSERT INTO restaurants (
        name, slug, tagline, logo, phone, address, opening_hours, plan_tier, plan_price, plan_expires_at, trial_started_at, trial_ends_at, whatsapp_number, theme_color, business_type, service_model, business_category, active, total_tables, total_cabins, total_rooms, total_vip, total_screens, total_seats, mandate_status, mandate_id, auto_debit_enabled, onboarding_completed, location_initialized, owner_name, owner_email, email_verified, email_verified_at, gstin_number, subscription_type, qr_secret, table_verification_mode
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37) RETURNING id
    `, [
      regData.name, cleanSlug, regData.tagline || '100% Fresh & Authentic Food',
      '/images/default-logo.webp',
      regData.phone, regData.address || '', '8:00 AM - 10:30 PM',
      dbPlan.key, restoPlanPrice, expiryDateISO, trialStartedAt, trialEndsAt, regData.whatsapp_number || regData.phone, regData.theme_color || 'gold',
      effectiveBiz,
      regCategory,
      regCategory,
      true,
      Number(regData.total_tables) || 0,
      Number(regData.total_cabins) || 0,
      Number(regData.total_rooms) || 0,
      Number(regData.total_vip) || 0,
      Number(regData.total_screens) || 0,
      Number(regData.total_seats) || 0,
      mandateStatus, targetSubId || null, autoDebitEnabled, false, false, regData.owner_name || '',
      regData.owner_email || null,
      isEmailVerified ? 1 : 0,
      isEmailVerified ? nowISO : null,
      regData.gstin_number ? String(regData.gstin_number).trim().toUpperCase() : null,
      subType,
      qrSecret,
      defaultVerifMode
    ]);

    const newRestoId = restoRes[0]?.id || restoRes.lastInsertRowid;

    const subAmount = isOneTimeOrder
      ? Number(regData.plan_price || cfStatus.order_amount || resolveEffectiveYearlyPrice({}, dbPlan, regData.plan_tier))
      : (regData.plan_price || dbPlan.price);
    const subInsRes = await txQuery(`
      INSERT INTO subscriptions (
        restaurant_id, plan_id, gateway, gateway_subscription_id, gateway_customer_id, status, amount, currency, billing_cycle, auto_renew, trial_start, trial_end, current_period_start, current_period_end, subscription_type
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id
    `, [
      newRestoId, dbPlan.id, 'cashfree', targetSubId || null, cfCustomerId, subStatus, subAmount, 'INR', isOneTimeOrder ? 'yearly' : (regData.billing_cycle || 'monthly'), isOneTimeOrder ? 0 : 1, trialStartedAt, trialEndsAt, nowISO, expiryDateISO, subType
    ]);
    const newSubId = subInsRes[0]?.id || subInsRes.lastInsertRowid || null;

    let createdPaymentId = null;
    if (isOneTimeOrder) {
      const paidPayTag = `renewal:${dbPlan.key}:yearly`.slice(0, 50);
      const payInsRes = await txQuery(
        `INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type, payment_method, description, paid_at)
         VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'success', $5, 'Cashfree One-Time PG', $6, $7) RETURNING id`,
        [newRestoId, newSubId, targetSubId, subAmount, paidPayTag, `${dbPlan.name} (Yearly One-Time Plan)`, nowISO]
      );
      createdPaymentId = payInsRes[0]?.id || payInsRes.lastInsertRowid || null;
    }

    let hash = regRecord.password_hash || regData.password_hash;
    if (!hash && regData.owner_password) {
      const salt = await bcrypt.genSalt(10);
      hash = await bcrypt.hash(regData.owner_password, salt);
    }
    if (!hash) {
      throw new Error('Registration authentication credentials missing or invalid in session');
    }

    await txQuery(`
      INSERT INTO admins (restaurant_id, username, password_hash, role)
      VALUES ($1, $2, $3, $4)
    `, [newRestoId, cleanOwnerUsername, hash, 'restaurant_admin']);

    await txQuery(
      "UPDATE pending_registrations SET status = 'completed', completed_at = CURRENT_TIMESTAMP, restaurant_id = $1, created_slug = $2, created_jwt = 'ISSUED', created_user = $3, mandate_status = $4 WHERE id = $5",
      [newRestoId, cleanSlug, cleanOwnerUsername, mandateStatus, reg_id]
    );

    return { newRestoId, cleanSlug, username: cleanOwnerUsername, can_claim_auth_code: true, payment_id_to_invoice: createdPaymentId };
  };

  const result = outerTxQuery ? await runAtomicFinalize(outerTxQuery) : await withTransaction(runAtomicFinalize);

  console.log('[REGISTRATION] restaurant finalized successfully for:', result.cleanSlug);
  if (!outerTxQuery && result?.payment_id_to_invoice) {
    try {
      const pRows = await query('SELECT * FROM payments WHERE id = $1 LIMIT 1', [result.payment_id_to_invoice]);
      if (pRows[0]) await ensureInvoiceForPayment(pRows[0]);
    } catch (invErr) {
      console.warn('[REGISTRATION] Invoice generation warning:', invErr?.message || invErr);
    }
  }
  if (!outerTxQuery && result?.newRestoId) {
    (async () => {
      try {
        const rRows = await query('SELECT name, owner_email, email_verified, phone, plan_tier, slug, trial_ends_at FROM restaurants WHERE id = $1 LIMIT 1', [result.newRestoId]);
        const rInfo = rRows?.[0];
        if (!rInfo) return;
        const daysLeft = rInfo.trial_ends_at
          ? Math.max(0, Math.ceil((new Date(rInfo.trial_ends_at).getTime() - Date.now()) / 86400000))
          : 0;
        if (rInfo.owner_email) {
          await sendWelcomeEmail({
            to: rInfo.owner_email,
            businessName: rInfo.name,
            slug: rInfo.slug || result.cleanSlug,
            trialDays: daysLeft
          });
          if (Number(rInfo.email_verified) !== 1) {
            await issueOwnerEmailVerification({
              restaurantId: result.newRestoId,
              email: rInfo.owner_email,
              businessName: rInfo.name,
              appBaseUrl: getAppBaseUrl(req)
            }).catch(() => {});
          }
        }
        await sendNewSignupAlertEmail({
          businessName: rInfo.name,
          slug: rInfo.slug || result.cleanSlug,
          ownerEmail: rInfo.owner_email,
          phone: rInfo.phone,
          planTier: rInfo.plan_tier
        });
      } catch (wErr) {
        console.warn('[EMAIL] Welcome email warning:', wErr?.message || wErr);
      }
    })();
  }
  return result;
}

// ALL /api/payment/register-return - Cashfree subscription return callback for pre-registration (supports GET & POST)
router.all('/register-return', registrationRateLimiter, async (req, res) => {
  const reg_id = req.query.reg_id || req.body?.reg_id || req.query.reg_token || req.body?.reg_token;
  const inputSubId = req.query.subscription_id || req.query.sub_id || req.body?.subscription_id || req.body?.sub_id || req.query.order_id || req.body?.order_id;
  const baseUrl = getAppBaseUrl(req);
  const isSuperAdminOrigin = typeof reg_id === 'string' && reg_id.startsWith('reg_sa_');

  console.log('[REGISTRATION] Received callback. Method:', req.method, 'reg_id:', reg_id, 'isSuperAdmin:', isSuperAdminOrigin);

  if (!reg_id) {
    if (isSuperAdminOrigin) {
      return res.redirect(`${baseUrl}/superadmin?tab=tenants&error=${encodeURIComponent('Invalid or expired registration session')}`);
    }
    return res.redirect(`${baseUrl}/register?error=Invalid registration session`);
  }

  try {
    const result = await finalizePendingRegistration(reg_id, inputSubId);

    if (isSuperAdminOrigin) {
      return res.redirect(`${baseUrl}/superadmin?tab=tenants&created=${encodeURIComponent(result.cleanSlug)}&msg=${encodeURIComponent(`Business '${result.cleanSlug}' provisioned successfully with Cashfree mandate!`)}`);
    }

    if (result.is_suspended || !result.can_claim_auth_code) {
      return res.redirect(`${baseUrl}/${result.cleanSlug}/admin/login?slug=${encodeURIComponent(result.cleanSlug)}`);
    }

    // Atomically mark this registration session's auto-login grant as CLAIMED so repeat replays never mint new passwordless sessions
    const claimRows = await query(
      "UPDATE pending_registrations SET created_jwt = 'CLAIMED' WHERE id = $1 AND created_jwt != 'CLAIMED' RETURNING id",
      [reg_id]
    );
    if (!claimRows || claimRows.length === 0) {
      return res.redirect(`${baseUrl}/${result.cleanSlug}/admin/login?slug=${encodeURIComponent(result.cleanSlug)}`);
    }

    const authCode = await createOneTimeAuthCode({
      restaurant_id: result.newRestoId,
      username: result.username,
      slug: result.cleanSlug
    });

    res.redirect(`${baseUrl}/${result.cleanSlug}/admin?code=${encodeURIComponent(authCode)}&slug=${encodeURIComponent(result.cleanSlug)}`);
  } catch (err) {
    console.error('[REGISTRATION] verification failed:', err.message);
    const rawMsg = String(err.message || '');
    const isKnownSafeMsg = /expired or invalid|not authorized|mismatch|already registered|already taken|corrupted/i.test(rawMsg);
    const safeErr = isKnownSafeMsg ? rawMsg : 'Failed to complete registration verification.';
    if (isSuperAdminOrigin) {
      return res.redirect(`${baseUrl}/superadmin?tab=tenants&error=${encodeURIComponent(safeErr)}`);
    }
    res.redirect(`${baseUrl}/register?error=${encodeURIComponent(safeErr)}`);
  }
});

async function resolveValidSaasCoupon(rawCode, basePrice) {
  await ensureSaasCouponsTable();
  const cleanCode = String(rawCode || '').trim().toUpperCase();
  if (!cleanCode) return { error: 'Please enter a coupon code.' };
  const rows = await query('SELECT * FROM saas_coupons WHERE UPPER(code) = $1 LIMIT 1', [cleanCode]);
  const coupon = rows?.[0];
  if (!coupon || Number(coupon.is_active) === 0 || coupon.is_active === false) {
    return { error: 'Invalid or inactive coupon code.' };
  }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
    return { error: 'This coupon has expired.' };
  }
  const maxUses = Number(coupon.max_uses || 0);
  const usedCount = Number(coupon.used_count || 0);
  if (maxUses > 0 && usedCount >= maxUses) {
    return { error: 'This coupon has reached its maximum usage limit.' };
  }
  const dVal = Number(coupon.discount_value || 0);
  const rawDiscount = coupon.discount_type === 'flat'
    ? dVal
    : Math.round((Number(basePrice) * dVal) / 100);
  const discountAmount = Math.max(0, Math.min(Number(basePrice) - 1, Math.round(rawDiscount)));
  const finalPrice = Math.max(1, Number(basePrice) - discountAmount);
  return {
    coupon,
    code: coupon.code,
    discount_type: coupon.discount_type,
    discount_value: dVal,
    discount_amount: discountAmount,
    final_price: finalPrice
  };
}

// POST /api/payment/validate-coupon - Preview discounted SaaS plan price before checkout
router.post('/validate-coupon', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const planKey = String(req.body?.plan_tier || 'pro').trim().toLowerCase();
    const billingCycle = String(req.body?.billing_cycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
    const planRows = await query('SELECT key, price, yearly_price, name FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [planKey]);
    if (!planRows || planRows.length === 0) {
      return res.status(400).json({ valid: false, error: 'Selected plan not found.' });
    }
    const restoRows = req.user?.restaurant_id
      ? await query('SELECT plan_tier, plan_price, custom_plan_price FROM restaurants WHERE id = $1 LIMIT 1', [req.user.restaurant_id])
      : [];
    const monthlyBase = resolveEffectiveMonthlyPrice(restoRows[0] || {}, planRows[0], planKey);
    const basePrice = billingCycle === 'yearly' ? resolveEffectiveYearlyPrice(restoRows[0] || {}, planRows[0], planKey) : monthlyBase;
    const result = await resolveValidSaasCoupon(req.body?.code, basePrice);
    if (result.error) {
      return res.status(400).json({ valid: false, error: result.error });
    }
    return res.json({
      valid: true,
      code: result.code,
      discount_type: result.discount_type,
      discount_value: result.discount_value,
      original_price: basePrice,
      discount_amount: result.discount_amount,
      final_price: result.final_price
    });
  } catch (err) {
    return res.status(500).json({ valid: false, error: 'Failed to validate coupon.' });
  }
});

// ==========================================
// 1. CREATE CASHFREE SANDBOX SUBSCRIPTION
// ==========================================
const handleCreateSubscription = async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const { plan_tier, return_url, coupon_code, billing_cycle } = req.body;
    const billingCycle = String(billing_cycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
    if (billingCycle === 'yearly') {
      return res.status(400).json({
        error: 'YEARLY_ONE_TIME_ONLY',
        message: 'Yearly plans use one-time payment checkout (no AutoPay mandate). Please use /api/payment/create-renewal-order.'
      });
    }
    const requestedPlanKey = (plan_tier || 'pro').toLowerCase().trim();

    // Fetch Restaurant & existing sub details first to validate vertical & VIP status
    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [targetRestoId]);
    const resto = restoRows[0];
    if (!resto) {
      return res.status(404).json({ error: 'Restaurant account not found.' });
    }

    const existingActiveSubRows = await query(`
      SELECT * FROM subscriptions
      WHERE restaurant_id = $1
      ORDER BY ${SUBSCRIPTION_PRIORITY_ORDER}
      LIMIT 1
    `, [targetRestoId]);
    const existingSub = existingActiveSubRows[0] || null;

    if (isAuthoritativeComplimentaryTenant(resto, existingSub)) {
      return res.status(403).json({
        error: 'COMPLIMENTARY_VIP_MANAGED',
        message: 'Complimentary VIP accounts are managed by TouchQR Super Admin and do not require self-serve payment setup.'
      });
    }

    // 1. Authoritative Plan Resolution from Database saas_plans Table (reject unknown/inactive plans)
    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [requestedPlanKey]);
    const dbPlan = planRows[0];
    if (!dbPlan || dbPlan.is_active === 0 || dbPlan.is_active === false) {
      return res.status(400).json({
        error: 'invalid_plan',
        message: `Plan '${requestedPlanKey}' is invalid or currently unavailable.`
      });
    }

    // 🛡️ Industry Vertical Validation
    const subProfile = resolveBusinessProfile(resto || {});
    const tenantIndustry = subProfile.service_model === 'hotel' ? 'hotel' : (subProfile.service_model === 'cinema' ? 'cinema' : 'restaurant');
    const planIndustry = String(dbPlan.industry || 'restaurant').toLowerCase();
    if (planIndustry !== tenantIndustry) {
      return res.status(403).json({
        error: 'industry_mismatch',
        message: `Plan '${dbPlan.name}' belongs to the ${planIndustry} industry and cannot be used for your ${tenantIndustry} account.`
      });
    }

    const monthlyOriginalPrice = resolveEffectiveMonthlyPrice(resto, dbPlan, requestedPlanKey);
    const originalPrice = billingCycle === 'yearly' ? resolveEffectiveYearlyPrice(resto, dbPlan, requestedPlanKey) : monthlyOriginalPrice;
    let appliedCoupon = null;
    let checkoutPrice = originalPrice;
    if (coupon_code && String(coupon_code).trim()) {
      const cRes = await resolveValidSaasCoupon(coupon_code, originalPrice);
      if (cRes.error) {
        return res.status(400).json({ error: 'INVALID_COUPON', message: cRes.error });
      }
      appliedCoupon = cRes;
      checkoutPrice = cRes.final_price;
    }

    // Validate client-supplied return_url against trusted origins; default to backend callback
    const defaultReturnUrl = `${getAppBaseUrl(req)}/api/payment/subscription-return`;
    let safeReturnUrl = defaultReturnUrl;
    if (return_url) {
      const allowed = await isAllowedClientReturnUrl(return_url, req);
      if (!allowed) {
        return res.status(400).json({
          error: 'INVALID_RETURN_URL',
          message: 'Provided return_url is not an authorized origin.'
        });
      }
      safeReturnUrl = return_url.trim();
    }

    // Align first charge time cleanly: Cashfree requires subscription_first_charge_time >= next calendar day (+24h).
    // Preserve any active remaining trial OR paid yearly period so switching Yearly -> Monthly AutoPay never double-charges early!
    const candidateTrialEnd = parseFlexibleDate(existingSub?.trial_end || resto.trial_ends_at);
    const candidatePlanEnd = parseFlexibleDate(resto.plan_expires_at || existingSub?.current_period_end);
    const candidateFutureDate = (() => {
      const tMs = candidateTrialEnd ? candidateTrialEnd.getTime() : 0;
      const pMs = candidatePlanEnd ? candidatePlanEnd.getTime() : 0;
      if (tMs >= pMs && candidateTrialEnd) return candidateTrialEnd;
      if (pMs > tMs && candidatePlanEnd) return candidatePlanEnd;
      return candidateTrialEnd || candidatePlanEnd || null;
    })();
    const nowMs = Date.now();
    const minCashfreeChargeMs = nowMs + 25 * 60 * 60 * 1000;
    const trialEndISO = (candidateFutureDate && candidateFutureDate.getTime() > minCashfreeChargeMs)
      ? candidateFutureDate.toISOString()
      : new Date(minCashfreeChargeMs).toISOString();

    // 2. Call Cashfree Sandbox Client Service
    const cfResult = await createCashfreeSubscriptionSession({
      restaurantId: targetRestoId,
      planKey: dbPlan.key,
      planName: dbPlan.name,
      planPrice: checkoutPrice,
      trialEndISO,
      customerName: resto.name,
      customerPhone: resto.phone,
      customerEmail: resto.owner_email || undefined,
      returnUrl: safeReturnUrl,
      billingCycle
    });

    if (!cfResult.configured) {
      return res.status(200).json({
        success: false,
        configured: false,
        error: 'CASHFREE_SANDBOX_CREDENTIALS_MISSING',
        message: 'Cashfree Sandbox API keys (CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET) are not configured in backend environment.'
      });
    }

    if (!cfResult.success) {
      return res.status(400).json({
        success: false,
        configured: true,
        error: cfResult.error || 'CASHFREE_CREATION_FAILED',
        message: cfResult.message || 'Failed to create Cashfree Sandbox subscription.'
      });
    }

    if (appliedCoupon?.coupon?.id) {
      await query(
        'UPDATE saas_coupons SET used_count = COALESCE(used_count, 0) + 1 WHERE id = $1 AND (COALESCE(max_uses, 0) = 0 OR COALESCE(used_count, 0) < max_uses)',
        [appliedCoupon.coupon.id]
      ).catch(() => {});
    }

    // 4. Store/Update Real Gateway Identifiers in Database `subscriptions` Table
    const nowISO = new Date().toISOString();
    const existingSubRows = await query(`
      SELECT id FROM subscriptions 
      WHERE restaurant_id = $1 AND gateway = 'cashfree' AND status = 'pending'
      ORDER BY id DESC LIMIT 1
    `, [targetRestoId]);

    if (existingSubRows && existingSubRows.length > 0) {
      await query(`
        UPDATE subscriptions 
        SET gateway_subscription_id = $1, gateway_customer_id = $2, plan_id = $3, amount = $4, billing_cycle = $5
        WHERE id = $6
      `, [cfResult.subscription_id, cfResult.customer_id, dbPlan.id || 2, checkoutPrice, billingCycle, existingSubRows[0].id]);
    } else {
      await query(`
        INSERT INTO subscriptions (
          restaurant_id, plan_id, gateway, gateway_subscription_id, gateway_customer_id, status, amount, currency, billing_cycle, trial_start
        ) VALUES ($1, $2, 'cashfree', $3, $4, 'pending', $5, 'INR', $6, $7)
      `, [
        targetRestoId,
        dbPlan.id || 2,
        cfResult.subscription_id,
        cfResult.customer_id,
        checkoutPrice,
        billingCycle,
        nowISO
      ]);
    }

    // Only mark restaurant mandate as 'pending' if there isn't already an active, one_time paid, or admin_granted record on file
    await query(`
      UPDATE restaurants
      SET mandate_id = $1, mandate_status = 'pending'
      WHERE id = $2 AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'one_time'))
    `, [cfResult.subscription_id, targetRestoId]);
    clearSubStatusCache(targetRestoId);

    await logPaymentAudit(targetRestoId, 'CASHFREE_SANDBOX_SUB_CREATED', {
      subscription_id: cfResult.subscription_id,
      customer_id: cfResult.customer_id,
      plan_key: dbPlan.key,
      amount: checkoutPrice,
      billing_cycle: billingCycle
    });

    res.json({
      success: true,
      configured: true,
      subscription_id: cfResult.subscription_id,
      subscription_session_id: cfResult.subscription_session_id,
      customer_id: cfResult.customer_id,
      auth_link: cfResult.auth_link,
      subscription_status: cfResult.subscription_status || 'INITIALIZED',
      is_sandbox: cfResult.is_sandbox,
      environment: cfResult.environment || (cfResult.is_sandbox ? 'sandbox' : 'production'),
      plan: {
        id: dbPlan.id,
        key: dbPlan.key,
        name: dbPlan.name,
        price: Number(dbPlan.price)
      },
      message: 'Cashfree subscription session created successfully.'
    });
  } catch (err) {
    console.error('Create Cashfree subscription error:', err);
    res.status(500).json({ error: 'Internal server error while creating subscription' });
  }
};

router.post('/create-subscription', authenticateToken, requireOwnerRole, handleCreateSubscription);
router.post('/create-mandate', authenticateToken, requireOwnerRole, handleCreateSubscription);

async function activateAuthorizedSubscription({ restoId, restoRecord, subscriptionId, isMandateActive, nextScheduleDate, subTrialEnd }) {
  const mandateStatus = isMandateActive ? 'active' : 'bank_approval_pending';
  const autoDebit = isMandateActive ? 1 : 0;
  const trialAlreadyEnded = Boolean(
    restoRecord?.trial_ends_at && new Date(restoRecord.trial_ends_at).getTime() <= Date.now()
  );
  const currentPlanExp = restoRecord?.plan_expires_at ? new Date(restoRecord.plan_expires_at).getTime() : 0;
  const isOneTimeSwitch = String(restoRecord?.mandate_status || '').toLowerCase() === 'one_time';
  const shouldExtendExpiry = !currentPlanExp || currentPlanExp <= Date.now();
  const needsRenewalActivation = Boolean(
    isMandateActive && (!restoRecord?.active || trialAlreadyEnded || shouldExtendExpiry)
  );
  const nextExpiresIso = nextScheduleDate
    ? new Date(nextScheduleDate).toISOString()
    : new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const rawNextSubStatus = resolveAuthorizedSubStatus(
    subTrialEnd || restoRecord?.trial_ends_at,
    restoRecord?.plan_expires_at
  );
  const nextSubStatus = (isOneTimeSwitch && isMandateActive)
    ? 'active'
    : (rawNextSubStatus === 'trialing' && needsRenewalActivation ? 'active' : rawNextSubStatus);
  const preservedPeriodEnd = (isOneTimeSwitch && !shouldExtendExpiry && restoRecord?.plan_expires_at)
    ? restoRecord.plan_expires_at
    : null;

  if (needsRenewalActivation) {
    await query(`
      UPDATE restaurants
      SET mandate_id = $1,
          mandate_status = $2,
          auto_debit_enabled = $3,
          active = true,
          subscription_type = 'PAID',
          plan_expires_at = CASE WHEN $6::boolean THEN $5 ELSE plan_expires_at END
      WHERE id = $4 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')
    `, [subscriptionId, mandateStatus, autoDebit, restoId, nextExpiresIso, shouldExtendExpiry]);
  } else {
    await query(`
      UPDATE restaurants SET mandate_id = $1, mandate_status = $2, auto_debit_enabled = $3 WHERE id = $4 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')
    `, [subscriptionId, mandateStatus, autoDebit, restoId]);
  }

  await query(`
    UPDATE subscriptions
    SET status = $1,
        auto_renew = CASE WHEN $4 = 1 THEN 1 ELSE auto_renew END,
        cancel_requested_at = CASE WHEN $4 = 1 THEN NULL ELSE cancel_requested_at END,
        current_period_end = COALESCE($5, current_period_end),
        updated_at = CURRENT_TIMESTAMP
    WHERE restaurant_id = $2 AND gateway_subscription_id = $3 AND status IN ('pending', 'initialized', 'expired')
  `, [nextSubStatus, restoId, subscriptionId, autoDebit, preservedPeriodEnd]);

  // Supersede prior non-VIP active/trialing rows (e.g. previous one_time yearly or replaced mandate)
  // only once the new mandate is confirmed ACTIVE so a single authoritative active row remains.
  if (isMandateActive) {
    await query(`
      UPDATE subscriptions
      SET status = 'cancelled',
          auto_renew = 0,
          cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP),
          updated_at = CURRENT_TIMESTAMP
      WHERE restaurant_id = $1
        AND (gateway_subscription_id IS NULL OR gateway_subscription_id != $2)
        AND UPPER(COALESCE(subscription_type, 'PAID')) != 'ADMIN_GRANTED'
        AND LOWER(COALESCE(gateway, '')) != 'admin_granted'
        AND status IN ('active', 'trialing', 'paused', 'payment_failed')
    `, [restoId, subscriptionId]);
  }

  return { mandateStatus, nextSubStatus, needsRenewalActivation };
}

// ==========================================
// 2. SERVER-SIDE SUBSCRIPTION VERIFICATION
// ==========================================
const handleVerifySubscription = async (req, res) => {
  try {
    const restoId = req.user?.restaurant_id;
    const subscriptionId = (req.query.subscription_id || req.body?.subscription_id || '').trim();

    if (!restoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    if (!subscriptionId) {
      return res.status(400).json({ error: 'subscription_id parameter is required' });
    }

    // 1. Authoritative Local Record Check: verify that subscriptionId belongs strictly to this restaurant!
    const subRows = await query(
      'SELECT id, gateway_subscription_id, gateway_customer_id, status, trial_end FROM subscriptions WHERE restaurant_id = $1 AND gateway_subscription_id = $2',
      [restoId, subscriptionId]
    );

    const restoRows = await query(
      'SELECT id, active, mandate_id, trial_ends_at, plan_expires_at, mandate_status, subscription_type FROM restaurants WHERE id = $1',
      [restoId]
    );
    const restoRecord = restoRows?.[0] || {};

    const isOwnedByResto = (subRows && subRows.length > 0) || (restoRecord.mandate_id === subscriptionId);
    if (!isOwnedByResto) {
      console.warn(`[VERIFY-SUB] Cross-tenant access attempt rejected: Restaurant ${restoId} attempted to verify unowned subscription ${subscriptionId}`);
      return res.status(403).json({
        error: 'SUBSCRIPTION_OWNERSHIP_MISMATCH',
        message: 'The requested subscription does not belong to this restaurant.'
      });
    }

    // 2. Fetch Cashfree Subscription Status server-side
    const cfStatus = await fetchCashfreeSubscriptionStatus(subscriptionId);
    if (!cfStatus.success) {
      return res.status(400).json({
        success: false,
        error: cfStatus.error || 'CASHFREE_VERIFY_FAILED',
        message: cfStatus.message || 'Unable to verify subscription status with gateway.'
      });
    }

    // 3. Verify Cashfree customer identity (supports both cust_<restoId> and pre-reg stored gateway_customer_id)
    const expectedCustomerIds = [
      `cust_${restoId}`,
      subRows?.[0]?.gateway_customer_id
    ].filter(Boolean);
    const cfCustomerId = cfStatus.customer_details?.customer_id;
    if (cfCustomerId && !expectedCustomerIds.includes(cfCustomerId)) {
      console.warn(`[VERIFY-SUB] Cashfree customer ID mismatch: Expected one of ${expectedCustomerIds.join(', ')}, got ${cfCustomerId}`);
      return res.status(403).json({
        error: 'TENANT_MISMATCH',
        message: 'The payment gateway customer details do not match your restaurant identity.'
      });
    }

    const subStatus = (cfStatus.subscription_status || cfStatus.status || '').toUpperCase();
    const isMandateActive = subStatus === 'ACTIVE' || subStatus === 'COMPLETED';
    const isApprovalPending = subStatus === 'BANK_APPROVAL_PENDING';
    const isTerminalFailure = ['FAILED', 'REJECTED', 'CANCELLED'].includes(subStatus);
    const isAuthorized = isMandateActive || isApprovalPending;

    const nextPendingSubStatus = resolveAuthorizedSubStatus(
      subRows?.[0]?.trial_end || restoRecord.trial_ends_at,
      restoRecord.plan_expires_at
    );

    if (isMandateActive || isApprovalPending) {
      await activateAuthorizedSubscription({
        restoId,
        restoRecord,
        subscriptionId,
        isMandateActive,
        nextScheduleDate: cfStatus.next_schedule_date,
        subTrialEnd: subRows?.[0]?.trial_end
      });

      await logPaymentAudit(restoId, isMandateActive ? 'CASHFREE_SANDBOX_SUB_VERIFIED' : 'CASHFREE_SANDBOX_SUB_PENDING_APPROVAL', {
        subscription_id: subscriptionId,
        status: cfStatus.subscription_status
      });
    } else if (isTerminalFailure) {
      // Fix F-02: Explicitly record terminal failure and disable auto debit while strictly preserving active, one_time, VIP, and trial_ends_at
      await query(`
        UPDATE restaurants SET mandate_status = 'failed', auto_debit_enabled = 0 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'one_time'))
      `, [restoId]);

      await query(`
        UPDATE subscriptions SET status = 'payment_failed', updated_at = CURRENT_TIMESTAMP WHERE restaurant_id = $1 AND gateway_subscription_id = $2 AND status IN ('pending', 'initialized')
      `, [restoId, subscriptionId]);

      await logPaymentAudit(restoId, 'CASHFREE_SUB_TERMINAL_FAILURE', {
        subscription_id: subscriptionId,
        status: cfStatus.subscription_status
      });
    } else {
      // Unknown or unhandled status: do not mark mandate active; log notice and fail closed
      console.warn(`[VERIFY-SUB] Unhandled or unknown subscription status '${subStatus}' for restaurant ${restoId}. Entitlement not granted.`);
    }

    clearSubStatusCache(restoId);

    const normalizedMandateStatus = isMandateActive
      ? 'active'
      : (isApprovalPending
        ? 'bank_approval_pending'
        : (isTerminalFailure ? 'failed' : (subStatus ? 'unknown' : 'pending')));

    const safeDetails = {
      subscription_id: cfStatus.subscription_id || subscriptionId,
      subscription_status: cfStatus.subscription_status || subStatus,
      next_schedule_date: cfStatus.next_schedule_date || null,
      customer_id: cfStatus.customer_details?.customer_id || null
    };

    res.json({
      success: true,
      subscription_id: subscriptionId,
      subscription_status: cfStatus.subscription_status,
      authorized: isAuthorized,
      mandate_status: normalizedMandateStatus,
      details: safeDetails
    });
  } catch (err) {
    console.error('Verify subscription error:', err);
    res.status(500).json({ error: 'Failed to verify subscription status' });
  }
};

router.get('/verify-subscription', authenticateToken, requireOwnerRole, handleVerifySubscription);
router.post('/verify-subscription', authenticateToken, requireOwnerRole, handleVerifySubscription);

// ==========================================
// 2B. INSTANT FULL-AMOUNT RENEWAL ORDER (No ₹1 delay for expired/returning accounts)
// ==========================================
router.post('/create-renewal-order', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const { plan_tier, coupon_code, billing_cycle } = req.body || {};
    const billingCycle = String(billing_cycle || 'monthly').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
    const requestedPlanKey = (plan_tier || 'pro').toLowerCase().trim();

    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1', [targetRestoId]);
    const resto = restoRows[0];
    if (!resto) {
      return res.status(404).json({ error: 'Restaurant account not found.' });
    }

    const existingSubRows = await query(
      `SELECT * FROM subscriptions WHERE restaurant_id = $1 ORDER BY ${SUBSCRIPTION_PRIORITY_ORDER} LIMIT 1`,
      [targetRestoId]
    );
    if (isAuthoritativeComplimentaryTenant(resto, existingSubRows[0] || null)) {
      return res.status(403).json({
        error: 'COMPLIMENTARY_VIP_MANAGED',
        message: 'Complimentary VIP accounts are managed by TouchQR Super Admin.'
      });
    }

    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [requestedPlanKey]);
    const dbPlan = planRows[0];
    if (!dbPlan || dbPlan.is_active === 0 || dbPlan.is_active === false) {
      return res.status(400).json({ error: 'invalid_plan', message: `Plan '${requestedPlanKey}' is invalid or unavailable.` });
    }

    const subProfile = resolveBusinessProfile(resto || {});
    const tenantIndustry = subProfile.service_model === 'hotel' ? 'hotel' : (subProfile.service_model === 'cinema' ? 'cinema' : 'restaurant');
    const planIndustry = String(dbPlan.industry || 'restaurant').toLowerCase();
    if (planIndustry !== tenantIndustry) {
      return res.status(403).json({
        error: 'industry_mismatch',
        message: `Plan '${dbPlan.name}' belongs to the ${planIndustry} industry.`
      });
    }

    const monthlyOriginalPrice = resolveEffectiveMonthlyPrice(resto, dbPlan, requestedPlanKey);
    const originalPrice = billingCycle === 'yearly' ? resolveEffectiveYearlyPrice(resto, dbPlan, requestedPlanKey) : monthlyOriginalPrice;
    let checkoutPrice = originalPrice;
    let appliedRenewalCoupon = null;
    if (coupon_code && String(coupon_code).trim()) {
      const cRes = await resolveValidSaasCoupon(coupon_code, originalPrice);
      if (cRes.error) {
        return res.status(400).json({ error: 'INVALID_COUPON', message: cRes.error });
      }
      appliedRenewalCoupon = cRes;
      checkoutPrice = cRes.final_price;
    }

    if (checkoutPrice <= 0) {
      return res.status(400).json({ error: 'INVALID_AMOUNT', message: 'Renewal amount must be greater than ₹0.' });
    }

    const orderId = `ren_${targetRestoId}_${Date.now()}`;
    const returnUrl = `${getAppBaseUrl(req)}/billing?renewal_order_id=${encodeURIComponent(orderId)}`;
    const cfRes = await createCashfreeOrderSession({
      orderId,
      orderAmount: checkoutPrice,
      customerId: `cust_${targetRestoId}`,
      customerName: resto.owner_name || resto.name || 'Restaurant Owner',
      customerPhone: resto.phone || '9999999999',
      customerEmail: resto.owner_email || 'owner@touchqr.in',
      returnUrl,
      orderNote: `TouchQR ${dbPlan.name} (${billingCycle}) Renewal`
    });

    if (!cfRes.success || !cfRes.payment_session_id) {
      return res.status(400).json({
        success: false,
        error: cfRes.error || 'CASHFREE_ORDER_CREATE_ERROR',
        message: cfRes.message || 'Unable to create Cashfree payment order.'
      });
    }

    if (appliedRenewalCoupon?.coupon?.id) {
      await query(
        'UPDATE saas_coupons SET used_count = COALESCE(used_count, 0) + 1 WHERE id = $1 AND (COALESCE(max_uses, 0) = 0 OR COALESCE(used_count, 0) < max_uses)',
        [appliedRenewalCoupon.coupon.id]
      ).catch(() => {});
    }

    const paymentTypeTag = `renewal:${dbPlan.key}:${billingCycle}`.slice(0, 50);
    await query(
      `INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type)
       VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'pending', $5)`,
      [targetRestoId, existingSubRows[0]?.id || null, orderId, checkoutPrice, paymentTypeTag]
    );

    return res.json({
      success: true,
      mode: 'instant_order',
      order_id: orderId,
      payment_session_id: cfRes.payment_session_id,
      amount: checkoutPrice,
      plan_tier: dbPlan.key,
      billing_cycle: billingCycle,
      environment: cfRes.environment,
      is_sandbox: cfRes.is_sandbox
    });
  } catch (err) {
    console.error('Create renewal order error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to initiate renewal payment.' });
  }
});

async function cancelPreviousCashfreeMandateSafe(restoId, prevSubId, newOrderId) {
  if (!prevSubId || typeof prevSubId !== 'string') return { cancelled: false, reason: 'none' };
  const cleanId = prevSubId.trim();
  if (!cleanId || cleanId.startsWith('yr_') || cleanId.startsWith('ren_')) {
    return { cancelled: false, reason: 'not_recurring' };
  }
  try {
    const cfConfig = await getCashfreeConfigAsync();
    if (!cfConfig.isConfigured) {
      await logPaymentAudit(restoId, 'CASHFREE_OLD_MANDATE_AUTO_CANCEL_SKIPPED', {
        previous_subscription_id: cleanId,
        new_yearly_order_id: newOrderId,
        reason: 'gateway_not_configured'
      });
      return { cancelled: false, reason: 'not_configured' };
    }
    const cancelUrl = `${cfConfig.baseUrl}/subscriptions/${encodeURIComponent(cleanId)}/cancel`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let cfRes = null;
    let cfData = {};
    try {
      cfRes = await fetch(cancelUrl, {
        method: 'POST',
        headers: {
          'x-api-version': cfConfig.apiVersion,
          'x-client-id': cfConfig.clientId,
          'x-client-secret': cfConfig.clientSecret,
          'Content-Type': 'application/json'
        },
        signal: controller.signal
      });
      cfData = await cfRes.json().catch(() => ({}));
    } finally {
      clearTimeout(timer);
    }
    const cfStatusUpper = String(cfData.subscription_status || '').toUpperCase();
    if (cfRes.ok || cfStatusUpper === 'CANCELLED' || cfRes.status === 404) {
      await logPaymentAudit(restoId, 'CASHFREE_OLD_MANDATE_AUTO_CANCELLED_ON_YEARLY_SWITCH', {
        previous_subscription_id: cleanId,
        new_yearly_order_id: newOrderId,
        http_status: cfRes.status,
        subscription_status: cfStatusUpper || 'CANCELLED'
      });
      return { cancelled: true, subscription_id: cleanId };
    }
    await logPaymentAudit(restoId, 'CASHFREE_OLD_MANDATE_AUTO_CANCEL_FAILED', {
      previous_subscription_id: cleanId,
      new_yearly_order_id: newOrderId,
      http_status: cfRes.status,
      response: cfData
    });
    return { cancelled: false, reason: 'gateway_rejected', status: cfRes.status };
  } catch (err) {
    console.warn('[Yearly Switch] Old Cashfree mandate cancel warning:', err?.message || err);
    await logPaymentAudit(restoId, 'CASHFREE_OLD_MANDATE_AUTO_CANCEL_FAILED', {
      previous_subscription_id: cleanId,
      new_yearly_order_id: newOrderId,
      error: err?.message || String(err)
    }).catch(() => {});
    return { cancelled: false, reason: 'network_error' };
  }
}

async function applyPaidRenewalOrder({ orderId, cfOrder, payRow, q = query }) {
  const restoId = payRow.restaurant_id;
  // Parse renewal:<planKey>:<billingCycle>
  const parts = String(payRow.payment_type || '').split(':');
  const planKey = parts[1] || 'pro';
  const billingCycle = parts[2] === 'yearly' ? 'yearly' : 'monthly';
  const addDays = billingCycle === 'yearly' ? 365 : 30;

  const expectedAmt = Number(payRow.amount || 0);
  if (cfOrder?.order_amount !== undefined && cfOrder?.order_amount !== null && expectedAmt > 0) {
    const paidAmt = Number(cfOrder.order_amount);
    if (Number.isFinite(paidAmt) && paidAmt < expectedAmt - 0.5) {
      await logPaymentAudit(restoId, 'RENEWAL_ORDER_AMOUNT_MISMATCH', { order_id: orderId, expected: expectedAmt, received: paidAmt }, q);
      return { applied: false, amount_mismatch: true, planKey, billingCycle };
    }
  }

  const restoRows = await q('SELECT * FROM restaurants WHERE id = $1', [restoId]);
  const resto = restoRows[0];
  const currentExpMs = resto?.plan_expires_at ? new Date(resto.plan_expires_at).getTime() : 0;
  const baseMs = Math.max(Date.now(), Number.isFinite(currentExpMs) ? currentExpMs : 0);
  const nextExpiresIso = new Date(baseMs + addDays * 86400 * 1000).toISOString();

  const updatedPay = await q(
    `UPDATE payments SET status = 'success', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND LOWER(COALESCE(status, '')) != 'success' RETURNING id`,
    [payRow.id]
  );

  if (!updatedPay || updatedPay.length === 0) {
    return { applied: false, already_processed: true, planKey, billingCycle, nextExpiresIso, resto };
  }

  const planRows = await q('SELECT id, name, price FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [planKey.toLowerCase()]);
  const dbPlan = planRows[0];
  const isSwitchingPlan = String(resto?.plan_tier || '').toLowerCase().trim() !== String(planKey || '').toLowerCase().trim();
  const effectiveMonthlyPrice = isSwitchingPlan
    ? Number(dbPlan?.price || payRow.amount || 499)
    : resolveEffectiveMonthlyPrice(resto, dbPlan, planKey);
  const finalPlanPrice = effectiveMonthlyPrice;
  const subAmount = Number(payRow.amount || finalPlanPrice);

  const prevMandateStatus = String(resto?.mandate_status || '').toLowerCase();
  let previousMandateIdToCancel = null;
  if (
    billingCycle === 'yearly' &&
    prevMandateStatus !== 'admin_granted' &&
    ['active', 'bank_approval_pending'].includes(prevMandateStatus) &&
    resto?.mandate_id &&
    !String(resto.mandate_id).startsWith('yr_') &&
    !String(resto.mandate_id).startsWith('ren_')
  ) {
    previousMandateIdToCancel = String(resto.mandate_id).trim();
  }

  await q(
    `UPDATE restaurants
     SET active = true,
         subscription_type = 'PAID',
         plan_tier = $1,
         plan_price = $2,
         plan_expires_at = $3,
         grace_period_expires_at = NULL,
         custom_plan_price = CASE WHEN $6::boolean THEN NULL ELSE custom_plan_price END,
         feature_overrides = CASE WHEN $6::boolean THEN NULL ELSE feature_overrides END,
         mandate_id = CASE WHEN $5 = 'yearly' THEN $7 ELSE mandate_id END,
         mandate_status = CASE
           WHEN mandate_status = 'admin_granted' THEN 'admin_granted'
           WHEN $5 = 'yearly' THEN 'one_time'
           ELSE mandate_status
         END,
         auto_debit_enabled = CASE
           WHEN $5 = 'yearly' THEN 0
           ELSE auto_debit_enabled
         END,
         trial_started_at = CASE WHEN $5 = 'yearly' THEN NULL ELSE trial_started_at END,
         trial_ends_at = CASE WHEN $5 = 'yearly' THEN NULL ELSE trial_ends_at END
     WHERE id = $4`,
    [planKey, finalPlanPrice, nextExpiresIso, restoId, billingCycle, isSwitchingPlan, orderId]
  );

  let updatedSubs = [];
  let activeSubId = null;
  if (payRow.subscription_id) {
    if (billingCycle === 'yearly' && !previousMandateIdToCancel && prevMandateStatus !== 'admin_granted') {
      const oldSubRows = await q('SELECT gateway, gateway_subscription_id FROM subscriptions WHERE restaurant_id = $1 AND id = $2 LIMIT 1', [restoId, payRow.subscription_id]);
      const oldGwId = oldSubRows?.[0]?.gateway_subscription_id ? String(oldSubRows[0].gateway_subscription_id).trim() : '';
      if (oldSubRows?.[0]?.gateway === 'cashfree' && oldGwId && !oldGwId.startsWith('yr_') && !oldGwId.startsWith('ren_')) {
        previousMandateIdToCancel = oldGwId;
      }
    }
    updatedSubs = await q(
      `UPDATE subscriptions
       SET status = 'active',
           plan_id = COALESCE($5, plan_id),
           amount = $6,
           billing_cycle = $4,
           grace_period_expires_at = NULL,
           gateway_subscription_id = CASE WHEN $4 = 'yearly' THEN $7 ELSE gateway_subscription_id END,
           auto_renew = CASE WHEN $4 = 'yearly' THEN 0 ELSE auto_renew END,
           cancel_requested_at = CASE WHEN $4 = 'yearly' THEN NULL ELSE cancel_requested_at END,
           trial_start = CASE WHEN $4 = 'yearly' THEN NULL ELSE trial_start END,
           trial_end = CASE WHEN $4 = 'yearly' THEN NULL ELSE trial_end END,
           current_period_start = CURRENT_TIMESTAMP,
           current_period_end = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE restaurant_id = $2 AND id = $3
       RETURNING id`,
      [nextExpiresIso, restoId, payRow.subscription_id, billingCycle, dbPlan?.id || null, subAmount, orderId]
    );
    if (updatedSubs && updatedSubs[0]?.id) activeSubId = updatedSubs[0].id;
  }
  if (!updatedSubs || updatedSubs.length === 0) {
    const latestSubRows = await q(
      `SELECT id, gateway, gateway_subscription_id FROM subscriptions WHERE restaurant_id = $1 ORDER BY ${SUBSCRIPTION_PRIORITY_ORDER} LIMIT 1`,
      [restoId]
    );
    if (latestSubRows && latestSubRows[0]?.id) {
      activeSubId = latestSubRows[0].id;
      if (billingCycle === 'yearly' && !previousMandateIdToCancel && prevMandateStatus !== 'admin_granted') {
        const oldGwId = latestSubRows[0]?.gateway_subscription_id ? String(latestSubRows[0].gateway_subscription_id).trim() : '';
        if (latestSubRows[0]?.gateway === 'cashfree' && oldGwId && !oldGwId.startsWith('yr_') && !oldGwId.startsWith('ren_')) {
          previousMandateIdToCancel = oldGwId;
        }
      }
      await q(
        `UPDATE subscriptions
         SET status = 'active',
             plan_id = COALESCE($5, plan_id),
             amount = $6,
             billing_cycle = $4,
             grace_period_expires_at = NULL,
             gateway_subscription_id = CASE WHEN $4 = 'yearly' THEN $7 ELSE gateway_subscription_id END,
             auto_renew = CASE WHEN $4 = 'yearly' THEN 0 ELSE auto_renew END,
             cancel_requested_at = CASE WHEN $4 = 'yearly' THEN NULL ELSE cancel_requested_at END,
             trial_start = CASE WHEN $4 = 'yearly' THEN NULL ELSE trial_start END,
             trial_end = CASE WHEN $4 = 'yearly' THEN NULL ELSE trial_end END,
             current_period_start = CURRENT_TIMESTAMP,
             current_period_end = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE restaurant_id = $2 AND id = $3`,
        [nextExpiresIso, restoId, latestSubRows[0].id, billingCycle, dbPlan?.id || null, subAmount, orderId]
      );
    } else {
      const insSubs = await q(
        `INSERT INTO subscriptions (
           restaurant_id, plan_id, gateway, gateway_subscription_id, gateway_customer_id,
           status, amount, currency, billing_cycle, auto_renew, trial_start, trial_end,
           current_period_start, current_period_end, subscription_type
         ) VALUES ($1, $2, 'cashfree', $3, $4, 'active', $5, 'INR', $6, $8, NULL, NULL, CURRENT_TIMESTAMP, $7, 'PAID')
         RETURNING id`,
        [restoId, dbPlan?.id || null, orderId, `cust_${restoId}`, subAmount, billingCycle, nextExpiresIso, billingCycle === 'yearly' ? 0 : 1]
      );
      if (insSubs && insSubs[0]?.id) activeSubId = insSubs[0].id;
    }
  }

  // When activating a yearly one-time purchase, supersede any other non-VIP active/trialing/paused rows
  // and capture an older Cashfree recurring mandate ID if not already queued for cancellation.
  if (billingCycle === 'yearly' && activeSubId) {
    if (!previousMandateIdToCancel && prevMandateStatus !== 'admin_granted') {
      const otherMandateRows = await q(
        `SELECT gateway_subscription_id FROM subscriptions
         WHERE restaurant_id = $1 AND id != $2
           AND LOWER(COALESCE(gateway, '')) = 'cashfree'
           AND UPPER(COALESCE(subscription_type, 'PAID')) != 'ADMIN_GRANTED'
           AND status IN ('active', 'trialing', 'paused', 'payment_failed')
         ORDER BY id DESC`,
        [restoId, activeSubId]
      );
      for (const om of (otherMandateRows || [])) {
        const omId = om?.gateway_subscription_id ? String(om.gateway_subscription_id).trim() : '';
        if (omId && !omId.startsWith('yr_') && !omId.startsWith('ren_')) {
          previousMandateIdToCancel = omId;
          break;
        }
      }
    }
    await q(
      `UPDATE subscriptions
       SET status = 'cancelled',
           auto_renew = 0,
           cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE restaurant_id = $1
         AND id != $2
         AND UPPER(COALESCE(subscription_type, 'PAID')) != 'ADMIN_GRANTED'
         AND LOWER(COALESCE(gateway, '')) != 'admin_granted'
         AND status IN ('active', 'trialing', 'paused', 'payment_failed')`,
      [restoId, activeSubId]
    );
  }

  await logPaymentAudit(restoId, 'CASHFREE_INSTANT_RENEWAL_PAID', {
    order_id: orderId,
    cf_order_id: cfOrder?.cf_order_id || null,
    amount: Number(payRow.amount || 0),
    plan_tier: planKey,
    billing_cycle: billingCycle,
    next_expires_at: nextExpiresIso
  }, q);

  clearSubStatusCache(restoId);

  return {
    applied: true,
    paymentId: payRow.id,
    resto,
    planName: dbPlan?.name || planKey.toUpperCase(),
    planKey,
    billingCycle,
    nextExpiresIso,
    amount: Number(payRow.amount || 0),
    cfOrderId: cfOrder?.cf_order_id || orderId,
    previousMandateIdToCancel
  };
}

const handleVerifyRenewalOrder = async (req, res) => {
  try {
    const restoId = req.user?.restaurant_id;
    const orderId = String(req.query?.order_id || req.body?.order_id || '').trim();
    if (!restoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }
    if (!orderId) {
      return res.status(400).json({ error: 'order_id parameter is required' });
    }

    const payRows = await query(
      'SELECT * FROM payments WHERE restaurant_id = $1 AND gateway_payment_id = $2 ORDER BY id DESC LIMIT 1',
      [restoId, orderId]
    );
    const payRow = payRows[0];
    if (!payRow) {
      return res.status(403).json({ error: 'UNAUTHORIZED_ORDER', message: 'The requested payment order does not belong to this restaurant.' });
    }

    if (String(payRow.status || '').toLowerCase() === 'success') {
      return res.json({ success: true, paid: true, already_processed: true, order_id: orderId, amount: Number(payRow.amount || 0) });
    }

    const cfOrder = await fetchCashfreeOrderStatus(orderId);
    if (!cfOrder.success) {
      return res.status(400).json({ success: false, paid: false, error: cfOrder.error, message: cfOrder.message });
    }

    const orderStatus = String(cfOrder.order_status || '').toUpperCase();
    if (orderStatus !== 'PAID') {
      return res.json({ success: true, paid: false, order_id: orderId, order_status: orderStatus });
    }

    const applied = await applyPaidRenewalOrder({ orderId, cfOrder, payRow, q: query });
    if (applied.amount_mismatch) {
      return res.status(400).json({ success: false, paid: false, error: 'AMOUNT_MISMATCH', message: 'Paid order amount does not match the plan amount.' });
    }

    if (applied.applied) {
      if (applied.previousMandateIdToCancel) {
        await cancelPreviousCashfreeMandateSafe(restoId, applied.previousMandateIdToCancel, orderId);
      }
      const refreshedPayRows = await query('SELECT * FROM payments WHERE id = $1 LIMIT 1', [applied.paymentId]);
      const createdInv = refreshedPayRows[0] ? await ensureInvoiceForPayment(refreshedPayRows[0]) : null;

      if (applied.resto?.owner_email) {
        sendPaymentSuccessEmail({
          to: applied.resto.owner_email,
          businessName: applied.resto.name,
          planName: applied.planName,
          amount: applied.amount,
          paymentId: applied.cfOrderId,
          nextBillingDate: applied.nextExpiresIso,
          invoiceNumber: createdInv?.invoice_number || '',
          receiptNumber: createdInv?.receipt_number || '',
          gstAmount: Number(createdInv?.gst_amount || 0)
        }).catch(() => {});
      }
    }

    return res.json({
      success: true,
      paid: true,
      order_id: orderId,
      amount: Number(payRow.amount || 0),
      plan_tier: applied.planKey,
      billing_cycle: applied.billingCycle,
      plan_expires_at: applied.nextExpiresIso
    });
  } catch (err) {
    console.error('Verify renewal order error:', err);
    return res.status(500).json({ success: false, message: 'Failed to verify renewal order.' });
  }
};

router.get('/verify-renewal-order', authenticateToken, requireOwnerRole, handleVerifyRenewalOrder);
router.post('/verify-renewal-order', authenticateToken, requireOwnerRole, handleVerifyRenewalOrder);

// Calendar-month date calculation helper (e.g. Jan 15 -> Feb 15, Jan 31 -> Feb 28)
function addCalendarMonth(date = new Date()) {
  const d = new Date(date);
  const targetMonth = d.getMonth() + 1;
  d.setMonth(targetMonth);
  if (d.getMonth() !== targetMonth % 12) {
    d.setDate(0);
  }
  return d.toISOString();
}

// ==========================================
// 3A. CASHFREE SUBSCRIPTION RETURN HANDLER
// Primary: POST (Cashfree sends form POST after mandate authorization)
// Secondary: GET (browser direct navigation / compatibility)
// ==========================================

/**
 * Shared handler logic for both POST and GET return from Cashfree.
 * Cashfree POSTs application/x-www-form-urlencoded after mandate authorization.
 * NEVER trusts the frontend — always verifies server-side via GET /pg/subscriptions/{id}
 */
const handleSubscriptionReturn = async (req, res) => {
  let appBase = 'https://touchqr.in';
  let baseRedirectUrl = 'https://touchqr.in/billing';

  try {
    console.log('[Cashfree Return] HTTP Method:', req.method);
    console.log('[Cashfree Return] Query Params:', req.query);
    console.log('[Cashfree Return] Body Fields:', req.body);

    appBase = getAppBaseUrl(req);
    baseRedirectUrl = `${appBase}/billing`;

    // 1. Read subscriptionId from POST body fields OR query parameters strictly
    const rawSubId =
      (req.body && (req.body.subscriptionId || req.body.subscription_id || req.body.subId || req.body.cf_subscription_id || req.body.sub_id)) ||
      req.query.subscription_id ||
      req.query.subscriptionId ||
      req.query.sub_id ||
      req.query.subId ||
      req.query.cf_subscription_id ||
      null;

    const subscriptionId = rawSubId ? String(rawSubId).trim() : null;

    // Strict rejection: NEVER use global database fallback (ORDER BY id DESC LIMIT 1)!
    if (!subscriptionId) {
      console.warn('[Cashfree Return] Rejected: Missing subscription ID in callback request.');
      return res.redirect(303, `${baseRedirectUrl}?verified=false&status=MISSING_SUBSCRIPTION_REFERENCE`);
    }

    console.log('[Cashfree Return] Processing return for subscription_id:', subscriptionId);

    // 2. Resolve target restaurant strictly by authoritative mapping in database
    const subRows = await query(
      'SELECT restaurant_id, gateway_customer_id, trial_end FROM subscriptions WHERE gateway_subscription_id = $1 ORDER BY id DESC LIMIT 1',
      [subscriptionId]
    );
    let restoId = subRows[0]?.restaurant_id || null;

    if (!restoId) {
      const restoRows = await query(
        'SELECT id FROM restaurants WHERE mandate_id = $1 LIMIT 1',
        [subscriptionId]
      );
      restoId = restoRows[0]?.id || null;
    }

    if (!restoId) {
      console.warn('[Cashfree Return] Rejected: Unmapped subscription reference:', subscriptionId);
      return res.redirect(303, `${baseRedirectUrl}?verified=false&status=UNMAPPED_SUBSCRIPTION`);
    }

    // 3. Fetch Cashfree Subscription Status server-side
    const cfStatus = await fetchCashfreeSubscriptionStatus(subscriptionId);
    const subStatus = (cfStatus.subscription_status || 'PENDING').toUpperCase();
    const isAuthorized = cfStatus.success && (subStatus === 'ACTIVE' || subStatus === 'BANK_APPROVAL_PENDING' || subStatus === 'COMPLETED');

    // 4. Verify tenant customer identity matches Cashfree record
    const cfCustomerId = cfStatus.customer_details?.customer_id;
    const expectedCustomerIds = [`cust_${restoId}`, subRows[0]?.gateway_customer_id].filter(Boolean);
    if (cfCustomerId && !expectedCustomerIds.includes(cfCustomerId)) {
      console.error('[Cashfree Return] Security Violation: Customer ID mismatch. Expected:', expectedCustomerIds, 'Received:', cfCustomerId);
      return res.redirect(303, `${baseRedirectUrl}?verified=false&status=TENANT_MISMATCH`);
    }

    const restoRows = await query('SELECT slug, active, mandate_status, trial_ends_at, plan_expires_at FROM restaurants WHERE id = $1', [restoId]);
    const restoSlug = restoRows[0]?.slug;

    if (isAuthorized) {
      const isMandateActive = (subStatus === 'ACTIVE' || subStatus === 'COMPLETED');
      const { mandateStatus } = await activateAuthorizedSubscription({
        restoId,
        restoRecord: restoRows[0],
        subscriptionId,
        isMandateActive,
        nextScheduleDate: cfStatus.next_schedule_date,
        subTrialEnd: subRows[0]?.trial_end
      });
      await logPaymentAudit(restoId, 'CASHFREE_RETURN_VERIFIED', {
        subscription_id: subscriptionId,
        status: subStatus,
        mandate_status: mandateStatus,
        via: req.method === 'POST' ? 'FORM_POST' : 'GET'
      });
      clearSubStatusCache(restoId);
      console.log(`[Cashfree Return] ✅ Mandate status set to '${mandateStatus}' for restaurant`, restoId, 'slug:', restoSlug);

      if (restoSlug) {
        return res.redirect(303, `${appBase}/${restoSlug}/admin?verified=true&status=${mandateStatus}`);
      }
      return res.redirect(303, `${baseRedirectUrl}?verified=true&status=${mandateStatus}`);
    }

    // Only transition mandate_status to 'failed' on explicit terminal failures (not user back-navigation PENDING/INITIALIZED)
    const isTerminalFailure = ['FAILED', 'REJECTED', 'CANCELLED', 'VOID'].includes(subStatus);
    console.warn('[Cashfree Return] Mandate NOT authorized. Status:', subStatus, 'restoId:', restoId);
    if (isTerminalFailure) {
      await query(
        "UPDATE restaurants SET mandate_status = 'failed', auto_debit_enabled = 0 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'one_time'))",
        [restoId]
      );
      await query(
        "UPDATE subscriptions SET status = 'payment_failed', updated_at = CURRENT_TIMESTAMP WHERE restaurant_id = $1 AND gateway_subscription_id = $2 AND status IN ('pending', 'initialized')",
        [restoId, subscriptionId]
      );
      clearSubStatusCache(restoId);
    }
    return res.redirect(303, `${baseRedirectUrl}?verified=false&status=${encodeURIComponent(subStatus)}`);
  } catch (err) {
    console.error('[Cashfree Return] Error during return processing:', err.message);
    return res.redirect(303, `${baseRedirectUrl}?verified=false&status=SERVER_ERROR`);
  }
};

// POST is primary — Cashfree sends application/x-www-form-urlencoded form POST
router.post('/subscription-return', handleSubscriptionReturn);
// GET is supported for compatibility and browser direct navigation
router.get('/subscription-return', handleSubscriptionReturn);


// ==========================================
// 3. PHASE 2B PRODUCTION WEBHOOK HANDLER
// ==========================================
export const handleCashfreeWebhook = async (req, res) => {
  const rawBody = req.rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
  const signature = req.headers['x-webhook-signature'] || req.headers['x-cashfree-signature'];
  const timestamp = req.headers['x-webhook-timestamp'] || req.headers['x-cashfree-timestamp'];

  if (!rawBody || !signature || !timestamp) {
    return res.status(401).json({ error: 'INVALID_SIGNATURE', message: 'Missing signature headers or raw request payload' });
  }

  // Enforce timestamp replay window (±15 min) when numeric epoch is sent
  const rawTsNum = Number(String(timestamp).trim());
  if (!Number.isFinite(rawTsNum) || rawTsNum <= 0) {
    return res.status(401).json({ error: 'INVALID_TIMESTAMP', message: 'Invalid webhook timestamp header' });
  }
  const tsMs = rawTsNum < 1e12 ? rawTsNum * 1000 : rawTsNum;
  const ageMs = Date.now() - tsMs;
  if (ageMs > 15 * 60 * 1000 || ageMs < -5 * 60 * 1000) {
    return res.status(401).json({ error: 'TIMESTAMP_EXPIRED', message: 'Webhook timestamp outside permitted replay window' });
  }

  // 1. Signature Verification Security Check (Strict Async Resolution from system_settings or env)
  // Request header bypass ('x-test-bypass') is REMOVED permanently.
  const isValidSignature = await verifyCashfreeWebhookSignatureAsync(rawBody, timestamp, signature);

  if (!isValidSignature) {
    console.warn(`⚠️ [WEBHOOK REJECTED] Invalid Cashfree signature from IP: ${req.ip}`);
    return res.status(401).json({ error: 'INVALID_SIGNATURE', message: 'Webhook signature verification failed' });
  }

  let payload = {};
  try {
    payload = (typeof req.body === 'object' && req.body !== null) ? req.body : JSON.parse(rawBody || '{}');
  } catch (e) {
    return res.status(400).json({ error: 'INVALID_PAYLOAD', message: 'Malformed JSON payload' });
  }

  // Support event field according to Cashfree Subscriptions API schema
  const eventType = payload.event || payload.type || payload.event_type || 'UNKNOWN_EVENT';
  const data = payload.data || payload;

  const subscriptionId = data.subscription_details?.subscription_id || data.subscription_id || data.order_tags?.subscription_id || null;
  const gatewayOrderId = data.order?.order_id || data.order_id || null;
  const isCustomerOrderWebhook = Boolean(gatewayOrderId && String(gatewayOrderId).startsWith('tq_cust_'));
  const isRenewalOrderWebhook = Boolean(gatewayOrderId && String(gatewayOrderId).startsWith('ren_'));
  const isYearlyRegOrderWebhook = Boolean(gatewayOrderId && String(gatewayOrderId).startsWith('yr_'));
  const isOneTimeOrderWebhook = isCustomerOrderWebhook || isRenewalOrderWebhook || isYearlyRegOrderWebhook;
  const rawPaymentId = data.payment_details?.payment_id || data.payment_id || data.cf_payment_id || data.payment?.cf_payment_id || null;
  const paymentId = normalizeGatewayPaymentId(rawPaymentId);

  // Stable event ID resolution without non-deterministic Date.now() fallbacks (Fix F-03)
  const rawEventId = payload.event_id || payload.id || null;
  let eventId = (rawEventId && typeof rawEventId === 'string' && rawEventId.trim().length > 0)
    ? rawEventId.trim()
    : null;

  if (!eventId && (subscriptionId || gatewayOrderId) && paymentId) {
    eventId = `${eventType}_${subscriptionId || gatewayOrderId}_${paymentId}`;
  } else if (!eventId) {
    // Deterministic payload fingerprint fallback using SHA-256 of verified raw request body
    // Limitations: Distinguishes distinct webhook payloads deterministically; identical replays share fingerprint.
    const bodySha = crypto.createHash('sha256').update(rawBody).digest('hex').substring(0, 32);
    eventId = `${eventType}_sha256_${bodySha}`;
  }

  try {
    if (isCustomerOrderWebhook) {
      await ensureOrderColumns().catch(() => { });
    }
    // 2. Atomic Database Transaction with Webhook Idempotency Check
    const result = await withTransaction(async (txQuery) => {
      // Check idempotency in `webhook_events` table
      const existingEvents = await txQuery(
        'SELECT id FROM webhook_events WHERE gateway = $1 AND event_id = $2',
        ['cashfree', eventId]
      );

      if (existingEvents && existingEvents.length > 0) {
        return { status: 'DUPLICATE_IGNORED', message: 'Event already processed' };
      }

      // Record webhook event in database (catch concurrent duplicate key collisions cleanly)
      try {
        await txQuery(`
          INSERT INTO webhook_events (gateway, event_id, event_type, payload, processed, created_at)
          VALUES ('cashfree', $1, $2, $3, $4, CURRENT_TIMESTAMP)
        `, [eventId, eventType, JSON.stringify(payload), false]);
      } catch (dupErr) {
        if (dupErr?.code === '23505' || dupErr?.code === 'SQLITE_CONSTRAINT' || dupErr?.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(dupErr?.message || '').includes('UNIQUE')) {
          return { status: 'DUPLICATE_IGNORED', message: 'Event already processed' };
        }
        throw dupErr;
      }

      let restoId = null;
      let postCommitCustomerOrderEvent = null;
      let postCommitBillingEmail = null;
      let postCommitInvoicePaymentId = null;
      let postCommitCancelMandate = null;

      // Handle Customer Food/Concession Cashfree PG Webhooks (tq_cust_*)
      if (isCustomerOrderWebhook) {
        const cfIdMatch = String(gatewayOrderId || '').match(/^tq_cust_\d+_(\d+)_/);
        const extractedOrderId = cfIdMatch ? parseInt(cfIdMatch[1], 10) : null;
        const custOrderRows = extractedOrderId
          ? await txQuery(
            `SELECT id, restaurant_id, order_number, table_number, parent_order_id, session_id, status,
                    order_type, delivery_slot, sent_to_kds, total_amount, grand_total_amount, is_settled, payment_status
             FROM orders WHERE cf_order_id = $1 OR id = $2 LIMIT 1 FOR UPDATE`,
            [String(gatewayOrderId), extractedOrderId]
          )
          : await txQuery(
            `SELECT id, restaurant_id, order_number, table_number, parent_order_id, session_id, status,
                    order_type, delivery_slot, sent_to_kds, total_amount, grand_total_amount, is_settled, payment_status
             FROM orders WHERE cf_order_id = $1 LIMIT 1 FOR UPDATE`,
            [String(gatewayOrderId)]
          );
        const custOrder = custOrderRows?.[0] || null;
        if (custOrder) {
          restoId = custOrder.restaurant_id;
          const webhookPayStatus = String(data.payment?.payment_status || data.order?.order_status || '').toUpperCase();
          const isSuccessOrderWebhook =
            eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
            eventType === 'PAYMENT_SUCCESS' ||
            webhookPayStatus === 'SUCCESS' ||
            webhookPayStatus === 'PAID';
          const expectedOrdAmt = Math.round((Number(custOrder.grand_total_amount || custOrder.total_amount || 0)) * 100) / 100;
          const webhookPaidAmt = Number(data.payment?.payment_amount ?? data.order?.order_amount ?? expectedOrdAmt);

          if (
            isSuccessOrderWebhook &&
            (custOrder.is_settled === 0 || custOrder.is_settled === null || custOrder.is_settled === false) &&
            !['cancelled', 'rejected'].includes(String(custOrder.status || '').toLowerCase()) &&
            Number.isFinite(webhookPaidAmt) && webhookPaidAmt >= expectedOrdAmt - 0.5
          ) {
            const isIntervalOrderHold = String(custOrder.delivery_slot || '').toLowerCase() === 'interval';
            const nextStatusWebhook = String(custOrder.status || 'pending').toLowerCase() === 'pending'
              ? (isIntervalOrderHold ? 'accepted' : 'kitchen')
              : custOrder.status;
            const nextKdsWebhook = isIntervalOrderHold ? (Number(custOrder.sent_to_kds) || 0) : 1;

            await txQuery(
              `UPDATE orders
               SET is_settled = 1,
                   payment_status = 'paid',
                   payment_method = 'cashfree_pg',
                   payment_reference = COALESCE($1, payment_reference),
                   status = CASE WHEN status = 'pending' THEN $2 ELSE status END,
                   sent_to_kds = CASE WHEN $3 = 1 THEN 1 ELSE sent_to_kds END,
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $4 AND restaurant_id = $5 AND (is_settled = 0 OR is_settled IS NULL) AND status NOT IN ('cancelled', 'rejected')`,
              [paymentId || String(gatewayOrderId), nextStatusWebhook, nextKdsWebhook, custOrder.id, custOrder.restaurant_id]
            );
            await ensureSettledCounterToken(custOrder.id, custOrder.restaurant_id);
            const tblStr = String(custOrder.table_number || '').trim();
            const whSpaceType = String(custOrder.order_type || '').toLowerCase() === 'takeaway' || tblStr.toLowerCase() === 'counter'
              ? 'counter'
              : (/^(?:screen|seat|audi)\b|^s?\d+-[a-z0-9]+-\d+/i.test(tblStr) || String(custOrder.order_type || '').toLowerCase() === 'seat_service')
                ? 'cinema_seat'
                : /^room\b/i.test(tblStr) || String(custOrder.order_type || '').toLowerCase() === 'room_service'
                  ? 'room'
                  : 'table';
            postCommitCustomerOrderEvent = {
              restaurantId: custOrder.restaurant_id,
              orderNumber: custOrder.order_number || custOrder.id,
              tableNumber: custOrder.table_number || null,
              amount: expectedOrdAmt,
              payload: {
                orderId: custOrder.id,
                primaryOrderId: custOrder.parent_order_id || custOrder.id,
                sessionId: custOrder.session_id || null,
                tableNumber: custOrder.table_number || null,
                spaceType: whSpaceType,
                status: nextStatusWebhook,
                sent_to_kds: nextKdsWebhook,
                is_settled: 1,
                payment_method: 'cashfree_pg',
                payment_status: 'paid',
                ...(paymentId ? { payment_reference: paymentId } : {})
              }
            };
          } else if (['PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK', 'ORDER_EXPIRED_WEBHOOK'].includes(eventType)) {
            await logPaymentAudit(custOrder.restaurant_id, `CUSTOMER_ORDER_${eventType}`, { order_id: custOrder.id, cf_order_id: gatewayOrderId, webhook_status: webhookPayStatus }, txQuery);
          }
        }
      }

      // Handle Renewal / Yearly One-Time SaaS Cashfree PG Webhooks (ren_*)
      if (isRenewalOrderWebhook) {
        const webhookPayStatus = String(data.payment?.payment_status || data.order?.order_status || '').toUpperCase();
        const isSuccessRenewalWebhook =
          eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
          eventType === 'PAYMENT_SUCCESS' ||
          webhookPayStatus === 'SUCCESS' ||
          webhookPayStatus === 'PAID';
        const renPayRows = await txQuery(
          'SELECT * FROM payments WHERE gateway_payment_id = $1 ORDER BY id DESC LIMIT 1 FOR UPDATE',
          [String(gatewayOrderId)]
        );
        const renPayRow = renPayRows?.[0] || null;
        if (renPayRow) {
          restoId = renPayRow.restaurant_id;
          if (isSuccessRenewalWebhook) {
            const webhookOrderAmt = data.order?.order_amount ?? data.payment?.payment_amount;
            const applied = await applyPaidRenewalOrder({
              orderId: String(gatewayOrderId),
              cfOrder: {
                order_amount: webhookOrderAmt,
                cf_order_id: data.payment?.cf_payment_id || data.order?.cf_order_id || gatewayOrderId
              },
              payRow: renPayRow,
              q: txQuery
            });
            if (applied.applied) {
              postCommitInvoicePaymentId = applied.paymentId;
              if (applied.previousMandateIdToCancel) {
                postCommitCancelMandate = { restaurantId: restoId, previousSubId: applied.previousMandateIdToCancel, newOrderId: String(gatewayOrderId) };
              }
              postCommitBillingEmail = {
                type: 'success',
                restaurantId: restoId,
                amount: applied.amount,
                paymentId: applied.cfOrderId,
                nextBillingDate: applied.nextExpiresIso
              };
            }
          } else if (
            ['PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK', 'ORDER_EXPIRED_WEBHOOK'].includes(eventType) ||
            ['FAILED', 'USER_DROPPED', 'EXPIRED', 'CANCELLED'].includes(webhookPayStatus)
          ) {
            const failReason = String(data.payment?.payment_message || data.error_details?.error_description || eventType || webhookPayStatus || 'Payment failed');
            await txQuery(
              `UPDATE payments SET status = 'FAILED', failure_reason = COALESCE($2, failure_reason), updated_at = CURRENT_TIMESTAMP
               WHERE id = $1 AND LOWER(COALESCE(status, '')) = 'pending'`,
              [renPayRow.id, failReason]
            );
          }
        }
      }

      // Handle New Yearly One-Time Registration Cashfree PG Webhooks (yr_*)
      if (isYearlyRegOrderWebhook) {
        const webhookPayStatus = String(data.payment?.payment_status || data.order?.order_status || '').toUpperCase();
        const isSuccessYrWebhook =
          eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
          eventType === 'PAYMENT_SUCCESS' ||
          webhookPayStatus === 'SUCCESS' ||
          webhookPayStatus === 'PAID';
        if (isSuccessYrWebhook) {
          const pendingRows = await txQuery(
            'SELECT id FROM pending_registrations WHERE cashfree_subscription_id = $1 LIMIT 1',
            [String(gatewayOrderId)]
          );
          if (pendingRows && pendingRows.length > 0) {
            try {
              await txQuery('SAVEPOINT sp_finalize_yr_reg');
              const finalized = await finalizePendingRegistration(pendingRows[0].id, String(gatewayOrderId), txQuery);
              await txQuery('RELEASE SAVEPOINT sp_finalize_yr_reg');
              restoId = finalized.newRestoId;
              if (finalized.payment_id_to_invoice) {
                postCommitInvoicePaymentId = finalized.payment_id_to_invoice;
              }
            } catch (finErr) {
              await txQuery('ROLLBACK TO SAVEPOINT sp_finalize_yr_reg').catch(() => { });
              console.warn('[WEBHOOK] Yearly registration finalization notice:', finErr.message);
            }
          }
        }
      }

      // Resolve tenant restaurant EXCLUSIVELY by subscription_id mapping in database
      let subDbRecord = null;
      if (!isOneTimeOrderWebhook && subscriptionId) {
        const subRows = await txQuery('SELECT * FROM subscriptions WHERE gateway_subscription_id = $1 LIMIT 1 FOR UPDATE', [subscriptionId]);
        subDbRecord = subRows[0] || null;
        restoId = subDbRecord?.restaurant_id || null;
      }

      if (!isOneTimeOrderWebhook && !restoId && subscriptionId) {
        console.warn(`⚠️ Webhook received for unmapped subscription_id: ${subscriptionId}. Checking pending_registrations...`);
        const escapedSubLike = String(subscriptionId).replace(/[\\%_]/g, '\\$&');
        const pendingRows = await txQuery(
          "SELECT id FROM pending_registrations WHERE cashfree_subscription_id = $1 OR payload LIKE $2 ESCAPE '\\' LIMIT 1",
          [subscriptionId, `%${escapedSubLike}%`]
        );
        if (pendingRows && pendingRows.length > 0) {
          try {
            await txQuery('SAVEPOINT sp_finalize_reg');
            const finalized = await finalizePendingRegistration(pendingRows[0].id, subscriptionId, txQuery);
            await txQuery('RELEASE SAVEPOINT sp_finalize_reg');
            restoId = finalized.newRestoId;
            if (restoId && !subDbRecord) {
              const refreshedSubRows = await txQuery('SELECT * FROM subscriptions WHERE gateway_subscription_id = $1 LIMIT 1', [subscriptionId]);
              subDbRecord = refreshedSubRows[0] || null;
            }
          } catch (finErr) {
            await txQuery('ROLLBACK TO SAVEPOINT sp_finalize_reg').catch(() => { });
            console.warn('[WEBHOOK] Pending registration finalization notice:', finErr.message);
          }
        }
      }

      // Fetch restaurant record to check authoritative VIP/ADMIN_GRANTED status (prevents preserved Cashfree sub webhooks from clobbering VIP state)
      let isVipResto = false;
      let currentRestoRow = null;
      if (restoId) {
        const rRows = await txQuery('SELECT * FROM restaurants WHERE id = $1 LIMIT 1', [restoId]);
        currentRestoRow = rRows[0] || null;
        isVipResto = Boolean(currentRestoRow && isAuthoritativeComplimentaryTenant(currentRestoRow, subDbRecord));
      }

      // Out-of-order check: do not reactivate cancelled or expired subscriptions
      if (subDbRecord && ['cancelled', 'expired'].includes(subDbRecord.status)) {
        if (['SUBSCRIPTION_AUTH_STATUS', 'SUBSCRIPTION_AUTHORIZATION_SUCCESS', 'SUBSCRIPTION_STATUS_CHANGED', 'SUBSCRIPTION_RESUMED'].includes(eventType)) {
          const incomingStatus = eventType === 'SUBSCRIPTION_RESUMED'
            ? 'ACTIVE'
            : (data.authorization_details?.authorization_status || data.status || data.subscription_status || '').toUpperCase();
          if (incomingStatus === 'ACTIVE' || incomingStatus === 'SUCCESS') {
            console.warn(`[WEBHOOK] Out-of-order activation event ${eventType} ignored for terminated subscription ${subscriptionId}`);
            await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);
            return { status: 'IGNORED_OUT_OF_ORDER', message: 'Subscription is in terminal state' };
          }
        }
      }

      // Handle Specific Event Types
      if (eventType === 'SUBSCRIPTION_AUTH_STATUS' || eventType === 'SUBSCRIPTION_AUTHORIZATION_SUCCESS') {
        // Never default missing/unknown status to ACTIVE
        const rawAuthStatus = data.authorization_details?.authorization_status || data.status || data.subscription_status || null;
        const authStatus = rawAuthStatus ? String(rawAuthStatus).toUpperCase() : null;
        if (authStatus === 'ACTIVE' || authStatus === 'SUCCESS') {
          const isOneTimeSwitchWh = String(currentRestoRow?.mandate_status || '').toLowerCase() === 'one_time';
          const currentExpWh = currentRestoRow?.plan_expires_at ? new Date(currentRestoRow.plan_expires_at).getTime() : 0;
          const preservedEndWh = (isOneTimeSwitchWh && currentExpWh > Date.now()) ? currentRestoRow.plan_expires_at : null;
          if (restoId && !isVipResto) {
            await txQuery("UPDATE restaurants SET mandate_status = 'active', mandate_id = $1, auto_debit_enabled = 1 WHERE id = $2 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')", [subscriptionId, restoId]);
          }
          const rawNextAuthSubStatus = resolveAuthorizedSubStatus(
            subDbRecord?.trial_end || currentRestoRow?.trial_ends_at,
            currentRestoRow?.plan_expires_at
          );
          const nextAuthSubStatus = isOneTimeSwitchWh ? 'active' : rawNextAuthSubStatus;
          await txQuery(
            `UPDATE subscriptions
             SET status = $1, auto_renew = 1, cancel_requested_at = NULL,
                 current_period_end = COALESCE($3, current_period_end),
                 updated_at = CURRENT_TIMESTAMP
             WHERE gateway_subscription_id = $2 AND status = 'pending'`,
            [nextAuthSubStatus, subscriptionId, preservedEndWh]
          );
          if (restoId) {
            await txQuery(
              `UPDATE subscriptions
               SET status = 'cancelled', auto_renew = 0, cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
               WHERE restaurant_id = $1
                 AND (gateway_subscription_id IS NULL OR gateway_subscription_id != $2)
                 AND UPPER(COALESCE(subscription_type, 'PAID')) != 'ADMIN_GRANTED'
                 AND LOWER(COALESCE(gateway, '')) != 'admin_granted'
                 AND status IN ('active', 'trialing', 'paused', 'payment_failed')`,
              [restoId, subscriptionId]
            );
          }
        } else if (authStatus === 'BANK_APPROVAL_PENDING') {
          const isOneTimePendingWh = String(currentRestoRow?.mandate_status || '').toLowerCase() === 'one_time';
          if (restoId && !isVipResto) {
            await txQuery("UPDATE restaurants SET mandate_status = 'bank_approval_pending', mandate_id = $1, auto_debit_enabled = 0 WHERE id = $2 AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'one_time'))", [subscriptionId, restoId]);
          }
          if (!isOneTimePendingWh) {
            const nextAuthSubStatus = resolveAuthorizedSubStatus(
              subDbRecord?.trial_end || currentRestoRow?.trial_ends_at,
              currentRestoRow?.plan_expires_at
            );
            await txQuery("UPDATE subscriptions SET status = $1 WHERE gateway_subscription_id = $2 AND status = 'pending'", [nextAuthSubStatus, subscriptionId]);
          }
        } else if (authStatus === 'FAILED' || authStatus === 'REJECTED' || authStatus === 'CANCELLED') {
          if (restoId && !isVipResto) {
            await txQuery("UPDATE restaurants SET mandate_status = 'failed', auto_debit_enabled = 0 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'one_time'))", [restoId]);
          }
        } else {
          console.warn(`[WEBHOOK] Authorization status unknown or missing: ${authStatus}. Entitlement will not be granted.`);
        }
      }

      else if (eventType === 'SUBSCRIPTION_STATUS_CHANGED') {
        const subStatus = (data.status || data.subscription_status || '').toUpperCase();
        if (subStatus === 'ACTIVE') {
          if (restoId && subDbRecord && !['cancelled', 'expired'].includes(subDbRecord.status)) {
            if (!isVipResto) {
              await txQuery("UPDATE restaurants SET mandate_status = 'active', auto_debit_enabled = 1 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')", [restoId]);
            }
            if (subDbRecord.status === 'pending') {
              const nextStatusFromPending = resolveAuthorizedSubStatus(
                subDbRecord.trial_end || currentRestoRow?.trial_ends_at,
                currentRestoRow?.plan_expires_at
              );
              await txQuery("UPDATE subscriptions SET status = $1 WHERE gateway_subscription_id = $2 AND status = 'pending'", [nextStatusFromPending, subscriptionId]);
            } else {
              // Promote only if already awaiting charge or paused/failed; keep active trial in 'trialing' until first charge
              await txQuery("UPDATE subscriptions SET status = 'active' WHERE gateway_subscription_id = $1 AND status IN ('active', 'awaiting_charge', 'paused', 'payment_failed')", [subscriptionId]);
            }
          }
        } else if (subStatus === 'CANCELLED') {
          if (restoId) {
            await txQuery(`UPDATE subscriptions SET cancel_requested_at = COALESCE(cancel_requested_at, CURRENT_TIMESTAMP), auto_renew = 0, cancelled_at = CURRENT_TIMESTAMP WHERE gateway_subscription_id = $1`, [subscriptionId]);
            if (!isVipResto) {
              await txQuery(
                "UPDATE restaurants SET mandate_status = 'cancelled', auto_debit_enabled = 0 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status NOT IN ('admin_granted', 'one_time')) AND (mandate_id IS NULL OR mandate_id = $2)",
                [restoId, subscriptionId]
              );
            }
          }
        } else if (subStatus === 'PAUSED') {
          if (restoId) {
            await txQuery("UPDATE subscriptions SET status = 'paused' WHERE gateway_subscription_id = $1", [subscriptionId]);
          }
        } else if (subStatus === 'EXPIRED') {
          if (restoId) {
            await txQuery("UPDATE subscriptions SET status = 'expired' WHERE gateway_subscription_id = $1", [subscriptionId]);
          }
        } else if (subStatus === 'COMPLETED') {
          if (restoId && !isVipResto) {
            await txQuery("UPDATE restaurants SET mandate_status = 'active', auto_debit_enabled = 1 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')", [restoId]);
          }
        } else {
          console.warn(`[WEBHOOK] SUBSCRIPTION_STATUS_CHANGED received unhandled status: ${subStatus}`);
        }
      }

      else if (eventType === 'SUBSCRIPTION_PAYMENT_SUCCESS' || eventType === 'SUBSCRIPTION_NEW_PAYMENT') {
        // Fix F-03: FAIL CLOSED if paymentId is missing or empty. Do not grant entitlement, extend period, or insert fabricated ID
        if (!paymentId) {
          console.warn(`⚠️ [WEBHOOK] ${eventType} rejected: missing reliable gateway payment_id for subscription ${subscriptionId}. Entitlement fail-closed.`);
          if (restoId) {
            await logPaymentAudit(restoId, 'REJECTED_MISSING_PAYMENT_IDENTIFIER', { subscription_id: subscriptionId, event_id: eventId }, txQuery);
          }
          await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);
          return { status: 'REJECTED_MISSING_PAYMENT_IDENTIFIER', message: 'Payment-success event lacks reliable gateway payment identifier' };
        }

        const payStatus = (data.payment_details?.payment_status || data.payment_status || data.status || 'SUCCESS').toUpperCase();
        if (payStatus !== 'SUCCESS') {
          console.warn(`[WEBHOOK] Payment status is ${payStatus}, not SUCCESS. Entitlement skipped.`);
        } else if (restoId && subDbRecord) {
          const payAmount = Number(data.payment_details?.payment_amount || data.payment_amount || data.plan_details?.plan_amount || 0);
          const planRows = await txQuery('SELECT * FROM saas_plans WHERE id = $1', [subDbRecord.plan_id || 2]);
          const currentPlan = planRows[0];
          const expectedPrice = resolveEffectiveMonthlyPrice(currentRestoRow, currentPlan, currentPlan?.key);
          const rawPayType = String(data.payment_details?.payment_type || data.payment_details?.payment_group || '').toUpperCase();
          const isAuthTokenDebit = rawPayType === 'AUTH' || rawPayType === 'SUBSCRIPTION_AUTH' || (payAmount > 0 && payAmount <= 5 && expectedPrice >= 50 && ['pending', 'trialing', 'awaiting_charge'].includes(subDbRecord.status));

          const isYearlyCycleWebhook = String(subDbRecord?.billing_cycle || '').toLowerCase() === 'yearly';
          const expectedCharge = isYearlyCycleWebhook
            ? (Number(subDbRecord?.amount || 0) >= expectedPrice * 8 ? Number(subDbRecord.amount) : expectedPrice * 10)
            : expectedPrice;
          if (payAmount <= 0) {
            console.warn(`⚠️ Payment amount non-positive: ₹${payAmount}. Entitlement not granted.`);
            await logPaymentAudit(restoId, 'INVALID_PAYMENT_AMOUNT', { subscription_id: subscriptionId, received: payAmount }, txQuery);
          } else if (isAuthTokenDebit) {
            const existingPayments = await txQuery('SELECT id FROM payments WHERE gateway = $1 AND gateway_payment_id = $2', ['cashfree', paymentId]);
            if (existingPayments && existingPayments.length > 0) {
              await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);
              return { status: 'DUPLICATE_PAYMENT_IGNORED', message: 'Payment already processed' };
            }
            const paidAtISO = new Date().toISOString();
            await txQuery(`
              INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type, paid_at)
              VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'SUCCESS', 'authorization', $5)
            `, [restoId, subDbRecord.id, paymentId, payAmount, paidAtISO]);
            await logPaymentAudit(restoId, 'MANDATE_AUTH_DEBIT_RECORDED', { subscription_id: subscriptionId, payment_id: paymentId, amount: payAmount }, txQuery);
          } else if (payAmount < expectedCharge) {
            // Discrepancy: paid amount is less than expected plan price
            // Record payment for reconciliation; do NOT grant higher tier entitlement, but preserve access for paid period
            console.warn(`⚠️ Payment amount discrepancy: Received ₹${payAmount}, expected ₹${expectedCharge}. Reconciling for tenant.`);
            await logPaymentAudit(restoId, 'PAYMENT_AMOUNT_MISMATCH', {
              subscription_id: subscriptionId,
              received: payAmount,
              expected: expectedCharge,
              reconciliation: 'preserved_paid_period_without_higher_tier'
            }, txQuery);

            // Idempotent: Only process and extend period if this payment was not already recorded!
            const existingPayments = await txQuery('SELECT id FROM payments WHERE gateway = $1 AND gateway_payment_id = $2', ['cashfree', paymentId]);
            if (existingPayments && existingPayments.length > 0) {
              await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);
              return { status: 'DUPLICATE_PAYMENT_IGNORED', message: 'Payment already processed' };
            }

            const paidAtISO = new Date().toISOString();
            const payMethodName = String(data.payment_details?.payment_group || data.payment_details?.payment_mode || 'AutoPay Mandate / Online UPI');
            await txQuery(`
              INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type, payment_method, description, paid_at)
              VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'SUCCESS', 'recurring_mismatch', $5, $6, $7)
            `, [restoId, subDbRecord.id, paymentId, payAmount, payMethodName, `${currentPlan?.name || 'Subscription'} recurring payment`, paidAtISO]);
            const insertedMismatchRows = await txQuery('SELECT * FROM payments WHERE gateway = $1 AND gateway_payment_id = $2 LIMIT 1', ['cashfree', paymentId]);
            if (insertedMismatchRows[0]) await ensureInvoiceForPayment(insertedMismatchRows[0], txQuery);

            const now = new Date();
            // Never grant a full 1-year extension on a short/mismatched payment; cap reconciliation access to 1 calendar month.
            const periodEnd = addCalendarMonth(now);
            const periodStart = now.toISOString();

            await txQuery(`
              UPDATE subscriptions SET 
                status = 'active',
                current_period_start = $1,
                current_period_end = $2,
                next_billing_at = $3,
                updated_at = $4
              WHERE gateway_subscription_id = $5
            `, [periodStart, periodEnd, periodEnd, periodStart, subscriptionId]);

            if (!isVipResto) {
              await txQuery(`
                UPDATE restaurants SET active = true, plan_expires_at = $1 WHERE id = $2
              `, [periodEnd, restoId]);
            }
          } else {
            // Paid amount is valid and meets or exceeds expectedPrice
            // Idempotent: Only process and extend period if this payment was not already recorded!
            const existingPayments = await txQuery('SELECT id FROM payments WHERE gateway = $1 AND gateway_payment_id = $2', ['cashfree', paymentId]);
            if (existingPayments && existingPayments.length > 0) {
              await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);
              return { status: 'DUPLICATE_PAYMENT_IGNORED', message: 'Payment already processed' };
            }

            // Check if there was a scheduled plan upgrade OR a direct subscription checkout for a different plan
            let switchedPlanViaSub = false;
            if (subDbRecord.scheduled_plan_id) {
              const scheduledPlanRows = await txQuery('SELECT * FROM saas_plans WHERE id = $1', [subDbRecord.scheduled_plan_id]);
              const schedPlan = scheduledPlanRows[0];
              const isYearlySched = String(subDbRecord?.billing_cycle || '').toLowerCase() === 'yearly';
              const schedMonthlyPrice = Number(schedPlan.price);
              const schedCyclePrice = isYearlySched ? resolveEffectiveYearlyPrice({}, schedPlan, schedPlan.key) : schedMonthlyPrice;
              if (schedPlan && payAmount >= schedCyclePrice) {
                await txQuery(`
                  UPDATE subscriptions SET 
                    plan_id = $1,
                    amount = $2,
                    scheduled_plan_id = NULL,
                    scheduled_plan_key = NULL,
                    plan_change_effective_at = NULL
                  WHERE gateway_subscription_id = $3
                `, [schedPlan.id, schedCyclePrice, subscriptionId]);
                await txQuery(`
                  UPDATE restaurants SET plan_tier = $1, plan_price = CASE WHEN UPPER(COALESCE(subscription_type, 'PAID')) = 'ADMIN_GRANTED' THEN 0 ELSE $2 END, custom_plan_price = NULL, feature_overrides = NULL WHERE id = $3
                `, [schedPlan.key, schedMonthlyPrice, restoId]);
                switchedPlanViaSub = true;
                console.log(`✅ Paid upgrade confirmed and applied: tenant ${restoId} upgraded to ${schedPlan.key} (₹${schedCyclePrice}${isYearlySched ? '/yr' : '/mo'})`);
              }
            }
            if (!switchedPlanViaSub && currentPlan?.key && currentRestoRow?.plan_tier && String(currentPlan.key).toLowerCase() !== String(currentRestoRow.plan_tier).toLowerCase() && payAmount >= Number(currentPlan.price || 0)) {
              await txQuery(`
                UPDATE restaurants SET plan_tier = $1, plan_price = CASE WHEN UPPER(COALESCE(subscription_type, 'PAID')) = 'ADMIN_GRANTED' THEN 0 ELSE $2 END, custom_plan_price = NULL, feature_overrides = NULL WHERE id = $3
              `, [currentPlan.key, Number(currentPlan.price || 0), restoId]);
              console.log(`✅ Direct subscription plan switch applied: tenant ${restoId} switched to ${currentPlan.key} (custom deal reset)`);
            }

            const paidAtISO = new Date().toISOString();
            const payMethodName = String(data.payment_details?.payment_group || data.payment_details?.payment_mode || 'AutoPay Mandate / Online UPI');
            await txQuery(`
              INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type, payment_method, description, paid_at)
              VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'SUCCESS', 'recurring', $5, $6, $7)
            `, [restoId, subDbRecord.id, paymentId, payAmount || expectedPrice, payMethodName, `${currentPlan?.name || 'Subscription'} recurring renewal`, paidAtISO]);
            const insertedPayRows = await txQuery('SELECT * FROM payments WHERE gateway = $1 AND gateway_payment_id = $2 LIMIT 1', ['cashfree', paymentId]);
            const webhookInv = insertedPayRows[0] ? await ensureInvoiceForPayment(insertedPayRows[0], txQuery) : null;

            const now = new Date();
            const isYearlySub = String(subDbRecord?.billing_cycle || '').toLowerCase() === 'yearly'
              || (expectedPrice > 0 && Number(subDbRecord?.amount || 0) >= expectedPrice * 8);
            const periodEnd = isYearlySub
              ? new Date(new Date(now).setFullYear(now.getFullYear() + 1)).toISOString()
              : addCalendarMonth(now);
            const periodStart = now.toISOString();

            await txQuery(`
              UPDATE subscriptions SET 
                status = 'active',
                current_period_start = $1,
                current_period_end = $2,
                next_billing_at = $3,
                grace_period_expires_at = NULL,
                updated_at = $4
              WHERE gateway_subscription_id = $5
            `, [periodStart, periodEnd, periodEnd, periodStart, subscriptionId]);

            if (!isVipResto) {
              await txQuery(`
                UPDATE restaurants SET active = true, plan_expires_at = $1, mandate_status = 'active', grace_period_expires_at = NULL WHERE id = $2
              `, [periodEnd, restoId]);
            }
            postCommitBillingEmail = {
              type: 'success',
              restaurantId: restoId,
              amount: payAmount || expectedPrice,
              paymentId,
              nextBillingDate: periodEnd,
              invoiceNumber: webhookInv?.invoice_number || '',
              receiptNumber: webhookInv?.receipt_number || '',
              gstAmount: Number(webhookInv?.gst_amount || 0)
            };
          }
        }
      }

      else if (eventType === 'SUBSCRIPTION_PAYMENT_FAILED' || eventType === 'SUBSCRIPTION_PAYMENT_DECLINED') {
        if (restoId) {
          const graceSetting = await txQuery("SELECT value FROM system_settings WHERE key = 'grace_period_days'");
          const graceDays = Math.max(1, parseInt(graceSetting?.[0]?.value || '7', 10) || 7);
          const graceEndISO = new Date(Date.now() + graceDays * 86400 * 1000).toISOString();
          await txQuery(
            "UPDATE subscriptions SET status = 'payment_failed', grace_period_expires_at = COALESCE(grace_period_expires_at, $1) WHERE gateway_subscription_id = $2",
            [graceEndISO, subscriptionId]
          );
          await txQuery(
            "UPDATE restaurants SET grace_period_expires_at = COALESCE(grace_period_expires_at, $1) WHERE id = $2 AND (mandate_status IS NULL OR mandate_status NOT IN ('admin_granted', 'one_time')) AND (mandate_id IS NULL OR mandate_id = $3)",
            [graceEndISO, restoId, subscriptionId]
          );
          const failedAmt = Number(data.payment_details?.payment_amount || data.payment_amount || data.plan_details?.plan_amount || subDbRecord?.amount || 0);
          const failureReason = String(data.payment_details?.failure_reason || data.error_details?.error_description || 'Payment declined or failed');
          if (paymentId) {
            const dupFail = await txQuery('SELECT id FROM payments WHERE gateway = $1 AND gateway_payment_id = $2 LIMIT 1', ['cashfree', paymentId]);
            if (!dupFail || dupFail.length === 0) {
              await txQuery(
                `INSERT INTO payments (restaurant_id, subscription_id, gateway, gateway_payment_id, amount, currency, status, payment_type, failure_reason, description)
                 VALUES ($1, $2, 'cashfree', $3, $4, 'INR', 'FAILED', 'recurring', $5, $6)`,
                [restoId, subDbRecord?.id || null, paymentId, Number.isFinite(failedAmt) ? failedAmt : 0, failureReason, 'Subscription charge failed']
              );
            }
          }
          postCommitBillingEmail = {
            type: 'failed',
            restaurantId: restoId,
            amount: Number.isFinite(failedAmt) ? failedAmt : 0
          };
        }
      }

      else if (eventType === 'SUBSCRIPTION_CANCELLED') {
        if (restoId) {
          // Set cancel_requested_at and auto_renew=0, but DO NOT immediately expire
          // Let cron determine when access actually ends based on current_period_end/trial_ends_at
          await txQuery(`UPDATE subscriptions SET cancel_requested_at = COALESCE(cancel_requested_at, CURRENT_TIMESTAMP), auto_renew = 0, cancelled_at = CURRENT_TIMESTAMP WHERE gateway_subscription_id = $1`, [subscriptionId]);
          if (!isVipResto) {
            await txQuery(
              "UPDATE restaurants SET mandate_status = 'cancelled', auto_debit_enabled = 0 WHERE id = $1 AND (mandate_status IS NULL OR mandate_status NOT IN ('admin_granted', 'one_time')) AND (mandate_id IS NULL OR mandate_id = $2)",
              [restoId, subscriptionId]
            );
          }
          postCommitBillingEmail = {
            type: 'cancelled',
            restaurantId: restoId,
            accessUntil: subDbRecord?.current_period_end || subDbRecord?.trial_end || null
          };
        }
      }

      else if (eventType === 'SUBSCRIPTION_PAUSED') {
        if (restoId) {
          await txQuery("UPDATE subscriptions SET status = 'paused' WHERE gateway_subscription_id = $1", [subscriptionId]);
        }
      }

      else if (eventType === 'SUBSCRIPTION_RESUMED') {
        if (restoId && subDbRecord && !['cancelled', 'expired'].includes(subDbRecord.status)) {
          await txQuery("UPDATE subscriptions SET status = 'active' WHERE gateway_subscription_id = $1", [subscriptionId]);
        }
      }

      else if (eventType === 'PRE_DEBIT_NOTIFICATION') {
        if (restoId) {
          await logPaymentAudit(restoId, 'PRE_DEBIT_NOTIFICATION_RECEIVED', { subscription_id: subscriptionId, payload }, txQuery);
        }
      }

      else if (eventType === 'REFUND' || eventType === 'SUBSCRIPTION_REFUND') {
        if (restoId) {
          const refundAmt = Number(data.refund_details?.refund_amount || data.refund_amount || 0);
          if (paymentId) {
            await txQuery(
              `UPDATE payments SET refund_status = 'REFUNDED', refund_amount = $1, refunded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
               WHERE restaurant_id = $2 AND gateway_payment_id = $3`,
              [refundAmt, restoId, paymentId]
            );
            await txQuery(
              `UPDATE billing_invoices SET refund_status = 'REFUNDED'
               WHERE restaurant_id = $1 AND gateway_payment_id = $2`,
              [restoId, paymentId]
            );
          }
          await logPaymentAudit(restoId, 'REFUND_AUDIT_LOGGED', { subscription_id: subscriptionId, payment_id: paymentId, refund_amount: refundAmt, payload }, txQuery);
        }
      }

      // Mark webhook event processed
      await txQuery('UPDATE webhook_events SET processed = $1, processed_at = CURRENT_TIMESTAMP WHERE gateway = $2 AND event_id = $3', [true, 'cashfree', eventId]);

      if (restoId) {
        await logPaymentAudit(restoId, `WEBHOOK_${eventType}`, { subscription_id: subscriptionId, payment_id: paymentId, event_id: eventId }, txQuery);
        clearSubStatusCache(restoId);
      }

      return { status: 'PROCESSED', event_type: eventType, event_id: eventId, _postCommitCustomerOrderEvent: postCommitCustomerOrderEvent, _postCommitBillingEmail: postCommitBillingEmail, _postCommitInvoicePaymentId: postCommitInvoicePaymentId, _postCommitCancelMandate: postCommitCancelMandate };
    });

    if (result?._postCommitCancelMandate) {
      const cm = result._postCommitCancelMandate;
      await cancelPreviousCashfreeMandateSafe(cm.restaurantId, cm.previousSubId, cm.newOrderId);
    }

    if (result?._postCommitInvoicePaymentId) {
      try {
        const pRows = await query('SELECT * FROM payments WHERE id = $1 LIMIT 1', [result._postCommitInvoicePaymentId]);
        const createdInv = pRows[0] ? await ensureInvoiceForPayment(pRows[0]) : null;
        if (createdInv && result._postCommitBillingEmail && result._postCommitBillingEmail.type === 'success') {
          result._postCommitBillingEmail.invoiceNumber = createdInv.invoice_number || '';
          result._postCommitBillingEmail.receiptNumber = createdInv.receipt_number || '';
          result._postCommitBillingEmail.gstAmount = Number(createdInv.gst_amount || 0);
        }
      } catch (invErr) {
        console.warn('[WEBHOOK] Post-commit invoice warning:', invErr?.message || invErr);
      }
    }

    if (result?._postCommitBillingEmail) {
      const em = result._postCommitBillingEmail;
      (async () => {
        try {
          const rRows = await query('SELECT name, owner_email, plan_tier FROM restaurants WHERE id = $1 LIMIT 1', [em.restaurantId]);
          const rInfo = rRows?.[0];
          const toEmail = rInfo?.owner_email || '';
          if (!toEmail) return;
          if (em.type === 'success') {
            await sendPaymentSuccessEmail({
              to: toEmail,
              businessName: rInfo?.name,
              planName: String(rInfo?.plan_tier || 'TouchQR').toUpperCase(),
              amount: em.amount,
              paymentId: em.paymentId,
              nextBillingDate: em.nextBillingDate,
              invoiceNumber: em.invoiceNumber || '',
              receiptNumber: em.receiptNumber || '',
              gstAmount: Number(em.gstAmount || 0)
            });
          } else if (em.type === 'failed') {
            await sendPaymentFailedEmail({
              to: toEmail,
              businessName: rInfo?.name,
              planName: String(rInfo?.plan_tier || 'TouchQR').toUpperCase(),
              amount: em.amount
            });
          } else if (em.type === 'cancelled') {
            await sendSubscriptionCancelledEmail({
              to: toEmail,
              businessName: rInfo?.name,
              planName: String(rInfo?.plan_tier || 'TouchQR').toUpperCase(),
              accessUntil: em.accessUntil
            });
          }
        } catch (emailErr) {
          console.warn('[EMAIL] Post-webhook dispatch warning:', emailErr?.message || emailErr);
        }
      })();
    }

    if (result?._postCommitCustomerOrderEvent) {
      const ev = result._postCommitCustomerOrderEvent;
      publishOrderLiveEvent(ev.restaurantId, ev.payload);
      dispatchRestaurantPushSafe(ev.restaurantId, {
        title: `💳 Paid Order #${ev.orderNumber || ev.payload?.orderId}`,
        body: `${ev.tableNumber || 'Seat Guest'} paid online via Cashfree (${ev.amount ? `₹${ev.amount}` : 'Prepaid'})`,
        tab: 'orders',
        type: 'order_alert',
        orderId: ev.payload?.orderId,
        spaceType: ev.payload?.spaceType,
        spaceNumber: ev.tableNumber || null
      });
    }
    const { _postCommitCustomerOrderEvent, _postCommitBillingEmail, _postCommitInvoicePaymentId, _postCommitCancelMandate, ...publicResult } = result || {};
    res.status(200).json({ success: true, ...publicResult });
  } catch (err) {
    console.error('Webhook processing error:', err);
    res.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
  }
};

router.post('/cashfree', handleCashfreeWebhook);
router.post('/webhook/cashfree', handleCashfreeWebhook);

// ==========================================
// 4. PAYMENT HISTORY & BILLING STATUS FOR ADMIN
// ==========================================
router.get('/history', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    await backfillMissingInvoicesForRestaurant(targetRestoId);

    const statusFilter = String(req.query?.status || 'all').toLowerCase().trim();
    const searchQ = String(req.query?.search || '').trim().toLowerCase();
    const fromDate = String(req.query?.from || '').trim();
    const toDate = String(req.query?.to || '').trim();
    const page = Math.max(1, parseInt(req.query?.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query?.limit || '50', 10) || 50));

    const allPayments = await query(`
      SELECT p.*, s.gateway_subscription_id, s.billing_cycle, sp.key AS plan_key, sp.name AS plan_name,
             bi.id AS invoice_id, bi.invoice_number, bi.receipt_number, bi.document_type, bi.is_gst_applied, bi.gst_amount, bi.taxable_amount
      FROM payments p
      LEFT JOIN subscriptions s ON p.subscription_id = s.id
      LEFT JOIN saas_plans sp ON s.plan_id = sp.id
      LEFT JOIN billing_invoices bi ON bi.payment_id = p.id
      WHERE p.restaurant_id = $1
      ORDER BY p.id DESC
    `, [targetRestoId]);

    const filteredPayments = (allPayments || []).filter((p) => {
      const st = String(p.status || '').toUpperCase();
      const refSt = String(p.refund_status || 'NONE').toUpperCase();
      if (statusFilter === 'paid' && st !== 'SUCCESS') return false;
      if (statusFilter === 'pending' && !['PENDING', 'CREATED', 'INITIALIZED'].includes(st)) return false;
      if (statusFilter === 'failed' && !['FAILED', 'DECLINED', 'CANCELLED'].includes(st)) return false;
      if (statusFilter === 'refunded' && refSt !== 'REFUNDED' && st !== 'REFUNDED') return false;

      if (fromDate || toDate) {
        const dtStr = String(p.paid_at || p.created_at || '').slice(0, 10);
        if (fromDate && dtStr && dtStr < fromDate) return false;
        if (toDate && dtStr && dtStr > toDate) return false;
      }

      if (searchQ) {
        const hay = [
          p.gateway_payment_id,
          p.invoice_number,
          p.receipt_number,
          p.plan_name,
          p.plan_key,
          p.description,
          p.payment_type,
          p.payment_method
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    const total = filteredPayments.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paginatedPayments = filteredPayments.slice(offset, offset + limit);

    const activeSubRows = await query(`
      SELECT * FROM subscriptions 
      WHERE restaurant_id = $1 
      ORDER BY ${SUBSCRIPTION_PRIORITY_ORDER}
      LIMIT 1
    `, [targetRestoId]);

    const invoices = await query(
      `SELECT * FROM billing_invoices WHERE restaurant_id = $1 ORDER BY id DESC LIMIT 100`,
      [targetRestoId]
    );
    const planHistory = await query(
      `SELECT * FROM subscription_plan_history WHERE restaurant_id = $1 ORDER BY id DESC LIMIT 30`,
      [targetRestoId]
    );
    const restoRows = await query(
      `SELECT id, name, phone, address, state, pincode, owner_email, gstin_number,
              billing_legal_name, billing_address, billing_state, billing_state_code,
              billing_pincode, billing_email, billing_phone, gst_registered
       FROM restaurants WHERE id = $1 LIMIT 1`,
      [targetRestoId]
    );
    const r = restoRows[0] || {};
    const supplierGstConfig = await getSupplierGstConfig();

    const paidList = (allPayments || []).filter(p => String(p.status || '').toUpperCase() === 'SUCCESS' && Number(p.amount || 0) > 0);
    const lastPaid = paidList[0] || null;

    res.json({
      success: true,
      subscription: activeSubRows[0] || null,
      payments: paginatedPayments,
      pagination: { page, limit, total, total_pages: totalPages },
      summary: {
        last_payment_date: lastPaid ? (lastPaid.paid_at || lastPaid.created_at) : null,
        last_payment_amount: lastPaid ? Number(lastPaid.amount || 0) : null,
        total_paid_count: paidList.length,
        total_paid_amount: round2(paidList.reduce((acc, p) => acc + Number(p.amount || 0), 0))
      },
      invoices: invoices || [],
      plan_history: planHistory || [],
      billing_details: {
        business_legal_name: r.billing_legal_name || r.name || '',
        restaurant_name: r.name || '',
        billing_address: dedupeAddressParts(r.billing_address || r.address || ''),
        billing_state: r.billing_state || r.state || '',
        billing_state_code: resolveStateCode(r.billing_state || r.state || '', r.billing_state_code || ''),
        billing_pincode: r.billing_pincode || r.pincode || '',
        billing_email: r.billing_email || r.owner_email || '',
        billing_phone: r.billing_phone || r.phone || '',
        gst_registered: Boolean(r.gst_registered === true || r.gst_registered === 1 || String(r.gst_registered) === '1' || r.gstin_number),
        gstin_number: r.gstin_number || ''
      },
      supplier_gst_config: supplierGstConfig
    });
  } catch (err) {
    console.error('Fetch payment history error:', err);
    res.status(500).json({ error: 'Failed to fetch payment history' });
  }
});

// ==========================================
// 4B. INVOICES, RECEIPTS, BILLING DETAILS & REPORTS
// ==========================================
router.get('/invoices', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    await backfillMissingInvoicesForRestaurant(targetRestoId);

    const rows = await query(
      `SELECT * FROM billing_invoices WHERE restaurant_id = $1 ORDER BY id DESC`,
      [targetRestoId]
    );
    const fromDate = String(req.query?.from || '').trim();
    const toDate = String(req.query?.to || '').trim();
    const docType = String(req.query?.type || 'all').toUpperCase().trim();
    const filtered = (rows || []).filter((inv) => {
      if (docType !== 'ALL' && String(inv.document_type || '').toUpperCase() !== docType) return false;
      const dt = String(inv.issued_at || inv.created_at || '').slice(0, 10);
      if (fromDate && dt && dt < fromDate) return false;
      if (toDate && dt && dt > toDate) return false;
      return true;
    });
    return res.json({ success: true, invoices: filtered });
  } catch (err) {
    console.error('Fetch invoices error:', err);
    return res.status(500).json({ error: 'Failed to fetch invoices' });
  }
});

router.get('/invoices/:id/pdf', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    const invId = parseInt(req.params.id, 10);
    if (!targetRestoId || !invId || invId <= 0) {
      return res.status(400).json({ error: 'Invalid invoice request' });
    }
    const rows = await query(
      `SELECT * FROM billing_invoices WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
      [invId, targetRestoId]
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: 'Invoice not found' });
    }
    const inv = rows[0];
    const kind = String(req.query?.kind || 'invoice').toLowerCase() === 'receipt' ? 'receipt' : 'invoice';
    const pdfBuffer = generateInvoicePdfBuffer(inv, kind);
    const fileCode = (kind === 'receipt' ? (inv.receipt_number || inv.invoice_number) : inv.invoice_number) || `TQ-${inv.id}`;
    const safeName = String(fileCode).replace(/[^A-Za-z0-9_-]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('Generate invoice PDF error:', err);
    return res.status(500).json({ error: 'Failed to generate PDF' });
  }
});

router.get('/invoices/:id', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    const invId = parseInt(req.params.id, 10);
    if (!targetRestoId || !invId || invId <= 0) {
      return res.status(400).json({ error: 'Invalid invoice request' });
    }
    const rows = await query(
      `SELECT * FROM billing_invoices WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
      [invId, targetRestoId]
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: 'Invoice not found' });
    }
    return res.json({ success: true, invoice: rows[0] });
  } catch (err) {
    console.error('Fetch single invoice error:', err);
    return res.status(500).json({ error: 'Failed to fetch invoice' });
  }
});

function dedupeAddressParts(rawAddress) {
  const parts = String(rawAddress || '').split(',').map(s => s.trim()).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const p of parts) {
    const k = p.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(p);
    }
  }
  return out.join(', ');
}

router.get('/billing-details', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    const rows = await query(
      `SELECT id, name, phone, address, state, pincode, owner_email, gstin_number,
              billing_legal_name, billing_address, billing_state, billing_state_code,
              billing_pincode, billing_email, billing_phone, gst_registered
       FROM restaurants WHERE id = $1 LIMIT 1`,
      [targetRestoId]
    );
    if (!rows || rows.length === 0) return res.status(404).json({ error: 'Restaurant not found' });
    const r = rows[0];
    return res.json({
      success: true,
      billing_details: {
        business_legal_name: r.billing_legal_name || r.name || '',
        restaurant_name: r.name || '',
        billing_address: dedupeAddressParts(r.billing_address || r.address || ''),
        billing_state: r.billing_state || r.state || '',
        billing_state_code: resolveStateCode(r.billing_state || r.state || '', r.billing_state_code || ''),
        billing_pincode: r.billing_pincode || r.pincode || '',
        billing_email: r.billing_email || r.owner_email || '',
        billing_phone: r.billing_phone || r.phone || '',
        gst_registered: Boolean(r.gst_registered === true || r.gst_registered === 1 || String(r.gst_registered) === '1' || r.gstin_number),
        gstin_number: r.gstin_number || ''
      }
    });
  } catch (err) {
    console.error('Fetch billing details error:', err);
    return res.status(500).json({ error: 'Failed to fetch billing details' });
  }
});

router.put('/billing-details', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) return res.status(401).json({ error: 'Restaurant identity is missing' });

    const body = req.body || {};
    const legalName = String(body.business_legal_name || '').trim();
    const restaurantName = String(body.restaurant_name || legalName).trim();
    const address = String(body.billing_address || '').trim();
    const state = String(body.billing_state || '').trim();
    const pincode = String(body.billing_pincode || '').trim();
    const email = String(body.billing_email || '').trim().toLowerCase();
    const phone = String(body.billing_phone || '').replace(/[^0-9+]/g, '').trim();
    const gstRegistered = Boolean(body.gst_registered === true || body.gst_registered === 'true' || body.gst_registered === 1);
    const gstin = String(body.gstin_number || '').trim().toUpperCase();

    if (!legalName || legalName.length < 2 || legalName.length > 120) {
      return res.status(400).json({ error: 'Business / legal name must be 2–120 characters.' });
    }
    if (!address || address.length < 5 || address.length > 350) {
      return res.status(400).json({ error: 'Billing address must be 5–350 characters.' });
    }
    if (!state || state.length < 2) {
      return res.status(400).json({ error: 'Please select a valid state.' });
    }
    if (!/^\d{6}$/.test(pincode)) {
      return res.status(400).json({ error: 'PIN code must be a valid 6-digit Indian PIN.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid contact email.' });
    }
    const phoneDigits = phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
    }
    if (gstRegistered && !/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/.test(gstin)) {
      return res.status(400).json({ error: 'Please enter a valid 15-character GSTIN (e.g. 10ABCDE1234F1Z5).' });
    }

    const stateCode = resolveStateCode(state, body.billing_state_code || '');
    await query(
      `UPDATE restaurants
       SET name = $1,
           billing_legal_name = $2,
           billing_address = $3,
           billing_state = $4,
           billing_state_code = $5,
           billing_pincode = $6,
           billing_email = $7,
           billing_phone = $8,
           gst_registered = $9,
           gstin_number = $10
       WHERE id = $11`,
      [
        restaurantName,
        legalName,
        address,
        state,
        stateCode,
        pincode,
        email,
        phoneDigits,
        gstRegistered,
        gstRegistered ? gstin : '',
        targetRestoId
      ]
    );

    await logPaymentAudit(targetRestoId, 'BILLING_DETAILS_UPDATED', {
      gst_registered: gstRegistered,
      state,
      pincode
    });
    clearSubStatusCache(targetRestoId);

    return res.json({
      success: true,
      message: 'Billing details saved successfully.',
      billing_details: {
        business_legal_name: legalName,
        restaurant_name: restaurantName,
        billing_address: address,
        billing_state: state,
        billing_state_code: stateCode,
        billing_pincode: pincode,
        billing_email: email,
        billing_phone: phoneDigits,
        gst_registered: gstRegistered,
        gstin_number: gstRegistered ? gstin : ''
      }
    });
  } catch (err) {
    console.error('Update billing details error:', err);
    return res.status(500).json({ error: 'Failed to update billing details' });
  }
});

function sanitizeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

router.get('/reports/export-csv', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    await backfillMissingInvoicesForRestaurant(targetRestoId);

    const mode = String(req.query?.mode || 'invoices').toLowerCase();
    const fromDate = String(req.query?.from || '').trim();
    const toDate = String(req.query?.to || '').trim();
    const statusFilter = String(req.query?.status || 'all').toLowerCase().trim();

    if (mode === 'payments') {
      const payRows = await query(
        `SELECT p.*, s.billing_cycle, sp.name AS plan_name, sp.key AS plan_key, r.name AS restaurant_name,
                bi.invoice_number, bi.taxable_amount, bi.gst_amount
         FROM payments p
         JOIN restaurants r ON r.id = p.restaurant_id
         LEFT JOIN subscriptions s ON p.subscription_id = s.id
         LEFT JOIN saas_plans sp ON s.plan_id = sp.id
         LEFT JOIN billing_invoices bi ON bi.payment_id = p.id
         WHERE p.restaurant_id = $1
         ORDER BY p.id DESC`,
        [targetRestoId]
      );
      const filtered = (payRows || []).filter((p) => {
        const dt = String(p.paid_at || p.created_at || '').slice(0, 10);
        if (fromDate && dt && dt < fromDate) return false;
        if (toDate && dt && dt > toDate) return false;
        const st = String(p.status || '').toUpperCase();
        const refSt = String(p.refund_status || 'NONE').toUpperCase();
        if (statusFilter === 'paid' && st !== 'SUCCESS') return false;
        if (statusFilter === 'pending' && !['PENDING', 'CREATED', 'INITIALIZED'].includes(st)) return false;
        if (statusFilter === 'failed' && !['FAILED', 'DECLINED', 'CANCELLED'].includes(st)) return false;
        if (statusFilter === 'refunded' && refSt !== 'REFUNDED' && st !== 'REFUNDED') return false;
        return true;
      });
      const headers = [
        'Transaction ID', 'Payment Date', 'Time (IST)', 'Business / Venue', 'Description', 'Plan',
        'Billing Cycle', 'Payment Method', 'Currency', 'Amount (INR)', 'Payment Status',
        'Refund Status', 'Refund Amount (INR)', 'Related Invoice Number', 'Failure Reason'
      ];
      let successSum = 0;
      let refundSum = 0;
      const csvRows = filtered.map((p) => {
        const dtObj = p.paid_at || p.created_at ? new Date(String(p.paid_at || p.created_at).replace(' ', 'T')) : null;
        const validDt = dtObj && !isNaN(dtObj.getTime()) ? dtObj : null;
        const dateStr = validDt ? validDt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '';
        const timeStr = validDt ? validDt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) : '';
        const amt = Number(p.amount ?? 0);
        const refAmt = Number(p.refund_amount ?? 0);
        if (String(p.status || '').toUpperCase() === 'SUCCESS') successSum = round2(successSum + amt);
        if (String(p.refund_status || '').toUpperCase() === 'REFUNDED') refundSum = round2(refundSum + (refAmt || amt));
        return [
          p.gateway_payment_id || `PAY-${p.id}`,
          dateStr,
          timeStr,
          p.restaurant_name || '',
          p.description || (p.payment_type === 'authorization' ? 'AutoPay Mandate Auth' : 'Subscription Payment'),
          p.plan_name || p.plan_key || 'Subscription',
          String(p.payment_type || '').toLowerCase().includes('yearly')
            ? 'yearly'
            : (String(p.payment_type || '').toLowerCase().includes('monthly') ? 'monthly' : (p.billing_cycle || 'monthly')),
          p.payment_method || 'Cashfree',
          p.currency || 'INR',
          amt.toFixed(2),
          p.status || '',
          p.refund_status || 'NONE',
          refAmt.toFixed(2),
          p.invoice_number || '-',
          p.failure_reason || ''
        ].map(sanitizeCsvCell).join(',');
      });
      const summaryRow = [
        'TOTAL (SUCCESS / REFUNDED)', '', '', '', '', '', '', '', 'INR',
        successSum.toFixed(2), '', '', refundSum.toFixed(2), '', ''
      ].map(sanitizeCsvCell).join(',');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="touchqr-payment-history-${new Date().toISOString().slice(0, 10)}.csv"`);
      return res.send(`\uFEFF${[headers.join(','), ...csvRows, summaryRow].join('\n')}`);
    }

    const invRows = await query(
      `SELECT * FROM billing_invoices WHERE restaurant_id = $1 ORDER BY id DESC`,
      [targetRestoId]
    );
    const filtered = (invRows || []).filter((inv) => {
      const dt = String(inv.issued_at || inv.created_at || '').slice(0, 10);
      if (fromDate && dt && dt < fromDate) return false;
      if (toDate && dt && dt > toDate) return false;
      const st = String(inv.payment_status || '').toUpperCase();
      const refSt = String(inv.refund_status || 'NONE').toUpperCase();
      if (statusFilter === 'paid' && st !== 'SUCCESS') return false;
      if (statusFilter === 'refunded' && refSt !== 'REFUNDED') return false;
      return true;
    });

    const supplierCfg = await getSupplierGstConfig();
    const useGstCsvTemplate = Boolean(supplierCfg.gst_registered) || filtered.some((inv) => Boolean(inv.is_gst_applied));

    if (!useGstCsvTemplate) {
      const headers = [
        'Invoice Number', 'Date', 'Business Name', 'Plan', 'Billing Period',
        'Amount (INR)', 'Payment Status', 'Transaction ID'
      ];
      let sumTotal = 0;
      const csvRows = filtered.map((inv) => {
        const pStart = String(inv.billing_period_start || inv.issued_at || '').slice(0, 10);
        const pEnd = String(inv.billing_period_end || '').slice(0, 10);
        const periodLabel = pEnd ? `${pStart} to ${pEnd}` : (inv.billing_cycle || 'monthly');
        const total = Number(inv.total_amount || 0);
        sumTotal = round2(sumTotal + total);
        return [
          inv.invoice_number,
          String(inv.issued_at || inv.created_at || '').slice(0, 10),
          inv.customer_legal_name || inv.customer_name || '',
          inv.plan_name || inv.plan_key || '',
          periodLabel,
          total.toFixed(2),
          String(inv.refund_status || '').toUpperCase() === 'REFUNDED' ? 'REFUNDED' : (inv.payment_status || 'SUCCESS'),
          inv.gateway_payment_id || ''
        ].map(sanitizeCsvCell).join(',');
      });
      const summaryRow = ['TOTAL', '', '', '', '', sumTotal.toFixed(2), '', ''].map(sanitizeCsvCell).join(',');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="touchqr-invoices-${new Date().toISOString().slice(0, 10)}.csv"`);
      return res.send(`\uFEFF${[headers.join(','), ...csvRows, summaryRow].join('\n')}`);
    }

    const headers = [
      'Invoice Number', 'Date', 'Restaurant Name', 'Plan', 'Billing Period',
      'Taxable Amount (INR)', 'GST Amount (INR)', 'Total Amount (INR)', 'Payment Status', 'Transaction ID',
      'Invoice Type', 'Customer GSTIN', 'Place of Supply', 'SAC Code', 'GST Rate (%)',
      'CGST (INR)', 'SGST (INR)', 'IGST (INR)'
    ];
    let sumTaxable = 0;
    let sumGst = 0;
    let sumTotal = 0;
    let sumCgst = 0;
    let sumSgst = 0;
    let sumIgst = 0;
    const csvRows = filtered.map((inv) => {
      const pStart = String(inv.billing_period_start || inv.issued_at || '').slice(0, 10);
      const pEnd = String(inv.billing_period_end || '').slice(0, 10);
      const periodLabel = pEnd ? `${pStart} to ${pEnd}` : (inv.billing_cycle || 'monthly');
      const taxable = Number(inv.taxable_amount || 0);
      const gst = Number(inv.gst_amount || 0);
      const total = Number(inv.total_amount || 0);
      const cgst = Number(inv.cgst_amount || 0);
      const sgst = Number(inv.sgst_amount || 0);
      const igst = Number(inv.igst_amount || 0);
      sumTaxable = round2(sumTaxable + taxable);
      sumGst = round2(sumGst + gst);
      sumTotal = round2(sumTotal + total);
      sumCgst = round2(sumCgst + cgst);
      sumSgst = round2(sumSgst + sgst);
      sumIgst = round2(sumIgst + igst);
      return [
        inv.invoice_number,
        String(inv.issued_at || inv.created_at || '').slice(0, 10),
        inv.customer_legal_name || inv.customer_name || '',
        inv.plan_name || inv.plan_key || '',
        periodLabel,
        taxable.toFixed(2),
        gst.toFixed(2),
        total.toFixed(2),
        String(inv.refund_status || '').toUpperCase() === 'REFUNDED' ? 'REFUNDED' : (inv.payment_status || 'SUCCESS'),
        inv.gateway_payment_id || '',
        inv.document_type === 'GST_TAX_INVOICE' ? 'GST Tax Invoice' : 'Normal Invoice',
        inv.customer_gstin || '',
        inv.place_of_supply || '',
        inv.is_gst_applied ? (inv.sac_code || '998314') : '',
        inv.is_gst_applied ? Number(inv.gst_rate || 0).toFixed(2) : '0.00',
        cgst.toFixed(2),
        sgst.toFixed(2),
        igst.toFixed(2)
      ].map(sanitizeCsvCell).join(',');
    });
    const summaryRow = [
      'TOTAL', '', '', '', '',
      sumTaxable.toFixed(2), sumGst.toFixed(2), sumTotal.toFixed(2), '', '',
      '', '', '', '', '',
      sumCgst.toFixed(2), sumSgst.toFixed(2), sumIgst.toFixed(2)
    ].map(sanitizeCsvCell).join(',');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="touchqr-invoices-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(`\uFEFF${[headers.join(','), ...csvRows, summaryRow].join('\n')}`);
  } catch (err) {
    console.error('Export CSV error:', err);
    return res.status(500).json({ error: 'Failed to export CSV' });
  }
});

router.get('/reports/monthly', authenticateToken, requireOwnerRole, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) return res.status(401).json({ error: 'Restaurant identity is missing' });
    await backfillMissingInvoicesForRestaurant(targetRestoId);

    const fromDate = String(req.query?.from || '').trim();
    const toDate = String(req.query?.to || '').trim();
    const statusFilter = String(req.query?.status || 'all').toLowerCase().trim();
    const invRows = await query(
      `SELECT * FROM billing_invoices WHERE restaurant_id = $1 ORDER BY id DESC`,
      [targetRestoId]
    );
    const filtered = (invRows || []).filter((inv) => {
      const dt = String(inv.issued_at || inv.created_at || '').slice(0, 10);
      if (fromDate && dt && dt < fromDate) return false;
      if (toDate && dt && dt > toDate) return false;
      const st = String(inv.payment_status || '').toUpperCase();
      const refSt = String(inv.refund_status || 'NONE').toUpperCase();
      if (statusFilter === 'paid' && st !== 'SUCCESS') return false;
      if (statusFilter === 'refunded' && refSt !== 'REFUNDED') return false;
      if (['pending', 'failed'].includes(statusFilter)) return false;
      return true;
    });

    const totals = filtered.reduce((acc, inv) => {
      acc.count += 1;
      acc.taxable_amount = round2(acc.taxable_amount + Number(inv.taxable_amount || 0));
      acc.cgst_amount = round2(acc.cgst_amount + Number(inv.cgst_amount || 0));
      acc.sgst_amount = round2(acc.sgst_amount + Number(inv.sgst_amount || 0));
      acc.igst_amount = round2(acc.igst_amount + Number(inv.igst_amount || 0));
      acc.gst_amount = round2(acc.gst_amount + Number(inv.gst_amount || 0));
      acc.total_amount = round2(acc.total_amount + Number(inv.total_amount || 0));
      return acc;
    }, { count: 0, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0, gst_amount: 0, total_amount: 0 });

    return res.json({ success: true, totals, invoices: filtered });
  } catch (err) {
    console.error('Monthly billing report error:', err);
    return res.status(500).json({ error: 'Failed to generate monthly report' });
  }
});

// ==========================================
// 5. CANCEL MANDATE / SUBSCRIPTION
// ==========================================
router.post('/cancel-mandate', authenticateToken, requireOwnerRole, requireNonImpersonatedAdmin, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const restoCheckRows = await query('SELECT * FROM restaurants WHERE id = $1 LIMIT 1', [targetRestoId]);
    const currentResto = restoCheckRows[0] || {};
    if (isAuthoritativeComplimentaryTenant(currentResto)) {
      return res.status(403).json({
        error: 'COMPLIMENTARY_VIP_MANAGED',
        message: 'Complimentary VIP accounts are managed by TouchQR Super Admin.'
      });
    }

    // Find the current Cashfree/paid subscription (never touch admin_granted VIP rows)
    const subRows = await query(
      `SELECT s.*, r.trial_ends_at, r.plan_expires_at, r.mandate_status
       FROM subscriptions s
       JOIN restaurants r ON r.id = s.restaurant_id
       WHERE s.restaurant_id = $1
         AND COALESCE(s.gateway, 'cashfree') != 'admin_granted'
         AND UPPER(COALESCE(s.subscription_type, 'PAID')) != 'ADMIN_GRANTED'
         AND s.status IN ('trialing', 'pending', 'active', 'awaiting_charge', 'payment_failed', 'paused')
       ORDER BY CASE
         WHEN s.status IN ('active', 'trialing') THEN 0
         WHEN s.status IN ('awaiting_charge', 'payment_failed', 'paused') THEN 1
         WHEN s.status = 'pending' THEN 2
         ELSE 3
       END ASC, s.id DESC LIMIT 1`,
      [targetRestoId]
    );
    const sub = subRows[0];

    if (!sub) {
      return res.status(404).json({ success: false, error: 'No active subscription found' });
    }

    if (String(sub.mandate_status || '').toLowerCase() === 'one_time') {
      return res.status(400).json({
        success: false,
        error: 'NO_AUTOPAY_MANDATE',
        message: 'One-time plans do not have an active AutoPay mandate to cancel. Your plan will expire automatically at the end of the paid period.'
      });
    }

    // Idempotency: if already cancel-requested, return existing state
    if (sub.cancel_requested_at) {
      const accessUntil = sub.current_period_end || sub.trial_ends_at || sub.plan_expires_at;
      return res.json({
        success: true,
        already_cancelled: true,
        cancel_requested_at: sub.cancel_requested_at,
        auto_renew: 0,
        access_until: accessUntil,
        message: 'Cancellation was already requested. Access continues until the current period ends.'
      });
    }

    // Call Cashfree to cancel future AutoPay (when real Cashfree subscription is active or bank_approval_pending)
    if (sub.gateway === 'cashfree' && sub.gateway_subscription_id && ['active', 'bank_approval_pending'].includes(String(sub.mandate_status || '').toLowerCase())) {
      const cfConfig = await getCashfreeConfigAsync();
      if (cfConfig.isConfigured) {
        const strictGatewayCancel =
          cfConfig.environment === 'production' &&
          !process.env.TEST_DATABASE_URL &&
          process.env.NODE_ENV !== 'test';
        const cancelUrl = `${cfConfig.baseUrl}/subscriptions/${encodeURIComponent(sub.gateway_subscription_id)}/cancel`;
        let cfRes = null;
        let cfData = {};
        try {
          cfRes = await fetch(cancelUrl, {
            method: 'POST',
            headers: {
              'x-api-version': cfConfig.apiVersion,
              'x-client-id': cfConfig.clientId,
              'x-client-secret': cfConfig.clientSecret,
              'Content-Type': 'application/json'
            }
          });
          cfData = await cfRes.json().catch(() => ({}));
        } catch (cfErr) {
          if (strictGatewayCancel) {
            console.error('[Cancel] Cashfree cancel network error:', cfErr.message);
            return res.status(502).json({ error: 'GATEWAY_CANCEL_FAILED', message: 'Unable to reach Cashfree to cancel AutoPay mandate. Please retry.' });
          }
          console.warn('[Cancel] Cashfree cancel network warning (proceeding locally):', cfErr.message);
          await logPaymentAudit(targetRestoId, 'CASHFREE_CANCEL_SYNC_WARNING', {
            subscription_id: sub.gateway_subscription_id,
            reason: cfErr.message
          });
        }
        if (cfRes) {
          const cfStatusUpper = String(cfData.subscription_status || '').toUpperCase();
          if (!cfRes.ok && cfStatusUpper !== 'CANCELLED' && cfRes.status !== 404) {
            if (strictGatewayCancel) {
              console.error('[Cancel] Cashfree cancel rejected:', { status: cfRes.status, cfData });
              return res.status(502).json({
                error: 'GATEWAY_CANCEL_FAILED',
                message: cfData.message || 'Cashfree rejected the mandate cancellation request. Please retry or contact support.'
              });
            }
            console.warn('[Cancel] Cashfree cancel rejected in non-prod/test (proceeding locally):', { status: cfRes.status, cfData });
            await logPaymentAudit(targetRestoId, 'CASHFREE_CANCEL_SYNC_WARNING', {
              subscription_id: sub.gateway_subscription_id,
              status: cfRes.status,
              gateway_message: cfData.message || null
            });
          } else {
            console.log('[Cancel] Cashfree cancel response:', { status: cfRes.status, sub_status: cfData.subscription_status });
          }
        }
      }
    }

    const nowISO = new Date().toISOString();
    const reason = req.body?.reason || null;

    // Update subscription: mark cancel requested, turn off auto-renew
    // DO NOT change status to cancelled yet - current period continues
    await query(
      `UPDATE subscriptions SET cancel_requested_at = $1, auto_renew = 0, cancellation_reason = $2, updated_at = $3
       WHERE id = $4`,
      [nowISO, reason, nowISO, sub.id]
    );

    // Update restaurant: stop future auto-debit, but do NOT set active = 0
    await query(
      "UPDATE restaurants SET auto_debit_enabled = 0, mandate_status = 'cancelled' WHERE id = $1 AND (mandate_status IS NULL OR mandate_status != 'admin_granted')",
      [targetRestoId]
    );

    // Compute access_until
    const accessUntil = sub.current_period_end || sub.trial_ends_at || sub.plan_expires_at;

    await logPaymentAudit(targetRestoId, 'SUBSCRIPTION_CANCEL_REQUESTED', {
      subscription_id: sub.gateway_subscription_id,
      cancel_requested_at: nowISO,
      access_until: accessUntil,
      reason: reason
    });
    clearSubStatusCache(targetRestoId);

    res.json({
      success: true,
      cancel_requested_at: nowISO,
      auto_renew: 0,
      access_until: accessUntil,
      message: `Subscription cancellation scheduled. Your access continues until ${accessUntil ? new Date(accessUntil).toLocaleDateString('en-IN') : 'the end of your current period'}.`
    });
  } catch (err) {
    console.error('Cancel mandate error:', err);
    res.status(500).json({ error: 'Failed to cancel subscription' });
  }
});

// ==========================================
// 5B. REACTIVATE SCHEDULED CANCELLATION
// ==========================================
router.post('/reactivate', authenticateToken, requireOwnerRole, requireNonImpersonatedAdmin, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    const restoRows = await query('SELECT * FROM restaurants WHERE id = $1 LIMIT 1', [targetRestoId]);
    const currentResto = restoRows[0];
    if (!currentResto) {
      return res.status(404).json({ error: 'Restaurant not found' });
    }
    if (isAuthoritativeComplimentaryTenant(currentResto)) {
      return res.status(403).json({
        error: 'COMPLIMENTARY_VIP_MANAGED',
        message: 'Complimentary VIP accounts are managed by TouchQR Super Admin.'
      });
    }

    const subRows = await query(
      `SELECT * FROM subscriptions
       WHERE restaurant_id = $1
         AND COALESCE(gateway, 'cashfree') != 'admin_granted'
         AND status IN ('active', 'trialing')
         AND cancel_requested_at IS NOT NULL
       ORDER BY id DESC LIMIT 1`,
      [targetRestoId]
    );
    const sub = subRows[0];
    if (!sub) {
      return res.status(400).json({ error: 'NO_PENDING_CANCELLATION', message: 'No recoverable pending cancellation found. Please authorize a fresh AutoPay mandate.' });
    }

    const periodEnd = parseFlexibleDate(sub.current_period_end || sub.trial_end || currentResto.plan_expires_at || currentResto.trial_ends_at);
    if (periodEnd && periodEnd.getTime() < Date.now()) {
      return res.status(400).json({ error: 'PERIOD_EXPIRED', message: 'Your billing period has already expired. Please authorize a new subscription mandate.' });
    }

    // Verify live gateway mandate state so we never promote failed/pending/terminated mandates to active
    let verifiedGatewayActive = false;
    if (sub.gateway === 'cashfree' && sub.gateway_subscription_id) {
      const cfConfig = await getCashfreeConfigAsync();
      if (cfConfig.isConfigured) {
        const cfStatus = await fetchCashfreeSubscriptionStatus(sub.gateway_subscription_id);
        const cfState = String(cfStatus.subscription_status || '').toUpperCase();
        if (!cfStatus.success) {
          return res.status(502).json({
            error: 'GATEWAY_STATUS_CHECK_FAILED',
            message: 'Unable to verify Cashfree mandate status right now. Please retry.'
          });
        }
        if (['CANCELLED', 'EXPIRED', 'VOID', 'FAILED', 'REJECTED'].includes(cfState)) {
          return res.status(409).json({
            error: 'GATEWAY_MANDATE_TERMINATED',
            reauthorization_required: true,
            message: 'Cashfree mandate is already terminated on the bank side. Please set up a fresh AutoPay mandate.'
          });
        }
        if (!['ACTIVE', 'COMPLETED'].includes(cfState)) {
          return res.status(409).json({
            error: 'MANDATE_NOT_ACTIVE',
            reauthorization_required: cfState === 'PAUSED',
            message: `Cashfree mandate status is ${cfState || 'PENDING'} and cannot resume AutoPay until authorized.`
          });
        }
        verifiedGatewayActive = true;
      }
    }

    const nowISO = new Date().toISOString();
    await query(
      `UPDATE subscriptions SET cancel_requested_at = NULL, cancellation_reason = NULL, auto_renew = 1, updated_at = $1 WHERE id = $2`,
      [nowISO, sub.id]
    );
    if (verifiedGatewayActive || String(currentResto.mandate_status || '').toLowerCase() === 'active') {
      await query(
        `UPDATE restaurants SET auto_debit_enabled = 1, mandate_status = 'active' WHERE id = $1`,
        [targetRestoId]
      );
    }

    await logPaymentAudit(targetRestoId, 'SUBSCRIPTION_REACTIVATED', { subscription_id: sub.gateway_subscription_id });
    clearSubStatusCache(targetRestoId);

    res.json({
      success: true,
      auto_renew: 1,
      message: 'Auto-renew reactivated successfully.'
    });
  } catch (err) {
    console.error('Reactivate subscription error:', err);
    res.status(500).json({ error: 'Failed to reactivate subscription' });
  }
});

// ==========================================
// 6. CHANGE PLAN
// ==========================================
router.post('/change-plan', authenticateToken, requireOwnerRole, requireNonImpersonatedAdmin, async (req, res) => {
  try {
    const targetRestoId = req.user?.restaurant_id;
    if (!targetRestoId) {
      return res.status(401).json({ error: 'Restaurant identity is missing from authentication context' });
    }

    // Only accept plan key - NEVER accept price/amount from frontend
    const planKeyInput = req.body.plan || req.body.plan_key || req.body.plan_tier;
    const targetPlanKey = (planKeyInput || '').toLowerCase().trim();

    if (!targetPlanKey) {
      return res.status(400).json({ error: 'Plan key is required', message: 'Please specify a valid plan (basic, pro, enterprise).' });
    }

    // Resolve authoritative price from saas_plans table
    const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [targetPlanKey]);
    const targetPlan = planRows[0];

    if (!targetPlan || targetPlan.is_active === 0 || targetPlan.is_active === false) {
      return res.status(400).json({ error: 'Invalid plan', message: `Plan '${targetPlanKey}' does not exist or is inactive.` });
    }

    // 🛡️ Industry Vertical Plan Hopping & VIP Check
    const restoIndustryRows = await query('SELECT * FROM restaurants WHERE id = $1', [targetRestoId]);
    const currentRestoForPlan = restoIndustryRows[0] || {};
    if (isAuthoritativeComplimentaryTenant(currentRestoForPlan)) {
      return res.status(403).json({
        error: 'COMPLIMENTARY_VIP_MANAGED',
        message: 'Complimentary VIP accounts cannot change paid SaaS plans self-serve.'
      });
    }

    const changePlanProfile = resolveBusinessProfile(currentRestoForPlan || {});
    const tenantIndustry = changePlanProfile.service_model === 'hotel' ? 'hotel' : (changePlanProfile.service_model === 'cinema' ? 'cinema' : 'restaurant');

    const planIndustry = (targetPlan.industry || 'restaurant').toLowerCase();
    if (planIndustry !== tenantIndustry) {
      return res.status(403).json({
        error: 'industry_mismatch',
        message: `Plan '${targetPlan.name}' belongs to the ${planIndustry} industry. Your venue is registered under ${tenantIndustry}. Please select a plan matching your industry.`
      });
    }

    // Get current Cashfree/paid subscription (never target admin_granted VIP rows)
    const subRows = await query(
      `SELECT s.*, r.plan_tier, r.trial_ends_at, r.plan_expires_at
       FROM subscriptions s
       JOIN restaurants r ON r.id = s.restaurant_id
       WHERE s.restaurant_id = $1
         AND COALESCE(s.gateway, 'cashfree') != 'admin_granted'
         AND UPPER(COALESCE(s.subscription_type, 'PAID')) != 'ADMIN_GRANTED'
         AND s.status IN ('trialing', 'active', 'pending')
       ORDER BY CASE
         WHEN s.status IN ('active', 'trialing') THEN 0
         WHEN s.status = 'pending' THEN 1
         ELSE 2
       END ASC, s.id DESC LIMIT 1`,
      [targetRestoId]
    );
    const sub = subRows[0];

    if (!sub) {
      return res.status(400).json({ error: 'No active subscription', message: 'No active subscription found to change plan.' });
    }

    // Allow cancelling a pending scheduled plan change by switching back to current plan
    const currentPlanKey = (sub.plan_tier || 'pro').toLowerCase();
    if (currentPlanKey === targetPlanKey) {
      if (sub.scheduled_plan_key) {
        const nowISO = new Date().toISOString();
        await query(
          `UPDATE subscriptions SET scheduled_plan_id = NULL, scheduled_plan_key = NULL, plan_change_effective_at = NULL, updated_at = $1 WHERE id = $2`,
          [nowISO, sub.id]
        );
        clearSubStatusCache(targetRestoId);
        return res.json({
          success: true,
          effective: 'cancelled_scheduled_change',
          from_plan: currentPlanKey,
          to_plan: targetPlanKey,
          message: `Scheduled switch to ${sub.scheduled_plan_key} has been cancelled. You remain on ${targetPlan.name}.`
        });
      }
      return res.status(400).json({ error: 'Same plan', message: `You are already on the ${targetPlanKey} plan.` });
    }

    // Reject if cancellation already requested
    if (sub.cancel_requested_at) {
      return res.status(400).json({ error: 'Cancellation pending', message: 'Cannot change plan while cancellation is pending. Please reactivate first.' });
    }

    const wasCustomDeal = hasCustomPlanPrice(currentRestoForPlan);
    const nowISO = new Date().toISOString();
    const targetPrice = Number(targetPlan.price);
    const currentPlanRows = await query('SELECT price FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [currentPlanKey]);
    const currentPrice = Number(currentPlanRows[0]?.price ?? sub.amount ?? 0);
    const isHigherPrice = targetPrice > currentPrice;
    const isYearlySub = String(sub.billing_cycle || '').toLowerCase() === 'yearly' || String(currentRestoForPlan.mandate_status || '').toLowerCase() === 'one_time';
    const effectiveCyclePrice = isYearlySub ? resolveEffectiveYearlyPrice(currentRestoForPlan, targetPlan, targetPlanKey) : targetPrice;
    const effectiveCycleUnit = isYearlySub ? 'year' : 'month';

    // TRIAL: Immediate plan change for same/lower price; higher price schedules pending Cashfree re-auth
    if (sub.status === 'trialing' || sub.status === 'pending') {
      if (isHigherPrice && sub.gateway === 'cashfree' && sub.gateway_subscription_id) {
        const trialEffectiveDate = parseFlexibleDate(sub.trial_ends_at || sub.plan_expires_at)?.toISOString() || nowISO;
        await query(
          `UPDATE subscriptions SET scheduled_plan_id = $1, scheduled_plan_key = $2, plan_change_effective_at = $3, updated_at = $4
           WHERE id = $5`,
          [targetPlan.id, targetPlanKey, trialEffectiveDate, nowISO, sub.id]
        );

        await logPaymentAudit(targetRestoId, 'PLAN_UPGRADE_SCHEDULED_TRIAL', {
          from_plan: currentPlanKey,
          to_plan: targetPlanKey,
          new_price: targetPrice,
          effective: 'next_charge',
          reauthorization_required: true,
          trial_end: sub.trial_ends_at || sub.plan_expires_at
        });
        await recordPlanHistory({
          restaurantId: targetRestoId,
          subscriptionId: sub.id,
          fromPlanKey: currentPlanKey,
          toPlanKey: targetPlanKey,
          changeType: 'upgrade',
          effectiveMode: 'next_charge',
          amount: targetPrice,
          notes: 'Upgrade scheduled during free trial'
        });
        clearSubStatusCache(targetRestoId);

        return res.json({
          success: true,
          effective: 'next_charge',
          from_plan: currentPlanKey,
          to_plan: targetPlanKey,
          new_price: targetPrice,
          reauthorization_required: true,
          trial_ends_at: sub.trial_ends_at || sub.plan_expires_at,
          message: `Upgrade to ${targetPlan.name} scheduled. Re-authorization on Cashfree is required for ₹${targetPrice}/month before the first charge.`
        });
      }

      await query(
        `UPDATE subscriptions SET plan_id = $1, amount = $2, scheduled_plan_key = NULL, scheduled_plan_id = NULL, plan_change_effective_at = NULL, updated_at = $3
         WHERE id = $4`,
        [targetPlan.id, effectiveCyclePrice, nowISO, sub.id]
      );

      await query(
        `UPDATE restaurants SET plan_tier = $1, plan_price = $2, custom_plan_price = NULL, feature_overrides = NULL WHERE id = $3`,
        [targetPlan.key, targetPrice, targetRestoId]
      );

      await logPaymentAudit(targetRestoId, 'PLAN_CHANGED_TRIAL', {
        from_plan: currentPlanKey,
        to_plan: targetPlanKey,
        new_price: effectiveCyclePrice,
        effective: 'immediate',
        reauthorization_required: isHigherPrice,
        trial_end: sub.trial_ends_at || sub.plan_expires_at
      });
      await recordPlanHistory({
        restaurantId: targetRestoId,
        subscriptionId: sub.id,
        fromPlanKey: currentPlanKey,
        toPlanKey: targetPlanKey,
        changeType: isHigherPrice ? 'upgrade' : 'downgrade',
        effectiveMode: 'immediate',
        amount: effectiveCyclePrice,
        notes: 'Plan changed during free trial'
      });
      clearSubStatusCache(targetRestoId);

      return res.json({
        success: true,
        effective: 'immediate',
        from_plan: currentPlanKey,
        to_plan: targetPlanKey,
        new_price: effectiveCyclePrice,
        reauthorization_required: isHigherPrice,
        trial_ends_at: sub.trial_ends_at || sub.plan_expires_at,
        message: `Plan changed to ${targetPlan.name}. Your trial continues unchanged. First charge after trial will be ₹${effectiveCyclePrice}/${effectiveCycleUnit}.`
      });
    }

    // ACTIVE SUBSCRIPTION: Schedule plan change at next billing boundary
    const rawEffectiveAt = sub.current_period_end || sub.plan_expires_at;
    const effectiveDt = parseFlexibleDate(rawEffectiveAt);
    const effectiveAt = effectiveDt ? effectiveDt.toISOString() : null;

    if (!effectiveAt) {
      return res.status(400).json({ error: 'No billing period end date found', message: 'Cannot determine when to switch plans.' });
    }

    await query(
      `UPDATE subscriptions SET scheduled_plan_id = $1, scheduled_plan_key = $2, plan_change_effective_at = $3, updated_at = $4
       WHERE id = $5`,
      [targetPlan.id, targetPlanKey, effectiveAt, nowISO, sub.id]
    );

    await logPaymentAudit(targetRestoId, 'PLAN_CHANGE_SCHEDULED', {
      from_plan: currentPlanKey,
      to_plan: targetPlanKey,
      new_price: targetPrice,
      effective_at: effectiveAt,
      reauthorization_required: isHigherPrice
    });
    clearSubStatusCache(targetRestoId);

    res.json({
      success: true,
      effective: 'next_billing_cycle',
      from_plan: currentPlanKey,
      to_plan: targetPlanKey,
      new_price: effectiveCyclePrice,
      effective_at: effectiveAt,
      reauthorization_required: isHigherPrice,
      message: (isHigherPrice
        ? `Plan change scheduled. Your current ${currentPlanKey} plan continues until ${new Date(effectiveAt).toLocaleDateString('en-IN')}. ${targetPlan.name} (₹${effectiveCyclePrice}/${effectiveCycleUnit}) will take effect at your next billing cycle.`
        : `Plan change scheduled. Your current ${currentPlanKey} plan continues until ${new Date(effectiveAt).toLocaleDateString('en-IN')}. ${targetPlan.name} (₹${effectiveCyclePrice}/${effectiveCycleUnit}) will activate from your next billing cycle.`)
        + (wasCustomDeal ? ' Your custom pricing & feature overrides will reset to standard plan defaults when the switch activates.' : '')
    });
  } catch (err) {
    console.error('Change plan error:', err);
    res.status(500).json({ error: 'Failed to change plan' });
  }
});

function verifyCustomerOrderToken(order, providedToken) {
  if (!order?.tracking_token_hash || !providedToken || typeof providedToken !== 'string') return false;
  const clean = providedToken.trim();
  if (!clean) return false;
  try {
    const provHash = crypto.createHash('sha256').update(clean).digest('hex');
    const expBuf = Buffer.from(String(order.tracking_token_hash), 'hex');
    const provBuf = Buffer.from(provHash, 'hex');
    return expBuf.length > 0 && expBuf.length === provBuf.length && crypto.timingSafeEqual(expBuf, provBuf);
  } catch {
    return false;
  }
}

const customerPgCreateLocks = new Map();

// POST /api/payment/customer-order/create - Initiate PhonePe PG Standard Checkout v2 session for a placed customer order
router.post('/customer-order/create', publicTrackingRateLimiter, async (req, res) => {
  const rawOrdIdForLock = parseInt(req.body?.order_id, 10);
  const lockKey = rawOrdIdForLock > 0 ? String(rawOrdIdForLock) : null;
  let releasePgLock = null;
  if (lockKey) {
    while (customerPgCreateLocks.has(lockKey)) {
      try { await customerPgCreateLocks.get(lockKey); } catch { }
    }
    const lockPromise = new Promise((resolve) => { releasePgLock = resolve; });
    customerPgCreateLocks.set(lockKey, lockPromise);
  }
  try {
    await ensureOrderColumns();
    const orderId = rawOrdIdForLock;
    const trackingToken = req.headers['x-order-tracking-token'] || req.body?.tracking_token;
    if (!orderId || orderId <= 0) {
      return res.status(400).json({ error: 'invalid_order_id', message: 'Valid order ID required.' });
    }
    if (!trackingToken) {
      return res.status(401).json({ error: 'missing_tracking_token', message: 'Order tracking token required.' });
    }

    const orderRows = await query(
      `SELECT o.id, o.restaurant_id, o.order_number, o.table_number, o.customer_name, o.customer_phone,
              o.parent_order_id, o.session_id, o.order_type, o.delivery_slot, o.sent_to_kds, o.cf_order_id,
              o.total_amount, o.grand_total_amount, o.is_settled, o.payment_status, o.status,
              o.tracking_token_hash, r.slug, r.name AS restaurant_name, r.phone AS restaurant_phone
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = $1`,
      [orderId]
    );
    if (!orderRows || orderRows.length === 0) {
      return res.status(404).json({ error: 'order_not_found', message: 'Order not found.' });
    }
    const order = orderRows[0];
    if (!verifyCustomerOrderToken(order, trackingToken)) {
      return res.status(403).json({ error: 'invalid_tracking_token', message: 'Invalid tracking token.' });
    }
    if (order.is_settled === 1 || order.is_settled === '1' || order.is_settled === true || String(order.payment_status || '').toLowerCase() === 'paid') {
      return res.status(400).json({ error: 'already_paid', message: 'Order is already paid.' });
    }
    if (['cancelled', 'rejected', 'completed'].includes(String(order.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'order_closed', message: 'Order was closed or cancelled.' });
    }

    const ppConfig = await getPhonePeConfigForRestaurant(order.restaurant_id);
    if (!ppConfig || !ppConfig.isConfigured) {
      return res.status(503).json({ error: 'pg_not_configured', message: 'PhonePe payment gateway is not configured.' });
    }

    const authoritativeAmount = Math.round((Number(order.grand_total_amount || order.total_amount || 0)) * 100) / 100;
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0) {
      return res.status(400).json({ error: 'invalid_amount', message: 'Order payable amount must be greater than zero.' });
    }

    // Prevent double charging: if a prior PhonePe merchantOrderId exists and already completed on PhonePe, verify & settle immediately
    if (order.cf_order_id) {
      try {
        const prevStatus = await fetchPhonePeOrderStatus(order.cf_order_id, ppConfig);
        const expectedPaise = Math.round(authoritativeAmount * 100);
        if (prevStatus.state === 'COMPLETED' && prevStatus.amount >= expectedPaise - 50) {
          const ppTxnRef = prevStatus.paymentDetails?.[0]?.transactionId || order.cf_order_id;
          const isPrevInterval = String(order.delivery_slot || '').toLowerCase() === 'interval';
          const prevNextStatus = String(order.status || 'pending').toLowerCase() === 'pending' ? (isPrevInterval ? 'accepted' : 'kitchen') : order.status;
          const prevNextKds = isPrevInterval ? (Number(order.sent_to_kds) || 0) : 1;
          const prevUpdatedRows = await query(
            `UPDATE orders
             SET is_settled = 1,
                 payment_status = 'paid',
                 payment_method = 'phonepe_pg',
                 payment_reference = $1,
                 status = CASE WHEN status = 'pending' THEN $4 ELSE status END,
                 sent_to_kds = CASE WHEN $5 = 1 THEN 1 ELSE sent_to_kds END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $2 AND restaurant_id = $3 AND (is_settled = 0 OR is_settled IS NULL) AND status NOT IN ('cancelled', 'rejected')
             RETURNING id`,
            [ppTxnRef, order.id, order.restaurant_id, prevNextStatus, prevNextKds]
          );
          if (prevUpdatedRows && prevUpdatedRows.length > 0) {
            await ensureSettledCounterToken(order.id, order.restaurant_id);
            const rawT = String(order.table_number || '').trim();
            const prevSpType = String(order.order_type || '').toLowerCase() === 'takeaway' || rawT.toLowerCase() === 'counter'
              ? 'counter'
              : (/^(?:screen|seat|audi)\b|^s?\d+-[a-z0-9]+-\d+/i.test(rawT) || String(order.order_type || '').toLowerCase() === 'seat_service')
                ? 'cinema_seat'
                : /^room\b/i.test(rawT) || String(order.order_type || '').toLowerCase() === 'room_service'
                  ? 'room'
                  : 'table';
            publishOrderLiveEvent(order.restaurant_id, {
              orderId: order.id,
              primaryOrderId: order.parent_order_id || order.id,
              sessionId: order.session_id || null,
              tableNumber: order.table_number || null,
              spaceType: prevSpType,
              status: prevNextStatus,
              sent_to_kds: prevNextKds,
              is_settled: 1,
              payment_method: 'phonepe_pg',
              payment_status: 'paid'
            });
            dispatchRestaurantPushSafe(order.restaurant_id, {
              title: `💳 Paid Order #${order.order_number || order.id}`,
              body: `${order.table_number || 'Seat Guest'} paid online via PhonePe (₹${authoritativeAmount})`,
              tab: 'orders',
              type: 'order_alert',
              orderId: order.id,
              spaceType: prevSpType,
              spaceNumber: order.table_number || null
            });
          }
          return res.json({
            success: true,
            already_paid: true,
            verified: true,
            gateway: 'phonepe',
            merchant_order_id: order.cf_order_id,
            cf_order_id: order.cf_order_id,
            payment_status: 'paid',
            is_settled: 1,
            status: prevNextStatus
          });
        }
      } catch (_) { }
    }

    const cleanSlug = order.slug || String(req.body?.slug || '').trim().toLowerCase();
    const baseUrl = getAppBaseUrl(req);
    const requestedReturnUrl = req.body?.return_url;
    const isSafeReturn = await isAllowedClientReturnUrl(requestedReturnUrl, req);
    const defaultReturn = `${baseUrl}/${cleanSlug}?pp_cust_verify=1&order_id=${order.id}`;
    const safeReturnUrl = isSafeReturn ? requestedReturnUrl : defaultReturn;

    const ppMerchantOrderId = `tq_pp_${order.restaurant_id}_${order.id}_${Date.now()}`;
    let ppSession = null;
    try {
      ppSession = await createPhonePePayment({
        merchantOrderId: ppMerchantOrderId,
        amountPaise: Math.round(authoritativeAmount * 100),
        redirectUrl: safeReturnUrl,
        metaInfo: {
          udf1: String(order.id),
          udf2: String(order.restaurant_id),
          udf3: String(order.table_number || '')
        },
        configOverride: ppConfig
      });
    } catch (ppErr) {
      return res.status(502).json({
        error: 'gateway_session_failed',
        message: ppErr?.message || 'Unable to create PhonePe payment session.'
      });
    }

    await query(
      `UPDATE orders
       SET cf_order_id = $1,
           payment_method = 'phonepe_pg',
           payment_status = CASE WHEN LOWER(COALESCE(payment_status, 'unpaid')) IN ('unpaid', 'pay_at_seat', 'awaiting_verification', 'awaiting_pg') THEN 'awaiting_pg' ELSE payment_status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND restaurant_id = $3 AND (is_settled = 0 OR is_settled IS NULL) AND status NOT IN ('cancelled', 'rejected', 'completed')`,
      [ppMerchantOrderId, order.id, order.restaurant_id]
    );

    res.json({
      success: true,
      gateway: 'phonepe',
      merchant_order_id: ppMerchantOrderId,
      cf_order_id: ppMerchantOrderId,
      redirect_url: ppSession.redirectUrl,
      token_url: ppSession.redirectUrl,
      amount: authoritativeAmount,
      environment: ppConfig.environment,
      is_sandbox: Boolean(ppConfig.isSandbox)
    });
  } catch (err) {
    console.error('Create customer PG order error:', err);
    res.status(500).json({ error: 'Failed to create online payment session' });
  } finally {
    if (lockKey) {
      customerPgCreateLocks.delete(lockKey);
      if (releasePgLock) releasePgLock();
    }
  }
});

// POST /api/payment/customer-order/verify - Authoritatively verify Cashfree PG status before marking settled
router.post('/customer-order/verify', publicTrackingRateLimiter, async (req, res) => {
  try {
    await ensureOrderColumns();
    const orderId = parseInt(req.body?.order_id, 10);
    const trackingToken = req.headers['x-order-tracking-token'] || req.body?.tracking_token;
    if (!orderId || orderId <= 0) {
      return res.status(400).json({ error: 'invalid_order_id', message: 'Valid order ID required.' });
    }
    if (!trackingToken) {
      return res.status(401).json({ error: 'missing_tracking_token', message: 'Order tracking token required.' });
    }

    const orderRows = await query(
      `SELECT id, order_number, restaurant_id, table_number, parent_order_id, session_id, status,
              order_type, delivery_slot, sent_to_kds,
              total_amount, grand_total_amount, is_settled, payment_status, payment_reference,
              cf_order_id, tracking_token_hash
       FROM orders WHERE id = $1`,
      [orderId]
    );
    if (!orderRows || orderRows.length === 0) {
      return res.status(404).json({ error: 'order_not_found', message: 'Order not found.' });
    }
    const order = orderRows[0];
    if (!verifyCustomerOrderToken(order, trackingToken)) {
      return res.status(403).json({ error: 'invalid_tracking_token', message: 'Invalid tracking token.' });
    }
    if (['cancelled', 'rejected'].includes(String(order.status || '').toLowerCase())) {
      return res.status(400).json({ error: 'order_closed', message: 'Cannot verify payment for a cancelled or rejected order.' });
    }
    if ((order.is_settled === 1 || order.is_settled === '1' || order.is_settled === true) && String(order.payment_status || '').toLowerCase() === 'paid') {
      return res.json({
        success: true,
        verified: true,
        already_verified: true,
        payment_status: 'paid',
        is_settled: 1,
        payment_reference: order.payment_reference || order.cf_order_id
      });
    }
    if (!order.cf_order_id) {
      return res.status(400).json({ error: 'missing_pg_order', message: 'No online payment session exists for this order.' });
    }

    const ppConfig = await getPhonePeConfigForRestaurant(order.restaurant_id);
    if (!ppConfig || !ppConfig.isConfigured) {
      return res.status(503).json({ error: 'pg_not_configured', message: 'PhonePe payment gateway is not configured.' });
    }

    const ppStatus = await fetchPhonePeOrderStatus(order.cf_order_id, ppConfig);
    const expectedAmt = Math.round((Number(order.grand_total_amount || order.total_amount || 0)) * 100) / 100;
    const expectedPaise = Math.round(expectedAmt * 100);
    const paidAmt = Math.round((Number(ppStatus?.amount || 0) / 100) * 100) / 100;
    const isPaidStatus = ppStatus.state === 'COMPLETED' && ppStatus.amount >= expectedPaise - 50;

    if (!isPaidStatus) {
      return res.status(402).json({
        success: false,
        verified: false,
        order_status: ppStatus?.state || 'PENDING',
        message: 'Payment is not yet completed with PhonePe.'
      });
    }

    const ppTxnRef = ppStatus.paymentDetails?.[0]?.transactionId || order.cf_order_id;
    const isIntervalHold = String(order.delivery_slot || '').toLowerCase() === 'interval';
    const nextStatusOnVerify = String(order.status || 'pending').toLowerCase() === 'pending'
      ? (isIntervalHold ? 'accepted' : 'kitchen')
      : order.status;
    const nextSentToKdsOnVerify = isIntervalHold ? (Number(order.sent_to_kds) || 0) : 1;

    const updatedPaidRows = await query(
      `UPDATE orders
       SET is_settled = 1,
           payment_status = 'paid',
           payment_method = 'phonepe_pg',
           payment_reference = $1,
           status = CASE WHEN status = 'pending' THEN $4 ELSE status END,
           sent_to_kds = CASE WHEN $5 = 1 THEN 1 ELSE sent_to_kds END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
         AND restaurant_id = $3
         AND (is_settled = 0 OR is_settled IS NULL)
         AND status NOT IN ('cancelled', 'rejected')
       RETURNING id, status, sent_to_kds`,
      [ppTxnRef, order.id, order.restaurant_id, nextStatusOnVerify, nextSentToKdsOnVerify]
    );
    if (!updatedPaidRows || updatedPaidRows.length === 0) {
      return res.status(409).json({ error: 'order_state_changed', message: 'Order was closed or already settled.' });
    }
    const verifiedStatus = updatedPaidRows[0].status || nextStatusOnVerify;
    await ensureSettledCounterToken(order.id, order.restaurant_id);
    const verifiedSentToKds = Number(updatedPaidRows[0].sent_to_kds ?? nextSentToKdsOnVerify) || 0;

    await logPaymentAudit(order.restaurant_id, 'CUSTOMER_ORDER_PG_VERIFIED', {
      order_id: order.id,
      gateway: 'phonepe',
      cf_order_id: order.cf_order_id,
      payment_reference: ppTxnRef,
      amount: paidAmt
    });

    const rawTbl = String(order.table_number || '').trim();
    const pgSpaceType = String(order.order_type || '').toLowerCase() === 'takeaway' || rawTbl.toLowerCase() === 'counter'
      ? 'counter'
      : (/^(?:screen|seat|audi)\b|^s?\d+-[a-z0-9]+-\d+/i.test(rawTbl) || String(order.order_type || '').toLowerCase() === 'seat_service')
        ? 'cinema_seat'
        : /^room\b/i.test(rawTbl) || String(order.order_type || '').toLowerCase() === 'room_service'
          ? 'room'
          : 'table';

    publishOrderLiveEvent(order.restaurant_id, {
      orderId: order.id,
      primaryOrderId: order.parent_order_id || order.id,
      sessionId: order.session_id || null,
      tableNumber: order.table_number || null,
      spaceType: pgSpaceType,
      status: verifiedStatus,
      sent_to_kds: verifiedSentToKds,
      is_settled: 1,
      payment_method: 'phonepe_pg',
      payment_status: 'paid'
    });
    dispatchRestaurantPushSafe(order.restaurant_id, {
      title: `💳 Paid Order #${order.order_number || order.id}`,
      body: `${order.table_number || 'Seat Guest'} paid online via PhonePe (₹${paidAmt})`,
      tab: 'orders',
      type: 'order_alert',
      orderId: order.id,
      spaceType: pgSpaceType,
      spaceNumber: order.table_number || null
    });

    res.json({
      success: true,
      verified: true,
      gateway: 'phonepe',
      payment_status: 'paid',
      is_settled: 1,
      payment_reference: ppTxnRef
    });
  } catch (err) {
    console.error('Verify customer PG order error:', err);
    res.status(500).json({ error: 'Failed to verify online payment' });
  }
});

// POST /api/payment/phonepe-webhook - PhonePe Standard Checkout v2 webhook callback for customer orders
router.post('/phonepe-webhook', async (req, res) => {
  try {
    const eventName = String(req.body?.event || req.body?.type || '').trim();
    const payload = req.body?.payload || req.body?.data || {};
    const merchantOrderId = String(payload.merchantOrderId || payload.orderId || '').trim();
    const state = String(payload.state || '').toUpperCase();
    if (!merchantOrderId) {
      return res.status(200).json({ status: 'ignored' });
    }

    const orderIdMatch = merchantOrderId.match(/^tq_pp_(\d+)_(\d+)_/);
    const parsedRestoId = orderIdMatch ? parseInt(orderIdMatch[1], 10) : null;
    const parsedOrderId = orderIdMatch ? parseInt(orderIdMatch[2], 10) : null;

    let targetRestoId = parsedRestoId;
    if (!targetRestoId) {
      const lookupRows = await query('SELECT restaurant_id FROM orders WHERE cf_order_id = $1 LIMIT 1', [merchantOrderId]).catch(() => []);
      targetRestoId = lookupRows?.[0]?.restaurant_id || null;
    }

    const ppConfig = await getPhonePeConfigForRestaurant(targetRestoId);
    if (ppConfig.webhookUsername && ppConfig.webhookPassword) {
      const authOk = verifyPhonePeWebhookAuth(req.headers.authorization, ppConfig);
      if (!authOk) {
        return res.status(401).json({ error: 'unauthorized_webhook' });
      }
    }

    if (eventName === 'checkout.order.completed' || state === 'COMPLETED') {
      await withTransaction(async (txQuery) => {
        const rows = parsedOrderId
          ? await txQuery('SELECT * FROM orders WHERE cf_order_id = $1 OR id = $2 LIMIT 1', [merchantOrderId, parsedOrderId])
          : await txQuery('SELECT * FROM orders WHERE cf_order_id = $1 LIMIT 1', [merchantOrderId]);
        if (!rows || rows.length === 0) return;
        const custOrder = rows[0];
        if (custOrder.is_settled === 1 || custOrder.is_settled === true || ['cancelled', 'rejected'].includes(String(custOrder.status || '').toLowerCase())) {
          return;
        }
        const ppTxnRef = payload.paymentDetails?.[0]?.transactionId || merchantOrderId;
        const isInterval = String(custOrder.delivery_slot || '').toLowerCase() === 'interval';
        const nextStatus = String(custOrder.status || 'pending').toLowerCase() === 'pending' ? (isInterval ? 'accepted' : 'kitchen') : custOrder.status;
        const nextKds = isInterval ? (Number(custOrder.sent_to_kds) || 0) : 1;
        await txQuery(
          `UPDATE orders
           SET is_settled = 1,
               payment_status = 'paid',
               payment_method = 'phonepe_pg',
               payment_reference = $1,
               status = CASE WHEN status = 'pending' THEN $3 ELSE status END,
               sent_to_kds = CASE WHEN $4 = 1 THEN 1 ELSE sent_to_kds END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2 AND (is_settled = 0 OR is_settled IS NULL)`,
          [ppTxnRef, custOrder.id, nextStatus, nextKds]
        );
        await ensureSettledCounterToken(custOrder.id, custOrder.restaurant_id);
        publishOrderLiveEvent(custOrder.restaurant_id, {
          orderId: custOrder.id,
          primaryOrderId: custOrder.parent_order_id || custOrder.id,
          sessionId: custOrder.session_id || null,
          tableNumber: custOrder.table_number || null,
          status: nextStatus,
          sent_to_kds: nextKds,
          is_settled: 1,
          payment_method: 'phonepe_pg',
          payment_status: 'paid'
        });
      });
    }
    return res.status(200).json({ status: 'ok' });
  } catch (err) {
    console.error('PhonePe webhook error:', err);
    return res.status(200).json({ status: 'ok' });
  }
});

export default router;
