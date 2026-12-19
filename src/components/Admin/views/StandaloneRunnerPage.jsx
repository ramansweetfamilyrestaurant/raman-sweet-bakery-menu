import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { compareCinemaSeatOrders, parseCinemaSeatLocation, getOrderPaymentBadge, isIntervalOrder } from '../../../utils/cinemaOrderHelpers';

const API_BASE = (import.meta.env?.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') : '') + '/api';
const isOrderPrepared = (o) => o?.kitchen_prepared === 1 || o?.kitchen_prepared === true || ['served', 'ready'].includes(String(o?.status || '').toLowerCase());

function getOrCreateRunnerDeviceId() {
  try {
    let id = localStorage.getItem('tq_runner_device_id');
    if (!id) {
      id = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('tq_runner_device_id', id);
    }
    return id;
  } catch {
    return `run_${Date.now().toString(36)}`;
  }
}

export default function StandaloneRunnerPage({ slug = '' }) {
  const storagePrefix = `tq_runner_${slug || 'default'}`;
  const [runnerToken, setRunnerToken] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_tok`) || sessionStorage.getItem(`${storagePrefix}_tok`) || ''; } catch { return ''; }
  });
  const [runnerName, setRunnerName] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_name`) || sessionStorage.getItem(`${storagePrefix}_name`) || ''; } catch { return ''; }
  });
  const [assignedScreens, setAssignedScreens] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_screens`) || 'all'; } catch { return 'all'; }
  });
  const [roster, setRoster] = useState([]);
  const [selectedRunnerId, setSelectedRunnerId] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [nameInput, setNameInput] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_name`) || sessionStorage.getItem(`${storagePrefix}_name`) || ''; } catch { return ''; }
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);

  const [orders, setOrders] = useState([]);
  const [venueName, setVenueName] = useState('');
  const [currencySym, setCurrencySym] = useState('₹');
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [actionError, setActionError] = useState('');
  const [screenFilter, setScreenFilter] = useState('all');
  const [tabFilter, setTabFilter] = useState('ready'); // 'ready' | 'mine' | 'all'
  const [claimingId, setClaimingId] = useState(null);
  const [claimingAll, setClaimingAll] = useState(false);
  const [flaggingId, setFlaggingId] = useState(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const prevReadyIdsRef = useRef(null);

  const [verifyOrder, setVerifyOrder] = useState(null);
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState('');
  const [delivering, setDelivering] = useState(false);

  const fetchRunnerOrders = useCallback(async (silent = false) => {
    if (!runnerToken || !slug) return;
    if (!silent) setLoadingOrders(true);
    try {
      const res = await fetch(`${API_BASE}/runner/orders?slug=${encodeURIComponent(slug)}`, {
        headers: { Authorization: `Bearer ${runnerToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        setRunnerToken('');
        try {
          localStorage.removeItem(`${storagePrefix}_tok`);
          sessionStorage.removeItem(`${storagePrefix}_tok`);
        } catch { }
        setAuthError(data?.message || 'Session expired. Please log in with your Runner PIN.');
        return;
      }
      if (!res.ok) throw new Error(data?.message || 'Failed to load orders');
      const nextOrders = Array.isArray(data.orders) ? data.orders : [];
      const nextReadyIds = nextOrders.filter(isOrderPrepared).map((o) => o.id);
      if (prevReadyIdsRef.current !== null && nextReadyIds.some((id) => !prevReadyIdsRef.current.has(id))) {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([150, 80, 150]);
        }
      }
      prevReadyIdsRef.current = new Set(nextReadyIds);
      setOrders(nextOrders);
      setIsOnline(true);
      setActionError('');
      if (data.restaurant_name) setVenueName(data.restaurant_name);
      if (data.currency_symbol) setCurrencySym(data.currency_symbol);
      if (data.runner?.name) setRunnerName(data.runner.name);
      if (data.runner?.assigned_screens) setAssignedScreens(data.runner.assigned_screens);
    } catch (err) {
      setIsOnline(false);
      setActionError(err?.message || 'Weak signal — retrying...');
    } finally {
      if (!silent) setLoadingOrders(false);
    }
  }, [runnerToken, slug, storagePrefix]);

  useEffect(() => {
    if (!slug) return undefined;
    const origin = window.location.origin;
    const appTitle = venueName ? `${venueName} Runner` : 'Cinema Runner';
    const runnerManifest = {
      name: appTitle.slice(0, 32),
      short_name: 'Runner',
      start_url: `${origin}/${encodeURIComponent(slug)}/runner`,
      scope: '/',
      display: 'standalone',
      theme_color: '#0B1120',
      background_color: '#0B1120',
      icons: [
        { src: `${origin}/icon-192.png?v=2`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${origin}/icon-512.png?v=2`, sizes: '512x512', type: 'image/png', purpose: 'any' }
      ]
    };
    const manifestLink = document.querySelector('link[rel="manifest"]');
    const prevHref = manifestLink ? manifestLink.getAttribute('href') : '/manifest.json';
    const dataUrl = `data:application/manifest+json;charset=utf-8,${encodeURIComponent(JSON.stringify(runnerManifest))}`;
    if (manifestLink) {
      manifestLink.setAttribute('href', dataUrl);
    }
    return () => {
      if (manifestLink && prevHref) manifestLink.setAttribute('href', prevHref);
    };
  }, [slug, venueName]);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    if (runnerToken || !slug) return;
    fetch(`${API_BASE}/runner/roster?slug=${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.restaurant_name) setVenueName(d.restaurant_name);
        if (Array.isArray(d?.runners)) setRoster(d.runners);
      })
      .catch(() => { });
  }, [runnerToken, slug]);

  useEffect(() => {
    if (!runnerToken) return undefined;
    fetchRunnerOrders(false);
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchRunnerOrders(true);
    }, 7000);
    const onVis = () => { if (document.visibilityState === 'visible') fetchRunnerOrders(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [runnerToken, fetchRunnerOrders]);

  // Keep phone screen awake inside dark cinema halls while Runner App is active
  useEffect(() => {
    if (!runnerToken || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let sentinel = null;
    let cancelled = false;
    const requestWakeLock = async () => {
      try {
        if (!cancelled && document.visibilityState === 'visible') {
          const s = await navigator.wakeLock.request('screen');
          if (cancelled) { s.release().catch(() => { }); } else { sentinel = s; }
        }
      } catch { }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    requestWakeLock();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) sentinel.release().catch(() => { });
    };
  }, [runnerToken]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      setInstallPrompt(null);
    } catch { }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    const cleanPin = pinInput.trim();
    if (!selectedRunnerId && !cleanName) {
      setAuthError('Select your Runner profile or enter your Name.');
      return;
    }
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setAuthError('Enter your 4 to 6 digit Runner PIN.');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const deviceId = getOrCreateRunnerDeviceId();
      const res = await fetch(`${API_BASE}/runner/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          runner_id: selectedRunnerId ? Number(selectedRunnerId) : undefined,
          name: cleanName || undefined,
          pin: cleanPin,
          device_id: deviceId
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        throw new Error(data?.message || data?.error || 'Invalid Runner PIN.');
      }
      const verifiedName = data.runner?.name || cleanName;
      const verifiedScreens = data.runner?.assigned_screens || 'all';
      setRunnerName(verifiedName);
      setAssignedScreens(verifiedScreens);
      setRunnerToken(data.token);
      setPinInput('');
      try {
        localStorage.setItem(`${storagePrefix}_tok`, data.token);
        localStorage.setItem(`${storagePrefix}_name`, verifiedName);
        localStorage.setItem(`${storagePrefix}_screens`, verifiedScreens);
        sessionStorage.setItem(`${storagePrefix}_tok`, data.token);
        sessionStorage.setItem(`${storagePrefix}_name`, verifiedName);
      } catch { }
    } catch (err) {
      setAuthError(err?.message || 'Login failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleClaim = async (orderId) => {
    if (!runnerToken || !runnerName || claimingId) return;
    setClaimingId(orderId);
    setActionError('');
    try {
      const res = await fetch(`${API_BASE}/runner/orders/${encodeURIComponent(orderId)}/claim?slug=${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${runnerToken}`
        },
        body: JSON.stringify({ runner_name: runnerName })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Failed to claim order');
      await fetchRunnerOrders(true);
    } catch (err) {
      setActionError(err?.message || 'Could not claim order.');
    } finally {
      setClaimingId(null);
    }
  };

  const handleConfirmDeliver = async () => {
    if (!verifyOrder || delivering) return;
    const cleanCode = codeInput.trim();
    if ((verifyOrder.requires_delivery_code || verifyOrder.delivery_code) && cleanCode.length !== 4) {
      setCodeError('Enter the 4-digit PIN shown on the customer phone.');
      return;
    }
    setDelivering(true);
    setCodeError('');
    try {
      const res = await fetch(`${API_BASE}/runner/orders/${encodeURIComponent(verifyOrder.id)}/deliver?slug=${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${runnerToken}`
        },
        body: JSON.stringify({ delivery_code: cleanCode, runner_name: runnerName })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Invalid 4-digit delivery code.');
      setVerifyOrder(null);
      setCodeInput('');
      await fetchRunnerOrders(true);
    } catch (err) {
      setCodeError(err?.message || 'Delivery verification failed.');
    } finally {
      setDelivering(false);
    }
  };

  const screenList = useMemo(() => {
    const s = new Set();
    orders.forEach((o) => {
      const loc = parseCinemaSeatLocation(o.table_number);
      if (loc?.screenNumber) s.add(loc.screenNumber);
    });
    return Array.from(s).sort((a, b) => a - b);
  }, [orders]);

  const visibleOrders = useMemo(() => {
    return [...orders]
      .filter((o) => {
        if (screenFilter !== 'all') {
          const loc = parseCinemaSeatLocation(o.table_number);
          if (loc?.screenNumber !== Number(screenFilter)) return false;
        }
        const isPrepared = isOrderPrepared(o);
        if (tabFilter === 'ready') return isPrepared;
        if (tabFilter === 'mine') return String(o.runner_name || '').trim().toLowerCase() === runnerName.trim().toLowerCase();
        return true;
      })
      .sort(compareCinemaSeatOrders);
  }, [orders, screenFilter, tabFilter, runnerName]);

  const unclaimedReadyInScreen = useMemo(() => {
    return orders.filter((o) => {
      if (screenFilter !== 'all') {
        const loc = parseCinemaSeatLocation(o.table_number);
        if (loc?.screenNumber !== Number(screenFilter)) return false;
      }
      return isOrderPrepared(o) && !String(o.runner_name || '').trim();
    });
  }, [orders, screenFilter]);

  const handleClaimAllReady = async () => {
    if (!runnerToken || !runnerName || claimingAll || unclaimedReadyInScreen.length === 0) return;
    setClaimingAll(true);
    setActionError('');
    try {
      const results = await Promise.allSettled(
        unclaimedReadyInScreen.map((o) =>
          fetch(`${API_BASE}/runner/orders/${encodeURIComponent(o.id)}/claim?slug=${encodeURIComponent(slug)}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${runnerToken}`
            },
            body: JSON.stringify({ runner_name: runnerName })
          }).then(async (res) => {
            if (!res.ok) {
              const d = await res.json().catch(() => ({}));
              throw new Error(d?.message || 'Failed to claim');
            }
          })
        )
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) setActionError(`${failed} order(s) could not be claimed.`);
      await fetchRunnerOrders(true);
    } catch (err) {
      setActionError(err?.message || 'Could not claim ready orders.');
    } finally {
      setClaimingAll(false);
    }
  };

  const handleToggleSeatIssue = async (order) => {
    if (!runnerToken || flaggingId) return;
    const isFlagged = order.runner_flag === 'not_at_seat';
    setFlaggingId(order.id);
    setActionError('');
    try {
      const res = await fetch(`${API_BASE}/runner/orders/${encodeURIComponent(order.id)}/seat-issue?slug=${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${runnerToken}`
        },
        body: JSON.stringify({ clear: isFlagged })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Failed to flag seat issue');
      await fetchRunnerOrders(true);
    } catch (err) {
      setActionError(err?.message || 'Could not update seat status.');
    } finally {
      setFlaggingId(null);
    }
  };

  const readyCount = useMemo(() => orders.filter(isOrderPrepared).length, [orders]);
  const mineCount = useMemo(() => orders.filter((o) => String(o.runner_name || '').trim().toLowerCase() === runnerName.trim().toLowerCase()).length, [orders, runnerName]);

  if (!runnerToken) {
    return (
      <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: "'Inter', system-ui, sans-serif" }}>
        <form onSubmit={handleLogin} style={{ width: '100%', maxWidth: '380px', background: '#111827', border: '1px solid #1E293B', borderRadius: '20px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '2rem' }}>🏃</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: '1.15rem', fontWeight: 900 }}>
              {venueName ? `${venueName} · Runner` : 'Cinema Seat Runner'}
            </h2>
            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>
              {roster.length > 0 ? 'Tap your profile & enter your Runner PIN' : 'Enter your Runner Name & PIN created by Admin'}
            </div>
          </div>
          {roster.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {roster.map((r) => {
                const active = String(selectedRunnerId) === String(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => { setSelectedRunnerId(String(r.id)); setNameInput(r.name); }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '999px',
                      border: active ? '1.5px solid #F59E0B' : '1px solid #334155',
                      background: active ? 'rgba(245,158,11,0.18)' : '#0F172A',
                      color: active ? '#FDE68A' : '#CBD5E1',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {r.name}{r.assigned_screens && r.assigned_screens !== 'all' ? ` · S${r.assigned_screens}` : ''}
                  </button>
                );
              })}
            </div>
          )}
          {roster.length === 0 && (
            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#CBD5E1', display: 'block', marginBottom: '5px' }}>YOUR RUNNER NAME</label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Rahul"
                style={{ width: '100%', padding: '11px 13px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#F8FAFC', fontSize: '1rem', fontWeight: 700, boxSizing: 'border-box' }}
              />
            </div>
          )}
          <div>
            <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#CBD5E1', display: 'block', marginBottom: '5px' }}>RUNNER PIN (4–6 DIGITS)</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              style={{ width: '100%', padding: '11px 13px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#F8FAFC', fontSize: '1rem', fontWeight: 800, letterSpacing: '0.2em', boxSizing: 'border-box' }}
            />
          </div>
          {authError && (
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '10px', padding: '9px 12px' }}>
              {authError}
            </div>
          )}
          <button
            type="submit"
            disabled={authLoading}
            style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.92rem', fontWeight: 800, cursor: authLoading ? 'wait' : 'pointer' }}
          >
            {authLoading ? 'Signing in...' : 'Open Runner App →'}
          </button>
          {installPrompt && (
            <button
              type="button"
              onClick={handleInstallPwa}
              style={{ width: '100%', padding: '9px', borderRadius: '10px', border: '1px solid #10B981', background: 'rgba(16,185,129,0.12)', color: '#6EE7B7', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
            >
              📲 Install Runner App on Home Screen
            </button>
          )}
        </form>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', padding: '14px', fontFamily: "'Inter', system-ui, sans-serif", boxSizing: 'border-box' }}>
      <div style={{ maxWidth: '680px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ position: 'sticky', top: '8px', zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', background: 'rgba(17, 24, 39, 0.96)', backdropFilter: 'blur(8px)', border: '1px solid #1E293B', borderRadius: '14px', padding: '12px 14px', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
          <div>
            <div style={{ fontSize: '0.98rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>🏃 {venueName || slug} · Runner</span>
              <span style={{
                fontSize: '0.66rem',
                fontWeight: 800,
                padding: '2px 7px',
                borderRadius: '999px',
                background: isOnline ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.2)',
                color: isOnline ? '#6EE7B7' : '#FCA5A5'
              }}>
                {isOnline ? '● Live' : '● Reconnecting...'}
              </span>
            </div>
            <div style={{ fontSize: '0.74rem', color: '#94A3B8' }}>
              Signed in as <strong style={{ color: '#FBBF24' }}>{runnerName}</strong>
              {assignedScreens && assignedScreens !== 'all' ? ` · Screen ${assignedScreens}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {installPrompt && (
              <button type="button" onClick={handleInstallPwa} style={{ padding: '7px 10px', borderRadius: '9px', border: '1px solid #10B981', background: 'rgba(16,185,129,0.14)', color: '#6EE7B7', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}>
                📲 Install
              </button>
            )}
            <button type="button" onClick={() => fetchRunnerOrders(false)} style={{ padding: '7px 12px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
              {loadingOrders ? '...' : '🔄 Refresh'}
            </button>
            <button
              type="button"
              onClick={async () => {
                const tok = runnerToken;
                setRunnerToken('');
                try {
                  localStorage.removeItem(`${storagePrefix}_tok`);
                  sessionStorage.removeItem(`${storagePrefix}_tok`);
                } catch { }
                if (tok && slug) {
                  fetch(`${API_BASE}/runner/logout?slug=${encodeURIComponent(slug)}`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${tok}` }
                  }).catch(() => { });
                }
              }}
              style={{ padding: '7px 10px', borderRadius: '9px', border: '1px solid #7F1D1D', background: 'rgba(127,29,29,0.35)', color: '#FCA5A5', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
            >
              Logout
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'ready', label: `✅ Ready (${readyCount})` },
            { id: 'mine', label: `🏃 My Assigned (${mineCount})` },
            { id: 'all', label: `📋 All Active (${orders.length})` }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTabFilter(t.id)}
              style={{
                padding: '7px 12px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                border: tabFilter === t.id ? '1px solid #F59E0B' : '1px solid #334155',
                background: tabFilter === t.id ? '#F59E0B' : '#111827',
                color: tabFilter === t.id ? '#090B10' : '#CBD5E1'
              }}
            >
              {t.label}
            </button>
          ))}
          {screenList.length > 1 && (
            <select
              value={screenFilter}
              onChange={(e) => setScreenFilter(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '999px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.75rem', fontWeight: 700, marginLeft: 'auto' }}
            >
              <option value="all">All Screens</option>
              {screenList.map((scr) => <option key={scr} value={String(scr)}>Screen {scr}</option>)}
            </select>
          )}
        </div>

        {(tabFilter === 'ready' || tabFilter === 'all') && unclaimedReadyInScreen.length > 0 && (
          <button
            type="button"
            disabled={claimingAll}
            onClick={handleClaimAllReady}
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid #10B981',
              background: 'rgba(16,185,129,0.16)',
              color: '#6EE7B7',
              fontSize: '0.82rem',
              fontWeight: 900,
              cursor: claimingAll ? 'wait' : 'pointer',
              opacity: claimingAll ? 0.65 : 1
            }}
          >
            {claimingAll
              ? 'Claiming Ready Orders...'
              : `Claim All Ready (${unclaimedReadyInScreen.length})${screenFilter !== 'all' ? ` · Screen ${screenFilter}` : ''}`}
          </button>
        )}

        {actionError && (
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '10px', padding: '9px 12px' }}>
            {actionError}
          </div>
        )}

        {visibleOrders.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '42px 16px', background: '#111827', border: '1px solid #1E293B', borderRadius: '16px', color: '#94A3B8', fontSize: '0.86rem', fontWeight: 700, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <span>No seat orders in this queue right now.</span>
            {tabFilter === 'ready' && orders.length > 0 && (
              <button
                type="button"
                onClick={() => setTabFilter('all')}
                style={{ padding: '7px 14px', borderRadius: '999px', border: '1px solid #F59E0B', background: 'rgba(245,158,11,0.14)', color: '#FDE68A', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
              >
                {orders.length} in kitchen — View All Active
              </button>
            )}
          </div>
        ) : (
          visibleOrders.map((order, idx) => {
            const loc = parseCinemaSeatLocation(order.table_number);
            const prevLoc = idx > 0 ? parseCinemaSeatLocation(visibleOrders[idx - 1].table_number) : null;
            const rowGroupKey = loc ? `Screen ${loc.screenNumber} · Row ${loc.rowLabel}` : null;
            const prevRowGroupKey = prevLoc ? `Screen ${prevLoc.screenNumber} · Row ${prevLoc.rowLabel}` : null;
            const showRowHeader = Boolean(rowGroupKey && rowGroupKey !== prevRowGroupKey);
            const badge = getOrderPaymentBadge(order);
            const isPrepared = isOrderPrepared(order);
            const isSettled = order.is_settled === 1 || order.is_settled === true || order.is_settled === '1';
            const isMine = String(order.runner_name || '').trim().toLowerCase() === runnerName.trim().toLowerCase();
            return (
              <React.Fragment key={order.id}>
                {showRowHeader && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '4px 4px 0',
                    marginTop: idx > 0 ? '4px' : 0,
                    fontSize: '0.74rem',
                    fontWeight: 900,
                    color: '#94A3B8',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase'
                  }}>
                    <span>{rowGroupKey}</span>
                    <div style={{ flex: 1, height: '1px', background: '#1E293B' }} />
                  </div>
                )}
                <div style={{ background: '#111827', border: isPrepared ? '1.5px solid #10B981' : '1px solid #1E293B', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '1.18rem', fontWeight: 900, color: '#FBBF24', letterSpacing: '-0.01em' }}>
                        {loc ? `Screen ${loc.screenNumber} · Row ${loc.rowLabel} · Seat ${loc.seatNumber}` : order.table_number}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '2px' }}>
                        Order #{order.order_number || order.id} · {isIntervalOrder(order) ? '⏸️ Interval' : '⚡ Now'}
                        {order.runner_name ? ` · 🏃 ${order.runner_name}` : ''}
                      </div>
                      {order.runner_flag === 'not_at_seat' && (
                        <div style={{ marginTop: '4px', display: 'inline-block', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: 'rgba(239,68,68,0.18)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.4)' }}>
                          Customer Not at Seat · Counter Notified
                        </div>
                      )}
                    </div>
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '999px', background: badge?.bg || '#1E293B', color: badge?.color || '#CBD5E1' }}>
                      {badge?.label || 'PAID'}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.80rem', color: '#E2E8F0', background: '#0F172A', borderRadius: '10px', padding: '8px 10px' }}>
                    {(order.items || []).map((it, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{it.quantity || 1} × {it.name}</span>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.92rem', fontWeight: 900 }}>{currencySym}{Number(order.grand_total_amount || order.total_amount || 0).toFixed(0)}</span>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={flaggingId === order.id}
                        onClick={() => handleToggleSeatIssue(order)}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: order.runner_flag === 'not_at_seat' ? '1px solid #10B981' : '1px solid rgba(239,68,68,0.45)',
                          background: order.runner_flag === 'not_at_seat' ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.12)',
                          color: order.runner_flag === 'not_at_seat' ? '#6EE7B7' : '#FCA5A5',
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        {flaggingId === order.id ? '...' : order.runner_flag === 'not_at_seat' ? 'At Seat ✓' : 'Not at Seat'}
                      </button>
                      {!isMine && (
                        order.runner_name && String(order.runner_name).trim() ? (
                          <span style={{ padding: '8px 12px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#94A3B8', fontSize: '0.75rem', fontWeight: 800 }}>
                            🔒 Claimed by {order.runner_name}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={claimingId === order.id}
                            onClick={() => handleClaim(order.id)}
                            style={{ padding: '8px 12px', borderRadius: '10px', border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            {claimingId === order.id ? '...' : '🙋 Claim Order'}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        disabled={!isSettled}
                        onClick={() => {
                          if (!isSettled) return;
                          setVerifyOrder(order);
                          setCodeInput('');
                          setCodeError('');
                        }}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '10px',
                          border: 'none',
                          background: isSettled ? '#16A34A' : '#334155',
                          color: isSettled ? '#FFFFFF' : '#94A3B8',
                          fontSize: '0.80rem',
                          fontWeight: 900,
                          cursor: isSettled ? 'pointer' : 'not-allowed'
                        }}
                      >
                        {isSettled ? '🔑 Deliver (PIN)' : '⏳ Payment Unverified'}
                      </button>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            );
          })
        )}
      </div>

      {verifyOrder && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', zIndex: 1200 }}>
          <div style={{ width: '100%', maxWidth: '360px', background: '#111827', border: '1px solid #334155', borderRadius: '18px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: '0.98rem', fontWeight: 900 }}>🔑 Confirm Seat Delivery</div>
            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>
              Order #{verifyOrder.order_number || verifyOrder.id} · {verifyOrder.table_number}
            </div>
            {(verifyOrder.requires_delivery_code || verifyOrder.delivery_code) && (
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  if (codeError) setCodeError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && codeInput.trim().length === 4) {
                    handleConfirmDeliver();
                  }
                }}
                placeholder="Enter 4-digit customer PIN"
                style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #475569', background: '#0F172A', color: '#F8FAFC', fontSize: '1.25rem', fontWeight: 900, letterSpacing: '0.35em', textAlign: 'center', boxSizing: 'border-box' }}
              />
            )}
            {codeError && (
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '8px', padding: '7px 10px' }}>
                {codeError}
              </div>
            )}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setVerifyOrder(null)} style={{ padding: '9px 14px', borderRadius: '10px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="button" disabled={delivering} onClick={handleConfirmDeliver} style={{ padding: '9px 16px', borderRadius: '10px', border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: '0.80rem', fontWeight: 900, cursor: delivering ? 'wait' : 'pointer' }}>
                {delivering ? 'Verifying...' : 'Confirm Delivered'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
