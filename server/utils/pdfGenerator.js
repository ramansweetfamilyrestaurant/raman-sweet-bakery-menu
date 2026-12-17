function pdfEsc(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .trim();
}

function fmtDate(d) {
  if (!d) return '-';
  let dt;
  if (d instanceof Date) {
    dt = d;
  } else {
    const s = String(d).trim();
    dt = new Date(s.includes('T') || /^\w{3}\s/.test(s) ? s : s.replace(' ', 'T'));
  }
  if (isNaN(dt.getTime())) return String(d).slice(0, 10);
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMoney(val) {
  const n = Number(val || 0);
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function wrapText(text, maxChars = 48) {
  const words = pdfEsc(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
}

export function generateInvoicePdfBuffer(inv, kind = 'invoice') {
  const isReceipt = String(kind).toLowerCase() === 'receipt' || String(kind).toUpperCase() === 'PAYMENT_RECEIPT';
  const isGst = !isReceipt && Boolean(inv.is_gst_applied);
  const title = isReceipt ? 'PAYMENT RECEIPT' : (isGst ? 'TAX INVOICE' : 'INVOICE');
  const code = isReceipt ? (inv.receipt_number || inv.invoice_number || `TQ-RCP-${inv.id}`) : (inv.invoice_number || `TQ-INV-${inv.id}`);

  const cmds = [];
  const text = (x, y, str, size = 10, bold = false, rgb = [0.06, 0.09, 0.16]) => {
    const font = bold ? '/F2' : '/F1';
    cmds.push(`BT ${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x} ${y} Tm (${pdfEsc(str)}) Tj ET`);
  };
  const rect = (x, y, w, h, rgb) => {
    cmds.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg ${x} ${y} ${w} ${h} re f`);
  };
  const line = (x1, y1, x2, y2, width = 1, rgb = [0.89, 0.91, 0.94]) => {
    cmds.push(`${width} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Top Clean White Header (matches TouchQR A4 HTML template)
  text(40, 795, 'Touch', 22, true, [0.039, 0.478, 0.133]); // #0A7A22
  text(107, 795, 'QR', 22, true, [0.851, 0.467, 0.024]);   // #D97706
  const subBrand = inv.supplier_legal_name && inv.supplier_legal_name !== 'TouchQR'
    ? `${inv.supplier_legal_name} | Smart QR Ordering & Operations Platform`
    : 'Smart QR Ordering & Operations Platform';
  let hy = 780;
  text(40, hy, subBrand, 9, false, [0.39, 0.45, 0.55]);
  hy -= 12;
  if (inv.supplier_address) {
    text(40, hy, String(inv.supplier_address).slice(0, 62), 8.2, false, [0.39, 0.45, 0.55]);
    hy -= 11;
  }
  if (isGst && inv.supplier_gstin) {
    text(40, hy, `Supplier GSTIN: ${inv.supplier_gstin}`, 8.5, true, [0.06, 0.09, 0.16]);
    hy -= 11;
  }
  text(40, hy, 'touchqr.in  |  support@touchqr.in', 8.5, false, [0.39, 0.45, 0.55]);

  const statusStr = String(inv.refund_status || '').toUpperCase() === 'REFUNDED' ? 'REFUNDED' : 'PAID';
  const badgeW = statusStr === 'REFUNDED' ? 68 : 48;
  const badgeX = 555 - badgeW;
  rect(badgeX, 804, badgeW, 16, statusStr === 'REFUNDED' ? [0.996, 0.949, 0.949] : [0.925, 0.992, 0.961]);
  text(badgeX + 10, 809, statusStr, 8.5, true, statusStr === 'REFUNDED' ? [0.86, 0.15, 0.15] : [0.02, 0.588, 0.412]);

  const titleX = title === 'PAYMENT RECEIPT' ? 405 : (title === 'TAX INVOICE' ? 445 : 478);
  text(titleX, 783, title, 16, true, [0.059, 0.09, 0.165]); // #0F172A
  const codeX = Math.max(380, 555 - (String(code).length * 5.6));
  text(codeX, 768, code, 9.5, true, [0.28, 0.33, 0.41]);
  line(40, 740, 555, 740, 2, [0.024, 0.306, 0.231]); // 2px #064E3B bottom border

  // Details Box
  rect(40, 598, 515, 130, [0.973, 0.98, 0.988]);
  line(40, 598, 555, 598, 0.8);
  line(40, 728, 555, 728, 0.8);

  text(56, 711, 'BILLED TO', 8.5, true, [0.39, 0.45, 0.55]);
  text(56, 695, inv.customer_legal_name || inv.customer_name || 'Business Partner', 11, true);
  let cy = 681;
  if (inv.customer_name && inv.customer_legal_name && inv.customer_name !== inv.customer_legal_name) {
    text(56, cy, `Restaurant: ${inv.customer_name}`, 8.8, false, [0.28, 0.33, 0.41]);
    cy -= 12;
  }
  if (inv.customer_phone) {
    text(56, cy, `Phone: ${inv.customer_phone}`, 9, false, [0.28, 0.33, 0.41]);
    cy -= 12;
  }
  if (inv.customer_email) {
    text(56, cy, `Email: ${inv.customer_email}`, 9, false, [0.28, 0.33, 0.41]);
    cy -= 12;
  }
  if (inv.customer_gstin) {
    text(56, cy, `GSTIN: ${inv.customer_gstin}`, 9, true, [0.06, 0.09, 0.16]);
    cy -= 12;
  }
  const rawAddrParts = [inv.customer_address, inv.customer_state, inv.customer_pincode]
    .filter(Boolean)
    .join(',')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const seenAddr = new Set();
  const dedupedAddr = [];
  for (const part of rawAddrParts) {
    const low = part.toLowerCase();
    if (!seenAddr.has(low)) {
      seenAddr.add(low);
      dedupedAddr.push(part);
    }
  }
  for (const al of wrapText(dedupedAddr.join(', '), 44).slice(0, 2)) {
    text(56, cy, al, 8.5, false, [0.39, 0.45, 0.55]);
    cy -= 11;
  }

  text(340, 711, isReceipt ? 'RECEIPT DETAILS' : 'INVOICE DETAILS', 8.5, true, [0.39, 0.45, 0.55]);
  text(340, 695, `Date: ${fmtDate(inv.issued_at || inv.created_at)}`, 9.5, false);
  let ry = 681;
  if (isReceipt && inv.invoice_number) {
    text(340, ry, `Related Invoice: ${inv.invoice_number}`, 9, false, [0.28, 0.33, 0.41]);
    ry -= 13;
  }
  text(340, ry, `Txn ID: ${inv.gateway_payment_id || inv.id}`, 9, false, [0.28, 0.33, 0.41]);
  ry -= 13;
  text(340, ry, `Method: ${inv.payment_method || 'Cashfree Online'}`, 9, false, [0.28, 0.33, 0.41]);
  ry -= 13;
  if (isGst) {
    text(340, ry, `Place of Supply: ${inv.place_of_supply || 'India'}`, 9, false, [0.28, 0.33, 0.41]);
    ry -= 13;
  }
  text(340, ry, `Status: ${statusStr}`, 9, true, statusStr === 'REFUNDED' ? [0.86, 0.15, 0.15] : [0.02, 0.588, 0.412]);

  // Table Header
  rect(40, 564, 515, 24, [0.024, 0.306, 0.231]);
  text(52, 572, 'DESCRIPTION', 9, true, [1, 1, 1]);
  if (isGst) text(305, 572, 'SAC', 9, true, [1, 1, 1]);
  text(355, 572, 'PERIOD', 9, true, [1, 1, 1]);
  text(485, 572, isGst ? 'TAXABLE' : 'AMOUNT', 9, true, [1, 1, 1]);

  // Table Row
  const planTitle = `TouchQR ${(inv.plan_name || inv.plan_key || 'PRO').toUpperCase()} Subscription`;
  const pStart = fmtDate(inv.billing_period_start || inv.issued_at);
  const pEnd = inv.billing_period_end ? fmtDate(inv.billing_period_end) : '';
  const periodTxt = pEnd ? `${pStart} - ${pEnd}` : (inv.billing_cycle || 'Monthly');
  const taxableVal = Number(inv.taxable_amount ?? inv.total_amount ?? 0);
  const totalVal = Number(inv.total_amount ?? 0);

  text(52, 542, planTitle, 10, true);
  text(52, 528, `Cloud SaaS access for QR menus, POS, KDS & reports (${inv.billing_cycle || 'monthly'})`, 8.2, false, [0.39, 0.45, 0.55]);
  if (isGst) text(305, 542, inv.sac_code || '998314', 9.5, false);
  text(355, 542, periodTxt.slice(0, 32), 8.5, false, [0.28, 0.33, 0.41]);
  text(475, 542, fmtMoney(isGst ? taxableVal : totalVal), 10, true);
  line(40, 516, 555, 516, 0.8);

  // Totals Box
  const hasCgstSgst = isGst && Number(inv.cgst_amount || 0) > 0;
  const hasIgst = isGst && !hasCgstSgst && Number(inv.igst_amount || 0) > 0;
  const extraTaxRows = isGst ? (hasCgstSgst ? 3 : (hasIgst ? 2 : 1)) : 0; // CGST+SGST+TotalGST or IGST+TotalGST
  const boxRows = 2 + extraTaxRows + 1; // Subtotal/Taxable + taxes + Balance Due + Total
  const boxH = 18 + (boxRows * 14) + 14;
  const boxY = 502 - boxH;
  rect(325, boxY, 230, boxH, [0.973, 0.98, 0.988]);

  let sy = 486;
  text(339, sy, isGst ? 'Taxable Value:' : 'Subtotal:', 9.5, false, [0.28, 0.33, 0.41]);
  text(468, sy, fmtMoney(isGst ? taxableVal : totalVal), 9.5, true);
  sy -= 15;

  if (isGst) {
    if (hasCgstSgst) {
      text(339, sy, `CGST (${inv.cgst_rate}%):`, 9, false, [0.28, 0.33, 0.41]);
      text(468, sy, fmtMoney(inv.cgst_amount), 9, false);
      sy -= 14;
      text(339, sy, `SGST (${inv.sgst_rate}%):`, 9, false, [0.28, 0.33, 0.41]);
      text(468, sy, fmtMoney(inv.sgst_amount), 9, false);
      sy -= 14;
    } else if (hasIgst) {
      text(339, sy, `IGST (${inv.igst_rate}%):`, 9, false, [0.28, 0.33, 0.41]);
      text(468, sy, fmtMoney(inv.igst_amount), 9, false);
      sy -= 14;
    }
    text(339, sy, `Total GST (${inv.gst_rate ?? 0}%):`, 9, false, [0.28, 0.33, 0.41]);
    text(468, sy, fmtMoney(inv.gst_amount || 0), 9, false);
    sy -= 14;
  }

  text(339, sy, 'Balance Due:', 9, false, [0.28, 0.33, 0.41]);
  text(468, sy, 'Rs. 0.00', 9, false);
  sy -= 14;

  line(337, sy + 6, 545, sy + 6, 1.2, [0.024, 0.306, 0.231]);
  text(339, sy - 9, isReceipt ? 'Amount Paid:' : 'Total Invoice Amount:', 10.5, true, [0.024, 0.306, 0.231]);
  text(468, sy - 9, fmtMoney(totalVal), 10.5, true, [0.024, 0.306, 0.231]);

  // Footer
  line(40, 100, 555, 100, 0.8);
  text(185, 82, 'Thank you for partnering with TouchQR.', 9.5, true, [0.06, 0.09, 0.16]);
  text(105, 67, 'This is a computer-generated document (no signature required). Queries: support@touchqr.in', 8.5, false, [0.39, 0.45, 0.55]);

  const streamContent = cmds.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n',
    `6 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
