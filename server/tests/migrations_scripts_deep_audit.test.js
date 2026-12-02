/**
 * TouchQR — Database Migrations & Admin CLI Scripts Deep Audit Suite
 *
 * Verifies:
 * 1. cleanup_historical_pending_passwords.js overwrites corrupt/non-bcrypt column hashes instead of keeping them via COALESCE,
 *    hashes plaintext JSON secrets into bcrypt, strips legacy keys, and defers conflicting keys cleanly.
 * 2. Phase 1 migration & preflight URL/flag parsers support --url=... with '=' in query strings, ignore dangling '--' flags,
 *    and configure remote TLS SSL + try-guarded pool.connect().
 * 3. archive_audit_logs.js parses full query-string URLs and rejects trailing non-digits in --archive-id/--cutoff-days.
 * 4. Subprocess CLI tests on Windows verify bootstrap_superadmin & migration scripts reject bad flags/targets reliably.
 */

process.env.NODE_ENV = 'test';
process.env.TEST_DATABASE_URL = 'sqlite::memory:';

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const { initDb, query } = await import('../db.js');
const {
  isBcryptHash,
  auditHistoricalPendingPasswords,
  executeHistoricalPendingPasswordCleanup
} = await import('../scripts/cleanup_historical_pending_passwords.js');
const {
  getCliUrl: getPhase1MigrateUrl,
  getStagingHostAllowlist: getPhase1MigrateAllowlist
} = await import('../scripts/migrate_phase1_counter_and_tracking.js');
const {
  getCliUrl: getPhase1VerifyUrl,
  getStagingHostAllowlist: getPhase1VerifyAllowlist
} = await import('../scripts/verify_phase1_schema.js');
const { parseArchiveCliArgs } = await import('../scripts/archive_audit_logs.js');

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

function runCliExpectFail(scriptRelPath, args) {
  try {
    execFileSync(process.execPath, [path.join(rootDir, scriptRelPath), ...args], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, NODE_ENV: 'test', TEST_DATABASE_URL: 'sqlite::memory:' }
    });
    throw new Error(`Expected non-zero exit for ${scriptRelPath} ${args.join(' ')}`);
  } catch (err) {
    if (err.message.startsWith('Expected non-zero exit')) throw err;
    return {
      status: err.status,
      output: `${err.stdout || ''}\n${err.stderr || ''}`
    };
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('🛠️  DATABASE MIGRATIONS & CLI SCRIPTS DEEP AUDIT TEST SUITE');
  console.log('======================================================================\n');

  await initDb({ isTest: true });

  await testAsync('1. cleanup_historical_pending_passwords replaces corrupt non-bcrypt password_hash column values safely', async () => {
    await query(`
      INSERT INTO pending_registrations (id, payload, password_hash)
      VALUES
        ('reg_plain_null', $1, NULL),
        ('reg_corrupt_col', $2, 'corrupt_plaintext_not_bcrypt'),
        ('reg_conflict', $3, NULL)
    `, [
      JSON.stringify({ slug: 'cafe-one', owner_password: 'SecretPassword123', email: 'a@b.com' }),
      JSON.stringify({ slug: 'cafe-two', password: 'AnotherPassword456', email: 'c@d.com' }),
      JSON.stringify({ slug: 'cafe-three', owner_password: 'PassA', password: 'PassB' })
    ]);

    const auditBefore = await auditHistoricalPendingPasswords();
    assert.strictEqual(auditBefore.plaintextCount, 3);
    assert.strictEqual(auditBefore.conflictingCount, 1);

    const res = await executeHistoricalPendingPasswordCleanup();
    assert.strictEqual(res.sanitizedCount, 2);
    assert.strictEqual(res.skippedConflictingCount, 1);

    const rows = await query('SELECT id, payload, password_hash FROM pending_registrations ORDER BY id ASC');
    const row1 = rows.find(r => r.id === 'reg_plain_null');
    const row2 = rows.find(r => r.id === 'reg_corrupt_col');
    const row3 = rows.find(r => r.id === 'reg_conflict');

    assert.ok(isBcryptHash(row1.password_hash), 'Null password_hash must receive valid bcrypt hash');
    assert.ok(isBcryptHash(row2.password_hash), 'Corrupt non-bcrypt password_hash must be overwritten with valid bcrypt hash');
    assert.notStrictEqual(row2.password_hash, 'corrupt_plaintext_not_bcrypt');

    const p2 = JSON.parse(row2.payload);
    assert.strictEqual(p2.slug, 'cafe-two');
    assert.strictEqual(p2.password, undefined, 'Legacy JSON password must be stripped');

    // Conflicting row remains deferred untouched
    assert.strictEqual(row3.password_hash, null);
  });

  await testAsync('2. Phase 1 migration & verifier flag parsers preserve query = params and ignore dangling flags', async () => {
    const fullUrl = 'postgres://user:pass@staging.example.com:5432/touchqr_staging_app?sslmode=require&connect_timeout=5';
    assert.strictEqual(getPhase1MigrateUrl(['node', 's.js', `--url=${fullUrl}`]), fullUrl);
    assert.strictEqual(getPhase1VerifyUrl(['node', 'v.js', `--url=${fullUrl}`]), fullUrl);

    assert.strictEqual(getPhase1MigrateUrl(['node', 's.js', '--url', '--dry-run']), null);
    assert.strictEqual(getPhase1VerifyUrl(['node', 'v.js', '--url', '--dry-run']), null);

    const hostsM = getPhase1MigrateAllowlist({}, ['node', 's.js', '--staging-host=Stage-One.Example']);
    const hostsV = getPhase1VerifyAllowlist({}, ['node', 'v.js', '--staging-host=Stage-One.Example']);
    assert.ok(hostsM.has('stage-one.example'));
    assert.ok(hostsV.has('stage-one.example'));

    assert.strictEqual(getPhase1MigrateAllowlist({}, ['node', 's.js', '--staging-host', '--dry-run']).size, 0);
  });

  await testAsync('3. archive_audit_logs.js CLI parser preserves full query URLs and validates strict numeric flags', async () => {
    const fullUrl = 'postgresql://u:p@127.0.0.1:5432/testdb?sslmode=disable';
    const parsed = parseArchiveCliArgs([`--url=${fullUrl}`, '--cutoff-days=120', '--verify-only', '--archive-id=42']);
    assert.strictEqual(parsed.dbUrl, fullUrl);
    assert.strictEqual(parsed.cutoffDays, 120);
    assert.strictEqual(parsed.archiveId, 42);
    assert.strictEqual(parsed.verifyOnly, true);

    assert.throws(() => parseArchiveCliArgs(['--cutoff-days=90abc']), /integer number of days/);
    assert.throws(() => parseArchiveCliArgs(['--archive-id=12xyz']), /integer archive ID/);
  });

  await testAsync('4. Subprocess CLI entrypoints reject invalid credentials/usernames/URLs on Windows', async () => {
    const pwLeak = runCliExpectFail('server/scripts/bootstrap_superadmin.js', ['--password=secret123']);
    assert.strictEqual(pwLeak.status, 1);
    assert.ok(pwLeak.output.includes('SECURITY ERROR'));

    const emptyUser = runCliExpectFail('server/scripts/bootstrap_superadmin.js', ['--username=']);
    assert.strictEqual(emptyUser.status, 1);
    assert.ok(emptyUser.output.includes('--username='));

    const badNotesTarget = runCliExpectFail('server/scripts/migrate_orders_notes.js', ['--url=postgres://u:p@remote.neon.tech/prod?sslmode=require']);
    assert.strictEqual(badNotesTarget.status, 1);
    assert.ok(badNotesTarget.output.includes('MIGRATION_SAFETY_VIOLATION'));
  });

  await testAsync('5. Migration pool lifecycle & TLS SSL safety invariants hold across runners', async () => {
    const p1MigSrc = fs.readFileSync(path.join(rootDir, 'server/scripts/migrate_phase1_counter_and_tracking.js'), 'utf8');
    const p1VerSrc = fs.readFileSync(path.join(rootDir, 'server/scripts/verify_phase1_schema.js'), 'utf8');
    const archivalMigSrc = fs.readFileSync(path.join(rootDir, 'server/scripts/migrate_audit_log_archival.js'), 'utf8');
    const archiveCliSrc = fs.readFileSync(path.join(rootDir, 'server/scripts/archive_audit_logs.js'), 'utf8');

    assert.ok(p1MigSrc.includes('isLocalOrNoSsl'), 'migrate_phase1_counter_and_tracking.js must configure TLS SSL for remote hosts');
    assert.ok(p1VerSrc.includes('isLocalOrNoSsl'), 'verify_phase1_schema.js must configure TLS SSL for remote hosts');
    assert.ok(p1MigSrc.includes('if (client) client.release();'), 'Phase 1 migration must guard client release inside finally');
    assert.ok(archivalMigSrc.includes('if (client) client.release();'), 'Archival migration must guard client release inside finally');
    assert.ok(archiveCliSrc.includes('if (client) client.release();'), 'Archive CLI must guard client release inside finally');

    // Verify no migration runner truncates --url= using .split('=')[1]
    for (const file of ['migrate_audit_logs_indexes.js', 'migrate_orders_notes.js', 'archive_audit_logs.js']) {
      const src = fs.readFileSync(path.join(rootDir, 'server/scripts', file), 'utf8');
      assert.ok(!src.includes("urlArg.split('=')[1]") && !src.includes("arg.split('=')[1]"), `${file} must not truncate URL on '='`);
    }
  });

  console.log('\n======================================================================');
  console.log(`RESULTS: ${passed} PASSED | ${failed} FAILED`);
  console.log('======================================================================');
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
