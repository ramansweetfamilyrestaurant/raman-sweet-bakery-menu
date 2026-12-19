// Shared Auth Security Helpers: Strong Password Policy, Per-Account Login Lockout, and Cloudflare Turnstile Verification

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
      body: body.toString()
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
