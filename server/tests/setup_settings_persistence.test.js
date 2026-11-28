import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';
import { validateTestDatabaseUrl } from './testDbGuard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const tempDbPath = path.join(os.tmpdir(), `touchqr_setup_test_${Date.now()}.db`);
process.env.TEST_DATABASE_URL = `sqlite:${tempDbPath}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');

const JWT_SECRET = process.env.JWT_SECRET || 'touchqr_ultra_secure_jwt_secret_dev_2026';

test('Setup & Store Settings Persistence, Custom Domain Guard & Frontend Sync', async (t) => {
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
    // Create Enterprise tenant & Basic tenant
    const entRes = await query(`
      INSERT INTO restaurants (name, slug, tagline, business_type, plan_tier, plan_price, active, trial_ends_at, plan_expires_at)
      VALUES ($1, $2, 'Initial Tagline', 'restaurant', 'enterprise', 1999, 1, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
      RETURNING id
    `, ['Setup Ent Bistro', `setup-ent-${ts}`]);
    const entId = entRes[0]?.id || entRes.lastInsertRowid;
    const entToken = jwt.sign({ id: 501, restaurant_id: entId, username: 'ent_owner', role: 'restaurant_admin' }, JWT_SECRET);

    const basicRes = await query(`
      INSERT INTO restaurants (name, slug, business_type, plan_tier, plan_price, active, custom_domain, trial_ends_at, plan_expires_at)
      VALUES ($1, $2, 'restaurant', 'basic', 499, 1, 'existing-domain.com', '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')
      RETURNING id
    `, ['Setup Basic Cafe', `setup-basic-${ts}`]);
    const basicId = basicRes[0]?.id || basicRes.lastInsertRowid;
    const basicToken = jwt.sign({ id: 502, restaurant_id: basicId, username: 'basic_owner', role: 'restaurant_admin' }, JWT_SECRET);

    await t.test('1. Menu preferences (including tax_rate: 0 & currency -> currency_symbol), google_maps_url, order_alarm_enabled, and kds_screen_enabled persist and merge cleanly', async () => {
      const saveRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({
          tagline: 'Updated Signature Kitchen',
          google_maps_url: 'https://maps.app.goo.gl/testLocation123',
          currency: '$ USD',
          tax_rate: 0,
          menu_layout: 'list',
          dishes_per_row: 3,
          show_sold_out: true,
          allow_digital_ordering: false,
          require_location_verification: false,
          outside_geofence_action: 'staff_approval',
          location_initialized: true,
          order_alarm_enabled: 0,
          kds_screen_enabled: 0
        })
      });
      assert.equal(saveRes.status, 200);

      // Partial update of a single menu preference must preserve previous keys in menu_preferences
      const partialRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({ allow_search: false })
      });
      assert.equal(partialRes.status, 200);

      const infoRes = await fetch(`${baseUrl}/api/info?slug=setup-ent-${ts}`, {
        headers: { Authorization: `Bearer ${entToken}` }
      });
      assert.equal(infoRes.status, 200);
      const info = await infoRes.json();

      assert.equal(info.tagline, 'Updated Signature Kitchen');
      assert.equal(info.google_maps_url, 'https://maps.app.goo.gl/testLocation123');
      assert.equal(info.currency_symbol, '$');
      assert.equal(info.currency, '$ USD');
      assert.equal(info.tax_rate, 0);
      assert.equal(info.menu_layout, 'list');
      assert.equal(info.dishes_per_row, 3);
      assert.equal(info.show_sold_out, true);
      assert.equal(info.allow_digital_ordering, false);
      assert.equal(info.require_location_verification, false);
      assert.equal(info.outside_geofence_action, 'staff_approval');
      assert.equal(info.location_initialized, true);
      assert.equal(info.allow_search, false);
      assert.equal(info.order_alarm_enabled, false);
      assert.equal(info.kds_screen_enabled, 0);

      const bundleRes = await fetch(`${baseUrl}/api/menu-bundle?slug=setup-ent-${ts}`);
      assert.equal(bundleRes.status, 200);
      const bundle = await bundleRes.json();
      assert.equal(bundle.info.menu_layout, 'list');
      assert.equal(bundle.info.tax_rate, 0);
      assert.equal(bundle.info.currency_symbol, '$');
    });

    await t.test('2. Locked plan sending empty custom_domain does NOT wipe existing configured custom_domain', async () => {
      await query("UPDATE saas_plans SET custom_domain_enabled = 0 WHERE LOWER(key) = 'basic'");
      const saveBasicRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${basicToken}` },
        body: JSON.stringify({ name: 'Renamed Basic Cafe', custom_domain: '' })
      });
      assert.equal(saveBasicRes.status, 200);

      const rows = await query('SELECT name, custom_domain FROM restaurants WHERE id = $1', [basicId]);
      assert.equal(rows[0].name, 'Renamed Basic Cafe');
      assert.equal(rows[0].custom_domain, 'existing-domain.com');
    });

    await t.test('3. Device & Printer config persists across /api/admin/printers and GET /api/info', async () => {
      const pRes = await fetch(`${baseUrl}/api/admin/printers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entToken}` },
        body: JSON.stringify({
          printer_mode: 'dual',
          auto_print_kot: 1,
          auto_print_bill: 1,
          printer_paper_width: '58mm',
          printers: [
            { role: 'main', name: 'POS-80 Series Thermal', connection_type: 'rawbt', paper_width: '58mm', auto_print_kot: 1, auto_print_bill: 1 },
            { role: 'kitchen', name: 'Kitchen KOT Printer', connection_type: 'direct_esc', target_address: '192.168.1.200', paper_width: '58mm', auto_print_kot: 1 },
            { role: 'billing', name: 'Customer Bill Printer', connection_type: 'browser_dialog', target_address: 'Counter-USB', paper_width: '58mm', auto_print_bill: 1 }
          ]
        })
      });
      assert.equal(pRes.status, 200);

      const getP = await fetch(`${baseUrl}/api/admin/printers`, {
        headers: { Authorization: `Bearer ${entToken}` }
      });
      const pData = await getP.json();
      assert.equal(pData.printer_mode, 'dual');
      assert.equal(pData.printer_paper_width, '58mm');
      assert.equal(pData.printers.find(p => p.role === 'kitchen')?.target_address, '192.168.1.200');
      assert.equal(pData.printers.find(p => p.role === 'billing')?.target_address, 'Counter-USB');

      const infoRes = await fetch(`${baseUrl}/api/info?slug=setup-ent-${ts}`, {
        headers: { Authorization: `Bearer ${entToken}` }
      });
      const info = await infoRes.json();
      assert.equal(info.printer_mode, 'dual');
      assert.equal(info.printer_paper_width, '58mm');
      assert.equal(info.auto_print_kot, 1);
      assert.equal(info.auto_print_bill, 1);
    });

    await t.test('4. Frontend SetupView & AdminDashboard invariants are wired cleanly', () => {
      const setupCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/SetupView.jsx'), 'utf8');
      const dashCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');

      assert.ok(dashCode.includes("tagline: infoData.tagline || ''"), 'AdminDashboard loadData must preserve tagline');
      assert.ok(setupCode.includes('/api/admin/printers'), 'SetupView must sync with /api/admin/printers');
      assert.ok(setupCode.includes("Number.isNaN(parsedGst) ? 5 : parsedGst"), 'Zero GST rate must not fall back to 5%');
      assert.ok(!setupCode.includes('All changes saved automatically. Your menu preferences are up to date.'), 'Misleading auto-save message must be replaced');
    });
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    try { fs.unlinkSync(tempDbPath); } catch (_) { }
  }
});
