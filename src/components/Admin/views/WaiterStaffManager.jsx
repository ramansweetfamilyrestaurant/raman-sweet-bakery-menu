import React, { useState, useEffect, useCallback, useMemo } from 'react';
import QRCode from 'qrcode';
import { Copy, KeyRound, LockOpen, LogOut, Plus, QrCode, Trash2, Users } from 'lucide-react';
import {
  fetchWaiters,
  createWaiter,
  updateWaiter,
  forceLogoutWaiter,
  forceLogoutAllWaiters,
  deleteWaiter
} from '../../../api/client';

export default function WaiterStaffManager({ restaurantSlug = '', token = null, defaultOpen = false }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [showQr, setShowQr] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [waiters, setWaiters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [creating, setCreating] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [resetPinId, setResetPinId] = useState(null);
  const [resetPinValue, setResetPinValue] = useState('');

  const waiterAppUrl = useMemo(() => {
    if (typeof window === 'undefined' || !restaurantSlug) return '';
    return `${window.location.origin}/${encodeURIComponent(restaurantSlug)}/waiter`;
  }, [restaurantSlug]);

  const loadWaiters = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchWaiters(token);
      setWaiters(Array.isArray(res?.waiters) ? res.waiters : []);
    } catch (e) {
      setError(e?.message || 'Could not load waiters');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (open) loadWaiters();
  }, [open, loadWaiters]);

  useEffect(() => {
    if (!showQr || !waiterAppUrl) return;
    QRCode.toDataURL(waiterAppUrl, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
      .then((u) => setQrUrl(u))
      .catch(() => setQrUrl(''));
  }, [showQr, waiterAppUrl]);

  const handleCopy = async () => {
    if (!waiterAppUrl) return;
    try {
      await navigator.clipboard.writeText(waiterAppUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(`Copy this URL: ${waiterAppUrl}`);
    }
  };

  const handleAutoPin = () => {
    setNewPin(String(Math.floor(1000 + Math.random() * 9000)));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!token || creating) return;
    setCreating(true);
    setError('');
    try {
      await createWaiter({ name: newName.trim(), pin: newPin.trim() }, token);
      setNewName('');
      setNewPin('');
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to add waiter');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (w) => {
    setActionId(w.id);
    setError('');
    try {
      await updateWaiter(w.id, { is_active: !w.is_active }, token);
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to update waiter');
    } finally {
      setActionId(null);
    }
  };

  const handleForceLogout = async (w) => {
    setActionId(w.id);
    setError('');
    try {
      await forceLogoutWaiter(w.id, token);
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to logout waiter');
    } finally {
      setActionId(null);
    }
  };

  const handleLogoutAll = async () => {
    setError('');
    try {
      await forceLogoutAllWaiters(token);
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to logout all waiters');
    }
  };

  const handleDelete = async (w) => {
    if (!window.confirm(`Delete waiter "${w.name}"?`)) return;
    setActionId(w.id);
    setError('');
    try {
      await deleteWaiter(w.id, token);
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to delete waiter');
    } finally {
      setActionId(null);
    }
  };

  const handleUnlock = async (w) => {
    setActionId(w.id);
    setError('');
    try {
      await updateWaiter(w.id, { unlock: true }, token);
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to unlock waiter');
    } finally {
      setActionId(null);
    }
  };

  const handleSaveResetPin = async (w) => {
    const cleanPin = String(resetPinValue || '').trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setError('PIN must be 4 to 6 numeric digits.');
      return;
    }
    setActionId(w.id);
    setError('');
    try {
      await updateWaiter(w.id, { pin: cleanPin }, token);
      setResetPinId(null);
      setResetPinValue('');
      await loadWaiters();
    } catch (err) {
      setError(err?.message || 'Failed to reset PIN');
    } finally {
      setActionId(null);
    }
  };

  const formatLastSeen = (ts) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      if (!Number.isFinite(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div style={{
      background: '#0F172A',
      border: '1px solid #1E293B',
      borderRadius: '14px',
      padding: '14px 16px',
      marginBottom: '14px',
      color: '#F8FAFC'
    }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <div>
          <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#38BDF8' }}>
            🧑‍🍳 Waiter Web App (Ready Alerts &amp; Table Requests)
          </div>
          <div style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '2px' }}>
            PIN-locked mobile app • 12h shift token • single-device lock • 1-click logout
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            onClick={handleCopy}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
          >
            <Copy size={14} /> {copied ? 'Copied!' : 'Copy Waiter Link'}
          </button>
          <button
            type="button"
            onClick={() => setShowQr((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
          >
            <QrCode size={14} /> App QR
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px', borderRadius: '9px', border: '1.5px solid #10B981', background: open ? '#065F46' : 'rgba(16,185,129,0.12)', color: '#6EE7B7', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
          >
            <Users size={14} /> Manage Waiters
          </button>
        </div>
      </div>

      {showQr && waiterAppUrl && (
        <div style={{ marginTop: '12px', padding: '12px', borderRadius: '10px', background: '#FFFFFF', color: '#0F172A', display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
          {qrUrl ? <img src={qrUrl} alt="Waiter App QR" style={{ width: '160px', height: '160px' }} /> : <span>Generating QR...</span>}
          <span style={{ fontSize: '0.70rem', fontWeight: 700, wordBreak: 'break-all', textAlign: 'center', maxWidth: '220px' }}>{waiterAppUrl}</span>
        </div>
      )}

      {error && (
        <div style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '8px', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.35)', color: '#FCA5A5', fontSize: '0.76rem', fontWeight: 700 }}>
          {error}
        </div>
      )}

      {open && (
        <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #1E293B' }}>
          <form onSubmit={handleCreate} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <input
              type="text"
              placeholder="Waiter Name (e.g. Rahul)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ flex: '1 1 160px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#F8FAFC', fontSize: '0.80rem', outline: 'none' }}
              required
            />
            <div style={{ display: 'flex', gap: '6px', flex: '0 1 190px' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="4-6 digit PIN"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#F8FAFC', fontSize: '0.80rem', outline: 'none' }}
                required
              />
              <button
                type="button"
                onClick={handleAutoPin}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
              >
                Auto
              </button>
            </div>
            <button
              type="submit"
              disabled={creating}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '0.80rem', fontWeight: 800, cursor: creating ? 'wait' : 'pointer' }}
            >
              <Plus size={14} /> {creating ? 'Adding...' : 'Add Waiter'}
            </button>
            {waiters.some((w) => w.is_logged_in) && (
              <button
                type="button"
                onClick={handleLogoutAll}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '8px', border: '1px solid rgba(245,158,11,0.4)', background: 'rgba(245,158,11,0.12)', color: '#FCD34D', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
              >
                <LogOut size={13} /> Logout All
              </button>
            )}
          </form>

          {loading ? (
            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>Loading waiters...</div>
          ) : waiters.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>No waiter accounts yet. Add one above.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {waiters.map((w) => (
                <div key={w.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: '#020617', border: '1px solid #1E293B' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 800, color: w.is_active ? '#F8FAFC' : '#64748B' }}>
                      {w.name} {w.is_logged_in ? <span style={{ fontSize: '0.68rem', color: '#4ADE80', marginLeft: '6px' }}>● Online</span> : <span style={{ fontSize: '0.68rem', color: '#64748B', marginLeft: '6px' }}>○ Offline</span>}
                    </div>
                    <div style={{ fontSize: '0.70rem', color: '#94A3B8', marginTop: '2px' }}>
                      Done Today: <strong style={{ color: '#38BDF8' }}>{w.done_today || 0}</strong>
                      {w.last_seen_at && <span style={{ marginLeft: '8px' }}>• Last seen {formatLastSeen(w.last_seen_at)}</span>}
                      {w.locked_until && new Date(w.locked_until).getTime() > Date.now() && (
                        <span style={{ color: '#F87171', marginLeft: '8px' }}>🔒 Locked</span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                    {w.locked_until && new Date(w.locked_until).getTime() > Date.now() && (
                      <button
                        type="button"
                        disabled={actionId === w.id}
                        onClick={() => handleUnlock(w)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 9px', borderRadius: '7px', border: '1px solid rgba(56,189,248,0.45)', background: 'rgba(56,189,248,0.14)', color: '#7DD3FC', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <LockOpen size={12} /> Unlock
                      </button>
                    )}
                    {resetPinId === w.id ? (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="New PIN"
                          value={resetPinValue}
                          onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          style={{ width: '74px', padding: '4px 6px', borderRadius: '6px', border: '1px solid #475569', background: '#0F172A', color: '#F8FAFC', fontSize: '0.72rem', outline: 'none' }}
                        />
                        <button
                          type="button"
                          disabled={actionId === w.id}
                          onClick={() => handleSaveResetPin(w)}
                          style={{ padding: '4px 8px', borderRadius: '6px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => { setResetPinId(null); setResetPinValue(''); }}
                          style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #334155', background: '#1E293B', color: '#94A3B8', fontSize: '0.70rem', cursor: 'pointer' }}
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={actionId === w.id}
                        onClick={() => { setResetPinId(w.id); setResetPinValue(''); setError(''); }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 9px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <KeyRound size={12} /> PIN
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionId === w.id}
                      onClick={() => handleToggleActive(w)}
                      style={{ padding: '5px 9px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: w.is_active ? '#FCD34D' : '#6EE7B7', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {w.is_active ? 'Disable' : 'Enable'}
                    </button>
                    {w.is_logged_in && (
                      <button
                        type="button"
                        disabled={actionId === w.id}
                        onClick={() => handleForceLogout(w)}
                        style={{ padding: '5px 9px', borderRadius: '7px', border: '1px solid rgba(245,158,11,0.4)', background: 'rgba(245,158,11,0.12)', color: '#FCD34D', fontSize: '0.70rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Logout
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionId === w.id}
                      onClick={() => handleDelete(w)}
                      style={{ padding: '5px 7px', borderRadius: '7px', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.12)', color: '#FCA5A5', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                      title="Delete Waiter"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
