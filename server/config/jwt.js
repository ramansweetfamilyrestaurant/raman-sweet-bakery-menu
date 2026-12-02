import dotenv from 'dotenv';
dotenv.config();

export const KNOWN_UNSAFE_JWT_SECRETS = new Set([
  'touchqr_secret_jwt_key_change_me',
  'touchqr_super_secret_jwt_key_2026_change_in_production',
  'touchqr_secure_location_secret_key_2026',
  'touchqr-saas-secret-2025',
  'changeme',
  'your_jwt_secret',
  'secret',
  '123456',
  'password'
]);

/**
 * Centralized JWT Secret Single Source of Truth.
 * Production mode (NODE_ENV=production or VERCEL) strictly throws if JWT_SECRET is not configured.
 */
function resolveJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  const isProduction = Boolean(
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL ||
    process.env.VERCEL_ENV === 'production'
  );
  const isUnsafeDefault = !secret || KNOWN_UNSAFE_JWT_SECRETS.has(secret.toLowerCase()) || secret.length < 16;

  if (isProduction && isUnsafeDefault) {
    throw new Error('FATAL: JWT_SECRET environment variable is missing or unsafe in production environment');
  }

  return secret || 'touchqr_secret_jwt_key_change_me';
}

export const JWT_SECRET = resolveJwtSecret();
export default JWT_SECRET;
