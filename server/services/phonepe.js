import crypto from 'node:crypto';
import { query } from '../db.js';
import { JWT_SECRET } from '../config/jwt.js';

const tokenCache = new Map();
const ENC_PREFIX = 'enc:v1:';

function getPhonePeSecretKey() {
  const raw = String(process.env.PHONEPE_ENCRYPTION_KEY || JWT_SECRET || 'touchqr-phonepe-secret-fallback').trim();
  return crypto.createHash('sha256').update(raw).digest();
}

/**
 * Encrypt sensitive PhonePe credentials (client_secret / webhook_password) using AES-256-GCM before DB storage.
 */
export function encryptPhonePeSecret(plaintext) {
  const clean = String(plaintext || '').trim();
  if (!clean) return null;
  if (clean.startsWith(ENC_PREFIX)) return clean;
  const key = getPhonePeSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypt AES-256-GCM encrypted PhonePe credentials (with plain-text fallback for legacy rows).
 */
export function decryptPhonePeSecret(stored) {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  if (!raw.startsWith(ENC_PREFIX)) return raw;
  try {
    const parts = raw.slice(ENC_PREFIX.length).split(':');
    if (parts.length !== 3) return '';
    const [ivB64, tagB64, dataB64] = parts;
    const key = getPhonePeSecretKey();
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (err) {
    console.warn('Failed to decrypt PhonePe secret:', err.message);
    return '';
  }
}

/**
 * Resolve PhonePe Standard Checkout v2 config from environment variables.
 */
export function getPhonePeConfig() {
  const clientId = (process.env.PHONEPE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.PHONEPE_CLIENT_SECRET || '').trim();
  const clientVersion = (process.env.PHONEPE_CLIENT_VERSION || '1').trim() || '1';
  const environment = (process.env.PHONEPE_ENVIRONMENT || process.env.PHONEPE_ENV || 'sandbox').toLowerCase().trim();
  const isSandbox = environment !== 'production' && environment !== 'prod';
  const webhookUsername = (process.env.PHONEPE_WEBHOOK_USERNAME || '').trim();
  const webhookPassword = (process.env.PHONEPE_WEBHOOK_PASSWORD || '').trim();

  const oauthUrl = isSandbox
    ? 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token'
    : 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token';
  const apiBaseUrl = isSandbox
    ? 'https://api-preprod.phonepe.com/apis/pg-sandbox'
    : 'https://api.phonepe.com/apis/pg';

  return {
    clientId,
    clientSecret,
    clientVersion,
    environment: isSandbox ? 'sandbox' : 'production',
    isSandbox,
    oauthUrl,
    apiBaseUrl,
    webhookUsername,
    webhookPassword,
    isConfigured: Boolean(clientId && clientSecret)
  };
}

/**
 * Async PhonePe Config Loader: Reads process.env first and falls back to system_settings DB table.
 */
export async function getPhonePeConfigAsync() {
  const syncConfig = getPhonePeConfig();
  try {
    const rows = await query(`
      SELECT key, value FROM system_settings
      WHERE key IN (
        'phonepe_client_id',
        'phonepe_client_secret',
        'phonepe_client_version',
        'phonepe_environment',
        'phonepe_env',
        'phonepe_webhook_username',
        'phonepe_webhook_password'
      )
    `);
    const map = {};
    (rows || []).forEach((r) => { map[r.key] = (r.value || '').trim(); });

    const clientId = syncConfig.clientId || map.phonepe_client_id || '';
    const clientSecret = syncConfig.clientSecret || map.phonepe_client_secret || '';
    const clientVersion = (process.env.PHONEPE_CLIENT_VERSION && process.env.PHONEPE_CLIENT_VERSION.trim())
      ? syncConfig.clientVersion
      : (map.phonepe_client_version || syncConfig.clientVersion || '1');
    const hasExplicitEnv = Boolean((process.env.PHONEPE_ENVIRONMENT || process.env.PHONEPE_ENV || '').trim());
    const rawEnv = hasExplicitEnv
      ? syncConfig.environment
      : (map.phonepe_environment || map.phonepe_env || syncConfig.environment || 'sandbox');
    const normEnv = String(rawEnv).toLowerCase().trim();
    const isSandbox = normEnv !== 'production' && normEnv !== 'prod';
    const webhookUsername = syncConfig.webhookUsername || map.phonepe_webhook_username || '';
    const webhookPassword = syncConfig.webhookPassword || map.phonepe_webhook_password || '';

    const oauthUrl = isSandbox
      ? 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token'
      : 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token';
    const apiBaseUrl = isSandbox
      ? 'https://api-preprod.phonepe.com/apis/pg-sandbox'
      : 'https://api.phonepe.com/apis/pg';

    return {
      clientId,
      clientSecret,
      clientVersion,
      environment: isSandbox ? 'sandbox' : 'production',
      isSandbox,
      oauthUrl,
      apiBaseUrl,
      webhookUsername,
      webhookPassword,
      source: 'platform',
      isConfigured: Boolean(clientId && clientSecret)
    };
  } catch (err) {
    console.warn('Error reading PhonePe credentials from DB system_settings:', err.message);
    return syncConfig;
  }
}

let phonePeColsEnsured = false;

/**
 * Ensure per-restaurant PhonePe columns exist on restaurants table (PostgreSQL & SQLite safe).
 */
export async function ensurePhonePeColumns() {
  if (phonePeColsEnsured) return;
  const cols = [
    ['phonepe_client_id', 'TEXT DEFAULT NULL'],
    ['phonepe_client_secret', 'TEXT DEFAULT NULL'],
    ['phonepe_client_version', "TEXT DEFAULT '1'"],
    ['phonepe_env', "TEXT DEFAULT 'sandbox'"],
    ['phonepe_webhook_username', 'TEXT DEFAULT NULL'],
    ['phonepe_webhook_password', 'TEXT DEFAULT NULL']
  ];
  for (const [colName, colDef] of cols) {
    try {
      await query(`ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ${colName} ${colDef}`);
    } catch (_) {
      try {
        await query(`ALTER TABLE restaurants ADD COLUMN ${colName} ${colDef}`);
      } catch (__) { /* already exists */ }
    }
  }
  phonePeColsEnsured = true;
}

/**
 * Resolve PhonePe PG config for a specific business (tenant row or restaurant_id).
 * Prefers the business's own PhonePe credentials, falling back to platform config when not set on the tenant.
 */
export async function getPhonePeConfigForRestaurant(restoOrId = null) {
  let restoRow = null;
  if (restoOrId && typeof restoOrId === 'object') {
    restoRow = restoOrId;
  } else if (restoOrId) {
    try {
      const rows = await query(
        `SELECT id, phonepe_client_id, phonepe_client_secret, phonepe_client_version,
                phonepe_env, phonepe_webhook_username, phonepe_webhook_password
         FROM restaurants WHERE id = $1 LIMIT 1`,
        [Number(restoOrId)]
      );
      restoRow = rows?.[0] || null;
    } catch (_) {
      restoRow = null;
    }
  }

  const tClientId = String(restoRow?.phonepe_client_id || '').trim();
  const tClientSecret = decryptPhonePeSecret(restoRow?.phonepe_client_secret);
  if (tClientId && tClientSecret) {
    const tVersion = String(restoRow?.phonepe_client_version || '1').trim() || '1';
    const rawEnv = String(restoRow?.phonepe_env || 'sandbox').toLowerCase().trim();
    const isSandbox = rawEnv !== 'production' && rawEnv !== 'prod';
    return {
      clientId: tClientId,
      clientSecret: tClientSecret,
      clientVersion: tVersion,
      environment: isSandbox ? 'sandbox' : 'production',
      isSandbox,
      oauthUrl: isSandbox
        ? 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token'
        : 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
      apiBaseUrl: isSandbox
        ? 'https://api-preprod.phonepe.com/apis/pg-sandbox'
        : 'https://api.phonepe.com/apis/pg',
      webhookUsername: String(restoRow?.phonepe_webhook_username || '').trim(),
      webhookPassword: decryptPhonePeSecret(restoRow?.phonepe_webhook_password),
      source: 'tenant',
      isConfigured: true
    };
  }
  return getPhonePeConfigAsync();
}

/**
 * Fetch and cache PhonePe OAuth access token (Standard Checkout v2).
 */
export async function getPhonePeAccessToken(configOverride = null) {
  const cfg = configOverride || await getPhonePeConfigAsync();
  if (!cfg?.isConfigured) {
    throw new Error('PhonePe Payment Gateway credentials are not configured');
  }
  const cacheKey = `${cfg.environment}:${cfg.clientId}`;
  const cached = tokenCache.get(cacheKey);
  const nowMs = Date.now();
  if (cached && cached.accessToken && cached.expiresAtMs - 60000 > nowMs) {
    return cached.accessToken;
  }

  const formBody = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    client_version: String(cfg.clientVersion || '1'),
    grant_type: 'client_credentials'
  });

  const resp = await fetch(cfg.oauthUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
    signal: AbortSignal.timeout(8000)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.access_token) {
    throw new Error(data?.message || data?.error_description || `PhonePe OAuth error (${resp.status})`);
  }

  const rawExpires = Number(data.expires_at || data.expires_in || 0);
  let expiresAtMs = nowMs + 15 * 60 * 1000;
  if (rawExpires > 1e12) {
    expiresAtMs = rawExpires;
  } else if (rawExpires > 1e9) {
    expiresAtMs = rawExpires * 1000;
  } else if (rawExpires > 0) {
    expiresAtMs = nowMs + rawExpires * 1000;
  }

  tokenCache.set(cacheKey, {
    accessToken: data.access_token,
    expiresAtMs
  });
  return data.access_token;
}

/**
 * Create a PhonePe Standard Checkout v2 payment session (/checkout/v2/pay).
 */
export async function createPhonePePayment({
  merchantOrderId,
  amountPaise,
  redirectUrl,
  metaInfo = {},
  expireAfter = 1200,
  configOverride = null
}) {
  const cfg = configOverride || await getPhonePeConfigAsync();
  const accessToken = await getPhonePeAccessToken(cfg);
  const payload = {
    merchantOrderId: String(merchantOrderId),
    amount: Math.max(100, Math.round(Number(amountPaise) || 0)),
    expireAfter,
    metaInfo,
    paymentFlow: {
      type: 'PG_CHECKOUT',
      merchantUrls: {
        redirectUrl: String(redirectUrl || '')
      }
    }
  };

  const resp = await fetch(`${cfg.apiBaseUrl}/checkout/v2/pay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `O-Bearer ${accessToken}`
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.redirectUrl) {
    throw new Error(data?.message || data?.code || `PhonePe Pay initiation failed (${resp.status})`);
  }

  return {
    orderId: data.orderId || merchantOrderId,
    merchantOrderId,
    redirectUrl: data.redirectUrl,
    expireAt: data.expireAt || null,
    state: data.state || 'PENDING',
    raw: data
  };
}

/**
 * Check authoritative PhonePe Standard Checkout v2 order status (/checkout/v2/order/{merchantOrderId}/status).
 */
export async function fetchPhonePeOrderStatus(merchantOrderId, configOverride = null) {
  const cfg = configOverride || await getPhonePeConfigAsync();
  const accessToken = await getPhonePeAccessToken(cfg);
  const resp = await fetch(
    `${cfg.apiBaseUrl}/checkout/v2/order/${encodeURIComponent(String(merchantOrderId))}/status?details=true&errorContext=true`,
    {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `O-Bearer ${accessToken}`
      },
      signal: AbortSignal.timeout(8000)
    }
  );
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.code || `PhonePe status check failed (${resp.status})`);
  }
  return {
    orderId: data.orderId || null,
    state: String(data.state || '').toUpperCase(),
    amount: Number(data.amount || 0),
    paymentDetails: Array.isArray(data.paymentDetails) ? data.paymentDetails : [],
    errorCode: data.errorCode || null,
    detailedErrorCode: data.detailedErrorCode || null,
    raw: data
  };
}

/**
 * Initiate a Full or Partial Refund via PhonePe Standard Checkout v2 (/payments/v2/refund).
 */
export async function initiatePhonePeRefund(
  { merchantRefundId, originalMerchantOrderId, amountPaise },
  configOverride = null
) {
  const cfg = configOverride || await getPhonePeConfigAsync();
  const accessToken = await getPhonePeAccessToken(cfg);
  const amtPaise = Math.round(Number(amountPaise) || 0);
  if (amtPaise <= 0) {
    throw new Error('Refund amount must be positive');
  }
  const resp = await fetch(`${cfg.apiBaseUrl}/payments/v2/refund`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `O-Bearer ${accessToken}`
    },
    body: JSON.stringify({
      merchantRefundId: String(merchantRefundId),
      originalMerchantOrderId: String(originalMerchantOrderId),
      amount: amtPaise
    }),
    signal: AbortSignal.timeout(8000)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.code || `PhonePe refund failed (${resp.status})`);
  }
  return {
    refundId: data.refundId || merchantRefundId,
    merchantRefundId: String(merchantRefundId),
    state: String(data.state || 'PENDING').toUpperCase(),
    amount: Number(data.amount || amtPaise),
    raw: data
  };
}

/**
 * Check PhonePe Standard Checkout v2 refund status (/payments/v2/refund/{merchantRefundId}/status).
 */
export async function fetchPhonePeRefundStatus(merchantRefundId, configOverride = null) {
  const cfg = configOverride || await getPhonePeConfigAsync();
  const accessToken = await getPhonePeAccessToken(cfg);
  const resp = await fetch(
    `${cfg.apiBaseUrl}/payments/v2/refund/${encodeURIComponent(String(merchantRefundId))}/status`,
    {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `O-Bearer ${accessToken}`
      },
      signal: AbortSignal.timeout(8000)
    }
  );
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.code || `PhonePe refund status check failed (${resp.status})`);
  }
  return {
    refundId: data.refundId || merchantRefundId,
    state: String(data.state || '').toUpperCase(),
    amount: Number(data.amount || 0),
    raw: data
  };
}

/**
 * Verify PhonePe v2 Webhook Authorization header: SHA256(username:password).
 */
export function verifyPhonePeWebhookAuth(authHeader, config) {
  const user = String(config?.webhookUsername || '').trim();
  const pass = String(config?.webhookPassword || '').trim();
  if (!user || !pass) return false;
  const rawAuth = String(authHeader || '').trim();
  if (!rawAuth) return false;
  const cleanedAuth = rawAuth.replace(/^(?:Bearer|O-Bearer|SHA256)\s+/i, '').trim().toLowerCase();
  const expectedHex = crypto.createHash('sha256').update(`${user}:${pass}`).digest('hex').toLowerCase();
  const aBuf = Buffer.from(cleanedAuth);
  const eBuf = Buffer.from(expectedHex);
  if (aBuf.length !== eBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, eBuf);
}
