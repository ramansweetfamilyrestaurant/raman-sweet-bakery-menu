import React, { useState, useEffect } from 'react';
import {
  Crown, Sparkles, ExternalLink, Edit3, Trash2, CheckCircle, XCircle,
  Utensils, MapPin, Phone, UserCheck, ShieldAlert, Key, DollarSign,
  CreditCard, Activity, Shield, Info, Layers, RefreshCw, AlertTriangle,
  Calendar, Check, Copy, FileText, ChevronRight, Lock, Eye, MessageSquare,
  QrCode, Store, Send, Clock, BarChart3, Radio
} from 'lucide-react';
import Drawer from '../components/Drawer';
import StatusBadge from '../components/StatusBadge';
import { BUSINESS_TYPE_METADATA, BUSINESS_TYPE_ALIASES, resolveBusinessProfile } from '../../../utils/businessTaxonomy';
import { SAAS_PLANS } from '../../../config/plans';
import { formatTenantPlanDisplay, isLifetimeVipTenant } from '../../../utils/subscriptionState';
import { safeStorageGet } from '../../../utils/chunkRecovery';
import '../styles/SuperAdmin.css';

const getRestaurantLogoUrl = (logo) => {
  if (!logo) return '/images/default-logo.webp';
  if (logo.startsWith('http://') || logo.startsWith('https://') || logo.startsWith('/')) {
    return logo;
  }
  return `/api/r2-proxy/superadmin/branding/${logo}`;
};

export default function TenantDetailsView({
  resto,
  isOpen,
  onClose,
  onImpersonate,
  onEdit,
  onGrantFree,
  onRevokeFree,
  onToggleActive,
  onDelete,
  onCustomDomainUpdated,
  onCustomDealUpdated,
  token,
  refreshKey = 0,
  defaultTrialDays = 16
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [t360Data, setT360Data] = useState(null);
  const [loading, setLoading] = useState(false);
  const [fetchErr, setFetchErr] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [activityFilter, setActivityFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [counterQrAllowed, setCounterQrAllowed] = useState(false);
  const [counterQrSaving, setCounterQrSaving] = useState(false);
  const [customDomainAllowed, setCustomDomainAllowed] = useState(false);
  const [customDomainSaving, setCustomDomainSaving] = useState(false);
  const [featureOverridesDraft, setFeatureOverridesDraft] = useState({});
  const [customPriceDraft, setCustomPriceDraft] = useState('');
  const [customDealSaving, setCustomDealSaving] = useState(false);
  const domainMutationSeqRef = React.useRef(0);
  const counterMutationSeqRef = React.useRef(0);
  const customDealMutationSeqRef = React.useRef(0);

  const CUSTOM_OVERRIDE_FEATURES = [
    { key: 'direct_ordering_enabled', label: 'Direct Table / Space QR Ordering' },
    { key: 'counter_ordering_enabled', label: 'Counter Quick POS & Token Billing' },
    { key: 'whatsapp_ordering_enabled', label: 'WhatsApp Direct Ordering' },
    { key: 'kds_enabled', label: 'Kitchen Display System (KDS)' },
    { key: 'waiter_app_enabled', label: 'Waiter Web App (PIN-Locked)' },
    { key: 'bluetooth_kot_enabled', label: 'Bluetooth Thermal KOT Printing' },
    { key: 'dual_printer_enabled', label: 'Dual Printer Routing' },
    { key: 'gst_invoice_enabled', label: '5% GST Tax Billing' },
    { key: 'analytics_export_enabled', label: 'Analytics CSV Export' },
    { key: 'modifiers_enabled', label: 'Dish Modifiers & Add-ons' },
    { key: 'google_reviews_enabled', label: 'Google Reviews Smart Redirect' },
    { key: 'ai_review_enabled', label: 'AI Smart Review Assistant' },
    { key: 'watermark_removal_enabled', label: 'White-Label (Remove TouchQR Watermark)' },
    { key: 'staff_roles_enabled', label: 'Staff Roles & RBAC' },
    { key: 'stories_enabled', label: 'Menu Stories & Highlights' },
    { key: 'multi_language_enabled', label: 'Multi-Language Menu' },
    { key: 'amenities_booking_enabled', label: 'Hotel Amenities & Housekeeping' },
    { key: 'seat_runner_dispatch_enabled', label: 'Cinema Seat Runner Dispatch' },
    { key: 'interval_rush_mode_enabled', label: 'Cinema Interval Rush Mode' }
  ];

  useEffect(() => {
    let isCurrent = true;
    if (isOpen && resto?.id) {
      const seqDomainAtStart = domainMutationSeqRef.current;
      const seqCounterAtStart = counterMutationSeqRef.current;
      const seqDealAtStart = customDealMutationSeqRef.current;
      setLoading(true);
      setFetchErr('');
      const authToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token') || safeStorageGet('saas_super_token', null, 'session') || safeStorageGet('touchqr_superadmin_token', null, 'session');
      fetch(`/api/superadmin/restaurants/${resto.id}/360`, {
        cache: 'no-store',
        headers: authToken ? { 'Authorization': `Bearer ${authToken}` } : {}
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`Failed to load 360 data (Status ${res.status})`);
          const data = await res.json();
          if (isCurrent) {
            setT360Data(data);
            if (counterMutationSeqRef.current === seqCounterAtStart) {
              const rawFlag = data?.tenant?.counter_ordering_enabled ?? data?.restaurant?.counter_ordering_enabled ?? resto?.counter_ordering_enabled;
              setCounterQrAllowed(Boolean(rawFlag === 1 || rawFlag === true || rawFlag === '1' || String(rawFlag || '').trim().toLowerCase() === 'true'));
            }
            if (domainMutationSeqRef.current === seqDomainAtStart) {
              const rawDomainFlag = data?.tenant?.custom_domain_enabled ?? data?.restaurant?.custom_domain_enabled ?? resto?.custom_domain_enabled;
              setCustomDomainAllowed(Boolean(rawDomainFlag === 1 || rawDomainFlag === true || rawDomainFlag === '1' || String(rawDomainFlag || '').trim().toLowerCase() === 'true'));
            }
            if (customDealMutationSeqRef.current === seqDealAtStart) {
              const rawOv = data?.tenant?.feature_overrides ?? resto?.feature_overrides ?? {};
              setFeatureOverridesDraft(rawOv && typeof rawOv === 'object' ? { ...rawOv } : {});
              const rawCp = data?.tenant?.custom_plan_price ?? resto?.custom_plan_price;
              setCustomPriceDraft(rawCp !== undefined && rawCp !== null && Number(rawCp) > 0 ? String(rawCp) : '');
            }
          }
        })
        .catch((err) => {
          if (isCurrent) {
            console.warn('Shop 360 fetch warning, falling back to local props:', err.message);
            setFetchErr(err.message);
          }
        })
        .finally(() => {
          if (isCurrent) {
            setLoading(false);
          }
        });
    } else {
      setT360Data(null);
      setActiveTab('overview');
      setDeleteConfirm(false);
      setLoading(false);
    }
    return () => {
      isCurrent = false;
    };
  }, [isOpen, resto?.id, token, refreshKey]);

  const copyToClipboard = (text, key) => {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => { });
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (!resto) return null;

  const isTenantActiveValue = (val) => !(val === false || val === 0 || val === '0' || val === 'false');

  const parseSaDateSafe = (val) => {
    if (!val) return null;
    const raw = String(val).trim();
    if (!raw || raw.toLowerCase() === 'lifetime') return null;
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw)
      ? raw.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? '' : 'Z')
      : raw;
    const parsed = new Date(normalized);
    return isNaN(parsed.getTime()) ? null : parsed;
  };

  const formatSafeDate = (val, fallback = 'N/A') => {
    if (!val) return fallback;
    if (String(val).toLowerCase() === 'lifetime') return '♾️ Lifetime';
    const parsed = parseSaDateSafe(val);
    return !parsed ? fallback : parsed.toLocaleDateString('en-IN');
  };

  const tenant = t360Data?.tenant || resto;
  const rawBizType = String(tenant.business_type || '').trim().toLowerCase();
  const canonicalBizType = BUSINESS_TYPE_ALIASES[rawBizType] || rawBizType;
  const bizMeta = BUSINESS_TYPE_METADATA[canonicalBizType] || { icon: '🏢', label: canonicalBizType || 'Restaurant', desc: 'TouchQR Digital Menu Venue' };
  const owner = t360Data?.owner || {
    owner_name: resto.owner_name,
    phone: resto.phone,
    owner_email: resto.owner_email,
    username: resto.owner_username || 'admin'
  };
  const isVipFallback = Boolean(resto.is_vip || resto.is_complimentary || resto.subscription_type === 'ADMIN_GRANTED' || resto.mandate_status === 'admin_granted');
  const isSuspendedFallback = (resto.active === false || resto.active === 0 || resto.active === '0' || resto.active === 'false');
  const sub = t360Data?.subscription || {
    plan_tier: isVipFallback ? 'enterprise' : (resto.effective_plan_tier || resto.plan_tier || 'pro'),
    plan_name: isVipFallback ? 'Enterprise VIP Access' : (resto.plan_name || `${(resto.plan_tier || 'pro').toUpperCase()} Plan`),
    plan_price: isVipFallback ? 0 : ((resto.effective_plan_price !== undefined && resto.effective_plan_price !== null) ? Number(resto.effective_plan_price) : ((resto.plan_price !== undefined && resto.plan_price !== null) ? Number(resto.plan_price) : 999)),
    status: isSuspendedFallback ? 'suspended' : (resto.subscription_status || (isTenantActiveValue(resto.active) ? 'active' : 'expired')),
    subscription_type: isVipFallback ? 'ADMIN_GRANTED' : (resto.subscription_type || 'PAID'),
    auto_renew: resto.auto_renew !== 0 && resto.auto_renew !== false,
    access_until: resto.access_until || resto.plan_expires_at,
    is_complimentary: isVipFallback,
    is_vip: isVipFallback
  };
  const isVipAuthoritative = Boolean(
    sub.is_complimentary ||
    sub.is_vip ||
    resto.is_vip ||
    resto.is_complimentary ||
    ((sub.subscription_type === 'ADMIN_GRANTED' || resto.subscription_type === 'ADMIN_GRANTED' || resto.mandate_status === 'admin_granted') &&
      sub.status !== 'expired' &&
      sub.status !== 'cancelled' &&
      (sub.access_until === 'Lifetime' || !sub.access_until || (parseSaDateSafe(sub.access_until)?.getTime() || 0) >= Date.now()))
  );
  const planInfo = formatTenantPlanDisplay({
    ...tenant,
    ...sub,
    is_vip: isVipAuthoritative,
    is_complimentary: isVipAuthoritative,
    plan_name: sub.plan_name,
    plan_tier: tenant.plan_tier || sub.plan_tier
  });
  const billing = t360Data?.billing || {
    total_successful_payments: 0,
    total_successful_amount: 0,
    total_failed_payments: 0,
    transactions: []
  };
  const planFallback = SAAS_PLANS[String(tenant.plan_tier || sub.plan_tier || 'pro').toLowerCase()] || {};
  const usage = t360Data?.usage || {
    dishes: { current: resto.dish_count || 0, limit: Number(planFallback.max_dishes ?? 500), percentage: Math.min(100, Math.round(((resto.dish_count || 0) / Math.max(1, Number(planFallback.max_dishes ?? 500))) * 100)) },
    categories: { current: resto.category_count || 0, limit: Number(planFallback.max_categories ?? 50), percentage: Math.min(100, Math.round(((resto.category_count || 0) / Math.max(1, Number(planFallback.max_categories ?? 50))) * 100)) },
    tables: { current: Number(resto.total_tables || 0), limit: Number(planFallback.max_tables ?? 100), percentage: Math.min(100, Math.round((Number(resto.total_tables || 0) / Math.max(1, Number(planFallback.max_tables ?? 100))) * 100)) },
    rooms: { current: Number(resto.total_rooms || 0), limit: Number(planFallback.max_rooms ?? 1000), percentage: 0 },
    seats: { current: Number(resto.total_seats || 0), limit: Number(planFallback.max_seats ?? 10000), percentage: 0 },
    screens: { current: Number(resto.total_screens || 0), limit: Number(planFallback.max_screens ?? 100), percentage: 0 },
    cabins: Number(resto.total_cabins || 0),
    vip_tables: Number(resto.total_vip || 0),
    orders: resto.order_count || 0,
    scan_count: resto.scan_count || 0,
    entitlements: {
      online_ordering_enabled: true,
      custom_branding_enabled: true,
      multi_table_management: true,
      kds_live_view: true,
      inventory_alerts: true,
      priority_whatsapp_support: true
    }
  };
  const activity = t360Data?.activity || [];
  const security = t360Data?.security || {
    account_status: isTenantActiveValue(resto.active) ? 'ACTIVE' : 'SUSPENDED',
    impersonation_allowed: true,
    auto_renew_enabled: sub.auto_renew
  };
  const support = t360Data?.support || {
    notes: "Internal shop operational profile active and healthy."
  };

  const isFiniteExpiry = Boolean(sub.access_until && sub.access_until !== 'Lifetime' && parseSaDateSafe(sub.access_until));
  const isLifetime = isVipAuthoritative ? isLifetimeVipTenant({
    ...resto,
    ...sub,
    is_vip: true,
    access_until: sub.access_until || resto.access_until || resto.plan_expires_at
  }) : false;
  const publicMenuUrl = `${window.location.origin}/${tenant.subdomain || tenant.slug}`;

  // Filtered transactions
  const filteredTransactions = (billing.transactions || []).filter(tx => {
    if (paymentFilter === 'all') return true;
    if (paymentFilter === 'success') return tx.status === 'SUCCESS' || tx.status === 'PAID' || tx.status === 'COMPLETED';
    if (paymentFilter === 'failed') return tx.status === 'FAILED' || tx.status === 'ERROR' || tx.status === 'CANCELLED';
    if (paymentFilter === 'recurring') return tx.payment_type === 'recurring' || tx.payment_type === 'subscription';
    return true;
  });

  // Filtered activity
  const filteredActivity = (activity || []).filter(act => {
    if (activityFilter === 'all') return true;
    const actUpper = (act.action || '').toUpperCase();
    if (activityFilter === 'billing') {
      return actUpper.includes('PAYMENT') || actUpper.includes('RENEW') || actUpper.includes('CANCEL') ||
        actUpper.includes('REFUND') || actUpper.includes('DEBIT') || actUpper.includes('PRE_DEBIT') ||
        actUpper.includes('BILLING') || actUpper.includes('CASHFREE') || actUpper.includes('CHECKOUT') ||
        actUpper.includes('SUBSCRIPTION');
    }
    if (activityFilter === 'security') {
      return actUpper.includes('IMPERSONAT') || actUpper.includes('SUSPEND') || actUpper.includes('LOGIN') ||
        actUpper.includes('SECURITY') || actUpper.includes('PASSWORD') || actUpper.includes('CREDENTIAL');
    }
    if (activityFilter === 'vip') {
      return actUpper.includes('VIP') || actUpper.includes('FREE') || actUpper.includes('GRANT') ||
        actUpper.includes('ADMIN_ACCESS') || actUpper.includes('COMPLIMENTARY') || actUpper.includes('ADMIN_GRANTED');
    }
    if (activityFilter === 'tenant') {
      return actUpper.includes('TENANT') || actUpper.includes('EMAIL') || actUpper.includes('UPDATE') ||
        actUpper.includes('RESTAURANT') || actUpper.includes('ACTIVAT') || actUpper.includes('DELETE');
    }
    return true;
  });

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={tenant.name}
      subtitle={`Shop 360° Profile • ID #${tenant.id} • /${tenant.slug}`}
      width="720px"
    >
      {fetchErr && (
        <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', color: '#92400E', padding: '10px 14px', borderRadius: '12px', fontSize: '0.78rem', fontWeight: 700, marginBottom: '12px' }}>
          ⚠️ Showing cached shop summary ({fetchErr}).
        </div>
      )}
      {/* 🌟 1. SIGNATURE LUXURY 360 BRAND HERO HEADER */}
      <div style={{
        background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)',
        color: '#FFFFFF',
        borderRadius: '20px',
        padding: '20px 18px',
        marginBottom: '18px',
        border: '1.5px solid rgba(212, 175, 55, 0.45)',
        boxShadow: '0 8px 24px rgba(10, 35, 21, 0.25)',
        position: 'relative',
        overflow: 'hidden'
      }}>
        {/* Subtle Background Glow */}
        <div style={{ position: 'absolute', top: -30, right: -30, width: '140px', height: '140px', background: 'radial-gradient(circle, rgba(212, 175, 55, 0.2) 0%, transparent 70%)', pointerEvents: 'none' }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '14px', position: 'relative', zIndex: 1 }}>
          {/* Left: Shop Identity & Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0, flex: '1 1 240px' }}>
            <img
              src={getRestaurantLogoUrl(tenant.logo)}
              alt={tenant.name}
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
              style={{
                width: '54px', height: '54px', borderRadius: '14px',
                objectFit: 'cover', background: '#FFFFFF', padding: '2px',
                border: '2px solid #D4AF37', boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                flexShrink: 0
              }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '2px' }}>
                <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 900, color: '#FFFFFF', letterSpacing: '-0.01em', wordBreak: 'break-word' }}>
                  {tenant.name}
                </h3>
                <span style={{
                  padding: '3px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 900,
                  background: isTenantActiveValue(tenant.active) ? '#10B981' : '#EF4444', color: '#FFFFFF',
                  display: 'inline-flex', alignItems: 'center', gap: '4px'
                }}>
                  {isTenantActiveValue(tenant.active) ? '🟢 ACTIVE' : '🔴 SUSPENDED'}
                </span>
                <span style={{
                  padding: '3px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 900,
                  background: 'rgba(212, 175, 55, 0.15)', color: '#DFBA67', border: '1px solid rgba(212, 175, 55, 0.4)',
                  display: 'inline-flex', alignItems: 'center', gap: '4px'
                }}>
                  {bizMeta.icon} {(bizMeta.label || 'Restaurant').replace(/\s*\(.*\)/, '').toUpperCase()}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.80rem', color: '#DFBA67', fontWeight: 800, overflowWrap: 'anywhere' }}>
                  /{tenant.slug}
                </span>
                <span style={{ fontSize: '0.70rem', color: '#94A3B8', fontWeight: 600 }}>
                  ID: #{tenant.id}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Quick Impersonate Command */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => onImpersonate(tenant.id, tenant.name)}
              className="sa-btn"
              style={{
                background: 'linear-gradient(135deg, #D4AF37 0%, #AA7C11 100%)',
                color: '#0A2315',
                fontWeight: 900,
                fontSize: '0.78rem',
                padding: '8px 14px',
                borderRadius: '10px',
                border: 'none',
                boxShadow: '0 4px 12px rgba(212, 175, 55, 0.35)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
              title="1-Click Log In as Restaurant Owner"
            >
              <Crown size={14} color="#0A2315" /> 1-Click Login (Owner)
            </button>
            <span style={{ fontSize: '0.68rem', color: '#A7F3D0', fontWeight: 700 }}>
              👑 {planInfo.primaryLabel} {isVipAuthoritative || isLifetime ? '• COMPLIMENTARY' : `• ₹${sub.plan_price}/mo`}
            </span>
          </div>
        </div>

        {/* 4 High-Impact Live Stat Cards */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: '10px', marginTop: '16px', paddingTop: '14px',
          borderTop: '1px solid rgba(255,255,255,0.12)'
        }}>
          <div style={{ background: 'rgba(255,255,255,0.07)', padding: '10px 12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.65rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>SUBSCRIPTION STATUS</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 900, color: (!isTenantActiveValue(tenant.active) || sub.status === 'suspended') ? '#EF4444' : (sub.status === 'active' ? '#34D399' : '#FBBF24'), textTransform: 'uppercase', marginTop: '2px' }}>
              {(!isTenantActiveValue(tenant.active) || sub.status === 'suspended') ? 'SUSPENDED' : (sub.status || 'ACTIVE')}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.07)', padding: '10px 12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.65rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>AUTO DEBIT MANDATE</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 900, color: isVipAuthoritative ? '#94A3B8' : (sub.auto_renew ? '#34D399' : '#F87171'), marginTop: '2px' }}>
              {isVipAuthoritative ? (sub.has_underlying_paid_subscription && sub.underlying_subscription_status === 'active' ? `OFF (Underlying: ${sub.underlying_auto_renew ? 'ON' : 'OFF'})` : '❌ OFF (Not Applicable)') : (sub.auto_renew ? '✅ ON (Active)' : '❌ OFF (Disabled)')}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.07)', padding: '10px 12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.65rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>ACCESS UNTIL / EXPIRY</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#60A5FA', marginTop: '2px' }}>
              {isLifetime ? '♾️ Lifetime VIP' : formatSafeDate(sub.access_until, 'Active')}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.07)', padding: '10px 12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.65rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>QR SCANS & ORDERS</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#F472B6', marginTop: '2px' }}>
              📲 {usage.scan_count || 0} Scans • {usage.orders || 0} Orders
            </div>
          </div>
        </div>
      </div>

      {/* 🧭 2. ENHANCED LUXURY NAVIGATION TAB STRIP */}
      <div
        role="tablist"
        aria-label="Tenant 360 profile sections"
        className="sa-filter-pills-strip"
        style={{
          display: 'flex', gap: '6px',
          marginBottom: '18px', paddingBottom: '4px',
          borderBottom: '1px solid var(--sa-border)'
        }}
      >
        {[
          { id: 'overview', label: 'Overview', icon: Layers },
          { id: 'subscription', label: 'Subscription', icon: Crown },
          { id: 'payments', label: 'Payments', icon: CreditCard },
          { id: 'usage', label: 'Usage & Limits', icon: Utensils },
          { id: 'activity', label: 'Audit Trail', icon: Activity },
          { id: 'security', label: 'Security & Controls', icon: Shield }
        ].map(tab => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className="sa-filter-pill-btn"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px',
                padding: '8px 14px', fontWeight: 800, fontSize: '0.78rem',
                borderRadius: '10px', border: isActive ? '1.5px solid #D4AF37' : '1px solid var(--sa-border)',
                background: isActive ? '#0A2315' : '#FFFFFF',
                color: isActive ? '#DFBA67' : 'var(--sa-text-muted)',
                cursor: 'pointer', transition: 'all 0.15s ease',
                boxShadow: isActive ? '0 2px 8px rgba(10,35,21,0.15)' : 'none'
              }}
            >
              <Icon size={14} color={isActive ? '#DFBA67' : 'currentColor'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading && (
        <div style={{ padding: '16px', textAlign: 'center', color: 'var(--sa-text-muted)', fontSize: '0.84rem', background: '#F8FAFC', borderRadius: '12px', marginBottom: '14px' }}>
          ⚡ Fetching latest real-time Shop 360 metrics & audit data...
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. TAB: OVERVIEW */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* Quick Menu URL & QR Preview Strip */}
          <div style={{
            background: '#F8FAFC', padding: '14px', borderRadius: '14px',
            border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 200px', minWidth: 0, maxWidth: '100%' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <QrCode size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong style={{ display: 'block', fontSize: '0.84rem', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  Live Customer Menu Link
                </strong>
                <span style={{ fontSize: '0.72rem', color: 'var(--sa-accent-hover, #B48F27)', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {publicMenuUrl}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => copyToClipboard(publicMenuUrl, 'menu_url')}
                className="sa-btn sa-btn-secondary sa-btn-sm"
                style={{ fontSize: '0.74rem', padding: '6px 10px', fontWeight: 800 }}
              >
                {copiedKey === 'menu_url' ? <Check size={13} color="#16A34A" /> : <Copy size={13} />}
                <span>{copiedKey === 'menu_url' ? 'Copied!' : 'Copy Link'}</span>
              </button>

              <a
                href={`/${tenant.subdomain || tenant.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="sa-btn sa-btn-primary sa-btn-sm"
                style={{ fontSize: '0.74rem', padding: '6px 10px', fontWeight: 800, textDecoration: 'none' }}
              >
                <ExternalLink size={13} />
                <span>Open Menu</span>
              </a>
            </div>
          </div>

          {/* Business & Owner Info Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '12px', fontSize: '0.84rem' }}>
            {/* Business Venue Type */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>BUSINESS VENUE TYPE</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <span style={{ fontSize: '1.2rem', flexShrink: 0 }}>{bizMeta.icon}</span>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ color: 'var(--sa-text-main)', fontSize: '0.88rem', display: 'block', wordBreak: 'break-word' }}>
                    {bizMeta.label || 'Restaurant'}
                  </strong>
                  <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)', display: 'block' }}>
                    {bizMeta.desc || bizMeta.description || 'TouchQR Digital Menu Venue'}
                  </span>
                </div>
              </div>
            </div>

            {/* Owner Name */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>OWNER FULL NAME</span>
              <strong style={{ color: 'var(--sa-text-main)', fontSize: '0.90rem', wordBreak: 'break-word', display: 'block' }}>{owner.owner_name || tenant.name || 'Not Provided'}</strong>
            </div>

            {/* Username with Copy */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>OWNER USERNAME</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                <strong style={{ fontFamily: 'monospace', fontSize: '0.88rem', color: 'var(--sa-text-main)', overflowWrap: 'anywhere', minWidth: 0 }}>{owner.username || 'admin'}</strong>
                <button
                  type="button"
                  onClick={() => copyToClipboard(owner.username || 'admin', 'username')}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 6px', borderRadius: '6px', flexShrink: 0, minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  title="Copy Username"
                >
                  {copiedKey === 'username' ? <Check size={14} color="#16A34A" /> : <Copy size={14} color="var(--sa-text-muted)" />}
                </button>
              </div>
            </div>

            {/* Contact Mobile with WhatsApp & Call */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>CONTACT MOBILE</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                <strong style={{ fontSize: '0.88rem', color: 'var(--sa-text-main)' }}>{owner.phone || 'Not Provided'}</strong>
                {owner.phone && (() => {
                  const phoneDigits = String(owner.phone).replace(/[^0-9]/g, '');
                  return (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {phoneDigits.length >= 7 && (
                        <a
                          href={`https://wa.me/${phoneDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: '0.70rem', color: '#16A34A', background: '#DCFCE7', padding: '2px 8px', borderRadius: '6px', fontWeight: 800, textDecoration: 'none' }}
                        >
                          💬 WhatsApp
                        </a>
                      )}
                      <a
                        href={`tel:${owner.phone}`}
                        style={{ fontSize: '0.70rem', color: '#2563EB', background: '#EFF6FF', padding: '2px 8px', borderRadius: '6px', fontWeight: 800, textDecoration: 'none' }}
                      >
                        📞 Call
                      </a>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Owner Email */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>OWNER EMAIL ADDRESS</span>
              <div style={{ marginTop: '2px', overflowWrap: 'anywhere' }}>
                {owner.owner_email ? (
                  <a href={`mailto:${owner.owner_email}`} style={{ color: 'var(--sa-primary)', fontWeight: 800, fontSize: '0.84rem', textDecoration: 'none', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    ✉️ {owner.owner_email}
                  </a>
                ) : (
                  <span style={{ color: 'var(--sa-text-muted)', fontSize: '0.82rem' }}>✉️ Email not configured</span>
                )}
              </div>
            </div>

            {/* Business Type */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>BUSINESS / CUISINE TYPE</span>
              <strong style={{ textTransform: 'capitalize', fontSize: '0.88rem', color: 'var(--sa-text-main)', marginTop: '2px', display: 'block', wordBreak: 'break-word' }}>
                {bizMeta?.icon && bizMeta?.label
                  ? `${bizMeta.icon} ${bizMeta.label}`
                  : (tenant.service_model === 'hotel' || canonicalBizType === 'hotel_resort')
                    ? '🏨 Hotel & Resort (In-Room Dining)'
                    : (tenant.service_model === 'cinema' || canonicalBizType === 'cinema_theatre')
                      ? '🎬 Cinema & Theatre (Seat Ordering)'
                      : tenant.service_model === 'counter'
                        ? '☕ Counter / Quick-Service Ordering'
                        : '🍴 Dine-In Restaurant'}
              </strong>
            </div>

            {/* Total Tables & Cabins */}
            <div style={{ background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)', minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>FACILITY SPACES</span>
              <strong style={{ color: 'var(--sa-text-main)', fontSize: '0.88rem', marginTop: '2px', display: 'block' }}>
                {(() => {
                  const facProfile = resolveBusinessProfile({ business_type: canonicalBizType, service_model: tenant.service_model });
                  if (facProfile.service_model === 'hotel') {
                    return `🏨 ${usage.rooms?.current ?? (typeof usage.rooms === 'number' ? usage.rooms : Number(tenant.total_rooms || 0))} Guest Rooms`;
                  }
                  if (facProfile.service_model === 'cinema') {
                    return `🎬 ${usage.screens?.current ?? (typeof usage.screens === 'number' ? usage.screens : Number(tenant.total_screens || 0))} Screens • 🎟️ ${usage.seats?.current ?? (typeof usage.seats === 'number' ? usage.seats : Number(tenant.total_seats || 0))} Seats`;
                  }
                  if (tenant.service_model === 'counter') {
                    return `🖥️ ${usage.counters?.current ?? (typeof usage.counters === 'number' ? usage.counters : Number(tenant.total_tables || 0))} Counters`;
                  }
                  return `🪑 ${usage.tables?.current ?? (typeof usage.tables === 'number' ? usage.tables : Number(tenant.total_tables || 0))} Tables • 🚪 ${usage.cabins?.current ?? (typeof usage.cabins === 'number' ? usage.cabins : Number(tenant.total_cabins || 0))} Cabins`;
                })()}
              </strong>
            </div>
          </div>

          {/* Super Admin Exclusive: Counter QR Ordering Control */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            background: 'var(--sa-surface-subtle)',
            padding: '12px 14px',
            borderRadius: '12px',
            border: '1px solid var(--sa-border)'
          }}>
            <div style={{ minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>
                COUNTER QR ORDERING (SUPER ADMIN ONLY)
              </span>
              <strong style={{ fontSize: '0.84rem', color: (counterQrAllowed === false) ? '#DC2626' : '#059669' }}>
                {(counterQrAllowed === false)
                  ? '🔒 Blocked (Hidden from Outlet)'
                  : '✅ Allowed (Active for Outlet)'}
              </strong>
            </div>
            <button
              type="button"
              disabled={counterQrSaving}
              onClick={async () => {
                const nextVal = counterQrAllowed === false;
                counterMutationSeqRef.current += 1;
                setCounterQrSaving(true);
                try {
                  const authToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token') || safeStorageGet('saas_super_token', null, 'session') || safeStorageGet('touchqr_superadmin_token', null, 'session');
                  const res = await fetch(`/api/superadmin/restaurants/${tenant.id}`, {
                    method: 'PUT',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
                    },
                    body: JSON.stringify({ counter_ordering_enabled: nextVal })
                  });
                  if (!res.ok) throw new Error('Failed to update Counter QR access');
                  setCounterQrAllowed(nextVal);
                  alert(`Counter QR Ordering ${nextVal ? 'ENABLED' : 'DISABLED'} for ${tenant.name || 'this outlet'}.`);
                } catch (err) {
                  alert(err?.message || 'Failed to update Counter QR access');
                } finally {
                  setCounterQrSaving(false);
                }
              }}
              style={{
                padding: '7px 14px',
                borderRadius: '9px',
                border: 'none',
                background: (counterQrAllowed === false) ? '#059669' : '#DC2626',
                color: '#FFFFFF',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: counterQrSaving ? 'wait' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {counterQrSaving
                ? 'Saving...'
                : (counterQrAllowed === false ? 'Enable Counter QR' : 'Disable Counter QR')}
            </button>
          </div>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
            background: customDomainAllowed ? '#ECFDF5' : '#FEF2F2',
            padding: '12px 14px',
            borderRadius: '12px',
            border: customDomainAllowed ? '1px solid #A7F3D0' : '1px solid #FECACA'
          }}>
            <div style={{ minWidth: 0 }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block' }}>
                CUSTOM DOMAIN ACCESS (SUPER ADMIN ONLY)
              </span>
              <strong style={{ fontSize: '0.84rem', color: customDomainAllowed ? '#059669' : '#DC2626' }}>
                {customDomainAllowed
                  ? `✅ Enabled${tenant.custom_domain ? ` (${tenant.custom_domain})` : ' for this Outlet'}`
                  : '🔒 Disabled (Hidden from Outlet)'}
              </strong>
            </div>
            <button
              type="button"
              disabled={customDomainSaving}
              onClick={async () => {
                const nextVal = !customDomainAllowed;
                domainMutationSeqRef.current += 1;
                setCustomDomainSaving(true);
                try {
                  const authToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token') || safeStorageGet('saas_super_token', null, 'session') || safeStorageGet('touchqr_superadmin_token', null, 'session');
                  const res = await fetch(`/api/superadmin/restaurants/${tenant.id}`, {
                    method: 'PUT',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
                    },
                    body: JSON.stringify({ custom_domain_enabled: nextVal })
                  });
                  if (!res.ok) throw new Error('Failed to update Custom Domain access');
                  setCustomDomainAllowed(nextVal);
                  setT360Data(prev => prev ? {
                    ...prev,
                    tenant: prev.tenant ? { ...prev.tenant, custom_domain_enabled: nextVal } : prev.tenant
                  } : prev);
                  if (typeof onCustomDomainUpdated === 'function') {
                    onCustomDomainUpdated(tenant.id, nextVal);
                  }
                  alert(`Custom Domain ${nextVal ? 'ENABLED' : 'DISABLED'} for ${tenant.name || 'this outlet'}.`);
                } catch (err) {
                  alert(err?.message || 'Failed to update Custom Domain access');
                } finally {
                  setCustomDomainSaving(false);
                }
              }}
              style={{
                padding: '7px 14px',
                borderRadius: '9px',
                border: 'none',
                background: customDomainAllowed ? '#DC2626' : '#059669',
                color: '#FFFFFF',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: customDomainSaving ? 'wait' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {customDomainSaving
                ? 'Saving...'
                : (customDomainAllowed ? 'Disable Custom Domain' : 'Enable Custom Domain')}
            </button>
          </div>

          {/* Custom Plan Price & Per-Business Feature Overrides */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            padding: '14px 16px',
            border: '1px solid var(--sa-border)',
            boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', color: 'var(--sa-text-main)', display: 'block' }}>
                  🎛️ Custom Plan Price & Feature Overrides
                </strong>
                <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)' }}>
                  Only for this business. Plan change (upgrade/downgrade) automatically resets custom deal.
                </span>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  disabled={customDealSaving}
                  onClick={() => { setFeatureOverridesDraft({}); setCustomPriceDraft(''); }}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    color: '#475569',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: customDealSaving ? 'wait' : 'pointer'
                  }}
                >
                  Reset All
                </button>
                <button
                  type="button"
                  disabled={customDealSaving}
                  onClick={async () => {
                    if (!tenant?.id) return;
                    const trimmedCp = String(customPriceDraft ?? '').trim();
                    const parsedCp = trimmedCp === '' ? null : Number(trimmedCp);
                    if (parsedCp !== null && (!Number.isFinite(parsedCp) || parsedCp < 1 || parsedCp > 1000000)) {
                      alert('Please enter a valid custom monthly price between ₹1 and ₹10,00,000 (or leave blank for plan default).');
                      return;
                    }
                    customDealMutationSeqRef.current += 1;
                    setCustomDealSaving(true);
                    try {
                      const authToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token') || safeStorageGet('saas_super_token', null, 'session') || safeStorageGet('touchqr_superadmin_token', null, 'session');
                      const payload = {
                        feature_overrides: Object.keys(featureOverridesDraft).length > 0 ? featureOverridesDraft : null,
                        custom_plan_price: parsedCp
                      };
                      const res = await fetch(`/api/superadmin/restaurants/${tenant.id}`, {
                        method: 'PUT',
                        headers: {
                          'Content-Type': 'application/json',
                          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
                        },
                        body: JSON.stringify(payload)
                      });
                      const out = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(out.error || 'Failed to save custom deal');
                      setT360Data(prev => prev ? {
                        ...prev,
                        tenant: prev.tenant ? {
                          ...prev.tenant,
                          feature_overrides: { ...featureOverridesDraft },
                          custom_plan_price: parsedCp
                        } : prev.tenant
                      } : prev);
                      if (typeof onCustomDealUpdated === 'function') {
                        onCustomDealUpdated(tenant.id, {
                          feature_overrides: { ...featureOverridesDraft },
                          custom_plan_price: parsedCp
                        });
                      }
                      alert('Custom plan price & feature overrides saved successfully!');
                    } catch (err) {
                      alert(err?.message || 'Failed to save custom deal');
                    } finally {
                      setCustomDealSaving(false);
                    }
                  }}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#059669',
                    color: '#FFFFFF',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    cursor: customDealSaving ? 'wait' : 'pointer'
                  }}
                >
                  {customDealSaving ? 'Saving...' : 'Save Custom Deal'}
                </button>
              </div>
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              background: '#F8FAFC',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              marginBottom: '12px'
            }}>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                Custom Monthly Price (₹)
              </label>
              <input
                type="number"
                min="1"
                max="1000000"
                step="1"
                value={customPriceDraft}
                onChange={(e) => setCustomPriceDraft(e.target.value)}
                placeholder="Blank = Plan default"
                style={{
                  width: '160px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: '#0F172A'
                }}
              />
              {Number(customPriceDraft) > 0 && (
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#059669' }}>
                  Yearly (10×): ₹{(Number(customPriceDraft) * 10).toLocaleString('en-IN')}/yr
                </span>
              )}
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              gap: '8px'
            }}>
              {CUSTOM_OVERRIDE_FEATURES.map((feat) => {
                const currentVal = Object.prototype.hasOwnProperty.call(featureOverridesDraft, feat.key)
                  ? (featureOverridesDraft[feat.key] ? 'on' : 'off')
                  : 'default';
                const setMode = (mode) => {
                  setFeatureOverridesDraft(prev => {
                    const next = { ...prev };
                    if (mode === 'default') delete next[feat.key];
                    else next[feat.key] = (mode === 'on');
                    return next;
                  });
                };
                return (
                  <div
                    key={feat.key}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: currentVal === 'on' ? '1px solid #6EE7B7' : currentVal === 'off' ? '1px solid #FCA5A5' : '1px solid #E2E8F0',
                      background: currentVal === 'on' ? '#ECFDF5' : currentVal === 'off' ? '#FEF2F2' : '#FFFFFF'
                    }}
                  >
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#1E293B' }}>{feat.label}</span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      {['default', 'on', 'off'].map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMode(m)}
                          style={{
                            flex: 1,
                            padding: '4px 6px',
                            borderRadius: '6px',
                            border: 'none',
                            cursor: 'pointer',
                            fontSize: '0.66rem',
                            fontWeight: 800,
                            background: currentVal === m
                              ? (m === 'on' ? '#059669' : m === 'off' ? '#DC2626' : '#334155')
                              : '#E2E8F0',
                            color: currentVal === m ? '#FFFFFF' : '#475569'
                          }}
                        >
                          {m === 'default' ? 'Default' : m === 'on' ? 'Force ON' : 'Force OFF'}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {tenant.address && (
            <div style={{ fontSize: '0.84rem', background: 'var(--sa-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)' }}>
              <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 800, display: 'block', marginBottom: '2px' }}>PHYSICAL STORE ADDRESS</span>
              <span style={{ color: 'var(--sa-text-main)', display: 'flex', alignItems: 'flex-start', gap: '6px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                <MapPin size={14} color="#EF4444" style={{ flexShrink: 0, marginTop: '2px' }} /> <span>{tenant.address}</span>
              </span>
            </div>
          )}

          {/* Real Support Tickets Summary */}
          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MessageSquare size={13} color="var(--sa-primary)" style={{ flexShrink: 0 }} />
                <span>Support Inquiries ({support.total_tickets ?? 0} total · {support.active_tickets ?? support.open_tickets ?? 0} active)</span>
              </span>
            </div>

            {Array.isArray(support.recent_tickets) && support.recent_tickets.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {support.recent_tickets.map(t => (
                  <div
                    key={t.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: '#F6F7F8',
                      border: '1px solid #E6E8EB',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                      fontSize: '0.76rem'
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                      <div style={{ fontWeight: 800, color: '#0F172A', wordBreak: 'break-word' }}>
                        #{t.ticket_ref} · {t.subject}
                      </div>
                      <span style={{ fontSize: '0.66rem', color: '#64748B' }}>
                        Category: {t.category || 'general'} · {formatSafeDate(t.created_at, '')}
                      </span>
                    </div>
                    <span style={{
                      fontSize: '0.64rem',
                      fontWeight: 900,
                      padding: '2px 6px',
                      borderRadius: '6px',
                      flexShrink: 0,
                      background: t.status === 'resolved' ? '#EAF4EE' : (t.status === 'closed' ? '#F1F5F9' : '#FEF3C7'),
                      color: t.status === 'resolved' ? '#059669' : (t.status === 'closed' ? '#64748B' : '#D97706')
                    }}>
                      {(t.status || 'OPEN').toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', color: '#64748B', background: '#F6F7F8', padding: '10px 12px', borderRadius: '10px' }}>
                {support.notes || 'No active support tickets reported for this restaurant.'}
              </div>
            )}
          </div>

          {/* Quick Admin Actions Row */}
          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '10px' }}>
              ⚡ Quick Administrative Shortcuts
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '10px' }}>
              <button
                type="button"
                onClick={() => onImpersonate(tenant.id, tenant.name)}
                className="sa-btn sa-btn-accent"
                style={{ padding: '10px 14px', fontSize: '0.80rem', fontWeight: 800 }}
              >
                <Crown size={14} /> 1-Click Login (Owner)
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit({
                    ...resto,
                    ...tenant,
                    owner_username: tenant.owner_username || owner.username || resto.owner_username || '',
                    owner_email: tenant.owner_email !== undefined ? tenant.owner_email : (owner.owner_email || resto.owner_email || '')
                  });
                }}
                className="sa-btn sa-btn-secondary"
                style={{ padding: '10px 14px', fontSize: '0.80rem', fontWeight: 800 }}
              >
                <Edit3 size={14} /> Edit Business Info
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. TAB: SUBSCRIPTION */}
      {/* ========================================================================= */}
      {activeTab === 'subscription' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '0.85rem' }}>
          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0', borderBottom: '1px solid var(--sa-border)' }}>
              <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>Current SaaS Plan:</span>
              <div style={{ textAlign: 'right' }}>
                <strong style={{ color: isVipAuthoritative ? '#7E22CE' : 'var(--sa-primary)', fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: '4px', justifyContent: 'flex-end' }}>
                  {planInfo.primaryLabel}
                  {isVipAuthoritative && <span style={{ color: '#a855f7', fontSize: '0.8rem', fontWeight: 900 }}>★ VIP</span>}
                </strong>
                {isVipAuthoritative && tenant.plan_tier && tenant.plan_tier.toLowerCase() !== 'enterprise' && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', display: 'block' }}>
                    Base Tier: {tenant.plan_tier.toUpperCase()}
                  </span>
                )}
              </div>
            </div>

            {(() => {
              const isSubOneTime = String(sub.mandate_status || tenant.mandate_status || '').toLowerCase() === 'one_time';
              const isSubYearly = String(sub.billing_cycle || '').toLowerCase() === 'yearly';
              const hasExplicitCustomPrice = Number(tenant.custom_plan_price) > 0;
              const displayBasePrice = hasExplicitCustomPrice ? Number(tenant.custom_plan_price) : Number(sub.plan_price || 0);
              const displayCyclePrice = isSubYearly
                ? (hasExplicitCustomPrice ? displayBasePrice * 10 : (Number(sub.amount) > 0 ? Number(sub.amount) : displayBasePrice * 10))
                : displayBasePrice;
              return (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0', borderBottom: '1px solid var(--sa-border)' }}>
                    <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>{isSubYearly ? 'Billing Fee (Yearly):' : 'Monthly Recurring Fee:'}</span>
                    <strong style={{ fontSize: '0.94rem' }}>
                      {(isVipAuthoritative || isLifetime || displayBasePrice === 0)
                        ? '₹0 / Complimentary'
                        : isSubYearly
                          ? `₹${displayCyclePrice.toLocaleString('en-IN')} / year${isSubOneTime ? ' (One-Time)' : ''}`
                          : `₹${displayBasePrice.toLocaleString('en-IN')} / month${isSubOneTime ? ' (One-Time)' : ''}`}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0', borderBottom: '1px solid var(--sa-border)' }}>
                    <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>Subscription Type:</span>
                    <strong style={{ color: sub.is_complimentary ? '#7E22CE' : (isSubYearly ? '#1D4ED8' : 'var(--sa-text-main)') }}>
                      {sub.is_complimentary ? '🎁 Complimentary VIP' : isSubYearly ? '📅 Yearly (One-Time Paid)' : sub.subscription_type || 'PAID SAAS'}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0', borderBottom: '1px solid var(--sa-border)' }}>
                    <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>Auto-Debit Mandate:</span>
                    <strong style={{ color: isVipAuthoritative ? 'var(--sa-text-muted)' : (isSubOneTime ? '#047857' : (sub.auto_renew ? '#15803D' : '#DC2626')), textAlign: 'right' }}>
                      {isVipAuthoritative
                        ? (sub.has_underlying_paid_subscription && sub.underlying_subscription_status === 'active'
                          ? `OFF (Underlying Paid: ${sub.underlying_auto_renew ? 'Active' : 'Disabled'})`
                          : '❌ OFF (Not Applicable for VIP)')
                        : isSubOneTime
                          ? '💳 One-Time Paid (No Auto-Debit)'
                          : (sub.auto_renew ? '✅ Active (Auto-Renew Enabled)' : '❌ Inactive (Auto-Renew Disabled)')}
                    </strong>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0', borderBottom: '1px solid var(--sa-border)' }}>
                    <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>Trial Validity:</span>
                    <span style={{ fontWeight: 800 }}>
                      {sub.trial_start && sub.trial_end
                        ? `${formatSafeDate(sub.trial_start)} → ${formatSafeDate(sub.trial_end)}`
                        : (isSubYearly && isSubOneTime ? 'No Trial (Direct Yearly Paid)' : `Standard ${defaultTrialDays} Days Free Trial`)}
                    </span>
                  </div>
                </>
              );
            })()}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px 10px', padding: '10px 0' }}>
              <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>Access Expiry Date:</span>
              <strong style={{ color: '#2563EB', fontSize: '0.94rem' }}>
                {isLifetime ? '♾️ Lifetime VIP Access' : formatSafeDate(sub.access_until, 'Active')}
              </strong>
            </div>
          </div>

          {sub.has_underlying_paid_subscription && sub.underlying_subscription_status === 'active' && (
            <div style={{ background: '#F0FDF4', border: '1px solid #86EFAC', color: '#166534', padding: '12px 14px', borderRadius: '12px', fontSize: '0.82rem' }}>
              <strong>💳 Preserved Underlying Paid Subscription:</strong> An underlying paid subscription remains preserved (Status: {sub.underlying_subscription_status || 'active'}, Auto-Renew: {sub.underlying_auto_renew ? 'ON' : 'OFF'}). It will resume if complimentary VIP access is revoked.
            </div>
          )}

          {sub.cancel_requested_at && (
            <div style={{ background: '#FEF3C7', border: '1px solid #FCD34D', color: '#92400E', padding: '12px 14px', borderRadius: '12px', fontSize: '0.82rem' }}>
              <strong>⚠️ Auto-Renew Turned Off:</strong> Cancellation requested on {formatSafeDate(sub.cancel_requested_at)}. Full access continues until {formatSafeDate(sub.access_until, 'period end')}.
            </div>
          )}

          {sub.scheduled_plan_key && (
            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E40AF', padding: '12px 14px', borderRadius: '12px', fontSize: '0.82rem' }}>
              <strong>📋 Scheduled Plan Switch:</strong> Changing to {sub.scheduled_plan_key.toUpperCase()} at next billing boundary.
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. TAB: PAYMENTS */}
      {/* ========================================================================= */}
      {activeTab === 'payments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

          {/* Summary Metric Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
            <div style={{ background: '#EAF4EE', border: '1px solid #A7F3D0', padding: '12px', borderRadius: '14px' }}>
              <span style={{ fontSize: '0.68rem', color: '#065F46', fontWeight: 800, textTransform: 'uppercase' }}>SUCCESSFUL REVENUE</span>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#047857', marginTop: '2px' }}>
                ₹{billing.total_successful_amount} ({billing.total_successful_payments} tx)
              </div>
            </div>

            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', padding: '12px', borderRadius: '14px' }}>
              <span style={{ fontSize: '0.68rem', color: '#991B1B', fontWeight: 800, textTransform: 'uppercase' }}>FAILED ATTEMPTS</span>
              <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#B91C1C', marginTop: '2px' }}>
                {billing.total_failed_payments} transactions
              </div>
            </div>

            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', padding: '12px', borderRadius: '14px' }}>
              <span style={{ fontSize: '0.68rem', color: '#1E40AF', fontWeight: 800, textTransform: 'uppercase' }}>LATEST CHARGE</span>
              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#1D4ED8', marginTop: '2px' }}>
                {billing.latest_payment ? `₹${billing.latest_payment.amount}` : 'None Recorded'}
              </div>
            </div>
          </div>

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {['all', 'success', 'failed', 'recurring'].map(f => (
              <button
                key={f}
                type="button"
                aria-pressed={paymentFilter === f}
                onClick={() => setPaymentFilter(f)}
                style={{
                  padding: '5px 12px', borderRadius: '20px', fontSize: '0.74rem', fontWeight: 800,
                  border: paymentFilter === f ? '1px solid var(--sa-primary)' : '1px solid var(--sa-border)',
                  background: paymentFilter === f ? 'var(--sa-primary)' : '#FFFFFF',
                  color: paymentFilter === f ? '#FFFFFF' : 'var(--sa-text-muted)',
                  cursor: 'pointer', textTransform: 'capitalize'
                }}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Transaction Table */}
          {filteredTransactions.length === 0 ? (
            <div style={{ padding: '28px', textAlign: 'center', color: 'var(--sa-text-muted)', fontSize: '0.84rem', background: '#F8FAFC', borderRadius: '14px', border: '1px dashed #CBD5E1' }}>
              No payment transactions matching filter criteria.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', border: '1px solid var(--sa-border)', borderRadius: '14px', background: '#FFFFFF' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.80rem', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--sa-border)' }}>
                    <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--sa-text-muted)' }}>DATE</th>
                    <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--sa-text-muted)' }}>AMOUNT</th>
                    <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--sa-text-muted)' }}>TYPE</th>
                    <th style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--sa-text-muted)' }}>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map(tx => (
                    <tr key={tx.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '10px 14px', color: 'var(--sa-text-muted)', whiteSpace: 'nowrap' }}>
                        {formatSafeDate(tx.paid_at)}
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 900, color: 'var(--sa-text-main)' }}>
                        ₹{tx.amount} {tx.currency || 'INR'}
                      </td>
                      <td style={{ padding: '10px 14px', textTransform: 'capitalize', color: '#475569' }}>
                        {tx.payment_type || 'Subscription'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {(() => {
                          const isPaidTx = ['SUCCESS', 'PAID', 'COMPLETED'].includes(String(tx.status || '').toUpperCase());
                          return (
                            <span style={{
                              padding: '3px 8px', borderRadius: '6px', fontSize: '0.70rem', fontWeight: 900,
                              background: isPaidTx ? '#DCFCE7' : '#FEE2E2',
                              color: isPaidTx ? '#15803D' : '#DC2626'
                            }}>
                              {tx.status || 'UNKNOWN'}
                            </span>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. TAB: USAGE & LIMITS */}
      {/* ========================================================================= */}
      {activeTab === 'usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

          {/* Numeric Usage vs SaaS Plan Limits */}
          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '14px' }}>
              📊 Resource Consumption vs Plan Quotas
            </span>

            {/* Dishes Bar */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.82rem', fontWeight: 800, marginBottom: '6px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Utensils size={14} color="#059669" /> Menu Dishes Hosted
                </span>
                <span style={{ color: 'var(--sa-primary)' }}>
                  {usage.dishes.current} / {usage.dishes.limit >= 9999 ? 'Unlimited' : `${usage.dishes.limit} items`} {usage.dishes.limit >= 9999 ? '(VIP)' : `(${usage.dishes.percentage}%)`}
                </span>
              </div>
              <div style={{ width: '100%', height: '8px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${usage.dishes.limit >= 9999 ? 100 : usage.dishes.percentage}%`, height: '100%', background: 'linear-gradient(90deg, #10B981, #059669)', borderRadius: '4px' }} />
              </div>
            </div>

            {/* Categories Bar */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.82rem', fontWeight: 800, marginBottom: '6px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Layers size={14} color="#2563EB" /> Menu Categories
                </span>
                <span style={{ color: '#2563EB' }}>
                  {usage.categories.current} / {usage.categories.limit >= 9999 ? 'Unlimited' : usage.categories.limit} {usage.categories.limit >= 9999 ? '(VIP)' : `(${usage.categories.percentage}%)`}
                </span>
              </div>
              <div style={{ width: '100%', height: '8px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${usage.categories.limit >= 9999 ? 100 : usage.categories.percentage}%`, height: '100%', background: 'linear-gradient(90deg, #3B82F6, #2563EB)', borderRadius: '4px' }} />
              </div>
            </div>

            {/* Space Quota Bar (Hotel Rooms / Cinema Screens & Seats / Dining Tables) */}
            {(() => {
              const quotaProfile = resolveBusinessProfile({ business_type: tenant.business_type, service_model: tenant.service_model });
              const isHotel = quotaProfile.service_model === 'hotel' || usage.primarySpace === 'rooms';
              const isCinema = quotaProfile.service_model === 'cinema' || usage.primarySpace === 'seats';
              const spaceObj = isHotel ? (usage.rooms || usage.tables) : isCinema ? (usage.seats || usage.tables) : usage.tables;
              const spaceLabel = isHotel ? 'Hotel Rooms' : isCinema ? 'Auditorium Seats' : 'Dine-In Tables';
              const spaceColor = isHotel ? '#0284C7' : isCinema ? '#7C3AED' : '#D97706';
              const currentCount = spaceObj?.current ?? (isHotel ? Number(tenant.total_rooms || 0) : isCinema ? Number(tenant.total_seats || 0) : Number(tenant.total_tables || 0));
              const limitVal = spaceObj?.limit ?? 9999;
              const percentage = limitVal >= 9999 ? 100 : (spaceObj?.percentage ?? (limitVal > 0 ? Math.min(100, Math.round((currentCount / limitVal) * 100)) : 0));

              const screensObj = usage.screens || { current: Number(tenant.total_screens || 0), limit: Number(planFallback.max_screens ?? 9999) };
              const screensCurrent = screensObj.current ?? Number(tenant.total_screens || 0);
              const screensLimit = screensObj.limit ?? 9999;
              const screensPct = screensLimit >= 9999 ? 100 : (screensObj.percentage ?? (screensLimit > 0 ? Math.min(100, Math.round((screensCurrent / screensLimit) * 100)) : 0));

              return (
                <>
                  {isCinema && (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.82rem', fontWeight: 800, marginBottom: '6px' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Store size={14} color="#6366F1" /> Auditorium Screens
                        </span>
                        <span style={{ color: '#6366F1' }}>
                          {screensCurrent} / {screensLimit >= 9999 ? 'Unlimited' : screensLimit} {screensLimit >= 9999 ? '(VIP)' : `(${screensPct}%)`}
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '8px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ width: `${screensPct}%`, height: '100%', background: 'linear-gradient(90deg, #6366F1, #4F46E5)', borderRadius: '4px' }} />
                      </div>
                    </div>
                  )}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.82rem', fontWeight: 800, marginBottom: '6px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Store size={14} color={spaceColor} /> {spaceLabel}
                      </span>
                      <span style={{ color: spaceColor }}>
                        {currentCount} / {limitVal >= 9999 ? 'Unlimited' : limitVal} {limitVal >= 9999 ? '(VIP)' : `(${percentage}%)`}
                      </span>
                    </div>
                    <div style={{ width: '100%', height: '8px', background: '#F1F5F9', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ width: `${percentage}%`, height: '100%', background: `linear-gradient(90deg, ${spaceColor}, ${spaceColor})`, borderRadius: '4px' }} />
                    </div>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Feature Entitlements Matrix */}
          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px 10px', marginBottom: '12px' }}>
              <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                👑 Authoritative Plan Feature Matrix
              </span>
              <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>
                {bizMeta.label.replace(/\s*\(.*\)/, '')} Profile
              </span>
            </div>

            {usage.feature_matrix ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '10px', fontSize: '0.80rem' }}>
                {Object.entries(usage.feature_matrix).map(([key, item]) => {
                  const isAvailable = item.status === 'AVAILABLE';
                  const isUnsupported = item.status === 'UNSUPPORTED';
                  return (
                    <div key={key} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      gap: '8px', background: isUnsupported ? '#F8FAFC' : (isAvailable ? '#F0FDF4' : '#FEF2F2'),
                      padding: '8px 12px', borderRadius: '10px',
                      border: isUnsupported ? '1px dashed #CBD5E1' : (isAvailable ? '1px solid #BBF7D0' : '1px solid #FECACA'),
                      opacity: isUnsupported ? 0.75 : 1
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        {isAvailable ? (
                          <CheckCircle size={15} color="#16A34A" />
                        ) : isUnsupported ? (
                          <span style={{ fontSize: '0.75rem', color: '#94A3B8' }}>⚪</span>
                        ) : (
                          <XCircle size={15} color="#DC2626" />
                        )}
                        <span style={{
                          textTransform: 'none',
                          color: isAvailable ? '#15803D' : (isUnsupported ? '#64748B' : '#991B1B'),
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}>
                          {item.label || key.replace(/_enabled/g, '').replace(/_/g, ' ')}
                        </span>
                      </div>
                      {isUnsupported && (
                        <span style={{
                          fontSize: '0.60rem', fontWeight: 800, padding: '2px 5px',
                          borderRadius: '4px', background: '#E2E8F0', color: '#475569',
                          whiteSpace: 'nowrap'
                        }} title={item.inapplicable_reason}>
                          N/A
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '10px', fontSize: '0.80rem' }}>
                {Object.entries(usage.entitlements || {}).map(([key, enabled]) => (
                  <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#F8FAFC', padding: '8px 12px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    {enabled ? <CheckCircle size={15} color="#16A34A" /> : <XCircle size={15} color="#DC2626" />}
                    <span style={{ textTransform: 'capitalize', color: enabled ? 'var(--sa-text-main)' : 'var(--sa-text-muted)', fontWeight: 700 }}>
                      {key.replace(/_enabled/g, '').replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. TAB: AUDIT TRAIL */}
      {/* ========================================================================= */}
      {activeTab === 'activity' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

          {/* Filters */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {['all', 'billing', 'security', 'vip', 'tenant'].map(f => (
              <button
                key={f}
                type="button"
                aria-pressed={activityFilter === f}
                onClick={() => setActivityFilter(f)}
                style={{
                  padding: '4px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 800,
                  border: activityFilter === f ? '1px solid var(--sa-primary)' : '1px solid var(--sa-border)',
                  background: activityFilter === f ? 'var(--sa-primary)' : '#FFFFFF',
                  color: activityFilter === f ? '#FFFFFF' : 'var(--sa-text-muted)',
                  cursor: 'pointer', textTransform: 'capitalize'
                }}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Timeline List */}
          {filteredActivity.length === 0 ? (
            <div style={{ padding: '28px', textAlign: 'center', color: 'var(--sa-text-muted)', fontSize: '0.84rem', background: '#F8FAFC', borderRadius: '14px', border: '1px dashed #CBD5E1' }}>
              No audit logs recorded matching this filter.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredActivity.map(act => (
                <div key={act.id} style={{
                  background: '#FFFFFF', padding: '12px 14px',
                  borderRadius: '12px', border: '1px solid var(--sa-border)', fontSize: '0.82rem',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '6px' }}>
                    <strong style={{ color: 'var(--sa-text-main)', fontSize: '0.84rem' }}>
                      {act.action}
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', fontWeight: 600 }}>
                      {parseSaDateSafe(act.timestamp)?.toLocaleString('en-IN') || 'N/A'}
                    </span>
                  </div>
                  <div style={{ color: '#475569', fontSize: '0.78rem', lineHeight: 1.35, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {act.details}
                  </div>
                  <div style={{ marginTop: '6px', fontSize: '0.68rem', color: 'var(--sa-text-muted)', textTransform: 'uppercase', fontWeight: 800 }}>
                    Actor: <span style={{ color: '#2563EB' }}>{act.actor || 'System'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. TAB: SECURITY & CONTROLS */}
      {/* ========================================================================= */}
      {activeTab === 'security' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

          <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '16px', border: '1px solid var(--sa-border)', fontSize: '0.84rem', boxShadow: '0 2px 8px rgba(0,0,0,0.03)' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', marginBottom: '10px' }}>
              🛡️ Account Security & Health
            </span>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', padding: '8px 0', borderBottom: '1px solid var(--sa-border)' }}>
              <span>Account Status:</span>
              <strong style={{ color: security.account_status === 'ACTIVE' ? '#15803D' : '#DC2626' }}>
                {security.account_status}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', padding: '8px 0', borderBottom: '1px solid var(--sa-border)' }}>
              <span>Impersonation Support:</span>
              <strong style={{ color: '#15803D' }}>Granted (Master Super Admin)</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', padding: '8px 0' }}>
              <span>Auto-Renew Mandate:</span>
              <strong>{security.auto_renew_enabled ? 'Active Mandate' : 'Turned Off'}</strong>
            </div>
          </div>

          {/* Master Actions Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={() => onImpersonate(tenant.id, tenant.name)}
              className="sa-btn sa-btn-accent"
              style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px' }}
            >
              <Crown size={18} /> 1-Click Log In as Business Owner (Manage Menu)
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit({
                  ...resto,
                  ...tenant,
                  owner_username: tenant.owner_username || owner.username || resto.owner_username || '',
                  owner_email: tenant.owner_email !== undefined ? tenant.owner_email : (owner.owner_email || resto.owner_email || '')
                });
              }}
              className="sa-btn sa-btn-secondary"
              style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px' }}
            >
              <Edit3 size={18} /> Edit Business Details, Owner Email & Credentials
            </button>

            {sub.is_complimentary ? (
              <>
                <button
                  type="button"
                  onClick={() => { onClose(); onGrantFree({ ...tenant, ...sub, subscription: sub }); }}
                  className="sa-btn sa-btn-accent"
                  style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px', background: '#F3E8FF', border: '1px solid #E9D5FF', color: '#6B21A8' }}
                >
                  <Sparkles size={18} /> 👑 Extend or Update VIP Access Duration / Plan
                </button>
                <button
                  type="button"
                  onClick={() => { onClose(); onRevokeFree({ ...tenant, ...sub, subscription: sub }); }}
                  className="sa-btn sa-btn-danger"
                  style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px' }}
                >
                  <ShieldAlert size={18} /> Revoke Complimentary Free Access (Revert to Paid)
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => { onClose(); onGrantFree({ ...tenant, ...sub, subscription: sub }); }}
                className="sa-btn sa-btn-primary"
                style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px' }}
              >
                <Sparkles size={18} /> Grant Complimentary VIP Free Access (₹0)
              </button>
            )}

            <button
              type="button"
              onClick={() => { onClose(); onToggleActive(tenant.id, tenant.active); }}
              className={`sa-btn ${!isTenantActiveValue(tenant.active) ? 'sa-btn-primary' : 'sa-btn-danger'}`}
              style={{ width: '100%', justifyContent: 'flex-start', padding: '12px 16px', borderRadius: '12px' }}
            >
              {!isTenantActiveValue(tenant.active) ? (
                <><CheckCircle size={18} /> 🟢 Unsuspend & Activate Business</>
              ) : (
                <><XCircle size={18} /> 🔴 Suspend Business Access</>
              )}
            </button>

            {/* Permanent Delete Guard */}
            {!deleteConfirm ? (
              <button
                type="button"
                onClick={() => setDeleteConfirm(true)}
                style={{
                  background: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626',
                  padding: '12px 16px', borderRadius: '12px', fontWeight: 800,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  marginTop: '10px'
                }}
              >
                <Trash2 size={16} /> Delete Business Account
              </button>
            ) : (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', padding: '14px', borderRadius: '14px', marginTop: '10px' }}>
                <span style={{ fontSize: '0.82rem', color: '#991B1B', fontWeight: 900, display: 'block', marginBottom: '10px' }}>
                  ⚠️ DANGER: This permanently deletes all items, categories, orders & tenant data!
                </span>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(false)}
                    style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => { onClose(); onDelete(tenant.id, tenant.name); }}
                    style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: '#DC2626', color: '#FFFFFF', fontWeight: 900, cursor: 'pointer' }}
                  >
                    Confirm Permanent Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
