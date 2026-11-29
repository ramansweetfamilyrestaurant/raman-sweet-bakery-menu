import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'touchqr-orders-pos-deep-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'orders_pos_deep_audit.db');
process.env.TEST_DATABASE_URL = `sqlite:${TEST_DB_PATH}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query, closeDbPool } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const { generateHmacQrToken } = await import('../utils/qrSecurity.js');
const { calculateBillDetails } = await import('../../src/utils/billingHelper.js');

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

    // Seed Pro & KDS plan + Tenant
    const slug = `orders-deep-${Date.now()}`;
    const qrSecret = 'deep_audit_qr_secret_999';
    const restoIns = await query(
      `INSERT INTO restaurants (
         name, slug, business_type, plan_tier, plan_price, subscription_type, mandate_status,
         active, total_tables, qr_secret, gst_enabled, kds_screen_enabled, counter_ordering_enabled,
         direct_ordering_enabled, trial_ends_at, plan_expires_at
       ) VALUES ($1, $2, 'restaurant', 'enterprise', 1999, 'ADMIN_GRANTED', 'admin_granted', 1, 10, $3, 1, 1, 1, 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
       RETURNING id`,
      ['Deep Audit Bistro', slug, qrSecret]
    );
    const restoId = restoIns[0].id;
    const adminToken = jwt.sign({ id: 901, restaurant_id: restoId, username: 'admin', role: 'restaurant_admin' }, JWT_SECRET);

    const activeCatIns = await query('INSERT INTO categories (restaurant_id, name, active, sort_order) VALUES ($1, $2, 1, 1) RETURNING id', [restoId, 'Mains']);
    const inactiveCatIns = await query('INSERT INTO categories (restaurant_id, name, active, sort_order) VALUES ($1, $2, 0, 2) RETURNING id', [restoId, 'Archived']);
    const activeCatId = activeCatIns[0].id;
    const inactiveCatId = inactiveCatIns[0].id;

    const activeDishIns = await query('INSERT INTO dishes (restaurant_id, category_id, name, price, available) VALUES ($1, $2, $3, $4, 1) RETURNING id', [restoId, activeCatId, 'Dal Makhani', 200]);
    const inactiveCatDishIns = await query('INSERT INTO dishes (restaurant_id, category_id, name, price, available) VALUES ($1, $2, $3, $4, 1) RETURNING id', [restoId, inactiveCatId, 'Hidden Curry', 150]);
    const activeDishId = activeDishIns[0].id;
    const inactiveCatDishId = inactiveCatDishIns[0].id;

    // Seed verified table presence for tables 2 & 3 + forged customer presence_token JWT
    const tkn2 = generateHmacQrToken(slug, 'table', '2', qrSecret, restoId);
    const tkn3 = generateHmacQrToken(slug, 'table', '3', qrSecret, restoId);
    const presenceToken = jwt.sign(
      { type: 'presence_verified', restaurant_id: restoId, space_type: 'table', space_number: '3', table_number: '3', role: 'customer_presence' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    const presenceToken2 = jwt.sign(
      { type: 'presence_verified', restaurant_id: restoId, space_type: 'table', space_number: '2', table_number: '2', role: 'customer_presence' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

    // 1. Customer presence_token JWT rejected as staff credential on active-table & live-stream
    const activeTableIdorRes = await fetch(`${baseUrl}/api/orders/active-table?slug=${encodeURIComponent(slug)}&table_number=3`, {
      headers: { Authorization: `Bearer ${presenceToken}` }
    });
    assert.equal(activeTableIdorRes.status, 403, 'presence_token must not authorize active-table without QR HMAC');

    const streamIdorRes = await fetch(`${baseUrl}/api/orders/live-stream?slug=${encodeURIComponent(slug)}&table_number=3`, {
      headers: { Authorization: `Bearer ${presenceToken}` }
    });
    assert.equal(streamIdorRes.status, 403, 'presence_token must not authorize live-stream without QR HMAC');
    pass('Customer presence JWT cannot impersonate staff on active-table or live-stream');

    // 2. Dish in inactive category rejected & non-finite GPS coordinates sanitized cleanly to NULL
    const badCoordRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        table_number: '2',
        table_token: tkn2,
        presence_token: presenceToken2,
        customer_latitude: 'not-a-number',
        customer_longitude: 77.2,
        items: [{ dish_id: activeDishId, quantity: 1 }]
      })
    });
    assert.equal(badCoordRes.status, 200);
    const badCoordBody = await badCoordRes.json();
    const coordOrderRow = await query('SELECT customer_latitude, customer_longitude FROM orders WHERE id = $1', [badCoordBody.order_id]);
    assert.equal(coordOrderRow[0].customer_latitude, null, 'Non-finite customer_latitude must sanitize to NULL');

    const inactiveCatOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        table_number: '3',
        table_token: tkn3,
        presence_token: presenceToken,
        items: [{ dish_id: inactiveCatDishId, quantity: 1 }]
      })
    });
    assert.equal(inactiveCatOrderRes.status, 400);
    const inactiveCatBody = await inactiveCatOrderRes.json();
    assert.equal(inactiveCatBody.error, 'dish_unavailable');
    pass('POST /api/orders sanitizes invalid coordinates and rejects dishes in inactive categories');

    // 3. POST /api/orders with GST=1 + 3s duplicate debounce works without effectiveOrderType TDZ error
    const firstOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        table_number: '3',
        table_token: tkn3,
        presence_token: presenceToken,
        customer_name: 'Deep Guest',
        items: [{ dish_id: activeDishId, quantity: 1 }]
      })
    });
    assert.equal(firstOrderRes.status, 200);
    const firstOrderBody = await firstOrderRes.json();
    assert.equal(firstOrderBody.subtotal_amount, 200);
    assert.equal(firstOrderBody.tax_amount, 10);
    assert.equal(firstOrderBody.grand_total_amount, 210);

    // Immediate identical submit within 3s hits debounce & returns billing fields cleanly (no TDZ ReferenceError)
    const debouncedOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        table_number: '3',
        table_token: tkn3,
        presence_token: presenceToken,
        customer_name: 'Deep Guest',
        items: [{ dish_id: activeDishId, quantity: 1 }]
      })
    });
    assert.equal(debouncedOrderRes.status, 200);
    const debouncedBody = await debouncedOrderRes.json();
    assert.equal(debouncedBody.order_id, firstOrderBody.order_id);
    assert.equal(debouncedBody.grand_total_amount, 210);
    pass('POST /api/orders handles GST + 3s debounce cleanly with full billing fields');

    // 4. POST /api/admin/pos-order rejects NaN price & boolean qty, deduplicates X-Idempotency-Key, and appears in KDS
    const nanPriceRes = await fetch(`${baseUrl}/api/admin/pos-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        items: [{ name: 'Custom', price: 'abc', quantity: 1 }]
      })
    });
    assert.equal(nanPriceRes.status, 400);

    const boolQtyRes = await fetch(`${baseUrl}/api/admin/pos-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        items: [{ name: 'Custom', price: 50, quantity: true }]
      })
    });
    assert.equal(boolQtyRes.status, 400);

    const posIdempKey = `pos-idem-${Date.now()}`;
    const posDinePayload = {
      order_type: 'dine_in',
      table_number: '5',
      payment_method: 'upi',
      items: [{ dish_id: activeDishId, name: 'Dal Makhani', price: 200, quantity: 1 }]
    };
    const posRes1 = await fetch(`${baseUrl}/api/admin/pos-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, 'X-Idempotency-Key': posIdempKey },
      body: JSON.stringify(posDinePayload)
    });
    assert.equal(posRes1.status, 200);
    const posBody1 = await posRes1.json();

    const posRes2 = await fetch(`${baseUrl}/api/admin/pos-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}`, 'X-Idempotency-Key': posIdempKey },
      body: JSON.stringify(posDinePayload)
    });
    assert.equal(posRes2.status, 200);
    const posBody2 = await posRes2.json();
    assert.equal(posBody2.order.id, posBody1.order.id);
    assert.equal(posBody2.deduplicated, true);

    // Confirm paid POS dine-in order is visible in KDS active queue
    const kdsRes = await fetch(`${baseUrl}/api/kitchen/orders?slug=${encodeURIComponent(slug)}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(kdsRes.status, 200);
    const kdsBody = await kdsRes.json();
    const kdsOrders = Array.isArray(kdsBody) ? kdsBody : (kdsBody.orders || []);
    assert.ok(kdsOrders.some(o => Number(o.id) === Number(posBody1.order.id)), 'POS dine-in order must appear on /kitchen/orders');
    pass('POS order validation, X-Idempotency-Key deduplication, and KDS visibility work cleanly');

    // 5. Settlement & terminal-state & hard-delete integrity
    // Create second round on table 4: Round 1 accepted, Round 2 cancelled; settle Round 1 -> Round 2 must remain is_settled = 0
    const sessKey = `sess_deep_${Date.now()}`;
    const r1Ins = await query(
      `INSERT INTO orders (restaurant_id, table_number, session_id, round_number, status, items, total_amount, subtotal_amount, tax_amount, cgst_amount, sgst_amount, grand_total_amount, is_settled, created_at)
       VALUES ($1, '4', $2, 1, 'accepted', $3, 210, 200, 10, 5, 5, 210, 0, $4) RETURNING id`,
      [restoId, sessKey, JSON.stringify([{ name: 'Dal Makhani', price: 200, quantity: 1 }]), new Date().toISOString()]
    );
    const r2Ins = await query(
      `INSERT INTO orders (restaurant_id, table_number, session_id, round_number, parent_order_id, status, items, total_amount, subtotal_amount, is_settled, created_at)
       VALUES ($1, '4', $2, 2, $3, 'pending', $4, 100, 100, 0, $5) RETURNING id`,
      [restoId, sessKey, r1Ins[0].id, JSON.stringify([{ name: 'Roti', price: 100, quantity: 1 }]), new Date().toISOString()]
    );
    const r1Id = r1Ins[0].id;
    const r2Id = r2Ins[0].id;

    // Cancel R2
    const cancelR2Res = await fetch(`${baseUrl}/api/admin/orders/${r2Id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'cancelled', rejection_reason: 'Customer changed mind' })
    });
    assert.equal(cancelR2Res.status, 200);

    // Cancelled -> completed blocked
    const cancelToCompleteRes = await fetch(`${baseUrl}/api/admin/orders/${r2Id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'completed' })
    });
    assert.equal(cancelToCompleteRes.status, 400);

    // Settle R1 -> R2 must remain unsettled (is_settled = 0)
    const settleR1Res = await fetch(`${baseUrl}/api/admin/orders/${r1Id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'completed', settle: { method: 'cash', expected_order_ids: [r1Id], expected_total: 210 } })
    });
    assert.equal(settleR1Res.status, 200);

    const r2Check = await query('SELECT status, is_settled FROM orders WHERE id = $1', [r2Id]);
    assert.equal(r2Check[0].status, 'cancelled');
    assert.equal(Number(r2Check[0].is_settled || 0), 0, 'Cancelled sibling must never be marked is_settled=1');

    // Settled -> cancelled blocked
    const settleToCancelRes = await fetch(`${baseUrl}/api/admin/orders/${r1Id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'cancelled' })
    });
    assert.equal(settleToCancelRes.status, 400);

    // DELETE settled order blocked with 409; unknown ID returns 404
    const delSettledRes = await fetch(`${baseUrl}/api/admin/orders/${r1Id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delSettledRes.status, 409);

    const delMissingRes = await fetch(`${baseUrl}/api/admin/orders/999999`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delMissingRes.status, 404);
    pass('Terminal transitions, cancelled-sibling exclusion, and DELETE settled guards enforced');

    // 6. billingHelper.js calculateBillDetails respects gst_invoice_enabled = false
    const billNoPlanGst = calculateBillDetails(
      { id: 1, items: [{ name: 'Item', price: 200, quantity: 1 }] },
      [],
      { gst_enabled: 1, gst_invoice_enabled: false, currency_symbol: '₹' }
    );
    assert.equal(billNoPlanGst.cgst, 0);
    assert.equal(billNoPlanGst.sgst, 0);
    assert.equal(billNoPlanGst.grandTotal, 200);
    pass('calculateBillDetails honors plan gst_invoice_enabled=false');

    console.log(`\nALL ${passed} DEEP AUDIT CHECKS PASSED!`);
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
