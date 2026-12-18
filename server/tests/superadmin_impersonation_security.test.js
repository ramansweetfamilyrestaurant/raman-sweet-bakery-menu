import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchqr-impersonation-sec-'));
process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = path.join(tmpDir, 'impersonation_sec_test.db');
process.env.JWT_SECRET = 'test_jwt_secret_impersonation_security_123456';

const { initDb, query } = await import('../db.js');
const { default: superadminRouter } = await import('../routes/superadmin.js');
const { default: adminRouter } = await import('../routes/admin.js');
const { default: paymentRouter } = await import('../routes/payment.js');
const { JWT_SECRET } = await import('../config/jwt.js');

await initDb();

const app = express();
app.use(express.json());
app.use('/api/superadmin', superadminRouter);
app.use('/api/admin', adminRouter);
app.use('/api/payment', paymentRouter);

const server = await new Promise((resolve) => {
  const srv = app.listen(0, () => resolve(srv));
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;

let restoId;
let superToken;

test.before(async () => {
  await query(
    `INSERT INTO restaurants (name, slug, active, plan_tier, plan_price)
     VALUES ($1, $2, $3, $4, $5)`,
    ['Impersonation Cafe', 'impersonation-cafe', 1, 'pro', 999]
  );
  const rRows = await query('SELECT id FROM restaurants WHERE slug = $1', ['impersonation-cafe']);
  restoId = rRows[0].id;

  await query(
    `INSERT INTO admins (restaurant_id, username, password_hash)
     VALUES ($1, $2, $3)`,
    [restoId, 'imp_owner', '$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhash']
  );

  superToken = jwt.sign(
    { id: 1, username: 'superadmin', role: 'superadmin' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
});

test('1. Rejects impersonation when reason is missing or shorter than 5 chars', async () => {
  const resMissing = await fetch(`${baseUrl}/api/superadmin/restaurants/${restoId}/impersonate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });
  assert.equal(resMissing.status, 400);
  const dataMissing = await resMissing.json();
  assert.equal(dataMissing.error, 'IMPERSONATION_REASON_REQUIRED');

  const resShort = await fetch(`${baseUrl}/api/superadmin/restaurants/${restoId}/impersonate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'fix' })
  });
  assert.equal(resShort.status, 400);
});

test('2. Issues restricted 2h token with reason, blocks sensitive mutations, and revokes on exit', async () => {
  const res = await fetch(`${baseUrl}/api/superadmin/restaurants/${restoId}/impersonate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Ticket #402: Investigating printer routing setup' })
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.is_impersonated, true);
  assert.equal(data.impersonation_scope, 'support_restricted');
  assert.equal(data.expires_in_seconds, 7200);
  assert.ok(data.impersonation_jti);

  const decoded = jwt.verify(data.token, JWT_SECRET);
  assert.equal(decoded.is_impersonated, true);
  assert.equal(decoded.impersonation_scope, 'support_restricted');
  assert.equal(decoded.impersonation_reason, 'Ticket #402: Investigating printer routing setup');
  assert.ok(decoded.exp - decoded.iat <= 7200);

  // Audit log recorded IMPERSONATION_STARTED with reason
  const auditStarted = await query(
    `SELECT action, details FROM audit_logs WHERE restaurant_id = $1 AND action = 'IMPERSONATION_STARTED' ORDER BY id DESC LIMIT 1`,
    [restoId]
  );
  assert.equal(auditStarted.length, 1);
  assert.match(auditStarted[0].details, /Ticket #402/);

  // Sensitive credential mutation blocked
  const credRes = await fetch(`${baseUrl}/api/admin/change-credentials`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'x', newUsername: 'hacked' })
  });
  assert.equal(credRes.status, 403);
  const credData = await credRes.json();
  assert.equal(credData.error, 'IMPERSONATION_RESTRICTED');

  // Sensitive billing mandate mutations blocked
  for (const ep of ['/cancel-mandate', '/reactivate', '/change-plan']) {
    const payRes = await fetch(`${baseUrl}/api/payment${ep}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_plan_key: 'basic' })
    });
    assert.equal(payRes.status, 403, `Expected 403 for ${ep}`);
    const payData = await payRes.json();
    assert.equal(payData.error, 'IMPERSONATION_RESTRICTED');
  }

  // Exit impersonation revokes token immediately
  const exitRes = await fetch(`${baseUrl}/api/superadmin/restaurants/${restoId}/exit-impersonation`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ impersonation_jti: data.impersonation_jti })
  });
  assert.equal(exitRes.status, 200);

  // Subsequent request with revoked token fails with 401 IMPERSONATION_REVOKED
  const afterExitRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${data.token}` }
  });
  assert.equal(afterExitRes.status, 401);
  const afterExitData = await afterExitRes.json();
  assert.equal(afterExitData.error, 'IMPERSONATION_REVOKED');

  const auditEnded = await query(
    `SELECT action, details FROM audit_logs WHERE restaurant_id = $1 AND action = 'IMPERSONATION_ENDED' ORDER BY id DESC LIMIT 1`,
    [restoId]
  );
  assert.equal(auditEnded.length, 1);
  assert.match(auditEnded[0].details, new RegExp(data.impersonation_jti));
});
