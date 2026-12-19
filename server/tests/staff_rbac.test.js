import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'sqlite::memory:';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_staff_rbac_secret_1234567890';

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: paymentRoutes } = await import('../routes/payment.js');

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/payment', paymentRoutes);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl, path, { method = 'GET', token = '', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Staff & Manager RBAC: Creation, Route Permissions, Token Revocation, and Deletion', async (t) => {
  await initDb();
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  const futureTrialEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
  await query(
    `INSERT INTO restaurants (name, slug, phone, plan_tier, active, subscription_type, trial_ends_at)
     VALUES ('RBAC Bistro', 'rbac-bistro', '9829055555', 'enterprise', 1, 'complimentary_vip', $1)`,
    [futureTrialEnd]
  );
  const restoRows = await query("SELECT id FROM restaurants WHERE slug = 'rbac-bistro' LIMIT 1");
  const restoId = restoRows[0].id;
  await query(
    `INSERT INTO subscriptions (restaurant_id, gateway, status, trial_end, current_period_end, subscription_type)
     VALUES ($1, 'cashfree', 'trialing', $2, $2, 'complimentary_vip')`,
    [restoId, futureTrialEnd]
  );
  const ownerHash = await bcrypt.hash('OwnerPass123', 10);
  await query(
    `INSERT INTO admins (restaurant_id, username, password_hash, role, token_version)
     VALUES ($1, 'rbac_owner', $2, 'restaurant_admin', 1)`,
    [restoId, ownerHash]
  );

  const ownerLogin = await reqJson(baseUrl, '/api/admin/login', {
    method: 'POST',
    body: { username: 'rbac_owner', password: 'OwnerPass123', slug: 'rbac-bistro' }
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.data.token;

  // 1. Owner creates cashier and manager
  const createCashier = await reqJson(baseUrl, '/api/admin/staff', {
    method: 'POST',
    token: ownerToken,
    body: { username: 'rbac_cashier', role: 'cashier', password: 'CashierPass1' }
  });
  assert.equal(createCashier.status, 201);

  const createManager = await reqJson(baseUrl, '/api/admin/staff', {
    method: 'POST',
    token: ownerToken,
    body: { username: 'rbac_manager', role: 'manager', password: 'ManagerPass1' }
  });
  assert.equal(createManager.status, 201);

  const cashierId = createCashier.data.staff.id;

  // 2. Cashier login & strict RBAC boundaries
  const cashierLogin = await reqJson(baseUrl, '/api/admin/login', {
    method: 'POST',
    body: { username: 'rbac_cashier', password: 'CashierPass1', slug: 'rbac-bistro' }
  });
  assert.equal(cashierLogin.status, 200);
  assert.equal(cashierLogin.data.role, 'cashier');
  const cashierToken = cashierLogin.data.token;

  const cashierDishesGet = await reqJson(baseUrl, '/api/admin/dishes', { token: cashierToken });
  assert.equal(cashierDishesGet.status, 200);

  const cashierStaffBlocked = await reqJson(baseUrl, '/api/admin/staff', { token: cashierToken });
  assert.equal(cashierStaffBlocked.status, 403);
  assert.equal(cashierStaffBlocked.data.error, 'OWNER_ROLE_REQUIRED');

  const cashierBillingBlocked = await reqJson(baseUrl, '/api/payment/history', { token: cashierToken });
  assert.equal(cashierBillingBlocked.status, 403);
  assert.equal(cashierBillingBlocked.data.error, 'OWNER_ROLE_REQUIRED');

  const cashierAnalyticsBlocked = await reqJson(baseUrl, '/api/admin/analytics', { token: cashierToken });
  assert.equal(cashierAnalyticsBlocked.status, 403);
  assert.equal(cashierAnalyticsBlocked.data.error, 'MANAGER_ROLE_REQUIRED');

  const cashierDishCreateBlocked = await reqJson(baseUrl, '/api/admin/dishes', {
    method: 'POST',
    token: cashierToken,
    body: { name: 'Unauthorized Dish', price: 100 }
  });
  assert.equal(cashierDishCreateBlocked.status, 403);
  assert.equal(cashierDishCreateBlocked.data.error, 'MANAGER_ROLE_REQUIRED');

  // 3. Manager login & RBAC boundaries
  const managerLogin = await reqJson(baseUrl, '/api/admin/login', {
    method: 'POST',
    body: { username: 'rbac_manager', password: 'ManagerPass1', slug: 'rbac-bistro' }
  });
  assert.equal(managerLogin.status, 200);
  assert.equal(managerLogin.data.role, 'manager');
  const managerToken = managerLogin.data.token;

  const managerAnalyticsOk = await reqJson(baseUrl, '/api/admin/analytics', { token: managerToken });
  assert.equal(managerAnalyticsOk.status, 200);

  const managerSettingsBlocked = await reqJson(baseUrl, '/api/admin/phonepe-settings', { token: managerToken });
  assert.equal(managerSettingsBlocked.status, 403);
  assert.equal(managerSettingsBlocked.data.error, 'OWNER_ROLE_REQUIRED');

  const managerBillingBlocked = await reqJson(baseUrl, '/api/payment/history', { token: managerToken });
  assert.equal(managerBillingBlocked.status, 403);
  assert.equal(managerBillingBlocked.data.error, 'OWNER_ROLE_REQUIRED');

  // 4. Role update revokes old staff token and deletion removes account
  const promoteRes = await reqJson(baseUrl, `/api/admin/staff/${cashierId}`, {
    method: 'PUT',
    token: ownerToken,
    body: { role: 'manager' }
  });
  assert.equal(promoteRes.status, 200);

  const oldCashierTokenAfterPromote = await reqJson(baseUrl, '/api/admin/dishes', { token: cashierToken });
  assert.equal(oldCashierTokenAfterPromote.status, 401);

  // Re-login after promotion -> succeeds with manager role, then DELETE must immediately revoke JWT
  const promotedLogin = await reqJson(baseUrl, '/api/admin/login', {
    method: 'POST',
    body: { username: 'rbac_cashier', password: 'CashierPass1', slug: 'rbac-bistro' }
  });
  assert.equal(promotedLogin.status, 200);
  const promotedToken = promotedLogin.data.token;

  const deleteRes = await reqJson(baseUrl, `/api/admin/staff/${cashierId}`, {
    method: 'DELETE',
    token: ownerToken
  });
  assert.equal(deleteRes.status, 200);

  const deletedTokenCheck = await reqJson(baseUrl, '/api/admin/dishes', { token: promotedToken });
  assert.equal(deletedTokenCheck.status, 401);

  // 5. Plan-level Super Admin controls: max_staff_accounts & staff_roles_enabled
  await query("UPDATE restaurants SET subscription_type = 'paid', plan_tier = 'pro' WHERE id = $1", [restoId]);
  await query("UPDATE saas_plans SET staff_roles_enabled = 1, max_staff_accounts = 1 WHERE LOWER(key) = 'pro'");
  const { clearSubStatusCache } = await import('../middleware/auth.js');
  clearSubStatusCache(restoId);

  const staffLimitCheck = await reqJson(baseUrl, '/api/admin/staff', { token: ownerToken });
  assert.equal(staffLimitCheck.status, 200);
  assert.equal(staffLimitCheck.data.max_staff_accounts, 1);

  // rbac_manager is still 1 active staff -> creating another must fail with STAFF_LIMIT_REACHED
  const overLimit = await reqJson(baseUrl, '/api/admin/staff', {
    method: 'POST',
    token: ownerToken,
    body: { username: 'rbac_extra', role: 'cashier', password: 'ExtraPass1' }
  });
  assert.equal(overLimit.status, 400);
  assert.equal(overLimit.data.error, 'STAFF_LIMIT_REACHED');

  // Disabling staff_roles_enabled on plan locks staff creation with 403
  await query("UPDATE saas_plans SET staff_roles_enabled = 0 WHERE LOWER(key) = 'pro'");
  const lockedPlanRes = await reqJson(baseUrl, '/api/admin/staff', {
    method: 'POST',
    token: ownerToken,
    body: { username: 'rbac_blocked', role: 'cashier', password: 'ExtraPass1' }
  });
  assert.equal(lockedPlanRes.status, 403);
  assert.equal(lockedPlanRes.data.error, 'STAFF_ROLES_PLAN_LOCKED');

  // Existing staff member also cannot log in while plan has staff_roles_enabled = 0
  const lockedStaffLogin = await reqJson(baseUrl, '/api/admin/login', {
    method: 'POST',
    body: { username: 'rbac_manager', password: 'ManagerPass1', slug: 'rbac-bistro' }
  });
  assert.equal(lockedStaffLogin.status, 403);
  assert.equal(lockedStaffLogin.data.error, 'STAFF_ROLES_PLAN_LOCKED');
});
