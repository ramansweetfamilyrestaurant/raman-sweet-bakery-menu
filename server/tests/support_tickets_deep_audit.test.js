/**
 * TouchQR — Support Tickets & Help Center Deep Audit Suite
 *
 * Verifies:
 * 1. NaN pagination regression (`?page=abc&limit=xyz`) safely defaults to page 1 on both Tenant and SuperAdmin routes (no 500 SQL crash).
 * 2. Strict positive integer route/query IDs reject `'12abc'` (`400 INVALID_ID`), and `PATCH` operator assignment rejects `'abc'` (`400 INVALID_OPERATOR`).
 * 3. End-to-end Tenant <-> SuperAdmin ticket lifecycle: alias category normalization, tenant isolation (`404`),
 *    status transitions (`waiting_on_tenant` -> `in_progress` -> `closed` -> reopen), and `TICKET_CLOSED` reply guards (`400`).
 * 4. Public `/api/contact` validation and submission handling.
 * 5. Frontend UI invariants (`SupportView.jsx`, `SupportTicketsView.jsx`, `Drawer.jsx`, `ContactSupport.jsx`):
 *    `noopener,noreferrer` on `window.open`, error banner + Retry state, modal/drawer a11y + `Escape` + busy lock, and concurrent reply/status guards.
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
import adminRoutes from '../routes/admin.js';
import superAdminRoutes from '../routes/superadmin.js';
import apiRoutes from '../routes/api.js';
import { normalizeCategory } from '../services/supportTicketService.js';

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
  console.log('🎫 SUPPORT TICKETS & HELP CENTER DEEP AUDIT TEST SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  // Seed two isolated restaurants + admins + superadmin token
  await query(
    `INSERT INTO restaurants (name, slug, active, business_type)
     VALUES ('Alpha Bistro', 'alpha-bistro', true, 'restaurant')`
  );
  const [restoA] = await query("SELECT id FROM restaurants WHERE slug = 'alpha-bistro'");

  await query(
    `INSERT INTO restaurants (name, slug, active, business_type)
     VALUES ('Beta Cafe', 'beta-cafe', true, 'cafe')`
  );
  const [restoB] = await query("SELECT id FROM restaurants WHERE slug = 'beta-cafe'");

  await query(
    `INSERT INTO admins (username, password_hash, role, restaurant_id)
     VALUES ('alpha_admin', 'hash_a', 'restaurant_admin', $1)`,
    [restoA.id]
  );
  const [adminA] = await query("SELECT id, username, role, restaurant_id FROM admins WHERE username = 'alpha_admin'");

  await query(
    `INSERT INTO admins (username, password_hash, role, restaurant_id)
     VALUES ('beta_admin', 'hash_b', 'restaurant_admin', $1)`,
    [restoB.id]
  );
  const [adminB] = await query("SELECT id, username, role, restaurant_id FROM admins WHERE username = 'beta_admin'");

  const [superAdmin] = await query("SELECT id, username, role FROM admins WHERE role = 'superadmin' LIMIT 1");
  assert.ok(superAdmin, 'Master superadmin must be seeded');

  const tokenA = jwt.sign(
    { id: adminA.id, username: adminA.username, role: adminA.role, restaurant_id: adminA.restaurant_id },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
  const tokenB = jwt.sign(
    { id: adminB.id, username: adminB.username, role: adminB.role, restaurant_id: adminB.restaurant_id },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
  const superToken = jwt.sign(
    { id: superAdmin.id, username: superAdmin.username, role: 'superadmin', restaurant_id: null },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api', apiRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  let createdTicketId = null;

  try {
    await testAsync('1. NaN pagination (?page=abc&limit=xyz) safely returns 200 page 1 for Tenant & SuperAdmin', async () => {
      const tenantRes = await fetch(`${baseUrl}/api/admin/support/tickets?page=abc&limit=xyz`, {
        headers: { Authorization: `Bearer ${tokenA}` }
      });
      const tenantData = await tenantRes.json();
      assert.strictEqual(tenantRes.status, 200, `Tenant GET expected 200, got ${tenantRes.status}: ${JSON.stringify(tenantData)}`);
      assert.strictEqual(tenantData.pagination?.page, 1);
      assert.strictEqual(tenantData.pagination?.limit, 20);
      assert.ok(Array.isArray(tenantData.tickets));

      const superRes = await fetch(`${baseUrl}/api/superadmin/support/tickets?page=abc&limit=xyz&restaurant_id=notanid`, {
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const superData = await superRes.json();
      assert.strictEqual(superRes.status, 200, `SuperAdmin GET expected 200, got ${superRes.status}: ${JSON.stringify(superData)}`);
      assert.strictEqual(superData.pagination?.page, 1);
      assert.strictEqual(superData.pagination?.limit, 50);
      assert.ok(Array.isArray(superData.tickets));
    });

    await testAsync('2. Ticket creation normalizes category alias and enforces cross-tenant isolation', async () => {
      const createRes = await fetch(`${baseUrl}/api/admin/support/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          subject: 'Thermal Printer Offline',
          category: 'hardware',
          priority: 'high',
          message: 'Bluetooth printer disconnects on KOT print.'
        })
      });
      const createData = await createRes.json();
      assert.strictEqual(createRes.status, 201, `Expected 201, got ${createRes.status}: ${JSON.stringify(createData)}`);
      assert.ok(createData.ticket?.id);
      assert.strictEqual(createData.ticket.category, normalizeCategory('hardware'));
      assert.ok(String(createData.ticket.ticket_ref).startsWith('TKT-'));
      createdTicketId = createData.ticket.id;

      // Cross-tenant detail + reply must return 404
      const otherDetailRes = await fetch(`${baseUrl}/api/admin/support/tickets/${createdTicketId}`, {
        headers: { Authorization: `Bearer ${tokenB}` }
      });
      assert.strictEqual(otherDetailRes.status, 404);

      const otherReplyRes = await fetch(`${baseUrl}/api/admin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ message: 'Trying unauthorized tenant reply' })
      });
      assert.strictEqual(otherReplyRes.status, 404);
    });

    await testAsync('3. Strict ticket ID & operator assignment ID validation rejects trailing garbage / NaN with 400', async () => {
      const badIds = ['12abc', 'abc', '-5'];
      for (const badId of badIds) {
        const tGet = await fetch(`${baseUrl}/api/admin/support/tickets/${badId}`, {
          headers: { Authorization: `Bearer ${tokenA}` }
        });
        assert.strictEqual(tGet.status, 400, `Expected 400 INVALID_ID for tenant GET ${badId}`);

        const sGet = await fetch(`${baseUrl}/api/superadmin/support/tickets/${badId}`, {
          headers: { Authorization: `Bearer ${superToken}` }
        });
        assert.strictEqual(sGet.status, 400, `Expected 400 INVALID_ID for superadmin GET ${badId}`);
      }

      const badOpRes = await fetch(`${baseUrl}/api/superadmin/support/tickets/${createdTicketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ assigned_to: 'abc' })
      });
      const badOpData = await badOpRes.json();
      assert.strictEqual(badOpRes.status, 400, `Expected 400 INVALID_OPERATOR, got ${badOpRes.status}: ${JSON.stringify(badOpData)}`);
      assert.strictEqual(badOpData.error, 'INVALID_OPERATOR');
    });

    await testAsync('4. Conversation lifecycle: SuperAdmin reply -> Tenant reply -> Close blocks reply -> Reopen unlocks', async () => {
      const saReplyRes = await fetch(`${baseUrl}/api/superadmin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ message: 'Please check printer pairing in Settings > Devices.' })
      });
      const saReplyData = await saReplyRes.json();
      assert.strictEqual(saReplyRes.status, 201);
      assert.strictEqual(saReplyData.ticket_status, 'waiting_on_tenant');

      const tReplyRes = await fetch(`${baseUrl}/api/admin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ message: 'Re-paired it and now testing.' })
      });
      const tReplyData = await tReplyRes.json();
      assert.strictEqual(tReplyRes.status, 201);
      assert.strictEqual(tReplyData.ticket_status, 'in_progress');

      // Close ticket
      const closeRes = await fetch(`${baseUrl}/api/superadmin/support/tickets/${createdTicketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ status: 'closed' })
      });
      assert.strictEqual(closeRes.status, 200);

      // Closed ticket must reject replies for both tenant and superadmin
      const closedTenantReply = await fetch(`${baseUrl}/api/admin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ message: 'Reply after closed' })
      });
      assert.strictEqual(closedTenantReply.status, 400);
      assert.strictEqual((await closedTenantReply.json()).error, 'TICKET_CLOSED');

      const closedSaReply = await fetch(`${baseUrl}/api/superadmin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ message: 'SuperAdmin reply after closed' })
      });
      assert.strictEqual(closedSaReply.status, 400);
      assert.strictEqual((await closedSaReply.json()).error, 'TICKET_CLOSED');

      // Reopen ticket -> replies work again
      const reopenRes = await fetch(`${baseUrl}/api/superadmin/support/tickets/${createdTicketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ status: 'in_progress' })
      });
      assert.strictEqual(reopenRes.status, 200);

      const reopenedReply = await fetch(`${baseUrl}/api/admin/support/tickets/${createdTicketId}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ message: 'Confirmed working cleanly after reopen.' })
      });
      assert.strictEqual(reopenedReply.status, 201);
    });

    await testAsync('5. Public /api/contact validates required fields and persists valid inquiry', async () => {
      const badContactRes = await fetch(`${baseUrl}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '   ', phone: '99', message: '' })
      });
      assert.strictEqual(badContactRes.status, 400);

      const goodContactRes = await fetch(`${baseUrl}/api/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Raman',
          phone: '9876543210',
          email: 'raman@example.com',
          restaurantName: 'Alpha Bistro',
          subject: 'General Support',
          message: 'Need onboarding call for second branch.'
        })
      });
      const goodData = await goodContactRes.json();
      assert.strictEqual(goodContactRes.status, 200);
      assert.strictEqual(goodData.success, true);
    });

    await testAsync('6. Frontend Support UI invariants (noopener, error banner, a11y, Escape, busy/race guards)', async () => {
      const supportViewSrc = fs.readFileSync(path.join(rootDir, 'src/components/Admin/views/SupportView.jsx'), 'utf8');
      const openCalls = supportViewSrc.split('\n').filter(line => line.includes('window.open('));
      assert.ok(openCalls.length >= 3, 'Expected at least 3 WhatsApp window.open calls in SupportView.jsx');
      for (const call of openCalls) {
        assert.ok(call.includes('noopener,noreferrer'), `window.open missing noopener,noreferrer: ${call.trim()}`);
      }
      assert.ok(supportViewSrc.includes('ticketsError'), 'SupportView must expose ticketsError state');
      assert.ok(supportViewSrc.includes("e.key !== 'Escape'") || supportViewSrc.includes("e.key === 'Escape'"), 'SupportView must close modals on Escape');
      assert.strictEqual((supportViewSrc.match(/role="dialog"/g) || []).length, 2, 'Both SupportView modals need role="dialog"');
      assert.strictEqual((supportViewSrc.match(/aria-modal="true"/g) || []).length, 2, 'Both SupportView modals need aria-modal="true"');
      assert.ok(supportViewSrc.includes('disabled={replySubmitting}'), 'SupportView conversation close button must lock while replySubmitting');
      assert.ok(supportViewSrc.includes('if (supportSubmitting) return;'), 'SupportView handleCreateTicket must guard double submits');

      const superTicketsSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/views/SupportTicketsView.jsx'), 'utf8');
      assert.ok(superTicketsSrc.includes('updatingTicket || replying'), 'SupportTicketsView must guard concurrent status/priority/operator updates with replying');
      assert.ok(superTicketsSrc.includes('replying || updatingTicket'), 'SupportTicketsView must guard reply submission against concurrent ticket updates');
      assert.ok(superTicketsSrc.includes('if (replying || updatingTicket) return;'), 'SupportTicketsView drawer onClose must block closing while busy');

      const drawerSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/components/Drawer.jsx'), 'utf8');
      assert.ok(drawerSrc.includes('role="dialog"'), 'Drawer must include role="dialog"');
      assert.ok(drawerSrc.includes('aria-modal="true"'), 'Drawer must include aria-modal="true"');

      const contactSrc = fs.readFileSync(path.join(rootDir, 'src/components/Legal/ContactSupport.jsx'), 'utf8');
      assert.ok(contactSrc.includes('formData.name.trim()'), 'ContactSupport must trim inputs before submitting');
      assert.ok(contactSrc.includes('noopener,noreferrer'), 'ContactSupport window.open must retain noopener,noreferrer');
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n======================================================================');
  console.log(`RESULTS: ${passed} PASSED | ${failed} FAILED`);
  console.log('======================================================================');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
