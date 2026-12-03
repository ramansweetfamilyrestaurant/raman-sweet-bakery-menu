import express from 'express';
import jwt from 'jsonwebtoken';
import { validateTestDatabaseUrl } from './testDbGuard.js';

if (!process.env.TEST_DATABASE_URL) {
  process.env.TEST_DATABASE_URL = 'sqlite::memory:';
}
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

import { initDb, query } from '../db.js';
import adminRoutes from '../routes/admin.js';
import apiRoutes from '../routes/api.js';
import superadminRoutes from '../routes/superadmin.js';
import paymentRoutes from '../routes/payment.js';
import { JWT_SECRET } from '../config/jwt.js';
import {
  generateHmacQrToken,
  resolveRequestSpaceType,
  validateSpaceCapacity
} from '../utils/qrSecurity.js';
import {
  generatePresenceToken,
  generateQrContextHash
} from '../utils/presenceVerification.js';
import {
  resolveTenantCapabilities,
  getFeatureState,
  FEATURE_STATES
} from '../../src/utils/planCapabilities.js';
import {
  parseCustomerSpaceFromLocation,
  isCustomerSpaceValid
} from '../../src/utils/customerHelpers.js';
import {
  formatOrderLocation,
  buildUpiPaymentUri
} from '../../src/utils/billingHelper.js';

const results = { total: 0, passed: 0, failed: 0 };
function assert(cond, msg) {
  results.total++;
  if (cond) {
    results.passed++;
    console.log(`  ✅ [PASS] ${msg}`);
  } else {
    results.failed++;
    console.error(`  ❌ [FAIL] ${msg}`);
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function reqJson(baseUrl, method, urlPath, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
}

(async () => {
  console.log('======================================================================');
  console.log('🎬🏨 TouchQR Deep Vertical Audit: Cinema & Hotels End-to-End');
  console.log('======================================================================\n');

  // ── 1. UNIT INVARIANTS (QR Security, Customer Helpers, Capabilities, Billing) ──
  console.log('1️⃣ Checking shared helpers & security invariants...');

  assert(
    resolveRequestSpaceType('', '101', { business_type: 'hotel_resort', table_prefix: 'table' }) === 'room',
    'Bare numeric space on hotel resolves to room even when table_prefix is table'
  );
  assert(
    resolveRequestSpaceType('', '204', { service_model: 'in_room_dining' }) === 'room',
    'in_room_dining alias resolves bare numeric space to room'
  );
  assert(
    resolveRequestSpaceType('', '14', { service_model: 'seat_service', table_prefix: 'table' }) === 'cinema_seat',
    'seat_service alias resolves bare numeric space to cinema_seat'
  );
  assert(
    resolveRequestSpaceType('table', '5', { business_type: 'hotel_resort' }) === 'table',
    'Explicit table space on hotel preserves table space type'
  );

  const parsedSeatPath = parseCustomerSpaceFromLocation('?tkn=abcdef12', '/cinema_seat/S1-A-12');
  assert(parsedSeatPath.type === 'cinema_seat' && parsedSeatPath.num === 'S1-A-12', 'parseCustomerSpaceFromLocation parses /cinema_seat/S1-A-12');

  assert(
    isCustomerSpaceValid({
      hasValidTokenShape: true,
      currentSpaceType: 'cinema_seat',
      currentTableNum: 'S1,A,5',
      info: { total_screens: 2, total_seats: 100 }
    }) === true,
    'isCustomerSpaceValid accepts comma-delimited cinema seat within total_screens'
  );
  assert(
    isCustomerSpaceValid({
      hasValidTokenShape: true,
      currentSpaceType: 'cinema_seat',
      currentTableNum: 'S3-A-5',
      info: { total_screens: 2, total_seats: 100 }
    }) === false,
    'isCustomerSpaceValid rejects cinema seat beyond info.total_screens'
  );

  const cinemaProCaps = resolveTenantCapabilities({ business_type: 'cinema_theatre', service_model: 'seat_service', plan_tier: 'cinema_pro' });
  assert(cinemaProCaps.service_model === 'cinema' && cinemaProCaps.interval_rush_mode_enabled === true, 'resolveTenantCapabilities resolves cinema aliases and interval_rush_mode_enabled');
  assert(
    getFeatureState('kds_enabled', cinemaProCaps, 'cinema_theatre', 'seat_service') === FEATURE_STATES.AVAILABLE,
    'cinema_pro exposes kds_enabled as AVAILABLE instead of UNSUPPORTED'
  );
  const hotelCaps = resolveTenantCapabilities({ service_model: 'in_room_dining', plan_tier: 'hotel_pro' });
  assert(hotelCaps.service_model === 'hotel' && hotelCaps.amenities_booking_enabled === true, 'resolveTenantCapabilities resolves in_room_dining and amenities_booking_enabled');
  const hotelBasicCaps = resolveTenantCapabilities({ business_type: 'hotel_resort', plan_tier: 'hotel_basic' });
  const cinemaBasicCaps = resolveTenantCapabilities({ business_type: 'cinema_theatre', plan_tier: 'cinema_basic' });
  assert(
    hotelBasicCaps.amenities_booking_enabled === true &&
    cinemaBasicCaps.interval_rush_mode_enabled === true &&
    cinemaBasicCaps.seat_runner_dispatch_enabled === true,
    'hotel_basic and cinema_basic capabilities align with SAAS_PLANS matrix'
  );

  assert(
    formatOrderLocation({ table_number: '5', space_type: 'table' }, { business_type: 'hotel_resort', service_model: 'hotel' }).includes('Table 5'),
    'formatOrderLocation prioritizes explicit table space_type over hotel service_model'
  );
  assert(
    formatOrderLocation({ table_number: 'S2,10,4', space_type: 'cinema_seat' }, { business_type: 'cinema_theatre' }) === 'Screen 2 Row 10 Seat 4',
    'formatOrderLocation supports alphanumeric cinema row + comma delimiter'
  );
  assert(
    buildUpiPaymentUri({ upiId: 'test@upi', amount: 150 }).includes('pn=Merchant') &&
    buildUpiPaymentUri({ upiId: 'test@upi', amount: 150 }).includes('tn=Order%20Bill'),
    'buildUpiPaymentUri avoids Restaurant-hardcoded merchant/note defaults'
  );

  // ── 2. BACKEND INTEGRATION TESTS ──
  console.log('\n2️⃣ Initializing SQLite test server for Cinema & Hotel route tests...');
  await initDb();

  const app = express();
  app.use(express.json());
  app.use('/api', apiRoutes);
  app.use('/api/superadmin', superadminRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/payment', paymentRoutes);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const ts = Date.now();
    const superToken = jwt.sign({ id: 1, username: 'superadmin', role: 'superadmin' }, JWT_SECRET, { expiresIn: '2h' });

    // Create Hotel via SuperAdmin
    const hotelRes = await reqJson(baseUrl, 'POST', '/api/superadmin/restaurants', superToken, {
      name: 'Royal Grand Hotel',
      slug: `royal-hotel-${ts}`,
      owner_username: `hotel_adm_${ts}`,
      owner_password: 'Password123!',
      plan_tier: 'hotel_pro',
      business_type: 'hotel_resort',
      service_model: 'hotel',
      total_rooms: 12,
      onboarding_mode: 'vip'
    });
    assert(hotelRes.status === 200 || hotelRes.status === 201, `Created Hotel tenant (status=${hotelRes.status})`);
    const hotelId = hotelRes.data?.restaurant?.id || hotelRes.data?.id;
    const hotelToken = jwt.sign({ id: 101, restaurant_id: hotelId, role: 'restaurant_admin', username: `hotel_adm_${ts}` }, JWT_SECRET, { expiresIn: '2h' });

    // Create Cinema via SuperAdmin
    const cinemaRes = await reqJson(baseUrl, 'POST', '/api/superadmin/restaurants', superToken, {
      name: 'Nova IMAX Multiplex',
      slug: `nova-cinema-${ts}`,
      owner_username: `cin_adm_${ts}`,
      owner_password: 'Password123!',
      plan_tier: 'cinema_pro',
      business_type: 'cinema_theatre',
      service_model: 'cinema',
      total_screens: 2,
      total_seats: 120,
      onboarding_mode: 'active'
    });
    assert(cinemaRes.status === 200 || cinemaRes.status === 201, `Created Cinema tenant (status=${cinemaRes.status})`);
    const cinemaId = cinemaRes.data?.restaurant?.id || cinemaRes.data?.id;
    const cinemaToken = jwt.sign({ id: 102, restaurant_id: cinemaId, role: 'restaurant_admin', username: `cin_adm_${ts}` }, JWT_SECRET, { expiresIn: '2h' });

    // Create Restaurant via SuperAdmin
    const restRes = await reqJson(baseUrl, 'POST', '/api/superadmin/restaurants', superToken, {
      name: 'Spice Garden Cafe',
      slug: `spice-cafe-${ts}`,
      owner_username: `rest_adm_${ts}`,
      owner_password: 'Password123!',
      plan_tier: 'pro',
      business_type: 'restaurant',
      service_model: 'dine_in',
      total_tables: 10
    });
    assert(restRes.status === 200 || restRes.status === 201, 'Created Restaurant tenant');
    const restId = restRes.data?.restaurant?.id || restRes.data?.id;
    const restToken = jwt.sign({ id: 103, restaurant_id: restId, role: 'restaurant_admin', username: `rest_adm_${ts}` }, JWT_SECRET, { expiresIn: '2h' });

    // Test Cross-Vertical PUT /api/admin/settings Blocking
    const hotelTableBlock = await reqJson(baseUrl, 'PUT', '/api/admin/settings', hotelToken, { total_tables: 8 });
    assert(hotelTableBlock.status === 403 && hotelTableBlock.data?.error === 'feature_locked', 'Hotel cannot set total_tables > 0');

    const cinemaRoomBlock = await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { total_rooms: 5 });
    assert(cinemaRoomBlock.status === 403 && cinemaRoomBlock.data?.error === 'feature_locked', 'Cinema cannot set total_rooms > 0');

    const restRoomBlock = await reqJson(baseUrl, 'PUT', '/api/admin/settings', restToken, { total_rooms: 4 });
    assert(restRoomBlock.status === 403 && restRoomBlock.data?.error === 'feature_locked', 'Restaurant cannot set total_rooms > 0');

    const restScreenBlock = await reqJson(baseUrl, 'PUT', '/api/admin/settings', restToken, { total_screens: 1 });
    assert(restScreenBlock.status === 403 && restScreenBlock.data?.error === 'feature_locked', 'Restaurant cannot set total_screens > 0');

    const validHotelUpdate = await reqJson(baseUrl, 'PUT', '/api/admin/settings', hotelToken, { total_rooms: 15, counter_ordering_enabled: 1 });
    assert(validHotelUpdate.status === 200, 'Hotel can update valid total_rooms & enable POS');

    // Cinema screen/seat routes gated by vertical
    const hotelCreateScreen = await reqJson(baseUrl, 'POST', '/api/admin/cinema/screens', hotelToken, { screen_number: 1, name: 'Unauthorized' });
    assert(hotelCreateScreen.status === 403 && hotelCreateScreen.data?.error === 'feature_locked', 'Non-cinema tenant blocked from POST /cinema/screens');

    const cinScreen1 = await reqJson(baseUrl, 'POST', '/api/admin/cinema/screens', cinemaToken, { screen_number: 1, name: 'Audi 1 IMAX' });
    assert(cinScreen1.status === 200 && cinScreen1.data?.screen?.id, 'Cinema tenant creates Screen 1');
    const screen1Id = cinScreen1.data.screen.id;

    // Batch seats: Row A & numeric/two-digit Row 10, test natural sort (LENGTH(row_label), row_label)
    const batchA = await reqJson(baseUrl, 'POST', '/api/admin/cinema/seats/batch', cinemaToken, { screen_id: screen1Id, row_label: 'A', seat_start: 1, seat_end: 2 });
    const batchAA = await reqJson(baseUrl, 'POST', '/api/admin/cinema/seats/batch', cinemaToken, { screen_id: screen1Id, row_label: 'AA', seat_start: 1, seat_end: 1 });
    const batchB = await reqJson(baseUrl, 'POST', '/api/admin/cinema/seats/batch', cinemaToken, { screen_id: screen1Id, row_label: 'B', seat_start: 1, seat_end: 1 });
    assert(batchA.status === 200 && batchAA.status === 200 && batchB.status === 200, 'Cinema batch seats created for rows A, B, AA');

    const seatsListRes = await reqJson(baseUrl, 'GET', '/api/admin/cinema/seats', cinemaToken);
    const orderedRows = (seatsListRes.data?.seats || []).map(s => `${s.row_label}-${s.seat_number}`);
    assert(orderedRows.indexOf('B-1') < orderedRows.indexOf('AA-1'), `Cinema seats sorted naturally (A..B before AA): got ${orderedRows.join(',')}`);
    const seatA1Id = (seatsListRes.data?.seats || []).find(s => s.row_label === 'A' && Number(s.seat_number) === 1)?.id;

    // validateSpaceCapacity async checks (with live SQLite cinema tables initialized)
    const lockedScreens = await validateSpaceCapacity(
      { id: cinemaId, business_type: 'cinema_theatre', total_screens: 2, total_seats: 100 },
      'cinema_seat',
      'S1-A-1',
      { screens_enabled: 0, seats_enabled: 1 }
    );
    assert(!lockedScreens.valid && String(lockedScreens.message || '').includes('not enabled'), 'validateSpaceCapacity rejects cinema when screens_enabled is 0');

    const overMaxScreens = await validateSpaceCapacity(
      { id: cinemaId, business_type: 'cinema_theatre', total_screens: 3, total_seats: 300 },
      'cinema_seat',
      'S2-A-1',
      { screens_enabled: 1, seats_enabled: 1, max_screens: 1 }
    );
    assert(!overMaxScreens.valid && String(overMaxScreens.message || '').includes('exceeds the active plan limit'), 'validateSpaceCapacity enforces max_screens on cinema_seat');

    const compScreens = await validateSpaceCapacity(
      { id: cinemaId, business_type: 'cinema_theatre', subscription_type: 'ADMIN_GRANTED', total_screens: 3, total_seats: 300 },
      'cinema_seat',
      'S1-A-1',
      { screens_enabled: 0, seats_enabled: 0, max_screens: 1, isComplimentary: true }
    );
    assert(compScreens.valid, 'Complimentary cinema bypasses screen/seat locks');

    const clampedZeroTables = await validateSpaceCapacity(
      { id: restId, business_type: 'restaurant', total_tables: 10 },
      'table',
      '1',
      { tables_enabled: 1, max_tables: 0 }
    );
    assert(!clampedZeroTables.valid, 'validateSpaceCapacity clamps max_tables=0 instead of ignoring 0');

    // Seed an active order using formatted string 'Screen 1 - Row A - Seat 1' to verify guard matches BOTH formats
    const nowIso = new Date().toISOString();
    const formattedOrderIns = await query(
      `INSERT INTO orders (restaurant_id, table_number, customer_name, items, total_amount, status, is_settled, created_at, order_type)
       VALUES ($1, 'Screen 1 - Row A - Seat 1', 'Cinema Guest', '[{"name":"Popcorn","price":150,"quantity":1}]', 150, 'accepted', 0, $2, 'dine_in') RETURNING id`,
      [cinemaId, nowIso]
    );
    const cinOrderId = formattedOrderIns[0].id;

    const screenDeactivateGuard = await reqJson(baseUrl, 'PUT', `/api/admin/cinema/screens/${screen1Id}`, cinemaToken, { active: false });
    assert(screenDeactivateGuard.status === 409 && screenDeactivateGuard.data?.error === 'active_orders_exist', 'PUT /cinema/screens/:id blocks deactivation on formatted Screen 1 - Row A - Seat 1 order');

    const screenDeleteGuard = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/screens/${screen1Id}`, cinemaToken);
    assert(screenDeleteGuard.status === 409 && screenDeleteGuard.data?.error === 'active_orders_exist', 'DELETE /cinema/screens/:id blocks deletion on formatted Screen 1 - Row A - Seat 1 order');

    const seatDeleteGuard = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/seats/${seatA1Id}`, cinemaToken);
    assert(seatDeleteGuard.status === 409 && seatDeleteGuard.data?.error === 'active_orders_exist', 'DELETE /cinema/seats/:id blocks deletion on formatted Screen 1 - Row A - Seat 1 order');

    // Mark order 'rejected' -> seat deletion must NOT be blocked by rejected orders
    await query(`UPDATE orders SET status = 'rejected' WHERE id = $1`, [cinOrderId]);
    const seatDeleteRejectedOk = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/seats/${seatA1Id}`, cinemaToken);
    assert(seatDeleteRejectedOk.status === 200, 'Rejected order does not block seat deletion');

    // POST /api/admin/qr/generate with omitted cinema_seat number must fail instead of defaulting to '1'
    const qrMissingNum = await reqJson(baseUrl, 'POST', '/api/admin/qr/generate', cinemaToken, { space_type: 'cinema_seat' });
    assert(qrMissingNum.status === 400, 'POST /api/admin/qr/generate rejects omitted space_number for cinema_seat');

    // Seed dishes + enable counter POS for Cinema
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { counter_ordering_enabled: 1 });
    const cinCat = await query(`INSERT INTO categories (restaurant_id, name, active) VALUES ($1, 'Snacks', true) RETURNING id`, [cinemaId]);
    const cinDish = await query(`INSERT INTO dishes (restaurant_id, category_id, name, price, available) VALUES ($1, $2, 'Caramel Popcorn', 180, true) RETURNING id`, [cinemaId, cinCat[0].id]);

    const cinPosOrder = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', cinemaToken, {
      order_type: 'dine_in',
      space_type: 'cinema_seat',
      table_number: 'S1-A-2',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      payment_method: 'upi'
    });
    assert(
      cinPosOrder.status === 200 &&
      !String(cinPosOrder.data?.message || '').includes('Table S1-A-2') &&
      !String(cinPosOrder.data?.order?.customer_name || '').includes('Table '),
      `Cinema POS order avoids Table prefix (msg="${cinPosOrder.data?.message}", cust="${cinPosOrder.data?.order?.customer_name}")`
    );

    const cinWrongType = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', cinemaToken, {
      order_type: 'dine_in',
      space_type: 'table',
      table_number: '5',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      payment_method: 'cash'
    });
    assert(cinWrongType.status === 403 && cinWrongType.data?.error === 'feature_locked', 'POS rejects explicit space_type=table on Cinema tenant');

    // Hotel POS + Paused Space + Multi-Round Customer Order Merging
    const hotCat = await query(`INSERT INTO categories (restaurant_id, name, active) VALUES ($1, 'Room Dining', true) RETURNING id`, [hotelId]);
    const hotDish = await query(`INSERT INTO dishes (restaurant_id, category_id, name, price, available) VALUES ($1, $2, 'Club Sandwich', 240, true) RETURNING id`, [hotelId, hotCat[0].id]);

    const hotPosOrder = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', hotelToken, {
      order_type: 'dine_in',
      space_type: 'room',
      table_number: '101',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }],
      payment_method: 'cash'
    });
    assert(
      hotPosOrder.status === 200 &&
      hotPosOrder.data?.order?.table_number === 'Room 101' &&
      hotPosOrder.data?.order?.order_type === 'room_service' &&
      !String(hotPosOrder.data?.message || '').includes('Table '),
      `Hotel POS order formats Room 101 & room_service cleanly (tbl=${hotPosOrder.data?.order?.table_number})`
    );

    // Pause Room 5 (within 1..15 capacity) and verify /pos-order + /active-table + /live-stream reject with space_inactive
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', hotelToken, { inactive_spaces: 'room:5' });
    const hotRows = await query(`SELECT slug, qr_secret FROM restaurants WHERE id = $1`, [hotelId]);
    const hotSlug = hotRows[0].slug;
    const hotSecret = hotRows[0].qr_secret;
    const tok5 = generateHmacQrToken(hotSlug, 'room', '5', hotSecret);

    const pausedPos = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', hotelToken, {
      order_type: 'dine_in',
      space_type: 'room',
      table_number: '5',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }],
      payment_method: 'cash'
    });
    assert(pausedPos.status === 403 && pausedPos.data?.error === 'space_inactive', 'POS blocks paused room 5');

    const pausedActive = await reqJson(baseUrl, 'GET', `/api/orders/active-table?slug=${hotSlug}&space_type=room&table_number=5&tkn=${tok5}`);
    assert(pausedActive.status === 403 && pausedActive.data?.error === 'space_inactive', 'GET /orders/active-table blocks paused room 5');

    const pausedStream = await reqJson(baseUrl, 'GET', `/api/orders/live-stream?slug=${hotSlug}&space_type=room&table_number=5&tkn=${tok5}`);
    assert(pausedStream.status === 403 && pausedStream.data?.error === 'space_inactive', 'GET /orders/live-stream blocks paused room 5');

    // Customer Presence Message Check + Round 1 + Round 2 Merge on Room 2
    const tok2 = generateHmacQrToken(hotSlug, 'room', '2', hotSecret);
    const presencePrompt = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '2',
      tkn: tok2,
      customer_name: 'Rohan',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }],
      order_type: 'room_service'
    });
    assert(
      presencePrompt.status === 403 &&
      String(presencePrompt.data?.message || '').includes('Room presence verification') &&
      !String(presencePrompt.data?.message || '').includes('Table'),
      `Presence check on Hotel says Room instead of Table (msg="${presencePrompt.data?.message}")`
    );

    await reqJson(baseUrl, 'PUT', '/api/admin/settings', hotelToken, { table_verification_mode: 'QR_ONLY' });
    const presenceTok2 = generatePresenceToken({
      verificationToken: `vt_${ts}_2`,
      restaurantId: hotelId,
      slug: hotSlug,
      spaceType: 'room',
      spaceNumber: '2',
      verificationMethod: 'QR',
      qrContextHash: generateQrContextHash(hotSlug, 'room', '2', tok2)
    });
    const round1Res = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '2',
      tkn: tok2,
      presence_token: presenceTok2,
      customer_name: 'Rohan',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }],
      order_type: 'room_service'
    });
    assert(
      round1Res.status === 200 &&
      !String(round1Res.data?.message || '').includes('Table ') &&
      round1Res.data?.round_number === 1,
      `Hotel customer Round 1 succeeds without Table message leak (msg="${round1Res.data?.message}")`
    );

    const round2Res = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '2',
      tkn: tok2,
      presence_token: presenceTok2,
      customer_name: 'Rohan',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 2 }],
      order_type: 'room_service'
    });
    assert(
      round2Res.status === 200 &&
      round2Res.data?.round_number === 2 &&
      round2Res.data?.session_id === round1Res.data?.session_id,
      'Hotel customer Round 2 merges seamlessly into Room 2 session'
    );

    // SuperAdmin 360 screens limit & service_model-only PUT update
    const cin360 = await reqJson(baseUrl, 'GET', `/api/superadmin/restaurants/${cinemaId}/360`, superToken);
    assert(
      cin360.status === 200 && Number(cin360.data?.usage?.screens?.limit) < 9999,
      `GET /360 reports cinema plan screens quota instead of 9999 (limit=${cin360.data?.usage?.screens?.limit})`
    );

    const restToHotelPut = await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${restId}`, superToken, {
      service_model: 'in_room_dining'
    });
    const updatedRestRow = (await query(`SELECT business_type, service_model FROM restaurants WHERE id = $1`, [restId]))[0];
    assert(
      restToHotelPut.status === 200 &&
      updatedRestRow?.business_type === 'hotel_resort' &&
      updatedRestRow?.service_model === 'hotel',
      `PUT /superadmin/restaurants/:id preserves service_model-only transition (biz=${updatedRestRow?.business_type}, svc=${updatedRestRow?.service_model})`
    );

    // Cinema Analytics excludes inactive screens in total_screens
    await query(`INSERT INTO restaurant_cinema_screens (restaurant_id, screen_number, name, active) VALUES ($1, 2, 'Closed Screen', false)`, [cinemaId]);
    const cinAn = await reqJson(baseUrl, 'GET', '/api/admin/analytics?period=today', cinemaToken);
    assert(cinAn.status === 200 && Number(cinAn.data?.total_screens) === 1, `Cinema analytics excludes inactive screen (got ${cinAn.data?.total_screens})`);

    // Service requests enrich room note & space_type on Hotel even if legacy row omitted space_type
    await query(
      `INSERT INTO service_requests (restaurant_id, table_number, request_type, status) VALUES ($1, '2', 'presence_verification', 'pending')`,
      [hotelId]
    );
    const hotSrRes = await reqJson(baseUrl, 'GET', '/api/admin/service-requests', hotelToken);
    const presenceSr = (hotSrRes.data || []).find(r => r.request_type === 'presence_verification' && String(r.table_number) === '2');
    assert(
      presenceSr && presenceSr.space_type === 'room' && String(presenceSr.note || '').includes('room presence verification'),
      `GET /admin/service-requests infers room space_type & note for Hotel (type=${presenceSr?.space_type})`
    );

    // Pre-register capacity & industry validation
    const preRegBadCap = await reqJson(baseUrl, 'POST', '/api/payment/checkout-pre-register', null, {
      name: 'Test Hotel',
      slug: `bad-hot-${ts}`,
      owner_username: `bad_hot_${ts}`,
      owner_password: 'Password123!',
      phone: '9876543210',
      plan_tier: 'hotel_pro',
      business_type: 'hotel_resort',
      total_rooms: 'abc'
    });
    assert(preRegBadCap.status === 400 && preRegBadCap.data?.error === 'invalid_capacity', 'checkout-pre-register rejects non-integer room count');

    const preRegCrossCap = await reqJson(baseUrl, 'POST', '/api/payment/checkout-pre-register', null, {
      name: 'Cross Restaurant',
      slug: `cross-rest-${ts}`,
      owner_username: `cross_rest_${ts}`,
      owner_password: 'Password123!',
      phone: '9876543210',
      plan_tier: 'pro',
      business_type: 'restaurant',
      total_rooms: 5
    });
    assert(preRegCrossCap.status === 400 && preRegCrossCap.data?.error === 'invalid_capacity', 'checkout-pre-register rejects hotel room capacity on restaurant plan');

    console.log(`\n🎉 ALL ${results.passed}/${results.total} CINEMA & HOTELS DEEP AUDIT CHECKS PASSED!`);
    process.exit(0);
  } catch (err) {
    console.error('\n❌ CINEMA & HOTELS AUDIT FAILED:', err);
    process.exit(1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
})();
