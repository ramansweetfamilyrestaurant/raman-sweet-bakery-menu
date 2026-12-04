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
process.env.TEST_DATABASE_URL ||= 'sqlite::memory:';
process.env.ALLOWED_ORIGINS = 'https://touchqr.in';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';

const { default: app } = await import('../index.js');
const {
  initDb,
  query,
  closeDbPool,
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
  clearSubStatusCache,
  authenticateToken,
  requireActiveSubscription
} = await import('../middleware/auth.js');
const { JWT_SECRET } = await import('../config/jwt.js');
const { createScopedKeyGenerator } = await import('../middleware/rateLimiters.js');
const { getR2ArchiveConfig } = await import('../config/r2Archive.js');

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

    await testAsync('7. Production JWT secret guard rejects defaults & short secrets, accepts strong >=16-char secret', async () => {
      const checkProdJwt = (secretValue, extraEnv = {}) =>
        spawnSync(
          process.execPath,
          ['--input-type=module', '-e', "import('./server/config/jwt.js').then(() => process.exit(0)).catch((e) => { console.error(e.message); process.exit(1); });"],
          {
            cwd: rootDir,
            encoding: 'utf8',
            env: {
              ...process.env,
              NODE_ENV: 'production',
              JWT_SECRET: secretValue,
              ...extraEnv
            }
          }
        );

      const weakRes = checkProdJwt('touchqr-saas-secret-2025');
      assert.notStrictEqual(weakRes.status, 0, 'Known unsafe default JWT_SECRET must fail in production');

      const shortRes = checkProdJwt('short-secret');
      assert.notStrictEqual(shortRes.status, 0, 'Short <16-char JWT_SECRET must fail in production');

      const strongRes = checkProdJwt('a-very-strong-production-jwt-secret-value-123456');
      assert.strictEqual(strongRes.status, 0, `Expected strong prod JWT_SECRET to succeed: ${strongRes.stderr}`);
    });

    await testAsync('8. Auth middleware enforces Bearer scheme, HS256, non-superadmin restaurant_id fail-closed & blocked subscription statuses', async () => {
      const makeMockRes = () => {
        const state = { statusCode: 200, body: null };
        return {
          state,
          status(code) { state.statusCode = code; return this; },
          json(payload) { state.body = payload; return this; }
        };
      };

      // Reject non-Bearer scheme
      const nonBearerRes = makeMockRes();
      let nextCalled = false;
      authenticateToken(
        { headers: { authorization: `Token ${jwt.sign({ id: 1, restaurant_id: activeResto.id, role: 'admin' }, JWT_SECRET)}` } },
        nonBearerRes,
        () => { nextCalled = true; }
      );
      assert.strictEqual(nextCalled, false);
      assert.strictEqual(nonBearerRes.state.statusCode, 401);

      // Tenant token without restaurant_id must NOT fail open on requireActiveSubscription
      const orphanToken = jwt.sign({ id: 99, role: 'admin' }, JWT_SECRET, { algorithm: 'HS256' });
      const reqWithoutResto = { headers: { authorization: `Bearer ${orphanToken}` } };
      const authRes = makeMockRes();
      await new Promise((resolve) => {
        authenticateToken(reqWithoutResto, authRes, resolve);
      });
      assert.strictEqual(reqWithoutResto.subscriptionActive, false);
      assert.strictEqual(reqWithoutResto.subscriptionStatus, 'unknown');

      const gateRes = makeMockRes();
      let gateAllowed = false;
      requireActiveSubscription(reqWithoutResto, gateRes, () => { gateAllowed = true; });
      assert.strictEqual(gateAllowed, false);
      assert.strictEqual(gateRes.state.statusCode, 403);
      assert.strictEqual(gateRes.state.body?.error, 'SUBSCRIPTION_EXPIRED');

      // Explicit blocked statuses
      for (const blockedStatus of ['bank_approval_pending', 'paused', 'cancelled', 'payment_failed', 'unknown', 'invalid']) {
        const r = makeMockRes();
        let allowed = false;
        requireActiveSubscription(
          { user: { role: 'admin' }, subscriptionActive: true, subscriptionStatus: blockedStatus },
          r,
          () => { allowed = true; }
        );
        assert.strictEqual(allowed, false, `Status '${blockedStatus}' must be blocked`);
        assert.strictEqual(r.state.statusCode, 403);
      }
    });

    await testAsync('9. Rate limiter scopes IPv6 subnet safely & R2 archive rejects public bucket collisions / placeholders', async () => {
      const keyGen = createScopedKeyGenerator('test');
      const k1 = keyGen({ query: { slug: 'demo-cafe-menu' }, ip: '2001:db8:85a3::1' });
      const k2 = keyGen({ query: { slug: 'demo-cafe' }, ip: '2001:db8:85a3::2' });
      assert.ok(k1.startsWith('test:demo-cafe:'), `Unexpected key prefix: ${k1}`);
      assert.strictEqual(k1, k2, 'Two IPv6 addresses in the same /64 subnet should map to the same rate-limit key');

      const origMedia = process.env.R2_BUCKET_NAME;
      const origArchive = process.env.R2_AUDIT_ARCHIVE_BUCKET;
      const origAccount = process.env.R2_ACCOUNT_ID;
      try {
        process.env.R2_BUCKET_NAME = 'khana-master-media';
        process.env.R2_AUDIT_ARCHIVE_BUCKET = 'khana-master-media';
        process.env.R2_ACCOUNT_ID = 'your_r2_account_id';
        const cfg = getR2ArchiveConfig();
        assert.notStrictEqual(cfg.bucketName, 'khana-master-media', 'Archive bucket must isolate from public media bucket');
        assert.strictEqual(cfg.isConfigured, false, 'Placeholder R2 credentials must mark archive unconfigured');
      } finally {
        if (origMedia === undefined) delete process.env.R2_BUCKET_NAME;
        else process.env.R2_BUCKET_NAME = origMedia;
        if (origArchive === undefined) delete process.env.R2_AUDIT_ARCHIVE_BUCKET;
        else process.env.R2_AUDIT_ARCHIVE_BUCKET = origArchive;
        if (origAccount === undefined) delete process.env.R2_ACCOUNT_ID;
        else process.env.R2_ACCOUNT_ID = origAccount;
      }
    });

    await testAsync('10. Frontend entry, client.js, App.jsx router & ErrorBoundary hardening invariants', async () => {
      const mainJsx = fs.readFileSync(path.join(rootDir, 'src/main.jsx'), 'utf8');
      assert.ok(mainJsx.includes('unhandledrejection'), 'main.jsx must handle async chunk unhandledrejection');
      assert.ok(mainJsx.includes('performCacheBustedReload'), 'main.jsx must use performCacheBustedReload');
      assert.strictEqual(mainJsx.includes('clearChunkReloadGuards()'), false, 'main.jsx must not clear chunk guards independently of mounted App');

      const clientJs = fs.readFileSync(path.join(rootDir, 'src/api/client.js'), 'utf8');
      assert.ok(clientJs.includes('JWT_PATTERN'), 'client.js must detect JWT via regex rather than length > 30');
      assert.strictEqual(clientJs.includes("localStorage.getItem('token')"), false, 'client.js must not fall back to generic cross-role token key');
      assert.ok(clientJs.includes('!err.isUnauthorized'), 'client.js must not classify 401/expired-token errors as subscription expiration');

      const appJsx = fs.readFileSync(path.join(rootDir, 'src/App.jsx'), 'utf8');
      assert.ok(appJsx.includes('openAdminPortal'), 'App.jsx must share openAdminPortal helper across Entry points');
      assert.ok(appJsx.includes('clearChunkReloadGuards()'), 'App.jsx mount effect must clear chunk reload guards after healthy mount');
      assert.ok(appJsx.includes('menuLoadSeqRef'), 'App.jsx loadMenuData must guard against stale out-of-order responses');
      assert.ok(appJsx.includes('segments.includes(\'admin\')'), 'App.jsx must use segment-safe admin route detection');
    });

    await testAsync('11. SuperAdmin platform logo upload, SVG validation, cache-busting & reset work end-to-end', async () => {
      const [superAdmin] = await query("SELECT id, username FROM admins WHERE role = 'superadmin' LIMIT 1");
      assert.ok(superAdmin, 'Master superadmin must exist');
      const superToken = jwt.sign(
        { id: superAdmin.id, username: superAdmin.username, role: 'superadmin', restaurant_id: null },
        JWT_SECRET,
        { expiresIn: '1h' }
      );

      const png1 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c6360000200000500010d0a2db40000000049454e44ae426082', 'hex');
      const png2 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cf00000301010018dd8d0000000049454e44ae426082', 'hex');

      const fd1 = new FormData();
      fd1.append('entityType', 'superadmin');
      fd1.append('image', new Blob([png1], { type: 'image/png' }), 'logo1.png');
      const up1 = await fetch(`${baseUrl}/api/admin/upload?entityType=superadmin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` },
        body: fd1
      });
      assert.strictEqual(up1.status, 200);
      const up1Data = await up1.json();
      assert.ok(up1Data.r2ProxyUrl && /\?v=\d+/.test(up1Data.r2ProxyUrl), `Expected cache-busted SuperAdmin URL, got ${up1Data.r2ProxyUrl}`);

      const save1 = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ platform_logo_url: up1Data.r2ProxyUrl })
      });
      assert.strictEqual(save1.status, 200);

      const pub1 = await fetch(`${baseUrl}/api/settings`);
      assert.strictEqual(pub1.status, 200);
      assert.ok((pub1.headers.get('cache-control') || '').includes('no-store'));
      const pub1Json = await pub1.json();
      assert.strictEqual(pub1Json.platform_logo_url, up1Data.r2ProxyUrl);

      const proxy1 = await fetch(`${baseUrl}${pub1Json.platform_logo_url}`);
      assert.strictEqual(proxy1.status, 200);
      assert.deepStrictEqual(Buffer.from(await proxy1.arrayBuffer()), png1);

      const fd2 = new FormData();
      fd2.append('entityType', 'superadmin');
      fd2.append('image', new Blob([png2], { type: 'image/png' }), 'logo2.png');
      const up2 = await fetch(`${baseUrl}/api/admin/upload?entityType=superadmin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` },
        body: fd2
      });
      assert.strictEqual(up2.status, 200);
      const up2Data = await up2.json();
      assert.notStrictEqual(up2Data.r2ProxyUrl, up1Data.r2ProxyUrl);

      const save2 = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ platform_logo_url: up2Data.r2ProxyUrl })
      });
      assert.strictEqual(save2.status, 200);
      const proxy2 = await fetch(`${baseUrl}${up2Data.r2ProxyUrl}`);
      assert.strictEqual(proxy2.status, 200);
      assert.deepStrictEqual(Buffer.from(await proxy2.arrayBuffer()), png2);

      const safeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0A7A22"/></svg>', 'utf8');
      const fdSvg = new FormData();
      fdSvg.append('entityType', 'superadmin');
      fdSvg.append('image', new Blob([safeSvg], { type: 'image/svg+xml' }), 'brand.svg');
      const upSvg = await fetch(`${baseUrl}/api/admin/upload?entityType=superadmin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` },
        body: fdSvg
      });
      assert.strictEqual(upSvg.status, 200);
      const upSvgData = await upSvg.json();
      const proxySvg = await fetch(`${baseUrl}${upSvgData.r2ProxyUrl}`);
      assert.strictEqual(proxySvg.status, 200);
      assert.ok((proxySvg.headers.get('content-type') || '').includes('svg'));
      assert.ok((proxySvg.headers.get('content-security-policy') || '').includes('sandbox'));

      const badSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
      const fdBad = new FormData();
      fdBad.append('entityType', 'superadmin');
      fdBad.append('image', new Blob([badSvg], { type: 'image/svg+xml' }), 'bad.svg');
      const upBad = await fetch(`${baseUrl}/api/admin/upload?entityType=superadmin`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` },
        body: fdBad
      });
      assert.strictEqual(upBad.status, 400);

      const resetRes = await fetch(`${baseUrl}/api/superadmin/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ platform_logo_url: '' })
      });
      assert.strictEqual(resetRes.status, 200);
      const pubReset = await fetch(`${baseUrl}/api/settings`);
      const pubResetJson = await pubReset.json();
      assert.strictEqual(pubResetJson.platform_logo_url, '');
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeDbPool();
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
