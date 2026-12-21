import { query as defaultQuery } from '../db.js';

export const INDIAN_STATE_CODES = {
  'jammu and kashmir': '01',
  'himachal pradesh': '02',
  'punjab': '03',
  'chandigarh': '04',
  'uttarakhand': '05',
  'haryana': '06',
  'delhi': '07',
  'rajasthan': '08',
  'uttar pradesh': '09',
  'bihar': '10',
  'sikkim': '11',
  'arunachal pradesh': '12',
  'nagaland': '13',
  'manipur': '14',
  'mizoram': '15',
  'tripura': '16',
  'meghalaya': '17',
  'assam': '18',
  'west bengal': '19',
  'jharkhand': '20',
  'odisha': '21',
  'chhattisgarh': '22',
  'madhya pradesh': '23',
  'gujarat': '24',
  'dadra and nagar haveli and daman and diu': '26',
  'maharashtra': '27',
  'andhra pradesh': '37',
  'karnataka': '29',
  'goa': '30',
  'lakshadweep': '31',
  'kerala': '32',
  'tamil nadu': '33',
  'puducherry': '34',
  'andaman and nicobar islands': '35',
  'telangana': '36',
  'ladakh': '38'
};

export function resolveStateCode(stateName, explicitCode = '') {
  const cleanCode = String(explicitCode || '').trim();
  if (/^\d{2}$/.test(cleanCode)) return cleanCode;
  const key = String(stateName || '').trim().toLowerCase();
  return INDIAN_STATE_CODES[key] || '';
}

export function round2(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatFyCode(prefix, seqId, dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const validD = isNaN(d.getTime()) ? new Date() : d;
  const m = validD.getMonth();
  const y = validD.getFullYear();
  const fyStart = m >= 3 ? y : y - 1;
  const fyLabel = `${String(fyStart).slice(-2)}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
  return `${prefix}-FY${fyLabel}-${String(seqId).padStart(4, '0')}`;
}

export async function getSupplierGstConfig(txQuery = defaultQuery) {
  const keys = [
    'supplier_gst_registered',
    'supplier_gstin',
    'supplier_legal_name',
    'supplier_address',
    'supplier_state',
    'supplier_state_code',
    'supplier_sac_code',
    'supplier_gst_rate',
    'supplier_gst_effective_date',
    'support_email',
    'support_phone'
  ];
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await txQuery(`SELECT key, value FROM system_settings WHERE key IN (${placeholders})`, keys);
  const map = {};
  (rows || []).forEach((r) => {
    if (r && r.key) map[r.key] = r.value;
  });

  const registeredRaw = String(map.supplier_gst_registered || 'false').trim().toLowerCase();
  const gstRegistered = registeredRaw === 'true' || registeredRaw === '1';
  const rateNum = Number(map.supplier_gst_rate);
  const gstRate = Number.isFinite(rateNum) && rateNum >= 0 && rateNum <= 28 ? rateNum : 18;
  const stateName = String(map.supplier_state || '').trim();
  const stateCode = resolveStateCode(stateName, map.supplier_state_code);

  return {
    gst_registered: gstRegistered,
    gstin: String(map.supplier_gstin || '').trim().toUpperCase(),
    legal_name: String(map.supplier_legal_name || 'TouchQR').trim() || 'TouchQR',
    address: String(map.supplier_address || '').trim(),
    state: stateName,
    state_code: stateCode,
    sac_code: String(map.supplier_sac_code || '998314').trim() || '998314',
    gst_rate: gstRate,
    effective_date: String(map.supplier_gst_effective_date || '').trim(),
    support_email: String(map.support_email || 'support@touchqr.in').trim() || 'support@touchqr.in',
    support_phone: String(map.support_phone || '').trim()
  };
}

/**
 * Computes GST-inclusive breakdown according to registration status, effective date,
 * and Indian place-of-supply (CGST+SGST intra-state vs IGST inter-state).
 */
export function calculateGstBreakdown({
  totalAmount,
  supplierConfig,
  customerState = '',
  customerStateCode = '',
  issuedAt = new Date()
}) {
  const total = round2(totalAmount);
  const issuedDate = issuedAt instanceof Date ? issuedAt : new Date(issuedAt);
  const issuedYmd = !isNaN(issuedDate.getTime()) ? issuedDate.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  const effDate = String(supplierConfig?.effective_date || '').trim();
  const effectiveActive = !effDate || issuedYmd >= effDate;
  const applyGst = Boolean(supplierConfig?.gst_registered && supplierConfig?.gstin && effectiveActive && Number(supplierConfig?.gst_rate || 0) > 0);

  const resolvedCustState = String(customerState || '').trim();
  const resolvedCustCode = resolveStateCode(resolvedCustState, customerStateCode);
  const supplierState = String(supplierConfig?.state || '').trim();
  const supplierCode = resolveStateCode(supplierState, supplierConfig?.state_code);

  const placeOfSupply = resolvedCustState
    ? (resolvedCustCode ? `${resolvedCustState} (${resolvedCustCode})` : resolvedCustState)
    : (supplierState ? (supplierCode ? `${supplierState} (${supplierCode})` : supplierState) : 'India');

  if (!applyGst || total <= 0) {
    return {
      is_gst_applied: false,
      document_type: 'NORMAL_INVOICE',
      place_of_supply: placeOfSupply,
      gst_rate: 0,
      taxable_amount: total,
      cgst_rate: 0,
      cgst_amount: 0,
      sgst_rate: 0,
      sgst_amount: 0,
      igst_rate: 0,
      igst_amount: 0,
      gst_amount: 0,
      total_amount: total
    };
  }

  const rate = Number(supplierConfig.gst_rate);
  const taxable = round2(total / (1 + rate / 100));
  const gstAmount = round2(total - taxable);

  // Place of supply rule: same state (or unspecified customer state) => CGST + SGST; different state => IGST
  const hasDifferentCode = Boolean(supplierCode && resolvedCustCode && supplierCode !== resolvedCustCode);
  const hasDifferentName = Boolean(!supplierCode && supplierState && resolvedCustState && supplierState.toLowerCase() !== resolvedCustState.toLowerCase());
  const isInterState = hasDifferentCode || hasDifferentName;

  if (isInterState) {
    return {
      is_gst_applied: true,
      document_type: 'GST_TAX_INVOICE',
      place_of_supply: placeOfSupply,
      gst_rate: rate,
      taxable_amount: taxable,
      cgst_rate: 0,
      cgst_amount: 0,
      sgst_rate: 0,
      sgst_amount: 0,
      igst_rate: rate,
      igst_amount: gstAmount,
      gst_amount: gstAmount,
      total_amount: total
    };
  }

  const halfRate = round2(rate / 2);
  const cgstAmt = round2(gstAmount / 2);
  const sgstAmt = round2(gstAmount - cgstAmt);

  return {
    is_gst_applied: true,
    document_type: 'GST_TAX_INVOICE',
    place_of_supply: placeOfSupply,
    gst_rate: rate,
    taxable_amount: taxable,
    cgst_rate: halfRate,
    cgst_amount: cgstAmt,
    sgst_rate: halfRate,
    sgst_amount: sgstAmt,
    igst_rate: 0,
    igst_amount: 0,
    gst_amount: gstAmount,
    total_amount: total
  };
}

export async function ensureInvoiceForPayment(paymentRow, txQuery = defaultQuery) {
  if (!paymentRow || !paymentRow.id || !paymentRow.restaurant_id) return null;
  const statusUpper = String(paymentRow.status || '').toUpperCase();
  const payType = String(paymentRow.payment_type || '').toLowerCase();
  const amountNum = round2(paymentRow.amount);

  if (statusUpper !== 'SUCCESS' || payType === 'authorization' || amountNum <= 0) {
    return null;
  }

  const existing = await txQuery('SELECT * FROM billing_invoices WHERE payment_id = $1 LIMIT 1', [paymentRow.id]);
  if (existing && existing.length > 0) {
    return existing[0];
  }

  const restoRows = await txQuery('SELECT * FROM restaurants WHERE id = $1 LIMIT 1', [paymentRow.restaurant_id]);
  const resto = restoRows[0] || {};
  const subRows = paymentRow.subscription_id
    ? await txQuery(
      `SELECT s.*, sp.key AS plan_key, sp.name AS plan_name
       FROM subscriptions s
       LEFT JOIN saas_plans sp ON s.plan_id = sp.id
       WHERE s.id = $1 LIMIT 1`,
      [paymentRow.subscription_id]
    )
    : [];
  const sub = subRows[0] || {};
  const supplierConfig = await getSupplierGstConfig(txQuery);

  const issuedAt = paymentRow.paid_at || paymentRow.created_at || new Date().toISOString();
  const customerState = resto.billing_state || resto.state || '';
  const customerStateCode = resolveStateCode(customerState, resto.billing_state_code || '');

  const breakdown = calculateGstBreakdown({
    totalAmount: amountNum,
    supplierConfig,
    customerState,
    customerStateCode,
    issuedAt
  });

  const isYearly = payType.includes('yearly')
    ? true
    : (payType.includes('monthly') ? false : String(sub.billing_cycle || '').toLowerCase() === 'yearly');
  const billingCycle = isYearly ? 'yearly' : 'monthly';
  const periodStartDate = sub.current_period_start || issuedAt;
  let periodEndDate = sub.current_period_end || null;
  if (!periodEndDate) {
    const startObj = new Date(periodStartDate);
    if (!isNaN(startObj.getTime())) {
      const endObj = new Date(startObj);
      if (isYearly) endObj.setFullYear(endObj.getFullYear() + 1);
      else endObj.setMonth(endObj.getMonth() + 1);
      periodEndDate = endObj.toISOString();
    }
  }

  const renMatch = payType.match(/^renewal:([^:]+):/);
  const renPlanKey = renMatch?.[1] ? String(renMatch[1]).trim().toLowerCase() : '';
  const planKey = renPlanKey || sub.plan_key || resto.plan_tier || 'pro';
  let planName = sub.plan_name || String(planKey).toUpperCase();
  if (renPlanKey && renPlanKey !== String(sub.plan_key || '').toLowerCase()) {
    const pRows = await txQuery('SELECT name FROM saas_plans WHERE LOWER(key) = $1 LIMIT 1', [renPlanKey]).catch(() => []);
    planName = pRows?.[0]?.name || String(renPlanKey).toUpperCase();
  }
  const invNumber = formatFyCode('TQ-INV', paymentRow.id, issuedAt);
  const rcpNumber = formatFyCode('TQ-RCP', paymentRow.id, issuedAt);
  const payMethod = paymentRow.payment_method || (String(paymentRow.gateway_payment_id || '').startsWith('ren_') || String(paymentRow.gateway_payment_id || '').startsWith('yr_') ? 'Cashfree Online Payment' : 'AutoPay Mandate / Online UPI');

  await txQuery(
    `INSERT INTO billing_invoices (
      restaurant_id, payment_id, invoice_number, receipt_number, document_type,
      supplier_legal_name, supplier_gstin, supplier_address, supplier_state, supplier_state_code,
      customer_name, customer_legal_name, customer_address, customer_state, customer_state_code,
      customer_pincode, customer_gstin, customer_email, customer_phone,
      plan_key, plan_name, billing_cycle, billing_period_start, billing_period_end,
      sac_code, place_of_supply, is_gst_applied, gst_rate, taxable_amount,
      cgst_rate, cgst_amount, sgst_rate, sgst_amount, igst_rate, igst_amount,
      gst_amount, total_amount, currency, payment_status, refund_status,
      payment_method, gateway_payment_id, issued_at
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15,
      $16, $17, $18, $19,
      $20, $21, $22, $23, $24,
      $25, $26, $27, $28, $29,
      $30, $31, $32, $33, $34, $35,
      $36, $37, $38, $39, $40,
      $41, $42, $43
    ) ON CONFLICT (payment_id) DO NOTHING`,
    [
      paymentRow.restaurant_id,
      paymentRow.id,
      invNumber,
      rcpNumber,
      breakdown.document_type,
      supplierConfig.legal_name,
      breakdown.is_gst_applied ? supplierConfig.gstin : '',
      supplierConfig.address,
      supplierConfig.state,
      supplierConfig.state_code,
      resto.name || 'Business Partner',
      resto.billing_legal_name || resto.name || 'Business Partner',
      resto.billing_address || resto.address || '',
      customerState,
      customerStateCode,
      resto.billing_pincode || resto.pincode || '',
      resto.gstin_number || '',
      resto.billing_email || resto.owner_email || '',
      resto.billing_phone || resto.phone || '',
      planKey,
      planName,
      billingCycle,
      periodStartDate,
      periodEndDate,
      supplierConfig.sac_code,
      breakdown.place_of_supply,
      Boolean(breakdown.is_gst_applied),
      breakdown.gst_rate,
      breakdown.taxable_amount,
      breakdown.cgst_rate,
      breakdown.cgst_amount,
      breakdown.sgst_rate,
      breakdown.sgst_amount,
      breakdown.igst_rate,
      breakdown.igst_amount,
      breakdown.gst_amount,
      breakdown.total_amount,
      paymentRow.currency || 'INR',
      statusUpper,
      paymentRow.refund_status || 'NONE',
      payMethod,
      paymentRow.gateway_payment_id || '',
      issuedAt
    ]
  );

  const created = await txQuery('SELECT * FROM billing_invoices WHERE payment_id = $1 LIMIT 1', [paymentRow.id]);
  return created[0] || null;
}

export async function backfillMissingInvoicesForRestaurant(restaurantId, txQuery = defaultQuery) {
  if (!restaurantId) return [];
  const missingPayments = await txQuery(
    `SELECT p.*
     FROM payments p
     LEFT JOIN billing_invoices bi ON bi.payment_id = p.id
     WHERE p.restaurant_id = $1
       AND UPPER(COALESCE(p.status, '')) = 'SUCCESS'
       AND LOWER(COALESCE(p.payment_type, '')) != 'authorization'
       AND p.amount > 0
       AND bi.id IS NULL
     ORDER BY p.id ASC`,
    [restaurantId]
  );
  const created = [];
  for (const pay of (missingPayments || [])) {
    try {
      const inv = await ensureInvoiceForPayment(pay, txQuery);
      if (inv) created.push(inv);
    } catch (err) {
      console.warn(`Invoice backfill skipped for payment ${pay.id}:`, err.message);
    }
  }
  return created;
}

export async function recordPlanHistory({
  restaurantId,
  subscriptionId = null,
  fromPlanKey = null,
  toPlanKey,
  changeType = 'change',
  effectiveMode = 'immediate',
  amount = 0,
  notes = ''
}, txQuery = defaultQuery) {
  if (!restaurantId || !toPlanKey) return;
  try {
    await txQuery(
      `INSERT INTO subscription_plan_history
        (restaurant_id, subscription_id, from_plan_key, to_plan_key, change_type, effective_mode, amount, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [restaurantId, subscriptionId, fromPlanKey, toPlanKey, changeType, effectiveMode, round2(amount), notes]
    );
  } catch (err) {
    console.warn('Plan history insert skipped:', err.message);
  }
}
