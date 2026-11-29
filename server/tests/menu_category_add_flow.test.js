/**
 * TouchQR — Menu Item & Category Add Flow Regression Suite
 *
 * Verifies:
 * 1. Category creation validates names cleanly, allows sort_order=0, and invalidates menu bundle cache.
 * 2. Dish creation supports price=0, trims names, stores modifiers, and invalidates menu bundle cache.
 * 3. Quota enforcement returns descriptive plan_limit_reached messages on categories and dishes independently.
 * 4. Frontend MenuView, DishFormModal, AdminDashboard, and App handle activeTabAtLimit, awaited reloads,
 *    defaultCategoryId preselection, clear filters, and readable error extraction consistently.
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';

import { JWT_SECRET } from '../config/jwt.js';
import { initDb, query } from '../db.js';
import adminRoutes from '../routes/admin.js';
import apiRoutes from '../routes/api.js';
import { isAuthoritativePureVeg, resolveBusinessProfile as resolveFrontendBusinessProfile } from '../../src/utils/businessTaxonomy.js';
import { resolveBusinessProfile as resolveBackendBusinessProfile } from '../config/businessTaxonomy.js';
import { resolveComboDietType as resolveBackendComboDiet } from '../utils/comboHelper.js';
import { resolveComboDietType as resolveFrontendComboDiet } from '../../src/utils/comboHelper.js';
import { isPosItemNonVeg } from '../../src/utils/dietHelper.js';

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

async function runTests() {
  console.log('======================================================================');
  console.log('🧪 MENU ITEM & CATEGORY ADD FLOW VERIFICATION SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  const futureExpiry = new Date(Date.now() + 30 * 86400000).toISOString();
  await query(`
    INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, plan_expires_at, active)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `, ['Catalog Flow Cafe', 'catalog-flow-cafe', 'basic', 'PAID', 'active', futureExpiry, 1]);
  const [resto] = await query("SELECT id, slug FROM restaurants WHERE slug = 'catalog-flow-cafe'");
  const token = jwt.sign({ id: 101, username: 'owner', role: 'restaurant_admin', restaurant_id: resto.id }, JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api', apiRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    await testAsync('1. Prime empty menu-bundle cache before creating category and dish', async () => {
      const bundle = await fetch(`${baseUrl}/api/menu-bundle?slug=${resto.slug}`).then(r => r.json());
      assert.strictEqual(bundle.categories.length, 0);
      assert.strictEqual(bundle.dishes.length, 0);
    });

    let createdCategoryId = null;
    await testAsync('2. Category creation trims whitespace, rejects blank name, and invalidates bundle cache', async () => {
      const badRes = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: '   ', sort_order: 0 })
      });
      assert.strictEqual(badRes.status, 400);

      const goodRes = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: '  Starters  ', name_hi: '  स्टार्टर्स  ', sort_order: 0 })
      });
      const goodData = await goodRes.json();
      assert.strictEqual(goodRes.status, 200);
      assert.strictEqual(goodData.success, true);
      createdCategoryId = goodData.id;

      const adminCats = await fetch(`${baseUrl}/api/categories?admin_view=true&slug=${resto.slug}`, {
        headers: { Authorization: `Bearer ${token}` }
      }).then(r => r.json());
      assert.strictEqual(adminCats.length, 1);
      assert.strictEqual(adminCats[0].name, 'Starters');
    });

    await testAsync('3. Dish creation supports zero price, modifiers, trims whitespace, and refreshes customer bundle', async () => {
      const badRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: '  ', category_id: createdCategoryId, price: 120 })
      });
      assert.strictEqual(badRes.status, 400);

      const freeRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Complimentary Papad', category_id: createdCategoryId, price: 0 })
      });
      assert.strictEqual(freeRes.status, 200);

      const dishRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: '  Paneer Tikka  ',
          category_id: createdCategoryId,
          price: 220,
          price_half: 130,
          type: 'veg',
          modifiers: [{ name: 'Extra Mint Chutney', price: 20 }]
        })
      });
      const dishData = await dishRes.json();
      assert.strictEqual(dishRes.status, 200);
      assert.strictEqual(dishData.success, true);

      const adminDishes = await fetch(`${baseUrl}/api/dishes?admin_view=true&slug=${resto.slug}`, {
        headers: { Authorization: `Bearer ${token}` }
      }).then(r => r.json());
      assert.strictEqual(adminDishes.length, 2);
      assert.strictEqual(adminDishes[0].name, 'Paneer Tikka');

      const bundle = await fetch(`${baseUrl}/api/menu-bundle?slug=${resto.slug}`).then(r => r.json());
      assert.strictEqual(bundle.categories.length, 1);
      assert.strictEqual(bundle.dishes.length, 2);
    });

    await testAsync('4. Quota limits enforce independently on dishes vs categories and return readable messages', async () => {
      await query("UPDATE saas_plans SET max_dishes = 2, max_categories = 5 WHERE LOWER(key) = 'basic'");
      const blockedDishRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Third Dish', category_id: createdCategoryId, price: 150 })
      });
      const blockedDishData = await blockedDishRes.json();
      assert.strictEqual(blockedDishRes.status, 403);
      assert.strictEqual(blockedDishData.error, 'plan_limit_reached');
      assert.ok(blockedDishData.message && blockedDishData.message.includes('maximum of 2 dishes'));

      // Categories remain creatable when only dish quota is reached
      const secondCatRes = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Beverages' })
      });
      assert.strictEqual(secondCatRes.status, 200);
    });

    await testAsync('5. Frontend catalog save, quota gating, defaultCategoryId, and empty filter recovery contracts', async () => {
      const testDir = path.dirname(fileURLToPath(import.meta.url));
      const rootDir = path.resolve(testDir, '../..');
      const menuViewCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/views/MenuView.jsx'), 'utf8');
      const dashboardCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/AdminDashboard.jsx'), 'utf8');
      const dishModalCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/DishFormModal.jsx'), 'utf8');
      const appCode = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');

      assert.ok(menuViewCode.includes('activeTabAtLimit'), 'MenuView must compute per-tab quota state');
      assert.ok(!menuViewCode.includes('disabled={dishQuota.isAtLimit}'), 'MenuView add buttons must not disable categories/combos based on dish quota');
      assert.ok(menuViewCode.includes('prevDishCountRef'), 'MenuView must reset pagination to page 1 when new dishes are added');
      assert.ok(menuViewCode.includes('Clear Filters'), 'MenuView empty state must offer Clear Filters when filters are active');

      assert.ok(dashboardCode.includes('saveCatalogEntity'), 'AdminDashboard must share saveCatalogEntity helper across dish and category saves');
      assert.ok(dashboardCode.includes('await loadData(true);'), 'AdminDashboard must await loadData(true) before closing modals');
      assert.ok(dashboardCode.includes('defaultCategoryId={selectedCatFilter'), 'AdminDashboard must pass active selectedCatFilter into DishFormModal');

      assert.ok(dishModalCode.includes("defaultCategoryId = ''"), 'DishFormModal must accept defaultCategoryId');
      assert.ok(dishModalCode.includes('noValidate'), 'DishFormModal must use noValidate so multi-tab submit validates across unmounted tabs cleanly');
      assert.ok(dishModalCode.includes('dish-tab-btn'), 'DishFormModal must keep top segmented tab navigation');
      assert.ok(
        dishModalCode.includes("activeTab !== 'details'") &&
        dishModalCode.includes('Next: Pricing →') &&
        dishModalCode.includes('Next: Details →') &&
        dishModalCode.includes('← Back') &&
        dishModalCode.includes('key="wizard-next-btn"') &&
        dishModalCode.includes('key="wizard-save-btn"') &&
        dishModalCode.includes('handleNextStep'),
        'DishFormModal footer must validate step-by-step, keep Next and Save keys distinct, and show Save only on the final details step'
      );
      assert.ok(dishModalCode.includes('dish-modal-field'), 'DishFormModal must use unified field styling and focus borders');
      assert.ok(dishModalCode.includes('descriptionHi'), 'DishFormModal Tab 3 must expose Hindi description input');

      const custDishModalCode = fs.readFileSync(path.join(rootDir, 'src/components/DishModal.jsx'), 'utf8');
      assert.ok(custDishModalCode.includes('dish.taste_profile'), 'Customer DishModal must display taste_profile when present');
      assert.ok(appCode.includes('saveInlineCatalogEntity'), 'App.jsx inline dish and category saves must use shared helper and await reload');
      assert.ok(appCode.includes("id: 'uncategorized'"), 'App.jsx uncategorized bucket must have explicit id');
      assert.ok(appCode.includes('searchSuffix') && dashboardCode.includes('getInitialAdminTabFromUrl'), 'Admin route normalization must preserve ?tab= query across page reloads');
      assert.ok(dashboardCode.includes('getInitialSetupSectionFromUrl') && dashboardCode.includes('latestNavStateRef') && dashboardCode.includes('pendingHistorySyncRef'), 'AdminDashboard must sync activeSubPage alongside activeTab on popstate without getting stuck or overwriting restored URL sections');
    });

    await testAsync('6. Authoritative Pure Veg resolution does not lock egg/nonveg businesses or bakeries by business_type alone', async () => {
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', is_pure_veg: false, food_type: 'non_veg' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', food_type: 'veg_nonveg' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', food_type: 'egg' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'sweet_shop' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', is_pure_veg: false, resto_type: 'pure_veg' }), false);
      assert.strictEqual(isAuthoritativePureVeg({ food_type: 'non_veg', is_pure_veg: true }), false);

      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', is_pure_veg: true, food_type: 'pure_veg' }), true);
      assert.strictEqual(isAuthoritativePureVeg({ food_type: 'only_veg' }), true);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', food_type: 'only_veg', is_pure_veg: false }), true);
      assert.strictEqual(isAuthoritativePureVeg({ business_type: 'bakery_confectionery', food_type: null, resto_type: 'pure_veg', is_pure_veg: false }), false);
      assert.strictEqual(isAuthoritativePureVeg({ resto_type: 'pure_veg' }), true);
      assert.strictEqual(isAuthoritativePureVeg({ resto_type: 'only_veg' }), true);
      assert.strictEqual(isAuthoritativePureVeg({ is_pure_veg: true }), true);
      assert.strictEqual(isAuthoritativePureVeg({ is_pure_veg: '1' }), true);

      const feOnlyVeg = resolveFrontendBusinessProfile({ business_type: 'bakery_confectionery', food_type: 'only_veg', resto_type: 'bakery' });
      const beOnlyVeg = resolveBackendBusinessProfile({ business_type: 'bakery_confectionery', food_type: 'only_veg', resto_type: 'bakery' });
      assert.strictEqual(feOnlyVeg.food_type, 'pure_veg');
      assert.strictEqual(feOnlyVeg.is_pure_veg, true);
      assert.strictEqual(beOnlyVeg.food_type, 'pure_veg');
      assert.strictEqual(beOnlyVeg.is_pure_veg, true);

      const testDir = path.dirname(fileURLToPath(import.meta.url));
      const rootDir = path.resolve(testDir, '../..');
      const dishModalCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/DishFormModal.jsx'), 'utf8');
      assert.ok(dishModalCode.includes('isAuthoritativePureVeg(restaurantInfo)'), 'DishFormModal must resolve isPureVegResto via isAuthoritativePureVeg');
      assert.ok(!dishModalCode.includes("'bakery_confectionery'") && !dishModalCode.includes("'sweet_shop'"), 'DishFormModal must not lock dietary type from business_type alone');
      assert.ok(dishModalCode.includes('dish?.type || (isPureVegResto'), 'DishFormModal must preserve existing dish.type when permitted');
      assert.ok(dishModalCode.includes("type: isPureVegResto ? 'veg' : type"), 'DishFormModal save payload must preserve non-pure-veg dietary types');
    });

    await testAsync('7. Accessibility controls and price_half persistence with modifiers disabled', async () => {
      // Disable modifiers and raise dish quota on basic tier, then create dish with full=200 and half=100
      await query("UPDATE saas_plans SET modifiers_enabled = 0, max_dishes = 10 WHERE LOWER(key) = 'basic'");

      const halfDishRes = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: 'Veg Biryani',
          category_id: createdCategoryId,
          price: 200,
          price_half: 100,
          portion_half_label: 'Half',
          portion_full_label: 'Full',
          type: 'veg',
          modifiers: []
        })
      });
      const halfDishData = await halfDishRes.json();
      assert.strictEqual(halfDishRes.status, 200);
      assert.strictEqual(halfDishData.success, true);

      const bundle = await fetch(`${baseUrl}/api/menu-bundle?slug=${resto.slug}`).then(r => r.json());
      assert.strictEqual(bundle.info.modifiers_enabled, false, 'Menu bundle must reflect disabled modifiers flag');
      const savedHalfDish = bundle.dishes.find(d => d.id === halfDishData.id);
      assert.ok(savedHalfDish, 'Dish created while modifiers are disabled must appear in menu bundle');
      assert.strictEqual(Number(savedHalfDish.price), 200);
      assert.strictEqual(Number(savedHalfDish.price_half), 100);

      const testDir = path.dirname(fileURLToPath(import.meta.url));
      const rootDir = path.resolve(testDir, '../..');
      const dishFormCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/DishFormModal.jsx'), 'utf8');
      const custDishModalCode = fs.readFileSync(path.join(rootDir, 'src/components/DishModal.jsx'), 'utf8');
      const dishCardCode = fs.readFileSync(path.join(rootDir, 'src/components/DishCard.jsx'), 'utf8');
      const menuCardCode = fs.readFileSync(path.join(rootDir, 'src/components/MenuCardItem.jsx'), 'utf8');

      // Finding 1: Keyboard-accessible file upload button + no display: 'none' on file input
      assert.ok(!/type="file"[^>]*display:\s*'none'/.test(dishFormCode), 'DishFormModal file input must not use display: none');
      assert.ok(dishFormCode.includes('fileInputRef.current?.click()') && dishFormCode.includes('onChange={handleFileUpload}'), 'DishFormModal must use focusable native button opening file input while preserving handleFileUpload');

      // Finding 2: Half price retention & portion offering independent of modifiersEnabled
      assert.ok(dishFormCode.includes('price_half: (hasHalf'), 'DishFormModal must serialize price_half independently of modifiersEnabled');
      assert.ok(/dish\??\.price_half !== null && dish\??\.price_half !== undefined[\s\S]{0,60}Number\(dish\.price_half\) > 0/.test(custDishModalCode) && custDishModalCode.includes("setSelectedPortion('half')"), 'Customer DishModal must offer half portion independently of modifiersEnabled');
      assert.ok((dishCardCode.includes("handleAddAction(e, 'half')") || dishCardCode.includes("renderCartAction('half'")) && menuCardCode.includes("setPortionMode('half')"), 'DishCard and MenuCardItem must expose half portion independently of modifiersEnabled');

      // Finding 3: Native button for stock availability with accessible name, aria-pressed, and focus indicator
      const hasSingleAvailabilityButton = (source) => {
        const buttonOpeningTags = source.match(/<button\b(?:[^><{}]|\{(?:[^{}]|\{[^{}]*\})*\})*>/g) || [];
        return buttonOpeningTags.some(tag =>
          /\btype="button"/.test(tag) &&
          /aria-label=\{`Toggle \$\{itemLabel\} availability`\}/.test(tag) &&
          /aria-pressed=\{Boolean\(available\)\}/.test(tag)
        );
      };
      assert.ok(
        hasSingleAvailabilityButton(dishFormCode),
        'DishFormModal availability toggle must be a single native button with type="button", accessible name, and aria-pressed'
      );
      const mutatedWithDiv = dishFormCode.replace(
        /<button\b([^>]*aria-label=\{`Toggle \$\{itemLabel\} availability`\})/,
        '<div$1'
      );
      assert.strictEqual(
        hasSingleAvailabilityButton(mutatedWithDiv),
        false,
        'Replacing the availability button with a div must fail the native button check'
      );
      assert.ok(dishFormCode.includes('.dish-modal-focus-btn:focus-visible'), 'DishFormModal interactive buttons must define visible focus indicators');

      const catFormCode = fs.readFileSync(path.join(rootDir, 'src/components/Admin/CategoryFormModal.jsx'), 'utf8');
      assert.ok(!/type="file"[^>]*display:\s*'none'/.test(catFormCode), 'CategoryFormModal file input must not use display: none');
      assert.ok(catFormCode.includes('fileInputRef.current?.click()') && catFormCode.includes('.cat-modal-focus-btn:focus-visible'), 'CategoryFormModal must provide keyboard-accessible image upload button with focus ring');
    });

    await testAsync('8. PUT/PATCH/reorder/delete/Pure-Veg guards preserve omitted fields and block invalid catalog writes', async () => {
      // Raise dish quota so we can test updates & pure-veg isolation
      await query("UPDATE saas_plans SET max_dishes = 20, max_categories = 20 WHERE LOWER(key) = 'basic'");

      const createCat = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Delete Check Cat', sort_order: 5 })
      }).then(r => r.json());
      const tempCatId = createCat.id;

      // Blank category update must fail 400
      const blankCatPut = await fetch(`${baseUrl}/api/admin/categories/${tempCatId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: '   ' })
      });
      assert.strictEqual(blankCatPut.status, 400);

      // Reorder rejects empty or malformed input and applies atomic sort_order update
      const badReorder = await fetch(`${baseUrl}/api/admin/categories/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orders: [] })
      });
      assert.strictEqual(badReorder.status, 400);

      const goodReorder = await fetch(`${baseUrl}/api/admin/categories/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orders: [{ id: createdCategoryId, sort_order: 2 }, { id: tempCatId, sort_order: 1 }] })
      });
      assert.strictEqual(goodReorder.status, 200);

      // Create Sold Out dish inside tempCatId
      const createdDish = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: 'Cascade Dish',
          category_id: tempCatId,
          price: 180,
          price_half: 100,
          available: false
        })
      }).then(r => r.json());
      const tempDishId = createdDish.id;

      // Partial PUT without available / category_id / price preserves Sold Out & category_id & prices
      const partialPutRes = await fetch(`${baseUrl}/api/admin/dishes/${tempDishId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ badge: 'Special' })
      });
      assert.strictEqual(partialPutRes.status, 200);
      const [afterPartialDish] = await query('SELECT * FROM dishes WHERE id = $1', [tempDishId]);
      assert.strictEqual(afterPartialDish.available, 0);
      assert.strictEqual(Number(afterPartialDish.category_id), Number(tempCatId));
      assert.strictEqual(Number(afterPartialDish.price), 180);

      // Invalid PUT & PATCH inputs must fail 400
      const negPut = await fetch(`${baseUrl}/api/admin/dishes/${tempDishId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ price: -10 })
      });
      assert.strictEqual(negPut.status, 400);

      const badHalfPatch = await fetch(`${baseUrl}/api/admin/dishes/${tempDishId}/price`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ price: 150, price_half: 200 })
      });
      assert.strictEqual(badHalfPatch.status, 400);

      // Delete category reports deleted_dishes_count
      const delCatRes = await fetch(`${baseUrl}/api/admin/categories/${tempCatId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      }).then(r => r.json());
      assert.strictEqual(delCatRes.success, true);
      assert.strictEqual(delCatRes.deleted_dishes_count, 1);

      // Pure Veg tenant enforcement on POST & PUT dishes
      await query(
        `INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, plan_expires_at, active, food_type)
         VALUES ($1, $2, 'basic', 'PAID', 'active', $3, 1, 'pure_veg')`,
        ['Pure Veg Kitchen', 'pure-veg-audit-kitchen', futureExpiry]
      );
      const [pvResto] = await query("SELECT id FROM restaurants WHERE slug = 'pure-veg-audit-kitchen'");
      const pvToken = jwt.sign({ id: 102, username: 'pvowner', role: 'restaurant_admin', restaurant_id: pvResto.id }, JWT_SECRET, { expiresIn: '1h' });
      const pvCat = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({ name: 'Veg Mains' })
      }).then(r => r.json());

      const pvBlockedPost = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({ name: 'Chicken Tikka', category_id: pvCat.id, price: 240, type: 'nonveg' })
      });
      assert.strictEqual(pvBlockedPost.status, 400);
    });

    await testAsync('9. Security & parity: R2 tenant scoping, combo validation, public combo suspended guard, toggle validation & egg word-boundary diet checks', async () => {
      // 9a. Cross-tenant /upload/delete & non-superadmin /r2/purge-orphans rejected 403
      const delOtherR2 = await fetch(`${baseUrl}/api/admin/upload/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ imageUrl: '/api/r2-proxy/restaurants/999999/dishes/victim.webp' })
      });
      assert.strictEqual(delOtherR2.status, 403);

      const tenantPurge = await fetch(`${baseUrl}/api/admin/r2/purge-orphans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      });
      assert.strictEqual(tenantPurge.status, 403);

      // 9b. GET /api/dishes with non-numeric category_id returns 200 [] instead of 500
      const uncatDishes = await fetch(`${baseUrl}/api/dishes?slug=${resto.slug}&category_id=uncategorized`);
      assert.strictEqual(uncatDishes.status, 200);
      assert.deepStrictEqual(await uncatDishes.json(), []);

      // 9c. Missing toggle body returns 400 & invalid ID returns 400
      const missingToggleCat = await fetch(`${baseUrl}/api/admin/categories/1/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({})
      });
      assert.strictEqual(missingToggleCat.status, 400);

      const badDishIdToggle = await fetch(`${baseUrl}/api/admin/dishes/abc/toggle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ available: false })
      });
      assert.strictEqual(badDishIdToggle.status, 400);

      // 9d. GET /api/combos enforces suspended restaurant 403 & no-cache headers
      const suspSlug = 'suspended-combo-bistro';
      const futureExpiry = new Date(Date.now() + 86400000).toISOString();
      await query(
        `INSERT INTO restaurants (name, slug, plan_tier, subscription_type, mandate_status, plan_expires_at, active)
         VALUES ($1, $2, 'pro', 'PAID', 'active', $3, 0)`,
        ['Suspended Bistro', suspSlug, futureExpiry]
      );
      const suspCombosRes = await fetch(`${baseUrl}/api/combos?slug=${suspSlug}`);
      assert.strictEqual(suspCombosRes.status, 403);
      assert.match(String(suspCombosRes.headers.get('cache-control') || ''), /no-store/i);

      // 9e. Combos validate dish ownership, Pure Veg policy, empty items on PUT, and boolean price
      const [pvResto] = await query("SELECT id FROM restaurants WHERE slug = 'pure-veg-audit-kitchen'");
      const pvToken = jwt.sign({ id: 102, username: 'pvowner', role: 'restaurant_admin', restaurant_id: pvResto.id }, JWT_SECRET, { expiresIn: '1h' });
      const mainDishRows = await query('SELECT id FROM dishes WHERE restaurant_id = $1 LIMIT 1', [resto.id]);
      const mainDishId = mainDishRows[0]?.id;
      assert.ok(mainDishId);

      // Cross-tenant dish_id in combo rejected 400
      const crossComboRes = await fetch(`${baseUrl}/api/admin/combos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({
          name: 'Stolen Dish Combo',
          price: 199,
          items: [{ dish_id: mainDishId, dish_name: 'Other Resto Dish', qty: 1 }]
        })
      });
      assert.strictEqual(crossComboRes.status, 400);

      // Pure Veg tenant cannot create non-veg combo
      const pvCatRows = await query('SELECT id FROM categories WHERE restaurant_id = $1 LIMIT 1', [pvResto.id]);
      const pvDish = await fetch(`${baseUrl}/api/admin/dishes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({ name: 'Paneer Wrap', category_id: pvCatRows[0].id, price: 150, type: 'veg' })
      }).then(r => r.json());
      const pvBadCombo = await fetch(`${baseUrl}/api/admin/combos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({
          name: 'Chicken Lovers Combo',
          price: 250,
          items: [{ dish_id: pvDish.id, dish_name: 'Paneer Wrap', qty: 1 }]
        })
      });
      assert.strictEqual(pvBadCombo.status, 400);

      // Valid combo created then PUT with empty items or boolean price rejected 400
      const okCombo = await fetch(`${baseUrl}/api/admin/combos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({
          name: 'Veggie Delight Combo',
          description: 'Eggless treat pack',
          price: 120,
          items: [{ dish_id: pvDish.id, dish_name: 'Paneer Wrap', qty: 1 }]
        })
      }).then(r => r.json());
      assert.ok(okCombo.id);

      const emptyPut = await fetch(`${baseUrl}/api/admin/combos/${okCombo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({ items: [] })
      });
      assert.strictEqual(emptyPut.status, 400);

      const boolPricePut = await fetch(`${baseUrl}/api/admin/combos/${okCombo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pvToken}` },
        body: JSON.stringify({ price: true })
      });
      assert.strictEqual(boolPricePut.status, 400);

      // 9f. Diet classification word boundaries: 'veggie' / 'eggless' are veg; 'egg curry' is egg
      const vegItemCombo = {
        name: 'Veggie Supreme Pack',
        description: 'Eggless mayonnaise & veggie patty',
        items: [{ dish_id: pvDish.id, dish_name: 'Veggie Wrap', type: 'veg' }]
      };
      assert.strictEqual(resolveBackendComboDiet(vegItemCombo), 'veg');
      assert.strictEqual(resolveFrontendComboDiet(vegItemCombo), 'veg');
      assert.strictEqual(isPosItemNonVeg({ name: 'Eggless Truffle Cake', description: 'Veggie friendly' }), false);

      const eggCombo = { name: 'Sunday Breakfast', description: ' Masala Egg Bhurji & Toast', items: [{ dish_name: 'Masala Egg' }] };
      assert.strictEqual(resolveBackendComboDiet(eggCombo), 'egg');
      assert.strictEqual(resolveFrontendComboDiet(eggCombo), 'egg');
    });
  } finally {
    server.close();
  }

  console.log(`\n----------------------------------------------------------------------`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log(`----------------------------------------------------------------------\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
