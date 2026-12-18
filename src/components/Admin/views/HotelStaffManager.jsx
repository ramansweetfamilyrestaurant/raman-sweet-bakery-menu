import React, { useState, useEffect, useCallback, useMemo } from 'react';
import QRCode from 'qrcode';
import { Copy, LogOut, Pencil, Plus, QrCode, Trash2, Users } from 'lucide-react';
import {
  fetchHotelStaff,
  createHotelStaff,
  updateHotelStaff,
  forceLogoutHotelStaff,
  forceLogoutAllHotelStaff,
  deleteHotelStaff
} from '../../../api/client';

const ROLE_LABELS = {
  all: 'All (Food + Housekeeping)',
  room_service: 'Room Service',
  housekeeping: 'Housekeeping'
};

export default function HotelStaffManager({ restaurantSlug = '', token = null }) {
  const [open, setOpen] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newRole, setNewRole] = useState('all');
  const [creating, setCreating] = useState(false);
  const [actionId, setActionId] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [editPin, setEditPin] = useState('');
  const [editRole, setEditRole] = useState('all');

  const staffAppUrl = useMemo(() => {
    if (typeof window === 'undefined' || !restaurantSlug) return '';
    return `${window.location.origin}/${encodeURIComponent(restaurantSlug)}/staff`;
  }, [restaurantSlug]);

  const loadStaff = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchHotelStaff(token);
      setStaff(Array.isArray(res?.staff) ? res.staff : []);
    } catch (e) {
      setError(e?.message || 'Could not load hotel staff');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (open) loadStaff();
  }, [open, loadStaff]);

  useEffect(() => {
    if (!showQr || !staffAppUrl) return;
    QRCode.toDataURL(staffAppUrl, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
      .then((u) => setQrUrl(u))
      .catch(() => setQrUrl(''));
  }, [showQr, staffAppUrl]);

  const handleCopy = async () => {
    if (!staffAppUrl) return;
    try {
      await navigator.clipboard.writeText(staffAppUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(`Copy this URL: ${staffAppUrl}`);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!token || creating) return;
    setCreating(true);
    setError('');
    try {
      await createHotelStaff({ name: newName.trim(), pin: newPin.trim(), role: newRole }, token);
      setNewName('');
      setNewPin('');
      setNewRole('all');
      await loadStaff();
    } catch (err) {
      setError(err?.message || 'Failed to create staff');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (id) => {
    if (!token || actionId) return;
    const cleanPin = editPin.trim();
    if (cleanPin && !/^\d{4,6}$/.test(cleanPin)) {
      setError('New PIN must be 4 to 6 numeric digits.');
      return;
    }
    setActionId(`edit_${id}`);
    setError('');
    try {
      const payload = { role: editRole };
      if (cleanPin) payload.pin = cleanPin;
      await updateHotelStaff(id, payload, token);
      setEditingId(null);
      setEditPin('');
      await loadStaff();
    } catch (err) {
      setError(err?.message || 'Failed to update staff');
    } finally {
      setActionId(null);
    }
  };

  const runAction = async (key, fn) => {
    if (!token || actionId) return;
    setActionId(key);
    setError('');
    try {
      await fn();
      await loadStaff();
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setActionId(null);
    }
  };

  return (
    <div style={{
      background: '#0F172A',
      color: '#F8FAFC',
      borderRadius: '14px',
      padding: '12px 14px',
      border: '1px solid #1E293B',
      marginBottom: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <div style={{ fontSize: '0.88rem', fontWeight: 900, color: '#93C5FD' }}>
            🏨 Hotel Staff Web App (Room Service &amp; Housekeeping)
          </div>
          <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>
            Create staff accounts with personal PIN, 1-click logout &amp; QR install.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {staffAppUrl && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                style={{ padding: '6px 11px', borderRadius: '9px', border: '1px solid #334155', background: '#1E293B', color: copied ? '#6EE7B7' : '#E2E8F0', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Copy size={12} /> {copied ? 'Link Copied' : 'Copy Staff Link'}
              </button>
              <button
                type="button"
                onClick={() => setShowQr((v) => !v)}
                style={{ padding: '6px 10px', borderRadius: '9px', border: showQr ? '1px solid #60A5FA' : '1px solid #334155', background: showQr ? 'rgba(59,130,246,0.16)' : '#1E293B', color: showQr ? '#BFDBFE' : '#E2E8F0', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <QrCode size={12} /> App QR
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            style={{ padding: '6px 11px', borderRadius: '9px', border: open ? '1px solid #10B981' : '1px solid #334155', background: open ? 'rgba(16,185,129,0.16)' : '#1E293B', color: open ? '#6EE7B7' : '#F8FAFC', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          >
            <Users size={12} /> Manage Staff{staff.length > 0 ? ` (${staff.length})` : ''}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#FCA5A5', background: 'rgba(220,38,38,0.16)', border: '1px solid rgba(220,38,38,0.4)', borderRadius: '8px', padding: '7px 10px' }}>
          {error}
        </div>
      )}

      {showQr && staffAppUrl && (
        <div style={{ padding: '10px', borderRadius: '10px', background: '#0B1120', border: '1px solid #334155', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {qrUrl && <img src={qrUrl} alt="Hotel Staff App QR" style={{ width: '108px', height: '108px', borderRadius: '8px', background: '#FFF', padding: '4px' }} />}
          <div style={{ fontSize: '0.73rem', color: '#94A3B8', flex: '1 1 200px', lineHeight: 1.45 }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#93C5FD', marginBottom: '2px' }}>Scan on Staff Phone</div>
            Open with camera, log in with personal PIN &amp; tap <strong>Install Staff App</strong>.
            <div style={{ fontFamily: 'monospace', color: '#CBD5E1', marginTop: '4px', wordBreak: 'break-all' }}>{staffAppUrl}</div>
          </div>
        </div>
      )}

      {open && (
        <div style={{ padding: '10px', borderRadius: '10px', background: '#0B1120', border: '1px solid #1E293B', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#E2E8F0' }}>
              Staff Accounts (12h Shift Token · Single-Device Lock · 1-Click Logout)
            </span>
            {staff.length > 0 && (
              <button
                type="button"
                disabled={actionId === 'out_all'}
                onClick={() => runAction('out_all', () => forceLogoutAllHotelStaff(token))}
                style={{ padding: '4px 9px', borderRadius: '7px', border: '1px solid rgba(239,68,68,0.45)', background: 'rgba(239,68,68,0.14)', color: '#FCA5A5', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <LogOut size={11} /> Logout All Staff
              </button>
            )}
          </div>

          <form onSubmit={handleCreate} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Staff Name (e.g. Sunita)"
              style={{ flex: '1 1 150px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 700 }}
            />
            <div style={{ display: 'flex', gap: '4px' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="4-6 digit PIN"
                style={{ width: '132px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 800 }}
              />
              <button
                type="button"
                onClick={() => setNewPin(String(Math.floor(100000 + Math.random() * 900000)))}
                style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#CBD5E1', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Auto
              </button>
            </div>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#111827', color: '#F8FAFC', fontSize: '0.76rem', fontWeight: 700 }}
            >
              <option value="all">All (Food + Housekeeping)</option>
              <option value="room_service">Room Service</option>
              <option value="housekeeping">Housekeeping</option>
            </select>
            <button
              type="submit"
              disabled={creating || !newName.trim() || newPin.length < 4}
              style={{ padding: '7px 12px', borderRadius: '8px', border: 'none', background: '#10B981', color: '#167A55', fontSize: '0.76rem', fontWeight: 900, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: (!newName.trim() || newPin.length < 4) ? 0.55 : 1 }}
            >
              <Plus size={13} /> {creating ? 'Adding...' : 'Add Staff'}
            </button>
          </form>

          {loading ? (
            <div style={{ fontSize: '0.74rem', color: '#94A3B8' }}>Loading staff...</div>
          ) : staff.length === 0 ? (
            <div style={{ fontSize: '0.74rem', color: '#94A3B8' }}>No hotel staff accounts yet. Create one above.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {staff.map((s) => {
                const isLocked = s.locked_until && new Date(s.locked_until).getTime() > Date.now();
                const isEditing = editingId === s.id;
                const mins = s.last_seen_at ? Math.max(0, Math.floor((Date.now() - new Date(s.last_seen_at).getTime()) / 60000)) : null;
                const seen = mins === null ? null : mins < 1 ? 'Active now' : mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`;
                return (
                  <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px 10px', borderRadius: '8px', background: '#111827', border: '1px solid #1E293B' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 800 }}>{s.name}</span>
                        <span style={{ fontSize: '0.67rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#1E293B', color: '#93C5FD' }}>
                          {ROLE_LABELS[s.role] || s.role}
                        </span>
                        <span style={{ fontSize: '0.67rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: !s.is_active ? 'rgba(239,68,68,0.16)' : s.is_logged_in ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.16)', color: !s.is_active ? '#FCA5A5' : s.is_logged_in ? '#6EE7B7' : '#CBD5E1' }}>
                          {!s.is_active ? 'Disabled' : isLocked ? 'PIN Locked' : s.is_logged_in ? 'Logged In' : 'Signed Out'}
                        </span>
                        {Number(s.done_today || 0) > 0 && (
                          <span style={{ fontSize: '0.67rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: 'rgba(245,158,11,0.14)', color: '#FDE68A' }}>
                            {s.done_today} done today
                          </span>
                        )}
                        {seen && <span style={{ fontSize: '0.67rem', color: '#94A3B8' }}>· {seen}</span>}
                      </div>
                      <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
                        {isLocked && (
                          <button type="button" onClick={() => runAction(`unl_${s.id}`, () => updateHotelStaff(s.id, { unlock: true }, token))} style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid #F59E0B', background: 'rgba(245,158,11,0.14)', color: '#FDE68A', fontSize: '0.69rem', fontWeight: 800, cursor: 'pointer' }}>
                            Unlock
                          </button>
                        )}
                        <button type="button" onClick={() => { if (isEditing) setEditingId(null); else { setEditingId(s.id); setEditPin(''); setEditRole(s.role || 'all'); } }} style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <Pencil size={10} /> {isEditing ? 'Cancel' : 'Edit / PIN'}
                        </button>
                        {s.is_logged_in && (
                          <button type="button" onClick={() => runAction(`out_${s.id}`, () => forceLogoutHotelStaff(s.id, token))} style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid rgba(239,68,68,0.45)', background: 'rgba(239,68,68,0.12)', color: '#FCA5A5', fontSize: '0.69rem', fontWeight: 800, cursor: 'pointer' }}>
                            Logout
                          </button>
                        )}
                        <button type="button" onClick={() => runAction(`tog_${s.id}`, () => updateHotelStaff(s.id, { is_active: !s.is_active }, token))} style={{ padding: '4px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontSize: '0.69rem', fontWeight: 700, cursor: 'pointer' }}>
                          {s.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" onClick={() => runAction(`del_${s.id}`, () => deleteHotelStaff(s.id, token))} style={{ padding: '4px 6px', borderRadius: '7px', border: '1px solid #334155', background: '#1E293B', color: '#F87171', cursor: 'pointer', display: 'inline-flex' }}>
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    {isEditing && (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid #1E293B' }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={editPin}
                          onChange={(e) => setEditPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="New 4-6 digit PIN (optional)"
                          style={{ width: '175px', padding: '5px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#0B1120', color: '#F8FAFC', fontSize: '0.73rem', fontWeight: 700 }}
                        />
                        <select value={editRole} onChange={(e) => setEditRole(e.target.value)} style={{ padding: '5px 8px', borderRadius: '7px', border: '1px solid #334155', background: '#0B1120', color: '#F8FAFC', fontSize: '0.73rem', fontWeight: 700 }}>
                          <option value="all">All (Food + Housekeeping)</option>
                          <option value="room_service">Room Service</option>
                          <option value="housekeeping">Housekeeping</option>
                        </select>
                        <button type="button" onClick={() => handleSaveEdit(s.id)} style={{ padding: '5px 11px', borderRadius: '7px', border: 'none', background: '#10B981', color: '#167A55', fontSize: '0.73rem', fontWeight: 900, cursor: 'pointer' }}>
                          Save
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
    </div>
  );
}
