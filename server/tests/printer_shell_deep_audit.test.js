process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';

import { JWT_SECRET } from '../config/jwt.js';
import { initDb, query } from '../db.js';
import adminRoutes from '../routes/admin.js';
import { buildDayClosingSlipHtml } from '../../src/utils/billingHelper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    failed += 1;
  }
}

async function runAsyncTest(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    failed += 1;
  }
}

runTest('buildDayClosingSlipHtml escapes XSS payloads and coerces numeric counts', () => {
  const html = buildDayClosingSlipHtml({
    restaurant: {
      name: '<script>alert("name")</script>Bistro & Grill',
      phone: '<img src=x onerror=alert(1)>9876543210',
      currency_symbol: '<b>$</b>'
    },
    closingData: {
      date: '2026-12-02"><script>xss()</script>',
      total_orders: '<script>99</script>',
      dine_in_orders: '<img src=x>',
      takeaway_orders: 4,
      gross_sales: 2400,
      cash_sales: 1000,
      upi_sales: 1400,
      top_items: [
        { name: '<svg onload=alert(2)>Paneer Roll', quantity: 5, revenue: 750 }
      ]
    },
    actualCash: 1000,
    discrepancy: 0,
    closedBy: 'cashier" onclick="evil()',
    shiftName: "Night's <iframe src=x>",
    notes: '<script>stealCookie()</script> All ok'
  });

  assert.doesNotMatch(html, /<script>alert\(/i);
  assert.doesNotMatch(html, /<script>xss\(/i);
  assert.doesNotMatch(html, /<script>stealCookie/i);
  assert.doesNotMatch(html, /<script>99<\/script>/i);
  assert.doesNotMatch(html, /<img src=x/i);
  assert.doesNotMatch(html, /<svg onload=/i);
  assert.doesNotMatch(html, /<iframe src=x/i);
  assert.doesNotMatch(html, /<b>\$<\/b>/i);

  assert.match(html, /&lt;SCRIPT&gt;ALERT\(&quot;NAME&quot;\)&lt;\/SCRIPT&gt;BISTRO &amp; GRILL/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;9876543210/);
  assert.match(html, /&lt;b&gt;\$&lt;\/b&gt;2400\.00/);
  assert.match(html, /&lt;svg onload=alert\(2\)&gt;Paneer Roll/);
  assert.match(html, /cashier&quot; onclick=&quot;evil\(\)/);
  assert.match(html, /Night&#39;s &lt;iframe src=x&gt;/);
  assert.match(html, /&lt;script&gt;stealCookie\(\)&lt;\/script&gt; All ok/);
});

runTest('AdminDashboard escapes bill HTML, handles UPI / QR settled mode, separates test prints, and hardens modals/toasts', () => {
  const src = read('src/components/Admin/AdminDashboard.jsx');

  const getBillStart = src.indexOf('const getBillHTML = (');
  const handlePrintKotStart = src.indexOf('const handlePrintKOT = (');
  assert.ok(getBillStart !== -1 && handlePrintKotStart > getBillStart, 'Expected getBillHTML before handlePrintKOT');
  const getBillBlock = src.slice(getBillStart, handlePrintKotStart);

  assert.equal(getBillBlock.includes('${currency}'), false);
  assert.equal(getBillBlock.includes('${upiDetails.upiId}'), false);
  assert.equal(getBillBlock.includes('${upiDetails.payeeName}'), false);
  assert.equal(getBillBlock.includes('✓ PAID (${cleanPaymentMode})'), false);
  assert.equal(getBillBlock.includes('ROUND ${ord.round_number'), false);

  assert.match(getBillBlock, /\$\{escapeThermalHtml\(currency\)\}/);
  assert.match(getBillBlock, /\$\{escapeThermalHtml\(upiDetails\.upiId\)\}/);
  assert.match(getBillBlock, /\$\{escapeThermalHtml\(upiDetails\.payeeName\)\}/);
  assert.match(getBillBlock, /✓ PAID \(\$\{escapeThermalHtml\(cleanPaymentMode\)\}\)/);
  assert.match(getBillBlock, /ROUND \$\{escapeThermalHtml\(ord\.round_number \|\| \(oIdx \+ 1\)\)\}/);

  assert.match(src, /cleanModeUpper === 'UPI \/ QR'/);
  assert.match(src, /const settledOrderSnapshot = \{ \.\.\.order, is_settled: 1, payment_method: paymentMode \}/);
  assert.match(src, /handleTestPrinterOutput\(sampleBill, 'bill'\)/);
  assert.match(src, /handleTestPrinterOutput\(sampleKOT, 'kot'\)/);
  assert.match(src, /printToastTimerRef/);
  assert.match(src, /printWindow\.opener\s*=\s*null/);
  assert.match(src, /win\.opener\s*=\s*null/);
  assert.match(src, /if \(e\.key === 'Escape'\) setShowPrinterModal\(false\)/);
  assert.match(src, /if \(e\.key === 'Escape'\) setShowHelpModal\(false\)/);
  assert.match(src, /aria-label="Thermal Printer Setup & Pairing Guide"/);
  assert.match(src, /aria-label="TouchQR Owner Guide and Help Center"/);
  assert.match(src, /aria-label="Dismiss print notification"/);
});

runTest('AdminHeader portals modal/drawer, wires Ctrl+K search, handles touch/focus outside dismissal, and guards a11y', () => {
  const src = read('src/components/Admin/components/AdminHeader.jsx');

  assert.match(src, /import \{ createPortal \} from 'react-dom'/);
  assert.match(src, /createPortal\(/);
  assert.match(src, /import\s*\{\s*DESKTOP_SIDEBAR_ITEMS\s*,\s*MOBILE_DRAWER_ITEMS/);
  assert.match(src, /\(e\.ctrlKey \|\| e\.metaKey\) && e\.key\.toLowerCase\(\) === 'k'/);
  assert.match(src, /if \(showLogoutConfirm \|\| showMobileDrawer\) return/);
  assert.match(src, /aria-label="Quick navigation search"/);
  assert.match(src, /id: 'notifications'/);
  assert.match(src, /window\.open\(`\$\{window\.location\.origin\}\/\$\{encodeURIComponent\(restaurantInfo\.slug\)\}`\s*,\s*'_blank'\s*,\s*'noopener,noreferrer'\)/);
  assert.match(src, /document\.addEventListener\('mousedown'\s*,\s*handlePointerDown\)/);
  assert.match(src, /document\.addEventListener\('touchstart'\s*,\s*handlePointerDown\)/);
  assert.match(src, /document\.addEventListener\('focusin'\s*,\s*handleFocusIn\)/);
  assert.match(src, /aria-haspopup="menu"/);
  assert.match(src, /aria-label="Confirm Logout"/);
  assert.match(src, /aria-label="Mobile Admin Navigation"/);
  assert.match(src, /mobileLogoFailed/);
});

runTest('DayClosingModal, AdminDrawer, AdminSidebar, and AdminBottomNavigation shell invariants hold', () => {
  const dcm = read('src/components/Admin/DayClosingModal.jsx');
  assert.match(dcm, /printWindow\.opener\s*=\s*null/);
  assert.match(dcm, /window\.open\(url\s*,\s*'_blank'\s*,\s*'noopener,noreferrer'\)/);
  assert.equal(/\balert\(/.test(dcm), false);
  assert.match(dcm, /loadSeqRef/);
  assert.match(dcm, /if \(e\.target\?\.tagName === 'SELECT'\) return/);
  assert.match(dcm, /String\(actualCashInput\)\.trim\(\) === ''\s*\?\s*0/);
  assert.match(dcm, /disabled=\{submitting\}/);

  const drawer = read('src/components/Admin/components/AdminDrawer.jsx');
  assert.match(drawer, /if \(!isOpen\) return;/);
  assert.match(drawer, /onCloseRef\.current/);

  const sidebar = read('src/components/Admin/components/AdminSidebar.jsx');
  assert.match(sidebar, /aria-current=\{isActive \? 'page' : undefined\}/);
  assert.match(sidebar, /role="button"[\s\S]{0,120}tabIndex=\{0\}/);

  const bottomNav = read('src/components/Admin/components/AdminBottomNavigation.jsx');
  assert.match(bottomNav, /analyticsEnabled = true/);
  assert.match(bottomNav, /ordersEnabled = true/);
  assert.match(bottomNav, /aria-current=\{isActive \? 'page' : undefined\}/);
});

(async () => {
  await initDb();
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);

  let server;
  try {
    await query(
      `INSERT INTO restaurants (name, slug, business_type, plan_tier, plan_price, active, trial_ends_at, plan_expires_at, printer_mode, auto_print_kot, printer_paper_width)
       VALUES ('Printer Test Basic', 'printer-basic-test', 'restaurant', 'basic', 499, 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z', 'single', 1, '58mm')`
    );
    const [basicResto] = await query('SELECT id FROM restaurants WHERE slug = $1', ['printer-basic-test']);

    await query(
      `INSERT INTO restaurants (name, slug, business_type, plan_tier, plan_price, active, trial_ends_at, plan_expires_at, printer_mode)
       VALUES ('Printer Test VIP', 'printer-vip-test', 'restaurant', 'enterprise', 2499, 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z', 'dual')`
    );
    const [entResto] = await query('SELECT id FROM restaurants WHERE slug = $1', ['printer-vip-test']);

    await query(
      `INSERT INTO orders (restaurant_id, table_number, customer_name, total_amount, items, status)
       VALUES ($1, 'T1', 'Guest', 150, '[{"name":"Chai","quantity":1,"price":150}]', 'confirmed')`,
      [entResto.id]
    );
    const [ord] = await query('SELECT id FROM orders WHERE restaurant_id = $1', [entResto.id]);

    const basicToken = jwt.sign({ restaurant_id: basicResto.id, role: 'restaurant_admin', username: 'basicadm' }, JWT_SECRET);
    const entToken = jwt.sign({ restaurant_id: entResto.id, role: 'restaurant_admin', username: 'entadm' }, JWT_SECRET);

    server = app.listen(0);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    await runAsyncTest('PUT /api/admin/printers preserves omitted fields, coerces string booleans, and blocks kitchen role on basic tier', async () => {
      const blocked = await fetch(`${baseUrl}/api/admin/printers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({ printers: [{ role: 'kitchen', name: 'KOT', active: '1' }] })
      });
      assert.equal(blocked.status, 403);

      const saved = await fetch(`${baseUrl}/api/admin/printers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({
          printers: [{ role: 'single', name: 'Counter', connection_type: 'browser_dialog', active: 'false', auto_print_kot: '0' }]
        })
      });
      assert.equal(saved.status, 200);

      const getRes = await fetch(`${baseUrl}/api/admin/printers`, {
        headers: { Authorization: `Bearer ${basicToken}` }
      });
      const getData = await getRes.json();
      assert.equal(Number(getData.auto_print_kot), 1);
      assert.equal(getData.printer_paper_width, '58mm');
      assert.equal(Number(getData.printers[0].active), 0);
      assert.equal(Number(getData.printers[0].auto_print_kot), 0);
    });

    await runAsyncTest('POST /api/admin/printers/test and /api/admin/print/log enforce validation, plan gates, and round bounds', async () => {
      const badTestRole = await fetch(`${baseUrl}/api/admin/printers/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ role: 'invalid_role' })
      });
      assert.equal(badTestRole.status, 400);

      const basicDualTest = await fetch(`${baseUrl}/api/admin/printers/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({ role: 'kitchen' })
      });
      assert.equal(basicDualTest.status, 403);

      const emptyLog = await fetch(`${baseUrl}/api/admin/print/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` }
      });
      assert.equal(emptyLog.status, 400);

      const log1 = await fetch(`${baseUrl}/api/admin/print/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ order_id: ord.id, print_type: 'kot', round_number: 999999999999 })
      });
      const log1Data = await log1.json();
      assert.equal(log1.status, 200);
      assert.equal(log1Data.is_reprint, 0);

      const log2 = await fetch(`${baseUrl}/api/admin/print/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ order_id: ord.id, print_type: 'kot' })
      });
      const log2Data = await log2.json();
      assert.equal(log2.status, 200);
      assert.equal(log2Data.is_reprint, 1);
    });

    await runAsyncTest('POST /api/admin/day-closing/submit rejects invalid closing_date and non-finite/negative cash', async () => {
      const badDate = await fetch(`${baseUrl}/api/admin/day-closing/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ closing_date: 'not-a-date', actual_cash_counted: 100 })
      });
      assert.equal(badDate.status, 400);

      const badCash = await fetch(`${baseUrl}/api/admin/day-closing/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ closing_date: '2026-12-02', actual_cash_counted: -5 })
      });
      assert.equal(badCash.status, 400);
    });
  } finally {
    if (server) server.close();
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
})();
