import React, { useEffect, useState } from 'react';
import { Tag, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { SectionHeader } from '../components';

export default function CouponsView({ token }) {
  const authToken = token || (typeof window !== 'undefined' ? (localStorage.getItem('saas_super_token') || localStorage.getItem('touchqr_superadmin_token') || localStorage.getItem('token')) : '');
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({
    code: '',
    discount_type: 'percent',
    discount_value: '25',
    max_uses: '0',
    expires_at: ''
  });

  const fetchCoupons = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/superadmin/coupons', {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store'
      });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data)) {
        setCoupons(data);
      } else {
        setMsg(`⚠️ ${(data && (data.error || data.message)) || `Failed to load coupons (HTTP ${res.status}). Restart backend server if newly updated.`}`);
      }
    } catch {
      setMsg('⚠️ Network error loading promo coupons.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authToken) {
      fetchCoupons();
    } else {
      setLoading(false);
    }
  }, [authToken]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      const res = await fetch('/api/superadmin/coupons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify(form)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setForm({ code: '', discount_type: 'percent', discount_value: '25', max_uses: '0', expires_at: '' });
        setMsg(`✅ Coupon ${data.code} created and ready for shop checkout!`);
        fetchCoupons();
      } else {
        setMsg(`⚠️ ${data.error || data.message || `Failed to create coupon (HTTP ${res.status}). Restart backend server if newly updated.`}`);
      }
    } catch {
      setMsg('⚠️ Network error creating coupon.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <SectionHeader
        title="🎟️ SaaS Promo Coupons"
        subtitle="Create and manage discount codes (e.g. LAUNCH50, DIWALI30) for shop subscription checkout."
        actions={
          <button
            type="button"
            onClick={fetchCoupons}
            disabled={loading}
            className="sa-btn sa-btn-secondary sa-btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: '5px', fontWeight: 800 }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        }
      />

      {/* Create Coupon Card */}
      <div style={{
        background: 'var(--sa-surface)',
        border: '1px solid var(--sa-border)',
        borderRadius: 'var(--sa-radius-lg)',
        padding: '20px',
        boxShadow: 'var(--sa-shadow-sm)'
      }}>
        <h3 style={{ margin: '0 0 12px 0', fontSize: '0.96rem', fontWeight: 900, color: 'var(--sa-text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Plus size={16} /> Create New Promo Coupon
        </h3>

        <form onSubmit={handleCreate} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 160px' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--sa-text-muted)', marginBottom: '4px' }}>COUPON CODE</label>
            <input
              type="text"
              required
              placeholder="e.g. LAUNCH50"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', fontWeight: 800, boxSizing: 'border-box' }}
            />
          </div>

          <div style={{ flex: '0 1 130px' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--sa-text-muted)', marginBottom: '4px' }}>TYPE</label>
            <select
              value={form.discount_type}
              onChange={(e) => setForm({ ...form, discount_type: e.target.value })}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', fontWeight: 700, boxSizing: 'border-box' }}
            >
              <option value="percent">% Off</option>
              <option value="flat">₹ Flat Off</option>
            </select>
          </div>

          <div style={{ flex: '0 1 110px' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--sa-text-muted)', marginBottom: '4px' }}>VALUE</label>
            <input
              type="number"
              min="1"
              required
              value={form.discount_value}
              onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', fontWeight: 700, boxSizing: 'border-box' }}
            />
          </div>

          <div style={{ flex: '0 1 130px' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--sa-text-muted)', marginBottom: '4px' }}>MAX USES (0 = ∞)</label>
            <input
              type="number"
              min="0"
              value={form.max_uses}
              onChange={(e) => setForm({ ...form, max_uses: e.target.value })}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', boxSizing: 'border-box' }}
            />
          </div>

          <div style={{ flex: '0 1 160px' }}>
            <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--sa-text-muted)', marginBottom: '4px' }}>EXPIRES AT (OPTIONAL)</label>
            <input
              type="date"
              value={form.expires_at}
              onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', boxSizing: 'border-box' }}
            />
          </div>

          <button type="submit" disabled={saving} className="sa-btn sa-btn-accent" style={{ padding: '10px 18px', fontWeight: 900 }}>
            {saving ? 'Creating...' : '+ Create Coupon'}
          </button>
        </form>

        {msg && (
          <div style={{
            marginTop: '12px',
            padding: '10px 12px',
            borderRadius: '8px',
            fontSize: '0.8rem',
            fontWeight: 800,
            background: msg.includes('✅') ? 'rgba(22, 163, 74, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            color: msg.includes('✅') ? '#15803D' : '#B91C1C'
          }}>
            {msg}
          </div>
        )}
      </div>

      {/* Coupons List */}
      <div style={{
        background: 'var(--sa-surface)',
        border: '1px solid var(--sa-border)',
        borderRadius: 'var(--sa-radius-lg)',
        padding: '20px',
        boxShadow: 'var(--sa-shadow-sm)'
      }}>
        <h3 style={{ margin: '0 0 14px 0', fontSize: '0.96rem', fontWeight: 900, color: 'var(--sa-text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Tag size={16} /> Active & Past Coupons ({coupons.length})
        </h3>

        {loading ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--sa-text-muted)' }}>Loading coupons...</div>
        ) : coupons.length === 0 ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--sa-text-muted)' }}>
            No promo coupons created yet. Create your first code above (e.g. LAUNCH50).
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
            {coupons.map(c => {
              const active = Number(c.is_active) === 1;
              return (
                <div
                  key={c.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: active ? '1px solid #CBD5E1' : '1px solid #FECACA',
                    background: active ? '#F8FAFC' : '#FEF2F2',
                    opacity: active ? 1 : 0.8
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.92rem', fontWeight: 900, color: 'var(--sa-text-main)' }}>
                      {c.code}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--sa-text-muted)', fontWeight: 700, marginTop: '2px' }}>
                      {c.discount_type === 'flat' ? `₹${c.discount_value} OFF` : `${c.discount_value}% OFF`}
                      {' • '}Used {c.used_count || 0}{Number(c.max_uses) > 0 ? `/${c.max_uses}` : ''}
                    </div>
                    {c.expires_at && (
                      <div style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '2px' }}>
                        Expires: {String(c.expires_at).slice(0, 10)}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await fetch(`/api/superadmin/coupons/${c.id}/toggle`, {
                          method: 'PATCH',
                          headers: { Authorization: `Bearer ${authToken}` }
                        });
                        if (!res.ok) {
                          const d = await res.json().catch(() => ({}));
                          setMsg(`⚠️ ${d.error || 'Failed to toggle coupon.'}`);
                          return;
                        }
                        fetchCoupons();
                      }}
                      className="sa-btn sa-btn-secondary sa-btn-sm"
                      style={{ fontSize: '0.7rem', padding: '4px 8px', fontWeight: 800 }}
                    >
                      {active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete coupon ${c.code}?`)) return;
                        const res = await fetch(`/api/superadmin/coupons/${c.id}`, {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${authToken}` }
                        });
                        if (!res.ok) {
                          const d = await res.json().catch(() => ({}));
                          setMsg(`⚠️ ${d.error || 'Failed to delete coupon.'}`);
                          return;
                        }
                        fetchCoupons();
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#DC2626',
                        cursor: 'pointer',
                        padding: '4px',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                      title="Delete coupon"
                      aria-label={`Delete coupon ${c.code}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
