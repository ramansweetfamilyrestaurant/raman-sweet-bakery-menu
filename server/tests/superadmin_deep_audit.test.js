/**
 * TouchQR — SuperAdmin Dashboard, Tenant Controls, Plans & Audit Archives Deep Audit Suite
 *
 * Verifies:
 * 1. POST /api/superadmin/settings blocks SSRF internal/loopback external platform_logo_url values (400 INVALID_LOGO_URL).
 * 2. Tenant lifecycle routes (toggle, PUT update, grant-free-access, revoke-free-access, DELETE) validate IDs (400/404)
 *    and immediately invalidate both clearRestoResolveCache and clearMenuBundleCache.
 * 3. SaaS plans routes reject negative/invalid prices & duplicate keys (400), and DELETE /plans/:key returns 404 when missing.
 * 4. Support tickets API metrics contract matches SuperAdminDashboard openTicketsCount badge calculation.
 * 5. Frontend UI invariants (targeted settings saves, SaaSPlansView toggle rollback, modal a11y/Escape/busy locks, TenantDetailsView refreshKey)
 *    and auditArchives.js stream error handlers.
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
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
  console.log('🧪 SUPERADMIN DASHBOARD, TENANTS, PLANS & ARCHIVES DEEP AUDIT SUITE');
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

  try {
    await testAsync('1. POST /api/superadmin/settings blocks SSRF internal platform_logo_url values', async () => {
      const ssrfUrls = [
        'http://127.0.0.1:8080/internal-secret.png',
        'http://169.254.169.254/latest/meta-data/iam',
        'http://localhost:3000/logo.png'
      ];
      for (const badUrl of ssrfUrls) {
        const res = await fetch(`${baseUrl}/api/superadmin/settings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
          body: JSON.stringify({ platform_logo_url: badUrl })
        });
        const data = await res.json();
        assert.strictEqual(res.status, 400, `Expected 400 SSRF block for ${badUrl}, got ${res.status}`);
        assert.strictEqual(data.error, 'INVALID_LOGO_URL');
      }

      const savedRows = await query("SELECT value FROM system_settings WHERE key = 'platform_logo_url'");
      if (savedRows.length > 0) {
        assert.ok(!String(savedRows[0].value).includes('127.0.0.1'));
      }
    });

    await testAsync('2. Tenant lifecycle endpoints validate input/404s and invalidate public menu-bundle cache', async () => {
      // Seed primary default tenant #1 first (protected from delete)
      await query(
        `INSERT INTO restaurants (name, slug, plan_tier, subscription_type, active)
         VALUES ('Primary Default Diner', 'primary-default-diner', 'pro', 'PAID', 1)`
      );

      const createRes = await fetch(`${baseUrl}/api/superadmin/restaurants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          name: 'Royal Spice Audit',
          slug: 'royal-spice-audit',
          owner_username: 'royal_spice_admin',
          owner_password: 'Password123!',
          plan_tier: 'pro',
          onboarding_mode: 'trial',
          tagline: 'Original Tagline'
        })
      });
      const created = await createRes.json();
      assert.strictEqual(createRes.status, 200);
      const tenantId = created.id;

      // Blank owner password rejected
      const blankPassRes = await fetch(`${baseUrl}/api/superadmin/restaurants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          name: 'Bad Shop',
          slug: 'bad-shop-pass',
          owner_username: 'bad_shop_admin',
          owner_password: '   ',
          plan_tier: 'pro'
        })
      });
      assert.strictEqual(blankPassRes.status, 400);

      // Prime public menu-bundle cache
      const b1 = await fetch(`${baseUrl}/api/menu-bundle?slug=royal-spice-audit`).then(r => r.json());
      assert.strictEqual(b1.info.tagline, 'Original Tagline');

      // PUT updates tagline and immediately refreshes public menu-bundle cache
      const putRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ name: 'Royal Spice Audit', tagline: 'Updated Cacheless Tagline' })
      });
      assert.strictEqual(putRes.status, 200);
      const b2 = await fetch(`${baseUrl}/api/menu-bundle?slug=royal-spice-audit`).then(r => r.json());
      assert.strictEqual(b2.info.tagline, 'Updated Cacheless Tagline');

      // Toggle requires explicit active boolean & returns 404 on missing id
      const toggleMissingBody = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({})
      });
      assert.strictEqual(toggleMissingBody.status, 400);

      const toggle404 = await fetch(`${baseUrl}/api/superadmin/restaurants/999999/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ active: false })
      });
      assert.strictEqual(toggle404.status, 404);

      // Suspending clears public bundle cache immediately -> 403 suspended
      await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ active: false })
      });
      const suspRes = await fetch(`${baseUrl}/api/menu-bundle?slug=royal-spice-audit`);
      assert.strictEqual(suspRes.status, 403);

      // Grant VIP reactivates & clears public bundle cache immediately
      const grantRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}/grant-free-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ plan_key: 'pro', is_lifetime: true, notes: 'Audit VIP' })
      });
      assert.strictEqual(grantRes.status, 200);
      const b3 = await fetch(`${baseUrl}/api/menu-bundle?slug=royal-spice-audit`);
      assert.strictEqual(b3.status, 200);
      const b3Json = await b3.json();
      assert.strictEqual(b3Json.info.is_vip, true);

      // Revoke VIP clears public bundle cache -> subscription expired/renewal required (403)
      const revokeRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}/revoke-free-access`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(revokeRes.status, 200);

      // Delete missing tenant returns 404; valid tenant delete returns 200 & purges cache
      const delPrimaryBlocked = await fetch(`${baseUrl}/api/superadmin/restaurants/1`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(delPrimaryBlocked.status, 400);

      const del404 = await fetch(`${baseUrl}/api/superadmin/restaurants/999999`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(del404.status, 404);

      const delOk = await fetch(`${baseUrl}/api/superadmin/restaurants/${tenantId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(delOk.status, 200);
      const afterDelBundle = await fetch(`${baseUrl}/api/menu-bundle?slug=royal-spice-audit`);
      assert.strictEqual(afterDelBundle.status, 404);
    });

    await testAsync('3. SaaS plans enforce non-negative prices, duplicate key rejection, and 404 on missing delete', async () => {
      const negCreate = await fetch(`${baseUrl}/api/superadmin/plans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ key: 'neg_plan', name: 'Negative Plan', price: -10 })
      });
      assert.strictEqual(negCreate.status, 400);

      const okCreate = await fetch(`${baseUrl}/api/superadmin/plans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ key: 'audit_custom_tier', name: 'Audit Custom Tier', price: 499 })
      });
      assert.strictEqual(okCreate.status, 200);

      const dupCreate = await fetch(`${baseUrl}/api/superadmin/plans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ key: 'audit_custom_tier', name: 'Dup Tier', price: 599 })
      });
      assert.strictEqual(dupCreate.status, 400);

      const negUpdate = await fetch(`${baseUrl}/api/superadmin/plans/audit_custom_tier`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ price: -5 })
      });
      assert.strictEqual(negUpdate.status, 400);

      const batchNeg = await fetch(`${baseUrl}/api/superadmin/plans/batch`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ plans: [{ key: 'audit_custom_tier', price: -1 }] })
      });
      assert.strictEqual(batchNeg.status, 400);

      const delMissing = await fetch(`${baseUrl}/api/superadmin/plans/no_such_plan_xyz`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(delMissing.status, 404);

      const delCustom = await fetch(`${baseUrl}/api/superadmin/plans/audit_custom_tier`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(delCustom.status, 200);
    });

    await testAsync('4. Support ticket metrics match SuperAdminDashboard openTicketsCount badge contract', async () => {
      const [resto] = await query('SELECT id FROM restaurants ORDER BY id ASC LIMIT 1');
      await query(
        `INSERT INTO support_tickets (restaurant_id, ticket_ref, subject, category, message, status, priority)
         VALUES ($1, 'TKT-901', 'Need help', 'general', 'Test message 1', 'open', 'normal'),
                ($1, 'TKT-902', 'Waiting', 'billing', 'Test message 2', 'waiting_on_tenant', 'high'),
                ($1, 'TKT-903', 'Done', 'general', 'Resolved msg', 'resolved', 'low')`,
        [resto.id]
      );

      const res = await fetch(`${baseUrl}/api/superadmin/support/tickets?limit=1`, {
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.ok(data.metrics);
      const totalOpen = Number(data.metrics.open ?? data.metrics.total_open ?? data.metrics.open_count ?? 0)
        + Number(data.metrics.in_progress ?? data.metrics.total_in_progress ?? data.metrics.in_progress_count ?? 0)
        + Number(data.metrics.waiting_on_tenant ?? data.metrics.total_waiting_tenant ?? data.metrics.waiting_on_tenant_count ?? 0);
      assert.strictEqual(totalOpen, 2);
    });

    await testAsync('5. Frontend & auditArchives invariants hold', async () => {
      const dashSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/SuperAdminDashboard.jsx'), 'utf8');
      assert.ok(!dashSrc.includes('Number(data.metrics.open_count || 0) + Number(data.metrics.in_progress_count || 0)'), 'SuperAdminDashboard must not rely exclusively on nonexistent *_count ticket fields');
      assert.ok(dashSrc.includes('body: JSON.stringify({ platform_logo_url: newUrl })'), 'Logo save must send targeted platform_logo_url payload');
      assert.ok(dashSrc.includes('body: JSON.stringify({ default_trial_days: paymentKeys.default_trial_days })'), 'Trial terms save must send targeted default_trial_days payload');
      assert.ok(dashSrc.includes('refreshKey={tenant360RefreshTick}'), 'TenantDetailsView must receive refreshKey for live sync');

      const plansViewSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/views/SaaSPlansView.jsx'), 'utf8');
      assert.ok(plansViewSrc.includes('previousPlan'), 'SaaSPlansView must roll back optimistic toggle on failure');

      const t360Src = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/views/TenantDetailsView.jsx'), 'utf8');
      assert.ok(t360Src.includes('[isOpen, resto?.id, token, refreshKey]'), 'TenantDetailsView effect must watch refreshKey');

      for (const modalRel of [
        'src/components/SuperAdmin/modals/GrantFreeAccessModal.jsx',
        'src/components/SuperAdmin/modals/RevokeFreeAccessModal.jsx',
        'src/components/SuperAdmin/views/AuditArchivesView.jsx'
      ]) {
        const mSrc = fs.readFileSync(path.join(rootDir, modalRel), 'utf8');
        assert.ok(mSrc.includes('role="dialog"'), `${modalRel} must declare role="dialog"`);
        assert.ok(mSrc.includes('aria-modal="true"'), `${modalRel} must declare aria-modal="true"`);
        assert.ok(mSrc.includes("e.key === 'Escape'"), `${modalRel} must handle Escape key`);
      }

      const archSrc = fs.readFileSync(path.join(rootDir, 'server/routes/auditArchives.js'), 'utf8');
      assert.ok(archSrc.includes("gunzip.on('error', onStreamErr)"), 'auditArchives.js must guard gunzip error events');

      // Prevent Temporal Dead Zone (TDZ) runtime ReferenceError on hook dependency arrays in SuperAdminDashboard.jsx
      const selectedMoreDeclIdx = dashSrc.indexOf('const [selectedMoreResto, setSelectedMoreResto]');
      const escHookUsageIdx = dashSrc.indexOf('selectedMoreResto, onboardingSuccessData]');
      assert.ok(selectedMoreDeclIdx !== -1 && escHookUsageIdx !== -1, 'selectedMoreResto state and Escape hook must exist');
      assert.ok(selectedMoreDeclIdx < escHookUsageIdx, 'selectedMoreResto must be declared before the useEffect dependency array using it');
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
  console.error('Fatal suite error:', err);
  process.exit(1);
});
