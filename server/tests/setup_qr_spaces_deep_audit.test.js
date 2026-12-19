import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const tempDbPath = path.join(os.tmpdir(), `touchqr_setup_spaces_audit_${Date.now()}.db`);
process.env.TEST_DATABASE_URL = `sqlite:${tempDbPath}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const {
  normalizeSpaceNumber,
  normalizeSpaceType,
  resolveRequestSpaceType,
  verifyQrToken
} = await import('../utils/qrSecurity.js');
const {
  normalizeSpaceNumber: clientNormalizeSpaceNumber,
  normalizeSpaceType: clientNormalizeSpaceType
} = await import('../../src/utils/qrSecurity.js');
const {
  resolveBusinessProfile,
  getSpaceConfig,
  BUSINESS_TYPE_ALIASES
} = await import('../../src/utils/businessTaxonomy.js');
const {
  resolveBusinessProfile: backendResolveBusinessProfile,
  getSpaceConfig: backendGetSpaceConfig
} = await import('../config/businessTaxonomy.js');
const {
  buildStandeeCardHtml,
  generateStandeePrintDocument
} = await import('../../src/utils/standeeTemplates.js');

const JWT_SECRET = process.env.JWT_SECRET || 'touchqr_ultra_secure_jwt_secret_dev_2026';

test('Setup, Multi-Vertical Spaces & QR Security Deep Audit Suite', async (t) => {
  await initDb();

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api', apiRoutes);

  let server;
  let baseUrl;

  try {
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const ts = Date.now();
    const passHash = await bcrypt.hash('TestPass123!', 10);

    // Ensure basic plan exists with locked flags for VIP parity & validation tests
    await query(
      `INSERT INTO saas_plans (key, name, price, max_tables, tables_enabled, kds_enabled, watermark_removal_enabled, custom_domain_enabled, dual_printer_enabled, gst_invoice_enabled, order_retention_days, max_screens, screens_enabled, max_seats, seats_enabled)
       VALUES ('basic', 'Basic', 499, 10, 1, 0, 0, 0, 0, 0, 30, 1, 1, 20, 1)
       ON CONFLICT (key) DO UPDATE SET kds_enabled = 0, watermark_removal_enabled = 0, custom_domain_enabled = 0, dual_printer_enabled = 0, gst_invoice_enabled = 0, order_retention_days = 30`
    );
    await query(
      `INSERT INTO saas_plans (key, name, price, max_screens, screens_enabled, max_seats, seats_enabled)
       VALUES ('cinema_basic', 'Cinema Basic', 999, 1, 1, 10, 1)
       ON CONFLICT (key) DO UPDATE SET max_screens = 1, screens_enabled = 1, max_seats = 10, seats_enabled = 1`
    );

    // 1. Complimentary VIP tenant running on basic tier key
    const vipRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, subscription_type, mandate_status,
        plan_price, active, qr_secret, total_tables, trial_ends_at, plan_expires_at
      ) VALUES (
        'VIP Complimentary Palace', $1, 'restaurant', 'dine_in', 'basic', 'complimentary', 'complimentary',
        0, 1, 'vip_comp_secret_01', 10, '2035-01-01T00:00:00Z', '2035-01-01T00:00:00Z'
      ) RETURNING id
    `, [`vip-comp-${ts}`]);
    const vipId = vipRes[0]?.id || vipRes.lastInsertRowid;
    const vipAdminUser = `vip_admin_${ts}`;
    const vipAdminIns = await query(
      'INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [vipId, vipAdminUser, passHash, 'restaurant_admin']
    );
    const vipAdminId = vipAdminIns[0]?.id || vipAdminIns.lastInsertRowid;
    const vipToken = jwt.sign({ id: vipAdminId, restaurant_id: vipId, username: vipAdminUser, role: 'restaurant_admin' }, JWT_SECRET);

    // 2. Cinema tenant with max_screens = 1
    const cinemaRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier,
        plan_price, active, qr_secret, total_screens, total_seats, trial_ends_at, plan_expires_at
      ) VALUES (
        'Galaxy Multiplex', $1, 'cinema_theatre', 'cinema', 'cinema_basic',
        999, 1, 'cinema_secret_02', 1, 0, '2035-01-01T00:00:00Z', '2035-01-01T00:00:00Z'
      ) RETURNING id
    `, [`galaxy-cinema-${ts}`]);
    const cinemaId = cinemaRes[0]?.id || cinemaRes.lastInsertRowid;
    const cinemaToken = jwt.sign({ id: 902, restaurant_id: cinemaId, username: `cinema_admin_${ts}`, role: 'restaurant_admin' }, JWT_SECRET);

    await t.test('1. QR normalization & space type resolution handle counter:counter, S1_A_5, emoji & shorthands', () => {
      const pairs = [
        ['counter:counter', 'COUNTER'],
        ['COUNTER', 'COUNTER'],
        ['VIP Lounge 2', '2'],
        ['Hotel Room 101', '101'],
        ['Private Cabin 3', '3'],
        ['T-4', '4'],
        ['T-Lounge', 'T-Lounge'],
        ['S1_A_5', 'S1-A-5'],
        ['🎬 S1_A_5', 'S1-A-5'],
        ['Seattle', 'Seattle']
      ];
      for (const [input, expected] of pairs) {
        assert.equal(normalizeSpaceNumber(input), expected, `Server normalizeSpaceNumber failed for "${input}"`);
        assert.equal(clientNormalizeSpaceNumber(input), expected, `Client normalizeSpaceNumber failed for "${input}"`);
      }

      assert.equal(normalizeSpaceType('table'), clientNormalizeSpaceType('table'));
      assert.equal(resolveRequestSpaceType('', 'S1_A_5', {}), 'cinema_seat');
      assert.equal(resolveRequestSpaceType('', 'Screen 1 - Row A - Seat 12', {}), 'cinema_seat');
    });

    await t.test('2. Bare ?counter query param resolves to counter space on /api/menu-bundle', async () => {
      const res = await fetch(`${baseUrl}/api/menu-bundle?slug=vip-comp-${ts}&counter&scan=1`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.info?.slug, `vip-comp-${ts}`);
      let scanRows = [];
      for (let i = 0; i < 30; i += 1) {
        scanRows = await query(
          'SELECT space_type, table_number FROM qr_scan_events WHERE restaurant_id = $1 ORDER BY id DESC LIMIT 1',
          [vipId]
        );
        if (scanRows.length > 0) break;
        await new Promise(r => setTimeout(r, 20));
      }
      assert.equal(scanRows[0]?.space_type, 'counter');
      assert.equal(scanRows[0]?.table_number, 'COUNTER');
    });

    await t.test('3. PUT /api/admin/change-credentials issues fresh JWT & validates username', async () => {
      const badPassRes = await fetch(`${baseUrl}/api/admin/change-credentials`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ currentPassword: 'WrongPassword!', newUsername: `renamed_${ts}` })
      });
      assert.equal(badPassRes.status, 400);

      const newUsername = `renamed_${ts}`;
      const okRes = await fetch(`${baseUrl}/api/admin/change-credentials`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ currentPassword: 'TestPass123!', newUsername })
      });
      assert.equal(okRes.status, 200);
      const okData = await okRes.json();
      assert.equal(okData.success, true);
      assert.equal(okData.username, newUsername);
      assert.ok(okData.token && okData.token.length > 20, 'Expected rotated JWT token');
      const decoded = jwt.verify(okData.token, JWT_SECRET);
      assert.equal(decoded.username, newUsername);
    });

    await t.test('4. Complimentary VIP gets full entitlement parity across subscription-status & settings', async () => {
      const subRes = await fetch(`${baseUrl}/api/admin/subscription-status`, {
        headers: { Authorization: `Bearer ${vipToken}` }
      });
      assert.equal(subRes.status, 200);
      const subData = await subRes.json();
      assert.equal(subData.is_complimentary, true);
      assert.equal(subData.permissions.max_rooms, 9999);
      assert.equal(subData.permissions.max_screens, 9999);
      assert.equal(subData.permissions.max_seats, 9999);
      assert.equal(subData.permissions.allowed_themes, 'ALL');
      assert.equal(subData.permissions.kds_enabled, true);
      assert.equal(subData.permissions.watermark_removal_enabled, false);
      assert.equal(subData.permissions.custom_domain_enabled, false);
      assert.equal(subData.permissions.dual_printer_enabled, true);
      assert.equal(subData.permissions.gst_invoice_enabled, true);
      assert.equal(subData.permissions.analytics_export_enabled, true);

      const infoRes = await fetch(`${baseUrl}/api/info?slug=vip-comp-${ts}`);
      assert.equal(infoRes.status, 200);
      const infoData = await infoRes.json();
      assert.equal(infoData.is_complimentary, true);
      assert.equal(infoData.watermark_removal_enabled, false);
      assert.equal(infoData.analytics_export_enabled, true);
      assert.equal(infoData.gst_invoice_enabled, true);
      assert.equal(infoData.kds_enabled, true);
      assert.equal(infoData.custom_domain_enabled, false);
      assert.equal(infoData.dual_printer_enabled, true);
    });

    await t.test('5. PUT /api/admin/settings strict validation & SSRF / R2 / empty currency parity', async () => {
      const emptyTablesRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ total_tables: '' })
      });
      assert.equal(emptyTablesRes.status, 400);

      const boolTablesRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ total_tables: true })
      });
      assert.equal(boolTablesRes.status, 400);

      const badUpiTypeRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ upi_id: { bad: 1 } })
      });
      assert.equal(badUpiTypeRes.status, 400);

      const badEmailTypeRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ owner_email: 12345 })
      });
      assert.equal(badEmailTypeRes.status, 400);

      const badFiltersRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ filters_visibility: '{not-valid-json' })
      });
      assert.equal(badFiltersRes.status, 400);

      const upperSsrfRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ logo: 'HTTP://127.0.0.1/secret.png' })
      });
      assert.equal(upperSsrfRes.status, 400);

      const r2LogoSave = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({
          logo: 'HTTPS://pub-demo.r2.dev/restaurants/1/logos/brand.webp?sig=ignored',
          currency_symbol: ''
        })
      });
      assert.equal(r2LogoSave.status, 200);

      const getSettings = await fetch(`${baseUrl}/api/admin/settings`, {
        headers: { Authorization: `Bearer ${vipToken}` }
      });
      const settingsData = await getSettings.json();
      assert.equal(settingsData.logo, '/api/r2-proxy/restaurants/1/logos/brand.webp');
      assert.equal(settingsData.currency_symbol, '');
    });

    await t.test('6. POST /api/admin/qr/generate rejects empty spaces array & signs single/batch cleanly', async () => {
      const emptyBatchRes = await fetch(`${baseUrl}/api/admin/qr/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ spaces: [] })
      });
      assert.equal(emptyBatchRes.status, 400);

      const counterRes = await fetch(`${baseUrl}/api/admin/qr/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({ space_type: 'counter', space_number: 'counter:counter' })
      });
      assert.equal(counterRes.status, 200);
      const counterData = await counterRes.json();
      assert.equal(counterData.canonical_space_type, 'counter');
      assert.equal(counterData.canonical_space_number, 'COUNTER');
      assert.ok(verifyQrToken(`vip-comp-${ts}`, 'counter', 'COUNTER', 'vip_comp_secret_01', counterData.token).valid);

      const batchRes = await fetch(`${baseUrl}/api/admin/qr/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vipToken}` },
        body: JSON.stringify({
          spaces: [
            { space_type: 'table', space_number: '1' },
            { space_type: 'counter', space_number: 'counter:counter' }
          ]
        })
      });
      assert.equal(batchRes.status, 200);
      const batchData = await batchRes.json();
      assert.equal(Array.isArray(batchData.items), true);
      assert.equal(batchData.items.length, 2);
      assert.ok(verifyQrToken(`vip-comp-${ts}`, 'table', '1', 'vip_comp_secret_01', batchData.items[0].token).valid);
      assert.ok(verifyQrToken(`vip-comp-${ts}`, 'counter', 'COUNTER', 'vip_comp_secret_01', batchData.items[1].token).valid);
    });

    await t.test('7. Cinema screens & seats enforce reactivation quota, row validation, and active-order deletion guard', async () => {
      const scr1Res = await fetch(`${baseUrl}/api/admin/cinema/screens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ screen_number: 1, name: 'Audi 1' })
      });
      assert.equal(scr1Res.status, 200);
      const scr1 = (await scr1Res.json()).screen;

      // Deactivate screen 1 so a second screen can be created within max_screens = 1
      const deactRes = await fetch(`${baseUrl}/api/admin/cinema/screens/${scr1.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ active: false })
      });
      assert.equal(deactRes.status, 200);

      const scr2Res = await fetch(`${baseUrl}/api/admin/cinema/screens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ screen_number: 2, name: 'Audi 2' })
      });
      assert.equal(scr2Res.status, 200);
      const scr2 = (await scr2Res.json()).screen;

      // Attempt to reactivate Screen 1 while Screen 2 occupies max_screens = 1 -> 403 plan_limit_reached
      const reactRes = await fetch(`${baseUrl}/api/admin/cinema/screens/${scr1.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ active: true })
      });
      assert.equal(reactRes.status, 403);

      // Invalid row label rejected with 400
      const badRowRes = await fetch(`${baseUrl}/api/admin/cinema/seats/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ screen_id: scr2.id, row_label: 'A;--', seat_start: 1, seat_end: 2 })
      });
      assert.equal(badRowRes.status, 400);

      const goodSeatsRes = await fetch(`${baseUrl}/api/admin/cinema/seats/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ screen_id: scr2.id, row_label: 'A', seat_start: 1, seat_end: 2 })
      });
      assert.equal(goodSeatsRes.status, 200);

      const seatsListRes = await fetch(`${baseUrl}/api/admin/cinema/seats?screen_id=${scr2.id}`, {
        headers: { Authorization: `Bearer ${cinemaToken}` }
      });
      const seatsList = (await seatsListRes.json()).seats;
      const seatA1 = seatsList.find(s => Number(s.seat_number) === 1);
      assert.ok(seatA1);

      // Seed active unsettled order on S2-A-1 -> deleting seat or screen must return 409
      await query(
        `INSERT INTO orders (restaurant_id, table_number, items, total_amount, status, is_settled)
         VALUES ($1, 'S2-A-1', '[]', 180, 'pending', 0)`,
        [cinemaId]
      );

      const delSeatBlocked = await fetch(`${baseUrl}/api/admin/cinema/seats/${seatA1.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cinemaToken}` }
      });
      assert.equal(delSeatBlocked.status, 409);

      const delScreenBlocked = await fetch(`${baseUrl}/api/admin/cinema/screens/${scr2.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cinemaToken}` }
      });
      assert.equal(delScreenBlocked.status, 409);

      const deactScreenBlocked = await fetch(`${baseUrl}/api/admin/cinema/screens/${scr2.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cinemaToken}` },
        body: JSON.stringify({ active: false })
      });
      assert.equal(deactScreenBlocked.status, 409);

      const screensListRes = await fetch(`${baseUrl}/api/admin/cinema/screens`, {
        headers: { Authorization: `Bearer ${cinemaToken}` }
      });
      const screensData = await screensListRes.json();
      const s2Row = screensData.screens.find(s => s.id === scr2.id);
      assert.equal(typeof s2Row.seat_count, 'number');
      assert.equal(s2Row.seat_count, 2);
    });

    await t.test('8. Business Taxonomy & Standee Template safety fixes', () => {
      assert.notEqual(BUSINESS_TYPE_ALIASES.bakery_confectionery, 'restaurant');
      assert.notEqual(BUSINESS_TYPE_ALIASES.sweet_shop, 'restaurant');
      assert.notEqual(BUSINESS_TYPE_ALIASES.fast_food_qsr, 'restaurant');

      const hotelFallbackFe = resolveBusinessProfile({ business_type: null, service_model: 'hotel', resto_type: 'veg_nonveg' });
      const hotelFallbackBe = backendResolveBusinessProfile({ business_type: null, service_model: 'hotel', resto_type: 'veg_nonveg' });
      assert.equal(hotelFallbackFe.service_model, 'hotel');
      assert.equal(hotelFallbackFe.business_type, 'hotel_resort');
      assert.equal(hotelFallbackBe.service_model, 'hotel');
      assert.equal(hotelFallbackBe.business_type, 'hotel_resort');

      assert.equal(getSpaceConfig('counter').id, 'counter');
      assert.equal(backendGetSpaceConfig('counter').param, 'counter');

      const html = buildStandeeCardHtml({
        space: null,
        restaurant: { name: 'Cafe <Test>' },
        qrDataUrl: 'data:image/png;base64,"onload=alert(1)'
      });
      assert.ok(!html.includes('"onload=alert(1)'), 'qrDataUrl quote must be escaped');
      assert.ok(html.includes('&quot;onload=alert(1)'));

      const printDoc = generateStandeePrintDocument({ restaurant: null, cards: null });
      assert.ok(typeof printDoc === 'string' && printDoc.includes('<!DOCTYPE html>'));
    });

    await t.test('9. Frontend SetupView, QrGeneratorView, LocationPickerModal, AdminDashboard invariants', () => {
      const setupCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/SetupView.jsx'), 'utf8');
      const qrCodeView = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/QrGeneratorView.jsx'), 'utf8');
      const pickerCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Common/LocationPickerModal.jsx'), 'utf8');
      const dashCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');

      assert.ok(setupCode.includes('table-verification-mode-select'), 'SetupView must render table verification mode select');
      assert.ok(setupCode.includes('staff-verification-timeout-input'), 'SetupView must render staff timeout input');
      assert.ok(setupCode.includes('profile-total-rooms-input'), 'SetupView must render hotel total_rooms input');
      assert.ok(setupCode.includes('escapeSetupHtml'), 'SetupView must escape dynamic HTML strings');
      assert.ok(setupCode.includes('isSetupFlagOn'), 'SetupView must normalize string/int boolean flags');
      assert.ok(setupCode.includes("NONE: ''"), 'Menu prefs must preserve empty currency symbol');
      assert.ok(setupCode.includes("'noopener,noreferrer'"), 'Popup print fallback must pass noopener,noreferrer');
      assert.ok(setupCode.includes('syncPrintersToServer'), 'Drawer 2 devices must sync printers to /api/admin/printers');
      assert.ok(setupCode.includes('buildLocationSnapshot'), 'Location snapshot must cover table_verification_mode & timeout');
      assert.ok(setupCode.includes('Click Save to persist profile changes'), 'Logo upload must not immediately overwrite unsaved form state');

      assert.ok(qrCodeView.includes("onBackToSetup('cinema')"), 'Empty Cinema CTA must navigate to Cinema setup');
      assert.ok(qrCodeView.includes("activeSpace.spaceType !== 'counter'"), 'Counter must not show Delete Space');
      assert.ok(qrCodeView.includes('rotateConfirmOpen'), 'QrGeneratorView must use non-blocking Rotate Secret modal');
      assert.ok(qrCodeView.includes('rotateError'), 'Rotate Secret modal must display inline errors');
      assert.ok(qrCodeView.includes('hasUserPickedDesignRef'), 'QrGeneratorView must track manual design choice before applying vertical defaults');

      assert.ok(pickerCode.includes('wasOpenRef'), 'LocationPickerModal must guard against prop reset while open');
      assert.ok(pickerCode.includes('const handleConfirmSave = async () =>'), 'LocationPickerModal must await async onSave');
      assert.ok(pickerCode.includes('Custom Radius'), 'LocationPickerModal radius dropdown must include custom radius option');

      assert.ok(dashCode.includes('restoreDeleteCache'), 'AdminDashboard must roll back localStorage cache on failed space delete');
      assert.ok(dashCode.includes('writeInactiveCache'), 'AdminDashboard must roll back localStorage cache on failed space toggle');
      assert.ok(dashCode.includes('settingsFormRef'), 'AdminDashboard must use settingsFormRef for synchronous space mutations');
    });

    await t.test('10. Non-VIP seeded plans keep TouchQR watermark visible by default until SuperAdmin enables removal', async () => {
      const plansRes = await fetch(`${baseUrl}/api/plans`);
      assert.equal(plansRes.status, 200);
      const plans = await plansRes.json();
      const cinemaBasic = plans.find((p) => p.key === 'cinema_basic');
      assert.ok(cinemaBasic, 'Expected seeded cinema_basic plan');
      assert.equal(cinemaBasic.watermark_removal_enabled, false, 'cinema_basic must show Powered by TouchQR by default');

      const paidRes = await query(`
        INSERT INTO restaurants (
          name, slug, business_type, service_model, plan_tier, subscription_type, mandate_status,
          plan_price, active, qr_secret, total_screens, total_seats, trial_ends_at, plan_expires_at
        ) VALUES (
          'Cineplex Default Watermark', $1, 'cinema_theatre', 'cinema', 'cinema_basic', 'TRIAL', 'pending',
          1499, 1, 'cine_wm_secret_01', 1, 10, '2035-01-01T00:00:00Z', '2035-01-01T00:00:00Z'
        ) RETURNING id
      `, [`cine-wm-${ts}`]);
      assert.ok(paidRes[0]?.id || paidRes.lastInsertRowid);

      const wmInfoRes = await fetch(`${baseUrl}/api/info?slug=cine-wm-${ts}`);
      assert.equal(wmInfoRes.status, 200);
      const wmInfo = await wmInfoRes.json();
      assert.equal(wmInfo.watermark_removal_enabled, false);
      assert.equal(wmInfo.permissions.watermark_removal_enabled, false);
    });
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    try {
      for (const suffix of ['', '-wal', '-shm']) {
        const f = `${tempDbPath}${suffix}`;
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
    } catch (_) {}
  }
});
