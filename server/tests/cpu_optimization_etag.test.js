import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'sqlite::memory:';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_cpu_etag_secret_1234567890';

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');

function startTestServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('CPU Optimizations: GET /api/admin/orders ETag & 304 Not Modified', async () => {
  await initDb();
  const { server, baseUrl } = await startTestServer();
  try {
    const futureTrialEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    await query(
      `INSERT INTO restaurants (name, slug, phone, plan_tier, active, subscription_type, trial_ends_at)
       VALUES ('ETag Bistro', 'etag-bistro', '9829044444', 'enterprise', 1, 'complimentary_vip', $1)`,
      [futureTrialEnd]
    );
    const restoRows = await query("SELECT id FROM restaurants WHERE slug = 'etag-bistro' LIMIT 1");
    const restoId = restoRows[0].id;
    const hash = await bcrypt.hash('OwnerPass123', 10);
    await query(
      `INSERT INTO admins (restaurant_id, username, password_hash, role, token_version)
       VALUES ($1, 'etag_owner', $2, 'restaurant_admin', 1)`,
      [restoId, hash]
    );

    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'etag_owner', password: 'OwnerPass123', slug: 'etag-bistro' })
    });
    const loginData = await loginRes.json();
    const token = loginData.token;

    // 1. Initial fetch -> 200 + ETag
    const firstRes = await fetch(`${baseUrl}/api/admin/orders?scope=live`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(firstRes.status, 200);
    const etag1 = firstRes.headers.get('etag');
    assert.ok(etag1 && etag1.startsWith('"orders-'));

    // 2. Repeat fetch with If-None-Match -> 304 Not Modified
    const secondRes = await fetch(`${baseUrl}/api/admin/orders?scope=live`, {
      headers: { Authorization: `Bearer ${token}`, 'If-None-Match': etag1 }
    });
    assert.equal(secondRes.status, 304);

    // 3. Insert a new order -> same ETag must return 200 with updated ETag
    await query(
      `INSERT INTO orders (restaurant_id, table_number, items, total_amount, status)
       VALUES ($1, '1', '[{"name":"Chai","qty":1,"price":20}]', 20, 'pending')`,
      [restoId]
    );
    const thirdRes = await fetch(`${baseUrl}/api/admin/orders?scope=live`, {
      headers: { Authorization: `Bearer ${token}`, 'If-None-Match': etag1 }
    });
    assert.equal(thirdRes.status, 200);
    const etag2 = thirdRes.headers.get('etag');
    assert.ok(etag2 && etag2 !== etag1);
    const orders = await thirdRes.json();
    assert.equal(orders.length, 1);
  } finally {
    server.close();
  }
});
