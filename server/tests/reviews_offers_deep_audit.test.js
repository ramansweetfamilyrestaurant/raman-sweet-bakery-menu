import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { validateTestDatabaseUrl } from './testDbGuard.js';
import { sanitizeHttpUrl } from '../../src/utils/customerHelpers.js';
import { generateSmartReview } from '../../src/utils/aiReviewGenerator.js';
import { calculateOfferPrice } from '../../src/utils/offerPricing.js';
import { buildGuestRecordsAndMetrics } from '../../src/utils/customerInsightsHelper.js';

const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'touchqr-reviews-offers-audit-'));
const TEMP_DB_PATH = path.join(TEMP_DIR, 'reviews_offers_audit.db');
process.env.TEST_DATABASE_URL = `sqlite:${TEMP_DB_PATH}`;
validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);

const { query, initDb, closeDbPool } = await import('../db.js');
const { default: adminRouter } = await import('../routes/admin.js');
const { default: apiRouter, resolveActiveOfferMaps, clearMenuBundleCache } = await import('../routes/api.js');
const { JWT_SECRET } = await import('../config/jwt.js');

function requestJson(server, method, reqPath, token = null, body = null) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = JSON.parse(data);
          } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, text: data });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

test('Reviews, AI Reply, Offers & Customers Deep Audit Suite', async (t) => {
  await initDb({ isTest: true });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRouter);
  app.use('/api', apiRouter);

  const server = app.listen(0);
  t.after(async () => {
    try {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    } catch (_) {}
    try {
      await closeDbPool();
    } catch (_) {}
    try {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    } catch (_) {}
  });

  // Ensure deterministic plan flags for basic & pro
  await query(
    `UPDATE saas_plans
     SET google_reviews_enabled = 0, ai_review_enabled = 0, order_retention_days = 30
     WHERE LOWER(key) = 'basic'`
  );
  await query(
    `UPDATE saas_plans
     SET google_reviews_enabled = 1, ai_review_enabled = 1, order_retention_days = 90
     WHERE LOWER(key) = 'pro'`
  );

  const futureExp = new Date(Date.now() + 30 * 86400000).toISOString();
  const basicRes = await query(
    `INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, active, plan_expires_at, google_reviews_enabled)
     VALUES ('Basic Bistro', 'basic-bistro-audit', 'basic', 'PAID', 'active', 1, $1, 0) RETURNING id`,
    [futureExp]
  );
  const basicId = basicRes[0].id;

  const vipRes = await query(
    `INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, active, plan_expires_at, google_reviews_enabled)
     VALUES ('VIP Palace', 'vip-palace-audit', 'pro', 'ADMIN_GRANTED', 'admin_granted', 1, $1, 1) RETURNING id`,
    [futureExp]
  );
  const vipId = vipRes[0].id;

  const basicAdminRes = await query(
    `INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, 'basic_admin_audit', 'x', 'restaurant_admin') RETURNING id`,
    [basicId]
  );
  const vipAdminRes = await query(
    `INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, 'vip_admin_audit', 'x', 'restaurant_admin') RETURNING id`,
    [vipId]
  );

  const basicToken = jwt.sign({ id: basicAdminRes[0].id, restaurant_id: basicId, role: 'restaurant_admin' }, JWT_SECRET);
  const vipToken = jwt.sign({ id: vipAdminRes[0].id, restaurant_id: vipId, role: 'restaurant_admin' }, JWT_SECRET);

  const dishRes = await query(
    `INSERT INTO dishes (restaurant_id, name, price, available) VALUES ($1, 'Paneer Tikka', 240, 1) RETURNING id`,
    [vipId]
  );
  const dishId = dishRes[0].id;

  await t.test('1. Rejects unsafe javascript:/data: review/maps URLs and enforces plan gate on google_reviews_enabled', async () => {
    const xssReview = await requestJson(server, 'PUT', '/api/admin/settings', vipToken, {
      google_review_url: 'javascript:alert(1)'
    });
    assert.equal(xssReview.status, 400);

    const xssMaps = await requestJson(server, 'PUT', '/api/admin/settings', vipToken, {
      google_maps_url: 'data:text/html,<script>alert(1)</script>'
    });
    assert.equal(xssMaps.status, 400);

    const validSave = await requestJson(server, 'PUT', '/api/admin/settings', vipToken, {
      google_review_url: 'https://g.page/r/vip-palace/review',
      google_maps_url: 'https://maps.app.goo.gl/vipPalace'
    });
    assert.equal(validSave.status, 200);

    const clearUrl = await requestJson(server, 'PUT', '/api/admin/settings', vipToken, {
      google_review_url: ''
    });
    assert.equal(clearUrl.status, 200);

    const lockedUpgradeAttempt = await requestJson(server, 'PUT', '/api/admin/settings', basicToken, {
      google_reviews_enabled: 1
    });
    assert.equal(lockedUpgradeAttempt.status, 403);
    assert.equal(lockedUpgradeAttempt.body?.feature, 'google_reviews_enabled');
  });

  await t.test('2. /api/info and /api/menu-bundle align google_reviews, ai_review, and order_retention_days', async () => {
    const [basicInfo, basicBundle, vipInfo, vipBundle] = await Promise.all([
      requestJson(server, 'GET', '/api/info?slug=basic-bistro-audit'),
      requestJson(server, 'GET', '/api/menu-bundle?slug=basic-bistro-audit'),
      requestJson(server, 'GET', '/api/info?slug=vip-palace-audit'),
      requestJson(server, 'GET', '/api/menu-bundle?slug=vip-palace-audit')
    ]);

    assert.equal(basicInfo.status, 200);
    assert.equal(basicBundle.status, 200);
    assert.equal(basicInfo.body.google_reviews_enabled, basicBundle.body.info.google_reviews_enabled);
    assert.equal(basicInfo.body.ai_review_enabled, basicBundle.body.info.ai_review_enabled);
    assert.equal(basicInfo.body.ai_review_enabled, false);
    assert.equal(basicInfo.body.order_retention_days, 30);

    assert.equal(vipInfo.body.google_reviews_enabled, vipBundle.body.info.google_reviews_enabled);
    assert.equal(vipInfo.body.google_reviews_enabled, true);
    assert.equal(vipInfo.body.ai_review_enabled, true);
    assert.equal(vipInfo.body.order_retention_days, 365);
  });

  await t.test('3. AI review reply enforces plan gate and supports Spanish fallback without exclamation marks', async () => {
    const lockedRes = await requestJson(server, 'POST', '/api/admin/generate-ai-review-reply', basicToken, {
      reviewText: 'Nice service',
      starRating: 5
    });
    assert.equal(lockedRes.status, 403);
    assert.equal(lockedRes.body?.feature, 'ai_review_enabled');

    const spanishPositive = await requestJson(server, 'POST', '/api/admin/generate-ai-review-reply', vipToken, {
      reviewText: 'Excelente comida',
      starRating: 5,
      selectedTone: 'warm',
      selectedLanguage: 'Spanish',
      restaurantName: 'VIP Palace'
    });
    assert.equal(spanishPositive.status, 200);
    assert.ok(!spanishPositive.body.reply.includes('!'));
    assert.match(spanishPositive.body.reply, /gracias/i);

    const spanishNegative = await requestJson(server, 'POST', '/api/admin/generate-ai-review-reply', vipToken, {
      reviewText: 'Demora en servir',
      starRating: 1,
      selectedTone: 'apologetic',
      selectedLanguage: 'Spanish',
      restaurantName: 'VIP Palace'
    });
    assert.equal(spanishNegative.status, 200);
    assert.ok(!spanishNegative.body.reply.includes('!'));
    assert.match(spanishNegative.body.reply, /lamentamos|disculpa|lo sentimos/i);
  });

  await t.test('4. Offers CRUD supports explicit starts_at null reset, UTC timestamp parsing, audit logs, and next_transition_at', async () => {
    const futureStart = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const createRes = await requestJson(server, 'POST', '/api/admin/offers', vipToken, {
      name: 'Audit Flash Offer',
      type: 'flat',
      value: 20.129,
      starts_at: futureStart,
      ends_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      active: true,
      items: [{ dish_id: dishId }]
    });
    assert.equal(createRes.status, 200);
    const offerId = createRes.body.id;

    clearMenuBundleCache('vip-palace-audit');
    const bundleRes = await requestJson(server, 'GET', '/api/menu-bundle?slug=vip-palace-audit');
    assert.equal(bundleRes.status, 200);
    assert.ok(bundleRes.body.next_transition_at, 'Expected next_transition_at for future scheduled offer');
    assert.equal(new Date(bundleRes.body.next_transition_at).toISOString(), futureStart);

    // Explicit starts_at: null must clear scheduled starts_at
    const clearStartRes = await requestJson(server, 'PUT', `/api/admin/offers/${offerId}`, vipToken, {
      name: 'Audit Flash Offer',
      type: 'flat',
      value: 20.129,
      starts_at: null,
      ends_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      active: true,
      items: [{ dish_id: dishId }]
    });
    assert.equal(clearStartRes.status, 200);

    const listRes = await requestJson(server, 'GET', '/api/admin/offers', vipToken);
    const updatedOffer = listRes.body.find(o => o.id === offerId);
    assert.equal(updatedOffer.starts_at, null);

    const toggleRes = await requestJson(server, 'PATCH', `/api/admin/offers/${offerId}/toggle`, vipToken, { active: false });
    assert.equal(toggleRes.status, 200);

    const delRes = await requestJson(server, 'DELETE', `/api/admin/offers/${offerId}`, vipToken);
    assert.equal(delRes.status, 200);

    const logs = await query(
      `SELECT action FROM audit_logs WHERE restaurant_id = $1 AND action IN ('OFFER_CREATED', 'OFFER_UPDATED', 'OFFER_TOGGLED', 'OFFER_DELETED')`,
      [vipId]
    );
    const actions = new Set(logs.map(l => l.action));
    assert.deepEqual(actions, new Set(['OFFER_CREATED', 'OFFER_UPDATED', 'OFFER_TOGGLED', 'OFFER_DELETED']));

    // Timezone-naive UTC string resolution
    const { validOffersMap } = resolveActiveOfferMaps(
      [{ id: 77, name: 'UTC Check', type: 'percentage', value: 10, starts_at: '2026-12-01 10:00:00', ends_at: '2026-12-01 12:00:00', active: 1 }],
      [{ offer_id: 77, dish_id: dishId }],
      new Date('2026-12-01T11:00:00.000Z')
    );
    assert.equal(validOffersMap.has(77), true);

    const calc = calculateOfferPrice(200, { id: 1, name: 'Flat', type: 'flat', value: 20.129 }, '₹');
    assert.equal(calc.offer_badge, '₹20.13 OFF');
  });

  await t.test('5. GET /api/admin/orders?scope=all enforces retention window and headers', async () => {
    const recentTs = new Date().toISOString();
    const expiredTs = new Date(Date.now() - 45 * 86400000).toISOString();
    await query(
      `INSERT INTO orders (restaurant_id, table_number, total_amount, status, created_at) VALUES ($1, '1', 150, 'completed', $2)`,
      [basicId, recentTs]
    );
    await query(
      `INSERT INTO orders (restaurant_id, table_number, total_amount, status, created_at) VALUES ($1, '2', 250, 'completed', $2)`,
      [basicId, expiredTs]
    );

    const res = await requestJson(server, 'GET', '/api/admin/orders?scope=all', basicToken);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body));
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].total_amount, 150);
    assert.equal(res.headers['x-retention-days'], '30');
    assert.equal(res.headers['x-truncated'], 'false');
  });

  await t.test('6. Frontend review generator, URL sanitizer, and CRM metrics guards behave accurately', () => {
    assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeHttpUrl('https://g.page/r/test/review'), 'https://g.page/r/test/review');

    const hiPos = generateSmartReview({ restoName: 'Saffron House', rating: 5, lang: 'hi' });
    assert.ok(hiPos.includes('Saffron House'));
    assert.ok(!hiPos.includes('!'));

    const lowRating = generateSmartReview({ restoName: 'Saffron House', rating: 1, lang: 'en' });
    assert.ok(lowRating.includes('fell short of expectations'));
    assert.ok(!lowRating.includes('decent'));

    const { guestRecords, metrics } = buildGuestRecordsAndMetrics([
      { id: 1, customer_name: 'Rahul', customer_phone: '', session_id: 's1', total_amount: 0, grand_total_amount: 99, items: [{ name: 'Water', quantity: 1, price: 0 }] },
      { id: 2, customer_name: 'Rahul', customer_phone: '', session_id: 's2', total_amount: 'bad_val', items: [] },
      { id: 3, customer_name: 'Rahul', customer_phone: '', session_id: 's1', total_amount: 120, items: [{ name: 'Tea', quantity: 1, price: 120 }] }
    ]);

    assert.equal(guestRecords.length, 2, 'Same-session unphoned Rahul merges while distinct session Rahul stays separate');
    assert.equal(metrics.totalRevenue, 120, 'Zero total_amount and invalid string must not fallback-inflate or poison totalRevenue with NaN');
  });

  await t.test('7. POST /api/ai-review-draft enforces gates, rejects low ratings, and calls Gemini 2.5 Flash with Local SEO context', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const origFetch = global.fetch;

    try {
      delete process.env.GEMINI_API_KEY;
      await query(
        `UPDATE restaurants SET address = 'Indiranagar, Bengaluru', google_reviews_enabled = 1 WHERE id = $1`,
        [vipId]
      );

      const lockedRes = await requestJson(server, 'POST', '/api/ai-review-draft', null, {
        restaurantId: basicId,
        rating: 5,
        selectedChips: ['Delicious Food']
      });
      assert.equal(lockedRes.status, 403);

      const lowRes = await requestJson(server, 'POST', '/api/ai-review-draft', null, {
        restaurantId: vipId,
        rating: 2,
        selectedChips: ['Delicious Food']
      });
      assert.equal(lowRes.status, 400);
      assert.equal(lowRes.body.error, 'low_rating_private');

      const noKeyRes = await requestJson(server, 'POST', '/api/ai-review-draft', null, {
        restaurantId: vipId,
        rating: 5,
        selectedChips: ['Delicious Food']
      });
      assert.equal(noKeyRes.status, 503);
      assert.equal(noKeyRes.body.error, 'ai_not_configured');

      process.env.GEMINI_API_KEY = 'test-gemini-key';
      let capturedUrl = '';
      let capturedPrompt = '';
      global.fetch = async (url, opts) => {
        capturedUrl = String(url);
        if (capturedUrl.includes('generativelanguage.googleapis.com')) {
          const parsedBody = JSON.parse(opts.body);
          capturedPrompt = parsedBody?.contents?.[0]?.parts?.[0]?.text || '';
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: 'Had an amazing meal at VIP Bistro in Indiranagar, Bengaluru. Loved the Paneer Tikka and warm hospitality.' }] } }]
            })
          };
        }
        return origFetch(url, opts);
      };

      const aiRes = await requestJson(server, 'POST', '/api/ai-review-draft', null, {
        restaurantId: vipId,
        rating: 5,
        selectedChips: ['🍽️ Paneer Tikka', '⚡ Great Hospitality'],
        orderedItems: ['Paneer Tikka', 'Masala Chai'],
        lang: 'en',
        variationSeed: 2
      });
      assert.equal(aiRes.status, 200);
      assert.equal(aiRes.body.success, true);
      assert.equal(aiRes.body.provider, 'gemini_ai');
      assert.equal(aiRes.body.model, 'gemini-3.5-flash-lite');
      assert.ok(capturedUrl.includes('gemini-3.5-flash-lite:generateContent'));
      assert.ok(capturedPrompt.includes('Indiranagar, Bengaluru'));
      assert.ok(capturedPrompt.includes('Paneer Tikka'));
      assert.ok(aiRes.body.review.includes('Indiranagar'));
    } finally {
      global.fetch = origFetch;
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  });

  await t.test('8. POST /api/private-feedback stores anonymous 1-3 star feedback without requiring phone', async () => {
    const shortRes = await requestJson(server, 'POST', '/api/private-feedback', null, {
      restaurantId: vipId,
      rating: 2,
      feedbackText: 'ok'
    });
    assert.equal(shortRes.status, 400);
    assert.equal(shortRes.body.error, 'feedback_too_short');

    const okRes = await requestJson(server, 'POST', '/api/private-feedback', null, {
      restaurantId: vipId,
      rating: 3,
      feedbackText: 'AC was slightly warm near the corner table',
      customerName: 'Rohan',
      customerPhone: '9876543210',
      orderedItems: ['Paneer Tikka']
    });
    assert.equal(okRes.status, 201);
    assert.equal(okRes.body.success, true);

    const saved = await query('SELECT id, rating, feedback_text, customer_name, customer_phone, ordered_items, status FROM private_feedback WHERE restaurant_id = $1 ORDER BY id DESC LIMIT 1', [vipId]);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].rating, 3);
    assert.equal(saved[0].feedback_text, 'AC was slightly warm near the corner table');
    assert.equal(saved[0].customer_name, 'Rohan');
    assert.equal(saved[0].customer_phone, '9876543210');
    assert.equal(saved[0].ordered_items, 'Paneer Tikka');
    assert.equal(saved[0].status, 'new');

    const listRes = await requestJson(server, 'GET', '/api/admin/private-feedback', vipToken);
    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.body.items));
    assert.equal(listRes.body.items[0].id, saved[0].id);

    const crossRes = await requestJson(server, 'PATCH', `/api/admin/private-feedback/${saved[0].id}`, basicToken, { status: 'resolved' });
    assert.equal(crossRes.status, 404);

    const resolveRes = await requestJson(server, 'PATCH', `/api/admin/private-feedback/${saved[0].id}`, vipToken, { status: 'resolved' });
    assert.equal(resolveRes.status, 200);
    assert.equal(resolveRes.body.status, 'resolved');
  });
});
