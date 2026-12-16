import crypto from 'crypto';
import { query } from '../db.js';

// Uses native Node.js global fetch

export function getCashfreeConfig() {
  const clientId = (process.env.CASHFREE_CLIENT_ID || process.env.CASHFREE_APP_ID || '').trim();
  const clientSecret = (process.env.CASHFREE_CLIENT_SECRET || process.env.CASHFREE_SECRET_KEY || '').trim();
  const environment = (process.env.CASHFREE_ENVIRONMENT || 'sandbox').toLowerCase().trim();
  const isSandbox = environment !== 'production';

  const baseUrl = isSandbox 
    ? 'https://sandbox.cashfree.com/pg' 
    : 'https://api.cashfree.com/pg';

  return {
    clientId,
    clientSecret,
    environment,
    isSandbox,
    baseUrl,
    apiVersion: '2025-01-01',
    isConfigured: Boolean(clientId && clientSecret)
  };
}

/**
 * Async Cashfree Config Loader: Reads from process.env first, and falls back to system_settings DB table (configured via Super Admin)
 */
export async function getCashfreeConfigAsync() {
  const syncConfig = getCashfreeConfig();
  try {
    const rows = await query(`
      SELECT key, value FROM system_settings 
      WHERE key IN ('cashfree_app_id', 'cashfree_client_id', 'cashfree_secret_key', 'cashfree_client_secret', 'cashfree_environment', 'cashfree_env')
    `);

    const map = {};
    (rows || []).forEach(r => { map[r.key] = (r.value || '').trim(); });

    const clientId = syncConfig.clientId || map.cashfree_app_id || map.cashfree_client_id || '';
    const clientSecret = syncConfig.clientSecret || map.cashfree_secret_key || map.cashfree_client_secret || '';
    const hasExplicitEnvVar = Boolean(process.env.CASHFREE_ENVIRONMENT && process.env.CASHFREE_ENVIRONMENT.trim());
    const environment = (hasExplicitEnvVar
      ? syncConfig.environment
      : (map.cashfree_environment || map.cashfree_env || syncConfig.environment || 'sandbox')
    ).toLowerCase().trim();
    const isSandbox = environment !== 'production';

    const baseUrl = isSandbox 
      ? 'https://sandbox.cashfree.com/pg' 
      : 'https://api.cashfree.com/pg';

    return {
      clientId,
      clientSecret,
      environment,
      isSandbox,
      baseUrl,
      apiVersion: '2025-01-01',
      isConfigured: Boolean(clientId && clientSecret)
    };
  } catch (err) {
    console.warn('Error reading Cashfree credentials from DB system_settings:', err.message);
    return syncConfig;
  }
}

/**
 * Verifies Cashfree Webhook Signature (HMAC-SHA256 of timestamp + rawBody)
 * Supports passing secretOverride or falls back to environment configuration.
 */
export function verifyCashfreeWebhookSignature(rawBody, timestamp, signature, secretOverride = null) {
  const secret = (secretOverride || process.env.CASHFREE_CLIENT_SECRET || process.env.CASHFREE_SECRET_KEY || '').trim();
  if (!secret || !rawBody || !signature) {
    return false;
  }
  try {
    const signatureData = (timestamp || '') + rawBody;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(signatureData)
      .digest('base64');

    const signatureBuf = Buffer.from(String(signature).trim());
    const expectedBuf = Buffer.from(String(expectedSignature).trim());

    if (signatureBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(signatureBuf, expectedBuf);
  } catch (err) {
    console.error('Webhook signature verification error:', err.message);
    return false;
  }
}

/**
 * Asynchronously verifies webhook signature after resolving secret from env and system_settings DB.
 */
export async function verifyCashfreeWebhookSignatureAsync(rawBody, timestamp, signature) {
  try {
    const config = await getCashfreeConfigAsync();
    return verifyCashfreeWebhookSignature(rawBody, timestamp, signature, config.clientSecret);
  } catch (err) {
    console.error('Async webhook signature verification error:', err.message);
    return false;
  }
}

/**
 * Format a Date object or ISO string to ISO 8601 format in IST timezone (YYYY-MM-DDTHH:MM:SS+05:30)
 */
export function formatISTISO(dateOrIso) {
  const d = dateOrIso ? new Date(dateOrIso) : new Date(Date.now() + 16 * 86400 * 1000);
  // IST is UTC + 5:30 (330 minutes)
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(d.getTime() + istOffsetMs);
  
  const isoStr = istDate.toISOString(); // e.g. "2026-08-22T10:00:00.000Z"
  const formatted = isoStr.substring(0, 19) + '+05:30';
  return formatted;
}

/**
 * Creates a Cashfree Subscription Session (v2025-01-01 API)
 * 
 * IMPORTANT: Cashfree Sandbox does NOT return auth_link in the API response.
 * The only valid checkout mechanism is the JS SDK subscriptionsCheckout({ subsSessionId }).
 * return_url must be at the ROOT LEVEL of the subscription payload (not inside subscription_meta).
 */
export async function createCashfreeSubscriptionSession({
  restaurantId,
  planKey,
  planName,
  planPrice,
  trialEndISO,
  customerName,
  customerPhone,
  customerEmail,
  returnUrl,
  billingCycle = 'monthly'
}) {
  const config = await getCashfreeConfigAsync();

  if (!config.isConfigured) {
    return {
      success: false,
      configured: false,
      error: 'CASHFREE_SANDBOX_CREDENTIALS_MISSING',
      message: 'Cashfree API keys (CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET) are not configured in backend environment.'
    };
  }

  const subscriptionId = `sub_${restaurantId}_${Date.now()}`;
  // MERCHANT-DEFINED CUSTOMER REFERENCE: Passed to Cashfree for tenant matching
  const customerId = `cust_${restaurantId}`;
  const cleanPhone = (customerPhone || '9876543210').replace(/[^0-9]/g, '').slice(-10) || '9876543210';
  const cleanName = (customerName || `Restaurant ${restaurantId}`).trim();
  const cleanEmail = (customerEmail || `owner_${restaurantId}@touchqr.app`).trim();

  // Cashfree enforces subscription_first_charge_time >= next calendar day (+24h)
  // Also ensure IST hour >= 06:00 so both IST and UTC calendar dates are >= tomorrow (avoids 00:00-05:29 IST UTC-day mismatch).
  const minChargeMs = Date.now() + 25 * 60 * 60 * 1000;
  const parsedTrialMs = trialEndISO ? new Date(trialEndISO).getTime() : NaN;
  let safeChargeMs = (Number.isFinite(parsedTrialMs) && parsedTrialMs > minChargeMs)
    ? parsedTrialMs
    : minChargeMs;
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istCheck = new Date(safeChargeMs + istOffsetMs);
  if (istCheck.getUTCHours() < 6) {
    istCheck.setUTCHours(6, 0, 0, 0);
    safeChargeMs = istCheck.getTime() - istOffsetMs;
  }
  const firstChargeTime = formatISTISO(new Date(safeChargeMs).toISOString());
  const amount = Number(planPrice) || 999;
  const maxAmount = Math.max(amount * 5, 5000);

  const subUrl = `${config.baseUrl}/subscriptions`;

  let effectiveReturnUrl = returnUrl || null;
  if (effectiveReturnUrl && !effectiveReturnUrl.includes('subscription_id') && !effectiveReturnUrl.includes('sub_id') && !effectiveReturnUrl.includes('reg_id')) {
    const separator = effectiveReturnUrl.includes('?') ? '&' : '?';
    effectiveReturnUrl = `${effectiveReturnUrl}${separator}subscription_id=${encodeURIComponent(subscriptionId)}`;
  }

  // CRITICAL: return_url passed at root level, subscription_meta, and authorization_details for universal SDK compatibility
  const subPayload = {
    subscription_id: subscriptionId,
    subscription_first_charge_time: firstChargeTime,
    return_url: effectiveReturnUrl,
    subscription_meta: {
      return_url: effectiveReturnUrl
    },
    customer_details: {
      customer_id: customerId,
      customer_name: cleanName,
      customer_phone: cleanPhone,
      customer_email: cleanEmail
    },
    plan_details: {
      plan_name: `${planName || `TouchQR ${planKey.toUpperCase()} Plan`}${billingCycle === 'yearly' ? ' (Yearly)' : ''}`,
      plan_type: 'PERIODIC',
      plan_amount: amount,
      plan_currency: 'INR',
      plan_max_amount: maxAmount,
      plan_max_cycles: billingCycle === 'yearly' ? 5 : 12,
      plan_intervals: 1,
      plan_interval_type: billingCycle === 'yearly' ? 'YEAR' : 'MONTH'
    },
    authorization_details: {
      authorization_amount: 1,
      authorization_amount_refund: true,
      return_url: effectiveReturnUrl || null,
      payment_methods: ['upi', 'enach', 'card']
    }
  };

  // Remove null return_url to keep payload clean if not provided
  if (!returnUrl) delete subPayload.return_url;

  // SAFE DIAGNOSTIC LOG — never logs client_secret
  console.log('[Cashfree] Creating subscription session:', {
    environment: config.environment,
    api_version: config.apiVersion,
    subscription_id: subscriptionId,
    customer_id: customerId,
    plan_key: planKey,
    amount,
    first_charge_time: firstChargeTime,
    return_url: returnUrl ? returnUrl.substring(0, 80) : 'NOT_SET',
    client_id_prefix: config.clientId ? config.clientId.substring(0, 8) + '...' : 'MISSING'
  });

  try {
    const subRes = await fetch(subUrl, {
      method: 'POST',
      headers: {
        'x-api-version': config.apiVersion,
        'x-client-id': config.clientId,
        'x-client-secret': config.clientSecret,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(subPayload)
    });

    const subData = await subRes.json();

    // SAFE RESPONSE LOG — logs only safe fields, never raw_response or secrets
    console.log('[Cashfree] Subscription API response:', {
      http_status: subRes.status,
      ok: subRes.ok,
      subscription_id: subData.subscription_id || null,
      cf_subscription_id: subData.cf_subscription_id || null,
      subscription_status: subData.subscription_status || null,
      session_id_present: Boolean(subData.subscription_session_id),
      session_id_length: subData.subscription_session_id ? subData.subscription_session_id.length : 0,
      // CONFIRMED: Cashfree Sandbox does NOT return auth_link — SDK-only checkout
      auth_link_returned: Boolean(subData.auth_link || subData.authLink || subData.sub_auth_url),
      error_code: subData.code || null,
      error_message: subData.message || null
    });

    if (subRes.ok && subData.subscription_session_id) {
      // Cashfree Sandbox does NOT return auth_link — this is expected and correct
      // Frontend MUST use JS SDK subscriptionsCheckout({ subsSessionId }) exclusively
      return {
        success: true,
        configured: true,
        subscription_id: subData.subscription_id || subscriptionId,
        subscription_session_id: subData.subscription_session_id,
        customer_id: customerId,
        cf_subscription_id: subData.cf_subscription_id || null,
        subscription_status: subData.subscription_status || 'INITIALIZED',
        // auth_link is intentionally null — Cashfree does not return this field
        auth_link: null,
        is_sandbox: config.isSandbox,
        raw_response: subData
      };
    }

    // Handle case where subscription_id is returned but no session_id (edge case)
    if (subRes.ok && subData.subscription_id) {
      console.warn('[Cashfree] subscription_id returned but no subscription_session_id — cannot open checkout');
      return {
        success: false,
        configured: true,
        error: 'CASHFREE_NO_SESSION_ID',
        message: 'Cashfree returned subscription_id but no subscription_session_id. Cannot open checkout page.',
        raw_response: subData
      };
    }

    return {
      success: false,
      configured: true,
      error: 'CASHFREE_API_ERROR',
      message: subData.message || subData.error_message || 'Cashfree Subscriptions API returned an error.',
      raw_response: subData
    };
  } catch (err) {
    console.error('[Cashfree] Network error during subscription creation:', err.message);
    return {
      success: false,
      configured: true,
      error: 'CASHFREE_NETWORK_ERROR',
      message: err.message || 'Failed to connect to Cashfree servers.'
    };
  }
}

/**
 * Fetches current subscription status from Cashfree API
 */
export async function fetchCashfreeSubscriptionStatus(subscriptionId) {
  const config = await getCashfreeConfigAsync();

  if (!config.isConfigured) {
    return {
      success: false,
      configured: false,
      error: 'CASHFREE_SANDBOX_CREDENTIALS_MISSING',
      message: 'Cashfree Sandbox API keys are not configured in backend environment.'
    };
  }

  try {
    const fetchUrl = `${config.baseUrl}/subscriptions/${encodeURIComponent(subscriptionId)}`;
    const res = await fetch(fetchUrl, {
      method: 'GET',
      headers: {
        'x-api-version': config.apiVersion,
        'x-client-id': config.clientId,
        'x-client-secret': config.clientSecret
      }
    });

    const data = await res.json();

    if (res.ok) {
      return {
        success: true,
        configured: true,
        subscription_id: data.subscription_id || subscriptionId,
        cf_subscription_id: data.cf_subscription_id || null,
        subscription_status: data.subscription_status || data.sub_status || 'UNKNOWN',
        authorisation_details: data.authorisation_details || data.authorization_details || null,
        plan_details: data.plan_details || null,
        customer_details: data.customer_details || null,
        raw_response: data
      };
    }

    return {
      success: false,
      configured: true,
      error: 'CASHFREE_FETCH_ERROR',
      message: data.message || 'Failed to fetch subscription status from Cashfree.',
      raw_response: data
    };
  } catch (err) {
    return {
      success: false,
      configured: true,
      error: 'CASHFREE_NETWORK_ERROR',
      message: err.message || 'Failed to connect to Cashfree Sandbox servers.'
    };
  }
}

/**
 * Create a Cashfree Standard PG Order for instant full-amount subscription renewal
 */
export async function createCashfreeOrderSession({
  orderId,
  orderAmount,
  customerId,
  customerName,
  customerPhone,
  customerEmail,
  returnUrl,
  orderNote
}) {
  const config = await getCashfreeConfigAsync();
  if (!config.isConfigured) {
    return {
      success: false,
      configured: false,
      error: 'CASHFREE_SANDBOX_CREDENTIALS_MISSING',
      message: 'Cashfree API keys are not configured in backend environment.'
    };
  }

  const safePhone = String(customerPhone || '').replace(/[^0-9]/g, '').slice(-10) || '9999999999';
  const payload = {
    order_id: orderId,
    order_amount: Number(Number(orderAmount).toFixed(2)),
    order_currency: 'INR',
    customer_details: {
      customer_id: customerId,
      customer_name: String(customerName || 'Restaurant Owner').trim().slice(0, 100),
      customer_phone: safePhone,
      customer_email: customerEmail || 'owner@touchqr.in'
    },
    order_meta: {
      return_url: returnUrl
    },
    order_note: String(orderNote || 'TouchQR Plan Renewal').slice(0, 200)
  };

  try {
    const res = await fetch(`${config.baseUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-version': config.apiVersion,
        'x-client-id': config.clientId,
        'x-client-secret': config.clientSecret
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok && data.payment_session_id) {
      return {
        success: true,
        configured: true,
        order_id: data.order_id || orderId,
        cf_order_id: data.cf_order_id || null,
        payment_session_id: data.payment_session_id,
        order_status: data.order_status || 'ACTIVE',
        environment: config.environment,
        is_sandbox: config.isSandbox,
        raw_response: data
      };
    }
    return {
      success: false,
      configured: true,
      error: data.code || 'CASHFREE_ORDER_CREATE_ERROR',
      message: data.message || 'Failed to create Cashfree payment order.',
      raw_response: data
    };
  } catch (err) {
    return {
      success: false,
      configured: true,
      error: 'CASHFREE_NETWORK_ERROR',
      message: err.message || 'Failed to connect to Cashfree servers.'
    };
  }
}

/**
 * Fetch Cashfree Standard PG Order status server-side
 */
export async function fetchCashfreeOrderStatus(orderId) {
  const config = await getCashfreeConfigAsync();
  if (!config.isConfigured) {
    return {
      success: false,
      configured: false,
      error: 'CASHFREE_SANDBOX_CREDENTIALS_MISSING',
      message: 'Cashfree API keys are not configured in backend environment.'
    };
  }

  try {
    const res = await fetch(`${config.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: {
        'x-api-version': config.apiVersion,
        'x-client-id': config.clientId,
        'x-client-secret': config.clientSecret
      }
    });
    const data = await res.json();
    if (res.ok) {
      return {
        success: true,
        configured: true,
        order_id: data.order_id || orderId,
        cf_order_id: data.cf_order_id || null,
        order_status: String(data.order_status || 'ACTIVE').toUpperCase(),
        order_amount: Number(data.order_amount || 0),
        raw_response: data
      };
    }
    return {
      success: false,
      configured: true,
      error: data.code || 'CASHFREE_ORDER_FETCH_ERROR',
      message: data.message || 'Failed to fetch Cashfree order status.',
      raw_response: data
    };
  } catch (err) {
    return {
      success: false,
      configured: true,
      error: 'CASHFREE_NETWORK_ERROR',
      message: err.message || 'Failed to connect to Cashfree servers.'
    };
  }
}
