process.env.NODE_ENV = 'test';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateBillDetails, formatOrderLocation, buildUpiPaymentUri } from '../../src/utils/billingHelper.js';
import { resolveTakeawayToken } from '../../src/utils/orderNumberHelper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    failed += 1;
  }
}

runTest('calculateBillDetails normalizes currency, computes savings, isolates settled/unsettled rounds, and avoids float drift', () => {
  const hiddenCurr = calculateBillDetails(
    { id: 1, session_id: 's1', items: [{ name: 'Tea', price: 19.99, regular_price: 25, qty: 2 }] },
    [],
    { currency_symbol: 'none', gst_enabled: 0 }
  );
  assert.equal(hiddenCurr.currency, '');
  assert.equal(hiddenCurr.subtotal, 39.98);
  assert.equal(hiddenCurr.savingsAmount, 10.02);
  assert.equal(hiddenCurr.serviceChargeAmount, 0);
  assert.equal(hiddenCurr.isGst, false);
  assert.equal(hiddenCurr.gstRate, 0);

  // Settled Round 1 receipt must NOT include unsettled Round 2
  const settledRound1 = { id: 10, session_id: 'sess-10', round_number: 1, is_settled: 1, items: [{ name: 'Dosa', price: 100, quantity: 1 }] };
  const unsettledRound2 = { id: 11, session_id: 'sess-10', round_number: 2, is_settled: 0, items: [{ name: 'Coffee', price: 50, quantity: 1 }] };
  const reprintedR1 = calculateBillDetails(
    settledRound1,
    [settledRound1, unsettledRound2],
    { currency_symbol: '₹ INR', gst_enabled: 'true', gst_invoice_enabled: true }
  );
  assert.equal(reprintedR1.currency, '₹');
  assert.equal(reprintedR1.totalRoundsCount, 1);
  assert.equal(reprintedR1.subtotal, 100);
  assert.equal(reprintedR1.cgst, 2.5);
  assert.equal(reprintedR1.sgst, 2.5);
  assert.equal(reprintedR1.grandTotal, 105);
  assert.equal(reprintedR1.isGst, true);
  assert.equal(reprintedR1.gstRate, 5);
});

runTest('formatOrderLocation, resolveTakeawayToken, and buildUpiPaymentUri handle edge cases cleanly', () => {
  assert.equal(resolveTakeawayToken({ counter_token: 'C-07' }), 'C-07');
  assert.equal(formatOrderLocation({ token_number: 7 }), 'Takeaway • Token TK-07');
  assert.equal(formatOrderLocation({ table_number: '' }, { business_type: 'hotel_resort' }), 'Hotel Room');
  assert.equal(formatOrderLocation({ table_number: '' }, { service_model: 'cinema' }), 'Cinema Seat');
  assert.equal(formatOrderLocation({ space_type: 'cabin', table_number: '' }, {}), 'Private Cabin');
  assert.equal(formatOrderLocation({ space_type: 'vip', table_number: '' }, {}), 'VIP Lounge');
  assert.equal(formatOrderLocation({ table_number: 'S2_B_14' }, {}), 'Screen 2 Row B Seat 14');
  assert.equal(formatOrderLocation({ order_type: 'delivery', delivery_location: 'Sector 21' }, {}), 'Delivery • Sector 21');

  const upi = buildUpiPaymentUri({ upiId: 'shop<evil>@upi>', payeeName: 'Shop', amount: 120 });
  assert.ok(upi && !upi.includes('<') && !upi.includes('>'));
});

runTest('OrdersView and PosBillingView enforce Floor Map session total, KDS active lock, GST flags, and sequential prints', () => {
  const ordersSrc = read('src/components/Admin/views/OrdersView.jsx');
  assert.match(ordersSrc, /space\.spaceSessionTotal \|\| space\.activeOrder\.total_amount/);
  assert.equal(ordersSrc.includes('space.sessionTotal'), false);
  assert.match(ordersSrc, /if \(isSettled && sentToKds && \['accepted', 'kitchen', 'preparing', 'ready'\]\.includes\(statusLower\)\)/);
  assert.match(ordersSrc, /const handleAcceptAndPrintKot = async \(order\)/);
  assert.match(ordersSrc, /updated = await onUpdateStatus\(order\.id, 'kitchen', \{ skipAutoKot: true \}\)/);
  assert.match(ordersSrc, /isCounterOrderSpace\(ord\) && onOpenAcceptRouting/);
  assert.match(ordersSrc, /getCurrencySymbol\(currencySymbol\)/);
  assert.match(ordersSrc, /formatPriceNumber\(displayGrand\)/);

  const posSrc = read('src/components/Admin/views/PosBillingView.jsx');
  assert.match(posSrc, /rawPlanGst === '0'/);
  assert.match(posSrc, /await onPrintKot\(orderData\)/);
  assert.match(posSrc, /await onPrintBill\(orderData, paymentMethod\.toUpperCase\(\)\)/);
});

runTest('KdsDisplayView, StandaloneKdsPage, and BillCompletedModal keep location prefixes, UTC dates, hidden currency, and offer savings consistent', () => {
  const kdsView = read('src/components/Admin/views/KdsDisplayView.jsx');
  assert.match(kdsView, /formatKdsLocation\(ord\.table_number, ord\.space_type, resolvedKdsPrefix\)/);
  assert.match(kdsView, /formatKdsLocation\(order\.table_number, order\.space_type, resolvedKdsPrefix\)/);

  const standaloneKds = read('src/components/Admin/views/StandaloneKdsPage.jsx');
  assert.match(standaloneKds, /formatKdsLocation\(ord\.table_number, ord\.space_type, resolvedKdsPrefix\)/);
  assert.match(standaloneKds, /formatKdsLocation\(order\.table_number, order\.space_type, resolvedKdsPrefix\)/);

  const completedModal = read('src/components/BillCompletedModal.jsx');
  assert.match(completedModal, /summary\.currency_symbol !== undefined && summary\.currency_symbol !== null/);
  assert.match(completedModal, /parseReceiptDateUtcSafe/);
  assert.match(completedModal, /offerSavings/);
  assert.match(completedModal, /win\.opener\s*=\s*null/);

  const appSrc = read('src/App.jsx');
  assert.match(appSrc, /\{trackCurrency\}\{formatPriceNumber\(trackSubtotal\)\}/);
  assert.match(appSrc, /\{trackCurrency\}\{formatPriceNumber\(trackTax\)\}/);

  const publicApiSrc = read('server/routes/api.js');
  assert.match(publicApiSrc, /const roundedSub = Math\.round\(runningSubtotal \* 100\) \/ 100/);
  assert.match(publicApiSrc, /savings_amount: roundedSavings/);
  assert.match(publicApiSrc, /const sessionSubtotal = Math\.round\(runningSubtotal \* 100\) \/ 100/);
});

runTest('AdminDashboard fixes RawBT location/timezone/KOT format, getBillHTML GST/58mm layout, print queue, and snapshot staleness', () => {
  const adminSrc = read('src/components/Admin/AdminDashboard.jsx');

  // RawBT fixes
  const rawBtStart = adminSrc.indexOf('const generateRawBTText = (');
  const silentStart = adminSrc.indexOf('const silentIframePrint = (');
  assert.ok(rawBtStart !== -1 && silentStart > rawBtStart);
  const rawBtBlock = adminSrc.slice(rawBtStart, silentStart);
  assert.match(rawBtBlock, /formatDateTimeString\(order\.created_at \|\| Date\.now\(\)\)/);
  assert.equal(rawBtBlock.includes('new Date(order.created_at || Date.now()).toLocaleTimeString'), false);
  assert.equal(rawBtBlock.includes('TOTAL BILL:'), false);
  assert.match(rawBtBlock, /TOTAL ITEMS IN TICKET:/);
  assert.match(rawBtBlock, /Location: \$\{spaceLoc\}/);
  assert.match(rawBtBlock, /KOT \$\{resolveBusinessOrderNumber\(ord\)\}/);
  assert.match(rawBtBlock, /colWidth = is80mm \? 42 : 32/);

  // getBillHTML fixes
  const getBillStart = adminSrc.indexOf('const getBillHTML = (');
  const kotPrintStart = adminSrc.indexOf('const handlePrintKOT = (');
  const getBillBlock = adminSrc.slice(getBillStart, kotPrintStart);
  assert.match(getBillBlock, /activeBillData\.isGst !== undefined \? activeBillData\.isGst : \(cgst > 0 \|\| sgst > 0\)/);
  assert.match(getBillBlock, /halfGstRateLabel/);
  assert.match(getBillBlock, /Offer Savings:/);
  assert.match(getBillBlock, /table-layout:auto/);

  // Queueing, reprint sync, preview paperWidth, and fresh snapshot check
  assert.match(adminSrc, /activePrintKeysRef = useRef\(new Set\(\)\)/);
  assert.match(adminSrc, /printQueueRef = useRef\(Promise\.resolve\(\)\)/);
  assert.match(adminSrc, /Number\(logData\.is_reprint\) === 1/);
  assert.match(adminSrc, /getKOTHTML\(order, isReprint, settingsForm\.printer_paper_width \|\| '80mm'\)/);
  assert.match(adminSrc, /const isOrderSettledOrRemoved = !freshTargetOrder \|\| targetSettledLive/);
  assert.match(adminSrc, /formatDateTimeString\(order\.created_at \|\| Date\.now\(\)\)/);
  assert.match(adminSrc, /_bill_\$\{isPaidJob \? 'paid' : 'slip'\}/);
  assert.match(adminSrc, /silentIframePrint\(htmlContent, order, 'bill', isReprint, paymentMode, upiUri, billDataOverride\)/);

  // Backend unique counter session_id entropy
  const serverAdminSrc = read('server/routes/admin.js');
  assert.match(serverAdminSrc, /sess_\$\{targetId\}_counter_\$\{Date\.now\(\)\}_\$\{Math\.random\(\)\.toString\(36\)\.slice\(2, 6\)\}/);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
