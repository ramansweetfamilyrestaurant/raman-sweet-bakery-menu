import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';

const API_BASE = (import.meta.env?.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') : '') + '/api';

const REQ_LABELS = {
  water: '💧 Drinking Water',
  bill: '🧾 Room Folio / Bill',
  waiter: '🛎️ Staff Attendant',
  clean: '🧹 Housekeeping',
  amenities: '🪥 Towels & Toiletries',
  laundry: '👔 Laundry Pickup'
};

const ROLE_LABELS = {
  all: 'All (Food + Housekeeping)',
  room_service: 'Room Service',
  housekeeping: 'Housekeeping'
};

function getOrCreateStaffDeviceId() {
  try {
    let id = localStorage.getItem('tq_hotel_staff_device_id');
    if (!id) {
      id = `hs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('tq_hotel_staff_device_id', id);
    }
    return id;
  } catch {
    return `hs_${Date.now().toString(36)}`;
  }
}

function playStaffChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
    setTimeout(() => { ctx.close().catch(() => {}); }, 500);
  } catch {}
}

export default function StandaloneHotelStaffPage({ slug = '' }) {
  const storagePrefix = `tq_hstaff_${slug || 'default'}`;
  const [token, setToken] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_tok`) || ''; } catch { return ''; }
  });
  const [staffName, setStaffName] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_name`) || ''; } catch { return ''; }
  });
  const [staffRole, setStaffRole] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_role`) || 'all'; } catch { return 'all'; }
  });
  const [roster, setRoster] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [nameInput, setNameInput] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_name`) || ''; } catch { return ''; }
  });
  const [pinInput, setPinInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);

  const [venueName, setVenueName] = useState('');
  const [currencySym, setCurrencySym] = useState('₹');
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [completedOrders, setCompletedOrders] = useState([]);
  const [completedRequests, setCompletedRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [tab, setTab] = useState(() => (staffRole === 'housekeeping' ? 'requests' : 'food'));
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return localStorage.getItem(`${storagePrefix}_sound`) !== '0'; } catch { return true; }
  });
  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);
  const prevAlertIdsRef = useRef(null);

  const canSeeFood = staffRole === 'all' || staffRole === 'room_service';

  useEffect(() => {
    if (!canSeeFood && tab === 'food') setTab('requests');
  }, [canSeeFood, tab]);

  // Dynamic PWA manifest for Hotel Staff App
  useEffect(() => {
    if (!slug) return undefined;
    const origin = window.location.origin;
    const appTitle = venueName ? `${venueName} Staff` : 'Hotel Staff';
    const manifest = {
      name: appTitle.slice(0, 32),
      short_name: 'Staff',
      start_url: `${origin}/${encodeURIComponent(slug)}/staff`,
      scope: '/',
      display: 'standalone',
      theme_color: '#0B1120',
      background_color: '#0B1120',
      icons: [
        { src: `${origin}/icon-192.png?v=2`, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: `${origin}/icon-512.png?v=2`, sizes: '512x512', type: 'image/png', purpose: 'any' }
      ]
    };
    const link = document.querySelector('link[rel="manifest"]');
    const prevHref = link ? link.getAttribute('href') : '/manifest.json?v=2';
    if (link) link.setAttribute('href', `data:application/manifest+json;charset=utf-8,${encodeURIComponent(JSON.stringify(manifest))}`);
    return () => { if (link && prevHref) link.setAttribute('href', prevHref); };
  }, [slug, venueName]);

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallPrompt(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  // Wake Lock while signed in
  useEffect(() => {
    if (!token || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let sentinel = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        if (!cancelled && document.visibilityState === 'visible') {
          const s = await navigator.wakeLock.request('screen');
          if (cancelled) s.release().catch(() => {}); else sentinel = s;
        }
      } catch {}
    };
    const onVis = () => { if (document.visibilityState === 'visible') acquire(); };
    acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) sentinel.release().catch(() => {});
    };
  }, [token]);

  useEffect(() => {
    if (token || !slug) return;
    fetch(`${API_BASE}/hotel-staff/roster?slug=${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.restaurant_name) setVenueName(d.restaurant_name);
        if (Array.isArray(d?.staff)) setRoster(d.staff);
      })
      .catch(() => {});
  }, [token, slug]);

  const fetchQueue = useCallback(async (silent = false) => {
    if (!token || !slug) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/hotel-staff/queue?slug=${encodeURIComponent(slug)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        setToken('');
        try { localStorage.removeItem(`${storagePrefix}_tok`); } catch {}
        setAuthError(data?.message || 'Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) throw new Error(data?.message || 'Failed to refresh queue');
      const nextOrders = Array.isArray(data.orders) ? data.orders : [];
      const nextReqs = Array.isArray(data.requests) ? data.requests : [];
      const ids = [
        ...nextOrders.filter((o) => o.kitchen_prepared === 1 || o.kitchen_prepared === true || String(o.status || '').toLowerCase() === 'ready').map((o) => `o_${o.id}`),
        ...nextReqs.map((r) => `r_${r.id}`)
      ];
      if (prevAlertIdsRef.current !== null && ids.some((id) => !prevAlertIdsRef.current.has(id))) {
        if (soundEnabledRef.current) playStaffChime();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([150, 80, 150]);
        }
      }
      prevAlertIdsRef.current = new Set(ids);
      setOrders(nextOrders);
      setRequests(nextReqs);
      setCompletedOrders(Array.isArray(data.completed_orders) ? data.completed_orders : []);
      setCompletedRequests(Array.isArray(data.completed_requests) ? data.completed_requests : []);
      setIsOnline(true);
      setActionError('');
      if (data.restaurant_name) setVenueName(data.restaurant_name);
      if (data.currency_symbol) setCurrencySym(data.currency_symbol);
      if (data.staff?.name) setStaffName(data.staff.name);
      if (data.staff?.role) setStaffRole(data.staff.role);
    } catch (err) {
      setIsOnline(false);
      setActionError(err?.message || 'Weak signal — retrying...');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [token, slug, storagePrefix]);

  useEffect(() => {
    if (!token) return undefined;
    fetchQueue(false);
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchQueue(true);
    }, 7000);
    const onVis = () => { if (document.visibilityState === 'visible') fetchQueue(true); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [token, fetchQueue]);

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    try { await installPrompt.prompt(); setInstallPrompt(null); } catch {}
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    const cleanPin = pinInput.trim();
    if (!selectedStaffId && !nameInput.trim()) {
      setAuthError('Select your Staff profile or enter your Name.');
      return;
    }
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setAuthError('Enter your 4 to 6 digit Staff PIN.');
      return;
    }
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch(`${API_BASE}/hotel-staff/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          staff_id: selectedStaffId ? Number(selectedStaffId) : undefined,
          name: nameInput.trim() || undefined,
          pin: cleanPin,
          device_id: getOrCreateStaffDeviceId()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) throw new Error(data?.message || data?.error || 'Login failed');
      const vName = data.staff?.name || nameInput.trim();
      const vRole = data.staff?.role || 'all';
      setStaffName(vName);
      setStaffRole(vRole);
      setTab(vRole === 'housekeeping' ? 'requests' : 'food');
      setToken(data.token);
      setPinInput('');
      try {
        localStorage.setItem(`${storagePrefix}_tok`, data.token);
        localStorage.setItem(`${storagePrefix}_name`, vName);
        localStorage.setItem(`${storagePrefix}_role`, vRole);
      } catch {}
    } catch (err) {
      setAuthError(err?.message || 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    const tok = token;
    prevAlertIdsRef.current = null;
    setOrders([]);
    setRequests([]);
    setCompletedOrders([]);
    setCompletedRequests([]);
    setToken('');
    try { localStorage.removeItem(`${storagePrefix}_tok`); } catch {}
    if (tok && slug) {
      fetch(`${API_BASE}/hotel-staff/logout?slug=${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}` }
      }).catch(() => {});
    }
  };

  const runApi = async (key, path, method = 'PATCH') => {
    if (!token || busyKey) return;
    setBusyKey(key);
    setActionError('');
    try {
      const res = await fetch(`${API_BASE}${path}?slug=${encodeURIComponent(slug)}`, {
        method,
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Action failed');
      await fetchQueue(true);
    } catch (err) {
      setActionError(err?.message || 'Could not update item');
    } finally {
      setBusyKey('');
    }
  };

  const readyFoodCount = useMemo(
    () => orders.filter((o) => o.kitchen_prepared === 1 || o.kitchen_prepared === true || String(o.status || '').toLowerCase() === 'ready').length,
    [orders]
  );

  if (!token) {
    return (
      <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: "'Inter', system-ui, sans-serif" }}>
        <form onSubmit={handleLogin} style={{ width: '100%', maxWidth: '380px', background: '#111827', border: '1px solid #1E293B', borderRadius: '20px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '2rem' }}>🏨</div>
            <h2 style={{ margin: '6px 0 4px', fontSize: '1.15rem', fontWeight: 900 }}>{venueName ? `${venueName} · Staff` : 'Hotel Staff App'}</h2>
            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>{roster.length > 0 ? 'Tap your profile & enter your PIN' : 'Enter your Staff Name & PIN'}</div>
          </div>
          {roster.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {roster.map((s) => {
                const active = String(selectedStaffId) === String(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => { setSelectedStaffId(String(s.id)); setNameInput(s.name); }}
                    style={{
                      padding: '7px 12px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer',
                      border: active ? '1.5px solid #60A5FA' : '1px solid #334155',
                      background: active ? 'rgba(59,130,246,0.18)' : '#0F172A',
                      color: active ? '#BFDBFE' : '#CBD5E1'
                    }}
                  >
                    {s.name} · {s.role === 'housekeeping' ? 'HK' : s.role === 'room_service' ? 'RS' : 'All'}
                  </button>
                );
              })}
            </div>
          ) : (
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Staff Name (e.g. Sunita)"
              style={{ width: '100%', padding: '11px 13px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#F8FAFC', fontSize: '1rem', fontWeight: 700, boxSizing: 'border-box' }}
            />
          )}
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="4–6 digit PIN"
            style={{ width: '100%', padding: '11px 13px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#F8FAFC', fontSize: '1rem', fontWeight: 800, letterSpacing: '0.2em', boxSizing: 'border-box' }}
          />
          {authError && (
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '10px', padding: '9px 12px' }}>
              {authError}
            </div>
          )}
          <button type="submit" disabled={authLoading} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.92rem', fontWeight: 800, cursor: authLoading ? 'wait' : 'pointer' }}>
            {authLoading ? 'Signing in...' : 'Open Staff App →'}
          </button>
          {installPrompt && (
            <button type="button" onClick={handleInstall} style={{ width: '100%', padding: '9px', borderRadius: '10px', border: '1px solid #10B981', background: 'rgba(16,185,129,0.12)', color: '#6EE7B7', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
              📲 Install Staff App on Home Screen
            </button>
          )}
        </form>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', padding: '10px', fontFamily: "'Inter', system-ui, sans-serif", boxSizing: 'border-box' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ position: 'sticky', top: '6px', zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', background: 'rgba(17,24,39,0.96)', backdropFilter: 'blur(8px)', border: '1px solid #1E293B', borderRadius: '13px', padding: '10px 12px', boxShadow: '0 8px 24px rgba(0,0,0,0.35)' }}>
          <div>
            <div style={{ fontSize: '0.96rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>🏨 {venueName || slug} · Staff</span>
              <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: isOnline ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.2)', color: isOnline ? '#6EE7B7' : '#FCA5A5' }}>
                {isOnline ? '● Live' : '● Reconnecting...'}
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
              <strong style={{ color: '#93C5FD' }}>{staffName}</strong> · {ROLE_LABELS[staffRole] || staffRole}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
            {installPrompt && (
              <button type="button" onClick={handleInstall} style={{ padding: '7px 10px', borderRadius: '9px', border: '1px solid #10B981', background: 'rgba(16,185,129,0.14)', color: '#6EE7B7', fontSize: '0.73rem', fontWeight: 800, cursor: 'pointer' }}>
                📲 Install
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                try { localStorage.setItem(`${storagePrefix}_sound`, next ? '1' : '0'); } catch {}
                if (next) playStaffChime();
              }}
              style={{ padding: '7px 10px', borderRadius: '9px', border: soundEnabled ? '1px solid #3B82F6' : '1px solid #475569', background: soundEnabled ? 'rgba(59,130,246,0.18)' : '#1E293B', color: soundEnabled ? '#93C5FD' : '#94A3B8', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer' }}
            >
              {soundEnabled ? '🔔 Sound' : '🔇 Muted'}
            </button>
            <button type="button" onClick={() => fetchQueue(false)} style={{ padding: '7px 11px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
              {loading ? '...' : '🔄 Refresh'}
            </button>
            <button type="button" onClick={handleLogout} style={{ padding: '7px 10px', borderRadius: '9px', border: '1px solid #7F1D1D', background: 'rgba(127,29,29,0.35)', color: '#FCA5A5', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer' }}>
              Logout
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {canSeeFood && (
            <button
              type="button"
              onClick={() => setTab('food')}
              style={{ padding: '8px 14px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', border: tab === 'food' ? '1px solid #60A5FA' : '1px solid #334155', background: tab === 'food' ? '#2563EB' : '#111827', color: tab === 'food' ? '#FFFFFF' : '#CBD5E1' }}
            >
              🍽️ Room Food ({orders.length}{readyFoodCount > 0 ? ` · ${readyFoodCount} ready` : ''})
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('requests')}
            style={{ padding: '8px 14px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', border: tab === 'requests' ? '1px solid #167A55' : '1px solid #334155', background: tab === 'requests' ? '#167A55' : '#111827', color: tab === 'requests' ? '#FFFFFF' : '#CBD5E1' }}
          >
            🛎️ Guest Requests ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('done')}
            style={{ padding: '8px 14px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', border: tab === 'done' ? '1px solid #64748B' : '1px solid #334155', background: tab === 'done' ? '#334155' : '#111827', color: tab === 'done' ? '#FFFFFF' : '#CBD5E1' }}
          >
            ✅ Done Today ({completedOrders.length + completedRequests.length})
          </button>
        </div>

        {actionError && (
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '10px', padding: '9px 12px' }}>
            {actionError}
          </div>
        )}

        {tab === 'food' && canSeeFood ? (
          orders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '42px 16px', background: '#111827', border: '1px solid #1E293B', borderRadius: '16px', color: '#94A3B8', fontSize: '0.84rem', fontWeight: 700 }}>
              No active room food orders right now.
            </div>
          ) : (
            orders.map((ord) => {
              const isPrepared = ord.kitchen_prepared === 1 || ord.kitchen_prepared === true || String(ord.status || '').toLowerCase() === 'ready';
              const isMine = String(ord.runner_name || '').trim().toLowerCase() === staffName.trim().toLowerCase();
              const claimedByOther = Boolean(ord.runner_name && String(ord.runner_name).trim() && !isMine);
              return (
                <div key={ord.id} style={{ background: '#111827', border: isPrepared ? '1.5px solid #10B981' : '1px solid #1E293B', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '1.14rem', fontWeight: 900, color: '#93C5FD' }}>
                        {/^room/i.test(String(ord.table_number || '')) ? ord.table_number : `Room ${ord.table_number}`}
                      </div>
                      <div style={{ fontSize: '0.73rem', color: '#94A3B8' }}>
                        Order #{ord.order_number || ord.id} · {isPrepared ? '✅ Ready in Kitchen' : '🍳 Preparing'}
                        {ord.runner_name ? ` · ${ord.runner_name}` : ''}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '999px', background: ord.payment_method === 'room_folio' ? 'rgba(59,130,246,0.18)' : 'rgba(16,185,129,0.16)', color: ord.payment_method === 'room_folio' ? '#93C5FD' : '#6EE7B7' }}>
                      {ord.payment_method === 'room_folio' ? 'ROOM BILL' : (ord.is_settled ? 'PAID' : 'UNPAID')}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#E2E8F0', background: '#0F172A', borderRadius: '10px', padding: '8px 10px' }}>
                    {(ord.items || []).map((it, idx) => (
                      <div key={idx}>{it.quantity || 1} × {it.name}</div>
                    ))}
                    {ord.notes && <div style={{ marginTop: '4px', fontSize: '0.73rem', color: '#FDE68A', fontWeight: 700 }}>{ord.notes}</div>}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.9rem', fontWeight: 900 }}>{currencySym}{Number(ord.grand_total_amount || ord.total_amount || 0).toFixed(0)}</span>
                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                      {!isMine && (
                        claimedByOther ? (
                          <span style={{ padding: '8px 11px', borderRadius: '10px', border: '1px solid #334155', background: '#0F172A', color: '#94A3B8', fontSize: '0.74rem', fontWeight: 800 }}>
                            🔒 Accepted by {ord.runner_name}
                          </span>
                        ) : (
                          <button type="button" disabled={busyKey === `oc_${ord.id}`} onClick={() => runApi(`oc_${ord.id}`, `/hotel-staff/orders/${ord.id}/claim`)} style={{ padding: '8px 12px', borderRadius: '10px', border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
                            🙋 Accept
                          </button>
                        )
                      )}
                      <button type="button" disabled={busyKey === `od_${ord.id}` || claimedByOther} onClick={() => runApi(`od_${ord.id}`, `/hotel-staff/orders/${ord.id}/deliver`)} style={{ padding: '8px 14px', borderRadius: '10px', border: 'none', background: claimedByOther ? '#334155' : '#167A55', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 800, cursor: claimedByOther ? 'not-allowed' : 'pointer' }}>
                        ✓ Mark Delivered
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )
        ) : tab === 'done' ? (
          completedOrders.length === 0 && completedRequests.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '42px 16px', background: '#111827', border: '1px solid #1E293B', borderRadius: '16px', color: '#94A3B8', fontSize: '0.84rem', fontWeight: 700 }}>
              No completed orders or requests yet today.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {completedOrders.map((ord) => (
                <div key={`do_${ord.id}`} style={{ background: '#111827', border: '1px solid #1E293B', borderRadius: '14px', padding: '12px 14px', opacity: 0.9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ fontWeight: 900, fontSize: '0.96rem', color: '#6EE7B7' }}>
                      🍽️ {/^room/i.test(String(ord.table_number || '')) ? ord.table_number : `Room ${ord.table_number}`} · #{ord.order_number || ord.id}
                    </div>
                    <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#CBD5E1' }}>
                      {currencySym}{Number(ord.grand_total_amount || ord.total_amount || 0).toFixed(0)}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginTop: '3px' }}>
                    {ord.runner_name ? `By ${ord.runner_name} · ` : ''}{(ord.updated_at || ord.created_at) ? new Date(ord.updated_at || ord.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : ''}
                  </div>
                </div>
              ))}
              {completedRequests.map((req) => (
                <div key={`dr_${req.id}`} style={{ background: '#111827', border: '1px solid #1E293B', borderRadius: '14px', padding: '12px 14px', opacity: 0.9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ fontWeight: 900, fontSize: '0.96rem', color: '#6EE7B7' }}>
                      {/^room/i.test(String(req.table_number || '')) ? req.table_number : `Room ${req.table_number}`}
                    </div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#1E293B', color: '#CBD5E1' }}>
                      {REQ_LABELS[String(req.request_type || '').toLowerCase()] || req.request_type}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginTop: '3px' }}>
                    {req.assigned_staff_name ? `By ${req.assigned_staff_name} · ` : ''}{(req.resolved_at || req.created_at) ? new Date(req.resolved_at || req.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : ''}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          requests.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '42px 16px', background: '#111827', border: '1px solid #1E293B', borderRadius: '16px', color: '#94A3B8', fontSize: '0.84rem', fontWeight: 700 }}>
              No pending guest requests right now.
            </div>
          ) : (
            requests.map((req) => {
              const isMine = String(req.assigned_staff_name || '').trim().toLowerCase() === staffName.trim().toLowerCase();
              const claimedByOther = Boolean(req.assigned_staff_name && String(req.assigned_staff_name).trim() && !isMine);
              return (
                <div key={req.id} style={{ background: '#111827', border: isMine ? '1.5px solid #60A5FA' : '1px solid #1E293B', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ fontSize: '1.12rem', fontWeight: 900, color: '#FBBF24' }}>
                      {/^room/i.test(String(req.table_number || '')) ? req.table_number : `Room ${req.table_number}`}
                    </div>
                    <span style={{ fontSize: '0.74rem', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', background: '#1E293B', color: '#E2E8F0' }}>
                      {REQ_LABELS[String(req.request_type || '').toLowerCase()] || req.request_type}
                    </span>
                  </div>
                  {req.note && <div style={{ fontSize: '0.8rem', color: '#CBD5E1', background: '#0F172A', borderRadius: '9px', padding: '7px 10px' }}>{req.note}</div>}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                    {!isMine && (
                      claimedByOther ? (
                        <span style={{ padding: '7px 11px', borderRadius: '9px', border: '1px solid #334155', background: '#0F172A', color: '#94A3B8', fontSize: '0.74rem', fontWeight: 800 }}>
                          🔒 Accepted by {req.assigned_staff_name}
                        </span>
                      ) : (
                        <button type="button" disabled={busyKey === `rc_${req.id}`} onClick={() => runApi(`rc_${req.id}`, `/hotel-staff/requests/${req.id}/claim`)} style={{ padding: '7px 12px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
                          🙋 Accept
                        </button>
                      )
                    )}
                    <button type="button" disabled={busyKey === `rd_${req.id}` || claimedByOther} onClick={() => runApi(`rd_${req.id}`, `/hotel-staff/requests/${req.id}/done`)} style={{ padding: '7px 14px', borderRadius: '9px', border: 'none', background: claimedByOther ? '#334155' : '#167A55', color: '#FFFFFF', fontSize: '0.78rem', fontWeight: 800, cursor: claimedByOther ? 'not-allowed' : 'pointer' }}>
                      ✓ Mark Done
                    </button>
                  </div>
                </div>
              );
            })
          )
        )}
      </div>
    </div>
  );
}
