import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'sqlite::memory:';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_auth_sec_secret_1234567890';

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: paymentRoutes } = await import('../routes/payment.js');
const { default: apiRoutes } = await import('../routes/api.js');
const {
  validateStrongPassword,
  buildLoginLockKey,
  checkAccountLockout,
  recordFailedLogin,
  clearLoginFailures,
  verifyTurnstileToken,
  validateIndianMobile,
  validateEmailQuality
} = await import('../utils/authSecurity.js');

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/payment', paymentRoutes);
  app.use('/api', apiRoutes);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Auth Security Upgrades: Strong Password, 5-Attempt Lockout, and Turnstile Guard', async (t) => {
  await initDb();
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  await t.test('1. validateStrongPassword rejects weak passwords and accepts strong ones', () => {
    assert.equal(validateStrongPassword('123456').valid, false);
    assert.equal(validateStrongPassword('12345678').valid, false);
    assert.equal(validateStrongPassword('abcdefgh').valid, false);
    assert.equal(validateStrongPassword('Abc123').valid, false);
    assert.equal(validateStrongPassword('TouchQR123').valid, true);
  });

  await t.test('2. checkout-pre-register rejects weak password with 400', async () => {
    const res = await reqJson(baseUrl, '/api/payment/checkout-pre-register', {
      name: 'Test Spice Hub',
      phone: '9829012345',
      owner_username: 'spiceowner',
      owner_password: '123456',
      plan_tier: 'pro'
    });
    assert.equal(res.status, 400);
    assert.match(String(res.data?.error || ''), /8 characters/i);
  });

  await t.test('3. POST /api/admin/login enforces 5-attempt per-account lockout and clears on valid login', async () => {
    await query(
      `INSERT INTO restaurants (name, slug, phone, plan_tier, active) VALUES ('Lockout Cafe', 'lockout-cafe', '9876543211', 'pro', 1)`
    );
    const restoRows = await query("SELECT id FROM restaurants WHERE slug = 'lockout-cafe' LIMIT 1");
    const restoId = restoRows[0].id;
    const hash = await bcrypt.hash('StrongPass1', 10);
    await query(
      `INSERT INTO admins (restaurant_id, username, password_hash, role, token_version) VALUES ($1, 'lockadmin', $2, 'restaurant_admin', 1)`,
      [restoId, hash]
    );

    // 4 wrong attempts -> 401
    for (let i = 0; i < 4; i++) {
      const r = await reqJson(baseUrl, '/api/admin/login', {
        username: 'lockadmin',
        password: 'WrongPassword1',
        slug: 'lockout-cafe'
      });
      assert.equal(r.status, 401);
    }

    // 5th wrong attempt -> 429 ACCOUNT_LOCKED
    const lockedRes = await reqJson(baseUrl, '/api/admin/login', {
      username: 'lockadmin',
      password: 'WrongPassword1',
      slug: 'lockout-cafe'
    });
    assert.equal(lockedRes.status, 429);
    assert.equal(lockedRes.data?.error, 'ACCOUNT_LOCKED');

    // Clear lockout and verify valid login works and resets counter
    const k = buildLoginLockKey('lockadmin', 'lockout-cafe');
    clearLoginFailures(k);
    assert.equal(checkAccountLockout(k).locked, false);

    const okRes = await reqJson(baseUrl, '/api/admin/login', {
      username: 'lockadmin',
      password: 'StrongPass1',
      slug: 'lockout-cafe'
    });
    assert.equal(okRes.status, 200);
    assert.ok(okRes.data?.token);
  });

  await t.test('4. verifyTurnstileToken skips when unconfigured and requires token when configured', async () => {
    const prevSecret = process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    const skipped = await verifyTurnstileToken('', '127.0.0.1');
    assert.equal(skipped.ok, true);
    assert.equal(skipped.skipped, true);

    process.env.TURNSTILE_SECRET_KEY = 'dummy_secret_for_test';
    const missing = await verifyTurnstileToken('', '127.0.0.1');
    assert.equal(missing.ok, false);
    assert.match(missing.message, /security check/i);

    if (prevSecret !== undefined) process.env.TURNSTILE_SECRET_KEY = prevSecret;
    else delete process.env.TURNSTILE_SECRET_KEY;
  });

  await t.test('5. validateIndianMobile and validateEmailQuality block fake phones and disposable emails', async () => {
    assert.equal(validateIndianMobile('9999999999').valid, false);
    assert.equal(validateIndianMobile('9876543210').valid, false);
    assert.equal(validateIndianMobile('9000000000').valid, false);
    assert.equal(validateIndianMobile('+91 98290 12345').valid, true);

    const disp = await validateEmailQuality('spam@mailinator.com', { checkMx: false });
    assert.equal(disp.valid, false);
    const okEmail = await validateEmailQuality('owner@gmail.com', { checkMx: false });
    assert.equal(okEmail.valid, true);
  });

  await t.test('6. POST /api/admin/google-login rejects unconfigured/missing Google token with 401', async () => {
    const res = await reqJson(baseUrl, '/api/admin/google-login', { id_token: '' });
    assert.equal(res.status, 401);
    assert.equal(res.data?.error, 'GOOGLE_AUTH_FAILED');
  });

  await t.test('7. POST /api/register/pre-validate auto-generates owner_username and login supports +91 mobile', async () => {
    const preVal = await reqJson(baseUrl, '/api/register/pre-validate', {
      name: 'Spice Garden',
      phone: '9829076543',
      owner_password: 'Password123'
    });
    assert.equal(preVal.status, 200);
    assert.equal(preVal.data?.valid, true);
    assert.ok(String(preVal.data?.owner_username || '').startsWith('spice_garden_6543'));

    // Slug-scoped login using +91 mobile number of Lockout Cafe ('9876543211')
    const phoneLogin = await reqJson(baseUrl, '/api/admin/login', {
      username: '+91 98765 43211',
      password: 'StrongPass1',
      slug: 'lockout-cafe'
    });
    assert.equal(phoneLogin.status, 200);
    assert.ok(phoneLogin.data?.token);
  });
});
