import React, { useMemo } from 'react';
import { Flame, Film, PauseCircle, Zap } from 'lucide-react';
import {
  parseCinemaSeatLocation,
  isIntervalOrder,
  extractUniqueCinemaScreens
} from '../../../utils/cinemaOrderHelpers';

/**
 * Shared Cinema Screen Filter & Interval Rush Batch Bar
 * Mounted inside both KdsDisplayView (Admin KDS) and StandaloneKdsPage (/kitchen).
 */
export default function CinemaKdsBar({
  orders = [],
  queuedOrders = [],
  totalScreens = 0,
  selectedScreen = 'all',
  onSelectScreen,
  selectedSlot = 'all',
  onSelectSlot,
  onFireIntervalBatch,
  firingBatch = false,
  intervalRushEnabled = true
}) {
  const combinedForScreens = useMemo(() => {
    const map = new Map();
    for (const o of orders || []) {
      if (o && o.id !== undefined) map.set(o.id, o);
    }
    for (const o of queuedOrders || []) {
      if (o && o.id !== undefined && !map.has(o.id)) map.set(o.id, o);
    }
    return Array.from(map.values());
  }, [orders, queuedOrders]);

  const screenNumbers = useMemo(() => {
    const set = new Set(extractUniqueCinemaScreens(combinedForScreens));
    const configuredCount = parseInt(totalScreens, 10) || 0;
    for (let i = 1; i <= Math.min(configuredCount, 30); i += 1) {
      set.add(i);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [combinedForScreens, totalScreens]);

  const screenCounts = useMemo(() => {
    const counts = {};
    for (const o of orders) {
      const loc = parseCinemaSeatLocation(o?.table_number);
      if (loc && Number.isFinite(loc.screenNumber)) {
        counts[loc.screenNumber] = (counts[loc.screenNumber] || 0) + 1;
      }
    }
    return counts;
  }, [orders]);

  const screenScopedOrders = useMemo(() => {
    if (selectedScreen === 'all') return orders;
    const targetNum = Number(selectedScreen);
    return orders.filter((o) => {
      const loc = parseCinemaSeatLocation(o?.table_number);
      return loc && loc.screenNumber === targetNum;
    });
  }, [orders, selectedScreen]);

  const nowCount = screenScopedOrders.filter((o) => !isIntervalOrder(o)).length;
  const intervalOrders = screenScopedOrders.filter((o) => isIntervalOrder(o));
  const unfiredIntervalCount = useMemo(() => {
    const uniq = new Map();
    for (const o of combinedForScreens) {
      if (!o || !isIntervalOrder(o) || Number(o?.interval_batch_fired) === 1) continue;
      if (selectedScreen !== 'all') {
        const loc = parseCinemaSeatLocation(o?.table_number);
        if (!loc || loc.screenNumber !== Number(selectedScreen)) continue;
      }
      uniq.set(o.id, o);
    }
    return uniq.size;
  }, [combinedForScreens, selectedScreen]);

  return (
    <div style={{
      background: 'rgba(15, 23, 42, 0.92)',
      border: '1px solid rgba(245, 158, 11, 0.28)',
      borderRadius: '12px',
      padding: '10px 12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px'
    }}>
      {/* Row 1: Screen Selector Pills + Fire Interval Batch CTA */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 700, color: '#FBBF24', marginRight: '2px' }}>
            <Film size={13} />
            Screens:
          </span>
          <button
            type="button"
            onClick={() => onSelectScreen && onSelectScreen('all')}
            style={{
              padding: '4px 10px',
              borderRadius: '9999px',
              border: selectedScreen === 'all' ? '1px solid #F59E0B' : '1px solid #334155',
              background: selectedScreen === 'all' ? 'rgba(245, 158, 11, 0.22)' : '#1E293B',
              color: selectedScreen === 'all' ? '#FDE68A' : '#CBD5E1',
              fontSize: '0.73rem',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            All ({orders.length})
          </button>
          {screenNumbers.map((scr) => {
            const isActive = String(selectedScreen) === String(scr);
            const cnt = screenCounts[scr] || 0;
            return (
              <button
                key={scr}
                type="button"
                onClick={() => onSelectScreen && onSelectScreen(scr)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  border: isActive ? '1px solid #F59E0B' : '1px solid #334155',
                  background: isActive ? 'rgba(245, 158, 11, 0.22)' : '#1E293B',
                  color: isActive ? '#FDE68A' : (cnt > 0 ? '#E2E8F0' : '#64748B'),
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Screen {scr} ({cnt})
              </button>
            );
          })}
        </div>

        {intervalRushEnabled && onFireIntervalBatch && unfiredIntervalCount > 0 && (
          <button
            type="button"
            disabled={firingBatch}
            onClick={() => onFireIntervalBatch(selectedScreen === 'all' ? null : Number(selectedScreen))}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid #F59E0B',
              background: 'linear-gradient(135deg, #D97706 0%, #B45309 100%)',
              color: '#FFFFFF',
              fontSize: '0.76rem',
              fontWeight: 800,
              cursor: firingBatch ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 14px rgba(217, 119, 6, 0.35)'
            }}
          >
            <Flame size={14} />
            <span>
              {firingBatch
                ? 'Firing Interval Batch...'
                : `Fire Interval Batch (${unfiredIntervalCount}${selectedScreen !== 'all' ? ` • Screen ${selectedScreen}` : ''})`}
            </span>
          </button>
        )}
      </div>

      {/* Row 2: Deliver Now vs Interval Batch Queue Filter */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => onSelectSlot && onSelectSlot('all')}
          style={{
            padding: '4px 10px',
            borderRadius: '8px',
            border: selectedSlot === 'all' ? '1px solid #38BDF8' : '1px solid #334155',
            background: selectedSlot === 'all' ? 'rgba(56, 189, 248, 0.16)' : '#0F172A',
            color: selectedSlot === 'all' ? '#7DD3FC' : '#94A3B8',
            fontSize: '0.72rem',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          All Slots ({screenScopedOrders.length})
        </button>
        <button
          type="button"
          onClick={() => onSelectSlot && onSelectSlot('now')}
          style={{
            padding: '4px 10px',
            borderRadius: '8px',
            border: selectedSlot === 'now' ? '1px solid #10B981' : '1px solid #334155',
            background: selectedSlot === 'now' ? 'rgba(16, 185, 129, 0.16)' : '#0F172A',
            color: selectedSlot === 'now' ? '#6EE7B7' : '#94A3B8',
            fontSize: '0.72rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <Zap size={12} />
          <span>Deliver Now ({nowCount})</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectSlot && onSelectSlot('interval')}
          style={{
            padding: '4px 10px',
            borderRadius: '8px',
            border: selectedSlot === 'interval' ? '1px solid #F59E0B' : '1px solid #334155',
            background: selectedSlot === 'interval' ? 'rgba(245, 158, 11, 0.16)' : '#0F172A',
            color: selectedSlot === 'interval' ? '#FDE68A' : '#94A3B8',
            fontSize: '0.72rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px'
          }}
        >
          <PauseCircle size={12} />
          <span>
            Interval Batch ({intervalOrders.length}{unfiredIntervalCount > 0 ? ` • ${unfiredIntervalCount} queued` : ''})
          </span>
        </button>
      </div>
    </div>
  );
}
