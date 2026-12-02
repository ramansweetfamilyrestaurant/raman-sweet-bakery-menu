import { KNOWN_UNSAFE_JWT_SECRETS } from './jwt.js';

/**
 * Centralized Environment Configuration Validator for TouchQR
 * Rejects insecure defaults and missing required variables in production
 * NEVER prints secret values to stdout or logs.
 */
export function validateEnvironment() {
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL) || process.env.VERCEL_ENV === 'production';
  const issues = [];

  // 1. In production, require strong JWT_SECRET
  const jwtSecret = String(process.env.JWT_SECRET || '').trim();

  if (!jwtSecret) {
    if (isProduction) {
      issues.push({ varName: 'JWT_SECRET', severity: 'CRITICAL', message: 'JWT_SECRET is missing.' });
    }
  } else if (isProduction && (jwtSecret.length < 16 || KNOWN_UNSAFE_JWT_SECRETS.has(jwtSecret.toLowerCase()))) {
    issues.push({ varName: 'JWT_SECRET', severity: 'CRITICAL', message: 'JWT_SECRET is using a weak, short (<16 chars), or default placeholder value.' });
  }

  // 2. Database URL check
  if (!process.env.DATABASE_URL && isProduction) {
    issues.push({ varName: 'DATABASE_URL', severity: 'CRITICAL', message: 'DATABASE_URL is missing in production.' });
  }

  // 3. Cron & Cashfree secrets checks in production
  if (isProduction && !String(process.env.CRON_SECRET || '').trim()) {
    issues.push({ varName: 'CRON_SECRET', severity: 'HIGH', message: 'CRON_SECRET is missing; scheduled cron endpoint will fail closed in production.' });
  }
  if (process.env.CASHFREE_CLIENT_ID && !process.env.CASHFREE_CLIENT_SECRET) {
    issues.push({ varName: 'CASHFREE_CLIENT_SECRET', severity: 'HIGH', message: 'CASHFREE_CLIENT_ID is set but CASHFREE_CLIENT_SECRET is missing.' });
  }

  if (issues.length > 0) {
    console.warn('\n⚠️ [ENVIRONMENT VALIDATION NOTICE]');
    issues.forEach(issue => {
      console.warn(` - [${issue.severity}] Variable '${issue.varName}': ${issue.message}`);
    });
    console.warn('');
    if (isProduction && issues.some(i => i.severity === 'CRITICAL')) {
      throw new Error(`Fatal: Critical production configuration missing: ${issues.map(i => i.varName).join(', ')}`);
    }
  } else {
    console.log('⚡ [ENVIRONMENT VALIDATION] All required environment configurations verified.');
  }

  return { isValid: issues.length === 0, issues };
}
