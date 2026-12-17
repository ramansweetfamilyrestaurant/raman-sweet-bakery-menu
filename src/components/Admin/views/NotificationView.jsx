import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Bell, 
  Check, 
  CheckCheck, 
  ShoppingBag, 
  CreditCard, 
  ShieldCheck, 
  Star, 
  Database, 
  AlertTriangle, 
  Info, 
  ArrowLeft, 
  Filter, 
  Clock, 
  Sliders, 
  ChevronRight, 
  X, 
  Volume2, 
  Sparkles, 
  ExternalLink, 
  User, 
  Lock, 
  Tv, 
  Utensils, 
  Settings,
  Flame,
  CheckCircle2
} from 'lucide-react';
import { resolveTenantCapabilities } from '../../../utils/planCapabilities';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { formatOrderLocation, safeParseItems } from '../../../utils/billingHelper';
import { resolveBusinessOrderNumber } from '../../../utils/orderNumberHelper';
import { getCurrencySymbol } from '../../../utils/currencyHelper';
import { ensureAdminPushSubscription } from '../../../utils/pushNotifications';
import { safeStorageGet, safeStorageSet } from '../../../utils/chunkRecovery';

const parseNotifDateSafe = (ts) => {
  if (!ts) return null;
  if (ts instanceof Date) return isNaN(ts.getTime()) ? null : ts;
  let str = String(ts).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(str)) {
    str = str.replace(' ', 'T') + 'Z';
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(str)) {
    str = str + 'Z';
  }
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
};

export default function NotificationView({
  orders = [],
  serviceRequests = [],
  dishes = [],
  restaurantInfo = {},
  settingsForm = {},
  capabilities = {},
  isAudioReady = false,
  token,
  onNavigate,
  onResolveServiceRequest,
  onApprovePresenceRequest,
  onRejectPresenceRequest,
  onBackToDashboard
}) {
  const resolvedCaps = capabilities || resolveTenantCapabilities(restaurantInfo, settingsForm);
  const terminology = getBusinessTerminology(restaurantInfo || settingsForm || {});

  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'orders' | 'payments' | 'system' | 'security'
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState(null);
  const [showPreferencesModal, setShowPreferencesModal] = useState(false);
  const [successToast, setSuccessToast] = useState('');
  const [processingActionId, setProcessingActionId] = useState(null);
  const toastTimerRef = useRef(null);

  const showTimedToast = (msg) => {
    setSuccessToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setSuccessToast('');
      toastTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!selectedNotif && !showPreferencesModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (selectedNotif) setSelectedNotif(null);
      else if (showPreferencesModal) setShowPreferencesModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNotif, showPreferencesModal]);

  // Notification Preferences State (Persisted in safeStorage)
  const readNotifPref = (key, fallback = true) => {
    try {
      const raw = safeStorageGet('touchqr_notif_prefs_v1', null, 'local');
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return typeof parsed[key] === 'boolean' ? parsed[key] : fallback;
    } catch {
      return fallback;
    }
  };
  const [prefOrderAlerts, setPrefOrderAlerts] = useState(() => readNotifPref('orderAlerts', true));
  const [prefPaymentAlerts, setPrefPaymentAlerts] = useState(() => readNotifPref('paymentAlerts', true));
  const [prefSecurityAlerts, setPrefSecurityAlerts] = useState(() => readNotifPref('securityAlerts', true));
  const [prefSystemAlerts, setPrefSystemAlerts] = useState(() => readNotifPref('systemAlerts', true));
  useEffect(() => {
    try {
      safeStorageSet('touchqr_notif_prefs_v1', JSON.stringify({
        orderAlerts: prefOrderAlerts,
        paymentAlerts: prefPaymentAlerts,
        securityAlerts: prefSecurityAlerts,
        systemAlerts: prefSystemAlerts
      }), 'local');
    } catch { }
  }, [prefOrderAlerts, prefPaymentAlerts, prefSecurityAlerts, prefSystemAlerts]);
  const [prefPushEnabled, setPrefPushEnabled] = useState(() => {
    return typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted';
  });

  // Calculate Real Event Data
  const pendingOrders = useMemo(() => {
    return orders.filter(o => o.status === 'pending' || o.status === 'ordered');
  }, [orders]);

  const soldOutDishes = useMemo(() => {
    return (dishes || []).filter(d => d.available === false || d.available === 0);
  }, [dishes]);

  const pendingCalls = useMemo(() => {
    return (serviceRequests || []).filter(s => s.status === 'pending');
  }, [serviceRequests]);

  const readStorageKey = `touchqr_notif_read_${restaurantInfo?.slug || 'default'}`;
  const [readIds, setReadIds] = useState(() => {
    try {
      const raw = safeStorageGet(readStorageKey, '[]', 'local');
      const arr = JSON.parse(raw || '[]');
      return new Set(Array.isArray(arr) ? arr.slice(-100) : []);
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      const raw = safeStorageGet(readStorageKey, '[]', 'local');
      const arr = JSON.parse(raw || '[]');
      setReadIds(new Set(Array.isArray(arr) ? arr.slice(-100) : []));
    } catch {
      setReadIds(new Set());
    }
  }, [readStorageKey]);

  const persistReadIds = (nextSet) => {
    try {
      safeStorageSet(readStorageKey, JSON.stringify(Array.from(nextSet).slice(-100)), 'local');
    } catch { }
  };

  const formatRelTime = (ts) => {
    const d = parseNotifDateSafe(ts);
    if (!d) return 'Just now';
    const ms = Math.max(0, Date.now() - d.getTime());
    if (ms < 60000) return 'Just now';
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
  };

  // Reactive Notifications Feed computed from live orders, calls, and catalog state
  const notifications = useMemo(() => {
    const list = [];
    const curSym = getCurrencySymbol(restaurantInfo?.currency_symbol ?? settingsForm?.currency_symbol);

    // 1. Live Pending Orders (Urgent / Reactive)
    if (prefOrderAlerts) {
      if (pendingOrders.length > 0) {
        pendingOrders.slice(0, 10).forEach((ord, idx) => {
          const parsedOrdItems = safeParseItems(ord.items);
          const itemQtySum = parsedOrdItems.reduce((acc, it) => acc + (Number(it.quantity || it.qty) || 1), 0);
          const ordNum = resolveBusinessOrderNumber(ord);
          const nid = `notif-order-${ord.id || idx}`;
          list.push({
            id: nid,
            type: 'orders',
            priority: 'urgent',
            title: `New Order No: ${ordNum || ord.id} • ${formatOrderLocation(ord, restaurantInfo)}`,
            description: `${itemQtySum || parsedOrdItems.length} item${(itemQtySum || parsedOrdItems.length) === 1 ? '' : 's'} · ${curSym}${Math.round(Number(ord.total_amount) || 0)}`,
            timestamp: formatRelTime(ord.created_at),
            group: 'today',
            read: readIds.has(nid),
            source: 'Live Orders',
            actionLabel: 'Open Order',
            actionTab: 'orders',
            orderData: ord
          });
        });
      } else {
        const nid = 'notif-order-recent';
        list.push({
          id: nid,
          type: 'orders',
          priority: 'normal',
          title: 'Order Feed Operational',
          description: `All live orders processed and synchronized with ${terminology.serviceStation?.toLowerCase() || 'kitchen'}.`,
          timestamp: 'Live',
          group: 'today',
          read: true,
          source: 'Live Orders',
          actionLabel: 'Open Orders',
          actionTab: 'orders'
        });
      }

      // 2. Service Requests & Presence Verifications (Urgent / Important)
      pendingCalls.slice(0, 5).forEach((call) => {
        const isPresence = call.request_type === 'presence_verification';
        const nid = `notif-call-${call.id}`;
        const locText = formatOrderLocation(call, restaurantInfo);
        list.push({
          id: nid,
          type: 'orders',
          priority: isPresence ? 'urgent' : 'important',
          title: isPresence
            ? `Presence Verification Pending · ${locText}`
            : `${terminology.callStaffLabel || 'Staff Service'} Call · ${locText}`,
          description: isPresence
            ? (call.note || 'Customer requested staff confirmation at table/room.')
            : `Customer requested: ${call.request_type || 'Staff Assistance'}${call.note ? ` — ${call.note}` : ''}.`,
          timestamp: formatRelTime(call.created_at),
          group: 'today',
          read: readIds.has(nid),
          source: isPresence ? 'Presence Guard' : `${terminology.spaceSingular || 'Guest'} Service`,
          actionLabel: isPresence ? 'Approve Presence' : 'Resolve Call',
          actionTab: 'service-requests',
          serviceCallData: call
        });
      });
    }

    // 3. Billing & Subscription Notifications
    if (prefPaymentAlerts) {
      const cleanTier = String(restaurantInfo?.plan_tier || 'Pro').replace(/_/g, ' ').toUpperCase();
      const rawPlanName = restaurantInfo?.plan_name || `${cleanTier} Plan`;
      const rawSubStatus = String(restaurantInfo?.subscription_status || resolvedCaps?.subscription_status || 'active').toLowerCase();
      const statusLabel = resolvedCaps?.is_complimentary || resolvedCaps?.is_vip
        ? 'VIP Complimentary'
        : rawSubStatus === 'trialing'
          ? 'Trial Active'
          : rawSubStatus === 'suspended' || restaurantInfo?.active === false || restaurantInfo?.active === 0
            ? 'Suspended'
            : 'Active';
      const billId = 'notif-bill-1';
      list.push({
        id: billId,
        type: 'payments',
        priority: rawSubStatus === 'suspended' ? 'urgent' : 'normal',
        title: `Subscription ${statusLabel} (${rawPlanName})`,
        description: rawSubStatus === 'suspended'
          ? 'Your TouchQR account requires billing attention to keep ordering active.'
          : 'Your TouchQR business license is verified with automated protections.',
        timestamp: statusLabel,
        group: 'today',
        read: readIds.has(billId),
        source: 'TouchQR Billing',
        actionLabel: 'View Billing',
        actionTab: 'settings',
        actionDrawer: 'subscription'
      });
    }

    // 4. Menu Availability Notifications
    if (prefSystemAlerts && soldOutDishes.length > 0) {
      const dishNames = soldOutDishes.slice(0, 2).map(d => d.name).join(', ');
      const menuId = `notif-menu-soldout-${soldOutDishes.length}`;
      list.push({
        id: menuId,
        type: 'system',
        priority: 'important',
        title: `${soldOutDishes.length} ${soldOutDishes.length > 1 ? (terminology.itemPlural || 'Items') : (terminology.itemSingular || 'Item')} Marked Sold Out`,
        description: `Items currently unavailable for customers: ${dishNames}${soldOutDishes.length > 2 ? ' and others' : ''}.`,
        timestamp: 'Live Catalog',
        group: 'today',
        read: readIds.has(menuId),
        source: 'Menu Catalog',
        actionLabel: 'Manage Menu',
        actionTab: 'dishes'
      });
    }

    // 5. Security Notification
    if (prefSecurityAlerts) {
      const isKdsPinSet = Boolean(
        restaurantInfo?.kds_pin_configured ||
        settingsForm?.kds_pin_configured ||
        restaurantInfo?.kds_pin ||
        settingsForm?.kds_pin
      );
      list.push({
        id: 'notif-sec-1',
        type: 'security',
        priority: 'normal',
        title: 'Admin Session Verified',
        description: isKdsPinSet
          ? 'Verified session active. Your credentials and KDS PIN are protected.'
          : 'Verified session active. Admin credentials are protected; set a 4-digit KDS PIN for extra kitchen security.',
        timestamp: 'Security',
        group: 'earlier',
        read: true,
        source: 'Security Center',
        actionLabel: 'Review Security',
        actionTab: 'settings',
        actionDrawer: 'security'
      });
    }

    return list;
  }, [pendingOrders, pendingCalls, soldOutDishes, restaurantInfo, settingsForm, resolvedCaps, terminology, readIds, prefOrderAlerts, prefPaymentAlerts, prefSystemAlerts, prefSecurityAlerts]);

  // Filtered Notifications
  const filteredNotifs = useMemo(() => {
    return notifications.filter(n => {
      if (activeFilter !== 'all' && n.type !== activeFilter) return false;
      if (unreadOnly && n.read) return false;
      return true;
    });
  }, [notifications, activeFilter, unreadOnly]);

  // Counts for Header Summary
  const unreadCount = useMemo(() => notifications.filter(n => !n.read).length, [notifications]);
  const urgentCount = useMemo(() => notifications.filter(n => n.priority === 'urgent' && !n.read).length, [notifications]);
  const todayCount = useMemo(() => notifications.filter(n => n.group === 'today').length, [notifications]);

  const handleMarkAllRead = () => {
    const nextSet = new Set(notifications.map(n => n.id));
    setReadIds(nextSet);
    persistReadIds(nextSet);
    showTimedToast('✓ All notifications marked as read');
  };

  const handleMarkSingleRead = (id) => {
    setReadIds(prev => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persistReadIds(next);
      return next;
    });
  };

  const handleActionClick = async (notif, e) => {
    if (e) e.stopPropagation();
    handleMarkSingleRead(notif.id);

    const call = notif.serviceCallData;
    if (call && call.id && notif.actionLabel === 'Resolve Call' && onResolveServiceRequest) {
      setProcessingActionId(call.id);
      try {
        await onResolveServiceRequest(call.id);
        showTimedToast('✓ Service call resolved');
      } catch (err) {
        showTimedToast(`⚠️ ${err?.message || 'Failed to resolve call'}`);
      } finally {
        setProcessingActionId(null);
      }
      return;
    }
    if (call && call.id && notif.actionLabel === 'Approve Presence' && onApprovePresenceRequest) {
      setProcessingActionId(call.id);
      try {
        await onApprovePresenceRequest(call.id);
        showTimedToast('✓ Presence approved');
      } catch (err) {
        showTimedToast(`⚠️ ${err?.message || 'Failed to approve presence'}`);
      } finally {
        setProcessingActionId(null);
      }
      return;
    }

    if (notif.actionTab && onNavigate) {
      onNavigate(notif.actionTab, notif.actionDrawer || null);
    }
  };

  const handleRequestPush = async () => {
    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        const ok = token ? await ensureAdminPushSubscription(token) : false;
        setPrefPushEnabled(true);
        showTimedToast(ok || !token ? '🔔 Browser push notifications are enabled!' : '⚠️ Push permission granted, but subscription sync failed.');
        return;
      }
      if (Notification.permission === 'denied') {
        setPrefPushEnabled(false);
        showTimedToast('⚠️ Push notifications are blocked in browser permissions.');
        return;
      }
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          setPrefPushEnabled(true);
          const ok = token ? await ensureAdminPushSubscription(token) : false;
          showTimedToast(ok || !token ? '🔔 Browser push notifications enabled!' : '⚠️ Permission granted, but push sync failed. Retry shortly.');
        } else {
          setPrefPushEnabled(false);
          showTimedToast('Push notifications were not granted.');
        }
      } catch (err) {
        console.warn('Push request error:', err);
      }
    } else {
      showTimedToast('Push notifications are not supported on this device/browser.');
    }
  };

  const renderPriorityBadge = (priority) => {
    if (priority === 'urgent') {
      return (
        <span style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 8px',
          borderRadius: '6px',
          background: '#FEE2E2',
          color: '#DC2626',
          fontSize: '0.68rem',
          fontWeight: 900,
          border: '1px solid #FECACA'
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#DC2626' }} />
          URGENT
        </span>
      );
    }
    if (priority === 'important') {
      return (
        <span style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 8px',
          borderRadius: '6px',
          background: '#FEF3C7',
          color: '#D97706',
          fontSize: '0.68rem',
          fontWeight: 800,
          border: '1px solid #FDE68A'
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#D97706' }} />
          IMPORTANT
        </span>
      );
    }
    return (
      <span style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '6px',
        background: '#ECFDF5',
        color: '#059669',
        fontSize: '0.68rem',
        fontWeight: 800,
        border: '1px solid #A7F3D0'
      }}>
        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
        NORMAL
      </span>
    );
  };

  const renderTypeIcon = (type) => {
    switch (type) {
      case 'orders':
        return <ShoppingBag size={18} color="#EA580C" />;
      case 'payments':
        return <CreditCard size={18} color="#059669" />;
      case 'security':
        return <ShieldCheck size={18} color="#DC2626" />;
      case 'reviews':
        return <Star size={18} color="#D97706" />;
      case 'system':
      default:
        return <Database size={18} color="#064E3B" />;
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
      maxWidth: '1320px',
      margin: '0 auto',
      width: '100%',
      boxSizing: 'border-box',
      paddingBottom: '120px',
      overflowX: 'hidden',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      {/* Page Responsive Layout Styles */}
      <style>{`
        .notif-page-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr);
          gap: 16px;
          align-items: flex-start;
          width: 100%;
          box-sizing: border-box;
        }
        .notif-metrics-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          width: 100%;
          box-sizing: border-box;
        }
        .notif-metric-card {
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid #EAE5DF;
          padding: 12px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          min-width: 0;
          box-sizing: border-box;
        }
        .notif-metric-icon {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .notif-filter-btn {
          padding: 6px 14px;
          border-radius: 20px;
          font-size: 0.76rem;
          font-weight: 800;
          cursor: pointer;
          border: 1px solid #EAE5DF;
          background: #FAF8F5;
          color: #64748B;
          transition: all 0.15s ease;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .notif-filter-btn.active {
          background: #064E3B;
          color: #FFFFFF;
          border-color: #064E3B;
          box-shadow: 0 2px 6px rgba(6, 78, 59, 0.20);
        }
        .notif-row-card {
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid #EAE5DF;
          padding: 14px 16px;
          display: flex;
          align-items: flex-start;
          gap: 14px;
          cursor: pointer;
          position: relative;
          transition: all 0.15s ease;
          box-sizing: border-box;
          width: 100%;
          min-width: 0;
          overflow: hidden;
        }
        .notif-row-card:hover {
          border-color: #CBD5E1 !important;
          box-shadow: 0 4px 12px rgba(0,0,0,0.03) !important;
        }
        .notif-header-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #EAE5DF;
          padding: 16px 20px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          box-sizing: border-box;
          width: 100%;
          flex-wrap: wrap;
          gap: 12px;
        }
        .notif-header-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        @media (max-width: 960px) {
          .notif-page-grid {
            grid-template-columns: 100% !important;
            gap: 14px !important;
          }
        }
        @media (max-width: 640px) {
          .notif-header-container {
            padding: 12px 14px !important;
            gap: 10px !important;
          }
          .notif-header-actions {
            width: 100% !important;
            justify-content: space-between !important;
          }
          .notif-metrics-grid {
            gap: 8px !important;
          }
          .notif-metric-card {
            padding: 10px 8px !important;
          }
          .notif-metric-icon {
            display: none !important;
          }
          .notif-row-card {
            padding: 12px !important;
            gap: 10px !important;
          }
        }
        @media (max-width: 380px) {
          .notif-metrics-grid {
            gap: 6px !important;
          }
          .notif-metric-card {
            padding: 8px 6px !important;
          }
        }
      `}</style>

      {/* Global Success Toast */}
      {successToast && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '14px',
          fontSize: '0.82rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#ECFDF5',
          color: '#059669',
          border: '1px solid #A7F3D0'
        }}>
          <span>{successToast}</span>
          <button
            type="button"
            aria-label="Dismiss notification toast"
            onClick={() => setSuccessToast('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* =========================================================================
          1. MASTER PAGE HEADER
         ========================================================================= */}
      <div className="notif-header-container">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
          {onBackToDashboard && (
            <button
              type="button"
              onClick={onBackToDashboard}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '8px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.76rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: '1.12rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <Bell size={17} color="#064E3B" style={{ flexShrink: 0 }} />
              <span>Notifications & Alerts</span>
            </h2>
            <p style={{ fontSize: '0.72rem', color: '#64748B', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Stay updated on orders, payments, and system operations.
            </p>
          </div>
        </div>

        <div className="notif-header-actions">
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0}
            style={{
              height: '34px',
              padding: '0 12px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: unreadCount > 0 ? '#0F172A' : '#94A3B8',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: unreadCount > 0 ? 'pointer' : 'default',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              flexShrink: 0
            }}
          >
            <CheckCheck size={14} color={unreadCount > 0 ? '#059669' : '#94A3B8'} />
            <span>Mark all read</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPreferencesModal(true)}
            style={{
              height: '34px',
              padding: '0 12px',
              borderRadius: '8px',
              border: 'none',
              background: '#064E3B',
              color: '#FFFFFF',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              flexShrink: 0
            }}
          >
            <Sliders size={14} />
            <span>Preferences</span>
          </button>
        </div>
      </div>

      {/* =========================================================================
          2. COMPACT SUMMARY PILLS (Unread, Urgent, Today)
         ========================================================================= */}
      <div className="notif-metrics-grid">
        <div className="notif-metric-card">
          <div style={{ minWidth: 0 }}>
            <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
              Unread
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0F172A', marginTop: '1px' }}>
              {unreadCount}
            </div>
          </div>
          <div className="notif-metric-icon" style={{ background: '#F1F5F9', color: '#0F172A' }}>
            <Bell size={16} />
          </div>
        </div>

        <div className="notif-metric-card">
          <div style={{ minWidth: 0 }}>
            <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#DC2626', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
              Urgent
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#DC2626', marginTop: '1px' }}>
              {urgentCount}
            </div>
          </div>
          <div className="notif-metric-icon" style={{ background: '#FEE2E2', color: '#DC2626' }}>
            <AlertTriangle size={16} />
          </div>
        </div>

        <div className="notif-metric-card">
          <div style={{ minWidth: 0 }}>
            <span style={{ fontSize: '0.64rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
              Today
            </span>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#059669', marginTop: '1px' }}>
              {todayCount}
            </div>
          </div>
          <div className="notif-metric-icon" style={{ background: '#ECFDF5', color: '#059669' }}>
            <Clock size={16} />
          </div>
        </div>
      </div>

      {/* =========================================================================
          3. FILTER BAR & SEGMENTED CONTROLS
         ========================================================================= */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '14px',
        border: '1px solid #EAE5DF',
        padding: '12px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px'
      }}>
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
          {[
            { id: 'all', label: 'All' },
            { id: 'orders', label: 'Orders' },
            { id: 'payments', label: 'Payments' },
            { id: 'system', label: 'System' },
            { id: 'security', label: 'Security' }
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id)}
              className={`notif-filter-btn ${activeFilter === f.id ? 'active' : ''}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 800, color: '#475569', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
            style={{ width: '16px', height: '16px', accentColor: '#064E3B', cursor: 'pointer' }}
          />
          <span>Unread only</span>
        </label>
      </div>

      {/* =========================================================================
          4. MAIN TWO-COLUMN WORKSPACE
         ========================================================================= */}
      <div className="notif-page-grid">
        
        {/* LEFT / MAIN NOTIFICATION FEED */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {filteredNotifs.length === 0 ? (
            /* EMPTY STATE */
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #EAE5DF',
              padding: '40px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px'
            }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CheckCircle2 size={24} />
              </div>
              <strong style={{ fontSize: '1.05rem', color: '#0F172A', fontWeight: 900 }}>
                You're all caught up 🎉
              </strong>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B', maxWidth: '380px', lineHeight: 1.45 }}>
                No new alerts right now. Your live orders, billing, and system operations are running smoothly.
              </p>
            </div>
          ) : (
            /* CHRONOLOGICAL GROUPED NOTIFICATION LIST */
            ['today', 'yesterday', 'earlier'].map(grpKey => {
              const grpItems = filteredNotifs.filter(n => n.group === grpKey);
              if (grpItems.length === 0) return null;

              const grpTitle = grpKey === 'today' ? 'Today' : grpKey === 'yesterday' ? 'Yesterday' : 'Earlier This Week';

              return (
                <div key={grpKey} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', paddingLeft: '4px' }}>
                    {grpTitle}
                  </span>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {grpItems.map(notif => {
                      const isUnread = !notif.read;

                      return (
                        <div
                          key={notif.id}
                          role="button"
                          tabIndex={0}
                          className="notif-row-card"
                          onClick={() => {
                            handleMarkSingleRead(notif.id);
                            setSelectedNotif(notif);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleMarkSingleRead(notif.id);
                              setSelectedNotif(notif);
                            }
                          }}
                          style={{
                            background: isUnread ? '#FDFBF7' : '#FFFFFF',
                            borderRadius: '14px',
                            border: isUnread ? '1.5px solid #FDE68A' : '1px solid #EAE5DF',
                            padding: '14px 16px',
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '14px',
                            cursor: 'pointer',
                            position: 'relative'
                          }}
                        >
                          {/* Left Icon */}
                          <div style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '10px',
                            background: isUnread ? '#FEF3C7' : '#F1F5F9',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                          }}>
                            {renderTypeIcon(notif.type)}
                          </div>

                          {/* Content Body */}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingRight: isUnread ? '16px' : '0', marginBottom: '2px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: isUnread ? 900 : 700 }}>
                                  {notif.title}
                                </strong>
                                {renderPriorityBadge(notif.priority)}
                              </div>
                              <span style={{ fontSize: '0.68rem', color: '#94A3B8', fontWeight: 600, flexShrink: 0 }}>
                                {notif.timestamp}
                              </span>
                            </div>

                            <p style={{ margin: '2px 0 8px', fontSize: '0.78rem', color: isUnread ? '#1E293B' : '#64748B', lineHeight: 1.45 }}>
                              {notif.description}
                            </p>

                            {/* Bottom Metadata & Action Row */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                              <span style={{ fontSize: '0.68rem', color: '#94A3B8', fontWeight: 600 }}>
                                Source: {notif.source}
                              </span>

                              <div style={{ display: 'flex', gap: '6px' }}>
                                {notif.serviceCallData?.request_type === 'presence_verification' && onRejectPresenceRequest && (
                                  <button
                                    type="button"
                                    disabled={processingActionId === notif.serviceCallData.id}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      setProcessingActionId(notif.serviceCallData.id);
                                      try {
                                        await onRejectPresenceRequest(notif.serviceCallData.id);
                                        showTimedToast('Presence request rejected');
                                      } catch (err) {
                                        showTimedToast(`⚠️ ${err?.message || 'Failed to reject'}`);
                                      } finally {
                                        setProcessingActionId(null);
                                      }
                                    }}
                                    style={{
                                      padding: '4px 10px',
                                      borderRadius: '8px',
                                      border: '1px solid #FECACA',
                                      background: '#FEF2F2',
                                      color: '#B91C1C',
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      cursor: processingActionId === notif.serviceCallData.id ? 'wait' : 'pointer',
                                      opacity: processingActionId === notif.serviceCallData.id ? 0.65 : 1
                                    }}
                                  >
                                    Reject
                                  </button>
                                )}
                                {notif.actionLabel && (
                                  <button
                                    type="button"
                                    disabled={notif.serviceCallData?.id && processingActionId === notif.serviceCallData.id}
                                    onClick={(e) => handleActionClick(notif, e)}
                                    style={{
                                      padding: '4px 10px',
                                      borderRadius: '8px',
                                      border: 'none',
                                      background: notif.priority === 'urgent' ? '#DC2626' : '#064E3B',
                                      color: '#FFFFFF',
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      cursor: notif.serviceCallData?.id && processingActionId === notif.serviceCallData.id ? 'wait' : 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      opacity: notif.serviceCallData?.id && processingActionId === notif.serviceCallData.id ? 0.65 : 1
                                    }}
                                  >
                                    <span>{notif.serviceCallData?.id && processingActionId === notif.serviceCallData.id ? 'Processing...' : notif.actionLabel}</span>
                                    <ChevronRight size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Unread Indicator Dot */}
                          {isUnread && (
                            <span style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              background: notif.priority === 'urgent' ? '#DC2626' : '#D97706',
                              position: 'absolute',
                              top: '14px',
                              right: '14px'
                            }} />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* RIGHT SIDEBAR (Desktop / Tablet) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          
          {/* Quick Priority Summary Card */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A' }}>
              Alerts Overview
            </strong>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.76rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid #F1F5F9' }}>
                <span style={{ color: '#64748B' }}>🔴 Urgent Attention:</span>
                <strong style={{ color: '#DC2626' }}>{urgentCount} item{urgentCount !== 1 ? 's' : ''}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid #F1F5F9' }}>
                <span style={{ color: '#64748B' }}>🟡 Important Alerts:</span>
                <strong style={{ color: '#D97706' }}>
                  {notifications.filter(n => n.priority === 'important').length} items
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B' }}>🟢 Normal Operational:</span>
                <strong style={{ color: '#059669' }}>
                  {notifications.filter(n => n.priority === 'normal').length} items
                </strong>
              </div>
            </div>
          </div>

          {/* Quick Notification Channels Status */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Volume2 size={16} color="#064E3B" />
              <span>Alert Channels</span>
            </strong>

            {(() => {
              const alarmEnabled = settingsForm?.order_alarm_enabled !== false && settingsForm?.order_alarm_enabled !== 0 && settingsForm?.order_alarm_enabled !== '0';
              const autoPrintEnabled = Boolean(settingsForm?.auto_print_kot || settingsForm?.auto_print_bill || restaurantInfo?.auto_print_kot || restaurantInfo?.auto_print_bill);
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.74rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#334155' }}>🔊 Audio Chimes:</span>
                    <span style={{ color: !alarmEnabled ? '#64748B' : isAudioReady ? '#059669' : '#D97706', fontWeight: 800 }}>
                      {!alarmEnabled ? 'Muted in Setup' : isAudioReady ? 'Active' : 'Tap Sound Banner'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#334155' }}>🔔 Browser Push:</span>
                    <span style={{ color: prefPushEnabled ? '#059669' : '#D97706', fontWeight: 800 }}>
                      {prefPushEnabled ? 'Granted' : 'Default / Not Granted'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#334155' }}>🖨️ Thermal Auto-Print:</span>
                    <span style={{ color: autoPrintEnabled ? '#059669' : '#64748B', fontWeight: 800 }}>
                      {autoPrintEnabled ? 'Auto-Print Enabled' : 'Manual Print'}
                    </span>
                  </div>
                </div>
              );
            })()}

            {!prefPushEnabled && (
              <button
                type="button"
                onClick={handleRequestPush}
                style={{
                  marginTop: '4px',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  background: '#F8FAFC',
                  color: '#0F172A',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Enable Browser Push Notifications
              </button>
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          5. FOCUSED NOTIFICATION DETAIL MODAL
         ========================================================================= */}
      {selectedNotif && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Notification Details"
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedNotif(null); }}
          style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '480px',
            width: '100%',
            maxHeight: '90dvh',
            overflowY: 'auto',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#FAF8F5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {renderTypeIcon(selectedNotif.type)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0F172A' }}>
                    {selectedNotif.title}
                  </h3>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    {selectedNotif.timestamp} · Source: {selectedNotif.source}
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close notification details"
                onClick={() => setSelectedNotif(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', flexShrink: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#FAF8F5', border: '1px solid #EAE5DF', fontSize: '0.80rem', color: '#334155', lineHeight: 1.5 }}>
              {selectedNotif.description}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {renderPriorityBadge(selectedNotif.priority)}
              <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Category: {selectedNotif.type.toUpperCase()}</span>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setSelectedNotif(null)}
                style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
              >
                Close
              </button>

              {selectedNotif.actionLabel && (
                <button
                  type="button"
                  onClick={async () => {
                    const target = selectedNotif;
                    setSelectedNotif(null);
                    await handleActionClick(target);
                  }}
                  style={{ flex: 1.4, height: '38px', borderRadius: '10px', border: 'none', background: '#064E3B', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                >
                  {selectedNotif.actionLabel} →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          6. NOTIFICATION PREFERENCES MODAL
         ========================================================================= */}
      {showPreferencesModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Notification Preferences"
          onClick={(e) => { if (e.target === e.currentTarget) setShowPreferencesModal(false); }}
          style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '480px',
            width: '100%',
            maxHeight: '90dvh',
            overflowY: 'auto',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', borderBottom: '1px solid #EAE5DF', paddingBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Notification Preferences
                </h3>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Configure what alerts you receive in real time
                </span>
              </div>
              <button
                type="button"
                aria-label="Close notification preferences"
                onClick={() => setShowPreferencesModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>Order Alerts</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Real-time chimes and banners on incoming orders</span>
                </div>
                <input
                  type="checkbox"
                  checked={prefOrderAlerts}
                  onChange={(e) => setPrefOrderAlerts(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>Payment & Billing Alerts</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Subscription renewals and invoice notices</span>
                </div>
                <input
                  type="checkbox"
                  checked={prefPaymentAlerts}
                  onChange={(e) => setPrefPaymentAlerts(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>Security Alerts</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>New device logins and credential modifications</span>
                </div>
                <input
                  type="checkbox"
                  checked={prefSecurityAlerts}
                  onChange={(e) => setPrefSecurityAlerts(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>System & Health Updates</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Database maintenance and system optimization notes</span>
                </div>
                <input
                  type="checkbox"
                  checked={prefSystemAlerts}
                  onChange={(e) => setPrefSystemAlerts(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setShowPreferencesModal(false)}
                style={{ width: '100%', height: '38px', borderRadius: '10px', border: 'none', background: '#064E3B', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
