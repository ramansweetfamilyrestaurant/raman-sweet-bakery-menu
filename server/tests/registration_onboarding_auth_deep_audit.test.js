process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL ||= 'sqlite::memory:';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';

import { query, initDb, closeDbPool } from '../db.js';
import { JWT_SECRET } from '../config/jwt.js';
import apiRouter from '../routes/api.js';
import adminRouter from '../routes/admin.js';
import superadminRouter from '../routes/superadmin.js';
import paymentRouter from '../routes/payment.js';
import { createOneTimeAuthCode } from '../services/authCodeService.js';
import { isReservedSlug, sanitizeTenantSlug } from '../utils/qrSecurity.js';
import { PRODUCTION_MIGRATION_DDL } from '../scripts/migrate_production_postgres.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

let server;
let baseUrl;
let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function testAsync(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function reqJson(urlPath, { method = 'GET', body, headers = {}, redirect = 'follow' } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    redirect,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function main() {
  await initDb({ isTest: true });

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/superadmin', superadminRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/payment', paymentRouter);
  app.use('/api', apiRouter);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  // 1. SQLite schema, production migration DDL & saas_plans entitlement parity
  await testAsync('1. SQLite initializes auth_codes & contact_requests, PG DDL includes contact_requests, and saas_plans seeds match', async () => {
    const tables = await query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('auth_codes', 'contact_requests')`);
    const tableNames = tables.map((r) => r.name);
    assert.ok(tableNames.includes('auth_codes'), 'auth_codes table must exist in SQLite');
    assert.ok(tableNames.includes('contact_requests'), 'contact_requests table must exist in SQLite');
    assert.ok(
      PRODUCTION_MIGRATION_DDL.some((d) => d.name === 'table:contact_requests'),
      'PRODUCTION_MIGRATION_DDL must include contact_requests table'
    );

    const { status, json: plans } = await reqJson('/api/plans');
    assert.equal(status, 200);
    assert.ok(Array.isArray(plans) && plans.length >= 9);

    const basic = plans.find((p) => p.key === 'basic');
    const pro = plans.find((p) => p.key === 'pro');
    const ent = plans.find((p) => p.key === 'enterprise');
    const cinemaBasic = plans.find((p) => p.key === 'cinema_basic');

    assert.equal(basic.kds_enabled, false, 'basic plan must have kds_enabled=false');
    assert.equal(basic.bluetooth_kot_enabled, false, 'basic plan must have bluetooth_kot_enabled=false');
    assert.equal(basic.ai_review_enabled, false, 'basic plan must have ai_review_enabled=false');
    assert.equal(basic.whatsapp_enabled, false, 'basic plan whatsapp_enabled must not be overridden to true');
    assert.equal(Number(basic.max_dishes), 50);

    assert.equal(pro.kds_enabled, true);
    assert.equal(pro.ai_review_enabled, true);
    assert.equal(pro.whatsapp_enabled, true);
    assert.equal(pro.custom_domain_enabled, false);
    assert.equal(Number(pro.max_dishes), 500);

    assert.equal(ent.custom_domain_enabled, true);
    assert.equal(cinemaBasic.gst_invoice_enabled, false);
  });

  // 2. Reserved slug utility & pre-validate + checkout-pre-register protection
  await testAsync('2. Reserved slug checks block platform routes across utility, pre-validate, and checkout-pre-register', async () => {
    assert.equal(isReservedSlug('admin'), true);
    assert.equal(isReservedSlug('Menu'), true);
    assert.equal(isReservedSlug('touchqr-demo'), true);
    assert.equal(isReservedSlug('Royal Spice'), false);
    assert.equal(sanitizeTenantSlug('  Royal!! Spice  '), 'royal-spice');

    for (const reservedName of ['Admin', 'Menu', 'Kitchen', 'TouchQR Demo']) {
      const pre = await reqJson('/api/register/pre-validate', {
        method: 'POST',
        body: {
          name: reservedName,
          phone: '9876501122',
          owner_username: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          owner_password: 'password123'
        }
      });
      assert.equal(pre.status, 400, `Expected pre-validate to reject '${reservedName}'`);
      assert.ok(String(pre.json.error || '').includes('reserved platform route'), `Unexpected error reason: ${pre.json.error}`);

      const chk = await reqJson('/api/payment/checkout-pre-register', {
        method: 'POST',
        body: {
          name: reservedName,
          owner_name: 'Owner',
          phone: '9876501122',
          owner_username: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          owner_password: 'password123',
          plan_tier: 'pro'
        }
      });
      assert.equal(chk.status, 400);
      assert.equal(chk.json.error, 'reserved_business_name');
    }

    // Non-ASCII business names (e.g. Hindi) must NOT be falsely rejected as reserved route names
    const hindiPre = await reqJson('/api/register/pre-validate', {
      method: 'POST',
      body: {
        name: 'राम ढाबा',
        phone: '9876501122',
        owner_username: `hindi_${Date.now()}`,
        owner_password: 'password123'
      }
    });
    assert.equal(hindiPre.status, 200);
    assert.equal(hindiPre.json.valid, true);
  });

  // Seed two isolated tenants + admins for auth, exchange, login, onboarding & impersonation tests
  const passHashA = await bcrypt.hash('passA123', 8);
  const passHashB = await bcrypt.hash('passB123', 8);
  const slugA = `tenant-a-${Date.now()}`;
  const slugB = `tenant-b-${Date.now()}`;

  const [rA] = await query(
    `INSERT INTO restaurants (
      name, slug, owner_name, owner_email, phone, address, plan_tier, subscription_type,
      active, total_tables, onboarding_completed, location_initialized, latitude, longitude, qr_secret, kds_pin_hash
    ) VALUES ($1, $2, $3, $4, $5, $6, 'pro', 'TRIAL', 1, 10, 0, 0, 0, 0, $7, $8) RETURNING id`,
    ['Tenant A Cafe', slugA, 'Owner A', 'ownera@example.com', '9811111111', 'MG Road', 'secret_qr_a', 'secret_kds_hash_a']
  );
  const [rB] = await query(
    `INSERT INTO restaurants (
      name, slug, owner_name, owner_email, phone, address, plan_tier, subscription_type,
      active, total_tables, onboarding_completed, location_initialized, latitude, longitude, qr_secret
    ) VALUES ($1, $2, $3, $4, $5, $6, 'pro', 'TRIAL', 1, 10, 1, 1, 28.6139, 77.2090, $7) RETURNING id`,
    ['Tenant B Diner', slugB, 'Owner B', 'ownerb@example.com', '9822222222', 'CP Delhi', 'secret_qr_b']
  );
  const [rNoAdmin] = await query(
    `INSERT INTO restaurants (
      name, slug, owner_name, phone, address, plan_tier, subscription_type, active
    ) VALUES ($1, $2, $3, $4, $5, 'basic', 'TRIAL', 1) RETURNING id`,
    ['Empty Resto', `empty-${Date.now()}`, 'No Admin', '9833333333', 'Pune']
  );

  const [admA] = await query(
    `INSERT INTO admins (username, password_hash, role, restaurant_id) VALUES ($1, $2, 'restaurant_admin', $3) RETURNING id`,
    ['OwnerAlpha', passHashA, rA.id]
  );
  await query(
    `INSERT INTO admins (username, password_hash, role, restaurant_id) VALUES ($1, $2, 'restaurant_admin', $3)`,
    ['OwnerBeta', passHashB, rB.id]
  );

  const [rC] = await query(
    `INSERT INTO restaurants (
      name, slug, owner_name, owner_email, phone, address, plan_tier, subscription_type,
      active, total_tables, onboarding_completed, location_initialized, latitude, longitude, qr_secret
    ) VALUES ($1, $2, $3, $4, $5, $6, 'pro', 'TRIAL', 1, 10, 1, 0, 0, 0, $7) RETURNING id`,
    ['Tenant C Shared Email', `tenant-c-${Date.now()}`, 'Owner C', 'ownera@example.com', '9855555555', 'Noida', 'secret_qr_c']
  );
  await query(
    `INSERT INTO admins (username, password_hash, role, restaurant_id) VALUES ($1, $2, 'restaurant_admin', $3)`,
    ['OwnerGamma', await bcrypt.hash('passC123', 8), rC.id]
  );

  // 3. One-time auth code exchange strips secrets, mints usable JWT, and rejects replay/expired/invalid
  await testAsync('3. POST /api/auth/exchange returns clean restaurant payload without secrets and burns single-use code', async () => {
    const code = await createOneTimeAuthCode({
      restaurant_id: rA.id,
      username: 'OwnerAlpha',
      slug: slugA
    });

    const first = await reqJson('/api/auth/exchange', {
      method: 'POST',
      body: { code }
    });
    assert.equal(first.status, 200);
    assert.ok(typeof first.json.token === 'string' && first.json.token.length > 20, 'Exchange must return a minted JWT token');
    assert.equal(first.json.slug, slugA);
    assert.equal(first.json.restaurant.password_hash, undefined);
    assert.equal(first.json.restaurant.qr_secret, undefined);
    assert.equal(first.json.restaurant.previous_qr_secret, undefined);
    assert.equal(first.json.restaurant.qr_secret_rotated_at, undefined);
    assert.equal(first.json.restaurant.kds_pin_hash, undefined);
    assert.equal(first.json.restaurant.kds_pin_configured, true);

    const meRes = await reqJson('/api/admin/me', {
      headers: { Authorization: `Bearer ${first.json.token}` }
    });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.restaurant.slug, slugA);

    const replay = await reqJson('/api/auth/exchange', {
      method: 'POST',
      body: { code }
    });
    assert.equal(replay.status, 400);

    const invalid = await reqJson('/api/auth/exchange', {
      method: 'POST',
      body: { code: 'nonexistent_code_123' }
    });
    assert.equal(invalid.status, 400);

    const expiredCode = `code_expired_${Date.now()}`;
    await query(
      `INSERT INTO auth_codes (code, restaurant_id, username, slug, expires_at, used) VALUES ($1, $2, 'OwnerAlpha', $3, $4, FALSE)`,
      [expiredCode, rA.id, slugA, new Date(Date.now() - 60000).toISOString()]
    );
    const expiredRes = await reqJson('/api/auth/exchange', {
      method: 'POST',
      body: { code: expiredCode }
    });
    assert.equal(expiredRes.status, 400);
  });

  // 4. Case-insensitive pre-validate username + Tenant-scoped login + owner_email login + change-password
  await testAsync('4. Admin login enforces slug scope, supports owner_email, and validates change-password', async () => {
    // Case-insensitive username collision check in pre-validate
    const dup = await reqJson('/api/register/pre-validate', {
      method: 'POST',
      body: { name: 'Fresh Spot', phone: '9899998888', owner_username: 'owneralpha', owner_password: 'password123' }
    });
    assert.equal(dup.status, 400);

    // Cross-tenant isolation: Tenant A credentials & owner_email MUST fail when slug = slugB
    const crossTenant = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'OwnerAlpha', password: 'passA123', slug: slugB }
    });
    assert.equal(crossTenant.status, 401);

    const crossTenantEmail = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'ownera@example.com', password: 'passA123', slug: slugB }
    });
    assert.equal(crossTenantEmail.status, 401);

    // Unscoped login works for BOTH outlets sharing owner_email ('ownera@example.com')
    const sharedEmailOutletC = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'ownera@example.com', password: 'passC123' }
    });
    assert.equal(sharedEmailOutletC.status, 200);
    assert.equal(sharedEmailOutletC.json.username, 'OwnerGamma');

    // Case-insensitive username login for Tenant A
    const loginCase = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'owneralpha', password: 'passA123', slug: slugA }
    });
    assert.equal(loginCase.status, 200);
    assert.equal(loginCase.json.slug, slugA);

    // Login using owner_email
    const emailLogin = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'OWNERA@EXAMPLE.COM', password: 'passA123', slug: slugA }
    });
    assert.equal(emailLogin.status, 200);
    assert.equal(emailLogin.json.slug, slugA);

    const tokenA = emailLogin.json.token;

    // change-password rejects wrong currentPassword, short newPassword, and non-string empty currentPassword
    const badWrongCurrent = await reqJson('/api/admin/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { currentPassword: 'wrongPassword', newPassword: 'newPassA123' }
    });
    assert.equal(badWrongCurrent.status, 400);

    const badShort = await reqJson('/api/admin/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { currentPassword: 'passA123', newPassword: '123' }
    });
    assert.equal(badShort.status, 400);

    const badEmptyCurrent = await reqJson('/api/admin/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { currentPassword: '', newPassword: 'newPassA123' }
    });
    assert.equal(badEmptyCurrent.status, 400);

    // Numeric-only newPassword must be rejected cleanly with 400 (strong password policy) without crashing
    const numericChange = await reqJson('/api/admin/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { currentPassword: 'passA123', newPassword: 654321 }
    });
    assert.equal(numericChange.status, 400);

    const okChange = await reqJson('/api/admin/change-password', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { currentPassword: 'passA123', newPassword: 'newPassA123' }
    });
    assert.equal(okChange.status, 200);

    // Verify new password works
    const relogin = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'OwnerAlpha', password: 'newPassA123', slug: slugA }
    });
    assert.equal(relogin.status, 200);
  });

  // 5. Onboarding completion GPS preservation + audit log
  await testAsync('5. Onboarding complete does not fabricate location_initialized without valid GPS coords', async () => {
    const loginA = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'OwnerAlpha', password: 'newPassA123', slug: slugA }
    });
    const compA = await reqJson('/api/admin/onboarding/complete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${loginA.json.token}` }
    });
    assert.equal(compA.status, 200);
    assert.equal(compA.json.onboarding_completed, true);
    assert.equal(compA.json.location_initialized, false);
    const onbLogs = await query(`SELECT action FROM audit_logs WHERE restaurant_id = $1 AND action = 'ONBOARDING_COMPLETED'`, [rA.id]);
    assert.equal(onbLogs.length, 1);

    const loginB = await reqJson('/api/admin/login', {
      method: 'POST',
      body: { username: 'OwnerBeta', password: 'passB123', slug: slugB }
    });
    const compB = await reqJson('/api/admin/onboarding/complete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${loginB.json.token}` }
    });
    assert.equal(compB.status, 200);
    assert.equal(compB.json.location_initialized, true);
  });

  // 6. Register-return end-to-end finalization + atomic CLAIMED handoff + auth exchange + suspended redirect
  await testAsync('6. register-return finalizes pending session, claims one-time code, exchanges JWT, and guards suspended replay', async () => {
    const regPendingId = `reg_pending_${Date.now()}`;
    const subId = `sub_test_${Date.now()}`;
    const pendingHash = await bcrypt.hash('pendingPass123', 8);
    const pendingPayload = JSON.stringify({
      name: `Fresh Bistro ${Date.now()}`,
      owner_name: 'Fresh Owner',
      owner_email: 'freshbistro@example.com',
      phone: '9866667777',
      owner_username: `fresh_user_${Date.now()}`,
      plan_tier: 'pro',
      gstin_number: '27ABCDE1234F1Z5'
    });
    await query(
      `INSERT INTO pending_registrations (
        id, payload, password_hash, cashfree_subscription_id, status, expires_at
      ) VALUES ($1, $2, $3, $4, 'pending', '2099-01-01T00:00:00.000Z')`,
      [regPendingId, pendingPayload, pendingHash, subId]
    );

    const prevCfId = process.env.CASHFREE_CLIENT_ID;
    const prevCfSecret = process.env.CASHFREE_CLIENT_SECRET;
    process.env.CASHFREE_CLIENT_ID = 'cf_test_client';
    process.env.CASHFREE_CLIENT_SECRET = 'cf_test_secret';
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (typeof url === 'string' && url.includes('cashfree.com')) {
        return new Response(JSON.stringify({
          subscription_id: subId,
          subscription_status: 'ACTIVE',
          customer_details: { customer_phone: '9866667777' }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(url, opts);
    };

    try {
      const firstReturn = await reqJson(`/api/payment/register-return?reg_id=${encodeURIComponent(regPendingId)}`, {
        redirect: 'manual'
      });
      assert.equal(firstReturn.status, 302);
      const loc1 = firstReturn.headers.get('location') || '';
      const locUrl = new URL(loc1);
      const issuedCode = locUrl.searchParams.get('code');
      const createdSlug = locUrl.searchParams.get('slug');
      assert.ok(issuedCode && issuedCode.startsWith('code_'), `Expected one-time ?code= redirect, got: ${loc1}`);
      assert.equal(loc1.includes('token='), false, 'Must never expose raw JWT token in URL');

      // Exchange code from redirect and verify GSTIN & tenant creation
      const exRes = await reqJson('/api/auth/exchange', {
        method: 'POST',
        body: { code: issuedCode }
      });
      assert.equal(exRes.status, 200);
      assert.equal(exRes.json.restaurant.gstin_number, '27ABCDE1234F1Z5');

      // Replay returns 302 to login without ?code=
      const replayReturn = await reqJson(`/api/payment/register-return?reg_id=${encodeURIComponent(regPendingId)}`, {
        redirect: 'manual'
      });
      assert.equal(replayReturn.status, 302);
      const loc2 = replayReturn.headers.get('location') || '';
      assert.ok(loc2.includes(`/${createdSlug}/admin/login`), `Expected replay redirect to login, got: ${loc2}`);
      assert.equal(loc2.includes('code='), false);

      // Suspended completed session redirects cleanly without issuing auth code
      await query('UPDATE restaurants SET active = FALSE WHERE slug = $1', [createdSlug]);
      const suspRegId = `reg_susp_${Date.now()}`;
      await query(
        `INSERT INTO pending_registrations (
          id, payload, password_hash, status, restaurant_id, created_slug, created_jwt, created_user, expires_at
        ) VALUES ($1, $2, $3, 'completed', $4, $5, 'ISSUED', 'fresh', '2099-01-01T00:00:00.000Z')`,
        [suspRegId, pendingPayload, pendingHash, exRes.json.restaurant.id, createdSlug]
      );
      const suspReturn = await reqJson(`/api/payment/register-return?reg_id=${encodeURIComponent(suspRegId)}`, {
        redirect: 'manual'
      });
      assert.equal(suspReturn.status, 302);
      const locSusp = suspReturn.headers.get('location') || '';
      assert.ok(locSusp.includes(`/${createdSlug}/admin/login`) && !locSusp.includes('code='));
    } finally {
      globalThis.fetch = origFetch;
      if (prevCfId === undefined) delete process.env.CASHFREE_CLIENT_ID;
      else process.env.CASHFREE_CLIENT_ID = prevCfId;
      if (prevCfSecret === undefined) delete process.env.CASHFREE_CLIENT_SECRET;
      else process.env.CASHFREE_CLIENT_SECRET = prevCfSecret;
    }
  });

  // 7. SuperAdmin login case-insensitivity, audit logging, create validation, impersonation guard
  await testAsync('7. SuperAdmin enforces reserved slugs, valid plans, safe impersonation, and logs failed logins', async () => {
    const superPass = 'superPass999';
    const superHash = await bcrypt.hash(superPass, 8);
    await query(
      `INSERT INTO admins (username, password_hash, role, restaurant_id) VALUES ('SuperBoss', $1, 'superadmin', NULL)`,
      [superHash]
    );

    // Owner credentials must be rejected with 403 ACCESS_DENIED_ROLE_MISMATCH
    const ownerAttempt = await reqJson('/api/superadmin/login', {
      method: 'POST',
      body: { username: 'owneralpha', password: 'newPassA123' }
    });
    assert.equal(ownerAttempt.status, 403);
    assert.equal(ownerAttempt.json.error, 'ACCESS_DENIED_ROLE_MISMATCH');

    // Failed login writes SECURITY_SUPERADMIN_LOGIN_FAILED
    const badLogin = await reqJson('/api/superadmin/login', {
      method: 'POST',
      body: { username: 'SuperBoss', password: 'wrong' }
    });
    assert.equal(badLogin.status, 401);
    const logs = await query(`SELECT action FROM audit_logs WHERE action = 'SECURITY_SUPERADMIN_LOGIN_FAILED'`);
    assert.ok(logs.length >= 1, 'Failed superadmin login must log audit entry');

    // Case-insensitive login succeeds
    const goodLogin = await reqJson('/api/superadmin/login', {
      method: 'POST',
      body: { username: 'superboss', password: superPass }
    });
    assert.equal(goodLogin.status, 200);
    const superToken = goodLogin.json.token;

    // Reserved slug rejected
    const resSlug = await reqJson('/api/superadmin/restaurants', {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` },
      body: {
        name: 'My Venue', slug: 'admin', owner_name: 'O', phone: '9844444444',
        owner_username: 'newadmin_1', owner_password: 'password123', plan_tier: 'pro'
      }
    });
    assert.equal(resSlug.status, 400);

    // Unknown plan_tier rejected
    const badPlan = await reqJson('/api/superadmin/restaurants', {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` },
      body: {
        name: 'My Venue', slug: `my-venue-${Date.now()}`, owner_name: 'O', phone: '9844444444',
        owner_username: 'newadmin_2', owner_password: 'password123', plan_tier: 'nonexistent_tier'
      }
    });
    assert.equal(badPlan.status, 400);

    // Impersonate tenant with no admin returns 404 (not fallback { id: 1 })
    const noAdmImp = await reqJson(`/api/superadmin/restaurants/${rNoAdmin.id}/impersonate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    assert.equal(noAdmImp.status, 404);

    // Impersonate valid tenant strips secrets & exit-impersonation succeeds
    const validImp = await reqJson(`/api/superadmin/restaurants/${rA.id}/impersonate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    assert.equal(validImp.status, 200);
    assert.equal(validImp.json.restaurant.password_hash, undefined);
    assert.equal(validImp.json.restaurant.qr_secret, undefined);
    assert.equal(validImp.json.restaurant.kds_pin_hash, undefined);

    const exitImp = await reqJson(`/api/superadmin/restaurants/${rA.id}/exit-impersonation`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    assert.equal(exitImp.status, 200);

    // Case-insensitive username collision check on PUT /restaurants/:id
    const conflictPut = await reqJson(`/api/superadmin/restaurants/${rB.id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${superToken}` },
      body: { name: 'Tenant B Diner', owner_username: 'owneralpha' }
    });
    assert.equal(conflictPut.status, 400);
  });

  // 8. POST /api/contact DB persistence & validation
  await testAsync('8. POST /api/contact validates inputs (email, phone, short message) and persists requests in contact_requests', async () => {
    const contactHeaders = { 'X-Forwarded-For': '10.20.30.40' };
    const badContact = await reqJson('/api/contact', {
      method: 'POST',
      headers: contactHeaders,
      body: { name: 'R', phone: '12', subject: 'Support', message: 'Help me' }
    });
    assert.equal(badContact.status, 400);

    const badEmail = await reqJson('/api/contact', {
      method: 'POST',
      headers: contactHeaders,
      body: { name: 'Ramesh', email: 'not-an-email', subject: 'Support', message: 'Valid long message' }
    });
    assert.equal(badEmail.status, 400);
    assert.equal(badEmail.json.error, 'invalid_email');

    const badShortMsg = await reqJson('/api/contact', {
      method: 'POST',
      headers: contactHeaders,
      body: { name: 'Ramesh', email: 'ramesh@example.com', subject: 'Support', message: 'Hi' }
    });
    assert.equal(badShortMsg.status, 400);
    assert.equal(badShortMsg.json.error, 'invalid_message');

    const okEmailOnly = await reqJson('/api/contact', {
      method: 'POST',
      headers: contactHeaders,
      body: { name: 'Anita', email: 'anita@example.com', subject: 'Support', message: 'Need callback on Pro plan' }
    });
    assert.equal(okEmailOnly.status, 200);
    assert.equal(okEmailOnly.json.success, true);

    const okPhoneOnly = await reqJson('/api/contact', {
      method: 'POST',
      headers: contactHeaders,
      body: {
        name: 'Ramesh Sharma',
        phone: '9876543210',
        restaurantName: 'Sharma Dhaba',
        subject: 'Billing & Subscription',
        message: 'Need help updating GST billing details.'
      }
    });
    assert.equal(okPhoneOnly.status, 200);
    assert.equal(okPhoneOnly.json.success, true);

    const rows = await query(`SELECT name, phone, email, restaurant_name, subject FROM contact_requests WHERE name IN ('Ramesh Sharma', 'Anita')`);
    assert.equal(rows.length, 2);
  });

  // 9. Frontend Onboarding, LocationPicker, Register, Legal & App.jsx invariants
  test('9. Frontend Onboarding, LocationPicker, Register, Legal & App.jsx invariants hold', () => {
    const onboarding = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/OnboardingSetup.jsx'), 'utf8');
    assert.equal(onboarding.includes('26.6500'), false, 'OnboardingSetup must not hardcode Bihar latitude default');
    assert.equal(onboarding.includes('84.9167'), false, 'OnboardingSetup must not hardcode Bihar longitude default');
    assert.ok(onboarding.includes('hydratedRestoIdRef'));

    const picker = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Common/LocationPickerModal.jsx'), 'utf8');
    assert.ok(picker.includes('isMountedRef'));
    assert.ok(picker.includes('searchAbortRef'));
    assert.ok(picker.includes('circleRef.current.setRadius(radiusMeters)'));
    assert.ok(picker.includes("setMapLayerType('street')"));

    const registerJsx = fs.readFileSync(path.join(ROOT_DIR, 'src/components/RegisterPage.jsx'), 'utf8');
    assert.ok(registerJsx.includes('targetScript.remove()'));
    assert.ok(registerJsx.includes('ensureCashfreeLoaded'));

    const contactJsx = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Legal/ContactSupport.jsx'), 'utf8');
    assert.ok(contactJsx.includes('waFallbackUrl'));
    assert.ok(contactJsx.includes('networkFallbackUsed'));

    const appJsx = fs.readFileSync(path.join(ROOT_DIR, 'src/App.jsx'), 'utf8');
    assert.ok(appJsx.includes('res.status === 401 || res.status === 403'));
    assert.ok(appJsx.includes('renderSharedLoginModal()'));
    assert.ok(appJsx.includes("candidate.toLowerCase() === 'admin'"));
    assert.ok(appJsx.includes('viewRef.current'));

    const landingJsx = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Landing/LandingPage.jsx'), 'utf8');
    assert.ok(landingJsx.includes('trialDays={trialDays}'));
    assert.ok(landingJsx.includes('hashchange'));
  });

  console.log(`\nALL ${passed} REGISTRATION, ONBOARDING & AUTH AUDIT TESTS PASSED`);
}

try {
  await main();
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDbPool();
}
