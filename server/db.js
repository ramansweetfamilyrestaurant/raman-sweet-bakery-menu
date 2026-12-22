import pg from 'pg';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { AsyncLocalStorage } from 'node:async_hooks';

dotenv.config();

import { getVerifiedTestDatabaseUrl, verifyTestDatabaseIdentity } from './tests/testDbGuard.js';
import {
  extractRawDishId,
  parseJsonItems,
  parseSafeDate as parseAnalyticsSafeDate,
  getFormattedLocalDate as formatAnalyticsLocalDate,
  extractPaymentSummaryEntry
} from './utils/analyticsHelper.js';

// Force PostgreSQL TIMESTAMP WITHOUT TIME ZONE (OID 1114) to parse as UTC so offer
// schedules and timestamps stay consistent across local TZ (e.g. IST) and UTC servers.
if (pg?.types?.setTypeParser) {
  pg.types.setTypeParser(1114, (str) => {
    if (!str) return null;
    if (/[Zz]$/.test(str) || /[+-]\d{2}(:?\d{2})?$/.test(str)) {
      return new Date(str);
    }
    return new Date(`${str.replace(' ', 'T')}Z`);
  });
}

let dbType = 'sqlite';
let pgPool = null;
let sqliteDb = null;
let isDbInitialized = false;
let paymentIndexVerified = false;
let paymentIndexMigrationError = null;

const dbFilePath = path.resolve('menu.db');

function isDemoSeedPermitted() {
  const rawNodeEnv = process.env.NODE_ENV;
  const nodeEnv = (rawNodeEnv && rawNodeEnv !== 'undefined' ? rawNodeEnv : 'development').toLowerCase().trim();
  const vercelEnv = (process.env.VERCEL_ENV || '').toLowerCase().trim();

  // Production environments strictly forbid demo tenant creation
  if (nodeEnv === 'production' || nodeEnv === 'prod' || vercelEnv === 'production') {
    return false;
  }

  // Explicit demo seeding is restricted to permitted development and test environments
  const permittedEnvs = ['development', 'dev', 'test', 'local'];
  return permittedEnvs.includes(nodeEnv);
}

async function initDb(options = {}) {
  if (isDbInitialized) {
    const requestedDemoSeed = Boolean(
      options.seedDemoTenant === true ||
      process.env.ENABLE_DEMO_TENANT_SEED === 'true'
    );
    if (requestedDemoSeed && isDemoSeedPermitted()) {
      await seedData(options).catch(() => { });
    }
    return;
  }

  const isTestRun =
    process.env.NODE_ENV === 'test' ||
    options.isTest === true ||
    Boolean(process.env.TEST_DATABASE_URL) ||
    (typeof process.env.npm_lifecycle_event === 'string' && process.env.npm_lifecycle_event.includes('test')) ||
    (Array.isArray(process.argv) && process.argv.some(arg => typeof arg === 'string' && (arg.includes('test') || arg.includes('.test.'))));

  if (isTestRun) {
    // HARDENED TEST ISOLATION:
    // Integration tests MUST use TEST_DATABASE_URL. Never silently read DATABASE_URL!
    const testDbUrl = getVerifiedTestDatabaseUrl();

    if (testDbUrl.startsWith('postgres://') || testDbUrl.startsWith('postgresql://')) {
      try {
        if (!pgPool) {
          const isLocalOrNoSsl =
            testDbUrl.includes('sslmode=disable') ||
            testDbUrl.includes('localhost') ||
            testDbUrl.includes('127.0.0.1');
          const sslConfig = isLocalOrNoSsl ? false : { rejectUnauthorized: false };
          pgPool = new pg.Pool({
            connectionString: testDbUrl,
            ssl: sslConfig,
            connectionTimeoutMillis: 10000,
            max: 5,
            idleTimeoutMillis: 15000,
          });
          pgPool.on('error', (poolErr) => {
            console.error('⚠️ [PG TEST POOL ERROR]', poolErr?.message || poolErr);
          });
        }
        dbType = 'postgres';
        console.log('⚡ Connected to Isolated PostgreSQL Test Database');
      } catch (err) {
        console.error('❌ Failed to connect to test PostgreSQL database:', err.message);
        throw err;
      }
    } else {
      // Isolated test SQLite database
      const rawPath = testDbUrl.replace(/^sqlite:/i, '').replace(/^file:/i, '').trim() || 'menu_test.db';
      const testDbPath = rawPath === ':memory:' ? ':memory:' : path.resolve(rawPath);
      try {
        const sqliteModule = await import('better-sqlite3');
        const Database = sqliteModule.default || sqliteModule;
        sqliteDb = new Database(testDbPath);
        sqliteDb.pragma('foreign_keys = ON');
        dbType = 'sqlite';
        console.log('⚡ Connected to Isolated SQLite Test Database at:', testDbPath);
      } catch (err) {
        console.error('❌ Failed to open test SQLite database:', err.message);
        throw err;
      }
    }

    // Explicit test database identity check BEFORE any schema creation, migration, or seeding
    await verifyTestDatabaseIdentity(dbType === 'postgres' ? pgPool : sqliteDb, { isPostgres: dbType === 'postgres' });

    if (!process.env.VERCEL) {
      await createTables(options);
      if (!paymentIndexVerified) {
        isDbInitialized = false;
        throw new Error(`Database initialization failed: payment uniqueness protection is absent (${paymentIndexMigrationError || 'unverified'})`);
      }
      isDbInitialized = true;
      if (!options.skipSeed) {
        await seedData(options).catch(() => { });
      }
    } else {
      // Vercel cold-start verification mode in test environment
      if (dbType === 'postgres' && pgPool) {
        try {
          await assertPhase1SchemaPresence(pgPool);
        } catch (schemaErr) {
          isDbInitialized = false;
          throw schemaErr;
        }
      } else {
        isDbInitialized = false;
        const err = new Error('Database initialization failed: Vercel serverless runtime requires an active PostgreSQL connection pool.');
        err.code = 'VERCEL_POSTGRES_POOL_REQUIRED';
        throw err;
      }
      isDbInitialized = true;
    }

    return;
  }

  // PRODUCTION & NORMAL RUNTIME:
  if (!isTestRun && process.env.DATABASE_URL) {
    const createStandardPool = (connStr) => {
      const pool = new pg.Pool({
        connectionString: connStr,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 10000,
        max: 10,
        idleTimeoutMillis: 30000,
      });
      pool.on('error', (poolErr) => {
        console.error('⚠️ [PG POOL ERROR]', poolErr?.message || poolErr);
      });
      return pool;
    };

    const resolveHostViaPublicDns = (hostname) => new Promise((resolve, reject) => {
      const resolver = new dns.Resolver();
      resolver.setServers(['8.8.8.8', '1.1.1.1']);
      const timer = setTimeout(() => reject(new Error('Public DNS lookup timed out')), 4000);
      resolver.resolve4(hostname, (dnsErr, addresses) => {
        clearTimeout(timer);
        if (dnsErr || !Array.isArray(addresses) || addresses.length === 0) {
          return reject(dnsErr || new Error(`No A records for ${hostname}`));
        }
        return resolve(addresses[0]);
      });
    });

    try {
      if (!pgPool) {
        pgPool = createStandardPool(process.env.DATABASE_URL);
      }
      const probeClient = await pgPool.connect();
      probeClient.release();
      dbType = 'postgres';
      console.log('⚡ Connected to PostgreSQL Database pool');
    } catch (err) {
      const isDnsFailure = err?.code === 'ENOTFOUND' || err?.code === 'EAI_AGAIN' || /ENOTFOUND|EAI_AGAIN/i.test(String(err?.message || ''));
      let recoveredViaPublicDns = false;
      if (isDnsFailure) {
        try {
          const parsedUrl = new URL(process.env.DATABASE_URL);
          const origHostname = parsedUrl.hostname;
          if (origHostname) {
            if (pgPool) {
              await pgPool.end().catch(() => { });
              pgPool = null;
            }
            const resolvedIp = await resolveHostViaPublicDns(origHostname);
            pgPool = new pg.Pool({
              host: resolvedIp,
              port: Number(parsedUrl.port || 5432),
              user: decodeURIComponent(parsedUrl.username || ''),
              password: decodeURIComponent(parsedUrl.password || ''),
              database: (parsedUrl.pathname || '').replace(/^\//, ''),
              ssl: { rejectUnauthorized: false, servername: origHostname },
              connectionTimeoutMillis: 10000,
              max: 10,
              idleTimeoutMillis: 30000,
            });
            pgPool.on('error', (poolErr) => {
              console.error('⚠️ [PG POOL ERROR]', poolErr?.message || poolErr);
            });
            const retryClient = await pgPool.connect();
            retryClient.release();
            dbType = 'postgres';
            recoveredViaPublicDns = true;
            console.log(`⚡ Connected to PostgreSQL Database pool (via public DNS ${resolvedIp})`);
          }
        } catch (dnsRetryErr) {
          console.warn('⚠️ Public DNS PostgreSQL fallback notice:', dnsRetryErr?.message || dnsRetryErr);
        }
      }
      if (!recoveredViaPublicDns) {
        console.warn('⚠️ PostgreSQL connection failed. Falling back to SQLite database:', err.message);
        if (pgPool) {
          await pgPool.end().catch(() => { });
          pgPool = null;
        }
        dbType = 'sqlite';
      }
    }
  }

  if (dbType === 'sqlite' && !process.env.VERCEL) {
    try {
      const sqliteModule = await import('better-sqlite3');
      const Database = sqliteModule.default || sqliteModule;
      sqliteDb = new Database(dbFilePath);
      sqliteDb.pragma('foreign_keys = ON');
      console.log('⚡ Connected to SQLite Database at:', dbFilePath);
    } catch (sqliteErr) {
      console.warn('SQLite dynamic import notice:', sqliteErr.message);
    }
  }

  if (!process.env.VERCEL) {
    await createTables(options);
    if (!paymentIndexVerified) {
      isDbInitialized = false;
      throw new Error(`Database initialization failed: payment uniqueness protection is absent (${paymentIndexMigrationError || 'unverified'})`);
    }
    isDbInitialized = true;
    if (!options.skipSeed) {
      await seedData(options).catch(() => { });
    }
  } else {
    // Vercel Serverless Runtime: Execute lightweight read-only schema verification on cold start (ZERO runtime DDL)
    if (dbType !== 'postgres' || !pgPool) {
      isDbInitialized = false;
      const err = new Error('Database initialization failed: Vercel serverless runtime requires an active PostgreSQL connection pool.');
      err.code = 'VERCEL_POSTGRES_POOL_REQUIRED';
      throw err;
    }
    try {
      await assertPhase1SchemaPresence(pgPool);
    } catch (schemaErr) {
      isDbInitialized = false;
      console.error('Vercel cold-start schema check error:', schemaErr.message);
      throw schemaErr;
    }
    isDbInitialized = true;
  }
}

export async function assertPhase1SchemaPresence(pgClientOrPool) {
  if (!pgClientOrPool || typeof pgClientOrPool.query !== 'function') {
    throw new Error('assertPhase1SchemaPresence requires an active PostgreSQL client or pool');
  }

  // 0. Authoritatively resolve the exact relation schemas for 'orders' and 'restaurants' in the search path
  let ordersSchema = 'public';
  let restaurantsSchema = 'public';
  try {
    const { rows: regRows } = await pgClientOrPool.query(`
      SELECT 
        c.relname AS table_name,
        n.nspname AS table_schema
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.oid IN (to_regclass('orders'), to_regclass('restaurants'))
    `);
    const relSchemaMap = new Map((regRows || []).map(r => [r.table_name, r.table_schema]));
    ordersSchema = relSchemaMap.get('orders') || 'public';
    restaurantsSchema = relSchemaMap.get('restaurants') || 'public';
  } catch (_) { }

  const { rows: columns } = await pgClientOrPool.query(`
    SELECT table_schema, table_name, column_name
    FROM information_schema.columns
    WHERE (table_schema = $1 AND table_name = 'orders' AND column_name IN ('tracking_token_hash', 'terminal_at', 'updated_at'))
       OR (table_schema = $2 AND table_name = 'restaurants' AND column_name = 'counter_ordering_enabled')
  `, [ordersSchema, restaurantsSchema]);

  const restoCols = (columns || []).filter(c => c.table_schema === restaurantsSchema && c.table_name === 'restaurants');
  const orderCols = (columns || []).filter(c => c.table_schema === ordersSchema && c.table_name === 'orders');

  const hasRestoCounter = restoCols.some(c => c.column_name === 'counter_ordering_enabled');
  const hasOrderHash = orderCols.some(c => c.column_name === 'tracking_token_hash');
  const hasOrderTerminal = orderCols.some(c => c.column_name === 'terminal_at');
  const hasOrderUpdated = orderCols.some(c => c.column_name === 'updated_at');

  const { rows: indexes } = await pgClientOrPool.query(`
    SELECT schemaname, tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = $1
      AND tablename = 'orders'
      AND indexname = 'idx_orders_tracking_hash'
  `, [ordersSchema]);

  const targetIndex = (indexes || []).find(i =>
    i.schemaname === ordersSchema &&
    i.tablename === 'orders' &&
    i.indexname === 'idx_orders_tracking_hash'
  );

  const hasValidIndex = Boolean(
    targetIndex &&
    typeof targetIndex.indexdef === 'string' &&
    /\(\s*"?restaurant_id"?\s*,\s*"?tracking_token_hash"?\s*\)/i.test(targetIndex.indexdef)
  );

  const missing = [];
  if (!hasRestoCounter) missing.push('restaurants.counter_ordering_enabled');
  if (!hasOrderHash) missing.push('orders.tracking_token_hash');
  if (!hasOrderTerminal) missing.push('orders.terminal_at');
  if (!hasOrderUpdated) missing.push('orders.updated_at');
  if (!hasValidIndex) missing.push('orders.idx_orders_tracking_hash');

  if (missing.length > 0) {
    const err = new Error(`Database initialization failed: Phase 1 schema attributes missing in production PostgreSQL: ${missing.join(', ')}`);
    err.code = 'PHASE1_SCHEMA_INCOMPLETE';
    err.missing = missing;
    throw err;
  }

  return { verified: true, missing: [] };
}

async function createTables(options = {}) {
  if (dbType === 'postgres') {
    const pgTables = [
      `CREATE TABLE IF NOT EXISTS restaurants (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(255) UNIQUE NOT NULL,
        tagline VARCHAR(255),
        logo VARCHAR(1000),
        phone VARCHAR(100),
        address VARCHAR(500),
        opening_hours VARCHAR(255),
        google_review_url VARCHAR(1000),
        google_maps_url VARCHAR(1000),
        filters_visibility JSONB,
        currency_symbol VARCHAR(10) DEFAULT '₹',
        fssai_lic_no VARCHAR(100) DEFAULT '',
        custom_domain VARCHAR(255),
        business_category VARCHAR(50) DEFAULT 'dine_in',
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS categories (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        name_hi VARCHAR(255),
        image VARCHAR(1000),
        sort_order INT DEFAULT 0,
        active BOOLEAN DEFAULT TRUE
      );`,

      `CREATE TABLE IF NOT EXISTS dishes (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        category_id INT REFERENCES categories(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        name_hi VARCHAR(255),
        description TEXT,
        description_hi TEXT,
        image VARCHAR(1000),
        price DECIMAL(10, 2) NOT NULL,
        price_half DECIMAL(10, 2),
        portion VARCHAR(100),
        portion_half_label VARCHAR(100),
        portion_full_label VARCHAR(100),
        badge VARCHAR(100),
        ingredients VARCHAR(500),
        taste_profile VARCHAR(100),
        type VARCHAR(20) DEFAULT 'veg',
        available BOOLEAN DEFAULT TRUE,
        modifiers TEXT DEFAULT '[]',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS admins (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        username VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'restaurant_admin',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        table_number VARCHAR(50) DEFAULT '1',
        customer_name VARCHAR(255),
        customer_phone VARCHAR(50),
        items JSONB,
        total_amount DECIMAL(10, 2) NOT NULL,
        status VARCHAR(50) DEFAULT 'pending',
        sent_to_kds INT DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS announcements (
        id SERIAL PRIMARY KEY,
        message TEXT NOT NULL,
        type VARCHAR(20) DEFAULT 'info',
        audience VARCHAR(50) DEFAULT 'all',
        active INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS service_requests (
        id SERIAL PRIMARY KEY,
        restaurant_id INT DEFAULT 1,
        table_number VARCHAR(50) DEFAULT '1',
        space_type VARCHAR(50) DEFAULT 'table',
        request_type VARCHAR(50) NOT NULL,
        note TEXT,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS saas_plans (
        id SERIAL PRIMARY KEY,
        key VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        price NUMERIC DEFAULT 999,
        original_price NUMERIC DEFAULT 1999,
        badge VARCHAR(50) DEFAULT '👑 PRO',
        description TEXT,
        whatsapp_enabled INT DEFAULT 1,
        direct_ordering_enabled INT DEFAULT 0,
        google_reviews_enabled INT DEFAULT 1,
        counter_ordering_enabled INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        restaurant_id INT,
        actor_role VARCHAR(50),
        action VARCHAR(100),
        details TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(255) PRIMARY KEY,
        value TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS combos (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        name_hi VARCHAR(255) DEFAULT '',
        description TEXT,
        price DECIMAL(10, 2) NOT NULL,
        image VARCHAR(1000),
        items JSONB NOT NULL,
        available BOOLEAN DEFAULT TRUE,
        badge VARCHAR(100),
        sort_order INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `ALTER TABLE combos ADD COLUMN IF NOT EXISTS name_hi VARCHAR(255) DEFAULT '';`,

      `CREATE TABLE IF NOT EXISTS daily_sales_summaries (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        summary_date VARCHAR(50) NOT NULL,
        total_sales DECIMAL(10, 2) NOT NULL DEFAULT 0,
        total_orders INT NOT NULL DEFAULT 0,
        top_dishes_summary TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (restaurant_id, summary_date)
      );`,

      `CREATE TABLE IF NOT EXISTS day_closings (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        closing_date VARCHAR(50) NOT NULL,
        shift_name VARCHAR(50) DEFAULT 'Full Day',
        closed_by VARCHAR(100),
        total_orders INT DEFAULT 0,
        gross_sales DECIMAL(10, 2) DEFAULT 0.00,
        cash_sales DECIMAL(10, 2) DEFAULT 0.00,
        upi_sales DECIMAL(10, 2) DEFAULT 0.00,
        card_sales DECIMAL(10, 2) DEFAULT 0.00,
        other_sales DECIMAL(10, 2) DEFAULT 0.00,
        tax_amount DECIMAL(10, 2) DEFAULT 0.00,
        discount_amount DECIMAL(10, 2) DEFAULT 0.00,
        actual_cash_counted DECIMAL(10, 2) DEFAULT 0.00,
        cash_discrepancy DECIMAL(10, 2) DEFAULT 0.00,
        dine_in_sales DECIMAL(10, 2) DEFAULT 0.00,
        dine_in_orders INT DEFAULT 0,
        takeaway_sales DECIMAL(10, 2) DEFAULT 0.00,
        takeaway_orders INT DEFAULT 0,
        delivery_sales DECIMAL(10, 2) DEFAULT 0.00,
        delivery_orders INT DEFAULT 0,
        room_sales DECIMAL(10, 2) DEFAULT 0.00,
        room_orders INT DEFAULT 0,
        cinema_sales DECIMAL(10, 2) DEFAULT 0.00,
        cinema_orders INT DEFAULT 0,
        notes TEXT,
        top_items_json TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        plan_id INT REFERENCES saas_plans(id),
        gateway VARCHAR(50) DEFAULT 'none',
        gateway_subscription_id VARCHAR(255),
        gateway_customer_id VARCHAR(255),
        status VARCHAR(50) DEFAULT 'trialing',
        amount DECIMAL(10, 2) DEFAULT 0,
        currency VARCHAR(10) DEFAULT 'INR',
        billing_cycle VARCHAR(50) DEFAULT 'monthly',
        trial_start TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        trial_end TIMESTAMP,
        current_period_start TIMESTAMP,
        current_period_end TIMESTAMP,
        next_billing_at TIMESTAMP,
        cancelled_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS payments (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        subscription_id INT REFERENCES subscriptions(id) ON DELETE SET NULL,
        gateway VARCHAR(50),
        gateway_payment_id VARCHAR(255),
        amount DECIMAL(10, 2) NOT NULL,
        currency VARCHAR(10) DEFAULT 'INR',
        status VARCHAR(50),
        payment_type VARCHAR(50),
        paid_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS webhook_events (
        id SERIAL PRIMARY KEY,
        gateway VARCHAR(50) NOT NULL,
        event_id VARCHAR(255) NOT NULL,
        event_type VARCHAR(100),
        payload JSONB,
        processed BOOLEAN DEFAULT FALSE,
        processed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (gateway, event_id)
      );`,

      `CREATE TABLE IF NOT EXISTS coupons (
        id SERIAL PRIMARY KEY,
        code VARCHAR(100) UNIQUE NOT NULL,
        discount_type VARCHAR(50) NOT NULL DEFAULT 'PERCENTAGE',
        discount_value DECIMAL(10, 2) NOT NULL,
        applicable_plans VARCHAR(255) DEFAULT 'all',
        valid_from TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        valid_until TIMESTAMP,
        max_total_uses INT DEFAULT 100,
        max_uses_per_restaurant INT DEFAULT 1,
        first_payment_only BOOLEAN DEFAULT TRUE,
        minimum_plan_amount DECIMAL(10, 2) DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        used_count INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS coupon_redemptions (
        id SERIAL PRIMARY KEY,
        coupon_id INT REFERENCES coupons(id) ON DELETE CASCADE,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        subscription_id INT REFERENCES subscriptions(id) ON DELETE SET NULL,
        original_amount DECIMAL(10, 2) NOT NULL,
        discount_amount DECIMAL(10, 2) NOT NULL,
        final_amount DECIMAL(10, 2) NOT NULL,
        billing_cycle INT DEFAULT 1,
        status VARCHAR(50) DEFAULT 'applied',
        redeemed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (coupon_id, restaurant_id, subscription_id)
      );`,

      `CREATE TABLE IF NOT EXISTS stored_images (
        filename VARCHAR(255) PRIMARY KEY,
        mime_type VARCHAR(100) NOT NULL,
        data TEXT,
        storage_provider VARCHAR(50) DEFAULT 'local',
        image_key VARCHAR(500),
        image_url VARCHAR(1000),
        restaurant_id INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE TABLE IF NOT EXISTS billing_invoices (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        payment_id INT UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
        invoice_number VARCHAR(80) UNIQUE NOT NULL,
        receipt_number VARCHAR(80) UNIQUE NOT NULL,
        document_type VARCHAR(30) NOT NULL DEFAULT 'NORMAL_INVOICE',
        supplier_legal_name VARCHAR(255) DEFAULT 'TouchQR',
        supplier_gstin VARCHAR(50) DEFAULT '',
        supplier_address TEXT DEFAULT '',
        supplier_state VARCHAR(100) DEFAULT '',
        supplier_state_code VARCHAR(10) DEFAULT '',
        customer_name VARCHAR(255) DEFAULT '',
        customer_legal_name VARCHAR(255) DEFAULT '',
        customer_address TEXT DEFAULT '',
        customer_state VARCHAR(100) DEFAULT '',
        customer_state_code VARCHAR(10) DEFAULT '',
        customer_pincode VARCHAR(20) DEFAULT '',
        customer_gstin VARCHAR(50) DEFAULT '',
        customer_email VARCHAR(255) DEFAULT '',
        customer_phone VARCHAR(50) DEFAULT '',
        plan_key VARCHAR(80) DEFAULT '',
        plan_name VARCHAR(255) DEFAULT '',
        billing_cycle VARCHAR(30) DEFAULT 'monthly',
        billing_period_start TIMESTAMP,
        billing_period_end TIMESTAMP,
        sac_code VARCHAR(20) DEFAULT '998314',
        place_of_supply VARCHAR(120) DEFAULT '',
        is_gst_applied BOOLEAN DEFAULT FALSE,
        gst_rate NUMERIC(5,2) DEFAULT 0,
        taxable_amount NUMERIC(10,2) DEFAULT 0,
        cgst_rate NUMERIC(5,2) DEFAULT 0,
        cgst_amount NUMERIC(10,2) DEFAULT 0,
        sgst_rate NUMERIC(5,2) DEFAULT 0,
        sgst_amount NUMERIC(10,2) DEFAULT 0,
        igst_rate NUMERIC(5,2) DEFAULT 0,
        igst_amount NUMERIC(10,2) DEFAULT 0,
        gst_amount NUMERIC(10,2) DEFAULT 0,
        total_amount NUMERIC(10,2) DEFAULT 0,
        currency VARCHAR(10) DEFAULT 'INR',
        payment_status VARCHAR(40) DEFAULT 'SUCCESS',
        refund_status VARCHAR(40) DEFAULT 'NONE',
        payment_method VARCHAR(80) DEFAULT '',
        gateway_payment_id VARCHAR(255) DEFAULT '',
        issued_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE TABLE IF NOT EXISTS subscription_plan_history (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        subscription_id INT REFERENCES subscriptions(id) ON DELETE SET NULL,
        from_plan_key VARCHAR(80),
        to_plan_key VARCHAR(80) NOT NULL,
        change_type VARCHAR(40) DEFAULT 'change',
        effective_mode VARCHAR(40) DEFAULT 'immediate',
        amount NUMERIC(10,2) DEFAULT 0,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE TABLE IF NOT EXISTS pending_registrations (
        id VARCHAR(100) PRIMARY KEY,
        payload TEXT NOT NULL,
        name VARCHAR(255),
        phone VARCHAR(50),
        owner_username VARCHAR(100),
        password_hash TEXT,
        plan_key VARCHAR(50),
        plan_price NUMERIC(10,2),
        trial_days INT,
        cashfree_subscription_id VARCHAR(255),
        cashfree_subscription_session_id VARCHAR(255),
        mandate_status VARCHAR(50) DEFAULT 'pending',
        status VARCHAR(50) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP,
        completed_at TIMESTAMP,
        restaurant_id INT,
        created_slug VARCHAR(255),
        created_jwt TEXT,
        created_user VARCHAR(255)
      );`,
      `CREATE TABLE IF NOT EXISTS auth_codes (
        code VARCHAR(128) PRIMARY KEY,
        restaurant_id INT NOT NULL,
        username VARCHAR(100) NOT NULL,
        slug VARCHAR(100) NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        used BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE TABLE IF NOT EXISTS contact_requests (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        email VARCHAR(200),
        phone VARCHAR(40),
        subject VARCHAR(255) NOT NULL,
        restaurant_name VARCHAR(200),
        message TEXT NOT NULL,
        status VARCHAR(40) DEFAULT 'new',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE TABLE IF NOT EXISTS table_location_verifications (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        table_number VARCHAR(50) NOT NULL,
        verification_token VARCHAR(255) UNIQUE NOT NULL,
        distance_meters NUMERIC,
        accuracy_meters NUMERIC,
        status VARCHAR(50) DEFAULT 'verified',
        verified_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS offers (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL,
        value DECIMAL(10, 2) NOT NULL,
        starts_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        ends_at TIMESTAMP,
        active BOOLEAN DEFAULT TRUE,
        minimum_order_value DECIMAL(10, 2) DEFAULT 0,
        usage_limit INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS offer_items (
        id SERIAL PRIMARY KEY,
        offer_id INT REFERENCES offers(id) ON DELETE CASCADE,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        dish_id INT REFERENCES dishes(id) ON DELETE CASCADE,
        combo_id INT REFERENCES combos(id) ON DELETE CASCADE
      );`,

      `CREATE TABLE IF NOT EXISTS support_tickets (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        ticket_ref VARCHAR(64) UNIQUE NOT NULL,
        subject VARCHAR(255) NOT NULL,
        category VARCHAR(50) NOT NULL,
        message TEXT NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'open',
        priority VARCHAR(20) NOT NULL DEFAULT 'medium',
        assigned_to_admin_id INT REFERENCES admins(id) ON DELETE SET NULL,
        assigned_to_name VARCHAR(100) DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        resolved_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        closed_at TIMESTAMP WITH TIME ZONE DEFAULT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id SERIAL PRIMARY KEY,
        ticket_id INT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        sender_type VARCHAR(20) NOT NULL,
        sender_id INT DEFAULT NULL,
        sender_name VARCHAR(100) NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS audit_log_archives (
        id SERIAL PRIMARY KEY,
        archive_uid VARCHAR(64) NOT NULL UNIQUE,
        idempotency_key VARCHAR(64) NOT NULL UNIQUE,
        archive_key VARCHAR(500) NOT NULL UNIQUE,
        bucket_name VARCHAR(255) NOT NULL,
        track VARCHAR(20) NOT NULL DEFAULT 'operational',
        start_date TIMESTAMP NOT NULL,
        end_date TIMESTAMP NOT NULL,
        min_id INT NOT NULL,
        max_id INT NOT NULL,
        total_records INT NOT NULL,
        pruned_records INT NOT NULL DEFAULT 0,
        file_size_bytes BIGINT NOT NULL,
        file_sha256 VARCHAR(64) NOT NULL,
        content_sha256 VARCHAR(64) NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'STAGED',
        last_committed_batch INT NOT NULL DEFAULT 0,
        total_batches INT NOT NULL DEFAULT 1,
        attempt_count INT NOT NULL DEFAULT 1,
        last_error TEXT,
        verified_at TIMESTAMP,
        completed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS audit_log_archive_batches (
        id SERIAL PRIMARY KEY,
        archive_id INT NOT NULL REFERENCES audit_log_archives(id) ON DELETE CASCADE,
        batch_index INT NOT NULL,
        batch_size INT NOT NULL,
        target_ids INT[] NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
        committed_at TIMESTAMP,
        UNIQUE(archive_id, batch_index)
      );`,

      `CREATE TABLE IF NOT EXISTS audit_log_archive_tombstones (
        id SERIAL PRIMARY KEY,
        object_key VARCHAR(500) NOT NULL,
        bucket_name VARCHAR(255) NOT NULL,
        reason VARCHAR(100) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE TABLE IF NOT EXISTS audit_logs_archive_staging (
        id INT PRIMARY KEY,
        restaurant_id INT,
        actor_role VARCHAR(50),
        action VARCHAR(100),
        details TEXT,
        created_at TIMESTAMP,
        restored_from_archive_id INT,
        restored_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,

      `CREATE INDEX IF NOT EXISTS idx_audit_log_archives_status ON audit_log_archives (status);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_log_archives_track_created ON audit_log_archives (track, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_log_archives_created_at ON audit_log_archives (created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_log_archive_batches_arch_status ON audit_log_archive_batches (archive_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_log_archive_tombstones_created ON audit_log_archive_tombstones (created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_archive_staging_restored_from ON audit_logs_archive_staging (restored_from_archive_id);`,
      `CREATE INDEX IF NOT EXISTS idx_audit_logs_archive_staging_resto_created ON audit_logs_archive_staging (restaurant_id, created_at DESC);`,

      `CREATE TABLE IF NOT EXISTS qr_scan_events (
        id SERIAL PRIMARY KEY,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        space_type VARCHAR(30) DEFAULT 'table',
        table_number VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_qr_scan_events_resto_created ON qr_scan_events (restaurant_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_qr_scan_events_created ON qr_scan_events (created_at DESC);`
    ];

    for (const q of pgTables) {
      try { await pgPool.query(q); } catch (e) { console.warn('Postgres table query notice:', e.message); }
    }

    const pgAlters = [
      `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS audience VARCHAR(50) DEFAULT 'all';`,
      `ALTER TABLE dishes ADD COLUMN IF NOT EXISTS modifiers TEXT DEFAULT '[]';`,
      `ALTER TABLE table_location_verifications ALTER COLUMN expires_at TYPE TIMESTAMP WITH TIME ZONE;`,
      `ALTER TABLE table_location_verifications ALTER COLUMN verified_at TYPE TIMESTAMP WITH TIME ZONE;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS name VARCHAR(255);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS phone VARCHAR(50);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS owner_username VARCHAR(100);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS password_hash TEXT;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS plan_key VARCHAR(50);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS plan_price NUMERIC(10,2);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS trial_days INT;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS cashfree_subscription_id VARCHAR(255);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS cashfree_subscription_session_id VARCHAR(255);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS mandate_status VARCHAR(50) DEFAULT 'pending';`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'pending';`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS restaurant_id INT;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS created_slug VARCHAR(255);`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS created_jwt TEXT;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS created_user VARCHAR(255);`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS billing_interval VARCHAR(50) DEFAULT 'monthly';`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS features TEXT;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS display_order INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS scheduled_plan_id INT;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS scheduled_plan_key VARCHAR(50);`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_change_effective_at TIMESTAMP;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS subscription_type VARCHAR(50) DEFAULT 'PAID';`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS admin_notes TEXT;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS grace_period_expires_at TIMESTAMP;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_type VARCHAR(50) DEFAULT 'PAID';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS admin_notes TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS grace_period_expires_at TIMESTAMP;`,
      `ALTER TABLE stored_images ADD COLUMN IF NOT EXISTS storage_provider VARCHAR(50) DEFAULT 'local';`,
      `ALTER TABLE stored_images ADD COLUMN IF NOT EXISTS image_key VARCHAR(500);`,
      `ALTER TABLE stored_images ADD COLUMN IF NOT EXISTS image_url VARCHAR(1000);`,
      `ALTER TABLE stored_images ADD COLUMN IF NOT EXISTS restaurant_id INT DEFAULT 1;`,
      `ALTER TABLE stored_images ALTER COLUMN data DROP NOT NULL;`,
      `ALTER TABLE categories ADD COLUMN IF NOT EXISTS restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE;`,
      `ALTER TABLE categories ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT TRUE;`,
      `ALTER TABLE dishes ADD COLUMN IF NOT EXISTS restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE;`,
      `ALTER TABLE admins ADD COLUMN IF NOT EXISTS restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE;`,
      `ALTER TABLE admins ADD COLUMN IF NOT EXISTS role VARCHAR(50) DEFAULT 'restaurant_admin';`,
      `ALTER TABLE admins ADD COLUMN IF NOT EXISTS token_version INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS tagline TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS logo TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phone TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS address TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS opening_hours TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS google_review_url TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS google_maps_url TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS active INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS filters_visibility TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS direct_ordering_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS google_reviews_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS currency_symbol VARCHAR(10) DEFAULT '₹';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS fssai_lic_no VARCHAR(100) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS resto_type VARCHAR(50) DEFAULT 'pure_veg';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS business_type VARCHAR(50);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS food_type VARCHAR(50);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS service_model VARCHAR(50);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS business_category VARCHAR(50) DEFAULT 'dine_in';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(50) DEFAULT 'pro';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS plan_price NUMERIC DEFAULT 999;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS custom_domain VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS custom_domain_enabled INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS feature_overrides TEXT DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS custom_plan_price NUMERIC(10,2) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS plan_expires_at VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(50);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS whatsapp_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS theme_color VARCHAR(50) DEFAULT 'gold';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS scan_count INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS latitude NUMERIC DEFAULT 26.6500;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS longitude NUMERIC DEFAULT 84.9167;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_distance_meters INT DEFAULT 100;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS gst_enabled INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS gstin_number VARCHAR(50);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_tables INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_cabins INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_rooms INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_wifi_ssid VARCHAR(100) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_wifi_password VARCHAR(100) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_reception_phone VARCHAR(40) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_breakfast_hours VARCHAR(80) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_checkout_time VARCHAR(60) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_checkin_time VARCHAR(60) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_facilities_hours VARCHAR(255) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS hotel_nearby_places VARCHAR(300) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS instagram_url VARCHAR(500) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS facebook_url VARCHAR(500) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS website_url VARCHAR(500) DEFAULT '';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_vip INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_seats INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS total_screens INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS table_prefix VARCHAR(50) DEFAULT 'table';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS qr_secret VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS previous_qr_secret VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS qr_secret_rotated_at VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS order_retention_days INT DEFAULT 90;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ai_review_tone VARCHAR(50) DEFAULT 'warm';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ai_review_language VARCHAR(50) DEFAULT 'English';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ai_brand_instructions TEXT;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ai_auto_replies INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS ai_require_approval INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS mandate_id VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS mandate_status VARCHAR(50) DEFAULT 'pending';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS trial_ends_at VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS auto_debit_enabled INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS trial_started_at VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT TRUE;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS location_initialized BOOLEAN NOT NULL DEFAULT FALSE;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS owner_email VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE pending_registrations ADD COLUMN IF NOT EXISTS owner_email VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS restaurant_id INT;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS subscription_id INT;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway VARCHAR(50) DEFAULT 'cashfree';`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_payment_id VARCHAR(255);`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_type VARCHAR(50);`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_type VARCHAR(50) DEFAULT 'PERCENTAGE';`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_value DECIMAL(10, 2) DEFAULT 0;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS applicable_plans VARCHAR(255) DEFAULT 'all';`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS valid_until TIMESTAMP;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_total_uses INT DEFAULT 100;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS max_uses_per_restaurant INT DEFAULT 1;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS first_payment_only BOOLEAN DEFAULT TRUE;`,
      `ALTER TABLE coupons ADD COLUMN IF NOT EXISTS minimum_plan_amount DECIMAL(10, 2) DEFAULT 0;`,
      `ALTER TABLE daily_sales_summaries ADD COLUMN IF NOT EXISTS items_summary TEXT;`,
      `ALTER TABLE daily_sales_summaries ADD COLUMN IF NOT EXISTS payment_methods_summary TEXT;`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_created_status ON orders(restaurant_id, created_at, status);`,
      `CREATE INDEX IF NOT EXISTS idx_daily_sales_summaries_resto_date ON daily_sales_summaries(restaurant_id, summary_date);`,
      `CREATE INDEX IF NOT EXISTS idx_restaurants_active_expires ON restaurants(active, plan_expires_at);`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_restaurant ON subscriptions(restaurant_id);`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_next_billing ON subscriptions(next_billing_at);`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_gateway_sub_id ON subscriptions(gateway_subscription_id);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_phone_unique ON restaurants(phone) WHERE phone IS NOT NULL AND phone != '';`,
      // Phase 4: Subscription Lifecycle Management columns
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancel_requested_at TIMESTAMP;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS auto_renew INT DEFAULT 1;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS scheduled_plan_key VARCHAR(50);`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_change_effective_at TIMESTAMP;`,
      `ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_cancel ON subscriptions(cancel_requested_at);`,
      `CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_change ON subscriptions(scheduled_plan_key);`,
      // 1,000-Restaurant Composite Indexes for Fast Tenant Querying
      `CREATE INDEX IF NOT EXISTS idx_categories_resto_sort ON categories(restaurant_id, sort_order ASC, id ASC);`,
      `CREATE INDEX IF NOT EXISTS idx_dishes_resto_available ON dishes(restaurant_id, available);`,
      `CREATE INDEX IF NOT EXISTS idx_combos_resto_sort ON combos(restaurant_id, sort_order ASC, id ASC);`,
      `CREATE INDEX IF NOT EXISTS idx_offers_resto_active ON offers(restaurant_id, active);`,
      `CREATE INDEX IF NOT EXISTS idx_offer_items_offer ON offer_items(offer_id, restaurant_id);`,
      `CREATE INDEX IF NOT EXISTS idx_offer_items_dish ON offer_items(restaurant_id, dish_id);`,
      `CREATE INDEX IF NOT EXISTS idx_offer_items_combo ON offer_items(restaurant_id, combo_id);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_created ON orders(restaurant_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_status ON orders(restaurant_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_service_req_resto ON service_requests(restaurant_id, status, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_stored_images_resto_filename ON stored_images(restaurant_id, filename);`,
      // Master 24-Point SaaS Plan Permission Matrix Columns
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_dishes INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_categories INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_combos INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_tables INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_staff_accounts INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS order_retention_days INT DEFAULT 365;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS modifiers_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS staff_roles_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS whatsapp_ordering_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS direct_ordering_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS audio_alarm_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS order_status_whatsapp_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS kds_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS bluetooth_kot_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS google_reviews_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS ai_review_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS stories_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS gst_invoice_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS analytics_export_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS multi_language_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS watermark_removal_enabled INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ALTER COLUMN watermark_removal_enabled SET DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS custom_domain_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS dual_printer_enabled INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS waiter_app_enabled INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS industry VARCHAR(50) DEFAULT 'restaurant';`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_rooms INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_screens INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_seats INT DEFAULT 9999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS amenities_booking_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_runner_dispatch_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS interval_rush_mode_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT NULL;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS tables_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS cabins_enabled INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_cabins INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS vip_enabled INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_vip INT DEFAULT 0;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS rooms_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS screens_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seats_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS original_price NUMERIC DEFAULT 1999;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS yearly_price NUMERIC DEFAULT NULL;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS counter_ordering_enabled INT DEFAULT 1;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(50);`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50) DEFAULT 'cash';`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS sent_to_kds INT DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS kitchen_prepared INT DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_latitude NUMERIC;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_longitude NUMERIC;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_accuracy NUMERIC;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS distance_meters NUMERIC;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS session_id VARCHAR(100);`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS round_number INT DEFAULT 1;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS parent_order_id INT;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_settled INT DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS subtotal_amount NUMERIC(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS grand_total_amount NUMERIC(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS notes TEXT;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS rejection_reason TEXT;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_token_hash VARCHAR(64);`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS terminal_at TIMESTAMP DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_type VARCHAR(20) DEFAULT 'dine_in';`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS token_number INT DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS token_display VARCHAR(50) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_number INT DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_slot VARCHAR(20) DEFAULT 'now';`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS interval_batch_fired INT DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS runner_name VARCHAR(80) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_legal_name VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_address TEXT DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_state VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_state_code VARCHAR(10) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_pincode VARCHAR(20) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_email VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS billing_phone VARCHAR(50) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS gst_registered BOOLEAN DEFAULT FALSE;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS description TEXT DEFAULT NULL;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method VARCHAR(80) DEFAULT NULL;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_status VARCHAR(40) DEFAULT 'NONE';`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10,2) DEFAULT 0;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMP DEFAULT NULL;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_reason TEXT DEFAULT NULL;`,
      `ALTER TABLE payments ADD COLUMN IF NOT EXISTS email_notified_at TIMESTAMP DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_code VARCHAR(8) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) DEFAULT 'unpaid';`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS cf_order_id VARCHAR(120) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_id VARCHAR(120) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_amount DECIMAL(10, 2) DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_status VARCHAR(40) DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_reason TEXT DEFAULT NULL;`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_at TEXT DEFAULT NULL;`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_session ON orders(restaurant_id, session_id);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_parent ON orders(restaurant_id, parent_order_id);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_number ON orders(restaurant_id, order_number);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_resto_idemp ON orders (restaurant_id, idempotency_key);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_tracking_hash ON orders (restaurant_id, tracking_token_hash);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS order_seq_counter INT DEFAULT 0;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS dine_in_sales DECIMAL(10, 2) DEFAULT 0.00;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS dine_in_orders INT DEFAULT 0;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS takeaway_sales DECIMAL(10, 2) DEFAULT 0.00;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS takeaway_orders INT DEFAULT 0;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS delivery_sales DECIMAL(10, 2) DEFAULT 0.00;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS delivery_orders INT DEFAULT 0;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS room_sales DECIMAL(10, 2) DEFAULT 0.00;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS room_orders INT DEFAULT 0;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS cinema_sales DECIMAL(10, 2) DEFAULT 0.00;`,
      `ALTER TABLE day_closings ADD COLUMN IF NOT EXISTS cinema_orders INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS counter_ordering_enabled INT DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS upi_id VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS upi_payee_name VARCHAR(150) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_upi_qr INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_client_id VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_client_secret VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_client_version VARCHAR(20) DEFAULT '1';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_env VARCHAR(30) DEFAULT 'sandbox';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_webhook_username VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS phonepe_webhook_password VARCHAR(255) DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS kds_screen_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS order_alarm_enabled INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS accepting_orders INT DEFAULT 1;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS menu_preferences TEXT DEFAULT NULL;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS owner_name VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS city VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS state VARCHAR(100);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS pincode VARCHAR(20);`,
      // Step 3.159 Business Category Migration (repurposing service_model as canonical category)
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS service_model VARCHAR(50) DEFAULT 'dine_in';`,
      `UPDATE restaurants SET service_model = 'cinema' WHERE business_type = 'cinema_theatre' OR service_model = 'seat_service' OR service_model = 'cinema';`,
      `UPDATE restaurants SET service_model = 'hotel' WHERE business_type = 'hotel_resort' OR service_model = 'in_room_dining' OR service_model = 'hotel';`,
      // Retain per-restaurant counter_ordering_enabled as NULL (inherit from SaaS plan) or explicit 0/1 overrides
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS kds_pin_hash VARCHAR(255);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS kds_auth_version INT DEFAULT 1;`,
      // Step 2.1 Table Presence Verification Foundation
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS table_verification_mode VARCHAR(50) DEFAULT 'GPS_WITH_STAFF_FALLBACK';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS staff_verification_timeout_seconds INT DEFAULT 120;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS inactive_spaces TEXT DEFAULT '';`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS presence_verification_enabled INT DEFAULT 1;`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS allowed_verification_modes VARCHAR(255) DEFAULT 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY';`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS theme_color VARCHAR(50) DEFAULT 'gold';`,
      `ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS allowed_themes VARCHAR(255) DEFAULT 'ALL';`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS space_type VARCHAR(50) DEFAULT 'table';`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS space_number VARCHAR(100);`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS verification_method VARCHAR(20) DEFAULT 'GPS';`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS session_id VARCHAR(100);`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS qr_context_hash VARCHAR(128);`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS requested_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS approved_by_admin_id INT;`,
      `ALTER TABLE table_location_verifications ADD COLUMN IF NOT EXISTS rejection_reason TEXT;`,
      `CREATE INDEX IF NOT EXISTS idx_presence_lookup ON table_location_verifications (restaurant_id, space_type, space_number, status);`,
      `CREATE INDEX IF NOT EXISTS idx_presence_token ON table_location_verifications (verification_token);`,
      `CREATE INDEX IF NOT EXISTS idx_presence_session ON table_location_verifications (session_id);`,
      `CREATE INDEX IF NOT EXISTS idx_presence_expires ON table_location_verifications (expires_at);`,
      `ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS space_type VARCHAR(50) DEFAULT 'table';`,
      // Step 3.21 Thermal Printer System Schema & Migration
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS printer_mode VARCHAR(20) DEFAULT 'single';`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS auto_print_kot INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS auto_print_bill INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS printer_paper_width VARCHAR(10) DEFAULT '80mm';`,
      `CREATE TABLE IF NOT EXISTS restaurant_printers (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL,
        name VARCHAR(100) NOT NULL DEFAULT 'Main Receipt Printer',
        connection_type VARCHAR(50) NOT NULL DEFAULT 'browser_dialog',
        target_address VARCHAR(255) DEFAULT NULL,
        paper_width VARCHAR(10) NOT NULL DEFAULT '80mm',
        auto_print_kot INT NOT NULL DEFAULT 0,
        auto_print_bill INT NOT NULL DEFAULT 0,
        active INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_restaurant_printer_role UNIQUE(restaurant_id, role)
      );`,
      `CREATE INDEX IF NOT EXISTS idx_restaurant_printers_resto ON restaurant_printers(restaurant_id);`,
      `CREATE TABLE IF NOT EXISTS print_jobs (
        id BIGSERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        printer_id INT REFERENCES restaurant_printers(id) ON DELETE SET NULL,
        printer_role VARCHAR(20) NOT NULL,
        order_id INT REFERENCES orders(id) ON DELETE CASCADE,
        session_id VARCHAR(100) DEFAULT NULL,
        round_number INT DEFAULT 1,
        print_type VARCHAR(20) NOT NULL,
        is_reprint INT NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'printed',
        error_message TEXT DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        printed_at TIMESTAMP WITH TIME ZONE DEFAULT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_print_jobs_resto_order ON print_jobs(restaurant_id, order_id, print_type);`,
      // Step 3.32 Cinema & Theatre Seat QR Support Schema
      `CREATE TABLE IF NOT EXISTS restaurant_cinema_screens (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        screen_number INT NOT NULL,
        name VARCHAR(100) NOT NULL,
        active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_cinema_screen_per_resto UNIQUE (restaurant_id, screen_number)
      );`,
      `CREATE INDEX IF NOT EXISTS idx_cinema_screens_resto ON restaurant_cinema_screens(restaurant_id);`,
      `CREATE TABLE IF NOT EXISTS restaurant_cinema_seats (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        screen_id INT NOT NULL REFERENCES restaurant_cinema_screens(id) ON DELETE CASCADE,
        row_label VARCHAR(10) NOT NULL,
        seat_number INT NOT NULL,
        seat_code VARCHAR(50) NOT NULL,
        active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_cinema_seat_per_screen UNIQUE (restaurant_id, screen_id, row_label, seat_number)
      );`,
      `CREATE INDEX IF NOT EXISTS idx_cinema_seats_resto ON restaurant_cinema_seats(restaurant_id);`,
      `CREATE INDEX IF NOT EXISTS idx_cinema_seats_screen ON restaurant_cinema_seats(screen_id);`,
      `CREATE TABLE IF NOT EXISTS restaurant_cinema_shows (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        screen_number INT NOT NULL,
        movie_title VARCHAR(160) NOT NULL,
        show_time VARCHAR(20) NOT NULL,
        interval_at VARCHAR(40) NOT NULL,
        auto_fire_minutes_before INT DEFAULT 5,
        last_auto_fired_at TEXT DEFAULT NULL,
        active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_cinema_shows_resto ON restaurant_cinema_shows(restaurant_id);`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_resto_created ON support_tickets(restaurant_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status);`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON support_tickets(priority);`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_ref ON support_tickets(ticket_ref);`,
      `CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_to_admin_id);`,
      `CREATE INDEX IF NOT EXISTS idx_support_ticket_msgs_ticket ON support_ticket_messages(ticket_id, created_at ASC);`,
      `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        admin_id INT,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        user_agent TEXT DEFAULT '',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_push_sub_resto_endpoint UNIQUE (restaurant_id, endpoint)
      );`,
      `CREATE INDEX IF NOT EXISTS idx_push_subs_resto ON push_subscriptions(restaurant_id);`,
      `CREATE INDEX IF NOT EXISTS idx_push_subs_endpoint ON push_subscriptions(endpoint);`,
      `CREATE TABLE IF NOT EXISTS private_feedback (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        rating INT NOT NULL,
        feedback_text TEXT NOT NULL,
        customer_name VARCHAR(100) DEFAULT '',
        customer_phone VARCHAR(40) DEFAULT '',
        space_label VARCHAR(100) DEFAULT '',
        ordered_items TEXT DEFAULT '',
        status VARCHAR(30) DEFAULT 'new',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `ALTER TABLE private_feedback ADD COLUMN IF NOT EXISTS customer_name VARCHAR(100) DEFAULT '';`,
      `ALTER TABLE private_feedback ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(40) DEFAULT '';`,
      `CREATE INDEX IF NOT EXISTS idx_private_feedback_resto ON private_feedback(restaurant_id, created_at DESC);`,
      `CREATE TABLE IF NOT EXISTS cinema_runners (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        pin_hash VARCHAR(255) NOT NULL,
        assigned_screens VARCHAR(120) DEFAULT 'all',
        is_active INT DEFAULT 1,
        auth_version INT DEFAULT 1,
        active_device_id VARCHAR(120) DEFAULT '',
        failed_attempts INT DEFAULT 0,
        locked_until TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_cinema_runners_resto ON cinema_runners(restaurant_id, is_active);`,
      `CREATE TABLE IF NOT EXISTS hotel_staff (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        pin_hash VARCHAR(255) NOT NULL,
        role VARCHAR(30) DEFAULT 'all',
        is_active INT DEFAULT 1,
        auth_version INT DEFAULT 1,
        active_device_id VARCHAR(120) DEFAULT '',
        failed_attempts INT DEFAULT 0,
        locked_until TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_hotel_staff_resto ON hotel_staff(restaurant_id, is_active);`,
      `CREATE TABLE IF NOT EXISTS waiter_staff (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        pin_hash VARCHAR(255) NOT NULL,
        is_active INT DEFAULT 1,
        auth_version INT DEFAULT 1,
        active_device_id VARCHAR(120) DEFAULT '',
        failed_attempts INT DEFAULT 0,
        locked_until TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_waiter_staff_resto ON waiter_staff(restaurant_id, is_active);`,
      `CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id SERIAL PRIMARY KEY,
        admin_id INT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        restaurant_id INT REFERENCES restaurants(id) ON DELETE CASCADE,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        used_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_password_reset_hash ON password_reset_tokens(token_hash);`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS email_verified INT DEFAULT 0;`,
      `ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;`,
      `CREATE TABLE IF NOT EXISTS email_verification_tokens (
        id SERIAL PRIMARY KEY,
        restaurant_id INT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
        email VARCHAR(255) NOT NULL,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        used_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );`,
      `CREATE INDEX IF NOT EXISTS idx_email_verif_hash ON email_verification_tokens(token_hash);`,
      `CREATE INDEX IF NOT EXISTS idx_email_verif_resto ON email_verification_tokens(restaurant_id, created_at);`,
      `CREATE TABLE IF NOT EXISTS saas_coupons (
        id SERIAL PRIMARY KEY,
        code VARCHAR(40) UNIQUE NOT NULL,
        discount_type VARCHAR(20) NOT NULL DEFAULT 'percent',
        discount_value NUMERIC(10,2) NOT NULL DEFAULT 0,
        max_uses INT DEFAULT 0,
        used_count INT DEFAULT 0,
        expires_at TIMESTAMP NULL,
        is_active INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );`,
      `ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS assigned_staff_name VARCHAR(100) DEFAULT NULL;`,
      `ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;`,
      `ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS phone VARCHAR(40);`,
      `ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS restaurant_name VARCHAR(200);`,
      `ALTER TABLE contact_requests ADD COLUMN IF NOT EXISTS status VARCHAR(40) DEFAULT 'new';`,
      `ALTER TABLE contact_requests ALTER COLUMN email DROP NOT NULL;`
    ];

    for (const alt of pgAlters) {
      try { await pgPool.query(alt); } catch (e) { console.warn('Postgres alter query notice:', e.message); }
    }

    // Backfill per-business sequential order_number for any historical orders (fast no-op when already migrated)
    try {
      const pendingBackfill = await pgPool.query(
        'SELECT 1 FROM orders WHERE restaurant_id IS NOT NULL AND order_number IS NULL LIMIT 1'
      );
      if (pendingBackfill.rows && pendingBackfill.rows.length > 0) {
        await pgPool.query(`
          WITH base_per_resto AS (
            SELECT restaurant_id, COALESCE(MAX(order_number), 0) AS base_seq
            FROM orders
            WHERE restaurant_id IS NOT NULL
            GROUP BY restaurant_id
          ),
          ranked AS (
            SELECT o.id, o.restaurant_id,
              ROW_NUMBER() OVER (PARTITION BY o.restaurant_id ORDER BY o.id ASC) AS seq,
              COALESCE(b.base_seq, 0) AS base_seq
            FROM orders o
            LEFT JOIN base_per_resto b ON b.restaurant_id = o.restaurant_id
            WHERE o.restaurant_id IS NOT NULL AND o.order_number IS NULL
          )
          UPDATE orders
          SET order_number = ranked.base_seq + ranked.seq
          FROM ranked
          WHERE orders.id = ranked.id;
        `);
      }
      await pgPool.query(`
        UPDATE restaurants
        SET order_seq_counter = sub.max_num
        FROM (
          SELECT restaurant_id, MAX(order_number) AS max_num
          FROM orders
          WHERE restaurant_id IS NOT NULL AND order_number IS NOT NULL
          GROUP BY restaurant_id
        ) sub
        WHERE restaurants.id = sub.restaurant_id
          AND COALESCE(restaurants.order_seq_counter, 0) < sub.max_num;
      `);
    } catch (e) {
      console.warn('Postgres order_number backfill notice:', e.message);
    }

    // Safe payment uniqueness migration & partial unique index (versioned migration)
    try {
      // 1. Inspect existing index definition in pg_indexes
      const existingIdxRes = await pgPool.query(`
        SELECT indexdef FROM pg_indexes 
        WHERE tablename = 'payments' AND indexname = 'idx_payments_gateway_payid'
      `);
      const existingDef = existingIdxRes.rows[0]?.indexdef || '';
      const oldIndexExists = existingIdxRes.rows.length > 0;
      const isUpToDate = oldIndexExists && (
        existingDef.includes("<> ''") ||
        existingDef.includes("!= ''") ||
        existingDef.includes("<> ''::text") ||
        existingDef.includes("!= ''::text")
      );

      if (!isUpToDate) {
        // 2. Pre-flight duplicate check on valid non-empty IDs (never blindly drop or mutate)
        const dupCheck = await pgPool.query(`
          SELECT COUNT(*) as duplicate_groups, COALESCE(SUM(grp_count - 1), 0) as excess_rows FROM (
            SELECT gateway, gateway_payment_id, COUNT(*) as grp_count
            FROM payments
            WHERE gateway_payment_id IS NOT NULL AND gateway_payment_id != ''
            GROUP BY gateway, gateway_payment_id
            HAVING COUNT(*) > 1
          ) dups
        `);
        const excess = Number(dupCheck.rows[0]?.excess_rows || 0);
        if (excess > 0) {
          paymentIndexMigrationError = `payments table has ${excess} duplicate records on non-empty gateway_payment_ids. Existing index was PRESERVED and upgrade was DEFERRED pending manual review.`;
          console.error(`❌ [MIGRATION ERROR] ${paymentIndexMigrationError}`);
        } else {
          // 3. Atomic upgrade on a single checked-out client with rollback safety
          const client = await pgPool.connect();
          try {
            await client.query('BEGIN');
            if (oldIndexExists) {
              await client.query(`DROP INDEX IF EXISTS idx_payments_gateway_payid;`);
            }
            if (options?.simulateIndexRecreationFailure) {
              throw new Error('Simulated failure during index recreation');
            }
            await client.query(`
              CREATE UNIQUE INDEX idx_payments_gateway_payid 
              ON payments(gateway, gateway_payment_id) 
              WHERE gateway_payment_id IS NOT NULL AND gateway_payment_id != '';
            `);
            const verifyTx = await client.query(`
              SELECT indexdef FROM pg_indexes 
              WHERE tablename = 'payments' AND indexname = 'idx_payments_gateway_payid'
            `);
            const verifiedDefTx = verifyTx.rows[0]?.indexdef || '';
            const isVerifiedTx = verifyTx.rows.length > 0 && (
              verifiedDefTx.includes("<> ''") ||
              verifiedDefTx.includes("!= ''") ||
              verifiedDefTx.includes("<> ''::text") ||
              verifiedDefTx.includes("!= ''::text")
            );
            if (!isVerifiedTx) {
              throw new Error('PostgreSQL payment index verification failed post-creation');
            }
            await client.query('COMMIT');
            console.log(`✅ [MIGRATION] idx_payments_gateway_payid successfully upgraded to exclude empty strings.`);
          } catch (txErr) {
            try { await client.query('ROLLBACK'); } catch (_) { }
            throw txErr;
          } finally {
            client.release();
          }
        }
      }

      // 4. Verify resulting index state
      const verifyRes = await pgPool.query(`
        SELECT indexdef FROM pg_indexes 
        WHERE tablename = 'payments' AND indexname = 'idx_payments_gateway_payid'
      `);
      const verifiedDef = verifyRes.rows[0]?.indexdef || '';
      paymentIndexVerified = verifyRes.rows.length > 0 && (
        verifiedDef.includes("<> ''") ||
        verifiedDef.includes("!= ''") ||
        verifiedDef.includes("<> ''::text") ||
        verifiedDef.includes("!= ''::text")
      );
      if (!paymentIndexVerified) {
        if (!paymentIndexMigrationError) {
          paymentIndexMigrationError = 'idx_payments_gateway_payid is not active with required predicate excluding empty strings';
        }
        console.error(`❌ [MIGRATION ERROR] ${paymentIndexMigrationError}! Uniqueness protection for payment records is incomplete.`);
      } else {
        paymentIndexMigrationError = null;
      }
    } catch (e) {
      paymentIndexVerified = false;
      paymentIndexMigrationError = e.message;
      console.error('❌ [MIGRATION ERROR] Failed to migrate payment unique index idx_payments_gateway_payid:', e.message);
    }

    try {
      await pgPool.query(`
        UPDATE table_location_verifications SET space_type = 'table' WHERE space_type IS NULL;
        UPDATE table_location_verifications SET space_number = table_number WHERE space_number IS NULL AND table_number IS NOT NULL;
        UPDATE restaurants SET table_verification_mode = 'GPS_WITH_STAFF_FALLBACK' WHERE table_verification_mode IS NULL;
        UPDATE restaurants SET staff_verification_timeout_seconds = 120 WHERE staff_verification_timeout_seconds IS NULL;
        UPDATE saas_plans SET presence_verification_enabled = 1 WHERE presence_verification_enabled IS NULL;
        UPDATE saas_plans SET allowed_verification_modes = 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY' WHERE allowed_verification_modes IS NULL;
      `);
    } catch (e) { console.warn('Postgres presence migration backfill notice:', e.message); }

    try {
      await pgPool.query(`
        UPDATE restaurants SET auto_debit_enabled = 0 WHERE mandate_status IS NULL OR mandate_status != 'active';
      `);
    } catch (e) { console.warn('Postgres init notice:', e.message); }

    // One-time fix: reset sent_to_kds=0 for orders that are still pending/accepted (not yet sent to kitchen)
    try {
      await pgPool.query(`
        UPDATE orders SET sent_to_kds = 0 WHERE status IN ('pending', 'accepted') AND sent_to_kds = 1 AND (kitchen_prepared IS NULL OR kitchen_prepared = 0);
      `);
    } catch (e) { console.warn('Postgres sent_to_kds reset notice:', e.message); }
  } else {
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS restaurants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        tagline TEXT,
        logo TEXT,
        phone TEXT,
        address TEXT,
        opening_hours TEXT,
        google_review_url TEXT,
        google_maps_url TEXT,
        filters_visibility TEXT,
        currency_symbol TEXT DEFAULT '₹',
        fssai_lic_no TEXT DEFAULT '',
        resto_type TEXT DEFAULT 'pure_veg',
        business_type TEXT,
        food_type TEXT,
        service_model TEXT,
        business_category TEXT DEFAULT 'dine_in',
        plan_tier TEXT DEFAULT 'pro',
        plan_price REAL DEFAULT 999,
        plan_expires_at TEXT,
        whatsapp_number TEXT,
        whatsapp_enabled INTEGER DEFAULT 1,
        theme_color TEXT DEFAULT 'gold',
        scan_count INTEGER DEFAULT 0,
        active INTEGER DEFAULT 1,
        onboarding_completed INTEGER DEFAULT 1,
        location_initialized INTEGER DEFAULT 0,
        owner_email TEXT DEFAULT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS announcements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message TEXT NOT NULL,
        type TEXT DEFAULT 'info',
        audience TEXT DEFAULT 'all',
        active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS saas_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        price REAL DEFAULT 999,
        original_price REAL DEFAULT 1999,
        badge TEXT DEFAULT '👑 PRO',
        description TEXT,
        whatsapp_enabled INTEGER DEFAULT 1,
        direct_ordering_enabled INTEGER DEFAULT 0,
        google_reviews_enabled INTEGER DEFAULT 1,
        counter_ordering_enabled INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER,
        actor_role TEXT,
        action TEXT,
        details TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        name TEXT NOT NULL,
        name_hi TEXT,
        image TEXT,
        sort_order INTEGER DEFAULT 0,
        active INTEGER DEFAULT 1,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS dishes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        category_id INTEGER,
        name TEXT NOT NULL,
        name_hi TEXT,
        description TEXT,
        description_hi TEXT,
        image TEXT,
        price REAL NOT NULL,
        price_half REAL,
        portion TEXT,
        portion_half_label TEXT,
        portion_full_label TEXT,
        badge TEXT,
        ingredients TEXT,
        taste_profile TEXT,
        type TEXT DEFAULT 'veg',
        available INTEGER DEFAULT 1,
        modifiers TEXT DEFAULT '[]',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE CASCADE,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT DEFAULT 'restaurant_admin',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        table_number TEXT DEFAULT '1',
        customer_name TEXT,
        customer_phone TEXT,
        items TEXT,
        total_amount REAL NOT NULL,
        status TEXT DEFAULT 'pending',
        sent_to_kds INTEGER DEFAULT 0,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS service_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        table_number TEXT DEFAULT '1',
        space_type TEXT DEFAULT 'table',
        request_type TEXT NOT NULL,
        note TEXT,
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS combos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        name TEXT NOT NULL,
        name_hi TEXT DEFAULT '',
        description TEXT,
        price REAL NOT NULL,
        image TEXT,
        items TEXT NOT NULL,
        available INTEGER DEFAULT 1,
        badge TEXT,
        sort_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      INSERT OR IGNORE INTO system_settings (key, value) VALUES ('support_whatsapp', '919876543210');
      INSERT OR IGNORE INTO system_settings (key, value) VALUES ('default_trial_days', '16');

      CREATE TABLE IF NOT EXISTS stored_images (
        filename TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data TEXT,
        storage_provider TEXT DEFAULT 'local',
        image_key TEXT,
        image_url TEXT,
        restaurant_id INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    try { sqliteDb.exec("ALTER TABLE stored_images ADD COLUMN storage_provider TEXT DEFAULT 'local'"); } catch (e) { }
    try { sqliteDb.exec("ALTER TABLE stored_images ADD COLUMN image_key TEXT"); } catch (e) { }
    try { sqliteDb.exec("ALTER TABLE stored_images ADD COLUMN image_url TEXT"); } catch (e) { }
    try { sqliteDb.exec("ALTER TABLE stored_images ADD COLUMN restaurant_id INTEGER DEFAULT 1"); } catch (e) { }
    try { sqliteDb.exec("ALTER TABLE announcements ADD COLUMN audience TEXT DEFAULT 'all'"); } catch (e) { }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS daily_sales_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER DEFAULT 1,
        summary_date TEXT NOT NULL,
        total_sales REAL DEFAULT 0,
        total_orders INTEGER DEFAULT 0,
        top_dishes_summary TEXT,
        items_summary TEXT,
        payment_methods_summary TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (restaurant_id, summary_date),
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
    `);

    try { sqliteDb.exec("ALTER TABLE daily_sales_summaries ADD COLUMN items_summary TEXT"); } catch (e) { }
    try { sqliteDb.exec("ALTER TABLE daily_sales_summaries ADD COLUMN payment_methods_summary TEXT"); } catch (e) { }
    try { sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_orders_resto_created_status ON orders(restaurant_id, created_at, status)"); } catch (e) { }
    try { sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_daily_sales_summaries_resto_date ON daily_sales_summaries(restaurant_id, summary_date)"); } catch (e) { }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS day_closings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        closing_date TEXT NOT NULL,
        shift_name TEXT DEFAULT 'Full Day',
        closed_by TEXT,
        total_orders INTEGER DEFAULT 0,
        gross_sales REAL DEFAULT 0,
        cash_sales REAL DEFAULT 0,
        upi_sales REAL DEFAULT 0,
        card_sales REAL DEFAULT 0,
        other_sales REAL DEFAULT 0,
        tax_amount REAL DEFAULT 0,
        discount_amount REAL DEFAULT 0,
        actual_cash_counted REAL DEFAULT 0,
        cash_discrepancy REAL DEFAULT 0,
        dine_in_sales REAL DEFAULT 0,
        dine_in_orders INTEGER DEFAULT 0,
        takeaway_sales REAL DEFAULT 0,
        takeaway_orders INTEGER DEFAULT 0,
        delivery_sales REAL DEFAULT 0,
        delivery_orders INTEGER DEFAULT 0,
        room_sales REAL DEFAULT 0,
        room_orders INTEGER DEFAULT 0,
        cinema_sales REAL DEFAULT 0,
        cinema_orders INTEGER DEFAULT 0,
        notes TEXT,
        top_items_json TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
    `);
    try { sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_day_closings_resto_date ON day_closings(restaurant_id, closing_date)"); } catch (e) { }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS qr_scan_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        space_type TEXT DEFAULT 'table',
        table_number TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
    `);
    try { sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_qr_scan_events_resto_created ON qr_scan_events(restaurant_id, created_at DESC)"); } catch (e) { }
    try { sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_qr_scan_events_created ON qr_scan_events(created_at DESC)"); } catch (e) { }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        plan_id INTEGER,
        gateway TEXT DEFAULT 'none',
        gateway_subscription_id TEXT,
        gateway_customer_id TEXT,
        status TEXT DEFAULT 'trialing',
        amount REAL DEFAULT 0,
        currency TEXT DEFAULT 'INR',
        billing_cycle TEXT DEFAULT 'monthly',
        trial_start TEXT DEFAULT CURRENT_TIMESTAMP,
        trial_end TEXT,
        current_period_start TEXT,
        current_period_end TEXT,
        next_billing_at TEXT,
        cancelled_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (plan_id) REFERENCES saas_plans (id)
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        subscription_id INTEGER,
        gateway TEXT,
        gateway_payment_id TEXT,
        amount REAL NOT NULL,
        currency TEXT DEFAULT 'INR',
        status TEXT,
        payment_type TEXT,
        paid_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS webhook_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gateway TEXT NOT NULL,
        event_id TEXT NOT NULL,
        event_type TEXT,
        payload TEXT,
        processed INTEGER DEFAULT 0,
        processed_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (gateway, event_id)
      );

      CREATE TABLE IF NOT EXISTS coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        discount_type TEXT NOT NULL DEFAULT 'PERCENTAGE',
        discount_value REAL NOT NULL,
        applicable_plans TEXT DEFAULT 'all',
        valid_from TEXT DEFAULT CURRENT_TIMESTAMP,
        valid_until TEXT,
        max_total_uses INTEGER DEFAULT 100,
        max_uses_per_restaurant INTEGER DEFAULT 1,
        first_payment_only INTEGER DEFAULT 1,
        minimum_plan_amount REAL DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        used_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS coupon_redemptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        coupon_id INTEGER NOT NULL,
        restaurant_id INTEGER NOT NULL,
        subscription_id INTEGER,
        original_amount REAL NOT NULL,
        discount_amount REAL NOT NULL,
        final_amount REAL NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS billing_invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        payment_id INTEGER UNIQUE,
        invoice_number TEXT UNIQUE NOT NULL,
        receipt_number TEXT UNIQUE NOT NULL,
        document_type TEXT NOT NULL DEFAULT 'NORMAL_INVOICE',
        supplier_legal_name TEXT DEFAULT 'TouchQR',
        supplier_gstin TEXT DEFAULT '',
        supplier_address TEXT DEFAULT '',
        supplier_state TEXT DEFAULT '',
        supplier_state_code TEXT DEFAULT '',
        customer_name TEXT DEFAULT '',
        customer_legal_name TEXT DEFAULT '',
        customer_address TEXT DEFAULT '',
        customer_state TEXT DEFAULT '',
        customer_state_code TEXT DEFAULT '',
        customer_pincode TEXT DEFAULT '',
        customer_gstin TEXT DEFAULT '',
        customer_email TEXT DEFAULT '',
        customer_phone TEXT DEFAULT '',
        plan_key TEXT DEFAULT '',
        plan_name TEXT DEFAULT '',
        billing_cycle TEXT DEFAULT 'monthly',
        billing_period_start TEXT,
        billing_period_end TEXT,
        sac_code TEXT DEFAULT '998314',
        place_of_supply TEXT DEFAULT '',
        is_gst_applied INTEGER DEFAULT 0,
        gst_rate REAL DEFAULT 0,
        taxable_amount REAL DEFAULT 0,
        cgst_rate REAL DEFAULT 0,
        cgst_amount REAL DEFAULT 0,
        sgst_rate REAL DEFAULT 0,
        sgst_amount REAL DEFAULT 0,
        igst_rate REAL DEFAULT 0,
        igst_amount REAL DEFAULT 0,
        gst_amount REAL DEFAULT 0,
        total_amount REAL DEFAULT 0,
        currency TEXT DEFAULT 'INR',
        payment_status TEXT DEFAULT 'SUCCESS',
        refund_status TEXT DEFAULT 'NONE',
        payment_method TEXT DEFAULT '',
        gateway_payment_id TEXT DEFAULT '',
        issued_at TEXT DEFAULT CURRENT_TIMESTAMP,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (payment_id) REFERENCES payments (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS subscription_plan_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        subscription_id INTEGER,
        from_plan_key TEXT,
        to_plan_key TEXT NOT NULL,
        change_type TEXT DEFAULT 'change',
        effective_mode TEXT DEFAULT 'immediate',
        amount REAL DEFAULT 0,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS pending_registrations (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        name TEXT,
        phone TEXT,
        owner_username TEXT,
        password_hash TEXT,
        plan_key TEXT,
        plan_price REAL,
        trial_days INTEGER,
        cashfree_subscription_id TEXT,
        cashfree_subscription_session_id TEXT,
        mandate_status TEXT DEFAULT 'pending',
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        expires_at TEXT,
        completed_at TEXT,
        restaurant_id INTEGER,
        created_slug TEXT,
        created_jwt TEXT,
        created_user TEXT,
        owner_email TEXT DEFAULT NULL
      );
      CREATE TABLE IF NOT EXISTS table_location_verifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        table_number TEXT NOT NULL,
        verification_token TEXT UNIQUE NOT NULL,
        distance_meters REAL,
        accuracy_meters REAL,
        status TEXT DEFAULT 'verified',
        verified_at TEXT DEFAULT CURRENT_TIMESTAMP,
        expires_at TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS offers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        value REAL NOT NULL,
        starts_at TEXT DEFAULT CURRENT_TIMESTAMP,
        ends_at TEXT,
        active INTEGER DEFAULT 1,
        minimum_order_value REAL DEFAULT 0,
        usage_limit INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS offer_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        offer_id INTEGER NOT NULL,
        restaurant_id INTEGER NOT NULL,
        dish_id INTEGER,
        combo_id INTEGER,
        FOREIGN KEY (offer_id) REFERENCES offers (id) ON DELETE CASCADE,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (dish_id) REFERENCES dishes (id) ON DELETE CASCADE,
        FOREIGN KEY (combo_id) REFERENCES combos (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        restaurant_id INTEGER NOT NULL,
        ticket_ref TEXT UNIQUE NOT NULL,
        subject TEXT NOT NULL,
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT DEFAULT 'open',
        priority TEXT DEFAULT 'medium',
        assigned_to_admin_id INTEGER DEFAULT NULL,
        assigned_to_name TEXT DEFAULT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT DEFAULT NULL,
        closed_at TEXT DEFAULT NULL,
        FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
        FOREIGN KEY (assigned_to_admin_id) REFERENCES admins (id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL,
        sender_type TEXT NOT NULL,
        sender_id INTEGER DEFAULT NULL,
        sender_name TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (ticket_id) REFERENCES support_tickets (id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS auth_codes (
        code TEXT PRIMARY KEY,
        restaurant_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        slug TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS contact_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        subject TEXT NOT NULL,
        restaurant_name TEXT,
        message TEXT NOT NULL,
        status TEXT DEFAULT 'new',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Phase 4: Subscription Lifecycle columns for SQLite
    const sqliteAlters = [
      'ALTER TABLE subscriptions ADD COLUMN cancel_requested_at TEXT',
      'ALTER TABLE subscriptions ADD COLUMN auto_renew INTEGER DEFAULT 1',
      'ALTER TABLE subscriptions ADD COLUMN scheduled_plan_id INTEGER',
      'ALTER TABLE subscriptions ADD COLUMN scheduled_plan_key TEXT',
      'ALTER TABLE subscriptions ADD COLUMN plan_change_effective_at TEXT',
      'ALTER TABLE subscriptions ADD COLUMN cancellation_reason TEXT',
      "ALTER TABLE subscriptions ADD COLUMN subscription_type TEXT DEFAULT 'PAID'",
      'ALTER TABLE subscriptions ADD COLUMN admin_notes TEXT',
      'ALTER TABLE subscriptions ADD COLUMN grace_period_expires_at TEXT'
    ];
    for (const alt of sqliteAlters) {
      try { sqliteDb.exec(alt); } catch (e) { /* column may already exist */ }
    }

    // Auto Migrations for SQLite
    try {
      const catCols = sqliteDb.pragma('table_info(categories)');
      if (!catCols.some(c => c.name === 'active')) sqliteDb.exec('ALTER TABLE categories ADD COLUMN active INTEGER DEFAULT 1');
      if (!catCols.some(c => c.name === 'restaurant_id')) sqliteDb.exec('ALTER TABLE categories ADD COLUMN restaurant_id INTEGER DEFAULT 1');

      const dishCols = sqliteDb.pragma('table_info(dishes)');
      if (!dishCols.some(c => c.name === 'restaurant_id')) sqliteDb.exec('ALTER TABLE dishes ADD COLUMN restaurant_id INTEGER DEFAULT 1');
      if (!dishCols.some(c => c.name === 'type')) sqliteDb.exec("ALTER TABLE dishes ADD COLUMN type TEXT DEFAULT 'veg'");
      if (!dishCols.some(c => c.name === 'modifiers')) sqliteDb.exec("ALTER TABLE dishes ADD COLUMN modifiers TEXT DEFAULT '[]'");

      const adminCols = sqliteDb.pragma('table_info(admins)');
      if (!adminCols.some(c => c.name === 'restaurant_id')) sqliteDb.exec('ALTER TABLE admins ADD COLUMN restaurant_id INTEGER DEFAULT 1');
      if (!adminCols.some(c => c.name === 'role')) sqliteDb.exec("ALTER TABLE admins ADD COLUMN role TEXT DEFAULT 'restaurant_admin'");
      if (!adminCols.some(c => c.name === 'token_version')) sqliteDb.exec('ALTER TABLE admins ADD COLUMN token_version INTEGER DEFAULT 1');

      const restoCols = sqliteDb.pragma('table_info(restaurants)');
      if (!restoCols.some(c => c.name === 'currency_symbol')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN currency_symbol TEXT DEFAULT '₹'");
      if (!restoCols.some(c => c.name === 'fssai_lic_no')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN fssai_lic_no TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'resto_type')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN resto_type TEXT DEFAULT 'pure_veg'");
      if (!restoCols.some(c => c.name === 'business_type')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN business_type TEXT");
      if (!restoCols.some(c => c.name === 'food_type')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN food_type TEXT");
      if (!restoCols.some(c => c.name === 'service_model')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN service_model TEXT");
      if (!restoCols.some(c => c.name === 'business_category')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN business_category TEXT DEFAULT 'dine_in'");
      if (!restoCols.some(c => c.name === 'plan_tier')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN plan_tier TEXT DEFAULT 'pro'");
      if (!restoCols.some(c => c.name === 'plan_price')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN plan_price REAL DEFAULT 999");
      if (!restoCols.some(c => c.name === 'plan_expires_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN plan_expires_at TEXT");
      if (!restoCols.some(c => c.name === 'whatsapp_number')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN whatsapp_number TEXT");
      if (!restoCols.some(c => c.name === 'whatsapp_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN whatsapp_enabled INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'direct_ordering_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN direct_ordering_enabled INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'google_reviews_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN google_reviews_enabled INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'theme_color')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN theme_color TEXT DEFAULT 'gold'");
      if (!restoCols.some(c => c.name === 'scan_count')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN scan_count INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'latitude')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN latitude REAL DEFAULT 26.6500");
      if (!restoCols.some(c => c.name === 'longitude')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN longitude REAL DEFAULT 84.9167");
      if (!restoCols.some(c => c.name === 'max_distance_meters')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN max_distance_meters INTEGER DEFAULT 100");
      if (!restoCols.some(c => c.name === 'gst_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN gst_enabled INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'gstin_number')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN gstin_number TEXT");
      if (!restoCols.some(c => c.name === 'custom_domain')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN custom_domain TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'custom_domain_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN custom_domain_enabled INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'feature_overrides')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN feature_overrides TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'custom_plan_price')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN custom_plan_price REAL DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'total_tables')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_tables INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'total_cabins')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_cabins INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'total_rooms')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_rooms INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'hotel_wifi_ssid')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_wifi_ssid TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_wifi_password')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_wifi_password TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_reception_phone')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_reception_phone TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_breakfast_hours')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_breakfast_hours TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_checkout_time')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_checkout_time TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_checkin_time')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_checkin_time TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_facilities_hours')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_facilities_hours TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'hotel_nearby_places')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN hotel_nearby_places TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'instagram_url')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN instagram_url TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'facebook_url')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN facebook_url TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'website_url')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN website_url TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'total_vip')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_vip INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'total_seats')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_seats INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'total_screens')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN total_screens INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'table_prefix')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN table_prefix TEXT DEFAULT 'table'");
      if (!restoCols.some(c => c.name === 'qr_secret')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN qr_secret TEXT");
      if (!restoCols.some(c => c.name === 'previous_qr_secret')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN previous_qr_secret TEXT");
      if (!restoCols.some(c => c.name === 'qr_secret_rotated_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN qr_secret_rotated_at TEXT");
      if (!restoCols.some(c => c.name === 'order_retention_days')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN order_retention_days INTEGER DEFAULT 90");
      if (!restoCols.some(c => c.name === 'mandate_id')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN mandate_id TEXT");
      if (!restoCols.some(c => c.name === 'mandate_status')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN mandate_status TEXT DEFAULT 'pending'");
      if (!restoCols.some(c => c.name === 'trial_ends_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN trial_ends_at TEXT");
      if (!restoCols.some(c => c.name === 'auto_debit_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN auto_debit_enabled INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'trial_started_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN trial_started_at TEXT");
      if (!restoCols.some(c => c.name === 'subscription_type')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN subscription_type TEXT DEFAULT 'PAID'");
      if (!restoCols.some(c => c.name === 'admin_notes')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN admin_notes TEXT");
      if (!restoCols.some(c => c.name === 'grace_period_expires_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN grace_period_expires_at TEXT");
      if (!restoCols.some(c => c.name === 'owner_name')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN owner_name TEXT");
      if (!restoCols.some(c => c.name === 'city')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN city TEXT");
      if (!restoCols.some(c => c.name === 'state')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN state TEXT");
      if (!restoCols.some(c => c.name === 'pincode')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN pincode TEXT");
      sqliteDb.exec("UPDATE restaurants SET service_model = 'cinema' WHERE business_type = 'cinema_theatre'");
      sqliteDb.exec("UPDATE restaurants SET service_model = 'hotel' WHERE business_type = 'hotel_resort'");
      sqliteDb.exec("UPDATE restaurants SET service_model = 'dine_in' WHERE business_type NOT IN ('cinema_theatre', 'hotel_resort') OR business_type IS NULL");
      if (!restoCols.some(c => c.name === 'onboarding_completed')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN onboarding_completed INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'location_initialized')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN location_initialized INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'owner_email')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN owner_email TEXT DEFAULT NULL");

      const pendingCols = sqliteDb.pragma('table_info(pending_registrations)');
      if (!pendingCols.some(c => c.name === 'owner_email')) sqliteDb.exec("ALTER TABLE pending_registrations ADD COLUMN owner_email TEXT DEFAULT NULL");

      const planCols = sqliteDb.pragma('table_info(saas_plans)');
      if (!planCols.some(c => c.name === 'is_active')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN is_active INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'display_order')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN display_order INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'features')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN features TEXT");
      if (!planCols.some(c => c.name === 'billing_interval')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN billing_interval TEXT DEFAULT 'monthly'");
      if (!planCols.some(c => c.name === 'updated_at')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN updated_at TEXT");
      if (!planCols.some(c => c.name === 'max_dishes')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_dishes INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_categories')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_categories INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_combos')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_combos INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_tables')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_tables INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_staff_accounts')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_staff_accounts INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'order_retention_days')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN order_retention_days INTEGER DEFAULT 365");
      if (!planCols.some(c => c.name === 'modifiers_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN modifiers_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'staff_roles_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN staff_roles_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'whatsapp_ordering_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN whatsapp_ordering_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'direct_ordering_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN direct_ordering_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'audio_alarm_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN audio_alarm_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'order_status_whatsapp_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN order_status_whatsapp_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'kds_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN kds_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'bluetooth_kot_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN bluetooth_kot_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'google_reviews_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN google_reviews_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'ai_review_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN ai_review_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'stories_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN stories_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'gst_invoice_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN gst_invoice_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'analytics_export_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN analytics_export_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'multi_language_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN multi_language_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'watermark_removal_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN watermark_removal_enabled INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'custom_domain_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN custom_domain_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'dual_printer_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN dual_printer_enabled INTEGER DEFAULT 0");

      const orderCols = sqliteDb.pragma("table_info(orders)");
      if (!orderCols.some(c => c.name === 'payment_method')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'cash'");
      if (!orderCols.some(c => c.name === 'sent_to_kds')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN sent_to_kds INTEGER DEFAULT 0");
      if (!orderCols.some(c => c.name === 'kitchen_prepared')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN kitchen_prepared INTEGER DEFAULT 0");
      if (!orderCols.some(c => c.name === 'customer_latitude')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN customer_latitude REAL");
      if (!orderCols.some(c => c.name === 'customer_longitude')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN customer_longitude REAL");
      if (!orderCols.some(c => c.name === 'customer_accuracy')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN customer_accuracy REAL");
      if (!orderCols.some(c => c.name === 'distance_meters')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN distance_meters REAL");
      if (!orderCols.some(c => c.name === 'session_id')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN session_id TEXT");
      if (!orderCols.some(c => c.name === 'round_number')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN round_number INTEGER DEFAULT 1");
      if (!orderCols.some(c => c.name === 'parent_order_id')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN parent_order_id INTEGER");
      if (!orderCols.some(c => c.name === 'is_settled')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN is_settled INTEGER DEFAULT 0");
      if (!orderCols.some(c => c.name === 'idempotency_key')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN idempotency_key TEXT");
      if (!orderCols.some(c => c.name === 'subtotal_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN subtotal_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'cgst_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN cgst_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'sgst_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN sgst_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'tax_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN tax_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'grand_total_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN grand_total_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'gst_rate')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN gst_rate REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'notes')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN notes TEXT");
      if (!orderCols.some(c => c.name === 'rejection_reason')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN rejection_reason TEXT");
      if (!orderCols.some(c => c.name === 'tracking_token_hash')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN tracking_token_hash TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'terminal_at')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN terminal_at TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'order_type')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN order_type TEXT DEFAULT 'dine_in'");
      if (!orderCols.some(c => c.name === 'token_number')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN token_number INTEGER DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'token_display')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN token_display TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'order_number')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN order_number INTEGER DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'delivery_slot')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN delivery_slot TEXT DEFAULT 'now'");
      if (!orderCols.some(c => c.name === 'interval_batch_fired')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN interval_batch_fired INTEGER DEFAULT 0");
      if (!orderCols.some(c => c.name === 'runner_name')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN runner_name TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'delivery_code')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN delivery_code TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'payment_status')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT DEFAULT 'unpaid'");
      if (!orderCols.some(c => c.name === 'payment_reference')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN payment_reference TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'cf_order_id')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN cf_order_id TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'refund_id')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN refund_id TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'refund_amount')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN refund_amount REAL DEFAULT 0");
      if (!orderCols.some(c => c.name === 'refund_status')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN refund_status TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'refund_reason')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN refund_reason TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'refunded_at')) sqliteDb.exec("ALTER TABLE orders ADD COLUMN refunded_at TEXT DEFAULT NULL");
      if (!orderCols.some(c => c.name === 'updated_at')) {
        sqliteDb.exec("ALTER TABLE orders ADD COLUMN updated_at TEXT DEFAULT NULL");
        sqliteDb.exec("UPDATE orders SET updated_at = created_at WHERE updated_at IS NULL");
      }
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_orders_resto_session ON orders(restaurant_id, session_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_orders_resto_parent ON orders(restaurant_id, parent_order_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_orders_resto_number ON orders(restaurant_id, order_number)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_orders_tracking_hash ON orders (restaurant_id, tracking_token_hash)");
      if (!restoCols.some(c => c.name === 'order_seq_counter')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN order_seq_counter INTEGER DEFAULT 0");

      try {
        const backfillSqliteOrderNumbers = sqliteDb.transaction(() => {
          const missingRows = sqliteDb.prepare(
            'SELECT id, restaurant_id FROM orders WHERE restaurant_id IS NOT NULL AND order_number IS NULL ORDER BY id ASC'
          ).all();
          if (!missingRows || missingRows.length === 0) return;

          const maxPerResto = new Map();
          const maxRows = sqliteDb.prepare(
            'SELECT restaurant_id, COALESCE(MAX(order_number), 0) AS max_num FROM orders WHERE restaurant_id IS NOT NULL GROUP BY restaurant_id'
          ).all();
          for (const mr of maxRows) {
            maxPerResto.set(Number(mr.restaurant_id), Number(mr.max_num) || 0);
          }
          const updateOrderStmt = sqliteDb.prepare('UPDATE orders SET order_number = ? WHERE id = ?');
          const updateRestoSeqStmt = sqliteDb.prepare('UPDATE restaurants SET order_seq_counter = MAX(COALESCE(order_seq_counter, 0), ?) WHERE id = ?');
          for (const row of missingRows) {
            const rid = Number(row.restaurant_id);
            const nextNum = (maxPerResto.get(rid) || 0) + 1;
            maxPerResto.set(rid, nextNum);
            updateOrderStmt.run(nextNum, row.id);
          }
          for (const [rid, maxNum] of maxPerResto.entries()) {
            updateRestoSeqStmt.run(maxNum, rid);
          }
        });
        backfillSqliteOrderNumbers();
      } catch (backfillErr) {
        console.warn('SQLite order_number backfill notice:', backfillErr.message);
      }

      if (!restoCols.some(c => c.name === 'counter_ordering_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN counter_ordering_enabled INTEGER DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'upi_id')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN upi_id TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'upi_payee_name')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN upi_payee_name TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'print_upi_qr')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN print_upi_qr INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'phonepe_client_id')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_client_id TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'phonepe_client_secret')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_client_secret TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'phonepe_client_version')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_client_version TEXT DEFAULT '1'");
      if (!restoCols.some(c => c.name === 'phonepe_env')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_env TEXT DEFAULT 'sandbox'");
      if (!restoCols.some(c => c.name === 'phonepe_webhook_username')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_webhook_username TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'phonepe_webhook_password')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN phonepe_webhook_password TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'kds_screen_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN kds_screen_enabled INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'kds_pin_hash')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN kds_pin_hash TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'kds_auth_version')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN kds_auth_version INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'table_verification_mode')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN table_verification_mode TEXT DEFAULT 'GPS_WITH_STAFF_FALLBACK'");
      if (!restoCols.some(c => c.name === 'staff_verification_timeout_seconds')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN staff_verification_timeout_seconds INTEGER DEFAULT 120");
      if (!restoCols.some(c => c.name === 'inactive_spaces')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN inactive_spaces TEXT DEFAULT ''");
      if (!restoCols.some(c => c.name === 'seat_assistance_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN seat_assistance_enabled INTEGER DEFAULT NULL");
      // Retain per-restaurant counter_ordering_enabled as NULL (inherit from SaaS plan) or explicit 0/1 overrides

      if (!planCols.some(c => c.name === 'presence_verification_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN presence_verification_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'allowed_verification_modes')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN allowed_verification_modes TEXT DEFAULT 'QR_ONLY,GPS_ONLY,GPS_WITH_STAFF_FALLBACK,STAFF_ONLY'");
      if (!planCols.some(c => c.name === 'theme_color')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN theme_color TEXT DEFAULT 'gold'");
      if (!planCols.some(c => c.name === 'allowed_themes')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN allowed_themes TEXT DEFAULT 'ALL'");
      if (!planCols.some(c => c.name === 'industry')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN industry TEXT DEFAULT 'restaurant'");
      if (!planCols.some(c => c.name === 'max_rooms')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_rooms INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_screens')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_screens INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'max_seats')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_seats INTEGER DEFAULT 9999");
      if (!planCols.some(c => c.name === 'amenities_booking_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN amenities_booking_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'seat_runner_dispatch_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN seat_runner_dispatch_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'waiter_app_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN waiter_app_enabled INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'interval_rush_mode_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN interval_rush_mode_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'seat_assistance_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN seat_assistance_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'tables_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN tables_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'cabins_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN cabins_enabled INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'max_cabins')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_cabins INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'vip_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN vip_enabled INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'max_vip')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN max_vip INTEGER DEFAULT 0");
      if (!planCols.some(c => c.name === 'rooms_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN rooms_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'screens_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN screens_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'seats_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN seats_enabled INTEGER DEFAULT 1");
      if (!planCols.some(c => c.name === 'original_price')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN original_price REAL DEFAULT 1999");
      if (!planCols.some(c => c.name === 'yearly_price')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN yearly_price REAL DEFAULT NULL");
      if (!planCols.some(c => c.name === 'counter_ordering_enabled')) sqliteDb.exec("ALTER TABLE saas_plans ADD COLUMN counter_ordering_enabled INTEGER DEFAULT 1");

      const locCols = sqliteDb.pragma("table_info(table_location_verifications)");
      if (!locCols.some(c => c.name === 'space_type')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN space_type TEXT DEFAULT 'table'");
      if (!locCols.some(c => c.name === 'space_number')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN space_number TEXT");
      if (!locCols.some(c => c.name === 'verification_method')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN verification_method TEXT DEFAULT 'GPS'");
      if (!locCols.some(c => c.name === 'session_id')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN session_id TEXT");
      if (!locCols.some(c => c.name === 'qr_context_hash')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN qr_context_hash TEXT");
      if (!locCols.some(c => c.name === 'requested_at')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN requested_at TEXT");
      if (!locCols.some(c => c.name === 'approved_by_admin_id')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN approved_by_admin_id INTEGER");
      if (!locCols.some(c => c.name === 'rejection_reason')) sqliteDb.exec("ALTER TABLE table_location_verifications ADD COLUMN rejection_reason TEXT");

      sqliteDb.exec("UPDATE table_location_verifications SET space_type = 'table' WHERE space_type IS NULL");
      sqliteDb.exec("UPDATE table_location_verifications SET space_number = table_number WHERE space_number IS NULL AND table_number IS NOT NULL");

      const srvCols = sqliteDb.pragma("table_info(service_requests)");
      if (!srvCols.some(c => c.name === 'space_type')) {
        sqliteDb.exec("ALTER TABLE service_requests ADD COLUMN space_type TEXT DEFAULT 'table'");
      }

      const closingCols = sqliteDb.pragma("table_info(day_closings)");
      if (!closingCols.some(c => c.name === 'dine_in_sales')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN dine_in_sales REAL DEFAULT 0");
      if (!closingCols.some(c => c.name === 'dine_in_orders')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN dine_in_orders INTEGER DEFAULT 0");
      if (!closingCols.some(c => c.name === 'takeaway_sales')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN takeaway_sales REAL DEFAULT 0");
      if (!closingCols.some(c => c.name === 'takeaway_orders')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN takeaway_orders INTEGER DEFAULT 0");
      if (!closingCols.some(c => c.name === 'delivery_sales')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN delivery_sales REAL DEFAULT 0");
      if (!closingCols.some(c => c.name === 'delivery_orders')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN delivery_orders INTEGER DEFAULT 0");
      if (!closingCols.some(c => c.name === 'room_sales')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN room_sales REAL DEFAULT 0");
      if (!closingCols.some(c => c.name === 'room_orders')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN room_orders INTEGER DEFAULT 0");
      if (!closingCols.some(c => c.name === 'cinema_sales')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN cinema_sales REAL DEFAULT 0");
      if (!closingCols.some(c => c.name === 'cinema_orders')) sqliteDb.exec("ALTER TABLE day_closings ADD COLUMN cinema_orders INTEGER DEFAULT 0");

      // Step 3.21 Thermal Printer System SQLite Fallback
      if (!restoCols.some(c => c.name === 'printer_mode')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN printer_mode TEXT DEFAULT 'single'");
      if (!restoCols.some(c => c.name === 'auto_print_kot')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN auto_print_kot INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'auto_print_bill')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN auto_print_bill INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'printer_paper_width')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN printer_paper_width TEXT DEFAULT '80mm'");

      // Step 3.22 AI Review Auto-Reply Settings SQLite Fallback
      if (!restoCols.some(c => c.name === 'ai_review_tone')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN ai_review_tone TEXT DEFAULT 'warm'");
      if (!restoCols.some(c => c.name === 'ai_review_language')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN ai_review_language TEXT DEFAULT 'English'");
      if (!restoCols.some(c => c.name === 'ai_brand_instructions')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN ai_brand_instructions TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'ai_auto_replies')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN ai_auto_replies INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'ai_require_approval')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN ai_require_approval INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'order_alarm_enabled')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN order_alarm_enabled INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'accepting_orders')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN accepting_orders INTEGER DEFAULT 1");
      if (!restoCols.some(c => c.name === 'menu_preferences')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN menu_preferences TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_legal_name')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_legal_name TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_address')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_address TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_state')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_state TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_state_code')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_state_code TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_pincode')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_pincode TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_email')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_email TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'billing_phone')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN billing_phone TEXT DEFAULT NULL");
      if (!restoCols.some(c => c.name === 'gst_registered')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN gst_registered INTEGER DEFAULT 0");

      const payCols = sqliteDb.prepare('PRAGMA table_info(payments)').all();
      if (!payCols.some(c => c.name === 'description')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN description TEXT DEFAULT NULL");
      if (!payCols.some(c => c.name === 'payment_method')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN payment_method TEXT DEFAULT NULL");
      if (!payCols.some(c => c.name === 'refund_status')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN refund_status TEXT DEFAULT 'NONE'");
      if (!payCols.some(c => c.name === 'refund_amount')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN refund_amount REAL DEFAULT 0");
      if (!payCols.some(c => c.name === 'refunded_at')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN refunded_at TEXT DEFAULT NULL");
      if (!payCols.some(c => c.name === 'failure_reason')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN failure_reason TEXT DEFAULT NULL");
      if (!payCols.some(c => c.name === 'email_notified_at')) sqliteDb.exec("ALTER TABLE payments ADD COLUMN email_notified_at TEXT DEFAULT NULL");

      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_printers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          role TEXT NOT NULL,
          name TEXT NOT NULL DEFAULT 'Main Receipt Printer',
          connection_type TEXT NOT NULL DEFAULT 'browser_dialog',
          target_address TEXT DEFAULT NULL,
          paper_width TEXT NOT NULL DEFAULT '80mm',
          auto_print_kot INTEGER NOT NULL DEFAULT 0,
          auto_print_bill INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, role)
        );
      `);

      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS print_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          printer_id INTEGER REFERENCES restaurant_printers(id) ON DELETE SET NULL,
          printer_role TEXT NOT NULL,
          order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
          session_id TEXT DEFAULT NULL,
          round_number INTEGER DEFAULT 1,
          print_type TEXT NOT NULL,
          is_reprint INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'printed',
          error_message TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          printed_at TEXT DEFAULT NULL
        );
      `);

      // Step 3.32 Cinema & Theatre Seat QR Support SQLite Fallback
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_cinema_screens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          screen_number INTEGER NOT NULL,
          name TEXT NOT NULL,
          active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, screen_number)
        );
      `);

      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_cinema_seats (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          screen_id INTEGER NOT NULL REFERENCES restaurant_cinema_screens(id) ON DELETE CASCADE,
          row_label TEXT NOT NULL,
          seat_number INTEGER NOT NULL,
          seat_code TEXT NOT NULL,
          active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, screen_id, row_label, seat_number)
        );
      `);

      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_cinema_shows (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          screen_number INTEGER NOT NULL,
          movie_title TEXT NOT NULL,
          show_time TEXT NOT NULL,
          interval_at TEXT NOT NULL,
          auto_fire_minutes_before INTEGER DEFAULT 5,
          last_auto_fired_at TEXT DEFAULT NULL,
          active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);

      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_presence_lookup ON table_location_verifications(restaurant_id, space_type, space_number, status)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_presence_token ON table_location_verifications(verification_token)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_presence_session ON table_location_verifications(session_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_presence_expires ON table_location_verifications(expires_at)");

      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_restaurants_active_expires ON restaurants(active, plan_expires_at)");

      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS push_subscriptions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          admin_id INTEGER,
          endpoint TEXT NOT NULL,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          user_agent TEXT DEFAULT '',
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(restaurant_id, endpoint)
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_push_subs_resto ON push_subscriptions(restaurant_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_push_subs_endpoint ON push_subscriptions(endpoint)");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS private_feedback (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          rating INTEGER NOT NULL,
          feedback_text TEXT NOT NULL,
          customer_name TEXT DEFAULT '',
          customer_phone TEXT DEFAULT '',
          space_label TEXT DEFAULT '',
          ordered_items TEXT DEFAULT '',
          status TEXT DEFAULT 'new',
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      try {
        const pfCols = sqliteDb.prepare("PRAGMA table_info(private_feedback)").all();
        if (!pfCols.some(c => c.name === 'customer_name')) sqliteDb.exec("ALTER TABLE private_feedback ADD COLUMN customer_name TEXT DEFAULT ''");
        if (!pfCols.some(c => c.name === 'customer_phone')) sqliteDb.exec("ALTER TABLE private_feedback ADD COLUMN customer_phone TEXT DEFAULT ''");
      } catch (e) {}
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_private_feedback_resto ON private_feedback(restaurant_id, created_at DESC)");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS cinema_runners (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          pin_hash TEXT NOT NULL,
          assigned_screens TEXT DEFAULT 'all',
          is_active INTEGER DEFAULT 1,
          auth_version INTEGER DEFAULT 1,
          active_device_id TEXT DEFAULT '',
          failed_attempts INTEGER DEFAULT 0,
          locked_until TEXT DEFAULT NULL,
          last_seen_at TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_cinema_runners_resto ON cinema_runners(restaurant_id, is_active)");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS hotel_staff (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          pin_hash TEXT NOT NULL,
          role TEXT DEFAULT 'all',
          is_active INTEGER DEFAULT 1,
          auth_version INTEGER DEFAULT 1,
          active_device_id TEXT DEFAULT '',
          failed_attempts INTEGER DEFAULT 0,
          locked_until TEXT DEFAULT NULL,
          last_seen_at TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_hotel_staff_resto ON hotel_staff(restaurant_id, is_active)");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS waiter_staff (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          pin_hash TEXT NOT NULL,
          is_active INTEGER DEFAULT 1,
          auth_version INTEGER DEFAULT 1,
          active_device_id TEXT DEFAULT '',
          failed_attempts INTEGER DEFAULT 0,
          locked_until TEXT DEFAULT NULL,
          last_seen_at TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_waiter_staff_resto ON waiter_staff(restaurant_id, is_active)");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS password_reset_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
          restaurant_id INTEGER REFERENCES restaurants(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_password_reset_hash ON password_reset_tokens(token_hash)");
      if (!restoCols.some(c => c.name === 'email_verified')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN email_verified INTEGER DEFAULT 0");
      if (!restoCols.some(c => c.name === 'email_verified_at')) sqliteDb.exec("ALTER TABLE restaurants ADD COLUMN email_verified_at TEXT DEFAULT NULL");
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS email_verification_tokens (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
          email TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT DEFAULT NULL,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_email_verif_hash ON email_verification_tokens(token_hash)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_email_verif_resto ON email_verification_tokens(restaurant_id, created_at)");
    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS saas_coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        discount_type TEXT NOT NULL DEFAULT 'percent',
        discount_value REAL NOT NULL DEFAULT 0,
        max_uses INTEGER DEFAULT 0,
        used_count INTEGER DEFAULT 0,
        expires_at TEXT,
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
      try {
        const comboCols = sqliteDb.prepare("PRAGMA table_info(combos)").all();
        if (!comboCols.some(c => c.name === 'name_hi')) sqliteDb.exec("ALTER TABLE combos ADD COLUMN name_hi TEXT DEFAULT ''");
      } catch { }
      try {
        const srCols = sqliteDb.prepare("PRAGMA table_info(service_requests)").all();
        if (!srCols.some(c => c.name === 'assigned_staff_name')) sqliteDb.exec("ALTER TABLE service_requests ADD COLUMN assigned_staff_name TEXT DEFAULT NULL");
        if (!srCols.some(c => c.name === 'resolved_at')) sqliteDb.exec("ALTER TABLE service_requests ADD COLUMN resolved_at TEXT DEFAULT NULL");
      } catch (e) {}
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_subscriptions_restaurant ON subscriptions(restaurant_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_subscriptions_next_billing ON subscriptions(next_billing_at)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_subscriptions_gateway_sub_id ON subscriptions(gateway_subscription_id)");
      sqliteDb.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurants_phone_unique ON restaurants(phone) WHERE phone IS NOT NULL AND phone != ''");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_tickets_resto_created ON support_tickets(restaurant_id, created_at DESC)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON support_tickets(priority)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_tickets_ref ON support_tickets(ticket_ref)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_to_admin_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_support_ticket_msgs_ticket ON support_ticket_messages(ticket_id, created_at ASC)");

      // Safe payment uniqueness migration & partial unique index (versioned migration)
      try {
        // 1. Inspect existing index definition in sqlite_master
        const existingIdx = sqliteDb.prepare(`
          SELECT sql FROM sqlite_master 
          WHERE type = 'index' AND tbl_name = 'payments' AND name = 'idx_payments_gateway_payid'
        `).get();
        const existingSql = existingIdx?.sql || '';
        const oldIndexExists = Boolean(existingIdx);
        const isUpToDate = oldIndexExists && (
          existingSql.includes("!= ''") ||
          existingSql.includes("<> ''")
        );

        if (!isUpToDate) {
          // 2. Pre-flight duplicate check on valid non-empty IDs (never blindly drop or mutate)
          const dupCheck = sqliteDb.prepare(`
            SELECT COUNT(*) as duplicate_groups, COALESCE(SUM(grp_count - 1), 0) as excess_rows FROM (
              SELECT gateway, gateway_payment_id, COUNT(*) as grp_count
              FROM payments
              WHERE gateway_payment_id IS NOT NULL AND gateway_payment_id != ''
              GROUP BY gateway, gateway_payment_id
              HAVING COUNT(*) > 1
            ) dups
          `).get();
          const excess = Number(dupCheck?.excess_rows || 0);
          if (excess > 0) {
            paymentIndexMigrationError = `payments table has ${excess} duplicate records on non-empty gateway_payment_ids. Existing index was PRESERVED and upgrade was DEFERRED pending manual review.`;
            console.error(`❌ [MIGRATION ERROR] ${paymentIndexMigrationError}`);
          } else {
            // 3. Atomic upgrade inside a single transaction with rollback safety
            const upgradeMigration = sqliteDb.transaction(() => {
              if (oldIndexExists) {
                sqliteDb.exec(`DROP INDEX IF EXISTS idx_payments_gateway_payid;`);
              }
              if (options?.simulateIndexRecreationFailure) {
                throw new Error('Simulated failure during index recreation');
              }
              sqliteDb.exec(`
                CREATE UNIQUE INDEX idx_payments_gateway_payid 
                ON payments(gateway, gateway_payment_id) 
                WHERE gateway_payment_id IS NOT NULL AND gateway_payment_id != '';
              `);
              const verifyTx = sqliteDb.prepare(`
                SELECT sql FROM sqlite_master 
                WHERE type = 'index' AND tbl_name = 'payments' AND name = 'idx_payments_gateway_payid'
              `).get();
              const verifiedSqlTx = verifyTx?.sql || '';
              const isVerifiedTx = Boolean(verifyTx) && (
                verifiedSqlTx.includes("!= ''") ||
                verifiedSqlTx.includes("<> ''")
              );
              if (!isVerifiedTx) {
                throw new Error('SQLite payment index verification failed post-creation');
              }
            });
            upgradeMigration();
            console.log(`✅ [MIGRATION] idx_payments_gateway_payid successfully upgraded to exclude empty strings.`);
          }
        }

        // 4. Verify resulting index state
        const verifyIdx = sqliteDb.prepare(`
          SELECT sql FROM sqlite_master 
          WHERE type = 'index' AND tbl_name = 'payments' AND name = 'idx_payments_gateway_payid'
        `).get();
        const verifiedSql = verifyIdx?.sql || '';
        paymentIndexVerified = Boolean(verifyIdx) && (
          verifiedSql.includes("!= ''") ||
          verifiedSql.includes("<> ''")
        );
        if (!paymentIndexVerified) {
          if (!paymentIndexMigrationError) {
            paymentIndexMigrationError = 'SQLite idx_payments_gateway_payid is not active with required predicate excluding empty strings';
          }
          console.error(`❌ [MIGRATION ERROR] ${paymentIndexMigrationError}! Uniqueness protection for payment records is incomplete.`);
        } else {
          paymentIndexMigrationError = null;
        }
      } catch (err) {
        paymentIndexVerified = false;
        paymentIndexMigrationError = err.message;
        console.error('❌ [MIGRATION ERROR] SQLite payment unique index migration error:', err.message);
      }
    } catch (err) {
      console.warn('SQLite migration info:', err.message);
    }

    // Offers & Promotions tables migration (isolated try/catch for pre-existing databases)
    try {
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS offers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          restaurant_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          value REAL NOT NULL,
          starts_at TEXT DEFAULT CURRENT_TIMESTAMP,
          ends_at TEXT,
          active INTEGER DEFAULT 1,
          minimum_order_value REAL DEFAULT 0,
          usage_limit INTEGER DEFAULT 0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE
        );
      `);
      sqliteDb.exec(`
        CREATE TABLE IF NOT EXISTS offer_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          offer_id INTEGER NOT NULL,
          restaurant_id INTEGER NOT NULL,
          dish_id INTEGER,
          combo_id INTEGER,
          FOREIGN KEY (offer_id) REFERENCES offers (id) ON DELETE CASCADE,
          FOREIGN KEY (restaurant_id) REFERENCES restaurants (id) ON DELETE CASCADE,
          FOREIGN KEY (dish_id) REFERENCES dishes (id) ON DELETE CASCADE,
          FOREIGN KEY (combo_id) REFERENCES combos (id) ON DELETE CASCADE
        );
      `);
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_offers_resto_active ON offers(restaurant_id, active)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_offer_items_offer ON offer_items(offer_id, restaurant_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_offer_items_dish ON offer_items(restaurant_id, dish_id)");
      sqliteDb.exec("CREATE INDEX IF NOT EXISTS idx_offer_items_combo ON offer_items(restaurant_id, combo_id)");
    } catch (err) {
      console.warn('SQLite offers migration info:', err.message);
    }
  }
}

async function seedData(options = {}) {
  if (options.skipSeed === true) {
    return;
  }
  const requestedDemoSeed = Boolean(
    options.seedDemoTenant === true ||
    process.env.ENABLE_DEMO_TENANT_SEED === 'true'
  );
  const demoPermitted = isDemoSeedPermitted();
  const shouldSeedDemoTenant = Boolean(requestedDemoSeed && demoPermitted);

  if (requestedDemoSeed && !demoPermitted) {
    console.warn(`⚠️ [SAFETY GUARD] Demo tenant seeding blocked: environment is not permitted (NODE_ENV=${process.env.NODE_ENV || 'undefined'}). Production environments strictly prohibit demo tenant seeding.`);
  }

  let primaryRestoId = null;

  if (shouldSeedDemoTenant) {
    // Ensure a generic TouchQR demo restaurant exists ONLY when explicitly requested for dev/local previews.
    try {
      const demoCheck = await query('SELECT * FROM restaurants WHERE slug = $1', ['touchqr-demo']);
      if (!demoCheck || demoCheck.length === 0) {
        const demoRes = await query(`
          INSERT INTO restaurants (
            name, slug, tagline, logo, phone, address, opening_hours, active, plan_tier, plan_price, order_retention_days, subscription_type, mandate_status, plan_expires_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id
        `, [
          'TouchQR Demo Restaurant',
          'touchqr-demo',
          'Experience the TouchQR Digital Menu',
          null,
          '+919876543210',
          'Demo Business Center, Suite 100',
          '8:00 AM - 10:30 PM (Mon - Sun)',
          1,
          'enterprise',
          1990,
          90,
          'COMPLIMENTARY',
          'admin_granted',
          '2099-12-31T00:00:00.000Z'
        ]);
        primaryRestoId = demoRes[0]?.id || demoRes.lastInsertRowid;

        const salt = await bcrypt.genSalt(10);
        const hash = await bcrypt.hash('admin123', salt);
        await query(`
          INSERT INTO admins (restaurant_id, username, password_hash, role)
          VALUES ($1, $2, $3, $4)
        `, [primaryRestoId, 'demo_admin', hash, 'restaurant_admin']);
      } else {
        primaryRestoId = demoCheck[0]?.id;
      }
    } catch (e) {
      console.error('Demo tenant seed notice:', e);
    }
  }

  // Seed default SaaS Plans if empty (Platform SaaS configuration)
  try {
    // Migration: Add max_combos and original_price columns if not existing
    try {
      await query('ALTER TABLE saas_plans ADD COLUMN max_combos INT DEFAULT 10');
      await query("UPDATE saas_plans SET max_combos = 3 WHERE key = 'basic'");
      await query("UPDATE saas_plans SET max_combos = 10 WHERE key = 'pro'");
      await query("UPDATE saas_plans SET max_combos = 9999 WHERE key = 'enterprise'");
    } catch {
      // Column already exists
    }

    try {
      await query("UPDATE saas_plans SET max_tables = 20 WHERE key = 'basic' AND (max_tables IS NULL OR max_tables = 9999)");
      await query("UPDATE saas_plans SET max_tables = 100 WHERE key = 'pro' AND (max_tables IS NULL OR max_tables = 9999)");
      await query("UPDATE saas_plans SET max_tables = 9999 WHERE key = 'enterprise'");
    } catch { }

    try {
      await query('ALTER TABLE saas_plans ADD COLUMN original_price NUMERIC DEFAULT 999');
      await query("UPDATE saas_plans SET original_price = 999 WHERE key = 'basic'");
      await query("UPDATE saas_plans SET original_price = 1999 WHERE key = 'pro'");
      await query("UPDATE saas_plans SET original_price = 3999 WHERE key = 'enterprise'");
    } catch { }

    try {
      await query("UPDATE saas_plans SET dual_printer_enabled = 1 WHERE key LIKE '%enterprise%' OR key LIKE '%vip%'");
      await query("UPDATE saas_plans SET max_rooms = 20, max_dishes = 50, max_combos = 5 WHERE key = 'hotel_basic'");
      await query("UPDATE saas_plans SET max_rooms = 60, max_dishes = 500, max_combos = 20, direct_ordering_enabled = 1, kds_enabled = 1, bluetooth_kot_enabled = 1 WHERE key = 'hotel_pro'");
      await query("UPDATE saas_plans SET max_screens = 1, max_seats = 200, max_dishes = 50, max_combos = 5 WHERE key = 'cinema_basic'");
      await query("UPDATE saas_plans SET max_screens = 3, max_seats = 800, max_dishes = 500, max_combos = 20, direct_ordering_enabled = 1, kds_enabled = 1, bluetooth_kot_enabled = 1 WHERE key = 'cinema_pro'");
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS tables_enabled INT DEFAULT 1").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS cabins_enabled INT DEFAULT 0").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_cabins INT DEFAULT 0").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS vip_enabled INT DEFAULT 0").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS max_vip INT DEFAULT 0").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS rooms_enabled INT DEFAULT 1").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS screens_enabled INT DEFAULT 1").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS seats_enabled INT DEFAULT 1").catch(() => { });
      await query("ALTER TABLE saas_plans ADD COLUMN IF NOT EXISTS counter_ordering_enabled INT DEFAULT 1").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 0, max_cabins = 0, vip_enabled = 0, max_vip = 0, counter_ordering_enabled = 0 WHERE key = 'basic'").catch(() => { });
      await query("UPDATE saas_plans SET counter_ordering_enabled = 0 WHERE key IN ('hotel_basic', 'cinema_basic')").catch(() => { });
      await query("UPDATE saas_plans SET counter_ordering_enabled = 1 WHERE key NOT IN ('basic', 'hotel_basic', 'cinema_basic') AND (counter_ordering_enabled IS NULL)").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 1, max_cabins = 4, vip_enabled = 1, max_vip = 2 WHERE key = 'pro'").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 1, max_cabins = 9999, vip_enabled = 1, max_vip = 9999 WHERE key = 'enterprise'").catch(() => { });
      await query("UPDATE saas_plans SET rooms_enabled = 1 WHERE industry = 'hotel' OR key LIKE 'hotel_%'").catch(() => { });
      await query("UPDATE saas_plans SET screens_enabled = 1, seats_enabled = 1 WHERE industry = 'cinema' OR key LIKE 'cinema_%'").catch(() => { });
      // Counter QR Ordering is strictly Super Admin opt-in per outlet (do NOT auto-enable on startup).
    } catch { }

    try {
      await query('ALTER TABLE restaurants ADD COLUMN grace_period_expires_at TIMESTAMP');
      await query('ALTER TABLE subscriptions ADD COLUMN grace_period_expires_at TIMESTAMP');
    } catch { }

    try {
      await query('DROP TABLE IF EXISTS coupon_redemptions CASCADE');
      await query('DROP TABLE IF EXISTS coupons CASCADE');
      await query("DELETE FROM service_requests WHERE status = 'resolved'");
      await query("DELETE FROM system_settings WHERE key LIKE '%razorpay%' OR key LIKE '%rzp%'");
      await query("DELETE FROM system_settings WHERE key IN ('webhook_evidence', '_saved_env', 'db_status', 'r2_status') OR value LIKE '%[object Object]%'");
      if (dbType === 'postgres') {
        await query("INSERT INTO system_settings (key, value) VALUES ('default_trial_days', '16') ON CONFLICT (key) DO NOTHING");
        await query("INSERT INTO system_settings (key, value) VALUES ('support_whatsapp', '919876543210') ON CONFLICT (key) DO NOTHING");
        await query("INSERT INTO system_settings (key, value) VALUES ('global_order_retention_days', '90') ON CONFLICT (key) DO NOTHING");
      }
    } catch { }

    // Auto-initialize cryptographically secure random qr_secret for existing restaurants
    try {
      const restosWithoutSecret = await query("SELECT id FROM restaurants WHERE qr_secret IS NULL OR qr_secret = ''");
      if (restosWithoutSecret && restosWithoutSecret.length > 0) {
        const cryptoMod = await import('crypto');
        for (const r of restosWithoutSecret) {
          const newSecret = cryptoMod.randomBytes(32).toString('hex');
          await query('UPDATE restaurants SET qr_secret = $1 WHERE id = $2', [newSecret, r.id]);
        }
        console.log(`🔐 Auto-initialized qr_secret for ${restosWithoutSecret.length} restaurant(s)`);
      }
    } catch (secErr) {
      console.warn('Auto-init qr_secret notice:', secErr.message);
    }

    const planCheck = await query('SELECT COUNT(*) as count FROM saas_plans');
    const pCount = parseInt(planCheck[0]?.count || 0, 10);
    if (pCount === 0) {
      await query(`
        INSERT INTO saas_plans (
          key, name, price, original_price, badge, description, industry,
          max_dishes, max_categories, max_combos, max_tables, tables_enabled,
          cabins_enabled, max_cabins, vip_enabled, max_vip,
          rooms_enabled, screens_enabled, seats_enabled,
          whatsapp_enabled, whatsapp_ordering_enabled, direct_ordering_enabled, counter_ordering_enabled,
          google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled,
          dual_printer_enabled, gst_invoice_enabled, custom_domain_enabled, watermark_removal_enabled
        )
        VALUES 
        ('basic', 'Basic Starter Plan', 499, 999, '⚡ BASIC', 'Digital Menu Viewing & Custom Themes', 'restaurant', 50, 10, 3, 20, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0),
        ('pro', 'Pro Luxury Plan', 999, 1999, '👑 PRO', 'Digital Menu + Thermal KOT + Google Reviews', 'restaurant', 500, 50, 10, 100, 1, 1, 4, 1, 2, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 0),
        ('enterprise', 'Enterprise VIP Plan', 1999, 3999, '🚀 ENTERPRISE', 'All Features + Direct Table QR KOT Ordering & Kitchen System', 'restaurant', 9999, 9999, 9999, 9999, 1, 1, 9999, 1, 9999, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0)
      `);
      console.log('💳 Seeded default SaaS Plans into saas_plans table');
    } else {
      await query("UPDATE saas_plans SET description = 'Digital Menu + Thermal KOT + Google Reviews' WHERE LOWER(key) = 'pro' AND LOWER(COALESCE(description, '')) LIKE '%whatsapp ordering%'").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 0, max_cabins = 0, vip_enabled = 0, max_vip = 0 WHERE key = 'basic' AND cabins_enabled IS NULL").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 1, max_cabins = 4, vip_enabled = 1, max_vip = 2 WHERE key = 'pro' AND (cabins_enabled IS NULL OR max_cabins = 0)").catch(() => { });
      await query("UPDATE saas_plans SET tables_enabled = 1, cabins_enabled = 1, max_cabins = 9999, vip_enabled = 1, max_vip = 9999 WHERE key = 'enterprise' AND (cabins_enabled IS NULL OR max_cabins = 0)").catch(() => { });
    }

    // Auto-seed industry specific plans (Hotel & Cinema) if not present
    try {
      const existingPlanRows = await query('SELECT key FROM saas_plans');
      const existingPlanKeys = (existingPlanRows || []).map(p => (p.key || '').toLowerCase());

      // Update legacy plans with industry = 'restaurant'
      await query("UPDATE saas_plans SET industry = 'restaurant' WHERE industry IS NULL OR industry = '' OR key IN ('basic', 'pro', 'enterprise')").catch(() => { });

      // Seed Hotel Plans
      if (!existingPlanKeys.includes('hotel_basic')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_rooms, max_dishes, max_categories, max_combos, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, custom_domain_enabled, amenities_booking_enabled, watermark_removal_enabled)
          VALUES ('hotel_basic', 'Hotel Basic (Room Directory)', 999, 1999, '🏨 BASIC', 'In-Room Digital Menu Viewing & Hotel Amenities', 'hotel', 20, 50, 10, 5, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0)
        `);
      }
      if (!existingPlanKeys.includes('hotel_pro')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_rooms, max_dishes, max_categories, max_combos, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, custom_domain_enabled, amenities_booking_enabled, watermark_removal_enabled)
          VALUES ('hotel_pro', 'Hotel Pro (In-Room QR Dining)', 1999, 3499, '👑 PRO', 'In-Room QR Ordering + Room Service Pantry Dispatch', 'hotel', 60, 500, 50, 20, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0)
        `);
      }
      if (!existingPlanKeys.includes('hotel_enterprise')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_rooms, max_dishes, max_categories, max_combos, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, custom_domain_enabled, amenities_booking_enabled, watermark_removal_enabled)
          VALUES ('hotel_enterprise', 'Hotel Enterprise (Resort & Dining)', 3499, 5999, '🚀 ENTERPRISE', 'Unlimited Rooms + In-House Restaurant Dining + Butler Service', 'hotel', 9999, 9999, 9999, 9999, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0)
        `);
      }

      // Seed Cinema Plans (Call Staff / Seat Assistance defaults to 0/OFF for all Cinema tiers until enabled by SuperAdmin)
      if (!existingPlanKeys.includes('cinema_basic')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_screens, max_seats, max_dishes, max_categories, max_combos, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, gst_invoice_enabled, custom_domain_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, watermark_removal_enabled)
          VALUES ('cinema_basic', 'Cinema Basic (Digital Canteen)', 1499, 2499, '🎬 BASIC', 'Digital Concessions Menu Board & QR Viewing', 'cinema', 1, 200, 50, 10, 5, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)
        `);
      }
      if (!existingPlanKeys.includes('cinema_pro')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_screens, max_seats, max_dishes, max_categories, max_combos, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, custom_domain_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, watermark_removal_enabled)
          VALUES ('cinema_pro', 'Cinema Pro (In-Seat Ordering)', 2999, 4999, '👑 PRO', 'In-Seat QR Ordering + Concessions Runner Dispatch', 'cinema', 3, 800, 500, 50, 20, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0)
        `);
      }
      if (!existingPlanKeys.includes('cinema_enterprise')) {
        await query(`
          INSERT INTO saas_plans (key, name, price, original_price, badge, description, industry, max_screens, max_seats, direct_ordering_enabled, whatsapp_enabled, whatsapp_ordering_enabled, google_reviews_enabled, ai_review_enabled, kds_enabled, bluetooth_kot_enabled, dual_printer_enabled, custom_domain_enabled, seat_runner_dispatch_enabled, interval_rush_mode_enabled, seat_assistance_enabled, max_dishes, max_categories, max_combos, watermark_removal_enabled)
          VALUES ('cinema_enterprise', 'Cinema Enterprise (Multiplex)', 4999, 7999, '🚀 ENTERPRISE', 'Unlimited Screens & Multiplex Scale Concessions Delivery', 'cinema', 9999, 9999, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 9999, 9999, 9999, 0)
        `);
      }

      const saMigRows = await query("SELECT value FROM system_settings WHERE key = 'migration_cinema_seat_assistance_default_0_v1' LIMIT 1").catch(() => []);
      if (!saMigRows || saMigRows.length === 0) {
        await query("UPDATE saas_plans SET seat_assistance_enabled = 0 WHERE industry = 'cinema' OR LOWER(key) LIKE 'cinema_%'").catch(() => { });
        await query("INSERT INTO system_settings (key, value) VALUES ('migration_cinema_seat_assistance_default_0_v1', '1') ON CONFLICT (key) DO NOTHING").catch(() => { });
      }

      // One-time migration: legacy schemas defaulted watermark_removal_enabled to 1, hiding TouchQR branding everywhere.
      // Reset existing rows once so TouchQR branding is visible by default until SuperAdmin explicitly enables removal per plan.
      const wmMigRows = await query("SELECT value FROM system_settings WHERE key = 'migration_watermark_removal_default_0_v1' LIMIT 1").catch(() => []);
      if (!wmMigRows || wmMigRows.length === 0) {
        await query('UPDATE saas_plans SET watermark_removal_enabled = 0').catch(() => { });
        await query("INSERT INTO system_settings (key, value) VALUES ('migration_watermark_removal_default_0_v1', '1') ON CONFLICT (key) DO NOTHING").catch(() => { });
      }
    } catch (seedPlanErr) {
      console.warn('Auto-seed industry plans notice:', seedPlanErr.message);
    }

    // Auto-sync missing subscription records for existing restaurants.
    try {
      const restosWithoutSub = await query(`
        SELECT r.id, r.name, r.plan_tier, r.trial_started_at, r.trial_ends_at 
        FROM restaurants r 
        LEFT JOIN subscriptions s ON r.id = s.restaurant_id 
        WHERE s.id IS NULL
      `);

      if (restosWithoutSub && restosWithoutSub.length > 0) {
        const plans = await query("SELECT id, key, price FROM saas_plans");
        const planMap = {};
        (plans || []).forEach(p => { planMap[p.key] = p; });

        const now = new Date();
        const defaultTrialEnd = new Date(now.getTime() + 16 * 86400 * 1000);

        for (const r of restosWithoutSub) {
          const tier = r.plan_tier || 'pro';
          const p = planMap[tier] || planMap['pro'] || { id: 2, price: 999 };

          const tStart = r.trial_started_at ? new Date(r.trial_started_at) : now;
          const tEnd = r.trial_ends_at ? new Date(r.trial_ends_at) : defaultTrialEnd;

          await query(`
            INSERT INTO subscriptions (
              restaurant_id, plan_id, gateway, status, amount, currency, billing_cycle,
              trial_start, trial_end, current_period_start, current_period_end
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          `, [
            r.id,
            p.id,
            'none',
            'trialing',
            p.price,
            'INR',
            'monthly',
            tStart.toISOString(),
            tEnd.toISOString(),
            tStart.toISOString(),
            tEnd.toISOString()
          ]);
          console.log(`✅ Synced missing subscriptions record for restaurant ID ${r.id} (${r.name || 'Resto'})`);
        }
      }
    } catch (e) {
      console.warn('Subscription auto-sync notice:', e.message);
    }
  } catch (err) {
    console.warn('SaaS plan seeding notice:', err.message);
  }

  // Ensure Master Super Admin user exists (Platform Administrator, not a restaurant tenant)
  const isProductionEnv = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production' || !!process.env.VERCEL;
  const superCheck = await query('SELECT COUNT(*) as count FROM admins WHERE username = $1 OR role = $2', ['superadmin', 'superadmin']);
  const superCount = parseInt(superCheck[0]?.count || 0, 10);
  if (superCount === 0) {
    if (isProductionEnv) {
      const bootstrapPassword = process.env.SUPERADMIN_BOOTSTRAP_PASSWORD || process.env.INITIAL_SUPERADMIN_PASSWORD;
      if (bootstrapPassword && bootstrapPassword.trim().length >= 8) {
        const salt = await bcrypt.genSalt(10);
        const hash = await bcrypt.hash(bootstrapPassword.trim(), salt);
        const adminUsername = (process.env.SUPERADMIN_BOOTSTRAP_USERNAME || 'superadmin').trim();
        await query('INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4)', [null, adminUsername, hash, 'superadmin']);
        console.log(`👑 Initial Super Admin account provisioned securely via bootstrap secret (username: ${adminUsername})`);
      } else {
        console.log('🔒 Production mode: hardcoded default Super Admin credentials seeding skipped. Use secure bootstrap utility to initialize.');
      }
    } else {
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash('superadmin123', salt);
      await query('INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4)', [null, 'superadmin', hash, 'superadmin']);
      console.log('👑 Created Master Super Admin account: superadmin / superadmin123');
    }
  }

  // Demo menu and sample combos: ONLY when demo tenant was explicitly seeded and primaryRestoId is present
  if (shouldSeedDemoTenant && primaryRestoId) {
    const catCheck = await query('SELECT COUNT(*) as count FROM categories WHERE restaurant_id = $1', [primaryRestoId]);
    const count = parseInt(catCheck[0]?.count || 0, 10);

    if (count === 0) {
      console.log('Seeding demo menu data for TouchQR demo tenant...');
      try {
        await query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE restaurant_id = $1)', [primaryRestoId]);
        await query('DELETE FROM orders WHERE restaurant_id = $1', [primaryRestoId]);
        await query('DELETE FROM dishes WHERE restaurant_id = $1', [primaryRestoId]);
        await query('DELETE FROM categories WHERE restaurant_id = $1', [primaryRestoId]);
      } catch (e) {
        console.warn('Seeding cleanup notice:', e.message);
      }

      const jsonPath = path.resolve('server/exported_menu_data.json');
      if (fs.existsSync(jsonPath)) {
        const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        const catIdMap = {};

        for (const cat of data.categories) {
          const res = await query(
            'INSERT INTO categories (restaurant_id, name, name_hi, image, sort_order) VALUES ($1, $2, $3, $4, $5) RETURNING id',
            [primaryRestoId, cat.name, cat.name_hi || '', null, cat.sort_order || 0]
          );
          const newId = res[0]?.id || res.lastInsertRowid;
          catIdMap[cat.id] = newId;
        }

        for (const d of data.dishes) {
          const newCatId = catIdMap[d.category_id];
          try {
            await query(
              `INSERT INTO dishes (
                restaurant_id, category_id, name, name_hi, description, description_hi, image, price, price_half,
                portion, portion_half_label, portion_full_label, badge, ingredients, taste_profile, available
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
              [
                primaryRestoId, newCatId, d.name, d.name_hi || '', d.description || '', d.description_hi || '', null, d.price, d.price_half || null,
                d.portion || '', d.portion_half_label || '', d.portion_full_label || '', d.badge || '', d.ingredients || '', d.taste_profile || '', d.available !== false ? 1 : 0
              ]
            );
          } catch (e) {
            console.warn('Skipping existing dish:', d.name);
          }
        }
        console.log(`Seeded ${data.categories.length} categories and ${data.dishes.length} dishes for TouchQR demo tenant.`);
      }
    }

    // Ensure a demo admin user exists for demo tenant
    const adminCheck = await query('SELECT COUNT(*) as count FROM admins WHERE username = $1 AND restaurant_id = $2', ['admin', primaryRestoId]);
    const adminCount = parseInt(adminCheck[0]?.count || 0, 10);
    if (adminCount === 0) {
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash('admin123', salt);
      await query('INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4)', [primaryRestoId, 'admin', hash, 'restaurant_admin']);
      console.log('🔐 Created demo restaurant admin account: admin / admin123');
    }

    // Seed default sample Combos if empty
    try {
      const comboCheck = await query('SELECT COUNT(*) as count FROM combos WHERE restaurant_id = $1', [primaryRestoId]);
      const comboCount = parseInt(comboCheck[0]?.count || 0, 10);
      if (comboCount === 0) {
        const sampleItems1 = JSON.stringify([
          { dish_id: 24, dish_name: "Aloo Tikki Chaat", qty: 1, portion: "full", original_price: 60 },
          { dish_id: 31, dish_name: "Paneer Pakoda", qty: 1, portion: "full", original_price: 90 },
          { dish_id: 28, dish_name: "Kachori", qty: 2, portion: "full", original_price: 30 }
        ]);
        const sampleItems2 = JSON.stringify([
          { dish_id: 32, dish_name: "Steam Momo", qty: 1, portion: "full", original_price: 70 },
          { dish_id: 29, dish_name: "Bread Pakoda", qty: 2, portion: "full", original_price: 50 }
        ]);
        await query(`
          INSERT INTO combos (restaurant_id, name, description, price, image, items, badge, available, sort_order)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `, [
          primaryRestoId,
          'TouchQR Demo Snacks Combo',
          'Complete evening snacks platter with Aloo Tikki, Paneer Pakoda & 2x Kachoris',
          149,
          'https://images.unsplash.com/photo-1617692855027-33b14f061079?w=600&auto=format&fit=crop&q=80',
          sampleItems1,
          '⭐ Bestseller',
          1,
          1
        ]);
        await query(`
          INSERT INTO combos (restaurant_id, name, description, price, image, items, badge, available, sort_order)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `, [
          primaryRestoId,
          '☕ Evening Snack Combo',
          'Tasty Momo & Bread Pakoda combo deal',
          99,
          'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=600&auto=format&fit=crop&q=80',
          sampleItems2,
          '💰 Value Deal',
          1,
          2
        ]);
        console.log('🛒 Seeded default sample Combo Deals into combos table');
      }

      // Clean up default logo image references so dishes & categories without custom photos stay clean (NULL)
      await query("UPDATE categories SET image = NULL WHERE image = '/uploads/logo.jpg' AND restaurant_id = $1", [primaryRestoId]);
      await query("UPDATE dishes SET image = NULL WHERE image = '/uploads/logo.jpg' AND restaurant_id = $1", [primaryRestoId]);
      await query("UPDATE combos SET image = NULL WHERE image = '/uploads/logo.jpg' AND restaurant_id = $1", [primaryRestoId]);
    } catch (err) {
      console.warn('Combo seeding notice:', err.message);
    }
  }
}

let initDbPromise = null;

let sqliteAccessQueue = Promise.resolve();
const sqliteTxContext = new AsyncLocalStorage();
let activeSqliteTxToken = null;
let sqliteSavepointSeq = 0;

function enqueueSqliteExclusive(fn) {
  const prev = sqliteAccessQueue;
  let release;
  const next = new Promise(resolve => { release = resolve; });
  sqliteAccessQueue = prev.then(() => next, () => next);
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  }, async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}

function executeSqliteQuerySync(text, params = []) {
  let sql = text;
  // Strip PostgreSQL typecasts (e.g. ::text, ::boolean, ::int, ::bigint)
  sql = sql.replace(/::[a-zA-Z_]+/g, '');
  // Strip PostgreSQL row-level locking clauses (e.g. FOR UPDATE, FOR SHARE, FOR NO KEY UPDATE, SKIP LOCKED)
  sql = sql.replace(/\s+FOR\s+(UPDATE|NO\s+KEY\s+UPDATE|SHARE|KEY\s+SHARE)(\s+OF\s+[a-zA-Z0-9_,\s]+)?(\s+(NOWAIT|SKIP\s+LOCKED))?/gi, '');

  // Convert booleans to 1 or 0 for SQLite
  const sanitizedParams = params.map(p => (typeof p === 'boolean' ? (p ? 1 : 0) : p));

  // Convert numbered $1, $2 placeholders to SQLite ? while mapping exact positional values
  const reorderedParams = [];
  sql = sql.replace(/\$(\d+)/g, (_, num) => {
    const idx = parseInt(num, 10) - 1;
    reorderedParams.push(sanitizedParams[idx]);
    return '?';
  });

  const upperSql = sql.trim().toUpperCase();
  const isQueryReturning = upperSql.includes('RETURNING');
  const isSelectOrWith = upperSql.startsWith('SELECT') || upperSql.startsWith('WITH') || upperSql.startsWith('PRAGMA');

  if (isSelectOrWith || isQueryReturning) {
    const stmt = sqliteDb.prepare(sql);
    return stmt.all(reorderedParams);
  } else {
    const stmt = sqliteDb.prepare(sql);
    return stmt.run(reorderedParams);
  }
}

async function query(text, params = []) {
  if (!isDbInitialized || (!pgPool && !sqliteDb)) {
    if (!initDbPromise) {
      initDbPromise = initDb().catch(err => {
        initDbPromise = null;
        throw err;
      });
    }
    await initDbPromise;
  }

  if (dbType === 'postgres' && pgPool) {
    const res = await pgPool.query(text, params);
    return res.rows;
  } else if (sqliteDb) {
    const ctxToken = sqliteTxContext.getStore();
    if (activeSqliteTxToken && ctxToken === activeSqliteTxToken) {
      return executeSqliteQuerySync(text, params);
    }
    return enqueueSqliteExclusive(() => executeSqliteQuerySync(text, params));
  } else {
    throw new Error('Database connection not initialized');
  }
}

async function logAudit(restaurantId, actorRole, action, details) {
  try {
    await query(
      'INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, $2, $3, $4)',
      [restaurantId || null, actorRole, action, details]
    );
  } catch (e) {
    if (e.code === '23505' && String(e.constraint).includes('audit_logs_pkey') && pgPool) {
      try {
        await query("SELECT setval('audit_logs_id_seq', (SELECT COALESCE(MAX(id), 1) + 1 FROM audit_logs))");
        await query(
          'INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, $2, $3, $4)',
          [restaurantId || null, actorRole, action, details]
        );
        return;
      } catch (retryErr) {
        console.error('Audit log sequence recovery retry error:', retryErr.message);
      }
    }
    console.error('Audit log error:', e.message);
  }
}

const compactionLocks = new Set();

async function runAutoDataSummarization(daysOld = 30, targetRestaurantId = null) {
  const parsedDaysOld = Number(daysOld);
  if (!Number.isInteger(parsedDaysOld) || parsedDaysOld < 1 || parsedDaysOld > 3650) {
    throw new Error('Invalid daysOld parameter: must be an integer between 1 and 3650');
  }
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - parsedDaysOld);
  const cutoffDateStr = formatAnalyticsLocalDate(cutoffDate);

  let tenantIds = [];
  if (targetRestaurantId) {
    tenantIds = [targetRestaurantId];
  } else {
    const tenantRows = await query('SELECT DISTINCT restaurant_id FROM orders WHERE restaurant_id IS NOT NULL ORDER BY restaurant_id ASC');
    tenantIds = (tenantRows || []).map(r => r.restaurant_id).filter(Boolean);
  }

  if (tenantIds.length === 0) {
    return { summarized_days: 0, purged_orders: 0, message: 'No orders found to summarize' };
  }

  let summarizedDaysCount = 0;
  let purgedOrdersCount = 0;

  for (const restoId of tenantIds) {
    const lockKey = `resto_${restoId}`;
    if (compactionLocks.has(lockKey)) {
      if (targetRestaurantId) {
        return { summarized_days: 0, purged_orders: 0, message: 'Compaction already in progress for this tenant' };
      }
      continue;
    }
    compactionLocks.add(lockKey);
    let tenantResult = { summarizedDays: 0, purgedOrders: 0 };
    try {
      tenantResult = await withTransaction(async (txQuery) => {
        if (dbType === 'postgres') {
          await txQuery('SELECT pg_advisory_xact_lock(hashtext($1))', [`compact_${restoId}`]);
        }
        const lockSuffix = dbType === 'postgres' ? ' FOR UPDATE' : '';
        const tenantOrders = await txQuery(
          `SELECT * FROM orders WHERE restaurant_id = $1 ORDER BY created_at ASC${lockSuffix}`,
          [restoId]
        );
        if (!tenantOrders || tenantOrders.length === 0) {
          return { summarizedDays: 0, purgedOrders: 0 };
        }

        const grouped = {};
        const invalidOrderIds = [];

        for (const o of tenantOrders) {
          const parsedDate = parseAnalyticsSafeDate(o.created_at);
          const dStr = parsedDate ? formatAnalyticsLocalDate(parsedDate) : '';
          if (!dStr || dStr > cutoffDateStr) {
            continue; // Only process orders on or before the cutoff date
          }

          // Exclude cancelled, rejected, and unpaid awaiting_pg orders from sales summaries
          const st = String(o.status || '').toLowerCase();
          const pStat = String(o.payment_status || '').toLowerCase();
          const isSettledOrd = o.is_settled === 1 || o.is_settled === true || o.is_settled === '1';
          if (st === 'rejected' || st === 'cancelled' || (pStat === 'awaiting_pg' && !isSettledOrd)) {
            invalidOrderIds.push(o.id);
            continue;
          }
          // Protect active unsettled orders from accidental cleanup during DB optimization
          const isExplicitUnpaidStat = ['awaiting_pg', 'awaiting_verification', 'pay_at_seat'].includes(pStat);
          const isSettledOrCompleted = isSettledOrd || pStat === 'paid' || (!isExplicitUnpaidStat && st === 'completed');
          if (!isSettledOrCompleted) {
            continue;
          }

          const key = `${restoId}_${dStr}`;
          if (!grouped[key]) {
            grouped[key] = {
              restaurant_id: restoId,
              summary_date: dStr,
              total_sales: 0,
              total_orders: 0,
              itemsMap: {},
              paymentMethods: { upi: 0, cash: 0, card: 0, other: 0 },
              orderIds: []
            };
          }

          const orderAmt = Number(o.total_amount) || 0;
          grouped[key].total_sales += orderAmt;
          grouped[key].total_orders += 1;
          grouped[key].orderIds.push(o.id);

          const pMethod = String(o.payment_method || 'cash').toLowerCase();
          if (pMethod.includes('upi') || pMethod.includes('online') || pMethod.includes('paytm') || pMethod.includes('gpay') || pMethod.includes('phonepe')) {
            grouped[key].paymentMethods.upi += orderAmt;
          } else if (pMethod.includes('card')) {
            grouped[key].paymentMethods.card += orderAmt;
          } else if (pMethod.includes('cashfree') || pMethod.includes('gateway') || pMethod.includes('razorpay')) {
            grouped[key].paymentMethods.other += orderAmt;
          } else if (pMethod.includes('cash')) {
            grouped[key].paymentMethods.cash += orderAmt;
          } else {
            grouped[key].paymentMethods.other += orderAmt;
          }

          const itemsList = parseJsonItems(o.items);
          for (const item of itemsList) {
            const rawName = String(item.name || item.dish_name || item.title || '').trim();
            const name = rawName || null;
            const qtyVal = item.quantity ?? item.qty ?? item.count;
            const qty = (qtyVal !== undefined && qtyVal !== null) ? (Number(qtyVal) || 0) : 1;
            const price = Number(item.price) || 0;
            const lineTotal = price * qty;
            const rawDishId = extractRawDishId(item);
            const dishId = (rawDishId !== null && rawDishId !== undefined && String(rawDishId).trim() !== '') ? rawDishId : null;
            const mapKey = dishId !== null
              ? (String(dishId).trim().startsWith('combo:') ? String(dishId).trim() : `id:${String(dishId).trim()}`)
              : (rawName ? `name:${rawName.toLowerCase()}` : `unknown:${Object.keys(grouped[key].itemsMap).length + 1}`);

            if (!grouped[key].itemsMap[mapKey]) {
              grouped[key].itemsMap[mapKey] = { dish_id: dishId, name, quantity: 0, revenue: 0 };
            } else if (!grouped[key].itemsMap[mapKey].name && name) {
              grouped[key].itemsMap[mapKey].name = name;
            }
            grouped[key].itemsMap[mapKey].quantity += qty;
            grouped[key].itemsMap[mapKey].revenue += lineTotal;
          }
        }

        let txDays = 0;
        let txPurged = 0;

        for (const key in grouped) {
          const summary = grouped[key];
          // Claim source orders inside this transaction so only owned rows contribute
          const claimedIds = [];
          for (const oid of summary.orderIds) {
            const delRows = await txQuery('DELETE FROM orders WHERE id = $1 RETURNING id', [oid]);
            if (Array.isArray(delRows) && delRows.length > 0) {
              claimedIds.push(oid);
            }
          }
          if (claimedIds.length === 0) {
            continue;
          }

          const existingRows = await txQuery(
            `SELECT * FROM daily_sales_summaries WHERE restaurant_id = $1 AND summary_date = $2${lockSuffix}`,
            [summary.restaurant_id, summary.summary_date]
          );

          let finalSales = summary.total_sales;
          let finalOrders = summary.total_orders;
          // Deep-clone item entries so any transaction retry starts cleanly from original item values
          let finalItemsMap = Object.fromEntries(
            Object.entries(summary.itemsMap).map(([k, v]) => [k, { ...v }])
          );
          let finalPaymentMethods = { ...summary.paymentMethods };

          if (existingRows && existingRows.length > 0) {
            const exist = existingRows[0];
            finalSales += Number(exist.total_sales) || 0;
            finalOrders += Number(exist.total_orders) || 0;

            const existingItems = parseJsonItems(exist.items_summary || exist.top_dishes_summary);
            for (const ei of existingItems) {
              const rawEName = String(ei.name || ei.dish_name || ei.title || '').trim();
              const eName = rawEName || null;
              const rawEQty = ei.quantity ?? ei.qty ?? ei.count;
              const eQty = (rawEQty !== undefined && rawEQty !== null) ? (Number(rawEQty) || 0) : 0;
              const eRev = Number(ei.revenue || 0);
              const eRawId = extractRawDishId(ei);
              const eDishId = (eRawId !== null && eRawId !== undefined && String(eRawId).trim() !== '') ? eRawId : null;
              const eKey = eDishId !== null
                ? (String(eDishId).trim().startsWith('combo:') ? String(eDishId).trim() : `id:${String(eDishId).trim()}`)
                : (rawEName ? `name:${rawEName.toLowerCase()}` : `unknown:${Object.keys(finalItemsMap).length + 1}`);
              if (!finalItemsMap[eKey]) {
                finalItemsMap[eKey] = { dish_id: eDishId, name: eName, quantity: 0, revenue: 0 };
              } else if (!finalItemsMap[eKey].name && eName) {
                finalItemsMap[eKey].name = eName;
              }
              finalItemsMap[eKey].quantity += eQty;
              finalItemsMap[eKey].revenue += eRev;
            }

            let existPayments = {};
            try {
              if (exist.payment_methods_summary) {
                existPayments = typeof exist.payment_methods_summary === 'string' ? JSON.parse(exist.payment_methods_summary) : exist.payment_methods_summary;
              }
            } catch (e) { }

            finalPaymentMethods.upi += extractPaymentSummaryEntry(existPayments, 'upi').amount;
            finalPaymentMethods.cash += extractPaymentSummaryEntry(existPayments, 'cash').amount;
            finalPaymentMethods.card += extractPaymentSummaryEntry(existPayments, 'card').amount;
            finalPaymentMethods.other += extractPaymentSummaryEntry(existPayments, 'other').amount;
          }

          const allItemsList = Object.values(finalItemsMap);
          const topDishesList = [...allItemsList].sort((a, b) => b.quantity - a.quantity).slice(0, 10).map(d => ({ name: d.name || 'Item', qty: d.quantity, revenue: d.revenue }));
          const itemsSummaryJson = JSON.stringify(allItemsList);
          const topDishesJson = JSON.stringify(topDishesList);
          const paymentMethodsJson = JSON.stringify(finalPaymentMethods);

          if (dbType === 'postgres') {
            await txQuery(`
              INSERT INTO daily_sales_summaries (restaurant_id, summary_date, total_sales, total_orders, top_dishes_summary, items_summary, payment_methods_summary)
              VALUES ($1, $2, $3, $4, $5, $6, $7)
              ON CONFLICT (restaurant_id, summary_date)
              DO UPDATE SET total_sales = EXCLUDED.total_sales,
                            total_orders = EXCLUDED.total_orders,
                            top_dishes_summary = EXCLUDED.top_dishes_summary,
                            items_summary = EXCLUDED.items_summary,
                            payment_methods_summary = EXCLUDED.payment_methods_summary
            `, [summary.restaurant_id, summary.summary_date, finalSales, finalOrders, topDishesJson, itemsSummaryJson, paymentMethodsJson]);
          } else {
            if (existingRows && existingRows.length > 0) {
              await txQuery(`
                UPDATE daily_sales_summaries
                SET total_sales = $1, total_orders = $2, top_dishes_summary = $3, items_summary = $4, payment_methods_summary = $5
                WHERE restaurant_id = $6 AND summary_date = $7
              `, [finalSales, finalOrders, topDishesJson, itemsSummaryJson, paymentMethodsJson, summary.restaurant_id, summary.summary_date]);
            } else {
              await txQuery(`
                INSERT INTO daily_sales_summaries (restaurant_id, summary_date, total_sales, total_orders, top_dishes_summary, items_summary, payment_methods_summary)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
              `, [summary.restaurant_id, summary.summary_date, finalSales, finalOrders, topDishesJson, itemsSummaryJson, paymentMethodsJson]);
            }
          }

          txPurged += claimedIds.length;
          txDays += 1;
        }

        for (const invId of invalidOrderIds) {
          const delInv = await txQuery('DELETE FROM orders WHERE id = $1 RETURNING id', [invId]);
          if (Array.isArray(delInv) && delInv.length > 0) {
            txPurged += 1;
          }
        }

        return { summarizedDays: txDays, purgedOrders: txPurged };
      });
    } catch (err) {
      console.error('Data Summarization Engine Error:', err);
      throw err;
    } finally {
      compactionLocks.delete(lockKey);
    }

    summarizedDaysCount += tenantResult.summarizedDays;
    purgedOrdersCount += tenantResult.purgedOrders;
  }

  if (targetRestaurantId) {
    await logAudit(targetRestaurantId, 'SYSTEM', 'AUTO_SUMMARIZATION', `Summarized ${summarizedDaysCount} days, purged ${purgedOrdersCount} old individual orders older than ${daysOld} days`);
  }

  return {
    summarized_days: summarizedDaysCount,
    purged_orders: purgedOrdersCount,
    message: `Successfully summarized ${summarizedDaysCount} days and compressed ${purgedOrdersCount} individual order records into daily rollups!`
  };
}

async function withTransaction(callback, options = {}) {
  const rawMaxRetries = (options && options.maxRetries !== undefined) ? options.maxRetries : 3;
  if (typeof rawMaxRetries !== 'number' || !Number.isInteger(rawMaxRetries) || rawMaxRetries < 1) {
    throw new TypeError(`withTransaction invalid maxRetries: expected a finite positive integer, got ${String(rawMaxRetries)}`);
  }

  if (dbType === 'postgres') {
    const maxAttempts = rawMaxRetries;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const client = await pgPool.connect();
      let retryDelayMs = 0;
      try {
        await client.query(options && options.readOnlyRepeatable
          ? 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'
          : 'BEGIN');
        const txQuery = async (text, params = []) => {
          const res = await client.query(text, params);
          return res.rows;
        };
        const result = await callback(txQuery);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) { }
        const isRetryablePgConflict = err && (err.code === '40P01' || err.code === '40001');
        if (isRetryablePgConflict && attempt < maxAttempts) {
          retryDelayMs = 15 + Math.floor(Math.random() * 35);
        } else {
          throw err;
        }
      } finally {
        client.release();
      }
      if (retryDelayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, retryDelayMs));
      }
    }
  } else {
    const currentCtx = sqliteTxContext.getStore();
    if (activeSqliteTxToken && currentCtx === activeSqliteTxToken) {
      const spName = `nested_sp_${++sqliteSavepointSeq}`;
      sqliteDb.exec(`SAVEPOINT ${spName}`);
      try {
        const result = await callback(query);
        sqliteDb.exec(`RELEASE SAVEPOINT ${spName}`);
        return result;
      } catch (err) {
        try { sqliteDb.exec(`ROLLBACK TO SAVEPOINT ${spName}`); } catch (_) { }
        try { sqliteDb.exec(`RELEASE SAVEPOINT ${spName}`); } catch (_) { }
        throw err;
      }
    }

    return enqueueSqliteExclusive(async () => {
      const myToken = Symbol('sqlite_tx');
      activeSqliteTxToken = myToken;
      sqliteDb.exec('BEGIN TRANSACTION');
      try {
        const result = await sqliteTxContext.run(myToken, () => callback(query));
        sqliteDb.exec('COMMIT');
        return result;
      } catch (err) {
        try { sqliteDb.exec('ROLLBACK'); } catch (_) { }
        throw err;
      } finally {
        activeSqliteTxToken = null;
      }
    });
  }
}

export async function saveImageToDb(filename, mimeType, bufferData) {
  try {
    const base64Str = bufferData.toString('base64');
    if (dbType === 'postgres' || pgPool) {
      await query(
        `INSERT INTO stored_images (filename, mime_type, storage_provider, data)
         VALUES ($1, $2, 'local', $3)
         ON CONFLICT (filename) DO UPDATE SET data = EXCLUDED.data, mime_type = EXCLUDED.mime_type, storage_provider = 'local'`,
        [filename, mimeType, base64Str]
      );
    } else {
      await query(
        `INSERT INTO stored_images (filename, mime_type, storage_provider, data)
         VALUES ($1, $2, 'local', $3)
         ON CONFLICT(filename) DO UPDATE SET data = excluded.data, mime_type = excluded.mime_type, storage_provider = 'local'`,
        [filename, mimeType, base64Str]
      );
    }
  } catch (err) {
    console.error('Failed to save image to DB:', err.message);
  }
}

function resolveHashedR2CachePath(identifier) {
  if (!identifier) return null;
  const cleanKey = String(identifier).replace(/^\/+/, '').split('?')[0];
  if (!cleanKey) return null;
  const ext = path.extname(cleanKey).toLowerCase() || '.webp';
  const cacheDir = process.env.VERCEL ? '/tmp/r2-cache' : path.resolve('public/uploads/r2-cache');
  const safeHash = crypto.createHash('sha256').update(cleanKey).digest('hex');
  return path.join(cacheDir, `${safeHash}${ext}`);
}

function escapeSqlLikePattern(val) {
  return String(val || '').replace(/[\\%_]/g, '\\$&');
}

export function purgeLocalR2DiskCache(identifier) {
  if (!identifier) return;
  try {
    const hashedPath = resolveHashedR2CachePath(identifier);
    if (hashedPath && fs.existsSync(hashedPath)) {
      fs.unlinkSync(hashedPath);
      console.log('[CACHE PURGE SUCCESS] Deleted local R2 disk cache file:', hashedPath);
    }
    const baseName = path.basename(identifier);
    const cacheDir = process.env.VERCEL ? '/tmp/r2-cache' : path.resolve('public/uploads/r2-cache');
    const legacyCachePath = path.resolve(cacheDir, baseName);
    if (legacyCachePath && legacyCachePath !== hashedPath && fs.existsSync(legacyCachePath)) {
      fs.unlinkSync(legacyCachePath);
      console.log('[CACHE PURGE SUCCESS] Deleted legacy R2 disk cache file:', legacyCachePath);
    }
  } catch (err) {
    console.warn('Notice purging local R2 disk cache:', err.message);
  }
}

export async function saveR2ImageToDb(filename, mimeType, imageKey, imageUrl, restaurantId, buffer = null) {
  try {
    if (!restaurantId && restaurantId !== null && (!imageKey || !imageKey.startsWith('superadmin/'))) {
      throw new Error('restaurantId is required for saving R2 image metadata');
    }

    const base64Data = buffer ? (Buffer.isBuffer(buffer) ? buffer.toString('base64') : buffer) : null;

    if (filename) purgeLocalR2DiskCache(filename);
    if (imageKey) purgeLocalR2DiskCache(imageKey);

    // Replace any prior SuperAdmin master logo row so DB fallback never serves a stale row
    if (imageKey && imageKey.startsWith('superadmin/branding/')) {
      await query("DELETE FROM stored_images WHERE image_key LIKE 'superadmin/branding/%'").catch(() => { });
    }

    const hasR2 = Boolean(process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && !process.env.R2_ACCESS_KEY_ID.includes('your_'));
    const provider = hasR2 ? 'r2' : 'database';

    if (dbType === 'postgres' || pgPool) {
      await query(
        `INSERT INTO stored_images (filename, mime_type, storage_provider, image_key, image_url, restaurant_id, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (filename) DO UPDATE SET
           mime_type = EXCLUDED.mime_type,
           storage_provider = EXCLUDED.storage_provider,
           image_key = EXCLUDED.image_key,
           image_url = EXCLUDED.image_url,
           restaurant_id = EXCLUDED.restaurant_id,
           data = COALESCE(EXCLUDED.data, stored_images.data)`,
        [filename, mimeType, provider, imageKey, imageUrl, restaurantId, base64Data]
      );
    } else {
      await query(
        `INSERT INTO stored_images (filename, mime_type, storage_provider, image_key, image_url, restaurant_id, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT(filename) DO UPDATE SET
           mime_type = excluded.mime_type,
           storage_provider = excluded.storage_provider,
           image_key = excluded.image_key,
           image_url = excluded.image_url,
           restaurant_id = excluded.restaurant_id,
           data = COALESCE(excluded.data, stored_images.data)`,
        [filename, mimeType, provider, imageKey, imageUrl, restaurantId, base64Data]
      );
    }
  } catch (err) {
    console.error('Failed to save R2 image metadata to DB:', err.message);
  }
}

export async function getImageRecordFromDb(identifier) {
  if (!identifier) return null;
  const cleanId = String(identifier).trim();
  if (!cleanId) return null;
  const useSuffix = cleanId.length >= 5;
  const suffixPattern = useSuffix ? `%/${escapeSqlLikePattern(cleanId)}` : null;
  try {
    const rows = useSuffix
      ? await query(
        `SELECT filename, mime_type, data, storage_provider, image_key, image_url, restaurant_id
         FROM stored_images
         WHERE filename = $1 OR image_key = $1 OR image_url = $1 OR image_key LIKE $2 ESCAPE '\\' OR image_url LIKE $2 ESCAPE '\\'
         ORDER BY created_at DESC`,
        [cleanId, suffixPattern]
      )
      : await query(
        `SELECT filename, mime_type, data, storage_provider, image_key, image_url, restaurant_id
         FROM stored_images
         WHERE filename = $1 OR image_key = $1 OR image_url = $1
         ORDER BY created_at DESC`,
        [cleanId]
      );
    if (rows && rows.length > 0) {
      return rows[0];
    }
  } catch (err) {
    console.error('Failed to get image record from DB:', err.message);
  }
  return null;
}

export async function deleteImageRecordFromDb(identifier, restaurantId = null) {
  if (!identifier) return;
  const cleanId = String(identifier).trim();
  if (!cleanId) return;
  const useSuffix = cleanId.length >= 5;
  const suffixPattern = useSuffix ? `%/${escapeSqlLikePattern(cleanId)}` : null;
  const hasTenantScope = restaurantId !== null && restaurantId !== undefined && Number.isInteger(Number(restaurantId)) && Number(restaurantId) > 0;
  try {
    purgeLocalR2DiskCache(cleanId);
    if (hasTenantScope) {
      if (useSuffix) {
        await query(
          `DELETE FROM stored_images
           WHERE (filename = $1 OR image_key = $1 OR image_url = $1 OR image_key LIKE $3 ESCAPE '\\' OR image_url LIKE $3 ESCAPE '\\')
             AND restaurant_id = $2`,
          [cleanId, Number(restaurantId), suffixPattern]
        );
      } else {
        await query(
          `DELETE FROM stored_images
           WHERE (filename = $1 OR image_key = $1 OR image_url = $1)
             AND restaurant_id = $2`,
          [cleanId, Number(restaurantId)]
        );
      }
    } else {
      if (useSuffix) {
        await query(
          `DELETE FROM stored_images
           WHERE filename = $1 OR image_key = $1 OR image_url = $1 OR image_key LIKE $2 ESCAPE '\\' OR image_url LIKE $2 ESCAPE '\\'`,
          [cleanId, suffixPattern]
        );
      } else {
        await query(
          `DELETE FROM stored_images
           WHERE filename = $1 OR image_key = $1 OR image_url = $1`,
          [cleanId]
        );
      }
    }
  } catch (err) {
    console.error('Failed to delete image record from DB:', err.message);
  }
}

export async function getImageFromDb(filename) {
  if (!filename) return null;
  const cleanId = String(filename).trim();
  if (!cleanId) return null;
  const suffixPattern = `%/${escapeSqlLikePattern(cleanId)}`;
  try {
    const rows = await query(
      `SELECT mime_type, data, storage_provider, image_url, image_key, filename
       FROM stored_images
       WHERE filename = $1 OR image_key = $1 OR image_url = $1 OR image_key LIKE $2 ESCAPE '\\' OR image_url LIKE $2 ESCAPE '\\'
       ORDER BY created_at DESC`,
      [cleanId, suffixPattern]
    );
    if (rows && rows.length > 0) {
      const row = rows[0];
      if (row.data) {
        const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data, 'base64');
        return {
          mimeType: row.mime_type || 'image/jpeg',
          buffer: buf
        };
      }
    }
  } catch (err) {
    console.error('Failed to get image from DB:', err.message);
  }
  return null;
}

export async function purgeCancelledOrdersOlderThan3Mins() {
  try {
    if (dbType === 'postgres' && pgPool) {
      await query(
        `UPDATE orders
         SET status = 'cancelled', terminal_at = CURRENT_TIMESTAMP
         WHERE status = 'pending'
           AND payment_status = 'awaiting_pg'
           AND (is_settled = 0 OR is_settled IS NULL)
           AND created_at <= NOW() - INTERVAL '25 minutes'`
      ).catch(() => { });
      const result = await query(
        `DELETE FROM orders
         WHERE status IN ('cancelled', 'rejected')
           AND COALESCE(terminal_at, updated_at, created_at) <= NOW() - INTERVAL '3 minutes'`
      );
      return result;
    }

    // Auto-cancel stale abandoned awaiting_pg orders (>25m past Cashfree 20m expiry) before purge
    const pgStaleCutoffMs = Date.now() - 25 * 60 * 1000;
    try {
      const stalePgRows = await query(
        `SELECT id, created_at FROM orders
         WHERE status = 'pending' AND payment_status = 'awaiting_pg' AND (is_settled = 0 OR is_settled IS NULL)`
      );
      const stalePgIds = (stalePgRows || []).filter((r) => {
        if (!r?.created_at) return false;
        const raw = String(r.created_at).trim();
        const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw;
        const ms = Date.parse(iso);
        return !Number.isNaN(ms) && ms <= pgStaleCutoffMs;
      }).map((r) => r.id);
      if (stalePgIds.length > 0) {
        const phStale = stalePgIds.map((_, idx) => `$${idx + 1}`).join(', ');
        await query(`UPDATE orders SET status = 'cancelled', terminal_at = CURRENT_TIMESTAMP WHERE id IN (${phStale})`, stalePgIds);
      }
    } catch (_) { }

    const cutoffMs = Date.now() - 3 * 60 * 1000;
    const candidates = await query(
      `SELECT id, terminal_at, updated_at, created_at
       FROM orders
       WHERE status IN ('cancelled', 'rejected')`
    );
    const expiredIds = [];
    for (const row of (candidates || [])) {
      const rawTs = row.terminal_at || row.updated_at || row.created_at;
      if (!rawTs) continue;
      const strTs = String(rawTs).trim();
      const isoTs = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(strTs)
        ? `${strTs.replace(' ', 'T')}Z`
        : strTs;
      const ms = Date.parse(isoTs);
      if (!Number.isNaN(ms) && ms <= cutoffMs) {
        expiredIds.push(row.id);
      }
    }

    if (expiredIds.length === 0) return [];
    const placeholders = expiredIds.map((_, idx) => `$${idx + 1}`).join(', ');
    return await query(`DELETE FROM orders WHERE id IN (${placeholders})`, expiredIds);
  } catch (err) {
    console.warn('Notice purging cancelled orders:', err.message);
    return null;
  }
}

function getDbType() {
  return dbType;
}

async function pingDb() {
  if (!isDbInitialized || (!pgPool && !sqliteDb)) {
    try {
      await initDb();
    } catch (initErr) {
      return { connected: false, latency_ms: 0, error: initErr.message };
    }
  }

  if (dbType === 'postgres' && pgPool) {
    try {
      const start = Date.now();
      await pgPool.query('SELECT 1');
      return { connected: true, latency_ms: Date.now() - start };
    } catch (e) {
      return { connected: false, latency_ms: 0, error: e.message };
    }
  } else if (sqliteDb) {
    return { connected: true, latency_ms: 0 };
  }
  return { connected: false, latency_ms: 0, error: 'Database pool not initialized' };
}

async function closeDbPool() {
  if (pgPool) {
    try {
      await pgPool.end();
    } catch (e) { }
  }
}

function getPaymentIndexStatus() {
  return {
    verified: paymentIndexVerified,
    error: paymentIndexMigrationError
  };
}

async function resetDbForTesting() {
  if (pgPool) {
    try { await pgPool.end(); } catch (e) { }
    pgPool = null;
  }
  if (sqliteDb) {
    try { sqliteDb.close(); } catch (e) { }
    sqliteDb = null;
  }
  isDbInitialized = false;
  paymentIndexVerified = false;
  paymentIndexMigrationError = null;
  initDbPromise = null;
  dbType = 'sqlite';
}

async function bootstrapSuperAdminUser({ username = 'superadmin', password } = {}) {
  if (!password || typeof password !== 'string' || password.trim().length < 8) {
    throw new Error('BOOTSTRAP_ERROR: A secure password of at least 8 characters is required to bootstrap a Super Admin.');
  }

  const cleanUsername = String(username || 'superadmin').trim();
  if (!cleanUsername) {
    throw new Error('BOOTSTRAP_ERROR: Valid username is required.');
  }

  // Refuse to overwrite if any superadmin or matching username already exists
  const existing = await query('SELECT id, username, role FROM admins WHERE role = $1 OR username = $2', ['superadmin', cleanUsername]);
  const rows = existing.rows || existing;
  if (rows && rows.length > 0) {
    throw new Error(`BOOTSTRAP_REFUSED: A Super Admin account ('${rows[0].username}') already exists. Overwriting existing Super Admin credentials is prohibited.`);
  }

  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(password.trim(), salt);
  await query('INSERT INTO admins (restaurant_id, username, password_hash, role) VALUES ($1, $2, $3, $4)', [null, cleanUsername, hash, 'superadmin']);

  return { success: true, username: cleanUsername };
}

function isDatabaseInitialized() {
  return isDbInitialized;
}

function getRawDb() {
  return { pgPool, sqliteDb };
}

function configurePgPoolForTesting(mockPool, activeDbType = 'postgres') {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('configurePgPoolForTesting is restricted to test environments');
  }
  const prev = { pgPool, dbType, isDbInitialized };
  pgPool = mockPool;
  dbType = activeDbType;
  isDbInitialized = true;
  return () => {
    pgPool = prev.pgPool;
    dbType = prev.dbType;
    isDbInitialized = prev.isDbInitialized;
  };
}

let _saasCouponsEnsured = false;
async function ensureSaasCouponsTable() {
  if (_saasCouponsEnsured) return;
  const isPg = getDbType() === 'postgres';
  await query(isPg
    ? `CREATE TABLE IF NOT EXISTS saas_coupons (
        id SERIAL PRIMARY KEY,
        code VARCHAR(40) UNIQUE NOT NULL,
        discount_type VARCHAR(20) NOT NULL DEFAULT 'percent',
        discount_value NUMERIC(10,2) NOT NULL DEFAULT 0,
        max_uses INT DEFAULT 0,
        used_count INT DEFAULT 0,
        expires_at TIMESTAMP NULL,
        is_active INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`
    : `CREATE TABLE IF NOT EXISTS saas_coupons (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        discount_type TEXT NOT NULL DEFAULT 'percent',
        discount_value REAL NOT NULL DEFAULT 0,
        max_uses INTEGER DEFAULT 0,
        used_count INTEGER DEFAULT 0,
        expires_at TEXT,
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
  );
  _saasCouponsEnsured = true;
}

export { initDb, query, logAudit, runAutoDataSummarization, withTransaction, getDbType, closeDbPool, pingDb, resetDbForTesting, getPaymentIndexStatus, isDatabaseInitialized, getRawDb, configurePgPoolForTesting, isDemoSeedPermitted, bootstrapSuperAdminUser, seedData, ensureSaasCouponsTable };
