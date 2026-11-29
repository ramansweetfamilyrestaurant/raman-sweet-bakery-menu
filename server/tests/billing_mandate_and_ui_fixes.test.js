import assert from 'assert';
import fs from 'fs';
import express from 'express';
import jwt from 'jsonwebtoken';
import { checkTestDatabaseRequirement } from './testDbGuard.js';
import { query, initDb } from '../db.js';
import { checkSubscriptionStatus, clearSubStatusCache } from '../middleware/auth.js';
import adminRoutes from '../routes/admin.js';
import paymentRoutes from '../routes/payment.js';
import { JWT_SECRET } from '../config/jwt.js';

checkTestDatabaseRequirement('Billing Mandate Priority, Cache Invalidation & UI Contracts');

console.log('🧪 Running Billing Mandate & UI Fixes Regression Tests...');

async function runTests() {
  await initDb();

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/payment', paymentRoutes);

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  let passed = 0;
  let failed = 0;

  const test = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  };

  try {
    const suffix = Date.now();
    const futurePeriodEnd = new Date(Date.now() + 20 * 86400 * 1000).toISOString();
    const rInsert = await query(`
      INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, mandate_id, plan_expires_at, auto_debit_enabled)
      VALUES ('Active Diner ${suffix}', 'active-diner-${suffix}', '9876500111', 'pro', 999, true, 'active', 'cf_sub_active_${suffix}', $1, 1)
      RETURNING id
    `, [futurePeriodEnd]).catch(async () => {
      await query(
        `INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, mandate_id, plan_expires_at, auto_debit_enabled)
         VALUES ('Active Diner ${suffix}', 'active-diner-${suffix}', '9876500111', 'pro', 999, true, 'active', 'cf_sub_active_${suffix}', ?, 1)`,
        [futurePeriodEnd]
      );
      return await query(`SELECT id FROM restaurants WHERE slug = 'active-diner-${suffix}'`);
    });
    const restoId = rInsert[0].id;

    await query(`
      INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, status, amount, currency, current_period_end, auto_renew)
      VALUES ($1, 2, 'cashfree', $2, 'active', 999, 'INR', $3, 1)
    `, [restoId, `cf_sub_active_${suffix}`, futurePeriodEnd]);

    // Simulate an abandoned higher-id 'pending' checkout row for the same restaurant
    await query(`
      INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, status, amount, currency, auto_renew)
      VALUES ($1, 3, 'cashfree', $2, 'pending', 1999, 'INR', 1)
    `, [restoId, `cf_sub_abandoned_${suffix}`]);

    const adminToken = jwt.sign(
      { id: 101, username: `admin_${suffix}`, role: 'restaurant_admin', restaurant_id: restoId, slug: `active-diner-${suffix}` },
      JWT_SECRET,
      { expiresIn: '1d' }
    );

    await test('1. Abandoned pending checkout row does not shadow active subscription in checkSubscriptionStatus or /history', async () => {
      clearSubStatusCache(restoId);
      const state = await checkSubscriptionStatus(restoId);
      assert.strictEqual(state.active, true, 'Tenant must remain active');
      assert.strictEqual(state.status, 'active', 'Status must resolve from active row, not pending');
      assert.strictEqual(state.sub?.gateway_subscription_id, `cf_sub_active_${suffix}`);

      const histRes = await fetch(`${baseUrl}/payment/history`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(histRes.status, 200);
      const histData = await histRes.json();
      assert.strictEqual(histData.subscription?.status, 'active');
      assert.strictEqual(histData.subscription?.gateway_subscription_id, `cf_sub_active_${suffix}`);
    });

    await test('2. /change-plan targets active row and immediately invalidates 15s subscription-status cache', async () => {
      // Prime 15s cache first
      const beforeRes = await fetch(`${baseUrl}/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(beforeRes.status, 200);
      const beforeData = await beforeRes.json();
      assert.strictEqual(beforeData.scheduled_plan_key, null);

      const changeRes = await fetch(`${baseUrl}/payment/change-plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ plan: 'basic' })
      });
      assert.strictEqual(changeRes.status, 200);
      const changeData = await changeRes.json();
      assert.strictEqual(changeData.success, true);
      assert.strictEqual(changeData.to_plan, 'basic');

      // Immediately read /admin/subscription-status without waiting 15s
      const afterRes = await fetch(`${baseUrl}/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(afterRes.status, 200);
      const afterData = await afterRes.json();
      assert.strictEqual(afterData.scheduled_plan_key, 'basic', 'Cache must reflect scheduled_plan_key immediately');
    });

    await test('3. /cancel-mandate targets active row, stops auto-renew, and immediately invalidates cache', async () => {
      const cancelRes = await fetch(`${baseUrl}/payment/cancel-mandate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ reason: 'Audit test cancel' })
      });
      assert.strictEqual(cancelRes.status, 200);
      const cancelData = await cancelRes.json();
      assert.strictEqual(cancelData.success, true);

      const statusRes = await fetch(`${baseUrl}/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.strictEqual(statusRes.status, 200);
      const statusData = await statusRes.json();
      assert.strictEqual(statusData.auto_renew, 0, 'Cache must immediately show auto_renew = 0');
      assert(statusData.cancel_requested_at, 'Cache must immediately include cancel_requested_at');
      assert.strictEqual(statusData.mandate_status, 'cancelled');
    });

    await test('4. Frontend billing contracts preserve dynamic industry pricing, checkout await+verify, XSS escaping & guards', async () => {
      const paymentModalSrc = fs.readFileSync('src/components/PaymentModal.jsx', 'utf8');
      assert(paymentModalSrc.includes('token: propToken'), 'PaymentModal must accept token prop');
      assert(paymentModalSrc.includes('verifyCashfreeSubscription'), 'PaymentModal must verify Cashfree checkout result');
      assert(paymentModalSrc.includes('await cashfree.subscriptionsCheckout'), 'PaymentModal must await Cashfree SDK checkout promise');

      const dashboardSrc = fs.readFileSync('src/components/Admin/AdminDashboard.jsx', 'utf8');
      assert(dashboardSrc.includes('getPlansForIndustry('), 'AdminDashboard lock modal must resolve industry plans dynamically');
      assert(dashboardSrc.includes('refreshKey={billingRefreshSeq}'), 'AdminDashboard must refresh BillingView after PaymentModal success');

      const billingViewSrc = fs.readFileSync('src/components/Admin/views/BillingView.jsx', 'utf8');
      assert(billingViewSrc.includes('scheduledPlanKey'), 'BillingView must display and guard scheduledPlanKey');
      assert(billingViewSrc.includes('escapeHtml'), 'BillingView print invoice must escape restaurant metadata');
      assert(billingViewSrc.includes('Math.max(0, planFeaturesList.filter'), 'BillingView must prevent negative feature count');
      assert(billingViewSrc.includes('Managed by Super Admin'), 'BillingView must guard complimentary VIP plan changes');
    });
  } finally {
    server.close();
  }

  console.log(`\n📊 BILLING MANDATE & UI FIXES RESULTS: ${passed} PASSED | ${failed} FAILED`);
  if (failed > 0) process.exit(1);
}

runTests().then(() => process.exit(0)).catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
