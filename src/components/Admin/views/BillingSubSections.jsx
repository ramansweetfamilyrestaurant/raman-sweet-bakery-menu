import React, { useState, useEffect } from 'react';
import {
  Search,
  Download,
  FileText,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Printer,
  ChevronLeft,
  ChevronRight,
  Building2,
  Ban
} from 'lucide-react';
import { formatPriceNumber } from '../../../utils/currencyHelper';

const INDIAN_STATES_LIST = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Chandigarh', 'Andaman and Nicobar Islands',
  'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep'
];

const inputStyle = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '10px',
  border: '1px solid #CBD5E1',
  fontSize: '1rem',
  color: '#0F172A',
  background: '#FFFFFF',
  boxSizing: 'border-box'
};

const labelStyle = {
  display: 'block',
  fontSize: '0.75rem',
  fontWeight: 700,
  color: '#334155',
  marginBottom: '5px'
};

export function PaymentHistorySection({
  payments = [],
  pagination = { page: 1, total: 0, total_pages: 1 },
  filters,
  onFilterChange,
  onPageChange,
  onDownloadReceipt,
  onExportCsv,
  exporting = false,
  sym = '₹',
  parseSafeDate
}) {
  const [searchInput, setSearchInput] = useState(filters?.search || '');

  useEffect(() => {
    setSearchInput(filters?.search || '');
  }, [filters?.search]);

  useEffect(() => {
    if (searchInput === (filters?.search || '')) return;
    const timer = setTimeout(() => {
      onFilterChange({ ...filters, search: searchInput });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  return (
    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}>
      <style>{`
        .tx-mobile-cards { display: none; }
        @media (max-width: 768px) {
          .tx-desktop-table { display: none !important; }
          .tx-mobile-cards { display: flex !important; flex-direction: column; gap: 10px; }
        }
      `}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>Payment History</h2>
          <span style={{ fontSize: '0.74rem', color: '#64748B' }}>All verified subscription, renewal, and authorization transactions</span>
        </div>
        {typeof onExportCsv === 'function' && payments.length > 0 && (
          <button
            type="button"
            disabled={exporting}
            onClick={onExportCsv}
            style={{
              background: '#EAF4EE',
              border: '1px solid #10B981',
              color: '#065F46',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '0.75rem',
              fontWeight: 800,
              cursor: exporting ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <Download size={13} />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>
        )}
      </div>

      {/* Filters Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', marginBottom: '16px' }}>
        <div style={{ position: 'relative' }}>
          <Search size={15} color="#64748B" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            placeholder="Search ID, plan, invoice..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ ...inputStyle, paddingLeft: '34px' }}
          />
        </div>
        <select
          value={filters.status}
          onChange={(e) => onFilterChange({ ...filters, status: e.target.value })}
          style={inputStyle}
        >
          <option value="all">All Statuses</option>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      {payments.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 16px', background: '#F6F7F8', borderRadius: '12px', border: '1px dashed #CBD5E1', color: '#64748B', fontSize: '0.84rem' }}>
          No transactions match your selected filters.
        </div>
      ) : (
        <>
          <div className="tx-desktop-table" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1.5px solid #E6E8EB', color: '#64748B', fontSize: '0.70rem', fontWeight: 800, textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 8px' }}>Date</th>
                  <th style={{ padding: '10px 8px' }}>Plan &amp; Details</th>
                  <th style={{ padding: '10px 8px' }}>Transaction &amp; Method</th>
                  <th style={{ padding: '10px 8px' }}>Amount</th>
                  <th style={{ padding: '10px 8px' }}>Status</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right' }}>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((pay) => {
                  const dt = parseSafeDate(pay.paid_at || pay.created_at);
                  const st = String(pay.status || '').toUpperCase();
                  const refSt = String(pay.refund_status || 'NONE').toUpperCase();
                  const isRefunded = refSt === 'REFUNDED' || st === 'REFUNDED';
                  const isSuccess = st === 'SUCCESS' && !isRefunded;
                  const isFailed = ['FAILED', 'DECLINED', 'CANCELLED'].includes(st);
                  const descText = pay.description || (pay.payment_type === 'authorization' ? 'AutoPay Mandate Verification' : (String(pay.gateway_payment_id || '').startsWith('ren_') ? 'Instant Plan Renewal' : 'Subscription Payment'));
                  const badgeLabel = isRefunded ? 'REFUNDED' : (isSuccess ? 'PAID' : st);
                  return (
                    <tr key={pay.id} style={{ borderBottom: '1px solid #F1F5F9', fontSize: '0.78rem', color: '#334155' }}>
                      <td style={{ padding: '12px 8px', whiteSpace: 'nowrap', color: '#475569' }}>
                        {dt ? dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}
                      </td>
                      <td style={{ padding: '12px 8px' }}>
                        <div style={{ fontWeight: 800, color: '#0F172A' }}>{pay.plan_name || (pay.plan_key ? String(pay.plan_key).toUpperCase() : 'Subscription')}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>{descText}</div>
                      </td>
                      <td style={{ padding: '12px 8px' }}>
                        <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.73rem', color: '#0F172A', wordBreak: 'break-all' }}>
                          {pay.gateway_payment_id || `PAY-${pay.id}`}
                        </div>
                        <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '2px' }}>{pay.payment_method || 'Cashfree'}</div>
                      </td>
                      <td style={{ padding: '12px 8px', fontWeight: 900, color: '#167A55', whiteSpace: 'nowrap' }}>{sym}{formatPriceNumber(pay.amount)}</td>
                      <td style={{ padding: '12px 8px' }}>
                        <span style={{
                          padding: '3px 9px',
                          borderRadius: '999px',
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          background: isRefunded ? '#EFF6FF' : (isSuccess ? '#EAF4EE' : (isFailed ? '#FEF2F2' : '#FEF3C7')),
                          color: isRefunded ? '#1D4ED8' : (isSuccess ? '#059669' : (isFailed ? '#DC2626' : '#B45309'))
                        }}>
                          {badgeLabel}
                        </span>
                      </td>
                      <td style={{ padding: '12px 8px', textAlign: 'right' }}>
                        {st === 'SUCCESS' && Number(pay.amount || 0) > 0 && pay.payment_type !== 'authorization' ? (
                          <button
                            type="button"
                            onClick={() => onDownloadReceipt(pay)}
                            style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid #167A55', background: '#EAF4EE', color: '#167A55', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Download size={12} /> Receipt
                          </button>
                        ) : <span style={{ color: '#94A3B8', fontSize: '0.72rem' }}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards View */}
          <div className="tx-mobile-cards">
            {payments.map((pay) => {
              const dt = parseSafeDate(pay.paid_at || pay.created_at);
              const st = String(pay.status || '').toUpperCase();
              const refSt = String(pay.refund_status || 'NONE').toUpperCase();
              const isRefunded = refSt === 'REFUNDED' || st === 'REFUNDED';
              const isSuccess = st === 'SUCCESS' && !isRefunded;
              const isFailed = ['FAILED', 'DECLINED', 'CANCELLED'].includes(st);
              const descText = pay.description || (pay.payment_type === 'authorization' ? 'AutoPay Mandate Verification' : (String(pay.gateway_payment_id || '').startsWith('ren_') ? 'Instant Plan Renewal' : 'Subscription Payment'));
              const badgeLabel = isRefunded ? 'REFUNDED' : (isSuccess ? 'PAID' : st);
              return (
                <div key={pay.id} style={{ background: '#F6F7F8', border: '1px solid #E6E8EB', borderRadius: '12px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A' }}>{pay.plan_name || (pay.plan_key ? String(pay.plan_key).toUpperCase() : 'Subscription')}</strong>
                    <span style={{ fontSize: '0.88rem', fontWeight: 900, color: '#167A55' }}>{sym}{formatPriceNumber(pay.amount)}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#475569' }}>{descText}</div>
                  <div style={{ fontSize: '0.70rem', color: '#64748B', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all' }}>
                    {pay.gateway_payment_id || `PAY-${pay.id}`} &bull; {pay.payment_method || 'Cashfree'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: '999px',
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        background: isRefunded ? '#EFF6FF' : (isSuccess ? '#EAF4EE' : (isFailed ? '#FEF2F2' : '#FEF3C7')),
                        color: isRefunded ? '#1D4ED8' : (isSuccess ? '#059669' : (isFailed ? '#DC2626' : '#B45309'))
                      }}>
                        {badgeLabel}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        {dt ? dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}
                      </span>
                    </div>
                    {st === 'SUCCESS' && Number(pay.amount || 0) > 0 && pay.payment_type !== 'authorization' && (
                      <button
                        type="button"
                        onClick={() => onDownloadReceipt(pay)}
                        style={{ padding: '4px 10px', borderRadius: '8px', border: '1px solid #167A55', background: '#EAF4EE', color: '#167A55', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Download size={12} /> Receipt
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {pagination.total_pages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '14px', fontSize: '0.78rem', color: '#475569' }}>
              <span>Page {pagination.page} of {pagination.total_pages} ({pagination.total} records)</span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => onPageChange(pagination.page - 1)}
                  style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFF', cursor: pagination.page <= 1 ? 'not-allowed' : 'pointer', opacity: pagination.page <= 1 ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.total_pages}
                  onClick={() => onPageChange(pagination.page + 1)}
                  style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFF', cursor: pagination.page >= pagination.total_pages ? 'not-allowed' : 'pointer', opacity: pagination.page >= pagination.total_pages ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PaymentMethodsSection({
  isComplimentary,
  isMandateActive,
  autoRenewEnabled,
  subData,
  onAuthorizeAutoPay,
  onOpenCancelModal,
  onReactivateAutoRenew,
  reactivatingAutoRenew,
  currentPlanTier
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '22px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CreditCard size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>Cashfree AutoPay &amp; Payment Methods</h2>
              <span style={{ fontSize: '0.75rem', color: '#64748B' }}>Secure UPI / Card mandate powered by Cashfree Payments</span>
            </div>
          </div>
          <span style={{
            padding: '5px 12px',
            borderRadius: '999px',
            fontSize: '0.74rem',
            fontWeight: 800,
            background: isComplimentary ? '#F3E8FF' : (autoRenewEnabled ? '#EAF4EE' : '#FEF3C7'),
            color: isComplimentary ? '#7E22CE' : (autoRenewEnabled ? '#059669' : '#B45309')
          }}>
            {isComplimentary ? 'Sponsored VIP' : (autoRenewEnabled ? 'AutoPay Active' : (isMandateActive ? 'Auto-Renew Cancelled' : 'Mandate Pending'))}
          </span>
        </div>

        <div style={{ background: '#F6F7F8', border: '1px solid #E6E8EB', borderRadius: '12px', padding: '14px 16px', fontSize: '0.80rem', color: '#334155', marginBottom: '16px' }}>
          <div><strong>Provider:</strong> Cashfree Subscriptions &amp; Instant Checkout</div>
          <div style={{ marginTop: '4px' }}><strong>Mandate Reference:</strong> {subData?.mandate_id || subData?.gateway_subscription_id || 'Not linked yet'}</div>
          <div style={{ marginTop: '4px', color: '#64748B', fontSize: '0.74rem' }}>
            <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
            TouchQR never stores your UPI PIN, card CVV, or bank credentials.
          </div>
        </div>

        {!isComplimentary && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {!isMandateActive && typeof onAuthorizeAutoPay === 'function' && (
              <button
                type="button"
                onClick={() => onAuthorizeAutoPay(currentPlanTier)}
                style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <CreditCard size={15} /> Authorize Cashfree AutoPay
              </button>
            )}
            {autoRenewEnabled && (
              <button
                type="button"
                onClick={onOpenCancelModal}
                style={{ padding: '10px 18px', borderRadius: '10px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Ban size={15} /> Cancel Auto-Renewal
              </button>
            )}
            {isMandateActive && !autoRenewEnabled && (
              <button
                type="button"
                disabled={reactivatingAutoRenew}
                onClick={onReactivateAutoRenew}
                style={{ padding: '10px 18px', borderRadius: '10px', border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={15} /> {reactivatingAutoRenew ? 'Reactivating...' : 'Resume Auto-Renewal'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function BillingDetailsSection({ initialDetails, onSave }) {
  const [form, setForm] = useState({
    business_legal_name: '',
    restaurant_name: '',
    billing_address: '',
    billing_state: '',
    billing_pincode: '',
    billing_email: '',
    billing_phone: '',
    gst_registered: false,
    gstin_number: ''
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');

  useEffect(() => {
    if (initialDetails) {
      setForm({
        business_legal_name: initialDetails.business_legal_name || '',
        restaurant_name: initialDetails.restaurant_name || '',
        billing_address: initialDetails.billing_address || '',
        billing_state: initialDetails.billing_state || '',
        billing_pincode: initialDetails.billing_pincode || '',
        billing_email: initialDetails.billing_email || '',
        billing_phone: initialDetails.billing_phone || '',
        gst_registered: Boolean(initialDetails.gst_registered),
        gstin_number: initialDetails.gstin_number || ''
      });
    }
  }, [initialDetails]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    if (!/^\d{6}$/.test(String(form.billing_pincode || '').trim())) {
      setErr('PIN code must be a valid 6-digit Indian PIN.');
      return;
    }
    if (form.gst_registered && !/^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/.test(String(form.gstin_number || '').trim().toUpperCase())) {
      setErr('Please enter a valid 15-character GSTIN (e.g. 10ABCDE1234F1Z5).');
      return;
    }
    setSaving(true);
    try {
      const res = await onSave(form);
      setOkMsg(res?.message || 'Billing details saved successfully.');
    } catch (error) {
      setErr(error?.message || 'Failed to update billing details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '22px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
        <Building2 size={20} color="#167A55" />
        <div>
          <h2 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>Billing &amp; Tax Details</h2>
          <span style={{ fontSize: '0.74rem', color: '#64748B' }}>Used on your TouchQR invoices, receipts, and GST place-of-supply</span>
        </div>
      </div>

      {err && (
        <div role="alert" style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '10px 12px', borderRadius: '10px', fontSize: '0.80rem', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={15} /> {err}
        </div>
      )}
      {okMsg && (
        <div style={{ background: '#EAF4EE', border: '1px solid #A7F3D0', color: '#065F46', padding: '10px 12px', borderRadius: '10px', fontSize: '0.80rem', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={15} /> {okMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <label style={labelStyle}>Business / Legal Name *</label>
          <input
            type="text"
            required
            placeholder="e.g. Registered Company, Firm or Business Name"
            value={form.business_legal_name}
            onChange={(e) => setForm({ ...form, business_legal_name: e.target.value })}
            style={inputStyle}
          />
          {form.restaurant_name && (
            <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '4px' }}>
              Venue / Brand Name: <strong>{form.restaurant_name}</strong> (used on digital menu; enter legal firm name above if different)
            </div>
          )}
        </div>

        <div>
          <label style={labelStyle}>Billing Address *</label>
          <input type="text" required value={form.billing_address} onChange={(e) => setForm({ ...form, billing_address: e.target.value })} style={inputStyle} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
          <div>
            <label style={labelStyle}>State *</label>
            <select required value={form.billing_state} onChange={(e) => setForm({ ...form, billing_state: e.target.value })} style={inputStyle}>
              <option value="">Select State</option>
              {INDIAN_STATES_LIST.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div>
            <label style={labelStyle}>PIN Code *</label>
            <input type="text" required maxLength={6} placeholder="e.g. 845401" value={form.billing_pincode} onChange={(e) => setForm({ ...form, billing_pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} style={inputStyle} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <div>
            <label style={labelStyle}>Contact Email *</label>
            <input type="email" required placeholder="e.g. billing@yourbusiness.com" value={form.billing_email} onChange={(e) => setForm({ ...form, billing_email: e.target.value })} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Contact Phone *</label>
            <input type="tel" required maxLength={10} value={form.billing_phone} onChange={(e) => setForm({ ...form, billing_phone: e.target.value.replace(/\D/g, '').slice(-10) })} style={inputStyle} />
          </div>
        </div>

        <div style={{ background: '#F6F7F8', border: '1px solid #E6E8EB', borderRadius: '12px', padding: '14px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 800, color: '#0F172A' }}>
            <input
              type="checkbox"
              checked={form.gst_registered}
              onChange={(e) => setForm({ ...form, gst_registered: e.target.checked })}
              style={{ width: '18px', height: '18px', accentColor: '#167A55' }}
            />
            <span>Business is GST Registered (Optional)</span>
          </label>
          {form.gst_registered && (
            <div style={{ marginTop: '12px' }}>
              <label style={labelStyle}>Customer GSTIN (15 characters) *</label>
              <input
                type="text"
                maxLength={15}
                placeholder="e.g. 10ABCDE1234F1Z5"
                value={form.gstin_number}
                onChange={(e) => setForm({ ...form, gstin_number: e.target.value.toUpperCase() })}
                style={inputStyle}
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          style={{ alignSelf: 'flex-start', padding: '11px 22px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.84rem', fontWeight: 800, cursor: saving ? 'not-allowed' : 'pointer' }}
        >
          {saving ? 'Saving Billing Details...' : 'Save Billing Details'}
        </button>
      </form>
    </div>
  );
}

export function BillingReportsSection({
  reportFilters,
  onFilterChange,
  onExportCsv,
  onDownloadMonthlyPdf,
  exporting
}) {
  return (
    <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '22px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
        <FileText size={20} color="#167A55" />
        <div>
          <h2 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>Billing Reports &amp; Exports</h2>
          <span style={{ fontSize: '0.74rem', color: '#64748B' }}>Download accounting-ready CSV exports and monthly A4 PDF reports</span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '18px' }}>
        <div>
          <label style={labelStyle}>From Date</label>
          <input type="date" value={reportFilters.from} onChange={(e) => onFilterChange({ ...reportFilters, from: e.target.value })} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>To Date</label>
          <input type="date" value={reportFilters.to} onChange={(e) => onFilterChange({ ...reportFilters, to: e.target.value })} style={inputStyle} />
        </div>
        <div>
          <label style={labelStyle}>Status Filter</label>
          <select value={reportFilters.status} onChange={(e) => onFilterChange({ ...reportFilters, status: e.target.value })} style={inputStyle}>
            <option value="all">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
        <button
          type="button"
          disabled={exporting}
          onClick={() => onExportCsv('invoices')}
          style={{ padding: '11px 18px', borderRadius: '10px', border: '1px solid #167A55', background: '#EAF4EE', color: '#167A55', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <Download size={15} /> Export Invoices CSV
        </button>
        <button
          type="button"
          disabled={exporting}
          onClick={() => onExportCsv('payments')}
          style={{ padding: '11px 18px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <Download size={15} /> Export Payment History CSV
        </button>
        <button
          type="button"
          disabled={exporting}
          onClick={onDownloadMonthlyPdf}
          style={{ padding: '11px 18px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.80rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <Printer size={15} /> Monthly Billing Report (PDF)
        </button>
      </div>
    </div>
  );
}
