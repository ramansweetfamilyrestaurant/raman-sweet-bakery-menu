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

const tempDbPath = path.join(os.tmpdir(), `touchqr_realtime_home_audit_${Date.now()}.db`);
process.env.TEST_DATABASE_URL = `sqlite:${tempDbPath}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { initDb, query } = await import('../db.js');
const { default: adminRoutes } = await import('../routes/admin.js');
const { default: apiRoutes } = await import('../routes/api.js');
const {
  savePushSubscription,
  deletePushSubscription
} = await import('../services/pushService.js');
const {
  publishOrderLiveEvent,
  subscribeRestaurantOrders
} = await import('../utils/orderLiveBus.js');
const {
  generateQrToken
} = await import('../utils/qrSecurity.js');
const {
  isChunkLoadError
} = await import('../../src/utils/chunkRecovery.js');
const {
  formatQuota
} = await import('../../src/utils/planCapabilities.js');
const {
  resolveTakeawayToken
} = await import('../../src/utils/orderNumberHelper.js');
const {
  startAnalyticsPolling
} = await import('../../src/utils/analyticsPolling.js');

const JWT_SECRET = process.env.JWT_SECRET || 'touchqr_ultra_secure_jwt_secret_dev_2026';

test('Realtime Alerts, Push, SSE LiveBus, Home & Notification Center Deep Audit Suite', async (t) => {
  await initDb();

  const app = express();
  app.use(express.json());
  const isBrowserHtmlNav = (req) =>
    req.method === 'GET' &&
    !String(req.originalUrl || '').startsWith('/api/') &&
    String(req.headers.accept || '').includes('text/html');
  app.use('/api/admin', adminRoutes);
  app.use('/admin', (req, res, next) => (isBrowserHtmlNav(req) ? next() : adminRoutes(req, res, next)));
  app.use('/api', apiRoutes);
  app.get(['/admin', '/admin/*'], (req, res) => {
    res.type('html').send('<!doctype html><html><body>TouchQR SPA</body></html>');
  });

  let server;
  let baseUrl;

  try {
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const ts = Date.now();
    const passHash = await bcrypt.hash('TestPass123!', 10);

    // Ensure plans exist
    await query(
      `INSERT INTO saas_plans (key, name, price, max_tables, tables_enabled, rooms_enabled, max_rooms, kds_enabled)
       VALUES ('pro', 'Pro Plan', 999, 100, 1, 1, 60, 1)
       ON CONFLICT (key) DO UPDATE SET max_tables = 100, tables_enabled = 1, rooms_enabled = 1`
    );

    // Tenant A (Hotel & Restaurant test bed with table_1 AND room_1 enabled)
    const slugA = `tenant-a-${ts}`;
    const resA = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active, qr_secret,
        total_tables, total_rooms, trial_ends_at, plan_expires_at
      ) VALUES (
        'Tenant A Grand', $1, 'restaurant', 'dine_in', 'pro', 999, 1, 'secret_a_001',
        10, 10, '2035-01-01T00:00:00Z', '2035-01-01T00:00:00Z'
      ) RETURNING id
    `, [slugA]);
    const idA = resA[0]?.id || resA.lastInsertRowid;
    const admA = await query(
      'INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [idA, `adm_a_${ts}`, passHash, 'restaurant_admin']
    );
    const tokenA = jwt.sign({ id: admA[0]?.id || 101, restaurant_id: idA, username: `adm_a_${ts}`, role: 'restaurant_admin' }, JWT_SECRET);

    // Tenant B
    const slugB = `tenant-b-${ts}`;
    const resB = await query(`
      INSERT INTO restaurants (
        name, slug, business_type, service_model, plan_tier, plan_price, active, qr_secret,
        total_tables, trial_ends_at, plan_expires_at
      ) VALUES (
        'Tenant B Cinema', $1, 'cinema_theatre', 'cinema', 'pro', 999, 1, 'secret_b_002',
        0, '2035-01-01T00:00:00Z', '2035-01-01T00:00:00Z'
      ) RETURNING id
    `, [slugB]);
    const idB = resB[0]?.id || resB.lastInsertRowid;
    const tokenB = jwt.sign({ id: 202, restaurant_id: idB, username: `adm_b_${ts}`, role: 'restaurant_admin' }, JWT_SECRET);

    await t.test('1. Push subscription endpoint reclamation prevents cross-tenant leakage & validates limits', async () => {
      const sharedEndpoint = `https://fcm.googleapis.com/fcm/send/shared-device-${ts}`;
      const subPayload = {
        endpoint: sharedEndpoint,
        keys: { p256dh: 'BElr_fake_p256dh_key_value_123456', auth: 'auth_secret_123' }
      };

      const subOpts = { lookupFn: async () => [{ address: '142.250.190.142', family: 4 }] };
      await savePushSubscription(idA, 1, subPayload, 'Chrome-Test', null, subOpts);
      let rows = await query('SELECT restaurant_id, endpoint FROM push_subscriptions WHERE endpoint = $1', [sharedEndpoint]);
      assert.equal(rows.length, 1);
      assert.equal(Number(rows[0].restaurant_id), Number(idA));

      // Tenant B logs in on the same shared browser -> endpoint is reclaimed exclusively by Tenant B
      await savePushSubscription(idB, 2, subPayload, 'Chrome-Test', null, subOpts);
      rows = await query('SELECT restaurant_id, endpoint FROM push_subscriptions WHERE endpoint = $1', [sharedEndpoint]);
      assert.equal(rows.length, 1, 'Endpoint must only belong to one active tenant at a time');
      assert.equal(Number(rows[0].restaurant_id), Number(idB));

      // Oversized endpoint > 2048 chars rejected
      const longEndpoint = `https://fcm.googleapis.com/fcm/send/${'a'.repeat(2100)}`;
      await assert.rejects(
        () => savePushSubscription(idB, 2, { endpoint: longEndpoint, keys: subPayload.keys }, '', null, subOpts),
        (err) => Number(err?.httpStatus) === 400
      );

      await deletePushSubscription(idB, `${sharedEndpoint}`);
      rows = await query('SELECT restaurant_id FROM push_subscriptions WHERE endpoint = $1', [sharedEndpoint]);
      assert.equal(rows.length, 0);
    });

    await t.test('2. Browser HTML GET /admin serves SPA while API GET /api/admin/settings enforces 401', async () => {
      const spaRes = await fetch(`${baseUrl}/admin`, {
        headers: { Accept: 'text/html,application/xhtml+xml' }
      });
      assert.equal(spaRes.status, 200);
      const html = await spaRes.text();
      assert.ok(html.includes('TouchQR SPA'));

      const apiRes = await fetch(`${baseUrl}/api/admin/settings`, {
        headers: { Accept: 'application/json' }
      });
      assert.equal(apiRes.status, 401);
    });

    await t.test('3. /api/orders/live-stream isolates Table 1 from Room 1 events', async () => {
      const table1Tkn = generateQrToken(slugA, 'table', '1', 'secret_a_001');
      const abortCtrl = new AbortController();
      const streamRes = await fetch(
        `${baseUrl}/api/orders/live-stream?slug=${slugA}&table_number=1&space_type=table&tkn=${encodeURIComponent(table1Tkn)}`,
        { signal: abortCtrl.signal }
      );
      assert.equal(streamRes.status, 200);
      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder();

      // Read initial retry directive
      const firstChunk = await reader.read();
      assert.ok(decoder.decode(firstChunk.value || new Uint8Array()).includes('retry:'));

      // Emit event for ROOM 1 (must NOT be received by TABLE 1 stream)
      publishOrderLiveEvent(idA, {
        orderId: 9001,
        tableNumber: '1',
        spaceType: 'room',
        status: 'accepted'
      });

      // Emit matching event for TABLE 1 right after
      publishOrderLiveEvent(idA, {
        orderId: 9002,
        tableNumber: '1',
        spaceType: 'table',
        status: 'kitchen'
      });

      let received = '';
      for (let i = 0; i < 6; i += 1) {
        const next = await Promise.race([
          reader.read(),
          new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 400))
        ]);
        if (next.timeout || next.done) break;
        received += decoder.decode(next.value, { stream: true });
        if (received.includes('9002')) break;
      }

      abortCtrl.abort();
      await reader.cancel().catch(() => {});

      const parsedOrderIds = received
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => JSON.parse(line.slice(5).trim()).order_id);
      assert.ok(!parsedOrderIds.includes(9001), 'Room 1 event leaked to Table 1 SSE subscriber');
      assert.ok(parsedOrderIds.includes(9002), 'Table 1 subscriber must receive Table 1 order_update');
    });

    await t.test('4. Service requests validate IDs, block resolving presence checks, and emit live bus events', async () => {
      const busEvents = [];
      const unsub = subscribeRestaurantOrders(idA, (evt) => busEvents.push(evt));

      try {
        const badIdRes = await fetch(`${baseUrl}/api/admin/service-requests/not-a-number/resolve`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}` }
        });
        assert.equal(badIdRes.status, 400);

        const missingIdRes = await fetch(`${baseUrl}/api/admin/service-requests/999999/resolve`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}` }
        });
        assert.equal(missingIdRes.status, 404);

        // Seed a presence_verification service request -> /resolve must refuse 400
        const pvIns = await query(
          `INSERT INTO service_requests (restaurant_id, table_number, space_type, request_type, status, note)
           VALUES ($1, '2', 'table', 'presence_verification', 'pending', 'test') RETURNING id`,
          [idA]
        );
        const pvId = pvIns[0]?.id || pvIns.lastInsertRowid;
        const pvResolveRes = await fetch(`${baseUrl}/api/admin/service-requests/${pvId}/resolve`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}` }
        });
        assert.equal(pvResolveRes.status, 400);

        // Regular waiter call via API emits live bus event & resolves cleanly
        const table1Tkn = generateQrToken(slugA, 'table', '1', 'secret_a_001');
        const srRes = await fetch(`${baseUrl}/api/service-requests`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug: slugA,
            table_number: '1',
            space_type: 'table',
            table_token: table1Tkn,
            request_type: 'Drinking Water',
            note: 'Cold'
          })
        });
        assert.equal(srRes.status, 200);
        const srData = await srRes.json();
        assert.ok(busEvents.some(e => e.event_type === 'service_request'));

        const resolveOk = await fetch(`${baseUrl}/api/admin/service-requests/${srData.request_id}/resolve`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${tokenA}` }
        });
        assert.equal(resolveOk.status, 200);
        assert.ok(busEvents.some(e => e.event_type === 'service_request_resolved'));
      } finally {
        unsub();
      }
    });

    await t.test('5. Analytics period=all includes 7-day weekly_daily_chart & syncs cinema screen/seat counts', async () => {
      await query(
        `INSERT INTO orders (restaurant_id, table_number, items, total_amount, status, is_settled)
         VALUES ($1, 'Table 1', '[{"name":"Samosa","price":50,"quantity":2}]', 100, 'completed', 1)`,
        [idA]
      );
      const analyticsRes = await fetch(`${baseUrl}/api/admin/analytics?period=all`, {
        headers: { Authorization: `Bearer ${tokenA}` }
      });
      assert.equal(analyticsRes.status, 200);
      const aData = await analyticsRes.json();
      assert.equal(Array.isArray(aData.weekly_daily_chart), true);
      assert.equal(aData.weekly_daily_chart.length, 7);
      assert.ok(aData.weekly_daily_chart.every(pt => /^\d{4}-\d{2}-\d{2}$/.test(pt.date)));
      const todayPt = aData.weekly_daily_chart[aData.weekly_daily_chart.length - 1];
      assert.ok(todayPt.sales >= 100);

      // Verify cinema screen & seat creation syncs total_screens / total_seats
      const scrRes = await fetch(`${baseUrl}/api/admin/cinema/screens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ screen_number: 1, name: 'Audi 1' })
      });
      assert.equal(scrRes.status, 200);
      const scrId = (await scrRes.json()).screen.id;
      const batchRes = await fetch(`${baseUrl}/api/admin/cinema/seats/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ screen_id: scrId, row_label: 'A', seat_start: 1, seat_end: 5 })
      });
      assert.equal(batchRes.status, 200);
      const cinemaAnalyticsRes = await fetch(`${baseUrl}/api/admin/analytics?period=all`, {
        headers: { Authorization: `Bearer ${tokenB}` }
      });
      const caData = await cinemaAnalyticsRes.json();
      assert.equal(caData.total_screens, 1);
      assert.equal(caData.total_seats, 5);
    });

    await t.test('6. Client helpers handle chunk matching, null quotas, empty token_display & polling status', async () => {
      assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/foo.js')), true);
      assert.equal(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed.')), true);
      assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'name')")), false);

      assert.equal(formatQuota(0, null).isUnlimited, true);
      assert.equal(formatQuota(0, null).display, '0 / Unlimited');
      assert.equal(resolveTakeawayToken({ token_display: '   ', token_number: 5 }), 'TK-05');

      const seqRef = { current: 0 };
      const statuses = [];
      let errCalls = 0;
      let calls = 0;
      let stop = null;
      await new Promise((resolve) => {
        stop = startAnalyticsPolling({
          fetchAnalytics: async () => {
            calls += 1;
            if (calls === 1) return null; // falsy resolution must still return to 'idle'
            seqRef.current += 99; // supersede while in flight
            throw new Error('stale-failure');
          },
          onSuccess: () => {},
          onError: () => { errCalls += 1; },
          onStatusChange: (s) => {
            statuses.push(s.status);
            if (calls === 2) {
              setTimeout(resolve, 25);
            }
          },
          seqRef,
          intervalMs: 10
        });
      });
      if (stop) stop();
      assert.ok(statuses.includes('idle'), 'startAnalyticsPolling must return to idle on null response');
      assert.equal(errCalls, 0, 'Stale error callback must be suppressed when seqRef advances');
    });

    await t.test('7. PWA assets, Service Worker, Frontend Components & Resilience Invariants', () => {
      for (const iconFile of ['public/icon-192.png', 'public/icon-512.png', 'public/apple-touch-icon.png', 'public/badge-96.png']) {
        assert.ok(fs.existsSync(path.join(ROOT_DIR, iconFile)), `${iconFile} must exist`);
      }

      const swCode = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
      const manifestCode = fs.readFileSync(path.join(ROOT_DIR, 'public/manifest.json'), 'utf8');
      const htmlCode = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
      const errBoundCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/ErrorBoundary.jsx'), 'utf8');
      const homeCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/HomeView.jsx'), 'utf8');
      const notifCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/NotificationView.jsx'), 'utf8');
      const srModalCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/ServiceRequestModal.jsx'), 'utf8');
      const dashCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');
      const kdsDispCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/KdsDisplayView.jsx'), 'utf8');
      const kdsPageCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/StandaloneKdsPage.jsx'), 'utf8');
      const setupCode = fs.readFileSync(path.join(ROOT_DIR, 'src/components/Admin/views/SetupView.jsx'), 'utf8');
      const appCode = fs.readFileSync(path.join(ROOT_DIR, 'src/App.jsx'), 'utf8');

      assert.ok(swCode.includes('pushsubscriptionchange'));
      assert.ok(swCode.includes('/badge-96.png'));
      assert.ok(!manifestCode.includes('portrait-primary'));
      assert.ok(htmlCode.includes('apple-touch-icon.png'));

      assert.ok(errBoundCode.includes('performCacheBustedReload'));
      assert.ok(errBoundCode.includes('Try Again'));

      assert.ok(homeCode.includes('weekly_daily_chart'));
      assert.ok(homeCode.includes('Presence Verification Pending'));
      assert.ok(homeCode.includes('getComboImageUrl'));
      assert.ok(!homeCode.includes('{currSym}{planPrice'));

      assert.ok(notifCode.includes('onResolveServiceRequest(call.id)'));
      assert.ok(notifCode.includes('onApprovePresenceRequest(call.id)'));
      assert.ok(notifCode.includes('resolveBusinessOrderNumber'));
      assert.ok(notifCode.includes('role="dialog"'));

      assert.ok(srModalCode.includes('submittingRef'));
      assert.ok(srModalCode.includes('isValidQrTokenFormat'));
      assert.ok(srModalCode.includes('maxLength={255}'));

      assert.ok(dashCode.includes('showDashboardNotification'));
      assert.ok(dashCode.includes('pendingResolvedServiceReqIdsRef'));
      assert.ok(dashCode.includes('ordersSyncQueued'));
      assert.ok(dashCode.includes('activeTab !== \'home\'') || dashCode.includes("activeTab !== 'home'"));

      assert.ok(kdsDispCode.includes('hasInitializedQueueRef'));
      assert.ok(kdsPageCode.includes('stopKitchenSiren()'));
      assert.ok(setupCode.includes('ensureAdminPushSubscription(token)'));
      assert.ok(appCode.includes('safeStorageGet'));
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
