import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const tempDbPath = path.join(os.tmpdir(), `touchqr_billing_audit_${Date.now()}.db`);
process.env.TEST_DATABASE_URL = `sqlite:${tempDbPath}`;
process.env.CASHFREE_CLIENT_SECRET = 'test_cf_webhook_secret_key_999';
process.env.CASHFREE_CLIENT_ID = 'test_cf_client_id_999';
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query, closeDbPool } = await import('../db.js');
const { JWT_SECRET } = await import('../config/jwt.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const { default: paymentRoutes, handleCashfreeWebhook } = await import('../routes/payment.js');
const { checkExpiredSubscriptions } = await import('../subscriptionCron.js');
const {
  resolveCanonicalSubscriptionState,
  isAuthoritativeComplimentaryTenant,
  parseFlexibleDate
} = await import('../services/subscriptionState.js');

function signWebhook(rawBody, timestamp) {
  return crypto
    .createHmac('sha256', process.env.CASHFREE_CLIENT_SECRET)
    .update(String(timestamp) + rawBody)
    .digest('base64');
}

test('Billing, Subscriptions & Payment Checkout Deep Audit Suite', async (t) => {
  await initDb();

  const app = express();
  app.use(express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    }
  }));
  app.use('/api/admin', adminRoutes);
  app.use('/api/payment', paymentRoutes);
  app.post('/api/webhooks/cashfree', handleCashfreeWebhook);
  app.use('/api', apiRoutes);

  let server;
  let baseUrl;

  try {
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const ts = Date.now();
    const futureIso = new Date(ts + 25 * 86400 * 1000).toISOString();
    const pastIso = new Date(ts - 5 * 86400 * 1000).toISOString();

    // Seed Paid Pro tenant
    const proRes = await query(`
      INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, subscription_type, plan_expires_at, qr_secret)
      VALUES ('Billing Pro Cafe', $1, '9876500111', 'pro', 999, 1, 'active', 'PAID', $2, 'sec_pro_1')
      RETURNING id
    `, [`bill-pro-${ts}`, futureIso]);
    const proId = proRes[0]?.id || proRes.lastInsertRowid;

    await query(`
      INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, gateway_customer_id, status, amount, current_period_end, subscription_type)
      VALUES ($1, 2, 'cashfree', $2, $3, 'active', 999, $4, 'PAID')
    `, [proId, `sub_pro_${ts}`, `cust_pre_${proId}`, futureIso]);

    // Seed Suspended VIP tenant + Expired Finite VIP tenant + Pending Registration tenant
    const suspVipRes = await query(`
      INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, subscription_type, qr_secret)
      VALUES ('Suspended VIP Hotel', $1, '9876500222', 'enterprise', 0, 0, 'admin_granted', 'ADMIN_GRANTED', 'sec_vip_susp')
      RETURNING id
    `, [`susp-vip-${ts}`]);
    const suspVipId = suspVipRes[0]?.id || suspVipRes.lastInsertRowid;

    const expVipRes = await query(`
      INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, subscription_type, plan_expires_at, qr_secret)
      VALUES ('Expired Finite VIP', $1, '9876500333', 'pro', 0, 1, 'admin_granted', 'ADMIN_GRANTED', $2, 'sec_vip_exp')
      RETURNING id
    `, [`exp-vip-${ts}`, pastIso]);
    const expVipId = expVipRes[0]?.id || expVipRes.lastInsertRowid;

    await query(`
      INSERT INTO subscriptions (restaurant_id, plan_id, gateway, status, amount, current_period_end, subscription_type)
      VALUES ($1, 2, 'admin_granted', 'active', 0, $2, 'ADMIN_GRANTED')
    `, [expVipId, pastIso]);

    // Active VIP with old cancelled cashfree sub (to verify Cron Step 1 does NOT suspend VIP!)
    const activeVipWithOldSubRes = await query(`
      INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, subscription_type, qr_secret)
      VALUES ('VIP Old Cashfree', $1, '9876500444', 'enterprise', 0, 1, 'admin_granted', 'ADMIN_GRANTED', 'sec_vip_old')
      RETURNING id
    `, [`vip-old-${ts}`]);
    const activeVipId = activeVipWithOldSubRes[0]?.id || activeVipWithOldSubRes.lastInsertRowid;

    await query(`
      INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, status, amount, auto_renew, cancel_requested_at, current_period_end, subscription_type)
      VALUES ($1, 2, 'cashfree', $2, 'active', 999, 0, $3, $3, 'PAID')
    `, [activeVipId, `sub_old_vip_${ts}`, pastIso]);

    const proAdminToken = jwt.sign({ id: 801, restaurant_id: proId, role: 'restaurant_admin', username: 'pro_adm' }, JWT_SECRET);
    const proKdsToken = jwt.sign({ id: 802, restaurant_id: proId, role: 'kds_screen', username: 'kds_screen' }, JWT_SECRET);
    const suspVipToken = jwt.sign({ id: 803, restaurant_id: suspVipId, role: 'restaurant_admin', username: 'svip_adm' }, JWT_SECRET);
    const expVipToken = jwt.sign({ id: 804, restaurant_id: expVipId, role: 'restaurant_admin', username: 'evip_adm' }, JWT_SECRET);
    const activeVipToken = jwt.sign({ id: 805, restaurant_id: activeVipId, role: 'restaurant_admin', username: 'avip_adm' }, JWT_SECRET);

    await t.test('1. kds_screen tokens are blocked (403 ADMIN_ROLE_REQUIRED) across all payment routes', async () => {
      const endpoints = [
        ['POST', '/api/payment/create-subscription', { plan_tier: 'pro' }],
        ['GET', `/api/payment/verify-subscription?subscription_id=sub_pro_${ts}`, null],
        ['GET', '/api/payment/history', null],
        ['POST', '/api/payment/cancel-mandate', {}],
        ['POST', '/api/payment/reactivate', {}],
        ['POST', '/api/payment/change-plan', { plan: 'basic' }]
      ];
      for (const [method, urlPath, body] of endpoints) {
        const res = await fetch(`${baseUrl}${urlPath}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${proKdsToken}`
          },
          ...(body ? { body: JSON.stringify(body) } : {})
        });
        assert.equal(res.status, 403, `Expected 403 on ${method} ${urlPath} for kds_screen`);
        const data = await res.json();
        assert.equal(data.error, 'ADMIN_ROLE_REQUIRED');
      }
    });

    await t.test('2. Suspended VIP & Expired Finite VIP accurately return inactive billing_required & block public APIs', async () => {
      const suspStatusRes = await fetch(`${baseUrl}/api/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${suspVipToken}` }
      });
      const suspData = await suspStatusRes.json();
      assert.equal(suspData.status, 'suspended');
      assert.equal(suspData.active, false);
      assert.equal(suspData.billing_required, true);
      assert.equal(suspData.is_complimentary, false);

      const expStatusRes = await fetch(`${baseUrl}/api/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${expVipToken}` }
      });
      const expData = await expStatusRes.json();
      assert.equal(expData.active, false);
      assert.equal(expData.billing_required, true);
      assert.equal(expData.is_complimentary, false);

      // Customer /api/info and /api/menu-bundle reject expired finite VIP with 403
      const pubInfoRes = await fetch(`${baseUrl}/api/info?slug=exp-vip-${ts}`);
      assert.equal(pubInfoRes.status, 403);
      const pubBundleRes = await fetch(`${baseUrl}/api/menu-bundle?slug=exp-vip-${ts}`);
      assert.equal(pubBundleRes.status, 403);
    });

    await t.test('3. VIP tenants blocked from self-serve /cancel-mandate and /change-plan', async () => {
      const cancelVipRes = await fetch(`${baseUrl}/api/payment/cancel-mandate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeVipToken}` },
        body: JSON.stringify({})
      });
      assert.equal(cancelVipRes.status, 403);
      const cData = await cancelVipRes.json();
      assert.equal(cData.error, 'COMPLIMENTARY_VIP_MANAGED');

      const changeVipRes = await fetch(`${baseUrl}/api/payment/change-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeVipToken}` },
        body: JSON.stringify({ plan: 'basic' })
      });
      assert.equal(changeVipRes.status, 403);
    });

    await t.test('4. Webhook replay window, ₹1 auth charge isolation, PAUSED state & SUBSCRIPTION_RESUMED terminal guard', async () => {
      // Stale timestamp (> 15 min) rejected
      const staleBody = JSON.stringify({ type: 'SUBSCRIPTION_PAUSED', event_id: `evt_stale_${ts}`, data: { subscription_id: `sub_pro_${ts}` } });
      const staleTs = String(Date.now() - 25 * 60 * 1000);
      const staleRes = await fetch(`${baseUrl}/api/webhooks/cashfree`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-timestamp': staleTs, 'x-webhook-signature': signWebhook(staleBody, staleTs) },
        body: staleBody
      });
      assert.equal(staleRes.status, 401);

      // ₹1 AUTH debit records 'authorization' without granting 1-month paid extension
      const authPaySubId = `sub_trial_auth_${ts}`;
      const authTrialEnd = new Date(ts + 10 * 86400 * 1000).toISOString();
      const trialRestoRes = await query(`
        INSERT INTO restaurants (name, slug, phone, plan_tier, plan_price, active, mandate_status, subscription_type, trial_ends_at, plan_expires_at)
        VALUES ('Trial Auth Resto', $1, '9876500555', 'pro', 999, 1, 'pending', 'TRIAL', $2, $2)
        RETURNING id
      `, [`trial-auth-${ts}`, authTrialEnd]);
      const trialRestoId = trialRestoRes[0]?.id || trialRestoRes.lastInsertRowid;
      await query(`
        INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, status, amount, trial_end)
        VALUES ($1, 2, 'cashfree', $2, 'trialing', 999, $3)
      `, [trialRestoId, authPaySubId, authTrialEnd]);

      const authDebitBody = JSON.stringify({
        type: 'SUBSCRIPTION_PAYMENT_SUCCESS',
        event_id: `evt_auth1_${ts}`,
        data: {
          subscription_id: authPaySubId,
          payment_id: `pay_auth1_${ts}`,
          payment_amount: 1,
          payment_type: 'AUTH'
        }
      });
      const nowTs = String(Date.now());
      const authDebitRes = await fetch(`${baseUrl}/api/webhooks/cashfree`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-timestamp': nowTs, 'x-webhook-signature': signWebhook(authDebitBody, nowTs) },
        body: authDebitBody
      });
      assert.equal(authDebitRes.status, 200);

      const authPayRows = await query('SELECT payment_type FROM payments WHERE gateway_payment_id = $1', [`pay_auth1_${ts}`]);
      assert.equal(authPayRows[0]?.payment_type, 'authorization');
      const authSubCheck = await query('SELECT status FROM subscriptions WHERE gateway_subscription_id = $1', [authPaySubId]);
      assert.equal(authSubCheck[0]?.status, 'trialing');

      // SUBSCRIPTION_RESUMED blocked on cancelled subscription
      const cancelledSubId = `sub_term_res_${ts}`;
      await query(`
        INSERT INTO subscriptions (restaurant_id, plan_id, gateway, gateway_subscription_id, status, amount)
        VALUES ($1, 2, 'cashfree', $2, 'cancelled', 999)
      `, [trialRestoId, cancelledSubId]);
      const resumeBody = JSON.stringify({
        type: 'SUBSCRIPTION_RESUMED',
        event_id: `evt_res_${ts}`,
        data: { subscription_id: cancelledSubId }
      });
      const resumeRes = await fetch(`${baseUrl}/api/webhooks/cashfree`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-webhook-timestamp': nowTs, 'x-webhook-signature': signWebhook(resumeBody, nowTs) },
        body: resumeBody
      });
      const resumeJson = await resumeRes.json();
      assert.equal(resumeJson.status, 'IGNORED_OUT_OF_ORDER');

      // PAUSED status resolves to paused / active: false in canonical state machine
      const pausedState = resolveCanonicalSubscriptionState({
        resto: { id: 99, active: 1, mandate_status: 'active', plan_expires_at: futureIso },
        sub: { id: 99, status: 'paused', current_period_end: futureIso }
      });
      assert.equal(pausedState.status, 'paused');
      assert.equal(pausedState.active, false);
    });

    await t.test('5. /cancel-mandate & POST /reactivate toggle auto_renew safely & Cron preserves VIP', async () => {
      // Clear gateway_subscription_id so cancel-mandate executes locally without external Cashfree call
      await query('UPDATE subscriptions SET gateway_subscription_id = NULL WHERE restaurant_id = $1', [proId]);

      const cancelRes = await fetch(`${baseUrl}/api/payment/cancel-mandate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proAdminToken}` },
        body: JSON.stringify({ reason: 'Testing pause' })
      });
      assert.equal(cancelRes.status, 200);
      const cJson = await cancelRes.json();
      assert.equal(cJson.auto_renew, 0);

      const reactivateRes = await fetch(`${baseUrl}/api/payment/reactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proAdminToken}` }
      });
      assert.equal(reactivateRes.status, 200);
      const rJson = await reactivateRes.json();
      assert.equal(rJson.auto_renew, 1);

      // Run cron: activeVipId had an expired cancelled cashfree sub, MUST stay active=true/1
      await checkExpiredSubscriptions();
      const [vipRow] = await query('SELECT active FROM restaurants WHERE id = $1', [activeVipId]);
      assert.equal(vipRow.active === 1 || vipRow.active === true, true, 'VIP must remain active when old Cashfree sub expires');

      // Finite expired VIP row is marked expired by cron, while lifetime/valid remains intact
      const [expVipSub] = await query("SELECT status FROM subscriptions WHERE restaurant_id = $1 AND gateway = 'admin_granted'", [expVipId]);
      assert.equal(expVipSub.status, 'expired');
    });

    await t.test('6. GET /api/plans filters inactive plans & exposes POS/WhatsApp flags + parseFlexibleDate handles Date/SQLite', async () => {
      await query(
        "INSERT INTO saas_plans (key, name, price, industry, is_active) VALUES ($1, 'Retired Plan', 123, 'restaurant', 0)",
        [`retired_${ts}`]
      );
      const plansRes = await fetch(`${baseUrl}/api/plans?industry=restaurant`);
      const plansJson = await plansRes.json();
      assert.ok(!plansJson.some(p => p.key === `retired_${ts}`), 'Inactive plan must be excluded from GET /api/plans');
      assert.ok(plansJson.every(p => typeof p.counter_ordering_enabled === 'boolean' && typeof p.whatsapp_ordering_enabled === 'boolean'));

      const parsedDateObj = parseFlexibleDate(new Date('2026-12-01T10:00:00Z'));
      const parsedSqliteTs = parseFlexibleDate('2026-12-01 10:00:00');
      assert.ok(parsedDateObj instanceof Date && !isNaN(parsedDateObj.getTime()));
      assert.ok(parsedSqliteTs instanceof Date && !isNaN(parsedSqliteTs.getTime()));
      assert.equal(isAuthoritativeComplimentaryTenant({ subscription_type: 'ADMIN_GRANTED', plan_expires_at: new Date(ts - 10000) }), false);
    });

    await t.test('7. Frontend billing & dashboard static safety invariants', () => {
      const dashCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');
      assert.ok(/\bconst\s+isTrial\s*=/.test(dashCode), 'AdminDashboard must define isTrial before announcement filter');
      assert.ok(!dashCode.includes('Please contact SaaS Master Super Admin to upgrade'), 'Dead combo limit alert must be replaced');

      const apiCode = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/api.js'), 'utf8');
      assert.ok(!apiCode.includes('COALESCE(is_active, 1)'), 'GET /api/plans must not mix PG boolean is_active with integer 1');

      const paymentModalCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/PaymentModal.jsx'), 'utf8');
      assert.ok(/\bArrowRight\b/.test(paymentModalCode.split('\n').slice(0, 6).join('\n')), 'PaymentModal must import ArrowRight when rendering <ArrowRight />');

      const billingViewCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/BillingView.jsx'), 'utf8');
      assert.ok(!billingViewCode.includes('+ 18% GST'), 'BillingView must use All-Inclusive pricing matching Option A');
      assert.ok(billingViewCode.includes('All-Inclusive (Tax Invoice Included)'));
      assert.ok(billingViewCode.includes('err.data?.reauthorization_required'), 'BillingView reactivate handler must check err.data?.reauthorization_required');
      assert.ok(billingViewCode.includes('Popup blocked by browser'), 'Popup-blocked print must show warning instead of window.print()');

      const subPageCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/SubscriptionBillingPage.jsx'), 'utf8');
      assert.ok(subPageCode.includes('fetchPublicPlans'), 'SubscriptionBillingPage must fetch live DB plans');
      assert.ok(!subPageCode.includes("data.status === 'trialing'"), 'SubscriptionBillingPage poll must not auto-redirect on pending trialing status');
      assert.ok(subPageCode.includes('await cashfree.subscriptionsCheckout'), 'SubscriptionBillingPage must await Cashfree SDK checkout');

      const regCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/RegisterPage.jsx'), 'utf8');
      assert.ok(regCode.includes('await cashfree.subscriptionsCheckout'), 'RegisterPage must await Cashfree SDK checkout');
    });
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    try { await closeDbPool(); } catch (_) { }
    try { fs.unlinkSync(tempDbPath); } catch (_) { }
  }
});
