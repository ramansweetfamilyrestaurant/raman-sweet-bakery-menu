/**
 * TouchQR — Core Infrastructure, Auth Middleware, DB & R2 Storage Deep Audit Suite
 *
 * Verifies:
 * 1. Key-isolated R2 disk cache paths prevent filename collisions across tenants & superadmin.
 * 2. DB image lookups escape SQL LIKE wildcards (%, _) and enforce '/' path boundaries.
 * 3. purgeCancelledOrdersOlderThan3Mins() preserves recent (<3m) cancelled/rejected orders and deletes >3m ones only.
 * 4. Express CORS blocks unauthorized origins & inactive custom domains with HTTP 403 (not 500).
 * 5. /api/r2-proxy/* enforces tenant key isolation (no cross-tenant filename bleed) and SVG sandbox CSP.
 * 6. Auth subscription check honors string/numeric inactive flags and cache eviction, plus optimizeImage MIME extension mapping.
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';
process.env.ALLOWED_ORIGINS = 'https://touchqr.in';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const { default: app } = await import('../index.js');
const {
  initDb,
  query,
  saveR2ImageToDb,
  getImageRecordFromDb,
  deleteImageRecordFromDb,
  purgeLocalR2DiskCache,
  purgeCancelledOrdersOlderThan3Mins
} = await import('../db.js');
const {
  getCacheFilePath,
  optimizeImage
} = await import('../services/r2ImageService.js');
const {
  checkSubscriptionStatus,
  clearSubStatusCache
} = await import('../middleware/auth.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

let passed = 0;
let failed = 0;

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}`);
    console.error(`     Error: ${err.stack || err.message}`);
    failed++;
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('🏗️  CORE INFRASTRUCTURE, AUTH & R2 STORAGE DEEP AUDIT TEST SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  // Seed two tenants (active + inactive custom domains)
  await query(
    `INSERT INTO restaurants (name, slug, active, custom_domain, business_type)
     VALUES ('Active Custom', 'active-custom', true, 'menu.activecustom.in', 'restaurant')`
  );
  const [activeResto] = await query("SELECT id FROM restaurants WHERE slug = 'active-custom'");

  await query(
    `INSERT INTO restaurants (name, slug, active, custom_domain, business_type)
     VALUES ('Suspended Custom', 'suspended-custom', false, 'menu.suspendedcustom.in', 'restaurant')`
  );
  const [suspendedResto] = await query("SELECT id FROM restaurants WHERE slug = 'suspended-custom'");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const key1 = 'restaurants/1/logos/logo.webp';
  const key2 = 'restaurants/2/logos/logo.webp';
  const keySA = 'superadmin/branding/logo.webp';

  try {
    await testAsync('1. R2 disk cache isolates identically-named files by full object key hash', async () => {
      const p1 = getCacheFilePath(key1);
      const p2 = getCacheFilePath(key2);
      const pSA = getCacheFilePath(keySA);

      assert.ok(p1 && p2 && pSA);
      assert.notStrictEqual(p1, p2);
      assert.notStrictEqual(p1, pSA);
      assert.notStrictEqual(p2, pSA);

      fs.mkdirSync(path.dirname(p1), { recursive: true });
      fs.writeFileSync(p1, Buffer.from('tenant-1-bytes'));
      fs.writeFileSync(p2, Buffer.from('tenant-2-bytes'));

      purgeLocalR2DiskCache(key1);
      assert.strictEqual(fs.existsSync(p1), false, 'Purging key1 should remove p1');
      assert.strictEqual(fs.existsSync(p2), true, 'Purging key1 must NOT remove tenant 2 cache p2');
      assert.strictEqual(fs.readFileSync(p2, 'utf8'), 'tenant-2-bytes');

      purgeLocalR2DiskCache(key2);
    });

    await testAsync('2. DB stored_images LIKE queries escape wildcards and enforce path boundaries', async () => {
      await saveR2ImageToDb(
        '100_off.webp',
        'image/webp',
        'restaurants/1/dishes/100_off.webp',
        '/api/r2-proxy/restaurants/1/dishes/100_off.webp',
        activeResto.id,
        Buffer.from('exact-file-bytes')
      );
      await saveR2ImageToDb(
        'my-100_off.webp',
        'image/webp',
        'restaurants/2/dishes/my-100_off.webp',
        '/api/r2-proxy/restaurants/2/dishes/my-100_off.webp',
        suspendedResto.id,
        Buffer.from('substring-file-bytes')
      );

      // Wildcard '%' must not match arbitrary images
      const wildcardHit = await getImageRecordFromDb('%%%%%');
      assert.strictEqual(wildcardHit, null, 'Percent wildcards must be escaped in SQL LIKE lookups');

      // '_' wildcard in filename must not match '100xoff.webp'
      const underscoreMiss = await getImageRecordFromDb('100xoff.webp');
      assert.strictEqual(underscoreMiss, null, 'Underscore wildcards must be escaped');

      // Boundary check ensures suffix matches full filename component
      const exactHit = await getImageRecordFromDb('100_off.webp');
      assert.ok(exactHit);
      assert.strictEqual(exactHit.image_key, 'restaurants/1/dishes/100_off.webp');

      await deleteImageRecordFromDb('restaurants/1/dishes/100_off.webp', activeResto.id);
      await deleteImageRecordFromDb('restaurants/2/dishes/my-100_off.webp', suspendedResto.id);
    });

    await testAsync('3. purgeCancelledOrdersOlderThan3Mins preserves recent (<3m) orders and deletes expired (>3m) ones', async () => {
      const recentIso = new Date(Date.now() - 30 * 1000).toISOString();
      const oldIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

      await query(
        `INSERT INTO orders (restaurant_id, table_number, total_amount, status, terminal_at, created_at)
         VALUES ($1, 'R1', 100, 'cancelled', $2, $2)`,
        [activeResto.id, recentIso]
      );
      await query(
        `INSERT INTO orders (restaurant_id, table_number, total_amount, status, terminal_at, created_at)
         VALUES ($1, 'O1', 100, 'cancelled', $2, $2)`,
        [activeResto.id, oldIso]
      );
      await query(
        `INSERT INTO orders (restaurant_id, table_number, total_amount, status, terminal_at, created_at)
         VALUES ($1, 'R2', 100, 'rejected', $2, $2)`,
        [activeResto.id, recentIso]
      );
      await query(
        `INSERT INTO orders (restaurant_id, table_number, total_amount, status, terminal_at, created_at)
         VALUES ($1, 'O2', 100, 'rejected', $2, $2)`,
        [activeResto.id, oldIso]
      );
      await query(
        `INSERT INTO orders (restaurant_id, table_number, total_amount, status, terminal_at, created_at)
         VALUES ($1, 'C1', 250, 'completed', $2, $2)`,
        [activeResto.id, oldIso]
      );

      await purgeCancelledOrdersOlderThan3Mins();

      const remaining = await query('SELECT table_number, status FROM orders WHERE restaurant_id = $1 ORDER BY table_number ASC', [activeResto.id]);
      const tables = remaining.map(r => r.table_number);
      assert.deepStrictEqual(tables, ['C1', 'R1', 'R2'], `Expected recent cancelled/rejected + completed kept, got ${JSON.stringify(tables)}`);
    });

    await testAsync('4. CORS blocks unauthorized origins & inactive custom domains with 403 while permitting active custom domain', async () => {
      const badOriginRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil-attacker.example' }
      });
      assert.strictEqual(badOriginRes.status, 403, `Expected 403 for unauthorized Origin, got ${badOriginRes.status}`);

      const suspendedDomainRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://menu.suspendedcustom.in' }
      });
      assert.strictEqual(suspendedDomainRes.status, 403, 'Inactive custom domain must be blocked with 403');

      const activeDomainRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://menu.activecustom.in' }
      });
      assert.strictEqual(activeDomainRes.status, 200);
      assert.strictEqual(activeDomainRes.headers.get('access-control-allow-origin'), 'https://menu.activecustom.in');
    });

    await testAsync('5. /api/r2-proxy isolates tenant keys (no cross-tenant filename bleed) and sandboxes SVGs', async () => {
      // Save real PNG-like image under activeResto ONLY
      const pngBytes = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x00]);
      const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

      await saveR2ImageToDb(
        'shared-logo.png',
        'image/png',
        `restaurants/${activeResto.id}/logos/shared-logo.png`,
        `/api/r2-proxy/restaurants/${activeResto.id}/logos/shared-logo.png`,
        activeResto.id,
        pngBytes
      );
      await saveR2ImageToDb(
        'tenant-icon.svg',
        'image/svg+xml',
        `restaurants/${activeResto.id}/logos/tenant-icon.svg`,
        `/api/r2-proxy/restaurants/${activeResto.id}/logos/tenant-icon.svg`,
        activeResto.id,
        svgBytes
      );

      // Requesting a nonexistent restaurant's key with the same filename MUST NOT return activeResto's PNG!
      const crossTenantRes = await fetch(`${baseUrl}/api/r2-proxy/restaurants/999999/logos/shared-logo.png`);
      const crossTenantBuf = Buffer.from(await crossTenantRes.arrayBuffer());
      assert.notStrictEqual(crossTenantBuf.toString('hex'), pngBytes.toString('hex'), 'Cross-tenant missing key must NOT serve another tenant image by basename');

      // Direct SVG serving MUST include sandbox CSP header
      const svgRes = await fetch(`${baseUrl}/api/r2-proxy/restaurants/${activeResto.id}/logos/tenant-icon.svg`);
      assert.strictEqual(svgRes.status, 200);
      assert.ok((svgRes.headers.get('content-security-policy') || '').includes('sandbox'), 'SVG responses must send sandbox CSP header');

      // Path traversal and forbidden namespaces blocked
      const traversalRes = await fetch(`${baseUrl}/api/r2-proxy/restaurants/..%2F..%2Fsecret.png`);
      assert.strictEqual(traversalRes.status, 400);

      const badNsRes = await fetch(`${baseUrl}/api/r2-proxy/private/secret.png`);
      assert.strictEqual(badNsRes.status, 403);

      await deleteImageRecordFromDb(`restaurants/${activeResto.id}/logos/shared-logo.png`, activeResto.id);
      await deleteImageRecordFromDb(`restaurants/${activeResto.id}/logos/tenant-icon.svg`, activeResto.id);
      purgeLocalR2DiskCache(`restaurants/${activeResto.id}/logos/shared-logo.png`);
      purgeLocalR2DiskCache(`restaurants/${activeResto.id}/logos/tenant-icon.svg`);
    });

    await testAsync('6. Auth checkSubscriptionStatus honors suspended flags & cache invalidation; optimizeImage maps MIME extensions', async () => {
      clearSubStatusCache(suspendedResto.id);
      const susp = await checkSubscriptionStatus(suspendedResto.id);
      assert.strictEqual(susp.status, 'suspended');
      assert.strictEqual(susp.active, false);

      // Activate suspended restaurant & verify cache invalidation updates status cleanly
      await query('UPDATE restaurants SET active = true WHERE id = $1', [suspendedResto.id]);
      clearSubStatusCache(suspendedResto.id);
      const updated = await checkSubscriptionStatus(suspendedResto.id);
      assert.notStrictEqual(updated.status, 'suspended');

      // optimizeImage rejects invalid buffer and returns real extension (not '.jpg' for 'image/png')
      await assert.rejects(() => optimizeImage(null, 'image/png'), /Invalid image buffer/);
      const optPng = await optimizeImage(Buffer.from('not-a-real-image'), 'image/png');
      assert.ok(optPng.extension === '.png' || optPng.extension === '.webp', `Expected .png or .webp fallback, got ${optPng.extension}`);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n======================================================================');
  console.log(`RESULTS: ${passed} PASSED | ${failed} FAILED`);
  console.log('======================================================================');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
