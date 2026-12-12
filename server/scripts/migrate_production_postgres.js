/**
 * Dedicated Production PostgreSQL Migration Script for TouchQR
 *
 * Safely executes additive, idempotent DDL for support ticket tables and indexes.
 *
 * SAFETY INVARIANTS:
 * 1. Must use an explicitly supplied MIGRATION_DATABASE_URL environment variable.
 *    DOES NOT fall back to DATABASE_URL or load production URL by default.
 * 2. Multi-Layer Production Guard:
 *    - Validates connection URL for production indicators.
 *    - Verifies live connected database identity (database name, user, host).
 *    - Any non-local target requires --confirm-production.
 *    - Mutation cannot be authorized merely by removing keywords from a connection string.
 * 3. Supports safe --dry-run mode that inspects schema and reports planned DDL without mutation.
 * 4. Verifies target database prerequisites and applies migrations in an atomic transaction.
 * 5. Strictly additive: NEVER drops tables, columns, indexes, or existing records.
 */

import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

export const SUPPORT_TICKET_MIGRATION_DDL = Object.freeze([
  {
    name: 'table:support_tickets',
    type: 'table',
    target: 'support_tickets',
    sql: `
      CREATE TABLE IF NOT EXISTS support_tickets (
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
      );
    `
  },
  {
    name: 'table:support_ticket_messages',
    type: 'table',
    target: 'support_ticket_messages',
    sql: `
      CREATE TABLE IF NOT EXISTS support_ticket_messages (
        id SERIAL PRIMARY KEY,
        ticket_id INT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        sender_type VARCHAR(20) NOT NULL,
        sender_id INT DEFAULT NULL,
        sender_name VARCHAR(100) NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `
  },
  {
    name: 'index:idx_support_tickets_resto_created',
    type: 'index',
    target: 'idx_support_tickets_resto_created',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_resto_created ON support_tickets(restaurant_id, created_at DESC);'
  },
  {
    name: 'index:idx_support_tickets_resto_updated',
    type: 'index',
    target: 'idx_support_tickets_resto_updated',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_resto_updated ON support_tickets(restaurant_id, updated_at DESC);'
  },
  {
    name: 'index:idx_support_tickets_status',
    type: 'index',
    target: 'idx_support_tickets_status',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status);'
  },
  {
    name: 'index:idx_support_tickets_priority',
    type: 'index',
    target: 'idx_support_tickets_priority',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON support_tickets(priority);'
  },
  {
    name: 'index:idx_support_tickets_ref',
    type: 'index',
    target: 'idx_support_tickets_ref',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_ref ON support_tickets(ticket_ref);'
  },
  {
    name: 'index:idx_support_tickets_assigned',
    type: 'index',
    target: 'idx_support_tickets_assigned',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned ON support_tickets(assigned_to_admin_id);'
  },
  {
    name: 'index:idx_support_ticket_msgs_ticket',
    type: 'index',
    target: 'idx_support_ticket_msgs_ticket',
    sql: 'CREATE INDEX IF NOT EXISTS idx_support_ticket_msgs_ticket ON support_ticket_messages(ticket_id, created_at ASC);'
  }
]);

export const ORDERS_NOTES_MIGRATION_DDL = Object.freeze([
  {
    name: 'column:orders.notes',
    type: 'column',
    schema: 'public',
    table: 'orders',
    column: 'notes',
    target: 'orders.notes',
    sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS notes TEXT;'
  }
]);

export const CONTACT_REQUESTS_MIGRATION_DDL = Object.freeze([
  {
    name: 'table:contact_requests',
    type: 'table',
    target: 'public.contact_requests',
    sql: `CREATE TABLE IF NOT EXISTS contact_requests (
      id SERIAL PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      email VARCHAR(200),
      phone VARCHAR(40),
      subject VARCHAR(255) NOT NULL,
      restaurant_name VARCHAR(200),
      message TEXT NOT NULL,
      status VARCHAR(40) DEFAULT 'new',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );`
  },
  {
    name: 'column:contact_requests.restaurant_name',
    type: 'column',
    schema: 'public',
    table: 'contact_requests',
    column: 'restaurant_name',
    target: 'contact_requests.restaurant_name',
    sql: 'ALTER TABLE public.contact_requests ADD COLUMN IF NOT EXISTS restaurant_name VARCHAR(200);'
  },
  {
    name: 'column:contact_requests.phone',
    type: 'column',
    schema: 'public',
    table: 'contact_requests',
    column: 'phone',
    target: 'contact_requests.phone',
    sql: 'ALTER TABLE public.contact_requests ADD COLUMN IF NOT EXISTS phone VARCHAR(40);'
  }
]);

export const CINEMA_ORDERS_MIGRATION_DDL = Object.freeze([
  { name: 'column:orders.delivery_slot', type: 'column', schema: 'public', table: 'orders', column: 'delivery_slot', target: 'orders.delivery_slot', sql: "ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_slot VARCHAR(20) DEFAULT 'now';" },
  { name: 'column:orders.interval_batch_fired', type: 'column', schema: 'public', table: 'orders', column: 'interval_batch_fired', target: 'orders.interval_batch_fired', sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS interval_batch_fired INT DEFAULT 0;' },
  { name: 'column:orders.runner_name', type: 'column', schema: 'public', table: 'orders', column: 'runner_name', target: 'orders.runner_name', sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS runner_name VARCHAR(80) DEFAULT NULL;' },
  { name: 'column:orders.delivery_code', type: 'column', schema: 'public', table: 'orders', column: 'delivery_code', target: 'orders.delivery_code', sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_code VARCHAR(8) DEFAULT NULL;' },
  { name: 'column:orders.payment_status', type: 'column', schema: 'public', table: 'orders', column: 'payment_status', target: 'orders.payment_status', sql: "ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) DEFAULT 'unpaid';" },
  { name: 'column:orders.payment_reference', type: 'column', schema: 'public', table: 'orders', column: 'payment_reference', target: 'orders.payment_reference', sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120) DEFAULT NULL;' },
  { name: 'column:orders.cf_order_id', type: 'column', schema: 'public', table: 'orders', column: 'cf_order_id', target: 'orders.cf_order_id', sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS cf_order_id VARCHAR(120) DEFAULT NULL;' }
]);

export const SEAT_ASSISTANCE_MIGRATION_DDL = Object.freeze([
  {
    name: 'column:saas_plans.seat_assistance_enabled',
    type: 'column',
    schema: 'public',
    table: 'saas_plans',
    column: 'seat_assistance_enabled',
    target: 'saas_plans.seat_assistance_enabled',
    sql: 'ALTER TABLE public.saas_plans ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT 1;'
  },
  {
    name: 'column:restaurants.seat_assistance_enabled',
    type: 'column',
    schema: 'public',
    table: 'restaurants',
    column: 'seat_assistance_enabled',
    target: 'restaurants.seat_assistance_enabled',
    sql: 'ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS seat_assistance_enabled INT DEFAULT NULL;'
  },
  {
    name: 'seed:cinema_seat_assistance_default_0',
    type: 'seed',
    target: 'saas_plans.seat_assistance_enabled',
    sql: `
      DO $$
      BEGIN
        IF to_regclass('public.system_settings') IS NULL OR NOT EXISTS (
          SELECT 1 FROM public.system_settings WHERE key = 'migration_cinema_seat_assistance_default_0_v1'
        ) THEN
          UPDATE public.saas_plans
          SET seat_assistance_enabled = 0
          WHERE LOWER(COALESCE(industry, '')) = 'cinema' OR LOWER(COALESCE(key, '')) LIKE 'cinema_%';
          IF to_regclass('public.system_settings') IS NOT NULL THEN
            INSERT INTO public.system_settings (key, value)
            VALUES ('migration_cinema_seat_assistance_default_0_v1', '1')
            ON CONFLICT (key) DO NOTHING;
          END IF;
        END IF;
      END $$;
    `
  }
]);

export const VERTICAL_ENHANCEMENTS_MIGRATION_DDL = Object.freeze([
  {
    name: 'table:private_feedback',
    type: 'table',
    target: 'private_feedback',
    sql: `CREATE TABLE IF NOT EXISTS public.private_feedback (
      id SERIAL PRIMARY KEY,
      restaurant_id INT NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
      rating INT NOT NULL,
      feedback_text TEXT NOT NULL,
      customer_name VARCHAR(100) DEFAULT '',
      customer_phone VARCHAR(40) DEFAULT '',
      space_label VARCHAR(100) DEFAULT '',
      ordered_items TEXT DEFAULT '',
      status VARCHAR(30) DEFAULT 'new',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );`
  },
  {
    name: 'table:cinema_runners',
    type: 'table',
    target: 'cinema_runners',
    sql: `CREATE TABLE IF NOT EXISTS public.cinema_runners (
      id SERIAL PRIMARY KEY,
      restaurant_id INT NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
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
    );`
  },
  {
    name: 'table:hotel_staff',
    type: 'table',
    target: 'hotel_staff',
    sql: `CREATE TABLE IF NOT EXISTS public.hotel_staff (
      id SERIAL PRIMARY KEY,
      restaurant_id INT NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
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
    );`
  },
  {
    name: 'column:orders.runner_flag',
    type: 'column',
    table: 'orders',
    column: 'runner_flag',
    target: 'orders.runner_flag',
    sql: 'ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS runner_flag VARCHAR(60) DEFAULT NULL;'
  },
  {
    name: 'column:service_requests.assigned_staff_name',
    type: 'column',
    table: 'service_requests',
    column: 'assigned_staff_name',
    target: 'service_requests.assigned_staff_name',
    sql: 'ALTER TABLE public.service_requests ADD COLUMN IF NOT EXISTS assigned_staff_name VARCHAR(100) DEFAULT NULL;'
  },
  {
    name: 'column:service_requests.resolved_at',
    type: 'column',
    table: 'service_requests',
    column: 'resolved_at',
    target: 'service_requests.resolved_at',
    sql: 'ALTER TABLE public.service_requests ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;'
  },
  {
    name: 'column:restaurants.hotel_wifi_ssid',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_wifi_ssid',
    target: 'restaurants.hotel_wifi_ssid',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_wifi_ssid VARCHAR(100) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_wifi_password',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_wifi_password',
    target: 'restaurants.hotel_wifi_password',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_wifi_password VARCHAR(100) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_reception_phone',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_reception_phone',
    target: 'restaurants.hotel_reception_phone',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_reception_phone VARCHAR(40) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_breakfast_hours',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_breakfast_hours',
    target: 'restaurants.hotel_breakfast_hours',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_breakfast_hours VARCHAR(80) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_checkout_time',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_checkout_time',
    target: 'restaurants.hotel_checkout_time',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_checkout_time VARCHAR(60) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_checkin_time',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_checkin_time',
    target: 'restaurants.hotel_checkin_time',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_checkin_time VARCHAR(60) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_facilities_hours',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_facilities_hours',
    target: 'restaurants.hotel_facilities_hours',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_facilities_hours VARCHAR(255) DEFAULT '';"
  },
  {
    name: 'column:restaurants.hotel_nearby_places',
    type: 'column',
    table: 'restaurants',
    column: 'hotel_nearby_places',
    target: 'restaurants.hotel_nearby_places',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS hotel_nearby_places VARCHAR(300) DEFAULT '';"
  },
  {
    name: 'column:restaurants.instagram_url',
    type: 'column',
    table: 'restaurants',
    column: 'instagram_url',
    target: 'restaurants.instagram_url',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS instagram_url VARCHAR(500) DEFAULT '';"
  },
  {
    name: 'column:restaurants.facebook_url',
    type: 'column',
    table: 'restaurants',
    column: 'facebook_url',
    target: 'restaurants.facebook_url',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS facebook_url VARCHAR(500) DEFAULT '';"
  },
  {
    name: 'column:restaurants.website_url',
    type: 'column',
    table: 'restaurants',
    column: 'website_url',
    target: 'restaurants.website_url',
    sql: "ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS website_url VARCHAR(500) DEFAULT '';"
  }
]);

export const PRODUCTION_MIGRATION_DDL = Object.freeze([
  ...SUPPORT_TICKET_MIGRATION_DDL,
  ...ORDERS_NOTES_MIGRATION_DDL,
  ...CONTACT_REQUESTS_MIGRATION_DDL,
  ...CINEMA_ORDERS_MIGRATION_DDL,
  ...SEAT_ASSISTANCE_MIGRATION_DDL,
  ...VERTICAL_ENHANCEMENTS_MIGRATION_DDL
]);

/**
 * Checks whether a PostgreSQL connection URL or environment represents production.
 */
export function isProductionDatabaseUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();

  // Keyword markers
  if (
    lower.includes('neon.tech') ||
    lower.includes('aws.neon.tech') ||
    lower.includes('touchqr_prod') ||
    lower.includes('/production') ||
    lower.includes('env=production') ||
    (lower.includes('prod') && !lower.includes('test'))
  ) {
    return true;
  }

  // Environment markers
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
    return true;
  }

  // Non-local host without 'test' indicator is treated as remote production target
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const db = (parsed.pathname || '').replace(/^\//, '').toLowerCase();

    const isLocal = host === 'localhost' || host === '127.0.0.1';
    const isTestDb = db.includes('test');

    if (!isLocal && !isTestDb) {
      return true;
    }
  } catch (e) {}

  return false;
}

/**
 * Validates connected database identity against known production indicators.
 */
export function verifyConnectedDatabaseIdentity(dbName, userName, appDbUrl = null) {
  const lowerDb = String(dbName || '').toLowerCase();
  const lowerUser = String(userName || '').toLowerCase();

  const prodDbNames = ['production', 'prod_db', 'master_db', 'touchqr_prod', 'touchqr_production', 'live_db', 'neondb'];
  if (prodDbNames.includes(lowerDb) || (lowerDb.includes('prod') && !lowerDb.includes('test'))) {
    return { isProduction: true, reason: `Database name '${dbName}' is marked as production.` };
  }

  const prodUsers = ['prod_user', 'production_admin', 'neondb_owner'];
  if (prodUsers.includes(lowerUser)) {
    return { isProduction: true, reason: `Database user '${userName}' is a production administrative role.` };
  }

  if (appDbUrl && (appDbUrl.startsWith('postgres://') || appDbUrl.startsWith('postgresql://'))) {
    try {
      const parsedApp = new URL(appDbUrl);
      const appDbName = parsedApp.pathname.replace(/^\//, '').toLowerCase();
      if (appDbName && lowerDb === appDbName) {
        return { isProduction: true, reason: `Connected database matches application default DATABASE_URL name '${appDbName}'.` };
      }
    } catch (e) {}
  }

  return { isProduction: false, reason: null };
}

/**
 * Resolves a single migration or full registry from a migration name.
 * Rejects unknown or empty migration names with clear MIGRATION_CONFIG_ERROR before connection.
 */
export function resolveSelectedMigrations(migrationName) {
  if (migrationName === undefined || migrationName === null) {
    return PRODUCTION_MIGRATION_DDL;
  }
  const rawName = String(migrationName).trim();
  if (!rawName) {
    throw new Error('MIGRATION_CONFIG_ERROR: --migration flag cannot be empty.');
  }
  const matched = PRODUCTION_MIGRATION_DDL.filter(m => m.name === rawName);
  if (matched.length === 0) {
    const available = PRODUCTION_MIGRATION_DDL.map(m => m.name).join(', ');
    throw new Error(`MIGRATION_CONFIG_ERROR: Unknown migration name '${rawName}'. Available migrations: ${available}`);
  }
  return matched;
}

/**
 * Executes or previews PostgreSQL migration with multi-layer safety guards.
 *
 * @param {object} options
 * @param {string} [options.migrationUrl] - Target database URL (must be provided or MIGRATION_DATABASE_URL set)
 * @param {boolean} [options.dryRun] - If true, inspects schema and reports planned DDL without applying changes
 * @param {boolean} [options.confirmProduction] - Required if targeting a production database
 * @param {Array} [options.migrations] - Specific migrations to execute (defaults to PRODUCTION_MIGRATION_DDL)
 * @param {string} [options.migrationName] - Single migration name to execute from registry
 * @param {object} [options.pool] - Optional existing pg.Pool instance for testing
 * @returns {Promise<{ success: boolean, dryRun: boolean, executed: string[], skipped: string[], inspected: object }>}
 */
export async function runPostgresMigration(options = {}) {
  let migrations = options.migrations;
  if (!migrations) {
    migrations = resolveSelectedMigrations(options.migrationName);
  }
  const rawUrl = options.migrationUrl || process.env.MIGRATION_DATABASE_URL;

  // 1. Invariant: MIGRATION_DATABASE_URL must be explicitly supplied.
  // Never fall back to DATABASE_URL.
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(
      'MIGRATION_CONFIG_ERROR: MIGRATION_DATABASE_URL environment variable is required. ' +
      'Silent fallback to DATABASE_URL is prohibited to prevent unintended schema mutations.'
    );
  }

  const dbUrl = rawUrl.trim();
  if (!dbUrl.startsWith('postgres://') && !dbUrl.startsWith('postgresql://')) {
    throw new Error('MIGRATION_CONFIG_ERROR: MIGRATION_DATABASE_URL must be a valid PostgreSQL connection string.');
  }

  const dryRun = Boolean(options.dryRun);
  const confirmProduction = Boolean(options.confirmProduction);

  // Pre-connection URL & environment check
  const isUrlProd = isProductionDatabaseUrl(dbUrl);
  if (isUrlProd && !dryRun && !confirmProduction) {
    throw new Error(
      'MIGRATION_SAFETY_VIOLATION: The target database appears to be a PRODUCTION database. ' +
      'To apply migrations to production, you must supply the explicit confirmation flag (--confirm-production).'
    );
  }

  const isLocalOrNoSsl =
    dbUrl.includes('sslmode=disable') ||
    dbUrl.includes('localhost') ||
    dbUrl.includes('127.0.0.1');

  const pool = options.pool || new Pool({
    connectionString: dbUrl,
    ssl: isLocalOrNoSsl ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 10000
  });

  const executed = [];
  const skipped = [];
  const inspected = {
    database: null,
    user: null,
    existingTables: [],
    existingIndexes: [],
    existingColumns: []
  };

  try {
    // 2. Identity Verification: Query live connected database identity
    const ping = await pool.query('SELECT current_database() as db, current_user as usr, version()');
    const dbInfo = ping.rows[0];
    inspected.database = dbInfo.db;
    inspected.user = dbInfo.usr;

    console.log(`📡 Connected to database: ${dbInfo.db} as ${dbInfo.usr}`);

    // Live Database Identity Guard
    const identityCheck = verifyConnectedDatabaseIdentity(dbInfo.db, dbInfo.usr, process.env.DATABASE_URL);
    if (identityCheck.isProduction && !dryRun && !confirmProduction) {
      throw new Error(
        `MIGRATION_SAFETY_VIOLATION: Connected database identity check failed (${identityCheck.reason}). ` +
        'Applying mutations to production targets requires explicit --confirm-production.'
      );
    }

    // Query existing tables, indexes, and columns
    const tablesRes = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('support_tickets', 'support_ticket_messages', 'restaurants', 'admins', 'orders', 'saas_plans', 'contact_requests', 'system_settings');
    `);
    inspected.existingTables = (tablesRes.rows || []).map(r => r.table_name);

    const indexesRes = await pool.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename IN ('support_tickets', 'support_ticket_messages');
    `);
    inspected.existingIndexes = (indexesRes.rows || []).map(r => r.indexname);

    const columnsRes = await pool.query(`
      SELECT table_schema, table_name, column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('orders', 'saas_plans', 'restaurants', 'contact_requests');
    `);
    inspected.existingColumns = (columnsRes.rows || []).map(r => `${r.table_name}.${r.column_name}`);

    if (dryRun) {
      console.log('🔍 [DRY RUN MODE] Inspecting schema without applying modifications...');
      for (const item of migrations) {
        if (item.type === 'table') {
          const exists = inspected.existingTables.includes(item.target);
          if (exists) {
            console.log(`  ℹ️ Table '${item.target}' already exists (no change needed).`);
            skipped.push(item.name);
          } else {
            console.log(`  ➕ Table '${item.target}' WOULD be created.`);
            executed.push(item.name);
          }
        } else if (item.type === 'index') {
          const exists = inspected.existingIndexes.includes(item.target);
          if (exists) {
            console.log(`  ℹ️ Index '${item.target}' already exists (no change needed).`);
            skipped.push(item.name);
          } else {
            console.log(`  ➕ Index '${item.target}' WOULD be created.`);
            executed.push(item.name);
          }
        } else if (item.type === 'column') {
          const colTarget = item.target || `${item.table}.${item.column}`;
          const exists = inspected.existingColumns.includes(colTarget);
          if (exists) {
            console.log(`  ℹ️ Column '${colTarget}' already exists (no change needed).`);
            skipped.push(item.name);
          } else {
            console.log(`  ➕ Column '${colTarget}' WOULD be added.`);
            executed.push(item.name);
          }
        } else {
          console.log(`  ➕ Migration step '${item.name}' (${item.target || 'seed'}) WOULD be evaluated/applied idempotently.`);
          executed.push(item.name);
        }
      }

      console.log('\n[DRY RUN SUMMARY] Planned actions: ' + executed.length + ' to create/add, ' + skipped.length + ' already exist.');
      console.log('[DRY RUN SAFETY] Zero DDL statements were executed.');
      return { success: true, dryRun: true, executed, skipped, inspected };
    }

    // 3. Prerequisite check: parent tables must exist
    const hasSupportTickets = migrations.some(m => m.name && m.name.includes('support_ticket'));
    if (hasSupportTickets) {
      const restoCheck = inspected.existingTables.includes('restaurants');
      if (!restoCheck) {
        const reg = await pool.query("SELECT to_regclass('public.restaurants') as tbl");
        if (!reg.rows[0]?.tbl) {
          throw new Error("MIGRATION_PREREQUISITE_FAILED: Parent table 'restaurants' does not exist in target database.");
        }
      }
    }

    const hasOrdersMigration = migrations.some(m => m.type === 'column' && (m.table === 'orders' || (m.target && m.target.startsWith('orders'))));
    if (hasOrdersMigration) {
      const ordersCheck = inspected.existingTables.includes('orders');
      if (!ordersCheck) {
        const reg = await pool.query("SELECT to_regclass('public.orders') as tbl");
        if (!reg.rows[0]?.tbl) {
          throw new Error("MIGRATION_PREREQUISITE_FAILED: Target table 'orders' does not exist in target database.");
        }
      }
    }

    // Capture pre-migration row counts if support ticket tables already exist
    let preTicketCount = 0;
    let preMsgCount = 0;
    if (hasSupportTickets && inspected.existingTables.includes('support_tickets')) {
      const cRes = await pool.query('SELECT COUNT(*) as count FROM support_tickets');
      preTicketCount = parseInt(cRes.rows[0]?.count || 0, 10);
    }
    if (hasSupportTickets && inspected.existingTables.includes('support_ticket_messages')) {
      const mRes = await pool.query('SELECT COUNT(*) as count FROM support_ticket_messages');
      preMsgCount = parseInt(mRes.rows[0]?.count || 0, 10);
    }

    // Apply migrations inside a single atomic transaction
    console.log('⚡ Applying migrations in target database (atomic transaction)...');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (const item of migrations) {
        await client.query(item.sql);
        executed.push(item.name);
        console.log(`  ✓ ${item.name} applied successfully.`);
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // Verify post-migration table presence & row counts for support tickets
    if (hasSupportTickets && inspected.existingTables.includes('support_tickets') && inspected.existingTables.includes('support_ticket_messages')) {
      const postTicketCountRes = await pool.query('SELECT COUNT(*) as count FROM support_tickets');
      const postMsgCountRes = await pool.query('SELECT COUNT(*) as count FROM support_ticket_messages');
      const postTicketCount = parseInt(postTicketCountRes.rows[0]?.count || 0, 10);
      const postMsgCount = parseInt(postMsgCountRes.rows[0]?.count || 0, 10);

      if (postTicketCount < preTicketCount || postMsgCount < preMsgCount) {
        throw new Error('MIGRATION_INTEGRITY_VIOLATION: Row count decreased post-migration.');
      }

      console.log(`📊 Post-migration verification: ${postTicketCount} tickets, ${postMsgCount} messages exist (data preserved).`);
    }

    // Targeted schema verification for all column additions included in this run
    // Avoids full-table COUNT(*) on orders for fast, metadata-only column additions
    const columnMigrations = migrations.filter(m => m.type === 'column' && m.table && m.column);
    if (columnMigrations.length > 0) {
      const targetTables = [...new Set(columnMigrations.map(m => m.table))];
      const postColRes = await pool.query(
        `SELECT table_schema, table_name, column_name, data_type, is_nullable
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        [targetTables]
      );
      const colRows = postColRes.rows || [];

      for (const colMig of columnMigrations) {
        const matchedCol = colRows.find(r => r.table_name === colMig.table && r.column_name === colMig.column);
        if (!matchedCol) {
          throw new Error(`MIGRATION_VERIFICATION_FAILED: Column 'public.${colMig.table}.${colMig.column}' was not found in information_schema after migration.`);
        }
        if (colMig.table === 'orders' && colMig.column === 'notes') {
          if (matchedCol.data_type !== 'text') {
            throw new Error(`MIGRATION_VERIFICATION_FAILED: Expected column 'public.orders.notes' data_type to be 'text', got '${matchedCol.data_type}'.`);
          }
          if (matchedCol.is_nullable !== 'YES') {
            throw new Error(`MIGRATION_VERIFICATION_FAILED: Expected column 'public.orders.notes' is_nullable to be 'YES', got '${matchedCol.is_nullable}'.`);
          }
          console.log(`🔍 Verified column public.orders.notes: data_type=${matchedCol.data_type}, is_nullable=${matchedCol.is_nullable}`);
        }
      }
      console.log(`🔍 Verified ${columnMigrations.length} migrated column(s) across [${targetTables.join(', ')}].`);
    }

    return { success: true, dryRun: false, executed, skipped, inspected };
  } finally {
    if (!options.pool) {
      await pool.end().catch(() => {});
    }
  }
}

// CLI entry point
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('migrate_production_postgres.js')) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const confirmProduction = args.includes('--confirm-production');
  const migrationArg = args.find(a => a.startsWith('--migration=') || a === '--migration');

  let migrationName = undefined;
  if (migrationArg) {
    if (migrationArg === '--migration') {
      const idx = args.indexOf('--migration');
      migrationName = args[idx + 1] !== undefined ? args[idx + 1] : '';
    } else {
      migrationName = migrationArg.slice('--migration='.length);
    }
  }

  console.log('======================================================================');
  console.log('🛡️  TOUCHQR POSTGRESQL MIGRATION RUNNER');
  console.log('======================================================================');
  if (migrationName !== undefined) {
    console.log(`Target: SINGLE MIGRATION (${migrationName || '<empty>'})`);
  } else {
    console.log('Target: ALL REGISTERED MIGRATIONS (Default)');
  }
  if (dryRun) {
    console.log('Mode: DRY RUN (Read-Only Safety Check)');
  }

  runPostgresMigration({ dryRun, confirmProduction, migrationName })
    .then((result) => {
      console.log('\n======================================================================');
      if (result.dryRun) {
        console.log('✅ DRY RUN COMPLETED SUCCESSFULLY (No changes were made)');
      } else {
        console.log('✅ ALL MIGRATIONS COMPLETED SUCCESSFULLY');
      }
      console.log('======================================================================\n');
      process.exit(0);
    })
    .catch((err) => {
      console.error('\n❌ MIGRATION FAILED:', err.message);
      process.exit(1);
    });
}
