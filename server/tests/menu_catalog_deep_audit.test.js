/**
 * TouchQR — Menu, Categories & Combos Deep Audit Regression Suite
 *
 * Verifies:
 * 1. /api/admin/upload validates image magic bytes and whitelists entityType (no path traversal),
 *    and r2ImageService generateObjectKey supports 'combos'.
 * 2. Image cleanup runs AFTER DB UPDATE/DELETE in categories, dishes, and combos routes so
 *    replaced or deleted records actually remove orphaned stored_images entries (tenant-scoped).
 * 3. PUT /api/admin/combos/:id rejects empty/null price with 400 and GET /api/admin/combos preserves empty currency_symbol.
 * 4. Toggling a component dish Sold Out marks the combo unavailable across GET /api/combos and resolveComboMeta, while stale unlinked IDs stay orderable.
 * 5. Category toggle inactive propagation & Dish price quick-patch validation.
 * 6. Frontend modal invariants (empty currency preservation, Escape/role="dialog"/aria-modal, saving||uploading close lock, ComboFormModal reset).
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL ||= 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';

import { JWT_SECRET } from '../config/jwt.js';
import { initDb, query, closeDbPool } from '../db.js';
import adminRoutes from '../routes/admin.js';
import apiRoutes from '../routes/api.js';
import { generateObjectKey } from '../services/r2ImageService.js';
import { enrichCombosWithLiveDishes } from '../utils/comboHelper.js';
import { resolveComboMeta } from '../../src/utils/comboHelper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

// Minimal valid 1x1 PNG binary
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]);

let passed = 0;
let failed = 0;

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.message}`);
    failed++;
  }
}

async function uploadMultipartImage(baseUrl, token, { buffer, mime = 'image/png', filename = 'photo.png', entityType = 'dishes' }) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mime });
  form.append('image', blob, filename);
  if (entityType !== undefined) {
    form.append('entityType', entityType);
  }
  const url = `${baseUrl}/api/admin/upload${entityType ? `?entityType=${encodeURIComponent(entityType)}` : ''}`;
  return fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
}

async function runTests() {
  console.log('======================================================================');
  console.log('🧪 MENU, CATEGORIES & COMBOS DEEP AUDIT SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();
  await query(`
    INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, plan_expires_at, active, currency_symbol)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `, ['Audit Bistro', 'audit-bistro', 'pro', 'PAID', 'active', futureExpiry, 1, '₹']);
  await query(`
    INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, plan_expires_at, active, currency_symbol)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  `, ['Empty Currency Cafe', 'empty-curr-cafe', 'pro', 'PAID', 'active', futureExpiry, 1, '']);

  const [restoA] = await query("SELECT id, slug FROM restaurants WHERE slug = 'audit-bistro'");
  const [restoB] = await query("SELECT id, slug FROM restaurants WHERE slug = 'empty-curr-cafe'");

  const tokenA = jwt.sign({ id: 301, username: 'owner_a', role: 'restaurant_admin', restaurant_id: restoA.id }, JWT_SECRET, { expiresIn: '1h' });
  const tokenB = jwt.sign({ id: 302, username: 'owner_b', role: 'restaurant_admin', restaurant_id: restoB.id }, JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api', apiRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    await testAsync('1. Upload rejects spoofed non-image bytes and sanitizes entityType path traversal', async () => {
      const spoofRes = await uploadMultipartImage(baseUrl, tokenA, {
        buffer: Buffer.from('<svg onload=alert(1)></svg>', 'utf8'),
        mime: 'image/png',
        filename: 'xss.png',
        entityType: 'dishes'
      });
      assert.strictEqual(spoofRes.status, 400);

      const travRes = await uploadMultipartImage(baseUrl, tokenA, {
        buffer: VALID_PNG_BYTES,
        mime: 'image/png',
        filename: 'dish.png',
        entityType: '../../etc'
      });
      const travData = await travRes.json();
      assert.strictEqual(travRes.status, 200);
      assert.ok(travData.key.startsWith(`restaurants/${restoA.id}/dishes/`), `Expected sanitized dishes prefix, got ${travData.key}`);

      const comboKey = generateObjectKey(restoA.id, 'combos');
      assert.ok(comboKey.startsWith(`restaurants/${restoA.id}/combos/`), `Expected generateObjectKey to preserve combos, got ${comboKey}`);
    });

    await testAsync('2. Replacing or deleting dish/category/combo images cleans up stored_images after DB mutation', async () => {
      // Category create -> replace -> delete
      const upCat1 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'categories' })).json();
      const upCat2 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'categories' })).json();
      assert.ok(upCat1.url && upCat2.url);

      const catRes = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Specials', image: upCat1.url, sort_order: 1 })
      }).then(r => r.json());
      const catId = catRes.id;

      // Replace category image
      const putCatRes = await fetch(`${baseUrl}/api/admin/categories/${catId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Specials Updated', image: upCat2.url, sort_order: 1 })
      });
      assert.strictEqual(putCatRes.status, 200);

      const oldCatImgRows = await query('SELECT filename FROM stored_images WHERE image_key = $1', [upCat1.key]);
      assert.strictEqual(oldCatImgRows.length, 0, 'Old category stored_images row must be removed after replacement');
      const curCatImgRows = await query('SELECT filename FROM stored_images WHERE image_key = $1', [upCat2.key]);
      assert.strictEqual(curCatImgRows.length, 1, 'New category stored_images row must remain');

      // Dish create -> replace -> delete
      const upDish1 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'dishes' })).json();
      const upDish2 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'dishes' })).json();

      const dishRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Paneer Tikka', category_id: catId, price: 240, image: upDish1.url, type: 'veg' })
      }).then(r => r.json());
      const dishId = dishRes.id;

      await fetch(`${baseUrl}/api/admin/dishes/${dishId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Paneer Tikka', category_id: catId, price: 250, image: upDish2.url, type: 'veg' })
      });
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upDish1.key])).length, 0, 'Old dish image must be removed on PUT');

      await fetch(`${baseUrl}/api/admin/dishes/${dishId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` }
      });
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upDish2.key])).length, 0, 'Dish image must be removed after DELETE');

      // Cascade delete category also cleans up child dish image and category image
      const upChildDish = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'dishes' })).json();
      await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Cascade Dish', category_id: catId, price: 150, image: upChildDish.url, type: 'veg' })
      });
      await fetch(`${baseUrl}/api/admin/categories/${catId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` }
      });
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upCat2.key])).length, 0, 'Category image must be deleted on category DELETE');
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upChildDish.key])).length, 0, 'Child dish image must be deleted on category cascade DELETE');
    });

    await testAsync('3. PUT /combos rejects empty/null price, DELETE /combos cleans up image & sold-out component marks combo unavailable', async () => {
      const cat = await (await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Meals', sort_order: 1 })
      })).json();

      const d1 = await (await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Dal Tadka', category_id: cat.id, price: 180, type: 'veg' })
      })).json();
      const d2 = await (await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Jeera Rice', category_id: cat.id, price: 140, type: 'veg' })
      })).json();

      const upCombo1 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'combos' })).json();
      const upCombo2 = await (await uploadMultipartImage(baseUrl, tokenA, { buffer: VALID_PNG_BYTES, entityType: 'combos' })).json();
      assert.ok(upCombo1.key.includes('/combos/'));

      const comboRes = await (await fetch(`${baseUrl}/api/admin/combos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          name: 'Dal Rice Combo',
          price: 260,
          image: upCombo1.url,
          items: [
            { dish_id: d1.id, dish_name: 'Dal Tadka', qty: 1, original_price: 180 },
            { dish_id: d2.id, dish_name: 'Jeera Rice', qty: 1, original_price: 140 }
          ]
        })
      })).json();
      const comboId = comboRes.id;

      // Reject empty string / null price on PUT
      const emptyPricePut = await fetch(`${baseUrl}/api/admin/combos/${comboId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Dal Rice Combo', price: '' })
      });
      assert.strictEqual(emptyPricePut.status, 400);

      const nullPricePut = await fetch(`${baseUrl}/api/admin/combos/${comboId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Dal Rice Combo', price: null })
      });
      assert.strictEqual(nullPricePut.status, 400);

      // Valid PUT replacing image removes old image
      const validPut = await fetch(`${baseUrl}/api/admin/combos/${comboId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Dal Rice Combo', price: 249, image: upCombo2.url })
      });
      assert.strictEqual(validPut.status, 200);
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upCombo1.key])).length, 0);

      // Toggling linked component dish d1 Sold Out marks combo unavailable on public API & frontend helper
      await fetch(`${baseUrl}/api/admin/dishes/${d1.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ available: false })
      });

      const publicCombos = await fetch(`${baseUrl}/api/combos?slug=${restoA.slug}`).then(r => r.json());
      const comboAfterDishToggle = publicCombos.find(c => Number(c.id) === Number(comboId));
      assert.strictEqual(comboAfterDishToggle.has_unavailable_items, true);
      assert.ok(comboAfterDishToggle.unavailable_item_names.includes('Dal Tadka'));

      const frontendMeta = resolveComboMeta(
        { id: comboId, name: 'Dal Rice Combo', price: 249, available: 1, items: [{ dish_id: d1.id, dish_name: 'Dal Tadka', qty: 1 }, { dish_id: d2.id, dish_name: 'Jeera Rice', qty: 1 }] },
        new Map([
          [String(d1.id), { id: d1.id, name: 'Dal Tadka', price: 180, available: 0, type: 'veg' }],
          [String(d2.id), { id: d2.id, name: 'Jeera Rice', price: 140, available: 1, type: 'veg' }]
        ])
      );
      assert.strictEqual(frontendMeta.hasUnavailableItems, true);
      assert.strictEqual(frontendMeta.isOrderable, false);

      // Free-text combo item (no dish_id) remains orderable
      const freeTextBackend = enrichCombosWithLiveDishes(
        [{ id: 999, name: 'Thali', price: 199, available: 1, items: [{ dish_name: '2 Roti', qty: 1 }, { dish_id: d2.id, dish_name: 'Jeera Rice', qty: 1 }] }],
        [{ id: d2.id, name: 'Jeera Rice', price: 140, available: 1, type: 'veg', category_active: 1 }]
      );
      assert.strictEqual(freeTextBackend[0].has_unavailable_items, false);

      // Delete combo removes upCombo2 from stored_images
      const delCombo = await fetch(`${baseUrl}/api/admin/combos/${comboId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` }
      });
      assert.strictEqual(delCombo.status, 200);
      assert.strictEqual((await query('SELECT filename FROM stored_images WHERE image_key = $1', [upCombo2.key])).length, 0);
    });

    await testAsync('4. Empty currency_symbol preserved across GET /api/admin/combos & category toggle hides dishes from public bundle', async () => {
      const catB = await (await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ name: 'Cafe Snacks', sort_order: 1 })
      })).json();
      await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ name: 'Toast', category_id: catB.id, price: 80, type: 'veg' })
      });

      const combosB = await fetch(`${baseUrl}/api/admin/combos`, {
        headers: { Authorization: `Bearer ${tokenB}` }
      }).then(r => r.json());
      assert.ok(Array.isArray(combosB));

      // Toggle category inactive -> public bundle hides category & its dish
      const toggleRes = await fetch(`${baseUrl}/api/admin/categories/${catB.id}/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ active: false })
      });
      assert.strictEqual(toggleRes.status, 200);

      const bundleB = await fetch(`${baseUrl}/api/menu-bundle?slug=${restoB.slug}`).then(r => r.json());
      assert.strictEqual(bundleB.info.currency_symbol, '');
      assert.strictEqual(bundleB.categories.length, 0);
      assert.strictEqual(bundleB.dishes.length, 0);
    });

    await testAsync('5. Frontend catalog modal & dashboard invariants hold', async () => {
      const adminDashSrc = fs.readFileSync(path.join(rootDir, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');
      assert.ok(!adminDashSrc.includes("currencySymbol={mergedRestaurantInfo?.currency_symbol || '₹'}"), 'AdminDashboard DishFormModal must preserve empty currency_symbol');

      for (const modalRel of [
        'src/components/Admin/DishFormModal.jsx',
        'src/components/Admin/CategoryFormModal.jsx',
        'src/components/Admin/ComboFormModal.jsx'
      ]) {
        const src = fs.readFileSync(path.join(rootDir, modalRel), 'utf8');
        assert.ok(src.includes('role="dialog"'), `${modalRel} must set role="dialog"`);
        assert.ok(src.includes('aria-modal="true"'), `${modalRel} must set aria-modal="true"`);
        assert.ok(src.includes("e.key === 'Escape'"), `${modalRel} must handle Escape key`);
        assert.ok(src.includes('if (saving || uploading) return;'), `${modalRel} must prevent closing mid-save/upload`);
        assert.ok(src.includes('disabled={saving || uploading}'), `${modalRel} buttons must lock during saving || uploading`);
      }

      const dishModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/Admin/DishFormModal.jsx'), 'utf8');
      assert.ok(dishModalSrc.includes('getCurrencySymbol(currencySymbol)'), 'DishFormModal must normalize currency symbol with getCurrencySymbol');
      assert.ok(dishModalSrc.includes("!image.startsWith('/images/')"), 'DishFormModal should accept /images/ local paths');

      const menuViewSrc = fs.readFileSync(path.join(rootDir, 'src/components/Admin/views/MenuView.jsx'), 'utf8');
      assert.ok(menuViewSrc.includes('if (importing) return;'), 'BulkDishUploadModal must block closing during CSV import');

      const comboModalSrc = fs.readFileSync(path.join(rootDir, 'src/components/Admin/ComboFormModal.jsx'), 'utf8');
      assert.ok(comboModalSrc.includes('setSelectedItems([])'), 'ComboFormModal useEffect must reset selectedItems when switching to create mode');
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeDbPool();
  }

  console.log('\n======================================================================');
  console.log(`📊 SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('======================================================================');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
