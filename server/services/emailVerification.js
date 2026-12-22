import crypto from 'crypto';
import { query, withTransaction } from '../db.js';
import { sendOwnerVerificationEmail, isEmailConfigured } from './emailService.js';

const RESEND_COOLDOWN_MS = 60 * 1000;
const DAILY_LIMIT_COUNT = 5;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export async function issueOwnerEmailVerification({
  restaurantId,
  email,
  businessName,
  appBaseUrl
}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!restaurantId || !cleanEmail || !cleanEmail.includes('@')) {
    return { sent: false, status: 400, error: 'NO_OWNER_EMAIL', message: 'Please add a valid owner email first.' };
  }
  if (!isEmailConfigured()) {
    return { sent: false, status: 400, error: 'EMAIL_NOT_CONFIGURED', message: 'Email service is not configured.' };
  }

  // Enforce 60s cooldown and 5/day limit per restaurant to protect email quota
  const recentRows = await query(
    'SELECT created_at FROM email_verification_tokens WHERE restaurant_id = $1 ORDER BY id DESC LIMIT 6',
    [restaurantId]
  ).catch(() => []);

  const now = Date.now();
  if (recentRows.length > 0 && recentRows[0]?.created_at) {
    const lastMs = new Date(recentRows[0].created_at).getTime();
    if (Number.isFinite(lastMs) && now - lastMs < RESEND_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - lastMs)) / 1000));
      return {
        sent: false,
        status: 429,
        error: 'VERIFICATION_COOLDOWN',
        retry_after_seconds: waitSec,
        message: `Please wait ${waitSec}s before requesting another verification email.`
      };
    }
  }

  const dayAgoMs = now - 24 * 60 * 60 * 1000;
  const sentLast24h = recentRows.filter((r) => {
    const t = new Date(r?.created_at).getTime();
    return Number.isFinite(t) && t >= dayAgoMs;
  }).length;
  if (sentLast24h >= DAILY_LIMIT_COUNT) {
    return {
      sent: false,
      status: 429,
      error: 'DAILY_VERIFICATION_LIMIT',
      message: 'Daily verification email limit reached (5 per 24h). Please try again tomorrow.'
    };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const nowIso = new Date(now).toISOString();
  const expiresAtIso = new Date(now + TOKEN_TTL_MS).toISOString();

  await query(
    `INSERT INTO email_verification_tokens (restaurant_id, email, token_hash, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [restaurantId, cleanEmail, tokenHash, expiresAtIso, nowIso]
  );

  const base = String(appBaseUrl || process.env.APP_BASE_URL || 'https://touchqr.in').replace(/\/+$/, '');
  const verifyUrl = `${base}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const sendRes = await sendOwnerVerificationEmail({
    to: cleanEmail,
    businessName: businessName || 'Partner',
    verifyUrl
  });

  if (!sendRes.sent) {
    return {
      sent: false,
      status: 502,
      error: sendRes.error || 'EMAIL_SEND_FAILED',
      message: 'Could not send verification email right now. Please try again shortly.'
    };
  }

  return { sent: true, provider: sendRes.provider || null };
}

export async function consumeOwnerEmailVerification(rawToken) {
  const cleanToken = String(rawToken || '').trim();
  if (!cleanToken || cleanToken.length < 20) {
    return { ok: false, status: 400, error: 'INVALID_TOKEN', message: 'Invalid verification link.' };
  }

  const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const rows = await query(
    `SELECT t.id, t.restaurant_id, t.email, t.expires_at, t.used_at, r.name AS business_name, r.slug, r.owner_email, r.email_verified
     FROM email_verification_tokens t
     JOIN restaurants r ON r.id = t.restaurant_id
     WHERE t.token_hash = $1
     LIMIT 1`,
    [tokenHash]
  );

  if (!rows || rows.length === 0) {
    return { ok: false, status: 400, error: 'INVALID_TOKEN', message: 'Verification link is invalid or expired.' };
  }

  const rec = rows[0];
  if (rec.used_at) {
    return { ok: false, status: 400, error: 'TOKEN_ALREADY_USED', message: 'This verification link has already been used.' };
  }

  const expMs = new Date(rec.expires_at).getTime();
  if (!Number.isFinite(expMs) || expMs < Date.now()) {
    return { ok: false, status: 400, error: 'TOKEN_EXPIRED', message: 'This verification link has expired. Please request a new one from your dashboard.' };
  }

  const currentOwnerEmail = String(rec.owner_email || '').trim().toLowerCase();
  if (!currentOwnerEmail || currentOwnerEmail !== String(rec.email || '').trim().toLowerCase()) {
    return { ok: false, status: 400, error: 'EMAIL_CHANGED', message: 'This link no longer matches your current business email.' };
  }

  const nowIso = new Date().toISOString();
  await withTransaction(async (txQuery) => {
    await txQuery('UPDATE email_verification_tokens SET used_at = $1 WHERE id = $2', [nowIso, rec.id]);
    await txQuery('UPDATE restaurants SET email_verified = 1, email_verified_at = $1 WHERE id = $2', [nowIso, rec.restaurant_id]);
  });

  return {
    ok: true,
    restaurant_id: rec.restaurant_id,
    email: currentOwnerEmail,
    business_name: rec.business_name,
    slug: rec.slug
  };
}
