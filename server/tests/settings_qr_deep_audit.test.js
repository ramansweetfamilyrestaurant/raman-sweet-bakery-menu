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

const tempDbPath = path.join(os.tmpdir(), `touchqr_settings_qr_audit_${Date.now()}.db`);
process.env.TEST_DATABASE_URL = `sqlite:${tempDbPath}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query, deleteImageRecordFromDb } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const {
  generateHmacQrToken,
  verifyQrToken,
  normalizeSpaceType,
  normalizeSpaceNumber,
  validateSpaceCapacity
} = await import('../utils/qrSecurity.js');
const {
  normalizeSpaceNumber: clientNormalizeSpaceNumber,
  normalizeSpaceType: clientNormalizeSpaceType
} = await import('../../src/utils/qrSecurity.js');
const {
  parseCustomerSpaceFromLocation
} = await import('../../src/utils/customerHelpers.js');
const {
  buildStandeeCardHtml
} = await import('../../src/utils/standeeTemplates.js');
const {
  resolveEffectiveVerificationPolicy,
  VERIFICATION_MODES
} = await import('../utils/presenceVerification.js');

const JWT_SECRET = process.env.JWT_SECRET || 'touchqr_ultra_secure_jwt_secret_dev_2026';

test('Settings & QR Deep Audit Regression Suite', async (t) => {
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

    const adminPassHash = await bcrypt.hash('TestPass123!', 10);

    // Seed Enterprise tenant (with GPS), Pro tenant (with Counter NULL & QR_ONLY), Basic tenant
    const entRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, kds_pin_hash, kds_screen_enabled,
        latitude, longitude, max_distance_meters, location_initialized,
        total_tables, total_cabins, table_verification_mode,
        trial_ends_at, plan_expires_at
      ) VALUES (
        'Enterprise Bistro', $1, 'restaurant', 'dine_in', 'enterprise', 1999, 1,
        'ent_secret_0001', $2, 1,
        26.6501, 86.5801, 100, 1,
        8, 2, 'GPS_WITH_STAFF_FALLBACK',
        '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      ) RETURNING id
    `, [`audit-ent-${ts}`, adminPassHash]);
    const entId = entRes[0]?.id || entRes.lastInsertRowid;
    const entToken = jwt.sign({ id: 701, restaurant_id: entId, username: `ent_admin_${ts}`, role: 'restaurant_admin' }, JWT_SECRET);

    await query(
      'INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4)',
      [entId, `ent_admin_${ts}`, adminPassHash, 'restaurant_admin']
    );

    const qrOnlyRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, latitude, longitude, location_initialized,
        total_tables, counter_ordering_enabled, table_verification_mode,
        trial_ends_at, plan_expires_at
      ) VALUES (
        'QR Only Lounge', $1, 'restaurant', 'dine_in', 'pro', 999, 1,
        'qronly_secret_0002', 26.6501, 86.5801, 1,
        6, NULL, 'QR_ONLY',
        '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      ) RETURNING id
    `, [`audit-qronly-${ts}`]);
    const qrOnlyId = qrOnlyRes[0]?.id || qrOnlyRes.lastInsertRowid;

    const staffOnlyRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, latitude, longitude, location_initialized,
        total_tables, table_verification_mode,
        trial_ends_at, plan_expires_at
      ) VALUES (
        'Staff Only Cafe', $1, 'restaurant', 'dine_in', 'enterprise', 1999, 1,
        'staffonly_secret_0003', 26.6501, 86.5801, 1,
        6, 'STAFF_ONLY',
        '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      ) RETURNING id
    `, [`audit-staffonly-${ts}`]);
    const staffOnlyId = staffOnlyRes[0]?.id || staffOnlyRes.lastInsertRowid;

    const gpsOnlyRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, latitude, longitude, location_initialized,
        total_tables, table_verification_mode,
        trial_ends_at, plan_expires_at
      ) VALUES (
        'GPS Only Grill', $1, 'restaurant', 'dine_in', 'enterprise', 1999, 1,
        'gpsonly_secret_0004', 26.6501, 86.5801, 1,
        6, 'GPS_ONLY',
        '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      ) RETURNING id
    `, [`audit-gpsonly-${ts}`]);
    const gpsOnlyId = gpsOnlyRes[0]?.id || gpsOnlyRes.lastInsertRowid;

    const basicRes = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, total_tables, trial_ends_at, plan_expires_at
      ) VALUES (
        'Basic Stall', $1, 'restaurant', 'dine_in', 'basic', 499, 1,
        'basic_secret_0005', 4, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      ) RETURNING id
    `, [`audit-basic-${ts}`]);
    const basicId = basicRes[0]?.id || basicRes.lastInsertRowid;
    const basicToken = jwt.sign({ id: 702, restaurant_id: basicId, username: `basic_admin_${ts}`, role: 'restaurant_admin' }, JWT_SECRET);

    await t.test('1. Login strips qr_secret & kds_pin_hash; GET /settings strips previous_qr_secret', async () => {
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `ent_admin_${ts}`, password: 'TestPass123!' })
      });
      assert.equal(loginRes.status, 200);
      const loginData = await loginRes.json();
      assert.equal(loginData.restaurant.qr_secret, undefined);
      assert.equal(loginData.restaurant.kds_pin_hash, undefined);
      assert.equal(loginData.restaurant.previous_qr_secret, undefined);

      const settingsRes = await fetch(`${baseUrl}/api/admin/settings`, {
        headers: { Authorization: `Bearer ${entToken}` }
      });
      assert.equal(settingsRes.status, 200);
      const settingsData = await settingsRes.json();
      assert.equal(settingsData.qr_secret, undefined);
      assert.equal(settingsData.kds_pin_hash, undefined);
      assert.equal(settingsData.previous_qr_secret, undefined);
    });

    await t.test('2. SSRF external logo block + strict domain & coordinates validation', async () => {
      const ssrfRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ logo: 'http://127.0.0.1:8080/internal-secret.png' })
      });
      assert.equal(ssrfRes.status, 400);

      await query('UPDATE restaurants SET custom_domain_enabled = 1 WHERE id = $1', [entId]);

      const badDomainRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ custom_domain: 'spoof.touchqr.in' })
      });
      assert.equal(badDomainRes.status, 400);

      const badLatRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ latitude: 95, longitude: 86.58 })
      });
      assert.equal(badLatRes.status, 400);

      const badDistRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ max_distance_meters: 2 })
      });
      assert.equal(badDistRes.status, 400);

      const badUpiRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ upi_id: 'invalid@' })
      });
      assert.equal(badUpiRes.status, 400);

      const badGstinRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ gstin_number: 'BADGST' })
      });
      assert.equal(badGstinRes.status, 400);
    });

    await t.test('3. KDS plan lock, retention limit, printer validation & standee preference persistence', async () => {
      await query("UPDATE saas_plans SET kds_enabled = 0, order_retention_days = 30 WHERE LOWER(key) = 'basic'");

      const lockKdsRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({ kds_pin: '1234' })
      });
      assert.equal(lockKdsRes.status, 403);

      const lockRetRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({ order_retention_days: 120 })
      });
      assert.equal(lockRetRes.status, 403);

      const badRolePrinterRes = await fetch(`${baseUrl}/api/admin/printers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({
          printer_mode: 'single',
          printers: [{ role: 'invalid_role', name: 'X' }]
        })
      });
      assert.equal(badRolePrinterRes.status, 400);

      const standeePrefRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({
          standee_theme: 'hotel_sapphire',
          standee_frame: 'tent_card',
          standee_qr_color: '#1E3A8A',
          standee_qr_logo_mode: 'business',
          standee_show_reassurance: false,
          standee_print_layout: 4,
          inactive_spaces: ['Table 05']
        })
      });
      assert.equal(standeePrefRes.status, 200);

      const infoRes = await fetch(`${baseUrl}/api/info?slug=audit-ent-${ts}`);
      const info = await infoRes.json();
      assert.equal(info.standee_theme, 'hotel_sapphire');
      assert.equal(info.standee_frame, 'tent_card');
      assert.equal(info.standee_qr_color, '#1E3A8A');
      assert.equal(info.standee_qr_logo_mode, 'business');
      assert.equal(info.standee_show_reassurance, false);
      assert.equal(info.standee_print_layout, 4);
      assert.equal(info.inactive_spaces, '5');

      const pausedToken = generateHmacQrToken(`audit-ent-${ts}`, 'table', '5', 'ent_secret_0001');
      const pausedRes = await fetch(`${baseUrl}/api/orders/verify-location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `audit-ent-${ts}`,
          table_number: '5',
          space_type: 'table',
          table_token: pausedToken,
          latitude: 26.6501,
          longitude: 86.5801
        })
      });
      assert.equal(pausedRes.status, 403);
      const pausedData = await pausedRes.json();
      assert.equal(pausedData.error, 'space_inactive');
    });

    await t.test('4. Reducing space capacity blocked while unsettled active orders exist on removed space', async () => {
      await query(
        "INSERT INTO orders (restaurant_id, table_number, items, total_amount, status, is_settled) VALUES ($1, 'Table 7', '[]', 200, 'pending', 0)",
        [entId]
      );
      const shrinkRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ total_tables: 4 })
      });
      assert.equal(shrinkRes.status, 409);
      const shrinkData = await shrinkRes.json();
      assert.equal(shrinkData.error, 'active_orders_exist');
    });

    await t.test('5. Table verification mode (QR_ONLY, STAFF_ONLY, GPS_ONLY) & Counter opt-in on verify-location', async () => {
      // Direct Table verify-location on Pro plan (direct_ordering_enabled=0) is blocked with 403 ordering_disabled,
      // while Counter with counter_ordering_enabled = NULL (strict opt-in) is rejected (400) until explicitly enabled (1 -> 200)
      const proTableQrToken = generateHmacQrToken(`audit-qronly-${ts}`, 'table', '1', 'qronly_secret_0002');
      const proTableVerifyRes = await fetch(`${baseUrl}/api/orders/verify-location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `audit-qronly-${ts}`,
          table_number: '1',
          space_type: 'table',
          table_token: proTableQrToken,
          latitude: 0,
          longitude: 0
        })
      });
      assert.equal(proTableVerifyRes.status, 403);
      const proTableVerifyData = await proTableVerifyRes.json();
      assert.equal(proTableVerifyData.error, 'ordering_disabled');

      const counterQrToken = generateHmacQrToken(`audit-qronly-${ts}`, 'counter', 'COUNTER', 'qronly_secret_0002');
      const counterBlockedRes = await fetch(`${baseUrl}/api/orders/verify-location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `audit-qronly-${ts}`,
          table_number: 'COUNTER',
          space_type: 'counter',
          table_token: counterQrToken,
          latitude: 0,
          longitude: 0
        })
      });
      assert.equal(counterBlockedRes.status, 400);

      // QR_ONLY even with GPS coordinates configured issues signed QR presence token (on Enterprise plan with direct ordering)
      const entQrSlug = `audit-qronly-ent-${ts}`;
      await query(`
        INSERT INTO restaurants (
          name, slug, business_type, service_model, plan_tier, plan_price, active,
          qr_secret, latitude, longitude, location_initialized,
          total_tables, counter_ordering_enabled, table_verification_mode,
          trial_ends_at, plan_expires_at
        ) VALUES (
          'QR Only Enterprise Lounge', $1, 'restaurant', 'dine_in', 'enterprise', 1999, 1,
          'qronly_ent_secret_0006', 26.6501, 86.5801, 1,
          6, 1, 'QR_ONLY',
          '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
        )
      `, [entQrSlug]);
      const qrToken = generateHmacQrToken(entQrSlug, 'table', '1', 'qronly_ent_secret_0006');
      const qrVerifyRes = await fetch(`${baseUrl}/api/orders/verify-location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: entQrSlug,
          table_number: '1',
          space_type: 'table',
          table_token: qrToken,
          latitude: 0,
          longitude: 0
        })
      });
      assert.equal(qrVerifyRes.status, 200, await qrVerifyRes.clone().text());
      const qrVerifyData = await qrVerifyRes.json();
      assert.equal(qrVerifyData.method, 'QR');
      assert.ok(qrVerifyData.presence_token);

      // STAFF_ONLY rejects verify-location
      const staffQrToken = generateHmacQrToken(`audit-staffonly-${ts}`, 'table', '1', 'staffonly_secret_0003');
      const staffVerifyRes = await fetch(`${baseUrl}/api/orders/verify-location`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `audit-staffonly-${ts}`,
          table_number: '1',
          space_type: 'table',
          table_token: staffQrToken,
          latitude: 26.6501,
          longitude: 86.5801,
          accuracy: 10
        })
      });
      assert.equal(staffVerifyRes.status, 403);
      const staffVerifyData = await staffVerifyRes.json();
      assert.equal(staffVerifyData.error, 'staff_verification_required');

      // GPS_ONLY rejects request-staff
      const gpsQrToken = generateHmacQrToken(`audit-gpsonly-${ts}`, 'table', '1', 'gpsonly_secret_0004');
      const gpsStaffRes = await fetch(`${baseUrl}/api/orders/presence/request-staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: `audit-gpsonly-${ts}`,
          table_number: '1',
          space_type: 'table',
          table_token: gpsQrToken
        })
      });
      assert.equal(gpsStaffRes.status, 403);
      const gpsStaffData = await gpsStaffRes.json();
      assert.equal(gpsStaffData.error, 'staff_verification_disabled');

      const gpsPolicy = resolveEffectiveVerificationPolicy({ directOrderingEnabled: true, resto: { latitude: 26.6, longitude: 86.5, location_initialized: true, table_verification_mode: VERIFICATION_MODES.GPS_ONLY } });
      assert.deepEqual(gpsPolicy.allowedMethods, ['GPS']);
    });

    await t.test('6. QR Secret Rotation 24h Grace Period + Client/Server Normalization & Standee Escaping', async () => {
      const preRotToken = generateHmacQrToken(`audit-ent-${ts}`, 'table', '1', 'ent_secret_0001');
      const rotRes = await fetch(`${baseUrl}/api/admin/qr/rotate-secret`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({})
      });
      assert.equal(rotRes.status, 200);

      const [updatedResto] = await query('SELECT slug, qr_secret, previous_qr_secret, qr_secret_rotated_at FROM restaurants WHERE id = $1', [entId]);
      assert.notEqual(updatedResto.qr_secret, 'ent_secret_0001');
      assert.equal(updatedResto.previous_qr_secret, 'ent_secret_0001');

      const graceVerify = verifyQrToken(updatedResto.slug, 'table', '1', updatedResto.qr_secret, preRotToken, {
        requireHmac: true,
        previousSecret: updatedResto.previous_qr_secret,
        secretRotatedAt: updatedResto.qr_secret_rotated_at
      });
      assert.equal(graceVerify.valid, true);
      assert.equal(graceVerify.gracePeriod, true);

      // Space normalization parity (alphanumeric cinema rows + prefix-only empty string + Seattle safe)
      assert.equal(normalizeSpaceNumber('Table'), '');
      assert.equal(clientNormalizeSpaceNumber('Table'), '');
      assert.equal(normalizeSpaceNumber('Seat #'), '');
      assert.equal(normalizeSpaceNumber('Seattle'), 'Seattle');
      assert.equal(normalizeSpaceNumber('Screen 01 - Row A1 - Seat 05'), 'S1-A1-5');
      assert.equal(clientNormalizeSpaceNumber('Screen 01 - Row A1 - Seat 05'), 'S1-A1-5');
      assert.equal(normalizeSpaceType('counter'), clientNormalizeSpaceType('counter'));

      // Non-numeric prefix parsing rejected in validateSpaceCapacity
      const spoofCap = await validateSpaceCapacity({ total_tables: 10 }, 'table', '1abc');
      assert.equal(spoofCap.valid, false);

      // URL counter empty value + prefixed table normalization
      const bareCounter = parseCustomerSpaceFromLocation('?counter&tkn=abcd1234', '/my-cafe');
      assert.equal(bareCounter.type, 'counter');
      assert.equal(bareCounter.num, 'COUNTER');
      const prefTable = parseCustomerSpaceFromLocation('?table=Table+05&tkn=abcd1234', '/my-cafe');
      assert.equal(prefTable.num, '5');

      // Standee badge XSS escaping
      const cardHtml = buildStandeeCardHtml({
        space: { spaceType: 'table', spaceNumber: '1', badge: '<script>alert(1)</script>' },
        restaurant: { name: 'Cafe' },
        qrDataUrl: 'data:image/png;base64,AA=='
      });
      assert.ok(!cardHtml.includes('<script>alert(1)</script>'));
      assert.ok(cardHtml.includes('&lt;script&gt;'));
    });

    await t.test('7. Tenant-scoped deleteImageRecordFromDb + Frontend static invariants', async () => {
      await query(
        "INSERT INTO stored_images (filename, mime_type, data, image_key, restaurant_id) VALUES ('cross_img.webp', 'image/webp', 'x', 'restaurants/99/dishes/cross_img.webp', 99)"
      );
      await deleteImageRecordFromDb('restaurants/99/dishes/cross_img.webp', 1);
      const stillThere = await query("SELECT image_key FROM stored_images WHERE image_key = 'restaurants/99/dishes/cross_img.webp'");
      assert.equal(stillThere.length, 1);

      const setupCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/SetupView.jsx'), 'utf8');
      assert.ok(!setupCode.includes('handleCaptureGps'), 'SetupView must use handleDetectGps, not undefined handleCaptureGps');
      assert.ok(setupCode.includes('<LocationPickerModal'), 'SetupView must mount LocationPickerModal');
      assert.ok(!fs.existsSync(path.join(ROOT_DIR, 'src/utils/qrGenerator.js')), 'Dead qrGenerator.js file must be removed');
    });
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    try { fs.unlinkSync(tempDbPath); } catch (_) { }
  }
});
