import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';

const TEST_DB_PATH = path.resolve(process.cwd(), 'test_billing_module.db');
if (fs.existsSync(TEST_DB_PATH)) {
  try { fs.unlinkSync(TEST_DB_PATH); } catch {}
}
process.env.TEST_DATABASE_URL = 'sqlite:test_billing_module.db';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_billing_1234567890';
process.env.NODE_ENV = 'test';

const { initDb, query } = await import('../db.js');
const { calculateGstBreakdown, ensureInvoiceForPayment, backfillMissingInvoicesForRestaurant } = await import('../services/billingService.js');
const paymentRoutes = (await import('../routes/payment.js')).default;
const { JWT_SECRET } = await import('../config/jwt.js');

await initDb();

const app = express();
app.use(express.json());
app.use('/api/payment', paymentRoutes);

const server = app.listen(0);
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

// Seed two isolated tenants
await query(`INSERT INTO restaurants (id, name, slug, phone, owner_email, state, pincode, plan_tier, plan_price, active) VALUES (101, 'Alpha Cafe', 'alpha-cafe', '9876543210', 'alpha@test.com', 'Bihar', '845401', 'pro', 999, 1)`);
await query(`INSERT INTO restaurants (id, name, slug, phone, owner_email, state, pincode, plan_tier, plan_price, active) VALUES (102, 'Beta Diner', 'beta-diner', '9876543211', 'beta@test.com', 'Maharashtra', '400001', 'pro', 999, 1)`);
await query(`INSERT INTO subscriptions (id, restaurant_id, plan_id, gateway, status, amount, billing_cycle) VALUES (101, 101, 2, 'cashfree', 'active', 999, 'monthly')`);
await query(`INSERT INTO subscriptions (id, restaurant_id, plan_id, gateway, status, amount, billing_cycle) VALUES (102, 102, 2, 'cashfree', 'active', 999, 'monthly')`);

const tokenA = jwt.sign({ id: 1, restaurant_id: 101, role: 'admin', username: 'alpha' }, JWT_SECRET);
const tokenB = jwt.sign({ id: 2, restaurant_id: 102, role: 'admin', username: 'beta' }, JWT_SECRET);

test('1. GST disabled flow produces NORMAL_INVOICE with 0 GST', () => {
  const res = calculateGstBreakdown({
    totalAmount: 999,
    supplierConfig: { gst_registered: false, gst_rate: 18, state: 'Bihar', state_code: '10' },
    customerState: 'Bihar',
    issuedAt: '2026-12-17'
  });
  assert.equal(res.is_gst_applied, false);
  assert.equal(res.document_type, 'NORMAL_INVOICE');
  assert.equal(res.taxable_amount, 999);
  assert.equal(res.gst_amount, 0);
});

test('2. GST enabled flow computes 999 inclusive -> 846.61 taxable + 152.39 GST (CGST+SGST & IGST)', () => {
  const intra = calculateGstBreakdown({
    totalAmount: 999,
    supplierConfig: { gst_registered: true, gstin: '10ABCDE1234F1Z5', gst_rate: 18, state: 'Bihar', state_code: '10', effective_date: '2026-12-01' },
    customerState: 'Bihar',
    issuedAt: '2026-12-17'
  });
  assert.equal(intra.is_gst_applied, true);
  assert.equal(intra.document_type, 'GST_TAX_INVOICE');
  assert.equal(intra.taxable_amount, 846.61);
  assert.equal(intra.gst_amount, 152.39);
  assert.equal(intra.cgst_rate, 9);
  assert.equal(intra.sgst_rate, 9);
  assert.equal(intra.igst_amount, 0);

  const inter = calculateGstBreakdown({
    totalAmount: 999,
    supplierConfig: { gst_registered: true, gstin: '10ABCDE1234F1Z5', gst_rate: 18, state: 'Bihar', state_code: '10', effective_date: '2026-12-01' },
    customerState: 'Maharashtra',
    issuedAt: '2026-12-17'
  });
  assert.equal(inter.igst_rate, 18);
  assert.equal(inter.igst_amount, 152.39);
  assert.equal(inter.cgst_amount, 0);
});

test('3. Idempotent invoice creation & historical non-GST preservation', async () => {
  await query(`INSERT INTO payments (id, restaurant_id, subscription_id, gateway, gateway_payment_id, amount, status, payment_type, paid_at) VALUES (501, 101, 101, 'cashfree', 'cf_pay_501', 999, 'SUCCESS', 'recurring', '2026-11-15T10:00:00Z')`);
  const payRows = await query('SELECT * FROM payments WHERE id = 501');
  const inv1 = await ensureInvoiceForPayment(payRows[0]);
  const inv2 = await ensureInvoiceForPayment(payRows[0]);
  assert.equal(inv1.id, inv2.id);
  assert.equal(Boolean(inv1.is_gst_applied), false);

  // Enable GST later with effective date 2026-12-01
  await query("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('supplier_gst_registered', 'true')");
  await query("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('supplier_gstin', '10ABCDE1234F1Z5')");
  await query("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('supplier_state', 'Bihar')");
  await query("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('supplier_gst_rate', '18')");
  await query("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('supplier_gst_effective_date', '2026-12-01')");

  // Historical invoice 501 must remain non-GST!
  await backfillMissingInvoicesForRestaurant(101);
  const oldInv = await query('SELECT * FROM billing_invoices WHERE payment_id = 501');
  assert.equal(Boolean(oldInv[0].is_gst_applied), false);
  assert.equal(Number(oldInv[0].gst_amount), 0);

  // New payment after effective date gets GST
  await query(`INSERT INTO payments (id, restaurant_id, subscription_id, gateway, gateway_payment_id, amount, status, payment_type, paid_at) VALUES (502, 102, 102, 'cashfree', 'cf_pay_502', 999, 'SUCCESS', 'recurring', '2026-12-17T10:00:00Z')`);
  const pay502 = await query('SELECT * FROM payments WHERE id = 502');
  const inv502 = await ensureInvoiceForPayment(pay502[0]);
  assert.equal(Boolean(inv502.is_gst_applied), true);
  assert.equal(inv502.document_type, 'GST_TAX_INVOICE');
  assert.equal(Number(inv502.taxable_amount), 846.61);
  assert.equal(Number(inv502.gst_amount), 152.39);
});

test('4. Tenant isolation, billing details validation, CSV export & monthly report', async () => {
  // Tenant A cannot fetch Tenant B's invoice
  const bInvs = await query('SELECT id FROM billing_invoices WHERE restaurant_id = 102 LIMIT 1');
  const crossRes = await fetch(`${baseUrl}/api/payment/invoices/${bInvs[0].id}`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(crossRes.status, 404);

  // Billing details validation rejects bad PIN
  const badPinRes = await fetch(`${baseUrl}/api/payment/billing-details`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      business_legal_name: 'Alpha Foods',
      restaurant_name: 'Alpha Cafe',
      billing_address: 'Main Road, Motihari',
      billing_state: 'Bihar',
      billing_pincode: '123',
      billing_email: 'alpha@test.com',
      billing_phone: '9876543210',
      gst_registered: false
    })
  });
  assert.equal(badPinRes.status, 400);

  // Valid update succeeds
  const okRes = await fetch(`${baseUrl}/api/payment/billing-details`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      business_legal_name: 'Alpha Foods',
      restaurant_name: 'Alpha Cafe',
      billing_address: 'Main Road, Motihari',
      billing_state: 'Bihar',
      billing_pincode: '845401',
      billing_email: 'alpha@test.com',
      billing_phone: '9876543210',
      gst_registered: true,
      gstin_number: '10ABCDE1234F1Z5'
    })
  });
  assert.equal(okRes.status, 200);

  // CSV export returns required headers
  const csvRes = await fetch(`${baseUrl}/api/payment/reports/export-csv?mode=invoices`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('Invoice Number,Date,Restaurant Name,Plan,Billing Period,Taxable Amount (INR),GST Amount (INR),Total Amount (INR),Payment Status,Transaction ID'));

  // Monthly report returns totals
  const repRes = await fetch(`${baseUrl}/api/payment/reports/monthly`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(repRes.status, 200);
  const repData = await repRes.json();
  assert.equal(repData.totals.count, 1);
  assert.equal(repData.totals.total_amount, 999);

  // Direct PDF download works for own invoice and blocks cross-tenant
  const aInvs = await query('SELECT id FROM billing_invoices WHERE restaurant_id = 101 LIMIT 1');
  const pdfRes = await fetch(`${baseUrl}/api/payment/invoices/${aInvs[0].id}/pdf?kind=invoice`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.ok(pdfBuf.toString('utf8', 0, 8).startsWith('%PDF-1.4'));

  const crossPdfRes = await fetch(`${baseUrl}/api/payment/invoices/${bInvs[0].id}/pdf?kind=invoice`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert.equal(crossPdfRes.status, 404);
});

test.after(async () => {
  server.close();
  setTimeout(() => {
    try { if (fs.existsSync(TEST_DB_PATH)) fs.unlinkSync(TEST_DB_PATH); } catch {}
  }, 150);
});
