/**
 * TouchQR — Audit Logs, Data Retention & Archival Deep Audit Suite
 *
 * Verifies:
 * 1. POST /api/superadmin/optimize-db & runAutoDataSummarization strictly validate daysOld (1..3650) and accurately summarize expired settled orders without touching recent orders.
 * 2. auditLogService escapes SQL LIKE wildcards (%, _, \) in search queries while matching exact literals across DB records.
 * 3. /api/superadmin/audit-logs/archives GET catalog works cleanly on SQLite (no Postgres-only cast crash) & blocks path traversal.
 * 4. auditLogArchivalService enforces role/action allowlist invariants & archive integrity checksum/ID verification.
 * 5. Frontend AuditArchivesView & AuditLogsView invariants (no blocking alert(), modalError banner, role="dialog", aria-modal="true", Escape, clipboard error handling).
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import zlib from 'zlib';
import { promisify } from 'util';
import { fileURLToPath } from 'url';

const gzipAsync = promisify(zlib.gzip);

const { JWT_SECRET } = await import('../config/jwt.js');
const { initDb, query, runAutoDataSummarization, logAudit } = await import('../db.js');
const { default: superAdminRoutes } = await import('../routes/superadmin.js');
const { fetchPlatformAuditLogs } = await import('../services/auditLogService.js');
const {
  ARCHIVE_ELIGIBLE_OPERATIONAL_ACTIONS,
  isRecordArchiveEligible,
  serializeCanonicalJsonl,
  verifyArchiveIntegrity
} = await import('../services/auditLogArchivalService.js');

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
  console.log('🗄️  AUDIT LOGS, DATA RETENTION & ARCHIVAL DEEP AUDIT TEST SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  await query(
    `INSERT INTO restaurants (name, slug, active, business_type)
     VALUES ('Retention Bistro', 'retention-bistro', true, 'restaurant')`
  );
  const [resto] = await query("SELECT id FROM restaurants WHERE slug = 'retention-bistro'");

  const [superAdmin] = await query("SELECT id, username, role FROM admins WHERE role = 'superadmin' LIMIT 1");
  assert.ok(superAdmin, 'Master superadmin must be seeded');
  const superToken = jwt.sign(
    { id: superAdmin.id, username: superAdmin.username, role: 'superadmin', restaurant_id: null },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  // Create audit_log_archives table on SQLite for route verification
  await query(`
    CREATE TABLE IF NOT EXISTS audit_log_archives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      archive_uid TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      archive_key TEXT NOT NULL UNIQUE,
      bucket_name TEXT NOT NULL,
      track TEXT NOT NULL DEFAULT 'operational',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      min_id INTEGER NOT NULL,
      max_id INTEGER NOT NULL,
      total_records INTEGER NOT NULL,
      pruned_records INTEGER NOT NULL DEFAULT 0,
      file_size_bytes INTEGER NOT NULL,
      file_sha256 TEXT NOT NULL,
      content_sha256 TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'STAGED',
      last_committed_batch INTEGER NOT NULL DEFAULT 0,
      total_batches INTEGER NOT NULL DEFAULT 1,
      verified_at TEXT,
      completed_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const app = express();
  app.use(express.json());
  app.use('/api/superadmin', superAdminRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    await testAsync('1. POST /api/superadmin/optimize-db & runAutoDataSummarization strictly validate daysOld (1..3650)', async () => {
      const invalidValues = [0, -10, 3651, 'abc', 1.5];
      for (const bad of invalidValues) {
        const res = await fetch(`${baseUrl}/api/superadmin/optimize-db`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
          body: JSON.stringify({ daysOld: bad })
        });
        assert.strictEqual(res.status, 400, `Expected 400 for daysOld=${bad}, got ${res.status}`);
        const data = await res.json();
        assert.strictEqual(data.error, 'invalid_days_old');

        await assert.rejects(() => runAutoDataSummarization(bad, resto.id), /Invalid daysOld parameter/);
      }

      // Seed 1 old completed order (60 days ago) and 1 recent completed order (2 days ago)
      const oldDate = new Date(Date.now() - 60 * 86400 * 1000).toISOString();
      const recentDate = new Date(Date.now() - 2 * 86400 * 1000).toISOString();
      const itemsJson = JSON.stringify([{ dish_id: 101, name: 'Samosa', price: 50, quantity: 2 }]);

      await query(
        `INSERT INTO orders (restaurant_id, table_number, items, total_amount, status, is_settled, payment_method, created_at)
         VALUES ($1, 'T1', $2, 100, 'completed', 1, 'upi', $3)`,
        [resto.id, itemsJson, oldDate]
      );
      await query(
        `INSERT INTO orders (restaurant_id, table_number, items, total_amount, status, is_settled, payment_method, created_at)
         VALUES ($1, 'T2', $2, 200, 'completed', 1, 'cash', $3)`,
        [resto.id, itemsJson, recentDate]
      );

      const optRes = await fetch(`${baseUrl}/api/superadmin/optimize-db`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ daysOld: 30 })
      });
      assert.strictEqual(optRes.status, 200);
      const optData = await optRes.json();
      assert.strictEqual(optData.purged_orders, 1);

      const remOrders = await query('SELECT table_number FROM orders WHERE restaurant_id = $1', [resto.id]);
      assert.deepStrictEqual(remOrders.map(r => r.table_number), ['T2']);

      const summaries = await query('SELECT total_sales, total_orders FROM daily_sales_summaries WHERE restaurant_id = $1', [resto.id]);
      assert.strictEqual(summaries.length, 1);
      assert.strictEqual(Number(summaries[0].total_sales), 100);
      assert.strictEqual(Number(summaries[0].total_orders), 1);
    });

    await testAsync('2. auditLogService escapes SQL LIKE wildcards (%, _) while matching exact literals', async () => {
      await logAudit(resto.id, 'restaurant_admin', 'PROMO_LITERAL_PERCENT', 'Discount 100% applied cleanly');
      await logAudit(resto.id, 'restaurant_admin', 'PROMO_NO_PERCENT', 'Discount 50 rupees applied cleanly');
      await logAudit(resto.id, 'restaurant_admin', 'ITEM_UNDERSCORE_TAG', 'Updated dish_1 pricing');
      await logAudit(resto.id, 'restaurant_admin', 'ITEM_ALPHA_TAG', 'Updated dishX1 pricing');

      const pctResult = await fetchPlatformAuditLogs(query, { page: 1, limit: 50, search: '100%' });
      assert.strictEqual(pctResult.logs.length, 1, 'Searching 100% must match literal percent only');
      assert.strictEqual(pctResult.logs[0].action, 'PROMO_LITERAL_PERCENT');

      const underscoreResult = await fetchPlatformAuditLogs(query, { page: 1, limit: 50, search: 'dish_1' });
      assert.strictEqual(underscoreResult.logs.length, 1, 'Searching dish_1 must not treat _ as wildcard against dishX1');
      assert.strictEqual(underscoreResult.logs[0].action, 'ITEM_UNDERSCORE_TAG');
    });

    await testAsync('3. /api/superadmin/audit-logs/archives catalog works cleanly & blocks path traversal', async () => {
      await query(
        `INSERT INTO audit_log_archives (archive_uid, idempotency_key, archive_key, bucket_name, track, start_date, end_date, min_id, max_id, total_records, file_size_bytes, file_sha256, content_sha256, status)
         VALUES ('uid-1', 'idem-1', 'vault/audit-archives/2026-01.jsonl.gz', 'test-bucket', 'operational', '2026-01-01T00:00:00Z', '2026-01-31T23:59:59Z', 1, 10, 10, 512, 'abc123', 'def456', 'COMPLETED')`
      );

      const listRes = await fetch(`${baseUrl}/api/superadmin/audit-logs/archives?page=abc&track=OPERATIONAL`, {
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(listRes.status, 200);
      const listData = await listRes.json();
      assert.strictEqual(listData.archives.length, 1);
      assert.strictEqual(listData.pagination.total, 1);

      const travRes = await fetch(`${baseUrl}/api/superadmin/audit-logs/archives?track=../../secret`, {
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.strictEqual(travRes.status, 400);
      assert.strictEqual((await travRes.json()).error, 'PATH_TRAVERSAL_DETECTED');
    });

    await testAsync('4. auditLogArchivalService protects critical logs & verifies canonical gzip integrity', async () => {
      assert.strictEqual(isRecordArchiveEligible({ actor_role: 'superadmin', action: 'TENANT_DISH_CREATED' }), false);
      assert.strictEqual(isRecordArchiveEligible({ actor_role: 'payment_gateway', action: 'TENANT_DISH_CREATED' }), false);
      assert.strictEqual(isRecordArchiveEligible({ actor_role: 'restaurant_admin', action: 'GRANT_ADMIN_ACCESS' }), false);
      assert.strictEqual(isRecordArchiveEligible({ actor_role: 'restaurant_admin', action: 'TENANT_DISH_CREATED' }), true);
      assert.strictEqual(ARCHIVE_ELIGIBLE_OPERATIONAL_ACTIONS.includes('AUTO_SUMMARIZATION'), true);

      const sampleRecords = [
        { id: 1, restaurant_id: resto.id, actor_role: 'restaurant_admin', action: 'TENANT_DISH_CREATED', details: 'Added Paneer', created_at: '2026-01-01T10:00:00.000Z' },
        { id: 2, restaurant_id: resto.id, actor_role: 'SYSTEM', action: 'AUTO_SUMMARIZATION', details: 'Compacted', created_at: '2026-01-02T10:00:00.000Z' }
      ];
      const canonical = serializeCanonicalJsonl(sampleRecords);
      const gzBuffer = await gzipAsync(Buffer.from(canonical, 'utf8'));
      const ok = await verifyArchiveIntegrity(gzBuffer, sampleRecords);
      assert.strictEqual(ok.verified, true);
      assert.strictEqual(ok.rowCount, 2);

      // Mutated expected record must fail Gate 4 checksum verification
      await assert.rejects(
        () => verifyArchiveIntegrity(gzBuffer, [
          { ...sampleRecords[0], details: 'Tampered' },
          sampleRecords[1]
        ]),
        /Gate 4 Violation/
      );
    });

    await testAsync('5. Frontend AuditArchivesView & AuditLogsView UI invariants hold', async () => {
      const archivesSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/views/AuditArchivesView.jsx'), 'utf8');
      assert.ok(!archivesSrc.includes('alert('), 'AuditArchivesView must use inline modalError instead of blocking alert()');
      assert.ok(archivesSrc.includes('modalError'), 'AuditArchivesView must expose inline modalError state');
      assert.ok(archivesSrc.includes('.catch(() => {})'), 'AuditArchivesView clipboard writeText must handle rejection');
      assert.ok(archivesSrc.includes("if (!token)"), 'AuditArchivesView must guard missing auth token cleanly');

      const logsSrc = fs.readFileSync(path.join(rootDir, 'src/components/SuperAdmin/views/AuditLogsView.jsx'), 'utf8');
      assert.ok(logsSrc.includes("e.key === 'Escape'"), 'AuditLogsView inspector modal must close on Escape');
      assert.ok(logsSrc.includes('role="dialog"'), 'AuditLogsView inspector modal must have role="dialog"');
      assert.ok(logsSrc.includes('aria-modal="true"'), 'AuditLogsView inspector modal must have aria-modal="true"');
      assert.ok(logsSrc.includes('.catch(() => {})'), 'AuditLogsView clipboard copy must handle rejection');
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
