process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL ||= 'sqlite::memory:';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';

import { query, initDb, closeDbPool } from '../db.js';
import { JWT_SECRET } from '../config/jwt.js';
import apiRouter from '../routes/api.js';
import { generateHmacQrToken, generateRestaurantQrSecret, resolveRequestSpaceType, validateSpaceCapacity } from '../utils/qrSecurity.js';
import { generatePresenceToken } from '../utils/presenceVerification.js';
import { getCurrencySymbol } from '../../src/utils/currencyHelper.js';
import { resolveImageUrl, isDemoImageUrl, getDishImageUrl } from '../../src/utils/imageHelper.js';
import { isPosItemNonVeg } from '../../src/utils/dietHelper.js';
import { parseCustomerSpaceFromLocation, isCustomerSpaceValid } from '../../src/utils/customerHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

let server;
let baseUrl;
let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function testAsync(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function reqJson(urlPath, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, text };
}

async function main() {
  await initDb({ isTest: true });

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', apiRouter);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  const qrSecret = generateRestaurantQrSecret();
  const slug = `public-audit-${Date.now()}`;

  const [rRow] = await query(
    `INSERT INTO restaurants (
      name, slug, owner_name, phone, address, city, state, pincode,
      latitude, longitude, upi_id, upi_payee_name,
      plan_tier, subscription_type, trial_ends_at, active, total_tables,
      qr_secret, currency_symbol, direct_ordering_enabled,
      counter_ordering_enabled, table_verification_mode,
      location_initialized
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, $12,
      $13, $14, $15, 1, 10,
      $16, $17, $18,
      $19, $20,
      $21
    ) RETURNING id`,
    [
      'Audit Spice', slug, 'Private Owner Name', '9876543210', 'MG Road', 'Jaipur', 'Rajasthan', '302001',
      26.9124, 75.7873, 'owner@upi', 'Private Payee',
      'pro', 'TRIAL', '2099-01-01T00:00:00.000Z',
      qrSecret, '', 1,
      1, 'QR_ONLY',
      0
    ]
  );

  const restoId = rRow.id;
  await query(`UPDATE restaurants SET plan_tier = 'enterprise' WHERE id = $1`, [restoId]);
  const realAdminToken = jwt.sign({ restaurant_id: restoId, role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });

  const [activeCatRow] = await query(
    `INSERT INTO categories (restaurant_id, name, sort_order, active) VALUES ($1, $2, 1, 1) RETURNING id`,
    [restoId, 'Main Course']
  );
  const [inactiveCatRow] = await query(
    `INSERT INTO categories (restaurant_id, name, sort_order, active) VALUES ($1, $2, 2, 0) RETURNING id`,
    [restoId, 'Hidden Category']
  );
  const activeCatId = activeCatRow.id;
  const inactiveCatId = inactiveCatRow.id;

  const [fullDishRow] = await query(
    `INSERT INTO dishes (restaurant_id, category_id, name, price, price_half, portion, portion_half_label, portion_full_label, type, available)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1) RETURNING id`,
    [restoId, activeCatId, 'Paneer Kadai', 280, 160, 'Half / Full', 'Quarter', 'Quarter / Half', 'veg']
  );
  const fullDishId = fullDishRow.id;

  const [nonVegDishRow] = await query(
    `INSERT INTO dishes (restaurant_id, category_id, name, price, type, available)
     VALUES ($1, $2, $3, $4, $5, 1) RETURNING id`,
    [restoId, activeCatId, 'Chicken Tikka', 340, 'nonveg']
  );
  const nonVegDishId = nonVegDishRow.id;

  const [hiddenCatDishRow] = await query(
    `INSERT INTO dishes (restaurant_id, category_id, name, price, type, available)
     VALUES ($1, $2, $3, $4, $5, 1) RETURNING id`,
    [restoId, inactiveCatId, 'Secret Dal', 190, 'veg']
  );
  const hiddenCatDishId = hiddenCatDishRow.id;

  await query(
    `INSERT INTO combos (restaurant_id, name, price, items, available)
     VALUES ($1, $2, $3, $4, 1)`,
    [
      restoId,
      'Hidden Cat Combo',
      350,
      JSON.stringify([
        { dish_id: fullDishId, dish_name: 'Paneer Kadai', qty: 1 },
        { dish_id: hiddenCatDishId, dish_name: 'Secret Dal', qty: 1 }
      ])
    ]
  );

  // 1. Public /api/info & /api/menu-bundle redact PII & GPS while authenticated admin receives them
  await testAsync('Public /api/info & /api/menu-bundle redact owner/location PII while admin retains it', async () => {
    const pubInfo = await reqJson(`/api/info?slug=${slug}`);
    assert.equal(pubInfo.status, 200);
    assert.equal(pubInfo.json.name, 'Audit Spice');
    assert.equal(pubInfo.json.currency_symbol, '');
    assert.equal(pubInfo.json.owner_name, undefined);
    assert.equal(pubInfo.json.city, undefined);
    assert.equal(pubInfo.json.state, undefined);
    assert.equal(pubInfo.json.pincode, undefined);
    assert.equal(pubInfo.json.latitude, undefined);
    assert.equal(pubInfo.json.longitude, undefined);
    assert.equal(pubInfo.json.upi_id, undefined);
    assert.equal(pubInfo.json.upi_payee_name, undefined);
    assert.equal(pubInfo.json.subscription_type, 'TRIAL');
    assert.equal(pubInfo.json.plan_tier, 'enterprise');

    const bundle = await reqJson(`/api/menu-bundle?slug=${slug}&scan=0`);
    assert.equal(bundle.status, 200);
    assert.equal(bundle.json.info.latitude, undefined);
    assert.equal(bundle.json.info.longitude, undefined);
    assert.equal(bundle.json.info.suspended, false);
    assert.ok(bundle.json.info.permissions);

    const adminInfo = await reqJson(`/api/info?slug=${slug}`, {
      headers: { Authorization: `Bearer ${realAdminToken}` }
    });
    assert.equal(adminInfo.status, 200);
    assert.equal(adminInfo.json.owner_name, 'Private Owner Name');
    assert.equal(adminInfo.json.city, 'Jaipur');
    assert.equal(adminInfo.json.latitude, 26.9124);
  });

  // 2. Combos referencing dish in inactive category marked unavailable
  await testAsync('Combo referencing dish in inactive category is marked unavailable in /api/menu-bundle & /api/combos', async () => {
    const bundle = await reqJson(`/api/menu-bundle?slug=${slug}&scan=0`);
    assert.equal(bundle.status, 200);
    const combo = bundle.json.combos.find(c => c.name === 'Hidden Cat Combo');
    assert.ok(combo);
    assert.equal(combo.has_unavailable_items, true);

    const combosRes = await reqJson(`/api/combos?slug=${slug}`);
    assert.equal(combosRes.status, 200);
    const combo2 = combosRes.json.find(c => c.name === 'Hidden Cat Combo');
    assert.ok(combo2);
    assert.equal(combo2.has_unavailable_items, true);
  });

  // 3. Currency symbol "" preserved and /api/dishes non-veg normalization + touchqr-demo fallback
  await testAsync('/api/categories & /api/dishes preserve empty currency, handle non-veg filter & touchqr-demo', async () => {
    const catsRes = await reqJson(`/api/categories?slug=${slug}`);
    assert.equal(catsRes.status, 200);
    assert.equal(catsRes.json.length, 1, `Expected 1 active category, got: ${JSON.stringify(catsRes.json)}`);

    const dishesRes = await reqJson(`/api/dishes?slug=${slug}&q=non-veg`);
    assert.equal(dishesRes.status, 200);
    assert.equal(dishesRes.json.length, 1);
    assert.equal(dishesRes.json[0].name, 'Chicken Tikka');

    const demoCats = await reqJson(`/api/categories?slug=touchqr-demo`);
    assert.equal(demoCats.status, 200);
    assert.ok(Array.isArray(demoCats.json) && demoCats.json.length > 0);

    const demoDishes = await reqJson(`/api/dishes?slug=touchqr-demo`);
    assert.equal(demoDishes.status, 200);
    assert.ok(Array.isArray(demoDishes.json) && demoDishes.json.length > 0);
  });

  // 4. Plan-gated space capacity enforcement
  await testAsync('validateSpaceCapacity enforces plan feature permissions for non-VIP tenants', async () => {
    const fakeResto = {
      total_tables: 5,
      total_cabins: 3,
      total_rooms: 0,
      total_vip: 0
    };
    const starterPerms = {
      tables_enabled: true, max_tables: 5,
      cabins_enabled: false, max_cabins: 0,
      rooms_enabled: false, max_rooms: 0,
      vip_enabled: false, max_vip: 0
    };
    assert.equal((await validateSpaceCapacity(fakeResto, 'table', '3', starterPerms)).valid, true);
    assert.equal((await validateSpaceCapacity(fakeResto, 'cabin', '1', starterPerms)).valid, false);
    const vipResto = { ...fakeResto, subscription_type: 'ADMIN_GRANTED' };
    assert.equal((await validateSpaceCapacity(vipResto, 'cabin', '1', starterPerms)).valid, true);
  });

  // 5. Direct orders: portion_type='full' priority with tricky label, counter order, 3s item-sig dedup
  await testAsync('POST /api/orders prioritizes rawPortionType=full, accepts Counter order, and scopes 3s dedup by items', async () => {
    const tableToken = generateHmacQrToken(slug, 'table', '2', qrSecret);
    const tableVerify = await reqJson('/api/orders/verify-location', {
      method: 'POST',
      body: { slug, space_type: 'table', table_number: '2', table_token: tableToken }
    });
    assert.equal(tableVerify.status, 200, JSON.stringify(tableVerify.json));
    const presenceToken = tableVerify.json.presence_token;
    assert.ok(presenceToken);

    const firstOrder = await reqJson('/api/orders', {
      method: 'POST',
      body: {
        slug,
        table_number: '2',
        space_type: 'table',
        order_type: 'dine_in',
        table_token: tableToken,
        presence_token: presenceToken,
        customer_name: 'Guest',
        items: [{
          dish_id: fullDishId,
          name: 'Paneer Kadai',
          portion: 'Quarter / Half',
          portion_type: 'full',
          price: 280,
          quantity: 1
        }]
      }
    });
    assert.ok(firstOrder.status === 200 || firstOrder.status === 201, JSON.stringify(firstOrder.json));
    assert.equal(Number(firstOrder.json.subtotal_amount), 280);

    // Different item at the same table within 3 seconds should NOT be collapsed as duplicate
    const secondOrder = await reqJson('/api/orders', {
      method: 'POST',
      body: {
        slug,
        table_number: '2',
        space_type: 'table',
        order_type: 'dine_in',
        table_token: tableToken,
        presence_token: presenceToken,
        customer_name: 'Guest',
        items: [{
          dish_id: nonVegDishId,
          name: 'Chicken Tikka',
          portion: '',
          portion_type: 'full',
          price: 340,
          quantity: 1
        }]
      }
    });
    assert.ok(secondOrder.status === 200 || secondOrder.status === 201, JSON.stringify(secondOrder.json));
    assert.notEqual(secondOrder.json.order_id, firstOrder.json.order_id);

    // Counter order with valid counter QR token
    const counterQr = generateHmacQrToken(slug, 'counter', 'COUNTER', qrSecret);
    const counterVerify = await reqJson('/api/orders/verify-location', {
      method: 'POST',
      body: { slug, space_type: 'counter', table_number: 'COUNTER', table_token: counterQr }
    });
    assert.equal(counterVerify.status, 200);
    assert.equal(counterVerify.json.verified, true);
    assert.ok(counterVerify.json.presence_token);

    const counterOrder = await reqJson('/api/orders', {
      method: 'POST',
      body: {
        slug,
        table_number: 'COUNTER',
        space_type: 'counter',
        order_type: 'takeaway',
        table_token: counterQr,
        presence_token: counterVerify.json.presence_token,
        customer_name: 'Counter Customer',
        items: [{ dish_id: fullDishId, name: 'Paneer Kadai', portion_type: 'full', price: 280, quantity: 1 }]
      }
    });
    assert.ok(counterOrder.status === 200 || counterOrder.status === 201, JSON.stringify(counterOrder.json));
    assert.ok(counterOrder.json.token_number || counterOrder.json.token_display, JSON.stringify(counterOrder.json));
  });

  // 6. Track validation, 12h active-table cutoff & service-request spoofing block
  await testAsync('Track rejects non-numeric id, active-table ignores stale >12h order, and service-request blocks system_ types', async () => {
    const badTrack = await reqJson(`/api/orders/track/not-a-number?slug=${slug}`);
    assert.equal(badTrack.status, 400);

    const table3Token = generateHmacQrToken(slug, 'table', '3', qrSecret);
    const toSqliteTs = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
    const staleDate = toSqliteTs(Date.now() - 15 * 60 * 60 * 1000);
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, customer_name, items, subtotal_amount, grand_total_amount, total_amount, status, created_at)
       VALUES ($1, $2, 'dine_in', 'Old Guest', '[]', 100, 100, 100, 'pending', $3)`,
      [restoId, '3', staleDate]
    );
    const activeRes = await reqJson(`/api/orders/active-table?slug=${slug}&table_number=3&space_type=table&tkn=${encodeURIComponent(table3Token)}`);
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.json, null);

    const freshDate = toSqliteTs(Date.now() - 60 * 60 * 1000);
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, customer_name, items, subtotal_amount, grand_total_amount, total_amount, status, created_at)
       VALUES ($1, $2, 'dine_in', 'Fresh Guest', '[]', 220, 220, 220, 'pending', $3)`,
      [restoId, '3', freshDate]
    );
    const freshActiveRes = await reqJson(`/api/orders/active-table?slug=${slug}&table_number=3&space_type=table&tkn=${encodeURIComponent(table3Token)}`);
    assert.equal(freshActiveRes.status, 200);
    assert.ok(freshActiveRes.json && freshActiveRes.json.customer_name === 'Fresh Guest', JSON.stringify(freshActiveRes.json));

    const spoofSrv = await reqJson('/api/service-requests', {
      method: 'POST',
      body: {
        slug,
        table_number: '2',
        space_type: 'table',
        table_token: generateHmacQrToken(slug, 'table', '2', qrSecret),
        request_type: 'presence_verification'
      }
    });
    assert.equal(spoofSrv.status, 400);
    assert.equal(spoofSrv.json?.error, 'invalid_request_type');

    const systemPrefixSrv = await reqJson('/api/service-requests', {
      method: 'POST',
      body: {
        slug,
        table_number: '2',
        space_type: 'table',
        table_token: generateHmacQrToken(slug, 'table', '2', qrSecret),
        request_type: 'system_anything'
      }
    });
    assert.equal(systemPrefixSrv.status, 400);
    assert.equal(systemPrefixSrv.json?.error, 'invalid_request_type');
  });

  // 7. Frontend utility & static contract invariants
  test('Frontend helper invariants: currency empty string, XSS/URL guards, non-veg diet, route & space parsing', () => {
    assert.equal(getCurrencySymbol(''), '');
    assert.equal(resolveImageUrl('//evil.com/x.png'), '');
    assert.equal(resolveImageUrl('/\\evil.com/x.png'), '');
    assert.equal(resolveImageUrl('https://evil.com/?.r2.dev/a.png'), 'https://evil.com/?.r2.dev/a.png');
    assert.equal(resolveImageUrl('https://bucket.r2.dev/dishes/a.png'), '/api/r2-proxy/dishes/a.png');
    assert.equal(getDishImageUrl('//evil.com/x.png'), '/images/default-dish.webp');
    assert.equal(resolveImageUrl('data:image/svg+xml;base64,PHN2Zz4='), '');
    assert.ok(resolveImageUrl('data:image/png;base64,AAAA').startsWith('data:image/png'));
    assert.equal(isDemoImageUrl('https://cdn.example.com/my-freepik.com-clone.jpg'), false);
    assert.equal(isDemoImageUrl('https://img.freepik.com/photo.jpg'), true);
    assert.equal(isPosItemNonVeg({ type: 'non-veg' }), true);
    assert.equal(isPosItemNonVeg({ items: [null, 'Chicken Curry'] }), true);
    assert.equal(resolveRequestSpaceType('', 'Table 2', { table_prefix: 'room' }), 'table');

    const twoSegResto = parseCustomerSpaceFromLocation('', '/r/spice-villa');
    assert.equal(twoSegResto.num, '');
    const tableRoute = parseCustomerSpaceFromLocation('?tkn=abc', '/r/spice-villa/table/4');
    assert.equal(tableRoute.type, 'table');
    assert.equal(tableRoute.num, '4');
    const badCinema = parseCustomerSpaceFromLocation('', '/cinema/foo');
    assert.equal(
      isCustomerSpaceValid({ currentTableNum: badCinema.num, currentSpaceType: badCinema.type, hasValidTokenShape: true, info: { tables_enabled: true, total_tables: 10 } }),
      false
    );
  });

  // 8. Counter QR presence verification enforcement on Pro plan + touchqr-demo empty filter & static checks
  await testAsync('Counter QR enforces presence_required on Pro+GPS, filtered demo returns [], & static checks', async () => {
    const demoEmptySearch = await reqJson('/api/dishes?slug=touchqr-demo&q=nonexistent_dish_xyz');
    assert.equal(demoEmptySearch.status, 200);
    assert.deepEqual(demoEmptySearch.json, []);

    const proCounterSlug = `audit-pro-counter-gps-${Date.now()}`;
    const proCounterSecret = generateRestaurantQrSecret();
    await query(
      `INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active,
        qr_secret, latitude, longitude, location_initialized, table_verification_mode,
        direct_ordering_enabled, counter_ordering_enabled, total_tables, trial_ends_at, plan_expires_at
      ) VALUES (
        'Pro Counter GPS', $1, 'restaurant', 'hybrid', 'pro', 999, 1,
        $2, 26.9124, 75.7873, 1, 'GPS_ONLY',
        0, 1, 5, '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z'
      )`,
      [proCounterSlug, proCounterSecret]
    );
    const proCounterQr = generateHmacQrToken(proCounterSlug, 'counter', 'COUNTER', proCounterSecret);
    const unverifiedCounterOrder = await reqJson('/api/orders', {
      method: 'POST',
      body: {
        slug: proCounterSlug,
        table_number: 'COUNTER',
        space_type: 'counter',
        order_type: 'takeaway',
        table_token: proCounterQr,
        customer_name: 'Walk-in',
        items: [{ dish_id: fullDishId, name: 'Paneer Kadai', portion_type: 'full', price: 280, quantity: 1 }]
      }
    });
    assert.equal(unverifiedCounterOrder.status, 403, JSON.stringify(unverifiedCounterOrder.json));
    assert.equal(unverifiedCounterOrder.json?.error, 'presence_required');

    const presenceSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/PresenceVerificationModal.jsx'), 'utf8');
    assert.ok(presenceSrc.includes('presencePolicy?.mode'));
    assert.ok(presenceSrc.includes('attemptSeqRef'));

    const locSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/CustomerLocationModal.jsx'), 'utf8');
    assert.equal(locSrc.includes('terminology.spaceLabel'), false);

    const dishModalSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/DishModal.jsx'), 'utf8');
    assert.ok(dishModalSrc.includes('[dish?.id, resolvedInitialPortion, hasHalfPrice]'));

    const carouselSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/components/BestsellersCarousel.jsx'), 'utf8');
    assert.ok(carouselSrc.includes("isFlagEnabled(d.available, true)"));
    assert.ok(carouselSrc.includes("onSelectDish(dish, 'full'"));

    const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('isAdminAuthCandidate'));

    const htmlSrc = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    assert.equal(htmlSrc.includes('user-scalable=no'), false);
    assert.ok(htmlSrc.includes('viewport-fit=cover'));
  });

  console.log(`\nALL CUSTOMER PUBLIC MENU AUDIT TESTS PASSED (${passed}/${passed})`);
}

main()
  .catch((err) => {
    console.error('TEST SUITE FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (server) {
      server.close();
      server.closeAllConnections?.();
    }
    await closeDbPool();
  });
