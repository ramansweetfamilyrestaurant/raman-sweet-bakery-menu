/**
 * TouchQR Automated Test Suite Runner
 *
 * Runs all unit and integration test suites with strict database isolation guarantees.
 * Prevents false-green CI results by failing with a non-zero exit code if required database
 * integration tests are NOT RUN in CI / required-validation mode.
 */

import { spawnSync } from 'child_process';
import path from 'path';
import fs from 'fs';
import {
  hasTestDatabaseConfigured,
  getTestDatabaseType,
  isCiTestMode
} from './testDbGuard.js';

const suites = [
  {
    name: 'Server Modules & Export Syntax',
    file: 'server/tests/test-standalone.js',
    requiresDb: false
  },
  {
    name: 'Standee Workspace & QR Token Security',
    file: 'server/tests/standee_workspace_unified.test.js',
    requiresDb: false
  },
  {
    name: 'Takeaway & Daily Sequential Token Lifecycle',
    file: 'server/tests/takeaway_token_lifecycle.test.js',
    requiresDb: false
  },
  {
    name: 'UPI QR Code Billing & Payment Specifications',
    file: 'server/tests/upi_qr_billing.test.js',
    requiresDb: false
  },
  {
    name: 'Final Bill & Thermal Printing E2E Specifications',
    file: 'server/tests/final_bill_e2e.test.js',
    requiresDb: false
  },
  {
    name: 'Database Isolation Hardening & Guard',
    file: 'server/tests/test_db_isolation.test.js',
    requiresDb: false // Tests isolation guard logic itself
  },
  {
    name: 'P0 QR Security & Backend Validation',
    file: 'server/tests/p0_qr_security_and_validation.test.js',
    requiresDb: false // Unit tests run always; DB integration sections gated
  },
  {
    name: 'P0 Admin Authorization Security Boundary',
    file: 'server/tests/p0_admin_authorization.test.js',
    requiresDb: true
  },
  {
    name: 'P1 KDS Authorization, Entitlement & Recall',
    file: 'server/tests/p1_kds_authorization_and_recall.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'P2 KDS Data Integrity, Queue Consistency & Ticket Presentation',
    file: 'server/tests/p2_kds_data_integrity.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'P3 KDS Reliability & Shared-Device Safety',
    file: 'server/tests/p3_kds_reliability_and_safety.test.js',
    requiresDb: true
  },
  {
    name: 'Phase 4 Subscription Lifecycle & Cron',
    file: 'server/tests/subscription-lifecycle.test.js',
    requiresDb: true
  },
  {
    name: 'Cashfree Billing Security Remediation',
    file: 'server/tests/security-remediation.test.js',
    requiresDb: true
  },
  {
    name: 'Phase 6 Subscription Lifecycle Audit',
    file: 'server/tests/phase6_lifecycle_test.js',
    requiresDb: true
  },
  {
    name: 'Phase 6B Complimentary Access Acceptance',
    file: 'server/tests/phase6b_complimentary_ui_test.js',
    requiresDb: true
  },
  {
    name: 'Payment-First Registration Architecture',
    file: 'server/test_registration.js',
    requiresDb: true
  },
  {
    name: 'P0 Subscription Billing Bug Fixes',
    file: 'server/tests/p0_billing_fixes.test.js',
    requiresDb: true
  },
  {
    name: 'Billing Hardening Regression & Consistency',
    file: 'server/tests/billing_hardening.test.js',
    requiresDb: true
  },
  {
    name: 'Impersonation & Tenant Authorization Regression',
    file: 'server/tests/impersonation_and_tenant_data_fixes.test.js',
    requiresDb: true
  },
  {
    name: 'Tenant-Driven Resolution & Default Elimination',
    file: 'server/tests/tenant_defaults_and_isolation.test.js',
    requiresDb: true
  },
  {
    name: 'Support Ticket System & Safeguards',
    file: 'server/tests/support_tickets_system.test.js',
    requiresDb: true
  },
  {
    name: 'Honest Admin Dashboard UI & Incomplete Features',
    file: 'server/tests/honest_admin_ui.test.js',
    requiresDb: false
  },
  {
    name: 'Super Admin Bootstrap Security & Safeguards',
    file: 'server/tests/superadmin_bootstrap_security.test.js',
    requiresDb: true
  },
  {
    name: 'PostgreSQL Migration Workflow & Guard',
    file: 'server/tests/migration_workflow_guard.test.js',
    requiresDb: false,
    requiresPostgres: true
  },
  {
    name: 'Serverless Distributed Rate Limiting',
    file: 'server/tests/serverless_rate_limiting.test.js',
    requiresDb: false
  },
  {
    name: 'Hotel Rooms & Space Management',
    file: 'server/tests/hotel_rooms_management.test.js',
    requiresDb: true
  },
  {
    name: 'KDS & Cinema Security Fixes',
    file: 'server/tests/kds_and_cinema_fixes.test.js',
    requiresDb: true
  },
  {
    name: 'VIP Access Lifecycle E2E Regression',
    file: 'server/tests/vip_access_lifecycle_e2e.test.js',
    requiresDb: true
  },
  {
    name: 'Super Admin VIP Data Parity & Consistency',
    file: 'server/tests/superadmin_vip_data_parity.test.js',
    requiresDb: true
  },
  {
    name: 'VIP Duration & Auto-Renew Consistency',
    file: 'server/tests/vip_duration_consistency.test.js',
    requiresDb: true
  },
  {
    name: 'Super Admin Audit Log Category & Actor Normalization',
    file: 'server/tests/superadmin_audit_log_regression.test.js',
    requiresDb: false
  },
  {
    name: 'Tenant Admin Catalog Activity Logging',
    file: 'server/tests/tenant_catalog_audit_logging.test.js',
    requiresDb: true
  },
  {
    name: 'Tenant Admin Security, QR & Settings Activity Logging',
    file: 'server/tests/tenant_security_settings_audit_logging.test.js',
    requiresDb: true
  },
  {
    name: 'Audit Logs Index Migration Guard & Performance Optimization',
    file: 'server/tests/audit_logs_index_migration_guard.test.js',
    requiresDb: false
  },
  {
    name: 'Audit Log Storage & Archival Comprehensive Architecture',
    file: 'server/tests/audit_log_archival_comprehensive.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'Archival Operator CLI Isolation & Zero-Pruning Guard',
    file: 'server/tests/archive_audit_logs_cli.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'Super Admin Audit Archives HTTP Request/Response Security',
    file: 'server/tests/superadmin_audit_archives_http.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'Audit Log Archival Migration Infrastructure & Invariants',
    file: 'server/tests/audit_log_archival_migration.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'PostgreSQL Phase 1 Concurrency & Integration',
    file: 'server/tests/postgres_phase1_concurrency_and_integration.test.js',
    requiresDb: true,
    requiresPostgres: true
  },
  {
    name: 'Vertical Quotas & Hard Limits Controls',
    file: 'server/tests/vertical_limits_and_controls.test.js',
    requiresDb: true
  },
  {
    name: 'Landing Page & Live Demo Resilience',
    file: 'server/tests/landing_page_audit.test.js',
    requiresDb: true
  },
  {
    name: 'A-to-Z Deep Multi-Vertical Lifecycle Audit',
    file: 'server/tests/atoz_deep_vertical_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Multi-Industry SaaS Plans & Feature Matrix',
    file: 'server/tests/multi_industry_vertical_and_plans.test.js',
    requiresDb: true
  },
  {
    name: 'Thermal Printer, Analytics & AI Review System',
    file: 'server/tests/printer_and_analytics_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Admin Dashboard Comprehensive Multi-Tenant Integration',
    file: 'server/tests/admin_dashboard_comprehensive.test.js',
    requiresDb: true
  },
  {
    name: 'Cashier Day-End Closing & Shift Report Specifications',
    file: 'server/tests/day_closing.test.js',
    requiresDb: false
  },
  {
    name: 'Combo / Thali Audit Fixes & Integrity Suite',
    file: 'server/tests/combo_audit_fixes.test.js',
    requiresDb: false
  },
  // Deep Audit Suites (Comprehensive Security, Auth, Billing, Operations, UI & Infrastructure)
  {
    name: 'Core Infrastructure, Auth & R2 Deep Audit',
    file: 'server/tests/core_infra_auth_r2_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Registration, Onboarding & Auth Deep Audit',
    file: 'server/tests/registration_onboarding_auth_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Billing & Subscriptions Deep Audit',
    file: 'server/tests/billing_subscriptions_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Customer Public Menu Deep Audit',
    file: 'server/tests/customer_public_menu_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Menu Catalog & Categories Deep Audit',
    file: 'server/tests/menu_catalog_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Orders & POS Deep Audit',
    file: 'server/tests/orders_pos_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'KDS Deep Audit',
    file: 'server/tests/kds_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Bills & KOT Flow Deep Audit',
    file: 'server/tests/bills_kot_flow_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Setup, QR & Spaces Deep Audit',
    file: 'server/tests/setup_qr_spaces_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Settings & QR Security Deep Audit',
    file: 'server/tests/settings_qr_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Realtime, Notifications & Home Deep Audit',
    file: 'server/tests/realtime_notifications_home_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Printer & Shell Deep Audit',
    file: 'server/tests/printer_shell_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Analytics Deep Audit',
    file: 'server/tests/analytics_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Reviews & Offers Deep Audit',
    file: 'server/tests/reviews_offers_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Support Tickets Deep Audit',
    file: 'server/tests/support_tickets_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Audit Retention & Compaction Deep Audit',
    file: 'server/tests/audit_retention_compaction_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Migrations & Scripts Deep Audit',
    file: 'server/tests/migrations_scripts_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'SuperAdmin Operations & Tenants Deep Audit',
    file: 'server/tests/superadmin_operations_tenants_deep_audit.test.js',
    requiresDb: true
  },
  {
    name: 'SuperAdmin Core Deep Audit',
    file: 'server/tests/superadmin_deep_audit.test.js',
    requiresDb: true
  },
  // Additional Domain & UI Invariant Regression Suites
  {
    name: 'Add Business Onboarding Logic',
    file: 'server/tests/add_business_onboarding.test.js',
    requiresDb: false
  },
  {
    name: 'Admin Sidebar & Header Invariants',
    file: 'server/tests/admin_sidebar_and_header_invariants.test.js',
    requiresDb: false
  },
  {
    name: 'Analytics Page Audit',
    file: 'server/tests/analytics_page_audit.test.js',
    requiresDb: true
  },
  {
    name: 'Billing Mandate & UI Fixes',
    file: 'server/tests/billing_mandate_and_ui_fixes.test.js',
    requiresDb: false
  },
  {
    name: 'Business Taxonomy Null Safety',
    file: 'server/tests/business_taxonomy_null_safety.test.js',
    requiresDb: false
  },
  {
    name: 'Customer Page Helpers',
    file: 'server/tests/customer_page_helpers.test.js',
    requiresDb: false
  },
  {
    name: 'Customer Review Modal Audit',
    file: 'server/tests/customer_review_modal_audit.test.js',
    requiresDb: false
  },
  {
    name: 'Customers CRM Audit',
    file: 'server/tests/customers_crm_audit.test.js',
    requiresDb: false
  },
  {
    name: 'GST Billing Verification',
    file: 'server/tests/gst_billing_verification.test.js',
    requiresDb: true
  },
  {
    name: 'Half-Portion Pricing Regression',
    file: 'server/tests/half_portion_pricing_regression.test.js',
    requiresDb: false
  },
  {
    name: 'Billing Flow Settlement Investigation',
    file: 'server/tests/investigate_billing_flow.test.js',
    requiresDb: true
  },
  {
    name: 'Landing Page Vertical Showcase',
    file: 'server/tests/landing_page_vertical_showcase.test.js',
    requiresDb: false
  },
  {
    name: 'Live E2E Order Flow',
    file: 'server/tests/live_e2e_order_flow.test.js',
    requiresDb: true
  },
  {
    name: 'Menu Category Add Flow',
    file: 'server/tests/menu_category_add_flow.test.js',
    requiresDb: true
  },
  {
    name: 'Modifiers Order Pricing',
    file: 'server/tests/modifiers_order_pricing.test.js',
    requiresDb: true
  },
  {
    name: 'Offers & Deals Lifecycle',
    file: 'server/tests/offers_and_deals.test.js',
    requiresDb: true
  },
  {
    name: 'P4 Counter & QR-Only Authorization',
    file: 'server/tests/p4_counter_and_qr_only_authorization.test.js',
    requiresDb: true
  },
  {
    name: 'POS Counter Billing',
    file: 'server/tests/pos_counter_billing.test.js',
    requiresDb: true
  },
  {
    name: 'POS Diet Filtering',
    file: 'server/tests/pos_diet_filtering.test.js',
    requiresDb: false
  },
  {
    name: 'POS Plan Control & Entitlement',
    file: 'server/tests/pos_plan_control_and_entitlement.test.js',
    requiresDb: false
  },
  {
    name: 'Presence Token QR Regression',
    file: 'server/tests/presence_token_qr_regression.test.js',
    requiresDb: true
  },
  {
    name: 'Reviews & AI Reply',
    file: 'server/tests/reviews_and_ai_reply.test.js',
    requiresDb: true
  },
  {
    name: 'Scan Dedup & Sort',
    file: 'server/tests/scan_dedup_and_sort.test.js',
    requiresDb: false
  },
  {
    name: 'Setup Settings Persistence',
    file: 'server/tests/setup_settings_persistence.test.js',
    requiresDb: true
  },
  {
    name: 'Sound Manager & Alarm Invariants',
    file: 'server/tests/sound_manager_and_alarm_invariants.test.js',
    requiresDb: false
  },
  {
    name: 'Standee Multi-Vertical Layout',
    file: 'server/tests/standee_multi_vertical.test.js',
    requiresDb: false
  },
  {
    name: 'SuperAdmin Operations Telemetry',
    file: 'server/tests/superadmin_operations_telemetry.test.js',
    requiresDb: true
  },
  {
    name: 'SuperAdmin Plans Batch Update',
    file: 'server/tests/superadmin_plans_batch.test.js',
    requiresDb: true
  },
  {
    name: 'SuperAdmin POS Control Comprehensive',
    file: 'server/tests/superadmin_pos_control_comprehensive.test.js',
    requiresDb: true
  },
  {
    name: 'Support Ticket System Core',
    file: 'server/tests/support_ticket_system.test.js',
    requiresDb: true
  },
  {
    name: 'Theme Plan Gating',
    file: 'server/tests/theme_plan_gating.test.js',
    requiresDb: true
  },
  {
    name: 'Verify End-to-End Plans & Routes',
    file: 'server/tests/verify_end_to_end.test.js',
    requiresDb: true
  },
  {
    name: 'Cinema & Hotels Vertical Deep Audit',
    file: 'server/tests/cinema_hotels_deep_audit.test.js',
    requiresDb: true
  }
];

let hasTestDb = false;
let dbEngine = 'UNKNOWN';
let dbConfigError = '';
try {
  hasTestDb = hasTestDatabaseConfigured();
  dbEngine = getTestDatabaseType();
} catch (err) {
  dbConfigError = err.message || String(err);
  console.error(`❌ Test database configuration error: ${dbConfigError}`);
}
const isCi = isCiTestMode();

console.log('======================================================================');
console.log('🛡️  TOUCHQR AUTOMATED TEST SUITE RUNNER');
console.log('======================================================================');
console.log(`🔒 EXECUTION MODE: ${isCi ? 'CI / REQUIRED VALIDATION (Strict Zero-Skip Gating)' : 'LOCAL DEVELOPER (Safe NOT RUN Permitted)'}`);
console.log(`⚡ TEST DATABASE  : ${hasTestDb ? `CONFIGURED (${dbEngine})` : 'NOT CONFIGURED'}`);

if (hasTestDb) {
  console.log(`   Engine Target : ${dbEngine === 'POSTGRESQL' ? 'Real PostgreSQL (TEST_DATABASE_URL)' : 'Isolated SQLite (' + (process.env.TEST_DATABASE_URL || 'file') + ')'}`);
} else {
  console.log('   Notice        : Database integration suites will report NOT RUN.');
  if (isCi) {
    console.log('   ⚠️  CI ALERT   : Overall run will FAIL because database tests are required in CI mode.');
  } else {
    console.log('   Tip           : Set TEST_DATABASE_URL to run integration suites locally.');
  }
}
console.log('======================================================================\n');

const results = [];
let totalPassed = 0;
let totalFailed = 0;
let totalNotRun = 0;
let totalPgSkipped = 0;

for (const suite of suites) {
  process.stdout.write(`▶ Running: ${suite.name}... `);

  if (suite.requiresPostgres && (!hasTestDb || dbEngine !== 'POSTGRESQL')) {
    console.log('⏭️  PG SKIP (PostgreSQL Required)');
    results.push({ name: suite.name, target: 'POSTGRESQL', status: 'PG SKIP', duration: 0 });
    totalPgSkipped++;
    continue;
  }

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    ...(isCi ? { CI: 'true', REQUIRE_DB_TESTS: 'true' } : {})
  };

  const start = Date.now();
  const res = spawnSync(process.execPath, [suite.file], {
    env,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: suite.timeoutMs || 120000
  });
  const duration = Date.now() - start;

  const stdout = res.stdout || '';
  const stderr = res.stderr || '';
  const combined = stdout + stderr;
  const timedOut = res.error?.code === 'ETIMEDOUT' || res.signal === 'SIGTERM';

  // Determine suite database target description for reporting
  let suiteTarget = 'Unit (No DB)';
  if (suite.requiresDb) {
    suiteTarget = hasTestDb ? dbEngine : 'DB Required';
  } else if (suite.file.includes('p0_qr')) {
    suiteTarget = hasTestDb ? `${dbEngine} + Unit` : 'Unit (DB Skip)';
  }

  if (timedOut) {
    console.log(`❌ TIMED OUT (${duration}ms)`);
    console.error(`\n--- Timeout for ${suite.name} ---`);
    if (combined.trim()) console.error(combined.trim());
    console.error('--------------------------------------\n');
    results.push({ name: suite.name, target: suiteTarget, status: 'FAILED', duration });
    totalFailed++;
  } else if (res.status === 0) {
    if (combined.includes('[NOT RUN]')) {
      console.log(`⚠️  NOT RUN (${duration}ms)`);
      results.push({ name: suite.name, target: suiteTarget, status: 'NOT RUN', duration });
      totalNotRun++;
    } else {
      console.log(`✅ PASSED (${duration}ms)`);
      results.push({ name: suite.name, target: suiteTarget, status: 'PASSED', duration });
      totalPassed++;
    }
  } else {
    console.log(`❌ FAILED (${duration}ms)`);
    console.error(`\n--- Error Output for ${suite.name} ---`);
    console.error(combined.trim());
    console.error('--------------------------------------\n');
    results.push({ name: suite.name, target: suiteTarget, status: 'FAILED', duration });
    totalFailed++;
  }
}

console.log('\n======================================================================');
console.log('📊 TEST EXECUTION SUMMARY TABLE');
console.log('======================================================================');
console.log(
  'Suite Name'.padEnd(42) +
  'Engine Target'.padEnd(16) +
  'Status'.padEnd(12) +
  'Duration'
);
console.log('-'.repeat(78));

for (const r of results) {
  const icon =
    r.status === 'PASSED' ? '✅ ' :
    r.status === 'PG SKIP' ? '⏭️  ' :
    r.status === 'NOT RUN' ? '⚠️  ' :
    '❌ ';
  console.log(
    r.name.padEnd(42) +
    r.target.padEnd(16) +
    (icon + r.status).padEnd(12) +
    `${r.duration}ms`
  );
}

console.log('-'.repeat(78));
console.log(`SUMMARY COUNTS: ${totalPassed} PASSED | ${totalPgSkipped} PG SKIP | ${totalNotRun} NOT RUN | ${totalFailed} FAILED`);
console.log(`ACTIVE ENGINE : ${hasTestDb ? dbEngine : 'None (Unit Tests Only)'}`);
console.log('======================================================================\n');

// Prevent False-Green CI Results Policy:
if (totalFailed > 0) {
  console.error(`❌ FINAL VERDICT: FAILED (${totalFailed} suite(s) failed).\n`);
  process.exit(1);
} else if (totalNotRun > 0) {
  if (isCi) {
    console.error(
      `❌ FINAL VERDICT: FAILED (CI/Required mode active: ${totalNotRun} required database integration suite(s) were NOT RUN).\n` +
      `   Set TEST_DATABASE_URL to an isolated test database in your CI pipeline environment.\n`
    );
    process.exit(1);
  } else {
    console.log(
      `⚠️  FINAL VERDICT: PARTIAL PASS (LOCAL MODE: ${totalPassed} passed, ${totalNotRun} not run).\n` +
      `   This run did NOT execute database integration suites. It is NOT labeled a full pass.\n`
    );
    process.exit(0);
  }
} else {
  const executedCount = suites.length - totalPgSkipped;
  if (totalPgSkipped > 0) {
    console.log(`✅ FINAL VERDICT: PASS ON ${dbEngine} (${totalPassed}/${executedCount} executed suites passed, ${totalPgSkipped} PostgreSQL-only suite(s) skipped).\n`);
  } else {
    console.log(`✅ FINAL VERDICT: FULL PASS (${totalPassed}/${suites.length} suites passed on ${dbEngine} with 0 skipped).\n`);
  }
  process.exit(0);
}
