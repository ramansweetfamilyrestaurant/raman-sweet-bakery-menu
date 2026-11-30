import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'touchqr-kds-deep-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'kds_deep_audit.db');
process.env.TEST_DATABASE_URL = `sqlite:${TEST_DB_PATH}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query, closeDbPool } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const { isOrderActiveInKitchen, filterActiveKitchenOrders } = await import('../../src/utils/kdsQueueFilter.js');
const { parseKdsTimestampMs } = await import('../../src/utils/kdsHelpers.js');
const { subscribeRestaurantOrders } = await import('../utils/orderLiveBus.js');

const JWT_SECRET = process.env.JWT_SECRET || 'touchqr_ultra_secure_jwt_secret_dev_2026';

(async () => {
  let server;
  let passed = 0;
  const pass = (msg) => {
    passed += 1;
    console.log(`  PASS: ${msg}`);
  };

  try {
    await initDb();
    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
    app.use('/api', apiRoutes);

    await new Promise((resolve, reject) => {
      server = app.listen(0);
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
    });

    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const slug = `kds-deep-${Date.now()}`;

    // Ensure vip_ultra plan exists to verify vip_ultra <-> vip_ultra_plan alias normalization
    await query(
      `INSERT INTO saas_plans (key, name, price, kds_enabled, counter_ordering_enabled, direct_ordering_enabled)
       VALUES ('vip_ultra', 'VIP Ultra', 2999, 1, 1, 1)
       ON CONFLICT(key) DO UPDATE SET kds_enabled = 1`
    ).catch(async () => {
      await query("UPDATE saas_plans SET kds_enabled = 1 WHERE LOWER(key) = 'enterprise'");
    });

    const restoIns = await query(
      `INSERT INTO restaurants (
         name, slug, business_type, plan_tier, plan_price, subscription_type, mandate_status,
         active, total_tables, kds_screen_enabled, counter_ordering_enabled, trial_ends_at, plan_expires_at
       ) VALUES ($1, $2, 'restaurant', 'vip_ultra_plan', 2999, 'PAID', 'active', 1, 10, 1, 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
       RETURNING id`,
      ['KDS Deep Resto', slug]
    );
    const restoId = restoIns[0].id;
    const ownerToken = jwt.sign({ id: 501, restaurant_id: restoId, username: 'owner', role: 'restaurant_admin' }, JWT_SECRET);
    const staffAdminToken = jwt.sign({ id: 502, restaurant_id: restoId, username: 'staff_admin', role: 'admin' }, JWT_SECRET);
    const crossAdminToken = jwt.sign({ id: 503, restaurant_id: restoId + 999, username: 'other', role: 'admin' }, JWT_SECRET);

    // 1. KDS PIN set & clear audit logs + PIN verification with vip_ultra_plan alias
    const setPinRes = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ kds_pin: '4321' })
    });
    assert.equal(setPinRes.status, 200);
    const pinLogs = await query("SELECT action FROM audit_logs WHERE restaurant_id = $1 AND action = 'KDS_PIN_UPDATED'", [restoId]);
    assert.equal(pinLogs.length, 1);

    const verifyPinRes = await fetch(`${baseUrl}/api/kitchen/verify-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, pin: '4321' })
    });
    assert.equal(verifyPinRes.status, 200);
    const kdsToken = (await verifyPinRes.json()).token;
    assert.ok(kdsToken);
    pass('KDS PIN update audit logging and vip_ultra_plan entitlement alias work');

    // 2. Non-numeric order ID returns 400 on complete & recall; admin role accepted for tenant
    const badCompleteRes = await fetch(`${baseUrl}/api/kitchen/orders/abc/complete?slug=${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${kdsToken}` }
    });
    assert.equal(badCompleteRes.status, 400);

    const partialRecallRes = await fetch(`${baseUrl}/api/kitchen/orders/5abc/recall?slug=${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${kdsToken}` }
    });
    assert.equal(partialRecallRes.status, 400);

    const staffRoleOrdersRes = await fetch(`${baseUrl}/api/kitchen/orders?slug=${encodeURIComponent(slug)}`, {
      headers: { Authorization: `Bearer ${staffAdminToken}` }
    });
    assert.equal(staffRoleOrdersRes.status, 200);

    const crossAdminRes = await fetch(`${baseUrl}/api/kitchen/orders?slug=${encodeURIComponent(slug)}`, {
      headers: { Authorization: `Bearer ${crossAdminToken}` }
    });
    assert.equal(crossAdminRes.status, 403);
    pass('KDS complete/recall reject invalid non-numeric IDs (400) and verify admin role tenant bounds');

    // 3. Complete endpoint rejects terminal/cancelled & non-KDS pending orders with 409
    const cancelOrdIns = await query(
      `INSERT INTO orders (restaurant_id, table_number, status, sent_to_kds, kitchen_prepared, is_settled, items, total_amount, created_at)
       VALUES ($1, '2', 'cancelled', 1, 0, 0, '[]', 100, CURRENT_TIMESTAMP) RETURNING id`,
      [restoId]
    );
    const pendOrdIns = await query(
      `INSERT INTO orders (restaurant_id, table_number, status, sent_to_kds, kitchen_prepared, is_settled, items, total_amount, created_at)
       VALUES ($1, '3', 'pending', 0, 0, 0, '[]', 100, CURRENT_TIMESTAMP) RETURNING id`,
      [restoId]
    );
    const completeCancelledRes = await fetch(`${baseUrl}/api/kitchen/orders/${cancelOrdIns[0].id}/complete?slug=${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${kdsToken}` }
    });
    assert.equal(completeCancelledRes.status, 409);

    const completePendingRes = await fetch(`${baseUrl}/api/kitchen/orders/${pendOrdIns[0].id}/complete?slug=${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${kdsToken}` }
    });
    assert.equal(completePendingRes.status, 409);
    pass('PATCH /kitchen/orders/:id/complete rejects cancelled and non-KDS pending orders with 409');

    // 4. Paid POS Dine-In order appears in GET /kitchen/orders AND passes filterActiveKitchenOrders
    const posRes = await fetch(`${baseUrl}/api/admin/pos-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        order_type: 'dine_in',
        table_number: '6',
        payment_method: 'card',
        items: [{ name: 'Paneer Tikka', price: 250, quantity: 1 }]
      })
    });
    assert.equal(posRes.status, 200);
    const posOrder = (await posRes.json()).order;

    const kdsQueueRes = await fetch(
      `${baseUrl}/api/kitchen/orders?slug=${encodeURIComponent(slug)}&reconcile_ids=${cancelOrdIns[0].id}`,
      { headers: { Authorization: `Bearer ${kdsToken}` } }
    );
    assert.equal(kdsQueueRes.status, 200);
    const kdsQueueBody = await kdsQueueRes.json();
    const matchedPosRow = (kdsQueueBody.orders || []).find(o => Number(o.id) === Number(posOrder.id));
    assert.ok(matchedPosRow, 'POS dine-in order must be returned by GET /kitchen/orders');
    assert.equal(matchedPosRow.is_pos_paid, true);
    assert.equal(kdsQueueBody.reconcile_statuses[String(cancelOrdIns[0].id)].is_settled, 0);

    const filteredClientQueue = filterActiveKitchenOrders(kdsQueueBody.orders);
    assert.ok(filteredClientQueue.some(o => Number(o.id) === Number(posOrder.id)), 'filterActiveKitchenOrders must retain paid POS dine-in ticket');
    assert.equal(
      isOrderActiveInKitchen({ id: 999, status: 'kitchen', sent_to_kds: 1, kitchen_prepared: 0, is_settled: 1 }),
      false,
      'Settled non-POS non-takeaway kitchen row remains excluded'
    );
    pass('Paid POS dine-in order flows end-to-end through /kitchen/orders and kdsQueueFilter');

    // 4b. Atomic KDS complete emits live event only once across concurrent + sequential duplicates
    const kdsOrdIns = await query(
      `INSERT INTO orders (restaurant_id, table_number, status, sent_to_kds, kitchen_prepared, is_settled, items, total_amount, created_at)
       VALUES ($1, '7', 'kitchen', 1, 0, 0, '[]', 150, CURRENT_TIMESTAMP) RETURNING id`,
      [restoId]
    );
    const atomicOrdId = kdsOrdIns[0].id;
    let emittedCount = 0;
    const unsubscribe = subscribeRestaurantOrders(restoId, (evt) => {
      if (Number(evt.order_id) === Number(atomicOrdId) && Number(evt.kitchen_prepared) === 1) {
        emittedCount += 1;
      }
    });
    try {
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/api/kitchen/orders/${atomicOrdId}/complete?slug=${encodeURIComponent(slug)}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${kdsToken}` }
        }).then(r => r.json()),
        fetch(`${baseUrl}/api/kitchen/orders/${atomicOrdId}/complete?slug=${encodeURIComponent(slug)}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${kdsToken}` }
        }).then(r => r.json())
      ]);
      const seqDup = await fetch(`${baseUrl}/api/kitchen/orders/${atomicOrdId}/complete?slug=${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${kdsToken}` }
      }).then(r => r.json());

      assert.equal(emittedCount, 1, 'Atomic KDS complete must emit live event only once');
      assert.equal([c1, c2].filter(r => r.idempotent === false).length, 1);
      assert.equal([c1, c2].filter(r => r.idempotent === true).length, 1);
      assert.equal(seqDup.success, true);
      assert.equal(seqDup.idempotent, true);
    } finally {
      unsubscribe();
    }
    pass('Atomic PATCH /kitchen/orders/:id/complete emits once and handles concurrent/sequential duplicates');

    // 4c. Paid POS dine-in Mark Ready & Undo preserves 'accepted' status so ticket remains active in KDS
    const kdsViewSrc = fs.readFileSync(new URL('../../src/components/Admin/views/KdsDisplayView.jsx', import.meta.url), 'utf8');
    assert.ok(kdsViewSrc.includes('resolvePreservedKdsStatus'), 'KdsDisplayView must preserve active status across Mark Ready & Undo');

    const readyPosRes = await fetch(`${baseUrl}/api/admin/orders/${posOrder.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ status: 'accepted', kitchen_prepared: 1 })
    });
    assert.equal(readyPosRes.status, 200);
    const undoPosRes = await fetch(`${baseUrl}/api/admin/orders/${posOrder.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ status: 'accepted', kitchen_prepared: 0 })
    });
    assert.equal(undoPosRes.status, 200);
    const afterUndoQueueRes = await fetch(`${baseUrl}/api/kitchen/orders?slug=${encodeURIComponent(slug)}`, {
      headers: { Authorization: `Bearer ${kdsToken}` }
    });
    assert.equal(afterUndoQueueRes.status, 200);
    const afterUndoBody = await afterUndoQueueRes.json();
    assert.ok(
      filterActiveKitchenOrders(afterUndoBody.orders).some(o => Number(o.id) === Number(posOrder.id)),
      'Recalled paid POS dine-in order must stay eligible in /kitchen/orders and filterActiveKitchenOrders'
    );
    pass('Paid POS dine-in Mark Ready and Undo preserve queue-eligible status');

    // 5. parseKdsTimestampMs handles SQLite space UTC strings identically to ISO Z strings
    const isoMs = parseKdsTimestampMs('2026-11-30T10:00:00Z');
    const sqliteMs = parseKdsTimestampMs('2026-11-30 10:00:00');
    assert.equal(sqliteMs, isoMs);
    assert.equal(parseKdsTimestampMs('invalid-date'), 0);
    assert.equal(parseKdsTimestampMs(null), 0);
    pass('parseKdsTimestampMs normalizes SQLite & ISO UTC timestamps cleanly');

    // 6. Clearing KDS PIN records KDS_PIN_CLEARED audit log
    const clearPinRes = await fetch(`${baseUrl}/api/admin/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ kds_pin: '' })
    });
    assert.equal(clearPinRes.status, 200);
    const clearLogs = await query("SELECT action FROM audit_logs WHERE restaurant_id = $1 AND action = 'KDS_PIN_CLEARED'", [restoId]);
    assert.equal(clearLogs.length, 1);
    pass('Clearing KDS PIN logs KDS_PIN_CLEARED audit entry');

    console.log(`\nALL ${passed} KDS DEEP AUDIT CHECKS PASSED!`);
  } finally {
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    try { await closeDbPool(); } catch (_) { }
    try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) { }
  }
  process.exit(0);
})();
