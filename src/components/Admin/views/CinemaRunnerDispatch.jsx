import React, { useEffect, useMemo, useState, useCallback } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, Flame, Film, KeyRound, LogOut, PauseCircle, Pencil, Plus, QrCode, Trash2, UserCheck, Users, Zap } from 'lucide-react';
import {
  parseCinemaSeatLocation,
  compareCinemaSeatOrders,
  isIntervalOrder,
  extractUniqueCinemaScreens,
  getOrderPaymentBadge
} from '../../../utils/cinemaOrderHelpers';
import {
  assignOrderRunner,
  fireCinemaIntervalBatch,
  verifyAdminOrderPayment,
  fetchCinemaRunners,
  createCinemaRunner,
  updateCinemaRunner,
  forceLogoutCinemaRunner,
  forceLogoutAllCinemaRunners,
  deleteCinemaRunner
} from '../../../api/client';
import { resolveBusinessOrderNumber } from '../../../utils/orderNumberHelper';
import { safeParseModifiers } from '../../../utils/billingHelper';

function safeParseOrderItems(items) {
  if (Array.isArray(items)) return items;
  if (typeof items === 'string') {
    try {
      const parsed = JSON.parse(items);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Cinema Seat Runner Dispatch Board
 * Groups & sorts active cinema orders by Screen -> Row (A..Z..AA) -> Seat,
 * surfaces silent 4-digit Delivery Codes, runner assignment, and 1-tap handover.
 */
export default function CinemaRunnerDispatch({
  orders = [],
  totalScreens = 0,
  restaurantSlug = '',
  currencySymbol = '₹',
  token = null,
  onUpdateStatus,
  onOpenBillModal,
  onRefreshOrders,
  onInspectOrder,
  intervalRushEnabled = true
}) {
  const [screenFilter, setScreenFilter] = useState('all');
  const [slotFilter, setSlotFilter] = useState('all');
  const [runnerDrafts, setRunnerDrafts] = useState({});
  const [savingRunnerId, setSavingRunnerId] = useState(null);
  const [verifyingPaymentId, setVerifyingPaymentId] = useState(null);
  const [deliveringId, setDeliveringId] = useState(null);
  const [firingBatch, setFiringBatch] = useState(false);
  const [actionError, setActionError] = useState('');
  const [verifyCodeOrder, setVerifyCodeOrder] = useState(null);
  const [enteredCode, setEnteredCode] = useState('');
  const [verifyCodeErr, setVerifyCodeErr] = useState('');

  // Runner Web App & Staff Account Manager
  const [showRunnerManager, setShowRunnerManager] = useState(false);
  const [runners, setRunners] = useState([]);
  const [loadingRunners, setLoadingRunners] = useState(false);
  const [newRunnerName, setNewRunnerName] = useState('');
  const [newRunnerPin, setNewRunnerPin] = useState('');
  const [newRunnerScreen, setNewRunnerScreen] = useState('all');
  const [creatingRunner, setCreatingRunner] = useState(false);
  const [runnerActionId, setRunnerActionId] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showRunnerQr, setShowRunnerQr] = useState(false);
  const [runnerQrDataUrl, setRunnerQrDataUrl] = useState('');
  const [editingRunnerId, setEditingRunnerId] = useState(null);
  const [editRunnerPin, setEditRunnerPin] = useState('');
  const [editRunnerScreen, setEditRunnerScreen] = useState('all');

  const runnerAppUrl = useMemo(() => {
    if (typeof window === 'undefined' || !restaurantSlug) return '';
    return `${window.location.origin}/${encodeURIComponent(restaurantSlug)}/runner`;
  }, [restaurantSlug]);

  const loadRunners = useCallback(async () => {
    if (!token) return;
    setLoadingRunners(true);
    try {
      const res = await fetchCinemaRunners(token);
      setRunners(Array.isArray(res?.runners) ? res.runners : []);
    } catch (e) {
      setActionError(e?.message || 'Could not load runner accounts');
    } finally {
      setLoadingRunners(false);
    }
  }, [token]);

  useEffect(() => {
    loadRunners();
  }, [loadRunners]);

  useEffect(() => {
    if (showRunnerManager) loadRunners();
  }, [showRunnerManager, loadRunners]);

  useEffect(() => {
    if (!showRunnerQr || !runnerAppUrl) return;
    QRCode.toDataURL(runnerAppUrl, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => setRunnerQrDataUrl(url))
      .catch(() => setRunnerQrDataUrl(''));
  }, [showRunnerQr, runnerAppUrl]);

  const handleSaveRunnerEdit = async (runnerId) => {
    if (!token || runnerActionId) return;
    const cleanPin = editRunnerPin.trim();
    if (cleanPin && !/^\d{4,6}$/.test(cleanPin)) {
      setActionError('New PIN must be 4 to 6 numeric digits.');
      return;
    }
    setRunnerActionId(`edit_${runnerId}`);
    setActionError('');
    try {
      const payload = { assigned_screens: editRunnerScreen };
      if (cleanPin) payload.pin = cleanPin;
      await updateCinemaRunner(runnerId, payload, token);
      setEditingRunnerId(null);
      setEditRunnerPin('');
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to update runner');
    } finally {
      setRunnerActionId(null);
    }
  };

  const handleCopyRunnerLink = async () => {
    if (!runnerAppUrl) return;
    try {
      await navigator.clipboard.writeText(runnerAppUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setActionError(`Copy this Runner App URL: ${runnerAppUrl}`);
    }
  };

  const handleCreateRunner = async (e) => {
    e.preventDefault();
    if (!token || creatingRunner) return;
    setCreatingRunner(true);
    setActionError('');
    try {
      await createCinemaRunner({
        name: newRunnerName.trim(),
        pin: newRunnerPin.trim(),
        assigned_screens: newRunnerScreen
      }, token);
      setNewRunnerName('');
      setNewRunnerPin('');
      setNewRunnerScreen('all');
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to create runner');
    } finally {
      setCreatingRunner(false);
    }
  };

  const handleForceLogoutRunner = async (id) => {
    if (!token || runnerActionId) return;
    setRunnerActionId(`out_${id}`);
    setActionError('');
    try {
      await forceLogoutCinemaRunner(id, token);
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to logout runner');
    } finally {
      setRunnerActionId(null);
    }
  };

  const handleLogoutAllRunners = async () => {
    if (!token || runnerActionId) return;
    setRunnerActionId('out_all');
    setActionError('');
    try {
      await forceLogoutAllCinemaRunners(token);
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to logout all runners');
    } finally {
      setRunnerActionId(null);
    }
  };

  const handleToggleRunnerActive = async (runner) => {
    if (!token || runnerActionId) return;
    setRunnerActionId(`tog_${runner.id}`);
    setActionError('');
    try {
      await updateCinemaRunner(runner.id, { is_active: !runner.is_active }, token);
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to update runner');
    } finally {
      setRunnerActionId(null);
    }
  };

  const handleUnlockRunner = async (id) => {
    if (!token || runnerActionId) return;
    setRunnerActionId(`unl_${id}`);
    setActionError('');
    try {
      await updateCinemaRunner(id, { unlock: true }, token);
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to unlock runner');
    } finally {
      setRunnerActionId(null);
    }
  };

  const handleDeleteRunner = async (id) => {
    if (!token || runnerActionId) return;
    setRunnerActionId(`del_${id}`);
    setActionError('');
    try {
      await deleteCinemaRunner(id, token);
      await loadRunners();
    } catch (err) {
      setActionError(err?.message || 'Failed to delete runner');
    } finally {
      setRunnerActionId(null);
    }
  };

  const activeSeatOrders = useMemo(() => {
    return (orders || [])
      .filter((o) => {
        const st = String(o?.status || '').toLowerCase();
        if (st === 'completed' || st === 'cancelled' || st === 'rejected') return false;
        if (String(o?.payment_status || '').toLowerCase() === 'awaiting_pg') return false;
        const spaceT = String(o?.space_type || '').toLowerCase();
        return Boolean(parseCinemaSeatLocation(o?.table_number) || spaceT === 'cinema_seat' || spaceT === 'cinema');
      })
      .sort(compareCinemaSeatOrders);
  }, [orders]);

  const screenList = useMemo(() => {
    const set = new Set(extractUniqueCinemaScreens(activeSeatOrders));
    const configured = parseInt(totalScreens, 10) || 0;
    for (let i = 1; i <= Math.min(configured, 30); i += 1) set.add(i);
    return Array.from(set).sort((a, b) => a - b);
  }, [activeSeatOrders, totalScreens]);

  const unfiredIntervalCount = useMemo(() => {
    return activeSeatOrders.filter((o) => {
      if (!isIntervalOrder(o) || Number(o?.interval_batch_fired) === 1) return false;
      if (screenFilter === 'all') return true;
      const loc = parseCinemaSeatLocation(o.table_number);
      return loc && String(loc.screenNumber) === String(screenFilter);
    }).length;
  }, [activeSeatOrders, screenFilter]);

  const visibleOrders = useMemo(() => {
    let list = activeSeatOrders;
    if (screenFilter !== 'all') {
      list = list.filter((o) => {
        const loc = parseCinemaSeatLocation(o.table_number);
        return loc && String(loc.screenNumber) === String(screenFilter);
      });
    }
    if (slotFilter === 'now') {
      list = list.filter((o) => !isIntervalOrder(o));
    } else if (slotFilter === 'interval') {
      list = list.filter((o) => isIntervalOrder(o));
    }
    return list;
  }, [activeSeatOrders, screenFilter, slotFilter]);

  // Group sorted orders by Screen -> Row
  const groupedByScreen = useMemo(() => {
    const map = new Map();
    for (const o of visibleOrders) {
      const loc = parseCinemaSeatLocation(o.table_number);
      const scrKey = loc ? `Screen ${loc.screenNumber}` : 'General Auditorium';
      if (!map.has(scrKey)) map.set(scrKey, []);
      map.get(scrKey).push({ order: o, loc });
    }
    return Array.from(map.entries());
  }, [visibleOrders]);

  const handleAssignRunner = async (orderId, runnerName) => {
    if (!token || savingRunnerId) return;
    setActionError('');
    setSavingRunnerId(orderId);
    try {
      await assignOrderRunner(orderId, runnerName, token);
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
      setRunnerDrafts((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    } catch (err) {
      setActionError(err?.message || 'Could not assign runner.');
    } finally {
      setSavingRunnerId(null);
    }
  };

  const handleDeliverToSeat = async (order, isPrepared) => {
    if (!order || deliveringId) return;
    setActionError('');
    if (!isPrepared) {
      if (typeof onUpdateStatus !== 'function') return;
      setDeliveringId(order.id);
      try {
        await onUpdateStatus(order.id, 'served', { kitchen_prepared: 1 });
      } catch (err) {
        setActionError(err?.message || 'Could not mark tray ready for seat delivery.');
      } finally {
        setDeliveringId(null);
      }
      return;
    }
    const isSettled = order.is_settled === 1 || order.is_settled === true || order.is_settled === '1';
    if (!isSettled && typeof onOpenBillModal === 'function') {
      onOpenBillModal(order);
      return;
    }
    if (typeof onUpdateStatus !== 'function') return;
    if (order.delivery_code) {
      setVerifyCodeOrder(order);
      setEnteredCode('');
      setVerifyCodeErr('');
      return;
    }
    setDeliveringId(order.id);
    try {
      await onUpdateStatus(order.id, 'completed');
    } catch (err) {
      setActionError(err?.message || 'Could not complete seat delivery.');
    } finally {
      setDeliveringId(null);
    }
  };

  const handleConfirmDeliveryCode = async (bypass = false) => {
    if (!verifyCodeOrder || deliveringId || typeof onUpdateStatus !== 'function') return;
    const cleanCode = String(enteredCode || '').trim();
    if (!bypass && cleanCode.length !== 4) {
      setVerifyCodeErr('Please enter the 4-digit delivery code shown on the customer’s phone.');
      return;
    }
    setVerifyCodeErr('');
    setDeliveringId(verifyCodeOrder.id);
    try {
      const ok = await onUpdateStatus(
        verifyCodeOrder.id,
        'completed',
        bypass ? { bypass_delivery_code: true, silent: true } : { delivery_code: cleanCode, silent: true }
      );
      if (ok === false) {
        setVerifyCodeErr('Invalid 4-digit delivery code. Please check with the customer.');
        return;
      }
      setVerifyCodeOrder(null);
      setEnteredCode('');
    } catch (err) {
      setVerifyCodeErr(err?.message || 'Invalid 4-digit delivery code.');
    } finally {
      setDeliveringId(null);
    }
  };

  const handleVerifyUpi = async (orderId, action = 'verify_upi') => {
    if (!token || verifyingPaymentId) return;
    setActionError('');
    setVerifyingPaymentId(orderId);
    try {
      await verifyAdminOrderPayment(orderId, action, token);
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
    } catch (err) {
      setActionError(err?.message || 'Could not verify UPI payment.');
    } finally {
      setVerifyingPaymentId(null);
    }
  };

  const handleFireBatch = async () => {
    if (!token || firingBatch || unfiredIntervalCount === 0) return;
    setActionError('');
    setFiringBatch(true);
    try {
      await fireCinemaIntervalBatch(token, screenFilter === 'all' ? null : Number(screenFilter));
      if (typeof onRefreshOrders === 'function') await onRefreshOrders();
    } catch (err) {
      setActionError(err?.message || 'Failed to fire interval batch.');
    } finally {
      setFiringBatch(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {actionError && (
        <div style={{
          padding: '9px 12px',
          borderRadius: '10px',
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          color: '#B91C1C',
          fontSize: '0.78rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px'
        }}>
          <span>⚠️ {actionError}</span>
          <button type="button" onClick={() => setActionError('')} style={{ border: 'none', background: 'none', color: '#B91C1C', fontWeight: 900, cursor: 'pointer' }}>✕</button>
        </div>
      )}
      {/* Runner Controls Header */}
      <div style={{
        background: '#0F172A',
        color: '#F8FAFC',
        borderRadius: '16px',
        padding: '14px 16px',
        border: '1px solid rgba(245, 158, 11, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 900, color: '#FBBF24', display: 'flex', alignItems: 'center', gap: '7px' }}>
              <span>🏃 Seat Runner Dispatch Route</span>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '9999px', background: 'rgba(245, 158, 11, 0.18)', color: '#FDE68A' }}>
                {visibleOrders.length} active {visibleOrders.length === 1 ? 'seat' : 'seats'}
              </span>
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '0.74rem', color: '#94A3B8' }}>
              Sorted by Screen → Row (A → Z) → Seat for fastest auditorium walkthrough. Verify silent 4-digit seat code at handover.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {runnerAppUrl && (
              <>
                <button
                  type="button"
                  onClick={handleCopyRunnerLink}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '10px',
                    border: '1px solid #334155',
                    background: '#1E293B',
                    color: copiedLink ? '#6EE7B7' : '#E2E8F0',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Copy size={13} />
                  <span>{copiedLink ? 'Runner Link Copied' : 'Copy Runner App Link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRunnerQr((v) => !v)}
                  style={{
                    padding: '7px 10px',
                    borderRadius: '10px',
                    border: showRunnerQr ? '1px solid #F59E0B' : '1px solid #334155',
                    background: showRunnerQr ? 'rgba(245, 158, 11, 0.16)' : '#1E293B',
                    color: showRunnerQr ? '#FDE68A' : '#E2E8F0',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                  title="Scan QR on Runner's phone to open & install app"
                >
                  <QrCode size={13} />
                  <span>App QR</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setShowRunnerManager((v) => !v)}
              style={{
                padding: '7px 12px',
                borderRadius: '10px',
                border: showRunnerManager ? '1px solid #10B981' : '1px solid #334155',
                background: showRunnerManager ? 'rgba(16, 185, 129, 0.16)' : '#1E293B',
                color: showRunnerManager ? '#6EE7B7' : '#F8FAFC',
                fontSize: '0.75rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <Users size={13} />
              <span>Manage Runners{runners.length > 0 ? ` (${runners.length})` : ''}</span>
            </button>
            {intervalRushEnabled && unfiredIntervalCount > 0 && (
              <button
                type="button"
                disabled={firingBatch}
                onClick={handleFireBatch}
                style={{
                  padding: '7px 14px',
                  borderRadius: '10px',
                  border: '1px solid #F59E0B',
                  background: 'linear-gradient(135deg, #D97706 0%, #B45309 100%)',
                  color: '#FFFFFF',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: firingBatch ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Flame size={14} />
                <span>{firingBatch ? 'Firing Batch...' : `Fire Interval Batch (${unfiredIntervalCount})`}</span>
              </button>
            )}
          </div>
        </div>

        {showRunnerQr && runnerAppUrl && (
          <div style={{
            padding: '12px',
            borderRadius: '12px',
            background: '#0B1120',
            border: '1px solid #334155',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            flexWrap: 'wrap'
          }}>
            {runnerQrDataUrl && (
              <img
                src={runnerQrDataUrl}
                alt="Runner App QR"
                style={{ width: '116px', height: '116px', borderRadius: '10px', background: '#FFFFFF', padding: '4px' }}
              />
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 200px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#FBBF24' }}>
                Scan on Runner&apos;s Phone
              </div>
              <div style={{ fontSize: '0.73rem', color: '#94A3B8', lineHeight: 1.45 }}>
                Runner opens this QR with their phone camera, logs in with their personal PIN, and taps <strong>Install Runner App</strong>.
              </div>
              <div style={{ fontSize: '0.7rem', color: '#CBD5E1', wordBreak: 'break-all', fontFamily: 'monospace', marginTop: '2px' }}>
                {runnerAppUrl}
              </div>
            </div>
          </div>
        )}

        {showRunnerManager && (
          <div style={{
            marginTop: '4px',
            padding: '12px',
            borderRadius: '12px',
            background: '#0B1120',
            border: '1px solid #1E293B',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#E2E8F0' }}>
                Runner Accounts (12h Shift Token · Single-Device Lock · 1-Click Logout)
              </div>
              {runners.length > 0 && (
                <button
                  type="button"
                  disabled={runnerActionId === 'out_all'}
                  onClick={handleLogoutAllRunners}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: '1px solid rgba(239, 68, 68, 0.45)',
                    background: 'rgba(239, 68, 68, 0.14)',
                    color: '#FCA5A5',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <LogOut size={12} />
                  <span>{runnerActionId === 'out_all' ? 'Logging Out...' : 'Logout All Runners'}</span>
                </button>
              )}
            </div>

            <form onSubmit={handleCreateRunner} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                value={newRunnerName}
                onChange={(e) => setNewRunnerName(e.target.value)}
                placeholder="Runner Name (e.g. Rahul)"
                style={{ flex: '1 1 160px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 700 }}
              />
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={newRunnerPin}
                  onChange={(e) => setNewRunnerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="4-6 digit PIN"
                  style={{ width: '112px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 800, letterSpacing: '0.08em' }}
                />
                <button
                  type="button"
                  onClick={() => setNewRunnerPin(String(Math.floor(100000 + Math.random() * 900000)))}
                  style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#CBD5E1', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
                  title="Generate 6-digit PIN"
                >
                  Auto
                </button>
              </div>
              <select
                value={newRunnerScreen}
                onChange={(e) => setNewRunnerScreen(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 700 }}
              >
                <option value="all">All Screens</option>
                {screenList.map((scr) => <option key={scr} value={String(scr)}>Screen {scr} Only</option>)}
              </select>
              <button
                type="submit"
                disabled={creatingRunner || !newRunnerName.trim() || newRunnerPin.length < 4}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#10B981',
                  color: '#167A55',
                  fontSize: '0.76rem',
                  fontWeight: 900,
                  cursor: creatingRunner ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  opacity: (!newRunnerName.trim() || newRunnerPin.length < 4) ? 0.55 : 1
                }}
              >
                <Plus size={13} />
                <span>{creatingRunner ? 'Creating...' : 'Create Runner'}</span>
              </button>
            </form>

            {loadingRunners ? (
              <div style={{ fontSize: '0.75rem', color: '#94A3B8', fontWeight: 700 }}>Loading runners...</div>
            ) : runners.length === 0 ? (
              <div style={{ fontSize: '0.75rem', color: '#94A3B8', fontWeight: 600 }}>
                No runner accounts yet. Create one above so staff can log in on the Runner Web App.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {runners.map((r) => {
                  const isLocked = r.locked_until && new Date(r.locked_until).getTime() > Date.now();
                  const isEditing = editingRunnerId === r.id;
                  const lastSeenMins = r.last_seen_at ? Math.max(0, Math.floor((Date.now() - new Date(r.last_seen_at).getTime()) / 60000)) : null;
                  const lastSeenLabel = lastSeenMins === null ? null : lastSeenMins < 1 ? 'Active now' : lastSeenMins < 60 ? `${lastSeenMins}m ago` : `${Math.floor(lastSeenMins / 60)}h ago`;
                  return (
                    <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px 10px', borderRadius: '9px', background: '#111827', border: '1px solid #1E293B' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#F8FAFC' }}>{r.name}</span>
                          <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#1E293B', color: '#CBD5E1' }}>
                            {r.assigned_screens === 'all' ? 'All Screens' : `Screen ${r.assigned_screens}`}
                          </span>
                          <span style={{
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '999px',
                            background: !r.is_active ? 'rgba(239,68,68,0.16)' : r.is_logged_in ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.16)',
                            color: !r.is_active ? '#FCA5A5' : r.is_logged_in ? '#6EE7B7' : '#CBD5E1'
                          }}>
                            {!r.is_active ? 'Disabled' : isLocked ? 'PIN Locked' : r.is_logged_in ? 'Logged In' : 'Signed Out'}
                          </span>
                          {Number(r.delivered_today || 0) > 0 && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: 'rgba(245,158,11,0.14)', color: '#FDE68A' }}>
                              {r.delivered_today} delivered today
                            </span>
                          )}
                          {lastSeenLabel && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#94A3B8' }}>
                              · {lastSeenLabel}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {isLocked && (
                            <button
                              type="button"
                              onClick={() => handleUnlockRunner(r.id)}
                              style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #F59E0B', background: 'rgba(245,158,11,0.14)', color: '#FDE68A', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer' }}
                            >
                              Unlock
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingRunnerId(null);
                              } else {
                                setEditingRunnerId(r.id);
                                setEditRunnerPin('');
                                setEditRunnerScreen(r.assigned_screens || 'all');
                              }
                            }}
                            style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #334155', background: isEditing ? '#334155' : '#1E293B', color: '#E2E8F0', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Pencil size={11} />
                            <span>{isEditing ? 'Cancel' : 'Edit / PIN'}</span>
                          </button>
                          {r.is_logged_in && (
                            <button
                              type="button"
                              disabled={runnerActionId === `out_${r.id}`}
                              onClick={() => handleForceLogoutRunner(r.id)}
                              style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid rgba(239,68,68,0.45)', background: 'rgba(239,68,68,0.12)', color: '#FCA5A5', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer' }}
                            >
                              Logout
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleRunnerActive(r)}
                            style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            {r.is_active ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRunner(r.id)}
                            title="Delete Runner"
                            style={{ padding: '4px 7px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#F87171', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      {isEditing && (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #1E293B' }}>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={editRunnerPin}
                            onChange={(e) => setEditRunnerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="New 4-6 digit PIN (optional)"
                            style={{ width: '185px', padding: '5px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#0B1120', color: '#F8FAFC', fontSize: '0.74rem', fontWeight: 700 }}
                          />
                          <select
                            value={editRunnerScreen}
                            onChange={(e) => setEditRunnerScreen(e.target.value)}
                            style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#0B1120', color: '#F8FAFC', fontSize: '0.74rem', fontWeight: 700 }}
                          >
                            <option value="all">All Screens</option>
                            {screenList.map((scr) => <option key={scr} value={String(scr)}>Screen {scr} Only</option>)}
                          </select>
                          <button
                            type="button"
                            disabled={runnerActionId === `edit_${r.id}`}
                            onClick={() => handleSaveRunnerEdit(r.id)}
                            style={{ padding: '5px 12px', borderRadius: '7px', border: 'none', background: '#10B981', color: '#167A55', fontSize: '0.74rem', fontWeight: 900, cursor: 'pointer' }}
                          >
                            {runnerActionId === `edit_${r.id}` ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setScreenFilter('all')}
              style={{
                padding: '4px 10px',
                borderRadius: '9999px',
                border: screenFilter === 'all' ? '1px solid #F59E0B' : '1px solid #334155',
                background: screenFilter === 'all' ? 'rgba(245, 158, 11, 0.22)' : '#1E293B',
                color: screenFilter === 'all' ? '#FDE68A' : '#CBD5E1',
                fontSize: '0.73rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              All Screens
            </button>
            {screenList.map((scr) => (
              <button
                key={scr}
                type="button"
                onClick={() => setScreenFilter(String(scr))}
                style={{
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  border: String(screenFilter) === String(scr) ? '1px solid #F59E0B' : '1px solid #334155',
                  background: String(screenFilter) === String(scr) ? 'rgba(245, 158, 11, 0.22)' : '#1E293B',
                  color: String(screenFilter) === String(scr) ? '#FDE68A' : '#CBD5E1',
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Film size={11} />
                <span>Screen {scr}</span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {[
              { id: 'all', label: 'All Timing' },
              { id: 'now', label: '⚡ Deliver Now' },
              { id: 'interval', label: '⏸️ Interval' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSlotFilter(t.id)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: slotFilter === t.id ? '1px solid #38BDF8' : '1px solid #334155',
                  background: slotFilter === t.id ? 'rgba(56, 189, 248, 0.16)' : '#1E293B',
                  color: slotFilter === t.id ? '#7DD3FC' : '#94A3B8',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty state */}
      {groupedByScreen.length === 0 ? (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E2E8F0',
          padding: '40px 20px',
          textAlign: 'center',
          color: '#64748B',
          fontSize: '0.84rem',
          fontWeight: 600
        }}>
          No active seat orders in this dispatch filter right now.
        </div>
      ) : (
        groupedByScreen.map(([screenTitle, entries]) => (
          <div key={screenTitle} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '4px 6px',
              borderBottom: '2px solid #E2E8F0'
            }}>
              <span style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0F172A', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                🎬 {screenTitle}
              </span>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B' }}>
                {entries.length} {entries.length === 1 ? 'delivery stop' : 'delivery stops'}
              </span>
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
              gap: '12px'
            }}>
              {entries.map(({ order, loc }) => {
                const items = safeParseOrderItems(order.items);
                const isPrepared = order.kitchen_prepared === 1 || order.kitchen_prepared === true || String(order.status || '').toLowerCase() === 'served' || String(order.status || '').toLowerCase() === 'ready';
                const isSettled = order.is_settled === 1 || order.is_settled === true || order.is_settled === '1';
                const payBadge = getOrderPaymentBadge(order);
                const currentRunner = runnerDrafts[order.id] !== undefined ? runnerDrafts[order.id] : (order.runner_name || '');

                return (
                  <div
                    key={order.id}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '14px',
                      border: isPrepared ? '1.5px solid #16A34A' : '1px solid #E2E8F0',
                      padding: '14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)'
                    }}
                  >
                    {/* Top row: Row & Seat + Silent Code */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '1.02rem', fontWeight: 900, color: '#0F172A' }}>
                          {loc ? `Row ${loc.rowLabel} • Seat ${loc.seatNumber}` : order.table_number}
                        </div>
                        {order.runner_flag === 'not_at_seat' && (
                          <div style={{ marginTop: '4px', display: 'inline-block', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA' }}>
                            ⚠️ Customer Not at Seat
                          </div>
                        )}
                        <div style={{ fontSize: '0.73rem', color: '#64748B', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                          <span>#{resolveBusinessOrderNumber(order) || order.id}</span>
                          <span>•</span>
                          <span>{order.customer_name || 'Seat Guest'}</span>
                          {isIntervalOrder(order) && (
                            <span style={{
                              background: '#FEF3C7',
                              color: '#92400E',
                              padding: '1px 6px',
                              borderRadius: '6px',
                              fontWeight: 800,
                              fontSize: '0.68rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}>
                              <PauseCircle size={10} />
                              {Number(order.interval_batch_fired) === 1 ? 'Interval Fired' : 'Interval'}
                            </span>
                          )}
                          {!isIntervalOrder(order) && (
                            <span style={{
                              background: '#DCFCE7',
                              color: '#166534',
                              padding: '1px 6px',
                              borderRadius: '6px',
                              fontWeight: 800,
                              fontSize: '0.68rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}>
                              <Zap size={10} /> Now
                            </span>
                          )}
                        </div>
                      </div>

                      {order.delivery_code && (
                        <div style={{
                          background: '#0F172A',
                          color: '#FBBF24',
                          padding: '4px 9px',
                          borderRadius: '8px',
                          fontSize: '0.82rem',
                          fontWeight: 900,
                          letterSpacing: '1.2px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          flexShrink: 0
                        }} title="4-digit silent handover code shown on guest screen">
                          <KeyRound size={12} />
                          <span>{order.delivery_code}</span>
                        </div>
                      )}
                    </div>

                    {/* Item list */}
                    <div style={{
                      background: '#F8FAFC',
                      borderRadius: '10px',
                      padding: '8px 10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '0.78rem',
                      color: '#1E293B',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px'
                    }}>
                      {items.map((it, idx) => {
                        const mods = safeParseModifiers(it.modifiers);
                        return (
                          <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                            <span style={{ fontWeight: 700 }}>
                              {it.quantity || it.qty || 1}× {it.name || it.dish_name}
                              {it.portion ? ` (${it.portion})` : ''}
                            </span>
                            {mods.length > 0 && (
                              <span style={{ fontSize: '0.70rem', color: '#475569', paddingLeft: '10px' }}>
                                + {mods.map(m => m.name || m).join(', ')}
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {order.notes && String(order.notes).trim() && (
                        <div style={{ fontSize: '0.72rem', color: '#B45309', fontWeight: 800, marginTop: '3px', borderTop: '1px dashed #CBD5E1', paddingTop: '3px' }}>
                          📝 {order.notes}
                        </div>
                      )}
                    </div>

                    {/* Runner Assign Row */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <UserCheck size={14} color="#64748B" />
                      {runners.some((r) => r.is_active) ? (
                        <select
                          disabled={savingRunnerId === order.id}
                          value={
                            runners.find((r) => r.is_active && r.name.toLowerCase() === String(order.runner_name || '').trim().toLowerCase())?.name
                            || String(order.runner_name || '').trim()
                          }
                          onChange={(e) => handleAssignRunner(order.id, e.target.value)}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '6px 9px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            color: '#0F172A',
                            cursor: savingRunnerId === order.id ? 'wait' : 'pointer'
                          }}
                        >
                          <option value="">-- Unassigned --</option>
                          {runners
                            .filter((r) => r.is_active)
                            .map((r) => (
                              <option key={r.id} value={r.name}>
                                {r.name}{r.assigned_screens && r.assigned_screens !== 'all' ? ` (Screen ${r.assigned_screens})` : ''}
                              </option>
                            ))}
                          {order.runner_name && !runners.some((r) => r.is_active && r.name.toLowerCase() === String(order.runner_name).trim().toLowerCase()) && (
                            <option value={order.runner_name}>{order.runner_name}</option>
                          )}
                        </select>
                      ) : (
                        <>
                          <input
                            type="text"
                            maxLength={40}
                            value={currentRunner}
                            onChange={(e) => setRunnerDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))}
                            placeholder="Assign runner name..."
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: '6px 9px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              color: '#0F172A'
                            }}
                          />
                          <button
                            type="button"
                            disabled={savingRunnerId === order.id || (currentRunner || '').trim() === String(order.runner_name || '').trim()}
                            onClick={() => handleAssignRunner(order.id, currentRunner)}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '8px',
                              border: '1px solid #CBD5E1',
                              background: '#F1F5F9',
                              color: '#0F172A',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            {savingRunnerId === order.id ? '...' : 'Assign'}
                          </button>
                        </>
                      )}
                    </div>

                    {/* Footer: Total / Paid state + 1-Tap Verify / Deliver CTA */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.9rem', fontWeight: 900, color: '#0F172A' }}>
                          {currencySymbol}{Number(order.grand_total_amount || order.total_amount || 0).toFixed(0)}
                        </span>
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '9999px',
                          background: payBadge?.bg || (isSettled ? '#DCFCE7' : '#FEF3C7'),
                          color: payBadge?.color || (isSettled ? '#166534' : '#92400E'),
                          border: payBadge ? `1px solid ${payBadge.border}` : 'none'
                        }}>
                          {payBadge?.label || (isSettled ? 'PREPAID' : 'PAY AT SEAT')}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {!isSettled && String(order.payment_status || '').toLowerCase() === 'awaiting_verification' && (
                          <button
                            type="button"
                            disabled={verifyingPaymentId === order.id}
                            onClick={() => handleVerifyUpi(order.id, 'verify_upi')}
                            style={{
                              padding: '7px 10px',
                              borderRadius: '8px',
                              border: '1px solid #EA580C',
                              background: '#FFF7ED',
                              color: '#C2410C',
                              fontSize: '0.73rem',
                              fontWeight: 800,
                              cursor: verifyingPaymentId === order.id ? 'wait' : 'pointer'
                            }}
                          >
                            {verifyingPaymentId === order.id ? '...' : '✓ Verify UPI'}
                          </button>
                        )}
                        {onInspectOrder && (
                          <button
                            type="button"
                            onClick={() => onInspectOrder(order)}
                            style={{
                              padding: '7px 10px',
                              borderRadius: '8px',
                              border: '1px solid #E2E8F0',
                              background: '#FFFFFF',
                              color: '#475569',
                              fontSize: '0.73rem',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Details
                          </button>
                        )}
                        {isIntervalOrder(order) && Number(order.interval_batch_fired) !== 1 && !isPrepared ? (
                          <span
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: '1px solid #FDE68A',
                              background: '#FEF3C7',
                              color: '#92400E',
                              fontSize: '0.73rem',
                              fontWeight: 800
                            }}
                            title="Fire Interval Batch first before marking ready"
                          >
                            ⏸️ Held for Interval
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={deliveringId === order.id}
                            onClick={() => handleDeliverToSeat(order, isPrepared)}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: 'none',
                              background: isPrepared ? '#16A34A' : '#0284C7',
                              color: '#FFFFFF',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                              cursor: deliveringId === order.id ? 'wait' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}
                          >
                            <CheckCircle2 size={14} />
                            <span>{!isPrepared ? 'Mark Ready for Seat' : (isSettled ? 'Delivered to Seat' : 'Collect & Deliver')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}

      {verifyCodeOrder && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1200
          }}
        >
          <div style={{
            width: '100%',
            maxWidth: '380px',
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '20px',
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <div>
              <div style={{ fontSize: '0.96rem', fontWeight: 900, color: '#0F172A' }}>
                🔑 Verify 4-Digit Seat Delivery Code
              </div>
              <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '3px' }}>
                Order #{verifyCodeOrder.order_number || verifyCodeOrder.id} · {verifyCodeOrder.table_number}
              </div>
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={enteredCode}
              onChange={(e) => {
                setEnteredCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                if (verifyCodeErr) setVerifyCodeErr('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmDeliveryCode(false);
              }}
              placeholder="Enter 4-digit PIN"
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: '10px',
                border: '1.5px solid #CBD5E1',
                fontSize: '1.25rem',
                fontWeight: 900,
                letterSpacing: '0.35em',
                textAlign: 'center',
                boxSizing: 'border-box',
                color: '#0F172A'
              }}
            />
            {verifyCodeErr && (
              <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#DC2626', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px', padding: '7px 10px' }}>
                {verifyCodeErr}
              </div>
            )}
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={deliveringId === verifyCodeOrder.id}
                onClick={() => handleConfirmDeliveryCode(true)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '9px',
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                  color: '#475569',
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  marginRight: 'auto'
                }}
              >
                Manager Bypass
              </button>
              <button
                type="button"
                disabled={deliveringId === verifyCodeOrder.id}
                onClick={() => {
                  setVerifyCodeOrder(null);
                  setEnteredCode('');
                  setVerifyCodeErr('');
                }}
                style={{
                  padding: '8px 12px',
                  borderRadius: '9px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#334155',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deliveringId === verifyCodeOrder.id}
                onClick={() => handleConfirmDeliveryCode(false)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '9px',
                  border: 'none',
                  background: '#16A34A',
                  color: '#FFFFFF',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: deliveringId === verifyCodeOrder.id ? 'wait' : 'pointer'
                }}
              >
                {deliveringId === verifyCodeOrder.id ? 'Verifying...' : 'Confirm Delivery'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
