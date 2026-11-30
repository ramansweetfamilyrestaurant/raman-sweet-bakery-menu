import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'touchqr-analytics-deep-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'analytics_deep_audit.db');
process.env.TEST_DATABASE_URL = `sqlite:${TEST_DB_PATH}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query, closeDbPool } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const {
  parseSafeDate,
  getFormattedLocalDate,
  getISTDateOffset,
  escapeCSVCell,
  sanitizeSpreadsheetCell,
  extractPaymentSummaryEntry,
  resolveSummaryPaymentLabel,
  parseItemQty
} = await import('../utils/analyticsHelper.js');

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
    const ts = Date.now();

    // 1. Helper unit assertions: bare dates, whitespace formula bypass, nested payment objects, zero quantities
    const bareParsed = parseSafeDate('2026-08-31');
    assert.ok(bareParsed instanceof Date && !isNaN(bareParsed.getTime()));
    assert.equal(getFormattedLocalDate('2026-08-31'), '2026-08-31');
    assert.equal(escapeCSVCell(' =1+1'), `"' =1+1"`);
    assert.equal(escapeCSVCell('\u00A0+CMD'), `"'\u00A0+CMD"`);
    assert.equal(sanitizeSpreadsheetCell('=HYPERLINK("bad")'), `"'=HYPERLINK(\"bad\")"`.slice(1, -1));
    assert.equal(sanitizeSpreadsheetCell(' =SUM(A1)'), `' =SUM(A1)`);
    assert.equal(sanitizeSpreadsheetCell(42), 42);
    assert.deepEqual(extractPaymentSummaryEntry({ upi: { amount: 450, count: 3 } }, 'upi'), { amount: 450, count: 3 });
    assert.deepEqual(extractPaymentSummaryEntry({ card: 199 }, 'card'), { amount: 199, count: 1 });
    assert.equal(resolveSummaryPaymentLabel(0, 0, 0, 120), 'OTHER');
    assert.equal(parseItemQty({ quantity: 0 }, 1), 0);
    assert.equal(parseItemQty({}, 1), 1);
    pass('Analytics helpers handle bare YYYY-MM-DD dates, formula whitespace bypass, nested payment objects, OTHER label, and 0 quantities');

    // 2. Entitlement alias (vip_ultra -> vip_ultra_plan) + abandoned pending checkout after active ADMIN_GRANTED sub
    await query(
      `INSERT INTO saas_plans (key, name, price, analytics_export_enabled)
       VALUES ('vip_ultra_plan', 'VIP Ultra Plan', 2999, 1)
       ON CONFLICT(key) DO UPDATE SET analytics_export_enabled = 1`
    );
    await query("UPDATE saas_plans SET analytics_export_enabled = 0 WHERE LOWER(key) = 'basic'");

    const vipRestoIns = await query(
      `INSERT INTO restaurants (
         name, slug, business_type, plan_tier, plan_price, subscription_type, mandate_status,
         active, total_tables, trial_ends_at, plan_expires_at
       ) VALUES ($1, $2, 'restaurant', 'vip_ultra', 2999, 'PAID', 'active', 1, 5, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
       RETURNING id`,
      ['VIP Alias Resto', `vip-alias-${ts}`]
    );
    const vipToken = jwt.sign({ id: 701, restaurant_id: vipRestoIns[0].id, username: 'vip', role: 'restaurant_admin' }, JWT_SECRET);
    const vipExportRes = await fetch(`${baseUrl}/api/admin/analytics/export/csv?period=all`, {
      headers: { Authorization: `Bearer ${vipToken}` }
    });
    assert.equal(vipExportRes.status, 200);

    const grantedRestoIns = await query(
      `INSERT INTO restaurants (
         name, slug, business_type, plan_tier, plan_price, subscription_type, active, trial_ends_at, plan_expires_at
       ) VALUES ($1, $2, 'restaurant', 'basic', 499, 'PAID', 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
       RETURNING id`,
      ['Grant Plus Pending', `grant-pend-${ts}`]
    );
    const grantRestoId = grantedRestoIns[0].id;
    await query(
      `INSERT INTO subscriptions (restaurant_id, gateway, subscription_type, amount, status, created_at, current_period_end)
       VALUES ($1, 'admin_granted', 'ADMIN_GRANTED', 0, 'active', '2026-01-01T00:00:00Z', '2030-01-01T00:00:00Z')`,
      [grantRestoId]
    );
    await query(
      `INSERT INTO subscriptions (restaurant_id, gateway, subscription_type, amount, status, created_at, current_period_end)
       VALUES ($1, 'cashfree', 'PAID', 499, 'pending', CURRENT_TIMESTAMP, '2030-01-01T00:00:00Z')`,
      [grantRestoId]
    );
    const grantToken = jwt.sign({ id: 702, restaurant_id: grantRestoId, username: 'grant', role: 'restaurant_admin' }, JWT_SECRET);
    const grantExportRes = await fetch(`${baseUrl}/api/admin/analytics/export/xlsx?period=all`, {
      headers: { Authorization: `Bearer ${grantToken}` }
    });
    assert.equal(grantExportRes.status, 200);
    pass('Export entitlement resolves vip_ultra_plan alias and preserves active ADMIN_GRANTED over abandoned pending checkout');

    // 3. Full Tenant Analytics + CSV/XLSX deep regression scenario
    const mainIns = await query(
      `INSERT INTO restaurants (
         name, slug, business_type, plan_tier, plan_price, subscription_type, active,
         total_tables, total_seats, trial_ends_at, plan_expires_at
       ) VALUES ($1, $2, 'restaurant', 'pro', 999, 'PAID', 1, 2, 2, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
       RETURNING id`,
      ['Deep Analytics Diner', `deep-analytics-${ts}`]
    );
    const rId = mainIns[0].id;
    const token = jwt.sign({ id: 703, restaurant_id: rId, username: 'owner', role: 'restaurant_admin' }, JWT_SECRET);

    const catIns = await query(
      `INSERT INTO categories (restaurant_id, name, sort_order, active) VALUES ($1, 'Starters', 1, 1) RETURNING id`,
      [rId]
    );
    const catId = catIns[0].id;
    const dishIns = await query(
      `INSERT INTO dishes (restaurant_id, category_id, name, price, available) VALUES ($1, $2, 'Crispy Corn', 250, 1) RETURNING id`,
      [rId, catId]
    );
    const dishId = dishIns[0].id;
    await query(
      `INSERT INTO combos (restaurant_id, name, price, items, available) VALUES ($1, 'Family Thali', 500, '[]', 1)`,
      [rId]
    );

    const refNow = Date.now();
    const todayStr = getFormattedLocalDate(new Date(refNow));
    const yesterdayStr = getISTDateOffset(1, refNow);
    // Pick an offset guaranteed NOT to be a multiple of 5 from 180 (e.g., 12 days ago) so old 6m bug would drop it
    const twelveDaysAgoStr = getISTDateOffset(12, refNow);

    // Insert Seat 1 scan today
    await query(
      `INSERT INTO qr_scan_events (restaurant_id, table_number, space_type, created_at)
       VALUES ($1, 'Seat 1', 'cinema_seat', CURRENT_TIMESTAMP)`,
      [rId]
    );

    // Insert orders: (a) 12 days ago for 6m continuity, (b) yesterday, (c) null created_at, (d) today with promo free item + formula injection + deleted dish_id
    await query(
      `INSERT INTO orders (restaurant_id, table_number, status, payment_method, customer_name, customer_phone, items, total_amount, created_at)
       VALUES
         ($1, '1', 'completed', 'upi', 'Day12 Guest', '9999999999', $2, 250, $3),
         ($1, '1', 'completed', 'cash', 'Yesterday Guest', '8888888888', $4, 300, $5),
         ($1, '1', 'completed', 'cash', 'No Date Guest', '7777777777', $2, 100, NULL),
         ($1, 'Seat 1', 'completed', 'card', '=CMD|calc', ' =1+1', $6, 250, $7)`,
      [
        rId,
        JSON.stringify([{ dish_id: dishId + 9999, name: 'Crispy Corn', price: 250, quantity: 1 }]),
        `${twelveDaysAgoStr}T10:00:00Z`,
        JSON.stringify([{ dish_id: dishId, name: 'Crispy Corn', price: 300, quantity: 1 }]),
        `${yesterdayStr}T10:00:00Z`,
        JSON.stringify([
          { dish_id: dishId, name: 'Crispy Corn', price: 250, quantity: 1 },
          { dish_id: dishId + 50, name: 'Free Mint Dip', price: 0, quantity: 1 }
        ]),
        `${todayStr}T10:00:00Z`
      ]
    );

    // Historical summary with nested payment object + OTHER-only + zero total_orders + combo summary item without combo_id
    const ninetyFiveDaysAgoStr = getISTDateOffset(95, refNow);
    await query(
      `INSERT INTO daily_sales_summaries (restaurant_id, summary_date, total_sales, total_orders, items_summary, top_dishes_summary, payment_methods_summary)
       VALUES ($1, $2, 500, 0, $3, $3, $4)`,
      [
        rId,
        ninetyFiveDaysAgoStr,
        JSON.stringify([
          { name: 'Family Thali', quantity: 1, revenue: 500 },
          { name: 'Zero Sample', quantity: 0, revenue: 0 }
        ]),
        JSON.stringify({ other: { amount: 500, count: 2 } })
      ]
    );

    const an6mRes = await fetch(`${baseUrl}/api/admin/analytics?period=6m`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(an6mRes.status, 200);
    const an6m = await an6mRes.json();

    assert.equal(an6m.daily_chart_data.length, 181, '6m period must include all 181 continuous days');
    const twelveDayBucket = an6m.daily_chart_data.find(d => d.date === twelveDaysAgoStr);
    assert.ok(twelveDayBucket && twelveDayBucket.sales === 250, '12-day-old order must not be dropped from 6m chart');
    assert.equal(an6m.today_sales, 250, 'Null created_at order must NOT pollute today_sales');
    assert.equal(an6m.today_orders, 1, 'Null created_at order must NOT pollute today_orders');
    assert.equal(an6m.yesterday_sales, 300, 'yesterday_sales must reflect yesterday order');
    assert.equal(an6m.yesterday_orders, 1, 'yesterday_orders must reflect yesterday order');
    assert.ok(!Number.isNaN(an6m.period_payment_methods.other.amount) && an6m.period_payment_methods.other.amount === 500, 'Nested {amount,count} payment summary must not NaN');
    assert.equal(an6m.period_payment_methods.other.count, 2);

    const startersCat = an6m.category_sales.find(c => c.name === 'Starters');
    assert.ok(startersCat && startersCat.amount === 800, 'Recreated dish must fall back to dishNameToCategory instead of General');
    const combosCat = an6m.category_sales.find(c => c.name === 'Combos');
    assert.ok(combosCat && combosCat.amount === 500, 'Summary combo matched by name must roll into Combos category');

    const seatScan = (an6m.top_tables_scanned_today || []).find(t => t.space_type === 'cinema_seat');
    assert.ok(seatScan && seatScan.orders_today === 1, 'Seat 1 order must align with cinema_seat:1 scan');
    pass('GET /analytics fixes 6m chart continuity, null created_at today leak, nested payments, deleted dish & combo attribution, yesterday KPIs, and Seat space mapping');

    // CSV checks
    const csvRes = await fetch(`${baseUrl}/api/admin/analytics/export/csv?period=all`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes(`"'=CMD|calc"`), 'Formula injection in customer_name sanitized in CSV');
    assert.ok(csvText.includes(`"' =1+1"`), 'Leading-space formula in phone sanitized in CSV');
    assert.ok(csvText.includes('Zero Sample (x0)'), 'Zero quantity preserved as x0 in CSV');
    assert.ok(csvText.includes('"DAILY_ROLLUP"') && csvText.includes('"Family Thali (x1), Zero Sample (x0)"'), 'Combined summary detail and 0-order/0-qty counts preserved');
    assert.ok(csvText.includes('"OTHER"'), 'Single OTHER payment method labeled OTHER (not MIXED) in CSV');

    // XLSX checks
    const xlsxRes = await fetch(`${baseUrl}/api/admin/analytics/export/xlsx?period=all`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(xlsxRes.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await xlsxRes.arrayBuffer()));

    const sheet1 = wb.getWorksheet('Sales Report');
    let foundFormulaSafeName = false;
    let foundZeroRollup = false;
    sheet1.eachRow((row) => {
      if (row.getCell(7).value === "'=CMD|calc" && row.getCell(8).value === "' =1+1") {
        foundFormulaSafeName = true;
      }
      if (row.getCell(1).value === 'DAILY_ROLLUP' && row.getCell(5).value === 0 && row.getCell(11).value === 'OTHER') {
        foundZeroRollup = true;
      }
    });
    assert.ok(foundFormulaSafeName, 'XLSX Sales Report neutralizes formula injection cells');
    assert.ok(foundZeroRollup, 'XLSX DAILY_ROLLUP preserves 0 orders and OTHER payment method');

    const itemSheet = wb.getWorksheet('Item Sales');
    let freeMintRevenue = null;
    itemSheet.eachRow((row, idx) => {
      if (idx <= 5) return;
      if (row.getCell(3).value === 'Free Mint Dip') {
        freeMintRevenue = Number(row.getCell(5).value);
      }
    });
    assert.equal(freeMintRevenue, 0, 'XLSX Item Sales must keep price=0 item revenue at 0 (no proportional fallback leak)');
    pass('CSV and XLSX exports preserve 0 revenue/qty/orders, label OTHER correctly, and neutralize formula payloads');

    // 4. POST /optimize-db daysOld bounds check
    const badOptRes = await fetch(`${baseUrl}/api/admin/optimize-db`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ daysOld: 0 })
    });
    assert.equal(badOptRes.status, 400);
    pass('POST /optimize-db rejects invalid daysOld bounds with 400');

    console.log(`\nALL ${passed} ANALYTICS DEEP AUDIT CHECKS PASSED!`);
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
