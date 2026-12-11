import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Clock, 
  Maximize2, 
  Minimize2, 
  CheckCircle2, 
  Flame, 
  Bell, 
  BellRing, 
  UtensilsCrossed, 
  AlertTriangle,
  Check,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Layers,
  ChevronDown,
  ChevronUp,
  Filter,
  Eye,
  Tv,
  CheckSquare,
  Square,
  AlertCircle,
  ExternalLink,
  Printer
} from 'lucide-react';
import { playKdsChime, unlockNotificationSound } from '../../../utils/soundManager';
import { filterActiveKitchenOrders } from '../../../utils/kdsQueueFilter';
import { parseKdsTimestampMs, getKdsSoundPreference, setKdsSoundPreference } from '../../../utils/kdsHelpers';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { resolveBusinessOrderNumber, resolveTakeawayToken } from '../../../utils/orderNumberHelper';
import { safeStorageGet } from '../../../utils/chunkRecovery';
import { fireCinemaIntervalBatch } from '../../../api/client';
import { parseCinemaSeatLocation, isIntervalOrder } from '../../../utils/cinemaOrderHelpers';
import CinemaKdsBar from './CinemaKdsBar';

export default function KdsDisplayView({
  orders = [],
  onUpdateStatus,
  restaurantInfo = {},
  kdsEnabled = true,
  token = null,
  onRefreshOrders = null,
  onPrintKot = null,
  intervalRushEnabled = true
}) {
  const terminology = getBusinessTerminology(restaurantInfo || {});
  const isCinemaKds = terminology.serviceModel === 'cinema';
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [soundEnabled, setSoundEnabled] = useState(() => {
    const slug = restaurantInfo?.slug ? String(restaurantInfo.slug).trim().toLowerCase() : '';
    if (!slug) return true;
    return getKdsSoundPreference(slug) !== 'muted';
  });
  const [checkedItemsMap, setCheckedItemsMap] = useState({}); // { `${orderId}_${itemIdx}`: boolean }
  const [showPrepSummary, setShowPrepSummary] = useState(true);
  const [selectedFilter, setSelectedFilter] = useState('all'); // 'all' | 'rush' | 'fresh'
  const [selectedCinemaScreen, setSelectedCinemaScreen] = useState('all');
  const [selectedDeliverySlot, setSelectedDeliverySlot] = useState('all');
  const [firingIntervalBatch, setFiringIntervalBatch] = useState(false);
  const [recentlyCompleted, setRecentlyCompleted] = useState([]);
  const [showCompletedDrawer, setShowCompletedDrawer] = useState(false);
  const [completingIds, setCompletingIds] = useState([]);
  const [recallingIds, setRecallingIds] = useState([]);
  const [actionError, setActionError] = useState('');

  const hasInitializedQueueRef = useRef(false);
  const prevOrderIdsRef = useRef(new Set());
  const isMountedRef = useRef(true);
  const errorTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const slug = restaurantInfo?.slug ? String(restaurantInfo.slug).trim().toLowerCase() : '';
    if (slug) {
      setSoundEnabled(getKdsSoundPreference(slug) !== 'muted');
    }
  }, [restaurantInfo?.slug]);

  const showTransientError = (msg) => {
    if (!isMountedRef.current) return;
    setActionError(msg);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => {
      errorTimerRef.current = null;
      if (isMountedRef.current) setActionError('');
    }, 5000);
  };

  // Live Clock Updater (1s)
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Filter active running kitchen tickets using shared pure queue filter
  const activeKitchenOrders = useMemo(() => {
    return filterActiveKitchenOrders(orders);
  }, [orders]);

  // Play audio chime when a new ticket arrives in kitchen (including 0 -> 1 transitions)
  useEffect(() => {
    const nextIds = new Set(activeKitchenOrders.map(o => String(o.id)));
    if (hasInitializedQueueRef.current && soundEnabled) {
      const hasNewTicket = activeKitchenOrders.some(o => !prevOrderIdsRef.current.has(String(o.id)));
      if (hasNewTicket) {
        try {
          playKdsChime();
        } catch (e) {
          console.warn('KDS chime notice:', e);
        }
      }
    }
    hasInitializedQueueRef.current = true;
    prevOrderIdsRef.current = nextIds;
  }, [activeKitchenOrders, soundEnabled]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
      }
    }
  };

  // Helper to calculate elapsed time in minutes (UTC-safe for SQLite/ISO strings)
  const getElapsedMins = (createdAt) => {
    const created = parseKdsTimestampMs(createdAt);
    if (!created) return 0;
    const diffMs = currentTime.getTime() - created;
    return Math.max(0, Math.floor(diffMs / 60000));
  };

  // Safe item parser helper
  const parseItems = (items) => {
    if (!items) return [];
    if (Array.isArray(items)) return items;
    if (typeof items === 'string') {
      try { return JSON.parse(items); } catch { return []; }
    }
    return [];
  };

  // Item Checkoff toggle
  const toggleItemCheck = (orderId, idx) => {
    const key = `${orderId}_${idx}`;
    setCheckedItemsMap(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Preserve active kitchen status (and keep settled paid POS dine-in tickets on 'accepted' so they remain queue-eligible)
  const resolvePreservedKdsStatus = (order) => {
    const raw = String(order?.status || '').trim().toLowerCase();
    const isSettled = order?.is_settled === 1 || order?.is_settled === true || order?.is_settled === '1';
    const isTakeawayOrToken = Boolean(
      order?.order_type === 'takeaway' ||
      order?.token_display ||
      order?.token_number ||
      String(order?.table_number || '').toLowerCase().includes('counter')
    );
    const hasPosPayment = Boolean(
      order?.is_pos_paid === true ||
      (typeof order?.payment_method === 'string' && order.payment_method.trim() !== '')
    );
    if (isSettled && hasPosPayment && !isTakeawayOrToken && raw === 'accepted') {
      return 'accepted';
    }
    return ['accepted', 'preparing', 'kitchen'].includes(raw) ? raw : 'kitchen';
  };

  // Mark food prepared and record in recently completed ONLY after status update succeeds
  const handleMarkPrepared = async (order) => {
    if (!order || completingIds.includes(order.id)) return;
    const targetStatus = resolvePreservedKdsStatus(order);
    setCompletingIds(prev => [...prev, order.id]);
    try {
      const ok = onUpdateStatus ? await onUpdateStatus(order.id, targetStatus, { kitchen_prepared: 1 }) : true;
      if (ok === false) {
        showTransientError('Could not mark order prepared. Please try again.');
        return;
      }
      if (isMountedRef.current) {
        setRecentlyCompleted(prev => [
          { ...order, status: targetStatus, completedAt: new Date() },
          ...prev.filter(o => o.id !== order.id)
        ].slice(0, 10));
      }
    } catch (err) {
      showTransientError(err?.message || 'Failed to mark order prepared.');
    } finally {
      if (isMountedRef.current) {
        setCompletingIds(prev => prev.filter(id => id !== order.id));
      }
    }
  };

  // Recall / Undo completed food cleanly (rolls back drawer if API fails)
  const handleRecallOrder = async (order) => {
    if (!order || recallingIds.includes(order.id)) return;
    const targetStatus = resolvePreservedKdsStatus(order);
    setRecallingIds(prev => [...prev, order.id]);
    setRecentlyCompleted(prev => prev.filter(o => o.id !== order.id));
    try {
      const ok = onUpdateStatus ? await onUpdateStatus(order.id, targetStatus, { kitchen_prepared: 0 }) : true;
      if (ok === false) {
        if (isMountedRef.current) {
          setRecentlyCompleted(prev => [order, ...prev.filter(o => o.id !== order.id)].slice(0, 10));
        }
        showTransientError('Could not undo order preparation.');
      }
    } catch (err) {
      if (isMountedRef.current) {
        setRecentlyCompleted(prev => [order, ...prev.filter(o => o.id !== order.id)].slice(0, 10));
      }
      showTransientError(err?.message || 'Failed to recall order.');
    } finally {
      if (isMountedRef.current) {
        setRecallingIds(prev => prev.filter(id => id !== order.id));
      }
    }
  };

  const svcLower = String(restaurantInfo?.service_model || '').toLowerCase();
  const bizLower = String(restaurantInfo?.business_type || '').toLowerCase();
  const resolvedKdsPrefix = bizLower === 'hotel_resort' || svcLower === 'hotel' || svcLower === 'in_room_dining'
    ? 'room'
    : (bizLower === 'cinema_theatre' || svcLower === 'cinema' || svcLower === 'seat_service'
      ? 'cinema_seat'
      : restaurantInfo?.table_prefix);

  const formatKdsLocation = (raw, spaceType, fallbackPrefix = null) => {
    if (!raw) return 'Takeaway';
    const str = String(raw).trim();

    // Cinema Pattern
    const cMatch = str.match(/^S?(\d+)[- •_:|]+(?:Row[- _:|]*)?([A-Za-z0-9]+)[- •_:|]+(?:Seat[- _:|]*)?(\d+)$/i) ||
                   str.match(/Screen\s*(\d+)\s*[-•_:|]\s*Row\s*([A-Za-z0-9]+)\s*[-•_:|]\s*Seat\s*(\d+)/i);
    if (cMatch) {
      return `Screen ${cMatch[1]} • Row ${cMatch[2].toUpperCase()} • Seat ${cMatch[3]}`;
    }
    if (str.toLowerCase().startsWith('screen')) {
      return str;
    }

    const cleanSpaceType = spaceType ? String(spaceType).trim().toLowerCase() : null;
    if (cleanSpaceType === 'cinema_seat' || cleanSpaceType === 'cinema') return `Seat ${str.replace(/^seat(?:[\s#.\-:]+|(?=\d|$))/i, '').trim().toUpperCase()}`;
    if (cleanSpaceType === 'room' || /^room(?:\s*#?\d*|\s+.*)/i.test(str)) return `Room ${str.replace(/^room\s*#?/i, '').trim()}`;
    if (cleanSpaceType === 'cabin' || /^cabin(?:\s*#?\d*|\s+.*)/i.test(str)) return `Cabin ${str.replace(/^cabin\s*#?/i, '').trim()}`;
    if (cleanSpaceType === 'vip' || /^vip(?:\s*#?\d*|\s+.*)/i.test(str)) return `VIP ${str.replace(/^vip\s*#?/i, '').trim()}`;
    if (cleanSpaceType === 'counter' || /^counter/i.test(str)) {
      if (str.toLowerCase() === 'counter:counter' || str.toLowerCase() === 'counter') return 'Counter';
      const num = str.replace(/^counter\s*[:#]?\s*/i, '').trim();
      return num ? `Counter ${num}` : 'Counter';
    }
    if (cleanSpaceType === 'table' || /^table/i.test(str)) {
      const numOnly = str.replace(/^table\s*#?/i, '').trim();
      return `Table ${numOnly}`;
    }
    if (/^(takeaway|parcel)/i.test(str)) return 'Takeaway';

    if (fallbackPrefix) {
      const cleanFallback = String(fallbackPrefix).trim().toLowerCase();
      if (cleanFallback === 'counter') return `Counter ${str}`;
      if (cleanFallback === 'room') return `Room ${str}`;
      if (cleanFallback === 'cabin') return `Cabin ${str}`;
      if (cleanFallback === 'vip') return `VIP ${str}`;
      if (cleanFallback === 'cinema_seat' || cleanFallback === 'cinema') return `Seat ${str.replace(/^seat(?:[\s#.\-:]+|(?=\d|$))/i, '').trim().toUpperCase()}`;
    }

    return `Table ${str}`;
  };

  // Filtered displayed tickets
  const displayedOrders = useMemo(() => {
    let base = activeKitchenOrders;
    if (selectedFilter === 'rush') {
      base = base.filter(o => getElapsedMins(o.created_at) >= 15);
    } else if (selectedFilter === 'fresh') {
      base = base.filter(o => getElapsedMins(o.created_at) < 15);
    }
    if (isCinemaKds) {
      if (selectedCinemaScreen !== 'all') {
        const targetScreen = Number(selectedCinemaScreen);
        base = base.filter(o => {
          const loc = parseCinemaSeatLocation(o.table_number);
          return loc && loc.screenNumber === targetScreen;
        });
      }
      if (selectedDeliverySlot === 'now') {
        base = base.filter(o => !isIntervalOrder(o));
      } else if (selectedDeliverySlot === 'interval') {
        base = base.filter(o => isIntervalOrder(o));
      }
    }
    return base;
  }, [activeKitchenOrders, selectedFilter, isCinemaKds, selectedCinemaScreen, selectedDeliverySlot, currentTime]);

  const queuedIntervalOrders = useMemo(() => {
    if (!isCinemaKds) return [];
    const activeIds = new Set(activeKitchenOrders.map(o => o.id));
    return (orders || []).filter(o => {
      if (!o || activeIds.has(o.id)) return false;
      const st = String(o.status || '').toLowerCase();
      const isDone = st === 'completed' || st === 'cancelled' || st === 'rejected' || o.kitchen_prepared === 1 || o.kitchen_prepared === true;
      const isWaitingPg = String(o.payment_status || '').toLowerCase() === 'awaiting_pg';
      return !isDone && !isWaitingPg && isIntervalOrder(o) && Number(o.interval_batch_fired) !== 1;
    });
  }, [isCinemaKds, activeKitchenOrders, orders]);

  const handleFireIntervalBatch = async (screenNumber = null) => {
    if (!token || firingIntervalBatch) return;
    setFiringIntervalBatch(true);
    try {
      await fireCinemaIntervalBatch(token, screenNumber);
      if (typeof onRefreshOrders === 'function') {
        await onRefreshOrders();
      }
    } catch (err) {
      showTransientError(err?.message || 'Failed to fire interval batch');
    } finally {
      if (isMountedRef.current) setFiringIntervalBatch(false);
    }
  };

  // Aggregated Chef Prep Matrix (respects active Cinema Screen / Interval filter!)
  const aggregatedPrepItems = useMemo(() => {
    const map = {};
    displayedOrders.forEach(o => {
      const items = parseItems(o.items);
      items.forEach(it => {
        const name = it.name || it.dish_name || 'Item';
        const qty = Number(it.quantity || it.qty || 1);
        const portion = it.portion ? ` (${it.portion})` : '';
        const key = `${name}${portion}`;
        map[key] = (map[key] || 0) + qty;
      });
    });
    return Object.entries(map).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [displayedOrders]);

  // Metrics summary synced with visible displayedOrders
  const rushCount = displayedOrders.filter(o => getElapsedMins(o.created_at) >= 15).length;
  const totalDishesCount = displayedOrders.reduce((sum, o) => {
    const items = parseItems(o.items);
    return sum + items.reduce((iSum, it) => iSum + Number(it.quantity || it.qty || 1), 0);
  }, 0);

  if (!kdsEnabled) {
    return (
      <div style={{
        padding: '48px 24px',
        textAlign: 'center',
        background: '#0B1120',
        borderRadius: '20px',
        border: '1px solid #1E293B',
        color: '#F8FAFC'
      }}>
        <div style={{
          width: '64px',
          height: '64px',
          borderRadius: '50%',
          background: 'rgba(245, 158, 11, 0.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 16px auto',
          border: '1.5px solid #F59E0B'
        }}>
          <UtensilsCrossed size={32} color="#F59E0B" />
        </div>
        <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: '#F8FAFC', margin: '0 0 8px 0' }}>
          🔒 Fullscreen Kitchen Display System (KDS) Locked
        </h3>
        <p style={{ fontSize: '0.86rem', color: '#94A3B8', maxWidth: '520px', margin: '0 auto 16px auto', lineHeight: 1.5 }}>
          KDS Screen Mode is restricted to Pro and Enterprise subscription tiers. Upgrade your TouchQR plan to unlock dedicated high-contrast Kitchen Displays with live sound alarms for your line chefs.
        </p>
      </div>
    );
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
      background: 'radial-gradient(circle at 50% 0%, #162444 0%, #0F172A 40%, #080D1A 100%)',
      padding: 'clamp(10px, 2vw, 16px)',
      borderRadius: '16px',
      color: '#F8FAFC',
      minHeight: '85dvh',
      minWidth: 0,
      overflowX: 'hidden',
      boxSizing: 'border-box',
      boxShadow: '0 8px 30px rgba(0,0,0,0.5)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Inter", sans-serif'
    }}>
      <style>{`
        .kds-card-rush-glow {
          box-shadow: 0 0 25px rgba(239, 68, 68, 0.35) !important;
          animation: kdsRushPulse 2s infinite ease-in-out;
        }
        @keyframes kdsRushPulse {
          0%, 100% { border-color: #EF4444; }
          50% { border-color: #F87171; box-shadow: 0 0 35px rgba(239, 68, 68, 0.55); }
        }
        .kds-item-row {
          transition: all 0.15s ease;
        }
        .kds-item-row:hover {
          background: #1E293B !important;
        }
        .kds-action-btn:hover {
          transform: translateY(-1px);
          filter: brightness(1.08);
        }
        @media (max-width: 640px) {
          .kds-display-controls {
            width: 100%;
            flex-wrap: nowrap !important;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            padding-bottom: 2px;
          }
          .kds-display-controls::-webkit-scrollbar {
            display: none;
          }
        }
        @media (max-width: 480px) {
          .kds-display-grid {
            grid-template-columns: minmax(0, 1fr) !important;
            gap: 10px !important;
          }
        }
      `}</style>

      {/* =========================================================================
          1. TOP COMMAND BAR
         ========================================================================= */}
      <div style={{
        background: '#0F172A',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '12px',
        padding: '10px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        {/* Left: Title & Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 180px' }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{
              fontSize: '0.9375rem',
              fontWeight: 600,
              color: '#F8FAFC',
              margin: 0,
              letterSpacing: '-0.01em',
              textTransform: 'capitalize',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}>
              {restaurantInfo?.name || 'Kitchen Display'}
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px', fontSize: '0.75rem', color: '#64748B' }}>
              <span>Kitchen</span>
              <span>•</span>
              <span style={{ color: activeKitchenOrders.length > 0 ? '#38BDF8' : '#94A3B8' }}>
                {activeKitchenOrders.length} active {activeKitchenOrders.length === 1 ? 'order' : 'orders'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Quick Controls */}
        <div className="kds-display-controls" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Pop-out Standalone Tablet Display */}
          {(restaurantInfo?.slug || safeStorageGet('touchqr_admin_slug', '', 'local')) && (
            <button
              type="button"
              onClick={() => {
                const s = restaurantInfo?.slug || safeStorageGet('touchqr_admin_slug', '', 'local') || '';
                window.open(s ? `/${s}/kitchen` : '/kitchen', '_blank', 'noopener,noreferrer');
              }}
              style={{
                height: '38px',
                padding: '0 12px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                borderRadius: '8px',
                border: '1px solid #334155',
                background: '#1E293B',
                color: '#E2E8F0',
                fontSize: '0.75rem',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
              title="Open full screen kitchen display on a separate tablet"
            >
              <ExternalLink size={13} color="#38BDF8" />
              <span>Tablet view</span>
            </button>
          )}

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={() => {
              const nextEnabled = !soundEnabled;
              setSoundEnabled(nextEnabled);
              const slug = restaurantInfo?.slug ? String(restaurantInfo.slug).trim().toLowerCase() : '';
              if (slug) {
                setKdsSoundPreference(slug, nextEnabled ? 'enabled' : 'muted');
              }
              if (nextEnabled) {
                try { unlockNotificationSound(); } catch (_) {}
              }
            }}
            style={{
              height: '38px',
              padding: '0 12px',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              borderRadius: '8px',
              border: '1px solid #334155',
              background: '#1E293B',
              color: soundEnabled ? '#E2E8F0' : '#64748B',
              fontSize: '0.75rem',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
            <span>{soundEnabled ? 'Sound on' : 'Muted'}</span>
          </button>

          {/* Prep Summary Toggle */}
          {aggregatedPrepItems.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPrepSummary(!showPrepSummary)}
              style={{
                height: '38px',
                padding: '0 12px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                borderRadius: '8px',
                border: '1px solid #334155',
                background: showPrepSummary ? 'rgba(56, 189, 248, 0.1)' : '#1E293B',
                color: showPrepSummary ? '#38BDF8' : '#94A3B8',
                fontSize: '0.75rem',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Layers size={13} />
              <span>Summary</span>
            </button>
          )}

          {/* Recall / History Drawer Toggle */}
          {recentlyCompleted.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCompletedDrawer(!showCompletedDrawer)}
              style={{
                height: '38px',
                padding: '0 12px',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                borderRadius: '8px',
                border: '1px solid #334155',
                background: '#1E293B',
                color: '#E2E8F0',
                fontSize: '0.75rem',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <RotateCcw size={12} color="#F59E0B" />
              <span>Recall ({recentlyCompleted.length})</span>
            </button>
          )}

          {/* Live Kitchen Clock */}
          <div style={{
            height: '38px',
            background: '#1E293B',
            padding: '0 10px',
            borderRadius: '8px',
            border: '1px solid #334155',
            display: 'inline-flex',
            alignItems: 'center',
            fontSize: '0.75rem',
            fontWeight: 500,
            color: '#94A3B8',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            flexShrink: 0
          }}>
            {currentTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
          </div>

          {/* Fullscreen KDS Mode */}
          <button
            type="button"
            onClick={toggleFullscreen}
            style={{
              height: '38px',
              width: '38px',
              flexShrink: 0,
              padding: 0,
              borderRadius: '8px',
              border: '1px solid #334155',
              background: '#1E293B',
              color: '#94A3B8',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      {/* =========================================================================
          1.5 ERROR NOTICE BANNER
         ========================================================================= */}
      {actionError && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          color: '#FCA5A5',
          padding: '8px 14px',
          borderRadius: '10px',
          fontSize: '0.80rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px'
        }}>
          <span>⚠️ {actionError}</span>
          <button type="button" onClick={() => setActionError('')} style={{ background: 'none', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontWeight: 700 }}>✕</button>
        </div>
      )}

      {/* =========================================================================
          1.75 CINEMA SCREEN FILTER & INTERVAL BATCH CONTROL BAR
         ========================================================================= */}
      {isCinemaKds && (
        <CinemaKdsBar
          orders={activeKitchenOrders}
          queuedOrders={queuedIntervalOrders}
          totalScreens={restaurantInfo?.total_screens || 0}
          selectedScreen={selectedCinemaScreen}
          onSelectScreen={setSelectedCinemaScreen}
          selectedSlot={selectedDeliverySlot}
          onSelectSlot={setSelectedDeliverySlot}
          onFireIntervalBatch={token ? handleFireIntervalBatch : null}
          firingBatch={firingIntervalBatch}
          intervalRushEnabled={intervalRushEnabled}
        />
      )}

      {/* =========================================================================
          2. SUMMARY BAR
         ========================================================================= */}
      {showPrepSummary && aggregatedPrepItems.length > 0 && (
        <div style={{
          background: '#0F172A',
          border: '1px solid rgba(255, 255, 255, 0.06)',
          borderRadius: '10px',
          padding: '8px 12px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'none'
        }}>
          <span style={{ color: '#64748B', fontSize: '0.75rem', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0 }}>
            Summary:
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', flexShrink: 0 }}>
            {aggregatedPrepItems.map(item => (
              <div
                key={item.name}
                style={{
                  background: '#1E293B',
                  border: '1px solid #334155',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  fontSize: '0.75rem'
                }}
              >
                <span style={{ color: '#38BDF8', fontWeight: 600 }}>{item.count}×</span>
                <span style={{ color: '#E2E8F0', fontWeight: 400 }}>{item.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =========================================================================
          3. RECENTLY PREPARED / RECALL DRAWER
         ========================================================================= */}
      {showCompletedDrawer && recentlyCompleted.length > 0 && (
        <div style={{
          background: '#0F172A',
          border: '1px solid #334155',
          borderRadius: '10px',
          padding: '10px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 500, color: '#94A3B8' }}>
              Recently Completed
            </span>
            <button
              type="button"
              onClick={() => setShowCompletedDrawer(false)}
              style={{ background: 'none', border: 'none', color: '#64748B', fontSize: '0.75rem', cursor: 'pointer', minHeight: '36px', padding: '6px 10px', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
            >
              Close
            </button>
          </div>

          <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: '2px' }}>
            {recentlyCompleted.map(ord => (
              <div
                key={ord.id}
                style={{
                  background: '#1E293B',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  padding: '6px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                <span style={{ fontSize: '0.75rem', color: '#F8FAFC', fontWeight: 500 }}>
                  {formatKdsLocation(ord.table_number, ord.space_type, resolvedKdsPrefix)}
                </span>
                <button
                  type="button"
                  disabled={recallingIds.includes(ord.id)}
                  onClick={() => handleRecallOrder(ord)}
                  style={{
                    padding: '6px 12px',
                    minHeight: '36px',
                    borderRadius: '6px',
                    border: '1px solid #334155',
                    background: 'transparent',
                    display: 'inline-flex',
                    alignItems: 'center',
                    color: '#FCD34D',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    cursor: recallingIds.includes(ord.id) ? 'not-allowed' : 'pointer',
                    opacity: recallingIds.includes(ord.id) ? 0.6 : 1
                  }}
                >
                  {recallingIds.includes(ord.id) ? 'Restoring...' : 'Undo'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =========================================================================
          4. MAIN KDS TICKET GRID
         ========================================================================= */}
      {displayedOrders.length === 0 ? (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '50vh',
          textAlign: 'center',
          padding: '40px 20px'
        }}>
          <div style={{
            width: '48px',
            height: '48px',
            borderRadius: '12px',
            background: 'rgba(255, 255, 255, 0.04)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '16px',
            color: '#64748B'
          }}>
            <UtensilsCrossed size={22} strokeWidth={1.5} />
          </div>
          <h3 style={{
            fontSize: '1rem',
            fontWeight: 600,
            color: '#F1F5F9',
            margin: '0 0 6px 0',
            letterSpacing: '-0.01em'
          }}>
            No active orders
          </h3>
          <p style={{
            fontSize: '0.875rem',
            fontWeight: 400,
            color: '#64748B',
            margin: 0,
            maxWidth: '320px',
            lineHeight: 1.5
          }}>
            New orders will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="kds-display-grid" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
          gap: '12px'
        }}>
          {displayedOrders.map((order, orderIdx) => {
            const elapsedMins = getElapsedMins(order.created_at);
            const isRush = elapsedMins >= 15;
            const isCritical = elapsedMins >= 25;
            const items = parseItems(order.items);
            const rawNotes = order.notes || order.special_instructions || order.customer_notes;
            const hasNotes = typeof rawNotes === 'string' && rawNotes.trim().length > 0;
            const notesText = hasNotes ? rawNotes.trim() : '';
            const roundNum = Number(order.round_number);
            const isMultiRound = !isNaN(roundNum) && Number.isInteger(roundNum) && roundNum > 1;

            return (
              <div
                key={order.id}
                className={isRush ? 'kds-card-rush-glow' : ''}
                style={{
                  background: '#131B2E',
                  borderRadius: '14px',
                  border: isCritical ? '1px solid #EF4444' : isRush ? '1px solid #F59E0B' : '1px solid rgba(255, 255, 255, 0.08)',
                  boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  minWidth: 0,
                  overflow: 'hidden'
                }}
              >
                {/* TICKET TOP HEADER */}
                <div style={{
                  background: isCritical ? 'rgba(239, 68, 68, 0.15)' : (isRush ? 'rgba(245, 158, 11, 0.15)' : '#1E293B'),
                  padding: '10px 14px',
                  borderBottom: '1px solid rgba(255,255,255,0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}>
                  <div style={{ minWidth: 0, flex: '1 1 150px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{
                        fontSize: '1rem',
                        fontWeight: 600,
                        color: '#FFFFFF',
                        letterSpacing: '-0.01em',
                        lineHeight: 1.2,
                        overflowWrap: 'anywhere'
                      }}>
                        {formatKdsLocation(order.table_number, order.space_type, resolvedKdsPrefix)}
                      </div>
                      {resolveBusinessOrderNumber(order) && (
                        <span style={{
                          background: 'rgba(148, 163, 184, 0.16)',
                          border: '1px solid rgba(148, 163, 184, 0.35)',
                          color: '#E2E8F0',
                          padding: '1px 7px',
                          borderRadius: '5px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          whiteSpace: 'nowrap'
                        }}>
                          KOT No: {resolveBusinessOrderNumber(order)}
                        </span>
                      )}
                      {(order.token_display || order.token_number) && (
                        <span style={{
                          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.25) 0%, rgba(217, 119, 6, 0.35) 100%)',
                          border: '1.5px solid #F59E0B',
                          color: '#FDE68A',
                          padding: '2px 8px',
                          borderRadius: '6px',
                          fontSize: '0.82rem',
                          fontWeight: 800,
                          letterSpacing: '0.5px',
                          whiteSpace: 'nowrap'
                        }}>
                          TOKEN {resolveTakeawayToken(order)}
                        </span>
                      )}
                      {isMultiRound && (
                        <span style={{
                          background: 'rgba(139, 92, 246, 0.2)',
                          border: '1px solid rgba(139, 92, 246, 0.4)',
                          color: '#C4B5FD',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontSize: '0.6875rem',
                          fontWeight: 500
                        }}>
                          Round {roundNum}
                        </span>
                      )}
                      {isIntervalOrder(order) && (
                        <span style={{
                          background: Number(order.interval_batch_fired) === 1 ? 'rgba(239, 68, 68, 0.22)' : 'rgba(245, 158, 11, 0.22)',
                          border: Number(order.interval_batch_fired) === 1 ? '1px solid #EF4444' : '1px solid #F59E0B',
                          color: Number(order.interval_batch_fired) === 1 ? '#FCA5A5' : '#FDE68A',
                          padding: '1px 7px',
                          borderRadius: '5px',
                          fontSize: '0.70rem',
                          fontWeight: 700,
                          whiteSpace: 'nowrap'
                        }}>
                          {Number(order.interval_batch_fired) === 1 ? '🔥 INTERVAL FIRED' : '⏸️ INTERVAL'}
                        </span>
                      )}
                      {order.delivery_code && (
                        <span style={{
                          background: 'rgba(16, 185, 129, 0.16)',
                          border: '1px solid rgba(16, 185, 129, 0.4)',
                          color: '#6EE7B7',
                          padding: '1px 7px',
                          borderRadius: '5px',
                          fontSize: '0.70rem',
                          fontWeight: 800,
                          whiteSpace: 'nowrap'
                        }}>
                          🔑 {order.delivery_code}
                        </span>
                      )}
                      {(() => {
                        const isPaidTicket = Boolean(
                          order.is_settled === 1 ||
                          order.is_settled === '1' ||
                          order.is_settled === true ||
                          String(order.payment_status || '').toLowerCase() === 'paid'
                        );
                        const pStatus = String(order.payment_status || '').toLowerCase();
                        const pMethod = String(order.payment_method || '').toLowerCase();
                        const isUpiWait = !isPaidTicket && (pStatus === 'awaiting_verification' || pMethod === 'upi_direct');
                        return (
                          <span style={{
                            background: isPaidTicket ? 'rgba(16, 185, 129, 0.18)' : (isUpiWait ? 'rgba(245, 158, 11, 0.18)' : 'rgba(148, 163, 184, 0.15)'),
                            border: isPaidTicket ? '1px solid rgba(16, 185, 129, 0.45)' : (isUpiWait ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(148, 163, 184, 0.3)'),
                            color: isPaidTicket ? '#6EE7B7' : (isUpiWait ? '#FDE68A' : '#CBD5E1'),
                            padding: '1px 7px',
                            borderRadius: '5px',
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            whiteSpace: 'nowrap'
                          }}>
                            {isPaidTicket ? '✓ PAID' : (isUpiWait ? '⏳ UPI VERIFY' : (resolvedKdsPrefix === 'cinema_seat' ? '🪑 PAY AT SEAT' : '💵 COLLECT'))}
                          </span>
                        );
                      })()}
                    </div>
                    <span style={{ fontSize: '0.75rem', color: '#94A3B8', fontWeight: 400, display: 'block', overflowWrap: 'anywhere' }}>
                      {order.customer_name || (resolvedKdsPrefix === 'room' ? 'In-Room Guest' : resolvedKdsPrefix === 'cinema_seat' ? 'Cinema Guest' : 'Dine-in')}
                    </span>
                  </div>

                  {/* Urgency Clock Badge */}
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{
                      background: isCritical ? 'rgba(239, 68, 68, 0.2)' : (isRush ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.06)'),
                      border: isCritical ? '1px solid rgba(239, 68, 68, 0.4)' : (isRush ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)'),
                      color: isCritical ? '#FCA5A5' : (isRush ? '#FCD34D' : '#E2E8F0'),
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      fontWeight: 500,
                      whiteSpace: 'nowrap',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}>
                      <Clock size={12} />
                      <span>{elapsedMins}m</span>
                    </div>
                  </div>
                </div>

                {/* TICKET BODY: ITEMS LIST */}
                <div style={{ padding: '10px 14px', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                  {hasNotes && (
                    <div style={{
                      background: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.25)',
                      borderRadius: '8px',
                      padding: '6px 10px',
                      color: '#FCD34D',
                      fontSize: '0.75rem',
                      fontWeight: 400,
                      display: 'flex',
                      alignItems: 'flex-start',
                      flexWrap: 'wrap',
                      gap: '6px',
                      minWidth: 0
                    }}>
                      <span style={{ color: '#F59E0B', fontWeight: 600, flexShrink: 0 }}>Note:</span>
                      <span style={{ color: '#F1F5F9', minWidth: 0, flex: 1, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>"{notesText}"</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
                    {items.map((item, idx) => {
                      const isChecked = Boolean(checkedItemsMap[`${order.id}_${idx}`]);
                      const rawMods = item.modifiers;
                      let mods = [];
                      if (Array.isArray(rawMods)) mods = rawMods;
                      else if (typeof rawMods === 'string') {
                        try { const p = JSON.parse(rawMods); if (Array.isArray(p)) mods = p; } catch {}
                      }

                      return (
                        <div
                          key={idx}
                          onClick={() => toggleItemCheck(order.id, idx)}
                          className="kds-item-row"
                          style={{
                            background: isChecked ? 'rgba(30, 41, 59, 0.4)' : '#1E293B',
                            border: '1px solid rgba(255, 255, 255, 0.04)',
                            borderRadius: '8px',
                            padding: '8px 10px',
                            minHeight: '42px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                            opacity: isChecked ? 0.5 : 1,
                            userSelect: 'none',
                            minWidth: 0,
                            boxSizing: 'border-box'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                            <div style={{
                              color: isChecked ? '#10B981' : '#64748B',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}>
                              {isChecked ? <CheckSquare size={16} /> : <Square size={16} />}
                            </div>

                            <span style={{
                              color: isChecked ? '#64748B' : '#38BDF8',
                              fontSize: '0.8125rem',
                              fontWeight: 600,
                              flexShrink: 0
                            }}>
                              {item.quantity || item.qty || 1}×
                            </span>

                            <div style={{ minWidth: 0, flex: 1 }}>
                              <span style={{
                                fontSize: '0.8125rem',
                                color: isChecked ? '#64748B' : '#F1F5F9',
                                fontWeight: 500,
                                textDecoration: isChecked ? 'line-through' : 'none',
                                display: 'block',
                                lineHeight: 1.3,
                                wordBreak: 'break-word',
                                overflowWrap: 'anywhere'
                              }}>
                                {item.name || item.dish_name}
                              </span>

                              {(item.includes || item.comboIncludes) && (
                                <div style={{
                                  fontSize: '0.6875rem',
                                  color: '#34D399',
                                  marginTop: '2px',
                                  lineHeight: 1.2,
                                  wordBreak: 'break-word',
                                  overflowWrap: 'anywhere'
                                }}>
                                  Includes: {item.includes || item.comboIncludes}
                                </div>
                              )}

                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                                {item.portion && (
                                  <span style={{ fontSize: '0.6875rem', color: '#94A3B8', background: 'rgba(255, 255, 255, 0.05)', padding: '1px 5px', borderRadius: '4px', maxWidth: '100%', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                                    {item.portion}
                                  </span>
                                )}

                                {mods.map((m, mIdx) => {
                                  const modLabel = typeof m === 'string' ? m.trim() : String(m?.name || '').trim();
                                  if (!modLabel) return null;
                                  return (
                                    <span
                                      key={mIdx}
                                      style={{
                                        fontSize: '0.6875rem',
                                        color: '#FCD34D',
                                        background: 'rgba(245, 158, 11, 0.1)',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        maxWidth: '100%',
                                        wordBreak: 'break-word',
                                        overflowWrap: 'anywhere'
                                      }}
                                    >
                                      + {modLabel}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* TICKET BOTTOM ACTION: MARK READY + PRINT KOT */}
                <div style={{
                  padding: '10px 14px',
                  background: '#0F172A',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  {typeof onPrintKot === 'function' && (
                    <button
                      type="button"
                      onClick={() => onPrintKot(order, 'kot')}
                      title="Print Kitchen KOT Ticket"
                      style={{
                        height: '44px',
                        minHeight: '44px',
                        padding: '0 12px',
                        borderRadius: '10px',
                        border: '1px solid #334155',
                        background: '#1E293B',
                        color: '#E2E8F0',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                        flexShrink: 0
                      }}
                    >
                      <Printer size={15} />
                      <span>KOT</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={completingIds.includes(order.id)}
                    onClick={() => handleMarkPrepared(order)}
                    className="kds-action-btn"
                    style={{
                      flex: 1,
                      height: '44px',
                      minHeight: '44px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#10B981',
                      color: '#FFFFFF',
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      cursor: completingIds.includes(order.id) ? 'not-allowed' : 'pointer',
                      opacity: completingIds.includes(order.id) ? 0.7 : 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{completingIds.includes(order.id) ? 'Marking Ready...' : 'Mark Ready'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
