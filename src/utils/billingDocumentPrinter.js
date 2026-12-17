import { formatPriceNumber } from './currencyHelper';

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(d) {
  if (!d) return '-';
  const parsed = new Date(String(d).replace(' ', 'T'));
  if (isNaN(parsed.getTime())) return String(d);
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const BASE_A4_STYLES = `
  @page { size: A4 portrait; margin: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0F172A; margin: 0; padding: 28px 32px; font-size: 13px; line-height: 1.5; background: #FFFFFF; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #064E3B; padding-bottom: 16px; margin-bottom: 22px; }
  .brand { font-size: 26px; font-weight: 900; color: #064E3B; letter-spacing: -0.5px; }
  .subbrand { font-size: 12px; color: #475569; margin-top: 2px; font-weight: 600; }
  .brand-meta { font-size: 11px; color: #64748B; margin-top: 4px; }
  .invoice-title { text-align: right; }
  .invoice-title h2 { margin: 0; font-size: 20px; font-weight: 900; color: #0F172A; letter-spacing: 0.3px; }
  .invoice-title .badge { display: inline-block; background: #ECFDF5; color: #059669; border: 1px solid #A7F3D0; font-size: 11px; font-weight: 800; padding: 2px 10px; border-radius: 999px; margin-bottom: 5px; text-transform: uppercase; }
  .inv-num { font-size: 12px; color: #475569; font-weight: 700; margin-top: 2px; }
  .details-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 22px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 14px 18px; }
  .detail-heading { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: #64748B; margin-bottom: 6px; font-weight: 800; }
  .table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  .table th { background: #064E3B; color: #FFFFFF; text-align: left; padding: 10px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
  .table td { padding: 12px; border-bottom: 1px solid #E2E8F0; font-size: 13px; vertical-align: top; }
  .summary-box { margin-left: auto; width: 290px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 16px; margin-bottom: 24px; }
  .summary-row { display: flex; justify-content: space-between; font-size: 12.5px; color: #475569; padding: 3px 0; }
  .summary-total { display: flex; justify-content: space-between; font-size: 15px; font-weight: 900; color: #064E3B; border-top: 1.5px solid #064E3B; margin-top: 6px; padding-top: 8px; }
  .note-box { background: #F8FAFC; border: 1px dashed #CBD5E1; border-radius: 8px; padding: 10px 14px; font-size: 11.5px; color: #475569; margin-bottom: 20px; }
  .footer { text-align: center; margin-top: 28px; font-size: 11px; color: #64748B; border-top: 1px solid #E2E8F0; padding-top: 16px; line-height: 1.6; }
  @media print {
    body { padding: 16mm 14mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;

export function openPrintHtml(html, onPopupBlocked) {
  try {
    const cleanHtml = String(html || '').replace(/<script>[\s\S]*?<\/script>/gi, '');
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!doc) {
      iframe.remove();
      if (typeof onPopupBlocked === 'function') onPopupBlocked();
      return false;
    }

    doc.open();
    doc.write(cleanHtml);
    doc.close();

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch {
        if (typeof onPopupBlocked === 'function') onPopupBlocked();
      }
      const cleanup = () => {
        try { iframe.remove(); } catch {}
      };
      if (iframe.contentWindow) {
        iframe.contentWindow.onafterprint = cleanup;
      }
      setTimeout(cleanup, 60000);
    };

    setTimeout(triggerPrint, 120);
    return true;
  } catch {
    if (typeof onPopupBlocked === 'function') onPopupBlocked();
    return false;
  }
}

export function printBillingDocument(doc, docKind = 'PAYMENT_RECEIPT', { sym = '₹', onPopupBlocked } = {}) {
  if (!doc) return;
  const isGst = Boolean(doc.is_gst_applied);
  const isReceipt = docKind === 'PAYMENT_RECEIPT';
  const effectiveKind = isReceipt ? 'PAYMENT_RECEIPT' : (isGst ? 'GST_TAX_INVOICE' : 'NORMAL_INVOICE');

  const docTitle = effectiveKind === 'PAYMENT_RECEIPT'
    ? 'PAYMENT RECEIPT'
    : (effectiveKind === 'GST_TAX_INVOICE' ? 'TAX INVOICE' : 'INVOICE');
  const docCode = effectiveKind === 'PAYMENT_RECEIPT'
    ? (doc.receipt_number || doc.invoice_number || `TQ-RCP-${doc.id}`)
    : (doc.invoice_number || `TQ-INV-${doc.id}`);

  const totalFmt = formatPriceNumber(doc.total_amount ?? doc.amount ?? 0);
  const taxableFmt = formatPriceNumber(doc.taxable_amount ?? doc.total_amount ?? doc.amount ?? 0);
  const cgstAmt = Number(doc.cgst_amount || 0);
  const sgstAmt = Number(doc.sgst_amount || 0);
  const igstAmt = Number(doc.igst_amount || 0);
  const gstAmt = Number(doc.gst_amount || 0);

  const statusText = String(doc.refund_status || '').toUpperCase() === 'REFUNDED'
    ? 'REFUNDED'
    : (String(doc.payment_status || doc.status || 'SUCCESS').toUpperCase() === 'SUCCESS' ? 'PAID' : String(doc.payment_status || doc.status || '').toUpperCase());

  const periodStart = fmtDate(doc.billing_period_start || doc.issued_at || doc.paid_at);
  const periodEnd = doc.billing_period_end ? fmtDate(doc.billing_period_end) : '';
  const periodLabel = periodEnd ? `${periodStart} – ${periodEnd}` : (doc.billing_cycle || 'Monthly');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(docTitle)} ${esc(docCode)} - TouchQR</title>
  <style>${BASE_A4_STYLES}</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></div>
      <div class="subbrand">${esc(doc.supplier_legal_name || 'TouchQR')} &bull; Smart QR Ordering &amp; Operations Platform</div>
      ${doc.supplier_address ? `<div class="brand-meta">${esc(doc.supplier_address)}</div>` : ''}
      ${effectiveKind === 'GST_TAX_INVOICE' && doc.supplier_gstin ? `<div class="brand-meta"><strong>Supplier GSTIN:</strong> ${esc(doc.supplier_gstin)}</div>` : ''}
      <div class="brand-meta">touchqr.in &bull; support@touchqr.in</div>
    </div>
    <div class="invoice-title">
      <span class="badge">${esc(statusText)}</span>
      <h2>${esc(docTitle)}</h2>
      <div class="inv-num">${esc(docCode)}</div>
    </div>
  </div>

  <div class="details-grid">
    <div>
      <span class="detail-heading">Billed To</span>
      <div style="font-weight:800;font-size:14px;color:#0F172A;">${esc(doc.customer_legal_name || doc.customer_name || 'Business Partner')}</div>
      ${doc.customer_name && doc.customer_legal_name && doc.customer_name !== doc.customer_legal_name ? `<div style="font-size:12px;color:#475569;">Restaurant: ${esc(doc.customer_name)}</div>` : ''}
      ${doc.customer_phone ? `<div>Ph: ${esc(doc.customer_phone)}</div>` : ''}
      ${doc.customer_email ? `<div>Email: ${esc(doc.customer_email)}</div>` : ''}
      ${doc.customer_gstin ? `<div><strong>GSTIN:</strong> ${esc(doc.customer_gstin)}</div>` : ''}
      ${doc.customer_address ? `<div style="color:#475569;margin-top:2px;">${esc(doc.customer_address)}${doc.customer_state ? `, ${esc(doc.customer_state)}` : ''}${doc.customer_pincode ? ` - ${esc(doc.customer_pincode)}` : ''}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <span class="detail-heading">${isReceipt ? 'Receipt Details' : 'Invoice Details'}</span>
      <div><strong>Date:</strong> ${esc(fmtDate(doc.issued_at || doc.paid_at || doc.created_at))}</div>
      ${isReceipt && doc.invoice_number ? `<div><strong>Related Invoice:</strong> ${esc(doc.invoice_number)}</div>` : ''}
      <div><strong>Transaction ID:</strong> ${esc(doc.gateway_payment_id || doc.id)}</div>
      <div><strong>Payment Method:</strong> ${esc(doc.payment_method || 'Cashfree Online Payment')}</div>
      ${effectiveKind === 'GST_TAX_INVOICE' ? `<div><strong>Place of Supply:</strong> ${esc(doc.place_of_supply || 'India')}</div>` : ''}
      <div><strong>Status:</strong> <span style="color:#059669;font-weight:800;">${esc(statusText)}</span></div>
    </div>
  </div>

  <table class="table">
    <thead>
      <tr>
        <th>Description</th>
        ${effectiveKind === 'GST_TAX_INVOICE' ? '<th style="text-align:center;width:85px;">SAC</th>' : ''}
        <th style="text-align:center;width:140px;">Billing Period</th>
        <th style="text-align:right;width:120px;">${effectiveKind === 'GST_TAX_INVOICE' ? 'Taxable' : 'Amount'}</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>
          <div style="font-weight:700;color:#0F172A;">TouchQR ${esc(doc.plan_name || String(doc.plan_key || 'PRO').toUpperCase())} Subscription</div>
          <div style="font-size:11px;color:#64748B;margin-top:2px;">Cloud SaaS access for QR menus, POS billing, KDS, Waiter App and reports (${esc(doc.billing_cycle || 'monthly')})</div>
        </td>
        ${effectiveKind === 'GST_TAX_INVOICE' ? `<td style="text-align:center;color:#475569;font-weight:600;">${esc(doc.sac_code || '998314')}</td>` : ''}
        <td style="text-align:center;color:#475569;font-weight:600;font-size:12px;">${esc(periodLabel)}</td>
        <td style="text-align:right;font-weight:700;">${esc(sym)}${esc(effectiveKind === 'GST_TAX_INVOICE' ? taxableFmt : totalFmt)}</td>
      </tr>
    </tbody>
  </table>

  <div class="summary-box">
    <div class="summary-row">
      <span>${effectiveKind === 'GST_TAX_INVOICE' ? 'Taxable Value' : 'Subtotal'}</span>
      <span>${esc(sym)}${esc(effectiveKind === 'GST_TAX_INVOICE' ? taxableFmt : totalFmt)}</span>
    </div>
    ${effectiveKind === 'GST_TAX_INVOICE' && cgstAmt > 0 ? `
      <div class="summary-row"><span>CGST (${esc(doc.cgst_rate)}%)</span><span>${esc(sym)}${esc(formatPriceNumber(cgstAmt))}</span></div>
      <div class="summary-row"><span>SGST (${esc(doc.sgst_rate)}%)</span><span>${esc(sym)}${esc(formatPriceNumber(sgstAmt))}</span></div>
    ` : ''}
    ${effectiveKind === 'GST_TAX_INVOICE' && igstAmt > 0 ? `
      <div class="summary-row"><span>IGST (${esc(doc.igst_rate)}%)</span><span>${esc(sym)}${esc(formatPriceNumber(igstAmt))}</span></div>
    ` : ''}
    ${effectiveKind === 'GST_TAX_INVOICE' ? `
      <div class="summary-row"><span>Total GST (${esc(doc.gst_rate)}%)</span><span>${esc(sym)}${esc(formatPriceNumber(gstAmt))}</span></div>
    ` : ''}
    <div class="summary-row"><span>Balance Due</span><span>${esc(sym)}0</span></div>
    <div class="summary-total">
      <span>${isReceipt ? 'Amount Paid' : 'Total Invoice Amount'}</span>
      <span>${esc(sym)}${esc(totalFmt)}</span>
    </div>
  </div>

  <div class="footer">
    <strong>Thank you for partnering with TouchQR.</strong><br/>
    This is a computer-generated ${isReceipt ? 'payment receipt' : 'invoice'} (no signature required). For queries, contact support@touchqr.in
  </div>

  <script>window.focus(); setTimeout(function() { window.print(); }, 250);</script>
</body>
</html>`;

  openPrintHtml(html, onPopupBlocked);
}

export function printMonthlyBillingReport({ reportData, billingDetails, fromDate, toDate, statusFilter = 'all', sym = '₹', onPopupBlocked }) {
  const totals = reportData?.totals || {};
  const invoices = Array.isArray(reportData?.invoices) ? reportData.invoices : [];
  const rangeLabel = fromDate || toDate ? `${fromDate || 'Start'} to ${toDate || 'Present'}` : 'All Recorded Periods';
  const statusLabel = statusFilter && statusFilter !== 'all' ? statusFilter.toUpperCase() : 'ALL';
  const generatedOn = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const hasGst = Number(totals.gst_amount || 0) > 0 || invoices.some((inv) => Boolean(inv.is_gst_applied));

  const rowsHtml = invoices.map((inv) => {
    const isRef = String(inv.refund_status || '').toUpperCase() === 'REFUNDED';
    const stBadge = isRef ? 'REFUNDED' : (String(inv.payment_status || 'SUCCESS').toUpperCase() === 'SUCCESS' ? 'PAID' : String(inv.payment_status || '').toUpperCase());
    if (!hasGst) {
      return `
        <tr>
          <td>
            <strong>${esc(inv.invoice_number)}</strong>
            ${inv.gateway_payment_id ? `<div style="font-size:10px;color:#64748B;">${esc(inv.gateway_payment_id)}</div>` : ''}
          </td>
          <td>${esc(fmtDate(inv.issued_at || inv.created_at))}</td>
          <td>
            <div>${esc(inv.plan_name || inv.plan_key)}</div>
            <div style="font-size:10px;color:#64748B;text-transform:capitalize;">${esc(inv.billing_cycle || 'monthly')}</div>
          </td>
          <td>Invoice</td>
          <td><span style="font-size:10px;font-weight:800;color:${isRef ? '#1D4ED8' : '#059669'};">${esc(stBadge)}</span></td>
          <td style="text-align:right;"><strong>${esc(sym)}${esc(formatPriceNumber(inv.total_amount || 0))}</strong></td>
        </tr>
      `;
    }
    return `
      <tr>
        <td>
          <strong>${esc(inv.invoice_number)}</strong>
          ${inv.gateway_payment_id ? `<div style="font-size:10px;color:#64748B;">${esc(inv.gateway_payment_id)}</div>` : ''}
        </td>
        <td>${esc(fmtDate(inv.issued_at || inv.created_at))}</td>
        <td>
          <div>${esc(inv.plan_name || inv.plan_key)}</div>
          <div style="font-size:10px;color:#64748B;text-transform:capitalize;">${esc(inv.billing_cycle || 'monthly')}</div>
        </td>
        <td>${esc(inv.document_type === 'GST_TAX_INVOICE' ? 'GST Tax Invoice' : 'Normal Invoice')}</td>
        <td><span style="font-size:10px;font-weight:800;color:${isRef ? '#1D4ED8' : '#059669'};">${esc(stBadge)}</span></td>
        <td style="text-align:right;">${esc(sym)}${esc(formatPriceNumber(inv.taxable_amount || 0))}</td>
        <td style="text-align:right;">${esc(sym)}${esc(formatPriceNumber(inv.gst_amount || 0))}</td>
        <td style="text-align:right;"><strong>${esc(sym)}${esc(formatPriceNumber(inv.total_amount || 0))}</strong></td>
      </tr>
    `;
  }).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Monthly Billing Report - TouchQR</title>
  <style>
    ${BASE_A4_STYLES}
    .kpi-grid { display: grid; grid-template-columns: repeat(${hasGst ? 4 : 2}, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi-card { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 12px; }
    .kpi-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748B; font-weight: 800; }
    .kpi-val { font-size: 16px; font-weight: 900; color: #064E3B; margin-top: 3px; }
    .table tfoot td { background: #ECFDF5; font-weight: 900; color: #064E3B; border-top: 2px solid #064E3B; border-bottom: none; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></div>
      <div class="subbrand">Billing &amp; Subscription Statement</div>
      <div class="brand-meta">touchqr.in &bull; support@touchqr.in</div>
    </div>
    <div class="invoice-title">
      <span class="badge">${hasGst ? 'GST Statement' : 'Statement'}</span>
      <h2>MONTHLY BILLING REPORT</h2>
      <div class="inv-num">${esc(rangeLabel)} &bull; Status: ${esc(statusLabel)}</div>
    </div>
  </div>

  <div class="details-grid">
    <div>
      <span class="detail-heading">Account / Business</span>
      <div style="font-weight:800;font-size:14px;color:#0F172A;">${esc(billingDetails?.business_legal_name || billingDetails?.restaurant_name || 'Partner Account')}</div>
      ${billingDetails?.billing_address ? `<div style="color:#475569;font-size:12px;">${esc(billingDetails.billing_address)}${billingDetails?.billing_state ? `, ${esc(billingDetails.billing_state)}` : ''}${billingDetails?.billing_pincode ? ` - ${esc(billingDetails.billing_pincode)}` : ''}</div>` : ''}
      ${hasGst && billingDetails?.gstin_number ? `<div><strong>Customer GSTIN:</strong> ${esc(billingDetails.gstin_number)}</div>` : ''}
    </div>
    <div style="text-align:right;">
      <span class="detail-heading">Report Metadata</span>
      <div><strong>Period:</strong> ${esc(rangeLabel)}</div>
      <div><strong>Filter:</strong> ${esc(statusLabel)}</div>
      <div><strong>Generated:</strong> ${esc(generatedOn)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Invoices</div>
      <div class="kpi-val">${esc(totals.count || 0)}</div>
    </div>
    ${hasGst ? `
      <div class="kpi-card">
        <div class="kpi-label">Taxable Total</div>
        <div class="kpi-val">${esc(sym)}${esc(formatPriceNumber(totals.taxable_amount || 0))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total GST</div>
        <div class="kpi-val">${esc(sym)}${esc(formatPriceNumber(totals.gst_amount || 0))}</div>
      </div>
    ` : ''}
    <div class="kpi-card">
      <div class="kpi-label">Total Paid</div>
      <div class="kpi-val">${esc(sym)}${esc(formatPriceNumber(totals.total_amount || 0))}</div>
    </div>
  </div>

  <table class="table">
    <thead>
      <tr>
        <th>Invoice / Txn</th>
        <th>Date</th>
        <th>Plan</th>
        <th>Type</th>
        <th>Status</th>
        ${hasGst ? '<th style="text-align:right;">Taxable</th><th style="text-align:right;">GST</th>' : ''}
        <th style="text-align:right;">${hasGst ? 'Total' : 'Amount'}</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="${hasGst ? 8 : 6}" style="text-align:center;color:#64748B;">No billing records in selected period.</td></tr>`}
    </tbody>
    ${invoices.length > 0 ? `
      <tfoot>
        <tr>
          <td colspan="5">TOTAL (${esc(totals.count || invoices.length)} Invoices)</td>
          ${hasGst ? `<td style="text-align:right;">${esc(sym)}${esc(formatPriceNumber(totals.taxable_amount || 0))}</td><td style="text-align:right;">${esc(sym)}${esc(formatPriceNumber(totals.gst_amount || 0))}</td>` : ''}
          <td style="text-align:right;">${esc(sym)}${esc(formatPriceNumber(totals.total_amount || 0))}</td>
        </tr>
      </tfoot>
    ` : ''}
  </table>

  <div class="footer">
    <strong>TouchQR Billing &amp; Subscription Management</strong><br/>
    ${hasGst ? `CGST/SGST: ${esc(sym)}${esc(formatPriceNumber((totals.cgst_amount || 0) + (totals.sgst_amount || 0)))} &bull; IGST: ${esc(sym)}${esc(formatPriceNumber(totals.igst_amount || 0))} &bull; ` : ''}Queries: support@touchqr.in
  </div>
  <script>window.focus(); setTimeout(function() { window.print(); }, 250);</script>
</body>
</html>`;

  openPrintHtml(html, onPopupBlocked);
}
