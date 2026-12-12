import express from 'express';
import jwt from 'jsonwebtoken';
import { validateTestDatabaseUrl } from './testDbGuard.js';

if (!process.env.TEST_DATABASE_URL) {
  process.env.TEST_DATABASE_URL = 'sqlite::memory:';
}
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

import { initDb, query, runAutoDataSummarization } from '../db.js';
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
import {
  parseCinemaSeatLocation,
  compareCinemaSeatOrders,
  getOrderPaymentBadge
} from '../../src/utils/cinemaOrderHelpers.js';
import { isOrderActiveInKitchen } from '../../src/utils/kdsQueueFilter.js';
import { publishOrderLiveEvent, subscribeRestaurantOrders } from '../utils/orderLiveBus.js';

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

async function reqJson(baseUrl, method, urlPath, token, body, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  let data = null;
  try { data = await res.json(); } catch (_) { }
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
    cinemaBasicCaps.interval_rush_mode_enabled === false &&
    cinemaBasicCaps.seat_runner_dispatch_enabled === false,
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

    // ── 3. PHASE 1-3 CINEMA END-TO-END TESTS (QR_ONLY, MULTI-SHOW, INTERVAL RUSH, RUNNER DISPATCH, PREPAID/UPI VERIFY) ──
    const cinRestoRow = (await query(`SELECT slug, qr_secret, table_verification_mode FROM restaurants WHERE id = $1`, [cinemaId]))[0];
    assert(
      cinRestoRow?.table_verification_mode === 'QR_ONLY',
      `Cinema tenant defaults table_verification_mode to QR_ONLY (got ${cinRestoRow?.table_verification_mode})`
    );
    const cinemaSlug = cinRestoRow.slug;
    const cinQrSecret = cinRestoRow.qr_secret;
    const cinSeatTokenA2 = generateHmacQrToken(cinemaSlug, 'cinema_seat', 'S1-A-2', cinQrSecret);
    const cinPresenceA2 = generatePresenceToken({
      verificationToken: `vt_cin_${ts}_1`,
      restaurantId: cinemaId,
      slug: cinemaSlug,
      spaceType: 'cinema_seat',
      spaceNumber: 'S1-A-2',
      verificationMethod: 'QR',
      qrContextHash: generateQrContextHash(cinemaSlug, 'cinema_seat', 'S1-A-2', cinSeatTokenA2)
    });

    // Seed PhonePe test credentials so PG-enabled customer order paths are deterministic
    if (!process.env.PHONEPE_CLIENT_ID) process.env.PHONEPE_CLIENT_ID = 'TEST_PP_CLIENT_ID';
    if (!process.env.PHONEPE_CLIENT_SECRET) process.env.PHONEPE_CLIENT_SECRET = 'TEST_PP_CLIENT_SECRET';
    if (!process.env.PHONEPE_WEBHOOK_USERNAME) process.env.PHONEPE_WEBHOOK_USERNAME = 'pp_wh_user';
    if (!process.env.PHONEPE_WEBHOOK_PASSWORD) process.env.PHONEPE_WEBHOOK_PASSWORD = 'pp_wh_pass';

    // Default cinema_payment_mode is prepaid_only when PG/UPI is active; verify pay_at_seat is blocked by default, then switch to prepaid_preferred for multi-show pay_at_seat tests
    const cinDefaultPrepaidBlock = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'Default Prepaid Check',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      delivery_slot: 'now',
      idempotency_key: `cin_def_pre_${ts}`
    });
    assert(
      cinDefaultPrepaidBlock.status === 400 && cinDefaultPrepaidBlock.data?.error === 'payment_required_prepaid',
      `Cinema defaults to prepaid_only when PG/UPI configured (status=${cinDefaultPrepaidBlock.status}, err=${cinDefaultPrepaidBlock.data?.error})`
    );
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { cinema_payment_mode: 'prepaid_only' });

    // Multi-show safety: two consecutive orders on SAME seat S1-A-2 must NOT merge sessions
    const cinShow1Order = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'Show 1 Patron',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      delivery_slot: 'now',
      payment_intent: 'phonepe_pg',
      idempotency_key: `cin_show1_${ts}`
    });
    assert(
      cinShow1Order.status === 200 &&
      cinShow1Order.data?.round_number === 1 &&
      cinShow1Order.data?.is_addon === false &&
      /^\d{4}$/.test(String(cinShow1Order.data?.delivery_code || '')),
      `Cinema order 1 gets independent session + 4-digit delivery code (status=${cinShow1Order.status}, code=${cinShow1Order.data?.delivery_code}, err=${cinShow1Order.data?.error || cinShow1Order.data?.message})`
    );

    const cinShow2Order = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'Show 2 Patron',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      delivery_slot: 'interval',
      payment_intent: 'phonepe_pg',
      idempotency_key: `cin_show2_${ts}`
    });
    assert(
      cinShow2Order.status === 200 &&
      cinShow2Order.data?.session_id !== cinShow1Order.data?.session_id &&
      cinShow2Order.data?.round_number === 1 &&
      cinShow2Order.data?.is_addon === false &&
      cinShow2Order.data?.delivery_slot === 'interval',
      `Multi-show order on same cinema seat does NOT merge sessions and saves interval slot (s1=${cinShow1Order.data?.session_id}, s2=${cinShow2Order.data?.session_id})`
    );

    // Track interval order preserves delivery_slot + delivery_code
    const cinTrackInterval = await reqJson(
      baseUrl,
      'GET',
      `/api/orders/track/${cinShow2Order.data.order_id}?slug=${cinemaSlug}`,
      null,
      undefined,
      { 'X-Order-Tracking-Token': cinShow2Order.data.tracking_token }
    );
    assert(
      cinTrackInterval.status === 200 &&
      cinTrackInterval.data?.delivery_slot === 'interval' &&
      cinTrackInterval.data?.delivery_code === cinShow2Order.data.delivery_code,
      'GET /orders/track/:id exposes cinema delivery_slot and 4-digit delivery_code'
    );

    // Unpaid awaiting_pg interval order must NOT be fired before payment settles
    const unfiredBeforeVerify = await reqJson(baseUrl, 'POST', '/api/admin/cinema/fire-interval-batch', cinemaToken, {
      screen_number: 1
    });
    assert(
      unfiredBeforeVerify.status === 200 && !(unfiredBeforeVerify.data?.order_ids || []).includes(cinShow2Order.data.order_id),
      'fire-interval-batch skips unpaid awaiting_pg interval order'
    );
    await query(
      `UPDATE orders SET is_settled = 1, payment_status = 'paid', status = 'accepted' WHERE id = $1`,
      [cinShow2Order.data.order_id]
    );

    // Admin fires interval batch on Screen 1
    const fireBatchRes = await reqJson(baseUrl, 'POST', '/api/admin/cinema/fire-interval-batch', cinemaToken, {
      screen_number: 1
    });
    assert(
      fireBatchRes.status === 200 &&
      Number(fireBatchRes.data?.fired_count) >= 1 &&
      fireBatchRes.data?.order_ids?.includes(cinShow2Order.data.order_id),
      `POST /admin/cinema/fire-interval-batch fires Screen 1 interval orders (count=${fireBatchRes.data?.fired_count})`
    );
    const firedRow = (await query(`SELECT status, sent_to_kds, interval_batch_fired FROM orders WHERE id = $1`, [cinShow2Order.data.order_id]))[0];
    assert(
      firedRow?.interval_batch_fired === 1 && firedRow?.sent_to_kds === 1 && firedRow?.status === 'preparing',
      'Fired interval order transitions atomically to preparing + sent_to_kds=1'
    );

    // Assign runner & verify natural seat runner sort order (A..B..AA)
    const assignRunnerRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinShow2Order.data.order_id}/assign-runner`, cinemaToken, {
      runner_name: 'Vikram Usher'
    });
    assert(assignRunnerRes.status === 200 && assignRunnerRes.data?.runner_name === 'Vikram Usher', 'PATCH /admin/orders/:id/assign-runner assigns runner name');

    const sortedSeatSample = [
      { id: 1, table_number: 'Screen 2 - Row A - Seat 1' },
      { id: 2, table_number: 'Screen 1 - Row AA - Seat 2' },
      { id: 3, table_number: 'Screen 1 - Row B - Seat 10' },
      { id: 4, table_number: 'Screen 1 - Row A - Seat 14' },
      { id: 5, table_number: 'Screen 1 - Row A - Seat 2' }
    ].sort(compareCinemaSeatOrders).map(o => parseCinemaSeatLocation(o.table_number)?.shortLabel);
    assert(
      sortedSeatSample.join(',') === 'S1-A-2,S1-A-14,S1-B-10,S1-AA-2,S2-A-1',
      `compareCinemaSeatOrders sorts Screen->Row(A..B..AA)->Seat naturally (got ${sortedSeatSample.join(',')})`
    );

    // Prepaid / Direct Merchant UPI Verification Integrity
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, {
      upi_id: 'novacine@okaxis',
      upi_payee_name: 'Nova Multiplex',
      cinema_payment_mode: 'prepaid_only'
    });

    // Reject pay_at_seat when cinema_payment_mode = prepaid_only and UPI is configured
    const blockedPayAtSeat = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'Cash Attempt',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      payment_intent: 'pay_at_seat',
      idempotency_key: `cin_cash_block_${ts}`
    });
    assert(
      blockedPayAtSeat.status === 400 && blockedPayAtSeat.data?.error === 'payment_required_prepaid',
      `prepaid_only rejects pay_at_seat when UPI is configured (status=${blockedPayAtSeat.status}, err=${blockedPayAtSeat.data?.error})`
    );

    // Direct UPI places order as awaiting_verification when PG is not configured (NEVER auto-settled)
    const savedPpCid = process.env.PHONEPE_CLIENT_ID;
    process.env.PHONEPE_CLIENT_ID = '';
    const cinUpiOrder = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'UPI Patron',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      payment_intent: 'upi_direct',
      idempotency_key: `cin_upi_ok_${ts}`
    });
    assert(
      cinUpiOrder.status === 200 && cinUpiOrder.data?.payment_status === 'awaiting_verification',
      'Direct UPI order enters awaiting_verification state'
    );
    process.env.PHONEPE_CLIENT_ID = savedPpCid;
    const preVerifyRow = (await query(`SELECT is_settled, payment_status FROM orders WHERE id = $1`, [cinUpiOrder.data.order_id]))[0];
    assert(preVerifyRow?.is_settled === 0 && preVerifyRow?.payment_status === 'awaiting_verification', 'Direct UPI NEVER auto-settles in DB before admin verification');

    // Customer submits UTR reference cleanly (unauthorized blocked, authorized succeeds without auto-settling)
    const unauthUtr = await reqJson(baseUrl, 'POST', `/api/orders/${cinUpiOrder.data.order_id}/upi-reference`, null, {
      slug: cinemaSlug,
      payment_reference: '412345678901'
    });
    assert(unauthUtr.status === 401, 'Submitting UPI reference requires X-Order-Tracking-Token');

    const authUtr = await reqJson(
      baseUrl,
      'POST',
      `/api/orders/${cinUpiOrder.data.order_id}/upi-reference`,
      null,
      { slug: cinemaSlug, payment_reference: '412345678901' },
      { 'X-Order-Tracking-Token': cinUpiOrder.data.tracking_token }
    );
    assert(authUtr.status === 200 && authUtr.data?.payment_reference === '412345678901', 'Customer UTR reference persisted securely with tracking token');

    // Admin verifies UPI receipt -> settles cleanly
    const adminVerifyUpi = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/verify-payment`, cinemaToken, {
      action: 'verify_upi'
    });
    assert(
      adminVerifyUpi.status === 200 && adminVerifyUpi.data?.is_settled === 1 && adminVerifyUpi.data?.payment_status === 'paid',
      'Admin verify-payment marks direct UPI order settled and paid'
    );
    const verifiedBadge = getOrderPaymentBadge({ is_settled: 1, payment_status: 'paid', payment_method: 'upi_direct' });
    assert(verifiedBadge?.code === 'paid_upi', 'getOrderPaymentBadge renders UPI VERIFIED badge cleanly');

    // Audit security & lifecycle regressions:
    // a) Invalid action & settled reject_upi blocked on verify-payment
    const badVerifyAct = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/verify-payment`, cinemaToken, { action: 'refund' });
    assert(badVerifyAct.status === 400 && badVerifyAct.data?.error === 'invalid_action', 'verify-payment rejects unknown action');

    const rejectSettled = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/verify-payment`, cinemaToken, { action: 'reject_upi' });
    assert(rejectSettled.status === 409 && rejectSettled.data?.error === 'already_settled_pg', 'verify-payment rejects reject_upi on already settled order');

    // b) Invalid screen_number rejected on fire-interval-batch
    const badScreenFire = await reqJson(baseUrl, 'POST', '/api/admin/cinema/fire-interval-batch', cinemaToken, { screen_number: 'abc' });
    assert(badScreenFire.status === 400 && badScreenFire.data?.error === 'invalid_screen_number', 'fire-interval-batch rejects non-numeric screen_number');

    // c) Prepaid Cinema order stays visible in Standalone /api/kitchen/orders even in status=preparing!
    await query(`UPDATE orders SET status = 'preparing', sent_to_kds = 1, kitchen_prepared = 0 WHERE id = $1`, [cinUpiOrder.data.order_id]);
    const kdsPrepaidList = await reqJson(baseUrl, 'GET', `/api/kitchen/orders?slug=${cinemaSlug}`, cinemaToken);
    assert(
      kdsPrepaidList.status === 200 &&
      (kdsPrepaidList.data?.orders || []).some(o => Number(o.id) === Number(cinUpiOrder.data.order_id)),
      'Standalone /api/kitchen/orders includes settled prepaid cinema orders in preparing status'
    );

    // d) Prepaid Cinema order tracking stays alive past 2h before completed
    const threeHoursAgoIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    await query(`UPDATE orders SET created_at = $1 WHERE id = $2`, [threeHoursAgoIso, cinUpiOrder.data.order_id]);
    const prepaidTrack3h = await reqJson(
      baseUrl,
      'GET',
      `/api/orders/track/${cinUpiOrder.data.order_id}?slug=${cinemaSlug}`,
      null,
      undefined,
      { 'X-Order-Tracking-Token': cinUpiOrder.data.tracking_token }
    );
    assert(prepaidTrack3h.status === 200 && prepaidTrack3h.data?.payment_status === 'paid', 'Prepaid Cinema order tracking stays active >2h until delivered/completed');

    // e) Seat delivery requires 4-digit delivery_code verification, then assign-runner rejects completed order
    const missingCodeRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/status`, cinemaToken, { status: 'completed' });
    assert(missingCodeRes.status === 400 && missingCodeRes.data?.error === 'delivery_code_required', `Cinema seat completion rejects missing delivery_code (status=${missingCodeRes.status}, data=${JSON.stringify(missingCodeRes.data)})`);
    const wrongCodeRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/status`, cinemaToken, { status: 'completed', delivery_code: '0000' });
    assert(wrongCodeRes.status === 400 && wrongCodeRes.data?.error === 'invalid_delivery_code', `Cinema seat completion rejects wrong delivery_code (status=${wrongCodeRes.status}, data=${JSON.stringify(wrongCodeRes.data)})`);
    const validCodeRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/status`, cinemaToken, { status: 'completed', delivery_code: cinUpiOrder.data.delivery_code });
    assert(validCodeRes.status === 200, `Cinema seat completion succeeds with valid 4-digit delivery_code (status=${validCodeRes.status}, data=${JSON.stringify(validCodeRes.data)})`);
    const closedRunnerRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${cinUpiOrder.data.order_id}/assign-runner`, cinemaToken, { runner_name: 'Late Runner' });
    assert(closedRunnerRes.status === 400 && closedRunnerRes.data?.error === 'order_closed', 'assign-runner rejects completed order');

    // f) classifyPaymentMethod & isCinemaSeatOrderObj regressions
    const { classifyPaymentMethod } = await import('../utils/analyticsHelper.js');
    const { isCinemaSeatOrderObj } = await import('../../src/utils/cinemaOrderHelpers.js');
    assert(classifyPaymentMethod('cashfree_pg') === 'other', `classifyPaymentMethod("cashfree_pg") must not classify as cash (got "${classifyPaymentMethod('cashfree_pg')}")`);
    assert(isCinemaSeatOrderObj({ order_type: 'seat_service', table_number: '5' }) === true, 'isCinemaSeatOrderObj recognizes order_type=seat_service');

    // g) Cross-show Cinema privacy + active prepaid recall + unpaid Day Closing exclusions
    const cinRestoRows = await query('SELECT id, slug, qr_secret FROM restaurants WHERE LOWER(slug) = LOWER($1)', [cinemaSlug]);
    const cinResto = cinRestoRows[0];
    const scrListRes = await reqJson(baseUrl, 'GET', '/api/admin/cinema/screens', cinemaToken);
    const activeScr = (scrListRes.data?.screens || [])[0];
    const seatListRes = await reqJson(baseUrl, 'GET', `/api/admin/cinema/seats?screen_id=${activeScr.id}`, cinemaToken);
    const seatA1 = (seatListRes.data?.seats || []).find(s => String(s.row_label).toUpperCase() === 'A' && Number(s.seat_number) === 1) || (seatListRes.data?.seats || [])[0];
    const seatCode = `S${activeScr.screen_number}-${String(seatA1.row_label).toUpperCase()}-${seatA1.seat_number}`;
    const seatQrTok = generateHmacQrToken(cinemaSlug, 'cinema_seat', seatCode, cinResto.qr_secret);

    const cinMenuRes = await reqJson(baseUrl, 'GET', `/api/menu-bundle?slug=${cinemaSlug}`);
    const cinTestDish = (cinMenuRes.data?.dishes || [])[0];

    // Verify seat QR presence token first (handles both QR_ONLY and GPS/Staff configured tenants)
    const seatPresVerRes = await reqJson(baseUrl, 'POST', '/api/orders/verify-location', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok
    });
    const seatPresenceToken = seatPresVerRes.data?.presence_token || '';

    // Place a prepaid UPI order (when PG is not configured), verify payment, put on KDS preparing, mark prepared, then recall
    const savedPpCidRecall = process.env.PHONEPE_CLIENT_ID;
    process.env.PHONEPE_CLIENT_ID = '';
    const recallOrdRes = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'upi_direct',
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: Number(cinTestDish.price) || 100, quantity: 1 }]
    });
    process.env.PHONEPE_CLIENT_ID = savedPpCidRecall;
    assert(recallOrdRes.status === 200 && recallOrdRes.data?.order_id, `Cinema UPI order placed cleanly for seat privacy/recall tests (status=${recallOrdRes.status}, body=${JSON.stringify(recallOrdRes.data)})`);

    // Bare active-table with QR token (no prev_order_id) MUST return null on cinema_seat to prevent cross-show stranger leak
    const crossShowPeek = await reqJson(
      baseUrl,
      'GET',
      `/api/orders/active-table?slug=${cinemaSlug}&space_type=cinema_seat&table_number=${encodeURIComponent(seatCode)}&tkn=${encodeURIComponent(seatQrTok)}`
    );
    assert(crossShowPeek.status === 200 && crossShowPeek.data === null, 'GET /orders/active-table isolates cinema_seat across shows without order token');

    // Seat-level live-stream without order token MUST reject on cinema_seat
    const seatStreamReject = await reqJson(
      baseUrl,
      'GET',
      `/api/orders/live-stream?slug=${cinemaSlug}&space_type=cinema_seat&table_number=${encodeURIComponent(seatCode)}&tkn=${encodeURIComponent(seatQrTok)}`
    );
    assert(seatStreamReject.status === 403 && seatStreamReject.data?.error === 'cinema_seat_stream_requires_order_token', 'GET /orders/live-stream requires order token for cinema_seat');

    // Active-table WITH prev_order_id + tracking token returns the guest own prepaid active order even when is_settled=1
    await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${recallOrdRes.data.order_id}/verify-payment`, cinemaToken, { action: 'verify_upi', payment_reference: 'UTR1234567890' });
    await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${recallOrdRes.data.order_id}/status`, cinemaToken, { status: 'preparing', sent_to_kds: 1 });
    const ownActiveTrack = await reqJson(
      baseUrl,
      'GET',
      `/api/orders/active-table?slug=${cinemaSlug}&space_type=cinema_seat&table_number=${encodeURIComponent(seatCode)}&tkn=${encodeURIComponent(seatQrTok)}&prev_order_id=${recallOrdRes.data.order_id}`,
      null,
      undefined,
      { 'X-Order-Tracking-Token': recallOrdRes.data.tracking_token }
    );
    assert(
      ownActiveTrack.status === 200 &&
      Number(ownActiveTrack.data?.id) === Number(recallOrdRes.data.order_id) &&
      ownActiveTrack.data?.payment_status === 'paid',
      'GET /orders/active-table restores own prepaid active cinema order with tracking token'
    );

    // Prepaid active seat blocks DELETE seat (even though is_settled = 1!)
    const deleteActivePrepaidSeat = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/seats/${seatA1.id}`, cinemaToken);
    assert(
      deleteActivePrepaidSeat.status === 409 && deleteActivePrepaidSeat.data?.error === 'active_orders_exist',
      'DELETE /cinema/seats/:id blocks deleting seat with active prepaid order'
    );

    // KDS recall works on active settled prepaid Cinema order
    await query('UPDATE orders SET kitchen_prepared = 1 WHERE id = $1', [recallOrdRes.data.order_id]);
    const kdsRecallPrepaid = await reqJson(
      baseUrl,
      'PATCH',
      `/api/kitchen/orders/${recallOrdRes.data.order_id}/recall?slug=${cinemaSlug}`,
      cinemaToken,
      {}
    );
    assert(
      kdsRecallPrepaid.status === 200 && kdsRecallPrepaid.data?.kitchen_prepared === 0,
      'PATCH /kitchen/orders/:id/recall allows recalling active settled prepaid Cinema order'
    );

    // PUT /api/admin/cinema/screens/:id updates screen name cleanly in SQLite without $2::boolean cast error
    const updScreenRes = await reqJson(baseUrl, 'PUT', `/api/admin/cinema/screens/${activeScr.id}`, cinemaToken, { name: 'IMAX Audi 1' });
    assert(updScreenRes.status === 200 && updScreenRes.data?.screen?.name === 'IMAX Audi 1', 'PUT /cinema/screens/:id works cleanly across SQLite and PG');

    // Day closing report excludes unpaid awaiting_pg & pay_at_seat orders from gross_sales
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { cinema_payment_mode: 'prepaid_preferred' });
    const dayClosingBefore = await reqJson(baseUrl, 'GET', '/api/admin/day-closing/summary', cinemaToken);
    assert(dayClosingBefore.status === 200 && dayClosingBefore.data?.summary !== undefined, 'GET /api/admin/day-closing/summary returns summary');
    const prevGrossSales = Number(dayClosingBefore.data?.summary?.gross_sales || 0);
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, created_at)
       VALUES ($1, $2, 'seat_service', '[]', 250, 'pending', 0, 'cashfree_pg', 'awaiting_pg', CURRENT_TIMESTAMP)`,
      [cinemaId, seatCode]
    );
    const unpaidSeatCashRes = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'pay_at_seat',
      idempotency_key: `cin_pay_at_seat_${Date.now()}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 2 }]
    });
    assert(unpaidSeatCashRes.status === 400 && unpaidSeatCashRes.data?.error === 'payment_required_prepaid', `Cinema seat enforces online/prepaid payment and blocks pay_at_seat (status=${unpaidSeatCashRes.status}, body=${JSON.stringify(unpaidSeatCashRes.data)})`);
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, created_at)
       VALUES ($1, $2, 'seat_service', '[]', 300, 'pending', 0, 'cash', 'pay_at_seat', CURRENT_TIMESTAMP)`,
      [cinemaId, seatCode]
    );
    const dayClosingAfter = await reqJson(baseUrl, 'GET', '/api/admin/day-closing/summary', cinemaToken);
    assert(
      dayClosingAfter.status === 200 &&
      Math.abs(Number(dayClosingAfter.data?.summary?.gross_sales || 0) - prevGrossSales) < 0.01,
      `computeDayClosingReport excludes unpaid awaiting_pg & pay_at_seat orders (before=${prevGrossSales}, after=${dayClosingAfter.data?.summary?.gross_sales})`
    );

    // -------------------------------------------------------------------------
    // REGRESSION SUITE FOR POST-AUDIT BATCH 1-4 FIXES
    // -------------------------------------------------------------------------

    // 1. computeDayClosingReport excludes unsettled status='completed' when payment_status is NULL
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, created_at)
       VALUES ($1, $2, 'seat_service', '[]', 499, 'completed', 0, 'cashfree_pg', NULL, CURRENT_TIMESTAMP)`,
      [cinemaId, seatCode]
    );
    const dayClosingUnsettledComp = await reqJson(baseUrl, 'GET', '/api/admin/day-closing/summary', cinemaToken);
    assert(
      dayClosingUnsettledComp.status === 200 &&
      Math.abs(Number(dayClosingUnsettledComp.data?.summary?.gross_sales || 0) - prevGrossSales) < 0.01,
      `computeDayClosingReport excludes unsettled completed order with NULL payment_status (after=${dayClosingUnsettledComp.data?.summary?.gross_sales})`
    );

    // 2. CSV export excludes unpaid awaiting_pg & pay_at_seat rows
    const csvExportRes = await fetch(`${baseUrl}/api/admin/analytics/export/csv?period=today`, {
      headers: { Authorization: `Bearer ${cinemaToken}` }
    });
    const csvText = await csvExportRes.text();
    assert(
      csvExportRes.status === 200 && !csvText.includes('250'),
      'CSV analytics export excludes awaiting_pg unpaid order row'
    );

    // 3. KDS queue filter & GET /kitchen/orders exclude awaiting_pg + deduplicate interval_queued_orders
    assert(
      isOrderActiveInKitchen({ id: 901, status: 'preparing', kitchen_prepared: 0, is_settled: 0, payment_status: 'awaiting_pg', payment_method: 'cashfree_pg' }) === false,
      'isOrderActiveInKitchen rejects awaiting_pg unpaid gateway order'
    );
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, sent_to_kds, kitchen_prepared, is_settled, payment_method, payment_status, delivery_slot, interval_batch_fired, created_at)
       VALUES ($1, $2, 'seat_service', '[{"dish_id":1,"name":"Nachos","quantity":1,"price":199}]', 199, 'preparing', 1, 0, 0, 'cashfree_pg', 'awaiting_pg', 'interval', 0, CURRENT_TIMESTAMP)`,
      [cinemaId, seatCode]
    );
    const kdsOrdersRes = await reqJson(baseUrl, 'GET', `/api/kitchen/orders?slug=${cinemaSlug}`, cinemaToken);
    assert(
      kdsOrdersRes.status === 200 &&
      !(kdsOrdersRes.data?.orders || []).some(o => o.payment_status === 'awaiting_pg') &&
      !(kdsOrdersRes.data?.interval_queued_orders || []).some(q => (kdsOrdersRes.data?.orders || []).some(o => o.id === q.id)),
      'GET /kitchen/orders excludes awaiting_pg and deduplicates interval_queued_orders from orders'
    );

    // 4. reject_upi clears payment_reference and sets pay_at_seat (cinema) / unpaid (hotel)
    const savedPpCidRej = process.env.PHONEPE_CLIENT_ID;
    process.env.PHONEPE_CLIENT_ID = '';
    const rejUpiRes = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'upi_direct',
      payment_reference: 'UTR_TO_CLEAR_999',
      idempotency_key: `cin_rej_upi_${Date.now()}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 1 }]
    });
    process.env.PHONEPE_CLIENT_ID = savedPpCidRej;
    const rejectActionRes = await reqJson(baseUrl, 'PATCH', `/api/admin/orders/${rejUpiRes.data.order_id}/verify-payment`, cinemaToken, { action: 'reject_upi' });
    assert(
      rejectActionRes.status === 200 &&
      rejectActionRes.data?.payment_status === 'pay_at_seat' &&
      rejectActionRes.data?.payment_reference === null,
      'reject_upi clears payment_reference and sets pay_at_seat for cinema'
    );

    // 5. POST /orders openOrders & 3s debounce ignore awaiting_pg rows on Hotel room
    const pgStaleRoomIns = await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, session_id, round_number, created_at)
       VALUES ($1, 'Room 2', 'room_service', $2, 240, 'pending', 0, 'cashfree_pg', 'awaiting_pg', 'stale_pg_sess', 1, CURRENT_TIMESTAMP) RETURNING id`,
      [hotelId, JSON.stringify([{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }])]
    );
    const pgStaleId = pgStaleRoomIns[0]?.id;
    const hotFreshRoomRes = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '2',
      tkn: tok2,
      presence_token: presenceTok2,
      customer_name: 'Vikram',
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }],
      order_type: 'room_service'
    });
    assert(
      hotFreshRoomRes.status === 200 &&
      Number(hotFreshRoomRes.data?.order_id) !== Number(pgStaleId) &&
      hotFreshRoomRes.data?.session_id !== 'stale_pg_sess',
      'POST /orders ignores awaiting_pg row in 3s debounce and openOrders merge'
    );

    // 6. orderLiveBus passes interval_batch_fired, runner_name, payment_status, payment_reference
    let busEvent = null;
    const unsubBus = subscribeRestaurantOrders(cinemaId, (ev) => { busEvent = ev; });
    publishOrderLiveEvent(cinemaId, {
      orderId: 777,
      interval_batch_fired: 1,
      runner_name: 'Arjun',
      payment_status: 'paid',
      payment_reference: 'UTR_LIVE_1'
    });
    unsubBus();
    assert(
      busEvent?.interval_batch_fired === 1 &&
      busEvent?.runner_name === 'Arjun' &&
      busEvent?.payment_status === 'paid' &&
      busEvent?.payment_reference === 'UTR_LIVE_1',
      'orderLiveBus preserves Cinema & payment metadata on live events'
    );

    // 7. POST /api/admin/cinema/fire-interval-batch enforces plan interval_rush_mode_enabled entitlement
    await query(`UPDATE saas_plans SET interval_rush_mode_enabled = 0 WHERE LOWER(key) = 'cinema_pro'`);
    const blockedFireRes = await reqJson(baseUrl, 'POST', '/api/admin/cinema/fire-interval-batch', cinemaToken, {});
    assert(
      blockedFireRes.status === 403 && blockedFireRes.data?.error === 'feature_not_in_plan',
      'POST /cinema/fire-interval-batch blocks when interval_rush_mode_enabled is 0 on plan'
    );
    await query(`UPDATE saas_plans SET interval_rush_mode_enabled = 1 WHERE LOWER(key) = 'cinema_pro'`);

    // 8. runAutoDataSummarization classifies cashfree_pg into other (NOT cash) and excludes awaiting_pg
    const oldDateStr = new Date(Date.now() - 40 * 86400 * 1000).toISOString();
    await query('UPDATE restaurants SET order_retention_days = 30 WHERE id = $1', [cinemaId]);
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, created_at)
       VALUES ($1, $2, 'seat_service', '[{"dish_id":1,"name":"Tub","quantity":1,"price":300}]', 300, 'completed', 1, 'cashfree_pg', 'paid', $3)`,
      [cinemaId, seatCode, oldDateStr]
    );
    await query(
      `INSERT INTO orders (restaurant_id, table_number, order_type, items, total_amount, status, is_settled, payment_method, payment_status, created_at)
       VALUES ($1, $2, 'seat_service', '[{"dish_id":1,"name":"Cola","quantity":1,"price":90}]', 90, 'pending', 0, 'cashfree_pg', 'awaiting_pg', $3)`,
      [cinemaId, seatCode, oldDateStr]
    );
    await runAutoDataSummarization();
    const archRows = await query('SELECT * FROM daily_sales_summaries WHERE restaurant_id = $1', [cinemaId]);
    const totalArchOther = (archRows || []).reduce((acc, r) => {
      try { return acc + Number(JSON.parse(r.payment_methods_summary || '{}').other || 0); } catch { return acc; }
    }, 0);
    const totalArchCash = (archRows || []).reduce((acc, r) => {
      try { return acc + Number(JSON.parse(r.payment_methods_summary || '{}').cash || 0); } catch { return acc; }
    }, 0);
    assert(
      Math.abs(totalArchOther - 300) < 0.01 && Math.abs(totalArchCash - 0) < 0.01,
      `runAutoDataSummarization routes cashfree_pg to other and excludes awaiting_pg (other=${totalArchOther}, cash=${totalArchCash})`
    );

    // 9. SuperAdmin revoke-free-access preserves Cinema vertical tier instead of resetting to 'pro' @ 999
    await reqJson(baseUrl, 'POST', `/api/superadmin/restaurants/${cinemaId}/grant-free-access`, superToken, { duration_days: 7 });
    await query(`UPDATE restaurants SET plan_tier = 'vip', plan_price = 0, trial_ends_at = NULL WHERE id = $1`, [cinemaId]);
    await query(`UPDATE subscriptions SET status = 'cancelled' WHERE restaurant_id = $1`, [cinemaId]);
    const revokeCinRes = await reqJson(baseUrl, 'POST', `/api/superadmin/restaurants/${cinemaId}/revoke-free-access`, superToken, {});
    const afterRevokeCin = (await query('SELECT plan_tier, plan_price FROM restaurants WHERE id = $1', [cinemaId]))[0];
    assert(
      revokeCinRes.status === 200 &&
      afterRevokeCin?.plan_tier === 'cinema_pro' &&
      Number(afterRevokeCin?.plan_price) > 1000,
      `SuperAdmin revoke-free-access preserves cinema_pro tier (got tier=${afterRevokeCin?.plan_tier}, price=${afterRevokeCin?.plan_price})`
    );
    // Restore active subscription on cinemaId for subsequent tests
    const futureExp = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    await query(`UPDATE restaurants SET mandate_status = 'active', subscription_type = 'PAID', plan_expires_at = $1 WHERE id = $2`, [futureExp, cinemaId]);
    await query(`UPDATE subscriptions SET status = 'active', current_period_end = $1 WHERE restaurant_id = $2`, [futureExp, cinemaId]);

    // 10. SuperAdmin PUT /restaurants/:id rejects cross-vertical plan_tier and persists total_cabins/total_vip/verification mode
    const crossPlanRes = await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${restId}`, superToken, {
      service_model: 'dine_in',
      plan_tier: 'cinema_pro'
    });
    assert(crossPlanRes.status === 400, 'PUT /superadmin/restaurants/:id rejects cinema plan on dining restaurant');

    const capUpdateRes = await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${restId}`, superToken, {
      total_cabins: 4,
      total_vip: 2,
      table_verification_mode: 'QR_ONLY'
    });
    const capUpdatedRow = (await query('SELECT total_cabins, total_vip, table_verification_mode FROM restaurants WHERE id = $1', [restId]))[0];
    assert(
      capUpdateRes.status === 200 &&
      Number(capUpdatedRow?.total_cabins) === 4 &&
      Number(capUpdatedRow?.total_vip) === 2 &&
      capUpdatedRow?.table_verification_mode === 'QR_ONLY',
      'PUT /superadmin/restaurants/:id persists total_cabins, total_vip, and table_verification_mode'
    );

    // 11. customerHelpers isCustomerSpaceValid enforces seat bounds & plan permissions
    assert(
      isCustomerSpaceValid({ currentTableNum: 'S1-A-200', currentSpaceType: 'cinema_seat', info: { total_screens: 2, total_seats: 100 } }) === false &&
      isCustomerSpaceValid({ currentTableNum: 'S1-A-10', currentSpaceType: 'cinema_seat', info: { total_screens: 2, total_seats: 100, permissions: { seats_enabled: false } } }) === false,
      'isCustomerSpaceValid enforces total_seats max bound and plan seats_enabled permission'
    );

    // 12. POST /orders honors allow_digital_ordering: false menu preference
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { allow_digital_ordering: false });
    const blockedDigitalOrd = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 1 }]
    });
    assert(
      blockedDigitalOrd.status === 403 && blockedDigitalOrd.data?.error === 'ordering_disabled',
      'POST /orders blocks non-counter order when allow_digital_ordering is false'
    );
    await reqJson(baseUrl, 'PUT', '/api/admin/settings', cinemaToken, { allow_digital_ordering: true });

    // 13. Call Staff / Seat Assistance defaults OFF across Cinema plans & is controllable via SuperAdmin Plan + Per-Shop override
    const defCinCapCheck = resolveTenantCapabilities({ business_type: 'cinema_theatre', service_model: 'cinema', plan_tier: 'cinema_pro' });
    assert(defCinCapCheck.seat_assistance_enabled === false, 'Cinema Pro defaults seat_assistance_enabled to false');

    const cinBundleDefault = await reqJson(baseUrl, 'GET', `/api/menu-bundle?slug=${cinemaSlug}`);
    assert(
      cinBundleDefault.status === 200 && cinBundleDefault.data?.info?.permissions?.seat_assistance_enabled === false,
      'GET /menu-bundle reports seat_assistance_enabled=false by default on Cinema'
    );

    const blockedCinSr = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      request_type: 'usher',
      note: 'Need napkin at seat'
    });
    assert(
      blockedCinSr.status === 403 && blockedCinSr.data?.error === 'feature_not_in_plan',
      'POST /api/service-requests blocks Cinema Call Staff by default (403 feature_not_in_plan)'
    );

    // SuperAdmin Per-Shop Force Enable (1) unlocks Call Staff for this Cinema only
    const shopForceOnRes = await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${cinemaId}`, superToken, {
      seat_assistance_enabled: 1
    });
    assert(shopForceOnRes.status === 200, 'SuperAdmin PUT /restaurants/:id enables per-shop seat_assistance_enabled override');
    const unlockedCinSr = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      request_type: 'usher',
      note: 'Bring water bottle'
    });
    assert(
      unlockedCinSr.status === 200 && unlockedCinSr.data?.success === true,
      'POST /api/service-requests succeeds after SuperAdmin per-shop override (1)'
    );

    // SuperAdmin revert override back to inherit (null) re-locks per plan default (0)
    await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${cinemaId}`, superToken, {
      seat_assistance_enabled: null
    });
    const relockedCinSr = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      request_type: 'usher'
    });
    assert(
      relockedCinSr.status === 403 && relockedCinSr.data?.error === 'feature_not_in_plan',
      'POST /api/service-requests re-locks when per-shop override reverts to null (Follow Plan Default)'
    );

    // SuperAdmin Plan Matrix ON enables Cinema Pro plan, while Per-Shop Force OFF (0) overrides it
    const planOnRes = await reqJson(baseUrl, 'PUT', '/api/superadmin/plans/cinema_pro', superToken, {
      seat_assistance_enabled: 1
    });
    assert(planOnRes.status === 200, 'SuperAdmin PUT /plans/cinema_pro turns on seat_assistance_enabled');
    const planUnlockedSr = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      request_type: 'usher'
    });
    assert(planUnlockedSr.status === 200, 'POST /api/service-requests succeeds when Cinema plan enables seat_assistance_enabled');

    await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${cinemaId}`, superToken, {
      seat_assistance_enabled: 0
    });
    const shopForceOffSr = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      request_type: 'usher'
    });
    assert(
      shopForceOffSr.status === 403 && shopForceOffSr.data?.error === 'feature_not_in_plan',
      'SuperAdmin per-shop Force OFF (0) overrides enabled plan cleanly'
    );
    await reqJson(baseUrl, 'PUT', '/api/superadmin/plans/cinema_pro', superToken, { seat_assistance_enabled: 0 });
    await reqJson(baseUrl, 'PUT', `/api/superadmin/restaurants/${cinemaId}`, superToken, { seat_assistance_enabled: null });

    const publicPlansRes = await reqJson(baseUrl, 'GET', '/api/plans');
    const pubCinPro = (publicPlansRes.data || []).find(p => p.key === 'cinema_pro');
    const pubHotelPro = (publicPlansRes.data || []).find(p => p.key === 'hotel_pro');
    assert(pubCinPro && pubCinPro.seat_assistance_enabled === false, 'Public GET /api/plans exposes seat_assistance_enabled=false for cinema_pro');
    assert(pubHotelPro && pubHotelPro.seat_assistance_enabled === true, 'Public GET /api/plans exposes seat_assistance_enabled=true for hotel_pro');

    const cinSubCheck = await reqJson(baseUrl, 'GET', '/api/admin/subscription-status', cinemaToken);
    assert(cinSubCheck.status === 200 && cinSubCheck.data?.permissions?.seat_assistance_enabled === false, 'Admin /subscription-status exposes seat_assistance_enabled=false for cinema_pro');

    // Short plan_tier ('pro' on Hotel -> maps to 'hotel_pro') + stale cache precedence check
    const hotSlugRow = (await query(`SELECT slug FROM restaurants WHERE id = $1`, [hotelId]))[0];
    const resolvedHotelSlug = hotSlugRow?.slug;
    await query(`UPDATE restaurants SET plan_tier = 'pro' WHERE id = $1`, [hotelId]);
    await reqJson(baseUrl, 'PUT', '/api/superadmin/plans/hotel_pro', superToken, { seat_assistance_enabled: 0 });
    const hotelShortTierBundle = await reqJson(baseUrl, 'GET', `/api/menu-bundle?slug=${resolvedHotelSlug}`);
    const hotelShortTierSub = await reqJson(baseUrl, 'GET', '/api/admin/subscription-status', hotelToken);
    assert(
      hotelShortTierBundle.status === 200 &&
      hotelShortTierBundle.data?.info?.seat_assistance_enabled === false &&
      hotelShortTierSub.data?.permissions?.seat_assistance_enabled === false,
      'Hotel with short plan_tier="pro" strictly honors hotel_pro seat_assistance_enabled=0 across public and admin endpoints'
    );
    await reqJson(baseUrl, 'PUT', '/api/superadmin/plans/hotel_pro', superToken, { seat_assistance_enabled: 1 });
    await query(`UPDATE restaurants SET plan_tier = 'hotel_pro' WHERE id = $1`, [hotelId]);

    const staleCacheCaps = resolveTenantCapabilities(
      { seat_assistance_enabled: true, seat_assistance_override: null, service_model: 'dine_in', plan_tier: 'pro' },
      {},
      { permissions: { seat_assistance_enabled: false } }
    );
    assert(staleCacheCaps.seat_assistance_enabled === false, 'resolveTenantCapabilities prefers fresh subscriptionStatus permission when seat_assistance_override is null');

    const { PRODUCTION_MIGRATION_DDL } = await import('../scripts/migrate_production_postgres.js');
    const prodMigNames = PRODUCTION_MIGRATION_DDL.map(m => m.name);
    assert(prodMigNames.includes('column:saas_plans.seat_assistance_enabled'), 'PRODUCTION_MIGRATION_DDL includes saas_plans.seat_assistance_enabled');
    assert(prodMigNames.includes('column:restaurants.seat_assistance_enabled'), 'PRODUCTION_MIGRATION_DDL includes restaurants.seat_assistance_enabled');
    assert(prodMigNames.includes('seed:cinema_seat_assistance_default_0'), 'PRODUCTION_MIGRATION_DDL includes cinema seat_assistance default seed');

    // 14. Post-Audit Cinema E2E Flow Enhancements
    console.log('\n🎬 Testing Cinema E2E Flow Enhancements (QR, Cashfree Retry/UPI Fallback, Capabilities, Onboarding, POS Interval & Reports)...');

    // 14a. ?type=cinema_seat query alias + exact cinema_roster validation (active Screen 2 passes even if Screen 1 inactive; deleted seat rejected)
    const parsedTypeAlias = parseCustomerSpaceFromLocation('?type=cinema_seat&table=S2-B-3&tkn=deadbeef1234', '/menu/nova');
    assert(parsedTypeAlias.type === 'cinema_seat' && parsedTypeAlias.num === 'S2-B-3', 'parseCustomerSpaceFromLocation supports ?type= query alias');

    const rosterSample = {
      configured_screens: true,
      active_screen_numbers: [2],
      has_seats: true,
      active_seat_codes: ['S2-A-1', 'S2-A-2']
    };
    assert(
      isCustomerSpaceValid({
        hasValidTokenShape: true,
        currentSpaceType: 'cinema_seat',
        currentTableNum: 'S2-A-1',
        info: { total_screens: 2, total_seats: 120, cinema_roster: rosterSample }
      }) === true &&
      isCustomerSpaceValid({
        hasValidTokenShape: true,
        currentSpaceType: 'cinema_seat',
        currentTableNum: 'S1-A-1',
        info: { total_screens: 2, total_seats: 120, cinema_roster: rosterSample }
      }) === false &&
      isCustomerSpaceValid({
        hasValidTokenShape: true,
        currentSpaceType: 'cinema_seat',
        currentTableNum: 'S2-A-99',
        info: { total_screens: 2, total_seats: 120, cinema_roster: rosterSample }
      }) === false,
      'isCustomerSpaceValid enforces exact active screen & seat codes from cinema_roster'
    );

    const cinInfoWithRoster = await reqJson(baseUrl, 'GET', `/api/info?slug=${cinemaSlug}`);
    assert(
      cinInfoWithRoster.status === 200 &&
      cinInfoWithRoster.data?.cinema_roster?.has_seats === true &&
      Array.isArray(cinInfoWithRoster.data?.cinema_roster?.active_seat_codes) &&
      cinInfoWithRoster.data.cinema_roster.active_seat_codes.includes(seatCode),
      'GET /api/info returns authoritative cinema_roster for live seat QR validation'
    );

    // 14b. cinema_basic seed + resolveTenantCapabilities lock interval_rush_mode_enabled & seat_runner_dispatch_enabled
    const cinBasicPlanRow = (await query(`SELECT interval_rush_mode_enabled, seat_runner_dispatch_enabled FROM saas_plans WHERE LOWER(key) = 'cinema_basic'`))[0];
    const cinBasicCaps = resolveTenantCapabilities({ business_type: 'cinema_theatre', service_model: 'cinema', plan_tier: 'cinema_basic' });
    assert(
      Number(cinBasicPlanRow?.interval_rush_mode_enabled) === 0 &&
      Number(cinBasicPlanRow?.seat_runner_dispatch_enabled) === 0 &&
      cinBasicCaps.interval_rush_mode_enabled === false &&
      cinBasicCaps.seat_runner_dispatch_enabled === false,
      'cinema_basic locks interval_rush_mode_enabled and seat_runner_dispatch_enabled in DB and capability resolver'
    );

    // 14c. Onboarding completion auto-seeds restaurant_cinema_screens & seats when total_screens > 0 and none exist yet
    const onboardCinRes = await reqJson(baseUrl, 'POST', '/api/superadmin/restaurants', superToken, {
      name: 'Onboard Auto Cinema',
      slug: `onboard-cin-${ts}`,
      phone: `98765${String(ts).slice(-5)}`,
      owner_username: `onb_cin_${ts}`,
      owner_password: 'Password123!',
      plan_tier: 'cinema_pro',
      business_type: 'cinema_theatre',
      service_model: 'cinema',
      total_screens: 2,
      total_seats: 20,
      onboarding_mode: 'active'
    });
    const onbCinId = onboardCinRes.data?.restaurant?.id || onboardCinRes.data?.id;
    const onbCinToken = jwt.sign({ id: 205, restaurant_id: onbCinId, role: 'restaurant_admin', username: `onb_cin_${ts}` }, JWT_SECRET, { expiresIn: '2h' });
    await query('DELETE FROM restaurant_cinema_seats WHERE restaurant_id = $1', [onbCinId]);
    await query('DELETE FROM restaurant_cinema_screens WHERE restaurant_id = $1', [onbCinId]);
    const onbComplete = await reqJson(baseUrl, 'POST', '/api/admin/onboarding/complete', onbCinToken, {
      total_screens: 2,
      total_seats: 20,
      latitude: 28.6139,
      longitude: 77.2090
    });
    const autoScreens = await query('SELECT screen_number FROM restaurant_cinema_screens WHERE restaurant_id = $1 ORDER BY screen_number ASC', [onbCinId]);
    const autoSeats = await query('SELECT id FROM restaurant_cinema_seats WHERE restaurant_id = $1', [onbCinId]);
    assert(
      onbComplete.status === 200 && autoScreens.length === 2 && autoSeats.length >= 2,
      `POST /admin/onboarding/complete auto-seeds cinema screens & seats (screens=${autoScreens.length}, seats=${autoSeats.length})`
    );

    // 14d. awaiting_pg Cinema order allows switching to direct UPI UTR fallback, while settled cashfree_pg remains locked
    const pgFallbackOrd = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'phonepe_pg',
      delivery_slot: 'interval',
      idempotency_key: `cin_pg_fb_${ts}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 200, quantity: 1 }]
    });
    assert(pgFallbackOrd.status === 200 && pgFallbackOrd.data?.payment_status === 'awaiting_pg', 'Cinema phonepe_pg order enters awaiting_pg');

    const pgToUpiRes = await reqJson(
      baseUrl,
      'POST',
      `/api/orders/${pgFallbackOrd.data.order_id}/upi-reference`,
      null,
      { slug: cinemaSlug, payment_reference: '498765432109' },
      { 'X-Order-Tracking-Token': pgFallbackOrd.data.tracking_token }
    );
    assert(
      pgToUpiRes.status === 200 && pgToUpiRes.data?.payment_status === 'awaiting_verification',
      'POST /orders/:id/upi-reference allows switching unpaid awaiting_pg order to UPI awaiting_verification fallback'
    );

    // 14e. Cashfree webhook retry resilience: matches older gateway order_id (`tq_cust_<restoId>_<ordId>_<ts>`) even after DB cf_order_id changed
    if (!process.env.CASHFREE_SECRET_KEY) process.env.CASHFREE_SECRET_KEY = 'test_cf_webhook_secret';
    const { getCashfreeConfigAsync } = await import('../services/cashfree.js');
    const cfCfg = await getCashfreeConfigAsync();
    const cfWhSecret = cfCfg?.clientSecret || process.env.CASHFREE_CLIENT_SECRET || process.env.CASHFREE_SECRET_KEY;
    const cryptoMod = await import('crypto');

    const pgWebhookOrd = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'cashfree_pg',
      delivery_slot: 'interval',
      idempotency_key: `cin_pg_wh_${ts}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 180, quantity: 1 }]
    });
    const whOrdId = pgWebhookOrd.data?.order_id;
    const oldAttemptCfId = `tq_cust_${cinemaId}_${whOrdId}_${ts - 5000}`;
    const newerAttemptCfId = `tq_cust_${cinemaId}_${whOrdId}_${ts}`;
    await query('UPDATE orders SET cf_order_id = $1 WHERE id = $2', [newerAttemptCfId, whOrdId]);

    const whTs = String(Math.floor(Date.now() / 1000));
    const whPayloadObj = {
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: oldAttemptCfId, order_amount: 180, order_status: 'PAID' },
        payment: { cf_payment_id: `cfp_retry_${ts}`, payment_amount: 180, payment_status: 'SUCCESS' }
      }
    };
    const whRaw = JSON.stringify(whPayloadObj);
    const whSig = cryptoMod.createHmac('sha256', cfWhSecret).update(whTs + whRaw).digest('base64');
    const whRes = await fetch(`${baseUrl}/api/payment/webhook/cashfree`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-timestamp': whTs,
        'x-webhook-signature': whSig
      },
      body: whRaw
    });
    const afterWhRow = (await query('SELECT is_settled, payment_status, payment_method, status, sent_to_kds, delivery_slot FROM orders WHERE id = $1', [whOrdId]))[0];
    assert(
      whRes.status === 200 &&
      afterWhRow?.is_settled === 1 &&
      afterWhRow?.payment_status === 'paid' &&
      afterWhRow?.payment_method === 'cashfree_pg' &&
      afterWhRow?.delivery_slot === 'interval' &&
      afterWhRow?.status === 'accepted' &&
      Number(afterWhRow?.sent_to_kds) === 0,
      `Cashfree webhook matches older retry cf_order_id via order_id regex and preserves interval hold (status=${afterWhRow?.status}, kds=${afterWhRow?.sent_to_kds})`
    );

    // Locked check: settled cashfree_pg order CANNOT be overwritten by /upi-reference
    const lockedUpiAttempt = await reqJson(
      baseUrl,
      'POST',
      `/api/orders/${whOrdId}/upi-reference`,
      null,
      { slug: cinemaSlug, payment_reference: '999999999999' },
      { 'X-Order-Tracking-Token': pgWebhookOrd.data.tracking_token }
    );
    assert(
      lockedUpiAttempt.status === 200 && lockedUpiAttempt.data?.already_settled === true,
      'Settled cashfree_pg order ignores late /upi-reference overwrite (already_settled=true)'
    );
    const afterLockedCheck = (await query('SELECT payment_method FROM orders WHERE id = $1', [whOrdId]))[0];
    assert(afterLockedCheck?.payment_method === 'cashfree_pg', 'Settled cashfree_pg order keeps payment_method=cashfree_pg');

    // 14f. POS Interval order creation + plan lock + Day Closing online_pg_sales + CSV Seat / Screen header
    const posIntervalRes = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', cinemaToken, {
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 1 }],
      order_type: 'dine_in',
      space_type: 'cinema_seat',
      table_number: seatCode,
      payment_method: 'cash',
      delivery_slot: 'interval',
      idempotency_key: `pos_cin_int_${ts}`
    });
    assert(
      posIntervalRes.status === 200 &&
      posIntervalRes.data?.order?.delivery_slot === 'interval' &&
      Number(posIntervalRes.data?.order?.sent_to_kds) === 0 &&
      /^\d{4}$/.test(String(posIntervalRes.data?.order?.delivery_code || '')),
      `POST /admin/pos-order creates cinema seat Interval hold ticket with sent_to_kds=0 and 4-digit delivery_code (status=${posIntervalRes.status}, code=${posIntervalRes.data?.order?.delivery_code})`
    );

    await query(`UPDATE saas_plans SET interval_rush_mode_enabled = 0 WHERE LOWER(key) = 'cinema_pro'`);
    const posIntervalBlocked = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', cinemaToken, {
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 1 }],
      order_type: 'dine_in',
      space_type: 'cinema_seat',
      table_number: seatCode,
      payment_method: 'cash',
      delivery_slot: 'interval',
      idempotency_key: `pos_cin_int_blk_${ts}`
    });
    assert(posIntervalBlocked.status === 403 && posIntervalBlocked.data?.error === 'feature_locked', 'POST /admin/pos-order blocks delivery_slot=interval when plan disables interval_rush_mode_enabled');
    await query(`UPDATE saas_plans SET interval_rush_mode_enabled = 1 WHERE LOWER(key) = 'cinema_pro'`);

    const dayClosingPgSummary = await reqJson(baseUrl, 'GET', '/api/admin/day-closing/summary', cinemaToken);
    assert(
      dayClosingPgSummary.status === 200 && Number(dayClosingPgSummary.data?.summary?.online_pg_sales || 0) >= 180,
      `Day closing summary exposes online_pg_sales for Cashfree PG orders (got ${dayClosingPgSummary.data?.summary?.online_pg_sales})`
    );

    const csvVertHdrRes = await fetch(`${baseUrl}/api/admin/analytics/export/csv?period=today`, {
      headers: { Authorization: `Bearer ${cinemaToken}` }
    });
    const csvVertHdrText = await csvVertHdrRes.text();
    assert(
      csvVertHdrRes.status === 200 && csvVertHdrText.includes('Seat / Screen'),
      'CSV analytics export uses Cinema-specific "Seat / Screen" column header'
    );

    // 14g. PhonePe PG v2: public menu-bundle exposes phonepe_pg_enabled=true & cashfree_pg_enabled=false, and phonepe-webhook settles awaiting_pg order
    const ppMenuBundle = await reqJson(baseUrl, 'GET', `/api/menu-bundle?slug=${encodeURIComponent(cinemaSlug)}`);
    assert(
      ppMenuBundle.status === 200 &&
      ppMenuBundle.data?.info?.phonepe_pg_enabled === true &&
      ppMenuBundle.data?.info?.cashfree_pg_enabled === false,
      'GET /api/menu-bundle exposes phonepe_pg_enabled=true and cashfree_pg_enabled=false'
    );
    const ppOrdRes = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'phonepe_pg',
      delivery_slot: 'interval',
      idempotency_key: `cin_pp_wh_${ts}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 160, quantity: 1 }]
    });
    const ppOrdId = ppOrdRes.data?.order_id;
    const ppMerchantId = `tq_pp_${cinemaId}_${ppOrdId}_${ts}`;
    await query('UPDATE orders SET cf_order_id = $1 WHERE id = $2', [ppMerchantId, ppOrdId]);
    const ppWhAuth = cryptoMod.createHash('sha256').update(`${process.env.PHONEPE_WEBHOOK_USERNAME}:${process.env.PHONEPE_WEBHOOK_PASSWORD}`).digest('hex');
    const ppWhRes = await reqJson(
      baseUrl,
      'POST',
      '/api/payment/phonepe-webhook',
      null,
      {
        event: 'checkout.order.completed',
        payload: {
          merchantOrderId: ppMerchantId,
          state: 'COMPLETED',
          amount: 16000,
          paymentDetails: [{ transactionId: `pp_txn_${ts}` }]
        }
      },
      { Authorization: ppWhAuth }
    );
    assert(ppWhRes.status === 200, `PhonePe webhook returns 200 (got ${ppWhRes.status})`);
    const ppOrdAfter = (await query('SELECT payment_method, payment_status, is_settled, payment_reference, status, sent_to_kds FROM orders WHERE id = $1', [ppOrdId]))[0];
    assert(
      ppOrdAfter?.payment_method === 'phonepe_pg' &&
      ppOrdAfter?.payment_status === 'paid' &&
      Number(ppOrdAfter?.is_settled) === 1 &&
      ppOrdAfter?.payment_reference === `pp_txn_${ts}` &&
      ppOrdAfter?.status === 'accepted' &&
      Number(ppOrdAfter?.sent_to_kds) === 0,
      'PhonePe webhook settles awaiting_pg order as phonepe_pg and preserves interval KDS hold'
    );

    // 14h. Per-business PhonePe PG credentials: Admin saves own keys, secret is never leaked, and tenant config overrides platform fallback
    const saveTenantPp = await reqJson(baseUrl, 'PUT', '/api/admin/phonepe-settings', cinemaToken, {
      phonepe_client_id: 'TENANT_CINEMA_CID',
      phonepe_client_secret: 'TENANT_CINEMA_SECRET_999',
      phonepe_client_version: '2',
      phonepe_env: 'production',
      phonepe_webhook_username: 'tenant_wh_u',
      phonepe_webhook_password: 'tenant_wh_p'
    });
    assert(
      saveTenantPp.status === 200 &&
      saveTenantPp.data?.phonepe_configured === true &&
      saveTenantPp.data?.phonepe_secret_configured === true &&
      saveTenantPp.data?.phonepe_client_secret === undefined &&
      saveTenantPp.data?.phonepe_webhook_password === undefined,
      'PUT /api/admin/phonepe-settings saves tenant keys and masks raw secrets'
    );
    const getAdminSetMasked = await reqJson(baseUrl, 'GET', '/api/admin/settings', cinemaToken);
    assert(
      getAdminSetMasked.status === 200 &&
      getAdminSetMasked.data?.phonepe_client_secret === undefined &&
      getAdminSetMasked.data?.phonepe_webhook_password === undefined &&
      getAdminSetMasked.data?.phonepe_secret_configured === true,
      'GET /api/admin/settings never leaks raw PhonePe secrets'
    );
    const rawEncryptedDbRow = (await query('SELECT phonepe_client_secret, phonepe_webhook_password FROM restaurants WHERE id = $1', [cinemaId]))[0];
    assert(
      String(rawEncryptedDbRow?.phonepe_client_secret || '').startsWith('enc:v1:') &&
      !String(rawEncryptedDbRow?.phonepe_client_secret || '').includes('TENANT_CINEMA_SECRET_999') &&
      String(rawEncryptedDbRow?.phonepe_webhook_password || '').startsWith('enc:v1:') &&
      !String(rawEncryptedDbRow?.phonepe_webhook_password || '').includes('tenant_wh_p'),
      'PhonePe client_secret & webhook_password are stored AES-256-GCM encrypted in DB'
    );
    const { getPhonePeConfigForRestaurant } = await import('../services/phonepe.js');
    const tenantPpCfg = await getPhonePeConfigForRestaurant(cinemaId);
    assert(
      tenantPpCfg.source === 'tenant' &&
      tenantPpCfg.clientId === 'TENANT_CINEMA_CID' &&
      tenantPpCfg.clientSecret === 'TENANT_CINEMA_SECRET_999' &&
      tenantPpCfg.webhookPassword === 'tenant_wh_p' &&
      tenantPpCfg.environment === 'production' &&
      tenantPpCfg.clientVersion === '2',
      'getPhonePeConfigForRestaurant decrypts business-specific PhonePe credentials'
    );
    const blockedUpiWhenPgActive = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      table_number: 'S1-A-2',
      space_type: 'cinema_seat',
      tkn: cinSeatTokenA2,
      presence_token: cinPresenceA2,
      customer_name: 'PG Only Patron',
      items: [{ dish_id: cinDish[0].id, name: 'Caramel Popcorn', price: 180, quantity: 1 }],
      total_amount: 180,
      payment_intent: 'upi_direct',
      idempotency_key: `cin_pg_only_block_${ts}`
    });
    assert(
      blockedUpiWhenPgActive.status === 400 && blockedUpiWhenPgActive.data?.error === 'payment_required_online_pg',
      `Cinema seat rejects upi_direct when PhonePe PG is configured (status=${blockedUpiWhenPgActive.status}, err=${blockedUpiWhenPgActive.data?.error})`
    );

    // 14i. PhonePe v2 Partial & Full Refund + Day Closing adjustment
    const missingReasonRef = await reqJson(baseUrl, 'POST', `/api/admin/orders/${ppOrdId}/refund`, cinemaToken, {});
    assert(missingReasonRef.status === 400 && missingReasonRef.data?.error === 'refund_reason_required', 'PhonePe refund requires reason');
    const overAmtRef = await reqJson(baseUrl, 'POST', `/api/admin/orders/${ppOrdId}/refund`, cinemaToken, { amount: 99999, reason: 'Too high' });
    assert(overAmtRef.status === 400 && overAmtRef.data?.error === 'invalid_refund_amount', 'PhonePe refund rejects amount exceeding order total');

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const u = String(url || '');
      if (u.includes('/oauth/token')) {
        return new Response(JSON.stringify({ access_token: 'mock_pp_tok', expires_at: Math.floor(Date.now() / 1000) + 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.includes('/payments/v2/refund')) {
        return new Response(JSON.stringify({ refundId: `PP_REF_${Date.now()}`, state: 'COMPLETED', amount: 6000 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(url, opts);
    };
    try {
      const partRefRes = await reqJson(baseUrl, 'POST', `/api/admin/orders/${ppOrdId}/refund`, cinemaToken, { amount: 60, reason: '1 item out of stock' });
      assert(
        partRefRes.status === 200 && partRefRes.data?.payment_status === 'partially_refunded' && Number(partRefRes.data?.total_refunded) === 60,
        `PhonePe partial refund succeeds (status=${partRefRes.status}, ps=${partRefRes.data?.payment_status}, ref=${partRefRes.data?.total_refunded})`
      );
      const fullRefRes = await reqJson(baseUrl, 'POST', `/api/admin/orders/${ppOrdId}/refund`, cinemaToken, { reason: 'Show cancelled' });
      assert(
        fullRefRes.status === 200 && fullRefRes.data?.payment_status === 'refunded' && fullRefRes.data?.full_refund === true,
        `PhonePe full refund settles remaining balance & cancels order (status=${fullRefRes.status}, ps=${fullRefRes.data?.payment_status})`
      );
      const alreadyRefRes = await reqJson(baseUrl, 'POST', `/api/admin/orders/${ppOrdId}/refund`, cinemaToken, { reason: 'Duplicate' });
      assert(alreadyRefRes.status === 400 && alreadyRefRes.data?.error === 'already_refunded', 'PhonePe refund blocks duplicate refund after full refund');
    } finally {
      globalThis.fetch = origFetch;
    }

    // 14j. Single-seat active toggle (PUT /api/admin/cinema/seats/:id), Standalone Runner APIs & Granular Day Closing breakdown
    const seatsBeforeToggle = await reqJson(baseUrl, 'GET', '/api/admin/cinema/seats', cinemaToken);
    const freeSeat = (seatsBeforeToggle.data?.seats || []).find(s => String(s.seat_code) === 'S1-AA-1');
    assert(Boolean(freeSeat), 'Found free seat S1-AA-1 for single-seat toggle test');
    const pauseSeatRes = await reqJson(baseUrl, 'PUT', `/api/admin/cinema/seats/${freeSeat.id}`, cinemaToken, { active: 0 });
    assert(pauseSeatRes.status === 200 && pauseSeatRes.data?.seat?.active === 0, 'PUT /cinema/seats/:id pauses single seat');
    const activateSeatRes = await reqJson(baseUrl, 'PUT', `/api/admin/cinema/seats/${freeSeat.id}`, cinemaToken, { active: 1 });
    assert(activateSeatRes.status === 200 && activateSeatRes.data?.seat?.active === 1, 'PUT /cinema/seats/:id reactivates single seat');

    // Standalone Runner APIs (with KDS/Admin JWT)
    const runnerOrdCreate = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'phonepe_pg',
      idempotency_key: `cin_runner_standalone_${ts}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 140, quantity: 1 }]
    });
    const rOrdId = runnerOrdCreate.data?.order_id;
    const rCode = runnerOrdCreate.data?.delivery_code;
    await query(`UPDATE orders SET is_settled = 1, payment_status = 'paid', status = 'preparing', sent_to_kds = 1, kitchen_prepared = 1 WHERE id = $1`, [rOrdId]);

    const runnerListRes = await reqJson(baseUrl, 'GET', `/api/runner/orders?slug=${encodeURIComponent(cinemaSlug)}`, cinemaToken);
    const listedRunnerOrd = (runnerListRes.data?.orders || []).find(o => o.id === rOrdId);
    assert(runnerListRes.status === 200 && Boolean(listedRunnerOrd), 'GET /api/runner/orders lists active cinema seat orders');
    assert(listedRunnerOrd?.delivery_code === undefined && listedRunnerOrd?.requires_delivery_code === true, 'GET /api/runner/orders hides raw delivery_code and exposes requires_delivery_code');
    const runnerClaimRes = await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${rOrdId}/claim?slug=${encodeURIComponent(cinemaSlug)}`, cinemaToken, { runner_name: 'Arjun Runner' });
    assert(runnerClaimRes.status === 200 && runnerClaimRes.data?.runner_name === 'Arjun Runner', 'PATCH /api/runner/orders/:id/claim assigns runner');
    const runnerWrongPin = await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${rOrdId}/deliver?slug=${encodeURIComponent(cinemaSlug)}`, cinemaToken, { delivery_code: '0000' });
    assert(runnerWrongPin.status === 400 && runnerWrongPin.data?.error === 'invalid_delivery_code', 'PATCH /api/runner/orders/:id/deliver rejects wrong 4-digit PIN');
    const runnerOkPin = await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${rOrdId}/deliver?slug=${encodeURIComponent(cinemaSlug)}`, cinemaToken, { delivery_code: rCode });
    assert(runnerOkPin.status === 200 && runnerOkPin.data?.status === 'completed', 'PATCH /api/runner/orders/:id/deliver completes order with valid 4-digit PIN');

    const dayClosingBreakdown = await reqJson(baseUrl, 'GET', '/api/admin/day-closing/summary', cinemaToken);
    assert(
      dayClosingBreakdown.status === 200 &&
      dayClosingBreakdown.data?.summary?.cinema_breakdown &&
      Array.isArray(dayClosingBreakdown.data.summary.cinema_breakdown.by_screen) &&
      Array.isArray(dayClosingBreakdown.data.summary.cinema_breakdown.by_runner) &&
      dayClosingBreakdown.data.summary.cinema_breakdown.by_runner.some(r => r.runner_name === 'Arjun Runner'),
      'GET /api/admin/day-closing/summary exposes granular cinema_breakdown (by_screen, by_slot, by_runner)'
    );

    // 14k. Movie Showtimes CRUD + Public Roster Exposure + Interval Auto-Fire
    const nearIntervalIso = new Date(Date.now() + 2 * 60 * 1000).toISOString();
    const createShowRes = await reqJson(baseUrl, 'POST', '/api/admin/cinema/shows', cinemaToken, {
      screen_number: 1,
      movie_title: 'Pushpa 2',
      show_time: '14:00',
      interval_at: nearIntervalIso,
      auto_fire_minutes_before: 5
    });
    assert(createShowRes.status === 200 && createShowRes.data?.show?.movie_title === 'Pushpa 2', 'POST /cinema/shows creates Screen 1 showtime');

    const bundleWithShow = await reqJson(baseUrl, 'GET', `/api/menu-bundle?slug=${encodeURIComponent(cinemaSlug)}`);
    assert(
      bundleWithShow.status === 200 &&
      Array.isArray(bundleWithShow.data?.info?.cinema_roster?.shows) &&
      bundleWithShow.data.info.cinema_roster.shows.some(s => s.movie_title === 'Pushpa 2'),
      'GET /api/menu-bundle exposes active cinema_roster.shows'
    );

    const autoFireOrd = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: cinemaSlug,
      space_type: 'cinema_seat',
      table_number: seatCode,
      table_token: seatQrTok,
      presence_token: seatPresenceToken,
      payment_intent: 'phonepe_pg',
      delivery_slot: 'interval',
      idempotency_key: `cin_autofire_${ts}`,
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 150, quantity: 1 }]
    });
    const afOrdId = autoFireOrd.data?.order_id;
    await query(`UPDATE orders SET is_settled = 1, payment_status = 'paid', status = 'accepted' WHERE id = $1`, [afOrdId]);
    const runAutoFireRes = await reqJson(baseUrl, 'POST', '/api/admin/cinema/run-auto-fire', cinemaToken, {});
    assert(runAutoFireRes.status === 200 && Number(runAutoFireRes.data?.total_fired) >= 1, 'POST /cinema/run-auto-fire automatically fires Screen 1 interval orders');
    const afOrdAfter = (await query('SELECT status, sent_to_kds, interval_batch_fired FROM orders WHERE id = $1', [afOrdId]))[0];
    assert(afOrdAfter?.interval_batch_fired === 1 && afOrdAfter?.sent_to_kds === 1 && afOrdAfter?.status === 'preparing', 'Auto-fired interval order transitions to preparing + sent_to_kds=1');

    const delShowRes = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/shows/${createShowRes.data.show.id}`, cinemaToken);
    assert(delShowRes.status === 200, 'DELETE /cinema/shows/:id removes showtime');

    // Individual Runner Account, Single-Device Lock, Screen Scope & 1-Click Force Logout
    const createRunnerRes = await reqJson(baseUrl, 'POST', '/api/admin/cinema/runners', cinemaToken, {
      name: 'Vikram Secure',
      pin: '654321',
      assigned_screens: '1'
    });
    assert(createRunnerRes.status === 201 && createRunnerRes.data?.runner?.id, 'POST /admin/cinema/runners creates runner with 6-digit PIN');
    const secRunnerId = createRunnerRes.data.runner.id;

    const rosterRes = await reqJson(baseUrl, 'GET', `/api/runner/roster?slug=${cinemaSlug}`);
    assert(rosterRes.status === 200 && rosterRes.data?.runners?.some((r) => r.id === secRunnerId && !r.pin_hash), 'GET /runner/roster exposes runner names without pin_hash');

    const loginDevA = await reqJson(baseUrl, 'POST', '/api/runner/auth', null, {
      slug: cinemaSlug,
      runner_id: secRunnerId,
      pin: '654321',
      device_id: 'dev-a'
    });
    assert(loginDevA.status === 200 && loginDevA.data?.token, 'POST /runner/auth logs in runner on device A');
    const tokA = loginDevA.data.token;

    const loginDevB = await reqJson(baseUrl, 'POST', '/api/runner/auth', null, {
      slug: cinemaSlug,
      runner_id: secRunnerId,
      pin: '654321',
      device_id: 'dev-b'
    });
    assert(loginDevB.status === 200 && loginDevB.data?.token, 'POST /runner/auth logs in same runner on device B');
    const tokB = loginDevB.data.token;

    const devACheck = await reqJson(baseUrl, 'GET', `/api/runner/orders?slug=${cinemaSlug}`, tokA);
    assert(devACheck.status === 401, 'Single-device lock invalidates device A when device B logs in');

    const devBCheck = await reqJson(baseUrl, 'GET', `/api/runner/orders?slug=${cinemaSlug}`, tokB);
    assert(devBCheck.status === 200 && devBCheck.data?.runner?.name === 'Vikram Secure', 'Device B receives orders with verified runner identity');

    // Test "Not at Seat" flag + clear on a Screen 1 order
    const s1TargetOrder = devBCheck.data?.orders?.[0];
    if (s1TargetOrder?.id) {
      const flagRes = await reqJson(baseUrl, 'POST', `/api/runner/orders/${s1TargetOrder.id}/seat-issue?slug=${cinemaSlug}`, tokB, { clear: false });
      assert(flagRes.status === 200 && flagRes.data?.runner_flag === 'not_at_seat', 'POST /runner/orders/:id/seat-issue sets not_at_seat flag');
      const unflagRes = await reqJson(baseUrl, 'POST', `/api/runner/orders/${s1TargetOrder.id}/seat-issue?slug=${cinemaSlug}`, tokB, { clear: true });
      assert(unflagRes.status === 200 && unflagRes.data?.runner_flag === null, 'POST /runner/orders/:id/seat-issue clears not_at_seat flag');

      // Double-claim lock: second runner cannot overwrite an already-claimed order (409 Conflict)
      await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${s1TargetOrder.id}/claim?slug=${cinemaSlug}`, tokB, {});
      const r2Create = await reqJson(baseUrl, 'POST', '/api/admin/cinema/runners', cinemaToken, { name: 'Amit LockTest', pin: '112233', assigned_screens: 'all' });
      const r2Auth = await reqJson(baseUrl, 'POST', '/api/runner/auth', null, { slug: cinemaSlug, runner_id: r2Create.data.runner.id, pin: '112233', device_id: 'dev-amit' });
      const r2Claim = await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${s1TargetOrder.id}/claim?slug=${cinemaSlug}`, r2Auth.data.token, {});
      assert(r2Claim.status === 409 && r2Claim.data?.error === 'already_claimed', 'Double-claim by second runner returns 409 already_claimed');
      await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/runners/${r2Create.data.runner.id}`, cinemaToken);
    }

    // Screen 1 runner cannot claim a Screen 2 order
    const s2OrdRes = await reqJson(baseUrl, 'POST', '/api/admin/pos-order', cinemaToken, {
      order_type: 'dine_in',
      space_type: 'cinema_seat',
      table_number: 'S2-AA-1',
      customer_name: 'Screen 2 Guest',
      delivery_slot: 'now',
      payment_method: 'cash',
      items: [{ dish_id: cinTestDish.id, name: cinTestDish.name, price: 120, quantity: 1 }]
    });
    const s2OrderId = s2OrdRes.data?.order?.id || s2OrdRes.data?.order_id;
    assert(s2OrdRes.status === 200 && s2OrderId, 'POS creates Screen 2 order S2-AA-1');
    const s2ClaimRes = await reqJson(baseUrl, 'PATCH', `/api/runner/orders/${s2OrderId}/claim?slug=${cinemaSlug}`, tokB, {});
    assert(s2ClaimRes.status === 403, 'Screen-locked runner (Screen 1) cannot claim Screen 2 order');

    const forceOutRes = await reqJson(baseUrl, 'POST', `/api/admin/cinema/runners/${secRunnerId}/logout`, cinemaToken, {});
    assert(forceOutRes.status === 200, 'POST /admin/cinema/runners/:id/logout succeeds');
    const devBAfterLogout = await reqJson(baseUrl, 'GET', `/api/runner/orders?slug=${cinemaSlug}`, tokB);
    assert(devBAfterLogout.status === 401, '1-Click Force Logout immediately invalidates runner token');

    const delRunnerRes = await reqJson(baseUrl, 'DELETE', `/api/admin/cinema/runners/${secRunnerId}`, cinemaToken);
    assert(delRunnerRes.status === 200, 'DELETE /admin/cinema/runners/:id removes runner');

    await reqJson(baseUrl, 'PUT', '/api/admin/phonepe-settings', cinemaToken, { clear: true });

    // Hotel Wi-Fi & Stay Info, Room Folio, 1-Click Room Check-Out & Amenities
    const hotelSetWifi = await reqJson(baseUrl, 'PUT', '/api/admin/settings', hotelToken, {
      hotel_wifi_ssid: 'RoyalPalace_5G',
      hotel_wifi_password: 'stay@2026',
      hotel_reception_phone: '9876543210',
      hotel_breakfast_hours: '7:30 AM - 10:30 AM',
      hotel_checkout_time: '11:00 AM'
    });
    assert(hotelSetWifi.status === 200, 'PUT /admin/settings saves Hotel Wi-Fi & stay info');

    const hotelInfoRes = await reqJson(baseUrl, 'GET', `/api/info?slug=${hotSlug}`);
    assert(
      hotelInfoRes.status === 200 &&
      hotelInfoRes.data?.hotel_wifi_ssid === 'RoyalPalace_5G' &&
      hotelInfoRes.data?.hotel_wifi_password === 'stay@2026' &&
      hotelInfoRes.data?.hotel_checkout_time === '11:00 AM',
      'GET /api/info exposes Hotel Wi-Fi & stay info'
    );

    const tokRoom1 = generateHmacQrToken(hotSlug, 'room', '1', hotSecret);
    const room1PresTok = generatePresenceToken({
      verificationToken: `vt_${ts}_r1`,
      restaurantId: hotelId,
      slug: hotSlug,
      spaceType: 'room',
      spaceNumber: '1',
      verificationMethod: 'QR',
      qrContextHash: generateQrContextHash(hotSlug, 'room', '1', tokRoom1)
    });
    const folioOrder = await reqJson(baseUrl, 'POST', '/api/orders', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '1',
      tkn: tokRoom1,
      presence_token: room1PresTok,
      payment_intent: 'room_folio',
      notes: '[⏰ Deliver at 08:00 AM (Breakfast)] Less sugar',
      idempotency_key: `hot_folio_${ts}`,
      items: [{ dish_id: hotDish[0].id, name: 'Club Sandwich', price: 240, quantity: 1 }]
    });
    assert(
      folioOrder.status === 200 && folioOrder.data?.payment_method === 'room_folio',
      'Hotel guest order with payment_intent=room_folio saves payment_method=room_folio'
    );

    const folioNoTok = await reqJson(baseUrl, 'GET', `/api/hotel/room-folio?slug=${encodeURIComponent(hotSlug)}&table_number=1&space_type=room`);
    assert(folioNoTok.status === 403, 'GET /api/hotel/room-folio rejects missing QR token');

    const folioBefore = await reqJson(baseUrl, 'GET', `/api/hotel/room-folio?slug=${encodeURIComponent(hotSlug)}&table_number=1&space_type=room&tkn=${encodeURIComponent(tokRoom1)}`);
    assert(
      folioBefore.status === 200 && Number(folioBefore.data?.count) >= 1 && Number(folioBefore.data?.total) > 0,
      'GET /api/hotel/room-folio returns unpaid room_folio orders and total'
    );

    const checkoutRoomRes = await reqJson(baseUrl, 'POST', '/api/admin/hotel/checkout-room', hotelToken, {
      room_number: '1',
      payment_method: 'upi'
    });
    assert(
      checkoutRoomRes.status === 200 && Number(checkoutRoomRes.data?.orders_settled) >= 1,
      'POST /admin/hotel/checkout-room settles active Room 1 orders'
    );

    const folioAfter = await reqJson(baseUrl, 'GET', `/api/hotel/room-folio?slug=${encodeURIComponent(hotSlug)}&table_number=1&space_type=room&tkn=${encodeURIComponent(tokRoom1)}`);
    assert(
      folioAfter.status === 200 && Number(folioAfter.data?.count) === 0 && Number(folioAfter.data?.total) === 0,
      'GET /api/hotel/room-folio clears after room check-out'
    );
    const settledCheck = (await query(`SELECT status, is_settled, payment_status FROM orders WHERE id = $1`, [folioOrder.data.order_id]))[0];
    assert(
      settledCheck?.status === 'completed' && settledCheck?.is_settled === 1 && settledCheck?.payment_status === 'paid',
      'Checked-out room order transitions to completed + is_settled=1 + paid'
    );

    const laundryReq = await reqJson(baseUrl, 'POST', '/api/service-requests', null, {
      slug: hotSlug,
      space_type: 'room',
      table_number: '1',
      table_token: tokRoom1,
      request_type: 'laundry',
      note: '2 shirts for pressing'
    });
    assert(laundryReq.status === 200 || laundryReq.status === 201, 'POST /api/service-requests accepts Hotel laundry request');

    // Hotel Staff Web App (Room Service & Housekeeping — NO maintenance/AC repair role)
    const mkHk = await reqJson(baseUrl, 'POST', '/api/admin/hotel/staff', hotelToken, {
      name: 'Sunita HK',
      pin: '454545',
      role: 'housekeeping'
    });
    assert(mkHk.status === 201 && mkHk.data?.staff?.id, 'POST /admin/hotel/staff creates housekeeping staff');
    const hkId = mkHk.data.staff.id;

    const hsRoster = await reqJson(baseUrl, 'GET', `/api/hotel-staff/roster?slug=${hotSlug}`);
    assert(hsRoster.status === 200 && hsRoster.data?.staff?.some((s) => s.id === hkId && !s.pin_hash), 'GET /hotel-staff/roster exposes staff without pin_hash');

    const hkAuthA = await reqJson(baseUrl, 'POST', '/api/hotel-staff/auth', null, { slug: hotSlug, staff_id: hkId, pin: '454545', device_id: 'hs-a' });
    assert(hkAuthA.status === 200 && hkAuthA.data?.token, 'POST /hotel-staff/auth logs in Sunita on device A');
    const hkAuthB = await reqJson(baseUrl, 'POST', '/api/hotel-staff/auth', null, { slug: hotSlug, staff_id: hkId, pin: '454545', device_id: 'hs-b' });
    assert(hkAuthB.status === 200 && hkAuthB.data?.token, 'POST /hotel-staff/auth logs in Sunita on device B');
    const hkDevACheck = await reqJson(baseUrl, 'GET', `/api/hotel-staff/queue?slug=${hotSlug}`, hkAuthA.data.token);
    assert(hkDevACheck.status === 401, 'Single-device lock invalidates hotel staff device A');

    const hkQueue = await reqJson(baseUrl, 'GET', `/api/hotel-staff/queue?slug=${hotSlug}`, hkAuthB.data.token);
    assert(hkQueue.status === 200 && hkQueue.data?.orders?.length === 0 && hkQueue.data?.requests?.some((r) => r.request_type === 'laundry'), 'Housekeeping sees laundry request and no food orders');

    const hkClaimFood = await reqJson(baseUrl, 'PATCH', `/api/hotel-staff/orders/${folioOrder.data.order_id}/claim?slug=${hotSlug}`, hkAuthB.data.token, {});
    assert(hkClaimFood.status === 403, 'Housekeeping cannot claim food orders (role isolation)');

    const laundryItem = hkQueue.data.requests.find((r) => r.request_type === 'laundry');
    const hkClaimSr = await reqJson(baseUrl, 'PATCH', `/api/hotel-staff/requests/${laundryItem.id}/claim?slug=${hotSlug}`, hkAuthB.data.token, {});
    assert(hkClaimSr.status === 200 && hkClaimSr.data?.assigned_staff_name === 'Sunita HK', 'Housekeeping claims laundry request');

    const hkDoneSr = await reqJson(baseUrl, 'PATCH', `/api/hotel-staff/requests/${laundryItem.id}/done?slug=${hotSlug}`, hkAuthB.data.token, {});
    assert(hkDoneSr.status === 200 && hkDoneSr.data?.status === 'resolved', 'Housekeeping marks laundry request resolved');

    const hkLogout = await reqJson(baseUrl, 'POST', `/api/admin/hotel/staff/${hkId}/logout`, hotelToken, {});
    assert(hkLogout.status === 200, 'POST /admin/hotel/staff/:id/logout succeeds');
    const hkAfterLogout = await reqJson(baseUrl, 'GET', `/api/hotel-staff/queue?slug=${hotSlug}`, hkAuthB.data.token);
    assert(hkAfterLogout.status === 401, '1-Click Force Logout immediately invalidates hotel staff token');

    const delHk = await reqJson(baseUrl, 'DELETE', `/api/admin/hotel/staff/${hkId}`, hotelToken);
    assert(delHk.status === 200, 'DELETE /admin/hotel/staff/:id removes hotel staff');

    console.log(`\n🎉 ALL ${results.passed}/${results.total} CINEMA & HOTELS DEEP AUDIT CHECKS PASSED!`);
    process.exit(0);
  } catch (err) {
    console.error('\n❌ CINEMA & HOTELS AUDIT FAILED:', err);
    process.exit(1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
})();
