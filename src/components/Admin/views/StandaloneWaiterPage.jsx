import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Bell, CheckCircle2, LogOut, RefreshCw, Utensils, Volume2, VolumeX } from 'lucide-react';

function playWaiterChime() {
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
  } catch { }
}

const REQ_LABELS = {
  waiter: { icon: '🛎️', label: 'Call Waiter' },
  water: { icon: '💧', label: 'Water Needed' },
  bill: { icon: '🧾', label: 'Ask for Bill' },
  cleaning: { icon: '🧹', label: 'Table Cleaning' },
  cutlery: { icon: '🍴', label: 'Cutlery / Napkins' }
};

function formatSpaceLabel(num, spaceType) {
  const s = String(num || '').trim();
  if (!s) return 'Table';
  if (/^(table|cabin|vip|room|seat|screen|counter)\b/i.test(s)) return s;
  const st = String(spaceType || '').toLowerCase();
  if (st === 'cabin') return `Cabin ${s}`;
  if (st === 'vip') return `VIP ${s}`;
  if (st === 'counter') return s;
  return `Table ${s}`;
}

function getDeviceId(slug) {
  const key = `touchqr_waiter_device_${slug || 'default'}`;
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = `wtr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `wtr_${Date.now()}`;
  }
}

export default function StandaloneWaiterPage({ slug = '' }) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const tokenKey = `touchqr_waiter_token_${cleanSlug}`;

  const [token, setToken] = useState(() => {
    try { return localStorage.getItem(tokenKey) || ''; } catch { return ''; }
  });
  const [waiter, setWaiter] = useState(null);
  const [restaurantName, setRestaurantName] = useState('');
  const [roster, setRoster] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [authError, setAuthError] = useState('');
  const [lockedMsg, setLockedMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState('alerts'); // 'alerts' | 'ready' | 'done'
  const [readyOrders, setReadyOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [completedOrders, setCompletedOrders] = useState([]);
  const [completedRequests, setCompletedRequests] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [queueError, setQueueError] = useState('');

  const prevAlertIdsRef = useRef(new Set());
  const firstLoadRef = useRef(true);
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return localStorage.getItem('touchqr_waiter_sound') !== '0'; } catch { return true; }
  });
  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => { soundEnabledRef.current = soundEnabled; }, [soundEnabled]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try { localStorage.setItem('touchqr_waiter_sound', next ? '1' : '0'); } catch { }
      if (next) playWaiterChime();
      return next;
    });
  };

  const formatDoneTime = (ts) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      if (!Number.isFinite(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  const resetSessionState = useCallback(() => {
    prevAlertIdsRef.current = new Set();
    firstLoadRef.current = true;
    setReadyOrders([]);
    setRequests([]);
    setCompletedOrders([]);
    setCompletedRequests([]);
    setWaiter(null);
    setToken('');
    try { localStorage.removeItem(tokenKey); } catch { }
  }, [tokenKey]);

  // Load waiter roster when logged out
  useEffect(() => {
    if (!cleanSlug || token) return;
    let active = true;
    setAuthError('');
    setLockedMsg('');
    fetch(`/api/waiter/roster?slug=${encodeURIComponent(cleanSlug)}`)
      .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }))
      .then(({ ok, status, data }) => {
        if (!active) return;
        if (!ok) {
          if (status === 403 && data?.error === 'feature_locked') {
            setLockedMsg(data?.message || 'Waiter App is not enabled in your current plan.');
          } else {
            setAuthError(data?.message || 'Unable to load waiter list.');
          }
          return;
        }
        setRestaurantName(data.restaurant_name || cleanSlug);
        setRoster(Array.isArray(data.waiters) ? data.waiters : []);
        if (Array.isArray(data.waiters) && data.waiters.length > 0) {
          setSelectedStaffId((prev) => prev || String(data.waiters[0].id));
        }
      })
      .catch(() => {
        if (active) setAuthError('Network error loading waiter list.');
      });
    return () => { active = false; };
  }, [cleanSlug, token]);

  const fetchQueue = useCallback(async () => {
    if (!token || !cleanSlug) return;
    try {
      const res = await fetch(`/api/waiter/queue?slug=${encodeURIComponent(cleanSlug)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || (res.status === 403 && data?.error === 'feature_locked')) {
        resetSessionState();
        if (data?.error === 'feature_locked') {
          setLockedMsg(data?.message || 'Waiter App is not enabled in your current plan.');
        } else {
          setAuthError(data?.message || 'Session expired. Please sign in again.');
        }
        return;
      }
      if (!res.ok) {
        setQueueError(data?.message || 'Could not load queue.');
        return;
      }
      setQueueError('');
      setWaiter(data.waiter || null);
      const nextReady = Array.isArray(data.readyOrders) ? data.readyOrders : [];
      const nextReqs = Array.isArray(data.requests) ? data.requests : [];
      setReadyOrders(nextReady);
      setRequests(nextReqs);
      setCompletedOrders(Array.isArray(data.completedOrders) ? data.completedOrders : []);
      setCompletedRequests(Array.isArray(data.completedRequests) ? data.completedRequests : []);

      // Sound alert on new items (skip initial hydration)
      const currentIds = new Set([
        ...nextReady.map((o) => `o:${o.id}`),
        ...nextReqs.map((r) => `r:${r.id}`)
      ]);
      if (!firstLoadRef.current) {
        let hasNew = false;
        for (const id of currentIds) {
          if (!prevAlertIdsRef.current.has(id)) {
            hasNew = true;
            break;
          }
        }
        if (hasNew) {
          if (soundEnabledRef.current) playWaiterChime();
          try { if (navigator.vibrate) navigator.vibrate([180, 90, 180]); } catch { }
        }
      }
      firstLoadRef.current = false;
      prevAlertIdsRef.current = currentIds;
    } catch {
      setQueueError('Connection lost. Retrying...');
    }
  }, [token, cleanSlug, resetSessionState]);

  useEffect(() => {
    if (!token) return;
    fetchQueue();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchQueue();
    }, 6000);
    const onVis = () => { if (document.visibilityState === 'visible') fetchQueue(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [token, fetchQueue]);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!selectedStaffId || !pin) return;
    setLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/waiter/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: cleanSlug,
          staff_id: Number(selectedStaffId),
          pin: pin.trim(),
          device_id: getDeviceId(cleanSlug)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data?.message || 'Login failed.');
        return;
      }
      try { localStorage.setItem(tokenKey, data.token); } catch { }
      setToken(data.token);
      setWaiter(data.waiter || null);
      setRestaurantName(data?.restaurant?.name || restaurantName);
      setPin('');
    } catch {
      setAuthError('Network error during login.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch(`/api/waiter/logout?slug=${encodeURIComponent(cleanSlug)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch { }
    resetSessionState();
  };

  const handleServeOrder = async (orderId) => {
    setBusyId(`o:${orderId}`);
    setQueueError('');
    try {
      const res = await fetch(`/api/waiter/orders/${orderId}/serve?slug=${encodeURIComponent(cleanSlug)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        resetSessionState();
        setAuthError(data?.message || 'Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        setQueueError(data?.message || 'Could not mark order as served.');
        return;
      }
      await fetchQueue();
    } catch {
      setQueueError('Network error while marking order served.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDoneRequest = async (reqId) => {
    setBusyId(`r:${reqId}`);
    setQueueError('');
    try {
      const res = await fetch(`/api/waiter/requests/${reqId}/done?slug=${encodeURIComponent(cleanSlug)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        resetSessionState();
        setAuthError(data?.message || 'Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        setQueueError(data?.message || 'Could not mark request as done.');
        return;
      }
      await fetchQueue();
    } catch {
      setQueueError('Network error while completing request.');
    } finally {
      setBusyId(null);
    }
  };

  if (lockedMsg) {
    return (
      <div style={{ minHeight: '100dvh', background: '#020617', color: '#F8FAFC', fontFamily: "'Inter', system-ui, sans-serif", display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', textAlign: 'center' }}>
        <div style={{ maxWidth: '380px', padding: '24px', borderRadius: '18px', background: '#0F172A', border: '1px solid #334155' }}>
          <div style={{ fontSize: '2.2rem', marginBottom: '10px' }}>🔒</div>
          <h2 style={{ margin: '0 0 8px', fontSize: '1.15rem', fontWeight: 900 }}>Waiter App Locked</h2>
          <p style={{ margin: 0, fontSize: '0.86rem', color: '#94A3B8' }}>{lockedMsg}</p>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', fontFamily: "'Inter', system-ui, sans-serif", display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
        <form onSubmit={handleLogin} style={{ width: '100%', maxWidth: '380px', background: '#0F172A', border: '1px solid #1E293B', borderRadius: '16px', padding: '24px 20px' }}>
          <div style={{ textAlign: 'center', marginBottom: '18px' }}>
            <div style={{ fontSize: '2rem' }}>🧑‍🍳</div>
            <h1 style={{ margin: '6px 0 2px', fontSize: '1.25rem', fontWeight: 900 }}>Waiter Login</h1>
            <div style={{ fontSize: '0.80rem', color: '#94A3B8' }}>{restaurantName || cleanSlug}</div>
          </div>

          {authError && (
            <div style={{ marginBottom: '12px', padding: '10px', borderRadius: '10px', background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.4)', color: '#FCA5A5', fontSize: '0.78rem', fontWeight: 700 }}>
              {authError}
            </div>
          )}

          <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#94A3B8', marginBottom: '6px' }}>Select Your Name</label>
          <select
            value={selectedStaffId}
            onChange={(e) => setSelectedStaffId(e.target.value)}
            required
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #334155', background: '#020617', color: '#F8FAFC', fontSize: '1rem', marginBottom: '14px', boxSizing: 'border-box' }}
          >
            {roster.length === 0 && <option value="">No waiters added yet</option>}
            {roster.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>

          <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#94A3B8', marginBottom: '6px' }}>Enter 4–6 Digit PIN</label>
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="••••"
            required
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #334155', background: '#020617', color: '#F8FAFC', fontSize: '1.2rem', letterSpacing: '0.25em', textAlign: 'center', marginBottom: '16px', boxSizing: 'border-box' }}
          />

          <button
            type="submit"
            disabled={loading || roster.length === 0}
            style={{ width: '100%', padding: '13px', borderRadius: '12px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.96rem', fontWeight: 800, cursor: loading ? 'wait' : 'pointer' }}
          >
            {loading ? 'Signing in...' : 'Start Shift →'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: '#0B1120', color: '#F8FAFC', fontFamily: "'Inter', system-ui, sans-serif", paddingBottom: '78px' }}>
      {/* Top Bar */}
      <header style={{ position: 'sticky', top: 0, zIndex: 20, background: '#0F172A', borderBottom: '1px solid #1E293B', padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.94rem', fontWeight: 900, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            🧑‍🍳 {waiter?.name || 'Waiter'}
          </div>
          <div style={{ fontSize: '0.68rem', color: '#4ADE80', fontWeight: 700 }}>● Live • {restaurantName || cleanSlug}</div>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={toggleSound}
            style={{ padding: '8px', borderRadius: '9px', border: soundEnabled ? '1px solid rgba(74,222,128,0.45)' : '1px solid #334155', background: soundEnabled ? 'rgba(16,185,129,0.14)' : '#1E293B', color: soundEnabled ? '#4ADE80' : '#94A3B8', cursor: 'pointer', display: 'inline-flex' }}
            title={soundEnabled ? 'Sound Alerts ON (tap to mute)' : 'Sound Muted (tap to enable & test)'}
          >
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          <button type="button" onClick={fetchQueue} style={{ padding: '8px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', cursor: 'pointer', display: 'inline-flex' }} title="Refresh">
            <RefreshCw size={16} />
          </button>
          <button type="button" onClick={handleLogout} style={{ padding: '8px 10px', borderRadius: '9px', border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.12)', color: '#FCA5A5', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', fontWeight: 700 }}>
            <LogOut size={14} /> Exit
          </button>
        </div>
      </header>

      {queueError && (
        <div style={{ margin: '10px 14px 0', padding: '8px 12px', borderRadius: '10px', background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.35)', color: '#FCD34D', fontSize: '0.76rem', fontWeight: 700 }}>
          {queueError}
        </div>
      )}

      <main style={{ padding: '12px 14px', maxWidth: '640px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {tab === 'alerts' && (
          requests.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 16px', color: '#64748B', fontSize: '0.88rem' }}>
              <div style={{ fontSize: '2rem', marginBottom: '8px' }}>✅</div>
              No active table alerts right now.
            </div>
          ) : (
            requests.map((sr) => {
              const meta = REQ_LABELS[String(sr.request_type || '').toLowerCase()] || { icon: '🛎️', label: sr.request_type || 'Request' };
              return (
                <div key={sr.id} style={{ background: '#0F172A', border: '1.5px solid #F59E0B', borderRadius: '14px', padding: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.96rem', fontWeight: 900, color: '#FDE68A' }}>
                      {meta.icon} {formatSpaceLabel(sr.table_number)}
                    </div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#F8FAFC', marginTop: '2px' }}>{meta.label}</div>
                    {sr.message && <div style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '3px' }}>{sr.message}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === `r:${sr.id}`}
                    onClick={() => handleDoneRequest(sr.id)}
                    style={{ padding: '10px 14px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer', flexShrink: 0 }}
                  >
                    {busyId === `r:${sr.id}` ? '...' : 'Done ✓'}
                  </button>
                </div>
              );
            })
          )
        )}

        {tab === 'ready' && (
          readyOrders.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 16px', color: '#64748B', fontSize: '0.88rem' }}>
              <div style={{ fontSize: '2rem', marginBottom: '8px' }}>🍳</div>
              No orders ready for pickup yet.
            </div>
          ) : (
            readyOrders.map((o) => (
              <div key={o.id} style={{ background: '#0F172A', border: '1.5px solid #10B981', borderRadius: '14px', padding: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                  <div>
                    <span style={{ fontSize: '1rem', fontWeight: 900, color: '#6EE7B7' }}>
                      {formatSpaceLabel(o.table_number, o.space_type)}
                    </span>
                    <span style={{ fontSize: '0.76rem', color: '#94A3B8', marginLeft: '8px' }}>
                      #{o.order_number || o.id}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === `o:${o.id}`}
                    onClick={() => handleServeOrder(o.id)}
                    style={{ padding: '8px 14px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {busyId === `o:${o.id}` ? '...' : 'Mark Served ✓'}
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.82rem' }}>
                  {(o.items || []).map((it, idx) => (
                    <div key={idx} style={{ color: '#E2E8F0' }}>
                      <strong>{it.quantity || 1}×</strong> {it.name}
                      {it.variant && it.variant !== 'full' ? ` (${it.variant})` : ''}
                      {Array.isArray(it.modifiers) && it.modifiers.length > 0 && (
                        <span style={{ color: '#94A3B8', fontSize: '0.74rem' }}> • {it.modifiers.map((m) => m.name || m).join(', ')}</span>
                      )}
                    </div>
                  ))}
                </div>
                {o.notes && (
                  <div style={{ marginTop: '8px', padding: '6px 9px', borderRadius: '8px', background: 'rgba(245,158,11,0.14)', color: '#FCD34D', fontSize: '0.74rem', fontWeight: 700 }}>
                    📝 {o.notes}
                  </div>
                )}
              </div>
            ))
          )
        )}

        {tab === 'done' && (
          <>
            <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#0F172A', border: '1px solid #1E293B', fontSize: '0.82rem', fontWeight: 800, color: '#38BDF8' }}>
              Today: {completedOrders.length} Orders Served • {completedRequests.length} Alerts Done
            </div>
            {completedOrders.length === 0 && completedRequests.length === 0 && (
              <div style={{ textAlign: 'center', padding: '36px 16px', color: '#64748B', fontSize: '0.86rem' }}>
                No completed tasks yet today.
              </div>
            )}
            {completedOrders.map((o) => (
              <div key={`do:${o.id}`} style={{ padding: '10px 12px', borderRadius: '10px', background: '#0F172A', border: '1px solid #1E293B', fontSize: '0.80rem', color: '#CBD5E1', display: 'flex', justifyContent: 'space-between' }}>
                <span>✅ {formatSpaceLabel(o.table_number, o.space_type)} • #{o.order_number || o.id}</span>
                <span style={{ color: '#64748B', fontSize: '0.72rem' }}>Served{formatDoneTime(o.done_at) ? ` • ${formatDoneTime(o.done_at)}` : ''}</span>
              </div>
            ))}
            {completedRequests.map((sr) => (
              <div key={`dr:${sr.id}`} style={{ padding: '10px 12px', borderRadius: '10px', background: '#0F172A', border: '1px solid #1E293B', fontSize: '0.80rem', color: '#CBD5E1', display: 'flex', justifyContent: 'space-between' }}>
                <span>🛎️ {formatSpaceLabel(sr.table_number)} • {sr.request_type}</span>
                <span style={{ color: '#64748B', fontSize: '0.72rem' }}>Done{formatDoneTime(sr.done_at) ? ` • ${formatDoneTime(sr.done_at)}` : ''}</span>
              </div>
            ))}
          </>
        )}
      </main>

      {/* Bottom Navigation */}
      <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30, background: '#0F172A', borderTop: '1px solid #1E293B', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <button type="button" onClick={() => setTab('alerts')} style={{ padding: '10px 4px', border: 'none', background: 'transparent', color: tab === 'alerts' ? '#FBBF24' : '#64748B', fontSize: '0.74rem', fontWeight: 800, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', cursor: 'pointer' }}>
          <Bell size={18} /> Alerts ({requests.length})
        </button>
        <button type="button" onClick={() => setTab('ready')} style={{ padding: '10px 4px', border: 'none', background: 'transparent', color: tab === 'ready' ? '#4ADE80' : '#64748B', fontSize: '0.74rem', fontWeight: 800, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', cursor: 'pointer' }}>
          <Utensils size={18} /> Ready ({readyOrders.length})
        </button>
        <button type="button" onClick={() => setTab('done')} style={{ padding: '10px 4px', border: 'none', background: 'transparent', color: tab === 'done' ? '#38BDF8' : '#64748B', fontSize: '0.74rem', fontWeight: 800, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', cursor: 'pointer' }}>
          <CheckCircle2 size={18} /> Done ({completedOrders.length + completedRequests.length})
        </button>
      </nav>
    </div>
  );
}
