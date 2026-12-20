import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Clock,
  Printer,
  MapPin,
  Bell,
  RefreshCw,
  CheckCircle2,
  QrCode,
  XCircle,
  UtensilsCrossed,
  Shield,
  ShieldCheck,
  ShieldAlert,
  Check,
  X,
  AlertTriangle,
  MessageSquare,
  ShoppingBag,
  ChefHat,
  Receipt,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Filter,
  Eye,
  CreditCard,
  Share2,
  Tv,
  ArrowUpRight
} from 'lucide-react';
import KdsDisplayView from './KdsDisplayView';
import CinemaRunnerDispatch from './CinemaRunnerDispatch';
import HotelStaffManager from './HotelStaffManager';
import WaiterStaffManager from './WaiterStaffManager';
import PlanLockedCard from '../components/PlanLockedCard';
import { resolveBusinessProfile, getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { formatOrderLabel, resolveTakeawayToken } from '../../../utils/orderNumberHelper';
import { fetchAdminOrders, fetchCinemaScreens, fetchCinemaSeats, verifyAdminOrderPayment, assignOrderRunner, refundAdminOrder, checkoutHotelRoom } from '../../../api/client';
import { isIntervalOrder, getOrderPaymentBadge, parseCinemaSeatLocation } from '../../../utils/cinemaOrderHelpers';
import { triggerBillAction, safeParseModifiers, safeParseItems, calculateBillDetails } from '../../../utils/billingHelper';
import { getCurrencySymbol, formatPriceNumber } from '../../../utils/currencyHelper';

const formatServiceRequestLabel = (rawType) => {
  const t = String(rawType || '').trim().toLowerCase();
  const map = {
    water: '💧 Drinking Water',
    bill: '🧾 Bill / Room Folio',
    clean: '🧹 Housekeeping',
    amenities: '🪥 Towels & Toiletries',
    laundry: '👔 Laundry Pickup',
    maintenance: '🔧 Room Maintenance',
    cab: '🚕 Cab / Travel Desk',
    waiter: '🛎️ Staff Attendant',
    presence_verification: '🛡️ Presence Verification'
  };
  return map[t] || (rawType || 'Service Call');
};

const timeTickerSubscribers = new Set();
let timeTickerIntervalId = null;

function subscribeTimeTicker(cb) {
  timeTickerSubscribers.add(cb);
  if (!timeTickerIntervalId && typeof setInterval === 'function') {
    timeTickerIntervalId = setInterval(() => {
      const now = Date.now();
      timeTickerSubscribers.forEach((fn) => {
        try { fn(now); } catch (_) { }
      });
    }, 10000);
  }
  return () => {
    timeTickerSubscribers.delete(cb);
    if (timeTickerSubscribers.size === 0 && timeTickerIntervalId) {
      clearInterval(timeTickerIntervalId);
      timeTickerIntervalId = null;
    }
  };
}

function formatTimeAgoText(timestamp, nowMs) {
  if (!timestamp) return 'Just now';
  const diffMs = nowMs - new Date(timestamp).getTime();
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

const OrderTimeAgo = React.memo(function OrderTimeAgo({ timestamp }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => subscribeTimeTicker(setNowMs), []);
  return <>{formatTimeAgoText(timestamp, nowMs)}</>;
});

const OrdersView = React.memo(function OrdersView({
  orders = [],
  activeSubTab = 'orders',
  setActiveSubTab,
  kotFilter = 'all',
  setKotFilter,
  onUpdateStatus,
  onOpenAcceptRouting,
  onOpenBillModal,
  serviceRequests = [],
  onResolveServiceRequest,
  onApprovePresenceRequest,
  onRejectPresenceRequest,
  restaurantInfo,
  onPrintQR,
  onDirectPrint,
  onPrintBill,
  onPreviewPrint,
  printingOrderId,
  printingType,
  currencySymbol = '₹',
  ordersEnabled = true,
  settingsForm = {},
  capabilities = {},
  token = null,
  onRefreshOrders = null,
  onNavigateToSetup = null,
  onOpenDayClosing = null,
  onToggleSpaceActive = null
}) {
  currencySymbol = getCurrencySymbol(currencySymbol);

  // Authoritative KDS entitlement (strictly respects plan capability logic, prevents stale local override from bypassing plan lock)
  const isKdsEntitled = capabilities && capabilities.kds_enabled !== undefined
    ? Boolean(capabilities.kds_enabled)
    : Boolean(restaurantInfo?.kds_enabled);

  const [verifyingPayId, setVerifyingPayId] = useState(null);
  const [paymentActionError, setPaymentActionError] = useState(null);
  const [verifiedPaymentPatches, setVerifiedPaymentPatches] = useState({});
  const [drawerRunnerDraft, setDrawerRunnerDraft] = useState('');
  const [assigningDrawerRunnerId, setAssigningDrawerRunnerId] = useState(null);
  const [showWaiterPanel, setShowWaiterPanel] = useState(false);

  useEffect(() => {
    setVerifiedPaymentPatches({});
  }, [restaurantInfo?.id]);

  useEffect(() => {
    setVerifiedPaymentPatches((prev) => {
      const keys = Object.keys(prev || {});
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      const ordMap = new Map((Array.isArray(orders) ? orders : []).map(o => [String(o.id), o]));
      const nowMs = Date.now();
      for (const k of keys) {
        const patch = prev[k];
        const srv = ordMap.get(k);
        if (!srv || ((srv.is_settled === 1 || srv.is_settled === '1' || srv.is_settled === true) && patch?.is_settled === 0)) {
          delete next[k];
          changed = true;
          continue;
        }
        if (patch && patch._patchedAt && (nowMs - patch._patchedAt > 8000)) {
          delete next[k];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [orders]);

  const acceptOrderSmart = (order) => {
    if (!order) return;
    if (isCounterOrderSpace(order)) {
      if (onOpenAcceptRouting) onOpenAcceptRouting(order);
      return;
    }
    if (!onUpdateStatus) return;
    if (isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1) {
      // Accept into Interval Hold Queue without firing prematurely to Kitchen KDS
      onUpdateStatus(order.id, 'accepted', { sent_to_kds: 0 });
      return;
    }
    onUpdateStatus(order.id, 'kitchen');
  };

  const handleVerifyOrderUpi = async (order, action = 'verify_upi') => {
    if (!token || !order?.id || verifyingPayId) return;
    setVerifyingPayId(order.id);
    setPaymentActionError(null);
    try {
      const res = await verifyAdminOrderPayment(order.id, action, token);
      if (res) {
        setVerifiedPaymentPatches(prev => ({
          ...prev,
          [order.id]: {
            ...(prev[order.id] || {}),
            is_settled: res.is_settled,
            payment_status: res.payment_status,
            payment_method: res.payment_method,
            payment_reference: res.payment_reference ?? (action === 'reject_upi' ? null : order.payment_reference ?? null),
            _patchedAt: Date.now()
          }
        }));
      }
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
    } catch (err) {
      console.warn('Order payment verification error:', err);
      setPaymentActionError(err?.message || 'Failed to update UPI payment verification. Please try again.');
    } finally {
      setVerifyingPayId(null);
    }
  };

  const handleAssignDrawerRunner = async (order, runnerName) => {
    if (!token || !order?.id || assigningDrawerRunnerId) return;
    const cleanName = String(runnerName || '').trim();
    setAssigningDrawerRunnerId(order.id);
    try {
      const res = await assignOrderRunner(order.id, cleanName, token);
      setVerifiedPaymentPatches(prev => ({
        ...prev,
        [order.id]: {
          ...(prev[order.id] || {}),
          runner_name: res?.runner_name ?? (cleanName || null),
          _patchedAt: Date.now()
        }
      }));
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
    } catch (err) {
      alert(err?.message || 'Failed to assign runner');
    } finally {
      setAssigningDrawerRunnerId(null);
    }
  };

  const handleTriggerBillAction = (order) => {
    triggerBillAction(order, onOpenBillModal);
  };

  const isOrderSettledFlag = (o) => Boolean(
    o?.is_settled === 1 || o?.is_settled === '1' || o?.is_settled === true
  );

  const handleCompleteSettledOrder = async (targetOrder) => {
    if (!targetOrder) return false;
    if (!isOrderSettledFlag(targetOrder)) return false;
    const isFulfillmentReady = isServedStageOrder(targetOrder) || isKitchenPreparedFlag(targetOrder);
    if (!isFulfillmentReady) {
      alert('Please mark this prepaid order Ready or Served before completing handover.');
      return false;
    }
    if (typeof onUpdateStatus !== 'function') return false;
    try {
      const isSeatWithCode = Boolean(targetOrder?.delivery_code && String(targetOrder.delivery_code).trim()) && (
        isCinema || String(targetOrder?.order_type || '').toLowerCase() === 'seat_service'
      );
      let extraBody = {};
      if (isSeatWithCode && typeof window !== 'undefined' && typeof window.prompt === 'function') {
        const entered = window.prompt(`Enter 4-digit customer delivery code for Order #${targetOrder.order_number || targetOrder.id}:`);
        if (entered === null) return false;
        extraBody = { delivery_code: String(entered).trim() };
      }
      const result = await onUpdateStatus(targetOrder.id, 'completed', extraBody);
      return result !== false;
    } catch (err) {
      alert(err?.message || 'Failed to complete order handover');
      return false;
    }
  };

  const profile = resolveBusinessProfile(restaurantInfo || settingsForm || {});
  const terminology = useMemo(() => getBusinessTerminology(restaurantInfo || settingsForm || {}), [restaurantInfo, settingsForm]);
  const effectiveBiz = profile?.business_type || settingsForm?.business_type || restaurantInfo?.business_type;
  const effectiveService = profile?.service_model || settingsForm?.service_model || restaurantInfo?.service_model;
  const isCinema = terminology.serviceModel === 'cinema';
  const isHotel = terminology.serviceModel === 'hotel';
  const isDining = !isCinema && !isHotel;
  const isIntervalRushEnabled = capabilities?.interval_rush_mode_enabled !== false && capabilities?.direct_ordering_enabled !== false;

  const inactiveSpaceSet = useMemo(() => {
    return new Set(
      String(settingsForm?.inactive_spaces ?? restaurantInfo?.inactive_spaces ?? '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }, [settingsForm?.inactive_spaces, restaurantInfo?.inactive_spaces]);

  const [cinemaScreens, setCinemaScreens] = useState([]);
  const [cinemaSeats, setCinemaSeats] = useState([]);
  const [loadingCinema, setLoadingCinema] = useState(false);
  const [cinemaQueueMode, setCinemaQueueMode] = useState('queue'); // 'queue' | 'runner'
  const [hotelCheckoutModalRoom, setHotelCheckoutModalRoom] = useState(null);
  const [hotelCheckoutLoading, setHotelCheckoutLoading] = useState(false);

  const handleConfirmHotelCheckout = async (payMethod = 'cash') => {
    if (!hotelCheckoutModalRoom || !token || hotelCheckoutLoading) return;
    setHotelCheckoutLoading(true);
    try {
      await checkoutHotelRoom(hotelCheckoutModalRoom.roomNumber, payMethod, token);
      setHotelCheckoutModalRoom(null);
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
    } catch (err) {
      alert(err?.message || 'Failed to check out room');
    } finally {
      setHotelCheckoutLoading(false);
    }
  };

  useEffect(() => {
    if (!isCinema || !token) return;
    let isMounted = true;
    const loadCinemaInventory = async () => {
      setLoadingCinema(true);
      try {
        const [screensRes, seatsRes] = await Promise.all([
          fetchCinemaScreens(token),
          fetchCinemaSeats(token)
        ]);
        if (isMounted) {
          if (screensRes && screensRes.screens) setCinemaScreens(screensRes.screens);
          if (seatsRes && seatsRes.seats) setCinemaSeats(seatsRes.seats);
        }
      } catch (err) {
        console.warn('Could not load cinema inventory for orders view:', err);
      } finally {
        if (isMounted) setLoadingCinema(false);
      }
    };
    loadCinemaInventory();
    return () => { isMounted = false; };
  }, [isCinema, token]);

  const getIstDateStr = (daysAgo = 0) => {
    const d = new Date(Date.now() - daysAgo * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  };
  const [orderDateMode, setOrderDateMode] = useState('today'); // 'today' | 'yesterday' | 'custom'
  const [customOrderDate, setCustomOrderDate] = useState(() => getIstDateStr(1));
  const [pastOrders, setPastOrders] = useState([]);
  const [loadingPastOrders, setLoadingPastOrders] = useState(false);

  useEffect(() => {
    if (orderDateMode === 'today' || !token) return;
    const targetDate = orderDateMode === 'yesterday' ? getIstDateStr(1) : customOrderDate;
    if (!targetDate) return;
    let active = true;
    setLoadingPastOrders(true);
    fetchAdminOrders(token, 'date', { date: targetDate })
      .then((rows) => {
        if (active) setPastOrders(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setPastOrders([]);
      })
      .finally(() => {
        if (active) setLoadingPastOrders(false);
      });
    return () => { active = false; };
  }, [orderDateMode, customOrderDate, token]);

  const sourceOrdersList = orderDateMode === 'today' ? orders : pastOrders;

  const validOrders = useMemo(
    () => (Array.isArray(sourceOrdersList) ? sourceOrdersList : [])
      .filter(o => o.status !== 'rejected' && o.status !== 'cancelled')
      .map(o => (verifiedPaymentPatches[o.id] ? { ...o, ...verifiedPaymentPatches[o.id] } : o)),
    [sourceOrdersList, verifiedPaymentPatches]
  );
  const safeServiceRequests = useMemo(
    () => (Array.isArray(serviceRequests) ? serviceRequests : []),
    [serviceRequests]
  );

  const isOrderCompleted = (order) => {
    if (!order) return false;
    const statusLower = String(order.status || '').toLowerCase().trim();
    if (statusLower === 'completed') return true;
    const isSettled = Boolean(order.is_settled === 1 || order.is_settled === '1' || order.is_settled === true);
    const sentToKds = Boolean(order.sent_to_kds === 1 || order.sent_to_kds === '1' || order.sent_to_kds === true);

    // Paid dine-in/room/cabin POS tickets active in KDS stay active until served/completed
    if (isSettled && sentToKds && ['accepted', 'kitchen', 'preparing', 'ready'].includes(statusLower)) {
      return false;
    }

    // For Takeaway / POS Token / Counter / Cinema orders: payment can be upfront, so order is ONLY completed when handed over / delivered (status === 'completed')
    const tableLower = String(order.table_number || '').trim().toLowerCase();
    const isCounterOrTakeawayOnly = Boolean(
      order.space_type === 'counter' ||
      tableLower === 'counter' ||
      tableLower === 'counter:counter' ||
      /^counter\s*#?/i.test(tableLower) ||
      order.order_type === 'takeaway' ||
      order.order_type === 'counter' ||
      order.token_display ||
      order.token_number ||
      order.counter_token
    );
    const isUpfrontFulfillment = Boolean(
      isCinema ||
      order.space_type === 'cinema_seat' ||
      isCounterOrTakeawayOnly
    );
    if (isUpfrontFulfillment) {
      // Settled sibling round on a physical dining table/room (marked served during multi-round session close) is finished
      const hasPhysicalDiningTable = Boolean(
        tableLower &&
        !['takeaway', 'parcel', 'pickup', 'counter', 'counter:counter'].includes(tableLower) &&
        !isCounterOrTakeawayOnly
      );
      if (isSettled && statusLower === 'served' && hasPhysicalDiningTable && !isCinema && order.space_type !== 'cinema_seat') {
        return true;
      }
      return statusLower === 'completed';
    }

    if (isSettled && ['pending', 'ordered', 'accepted', 'kitchen', 'preparing', 'ready'].includes(statusLower)) {
      return false;
    }

    return isSettled;
  };

  // Authoritative O(N) Session Details mapping for all active orders (aggregates multi-round sessions)
  const sessionDetailsMap = useMemo(() => {
    const map = new Map();
    const bySession = new Map();
    const byRoot = new Map();
    for (const ord of validOrders) {
      if (ord.session_id) {
        const arr = bySession.get(ord.session_id);
        if (arr) arr.push(ord);
        else bySession.set(ord.session_id, [ord]);
      } else {
        const rootId = ord.parent_order_id || ord.id;
        const arr = byRoot.get(rootId);
        if (arr) arr.push(ord);
        else byRoot.set(rootId, [ord]);
      }
    }
    const groupCache = new Map();
    validOrders.forEach(ord => {
      const settledFlag = Boolean(ord.is_settled === 1 || ord.is_settled === '1' || ord.is_settled === true) ? 1 : 0;
      const cacheKey = ord.session_id
        ? `s:${ord.session_id}:${settledFlag}`
        : `r:${ord.parent_order_id || ord.id}:${settledFlag}`;
      let details = groupCache.get(cacheKey);
      if (!details) {
        const bucket = ord.session_id
          ? (bySession.get(ord.session_id) || [ord])
          : (byRoot.get(ord.parent_order_id || ord.id) || [ord]);
        try {
          details = calculateBillDetails(ord, bucket, restaurantInfo, settingsForm);
        } catch (_) {
          details = {
            sessionOrders: [ord],
            totalRoundsCount: 1,
            isMultiRound: Boolean(Number(ord.round_number) > 1),
            grandTotal: Number(ord.total_amount || 0)
          };
        }
        groupCache.set(cacheKey, details);
      }
      map.set(ord.id, details);
    });
    return map;
  }, [validOrders, restaurantInfo, settingsForm]);

  const ORDER_REJECT_PRESETS = [
    'Dish / Item out of stock',
    'Kitchen busy / temporarily unavailable',
    'Customer requested cancellation',
    'Duplicate or test order',
    'Other'
  ];

  const [rejectOrderModal, setRejectOrderModal] = useState(null);
  const [selectedOrderRejectReason, setSelectedOrderRejectReason] = useState(ORDER_REJECT_PRESETS[0]);
  const [customOrderRejectReason, setCustomOrderRejectReason] = useState('');

  const getOrderNotes = (o) => String(o?.notes || o?.special_instructions || o?.customer_notes || '').trim();

  const handleRejectOrder = (order) => {
    if (!order) return;
    if (isOrderSettledFlag(order)) {
      alert('Cannot cancel or reject an already settled/paid order.');
      return;
    }
    setSelectedOrderRejectReason(ORDER_REJECT_PRESETS[0]);
    setCustomOrderRejectReason('');
    setRejectOrderModal(order);
  };

  const handleConfirmOrderReject = () => {
    if (!rejectOrderModal) return;
    const finalReason = selectedOrderRejectReason === 'Other'
      ? (customOrderRejectReason.trim() || 'Cancelled by restaurant staff')
      : selectedOrderRejectReason;
    if (onUpdateStatus) {
      onUpdateStatus(rejectOrderModal.id, 'rejected', { rejection_reason: finalReason });
    }
    setRejectOrderModal(null);
  };

  const isAutoPrintKotEnabled = Boolean(
    settingsForm?.auto_print_kot === 1 ||
    settingsForm?.auto_print_kot === true ||
    restaurantInfo?.auto_print_kot === 1 ||
    restaurantInfo?.auto_print_kot === true
  );

  const handleAcceptAndPrintKot = async (order) => {
    if (!order) return;
    if (isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1) {
      if (onUpdateStatus) {
        await onUpdateStatus(order.id, 'accepted', { sent_to_kds: 0, skipAutoKot: true });
      }
      return;
    }
    let updated = true;
    if (onUpdateStatus) {
      updated = await onUpdateStatus(order.id, 'kitchen', { skipAutoKot: true });
    }
    if (updated !== false && onDirectPrint) {
      onDirectPrint(order, 'kot');
    }
  };

  const [selectedOrderState, setSelectedOrder] = useState(null);
  const selectedOrder = useMemo(() => {
    if (!selectedOrderState) return null;
    const found = Array.isArray(orders) ? (orders.find(o => String(o.id) === String(selectedOrderState.id)) || null) : null;
    if (!found) return null;
    const patch = verifiedPaymentPatches[found.id];
    return patch ? { ...found, ...patch } : found;
  }, [orders, selectedOrderState, verifiedPaymentPatches]);
  useEffect(() => {
    if (selectedOrderState && !selectedOrder) {
      setSelectedOrder(null);
    }
  }, [selectedOrderState, selectedOrder]);
  const [sourceFilter, setSourceFilter] = useState('all'); // 'all' | 'direct' | 'whatsapp' | 'manual'
  const [spaceCategoryFilter, setSpaceCategoryFilter] = useState('all');
  const [floorScreenFilter, setFloorScreenFilter] = useState('all');
  const [floorRowFilter, setFloorRowFilter] = useState('all');
  const [processingReqState, setProcessingReqState] = useState({});
  const pendingPresenceReqIdsRef = useRef(new Set());
  const [rejectingModalReq, setRejectingModalReq] = useState(null);
  const defaultRejectReason = isHotel
    ? 'Guest not reachable in room'
    : isCinema
      ? 'Customer not present at seat'
      : 'Customer not visible at table';
  const [selectedRejectReason, setSelectedRejectReason] = useState(defaultRejectReason);
  const [customRejectReason, setCustomRejectReason] = useState('');

  const parseOrderSpaceLocation = (order) => {
    if (!order) return { space_type: 'table', space_number: '' };
    const raw = String(order.table_number || '').trim();
    const expType = order.space_type ? String(order.space_type).toLowerCase() : null;
    const orderType = order.order_type ? String(order.order_type).toLowerCase() : null;

    if (orderType === 'delivery' || /^delivery/i.test(raw)) {
      return { space_type: 'delivery', space_number: 'DELIVERY' };
    }

    // Pure Counter check (Standee scan or explicit counter space without table number)
    const isPureCounter =
      raw.toLowerCase() === 'counter' ||
      raw.toLowerCase() === 'counter:counter' ||
      expType === 'counter' ||
      /^counter\s*#?\s*\d*$/i.test(raw) ||
      /^(takeaway|parcel|pickup)$/i.test(raw) ||
      (!raw && (orderType === 'takeaway' || order.token_display || order.token_number));

    if (isPureCounter) {
      return { space_type: 'counter', space_number: 'COUNTER' };
    }

    if (/^cabin\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^cabin\s*#?\s*(\d+)/i);
      return { space_type: 'cabin', space_number: String(m[1]) };
    }
    if (/^(?:vip(?:\s*lounge)?|lounge)\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^(?:vip(?:\s*lounge)?|lounge)\s*#?\s*(\d+)/i);
      return { space_type: 'vip', space_number: String(m[1]) };
    }
    if (/^room\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^room\s*#?\s*(\d+)/i);
      return { space_type: 'room', space_number: String(m[1]) };
    }
    if (/^table\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^table\s*#?\s*(\d+)/i);
      return { space_type: 'table', space_number: String(m[1]) };
    }

    // Cinema seat format (e.g. Screen 1 - Row A - Seat 5, or S1-A-5)
    const cMatch = raw.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:,]([a-zA-Z0-9]+)[\-_:,](\d+))/i);
    if (cMatch) {
      const screen = String(parseInt(cMatch[1] || cMatch[4], 10));
      const row = (cMatch[2] || cMatch[5]).toUpperCase();
      const seat = String(parseInt(cMatch[3] || cMatch[6], 10));
      return { space_type: 'cinema_seat', space_number: `S${screen}-${row}-${seat}` };
    }

    if (expType === 'cinema_seat' || expType === 'cinema') {
      const seatOnly = raw.replace(/^seat\s*#?/i, '').trim() || raw;
      return { space_type: 'cinema_seat', space_number: /^\d+$/.test(seatOnly) ? String(parseInt(seatOnly, 10)) : seatOnly };
    }

    if (expType === 'cabin' || expType === 'vip' || expType === 'room' || expType === 'table') {
      const numOnly = raw.replace(/\D/g, '') || raw;
      return { space_type: expType, space_number: String(numOnly) };
    }

    const numOnly = raw.replace(/\D/g, '') || raw;
    if (numOnly) {
      return { space_type: isHotel ? 'room' : isCinema ? 'cinema_seat' : 'table', space_number: String(numOnly) };
    }

    if (orderType === 'takeaway' || order.token_display || order.token_number) {
      return { space_type: 'counter', space_number: 'COUNTER' };
    }

    return { space_type: isHotel ? 'room' : isCinema ? 'cinema_seat' : 'table', space_number: String(numOnly) };
  };

  const parseServiceReqSpaceLocation = (req) => {
    if (!req) return { space_type: 'table', space_number: '' };
    const raw = String(req.table_number || '').trim();
    const expType = req.space_type ? String(req.space_type).toLowerCase() : null;

    if (expType === 'counter' || /^counter(?:\s*[:#\-]\s*counter)?$/i.test(raw)) {
      return { space_type: 'counter', space_number: 'COUNTER' };
    }
    if (expType === 'cinema_seat' || expType === 'cinema' || /^(?:screen\s*\d+|seat\b|s?\d+[\-_:,][a-z0-9]+[\-_:,]\d+)/i.test(raw)) {
      const cMatch = raw.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:,]([a-zA-Z0-9]+)[\-_:,](\d+))/i);
      if (cMatch) {
        const sc = String(parseInt(cMatch[1] || cMatch[4], 10));
        const rw = (cMatch[2] || cMatch[5]).toUpperCase();
        const st = String(parseInt(cMatch[3] || cMatch[6], 10));
        return { space_type: 'cinema_seat', space_number: `S${sc}-${rw}-${st}` };
      }
      const seatOnly = raw.replace(/^seat\s*#?/i, '').trim() || raw;
      return { space_type: 'cinema_seat', space_number: /^\d+$/.test(seatOnly) ? String(parseInt(seatOnly, 10)) : seatOnly };
    }
    if (/^cabin\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^cabin\s*#?\s*(\d+)/i);
      return { space_type: 'cabin', space_number: String(m[1]) };
    }
    if (/^(?:vip(?:\s*lounge)?|lounge)\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^(?:vip(?:\s*lounge)?|lounge)\s*#?\s*(\d+)/i);
      return { space_type: 'vip', space_number: String(m[1]) };
    }
    if (/^room\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^room\s*#?\s*(\d+)/i);
      return { space_type: 'room', space_number: String(m[1]) };
    }
    if (/^table\s*#?\s*(\d+)/i.test(raw)) {
      const m = raw.match(/^table\s*#?\s*(\d+)/i);
      return { space_type: 'table', space_number: String(m[1]) };
    }

    if (expType === 'cabin' || expType === 'vip' || expType === 'room' || expType === 'table') {
      const numOnly = raw.replace(/\D/g, '') || raw;
      return { space_type: expType, space_number: String(numOnly) };
    }

    const numOnly = raw.replace(/\D/g, '') || raw;
    return { space_type: isHotel ? 'room' : isCinema ? 'cinema_seat' : 'table', space_number: String(numOnly) };
  };

  // ----------------------------------------------------
  // PHYSICAL SPACE INVENTORY & LIVE OCCUPANCY MAP
  // ----------------------------------------------------
  const spaceInventory = useMemo(() => {
    if (isCinema) {
      const spaces = [];
      const activeScreenSet = new Set(
        (cinemaScreens || [])
          .filter(sc => sc.active !== false && sc.active !== 0 && sc.active !== '0')
          .map(sc => Number(sc.screen_number))
      );
      const activeSeats = (cinemaSeats || []).filter(st =>
        st.active !== false && st.active !== 0 && st.active !== '0' &&
        st.screen_active !== false && st.screen_active !== 0 && st.screen_active !== '0' &&
        ((cinemaScreens || []).length === 0 || activeScreenSet.has(Number(st.screen_number)))
      );

      if (activeSeats.length > 0) {
        activeSeats.forEach((seat) => {
          const sNum = Number(seat.screen_number || 1);
          const rLabel = String(seat.row_label || 'A').trim().toUpperCase();
          const stNum = Number(seat.seat_number || 1);
          const seatCode = `S${sNum}-${rLabel}-${stNum}`;
          spaces.push({
            id: `cinema_seat_${seatCode}`,
            space_type: 'cinema_seat',
            space_number: seatCode,
            category: 'cinema_seat',
            screen_number: sNum,
            label: `S${sNum} • ${rLabel}-${stNum}`,
            displayLabel: `🎬 Screen ${sNum} • Row ${rLabel} • Seat ${stNum}`,
            icon: '🎬',
            prefix: 'Seat'
          });
        });
      } else {
        const rawSeats = restaurantInfo?.total_seats ?? settingsForm?.total_seats;
        const seatCount = (rawSeats !== undefined && rawSeats !== null && !isNaN(Number(rawSeats)))
          ? Math.max(0, Math.floor(Number(rawSeats)))
          : 0;
        for (let i = 1; i <= seatCount; i++) {
          const num = String(i);
          spaces.push({
            id: `cinema_seat_${num}`,
            space_type: 'cinema_seat',
            space_number: num,
            category: 'cinema_seat',
            label: `SEAT ${num}`,
            displayLabel: `🎬 SEAT ${num}`,
            icon: '🎬',
            prefix: 'Seat'
          });
        }
      }
      const isCinemaCounterAllowed = capabilities?.counter_ordering_enabled !== false;
      const isCinemaCounterOn = isCinemaCounterAllowed && Boolean(
        settingsForm?.counter_ordering_enabled === 1 ||
        settingsForm?.counter_ordering_enabled === true ||
        settingsForm?.counter_ordering_enabled === '1' ||
        restaurantInfo?.counter_ordering_enabled === 1 ||
        restaurantInfo?.counter_ordering_enabled === true ||
        restaurantInfo?.counter_ordering_enabled === '1'
      );
      if (isCinemaCounterOn) {
        spaces.push({
          id: 'counter_COUNTER',
          space_type: 'counter',
          space_number: 'COUNTER',
          category: 'counter',
          label: 'Concession Counter',
          displayLabel: '🍿 Concession Counter',
          icon: '🍿',
          prefix: 'COUNTER'
        });
      }
      return spaces;
    }
    if (isHotel) {
      const rawRooms = restaurantInfo?.total_rooms ?? settingsForm?.total_rooms;
      const roomCount = (rawRooms !== undefined && rawRooms !== null && !isNaN(Number(rawRooms)))
        ? Math.max(0, Math.floor(Number(rawRooms)))
        : 0;
      const hotelSpaces = Array.from({ length: roomCount }, (_, i) => {
        const num = String(i + 1);
        return {
          id: `room_${num}`,
          space_type: 'room',
          space_number: num,
          category: 'room',
          label: `ROOM ${num}`,
          displayLabel: `🏨 ROOM ${num}`,
          icon: '🏨',
          prefix: 'Room'
        };
      });
      const isCounterAllowedHotel = capabilities?.counter_ordering_enabled !== false;
      const isCounterEnabledHotel = isCounterAllowedHotel && Boolean(
        settingsForm?.counter_ordering_enabled === 1 ||
        settingsForm?.counter_ordering_enabled === true ||
        settingsForm?.counter_ordering_enabled === '1' ||
        restaurantInfo?.counter_ordering_enabled === 1 ||
        restaurantInfo?.counter_ordering_enabled === true ||
        restaurantInfo?.counter_ordering_enabled === '1'
      );
      if (isCounterEnabledHotel) {
        hotelSpaces.push({
          id: 'counter_COUNTER',
          space_type: 'counter',
          space_number: 'COUNTER',
          category: 'counter',
          label: 'Front Desk Counter',
          displayLabel: '🛎️ Front Desk Counter',
          icon: '🛎️',
          prefix: 'COUNTER'
        });
      }
      return hotelSpaces;
    }

    // Standard Dining: Tables + Cabins + VIP
    const rawT = restaurantInfo?.total_tables ?? settingsForm?.total_tables;
    const cCount = Number(restaurantInfo?.total_cabins ?? settingsForm?.total_cabins) || 0;
    const vCount = Number(restaurantInfo?.total_vip ?? settingsForm?.total_vip) || 0;
    const tCount = (rawT === undefined || rawT === null || isNaN(Number(rawT))) && cCount === 0 && vCount === 0
      ? 10
      : (Number(rawT) || 0);

    const spaces = [];

    // 1. Tables
    for (let i = 1; i <= tCount; i++) {
      const num = String(i);
      spaces.push({
        id: `table_${num}`,
        space_type: 'table',
        space_number: num,
        category: 'table',
        label: `TABLE ${num}`,
        displayLabel: `🍽️ TABLE ${num}`,
        icon: '🍽️',
        prefix: 'Table'
      });
    }

    // 2. Cabins
    for (let i = 1; i <= cCount; i++) {
      const num = String(i);
      spaces.push({
        id: `cabin_${num}`,
        space_type: 'cabin',
        space_number: num,
        category: 'cabin',
        label: `CABIN ${num}`,
        displayLabel: `🛋️ CABIN ${num}`,
        icon: '🛋️',
        prefix: 'Cabin'
      });
    }

    // 3. VIP Lounges
    for (let i = 1; i <= vCount; i++) {
      const num = String(i);
      spaces.push({
        id: `vip_${num}`,
        space_type: 'vip',
        space_number: num,
        category: 'vip',
        label: `VIP ${num}`,
        displayLabel: `👑 VIP ${num}`,
        icon: '👑',
        prefix: 'VIP'
      });
    }

    // Billing / Takeaway Counter
    const isCounterAllowedByPlan = capabilities?.counter_ordering_enabled !== false;
    const isCounterEnabled = isCounterAllowedByPlan && Boolean(
      settingsForm?.counter_ordering_enabled === 1 ||
      settingsForm?.counter_ordering_enabled === true ||
      settingsForm?.counter_ordering_enabled === '1' ||
      restaurantInfo?.counter_ordering_enabled === 1 ||
      restaurantInfo?.counter_ordering_enabled === true ||
      restaurantInfo?.counter_ordering_enabled === '1' ||
      ['bakery_confectionery', 'sweet_shop', 'fast_food_qsr', 'cloud_kitchen', 'food_truck', 'ice_cream_dessert', 'juice_beverage'].includes(effectiveBiz)
    );

    if (isCounterEnabled) {
      spaces.push({
        id: 'counter_COUNTER',
        space_type: 'counter',
        space_number: 'COUNTER',
        category: 'counter',
        label: 'Takeaway Counter',
        displayLabel: '⚡ Takeaway Counter',
        icon: '⚡',
        prefix: 'COUNTER'
      });
    }

    return spaces;
  }, [isCinema, isHotel, effectiveBiz, capabilities?.counter_ordering_enabled, cinemaScreens, cinemaSeats, restaurantInfo?.total_seats, settingsForm?.total_seats, restaurantInfo?.total_tables, settingsForm?.total_tables, restaurantInfo?.total_cabins, settingsForm?.total_cabins, restaurantInfo?.total_vip, settingsForm?.total_vip, restaurantInfo?.total_rooms, settingsForm?.total_rooms, restaurantInfo?.counter_ordering_enabled, settingsForm?.counter_ordering_enabled]);

  // Operational State mapping per physical space (only computed when Floor Map is active)
  const spaceGrid = useMemo(() => {
    if (activeSubTab !== 'floor-map') return [];
    return spaceInventory.map(space => {
      const spaceActiveOrders = validOrders.filter(o => {
        if (isOrderCompleted(o) || o.status === 'rejected' || o.status === 'cancelled') return false;
        const loc = parseOrderSpaceLocation(o);
        return loc.space_type === space.space_type && String(loc.space_number) === String(space.space_number);
      });

      const activeOrder = spaceActiveOrders.length > 0 ? spaceActiveOrders[0] : null;
      const activeSessionBill = activeOrder
        ? calculateBillDetails(activeOrder, spaceActiveOrders, restaurantInfo, settingsForm)
        : null;
      const sessionScopedOrders = (activeSessionBill && Array.isArray(activeSessionBill.sessionOrders) && activeSessionBill.sessionOrders.length > 0)
        ? activeSessionBill.sessionOrders
        : (activeOrder ? [activeOrder] : []);
      const queuedOrdersCount = Math.max(0, spaceActiveOrders.length - sessionScopedOrders.length);

      const serviceReq = safeServiceRequests.find(s => {
        const loc = parseServiceReqSpaceLocation(s);
        return loc.space_type === space.space_type && String(loc.space_number) === String(space.space_number);
      });

      let status = 'free';
      if (serviceReq) {
        status = 'call';
      } else if (sessionScopedOrders.length > 0) {
        const allServed = sessionScopedOrders.every(o => o.status === 'served');
        const anyReady = sessionScopedOrders.some(o => o.status === 'served' || o.kitchen_prepared === 1 || o.kitchen_prepared === '1' || o.kitchen_prepared === true);
        if (allServed) {
          status = 'served';
        } else if (anyReady) {
          status = 'ready';
        } else {
          status = 'order_active';
        }
      }

      const spaceSessionTotal = activeSessionBill
        ? activeSessionBill.grandTotal
        : sessionScopedOrders.reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);

      const canonicalSpaceKey = `${space.space_type}:${space.space_number}`;
      const lowerSpaceKey = canonicalSpaceKey.toLowerCase();
      const lowerSpaceNum = String(space.space_number || '').trim().toLowerCase();
      const isPaused = inactiveSpaceSet.has(lowerSpaceKey) || (!lowerSpaceKey.startsWith('counter:') && inactiveSpaceSet.has(lowerSpaceNum));

      return {
        ...space,
        spaceKey: canonicalSpaceKey,
        isPaused,
        status,
        activeOrder,
        activeOrders: sessionScopedOrders,
        allSpaceOrders: spaceActiveOrders,
        queuedOrdersCount,
        spaceSessionTotal,
        serviceRequest: serviceReq
      };
    });
  }, [activeSubTab, spaceInventory, validOrders, safeServiceRequests, restaurantInfo, settingsForm, inactiveSpaceSet]);

  // Summary operational counters
  const summaryCounters = useMemo(() => {
    let free = 0;
    let activeOrders = 0;
    let calls = 0;
    let ready = 0;
    let served = 0;

    spaceGrid.forEach(s => {
      if (s.status === 'free') free++;
      else if (s.status === 'call') calls++;
      else if (s.status === 'ready') ready++;
      else if (s.status === 'served') served++;
      else if (s.status === 'order_active') activeOrders++;
    });

    return { free, activeOrders, calls, ready, served, total: spaceGrid.length };
  }, [spaceGrid]);

  const floorScreenOptions = useMemo(() => {
    if (!isCinema) return [];
    const screens = new Set();
    spaceGrid.forEach((s) => {
      if (s.category === 'cinema_seat') {
        const loc = parseCinemaSeatLocation(s.table_number);
        if (loc?.screenNumber) screens.add(loc.screenNumber);
      }
    });
    return Array.from(screens).sort((a, b) => a - b);
  }, [spaceGrid, isCinema]);

  const floorRowOptions = useMemo(() => {
    if (!isCinema) return [];
    const rows = new Set();
    spaceGrid.forEach((s) => {
      if (s.category === 'cinema_seat') {
        const loc = parseCinemaSeatLocation(s.table_number);
        if (loc?.rowLabel && (floorScreenFilter === 'all' || Number(floorScreenFilter) === loc.screenNumber)) {
          rows.add(loc.rowLabel);
        }
      }
    });
    return Array.from(rows).sort((a, b) => a.length - b.length || a.localeCompare(b));
  }, [spaceGrid, isCinema, floorScreenFilter]);

  const filteredSpaceGrid = useMemo(() => {
    return spaceGrid.filter((s) => {
      if (spaceCategoryFilter !== 'all' && s.category !== spaceCategoryFilter) return false;
      if (isCinema && s.category === 'cinema_seat') {
        const loc = parseCinemaSeatLocation(s.table_number);
        if (floorScreenFilter !== 'all' && loc?.screenNumber !== Number(floorScreenFilter)) return false;
        if (floorRowFilter !== 'all' && loc?.rowLabel !== floorRowFilter) return false;
      }
      return true;
    });
  }, [spaceGrid, spaceCategoryFilter, isCinema, floorScreenFilter, floorRowFilter]);

  const handleApprove = async (req) => {
    if (!req || !onApprovePresenceRequest) return;
    const reqId = req.id;
    if (pendingPresenceReqIdsRef.current.has(reqId) || processingReqState[reqId]) {
      alert('Another decision for this presence request is already in progress or completed.');
      return;
    }
    pendingPresenceReqIdsRef.current.add(reqId);
    setProcessingReqState(prev => ({ ...prev, [reqId]: 'approving' }));
    try {
      await onApprovePresenceRequest(reqId, req);
    } catch (_) {
    } finally {
      pendingPresenceReqIdsRef.current.delete(reqId);
      setProcessingReqState(prev => ({ ...prev, [reqId]: null }));
    }
  };

  const handleOpenRejectModal = (req) => {
    if (!req) return;
    if (pendingPresenceReqIdsRef.current.has(req.id) || processingReqState[req.id]) {
      alert('A decision for this presence request is already being processed.');
      return;
    }
    setRejectingModalReq(req);
    setSelectedRejectReason(defaultRejectReason);
    setCustomRejectReason('');
  };

  const handleResolveCall = async (reqId) => {
    if (!reqId || !onResolveServiceRequest) return;
    if (pendingPresenceReqIdsRef.current.has(reqId) || processingReqState[reqId]) return;
    pendingPresenceReqIdsRef.current.add(reqId);
    setProcessingReqState(prev => ({ ...prev, [reqId]: 'resolving' }));
    try {
      await onResolveServiceRequest(reqId);
    } catch (_) {
    } finally {
      pendingPresenceReqIdsRef.current.delete(reqId);
      setProcessingReqState(prev => ({ ...prev, [reqId]: null }));
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectingModalReq || !onRejectPresenceRequest) return;
    const reqId = rejectingModalReq.id;
    if (pendingPresenceReqIdsRef.current.has(reqId) || processingReqState[reqId]) {
      setRejectingModalReq(null);
      alert('This presence request has already been decided or is currently being processed.');
      return;
    }
    const finalReason = selectedRejectReason === 'Other' ? (customRejectReason.trim() || 'Presence check rejected by admin') : selectedRejectReason;
    pendingPresenceReqIdsRef.current.add(reqId);
    setProcessingReqState(prev => ({ ...prev, [reqId]: 'rejecting' }));
    try {
      await onRejectPresenceRequest(reqId, finalReason, rejectingModalReq);
      setRejectingModalReq(null);
    } catch (_) {
    } finally {
      pendingPresenceReqIdsRef.current.delete(reqId);
      setProcessingReqState(prev => ({ ...prev, [reqId]: null }));
    }
  };

  const formatCleanTableLabel = (raw, spaceType, tokenDisplay = null, order = null) => {
    const orderType = order?.order_type ? String(order.order_type).toLowerCase() : null;
    if (orderType === 'delivery') return '🛵 Home Delivery';

    const str = String(raw || '').trim();
    const isPureCounter =
      spaceType === 'counter' ||
      str.toLowerCase() === 'counter' ||
      str.toLowerCase() === 'counter:counter' ||
      /^(takeaway|parcel|pickup)$/i.test(str) ||
      (!str && (tokenDisplay || orderType === 'takeaway'));

    if (isPureCounter) {
      if (tokenDisplay) return `⚡ Takeaway • Token ${tokenDisplay}`;
      return '⚡ Takeaway Counter';
    }

    if (!str) return isCinema ? 'Screen 1 • Seat 1' : isHotel ? 'Room 101' : 'Table 1';

    let spaceLabel = '';
    if (isCinema || spaceType === 'cinema_seat' || spaceType === 'cinema') {
      const cMatch = str.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:,]([a-z0-9]+)[\-_:,](\d+))/i);
      if (cMatch) {
        const sc = String(parseInt(cMatch[1] || cMatch[4], 10));
        const rw = (cMatch[2] || cMatch[5]).toUpperCase();
        const st = String(parseInt(cMatch[3] || cMatch[6], 10));
        spaceLabel = `🎬 Screen ${sc} • Row ${rw} • Seat ${st}`;
      } else {
        spaceLabel = `🎬 ${str.toLowerCase().startsWith('screen') ? str : `Screen 1 • Seat ${str}`}`;
      }
    } else if (spaceType === 'room' || isHotel || /^room\s*#?\d+/i.test(str)) {
      spaceLabel = `🏨 ${str.toLowerCase().startsWith('room') ? str : `Room ${str}`}`;
    } else if (spaceType === 'cabin' || /^cabin\s*#?\d+/i.test(str)) {
      spaceLabel = `🛋️ ${str.toLowerCase().startsWith('cabin') ? str : `Cabin ${str}`}`;
    } else if (spaceType === 'vip' || /^vip\s*#?\d+/i.test(str)) {
      spaceLabel = `👑 ${/^vip\b/i.test(str) ? str.toUpperCase() : `VIP ${str.toUpperCase()}`}`;
    } else {
      spaceLabel = `🍽️ ${str.toLowerCase().startsWith('table') ? str : `Table ${str}`}`;
    }

    if (tokenDisplay) {
      return `${spaceLabel} • Token ${tokenDisplay} (Takeaway)`;
    }
    if (orderType === 'takeaway') {
      return `${spaceLabel} (Takeaway)`;
    }
    return spaceLabel;
  };

  const getTimeAgo = (timestamp) => formatTimeAgoText(timestamp, Date.now());

  const isOrderPrepReady = (o) => Boolean(
    o.status === 'served' ||
    o.status === 'ready' ||
    o.kitchen_prepared === 1 ||
    o.kitchen_prepared === true ||
    o.kitchen_prepared === '1'
  );

  const isKitchenPreparedFlag = (o) => Boolean(
    o?.kitchen_prepared === 1 ||
    o?.kitchen_prepared === true ||
    o?.kitchen_prepared === '1'
  );

  const isServedStageOrder = (o) => Boolean(
    o?.status === 'served' || ((o?.status === 'ready' || isKitchenPreparedFlag(o)) && isCounterOrderSpace(o))
  );

  const isCounterOrderSpace = (o) => {
    if (!o) return false;
    const tbl = String(o?.table_number || '').trim().toLowerCase();
    const sp = String(o?.space_type || '').trim().toLowerCase();
    const orderType = String(o?.order_type || '').trim().toLowerCase();
    if (orderType === 'delivery' || /^delivery/i.test(tbl)) return false;
    return Boolean(
      tbl === 'counter' ||
      tbl === 'counter:counter' ||
      /^counter\s*#?\d*$/i.test(tbl) ||
      sp === 'counter' ||
      /^(takeaway|parcel|pickup)$/i.test(tbl) ||
      (!tbl && (orderType === 'takeaway' || o?.token_display || o?.token_number))
    );
  };

  const getKitchenAdvanceLabel = (o, { compact = false } = {}) => {
    if (isCounterOrderSpace(o)) return compact ? '⚡ Mark Ready' : '⚡ Mark Ready for Pickup';
    if (isCinema) return compact ? '🎬 Deliver' : '🎬 Deliver to Seat';
    if (isHotel) return compact ? '🏨 Deliver' : '🏨 Deliver to Room';
    if (isKitchenPreparedFlag(o)) return compact ? '🍽️ Serve' : '🍽️ Mark Order Served';
    return compact ? '🍽️ Mark Served' : '🍽️ Mark Served (Skip KDS)';
  };

  // Metrics (Strictly unifies multi-round session settlement)
  const { pendingCount, kitchenCount, servedCount, completedCount, completedSales } = useMemo(() => {
    let pending = 0;
    let kitchen = 0;
    let served = 0;
    let completed = 0;
    let sales = 0;
    for (const o of validOrders) {
      const done = isOrderCompleted(o);
      if (done) {
        completed++;
        sales += (Number(o.total_amount) || 0);
      } else if (o.status === 'pending' || o.status === 'ordered') {
        pending++;
      } else if (isOrderPrepReady(o)) {
        served++;
      } else if (o.status === 'kitchen' || o.status === 'preparing' || (o.status === 'accepted' && (Number(o.sent_to_kds) === 1 || String(o.delivery_slot || '').toLowerCase() === 'interval'))) {
        kitchen++;
      }
    }
    return { pendingCount: pending, kitchenCount: kitchen, servedCount: served, completedCount: completed, completedSales: sales };
  }, [validOrders, isCinema]);

  const getOrderSourceDisplay = (order) => {
    const src = String(order?.order_source || order?.order_type || '').toLowerCase();
    if (src === 'whatsapp') return '💬 WhatsApp';
    if (src === 'pos' || src === 'manual') return '🖥️ POS';
    return '📱 Direct QR';
  };

  // Filtered Orders
  const filteredOrders = useMemo(() => validOrders.filter(o => {
    const isDone = isOrderCompleted(o);
    // Status Filter
    if (kotFilter === 'pending' && (isDone || !(o.status === 'pending' || o.status === 'ordered'))) return false;
    if (kotFilter === 'kitchen' && (isDone || !(o.status === 'kitchen' || o.status === 'preparing' || (o.status === 'accepted' && (Number(o.sent_to_kds) === 1 || String(o.delivery_slot || '').toLowerCase() === 'interval'))) || isOrderPrepReady(o))) return false;
    if (kotFilter === 'served' && (isDone || !isOrderPrepReady(o))) return false;
    if (kotFilter === 'completed' && !isDone) return false;

    // Source Filter
    const src = String(o.order_source || o.order_type || '').toLowerCase();
    if (sourceFilter === 'direct') {
      const isDirect = !src || src === 'direct_qr' || src === 'direct' || src === 'qr';
      if (!isDirect) return false;
    }
    if (sourceFilter === 'whatsapp') {
      if (src !== 'whatsapp') return false;
    }
    if (sourceFilter === 'manual') {
      const isManual = src === 'pos' || src === 'manual';
      if (!isManual) return false;
    }

    return true;
  }), [validOrders, kotFilter, sourceFilter, isCinema]);

  const getStatusBadge = (orderOrStatus) => {
    const isObj = orderOrStatus && typeof orderOrStatus === 'object';
    const status = isObj ? orderOrStatus.status : orderOrStatus;
    const isTakeawayOrToken = isObj && Boolean(
      orderOrStatus.order_type === 'takeaway' ||
      orderOrStatus.token_display ||
      orderOrStatus.token_number ||
      String(orderOrStatus.table_number || '').toLowerCase().includes('counter')
    );
    const isPrepared = isObj && Boolean(
      orderOrStatus.kitchen_prepared === 1 || orderOrStatus.kitchen_prepared === true || orderOrStatus.kitchen_prepared === '1'
    );
    const isSettled = isObj && Boolean(orderOrStatus.is_settled === 1 || orderOrStatus.is_settled === '1' || orderOrStatus.is_settled === true);

    if (status === 'completed') {
      return { label: 'COMPLETED', bg: '#F1F5F9', color: '#475569', border: '#E2E8F0' };
    }
    const lowerStat = String(status || '').toLowerCase();
    const isActiveLifecycleStage = ['pending', 'ordered', 'accepted', 'kitchen', 'preparing', 'ready'].includes(lowerStat);
    if (isSettled && !isTakeawayOrToken && !isCinema && !isActiveLifecycleStage) {
      return { label: 'COMPLETED', bg: '#F1F5F9', color: '#475569', border: '#E2E8F0' };
    }
    if (status === 'served' || status === 'ready') {
      return isTakeawayOrToken
        ? { label: 'READY FOR PICKUP', bg: '#DCFCE7', color: '#16A34A', border: '#BBF7D0' }
        : { label: '🍽️ SERVED', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' };
    }
    if (isPrepared) {
      return isTakeawayOrToken
        ? { label: 'READY FOR PICKUP', bg: '#DCFCE7', color: '#16A34A', border: '#BBF7D0' }
        : { label: '🔔 KITCHEN READY', bg: '#EAF4EE', color: '#047857', border: '#6EE7B7' };
    }
    switch (status?.toLowerCase()) {
      case 'pending':
      case 'ordered':
        return { label: 'PENDING', bg: '#FEF3C7', color: '#D97706', border: '#FDE68A' };
      case 'accepted':
        if (isObj && isIntervalOrder(orderOrStatus) && Number(orderOrStatus.interval_batch_fired) !== 1) {
          return { label: '⏸️ INTERVAL HOLD', bg: '#FEF3C7', color: '#B45309', border: '#F59E0B' };
        }
        if (isObj && Number(orderOrStatus.sent_to_kds) === 0) {
          return { label: 'PACKING AT COUNTER', bg: '#F0FDF4', color: '#0F766E', border: '#99F6E4' };
        }
        return { label: (isTakeawayOrToken && isSettled) ? 'PREPARING (PAID)' : 'PREPARING', bg: '#E0F2FE', color: '#0284C7', border: '#BAE6FD' };
      case 'kitchen':
      case 'preparing':
        return { label: (isTakeawayOrToken && isSettled) ? 'PREPARING (PAID)' : 'PREPARING', bg: '#E0F2FE', color: '#0284C7', border: '#BAE6FD' };
      case 'served':
      case 'ready':
        return isTakeawayOrToken
          ? { label: 'READY FOR PICKUP', bg: '#DCFCE7', color: '#16A34A', border: '#BBF7D0' }
          : { label: '🍽️ SERVED', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' };
      case 'completed':
        return { label: 'COMPLETED', bg: '#F1F5F9', color: '#475569', border: '#E2E8F0' };
      default:
        return { label: (status || 'UNKNOWN').toUpperCase(), bg: '#F8FAFC', color: '#64748B', border: '#E2E8F0' };
    }
  };

  // Only show plan locked screen if ordering is genuinely disabled AND there are no live/incoming orders or service requests to manage
  const hasIncomingActivity = validOrders.length > 0 || safeServiceRequests.length > 0;
  if (!ordersEnabled && !hasIncomingActivity) {
    return (
      <div style={{ padding: '24px', maxWidth: '800px', margin: '0 auto' }}>
        <PlanLockedCard
          featureKey="direct_ordering_enabled"
          title="Live Orders Operations"
          description="Real-time guest QR ordering, kitchen display, and digital POS management."
          minTier="Basic Plan or Higher"
          onUpgrade={() => onNavigateToSetup && onNavigateToSetup('subscription')}
        />
      </div>
    );
  }

  return (
    <div
      className="orders-view-root"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        width: '100%',
        boxSizing: 'border-box',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}
    >
      <style>{`
        .orders-metric-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 16px;
        }
        .orders-table-wrapper {
          display: block;
        }
        .orders-mobile-cards {
          display: none;
        }
        @media (max-width: 900px) {
          .orders-metric-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 12px !important;
          }
          .orders-table-wrapper {
            display: none !important;
          }
          .orders-mobile-cards {
            display: flex !important;
            flex-direction: column;
            gap: 12px;
          }
        }
        @media (max-width: 768px) {
          .orders-master-header {
            padding: 14px !important;
            border-radius: 14px !important;
            gap: 10px !important;
          }
          .orders-header-title {
            font-size: 1.08rem !important;
          }
          .orders-subnav-pills {
            width: 100%;
            gap: 6px !important;
            flex-wrap: nowrap !important;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            padding-bottom: 2px;
          }
          .orders-subnav-pills::-webkit-scrollbar {
            display: none;
          }
          .orders-subnav-pills > button {
            padding: 8px 12px !important;
            min-height: 40px !important;
            font-size: 0.76rem !important;
            white-space: nowrap;
            flex-shrink: 0;
          }
          .orders-day-closing-btn {
            margin-left: 0 !important;
          }
          .orders-filter-strip {
            padding: 10px 12px !important;
            gap: 8px !important;
            border-radius: 14px !important;
          }
          .orders-status-tabs {
            width: 100%;
            flex-wrap: nowrap !important;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            padding-bottom: 2px;
          }
          .orders-status-tabs::-webkit-scrollbar {
            display: none;
          }
          .orders-status-tabs > button {
            flex-shrink: 0;
            white-space: nowrap;
            padding: 8px 12px !important;
            min-height: 38px !important;
            font-size: 0.74rem !important;
          }
          .orders-source-wrap {
            width: 100%;
            justify-content: space-between;
          }
          .orders-source-select {
            flex: 1;
            min-width: 0;
            font-size: 1rem !important;
            min-height: 44px !important;
            height: 44px !important;
            padding: 6px 10px !important;
          }
        }
        @media (max-width: 900px) {
          .orders-view-root {
            min-width: 0;
            overflow-x: clip;
          }
          .orders-mobile-card {
            min-width: 0;
            overflow-wrap: anywhere;
          }
          .orders-card-actions > button {
            min-height: 36px;
          }
          .orders-day-closing-btn {
            margin-left: 0 !important;
          }
        }
        @media (max-width: 640px) {
          .orders-view-root {
            gap: 12px !important;
            min-width: 0;
            overflow-x: clip;
          }
          .orders-metric-grid {
            gap: 10px !important;
          }
          .orders-metric-card {
            padding: 12px !important;
            gap: 10px !important;
            border-radius: 14px !important;
            min-width: 0;
          }
          .orders-metric-card > div {
            min-width: 0;
            overflow-wrap: anywhere;
          }
          .orders-metric-icon {
            width: 34px !important;
            height: 34px !important;
            border-radius: 10px !important;
          }
          .orders-metric-value {
            font-size: clamp(1.1rem, 4.5vw, 1.35rem) !important;
          }
          .orders-empty-state {
            padding: 32px 16px !important;
            border-radius: 14px !important;
          }
          .orders-mobile-card {
            padding: 13px !important;
            gap: 10px !important;
            border-radius: 14px !important;
            min-width: 0;
          }
          .orders-card-footer {
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 10px !important;
            border-top: 1px solid #F1F5F9;
            padding-top: 10px !important;
          }
          .orders-card-total {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 8px;
          }
          .orders-card-actions {
            width: 100%;
            flex-wrap: wrap !important;
            justify-content: flex-start;
          }
          .orders-card-actions > button {
            flex: 1 1 auto;
            justify-content: center;
            text-align: center;
            min-height: 36px;
          }
          .orders-floor-counters {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 8px !important;
          }
          .orders-floor-counters > div {
            padding: 10px 11px !important;
            min-width: 0;
          }
          .orders-floor-counters > div > div {
            min-width: 0;
            overflow-wrap: anywhere;
          }
          .orders-space-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 10px !important;
          }
          .orders-space-card {
            padding: 12px !important;
            min-width: 0;
            overflow-wrap: anywhere;
          }
          .orders-calls-header {
            padding: 12px 14px !important;
            flex-wrap: wrap;
            gap: 8px;
          }
          .orders-calls-grid {
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 10px !important;
          }
          .orders-drawer-panel {
            max-width: 100% !important;
            height: 100dvh !important;
            max-height: 100dvh !important;
          }
          .orders-drawer-header {
            padding: 14px 16px !important;
            gap: 10px;
          }
          .orders-drawer-body {
            padding: 14px 16px !important;
            gap: 14px !important;
          }
          .orders-drawer-footer {
            padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)) !important;
          }
          .orders-reject-modal {
            padding: 18px !important;
            max-height: 90dvh;
            overflow-y: auto;
          }
        }
        @media (max-width: 420px) {
          .orders-drawer-cta-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
          .orders-call-btn-row > button {
            flex: 1 1 120px;
          }
          .orders-reject-actions > button {
            flex: 1 1 120px;
          }
        }
        @media (max-width: 400px) {
          .orders-metric-card {
            padding: 10px !important;
            gap: 8px !important;
          }
          .orders-metric-icon {
            width: 30px !important;
            height: 30px !important;
          }
        }
        @media (max-width: 380px) {
          .orders-drawer-print-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
        @media (max-width: 400px) {
          .orders-space-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
        @keyframes ordersDrawerSlideIn {
          0% {
            opacity: 0;
            transform: translateX(36px);
          }
          100% {
            opacity: 1;
            transform: translateX(0);
          }
        }
        @keyframes ordersBackdropFade {
          0% { opacity: 0; }
          100% { opacity: 1; }
        }
        @keyframes ordersModalPop {
          0% {
            opacity: 0;
            transform: scale(0.92);
          }
          100% {
            opacity: 1;
            transform: scale(1);
          }
        }
        @keyframes ordersPendingGlow {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(1.07);
            opacity: 0.82;
          }
        }
        .orders-drawer-backdrop {
          animation: ordersBackdropFade 0.18s ease-out;
        }
        .orders-drawer-panel {
          animation: ordersDrawerSlideIn 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .orders-reject-modal {
          animation: ordersModalPop 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
        }
        .orders-pending-pulse {
          animation: ordersPendingGlow 2.2s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .orders-drawer-backdrop,
          .orders-drawer-panel,
          .orders-reject-modal,
          .orders-pending-pulse {
            animation: none !important;
          }
        }
      `}</style>

      {/* ========================================================
          1. MASTER HEADER & OPERATIONS SUB-NAV
         ======================================================== */}
      <div
        className="orders-master-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          background: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid #E2E8F0',
          padding: '18px 22px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h2 className="orders-header-title" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
              Live Orders Console
            </h2>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: '#DCFCE7',
              color: '#16A34A',
              fontSize: '0.68rem',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '12px'
            }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#16A34A' }} />
              Live
            </span>
          </div>
          <p style={{ fontSize: '0.76rem', color: '#64748B', margin: '3px 0 0 0' }}>
            {isCinema
              ? 'Manage seat-based snacks and beverage deliveries.'
              : isHotel
                ? 'Manage in-room dining orders and room service.'
                : ['bakery_confectionery', 'sweet_shop'].includes(effectiveBiz)
                  ? 'Manage counter takeaway, packing, and customer billing.'
                  : 'Manage space orders, kitchen preparation, and customer bills.'}
          </p>
        </div>

        {/* Sub-Navigation Pills & Actions */}
        <div className="orders-subnav-pills" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
          {/* Live Orders Subtab */}
          <button
            onClick={() => setActiveSubTab && setActiveSubTab('orders')}
            style={{
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid',
              borderColor: activeSubTab === 'orders' ? '#261B14' : '#E2E8F0',
              background: activeSubTab === 'orders' ? '#261B14' : '#FFFFFF',
              color: activeSubTab === 'orders' ? '#FFFFFF' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <ShoppingBag size={15} />
            <span>Orders ({validOrders.length})</span>
          </button>

          {/* Floor / Fleet Tables Map Subtab */}
          <button
            onClick={() => setActiveSubTab && setActiveSubTab('floor-map')}
            style={{
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid',
              borderColor: activeSubTab === 'floor-map' ? '#261B14' : '#E2E8F0',
              background: activeSubTab === 'floor-map' ? '#261B14' : '#FFFFFF',
              color: activeSubTab === 'floor-map' ? '#FFFFFF' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <MapPin size={15} />
            <span>{isCinema ? `Seats Map (${spaceInventory.length})` : isHotel ? `Room Status (${spaceInventory.length})` : `Tables Map (${spaceInventory.length})`}</span>
          </button>

          {/* Service Requests Subtab */}
          <button
            onClick={() => setActiveSubTab && setActiveSubTab('service-requests')}
            style={{
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid',
              borderColor: activeSubTab === 'service-requests' ? '#261B14' : '#E2E8F0',
              background: activeSubTab === 'service-requests' ? '#261B14' : '#FFFFFF',
              color: activeSubTab === 'service-requests' ? '#FFFFFF' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <Bell size={15} />
            <span>Service Calls {safeServiceRequests.length > 0 ? `(${safeServiceRequests.length})` : ''}</span>
          </button>

          {/* Kitchen Display Subtab */}
          <button
            onClick={() => setActiveSubTab && setActiveSubTab('kds')}
            style={{
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid',
              borderColor: activeSubTab === 'kds' ? '#261B14' : '#E2E8F0',
              background: activeSubTab === 'kds' ? '#261B14' : '#FFFFFF',
              color: activeSubTab === 'kds' ? '#FFFFFF' : '#334155',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <ChefHat size={15} color={activeSubTab === 'kds' ? '#F59E0B' : '#D97706'} />
            <span>Kitchen Display</span>
          </button>

          {/* Quick Counter POS Button */}
          {(capabilities?.counter_ordering_enabled !== false) && (
            <button
              onClick={() => setActiveSubTab && setActiveSubTab('pos')}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1.5px solid #059669',
                background: '#EAF4EE',
                color: '#047857',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Open Instant Counter POS & Takeaway Billing"
            >
              <Receipt size={15} color="#059669" />
              <span>⚡ Counter POS</span>
            </button>
          )}

          {/* Compact Waiter App Toggle Button (Dine-In Verticals • Plan-Gated) */}
          {!isHotel && !isCinema && capabilities?.waiter_app_enabled === true && (
            <button
              type="button"
              onClick={() => setShowWaiterPanel((v) => !v)}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: showWaiterPanel ? '1.5px solid #0284C7' : '1.5px solid #38BDF8',
                background: showWaiterPanel ? '#0F172A' : '#F0F9FF',
                color: showWaiterPanel ? '#38BDF8' : '#0369A1',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
              title="Open Waiter App Link, QR & Staff Manager"
            >
              <span>🧑‍🍳 Waiters</span>
            </button>
          )}

          {/* Day Closing Button */}
          {onOpenDayClosing && (
            <button
              className="orders-day-closing-btn"
              onClick={onOpenDayClosing}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1.5px solid #167A55',
                background: '#F0FDF4',
                color: '#167A55',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginLeft: 'auto',
                transition: 'all 0.15s ease'
              }}
              title={isCinema ? "Cinema Concessions & Seat Shift Closing" : isHotel ? "Hotel Night Audit & Day Closing" : "Day-End Closing & Shift Summary"}
            >
              <span>{isCinema ? '🎬' : isHotel ? '🏨' : '🌙'}</span>
              <span>{isCinema ? 'Shift Closing' : isHotel ? 'Night Audit' : 'Day Closing'}</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================
          2. LIVE ORDERS SUBTAB (ORDERS METRICS + TABLE + CARDS)
         ======================================================== */}
      {(activeSubTab === 'orders' || !['floor-map', 'service-requests', 'kds'].includes(activeSubTab)) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="orders-metric-grid">
            {/* Needs Attention (Pending) */}
            <div
              className="orders-metric-card"
              onClick={() => setKotFilter('pending')}
              style={{
                background: kotFilter === 'pending' ? '#FEF3C7' : '#FFFFFF',
                borderRadius: '16px',
                border: kotFilter === 'pending' ? '2px solid #D97706' : '1px solid #E2E8F0',
                padding: '18px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                transition: 'all 0.15s ease'
              }}
            >
              <div className={`orders-metric-icon${pendingCount > 0 ? ' orders-pending-pulse' : ''}`} style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#FEF3C7',
                color: '#D97706',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <Clock size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>Needs Attention</div>
                <div className="orders-metric-value" style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0F172A', letterSpacing: '-0.02em' }}>
                  {pendingCount}
                </div>
                <span style={{ fontSize: '0.68rem', color: pendingCount > 0 ? '#D97706' : '#16A34A', fontWeight: 700 }}>
                  {pendingCount > 0 ? 'Pending acceptance' : 'All clear'}
                </span>
              </div>
            </div>

            {/* Preparing */}
            <div
              className="orders-metric-card"
              onClick={() => setKotFilter('kitchen')}
              style={{
                background: kotFilter === 'kitchen' ? '#E0F2FE' : '#FFFFFF',
                borderRadius: '16px',
                border: kotFilter === 'kitchen' ? '2px solid #0284C7' : '1px solid #E2E8F0',
                padding: '18px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                transition: 'all 0.15s ease'
              }}
            >
              <div className="orders-metric-icon" style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#E0F2FE',
                color: '#0284C7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <UtensilsCrossed size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>Preparing</div>
                <div className="orders-metric-value" style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0F172A', letterSpacing: '-0.02em' }}>
                  {kitchenCount}
                </div>
                <span style={{ fontSize: '0.68rem', color: '#0284C7', fontWeight: 700 }}>
                  In prep / kitchen
                </span>
              </div>
            </div>

            {/* Ready */}
            <div
              className="orders-metric-card"
              onClick={() => setKotFilter('served')}
              style={{
                background: kotFilter === 'served' ? '#DCFCE7' : '#FFFFFF',
                borderRadius: '16px',
                border: kotFilter === 'served' ? '2px solid #16A34A' : '1px solid #E2E8F0',
                padding: '18px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                transition: 'all 0.15s ease'
              }}
            >
              <div className="orders-metric-icon" style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#DCFCE7',
                color: '#16A34A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <CheckCircle2 size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>Ready / Served</div>
                <div className="orders-metric-value" style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0F172A', letterSpacing: '-0.02em' }}>
                  {servedCount}
                </div>
                <span style={{ fontSize: '0.68rem', color: '#16A34A', fontWeight: 700 }}>
                  Kitchen Ready / Served
                </span>
              </div>
            </div>

            {/* Completed Today */}
            <div
              className="orders-metric-card"
              onClick={() => setKotFilter('completed')}
              style={{
                background: kotFilter === 'completed' ? '#F3E8FF' : '#FFFFFF',
                borderRadius: '16px',
                border: kotFilter === 'completed' ? '2px solid #7E22CE' : '1px solid #E2E8F0',
                padding: '18px',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                transition: 'all 0.15s ease'
              }}
            >
              <div className="orders-metric-icon" style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#F3E8FF',
                color: '#7E22CE',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <Receipt size={20} />
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>Completed Today</div>
                <div className="orders-metric-value" style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0F172A', letterSpacing: '-0.02em' }}>
                  {completedCount}
                </div>
                <span style={{ fontSize: '0.68rem', color: '#7E22CE', fontWeight: 700 }}>
                  {currencySymbol}{Math.round(completedSales).toLocaleString('en-IN')} sales
                </span>
              </div>
            </div>
          </div>

          {/* ========================================================
          3. FILTER CONTROL STRIP
         ======================================================== */}
          <div
            className="orders-filter-strip"
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2E8F0',
              padding: '12px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}
          >
            {/* Status Tabs */}
            <div className="orders-status-tabs" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: `All (${validOrders.length})` },
                { id: 'pending', label: `Pending (${pendingCount})` },
                { id: 'kitchen', label: `Preparing (${kitchenCount})` },
                { id: 'served', label: `Ready / Served (${servedCount})` },
                { id: 'completed', label: `Completed (${completedCount})` }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setKotFilter(tab.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: kotFilter === tab.id ? '1px solid #0D3823' : '1px solid transparent',
                    background: kotFilter === tab.id ? '#0D3823' : '#F8FAFC',
                    color: kotFilter === tab.id ? '#FFFFFF' : '#475569',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {paymentActionError && (
              <div
                role="alert"
                style={{
                  marginTop: '10px',
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}
              >
                <span>⚠️ {paymentActionError}</span>
                <button
                  type="button"
                  onClick={() => setPaymentActionError(null)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#991B1B',
                    fontWeight: 900,
                    cursor: 'pointer',
                    fontSize: '0.85rem'
                  }}
                >
                  ✕
                </button>
              </div>
            )}

            {/* Source Filters & Cinema Seat Runner Switch */}
            <div className="orders-source-wrap" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {isCinema && capabilities?.seat_runner_dispatch_enabled !== false && capabilities?.direct_ordering_enabled !== false && (
                <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '9px', border: '1px solid #E2E8F0', gap: '2px' }}>
                  <button
                    type="button"
                    onClick={() => setCinemaQueueMode('queue')}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '7px',
                      border: 'none',
                      background: cinemaQueueMode === 'queue' ? '#0F172A' : 'transparent',
                      color: cinemaQueueMode === 'queue' ? '#FFFFFF' : '#475569',
                      fontSize: '0.73rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    📋 Live Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => setCinemaQueueMode('runner')}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '7px',
                      border: 'none',
                      background: cinemaQueueMode === 'runner' ? '#D97706' : 'transparent',
                      color: cinemaQueueMode === 'runner' ? '#FFFFFF' : '#475569',
                      fontSize: '0.73rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    🏃 Seat Runner
                  </button>
                </div>
              )}
              <label htmlFor="orders-source-filter" style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>Source:</label>
              <select
                id="orders-source-filter"
                className="orders-source-select"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <option value="all">All Sources</option>
                <option value="direct">Direct QR</option>
                <option value="whatsapp">WhatsApp Orders</option>
                <option value="manual">Manual POS</option>
              </select>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '3px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setOrderDateMode('today')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: orderDateMode === 'today' ? '#059669' : 'transparent',
                    color: orderDateMode === 'today' ? '#FFFFFF' : '#475569',
                    fontSize: '0.73rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Today (Live)
                </button>
                <button
                  type="button"
                  onClick={() => setOrderDateMode('yesterday')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: orderDateMode === 'yesterday' ? '#0F172A' : 'transparent',
                    color: orderDateMode === 'yesterday' ? '#FFFFFF' : '#475569',
                    fontSize: '0.73rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Yesterday
                </button>
                <input
                  type="date"
                  max={getIstDateStr(0)}
                  value={orderDateMode === 'custom' ? customOrderDate : (orderDateMode === 'yesterday' ? getIstDateStr(1) : getIstDateStr(0))}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val || val === getIstDateStr(0)) {
                      setOrderDateMode('today');
                    } else if (val === getIstDateStr(1)) {
                      setOrderDateMode('yesterday');
                    } else {
                      setCustomOrderDate(val);
                      setOrderDateMode('custom');
                    }
                  }}
                  style={{
                    padding: '3px 6px',
                    borderRadius: '6px',
                    border: orderDateMode === 'custom' ? '1px solid #0F172A' : '1px solid transparent',
                    background: '#FFFFFF',
                    color: '#0F172A',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                />
                {loadingPastOrders && (
                  <span style={{ fontSize: '0.70rem', color: '#059669', fontWeight: 700, padding: '0 6px' }}>
                    Loading...
                  </span>
                )}
              </div>
            </div>
          </div>

          {isHotel && (
            <HotelStaffManager restaurantSlug={restaurantInfo?.slug || ''} token={token} />
          )}

          {!isHotel && !isCinema && capabilities?.waiter_app_enabled === true && showWaiterPanel && (
            <WaiterStaffManager restaurantSlug={restaurantInfo?.slug || ''} token={token} defaultOpen />
          )}

          {/* ========================================================
          4. MAIN LIVE ORDER WORKSPACE (RUNNER DISPATCH OR DESKTOP HYBRID + MOBILE)
         ======================================================== */}
          {isCinema && cinemaQueueMode === 'runner' ? (
            <CinemaRunnerDispatch
              orders={validOrders}
              totalScreens={settingsForm?.total_screens || restaurantInfo?.total_screens || cinemaScreens.length}
              restaurantSlug={restaurantInfo?.slug || ''}
              currencySymbol={currencySymbol}
              token={token}
              onUpdateStatus={onUpdateStatus}
              onOpenBillModal={onOpenBillModal}
              onRefreshOrders={onRefreshOrders}
              onInspectOrder={setSelectedOrder}
              intervalRushEnabled={isIntervalRushEnabled}
            />
          ) : filteredOrders.length === 0 ? (
            <div
              className="orders-empty-state"
              style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                border: '1px solid #E2E8F0',
                padding: '48px 24px',
                textAlign: 'center',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}
            >
              <div style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: '#F1F5F9',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px auto'
              }}>
                <ShoppingBag size={24} />
              </div>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', margin: '0 0 6px 0' }}>
                No orders found
              </h3>
              <p style={{ fontSize: '0.80rem', color: '#64748B', margin: '0 0 20px 0', maxWidth: '400px', marginInline: 'auto' }}>
                {(kotFilter !== 'all' || sourceFilter !== 'all')
                  ? 'No orders match the active status or source filters.'
                  : 'Customer QR orders and manual POS bills will automatically appear here.'}
              </p>
              {(kotFilter !== 'all' || sourceFilter !== 'all') && (
                <button
                  onClick={() => {
                    if (setKotFilter) setKotFilter('all');
                    setSourceFilter('all');
                  }}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    color: '#0F172A',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Show All Orders
                </button>
              )}
            </div>
          ) : (
            <>
              {/* DESKTOP TABLE VIEW */}
              <div className="orders-table-wrapper" style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                border: '1px solid #E2E8F0',
                overflowX: 'auto',
                WebkitOverflowScrolling: 'touch',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#64748B', fontWeight: 700, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      <th style={{ padding: '14px 18px' }}>ORDER</th>
                      <th style={{ padding: '14px 18px' }}>LOCATION</th>
                      <th style={{ padding: '14px 18px' }}>TIME</th>
                      <th style={{ padding: '14px 18px' }}>ITEMS</th>
                      <th style={{ padding: '14px 18px' }}>TOTAL</th>
                      <th style={{ padding: '14px 18px' }}>STATUS</th>
                      <th style={{ padding: '14px 18px', textAlign: 'right' }}>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map(order => {
                      const items = safeParseItems(order.items);
                      const spaceInfo = parseOrderSpaceLocation(order);
                      const cleanLoc = formatCleanTableLabel(order.table_number, spaceInfo.space_type, order.token_display, order);
                      const isDone = isOrderCompleted(order);
                      const statusInfo = getStatusBadge(order);
                      const isPending = !isDone && (order.status === 'pending' || order.status === 'ordered');
                      const isServedStage = !isDone && isServedStageOrder(order);
                      const isKitchenPrepDone = isKitchenPreparedFlag(order);
                      const isKitchen = !isDone && !isServedStage && (order.status === 'kitchen' || order.status === 'accepted' || order.status === 'preparing' || order.status === 'ready');
                      const sessionInfo = sessionDetailsMap.get(order.id) || {
                        sessionOrders: [order],
                        totalRoundsCount: 1,
                        isMultiRound: Boolean(Number(order.round_number) > 1),
                        grandTotal: Number(order.total_amount || 0)
                      };
                      const roundNum = Number(order.round_number) || (sessionInfo.isMultiRound ? 1 : 1);
                      const isAddonRound = roundNum > 1;
                      const isMultiRoundSession = sessionInfo.isMultiRound;

                      return (
                        <tr
                          key={order.id}
                          style={{
                            borderBottom: '1px solid #F1F5F9'
                          }}
                        >
                          {/* Order # & Source */}
                          <td style={{ padding: '14px 18px', fontWeight: 800, color: '#0F172A' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              {(order.token_display || order.token_number) && (
                                <span style={{
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  background: '#FEF3C7',
                                  color: '#92400E',
                                  border: '1px solid #F59E0B',
                                  fontSize: '0.74rem',
                                  fontWeight: 900
                                }}>
                                  {resolveTakeawayToken(order)}
                                </span>
                              )}
                              <span>{formatOrderLabel(order)}</span>
                              {isAddonRound ? (
                                <span style={{
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: '#FEF3C7',
                                  color: '#B45309',
                                  border: '1px solid #FDE68A',
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}>
                                  🔄 Round {roundNum} (Add-on)
                                </span>
                              ) : isMultiRoundSession ? (
                                <span style={{
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: '#E0F2FE',
                                  color: '#0369A1',
                                  border: '1px solid #BAE6FD',
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}>
                                  Round 1
                                </span>
                              ) : null}
                              {isIntervalOrder(order) && (
                                <span style={{
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: Number(order.interval_batch_fired) === 1 ? '#FEE2E2' : '#FEF3C7',
                                  color: Number(order.interval_batch_fired) === 1 ? '#B91C1C' : '#B45309',
                                  border: '1px solid #FDE68A',
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}>
                                  {Number(order.interval_batch_fired) === 1 ? '🔥 Interval Fired' : '⏸️ Interval'}
                                </span>
                              )}
                              {order.delivery_code && (
                                <span style={{
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: '#0F172A',
                                  color: '#FBBF24',
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap'
                                }}>
                                  🔑 {order.delivery_code}
                                </span>
                              )}
                            </div>
                            <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>
                              {getOrderSourceDisplay(order)}
                            </span>
                          </td>

                          {/* Location */}
                          <td style={{ padding: '14px 18px', fontWeight: 700, color: '#0F172A' }}>
                            <div>{cleanLoc}</div>
                            {isMultiRoundSession && (
                              <div style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                marginTop: '3px',
                                fontSize: '0.66rem',
                                color: '#0369A1',
                                background: '#F0F9FF',
                                border: '1px solid #BAE6FD',
                                padding: '1px 6px',
                                borderRadius: '5px',
                                fontWeight: 700,
                                whiteSpace: 'nowrap'
                              }}>
                                <span>🔗 Session ({sessionInfo.totalRoundsCount} Rds • {currencySymbol}{formatPriceNumber(sessionInfo.grandTotal)})</span>
                              </div>
                            )}
                          </td>

                          {/* Time */}
                          <td style={{ padding: '14px 18px', color: '#64748B', fontSize: '0.76rem' }}>
                            <OrderTimeAgo timestamp={order.created_at} />
                          </td>

                          {/* Items */}
                          <td style={{ padding: '14px 18px' }}>
                            <div style={{ fontWeight: 700, color: '#0F172A' }}>
                              {items.length} item{items.length > 1 ? 's' : ''}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#64748B', maxWidth: '220px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {items.map(i => {
                                const mods = safeParseModifiers(i.modifiers);
                                const incTxt = (i.includes || i.comboIncludes) ? ` [${i.includes || i.comboIncludes}]` : '';
                                const modTxt = mods.length > 0 ? ` [+ ${mods.map(m => m.name || m).join(', ')}]` : '';
                                return `${i.qty ?? i.quantity ?? 1}x ${i.name}${i.portion ? ` (${i.portion})` : ''}${incTxt}${modTxt}`;
                              }).join(', ')}
                            </div>
                            {getOrderNotes(order) && (
                              <div style={{
                                marginTop: '3px',
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                color: '#92400E',
                                background: '#FEF3C7',
                                border: '1px solid #FDE68A',
                                borderRadius: '6px',
                                padding: '2px 6px',
                                maxWidth: '220px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis'
                              }} title={getOrderNotes(order)}>
                                📝 {getOrderNotes(order)}
                              </div>
                            )}
                          </td>

                          {/* Total Amount & Payment State */}
                          <td style={{ padding: '14px 18px', fontWeight: 900, color: '#0F172A', fontSize: '0.90rem' }}>
                            <div>{currencySymbol}{formatPriceNumber(order.total_amount || order.total || 0)}</div>
                            {(() => {
                              const pBadge = getOrderPaymentBadge(order);
                              if (!pBadge) return null;
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px', alignItems: 'flex-start' }}>
                                  <span style={{
                                    display: 'inline-block',
                                    padding: '2px 6px',
                                    borderRadius: '6px',
                                    background: pBadge.bg,
                                    color: pBadge.color,
                                    border: `1px solid ${pBadge.border}`,
                                    fontSize: '0.62rem',
                                    fontWeight: 800,
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {pBadge.label}
                                  </span>
                                  {pBadge.code === 'awaiting_upi' && token && (
                                    <button
                                      type="button"
                                      disabled={verifyingPayId === order.id}
                                      onClick={(e) => { e.stopPropagation(); handleVerifyOrderUpi(order, 'verify_upi'); }}
                                      style={{
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        border: '1px solid #EA580C',
                                        background: '#FFF7ED',
                                        color: '#C2410C',
                                        fontSize: '0.64rem',
                                        fontWeight: 800,
                                        cursor: verifyingPayId === order.id ? 'wait' : 'pointer'
                                      }}
                                    >
                                      {verifyingPayId === order.id ? '...' : '✓ Verify UPI Paid'}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          {/* Status */}
                          <td style={{ padding: '14px 18px' }}>
                            <span style={{
                              display: 'inline-block',
                              padding: '3px 8px',
                              borderRadius: '8px',
                              background: statusInfo.bg,
                              color: statusInfo.color,
                              border: `1px solid ${statusInfo.border}`,
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              letterSpacing: '0.02em'
                            }}>
                              {statusInfo.label}
                            </span>
                          </td>

                          {/* Actions */}
                          <td style={{ padding: '14px 18px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
                              {isPending && (
                                <>
                                  <button
                                    onClick={() => acceptOrderSmart(order)}
                                    style={{
                                      padding: '6px 12px',
                                      borderRadius: '8px',
                                      background: '#16A34A',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      fontSize: '0.74rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1
                                      ? '⏸️ Accept (Interval)'
                                      : (isAutoPrintKotEnabled && !isCounterOrderSpace(order) ? '⚡ Accept + KOT' : '⚡ Accept')}
                                  </button>
                                  {onDirectPrint && !isAutoPrintKotEnabled && !isCounterOrderSpace(order) && !(isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1) && (
                                    <button
                                      onClick={() => handleAcceptAndPrintKot(order)}
                                      style={{
                                        padding: '6px 9px',
                                        borderRadius: '8px',
                                        background: '#0F172A',
                                        color: '#FFFFFF',
                                        border: 'none',
                                        fontSize: '0.72rem',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px'
                                      }}
                                      title="Accept Order & Print Kitchen KOT in one click"
                                    >
                                      <Printer size={12} /> +KOT
                                    </button>
                                  )}
                                  {isOrderSettledFlag(order) ? (
                                    <span
                                      style={{
                                        padding: '5px 9px',
                                        borderRadius: '8px',
                                        background: '#F0FDF4',
                                        color: '#15803D',
                                        border: '1px solid #BBF7D0',
                                        fontSize: '0.70rem',
                                        fontWeight: 800,
                                        whiteSpace: 'nowrap'
                                      }}
                                      title="Prepaid / Settled order cannot be cancelled"
                                    >
                                      🔒 Paid
                                    </span>
                                  ) : (
                                    <button
                                      onClick={() => handleRejectOrder(order)}
                                      style={{
                                        padding: '6px 10px',
                                        borderRadius: '8px',
                                        background: '#FEE2E2',
                                        color: '#DC2626',
                                        border: '1px solid #FCA5A5',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                      title="Reject & Cancel Order"
                                    >
                                      ✕ Reject
                                    </button>
                                  )}
                                </>
                              )}

                              {isKitchen && (() => {
                                const isHeldIntervalOrder = isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1 && Number(order.sent_to_kds) !== 1;
                                const showSyncedKdsReadyBtn = !isHeldIntervalOrder && !isKitchenPrepDone && !isCounterOrderSpace(order) && (
                                  order.status === 'kitchen' ||
                                  order.status === 'preparing' ||
                                  (order.status === 'accepted' && Number(order.sent_to_kds) === 1)
                                );
                                return (
                                  <>
                                    {isHeldIntervalOrder ? (
                                      <span
                                        style={{
                                          padding: '6px 11px',
                                          borderRadius: '8px',
                                          background: '#FEF3C7',
                                          color: '#92400E',
                                          border: '1px solid #FDE68A',
                                          fontSize: '0.73rem',
                                          fontWeight: 800,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px'
                                        }}
                                        title="Order held until Interval Batch is fired in Runner Dispatch"
                                      >
                                        ⏸️ Held for Interval
                                      </span>
                                    ) : showSyncedKdsReadyBtn ? (
                                      <button
                                        onClick={() => {
                                          if (!onUpdateStatus) return null;
                                          const readyStatus = ['accepted', 'preparing', 'kitchen'].includes(order.status) ? order.status : 'kitchen';
                                          return onUpdateStatus(order.id, readyStatus, { kitchen_prepared: 1 });
                                        }}
                                        style={{
                                          padding: '6px 11px',
                                          borderRadius: '8px',
                                          background: '#10B981',
                                          color: '#FFFFFF',
                                          border: 'none',
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          cursor: 'pointer'
                                        }}
                                        title="Mark food ready in kitchen (syncs live with KDS)"
                                      >
                                        🍳 Ready
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); if (onUpdateStatus) onUpdateStatus(order.id, 'served'); }}
                                        style={{
                                          padding: '6px 12px',
                                          borderRadius: '8px',
                                          background: isKitchenPrepDone ? '#0D9488' : '#0284C7',
                                          color: '#FFFFFF',
                                          border: 'none',
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          cursor: 'pointer'
                                        }}
                                        title={isCinema ? 'Deliver snacks to guest seat' : isHotel ? 'Deliver food to guest room' : isKitchenPrepDone ? 'Kitchen marked food ready — mark delivered to table' : 'Mark served to table'}
                                      >
                                        {getKitchenAdvanceLabel(order, { compact: true })}
                                      </button>
                                    )}
                                    {isOrderSettledFlag(order) ? (
                                      <span
                                        style={{
                                          padding: '5px 9px',
                                          borderRadius: '8px',
                                          background: '#F0FDF4',
                                          color: '#15803D',
                                          border: '1px solid #BBF7D0',
                                          fontSize: '0.70rem',
                                          fontWeight: 800,
                                          whiteSpace: 'nowrap'
                                        }}
                                        title="Prepaid / Settled order cannot be cancelled"
                                      >
                                        🔒 Paid
                                      </span>
                                    ) : (
                                      <button
                                        onClick={() => handleRejectOrder(order)}
                                        style={{
                                          padding: '6px 10px',
                                          borderRadius: '8px',
                                          background: '#FEE2E2',
                                          color: '#DC2626',
                                          border: '1px solid #FCA5A5',
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          cursor: 'pointer'
                                        }}
                                        title="Cancel order in kitchen (dish unavailable or guest cancelled)"
                                      >
                                        ✕ Cancel
                                      </button>
                                    )}
                                  </>
                                );
                              })()}

                              {isServedStage && (
                                <>
                                  {order.is_settled ? (
                                    <button
                                      onClick={() => handleCompleteSettledOrder(order)}
                                      style={{
                                        padding: '6px 14px',
                                        borderRadius: '8px',
                                        background: '#16A34A',
                                        color: '#FFFFFF',
                                        border: 'none',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                      title={isCinema ? 'Complete prepaid seat delivery' : 'Customer picked up the order - mark complete'}
                                    >
                                      ✓ Handover
                                    </button>
                                  ) : isCinema ? (
                                    <button
                                      onClick={() => handleTriggerBillAction(order)} disabled={!onOpenBillModal}
                                      style={{
                                        padding: '6px 12px',
                                        borderRadius: '8px',
                                        background: '#16A34A',
                                        color: '#FFFFFF',
                                        border: 'none',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                      title="Complete Seat Delivery"
                                    >
                                      ✓ Done
                                    </button>
                                  ) : (
                                    <>
                                      {/* Quick Table Check Slip Print (Guest bill review before payment) */}
                                      <button
                                        onClick={() => onPrintBill ? onPrintBill(order, 'CHECK_SLIP') : null}
                                        style={{
                                          padding: '6px 9px',
                                          borderRadius: '8px',
                                          border: '1px solid #DDD6FE',
                                          background: '#F5F3FF',
                                          color: '#7E22CE',
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          cursor: 'pointer',
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '4px'
                                        }}
                                        title={isHotel ? 'Print Room Check Slip (Guest bill review before settlement)' : isCinema ? 'Print Order Check Slip' : 'Print Table Check Slip (Guest bill review before settlement)'}
                                      >
                                        <Receipt size={13} /> Slip
                                      </button>

                                      {/* Settle Bill Button */}
                                      <button
                                        onClick={() => handleTriggerBillAction(order)}
                                        disabled={!onOpenBillModal}
                                        title={!onOpenBillModal ? 'Billing modal unavailable' : isMultiRoundSession ? `Combined Bill for all ${sessionInfo.totalRoundsCount} rounds of this session (${currencySymbol}${Math.round(sessionInfo.grandTotal)})` : 'Open Bill & Settle Payment'}
                                        style={{
                                          padding: '6px 12px',
                                          borderRadius: '8px',
                                          background: onOpenBillModal ? '#7E22CE' : '#9CA3AF',
                                          color: '#FFFFFF',
                                          border: 'none',
                                          fontSize: '0.74rem',
                                          fontWeight: 800,
                                          cursor: onOpenBillModal ? 'pointer' : 'not-allowed',
                                          opacity: onOpenBillModal ? 1 : 0.6
                                        }}
                                      >
                                        {isMultiRoundSession ? `💳 Settle (${sessionInfo.totalRoundsCount} Rds)` : '💳 Settle'}
                                      </button>
                                    </>
                                  )}
                                </>
                              )}

                              {/* Print KOT: ONLY during kitchen stage after acceptance (pending already has 1-tap +KOT) */}
                              {isKitchen && (
                                <button
                                  onClick={() => onDirectPrint ? onDirectPrint(order, 'kot') : null}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    border: '1px solid #E2E8F0',
                                    background: '#FFFFFF',
                                    color: '#334155',
                                    cursor: 'pointer'
                                  }}
                                  title="Print KOT to Kitchen"
                                >
                                  <Printer size={14} />
                                </button>
                              )}

                              {/* Print Bill Receipt (for completed/settled orders) */}
                              {(order.status === 'completed' || isOrderSettledFlag(order)) && (
                                <button
                                  onClick={() => onPrintBill ? onPrintBill(order, order.payment_method || 'CASH') : null}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    border: '1px solid #E2E8F0',
                                    background: '#FFFFFF',
                                    color: '#7E22CE',
                                    cursor: 'pointer'
                                  }}
                                  title="Print / Re-print Bill Receipt"
                                >
                                  <Receipt size={14} />
                                </button>
                              )}

                              {/* Open Details */}
                              <button
                                onClick={() => setSelectedOrder(order)}
                                style={{
                                  padding: '6px 10px',
                                  borderRadius: '8px',
                                  border: '1px solid #E2E8F0',
                                  background: '#F8FAFC',
                                  color: '#0F172A',
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE ORDER CARDS VIEW */}
              <div className="orders-mobile-cards">
                {filteredOrders.map(order => {
                  const items = safeParseItems(order.items);
                  const spaceInfo = parseOrderSpaceLocation(order);
                  const cleanLoc = formatCleanTableLabel(order.table_number, spaceInfo.space_type, order.token_display, order);
                  const isDone = isOrderCompleted(order);
                  const statusInfo = getStatusBadge(order);
                  const isPending = !isDone && (order.status === 'pending' || order.status === 'ordered');
                  const isServedStage = !isDone && isServedStageOrder(order);
                  const isKitchenPrepDone = isKitchenPreparedFlag(order);
                  const isKitchen = !isDone && !isServedStage && (order.status === 'kitchen' || order.status === 'accepted' || order.status === 'preparing' || order.status === 'ready');
                  const sessionInfo = sessionDetailsMap.get(order.id) || {
                    sessionOrders: [order],
                    totalRoundsCount: 1,
                    isMultiRound: Boolean(Number(order.round_number) > 1),
                    grandTotal: Number(order.total_amount || 0)
                  };
                  const roundNum = Number(order.round_number) || (sessionInfo.isMultiRound ? 1 : 1);
                  const isAddonRound = roundNum > 1;
                  const isMultiRoundSession = sessionInfo.isMultiRound;

                  return (
                    <div
                      className="orders-mobile-card"
                      key={order.id}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '16px',
                        border: '1px solid #E2E8F0',
                        padding: '16px',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      {/* Top Bar: Order ID + Round Badge + Status Badge */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 }}>
                          {(order.token_display || order.token_number) && (
                            <span style={{
                              padding: '2px 7px',
                              borderRadius: '6px',
                              background: '#FEF3C7',
                              color: '#92400E',
                              border: '1px solid #F59E0B',
                              fontSize: '0.76rem',
                              fontWeight: 900
                            }}>
                              {resolveTakeawayToken(order)}
                            </span>
                          )}
                          <strong style={{ fontSize: '0.92rem', color: '#0F172A' }}>{formatOrderLabel(order)}</strong>
                          {isAddonRound ? (
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '6px',
                              background: '#FEF3C7',
                              color: '#B45309',
                              border: '1px solid #FDE68A',
                              fontSize: '0.64rem',
                              fontWeight: 800
                            }}>
                              🔄 Round {roundNum} (Add-on)
                            </span>
                          ) : isMultiRoundSession ? (
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '6px',
                              background: '#E0F2FE',
                              color: '#0369A1',
                              border: '1px solid #BAE6FD',
                              fontSize: '0.64rem',
                              fontWeight: 800
                            }}>
                              Round 1
                            </span>
                          ) : null}
                          {isIntervalOrder(order) && (
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '6px',
                              background: Number(order.interval_batch_fired) === 1 ? '#FEE2E2' : '#FEF3C7',
                              color: Number(order.interval_batch_fired) === 1 ? '#B91C1C' : '#B45309',
                              border: '1px solid #FDE68A',
                              fontSize: '0.64rem',
                              fontWeight: 800
                            }}>
                              {Number(order.interval_batch_fired) === 1 ? '🔥 Interval Fired' : '⏸️ Interval'}
                            </span>
                          )}
                          {order.delivery_code && (
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '6px',
                              background: '#0F172A',
                              color: '#FBBF24',
                              fontSize: '0.64rem',
                              fontWeight: 800
                            }}>
                              🔑 {order.delivery_code}
                            </span>
                          )}
                          <span style={{ fontSize: '0.70rem', color: '#64748B', marginLeft: '4px' }}>
                            <OrderTimeAgo timestamp={order.created_at} />
                          </span>
                        </div>
                        <span style={{
                          padding: '3px 8px',
                          borderRadius: '8px',
                          background: statusInfo.bg,
                          color: statusInfo.color,
                          border: `1px solid ${statusInfo.border}`,
                          fontSize: '0.66rem',
                          fontWeight: 800
                        }}>
                          {statusInfo.label}
                        </span>
                      </div>

                      {/* Location & Source */}
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', minWidth: 0, fontSize: '0.78rem' }}>
                        <div style={{ minWidth: 0, flex: '1 1 160px', overflowWrap: 'anywhere' }}>
                          <span style={{ fontWeight: 700, color: '#0F172A' }}>{cleanLoc}</span>
                          {isMultiRoundSession && (
                            <div style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              marginTop: '3px',
                              fontSize: '0.66rem',
                              color: '#0369A1',
                              background: '#F0F9FF',
                              border: '1px solid #BAE6FD',
                              padding: '1px 6px',
                              borderRadius: '5px',
                              fontWeight: 700
                            }}>
                              <span>🔗 Session ({sessionInfo.totalRoundsCount} Rds • {currencySymbol}{Math.round(sessionInfo.grandTotal).toLocaleString('en-IN')})</span>
                            </div>
                          )}
                        </div>
                        <span style={{ color: '#64748B', fontSize: '0.72rem' }}>
                          {getOrderSourceDisplay(order)}
                        </span>
                      </div>

                      {/* Items List */}
                      <div style={{
                        background: '#F8FAFC',
                        borderRadius: '10px',
                        padding: '10px 12px',
                        fontSize: '0.76rem',
                        color: '#334155',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px'
                      }}>
                        {items.map((it, idx) => {
                          const mods = safeParseModifiers(it.modifiers);
                          return (
                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span style={{ overflowWrap: 'anywhere' }}>{it.qty ?? it.quantity ?? 1}x {it.name}</span>
                                  {it.portion && (
                                    <span style={{ fontSize: '0.66rem', color: '#0F766E', background: '#CCFBF1', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                                      {it.portion}
                                    </span>
                                  )}
                                </div>
                                {(it.includes || it.comboIncludes) && (
                                  <div style={{ fontSize: '0.68rem', color: '#047857', marginTop: '2px', lineHeight: 1.3, overflowWrap: 'anywhere', fontStyle: 'italic' }}>
                                    📦 {it.includes || it.comboIncludes}
                                  </div>
                                )}
                                {mods.length > 0 && (
                                  <div style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '2px', lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                                    + {mods.map(m => `${m.name || m}${Number(m.price) > 0 ? ` (+${currencySymbol}${m.price})` : ''}`).join(', ')}
                                  </div>
                                )}
                              </div>
                              <strong style={{ color: '#0F172A', flexShrink: 0 }}>{currencySymbol}{Math.round((it.price || 0) * (it.qty ?? it.quantity ?? 1))}</strong>
                            </div>
                          );
                        })}
                        {getOrderNotes(order) && (
                          <div style={{
                            marginTop: '6px',
                            padding: '6px 8px',
                            borderRadius: '8px',
                            background: '#FEF3C7',
                            border: '1px solid #FDE68A',
                            color: '#92400E',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            overflowWrap: 'anywhere'
                          }}>
                            📝 Kitchen Note: {getOrderNotes(order)}
                          </div>
                        )}
                      </div>

                      {/* Total & Action Buttons */}
                      <div className="orders-card-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' }}>
                        <div className="orders-card-total">
                          <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block' }}>
                            {isMultiRoundSession ? `Round ${roundNum} • Session Total ${currencySymbol}${formatPriceNumber(sessionInfo.grandTotal)}` : 'Total Amount'}
                          </span>
                          <strong style={{ fontSize: '1.1rem', color: '#0F172A' }}>
                            {currencySymbol}{formatPriceNumber(order.total_amount || order.total || 0)}
                          </strong>
                          {(() => {
                            const pBadge = getOrderPaymentBadge(order);
                            if (!pBadge) return null;
                            return (
                              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                                <span style={{
                                  display: 'inline-block',
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: pBadge.bg,
                                  color: pBadge.color,
                                  border: `1px solid ${pBadge.border}`,
                                  fontSize: '0.62rem',
                                  fontWeight: 800
                                }}>
                                  {pBadge.label}
                                </span>
                                {pBadge.code === 'awaiting_upi' && token && (
                                  <button
                                    type="button"
                                    disabled={verifyingPayId === order.id}
                                    onClick={(e) => { e.stopPropagation(); handleVerifyOrderUpi(order, 'verify_upi'); }}
                                    style={{
                                      padding: '2px 7px',
                                      borderRadius: '6px',
                                      border: '1px solid #EA580C',
                                      background: '#FFF7ED',
                                      color: '#C2410C',
                                      fontSize: '0.64rem',
                                      fontWeight: 800,
                                      cursor: verifyingPayId === order.id ? 'wait' : 'pointer'
                                    }}
                                  >
                                    {verifyingPayId === order.id ? '...' : '✓ Verify UPI Paid'}
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        <div className="orders-card-actions" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {isPending && (
                            <>
                              <button
                                onClick={() => acceptOrderSmart(order)}
                                style={{
                                  padding: '8px 14px',
                                  borderRadius: '10px',
                                  background: '#16A34A',
                                  color: '#FFFFFF',
                                  border: 'none',
                                  fontSize: '0.78rem',
                                  fontWeight: 800,
                                  cursor: 'pointer'
                                }}
                              >
                                {isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1
                                  ? '⏸️ Accept (Interval)'
                                  : (isAutoPrintKotEnabled && !isCounterOrderSpace(order) ? '⚡ Accept + KOT' : '⚡ Accept')}
                              </button>
                              {onDirectPrint && !isAutoPrintKotEnabled && !isCounterOrderSpace(order) && !(isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1) && (
                                <button
                                  onClick={() => handleAcceptAndPrintKot(order)}
                                  style={{
                                    padding: '8px 11px',
                                    borderRadius: '10px',
                                    background: '#0F172A',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}
                                  title="Accept Order & Print KOT"
                                >
                                  <Printer size={13} /> +KOT
                                </button>
                              )}
                              {isOrderSettledFlag(order) ? (
                                <span
                                  style={{
                                    padding: '7px 10px',
                                    borderRadius: '10px',
                                    background: '#F0FDF4',
                                    color: '#15803D',
                                    border: '1px solid #BBF7D0',
                                    fontSize: '0.74rem',
                                    fontWeight: 800
                                  }}
                                  title="Prepaid / Settled order cannot be cancelled"
                                >
                                  🔒 Paid
                                </span>
                              ) : (
                                <button
                                  onClick={() => handleRejectOrder(order)}
                                  style={{
                                    padding: '8px 12px',
                                    borderRadius: '10px',
                                    background: '#FEE2E2',
                                    color: '#DC2626',
                                    border: '1px solid #FCA5A5',
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title="Reject Order"
                                >
                                  ✕ Reject
                                </button>
                              )}
                            </>
                          )}

                          {isKitchen && (() => {
                            const isHeldIntervalOrder = isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1 && Number(order.sent_to_kds) !== 1;
                            const showSyncedKdsReadyBtn = !isHeldIntervalOrder && !isKitchenPrepDone && !isCounterOrderSpace(order) && (
                              order.status === 'kitchen' ||
                              order.status === 'preparing' ||
                              (order.status === 'accepted' && Number(order.sent_to_kds) === 1)
                            );
                            return (
                              <>
                                {isHeldIntervalOrder ? (
                                  <span
                                    style={{
                                      padding: '8px 12px',
                                      borderRadius: '10px',
                                      background: '#FEF3C7',
                                      color: '#92400E',
                                      border: '1px solid #FDE68A',
                                      fontSize: '0.76rem',
                                      fontWeight: 800,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px'
                                    }}
                                    title="Order held until Interval Batch is fired in Runner Dispatch"
                                  >
                                    ⏸️ Held for Interval
                                  </span>
                                ) : showSyncedKdsReadyBtn ? (
                                  <button
                                    onClick={() => {
                                      if (!onUpdateStatus) return null;
                                      const readyStatus = ['accepted', 'preparing', 'kitchen'].includes(order.status) ? order.status : 'kitchen';
                                      return onUpdateStatus(order.id, readyStatus, { kitchen_prepared: 1 });
                                    }}
                                    style={{
                                      padding: '8px 13px',
                                      borderRadius: '10px',
                                      background: '#10B981',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      fontSize: '0.78rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title="Mark food ready in kitchen (syncs live with KDS)"
                                  >
                                    🍳 Ready
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); if (onUpdateStatus) onUpdateStatus(order.id, 'served'); }}
                                    style={{
                                      padding: '8px 14px',
                                      borderRadius: '10px',
                                      background: isKitchenPrepDone ? '#0D9488' : '#0284C7',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      fontSize: '0.78rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title={isCinema ? 'Deliver snacks to guest seat' : isHotel ? 'Deliver food to guest room' : isKitchenPrepDone ? 'Kitchen marked food ready — mark delivered to table' : 'Mark served to table'}
                                  >
                                    {getKitchenAdvanceLabel(order, { compact: true })}
                                  </button>
                                )}
                                {isOrderSettledFlag(order) ? (
                                  <span
                                    style={{
                                      padding: '7px 10px',
                                      borderRadius: '10px',
                                      background: '#F0FDF4',
                                      color: '#15803D',
                                      border: '1px solid #BBF7D0',
                                      fontSize: '0.74rem',
                                      fontWeight: 800
                                    }}
                                    title="Prepaid / Settled order cannot be cancelled"
                                  >
                                    🔒 Paid
                                  </span>
                                ) : (
                                  <button
                                    onClick={() => handleRejectOrder(order)}
                                    style={{
                                      padding: '8px 12px',
                                      borderRadius: '10px',
                                      background: '#FEE2E2',
                                      color: '#DC2626',
                                      border: '1px solid #FCA5A5',
                                      fontSize: '0.78rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title="Cancel order in kitchen (dish unavailable or guest cancelled)"
                                  >
                                    ✕ Cancel
                                  </button>
                                )}
                              </>
                            );
                          })()}

                          {isServedStage && (
                            <>
                              {order.is_settled ? (
                                <button
                                  onClick={() => handleCompleteSettledOrder(order)}
                                  style={{
                                    padding: '8px 14px',
                                    borderRadius: '10px',
                                    background: '#16A34A',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title={isCinema ? 'Complete prepaid seat delivery' : 'Customer picked up the order - mark complete'}
                                >
                                  ✓ Handover
                                </button>
                              ) : isCinema ? (
                                <button
                                  onClick={() => handleTriggerBillAction(order)} disabled={!onOpenBillModal}
                                  style={{
                                    padding: '8px 14px',
                                    borderRadius: '10px',
                                    background: '#16A34A',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title="Complete Seat Delivery"
                                >
                                  ✓ Done
                                </button>
                              ) : (
                                <>
                                  <button
                                    onClick={() => onPrintBill ? onPrintBill(order, 'CHECK_SLIP') : null}
                                    style={{
                                      padding: '8px 12px',
                                      borderRadius: '10px',
                                      border: '1px solid #DDD6FE',
                                      background: '#F5F3FF',
                                      color: '#7E22CE',
                                      fontSize: '0.78rem',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '4px'
                                    }}
                                    title={isHotel ? 'Print Room Check Slip' : isCinema ? 'Print Order Check Slip' : 'Print Table Check Slip'}
                                  >
                                    <Receipt size={14} /> Slip
                                  </button>
                                  <button
                                    onClick={() => handleTriggerBillAction(order)}
                                    disabled={!onOpenBillModal}
                                    title={!onOpenBillModal ? 'Billing modal unavailable' : isMultiRoundSession ? `Combined Bill for all ${sessionInfo.totalRoundsCount} rounds (${currencySymbol}${Math.round(sessionInfo.grandTotal)})` : 'Open Bill & Settle Payment'}
                                    style={{
                                      padding: '8px 14px',
                                      borderRadius: '10px',
                                      background: onOpenBillModal ? '#7E22CE' : '#9CA3AF',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      fontSize: '0.78rem',
                                      fontWeight: 800,
                                      cursor: onOpenBillModal ? 'pointer' : 'not-allowed',
                                      opacity: onOpenBillModal ? 1 : 0.6
                                    }}
                                  >
                                    {isMultiRoundSession ? `💳 Settle (${sessionInfo.totalRoundsCount} Rds)` : '💳 Settle'}
                                  </button>
                                </>
                              )}
                            </>
                          )}

                          {/* Print KOT on mobile ONLY during kitchen stage after acceptance */}
                          {isKitchen && (
                            <button
                              onClick={() => onDirectPrint ? onDirectPrint(order, 'kot') : null}
                              style={{
                                padding: '8px 12px',
                                borderRadius: '10px',
                                border: '1px solid #E2E8F0',
                                background: '#FFFFFF',
                                color: '#334155',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.78rem',
                                fontWeight: 700
                              }}
                              title="Print KOT"
                            >
                              <Printer size={14} /> KOT
                            </button>
                          )}

                          {(order.status === 'completed' || isOrderSettledFlag(order)) && (
                            <button
                              onClick={() => onPrintBill ? onPrintBill(order, order.payment_method || 'CASH') : null}
                              style={{
                                padding: '8px 12px',
                                borderRadius: '10px',
                                border: '1px solid #E2E8F0',
                                background: '#FFFFFF',
                                color: '#7E22CE',
                                fontSize: '0.78rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title="Print / Re-print Bill Receipt"
                            >
                              <Receipt size={14} /> Receipt
                            </button>
                          )}

                          <button
                            onClick={() => setSelectedOrder(order)}
                            style={{
                              padding: '8px 12px',
                              borderRadius: '10px',
                              border: '1px solid #E2E8F0',
                              background: '#F8FAFC',
                              color: '#0F172A',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Details
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ========================================================
          3. FLOOR / FLEET SPACE MAP (TABLES, CABINS, VIP, ROOMS)
         ======================================================== */}
      {activeSubTab === 'floor-map' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Summary Operational Counters */}
          <div className="orders-floor-counters" style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: '10px'
          }}>
            <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.2rem' }}>🟢</span>
              <div>
                <strong style={{ fontSize: '1.1rem', color: '#0F172A', display: 'block', lineHeight: 1 }}>{summaryCounters.free}</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Available / Free</span>
              </div>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.2rem' }}>🔴</span>
              <div>
                <strong style={{ fontSize: '1.1rem', color: '#DC2626', display: 'block', lineHeight: 1 }}>{summaryCounters.activeOrders}</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Active Orders</span>
              </div>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.2rem' }}>🛎️</span>
              <div>
                <strong style={{ fontSize: '1.1rem', color: '#D97706', display: 'block', lineHeight: 1 }}>{summaryCounters.calls}</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Service Calls</span>
              </div>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '1.2rem' }}>🍽️</span>
              <div>
                <strong style={{ fontSize: '1.1rem', color: '#16A34A', display: 'block', lineHeight: 1 }}>{summaryCounters.served}</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>{isHotel ? 'Served / In-Room' : isCinema ? 'Delivered to Seat' : ['bakery_confectionery', 'sweet_shop', 'fast_food_qsr', 'cloud_kitchen'].includes(effectiveBiz) ? 'Served / Dispatched' : 'Served / Dining'}</span>
              </div>
            </div>
          </div>

          {/* Category Filter Pills (Tables, Cabins, VIP, Rooms, Counter) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', paddingBottom: '2px' }}>
            {[
              { id: 'all', label: `All Spaces (${spaceGrid.length})` },
              { id: 'cinema_seat', label: `🎬 Seats (${spaceGrid.filter(s => s.category === 'cinema_seat').length})` },
              { id: 'room', label: `🏨 Rooms (${spaceGrid.filter(s => s.category === 'room').length})` },
              { id: 'table', label: `🍽️ Tables (${spaceGrid.filter(s => s.category === 'table').length})` },
              { id: 'cabin', label: `🛋️ Cabins (${spaceGrid.filter(s => s.category === 'cabin').length})` },
              { id: 'vip', label: `👑 VIP (${spaceGrid.filter(s => s.category === 'vip').length})` },
              { id: 'counter', label: `⚡ Takeaway (${spaceGrid.filter(s => s.category === 'counter').length})` }
            ].filter(f => f.id === 'all' || spaceGrid.filter(s => s.category === f.id).length > 0).map(tab => (
              <button
                key={tab.id}
                onClick={() => setSpaceCategoryFilter(tab.id)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '20px',
                  border: spaceCategoryFilter === tab.id ? '1px solid #261B14' : '1px solid #E2E8F0',
                  background: spaceCategoryFilter === tab.id ? '#261B14' : '#FFFFFF',
                  color: spaceCategoryFilter === tab.id ? '#FFFFFF' : '#475569',
                  minHeight: '36px',
                  flexShrink: 0,
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {isCinema && floorScreenOptions.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => { setFloorScreenFilter('all'); setFloorRowFilter('all'); }}
                style={{
                  padding: '5px 12px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                  border: floorScreenFilter === 'all' ? '1px solid #B45309' : '1px solid #E2E8F0',
                  background: floorScreenFilter === 'all' ? '#FEF3C7' : '#FFFFFF',
                  color: floorScreenFilter === 'all' ? '#92400E' : '#475569'
                }}
              >
                All Screens
              </button>
              {floorScreenOptions.map((scr) => (
                <button
                  key={scr}
                  type="button"
                  onClick={() => { setFloorScreenFilter(String(scr)); setFloorRowFilter('all'); }}
                  style={{
                    padding: '5px 12px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer',
                    border: floorScreenFilter === String(scr) ? '1px solid #B45309' : '1px solid #E2E8F0',
                    background: floorScreenFilter === String(scr) ? '#FEF3C7' : '#FFFFFF',
                    color: floorScreenFilter === String(scr) ? '#92400E' : '#475569'
                  }}
                >
                  🎬 Screen {scr}
                </button>
              ))}
              {floorRowOptions.length > 1 && (
                <select
                  value={floorRowFilter}
                  onChange={(e) => setFloorRowFilter(e.target.value)}
                  style={{ padding: '5px 10px', borderRadius: '999px', border: '1px solid #CBD5E1', fontSize: '0.72rem', fontWeight: 700, background: '#FFFFFF', color: '#0F172A' }}
                >
                  <option value="all">All Rows</option>
                  {floorRowOptions.map((r) => (
                    <option key={r} value={r}>Row {r}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Physical Spaces Grid */}
          {filteredSpaceGrid.length === 0 ? (
            <div style={{
              padding: '48px 24px',
              textAlign: 'center',
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E2E8F0',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px'
            }}>
              <span style={{ fontSize: '2.5rem' }}>{isHotel ? '🏨' : isCinema ? '🎬' : '🍽️'}</span>
              <h4 style={{ fontSize: '1rem', fontWeight: 800, color: '#0F172A', margin: 0 }}>
                {isHotel ? 'No Guest Rooms Configured' : isCinema ? 'No Cinema Screens Configured' : 'No Physical Spaces Configured'}
              </h4>
              <p style={{ fontSize: '0.8rem', color: '#64748B', margin: 0, maxWidth: '420px', lineHeight: 1.5 }}>
                {isHotel
                  ? 'Set your Total Guest Rooms in Business Profile or Physical Space settings to start tracking room service and live occupancy.'
                  : isCinema
                    ? 'Configure cinema screens and seats in Settings to track live in-seat ordering occupancy.'
                    : 'Configure dining tables, cabins, or service spaces in Settings to view live floor occupancy.'}
              </p>
              {onNavigateToSetup && (
                <button
                  onClick={() => onNavigateToSetup(isHotel ? 'profile' : isCinema ? 'cinema' : 'general')}
                  style={{
                    marginTop: '8px',
                    padding: '8px 18px',
                    borderRadius: '10px',
                    background: '#261B14',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{isHotel ? 'Configure Hotel Rooms' : isCinema ? 'Configure Cinema Screens' : 'Go to Setup'}</span>
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
          ) : (
            <div className="orders-space-grid" style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))',
              gap: '14px'
            }}>
              {filteredSpaceGrid.map(space => {
                const isFree = space.status === 'free';
                const isOrder = Boolean(space.activeOrder);
                const isCall = Boolean(space.serviceRequest);
                const isServed = space.status === 'served';
                const isReady = space.status === 'ready';

                let cardBg = '#FFFFFF';
                let borderColor = '#E2E8F0';
                let badgeText = '🟢 FREE';
                let badgeBg = '#DCFCE7';
                let badgeColor = '#15803D';

                if (isCall) {
                  cardBg = '#FFFDF5';
                  borderColor = '#FCD34D';
                  badgeText = '🛎️ CALL';
                  badgeBg = '#FEF3C7';
                  badgeColor = '#B45309';
                } else if (isServed) {
                  cardBg = '#F0FDF4';
                  borderColor = '#BBF7D0';
                  badgeText = '🍽️ SERVED';
                  badgeBg = '#DCFCE7';
                  badgeColor = '#15803D';
                } else if (isReady) {
                  cardBg = '#EAF4EE';
                  borderColor = '#6EE7B7';
                  badgeText = '🍳 READY';
                  badgeBg = '#D1FAE5';
                  badgeColor = '#047857';
                } else if (isOrder) {
                  cardBg = '#FEF2F2';
                  borderColor = '#FECACA';
                  badgeText = '🔴 ACTIVE';
                  badgeBg = '#FEE2E2';
                  badgeColor = '#DC2626';
                } else if (space.isPaused) {
                  cardBg = '#FFFBEB';
                  borderColor = '#FDE68A';
                  badgeText = '⏸️ PAUSED';
                  badgeBg = '#FEF3C7';
                  badgeColor = '#B45309';
                }

                return (
                  <div
                    className="orders-space-card"
                    key={space.id}
                    style={{
                      background: cardBg,
                      border: `1px solid ${borderColor}`,
                      borderRadius: '16px',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '10px',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
                      minHeight: '140px'
                    }}
                  >
                    {/* Space Header */}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
                        <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 900 }}>
                          {space.displayLabel}
                        </strong>
                        <span style={{
                          padding: '2px 7px',
                          borderRadius: '6px',
                          background: badgeBg,
                          color: badgeColor,
                          fontSize: '0.64rem',
                          fontWeight: 800
                        }}>
                          {badgeText}
                        </span>
                      </div>

                      {/* Active Order Details */}
                      {isOrder && space.activeOrder && (
                        <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '10px', border: '1px solid #E2E8F0', marginTop: '6px', minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px', fontSize: '0.74rem', fontWeight: 800 }}>
                            <span>
                              {space.activeOrders && space.activeOrders.length > 1
                                ? `Session (${space.activeOrders.length} Rounds)`
                                : (space.activeOrder.token_display ? `Token ${space.activeOrder.token_display}` : `Active Order`)}
                              {space.queuedOrdersCount > 0 ? ` • +${space.queuedOrdersCount} queued` : ''}
                            </span>
                            <span style={{ color: '#DC2626' }}>
                              {currencySymbol}{formatPriceNumber(space.spaceSessionTotal || space.activeOrder.total_amount || 0)}
                            </span>
                          </div>
                          {space.activeOrders && space.activeOrders.length > 1 && (
                            <div style={{ fontSize: '0.64rem', color: '#0369A1', marginTop: '2px', fontWeight: 700 }}>
                              {space.activeOrders.map((o, idx) => `Round ${o.round_number || (idx + 1)}`).join(' + ')}
                            </div>
                          )}
                          {Array.isArray(space.allSpaceOrders) && space.allSpaceOrders.length > 1 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>
                              {space.allSpaceOrders.map((queuedOrd) => (
                                <button
                                  key={queuedOrd.id}
                                  type="button"
                                  onClick={() => setSelectedOrder(queuedOrd)}
                                  style={{
                                    padding: '2px 6px',
                                    borderRadius: '6px',
                                    border: '1px solid #CBD5E1',
                                    background: '#F8FAFC',
                                    color: '#0F172A',
                                    fontSize: '0.62rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                >
                                  #{queuedOrd.order_number || queuedOrd.id}
                                </button>
                              ))}
                            </div>
                          )}
                          <span style={{ fontSize: '0.66rem', color: '#64748B', display: 'block', marginTop: '2px', overflowWrap: 'anywhere' }}>
                            ⏱️ <OrderTimeAgo timestamp={space.activeOrder.created_at} /> • {space.activeOrder.customer_name || 'Guest'}
                          </span>
                        </div>
                      )}

                      {/* Service Call Details */}
                      {isCall && space.serviceRequest && (
                        <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '10px', border: '1px solid #FCD34D', marginTop: '6px' }}>
                          <strong style={{ fontSize: '0.74rem', color: '#B45309', display: 'block', overflowWrap: 'anywhere' }}>
                            {formatServiceRequestLabel(space.serviceRequest.request_type)}
                          </strong>
                          {space.serviceRequest.note && (
                            <span style={{ fontSize: '0.66rem', color: '#64748B', fontStyle: 'italic', display: 'block', marginTop: '2px', overflowWrap: 'anywhere' }}>
                              "{space.serviceRequest.note}"
                            </span>
                          )}
                        </div>
                      )}

                      {isFree && !space.isPaused && (
                        <span style={{ fontSize: '0.74rem', color: '#16A34A', fontWeight: 600, display: 'block', marginTop: '6px' }}>
                          Ready for guests ✨
                        </span>
                      )}
                      {isFree && space.isPaused && (
                        <span style={{ fontSize: '0.74rem', color: '#B45309', fontWeight: 700, display: 'block', marginTop: '6px' }}>
                          Temporarily paused (QR offline)
                        </span>
                      )}
                    </div>

                    {/* Actions Row */}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', borderTop: '1px solid rgba(0,0,0,0.05)', paddingTop: '8px' }}>
                      {isFree && onToggleSpaceActive && space.spaceKey && (
                        <button
                          type="button"
                          onClick={() => onToggleSpaceActive(space.spaceKey)}
                          style={{
                            width: '100%',
                            padding: '6px 10px',
                            minHeight: '34px',
                            borderRadius: '8px',
                            border: space.isPaused ? '1px solid #86EFAC' : '1px solid #FCD34D',
                            background: space.isPaused ? '#DCFCE7' : '#FFFBEB',
                            color: space.isPaused ? '#166534' : '#B45309',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                          title={space.isPaused ? 'Resume ordering for this space' : 'Pause ordering for this space'}
                        >
                          {space.isPaused ? '🟢 Resume Space' : '⏸️ Pause Space'}
                        </button>
                      )}
                      {isOrder && space.activeOrder && (
                        <>
                          <button
                            onClick={() => setSelectedOrder(space.activeOrder)}
                            style={{
                              flex: 1,
                              padding: '6px 8px',
                              borderRadius: '8px',
                              background: '#FFFFFF',
                              border: '1px solid #E2E8F0',
                              color: '#0F172A',
                              minHeight: '36px',
                              fontSize: '0.70rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Details
                          </button>
                          {!isOrderSettledFlag(space.activeOrder) && space.activeOrder?.status !== 'completed' && !isCinema && (isServedStageOrder(space.activeOrder) || isCounterOrderSpace(space.activeOrder)) && (
                            <button
                              onClick={() => onPrintBill ? onPrintBill(space.activeOrder, 'CHECK_SLIP') : null}
                              style={{
                                padding: '6px 8px',
                                minHeight: '36px',
                                borderRadius: '8px',
                                background: '#F5F3FF',
                                border: '1px solid #DDD6FE',
                                color: '#7E22CE',
                                fontSize: '0.70rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '2px'
                              }}
                              title={isHotel ? 'Print Room Check Slip (Guest bill review before settlement)' : isCinema ? 'Print Order Check Slip' : 'Print Table Check Slip (Guest bill review before settlement)'}
                            >
                              <Receipt size={12} /> Slip
                            </button>
                          )}
                          {isOrderSettledFlag(space.activeOrder) ? (() => {
                            const settledOrd = space.activeOrder;
                            const settledStatus = String(settledOrd?.status || '').toLowerCase();
                            const isHeldIntervalMapOrder = isIntervalOrder(settledOrd) && Number(settledOrd?.interval_batch_fired) !== 1 && Number(settledOrd?.sent_to_kds) !== 1;
                            const isReadyForHandover = !isHeldIntervalMapOrder && (isServedStageOrder(settledOrd) || isKitchenPreparedFlag(settledOrd) || settledStatus === 'ready');
                            return (
                              <>
                                {settledStatus === 'pending' || settledStatus === 'ordered' ? (
                                  <button
                                    type="button"
                                    onClick={() => acceptOrderSmart(settledOrd)}
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      borderRadius: '8px',
                                      background: '#16A34A',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      minHeight: '36px',
                                      fontSize: '0.70rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title="Accept prepaid order"
                                  >
                                    ⚡ Accept
                                  </button>
                                ) : isHeldIntervalMapOrder ? (
                                  <span
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      borderRadius: '8px',
                                      background: '#FEF3C7',
                                      color: '#92400E',
                                      border: '1px solid #FDE68A',
                                      minHeight: '36px',
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center'
                                    }}
                                    title="Held until Interval Batch is fired in Runner Dispatch"
                                  >
                                    ⏸️ Held for Interval
                                  </span>
                                ) : isReadyForHandover ? (
                                  <button
                                    onClick={() => handleCompleteSettledOrder(settledOrd)}
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      borderRadius: '8px',
                                      background: '#16A34A',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      minHeight: '36px',
                                      fontSize: '0.70rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title="Customer received prepaid order - mark complete"
                                  >
                                    ✓ Handover
                                  </button>
                                ) : (settledStatus === 'accepted' && Number(settledOrd?.sent_to_kds) !== 1) ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!onUpdateStatus) return;
                                      onUpdateStatus(settledOrd.id, 'accepted', { kitchen_prepared: 1 });
                                    }}
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      borderRadius: '8px',
                                      background: '#10B981',
                                      color: '#FFFFFF',
                                      border: 'none',
                                      minHeight: '36px',
                                      fontSize: '0.70rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                    title="Mark counter-packed prepaid order ready for handover"
                                  >
                                    🍳 Mark Ready
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      borderRadius: '8px',
                                      background: '#E2E8F0',
                                      color: '#64748B',
                                      border: '1px solid #CBD5E1',
                                      minHeight: '36px',
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      cursor: 'not-allowed'
                                    }}
                                    title="Mark order Ready or Served before completing handover"
                                  >
                                    🍳 Preparing
                                  </button>
                                )}
                                <button
                                  onClick={() => onPrintBill ? onPrintBill(settledOrd, settledOrd?.payment_method || 'CASH') : null}
                                  style={{
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    background: '#0F766E',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    minHeight: '36px',
                                    fontSize: '0.70rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title="Print Bill Receipt"
                                >
                                  Bill
                                </button>
                              </>
                            );
                          })() : space.activeOrder?.status === 'completed' ? (
                            <button
                              onClick={() => { if (onPrintBill) onPrintBill(space.activeOrder, space.activeOrder?.payment_method || 'CASH'); }}
                              style={{
                                flex: 1,
                                padding: '6px 8px',
                                borderRadius: '8px',
                                background: '#0F766E',
                                color: '#FFFFFF',
                                border: 'none',
                                minHeight: '36px',
                                fontSize: '0.70rem',
                                fontWeight: 800,
                                cursor: 'pointer'
                              }}
                            >
                              Print Bill
                            </button>
                          ) : (!isServedStageOrder(space.activeOrder) && (!isCounterOrderSpace(space.activeOrder) || ['pending', 'ordered', 'accepted', 'kitchen', 'preparing'].includes(String(space.activeOrder?.status || '').toLowerCase()))) ? (() => {
                            const ord = space.activeOrder;
                            const ordStatus = String(ord?.status || '').toLowerCase();
                            if (ordStatus === 'pending' || ordStatus === 'ordered') {
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isCounterOrderSpace(ord) && onOpenAcceptRouting) {
                                      onOpenAcceptRouting(ord);
                                    } else {
                                      acceptOrderSmart(ord);
                                    }
                                  }}
                                  style={{
                                    flex: 1,
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    background: '#16A34A',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    minHeight: '36px',
                                    fontSize: '0.70rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title="Accept order and send to kitchen"
                                >
                                  ⚡ Accept
                                </button>
                              );
                            }
                            if (isKitchenPreparedFlag(ord) || ordStatus === 'ready') {
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); if (onUpdateStatus) onUpdateStatus(ord.id, 'served'); }}
                                  style={{
                                    flex: 1,
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    background: '#0D9488',
                                    color: '#FFFFFF',
                                    border: 'none',
                                    minHeight: '36px',
                                    fontSize: '0.70rem',
                                    fontWeight: 800,
                                    cursor: 'pointer'
                                  }}
                                  title={isHotel ? 'Food is ready in kitchen — deliver to room before billing' : isCinema ? 'Concessions are ready — deliver to seat' : 'Food is ready in kitchen — mark served to table before billing'}
                                >
                                  {isHotel ? '🛎️ Deliver' : isCinema ? '🎬 Deliver' : '🍽️ Serve'}
                                </button>
                              );
                            }
                            return (
                              <button
                                onClick={() => {
                                  if (!onUpdateStatus) return;
                                  const readyStatus = ['accepted', 'preparing', 'kitchen'].includes(ordStatus) ? ordStatus : 'kitchen';
                                  onUpdateStatus(ord.id, readyStatus, { kitchen_prepared: 1 });
                                }}
                                style={{
                                  flex: 1,
                                  padding: '6px 8px',
                                  borderRadius: '8px',
                                  background: '#10B981',
                                  color: '#FFFFFF',
                                  border: 'none',
                                  minHeight: '36px',
                                  fontSize: '0.70rem',
                                  fontWeight: 800,
                                  cursor: 'pointer'
                                }}
                                title="Mark food ready in kitchen"
                              >
                                🍳 Ready
                              </button>
                            );
                          })() : (
                            <button
                              onClick={() => handleTriggerBillAction(space.activeOrder)}
                              disabled={!onOpenBillModal}
                              title={!onOpenBillModal ? 'Billing modal unavailable' : 'Open Bill & Settle Payment'}
                              style={{
                                flex: 1,
                                padding: '6px 8px',
                                borderRadius: '8px',
                                background: onOpenBillModal ? '#7E22CE' : '#9CA3AF',
                                color: '#FFFFFF',
                                border: 'none',
                                minHeight: '36px',
                                fontSize: '0.70rem',
                                fontWeight: 800,
                                cursor: 'pointer'
                              }}
                            >
                              {space.activeOrders && space.activeOrders.length > 1 ? `Settle (${space.activeOrders.length} Rds)` : 'Settle'}
                            </button>
                          )}
                        </>
                      )}

                      {isHotel && space.category === 'room' && (isOrder || isCall) && (
                        <button
                          type="button"
                          onClick={() => setHotelCheckoutModalRoom({
                            roomNumber: String(space.spaceNumber || space.label || '').replace(/^room\s*#?\s*/i, '').trim(),
                            activeOrders: space.activeOrders || (space.activeOrder ? [space.activeOrder] : [])
                          })}
                          style={{
                            width: '100%',
                            padding: '6px 10px',
                            minHeight: '32px',
                            borderRadius: '8px',
                            background: '#EFF6FF',
                            border: '1px solid #BFDBFE',
                            color: '#1D4ED8',
                            fontSize: '0.70rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                          title="Settle all room orders & reset room for next guest"
                        >
                          🏨 Check-Out Room
                        </button>
                      )}

                      {isCall && space.serviceRequest && (
                        space.serviceRequest.request_type === 'presence_verification' ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', width: '100%' }}>
                            <button
                              type="button"
                              onClick={() => handleApprove(space.serviceRequest)}
                              disabled={Boolean(processingReqState[space.serviceRequest.id])}
                              style={{
                                flex: 1,
                                padding: '7px 8px',
                                minHeight: '36px',
                                borderRadius: '8px',
                                background: '#10B981',
                                color: '#FFFFFF',
                                border: 'none',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                cursor: processingReqState[space.serviceRequest.id] ? 'not-allowed' : 'pointer',
                                opacity: processingReqState[space.serviceRequest.id] ? 0.65 : 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px'
                              }}
                            >
                              ✓ Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenRejectModal(space.serviceRequest)}
                              disabled={Boolean(processingReqState[space.serviceRequest.id])}
                              style={{
                                padding: '7px 8px',
                                minHeight: '36px',
                                borderRadius: '8px',
                                background: '#EF4444',
                                color: '#FFFFFF',
                                border: 'none',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                cursor: processingReqState[space.serviceRequest.id] ? 'not-allowed' : 'pointer',
                                opacity: processingReqState[space.serviceRequest.id] ? 0.65 : 1
                              }}
                            >
                              ✕ Reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(processingReqState[space.serviceRequest.id])}
                            onClick={() => handleResolveCall(space.serviceRequest.id)}
                            style={{
                              width: '100%',
                              padding: '7px 10px',
                              minHeight: '36px',
                              borderRadius: '8px',
                              background: '#D97706',
                              color: '#FFFFFF',
                              border: 'none',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              cursor: processingReqState[space.serviceRequest.id] ? 'wait' : 'pointer',
                              opacity: processingReqState[space.serviceRequest.id] ? 0.65 : 1
                            }}
                          >
                            {processingReqState[space.serviceRequest.id] ? 'Clearing...' : '✓ Attend Call'}
                          </button>
                        )
                      )}

                      {isFree && onPrintQR && (
                        <button
                          onClick={() => onPrintQR(space.space_number, space.space_type)}
                          style={{
                            width: '100%',
                            padding: '6px 10px',
                            minHeight: '36px',
                            borderRadius: '8px',
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                            color: '#475569',
                            fontSize: '0.70rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px'
                          }}
                        >
                          <QrCode size={12} />
                          <span>Print Standee QR</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          4. SERVICE CALLS / WAITER REQUESTS SUBTAB
         ======================================================== */}
      {activeSubTab === 'service-requests' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="orders-calls-header" style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                {isHotel ? `Live Room Service Calls (${safeServiceRequests.length})` : isCinema ? `Live Seat Assistance & Usher Calls (${safeServiceRequests.length})` : `Live Service & Staff Calls (${safeServiceRequests.length})`}
              </h3>
              <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                {isHotel
                  ? 'Real-time room service calls, water requests, and guest assistance alerts'
                  : isCinema
                    ? 'Real-time seat assistance, usher calls, and guest alerts'
                    : 'Real-time space calls, water requests, and assistance alerts from guests'}
              </span>
            </div>
          </div>

          {safeServiceRequests.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0' }}>
              <Bell size={36} color="#94A3B8" style={{ margin: '0 auto 8px auto' }} />
              <h4 style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A', margin: '0 0 4px 0' }}>
                No Pending Service Calls
              </h4>
              <p style={{ fontSize: '0.76rem', color: '#64748B', margin: 0 }}>
                {capabilities?.seat_assistance_enabled === false
                  ? 'Seat Assistance / Call Staff is currently OFF by plan/SuperAdmin setting for this venue (presence verification requests still appear here when triggered).'
                  : (isHotel
                    ? 'When guests in rooms ring for assistance or request room service, calls will appear here live.'
                    : isCinema
                      ? 'When guests at cinema seats ring for assistance, calls will appear here live.'
                      : 'When customers at tables or counters ring for assistance or request water, calls will appear here live.')}
              </p>
            </div>
          ) : (
            <div className="orders-calls-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))', gap: '14px' }}>
              {safeServiceRequests.map(req => {
                const spaceInfo = parseServiceReqSpaceLocation(req);
                const label = formatCleanTableLabel(req.table_number, spaceInfo.space_type);

                return (
                  <div
                    key={req.id}
                    style={{
                      background: '#FFFDF5',
                      border: '1px solid #FCD34D',
                      borderRadius: '16px',
                      padding: '16px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '12px',
                      minWidth: 0,
                      boxShadow: '0 2px 6px rgba(217, 119, 6, 0.08)'
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                        <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 900, overflowWrap: 'anywhere' }}>{label}</strong>
                        <span style={{ background: req.assigned_staff_name ? '#DCFCE7' : '#FEF3C7', color: req.assigned_staff_name ? '#166534' : '#B45309', padding: '2px 8px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800 }}>
                          {req.assigned_staff_name ? `✓ ${req.assigned_staff_name}` : '🛎️ Active Call'}
                        </span>
                      </div>

                      <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: '10px', border: '1px solid #FDE68A' }}>
                        <strong style={{ fontSize: '0.80rem', color: '#B45309', display: 'block', overflowWrap: 'anywhere' }}>
                          {formatServiceRequestLabel(req.request_type)}
                        </strong>
                        {req.note && (
                          <span style={{ fontSize: '0.72rem', color: '#64748B', fontStyle: 'italic', display: 'block', marginTop: '2px', overflowWrap: 'anywhere' }}>
                            "{req.note}"
                          </span>
                        )}
                      </div>

                      <span style={{ fontSize: '0.68rem', color: '#94A3B8', display: 'block', marginTop: '8px' }}>
                        ⏱️ Requested <OrderTimeAgo timestamp={req.created_at} />
                      </span>
                    </div>

                    {req.request_type === 'presence_verification' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div className="orders-call-btn-row" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => handleApprove(req)}
                            disabled={Boolean(processingReqState[req.id])}
                            style={{
                              flex: 1,
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: '#10B981',
                              color: '#FFFFFF',
                              border: 'none',
                              fontSize: '0.80rem',
                              fontWeight: 800,
                              cursor: processingReqState[req.id] ? 'not-allowed' : 'pointer',
                              opacity: processingReqState[req.id] ? 0.65 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px'
                            }}
                          >
                            ✓ Approve Presence
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenRejectModal(req)}
                            disabled={Boolean(processingReqState[req.id])}
                            style={{
                              padding: '10px 14px',
                              borderRadius: '10px',
                              background: 'rgba(239, 68, 68, 0.12)',
                              color: '#DC2626',
                              border: '1.5px solid #EF4444',
                              fontSize: '0.80rem',
                              fontWeight: 800,
                              cursor: processingReqState[req.id] ? 'not-allowed' : 'pointer',
                              opacity: processingReqState[req.id] ? 0.65 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px'
                            }}
                          >
                            ✕ Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(processingReqState[req.id])}
                        onClick={() => handleResolveCall(req.id)}
                        style={{
                          padding: '9px 14px',
                          borderRadius: '10px',
                          background: '#D97706',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: processingReqState[req.id] ? 'wait' : 'pointer',
                          opacity: processingReqState[req.id] ? 0.65 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        {processingReqState[req.id] ? 'Clearing...' : '✓ Mark Attended & Clear'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          4.5. KDS SUBTAB (ACTIVE LAUNCHER OR PLAN-LOCKED UI)
         ======================================================== */}
      {activeSubTab === 'kds' && !isKdsEntitled && (
        <div style={{ padding: '24px 16px', maxWidth: '800px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
          <PlanLockedCard
            featureKey="kds_enabled"
            title={isCinema ? "Concession & Seat Dispatch Display (KDS)" : ['bakery_confectionery', 'sweet_shop'].includes(effectiveBiz) ? "Dispatch & Order Display (KDS)" : "Kitchen Display System (KDS)"}
            description={isCinema ? "Dedicated concession terminal with real-time seat dispatch management, ticking timers, PIN security, and loud audio chimes." : "Dedicated chef terminal with real-time kitchen ticket management, ticking timers, PIN security, and loud audio chimes."}
            minTier="Pro Plan or Higher"
            onUpgrade={() => onNavigateToSetup && onNavigateToSetup('subscription')}
          />
        </div>
      )}

      {activeSubTab === 'kds' && isKdsEntitled && (
        <div style={{ width: '100%', boxSizing: 'border-box' }}>
          <KdsDisplayView
            orders={validOrders}
            onUpdateStatus={onUpdateStatus}
            restaurantInfo={restaurantInfo || settingsForm}
            kdsEnabled={isKdsEntitled}
            token={token}
            onRefreshOrders={onRefreshOrders}
            onPrintKot={onDirectPrint}
            intervalRushEnabled={isIntervalRushEnabled}
          />
        </div>
      )}

      {/* ========================================================
          5. LUXURY ORDER DETAILS SLIDE-OVER DRAWER
         ======================================================== */}
      {selectedOrder && (
        <div
          className="orders-drawer-backdrop"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(10, 35, 21, 0.5)',
            backdropFilter: 'blur(4px)',
            zIndex: 9999,
            display: 'flex',
            justifyContent: 'flex-end'
          }}
        >
          <div
            className="orders-drawer-panel"
            style={{
              width: '100%',
              maxWidth: '460px',
              height: '100%',
              background: '#FFFFFF',
              boxShadow: '-10px 0 30px rgba(0,0,0,0.15)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              boxSizing: 'border-box'
            }}
          >
            {/* Header */}
            <div className="orders-drawer-header" style={{ padding: '20px 24px', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexShrink: 0 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0F172A', margin: 0, overflowWrap: 'anywhere' }}>
                  {selectedOrder.token_display ? `Token ${selectedOrder.token_display}` : formatCleanTableLabel(selectedOrder.table_number, selectedOrder.space_type, selectedOrder.token_display, selectedOrder)}
                </h3>
                <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                  {new Date(selectedOrder.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '4px', minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="orders-drawer-body" style={{ padding: '24px', flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Status & Customer Info Card */}
              <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: '14px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 600 }}>Order Status:</span>
                  <span style={{
                    padding: '4px 10px',
                    borderRadius: '8px',
                    background: getStatusBadge(selectedOrder).bg,
                    color: getStatusBadge(selectedOrder).color,
                    fontWeight: 800,
                    fontSize: '0.72rem'
                  }}>
                    {getStatusBadge(selectedOrder).label}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', fontSize: '0.76rem', color: '#334155', borderTop: '1px solid #E2E8F0', paddingTop: '8px' }}>
                  <span>Source: <strong>{getOrderSourceDisplay(selectedOrder)}</strong></span>
                  {(() => {
                    const selDetails = selectedOrder ? sessionDetailsMap.get(selectedOrder.id) : null;
                    const rNum = Number(selectedOrder.round_number) || (selDetails?.isMultiRound ? 1 : null);
                    if (rNum && rNum > 1) {
                      return (
                        <span style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FDE68A', padding: '2px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '0.68rem' }}>
                          🔄 Round #{rNum} (Add-on)
                        </span>
                      );
                    }
                    if (selDetails?.isMultiRound) {
                      return (
                        <span style={{ background: '#E0F2FE', color: '#0369A1', border: '1px solid #BAE6FD', padding: '2px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '0.68rem' }}>
                          Round #1 (Initial Order)
                        </span>
                      );
                    }
                    return null;
                  })()}
                </div>

                {selectedOrder.customer_name && (
                  <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                    Guest: <strong style={{ color: '#0F172A' }}>{selectedOrder.customer_name}</strong>
                    {selectedOrder.customer_phone ? ` (${selectedOrder.customer_phone})` : ''}
                  </div>
                )}

                {getOrderNotes(selectedOrder) && (
                  <div style={{
                    background: '#FEF3C7',
                    border: '1px solid #FDE68A',
                    borderRadius: '10px',
                    padding: '8px 10px',
                    fontSize: '0.74rem',
                    color: '#92400E',
                    fontWeight: 700,
                    overflowWrap: 'anywhere'
                  }}>
                    📝 <strong>Kitchen / Cooking Note:</strong> {getOrderNotes(selectedOrder)}
                  </div>
                )}

                {(() => {
                  const selPayBadge = getOrderPaymentBadge(selectedOrder);
                  if (!selPayBadge) return null;
                  return (
                    <div style={{
                      background: selPayBadge.bg,
                      border: `1px solid ${selPayBadge.border}`,
                      borderRadius: '10px',
                      padding: '8px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '8px'
                    }}>
                      <div>
                        <span style={{ fontSize: '0.74rem', fontWeight: 800, color: selPayBadge.color, display: 'block' }}>
                          💳 {selPayBadge.label}
                        </span>
                        {selectedOrder.payment_reference && (
                          <span style={{ fontSize: '0.70rem', color: '#475569', fontWeight: 700, display: 'block', marginTop: '2px', overflowWrap: 'anywhere' }}>
                            UTR / Ref: {selectedOrder.payment_reference}
                          </span>
                        )}
                      </div>
                      {selPayBadge.code === 'awaiting_upi' && token && (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={verifyingPayId === selectedOrder.id}
                            onClick={() => handleVerifyOrderUpi(selectedOrder, 'verify_upi')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '7px',
                              border: 'none',
                              background: '#16A34A',
                              color: '#FFFFFF',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              cursor: 'pointer'
                            }}
                          >
                            {verifyingPayId === selectedOrder.id ? '...' : '✓ Verify UPI Received'}
                          </button>
                          <button
                            type="button"
                            disabled={verifyingPayId === selectedOrder.id}
                            onClick={() => handleVerifyOrderUpi(selectedOrder, 'reject_upi')}
                            style={{
                              padding: '4px 9px',
                              borderRadius: '7px',
                              border: '1px solid #FCA5A5',
                              background: '#FFFFFF',
                              color: '#DC2626',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Switch to Cash
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {(selectedOrder.delivery_code || selectedOrder.runner_name || isCinema || isHotel) && (
                  <div style={{
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '10px',
                    padding: '8px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                      {selectedOrder.delivery_code && (
                        <span style={{
                          padding: '2px 8px',
                          borderRadius: '6px',
                          background: '#0F172A',
                          color: '#FBBF24',
                          fontSize: '0.72rem',
                          fontWeight: 800
                        }}>
                          🔑 Handover Code: {selectedOrder.delivery_code}
                        </span>
                      )}
                      <span style={{ fontSize: '0.72rem', color: '#475569', fontWeight: 700 }}>
                        🏃 Runner: <strong style={{ color: '#0F172A' }}>{selectedOrder.runner_name || 'Unassigned'}</strong>
                      </span>
                    </div>
                    {token && !isOrderCompleted(selectedOrder) && (isHotel || (isCinema && capabilities?.seat_runner_dispatch_enabled !== false && capabilities?.direct_ordering_enabled !== false)) && (
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="text"
                          placeholder={selectedOrder.runner_name ? `Change runner (${selectedOrder.runner_name})` : (isHotel ? 'Assign room bellboy / runner...' : 'Assign usher / seat runner...')}
                          value={drawerRunnerDraft}
                          onChange={(e) => setDrawerRunnerDraft(e.target.value)}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '5px 8px',
                            borderRadius: '7px',
                            border: '1px solid #CBD5E1',
                            fontSize: '1rem'
                          }}
                        />
                        <button
                          type="button"
                          disabled={assigningDrawerRunnerId === selectedOrder.id}
                          onClick={async () => {
                            await handleAssignDrawerRunner(selectedOrder, drawerRunnerDraft);
                            setDrawerRunnerDraft('');
                          }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '7px',
                            border: 'none',
                            background: '#0F172A',
                            color: '#FFFFFF',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            flexShrink: 0
                          }}
                        >
                          {assigningDrawerRunnerId === selectedOrder.id ? '...' : 'Assign'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-Round Session Breakdown Card if applicable */}
                {(() => {
                  const selDetails = selectedOrder ? sessionDetailsMap.get(selectedOrder.id) : null;
                  if (!selDetails || !selDetails.isMultiRound) return null;

                  return (
                    <div style={{
                      marginTop: '8px',
                      background: '#F0F9FF',
                      borderRadius: '12px',
                      border: '1px solid #BAE6FD',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                          <span style={{ fontSize: '0.9rem' }}>🔗</span>
                          <strong style={{ fontSize: '0.78rem', color: '#0369A1' }}>
                            Multi-Round Dining Session ({selDetails.totalRoundsCount} Rounds)
                          </strong>
                        </div>
                        <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#0369A1' }}>
                          Total: {currencySymbol}{formatPriceNumber(selDetails.grandTotal)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                        {selDetails.sessionOrders.map((sOrd, sIdx) => {
                          const sRound = Number(sOrd.round_number) || (sIdx + 1);
                          const isCurrent = String(sOrd.id) === String(selectedOrder.id);
                          const sStatus = getStatusBadge(sOrd);
                          return (
                            <div
                              key={sOrd.id}
                              onClick={() => setSelectedOrder(sOrd)}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '6px',
                                padding: '6px 10px',
                                borderRadius: '8px',
                                background: isCurrent ? '#FFFFFF' : 'rgba(255, 255, 255, 0.7)',
                                border: isCurrent ? '1.5px solid #0284C7' : '1px solid #E0F2FE',
                                cursor: 'pointer',
                                fontSize: '0.72rem',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  background: sRound > 1 ? '#FEF3C7' : '#E0F2FE',
                                  color: sRound > 1 ? '#B45309' : '#0369A1',
                                  fontWeight: 800,
                                  fontSize: '0.64rem'
                                }}>
                                  Round {sRound}
                                </span>
                                <span style={{ fontWeight: isCurrent ? 800 : 600, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  {sOrd.token_display ? `Token ${sOrd.token_display}` : `Round ${sRound}`}
                                </span>
                                {isCurrent && <span style={{ color: '#0284C7', fontSize: '0.64rem', fontWeight: 800 }}>(Viewing)</span>}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{
                                  fontSize: '0.64rem',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  background: sStatus.bg,
                                  color: sStatus.color,
                                  fontWeight: 700
                                }}>
                                  {sStatus.label}
                                </span>
                                <strong style={{ color: '#0F172A' }}>{currencySymbol}{Math.round(sOrd.total_amount || 0)}</strong>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div style={{ fontSize: '0.67rem', color: '#0284C7', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                        <span>💡</span>
                        <span>Single-Click Settlement: Billing any round automatically completes all {selDetails.totalRoundsCount} rounds for this {isHotel ? 'room' : isCinema ? 'seat' : 'table'} together.</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Itemized Dishes */}
              <div>
                <h4 style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', margin: '0 0 10px 0' }}>
                  Order Items
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {safeParseItems(selectedOrder.items).map((item, idx) => {
                    const itemQty = Number(item.quantity || item.qty || 1);
                    const itemPrice = Number(item.price || 0);
                    const itemRegularPrice = Number(item.regular_price || 0);
                    const hasOffer = itemRegularPrice > itemPrice && itemPrice >= 0;

                    return (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '8px 0', borderBottom: '1px solid #F1F5F9' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '0.82rem', color: '#0F172A', overflowWrap: 'anywhere' }}>{itemQty}x {item.name}</strong>
                            {item.portion && (
                              <span style={{ fontSize: '0.66rem', color: '#0F766E', background: '#CCFBF1', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                                {item.portion}
                              </span>
                            )}
                            {hasOffer && (
                              <span style={{ fontSize: '0.64rem', color: '#16A34A', background: '#DCFCE7', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                                {item.offer_badge || 'OFFER'}
                              </span>
                            )}
                          </div>
                          {(item.includes || item.comboIncludes) && (
                            <div style={{ fontSize: '0.70rem', color: '#047857', marginTop: '2px', overflowWrap: 'anywhere', fontStyle: 'italic' }}>
                              📦 {item.includes || item.comboIncludes}
                            </div>
                          )}
                          {(() => {
                            const drawerMods = safeParseModifiers(item.modifiers);
                            return drawerMods.length > 0 ? (
                              <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '2px', overflowWrap: 'anywhere' }}>
                                + {drawerMods.map(m => `${m.name || m}${Number(m.price) > 0 ? ` (+${currencySymbol}${m.price})` : ''}`).join(', ')}
                              </div>
                            ) : null;
                          })()}
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.84rem', color: '#0F172A' }}>
                            {currencySymbol}{Math.round(itemPrice * itemQty)}
                          </span>
                          {hasOffer && (
                            <div style={{ fontSize: '0.68rem', color: '#94A3B8', textDecoration: 'line-through' }}>
                              {currencySymbol}{Math.round(itemRegularPrice * itemQty)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bill Breakdown */}
              <div style={{ background: '#F8FAFC', padding: '16px', borderRadius: '14px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(() => {
                  const selDetails = selectedOrder ? sessionDetailsMap.get(selectedOrder.id) : null;
                  const selTaxStored = Number(selectedOrder.tax_amount || selectedOrder.gst_amount || (Number(selectedOrder.cgst_amount || 0) + Number(selectedOrder.sgst_amount || 0)));
                  const useSessionTotals = Boolean(selDetails?.isMultiRound || (selDetails && !isOrderSettledFlag(selectedOrder) && selDetails.totalRoundsCount > 0));
                  const displaySub = useSessionTotals
                    ? Number(selDetails.subtotal || 0)
                    : Number(selectedOrder.subtotal_amount || selectedOrder.subtotal || Math.max(0, Number(selectedOrder.total_amount || 0) - selTaxStored));
                  const displayTax = useSessionTotals
                    ? (Number(selDetails.cgst || 0) + Number(selDetails.sgst || 0))
                    : selTaxStored;
                  const displaySavings = Number(selDetails?.savingsAmount || selectedOrder.discount_amount || 0);
                  const displayGrand = useSessionTotals
                    ? Number(selDetails.grandTotal || 0)
                    : Number(selectedOrder.grand_total_amount || selectedOrder.total_amount || selectedOrder.total || 0);
                  const gstPctLabel = useSessionTotals ? (selDetails.gstRate || '') : (selectedOrder.gst_rate || '');
                  return (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#64748B' }}>
                        <span>Subtotal{useSessionTotals && selDetails.isMultiRound ? ` (${selDetails.totalRoundsCount} Rounds)` : ''}</span>
                        <span>{currencySymbol}{formatPriceNumber(displaySub)}</span>
                      </div>

                      {displaySavings > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#16A34A', fontWeight: 700 }}>
                          <span>Offer / Promo Savings</span>
                          <span>-{currencySymbol}{formatPriceNumber(displaySavings)}</span>
                        </div>
                      )}

                      {displayTax > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: '#64748B' }}>
                          <span>GST (Tax{gstPctLabel ? ` ${gstPctLabel}%` : ''})</span>
                          <span>{currencySymbol}{formatPriceNumber(displayTax)}</span>
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', fontSize: '0.76rem', color: '#64748B', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '2px' }}>
                        <span>Payment Mode</span>
                        <span style={{ fontWeight: 700, color: '#0F172A', textTransform: 'uppercase' }}>
                          {getOrderPaymentBadge(selectedOrder)?.label || `${selectedOrder.payment_method || 'Cash at Counter'} ${isOrderSettledFlag(selectedOrder) ? '• Paid' : '• Pending'}`}
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', borderTop: '1px solid #E2E8F0', paddingTop: '8px', marginTop: '4px' }}>
                        <span>Grand Total</span>
                        <span>{currencySymbol}{formatPriceNumber(displayGrand)}</span>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Print Actions */}
              <div className="orders-drawer-print-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {(!isOrderCompleted(selectedOrder) && selectedOrder.status !== 'served' && selectedOrder.status !== 'ready') && (
                  <button
                    onClick={() => onDirectPrint ? onDirectPrint(selectedOrder, 'kot') : null}
                    style={{
                      gridColumn: '1 / -1',
                      padding: '10px',
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <Printer size={15} />
                    <span>Print KOT</span>
                  </button>
                )}

                {(selectedOrder.status === 'served' || selectedOrder.status === 'ready') && (
                  <>
                    <button
                      onClick={() => onDirectPrint ? onDirectPrint(selectedOrder, 'kot') : null}
                      style={{
                        padding: '10px',
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#64748B',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                      title="Re-print Kitchen Order Ticket"
                    >
                      <Printer size={15} />
                      <span>Re-print KOT</span>
                    </button>
                    {!selectedOrder.is_settled && !isOrderCompleted(selectedOrder) && !isCinema && (
                      <button
                        onClick={() => onPrintBill ? onPrintBill(selectedOrder, 'CHECK_SLIP') : null}
                        style={{
                          padding: '10px',
                          borderRadius: '10px',
                          border: '1px solid #DDD6FE',
                          background: '#F5F3FF',
                          color: '#7E22CE',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                        title={isHotel ? 'Print Room Check Slip for guest review' : isCinema ? 'Print Order Check Slip for customer review' : 'Print Table Check Slip for customer review'}
                      >
                        <Receipt size={15} />
                        <span>Print Bill Slip</span>
                      </button>
                    )}
                  </>
                )}

                {(isOrderCompleted(selectedOrder) || isOrderSettledFlag(selectedOrder)) && (
                  <button
                    onClick={() => onPrintBill ? onPrintBill(selectedOrder, selectedOrder.payment_method || 'CASH') : null}
                    style={{
                      gridColumn: '1 / -1',
                      padding: '10px',
                      borderRadius: '10px',
                      border: '1px solid #DDD6FE',
                      background: '#F5F3FF',
                      color: '#7E22CE',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <Receipt size={15} />
                    <span>Re-print Bill Receipt</span>
                  </button>
                )}
              </div>
            </div>

            {/* Bottom State Transition CTA */}
            <div className="orders-drawer-footer" style={{ padding: '18px 24px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC' }}>
              {(selectedOrder.status === 'pending' || selectedOrder.status === 'ordered') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="orders-drawer-cta-grid" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px' }}>
                    <button
                      onClick={() => {
                        acceptOrderSmart(selectedOrder);
                        setSelectedOrder(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '12px',
                        borderRadius: '12px',
                        background: '#16A34A',
                        color: '#FFFFFF',
                        fontSize: '0.84rem',
                        fontWeight: 900,
                        border: 'none',
                        cursor: 'pointer',
                        boxShadow: '0 2px 8px rgba(22, 163, 74, 0.3)'
                      }}
                    >
                      {isAutoPrintKotEnabled && !isCounterOrderSpace(selectedOrder)
                        ? (isCinema ? 'Accept, Send to Concession & Print KOT' : isHotel ? 'Accept, Send to Room Kitchen & Print KOT' : 'Accept, Send to Kitchen & Print KOT')
                        : (isCinema ? 'Accept & Send to Concession' : isHotel ? 'Accept & Send to Room Service Kitchen' : 'Accept & Send to Kitchen')}
                    </button>
                    {isOrderSettledFlag(selectedOrder) ? (
                      <span
                        style={{
                          padding: '12px 14px',
                          borderRadius: '12px',
                          background: '#F0FDF4',
                          color: '#15803D',
                          border: '1px solid #BBF7D0',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center'
                        }}
                        title="Prepaid / Settled order cannot be cancelled"
                      >
                        🔒 Paid (Locked)
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          handleRejectOrder(selectedOrder);
                          setSelectedOrder(null);
                        }}
                        style={{
                          padding: '12px 18px',
                          borderRadius: '12px',
                          background: '#FEE2E2',
                          color: '#DC2626',
                          border: '1px solid #FCA5A5',
                          fontSize: '0.84rem',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                        title="Reject and cancel this order"
                      >
                        ✕ Reject
                      </button>
                    )}
                  </div>
                  {onDirectPrint && !isAutoPrintKotEnabled && !isCounterOrderSpace(selectedOrder) && !(isIntervalOrder(selectedOrder) && Number(selectedOrder.interval_batch_fired) !== 1) && (
                    <button
                      onClick={() => {
                        handleAcceptAndPrintKot(selectedOrder);
                        setSelectedOrder(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '10px',
                        background: '#0F172A',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '0.80rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <Printer size={14} /> Accept, Send to Kitchen & Print KOT
                    </button>
                  )}
                </div>
              )}

              {!isOrderCompleted(selectedOrder) && !isServedStageOrder(selectedOrder) && (selectedOrder.status === 'kitchen' || selectedOrder.status === 'accepted' || selectedOrder.status === 'preparing' || selectedOrder.status === 'ready') && (() => {
                const isHeldIntervalOrder = isIntervalOrder(selectedOrder) && Number(selectedOrder.interval_batch_fired) !== 1 && Number(selectedOrder.sent_to_kds) !== 1;
                const showDrawerKdsReadyBtn = !isHeldIntervalOrder && !isKitchenPreparedFlag(selectedOrder) && !isCounterOrderSpace(selectedOrder) && (
                  selectedOrder.status === 'kitchen' ||
                  selectedOrder.status === 'preparing' ||
                  (selectedOrder.status === 'accepted' && Number(selectedOrder.sent_to_kds) === 1)
                );
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div className="orders-drawer-cta-grid" style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px' }}>
                      {isHeldIntervalOrder ? (
                        <span
                          style={{
                            width: '100%',
                            padding: '12px',
                            borderRadius: '12px',
                            background: '#FEF3C7',
                            color: '#92400E',
                            border: '1px solid #FDE68A',
                            fontSize: '0.82rem',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            boxSizing: 'border-box'
                          }}
                          title="Order held until Interval Batch is fired in Runner Dispatch or KDS"
                        >
                          ⏸️ Held for Interval
                        </span>
                      ) : showDrawerKdsReadyBtn ? (
                        <button
                          onClick={() => {
                            const targetKitchenStatus = ['accepted', 'preparing', 'kitchen'].includes(selectedOrder.status) ? selectedOrder.status : 'kitchen';
                            if (onUpdateStatus) onUpdateStatus(selectedOrder.id, targetKitchenStatus, { kitchen_prepared: 1 });
                            setSelectedOrder(prev => prev ? { ...prev, kitchen_prepared: 1 } : null);
                          }}
                          style={{
                            width: '100%',
                            padding: '12px',
                            borderRadius: '12px',
                            background: '#10B981',
                            color: '#FFFFFF',
                            fontSize: '0.86rem',
                            fontWeight: 900,
                            border: 'none',
                            cursor: 'pointer',
                            boxShadow: '0 2px 8px rgba(16, 185, 129, 0.3)'
                          }}
                        >
                          🍳 Mark Food Ready (Sync with Kitchen KDS)
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            if (onUpdateStatus) onUpdateStatus(selectedOrder.id, 'served');
                            setSelectedOrder(null);
                          }}
                          style={{
                            width: '100%',
                            padding: '12px',
                            borderRadius: '12px',
                            background: isKitchenPreparedFlag(selectedOrder) ? '#0D9488' : '#0284C7',
                            color: '#FFFFFF',
                            fontSize: '0.84rem',
                            fontWeight: 900,
                            border: 'none',
                            cursor: 'pointer',
                            boxShadow: '0 2px 8px rgba(2, 132, 199, 0.3)'
                          }}
                        >
                          {getKitchenAdvanceLabel(selectedOrder)}
                        </button>
                      )}
                      {isOrderSettledFlag(selectedOrder) ? (
                        <>
                          <span
                            style={{
                              padding: '12px 14px',
                              borderRadius: '12px',
                              background: '#F0FDF4',
                              color: '#15803D',
                              border: '1px solid #BBF7D0',
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              display: 'inline-flex',
                              alignItems: 'center'
                            }}
                            title="Prepaid / Settled order cannot be cancelled directly"
                          >
                            {String(selectedOrder.payment_status || '').toLowerCase() === 'refunded'
                              ? '↩️ Refunded'
                              : String(selectedOrder.payment_status || '').toLowerCase() === 'partially_refunded'
                                ? `↩️ Partial Refund (${currencySymbol}${Number(selectedOrder.refund_amount || 0).toFixed(0)})`
                                : '🔒 Paid (Locked)'}
                          </span>
                          {String(selectedOrder.payment_method || '').toLowerCase() === 'phonepe_pg' &&
                            String(selectedOrder.payment_status || '').toLowerCase() !== 'refunded' && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!token) return;
                                const totalAmt = Number(selectedOrder.grand_total_amount || selectedOrder.total_amount || 0);
                                const prevRef = Number(selectedOrder.refund_amount || 0);
                                const maxRem = Math.max(0, Math.round((totalAmt - prevRef) * 100) / 100);
                                const amtStr = window.prompt(`Refund amount (${currencySymbol}) — leave as ${maxRem} for full refund:`, String(maxRem));
                                if (amtStr === null) return;
                                const reason = window.prompt('Refund reason (required, e.g., Item out of stock / Guest cancelled):', 'Customer requested refund');
                                if (!reason || !reason.trim()) return;
                                try {
                                  const res = await refundAdminOrder(selectedOrder.id, { amount: Number(amtStr), reason: reason.trim() }, token);
                                  setSelectedOrder(prev => prev ? {
                                    ...prev,
                                    payment_status: res.payment_status,
                                    refund_amount: res.total_refunded,
                                    refund_status: res.refund_status,
                                    ...(res.full_refund ? { status: 'cancelled' } : {})
                                  } : null);
                                  if (typeof onRefreshOrders === 'function') onRefreshOrders();
                                  alert(`✅ PhonePe refund initiated (${currencySymbol}${res.refund_amount})`);
                                } catch (err) {
                                  alert(`❌ ${err?.message || 'PhonePe refund failed'}`);
                                }
                              }}
                              style={{
                                padding: '12px 14px',
                                borderRadius: '12px',
                                background: '#FEF2F2',
                                color: '#DC2626',
                                border: '1px solid #FECACA',
                                fontSize: '0.80rem',
                                fontWeight: 800,
                                cursor: 'pointer'
                              }}
                            >
                              💸 Refund (PhonePe)
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            handleRejectOrder(selectedOrder);
                            setSelectedOrder(null);
                          }}
                          style={{
                            padding: '12px 16px',
                            borderRadius: '12px',
                            background: '#FEE2E2',
                            color: '#DC2626',
                            border: '1px solid #FCA5A5',
                            fontSize: '0.84rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                          title="Cancel order during kitchen preparation (items unavailable or guest cancelled)"
                        >
                          ✕ Cancel Order
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {!isOrderCompleted(selectedOrder) && isServedStageOrder(selectedOrder) && (
                selectedOrder.is_settled ? (
                  <button
                    onClick={() => {
                      handleCompleteSettledOrder(selectedOrder);
                      setSelectedOrder(null);
                    }}
                    style={{
                      width: '100%',
                      padding: '12px',
                      borderRadius: '12px',
                      background: '#16A34A',
                      color: '#FFFFFF',
                      fontSize: '0.84rem',
                      fontWeight: 900,
                      border: 'none',
                      cursor: 'pointer',
                      boxShadow: '0 2px 8px rgba(22, 163, 74, 0.3)'
                    }}
                  >
                    {isCinema ? '✓ Complete Prepaid Seat Delivery' : '🎉 Handover to Customer & Complete'}
                  </button>
                ) : isCinema ? (
                  String(selectedOrder.payment_status || '').toLowerCase() === 'awaiting_verification' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{
                        padding: '9px 12px',
                        borderRadius: '10px',
                        background: '#FFF7ED',
                        border: '1px solid #FED7AA',
                        color: '#9A3412',
                        fontSize: '0.76rem',
                        fontWeight: 800
                      }}>
                        📲 UPI Claim Submitted{selectedOrder.payment_reference ? ` (UTR: ${selectedOrder.payment_reference})` : ''} — Verify payment before closing seat delivery.
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          type="button"
                          disabled={verifyingPayId === selectedOrder.id}
                          onClick={() => handleVerifyOrderUpi(selectedOrder, 'verify_upi')}
                          style={{
                            padding: '11px',
                            borderRadius: '10px',
                            background: '#16A34A',
                            color: '#FFFFFF',
                            border: 'none',
                            fontSize: '0.80rem',
                            fontWeight: 900,
                            cursor: 'pointer'
                          }}
                        >
                          {verifyingPayId === selectedOrder.id ? '...' : '✓ Verify UPI Paid'}
                        </button>
                        <button
                          type="button"
                          disabled={verifyingPayId === selectedOrder.id}
                          onClick={() => handleVerifyOrderUpi(selectedOrder, 'reject_upi')}
                          style={{
                            padding: '11px',
                            borderRadius: '10px',
                            background: '#FFFFFF',
                            color: '#DC2626',
                            border: '1px solid #FCA5A5',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          Collect Cash Instead
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        handleTriggerBillAction(selectedOrder);
                        setSelectedOrder(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '12px',
                        borderRadius: '12px',
                        background: '#16A34A',
                        color: '#FFFFFF',
                        fontSize: '0.84rem',
                        fontWeight: 900,
                        border: 'none',
                        cursor: 'pointer',
                        boxShadow: '0 2px 8px rgba(22, 163, 74, 0.3)'
                      }}
                    >
                      ✓ Complete Seat Delivery
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => {
                      if (typeof onOpenBillModal === 'function') {
                        setSelectedOrder(null);
                        handleTriggerBillAction(selectedOrder);
                      } else {
                        handleTriggerBillAction(selectedOrder);
                      }
                    }}
                    disabled={!onOpenBillModal}
                    title={!onOpenBillModal ? 'Billing modal unavailable' : 'Generate Bill & Complete Order'}
                    style={{
                      width: '100%',
                      padding: '12px',
                      borderRadius: '12px',
                      background: onOpenBillModal ? '#7E22CE' : '#9CA3AF',
                      color: '#FFFFFF',
                      fontSize: '0.84rem',
                      fontWeight: 900,
                      border: 'none',
                      cursor: onOpenBillModal ? 'pointer' : 'not-allowed',
                      boxShadow: onOpenBillModal ? '0 2px 8px rgba(126, 34, 206, 0.3)' : 'none',
                      opacity: onOpenBillModal ? 1 : 0.6
                    }}
                  >
                    💳 Settle Bill & Complete Order
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {/* 🛡️ Presence Verification Rejection Modal */}
      {rejectingModalReq && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10050,
          padding: '16px',
          overflowY: 'auto'
        }}>
          <div
            className="orders-reject-modal"
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              width: '100%',
              maxWidth: '420px',
              maxHeight: '90dvh',
              overflowY: 'auto',
              margin: 'auto',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box'
            }}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 800, color: '#DC2626' }}>
              Reject Presence Verification
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: '#64748B', lineHeight: 1.5 }}>
              Rejecting verification for <strong>{formatCleanTableLabel(rejectingModalReq.table_number, rejectingModalReq.space_type)}</strong> will notify the customer.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
              {[
                defaultRejectReason,
                isHotel ? 'Guest not reachable in room' : isCinema ? 'Customer not present at seat' : 'Customer not present at table',
                isHotel ? 'Wrong room QR scanned' : isCinema ? 'Wrong seat QR scanned' : 'Wrong table QR scanned',
                'Suspicious / Remote order attempt',
                'Other'
              ].filter((v, i, a) => a.indexOf(v) === i).map(reason => (
                <label key={reason} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  border: selectedRejectReason === reason ? '2px solid #EF4444' : '1px solid #E2E8F0',
                  background: selectedRejectReason === reason ? '#FEF2F2' : '#FFFFFF',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: '#1E293B'
                }}>
                  <input
                    type="radio"
                    name="reject_reason"
                    checked={selectedRejectReason === reason}
                    onChange={() => setSelectedRejectReason(reason)}
                    style={{ accentColor: '#EF4444' }}
                  />
                  <span>{reason}</span>
                </label>
              ))}
              {selectedRejectReason === 'Other' && (
                <input
                  type="text"
                  placeholder="Enter rejection reason..."
                  value={customRejectReason}
                  onChange={(e) => setCustomRejectReason(e.target.value)}
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '1rem',
                    marginTop: '4px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                />
              )}
            </div>

            <div className="orders-reject-actions" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setRejectingModalReq(null)}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: '#F1F5F9',
                  border: 'none',
                  color: '#475569',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                disabled={Boolean(processingReqState[rejectingModalReq.id])}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  background: '#DC2626',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ❌ Order Reject / Cancel Reason Modal */}
      {rejectOrderModal && (
        <div
          onClick={() => setRejectOrderModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10055,
            padding: '16px',
            overflowY: 'auto'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="orders-reject-modal"
            style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              width: '100%',
              maxWidth: '420px',
              maxHeight: '90dvh',
              overflowY: 'auto',
              margin: 'auto',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.22)',
              boxSizing: 'border-box'
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: '1.1rem', fontWeight: 900, color: '#DC2626' }}>
              {(rejectOrderModal.status === 'kitchen' || rejectOrderModal.status === 'preparing' || rejectOrderModal.status === 'accepted')
                ? `Cancel ${formatOrderLabel(rejectOrderModal)}?`
                : `Reject ${formatOrderLabel(rejectOrderModal)}?`}
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.82rem', color: '#64748B', lineHeight: 1.45 }}>
              Select a reason for <strong>{formatCleanTableLabel(rejectOrderModal.table_number, rejectOrderModal.space_type, rejectOrderModal.token_display, rejectOrderModal)}</strong>. The customer tracker will show this reason.
            </p>
            {String(rejectOrderModal.payment_status || '').toLowerCase() === 'awaiting_verification' && rejectOrderModal.payment_reference && (
              <div style={{
                marginBottom: '12px',
                padding: '9px 12px',
                borderRadius: '10px',
                background: '#FFF7ED',
                border: '1px solid #FDBA74',
                color: '#9A3412',
                fontSize: '0.76rem',
                fontWeight: 800,
                lineHeight: 1.4
              }}>
                ⚠️ Guest submitted UPI Reference ({rejectOrderModal.payment_reference}). Cancelling rejects the entire order — if you want to collect cash instead, keep the order and use "Switch to Cash".
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
              {ORDER_REJECT_PRESETS.map((reason) => (
                <label key={reason} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  border: selectedOrderRejectReason === reason ? '2px solid #EF4444' : '1px solid #E2E8F0',
                  background: selectedOrderRejectReason === reason ? '#FEF2F2' : '#FFFFFF',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: '#1E293B'
                }}>
                  <input
                    type="radio"
                    name="order_reject_reason"
                    checked={selectedOrderRejectReason === reason}
                    onChange={() => setSelectedOrderRejectReason(reason)}
                    style={{ accentColor: '#EF4444' }}
                  />
                  <span>{reason}</span>
                </label>
              ))}
              {selectedOrderRejectReason === 'Other' && (
                <input
                  type="text"
                  placeholder="Enter reason for customer..."
                  value={customOrderRejectReason}
                  onChange={(e) => setCustomOrderRejectReason(e.target.value)}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '1rem',
                    marginTop: '2px',
                    width: '100%',
                    boxSizing: 'border-box'
                  }}
                />
              )}
            </div>

            <div className="orders-reject-actions" style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setRejectOrderModal(null)}
                style={{
                  padding: '10px 16px',
                  borderRadius: '10px',
                  background: '#F1F5F9',
                  border: 'none',
                  color: '#475569',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleConfirmOrderReject}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  background: '#DC2626',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Confirm Reject / Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {hotelCheckoutModalRoom && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !hotelCheckoutLoading && setHotelCheckoutModalRoom(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.58)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1300
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '380px',
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '20px',
              boxShadow: '0 20px 50px rgba(15,23,42,0.22)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}
          >
            <div style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A' }}>
              🏨 Room {hotelCheckoutModalRoom.roomNumber} Check-Out
            </div>
            <div style={{ fontSize: '0.8rem', color: '#475569', lineHeight: 1.45 }}>
              Settles <strong>{hotelCheckoutModalRoom.activeOrders.length}</strong> active order(s) (Total:{' '}
              <strong>
                {currencySymbol}
                {hotelCheckoutModalRoom.activeOrders
                  .reduce((s, o) => s + Number(o.grand_total_amount || o.total_amount || 0), 0)
                  .toFixed(0)}
              </strong>
              ) and resets Room {hotelCheckoutModalRoom.roomNumber} for the next guest.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {[
                { id: 'cash', label: '💵 Cash' },
                { id: 'upi', label: '📲 UPI' },
                { id: 'card', label: '💳 Card' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={hotelCheckoutLoading}
                  onClick={() => handleConfirmHotelCheckout(m.id)}
                  style={{
                    padding: '10px 8px',
                    borderRadius: '10px',
                    border: '1px solid #BFDBFE',
                    background: '#EFF6FF',
                    color: '#1D4ED8',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: hotelCheckoutLoading ? 'wait' : 'pointer'
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                  const win = window.open('', '_blank', 'width=420,height=640');
                  if (!win) {
                    alert('Popup blocked by browser. Please allow popups to print receipt.');
                    return;
                  }
                  const activeList = hotelCheckoutModalRoom.activeOrders || [];
                  const totalAmt = activeList.reduce((s, o) => s + Number(o.grand_total_amount || o.total_amount || 0), 0);
                  const rowsHtml = activeList.map((o) => {
                    let items = [];
                    try { items = typeof o.items === 'string' ? JSON.parse(o.items) : (o.items || []); } catch { items = []; }
                    const itemStr = Array.isArray(items) && items.length > 0
                      ? items.map((it) => `${Number(it.quantity || it.qty || 1)}x ${esc(it.name || it.dish_name || 'Item')}`).join(', ')
                      : '';
                    const amt = Number(o.grand_total_amount || o.total_amount || 0).toFixed(2);
                    return `<tr><td style="padding:6px 0;border-bottom:1px dashed #cbd5e1;"><strong>#${esc(o.order_number || o.id)}</strong>${itemStr ? `<div style="font-size:11px;color:#475569;">${itemStr}</div>` : ''}</td><td style="padding:6px 0;text-align:right;border-bottom:1px dashed #cbd5e1;white-space:nowrap;">${esc(currencySymbol)}${amt}</td></tr>`;
                  }).join('');
                  const venueTitle = esc(restaurantInfo?.name || 'Hotel');
                  const venueAddr = restaurantInfo?.address ? `<div style="font-size:11px;color:#475569;">${esc(restaurantInfo.address)}</div>` : '';
                  const venueGst = restaurantInfo?.gstin_number ? `<div style="font-size:11px;color:#475569;">GSTIN: ${esc(restaurantInfo.gstin_number)}</div>` : '';
                  const nowStr = new Date().toLocaleString('en-IN');
                  win.document.write(`<!doctype html><html><head><title>Room ${esc(hotelCheckoutModalRoom.roomNumber)} Receipt</title><style>body{font-family:system-ui,sans-serif;max-width:340px;margin:0 auto;padding:16px;color:#0f172a;}table{width:100%;border-collapse:collapse;font-size:13px;}@media print{button{display:none;}}</style></head><body><div style="text-align:center;margin-bottom:12px;"><h2 style="margin:0;font-size:18px;">${venueTitle}</h2>${venueAddr}${venueGst}<div style="margin-top:6px;font-weight:800;font-size:13px;">Room ${esc(hotelCheckoutModalRoom.roomNumber)} Stay Folio Receipt</div><div style="font-size:11px;color:#64748b;">${esc(nowStr)}</div></div><table>${rowsHtml}<tfoot><tr><td style="padding-top:10px;font-weight:900;font-size:15px;">Total</td><td style="padding-top:10px;text-align:right;font-weight:900;font-size:15px;">${esc(currencySymbol)}${totalAmt.toFixed(2)}</td></tr></tfoot></table><div style="text-align:center;font-size:11px;color:#64748b;margin-top:16px;">Thank you for staying with us!</div><button onclick="window.print()" style="margin-top:14px;width:100%;padding:10px;border:none;border-radius:8px;background:#1d4ed8;color:#fff;font-weight:800;cursor:pointer;">Print Receipt</button></body></html>`);
                  win.document.close();
                }}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                🖨️ Print Receipt
              </button>
              <button
                type="button"
                disabled={hotelCheckoutLoading}
                onClick={() => setHotelCheckoutModalRoom(null)}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                  color: '#475569',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default OrdersView;
