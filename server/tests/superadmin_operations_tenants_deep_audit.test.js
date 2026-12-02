/**
 * TouchQR — SuperAdmin Operations, Tenants 360°, Settings & UI Shell Deep Audit Suite
 *
 * Verifies:
 * 1. GET /api/superadmin/restaurants escapes SQL LIKE wildcards (% and _) and searches owner_email.
 * 2. PUT /api/superadmin/restaurants/:id validates IDs (400/404), capacity integers, password length (<4),
 *    checks username uniqueness before mutating DB, and commits tenant+subscription+admin atomically.
 * 3. DELETE /api/superadmin/restaurants/:id validates IDs (400/404), blocks tenant 1, and cascades cleanup.
 * 4. POST/DELETE /api/superadmin/announcements enforces message length (<=500), whitelists type/audience,
 *    and validates single-delete ID (400/404).
 * 5. POST /api/superadmin/settings enforces ALLOWED_SYSTEM_SETTINGS_KEYS whitelist, bounds validation
 *    (default_trial_days, global_order_retention_days, cashfree_env), and secret masking preservation.
 * 6. PUT /api/superadmin/change-credentials enforces min 4-char new password.
 * 7. GET /api/superadmin/operations/stats returns accurate database/system/services telemetry.
 * 8. Frontend SuperAdmin components uphold resilience, UTC date parsing, accessible semantics,
 *    and honest telemetry degraded-state invariants.
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';

import { JWT_SECRET } from '../config/jwt.js';
import { initDb, query } from '../db.js';
import superAdminRoutes from '../routes/superadmin.js';
import apiRoutes from '../routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

let passed = 0;
let failed = 0;

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.stack || err.message}`);
    failed++;
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('🧪 SUPERADMIN OPERATIONS, TENANTS, SETTINGS & SHELL DEEP AUDIT SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  const [superAdmin] = await query("SELECT id, username, role FROM admins WHERE role = 'superadmin' LIMIT 1");
  assert.ok(superAdmin, 'Master superadmin must be seeded');
  const superToken = jwt.sign(
    { id: superAdmin.id, username: superAdmin.username, role: 'superadmin', restaurant_id: null },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const app = express();
  app.use(express.json());
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api', apiRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${superToken}`
  };

  // Helper to seed a clean tenant directly
  async function seedTenant({ slug, name, username, ownerEmail }) {
    await query(
      `INSERT INTO restaurants (name, slug, business_type, service_model, plan_tier, plan_price, active, owner_email, total_tables)
       VALUES ($1, $2, 'restaurant', 'dine_in', 'pro', 999, 1, $3, 12)`,
      [name, slug, ownerEmail]
    );
    const [r] = await query('SELECT * FROM restaurants WHERE slug = $1', [slug]);
    const hash = await bcrypt.hash('pass1234', 10);
    await query(
      "INSERT INTO admins (username, password_hash, role, restaurant_id) VALUES ($1, $2, 'restaurant_admin', $3)",
      [username, hash, r.id]
    );
    await query(
      `INSERT INTO subscriptions (restaurant_id, amount, status, subscription_type, auto_renew)
       VALUES ($1, 999, 'active', 'TRIAL', 1)`,
      [r.id]
    );
    return r;
  }

  try {
    await testAsync('1. GET /restaurants escapes SQL LIKE wildcards (% and _) and matches owner_email', async () => {
      await seedTenant({
        slug: 'percent-cafe-audit',
        name: '100% Pure Cafe',
        username: 'percent_admin_audit',
        ownerEmail: 'founder_unique@percentcafe.in'
      });
      await seedTenant({
        slug: 'normal-bistro-audit',
        name: 'Normal Bistro Place',
        username: 'bistro_admin_audit',
        ownerEmail: 'founderXunique@normalbistro.in'
      });

      const pctRes = await fetch(`${baseUrl}/api/superadmin/restaurants?search=${encodeURIComponent('100%')}&limit=50`, {
        headers: authHeaders
      });
      assert.strictEqual(pctRes.status, 200);
      const pctBody = await pctRes.json();
      assert.ok(Array.isArray(pctBody.data), 'Paginated response returns data array');
      assert.strictEqual(pctBody.data.length, 1, 'Literal 100% search must not act as wildcard matching all tenants');
      assert.strictEqual(pctBody.data[0].slug, 'percent-cafe-audit');

      const emailRes = await fetch(`${baseUrl}/api/superadmin/restaurants?search=${encodeURIComponent('founder_unique@')}&limit=50`, {
        headers: authHeaders
      });
      assert.strictEqual(emailRes.status, 200);
      const emailBody = await emailRes.json();
      assert.strictEqual(emailBody.data.length, 1);
      assert.strictEqual(emailBody.data[0].slug, 'percent-cafe-audit');
    });

    await testAsync('2. PUT /restaurants/:id enforces ID/capacity/password bounds and atomic username check', async () => {
      const tenantA = await seedTenant({
        slug: 'put-target-a',
        name: 'Target Resto A',
        username: 'put_owner_a',
        ownerEmail: 'ownera@example.com'
      });
      await seedTenant({
        slug: 'put-target-b',
        name: 'Target Resto B',
        username: 'put_owner_b',
        ownerEmail: 'ownerb@example.com'
      });

      const badIdRes = await fetch(`${baseUrl}/api/superadmin/restaurants/abc`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Should Fail' })
      });
      assert.strictEqual(badIdRes.status, 400);

      const overflowIdRes = await fetch(`${baseUrl}/api/superadmin/restaurants/9999999999`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Should Overflow Fail' })
      });
      assert.strictEqual(overflowIdRes.status, 400, 'ID exceeding PG INT4 max must return 400');

      const negCapRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ total_tables: -5 })
      });
      assert.strictEqual(negCapRes.status, 400);

      const badPriceRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ plan_price: -50 })
      });
      assert.strictEqual(badPriceRes.status, 400);

      const shortPassRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ owner_password: '  a ' })
      });
      assert.strictEqual(shortPassRes.status, 400);

      // null/boolean coercion must NOT reset password or rename username to "null"/"true"
      const nullSafeRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ owner_username: null, owner_password: null, plan_tier: null, plan_expires_at: 'Lifetime' })
      });
      assert.strictEqual(nullSafeRes.status, 200, 'null plan_tier/owner fields & Lifetime expiry must not throw 500');
      const [afterNullSafeAdmin] = await query("SELECT username FROM admins WHERE restaurant_id = $1 AND role = 'restaurant_admin'", [tenantA.id]);
      assert.strictEqual(afterNullSafeAdmin.username, 'put_owner_a');

      const conflictRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ name: 'Mutated Before Conflict', owner_username: 'put_owner_b' })
      });
      assert.strictEqual(conflictRes.status, 400);
      const [afterConflict] = await query('SELECT name FROM restaurants WHERE id = $1', [tenantA.id]);
      assert.strictEqual(afterConflict.name, 'Target Resto A', 'Restaurant row must remain untouched when username conflict fails');

      const okRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantA.id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'Updated Resto A',
          business_type: 'cafe',
          total_tables: 0,
          owner_username: 'put_owner_a_renamed'
        })
      });
      assert.strictEqual(okRes.status, 200);
      const [updatedResto] = await query('SELECT name, business_type, service_model, total_tables FROM restaurants WHERE id = $1', [tenantA.id]);
      assert.strictEqual(updatedResto.name, 'Updated Resto A');
      assert.strictEqual(updatedResto.business_type, 'cafe');
      assert.strictEqual(updatedResto.service_model, 'dine_in');
      assert.strictEqual(Number(updatedResto.total_tables), 0, 'Valid 0 total_tables must persist as 0');
      const [updatedAdmin] = await query("SELECT username FROM admins WHERE restaurant_id = $1 AND role = 'restaurant_admin'", [tenantA.id]);
      assert.strictEqual(updatedAdmin.username, 'put_owner_a_renamed');
    });

    await testAsync('3. DELETE /restaurants/:id validates ID, blocks primary tenant 1, and cascades cleanup', async () => {
      const badDel = await fetch(`${baseUrl}/api/superadmin/restaurants/not-a-num`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(badDel.status, 400);

      const primaryDel = await fetch(`${baseUrl}/api/superadmin/restaurants/1`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(primaryDel.status, 400);

      const missingDel = await fetch(`${baseUrl}/api/superadmin/restaurants/999999`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(missingDel.status, 404);

      const doomed = await seedTenant({
        slug: 'doomed-tenant-audit',
        name: 'Doomed Tenant',
        username: 'doomed_owner',
        ownerEmail: 'doomed@example.com'
      });

      const okDel = await fetch(`${baseUrl}/api/superadmin/restaurants/${doomed.id}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(okDel.status, 200);
      const checkResto = await query('SELECT id FROM restaurants WHERE id = $1', [doomed.id]);
      const checkAdmin = await query('SELECT id FROM admins WHERE restaurant_id = $1', [doomed.id]);
      const checkSub = await query('SELECT id FROM subscriptions WHERE restaurant_id = $1', [doomed.id]);
      assert.strictEqual(checkResto.length, 0);
      assert.strictEqual(checkAdmin.length, 0);
      assert.strictEqual(checkSub.length, 0);
    });

    await testAsync('4. POST & DELETE /announcements enforce bounds, whitelists, and 400/404 ID checks', async () => {
      const tooLong = 'x'.repeat(501);
      const longRes = await fetch(`${baseUrl}/api/superadmin/announcements`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ message: tooLong, type: 'info', audience: 'all' })
      });
      assert.strictEqual(longRes.status, 400);

      const postRes = await fetch(`${baseUrl}/api/superadmin/announcements`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ message: 'Planned maintenance window', type: 'invalid_type', audience: 'bogus_audience' })
      });
      assert.strictEqual(postRes.status, 200);

      const listRes = await fetch(`${baseUrl}/api/superadmin/announcements`, { headers: authHeaders });
      const list = await listRes.json();
      assert.strictEqual(list.length, 1);
      assert.strictEqual(list[0].type, 'info', 'Bogus announcement type must fallback to info');
      if (list[0].audience !== undefined) {
        assert.strictEqual(list[0].audience, 'all', 'Bogus announcement audience must fallback to all');
      }

      const badDelRes = await fetch(`${baseUrl}/api/superadmin/announcements/abc`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(badDelRes.status, 400);

      const missingDelRes = await fetch(`${baseUrl}/api/superadmin/announcements/999999`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(missingDelRes.status, 404);

      const okDelRes = await fetch(`${baseUrl}/api/superadmin/announcements/${list[0].id}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      assert.strictEqual(okDelRes.status, 200);
    });

    await testAsync('5. POST /settings enforces key whitelist, numeric/enum/URL validation, prod guard & atomicity', async () => {
      const badEnvRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ cashfree_env: 'staging' })
      });
      assert.strictEqual(badEnvRes.status, 400);

      const bypassAttemptRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ cashfree_env: 'sandbox', cashfree_environment: 'production' })
      });
      assert.strictEqual(bypassAttemptRes.status, 400);
      const bypassBody = await bypassAttemptRes.json();
      assert.strictEqual(bypassBody.error, 'PASSWORD_REQUIRED');

      const badLogoSchemeRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ platform_logo_url: 'javascript:alert(1)' })
      });
      assert.strictEqual(badLogoSchemeRes.status, 400);

      // Partial-write atomicity check: invalid later key must prevent earlier key mutation
      const partialFailRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ cashfree_app_id: 'should_rollback_app_id', default_trial_days: 999 })
      });
      assert.strictEqual(partialFailRes.status, 400);
      const [partialAppId] = await query("SELECT value FROM system_settings WHERE key = 'cashfree_app_id'");
      assert.strictEqual(partialAppId, undefined, 'Failed settings request must not leave partial writes');

      const badTrialRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ default_trial_days: 999 })
      });
      assert.strictEqual(badTrialRes.status, 400);

      const badRetRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ global_order_retention_days: 0 })
      });
      assert.strictEqual(badRetRes.status, 400);

      const saveRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          default_trial_days: '21',
          global_order_retention_days: '120',
          cashfree_secret_key: 'test_real_secret_xyz987',
          arbitrary_untrusted_key: 'should_not_persist'
        })
      });
      assert.strictEqual(saveRes.status, 200);

      // Sending masked placeholder must NOT overwrite stored secret
      const maskedRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ cashfree_secret_key: '••••••••', default_trial_days: 21 })
      });
      assert.strictEqual(maskedRes.status, 200);

      const [untrusted] = await query("SELECT value FROM system_settings WHERE key = 'arbitrary_untrusted_key'");
      assert.strictEqual(untrusted, undefined, 'Non-whitelisted settings key must be ignored');
      const [secretRow] = await query("SELECT value FROM system_settings WHERE key = 'cashfree_secret_key'");
      assert.strictEqual(secretRow?.value, 'test_real_secret_xyz987');
      const [trialRow] = await query("SELECT value FROM system_settings WHERE key = 'default_trial_days'");
      assert.strictEqual(trialRow?.value, '21');
    });

    await testAsync('6. PUT /change-credentials enforces min 4-char password and rejects null/wrong current password', async () => {
      const wrongCur = await fetch(`${baseUrl}/api/superadmin/change-credentials`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ currentPassword: 'wrong_password', newPassword: 'newpass123' })
      });
      assert.strictEqual(wrongCur.status, 400);

      const nullNewPass = await fetch(`${baseUrl}/api/superadmin/change-credentials`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ currentPassword: 'superadmin123', newPassword: null })
      });
      assert.strictEqual(nullNewPass.status, 200);
      const [superRowAfterNull] = await query("SELECT password_hash FROM admins WHERE role = 'superadmin' LIMIT 1");
      assert.strictEqual(await bcrypt.compare('null', superRowAfterNull.password_hash), false, 'newPassword: null must NEVER set password to "null"');
      assert.strictEqual(await bcrypt.compare('superadmin123', superRowAfterNull.password_hash), true, 'Original password must remain unchanged');

      const res = await fetch(`${baseUrl}/api/superadmin/change-credentials`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ currentPassword: 'superadmin123', newPassword: '12' })
      });
      assert.strictEqual(res.status, 400);
      const body = await res.json();
      assert.ok(/at least 4 characters/i.test(body.error || ''));
    });

    await testAsync('7. GET /operations/stats returns accurate database, memory & services telemetry', async () => {
      const res = await fetch(`${baseUrl}/api/superadmin/operations/stats?force=1`, { headers: authHeaders });
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.success, true);
      assert.strictEqual(data.database?.status, 'CONNECTED');
      assert.ok(Array.isArray(data.database?.tables), 'tables ledger must be returned');
      assert.strictEqual(data.database.tables.filter(t => t.status === 'UNAVAILABLE').length, 0, 'No dead table names should report UNAVAILABLE');
      assert.ok(data.system?.memory?.heap_used_mb > 0);
      assert.ok(data.services?.subscription_cron);
    });

    await testAsync('8. Frontend SuperAdmin UI components enforce safety, UTC date, a11y & degraded telemetry invariants', async () => {
      const readSrc = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

      const allUiFiles = [
        'src/components/SuperAdmin/SuperAdminDashboard.jsx',
        'src/components/SuperAdmin/views/TenantDetailsView.jsx',
        'src/components/SuperAdmin/views/OperationsView.jsx',
        'src/components/SuperAdmin/views/CommunicationView.jsx',
        'src/components/SuperAdmin/modals/AddBusinessModal.jsx',
        'src/components/SuperAdmin/components/Header.jsx',
        'src/components/SuperAdmin/components/Sidebar.jsx',
        'src/components/SuperAdmin/components/TenantCard.jsx'
      ];
      for (const rel of allUiFiles) {
        const content = readSrc(rel);
        assert.ok(!content.includes("{ storage: 'session' }"), `${rel} must pass session type as 3rd arg safeStorageGet(k, null, 'session'), not options object`);
      }

      const dash = readSrc('src/components/SuperAdmin/SuperAdminDashboard.jsx');
      assert.ok(dash.includes('safeStorageGet') && dash.includes('safeStorageSet') && dash.includes('safeStorageRemove'));
      assert.ok(dash.includes('isTenantActiveFlag'), 'SuperAdminDashboard must normalize SQLite/boolean active values');
      assert.ok(dash.includes('parseSaDateSafe'), 'SuperAdminDashboard must normalize UTC timestamps safely');
      assert.ok(dash.includes('togglingTenantIdsRef'), 'SuperAdminDashboard must guard double-click toggles');
      assert.ok(dash.includes('BUSINESS_TYPES.map('), 'Edit shop modal must expose all canonical BUSINESS_TYPES');
      assert.ok(dash.includes('Reset to Default Logo'), 'Branding tab must include logo reset button');
      assert.ok(dash.includes("keysMsg.startsWith('⚠️')"), 'Error feedback in settings must visually distinguish errors');

      const t360 = readSrc('src/components/SuperAdmin/views/TenantDetailsView.jsx');
      assert.ok(t360.includes('safeStorageGet'));
      assert.ok(t360.includes('isTenantActiveValue'));
      assert.ok(t360.includes('parseSaDateSafe'));
      assert.ok(t360.includes("['SUCCESS', 'PAID', 'COMPLETED'].includes"));
      assert.ok(t360.includes('e.currentTarget.onerror = null'));
      assert.ok(!t360.includes("Number(tenant.total_seats || 150)"), 'Must not fabricate 150 cinema seats fallback');
      assert.ok(!t360.includes("Number(tenant.total_screens || 1)"), 'Must not fabricate 1 cinema screen fallback');

      const ops = readSrc('src/components/SuperAdmin/views/OperationsView.jsx');
      assert.ok(ops.includes('safeStorageGet'));
      assert.ok(ops.includes('isTelemetryDown'));
      assert.ok(ops.includes('isMountedRef'));
      assert.ok(ops.includes('await navigator.clipboard.writeText(report)'));

      const comm = readSrc('src/components/SuperAdmin/views/CommunicationView.jsx');
      assert.ok(comm.includes('parseSaDateSafe'));
      assert.ok(comm.includes('aria-pressed={isSelected}'));
      assert.ok(comm.includes('setFormError'));

      const addModal = readSrc('src/components/SuperAdmin/modals/AddBusinessModal.jsx');
      assert.ok(addModal.includes('safeStorageGet'));
      assert.ok(addModal.includes('role="dialog"'));
      assert.ok(addModal.includes('aria-modal="true"'));
      assert.ok(addModal.includes('BUSINESS_TYPES.map('));
      assert.ok(addModal.includes("e.key === 'Escape'"));
      assert.ok(addModal.includes('value={formData.owner_phone}'));

      const header = readSrc('src/components/SuperAdmin/components/Header.jsx');
      assert.ok(header.includes('safeStorageGet'));
      assert.ok(header.includes('e.currentTarget.onerror = null'));

      const sidebar = readSrc('src/components/SuperAdmin/components/Sidebar.jsx');
      assert.ok(sidebar.includes('safeStorageGet'));
      assert.ok(sidebar.includes('e.currentTarget.onerror = null'));

      const card = readSrc('src/components/SuperAdmin/components/TenantCard.jsx');
      assert.ok(card.includes('Number(resto.is_vip) === 1'));
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n======================================================================');
  console.log(`📊 SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('======================================================================');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('❌ Fatal test harness failure:', err);
  process.exit(1);
});
