// Shared Auth Security Helpers: Strong Password Policy, Per-Account Login Lockout,
// Fake Mobile/Email Guards, Cloudflare Turnstile Verification, and Google ID Token Verification
import dns from 'node:dns/promises';
import crypto from 'node:crypto';

const STRONG_PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

export function validateStrongPassword(rawPassword) {
  const pwd = typeof rawPassword === 'string' || typeof rawPassword === 'number'
    ? String(rawPassword)
    : '';
  if (!pwd || pwd.length < 8) {
    return {
      valid: false,
      message: 'Password must be at least 8 characters and include at least 1 letter and 1 number.'
    };
  }
  if (pwd.length > 128) {
    return {
      valid: false,
      message: 'Password cannot exceed 128 characters.'
    };
  }
  if (!STRONG_PASSWORD_REGEX.test(pwd)) {
    return {
      valid: false,
      message: 'Password must include at least 1 letter and 1 number.'
    };
  }
  return { valid: true };
}

// Per-account login brute-force lockout (5 consecutive wrong passwords -> 15 min cooldown)
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const failedLoginStore = new Map(); // key -> { count, firstFailedAt, lockedUntil }

export function buildLoginLockKey(identifier, targetSlug = '') {
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanSlug = String(targetSlug || '').trim().toLowerCase();
  return `${cleanSlug}::${cleanId}`;
}

export function checkAccountLockout(lockKey) {
  if (!lockKey) return { locked: false };
  const entry = failedLoginStore.get(lockKey);
  if (!entry) return { locked: false };
  const now = Date.now();
  if (entry.lockedUntil && entry.lockedUntil > now) {
    const remainingSec = Math.ceil((entry.lockedUntil - now) / 1000);
    const remainingMin = Math.max(1, Math.ceil(remainingSec / 60));
    return {
      locked: true,
      remainingSeconds: remainingSec,
      remainingMinutes: remainingMin,
      message: `Too many failed login attempts. Please try again in ${remainingMin} minute${remainingMin > 1 ? 's' : ''} or use Forgot Password.`
    };
  }
  if (entry.lockedUntil && entry.lockedUntil <= now) {
    failedLoginStore.delete(lockKey);
  }
  return { locked: false };
}

export function recordFailedLogin(lockKey) {
  if (!lockKey) return { locked: false, attemptsRemaining: MAX_FAILED_LOGIN_ATTEMPTS };
  const now = Date.now();
  const existing = failedLoginStore.get(lockKey);
  // Reset window if previous failure was older than lockout duration
  const baseCount = (existing && (now - existing.firstFailedAt) < LOGIN_LOCKOUT_MS)
    ? existing.count
    : 0;
  const nextCount = baseCount + 1;
  const lockedUntil = nextCount >= MAX_FAILED_LOGIN_ATTEMPTS ? (now + LOGIN_LOCKOUT_MS) : 0;

  failedLoginStore.set(lockKey, {
    count: nextCount,
    firstFailedAt: baseCount === 0 ? now : existing.firstFailedAt,
    lockedUntil
  });

  // Periodic opportunistic cleanup to prevent unbounded memory growth
  if (failedLoginStore.size > 5000) {
    for (const [k, v] of failedLoginStore.entries()) {
      if ((v.lockedUntil && v.lockedUntil <= now) || (now - v.firstFailedAt > LOGIN_LOCKOUT_MS)) {
        failedLoginStore.delete(k);
      }
    }
  }

  return {
    locked: lockedUntil > 0,
    attemptsRemaining: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - nextCount)
  };
}

export function clearLoginFailures(lockKey) {
  if (lockKey) failedLoginStore.delete(lockKey);
}

// Cloudflare Turnstile verification (active automatically when TURNSTILE_SECRET_KEY is configured)
export async function verifyTurnstileToken(token, remoteIp = '') {
  const secret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    return { ok: true, skipped: true };
  }
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      message: 'Please complete the security check before continuing.'
    };
  }
  try {
    const body = new URLSearchParams({
      secret,
      response: cleanToken,
      ...(remoteIp ? { remoteip: String(remoteIp) } : {})
    });
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(5000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        message: 'Security verification failed. Please refresh and try again.'
      };
    }
    return { ok: true };
  } catch (err) {
    console.error('[Turnstile] Verification error:', err?.message || err);
    return {
      ok: false,
      message: 'Unable to verify security check. Please try again.'
    };
  }
}

// Indian mobile validation + obvious fake/dummy pattern block (0-cost spam guard)
const BLOCKED_FAKE_PHONES = new Set([
  '9876543210',
  '9876543211',
  '9123456789',
  '9988776655',
  '9898989898',
  '9090909090',
  '8080808080',
  '7070707070',
  '6060606060'
]);

export function validateIndianMobile(rawPhone) {
  let clean = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (clean.length === 12 && clean.startsWith('91')) clean = clean.slice(2);
  else if (clean.length === 11 && clean.startsWith('0')) clean = clean.slice(1);

  if (!clean || clean.length !== 10 || !/^[6-9]\d{9}$/.test(clean)) {
    return {
      valid: false,
      cleanPhone: clean,
      message: 'Please enter a valid 10-digit Indian Mobile Number (e.g. 9876543210)!'
    };
  }

  // Block all-identical digits (9999999999), trailing 9 zeros (9000000000), or known dummy sequences
  if (/^(\d)\1{9}$/.test(clean) || /^[6-9]0{9}$/.test(clean) || BLOCKED_FAKE_PHONES.has(clean)) {
    return {
      valid: false,
      cleanPhone: clean,
      message: 'Please enter your real active mobile number — dummy or repeated numbers are not allowed.'
    };
  }

  return { valid: true, cleanPhone: clean };
}

// Disposable email domain blocklist + DNS MX record verification (0-cost email spam guard)
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com', 'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'guerrillamail.com',
  'guerrillamail.info', 'guerrillamail.net', 'guerrillamail.org', 'sharklasers.com',
  '10minutemail.com', '10minutemail.net', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'trashmail.com', 'trashmail.net', 'dispostable.com', 'fakeinbox.com', 'getnada.com',
  'maildrop.cc', 'mohmal.com', 'throwawaymail.com', 'mintemail.com', 'mytemp.email',
  'tempail.com', 'emailondeck.com', 'burnermail.io', 'tempr.email', 'discard.email',
  'spamgourmet.com', 'mailnesia.com', 'getairmail.com', 'inboxbear.com', 'dropmail.me',
  'harakirimail.com', 'mailcatch.com', 'crazymailing.com', 'tempmailaddress.com',
  'anonbox.net', 'spambog.com', 'binkmail.com', 'bobmail.info', 'chammy.info'
]);

const TRUSTED_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.in',
  'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com',
  'me.com', 'proton.me', 'protonmail.com', 'zoho.com', 'zohomail.in',
  'rediffmail.com', 'touchqr.in'
]);

export async function validateEmailQuality(rawEmail, { checkMx = process.env.NODE_ENV !== 'test' } = {}) {
  const cleanEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!cleanEmail) return { valid: true, cleanEmail: null };
  if (cleanEmail.length > 255) {
    return { valid: false, message: 'Email address cannot exceed 255 characters!' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { valid: false, message: 'Please enter a valid email address (e.g. owner@example.com)!' };
  }

  const domain = cleanEmail.split('@')[1] || '';
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      message: 'Disposable or temporary email addresses are not allowed. Please use your permanent business or personal email.'
    };
  }

  if (checkMx && !TRUSTED_EMAIL_DOMAINS.has(domain)) {
    try {
      const mxRecords = await Promise.race([
        dns.resolveMx(domain),
        new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('DNS timeout'), { code: 'ETIMEOUT' })), 2500))
      ]);
      const hasValidMx = Array.isArray(mxRecords) && mxRecords.some((r) => r && r.exchange && r.exchange !== '.');
      if (!hasValidMx) {
        return {
          valid: false,
          message: `Email domain '${domain}' cannot receive emails. Please check for typos (e.g. gmail.com).`
        };
      }
    } catch (err) {
      if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA' || err?.code === 'ENOTIMP') {
        return {
          valid: false,
          message: `Email domain '${domain}' does not exist or cannot receive emails. Please check for typos.`
        };
      }
      // Fail open on transient DNS network timeouts so legitimate users aren't blocked
    }
  }

  return { valid: true, cleanEmail };
}

// Google ID Token verification via Google tokeninfo endpoint (0-cost, zero extra npm deps)
export async function verifyGoogleIdToken(idToken) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    return { ok: false, message: 'Google Sign-In is not configured on the server yet.' };
  }
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) {
    return { ok: false, message: 'Missing Google sign-in token.' };
  }
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanToken)}`, {
      signal: AbortSignal.timeout(5000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.email) {
      return { ok: false, message: 'Invalid or expired Google sign-in token. Please try again.' };
    }
    if (String(data.aud || '').trim() !== clientId) {
      return { ok: false, message: 'Google token audience mismatch.' };
    }
    const emailVerified = data.email_verified === true || String(data.email_verified || '').toLowerCase() === 'true';
    if (!emailVerified) {
      return { ok: false, message: 'Please verify your Google email address before signing in.' };
    }
    const expSec = Number(data.exp || 0);
    if (Number.isFinite(expSec) && expSec > 0 && expSec * 1000 <= Date.now()) {
      return { ok: false, message: 'Google sign-in session expired. Please try again.' };
    }
    return {
      ok: true,
      email: String(data.email).trim().toLowerCase(),
      name: String(data.name || '').trim(),
      sub: String(data.sub || '').trim()
    };
  } catch (err) {
    console.error('[GoogleAuth] Token verification error:', err?.message || err);
    return { ok: false, message: 'Unable to verify Google sign-in right now. Please try again.' };
  }
}

export async function generateUniqueOwnerUsername(queryFn, businessName, cleanPhone = '') {
  const baseSlug = String(businessName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18) || 'owner';
  const suffix4 = String(cleanPhone || '').replace(/[^0-9]/g, '').slice(-4);
  let candidate = suffix4 ? `${baseSlug}_${suffix4}` : baseSlug;
  if (candidate.length < 3) candidate = `owner_${candidate}`;

  for (let attempt = 0; attempt < 6; attempt++) {
    const rows = await queryFn('SELECT id FROM admins WHERE LOWER(username) = LOWER($1) LIMIT 1', [candidate]);
    if (!rows || rows.length === 0) {
      return candidate;
    }
    candidate = `${baseSlug}_${crypto.randomBytes(2).toString('hex')}`;
  }
  return `${baseSlug}_${Date.now().toString().slice(-5)}`;
}
