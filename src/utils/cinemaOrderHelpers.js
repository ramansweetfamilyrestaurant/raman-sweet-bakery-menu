/**
 * Shared Cinema Ordering, Interval Scheduling & Seat Runner Dispatch Helpers
 *
 * Used identically by backend routes (api.js, admin.js) and frontend components
 * (App.jsx, KdsDisplayView.jsx, StandaloneKdsPage.jsx, OrdersView.jsx).
 */

export function parseCinemaSeatLocation(tableNumber) {
  if (!tableNumber || typeof tableNumber !== 'string') return null;
  const raw = tableNumber.trim();
  if (!raw) return null;

  const fullMatch = raw.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:,]([a-zA-Z0-9]+)[\-_:,](\d+))$/i);
  if (fullMatch) {
    const screenNumber = parseInt(fullMatch[1] || fullMatch[4], 10);
    const rowLabel = String(fullMatch[2] || fullMatch[5] || '').toUpperCase();
    const seatNumber = parseInt(fullMatch[3] || fullMatch[6], 10);
    if (Number.isFinite(screenNumber) && rowLabel && Number.isFinite(seatNumber)) {
      return {
        screenNumber,
        screenLabel: `Screen ${screenNumber}`,
        rowLabel,
        seatNumber,
        shortLabel: `S${screenNumber}-${rowLabel}-${seatNumber}`,
        displayLabel: `Screen ${screenNumber} • Row ${rowLabel} • Seat ${seatNumber}`
      };
    }
  }

  return null;
}

export function rowAlphaIndex(rowLabel) {
  const clean = String(rowLabel || '').trim().toUpperCase();
  if (!clean) return Number.MAX_SAFE_INTEGER;
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  let val = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const code = clean.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      val = val * 26 + (code - 64);
    }
  }
  return val > 0 ? val : Number.MAX_SAFE_INTEGER;
}

export function compareCinemaSeatOrders(orderA, orderB) {
  const locA = parseCinemaSeatLocation(orderA?.table_number);
  const locB = parseCinemaSeatLocation(orderB?.table_number);

  if (locA && !locB) return -1;
  if (!locA && locB) return 1;

  if (locA && locB) {
    if (locA.screenNumber !== locB.screenNumber) {
      return locA.screenNumber - locB.screenNumber;
    }
    const rowDiff = rowAlphaIndex(locA.rowLabel) - rowAlphaIndex(locB.rowLabel);
    if (rowDiff !== 0) return rowDiff;
    if (locA.seatNumber !== locB.seatNumber) {
      return locA.seatNumber - locB.seatNumber;
    }
  }

  return Number(orderA?.id || 0) - Number(orderB?.id || 0);
}

export function normalizeDeliverySlot(slot) {
  return String(slot || '').trim().toLowerCase() === 'interval' ? 'interval' : 'now';
}

export function isIntervalOrder(order) {
  return normalizeDeliverySlot(order?.delivery_slot) === 'interval';
}

export function extractUniqueCinemaScreens(orders = []) {
  if (!Array.isArray(orders)) return [];
  const screenSet = new Set();
  for (const ord of orders) {
    const loc = parseCinemaSeatLocation(ord?.table_number);
    if (loc && Number.isFinite(loc.screenNumber)) {
      screenSet.add(loc.screenNumber);
    }
  }
  return Array.from(screenSet).sort((a, b) => a - b);
}

export function isCinemaSeatOrderObj(order) {
  if (!order || typeof order !== 'object') return false;
  if (String(order.space_type || '').toLowerCase() === 'cinema_seat') return true;
  const oType = String(order.order_type || '').toLowerCase();
  if (oType === 'seat_service' || oType === 'cinema_seat') return true;
  if (/^(?:seat|screen|audi)\b/i.test(String(order.table_number || '').trim())) return true;
  return Boolean(parseCinemaSeatLocation(order.table_number));
}

export function getOrderPaymentBadge(order) {
  if (!order || typeof order !== 'object') return null;
  const pStatus = String(order.payment_status || '').trim().toLowerCase();
  const pMethod = String(order.payment_method || '').trim().toLowerCase();
  const isSettled = order.is_settled === 1 || order.is_settled === true || order.is_settled === '1';

  if (isSettled || pStatus === 'paid') {
    if (pMethod === 'phonepe_pg' || pMethod === 'cashfree_pg') {
      return { code: 'paid_pg', label: '🟢 PREPAID (ONLINE)', bg: '#DCFCE7', color: '#166534', border: '#86EFAC' };
    }
    if (pMethod === 'upi_direct') {
      return { code: 'paid_upi', label: '🔵 UPI VERIFIED', bg: '#DBEAFE', color: '#1E40AF', border: '#93C5FD' };
    }
    return { code: 'paid', label: '🟢 PAID', bg: '#DCFCE7', color: '#166534', border: '#86EFAC' };
  }

  if (pStatus === 'awaiting_verification') {
    const refTxt = order.payment_reference ? ` • Ref: ${order.payment_reference}` : '';
    return {
      code: 'awaiting_upi',
      label: `🟠 UPI VERIFY PENDING${refTxt}`,
      bg: '#FFEDD5',
      color: '#C2410C',
      border: '#FDBA74'
    };
  }

  if (pStatus === 'awaiting_pg') {
    return { code: 'awaiting_pg', label: '⏳ ONLINE PAY PENDING', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' };
  }

  if (pStatus === 'pay_at_seat') {
    return { code: 'pay_at_seat', label: '🟡 PAY AT SEAT', bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' };
  }

  if (pMethod === 'room_folio') {
    return { code: 'room_folio', label: '🏨 ROOM BILL', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' };
  }

  return null;
}
