import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { ChevronRight, Crown, Plus, LogOut, ExternalLink, Trash2, CheckCircle, Store, Utensils, DollarSign, Phone, MapPin, Copy, Check, Search, Edit3, Shield, ShieldCheck, RefreshCw, QrCode, Megaphone, FileText, Calendar, Palette, MessageSquare, Upload, X, XCircle, CreditCard, Lock, Sparkles, Eye, EyeOff, Key, Database, Sliders, Image, LayoutGrid, List, MoreHorizontal, ArrowUpDown, Clock, Radio, HardDrive, Settings, Users, UserCheck, Activity, Download, Tag } from 'lucide-react';
import { fetchSuperAdminRestaurants, createTenantRestaurant, toggleTenantRestaurantActive, deleteTenantRestaurant, impersonateTenantRestaurant, updateTenantRestaurant, createAnnouncement, fetchSuperAnnouncements, deleteAnnouncement, clearAllAnnouncements, fetchAuditLogs, uploadImage, fetchSaaSPlans, createSaaSPlan, updateSaaSPlan, deleteSaaSPlan, superAdminOptimizeDatabase, updateSuperAdminCredentials, grantFreeAccess, revokeFreeAccess } from '../../api/client';
import { SAAS_PLANS, getPlanDetails } from '../../config/plans';
import { resolveImageUrl, getRestaurantLogoUrl } from '../../utils/imageHelper';
import { BUSINESS_TYPES, BUSINESS_TYPE_METADATA, BUSINESS_TYPE_ALIASES, resolveBusinessProfile, resolveServiceModelForBusinessType } from '../../utils/businessTaxonomy';
import { calculateTenantMrr, formatTenantPlanDisplay, isLifetimeVipTenant, isVipTenant } from '../../utils/subscriptionState';
import { formatAuditErrorMessage, computeAuditStats } from '../../utils/auditLogHelpers';
import { safeStorageGet, safeStorageSet, safeStorageRemove } from '../../utils/chunkRecovery';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';
import SectionSkeleton from '../Common/SectionSkeleton';
import ErrorBoundary from '../ErrorBoundary';
import GrantFreeAccessModal from './modals/GrantFreeAccessModal';
import RevokeFreeAccessModal from './modals/RevokeFreeAccessModal';
const AddBusinessModal = lazy(() => import('./modals/AddBusinessModal'));
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import BottomNavigation from './components/BottomNavigation';
import Drawer from './components/Drawer';
const SaaSPlansView = lazy(() => import('./views/SaaSPlansView'));
const CouponsView = lazy(() => import('./views/CouponsView'));
const TenantDetailsView = lazy(() => import('./views/TenantDetailsView'));
const CommunicationView = lazy(() => import('./views/CommunicationView'));
const OperationsView = lazy(() => import('./views/OperationsView'));
const AuditLogsView = lazy(() => import('./views/AuditLogsView'));
const SupportTicketsView = lazy(() => import('./views/SupportTicketsView'));
import { KpiCard, SectionHeader, StatusBadge, EmptyState, DataTable, FilterPills, SearchBar, TenantCard } from './components';
import './styles/SuperAdmin.css';

const getEventTaxonomy = (action = '') => {
  const act = String(action).toUpperCase();
  if (act.includes('LOGIN') || act.includes('IMPERSONAT') || act.includes('SECURITY') || act.includes('PASSWORD') || act.includes('AUTH') || act.includes('ACCESS')) {
    return { label: 'SECURITY', bg: '#EFF6FF', color: '#1D4ED8' };
  }
  if (act.includes('PAYMENT') || act.includes('CASHFREE') || act.includes('SUB_') || act.includes('SUBSCRIPTION') || act.includes('PLAN') || act.includes('BILLING') || act.includes('MANDATE') || act.includes('CANCEL') || act.includes('RENEW')) {
    return { label: 'BILLING', bg: '#ECFEFF', color: '#0E7490' };
  }
  if (act.includes('TENANT') || act.includes('RESTAURANT') || act.includes('ACTIVAT') || act.includes('SUSPEND') || act.includes('DELETE') || act.includes('REGISTER') || act.includes('SHOP')) {
    return { label: 'TENANT', bg: '#DCFCE7', color: '#15803D' };
  }
  return { label: 'SYSTEM', bg: '#F3E8FF', color: '#7E22CE' };
};

const isTenantActiveFlag = (val) => !(val === false || val === 0 || val === '0' || val === 'false');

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

const copyTextSafe = async (text) => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    }
  } catch {}
};

export default function SuperAdminDashboard({ token, username, onLogout, onReturnToMenu, onImpersonate, onCredentialsUpdated }) {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editModalData, setEditModalData] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [tenant360RefreshTick, setTenant360RefreshTick] = useState(0);
  const [copiedId, setCopiedId] = useState(null);
  const [grantModalResto, setGrantModalResto] = useState(null);
  const [revokeModalResto, setRevokeModalResto] = useState(null);
  const VALID_SUPER_VIEWS = ['overview', 'tenants', 'billing', 'plans', 'coupons', 'operations', 'activity', 'settings', 'communication', 'tickets'];
  const getSuperViewFromUrl = () => {
    if (typeof window === 'undefined') return 'overview';
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'shops' || tabParam === 'tenants') return 'tenants';
      if (tabParam && VALID_SUPER_VIEWS.includes(tabParam)) return tabParam;
    } catch {}
    return 'overview';
  };
  const [selectedTenant360, setSelectedTenant360] = useState(null);
  const [openMoreId, setOpenMoreId] = useState(null);
  const [selectedMoreResto, setSelectedMoreResto] = useState(null);
  const [activeView, setActiveView] = useState(getSuperViewFromUrl); // 'overview', 'tenants', 'billing', 'plans', 'operations', 'activity', 'settings', 'communication'
  const latestSuperViewRef = useRef(activeView);
  latestSuperViewRef.current = activeView;
  const pendingSuperHistorySyncRef = useRef(false);
  const togglingTenantIdsRef = useRef(new Set());

  useEffect(() => {
    if (pendingSuperHistorySyncRef.current) {
      pendingSuperHistorySyncRef.current = false;
      return;
    }
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (activeView === 'overview') {
        if (url.searchParams.has('tab')) {
          url.searchParams.delete('tab');
          window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        }
      } else if (url.searchParams.get('tab') !== activeView) {
        url.searchParams.set('tab', activeView);
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
  }, [activeView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncSuperViewFromHistory = () => {
      const nextView = getSuperViewFromUrl();
      if (latestSuperViewRef.current === nextView) return;
      pendingSuperHistorySyncRef.current = true;
      setActiveView(nextView);
    };
    window.addEventListener('popstate', syncSuperViewFromHistory);
    return () => window.removeEventListener('popstate', syncSuperViewFromHistory);
  }, []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showMobileMoreDrawer, setShowMobileMoreDrawer] = useState(false);
  const [billingFilter, setBillingFilter] = useState('all');

  // Security & Portal Tab State & Eye Toggles
  const [secTab, setSecTab] = useState('security'); // 'security', 'gateway', 'branding', 'health'
  const [showCurPass, setShowCurPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfPass, setShowConfPass] = useState(false);
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testEmailSending, setTestEmailSending] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState(null);

  // Security Credentials Modal State
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showWhatsappModal, setShowWhatsappModal] = useState(false);
  const [masterWhatsapp, setMasterWhatsapp] = useState('919876543210');
  const [whatsappSaving, setWhatsappSaving] = useState(false);
  const [whatsappError, setWhatsappError] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(''), 3500);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) setMasterWhatsapp(data.support_whatsapp);
      })
      .catch(console.error);
  }, []);
  const [securityForm, setSecurityForm] = useState({
    currentPassword: '',
    newUsername: username || '',
    newPassword: '',
    confirmPassword: ''
  });
  const [securitySubmitting, setSecuritySubmitting] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [securitySuccess, setSecuritySuccess] = useState('');

  // SaaS Plans Manager State
  const [showPlansModal, setShowPlansModal] = useState(false);
  const [plansList, setPlansList] = useState([]);
  const [editingPlan, setEditingPlan] = useState(null);
  const [showCreatePlanForm, setShowCreatePlanForm] = useState(false);
  const [newPlanForm, setNewPlanForm] = useState({
    key: '',
    name: '',
    price: 999,
    badge: '👑 CUSTOM',
    description: '',
    whatsapp_enabled: true,
    direct_ordering_enabled: false,
    google_reviews_enabled: true
  });

  // Payment Gateway API Keys & System Settings State
  const [paymentKeys, setPaymentKeys] = useState(() => {
    const cachedLogo = safeStorageGet('touchqr_platform_logo_url') || '';
    return {
      cashfree_app_id: '',
      cashfree_secret_key: '',
      support_whatsapp: '919876543210',
      default_trial_days: '16',
      platform_logo_url: cachedLogo
    };
  });
  const [keysSaving, setKeysSaving] = useState(false);
  const [keysMsg, setKeysMsg] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoErr, setLogoErr] = useState(false);
  const [dbOptimizing, setDbOptimizing] = useState(false);
  const [dbOptimizeMsg, setDbOptimizeMsg] = useState('');
  const [dbStats, setDbStats] = useState(null);

  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [prodPassword, setProdPassword] = useState('');
  const [prodConfirmChecked, setProdConfirmChecked] = useState(false);
  const [prodError, setProdError] = useState('');

  const loadSystemSettings = async () => {
    try {
      const res = await fetch('/api/superadmin/settings', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data && typeof data === 'object') {
        const logoUrlFromBackend = data.platform_logo_url;
        if (typeof logoUrlFromBackend === 'string' && logoUrlFromBackend.trim() !== '') {
          safeStorageSet('touchqr_platform_logo_url', logoUrlFromBackend);
          setLogoErr(false);
        } else if (logoUrlFromBackend === '' || logoUrlFromBackend === null) {
          safeStorageRemove('touchqr_platform_logo_url');
          setLogoErr(false);
        }
        setPaymentKeys(prev => ({
          ...prev,
          cashfree_app_id: data.cashfree_app_id !== undefined ? data.cashfree_app_id : prev.cashfree_app_id,
          cashfree_secret_key: data.cashfree_secret_key !== undefined ? data.cashfree_secret_key : prev.cashfree_secret_key,
          cashfree_env: data.cashfree_env || data.cashfree_environment || prev.cashfree_env || 'sandbox',
          _saved_env: data.cashfree_env || data.cashfree_environment || 'sandbox',
          _runtime_cashfree_env: data._runtime_cashfree_env || 'sandbox',
          _runtime_env_source: data._runtime_env_source || 'system_settings',
          _is_secret_configured: data._is_secret_configured,
          webhook_evidence: (typeof data.webhook_evidence === 'object' && data.webhook_evidence !== null) ? data.webhook_evidence : { configured: Boolean(data._is_secret_configured), production_verified: false },
          db_status: data.db_status || prev.db_status || 'connected',
          r2_status: data.r2_status || prev.r2_status || 'active',
          support_whatsapp: data.support_whatsapp || prev.support_whatsapp || '919876543210',
          default_trial_days: data.default_trial_days || prev.default_trial_days || '16',
          global_order_retention_days: data.global_order_retention_days || prev.global_order_retention_days || '90',
          platform_logo_url: logoUrlFromBackend !== undefined ? logoUrlFromBackend : prev.platform_logo_url
        }));
      }
    } catch {}
  };

  const [logoPreview, setLogoPreview] = useState(null);

  useEffect(() => {
    if (paymentKeys.platform_logo_url) {
      setLogoErr(false);
    }
  }, [paymentKeys.platform_logo_url]);

  // Announcement Modal State
  const [showAnnounceModal, setShowAnnounceModal] = useState(false);
  const [announceMsg, setAnnounceMsg] = useState('');
  const [announceType, setAnnounceType] = useState('info');
  const [announceSubmitting, setAnnounceSubmitting] = useState(false);
  const [announcementsList, setAnnouncementsList] = useState([]);

  // Audit Log Drawer & Activity Stream State
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [selectedAuditLog, setSelectedAuditLog] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState(null);
  const auditFetchInFlightRef = useRef(false);
  const [auditPagination, setAuditPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
    currentPageCount: 0
  });
  const [auditStats, setAuditStats] = useState({
    total: 0,
    security: 0,
    billing: 0,
    tenant: 0,
    vip: 0,
    system: 0
  });
  const [auditFilter, setAuditFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');

  // New Restaurant Form State
  const [form, setForm] = useState({
    name: '',
    slug: '',
    owner_username: '',
    owner_password: '',
    phone: '',
    address: '',
    tagline: '100% Quality Food & Customer Service',
    plan_tier: 'pro',
    plan_price: 999,
    plan_expires_at: '',
    whatsapp_number: '',
    theme_color: 'gold',
    business_type: 'restaurant'
  });
  const [formError, setFormError] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [onboardingSuccessData, setOnboardingSuccessData] = useState(null);

  // Check URL parameters for Cashfree return state (e.g. ?tab=shops&onboarding=success&created=slug)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const onboarding = params.get('onboarding');
      const createdSlug = params.get('created');
      const reason = params.get('reason') || params.get('error');
      const msg = params.get('msg');
      const tab = params.get('tab');

      if (tab === 'shops' || tab === 'tenants') {
        setActiveView('tenants');
      }

      if (onboarding === 'success' && createdSlug) {
        setOnboardingSuccessData({
          slug: createdSlug,
          msg: msg || `Business '${createdSlug}' provisioned successfully with verified Cashfree mandate!`
        });
        const nextUrl = new URL(window.location.href);
        ['onboarding', 'created', 'reason', 'error', 'msg'].forEach(k => nextUrl.searchParams.delete(k));
        window.history.replaceState({}, document.title, `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } else if (onboarding === 'failed') {
        setToastMessage(`⚠️ Onboarding Notice: ${reason || 'Subscription authorization was not completed.'}`);
        const nextUrl = new URL(window.location.href);
        ['onboarding', 'created', 'reason', 'error', 'msg'].forEach(k => nextUrl.searchParams.delete(k));
        window.history.replaceState({}, document.title, `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      }
    } catch (e) {
      console.warn('URL param parse notice:', e.message);
    }
  }, []);

  const loadSaaSPlans = async () => {
    try {
      const data = await fetchSaaSPlans(token);
      setPlansList(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn('Failed to load SaaS plans:', err.message);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const data = await fetchSuperAdminRestaurants(token);
      setRestaurants(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching shop / restaurants:', err);
      if ((err.isUnauthorized || err.message?.includes('expired') || err.message?.includes('token') || err.message?.includes('403')) && onLogout) {
        onLogout();
      }
    } finally {
      setLoading(false);
    }
  };

  const [openTicketsCount, setOpenTicketsCount] = useState(0);

  const loadTicketCount = async () => {
    try {
      const effectiveToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token');
      const res = await fetch('/api/superadmin/support/tickets?limit=1', {
        headers: { Authorization: `Bearer ${effectiveToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.metrics) {
          const totalOpen = Number(data.metrics.open ?? data.metrics.total_open ?? data.metrics.open_count ?? 0)
            + Number(data.metrics.in_progress ?? data.metrics.total_in_progress ?? data.metrics.in_progress_count ?? 0)
            + Number(data.metrics.waiting_on_tenant ?? data.metrics.total_waiting_tenant ?? data.metrics.waiting_on_tenant_count ?? 0);
          setOpenTicketsCount(totalOpen);
        } else {
          const list = Array.isArray(data) ? data : (data.tickets || []);
          const count = list.filter(t => t.status === 'open' || t.status === 'in_progress' || t.status === 'waiting_on_tenant').length;
          setOpenTicketsCount(count);
        }
      }
    } catch (e) {
      // silent fallback
    }
  };

  const loadOperationsTelemetry = async () => {
    try {
      const effectiveToken = token || safeStorageGet('saas_super_token') || safeStorageGet('touchqr_superadmin_token') || safeStorageGet('token');
      const res = await fetch('/api/superadmin/operations/stats', {
        headers: { Authorization: `Bearer ${effectiveToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setDbStats(data);
      }
    } catch (err) {
      console.warn('Failed to load operations telemetry:', err.message);
    }
  };

  useEffect(() => {
    // 1. Critical primary data for immediate screen rendering (Overview, Shops, Plans)
    loadData();
    loadSaaSPlans();
    loadSystemSettings();
    loadTicketCount();

    // 2. Non-blocking deferred secondary telemetry (prevents DB connection pool starvation)
    const timer = setTimeout(() => {
      loadAuditData();
      loadOperationsTelemetry();
      loadSuperAnnouncements();
    }, 120);

    // 3. Live Ticket Count Polling: Keeps Super Admin notification bell & sidebar badge fresh
    const ticketInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadTicketCount();
    }, 25000);

    return () => {
      clearTimeout(timer);
      clearInterval(ticketInterval);
    };
  }, [token]);

  const closeProdModal = () => {
    setProdModalOpen(false);
    setProdPassword('');
    setProdConfirmChecked(false);
    setProdError('');
    setPaymentKeys(prev => ({ ...prev, cashfree_env: prev._saved_env || 'sandbox' }));
  };

  useEffect(() => {
    const anyModalOpen = Boolean(editModalData || showWhatsappModal || showAnnounceModal || prodModalOpen || selectedMoreResto || onboardingSuccessData);
    if (!anyModalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (prodModalOpen && !keysSaving) { closeProdModal(); return; }
      if (editModalData && !editSaving) { setEditModalData(null); return; }
      if (showAnnounceModal && !announceSubmitting) { setShowAnnounceModal(false); return; }
      if (showWhatsappModal) { setShowWhatsappModal(false); return; }
      if (onboardingSuccessData) { setOnboardingSuccessData(null); return; }
      if (selectedMoreResto) { setSelectedMoreResto(null); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editModalData, editSaving, showWhatsappModal, showAnnounceModal, announceSubmitting, prodModalOpen, keysSaving, selectedMoreResto, onboardingSuccessData]);

  useEffect(() => {
    if (activeView === 'activity') {
      loadAuditData();
    }
    if (activeView === 'communication') {
      loadSuperAnnouncements();
    }
  }, [activeView]);

  const loadAuditData = async (force = false, params = null) => {
    if (!token) return;
    if (auditFetchInFlightRef.current && !force) {
      return;
    }
    auditFetchInFlightRef.current = true;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const queryParams = params || { page: 1, limit: 50, paginated: 'true' };
      const data = await fetchAuditLogs(token, queryParams);
      if (Array.isArray(data)) {
        setAuditLogs(data);
        setAuditPagination({
          page: 1,
          limit: data.length,
          total: data.length,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
          currentPageCount: data.length
        });
        setAuditStats(computeAuditStats(data));
      } else if (data && typeof data === 'object') {
        const logs = Array.isArray(data.logs) ? data.logs : [];
        setAuditLogs(logs);
        setAuditPagination(data.pagination || {
          page: 1,
          limit: 50,
          total: logs.length,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
          currentPageCount: logs.length
        });
        setAuditStats(data.stats || computeAuditStats(logs));
      }
      setAuditError(null);
    } catch (err) {
      console.error('Error fetching audit logs:', err);
      setAuditError(formatAuditErrorMessage(err));
    } finally {
      auditFetchInFlightRef.current = false;
      setAuditLoading(false);
    }
  };

  const handleOpenAuditModal = () => {
    setShowAuditModal(true);
    loadAuditData();
  };

  // Auto-generate URL slug & username from restaurant name input
  const handleNameChange = (e) => {
    const val = e.target.value;
    const autoSlug = val.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const autoUser = val.toLowerCase().replace(/[^a-z0-9]/g, '') + '_admin';

    setForm({
      ...form,
      name: val,
      slug: autoSlug,
      owner_username: form.owner_username || autoUser
    });
  };

  const handleCreateRestaurant = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormSubmitting(true);

    try {
      await createTenantRestaurant(form, token);
      setShowAddModal(false);
      setForm({
        name: '',
        slug: '',
        owner_username: '',
        owner_password: '',
        phone: '',
        address: '',
        tagline: '100% Quality Food & Customer Service',
        plan_tier: 'pro',
        plan_price: 999,
        plan_expires_at: '',
        whatsapp_number: '',
        theme_color: 'gold',
        business_type: 'restaurant'
      });
      loadData();
    } catch (err) {
      setFormError(err.message || 'Failed to create business');
    } finally {
      setFormSubmitting(false);
    }
  };

  const loadSuperAnnouncements = async () => {
    try {
      const data = await fetchSuperAnnouncements(token);
      setAnnouncementsList(data);
    } catch (err) {
      console.error('Failed to load super announcements:', err);
    }
  };

  const handleOpenBroadcastModal = () => {
    loadSuperAnnouncements();
    setShowAnnounceModal(true);
  };

  const handleDeleteAnnouncement = async (id) => {
    if (!window.confirm('Delete this broadcast announcement? It will be removed from all business dashboards immediately.')) return;
    setAnnounceSubmitting(true);
    try {
      await deleteAnnouncement(id, token);
      await loadSuperAnnouncements();
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_broadcast_channel');
          bc.postMessage({ type: 'ANNOUNCEMENTS_UPDATED' });
          bc.close();
        }
      } catch (e) {}
      alert('📢 Announcement deleted successfully!');
    } catch (err) {
      alert(err.message || 'Failed to delete announcement');
      throw err;
    } finally {
      setAnnounceSubmitting(false);
    }
  };

  const handleClearAllAnnouncements = async () => {
    if (!window.confirm('Clear ALL active broadcast notices across all business dashboards?')) return;
    setAnnounceSubmitting(true);
    try {
      await clearAllAnnouncements(token);
      await loadSuperAnnouncements();
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_broadcast_channel');
          bc.postMessage({ type: 'ANNOUNCEMENTS_UPDATED' });
          bc.close();
        }
      } catch (e) {}
      alert('✨ All active broadcast notices cleared successfully!');
    } catch (err) {
      alert(err.message || 'Failed to clear announcements');
      throw err;
    } finally {
      setAnnounceSubmitting(false);
    }
  };

  const handleCreateAnnouncementSubmit = async (e) => {
    e.preventDefault();
    const trimmedMsg = announceMsg.trim();
    if (!trimmedMsg) return;
    if (trimmedMsg.length > 500) {
      alert('Announcement message cannot exceed 500 characters.');
      return;
    }
    setAnnounceSubmitting(true);
    try {
      await createAnnouncement(trimmedMsg, announceType, token);
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_broadcast_channel');
          bc.postMessage({ type: 'ANNOUNCEMENTS_UPDATED' });
          bc.close();
        }
      } catch (e) {}
      alert('📢 Announcement broadcasted successfully to all business dashboards!');
      setAnnounceMsg('');
      loadSuperAnnouncements();
    } catch (err) {
      alert(err.message || 'Failed to broadcast announcement');
    } finally {
      setAnnounceSubmitting(false);
    }
  };

  const handleToggleActive = async (id, currentActive) => {
    if (togglingTenantIdsRef.current.has(id)) return;
    togglingTenantIdsRef.current.add(id);
    try {
      const nextActive = !isTenantActiveFlag(currentActive);
      await toggleTenantRestaurantActive(id, nextActive, token);
      setRestaurants(prev => prev.map(r => r.id === id ? { ...r, active: nextActive, subscription_status: nextActive ? (r.underlying_subscription_status || 'active') : 'suspended' } : r));
      if (selectedTenant360?.id === id) {
        setSelectedTenant360(prev => prev ? { ...prev, active: nextActive, subscription_status: nextActive ? (prev.underlying_subscription_status || 'active') : 'suspended' } : null);
        setTenant360RefreshTick(t => t + 1);
      }
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to update subscription status');
    } finally {
      togglingTenantIdsRef.current.delete(id);
    }
  };

  const handleDeleteRestaurant = async (id, name) => {
    if (!window.confirm(`⚠️ WARNING: Are you sure you want to delete '${name}'? This will permanently delete all items, categories, and owner accounts for this business!`)) return;
    try {
      await deleteTenantRestaurant(id, token);
      setRestaurants(prev => prev.filter(r => r.id !== id));
      setSelectedTenant360(prev => (prev?.id === id ? null : prev));
    } catch (err) {
      alert(err.message || 'Failed to delete business');
    }
  };

  const handleImpersonate = async (id, name) => {
    try {
      const data = await impersonateTenantRestaurant(id, token);
      if (data && data.token && onImpersonate) {
        onImpersonate(data.token, data.username, data.restaurant?.slug, data.restaurant?.name || name, data.restaurant?.id || id);
      }
    } catch (err) {
      alert(err.message || 'Failed to switch into shop admin');
    }
  };

  const handleSecuritySubmit = async (e) => {
    e.preventDefault();
    setSecurityError('');
    setSecuritySuccess('');

    if (!securityForm.currentPassword) {
      setSecurityError('Current password is required.');
      return;
    }

    if (securityForm.newPassword && securityForm.newPassword !== securityForm.confirmPassword) {
      setSecurityError('New password and confirm password do not match.');
      return;
    }

    setSecuritySubmitting(true);
    try {
      const res = await updateSuperAdminCredentials({
        currentPassword: securityForm.currentPassword,
        newUsername: securityForm.newUsername,
        newPassword: securityForm.newPassword
      }, token);

      if (res && res.token) {
        safeStorageSet('saas_super_token', res.token);
        if (res.username) safeStorageSet('saas_super_user', res.username);
        if (onCredentialsUpdated) onCredentialsUpdated(res.token, res.username);
      } else if (res?.username && onCredentialsUpdated) {
        safeStorageSet('saas_super_user', res.username);
        onCredentialsUpdated(null, res.username);
      }

      setSecuritySuccess('✨ Master credentials updated successfully!');
      setSecurityForm({
        currentPassword: '',
        newUsername: res.username || username,
        newPassword: '',
        confirmPassword: ''
      });
      setTimeout(() => {
        setShowSecurityModal(false);
        setSecuritySuccess('');
      }, 2000);
    } catch (err) {
      setSecurityError(err.message || 'Failed to update credentials');
    } finally {
      setSecuritySubmitting(false);
    }
  };

  const handleUpdateRestaurant = async (e) => {
    e.preventDefault();
    if (editSaving || !editModalData?.id) return;
    const trimmedName = String(editModalData.name || '').trim();
    const trimmedOwnerUser = String(editModalData.owner_username || '').trim();
    const trimmedResetPass = String(editModalData.owner_password || '').trim();
    if (!trimmedName) {
      alert('Shop / Business Name is required.');
      return;
    }
    if (!trimmedOwnerUser) {
      alert('Owner username is required.');
      return;
    }
    if (editModalData.owner_password && trimmedResetPass.length < 6) {
      alert('Reset password must be at least 6 non-space characters.');
      return;
    }
    const {
      custom_domain_enabled: _omitCustomDomainEnabled,
      feature_overrides: _omitFeatureOverrides,
      custom_plan_price: _omitCustomPlanPrice,
      ...safeEditFields
    } = editModalData;
    const payload = {
      ...safeEditFields,
      name: trimmedName,
      owner_username: trimmedOwnerUser,
      ...(trimmedResetPass ? { owner_password: trimmedResetPass } : { owner_password: '' })
    };
    setEditSaving(true);
    try {
      await updateTenantRestaurant(editModalData.id, payload, token);
      if (selectedTenant360?.id === editModalData.id) {
        setSelectedTenant360(prev => prev ? { ...prev, ...payload } : null);
        setTenant360RefreshTick(t => t + 1);
      }
      setEditModalData(null);
      loadData();
    } catch (err) {
      if (err.message && (err.message.includes('expired') || err.message.includes('token') || err.message.includes('Access denied'))) {
        alert('Super Admin session expired. Please log in again.');
        if (onLogout) onLogout();
        return;
      }
      alert(err.message || 'Failed to update shop info');
    } finally {
      setEditSaving(false);
    }
  };

  const getDaysRemaining = (expiryStr) => {
    if (!expiryStr || expiryStr === 'Lifetime' || String(expiryStr).toLowerCase() === 'lifetime') return null;
    const expiry = parseSaDateSafe(expiryStr);
    if (!expiry) return null;
    const now = new Date();
    const diffTime = expiry - now;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'active', 'trial', 'failed', 'autorenew_off', 'expired', 'vip', 'suspended'
  const [industryFilter, setIndustryFilter] = useState('all'); // 'all', 'restaurants', 'hotels', 'cinemas', 'bakeries', 'qsr'
  const [sortBy, setSortBy] = useState('recent'); // 'recent', 'name_asc', 'plan', 'expiry', 'scans'
  const [viewMode, setViewMode] = useState('grid'); // 'grid', 'table'

  // Helper to determine canonical tenant lifecycle status
  const getTenantStatus = (r) => {
    const isSuspended = (r.active === false || r.active === 0 || r.active === '0' || r.active === 'false' || r.subscription_status === 'suspended');
    if (isSuspended) return 'suspended';

    const isVip = (r.is_vip !== undefined)
      ? Boolean(r.is_vip)
      : Boolean(
          (r.is_complimentary || r.subscription_type === 'ADMIN_GRANTED' || r.mandate_status === 'admin_granted') &&
          r.subscription_status !== 'expired' &&
          r.subscription_status !== 'cancelled' &&
          (r.access_until === 'Lifetime' || !r.access_until || (parseSaDateSafe(r.access_until)?.getTime() || 0) >= Date.now())
        );

    if (isVip) return 'vip';
    const isFailed = (r.subscription_status === 'payment_failed' || r.subscription_status === 'past_due' || r.subscription_status === 'failed');
    if (isFailed) return 'failed';
    const daysLeft = getDaysRemaining(r.access_until || r.plan_expires_at);
    const isExpired = (!isVip && daysLeft !== null && daysLeft <= 0) || r.subscription_status === 'expired';
    if (isExpired) return 'expired';
    const isOneTimePaid = String(r.mandate_status || '').toLowerCase() === 'one_time';
    const isAutoRenewOff = (!isOneTimePaid && (r.auto_renew === 0 || r.auto_renew === false)) || r.cancel_requested_at !== null || r.subscription_status === 'auto_renew_off';
    if (isAutoRenewOff) return 'autorenew_off';

    // Awaiting First Recurring Payment (Paid plan mandate authorized on Cashfree, pre-first debit)
    const isAwaitingCharge = (
      (r.subscription_status === 'awaiting_charge' || r.subscription_status === 'authorized' || r.subscription_status === 'pending_payment' || (r.subscription_status === 'trialing' && !r.trial_ends_at && !r.trial_end)) &&
      r.subscription_type !== 'TRIAL' && 
      (r.mandate_status === 'active' || r.mandate_id)
    );
    if (isAwaitingCharge) return 'awaiting_charge';

    const rawSubStatus = String(r.subscription_status || '').toLowerCase();
    if (rawSubStatus === 'pending' || rawSubStatus === 'initialized' || rawSubStatus === 'bank_approval_pending') {
      return 'pending';
    }

    const isTrial = (r.subscription_status === 'trialing' || r.subscription_status === 'trial' || r.subscription_type === 'TRIAL' || ((parseSaDateSafe(r.trial_ends_at)?.getTime() || 0) > Date.now()));
    if (isTrial) return 'trial';
    return 'active';
  };

  const matchesStatusFilter = (r, filter) => {
    if (!filter || filter === 'all') return true;
    if (filter === 'expiring') {
      const d = getDaysRemaining(r.access_until || r.plan_expires_at);
      return d !== null && d > 0 && d <= 7 && !isVipTenant(r) && !isLifetimeVipTenant(r) && isTenantActiveFlag(r.active);
    }
    if (filter === 'scheduled') {
      return Boolean(r.scheduled_plan_key) && !isVipTenant(r);
    }
    if (filter === 'zero_dishes') {
      return isTenantActiveFlag(r.active) && Number(r.dishes_count || 0) === 0;
    }
    if (filter === 'dormant_paid') {
      return isTenantActiveFlag(r.active) && !isVipTenant(r) && getTenantStatus(r) === 'active' && Number(r.orders_10d_count || 0) === 0;
    }
    if (filter === 'custom_domain') {
      return Boolean(
        r.custom_domain_enabled === true ||
        r.custom_domain_enabled === 1 ||
        r.custom_domain_enabled === '1' ||
        String(r.custom_domain_enabled || '').trim().toLowerCase() === 'true'
      );
    }
    if (filter === 'yearly') {
      return String(r.billing_cycle || '').toLowerCase() === 'yearly';
    }
    return getTenantStatus(r) === filter;
  };

  // Industry Taxonomy Filter Helper (Strictly 3 Models: Dine-In, Hotel, Cinema)
  const matchesIndustryFilter = (r, filter) => {
    if (!filter || filter === 'all') return true;
    const rawType = String(r.business_type || '').trim().toLowerCase();
    const bType = BUSINESS_TYPE_ALIASES[rawType] || rawType;
    const sModel = String(r.service_model || resolveServiceModelForBusinessType(bType) || '').toLowerCase();
    const isHotel = sModel === 'hotel' || bType === 'hotel_resort';
    const isCinema = sModel === 'cinema' || bType === 'cinema_theatre';
    if (filter === 'hotels' || filter === 'hotel') return isHotel;
    if (filter === 'cinemas' || filter === 'cinema') return isCinema;
    if (filter === 'restaurants' || filter === 'dine_in') return !(isHotel || isCinema);
    return true;
  };

  const getIndustryFilterPills = () => [
    { id: 'all', label: 'All Industries', count: restaurants.length },
    { id: 'restaurants', label: '🍽️ Dine-In', count: restaurants.filter(r => matchesIndustryFilter(r, 'restaurants')).length },
    { id: 'hotels', label: '🏨 Hotels & Resorts', count: restaurants.filter(r => matchesIndustryFilter(r, 'hotels')).length },
    { id: 'cinemas', label: '🎬 Cinemas & Theatres', count: restaurants.filter(r => matchesIndustryFilter(r, 'cinemas')).length },
  ];

  // Synchronized Filter Pills Configuration
  const getDirectoryFilterPills = () => [
    { id: 'all', label: 'All', count: restaurants.length },
    { id: 'active', label: '🟢 Active', count: restaurants.filter(r => matchesStatusFilter(r, 'active')).length },
    { id: 'awaiting_charge', label: '🟣 Awaiting Charge', count: restaurants.filter(r => matchesStatusFilter(r, 'awaiting_charge')).length },
    { id: 'trial', label: '🎁 Trial', count: restaurants.filter(r => matchesStatusFilter(r, 'trial')).length },
    { id: 'failed', label: '🟡 Past Due', count: restaurants.filter(r => matchesStatusFilter(r, 'failed')).length },
    { id: 'autorenew_off', label: '🟠 Renew Off', count: restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length },
    { id: 'expiring', label: '⏳ Expiring Soon', count: restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length },
    { id: 'expired', label: '🔴 Expired', count: restaurants.filter(r => matchesStatusFilter(r, 'expired')).length },
    { id: 'vip', label: '👑 VIP', count: restaurants.filter(r => matchesStatusFilter(r, 'vip')).length },
    { id: 'custom_domain', label: '🌐 Custom Domain', count: restaurants.filter(r => matchesStatusFilter(r, 'custom_domain')).length },
    { id: 'yearly', label: '📅 Yearly', count: restaurants.filter(r => matchesStatusFilter(r, 'yearly')).length },
    { id: 'suspended', label: '⚫ Suspended', count: restaurants.filter(r => matchesStatusFilter(r, 'suspended')).length },
  ];

  // Helper to render semantic status badge
  const renderStatusBadge = (r) => {
    const status = getTenantStatus(r);
    if (status === 'suspended') {
      return (
        <span style={{ background: '#FEE2E2', color: '#DC2626', border: '1px solid #FCA5A5', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          ⚫ Suspended
        </span>
      );
    }
    if (status === 'vip') {
      return (
        <span style={{ background: 'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)', color: '#FFFFFF', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          👑 VIP
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span style={{ background: '#FEF3C7', color: '#B45309', border: '1px solid #FCD34D', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          🟡 Payment Failed
        </span>
      );
    }
    if (status === 'expired') {
      return (
        <span style={{ background: '#FEE2E2', color: '#B91C1C', border: '1px solid #FCA5A5', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          🔴 Expired
        </span>
      );
    }
    if (status === 'awaiting_charge') {
      return (
        <span style={{ background: '#FAF5FF', color: '#7E22CE', border: '1px solid #E9D5FF', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          🟣 Awaiting First Charge
        </span>
      );
    }
    if (status === 'trial') {
      const daysLeft = getDaysRemaining(r.trial_ends_at || r.plan_expires_at);
      return (
        <span style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          🎁 Trial {daysLeft !== null && daysLeft > 0 ? `(${daysLeft}d left)` : ''}
        </span>
      );
    }
    if (status === 'autorenew_off') {
      return (
        <span style={{ background: '#FFEDD5', color: '#C2410C', border: '1px solid #FDBA74', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          🟠 Auto-Renew Off
        </span>
      );
    }
    return (
      <span style={{ background: '#DCFCE7', color: '#15803D', border: '1px solid #86EFAC', padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.66rem', fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
        🟢 Active
      </span>
    );
  };

  // Smart multi-field, multi-term, fuzzy-tolerant search matcher
  const matchesSearchQuery = (r, query) => {
    if (!query || !query.trim()) return true;
    const cleanQ = query.toLowerCase().trim();
    const tokens = cleanQ.split(/\s+/).filter(Boolean);
    const qDigits = cleanQ.replace(/\D/g, '');
    const cleanIdFromHash = cleanQ.startsWith('#') ? cleanQ.slice(1).trim() : (cleanQ.startsWith('id:') ? cleanQ.replace('id:', '').trim() : null);

    // Exact or partial ID matching
    if (cleanIdFromHash && String(r.id) === cleanIdFromHash) return true;
    if (String(r.id) === cleanQ) return true;

    // Digits-only phone matching (matches even if formatted with spaces, dashes, or +91)
    if (qDigits && qDigits.length >= 4) {
      const rPhoneDigits = (r.phone || '').replace(/\D/g, '');
      const rWaDigits = (r.whatsapp_number || '').replace(/\D/g, '');
      if (rPhoneDigits.includes(qDigits) || rWaDigits.includes(qDigits)) {
        return true;
      }
    }

    // Build comprehensive search corpus covering all relevant fields
    const planDisplay = formatTenantPlanDisplay(r);
    const tenantStatus = getTenantStatus(r);
    const corpus = [
      r.id,
      r.name,
      r.slug,
      r.custom_domain,
      r.owner_name,
      r.owner_username,
      r.phone,
      r.whatsapp_number,
      r.owner_email,
      r.email,
      r.business_type,
      r.service_model,
      r.business_category,
      r.food_type,
      r.plan_tier,
      r.effective_plan_tier,
      r.plan_name,
      planDisplay?.name,
      r.tagline,
      r.address,
      r.city,
      r.state,
      r.pincode,
      r.subscription_status,
      tenantStatus,
      r.subscription_type,
      r.mandate_status
    ].filter(Boolean).join(' ').toLowerCase();

    // Multi-term token matching: EVERY word typed by the user must match somewhere in the shop profile
    return tokens.every(token => {
      if (String(r.id) === token) return true;
      return corpus.includes(token);
    });
  };

  // How many shops match the search across the entire fleet (regardless of active category/status filters)
  const totalSearchMatchesAll = searchQuery.trim()
    ? restaurants.filter(r => matchesSearchQuery(r, searchQuery)).length
    : 0;

  // Filtered and Sorted restaurants list
  const filteredAndSortedRestaurants = restaurants
    .filter(r => {
      // 1. Match search query first
      if (!matchesSearchQuery(r, searchQuery)) {
        return false;
      }
      // 2. Match active status filter
      if (!matchesStatusFilter(r, statusFilter)) {
        return false;
      }
      // 3. Match active industry taxonomy filter
      if (!matchesIndustryFilter(r, industryFilter)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '');
      if (sortBy === 'plan') return (parseFloat(b.plan_price) || 0) - (parseFloat(a.plan_price) || 0);
      if (sortBy === 'expiry') {
        const aExp = parseSaDateSafe(a.access_until || a.plan_expires_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bExp = parseSaDateSafe(b.access_until || b.plan_expires_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return aExp - bExp;
      }
      if (sortBy === 'scans') return (b.scan_count || 0) - (a.scan_count || 0);
      return (b.id || 0) - (a.id || 0);
    });

  const totalPending = restaurants.filter(r => r.active === false || r.active === 0 || r.active === '0' || r.active === 'false').length;
  const totalActive = restaurants.filter(r => r.active !== false && r.active !== 0 && r.active !== '0' && r.active !== 'false').length;
  const totalDishes = restaurants.reduce((acc, r) => acc + (r.dish_count || 0), 0);
  const totalScans = restaurants.reduce((acc, r) => acc + (r.scan_count || 0), 0);
  const paidMrr = restaurants.reduce((acc, r) => acc + calculateTenantMrr(r), 0);
  const paidTenants = restaurants.filter(r => calculateTenantMrr(r) > 0);
  const potentialMrr = restaurants
    .filter(r => r.active !== false && r.active !== 0 && r.active !== '0' && r.active !== 'false' && !isVipTenant(r) && !(r.plan_price !== null && r.plan_price !== undefined && r.plan_price !== '' && Number(r.plan_price) === 0))
    .reduce((acc, r) => {
      const cycle = String(r.billing_cycle || '').toLowerCase();
      const monthlyBase = Number(r.effective_plan_price) || Number(r.plan_price) || 0;
      const raw = monthlyBase > 0
        ? monthlyBase
        : (cycle.includes('year') ? (Number(r.recurring_amount) || 0) / 12 : (Number(r.recurring_amount) || 0));
      return acc + raw;
    }, 0);

  const escapeCsvCell = (value) => {
    const raw = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const triggerCsvDownload = (filename, headers, rows) => {
    const csvLines = [headers.map(escapeCsvCell).join(','), ...rows.map(row => row.map(escapeCsvCell).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Render Directory Controls & Clean Tenant Cards Grid / Table
  const handleExportTenantsCsv = () => {
    if (!restaurants.length) return;
    const headers = ['ID', 'Name', 'Slug', 'Business Type', 'Service Model', 'Plan Tier', 'Price', 'Status', 'Expiry', 'Tables', 'Rooms', 'Screens', 'Seats', 'Phone', 'Owner Username', 'Owner Email', 'Scans'];
    const rows = filteredAndSortedRestaurants.map(r => [
      r.id,
      r.name || '',
      r.slug || '',
      r.business_type || 'restaurant',
      r.service_model || 'dine_in',
      r.plan_tier || 'pro',
      r.effective_plan_price !== undefined ? r.effective_plan_price : (r.plan_price ?? 0),
      getTenantStatus(r),
      r.access_until || r.plan_expires_at || 'Lifetime',
      r.total_tables || 0,
      r.total_rooms || 0,
      r.total_screens || 0,
      r.total_seats || 0,
      r.phone || r.whatsapp_number || '',
      r.owner_username || 'admin',
      r.owner_email || '',
      r.scan_count || 0
    ]);
    triggerCsvDownload(`touchqr_tenants_directory_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const handleExportBillingCsv = () => {
    if (!restaurants.length) return;
    const headers = [
      'ID',
      'Business Name',
      'Slug',
      'Industry',
      'Owner Username',
      'Phone',
      'Email',
      'Plan Tier',
      'Billing Cycle',
      'Plan Price (INR)',
      'Status',
      'Auto Renew',
      'Access Until / Expiry',
      'Scheduled Plan Switch',
      'Cancellation Requested'
    ];

    const rows = filteredAndSortedRestaurants.map(r => {
      const isVip = isVipTenant(r);
      const isLifetime = isLifetimeVipTenant(r);
      const daysLeft = getDaysRemaining(r.access_until || r.plan_expires_at);
      const planInfo = formatTenantPlanDisplay(r);
      const accessStr = isLifetime ? 'Lifetime' : (r.access_until || r.plan_expires_at || (daysLeft !== null ? `${daysLeft} days` : 'Active'));
      const isOneTimePaid = String(r.mandate_status || '').toLowerCase() === 'one_time';
      const billingCycleLabel = String(r.billing_cycle || '').toLowerCase() === 'yearly' ? 'Yearly' : 'Monthly';
      const autoRenewStr = isVip ? 'OFF (VIP)' : (isOneTimePaid ? 'One-Time (No Auto-Renew)' : (r.auto_renew === 0 || r.auto_renew === false ? 'OFF' : 'ON'));

      return [
        r.id,
        r.name || '',
        r.slug || '',
        r.service_model || r.business_type || 'restaurant',
        r.owner_username || '',
        r.phone || '',
        r.owner_email || '',
        planInfo.primaryLabel,
        billingCycleLabel,
        r.effective_plan_price !== undefined ? r.effective_plan_price : (r.plan_price ?? 999),
        r.subscription_status || (isTenantActiveFlag(r.active) ? 'active' : 'suspended'),
        autoRenewStr,
        accessStr,
        r.scheduled_plan_key || 'None',
        r.cancel_requested_at || 'No'
      ];
    });

    triggerCsvDownload(`touchqr_billing_ledger_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const handleBillingWhatsAppOutreach = (resto) => {
    const rawPhone = (resto.phone || resto.whatsapp_number || '').replace(/[^0-9]/g, '');
    const cleanPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://touchqr.com';
    const adminUrl = `${origin}/admin/login?slug=${resto.slug}`;
    const status = getTenantStatus(resto);

    let msg = '';
    if (status === 'failed') {
      msg = `Hello ${resto.owner_username || resto.name},\nThis is TouchQR Billing Support regarding your account for *${resto.name}*.\n\nYour latest subscription renewal payment could not be processed. To keep your digital menu live and avoid order disruption, please update your payment method here: ${adminUrl}\n\nLet us know if you need any assistance!`;
    } else if (status === 'trial') {
      const daysLeft = getDaysRemaining(resto.trial_ends_at || resto.plan_expires_at);
      const tDays = parseInt(paymentKeys?.default_trial_days, 10) || 16;
      msg = `Hello ${resto.owner_username || resto.name},\nYour ${tDays}-day free trial on TouchQR for *${resto.name}* has ${daysLeft !== null ? `${daysLeft} days remaining` : 'ended'}.\n\nTo continue accepting seamless QR orders and access all Pro features, activate your subscription here: ${adminUrl}\n\nThank you for choosing TouchQR!`;
    } else {
      msg = `Hello ${resto.owner_username || resto.name},\nGreetings from TouchQR Support regarding your business *${resto.name}*.\nPlease feel free to contact us if you need help with your subscription or menu setup.\nAdmin Portal: ${adminUrl}`;
    }

    const waUrl = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  const getSmartWhatsAppFollowUpUrl = (r) => {
    const digits = String(r?.phone || '').replace(/[^0-9]/g, '');
    if (!digits) return null;
    const waDigits = digits.length === 10 ? `91${digits}` : digits;
    const shop = r?.name || 'your shop';
    const st = getTenantStatus(r);
    const daysLeft = getDaysRemaining(r?.access_until || r?.plan_expires_at || r?.trial_ends_at);
    const billingLink = r?.slug ? `https://touchqr.in/${r.slug}/billing` : 'https://touchqr.in/billing';
    let msg = `Hi! TouchQR support check-in for "${shop}" — let us know if you need any help with your digital menu or QR setup!`;
    if (st === 'expired') {
      msg = `Hi! Your TouchQR trial/subscription for "${shop}" has ended. Your menu & data are safe — renew in 30 seconds here to unlock: ${billingLink}`;
    } else if (daysLeft !== null && daysLeft > 0 && daysLeft <= 3 && !isVipTenant(r) && !['active', 'one_time'].includes(String(r?.mandate_status || '').toLowerCase())) {
      msg = `Hi! Your TouchQR free trial for "${shop}" ends in ${daysLeft} day${daysLeft > 1 ? 's' : ''}. Authorize AutoPay here so your QR menu stays live: ${billingLink}`;
    } else if (Number(r?.dishes_count || 0) === 0) {
      msg = `Hi! Your TouchQR account for "${shop}" is ready. Would you like quick help uploading your menu items so customers can start scanning?`;
    } else if (st === 'failed') {
      msg = `Hi! Your TouchQR subscription payment for "${shop}" is currently pending. Please retry from your Admin -> Billing tab to avoid any menu interruption.`;
    } else if (!isVipTenant(r) && st === 'active' && Number(r?.orders_10d_count || 0) === 0) {
      msg = `Hi! We noticed "${shop}" has not received any QR orders in the last 10 days. Need any help setting up table QR standees or kitchen alerts?`;
    }
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
  };

  const renderDirectorySection = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} onClick={() => setOpenMoreId(null)}>
      {/* 👑 1. DIRECTORY SECTION HEADER */}
      <SectionHeader
        title="🏪 Shop Directory"
        subtitle={`Manage shops, subscriptions and access (${filteredAndSortedRestaurants.length} of ${restaurants.length} accounts)`}
        actions={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="sa-btn sa-btn-accent sa-btn-sm"
              style={{ fontWeight: 900 }}
            >
              <Plus size={15} /> Add Business
            </button>
            <button
              type="button"
              onClick={handleExportTenantsCsv}
              title="Export Directory to CSV"
              className="sa-btn sa-btn-secondary sa-btn-sm"
              style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              onClick={loadData}
              title="Refresh Directory"
              className="sa-btn sa-btn-secondary sa-btn-sm"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>
          </div>
        }
      />

      {/* 🛠️ 2. TOOLBAR (SEARCH + SORT + GRID/TABLE TOGGLE) */}
      <div className="sa-directory-controls" style={{
        background: 'var(--sa-surface)',
        borderRadius: 'var(--sa-radius-lg)',
        padding: '12px 16px',
        border: '1px solid var(--sa-border)',
        boxShadow: 'var(--sa-shadow-sm)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        {/* Search Bar with live counter and clear */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1, minWidth: 0, maxWidth: '100%' }}>
          <div style={{ position: 'relative', width: 'min(320px, 100%)', maxWidth: '100%', flex: '1 1 200px', minWidth: 0 }}>
            <Search size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--sa-text-muted)' }} />
            <input
              type="text"
              placeholder="Search name, slug, owner, phone, email, plan, ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setSearchQuery(''); }}
              className="sa-input sa-search-input-field"
              style={{
                paddingLeft: '34px',
                paddingRight: searchQuery ? '32px' : '12px',
                height: '38px',
                fontSize: '0.80rem',
                borderRadius: 'var(--sa-radius-full)',
                background: 'var(--sa-surface-subtle)',
                width: '100%',
                boxSizing: 'border-box'
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sa-text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: '36px', minHeight: '36px' }}
                title="Clear search (Esc)"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Active Search Result Summary Pill */}
          {searchQuery.trim() && (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: 'var(--sa-radius-full)',
              background: 'rgba(212, 175, 55, 0.12)',
              border: '1px solid rgba(212, 175, 55, 0.35)',
              fontSize: '0.74rem',
              fontWeight: 800,
              color: '#854D0E',
              animation: 'fadeIn 0.2s ease'
            }}>
              <span>🔍 "{searchQuery.trim()}": <strong>{filteredAndSortedRestaurants.length}</strong> shop{filteredAndSortedRestaurants.length === 1 ? '' : 's'}</span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#854D0E', display: 'flex', alignItems: 'center', padding: '0 2px' }}
                title="Clear search"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* One-click Expand Button if matches exist in other categories/statuses */}
          {searchQuery.trim() && totalSearchMatchesAll > filteredAndSortedRestaurants.length && (
            <button
              type="button"
              onClick={() => { setStatusFilter('all'); setIndustryFilter('all'); }}
              style={{
                background: 'rgba(59, 130, 246, 0.10)',
                border: '1px solid rgba(59, 130, 246, 0.30)',
                color: '#1D4ED8',
                fontSize: '0.72rem',
                fontWeight: 800,
                padding: '4px 12px',
                borderRadius: 'var(--sa-radius-full)',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
              title="Expand search across all categories and statuses"
            >
              Show all {totalSearchMatchesAll} matches across categories ➔
            </button>
          )}
        </div>

        <div className="sa-controls-right" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Sort Dropdown */}
          <div style={{ position: 'relative' }}>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="sa-select"
              style={{
                padding: '6px 12px',
                height: '38px',
                borderRadius: 'var(--sa-radius-full)',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: 'var(--sa-text-main)',
                background: 'var(--sa-surface-subtle)',
                cursor: 'pointer'
              }}
            >
              <option value="recent">⚡ Recent First</option>
              <option value="name_asc">🔤 Name (A-Z)</option>
              <option value="plan">👑 Plan Tier</option>
              <option value="expiry">⏳ Expiry Date</option>
              <option value="scans">📲 QR Scans</option>
            </select>
          </div>

          {/* Grid / Table Toggle */}
          <div className="sa-view-toggle" style={{ display: 'flex', background: 'var(--sa-surface-subtle)', padding: '2px', borderRadius: 'var(--sa-radius-full)', border: '1px solid var(--sa-border)' }}>
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              style={{
                background: viewMode === 'grid' ? '#FFFFFF' : 'transparent',
                border: 'none',
                borderRadius: 'var(--sa-radius-full)',
                padding: '6px 12px',
                fontSize: '0.76rem',
                fontWeight: 800,
                color: viewMode === 'grid' ? 'var(--sa-primary)' : 'var(--sa-text-muted)',
                boxShadow: viewMode === 'grid' ? 'var(--sa-shadow-sm)' : 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
              title="Grid Card View"
            >
              <LayoutGrid size={13} /> Grid
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              style={{
                background: viewMode === 'table' ? '#FFFFFF' : 'transparent',
                border: 'none',
                borderRadius: 'var(--sa-radius-full)',
                padding: '6px 12px',
                fontSize: '0.76rem',
                fontWeight: 800,
                color: viewMode === 'table' ? 'var(--sa-primary)' : 'var(--sa-text-muted)',
                boxShadow: viewMode === 'table' ? 'var(--sa-shadow-sm)' : 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
              title="Spreadsheet Table View"
            >
              <List size={13} /> Table
            </button>
          </div>
        </div>
      </div>

      {/* 🏢 INDUSTRY CATEGORY FILTER STRIP */}
      <FilterPills
        pills={getIndustryFilterPills()}
        activeId={industryFilter}
        onChange={setIndustryFilter}
      />

      {/* 🏷️ STATUS FILTER PILLS STRIP */}
      <FilterPills
        pills={getDirectoryFilterPills()}
        activeId={statusFilter}
        onChange={setStatusFilter}
      />

      {/* 🔄 4. CONTENT DISPLAY (LOADING / EMPTY / TABLE / GRID) */}
      {loading ? (
        <SectionSkeleton />
      ) : filteredAndSortedRestaurants.length === 0 ? (
        <EmptyState
          icon={Store}
          title={
            searchQuery.trim()
              ? (totalSearchMatchesAll > 0
                  ? `No shops match "${searchQuery.trim()}" in this filter`
                  : `No shops found for "${searchQuery.trim()}"`)
              : "No shops match your criteria"
          }
          description={
            searchQuery.trim()
              ? (totalSearchMatchesAll > 0
                  ? `Found ${totalSearchMatchesAll} shop${totalSearchMatchesAll === 1 ? '' : 's'} matching "${searchQuery.trim()}" in other statuses or industries.`
                  : "Check spelling or search by Phone number, City, ID (#...), or Owner username.")
              : "Try clearing your filters or switching category tabs."
          }
          action={
            searchQuery.trim() && totalSearchMatchesAll > 0 ? (
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setIndustryFilter('all'); }}
                className="sa-btn sa-btn-accent sa-btn-sm"
                style={{ fontWeight: 800 }}
              >
                Show All {totalSearchMatchesAll} Matching Shops
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setStatusFilter('all'); setIndustryFilter('all'); }}
                className="sa-btn sa-btn-secondary sa-btn-sm"
              >
                Clear Search & Filters
              </button>
            )
          }
        />
      ) : viewMode === 'table' ? (
        /* 📊 TABLE VIEW */
        <div className="sa-table-container sa-responsive-table" style={{ background: '#FFFFFF', borderRadius: 'var(--sa-radius-lg)' }}>
          <table className="sa-table">
            <thead>
              <tr>
                <th style={{ minWidth: '240px' }}>BUSINESS / OUTLET</th>
                <th style={{ minWidth: '120px' }}>CATEGORY</th>
                <th style={{ minWidth: '160px' }}>OWNER / CONTACT</th>
                <th style={{ minWidth: '130px' }}>PLAN</th>
                <th style={{ minWidth: '110px' }}>STATUS</th>
                <th style={{ minWidth: '140px' }}>RENEWAL / EXPIRY</th>
                <th style={{ minWidth: '90px' }}>SCANS</th>
                <th style={{ minWidth: '90px', textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedRestaurants.map(r => {
                const daysLeft = getDaysRemaining(r.access_until || r.plan_expires_at);
                const isVip = isVipTenant(r);
                const isLifetime = isLifetimeVipTenant(r);
                const isExpired = (!isLifetime && daysLeft !== null && daysLeft <= 0) || r.subscription_status === 'expired';
                const rawBiz = String(r.business_type || '').trim().toLowerCase();
                const canonicalBizType = BUSINESS_TYPE_ALIASES[rawBiz] || rawBiz;
                const bizMeta = BUSINESS_TYPE_METADATA[canonicalBizType] || (
                  r.service_model === 'hotel'
                    ? { icon: '🏨', label: 'Hotel & Resort' }
                    : r.service_model === 'cinema'
                      ? { icon: '🎬', label: 'Cinema & Theatre' }
                      : { icon: '🍽️', label: 'Dine-In Restaurant' }
                );

                return (
                  <tr key={r.id}>
                    <td style={{ minWidth: '240px', maxWidth: '280px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedTenant360(r)}
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', width: '100%' }}
                        title={r.name}
                      >
                        <img
                          src={getRestaurantLogoUrl(r.logo)}
                          alt={r.name}
                          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                          style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #D4AF37', flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0, overflow: 'hidden' }}>
                          <strong style={{ display: 'block', fontSize: '0.86rem', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</strong>
                          <span style={{ fontSize: '0.7rem', color: 'var(--sa-accent-hover, #B48F27)', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>/{r.slug}</span>
                        </div>
                      </button>
                    </td>
                    <td>
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 8px',
                        borderRadius: 'var(--sa-radius-pill, 9999px)',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        background: 'var(--sa-surface-subtle, #F1F5F9)',
                        color: 'var(--sa-text-main, #334155)',
                        border: '1px solid var(--sa-border, #CBD5E1)',
                        whiteSpace: 'nowrap'
                      }}>
                        <span>{bizMeta.icon}</span>
                        <span>{(bizMeta.label || 'Restaurant').replace(/\s*\(.*\)/, '').toUpperCase()}</span>
                      </span>
                    </td>
                    <td style={{ minWidth: '160px', maxWidth: '190px' }}>
                      <div style={{ minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.78rem', display: 'block', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.owner_username || 'admin'}
                        </span>
                        <span style={{ fontSize: '0.7rem', color: 'var(--sa-text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.phone || (r.owner_email ? r.owner_email : 'No contact')}
                        </span>
                      </div>
                    </td>
                    <td>
                      {(() => {
                        const planInfo = formatTenantPlanDisplay(r);
                        return (
                          <>
                            <span style={{ fontWeight: 800, color: isVip ? '#7E22CE' : 'var(--sa-primary)', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              {planInfo.primaryLabel}
                              {isVip && <span style={{ color: '#a855f7', fontWeight: 900 }}>★ VIP</span>}
                            </span>
                            <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)', display: 'block' }}>
                              {planInfo.secondaryLabel}
                            </span>
                            {(String(r.billing_cycle || '').toLowerCase() === 'yearly') && (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                marginTop: '3px',
                                marginRight: '4px',
                                padding: '1px 6px',
                                borderRadius: '6px',
                                background: '#EFF6FF',
                                border: '1px solid #BFDBFE',
                                color: '#1D4ED8',
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                whiteSpace: 'nowrap'
                              }}>
                                📅 Yearly {String(r.mandate_status || '').toLowerCase() === 'one_time' ? 'One-Time' : ''}
                              </span>
                            )}
                            {(r.custom_domain_enabled === true || r.custom_domain_enabled === 1 || r.custom_domain_enabled === '1' || String(r.custom_domain_enabled || '').trim().toLowerCase() === 'true') && (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                marginTop: '3px',
                                padding: '1px 6px',
                                borderRadius: '6px',
                                background: '#ECFDF5',
                                border: '1px solid #A7F3D0',
                                color: '#047857',
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                maxWidth: '170px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}>
                                🌐 {r.custom_domain ? r.custom_domain : 'Custom Domain ON'}
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </td>
                    <td>
                      <StatusBadge status={getTenantStatus(r)} type={r.subscription_type} active={r.active} />
                    </td>
                    <td style={{ fontSize: '0.76rem', fontWeight: 700 }} title={(r.access_until || r.plan_expires_at) ? `Access until: ${parseSaDateSafe(r.access_until || r.plan_expires_at)?.toLocaleDateString('en-IN') || 'N/A'}` : undefined}>
                      {isLifetime
                        ? '♾️ Lifetime'
                        : daysLeft !== null
                          ? (isExpired ? 'Expired' : `${daysLeft}d left`)
                          : (r.access_until || r.plan_expires_at)
                            ? (parseSaDateSafe(r.access_until || r.plan_expires_at)?.toLocaleDateString('en-IN') || 'Active')
                            : 'Active'}
                    </td>
                    <td style={{ fontSize: '0.78rem', fontWeight: 800, color: '#7E22CE' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>📲 {r.scan_count || 0}</span>
                        {Number(r.today_scans || 0) > 0 && (
                          <span style={{
                            background: '#EAF4EE',
                            color: '#065F46',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            fontSize: '0.64rem',
                            fontWeight: 800
                          }}>
                            +{r.today_scans} today
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedTenant360(r)}
                          className="sa-btn sa-btn-secondary sa-btn-sm"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 800 }}
                          title="Open 360° Profile"
                        >
                          🔍 360°
                        </button>
                        {(() => {
                          const waUrl = getSmartWhatsAppFollowUpUrl(r);
                          return waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="sa-btn sa-btn-sm"
                              style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 800, background: '#DCFCE7', color: '#15803D', border: '1px solid #86EFAC', textDecoration: 'none' }}
                              title="1-Click Smart WhatsApp Follow-Up"
                            >
                              💬
                            </a>
                          ) : null;
                        })()}
                        <button
                          type="button"
                          onClick={() => handleImpersonate(r.id, r.name)}
                          className="sa-btn sa-btn-sm"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', background: '#0A2315', color: '#FFD700', border: '1px solid #D4AF37', fontWeight: 900 }}
                          title="1-Click Manage Menu"
                        >
                          👑 Manage
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMoreResto(r);
                          }}
                          className="sa-btn sa-btn-secondary sa-btn-sm"
                          style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 900 }}
                          title="More Shop Actions"
                        >
                          •••
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* 📱 CARD GRID VIEW (COMPACT & CLEAN) */
        <div className="sa-grid-container" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
          gap: '16px'
        }}>
          {filteredAndSortedRestaurants.map(r => {
            const daysLeft = getDaysRemaining(r.access_until || r.plan_expires_at);
            const isVip = isVipTenant(r);
            const isLifetime = isLifetimeVipTenant(r);
            const isExpired = (!isLifetime && daysLeft !== null && daysLeft <= 0) || r.subscription_status === 'expired';
            const rawBiz = String(r.business_type || '').trim().toLowerCase();
            const canonicalBizType = BUSINESS_TYPE_ALIASES[rawBiz] || rawBiz;
            const bizMeta = BUSINESS_TYPE_METADATA[canonicalBizType] || (
              (r.service_model === 'hotel' || canonicalBizType === 'hotel_resort')
                ? { icon: '🏨', label: 'Hotel & Resort' }
                : (r.service_model === 'cinema' || canonicalBizType === 'cinema_theatre')
                  ? { icon: '🎬', label: 'Cinema & Theatre' }
                  : { icon: '🍽️', label: 'Dine-In Restaurant' }
            );

            return (
              <div
                key={r.id}
                className="sa-stat-card"
                style={{
                  padding: '16px',
                  border: isTenantActiveFlag(r.active) ? '1px solid var(--sa-border)' : '1.5px solid #FCA5A5',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  position: 'relative'
                }}
              >
                {/* 1. Header: Avatar, Title, Slug & StatusBadge */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedTenant360(r)}
                      style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', flex: 1, minWidth: 0, background: 'none', border: 'none', padding: 0, textAlign: 'left' }}
                      title="Click to open Shop 360° Profile"
                    >
                      <img
                        src={getRestaurantLogoUrl(r.logo)}
                        alt={r.name}
                        onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '2px solid #D4AF37',
                          flexShrink: 0
                        }}
                      />
                      <div style={{ minWidth: 0, overflow: 'hidden' }}>
                        <h3 style={{ fontSize: '0.96rem', fontWeight: 900, margin: 0, color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {r.name}
                        </h3>
                        <span style={{ fontSize: '0.72rem', color: 'var(--sa-accent-hover, #B48F27)', fontWeight: 800, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          /{r.slug}
                        </span>
                      </div>
                    </button>
                    <div style={{ flexShrink: 0 }}>
                      <StatusBadge status={getTenantStatus(r)} type={r.subscription_type} active={r.active} />
                    </div>
                  </div>

                  {/* 2. SaaS Badges Row */}
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ background: isVip ? '#F3E8FF' : '#FEF3C7', color: isVip ? '#7E22CE' : '#B45309', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 900 }}>
                      👑 {formatTenantPlanDisplay(r).fullDisplay}
                    </span>

                    <span style={{ background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <span>{bizMeta.icon}</span> {(bizMeta.label || 'Restaurant').replace(/\s*\(.*\)/, '')}
                    </span>

                    {(String(r.billing_cycle || '').toLowerCase() === 'yearly') && (
                      <span style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
                        📅 Yearly {String(r.mandate_status || '').toLowerCase() === 'one_time' ? 'One-Time' : ''}
                      </span>
                    )}

                    {(r.custom_domain_enabled === true || r.custom_domain_enabled === 1 || r.custom_domain_enabled === '1' || String(r.custom_domain_enabled || '').trim().toLowerCase() === 'true') && (
                      <span style={{ background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        🌐 {r.custom_domain ? r.custom_domain : 'Custom Domain ON'}
                      </span>
                    )}

                    <span 
                      style={{ 
                        background: isExpired ? '#FEE2E2' : '#F1F5F9', 
                        color: isExpired ? '#DC2626' : '#475569', 
                        padding: '2px 7px', 
                        borderRadius: '6px', 
                        fontSize: '0.66rem', 
                        fontWeight: 800 
                      }}
                      title={(r.access_until || r.plan_expires_at) ? `Access until: ${parseSaDateSafe(r.access_until || r.plan_expires_at)?.toLocaleDateString('en-IN') || 'Active'}` : undefined}
                    >
                      {isLifetime 
                        ? '♾️ Lifetime' 
                        : daysLeft !== null 
                          ? (isExpired ? 'Expired' : `${daysLeft}d left`) 
                          : (r.access_until || r.plan_expires_at) 
                            ? (parseSaDateSafe(r.access_until || r.plan_expires_at)?.toLocaleDateString('en-IN') || 'Active')
                            : 'Active'}
                    </span>

                    <span style={{ background: '#F3E8FF', color: '#7E22CE', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800 }}>
                      📲 {r.scan_count || 0} scans
                      {Number(r.today_scans || 0) > 0 && ` (+${r.today_scans} today)`}
                    </span>

                    <span style={{ background: '#F1F5F9', color: '#334155', padding: '2px 7px', borderRadius: '6px', fontSize: '0.66rem', fontWeight: 800 }}>
                      {r.service_model === 'cinema' || r.business_type === 'cinema_theatre'
                        ? `🎬 ${r.total_screens ?? 0} screens · ${r.total_seats ?? 0} seats`
                        : r.service_model === 'hotel' || r.business_type === 'hotel_resort'
                          ? `🏨 ${r.total_rooms ?? 0} rooms`
                          : r.service_model === 'counter'
                            ? `🖥️ ${r.total_tables ?? 0} counters`
                            : `🍽️ ${r.total_tables ?? 0} tables`}
                    </span>

                    <span style={{
                      background: (r.counter_ordering_enabled === 1 || r.counter_ordering_enabled === true || r.counter_ordering_enabled === '1' || String(r.counter_ordering_enabled || '').toLowerCase() === 'true') ? '#DCFCE7' : '#F1F5F9',
                      color: (r.counter_ordering_enabled === 1 || r.counter_ordering_enabled === true || r.counter_ordering_enabled === '1' || String(r.counter_ordering_enabled || '').toLowerCase() === 'true') ? '#166534' : '#64748B',
                      border: (r.counter_ordering_enabled === 1 || r.counter_ordering_enabled === true || r.counter_ordering_enabled === '1' || String(r.counter_ordering_enabled || '').toLowerCase() === 'true') ? '1px solid #86EFAC' : '1px solid #E2E8F0',
                      padding: '2px 7px',
                      borderRadius: '6px',
                      fontSize: '0.66rem',
                      fontWeight: 800
                    }}>
                      {(r.counter_ordering_enabled === 1 || r.counter_ordering_enabled === true || r.counter_ordering_enabled === '1' || String(r.counter_ordering_enabled || '').toLowerCase() === 'true')
                        ? '⚡ Counter QR: ON'
                        : '🔒 Counter QR: OFF'}
                    </span>
                  </div>

                  {/* 3. Owner Contact Compact Box */}
                  <div style={{
                    background: 'var(--sa-surface-subtle)',
                    borderRadius: 'var(--sa-radius-md)',
                    padding: '8px 10px',
                    fontSize: '0.74rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    border: '1px solid var(--sa-border)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>👤 Owner:</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                        <strong style={{ fontFamily: 'monospace', color: 'var(--sa-text-main)', overflowWrap: 'anywhere' }}>{r.owner_username || 'admin'}</strong>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(r.owner_username || 'admin');
                            setCopiedId(r.id + '-user');
                            setTimeout(() => setCopiedId(null), 2000);
                          }}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                          title="Copy Username"
                        >
                          {copiedId === r.id + '-user' ? <Check size={11} color="#166534" /> : <Copy size={11} color="#64748B" />}
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>📞 Phone:</span>
                      {r.phone || r.whatsapp_number ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <strong style={{ color: 'var(--sa-text-main)', fontWeight: 800 }}>{r.phone || r.whatsapp_number}</strong>
                          <a
                            href={`https://wa.me/${(r.phone || r.whatsapp_number || '').replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ background: '#22C55E', color: '#FFFFFF', padding: '1px 5px', borderRadius: '4px', fontSize: '0.65rem', fontWeight: 900, textDecoration: 'none' }}
                          >
                            💬 Chat
                          </a>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--sa-text-muted)' }}>Not Provided</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                      <span style={{ color: 'var(--sa-text-muted)', fontWeight: 700 }}>✉️ Email:</span>
                      <span style={{ color: r.owner_email ? 'var(--sa-text-main)' : 'var(--sa-text-muted)', fontSize: '0.72rem', minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word', textAlign: 'right' }}>
                        {r.owner_email || 'Email not added'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 4. Actions Footer: EXACTLY [ 🔍 360° Profile ] [ 👑 Manage Menu ] [ ••• More ] */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', borderTop: '1px solid var(--sa-border)', paddingTop: '10px', alignItems: 'center', position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedTenant360(r)}
                    className="sa-btn sa-btn-secondary sa-btn-sm"
                    style={{ fontWeight: 800, fontSize: '0.75rem', padding: '7px 10px', flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                    title="Open complete 360-degree Shop Profile"
                  >
                    <Search size={13} /> 360° Profile
                  </button>
                  {(() => {
                    const waUrl = getSmartWhatsAppFollowUpUrl(r);
                    return waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sa-btn sa-btn-sm"
                        style={{ fontWeight: 800, fontSize: '0.75rem', padding: '7px 10px', background: '#DCFCE7', color: '#15803D', border: '1px solid #86EFAC', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        title="1-Click Smart WhatsApp Follow-Up"
                      >
                        💬 WhatsApp
                      </a>
                    ) : null;
                  })()}

                  <button
                    type="button"
                    onClick={() => handleImpersonate(r.id, r.name)}
                    className="sa-btn sa-btn-sm"
                    style={{ background: 'linear-gradient(135deg, #0A2315 0%, #164E2A 100%)', color: '#FFD700', border: '1px solid #D4AF37', fontWeight: 900, fontSize: '0.75rem', padding: '7px 12px', flex: '1.2 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                    title="1-Click Log In as Business Owner"
                  >
                    <Crown size={13} color="#FFD700" /> {
                      (r.service_model === 'cinema' || r.business_type === 'cinema_theatre')
                        ? 'Manage Concessions'
                        : (r.service_model === 'hotel' || r.business_type === 'hotel_resort')
                          ? 'In-Room Dining'
                          : 'Manage Menu'
                    }
                  </button>

                  {/* ••• More Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedMoreResto(r);
                    }}
                    className="sa-btn sa-btn-secondary sa-btn-sm"
                    style={{ padding: '7px 11px', fontWeight: 900, minWidth: '38px', borderRadius: '10px' }}
                    title="More Shop Actions"
                  >
                    •••
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );


  return (
    <div className="sa-dashboard-container">
      {/* 🧭 DESKTOP & TABLET COLLAPSIBLE SIDEBAR */}
      <Sidebar
        activeView={activeView}
        setActiveView={(v) => {
          setActiveView(v);
          setShowMobileMoreDrawer(false);
        }}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        onLogout={onLogout}
        logoUrl={paymentKeys.platform_logo_url}
        onOpenSupport={() => setShowWhatsappModal(true)}
        onOpenBroadcast={() => handleOpenBroadcastModal()}
        badgeCounts={{ tickets: openTicketsCount }}
      />

      {/* 🖥️ MAIN CANVAS AREA */}
      <div className="sa-main-canvas">
        {/* 🔝 COMPACT TOP HEADER */}
        <Header
          username={username}
          activeView={activeView}
          onToggleMobileMenu={() => setShowMobileMoreDrawer(true)}
          onOpenBroadcast={() => handleOpenBroadcastModal()}
          onLogout={onLogout}
          logoUrl={paymentKeys.platform_logo_url}
          dbStats={dbStats}
          alerts={{
            tickets: openTicketsCount,
            failed: restaurants.filter(r => matchesStatusFilter(r, 'failed')).length,
            expiring: restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length,
            pending: 0,
            total: (openTicketsCount || 0) +
              restaurants.filter(r => matchesStatusFilter(r, 'failed')).length +
              restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length
          }}
          onNavigate={(view, statusFilterVal) => {
            setActiveView(view);
            if (statusFilterVal) {
              setStatusFilter(statusFilterVal);
              setIndustryFilter('all');
              setSearchQuery('');
            }
          }}
        />

        {/* 📄 MAIN CONTENT BODY */}
        <main className="sa-content-body">
          {/* ========================================================================= */}
          {/* VIEW 1: OVERVIEW (KPIs + PENDING APPROVALS + DIRECTORY)                   */}
          {/* ========================================================================= */}
                    {/* ========================================================================= */}
          {/* VIEW 1: SUPER ADMIN 2.2 RESPONSIVE PREMIUM OVERVIEW                       */}
          {/* ========================================================================= */}
          {activeView === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* 👑 1. VIEW HEADER */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 900, color: 'var(--sa-text-main)', margin: '0 0 2px 0', letterSpacing: '-0.02em' }}>
                    Overview
                  </h2>
                  <span style={{ fontSize: '0.76rem', color: 'var(--sa-text-muted)', fontWeight: 600 }}>
                    Platform health, revenue and tenant activity at a glance.
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="sa-btn sa-btn-accent sa-btn-sm"
                    style={{ fontWeight: 900, display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Plus size={15} /> Add Business
                  </button>
                  <button
                    onClick={async () => {
                      setLoading(true);
                      await Promise.all([
                        loadData(),
                        loadOperationsTelemetry(),
                        loadTicketCount(),
                        loadAuditData()
                      ]);
                      setLoading(false);
                    }}
                    className="sa-btn sa-btn-secondary sa-btn-sm"
                    style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                    title="Refresh live metrics, telemetry & ticket counts"
                  >
                    <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
                  </button>
                </div>
              </div>

              {/* 👑 2. TOP 5 PRIMARY KPI HERO ROW (WHITE CARDS WITH SEMANTIC ICONS & TRENDS) */}
              <div className="sa-stats-grid-5">
                {/* KPI 1: Paid MRR (Authoritative Recurring Run-Rate) */}
                <KpiCard
                  label="Paid MRR"
                  value={`₹${paidMrr.toLocaleString()}`}
                  icon={DollarSign}
                  color="#D97706"
                  iconBg="#FEF3C7"
                  subtitle={`${paidTenants.length} Paid Subscribers`}
                  isPrimary={true}
                  badge="RUN-RATE"
                  onClick={() => setActiveView('billing')}
                />

                {/* KPI 2: Active Paid */}
                <KpiCard
                  label="Active Paid"
                  value={paidTenants.length}
                  icon={Users}
                  color="#15803D"
                  iconBg="#DCFCE7"
                  subtitle="Tenants"
                  onClick={() => { setActiveView('tenants'); setStatusFilter('active'); setIndustryFilter('all'); setSearchQuery(''); }}
                />

                {/* KPI 3: Free Trial */}
                <KpiCard
                  label="Free Trial"
                  value={restaurants.filter(r => matchesStatusFilter(r, 'trial')).length}
                  icon={Calendar}
                  color="#2563EB"
                  iconBg="#EFF6FF"
                  subtitle="Tenants"
                  onClick={() => { setActiveView('tenants'); setStatusFilter('trial'); setIndustryFilter('all'); setSearchQuery(''); }}
                />

                {/* KPI 4: Past Due */}
                <KpiCard
                  label="Past Due"
                  value={restaurants.filter(r => matchesStatusFilter(r, 'failed')).length}
                  icon={CreditCard}
                  color="#EA580C"
                  iconBg="#FFF7ED"
                  subtitle="Tenants"
                  onClick={() => { setActiveView('tenants'); setStatusFilter('failed'); setIndustryFilter('all'); setSearchQuery(''); }}
                />

                {/* KPI 5: Total Tenants */}
                <KpiCard
                  label="Total Tenants"
                  value={restaurants.length}
                  icon={Store}
                  color="#0D9488"
                  iconBg="#F0FDFA"
                  subtitle="All Accounts"
                  onClick={() => { setActiveView('tenants'); setStatusFilter('all'); setIndustryFilter('all'); setSearchQuery(''); }}
                />
              </div>

              {/* 🏢 CANONICAL CATEGORY DISTRIBUTION SUMMARY */}
              {(() => {
                const categoryCounts = {
                  dine_in: 0,
                  hotel: 0,
                  cinema: 0
                };

                restaurants.forEach((tenant) => {
                  const serviceModel = resolveBusinessProfile(tenant).service_model || 'dine_in';
                  if (serviceModel === 'hotel') {
                    categoryCounts.hotel += 1;
                  } else if (serviceModel === 'cinema') {
                    categoryCounts.cinema += 1;
                  } else {
                    categoryCounts.dine_in += 1;
                  }
                });

                const categories = [
                  { id: 'dine_in', emoji: '🍽️', label: 'Dine-In', count: categoryCounts.dine_in },
                  { id: 'hotel', emoji: '🏨', label: 'Hotel', count: categoryCounts.hotel },
                  { id: 'cinema', emoji: '🎬', label: 'Cinema', count: categoryCounts.cinema }
                ];

                return (
                  <div className="sa-category-mix-container">
                    <div className="sa-category-mix-header">
                      <div className="sa-category-mix-tag">
                        TENANT BUSINESS MIX
                      </div>
                      <div className="sa-category-mix-title">
                        Category Distribution
                      </div>
                    </div>

                    <div className="sa-category-mix-grid">
                      {categories.map(cat => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setActiveView('tenants');
                            setStatusFilter('all');
                            setSearchQuery('');
                            if (cat.id === 'hotel') setIndustryFilter('hotels');
                            else if (cat.id === 'cinema') setIndustryFilter('cinemas');
                            else setIndustryFilter('restaurants');
                          }}
                          className="sa-category-mix-card"
                          style={{ width: '100%', textAlign: 'left', border: '1px solid var(--sa-border)' }}
                          title={`View ${cat.label}s in directory`}
                        >
                          <div className="sa-category-mix-card-left">
                            <span className="sa-category-mix-emoji">{cat.emoji}</span>
                            <span className="sa-category-mix-label">{cat.label}</span>
                          </div>
                          <span className="sa-category-mix-count">
                            {cat.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* ⚠️ 3. TWO-COLUMN OPERATIONAL HUBS: NEEDS ATTENTION & PLATFORM HEALTH */}
              <div className="sa-dashboard-hubs-grid">
                {/* LEFT: NEEDS ATTENTION HUB */}
                <div className="sa-hub-card">
                  <div>
                    <div className="sa-hub-header">
                      <div className="sa-hub-title-box">
                        <div className="sa-hub-accent-bar sa-hub-accent-red" />
                        <h3 className="sa-hub-title">Needs Attention</h3>
                      </div>
                      <span className="sa-hub-subtitle">Operational Alerts</span>
                    </div>

                    {(() => {
                      const failedCount = restaurants.filter(r => matchesStatusFilter(r, 'failed')).length;
                      const autoRenewOffCount = restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length;
                      const expiringCount = restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length;
                      const suspendedAccountsCount = restaurants.filter(r => matchesStatusFilter(r, 'suspended')).length;
                      const zeroDishesCount = restaurants.filter(r => matchesStatusFilter(r, 'zero_dishes')).length;
                      const dormantPaidCount = restaurants.filter(r => matchesStatusFilter(r, 'dormant_paid')).length;

                      return (
                        <div className="sa-attention-list">
                          {/* Row 0: Open Support Tickets */}
                          <div className="sa-attention-row" style={{ opacity: openTicketsCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: openTicketsCount > 0 ? '#FEE2E2' : '#F1F5F9', color: openTicketsCount > 0 ? '#DC2626' : '#64748B' }}>
                                <MessageSquare size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: openTicketsCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Open Support Tickets</span>
                                <span className="sa-attention-count" style={{ color: openTicketsCount > 0 ? '#DC2626' : '#94A3B8', fontWeight: openTicketsCount > 0 ? 800 : 600 }}>
                                  {openTicketsCount} tickets
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveView('tickets')}
                              className="sa-attention-action-btn"
                              style={{ opacity: openTicketsCount === 0 ? 0.6 : 1 }}
                            >
                              Respond
                            </button>
                          </div>

                          {/* Row 1: Payment Failed */}
                          <div className="sa-attention-row" style={{ opacity: failedCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: failedCount > 0 ? '#FEE2E2' : '#F1F5F9', color: failedCount > 0 ? '#DC2626' : '#64748B' }}>
                                <CreditCard size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: failedCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Payment Failed</span>
                                <span className="sa-attention-count" style={{ color: failedCount > 0 ? '#DC2626' : '#94A3B8', fontWeight: failedCount > 0 ? 800 : 600 }}>
                                  {failedCount} tenants
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveView('tenants'); setStatusFilter('failed'); setIndustryFilter('all'); setSearchQuery(''); }}
                              className="sa-attention-action-btn"
                              style={{ opacity: failedCount === 0 ? 0.6 : 1 }}
                            >
                              Review
                            </button>
                          </div>

                          {/* Row 2: Auto-Renew Off */}
                          <div className="sa-attention-row" style={{ opacity: autoRenewOffCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: autoRenewOffCount > 0 ? '#FEF3C7' : '#F1F5F9', color: autoRenewOffCount > 0 ? '#D97706' : '#64748B' }}>
                                <RefreshCw size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: autoRenewOffCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Auto-Renew Off</span>
                                <span className="sa-attention-count" style={{ color: autoRenewOffCount > 0 ? '#D97706' : '#94A3B8', fontWeight: autoRenewOffCount > 0 ? 800 : 600 }}>
                                  {autoRenewOffCount} tenants
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveView('billing')}
                              className="sa-attention-action-btn"
                              style={{ opacity: autoRenewOffCount === 0 ? 0.6 : 1 }}
                            >
                              Review
                            </button>
                          </div>

                          {/* Row 3: Expiring in 7 Days */}
                          <div className="sa-attention-row" style={{ opacity: expiringCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: expiringCount > 0 ? '#EFF6FF' : '#F1F5F9', color: expiringCount > 0 ? '#2563EB' : '#64748B' }}>
                                <Calendar size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: expiringCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Expiring in 7 Days</span>
                                <span className="sa-attention-count" style={{ color: expiringCount > 0 ? '#2563EB' : '#94A3B8', fontWeight: expiringCount > 0 ? 800 : 600 }}>
                                  {expiringCount} tenants
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveView('tenants'); setStatusFilter('expiring'); setIndustryFilter('all'); setSearchQuery(''); }}
                              className="sa-attention-action-btn"
                              style={{ opacity: expiringCount === 0 ? 0.6 : 1 }}
                            >
                              Review
                            </button>
                          </div>

                          {/* Row 4: Suspended Accounts */}
                          <div className="sa-attention-row" style={{ opacity: suspendedAccountsCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: suspendedAccountsCount > 0 ? '#FEF2F2' : '#F1F5F9', color: suspendedAccountsCount > 0 ? '#DC2626' : '#64748B' }}>
                                <UserCheck size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: suspendedAccountsCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Suspended Accounts</span>
                                <span className="sa-attention-count" style={{ color: suspendedAccountsCount > 0 ? '#DC2626' : '#94A3B8', fontWeight: suspendedAccountsCount > 0 ? 800 : 600 }}>
                                  {suspendedAccountsCount} accounts
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveView('tenants'); setStatusFilter('suspended'); setIndustryFilter('all'); setSearchQuery(''); }}
                              className="sa-attention-action-btn"
                              style={{ opacity: suspendedAccountsCount === 0 ? 0.6 : 1 }}
                            >
                              Review
                            </button>
                          </div>

                          {/* Row 5: Stuck Onboarding (0 Dishes Added) */}
                          <div className="sa-attention-row" style={{ opacity: zeroDishesCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: zeroDishesCount > 0 ? '#FEF3C7' : '#F1F5F9', color: zeroDishesCount > 0 ? '#D97706' : '#64748B' }}>
                                <Utensils size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: zeroDishesCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Stuck Onboarding (0 Dishes)</span>
                                <span className="sa-attention-count" style={{ color: zeroDishesCount > 0 ? '#D97706' : '#94A3B8', fontWeight: zeroDishesCount > 0 ? 800 : 600 }}>
                                  {zeroDishesCount} shops need menu help
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveView('tenants'); setStatusFilter('zero_dishes'); setIndustryFilter('all'); setSearchQuery(''); }}
                              className="sa-attention-action-btn"
                              style={{ opacity: zeroDishesCount === 0 ? 0.6 : 1 }}
                            >
                              Follow Up
                            </button>
                          </div>

                          {/* Row 6: Dormant Paid Shops (0 Orders in 10 Days) */}
                          <div className="sa-attention-row" style={{ opacity: dormantPaidCount === 0 ? 0.75 : 1 }}>
                            <div className="sa-attention-left">
                              <div className="sa-attention-icon-box" style={{ background: dormantPaidCount > 0 ? '#FFF7ED' : '#F1F5F9', color: dormantPaidCount > 0 ? '#EA580C' : '#64748B' }}>
                                <Activity size={14} />
                              </div>
                              <div className="sa-attention-info">
                                <span className="sa-attention-name" style={{ color: dormantPaidCount > 0 ? 'var(--sa-text-main)' : '#64748B' }}>Dormant Paid (0 Orders / 10d)</span>
                                <span className="sa-attention-count" style={{ color: dormantPaidCount > 0 ? '#EA580C' : '#94A3B8', fontWeight: dormantPaidCount > 0 ? 800 : 600 }}>
                                  {dormantPaidCount} churn-risk shops
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setActiveView('tenants'); setStatusFilter('dormant_paid'); setIndustryFilter('all'); setSearchQuery(''); }}
                              className="sa-attention-action-btn"
                              style={{ opacity: dormantPaidCount === 0 ? 0.6 : 1 }}
                            >
                              Prevent Churn
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveView('activity')}
                    className="sa-hub-footer-link"
                    style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                  >
                    View All Alerts ➔
                  </button>
                </div>

                {/* RIGHT: PLATFORM HEALTH HUB */}
                <div className="sa-hub-card">
                  <div>
                    <div className="sa-hub-header">
                      <div className="sa-hub-title-box">
                        <div className="sa-hub-accent-bar sa-hub-accent-green" />
                        <h3 className="sa-hub-title">Platform Health</h3>
                      </div>
                      <span className="sa-hub-subtitle">Telemetry</span>
                    </div>

                    {/* 2x2 Telemetry Grid */}
                    <div className="sa-telemetry-grid">
                      <div
                        className="sa-telemetry-card"
                        title={`Lifetime Cumulative Scans: ${(dbStats?.telemetry?.qr_scans_today?.total_all_time ?? totalScans).toLocaleString()} • Today: ${(dbStats?.telemetry?.qr_scans_today?.value ?? 0).toLocaleString()}`}
                      >
                        <div className="sa-telemetry-top">
                          <span className="sa-telemetry-label">QR Scans Activity</span>
                          <QrCode size={13} color="#7E22CE" />
                        </div>
                        <div className="sa-telemetry-val-box">
                          <span className="sa-telemetry-val" style={{ fontSize: '1.05rem', color: '#7E22CE' }}>
                            {(dbStats?.telemetry?.qr_scans_today?.total_all_time ?? totalScans).toLocaleString('en-IN')}
                          </span>
                          <span className="sa-telemetry-sub" style={{ color: Number(dbStats?.telemetry?.qr_scans_today?.value) > 0 ? '#16A34A' : '#94A3B8', fontWeight: 700 }}>
                            {dbStats?.telemetry?.qr_scans_today?.value !== null && dbStats?.telemetry?.qr_scans_today?.value !== undefined
                              ? `+${Number(dbStats.telemetry.qr_scans_today.value).toLocaleString('en-IN')} today`
                              : 'Platform all-time scans'}
                          </span>
                        </div>
                      </div>

                      <div
                        className="sa-telemetry-card"
                        title={`Total Dishes: ${(dbStats?.telemetry?.dishes_hosted?.value ?? totalDishes).toLocaleString()} dishes hosted across active tenant menus`}
                      >
                        <div className="sa-telemetry-top">
                          <span className="sa-telemetry-label">Dishes Hosted</span>
                          <Utensils size={13} color="#15803D" />
                        </div>
                        <div className="sa-telemetry-val-box">
                          <span className="sa-telemetry-val">
                            {(dbStats?.telemetry?.dishes_hosted?.value ?? totalDishes).toLocaleString()}
                          </span>
                          <span className="sa-telemetry-sub">
                            Active in menus
                          </span>
                        </div>
                      </div>

                      <div
                        className="sa-telemetry-card"
                        title={`Active Dining Sessions: ${(dbStats?.telemetry?.active_sessions?.value ?? 0).toLocaleString()} open table sessions (${(dbStats?.telemetry?.active_sessions?.active_orders_count ?? 0).toLocaleString()} active orders)`}
                      >
                        <div className="sa-telemetry-top">
                          <span className="sa-telemetry-label">Active Sessions</span>
                          <Activity size={13} color="#2563EB" />
                        </div>
                        <div className="sa-telemetry-val-box">
                          <span className="sa-telemetry-val">
                            {(dbStats?.telemetry?.active_sessions?.value ?? 0).toLocaleString()}
                          </span>
                          <span className="sa-telemetry-sub">
                            Live dining now
                          </span>
                        </div>
                      </div>

                      <div
                        className="sa-telemetry-card"
                        title={`Database Size: ${dbStats?.storage?.database_size_pretty || dbStats?.database?.total_size || '12.9 MB'} | Stored Media: ${dbStats?.storage?.stored_images_count ?? 5} assets (Cloudflare R2 active, unmetered)`}
                      >
                        <div className="sa-telemetry-top">
                          <span className="sa-telemetry-label">Storage Used</span>
                          <Database size={13} color="#475569" />
                        </div>
                        <div className="sa-telemetry-val-box">
                          <span className="sa-telemetry-val" style={{ fontSize: '1.05rem' }}>
                            {dbStats?.storage?.database_size_pretty || dbStats?.database?.total_size || (dbStats ? 'Serverless Pool' : 'Measuring...')}
                          </span>
                          <span className="sa-telemetry-sub" style={{ fontSize: '0.64rem' }}>
                            DB • R2 unmetered
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4-Item System Health Strip */}
                  <div className="sa-health-strip">
                    <div
                      className="sa-health-chip"
                      title={`Neon PostgreSQL: ${dbStats?.database?.status || 'Unknown'} (${dbStats?.database?.ping_ms || 0}ms latency)`}
                    >
                      <span className="sa-health-chip-name">Database</span>
                      <span className="sa-health-chip-status">
                        <span className={`sa-live-dot ${dbStats?.database?.status === 'CONNECTED' ? 'active' : (dbStats ? 'danger' : 'muted')}`} />
                        {dbStats?.database?.status === 'CONNECTED' ? (dbStats?.database?.ping_ms ? `Healthy (${dbStats.database.ping_ms}ms)` : 'Healthy') : (dbStats ? 'Degraded' : 'Unknown')}
                      </span>
                    </div>

                    <div
                      className="sa-health-chip"
                      title="Express API Server / Telemetry Gateway"
                    >
                      <span className="sa-health-chip-name">API Gateway</span>
                      <span className="sa-health-chip-status">
                        <span className={`sa-live-dot ${dbStats?.success ? 'active' : (dbStats ? 'danger' : 'muted')}`} />
                        {dbStats?.success ? 'Operational' : (dbStats ? 'Degraded' : 'Unknown')}
                      </span>
                    </div>

                    <div
                      className="sa-health-chip"
                      title={`Cashfree Payment Gateway: ${(paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? 'Credentials Configured (Sandbox)' : 'Unconfigured'}`}
                    >
                      <span className="sa-health-chip-name">Cashfree</span>
                      <span className="sa-health-chip-status">
                        <span className={`sa-live-dot ${(paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? 'active' : 'muted'}`} />
                        {(paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? 'Configured' : 'Unconfigured'}
                      </span>
                    </div>

                    <div
                      className="sa-health-chip"
                      title="Automated Compaction & Order Purge Schedulers"
                    >
                      <span className="sa-health-chip-name">Cron Jobs</span>
                      <span className="sa-health-chip-status">
                        <span className={`sa-live-dot ${dbStats?.services?.subscription_cron?.status === 'SCHEDULED' ? 'active' : 'muted'}`} />
                        {dbStats?.services?.subscription_cron?.status === 'SCHEDULED' ? 'Scheduled' : 'Unknown'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 📋 4. RECENT TENANT ACTIVITY CARD & TABLE */}
              <div className="sa-recent-activity-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 900, color: 'var(--sa-text-main)' }}>
                      Recent Tenant Activity
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveView('activity')}
                    style={{ background: 'none', border: 'none', padding: 0, fontSize: '0.74rem', color: '#DC2626', fontWeight: 800, cursor: 'pointer' }}
                  >
                    View All Activity ➔
                  </button>
                </div>

                {/* Desktop/Tablet 6-Column Data Table */}
                <div className="sa-activity-desktop-table sa-responsive-table">
                  <table className="sa-table">
                    <thead>
                      <tr>
                        <th>TIME</th>
                        <th>TENANT</th>
                        <th>OWNER</th>
                        <th>EVENT</th>
                        <th>DETAILS</th>
                        <th style={{ textAlign: 'right' }}>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.isArray(auditLogs) && auditLogs.length > 0 ? (
                        auditLogs.slice(0, 5).map((log) => {
                          const tenantObj = restaurants.find(r => r.id === log.restaurant_id);
                          const tenantName = tenantObj?.name || log.restaurant_name || (log.actor_role === 'superadmin' ? 'Master Super Admin' : 'Platform System');
                          const tenantLogo = tenantObj?.logo || log.restaurant_logo;
                          const ownerName = tenantObj?.owner_username || tenantObj?.owner_name || (log.actor_role === 'superadmin' ? 'Super Admin' : 'System');
                          const ownerSub = tenantObj?.owner_email || (log.actor_role === 'superadmin' ? 'admin@touchqr.in' : 'system@touchqr.in');
                          const ev = getEventTaxonomy(log.action);
                          const dateFormatted = parseSaDateSafe(log.created_at)?.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) || 'Just now';

                          return (
                            <tr key={log.id}>
                              <td style={{ fontSize: '0.74rem', color: 'var(--sa-text-muted)', whiteSpace: 'nowrap' }}>
                                {dateFormatted}
                              </td>
                              <td>
                                <div
                                  onClick={() => tenantObj && setSelectedTenant360(tenantObj)}
                                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: tenantObj ? 'pointer' : 'default' }}
                                  title={tenantObj ? "Click to open Tenant 360° Profile" : tenantName}
                                >
                                  {tenantLogo ? (
                                    <img
                                      src={getRestaurantLogoUrl(tenantLogo)}
                                      alt={tenantName}
                                      onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                                      style={{ width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover', border: '1px solid #D4AF37' }}
                                    />
                                  ) : (
                                    <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 900, color: '#475569', border: '1px solid var(--sa-border)' }}>
                                      {tenantName.charAt(0)}
                                    </div>
                                  )}
                                  <strong style={{ fontSize: '0.82rem', color: 'var(--sa-text-main)' }}>{tenantName}</strong>
                                </div>
                              </td>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column' }}>
                                  <span style={{ fontWeight: 800, fontSize: '0.76rem', color: 'var(--sa-text-main)' }}>
                                    {ownerName}
                                  </span>
                                  <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)' }}>
                                    {ownerSub}
                                  </span>
                                </div>
                              </td>
                              <td>
                                <span style={{
                                  fontSize: '0.66rem',
                                  fontWeight: 900,
                                  background: ev.bg,
                                  color: ev.color,
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  letterSpacing: '0.04em'
                                }}>
                                  {ev.label}
                                </span>
                              </td>
                              <td style={{ fontSize: '0.76rem', color: 'var(--sa-text-main)', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={log.details || log.action}>
                                {log.details || log.action}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {tenantObj ? (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedTenant360(tenantObj)}
                                    className="sa-btn sa-btn-secondary sa-btn-sm"
                                    style={{ padding: '3px 8px', fontSize: '0.70rem', fontWeight: 800 }}
                                  >
                                    View
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setActiveView('activity')}
                                    className="sa-btn sa-btn-secondary sa-btn-sm"
                                    style={{ padding: '3px 8px', fontSize: '0.70rem', fontWeight: 800 }}
                                  >
                                    Logs
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--sa-text-muted)', fontSize: '0.82rem' }}>
                            No recent tenant activity logged
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Adaptable Event Cards List */}
                <div className="sa-activity-mobile-list">
                  {Array.isArray(auditLogs) && auditLogs.length > 0 ? (
                    auditLogs.slice(0, 5).map((log) => {
                      const tenantObj = restaurants.find(r => r.id === log.restaurant_id);
                      const tenantName = tenantObj?.name || log.restaurant_name || (log.actor_role === 'superadmin' ? 'Master Super Admin' : 'Platform System');
                      const tenantLogo = tenantObj?.logo || log.restaurant_logo;
                      const ev = getEventTaxonomy(log.action);
                      const timeStr = parseSaDateSafe(log.created_at)?.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) || 'Just now';

                      return (
                        <div
                          key={log.id}
                          className="sa-activity-mobile-item"
                          onClick={() => tenantObj ? setSelectedTenant360(tenantObj) : setActiveView('activity')}
                        >
                          <div className="sa-activity-mobile-left">
                            {tenantLogo ? (
                              <img
                                src={getRestaurantLogoUrl(tenantLogo)}
                                alt={tenantName}
                                onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                                className="sa-activity-mobile-logo"
                              />
                            ) : (
                              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 900, color: '#475569', flexShrink: 0, border: '1px solid var(--sa-border)' }}>
                                {tenantName.charAt(0)}
                              </div>
                            )}
                            <div className="sa-activity-mobile-details">
                              <span className="sa-activity-mobile-name">{tenantName}</span>
                              <span className="sa-activity-mobile-time" title={log.details || log.action}>
                                {timeStr} • {log.action || 'System Event'}
                              </span>
                            </div>
                          </div>
                          <span style={{
                            fontSize: '0.64rem',
                            fontWeight: 900,
                            background: ev.bg,
                            color: ev.color,
                            padding: '2px 5px',
                            borderRadius: '4px',
                            flexShrink: 0
                          }}>
                            {ev.label}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ textAlign: 'center', padding: '16px', color: 'var(--sa-text-muted)', fontSize: '0.78rem' }}>
                      No recent tenant activity logged
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 2: TENANTS DIRECTORY                                                 */}
          {/* ========================================================================= */}
          {activeView === 'tenants' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {renderDirectorySection()}
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 3: BILLING & SUBSCRIPTIONS                                           */}
          {/* ========================================================================= */}
          {activeView === 'billing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* 💳 1. VIEW HEADER (USING SHARED SectionHeader) */}
              <SectionHeader
                title="💳 Billing & Subscription Center"
                subtitle="Monitor subscriptions, renewals, failed payments and cancellations."
                actions={
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '6px',
                      padding: '4px 10px', borderRadius: 'var(--sa-radius-full)',
                      background: (paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                      border: `1px solid ${(paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? '#10B981' : '#EF4444'}`,
                      fontSize: '0.72rem', fontWeight: 800,
                      color: (paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? '#065F46' : '#991B1B'
                    }}>
                      <span className={`sa-live-dot ${(paymentKeys?.cashfree_app_id || dbStats?.services?.cashfree?.configured) ? 'active' : 'muted'}`} />
                      <span>Cashfree: {((paymentKeys?._runtime_cashfree_env || paymentKeys?.cashfree_env || 'sandbox')).toUpperCase()}</span>
                    </div>

                    <button
                      type="button"
                      onClick={handleExportBillingCsv}
                      className="sa-btn sa-btn-secondary sa-btn-sm"
                      title="Export Billing Ledger as CSV"
                      style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
                    >
                      <Download size={14} /> Export CSV
                    </button>

                    <button
                      type="button"
                      onClick={loadData}
                      className="sa-btn sa-btn-secondary sa-btn-sm"
                      title="Refresh live metrics"
                    >
                      <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
                    </button>
                  </div>
                }
              />

              {/* 📊 2. FINANCIAL KPI HERO ROW (USING SHARED KpiCard) */}
              <div className="sa-stats-grid">
                {/* KPI 1: Paid MRR */}
                <div style={{ outline: statusFilter === 'active' ? '2.5px solid var(--sa-primary)' : 'none', borderRadius: 'var(--sa-radius-lg)', cursor: 'pointer', transition: 'outline 0.15s ease' }}>
                  <KpiCard
                    label="Paid MRR"
                    value={`₹${paidMrr.toLocaleString()}`}
                    icon={DollarSign}
                    color="var(--sa-accent)"
                    badge="ACTIVE PAID"
                    subtitle={`${paidTenants.length} Paid Subscribers`}
                    onClick={() => setStatusFilter(prev => prev === 'active' ? 'all' : 'active')}
                  />
                </div>

                {/* KPI 2: Active Paid */}
                <div style={{ outline: statusFilter === 'active' ? '2.5px solid var(--sa-primary)' : 'none', borderRadius: 'var(--sa-radius-lg)', cursor: 'pointer', transition: 'outline 0.15s ease' }}>
                  <KpiCard
                    label="Active Paid"
                    value={paidTenants.length}
                    icon={CheckCircle}
                    color="#15803D"
                    onClick={() => setStatusFilter(prev => prev === 'active' ? 'all' : 'active')}
                    subtitle="Paid Accounts"
                  />
                </div>

                {/* KPI 3: Past Due / Failed */}
                <div style={{ outline: statusFilter === 'failed' ? '2.5px solid #B45309' : 'none', borderRadius: 'var(--sa-radius-lg)', cursor: 'pointer', transition: 'outline 0.15s ease' }}>
                  <KpiCard
                    label="Past Due / Failed"
                    value={restaurants.filter(r => matchesStatusFilter(r, 'failed')).length}
                    icon={CreditCard}
                    color="#B45309"
                    onClick={() => setStatusFilter(prev => prev === 'failed' ? 'all' : 'failed')}
                    subtitle="Needs Attention"
                  />
                </div>

                {/* KPI 4: Auto-Renew Off */}
                <div style={{ outline: statusFilter === 'autorenew_off' ? '2.5px solid #C2410C' : 'none', borderRadius: 'var(--sa-radius-lg)', cursor: 'pointer', transition: 'outline 0.15s ease' }}>
                  <KpiCard
                    label="Auto-Renew Off"
                    value={restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length}
                    icon={Clock}
                    color="#C2410C"
                    onClick={() => setStatusFilter(prev => prev === 'autorenew_off' ? 'all' : 'autorenew_off')}
                    subtitle="Churn Risk"
                  />
                </div>

                {/* KPI 5: Complimentary / VIP */}
                <div style={{ outline: statusFilter === 'vip' ? '2.5px solid #7E22CE' : 'none', borderRadius: 'var(--sa-radius-lg)', cursor: 'pointer', transition: 'outline 0.15s ease' }}>
                  <KpiCard
                    label="Complimentary VIP"
                    value={restaurants.filter(r => matchesStatusFilter(r, 'vip')).length}
                    icon={Sparkles}
                    color="#7E22CE"
                    onClick={() => setStatusFilter(prev => prev === 'vip' ? 'all' : 'vip')}
                    subtitle="Active Grants"
                  />
                </div>
              </div>

              {/* ⚠️ 3. BILLING ATTENTION HUB */}
              <div className="sa-table-container" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Shield size={18} />
                    </div>
                    <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 900, color: 'var(--sa-text-main)' }}>
                      ⚠️ Billing Attention Required
                    </h3>
                  </div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', fontWeight: 700 }}>
                    Actionable subscription events
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {/* Row 1: Payment Failures */}
                  {restaurants.filter(r => matchesStatusFilter(r, 'failed')).length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 14px', background: '#FEF2F2', borderRadius: '12px', border: '1px solid #FCA5A5' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 200px' }}>
                        <span style={{ background: '#DC2626', color: '#FFF', padding: '2px 6px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: 900, flexShrink: 0 }}>CRITICAL</span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#991B1B' }}>
                          {restaurants.filter(r => matchesStatusFilter(r, 'failed')).length} Payment Failed / Past Due Accounts
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('failed')}
                        className="sa-btn sa-btn-secondary sa-btn-sm"
                        style={{ flexShrink: 0 }}
                      >
                        Resolve ➔
                      </button>
                    </div>
                  )}

                  {/* Row 2: Auto-Renew Off */}
                  {restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 14px', background: '#FFFBEB', borderRadius: '12px', border: '1px solid #FCD34D' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 200px' }}>
                        <span style={{ background: '#D97706', color: '#FFF', padding: '2px 6px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: 900, flexShrink: 0 }}>CANCEL PENDING</span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#92400E' }}>
                          {restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length} Accounts with Auto-Renew Disabled
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('autorenew_off')}
                        className="sa-btn sa-btn-secondary sa-btn-sm"
                        style={{ flexShrink: 0 }}
                      >
                        View ➔
                      </button>
                    </div>
                  )}

                  {/* Row 3: Expiring Within 7 Days */}
                  {restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 14px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 200px' }}>
                        <span style={{ background: '#64748B', color: '#FFF', padding: '2px 6px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: 900, flexShrink: 0 }}>EXPIRING</span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#334155' }}>
                          {restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length} Subscriptions Expiring in &le; 7 Days
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('expiring')}
                        className="sa-btn sa-btn-secondary sa-btn-sm"
                        style={{ flexShrink: 0 }}
                      >
                        View ➔
                      </button>
                    </div>
                  )}

                  {/* Row 4: Scheduled Plan Changes */}
                  {restaurants.filter(r => matchesStatusFilter(r, 'scheduled')).length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 14px', background: '#EFF6FF', borderRadius: '12px', border: '1px solid #BFDBFE' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 200px' }}>
                        <span style={{ background: '#2563EB', color: '#FFF', padding: '2px 6px', borderRadius: '4px', fontSize: '0.68rem', fontWeight: 900, flexShrink: 0 }}>PLAN SWITCH</span>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1E40AF' }}>
                          {restaurants.filter(r => matchesStatusFilter(r, 'scheduled')).length} Scheduled Plan Changes at Next Billing Boundary
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('scheduled')}
                        className="sa-btn sa-btn-secondary sa-btn-sm"
                        style={{ flexShrink: 0 }}
                      >
                        View ➔
                      </button>
                    </div>
                  )}

                  {/* All Clear State */}
                  {restaurants.filter(r => matchesStatusFilter(r, 'failed')).length === 0 &&
                   restaurants.filter(r => matchesStatusFilter(r, 'autorenew_off')).length === 0 &&
                   restaurants.filter(r => matchesStatusFilter(r, 'expiring')).length === 0 &&
                   restaurants.filter(r => matchesStatusFilter(r, 'scheduled')).length === 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '14px', background: '#F0FDF4', borderRadius: '12px', border: '1px solid #86EFAC' }}>
                      <CheckCircle size={20} color="#16A34A" />
                      <div>
                        <strong style={{ fontSize: '0.84rem', color: '#15803D', display: 'block' }}>All Subscriptions Operational</strong>
                        <span style={{ fontSize: '0.74rem', color: '#166534' }}>Zero payment failures or pending churn cancellations.</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 🛠️ 4. BILLING TOOLBAR (SEARCH + ACTIVE SUMMARY) */}
              <div className="sa-directory-controls">
                {/* Search Bar */}
                <div style={{ position: 'relative', width: '100%', maxWidth: '340px', minHeight: '42px' }}>
                  <Search size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--sa-text-muted)', pointerEvents: 'none' }} />
                  <input
                    type="text"
                    placeholder="Search shop, owner, phone, email..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="sa-input sa-search-input-field"
                    style={{
                      paddingLeft: '34px',
                      paddingRight: searchQuery ? '42px' : '12px',
                      minHeight: '42px',
                      fontSize: '0.80rem',
                      borderRadius: 'var(--sa-radius-full)',
                      background: 'var(--sa-surface-subtle)',
                      width: '100%',
                      boxSizing: 'border-box'
                    }}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--sa-text-muted)', padding: '2px', minWidth: '36px', minHeight: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  <span style={{ fontSize: '0.76rem', color: 'var(--sa-text-muted)', fontWeight: 700 }}>
                    Showing <strong style={{ color: 'var(--sa-text-main)' }}>{filteredAndSortedRestaurants.length}</strong> of {restaurants.length} accounts
                  </span>
                </div>
              </div>

              {/* 🏢 INDUSTRY CATEGORY FILTER STRIP */}
              <FilterPills
                pills={getIndustryFilterPills()}
                activeId={industryFilter}
                onChange={setIndustryFilter}
              />

              {/* 🏷️ 5. FILTER PILLS STRIP */}
              <FilterPills
                pills={getDirectoryFilterPills()}
                activeId={statusFilter}
                onChange={setStatusFilter}
              />

              {/* 📋 5. SUBSCRIPTIONS TABLE (USING SHARED DataTable / Table) */}
              {filteredAndSortedRestaurants.length === 0 ? (
                <EmptyState
                  icon={CreditCard}
                  title="No subscriptions match your criteria"
                  description="Try clearing your search query or switching status filters."
                  action={
                    <button
                      type="button"
                      onClick={() => { setSearchQuery(''); setStatusFilter('all'); setIndustryFilter('all'); }}
                      className="sa-btn sa-btn-secondary sa-btn-sm"
                    >
                      Clear Search & Filters
                    </button>
                  }
                />
              ) : (
                <div className="sa-table-container sa-responsive-table" style={{ background: '#FFFFFF', borderRadius: 'var(--sa-radius-lg)' }}>
                  <table className="sa-table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: '240px' }}>BUSINESS / OUTLET</th>
                        <th style={{ minWidth: '160px' }}>OWNER / CONTACT</th>
                        <th style={{ minWidth: '140px' }}>PLAN & BILLING</th>
                        <th style={{ minWidth: '110px' }}>STATUS</th>
                        <th style={{ minWidth: '110px' }}>AUTO-RENEW</th>
                        <th style={{ minWidth: '150px' }}>ACCESS UNTIL / RENEWAL</th>
                        <th style={{ minWidth: '90px', textAlign: 'right' }}>ACTION</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAndSortedRestaurants.map(r => {
                        const isVip = (r.is_vip !== undefined)
                          ? Boolean(r.is_vip)
                          : Boolean(
                              (r.is_complimentary || r.subscription_type === 'ADMIN_GRANTED' || r.mandate_status === 'admin_granted') &&
                              r.subscription_status !== 'expired' &&
                              r.subscription_status !== 'cancelled' &&
                              (r.access_until === 'Lifetime' || !r.access_until || (parseSaDateSafe(r.access_until)?.getTime() || 0) >= Date.now())
                            );

                        const isLifetime = isLifetimeVipTenant(r);
                        const daysLeft = getDaysRemaining(r.access_until || r.plan_expires_at);
                        const isExpired = (!isVip && daysLeft !== null && daysLeft <= 0) || r.subscription_status === 'expired';
                        const isOneTimePaid = String(r.mandate_status || '').toLowerCase() === 'one_time';
                        const isAutoRenewOff = isVip ? true : (!isOneTimePaid && (r.auto_renew === 0 || r.auto_renew === false)) || r.cancel_requested_at !== null;

                        return (
                          <tr key={r.id}>
                            <td style={{ minWidth: '240px', maxWidth: '280px' }}>
                              <button
                                type="button"
                                onClick={() => setSelectedTenant360(r)}
                                style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', width: '100%' }}
                                title={r.name}
                              >
                                <img
                                  src={getRestaurantLogoUrl(r.logo)}
                                  alt={r.name}
                                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                                  style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #D4AF37', flexShrink: 0 }}
                                />
                                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                                  <strong style={{ display: 'block', fontSize: '0.86rem', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</strong>
                                  <span style={{ fontSize: '0.7rem', color: 'var(--sa-accent-hover, #B48F27)', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>/{r.slug}</span>
                                </div>
                              </button>
                            </td>
                            <td style={{ minWidth: '160px', maxWidth: '190px' }}>
                              <div style={{ minWidth: 0, overflow: 'hidden' }}>
                                <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.78rem', display: 'block', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {r.owner_username || 'admin'}
                                </span>
                                <span style={{ fontSize: '0.7rem', color: 'var(--sa-text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {r.phone || r.owner_email || 'No contact'}
                                </span>
                              </div>
                            </td>
                            <td>
                              {(() => {
                                const planInfo = formatTenantPlanDisplay(r);
                                return (
                                  <>
                                    <span style={{ fontWeight: 800, color: isVip ? '#7E22CE' : 'var(--sa-primary)', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                      {planInfo.primaryLabel}
                                      {isVip && <span style={{ color: '#a855f7', fontWeight: 900 }}>★ VIP</span>}
                                    </span>
                                    <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)', display: 'block' }}>
                                      {planInfo.secondaryLabel}
                                    </span>
                                  </>
                                );
                              })()}
                              {r.scheduled_plan_key && (
                                <span style={{ background: '#EFF6FF', color: '#1E40AF', padding: '1px 5px', borderRadius: '4px', fontSize: '0.62rem', fontWeight: 800, display: 'inline-block', marginTop: '2px' }}>
                                  📋 Scheduled: {r.scheduled_plan_key.toUpperCase()}
                                </span>
                              )}
                            </td>
                            <td>
                              <StatusBadge status={getTenantStatus(r)} type={r.subscription_type} active={r.active} />
                            </td>
                            <td>
                              {isVip ? (
                                <span style={{
                                  padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.68rem', fontWeight: 800,
                                  background: '#F3F4F6', color: '#4B5563', border: '1px solid #E5E7EB'
                                }} title={r.has_underlying_paid_subscription && r.underlying_subscription_status === 'active' ? `Underlying Paid Auto-Renew: ${r.underlying_auto_renew ? 'ON' : 'OFF'}` : 'Complimentary VIP does not auto-renew'}>
                                  {r.has_underlying_paid_subscription && r.underlying_subscription_status === 'active' ? `OFF (Paid: ${r.underlying_auto_renew ? 'ON' : 'OFF'})` : 'OFF (N/A)'}
                                </span>
                              ) : isOneTimePaid ? (
                                <span style={{
                                  padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.68rem', fontWeight: 800,
                                  background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0'
                                }} title="One-time payment — no automatic bank debit">
                                  💳 One-Time
                                </span>
                              ) : (
                                <span style={{
                                  padding: '3px 8px', borderRadius: 'var(--sa-radius-full)', fontSize: '0.68rem', fontWeight: 800,
                                  background: isAutoRenewOff ? '#FEE2E2' : '#DCFCE7',
                                  color: isAutoRenewOff ? '#DC2626' : '#15803D'
                                }}>
                                  {isAutoRenewOff ? '❌ OFF' : '✅ ON'}
                                </span>
                              )}
                            </td>
                            <td style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                              {isLifetime
                                ? '♾️ Lifetime'
                                : (r.access_until && r.access_until !== 'Lifetime')
                                  ? (parseSaDateSafe(r.access_until)?.toLocaleDateString('en-IN') || 'Active')
                                  : (r.plan_expires_at && String(r.plan_expires_at).toLowerCase() !== 'lifetime')
                                    ? (parseSaDateSafe(r.plan_expires_at)?.toLocaleDateString('en-IN') || 'Active')
                                    : daysLeft !== null
                                      ? (isExpired ? 'Expired' : `${daysLeft}d left`)
                                      : 'Active'}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', alignItems: 'center' }}>
                                {(r.subscription_status === 'payment_failed' || r.subscription_status === 'past_due' || (daysLeft !== null && daysLeft <= 7 && !isVip)) && (
                                  <button
                                    type="button"
                                    onClick={() => handleBillingWhatsAppOutreach(r)}
                                    className="sa-btn sa-btn-sm"
                                    style={{
                                      padding: '4px 8px', fontSize: '0.70rem', fontWeight: 800,
                                      background: '#EAF4EE', color: '#047857', border: '1px solid #A7F3D0',
                                      display: 'flex', alignItems: 'center', gap: '4px'
                                    }}
                                    title="Send WhatsApp Billing / Renewal Reminder"
                                  >
                                    <MessageSquare size={13} />
                                    <span>Remind</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedTenant360(r)}
                                  className="sa-btn sa-btn-secondary sa-btn-sm"
                                  style={{ padding: '4px 9px', fontSize: '0.72rem', fontWeight: 800 }}
                                  title="Open complete 360-degree Shop Profile"
                                >
                                  🔍 360°
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedMoreResto(r);
                                  }}
                                  className="sa-btn sa-btn-secondary sa-btn-sm"
                                  style={{ padding: '4px 8px', fontSize: '0.72rem', fontWeight: 900 }}
                                  title="More Shop Actions"
                                >
                                  •••
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        

          <ErrorBoundary compact onReset={() => setActiveView('overview')}>
            <Suspense fallback={<SectionSkeleton />}>
          {/* ========================================================================= */}
          {/* VIEW 4: SAAS PLANS & FEATURE MATRIX                                       */}
          {/* ========================================================================= */}
          {activeView === 'plans' && (
            <SaaSPlansView 
              token={token} 
              restaurants={restaurants} 
              initialPlans={plansList} 
            />
          )}

          {activeView === 'coupons' && (
            <CouponsView token={token} />
          )}

          {/* ========================================================================= */}
          {/* VIEW 5: SYSTEM OPERATIONS & DB HEALTH                                     */}
          {/* ========================================================================= */}
          {activeView === 'operations' && (
            <OperationsView 
              token={token} 
              paymentKeys={paymentKeys} 
              setPaymentKeys={setPaymentKeys} 
            />
          )}

          {/* ========================================================================= */}
          {/* VIEW 6: PLATFORM AUDIT LOGS STREAM                                        */}
          {/* ========================================================================= */}
          {activeView === 'activity' && (
            <AuditLogsView 
              token={token}
              auditLogs={auditLogs} 
              loading={auditLoading} 
              error={auditError}
              pagination={auditPagination}
              stats={auditStats}
              onFetchLogs={(params, force) => loadAuditData(force, params)}
              onRefresh={(params) => (params ? loadAuditData(true, params) : loadAuditData(true))}
              restaurants={restaurants}
              setSelectedTenant360={setSelectedTenant360}
            />
          )}

                    {/* ========================================================================= */}
          {/* VIEW 7: SUPER ADMIN 2.2 SYSTEM & GATEWAY SETTINGS                         */}
          {/* ========================================================================= */}
          {activeView === 'settings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* ⚙️ 1. VIEW HEADER */}
              <SectionHeader
                title="⚙️ Configuration & Settings Center"
                subtitle="Manage platform master security, Cashfree payment gateway, branding and support touchpoints."
              />

              {/* ⚙️ 2. RESPONSIVE SETTINGS LAYOUT */}
              <div className="sa-settings-layout">
                {/* DESKTOP SIDEBAR / MOBILE HORIZONTAL PILL TABS */}
                <div className="sa-settings-sidebar">
                  {/* Desktop Category Nav List */}
                  <div className="sa-settings-nav-list sa-desktop-only">
                    {[
                      { id: 'security', label: 'Master Security', sub: 'Admin credentials & auth', icon: Lock },
                      { id: 'gateway', label: 'Cashfree Gateway', sub: 'API keys & environment', icon: Key },
                      { id: 'trial', label: 'Subscription & Trial', sub: 'Free trial days & terms', icon: Clock },
                      { id: 'branding', label: 'Platform Branding', sub: 'Logo & visual assets', icon: Image },
                      { id: 'support', label: 'Support Channels', sub: 'WhatsApp & helpdesk', icon: Phone },
                    ].map(tab => {
                      const isActive = secTab === tab.id;
                      const Icon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSecTab(tab.id)}
                          className={`sa-settings-nav-btn ${isActive ? 'active' : ''}`}
                        >
                          <div className="sa-settings-nav-icon-wrap">
                            <Icon size={16} />
                          </div>
                          <div className="sa-settings-nav-text">
                            <span className="sa-settings-nav-label">{tab.label}</span>
                            <span className="sa-settings-nav-sub">{tab.sub}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Mobile Compact Horizontal Tab Bar */}
                  <div className="sa-settings-mobile-tabs sa-mobile-only">
                    {[
                      { id: 'security', label: '🛡️ Security' },
                      { id: 'gateway', label: '💳 Gateway' },
                      { id: 'trial', label: '⏳ Trial Terms' },
                      { id: 'branding', label: '🖼️ Branding' },
                      { id: 'support', label: '📞 Support' },
                    ].map(tab => {
                      const isActive = secTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setSecTab(tab.id)}
                          className={`sa-settings-mobile-tab-btn ${isActive ? 'active' : ''}`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Diagnostics Status Card */}
                  <div className="sa-settings-diagnostics-card">
                    <div className="sa-settings-diagnostics-header">
                      <ShieldCheck size={16} color="#15803D" />
                      <span>System Security Status</span>
                    </div>
                    <div className="sa-settings-diagnostics-list">
                      {/* 1. SSL / HTTPS */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">🔒 HTTPS / TLS</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: (typeof window !== 'undefined' && window.location.protocol === 'https:') ? '#15803D' : '#B45309' }}>
                          <span className={`sa-live-dot ${(typeof window !== 'undefined' && window.location.protocol === 'https:') ? 'active' : 'warning'}`} />
                          {(typeof window !== 'undefined' && window.location.protocol === 'https:') ? 'Active' : 'Not Secure'}
                        </span>
                      </div>

                      {/* 2. Cashfree Gateway Runtime Environment */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">💳 Cashfree Gateway</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: (paymentKeys._runtime_cashfree_env || paymentKeys.cashfree_env) === 'production' ? '#B45309' : '#15803D' }}>
                          <span className={`sa-live-dot ${(paymentKeys._runtime_cashfree_env || paymentKeys.cashfree_env) === 'production' ? 'warning' : 'active'}`} />
                          {((paymentKeys._runtime_cashfree_env || paymentKeys.cashfree_env || 'sandbox')).toUpperCase()}
                        </span>
                      </div>

                      {/* 3. Cashfree Credentials Configuration */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">🔑 Credentials</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: paymentKeys._is_secret_configured ? '#15803D' : '#B45309' }}>
                          <span className={`sa-live-dot ${paymentKeys._is_secret_configured ? 'active' : 'warning'}`} />
                          {paymentKeys._is_secret_configured ? 'Configured' : 'Not Configured'}
                        </span>
                      </div>

                      {/* 4. Cashfree Production Webhook Evidence */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">🔔 Production Webhook</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: paymentKeys.webhook_evidence?.production_verified ? '#15803D' : '#B45309' }}>
                          <span className={`sa-live-dot ${paymentKeys.webhook_evidence?.production_verified ? 'active' : 'warning'}`} />
                          {paymentKeys.webhook_evidence?.production_verified ? 'Verified' : 'Pending'}
                        </span>
                      </div>

                      {/* 5. PostgreSQL Database Connectivity */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">🗄 PostgreSQL DB</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: paymentKeys.db_status === 'connected' || !paymentKeys.db_status ? '#15803D' : '#EF4444' }}>
                          <span className={`sa-live-dot ${paymentKeys.db_status === 'connected' || !paymentKeys.db_status ? 'active' : 'danger'}`} />
                          {paymentKeys.db_status === 'connected' || !paymentKeys.db_status ? 'Connected (Neon)' : 'Degraded'}
                        </span>
                      </div>

                      {/* 6. Cloudflare R2 / Storage Status */}
                      <div className="sa-settings-diagnostics-row">
                        <span className="sa-settings-diagnostics-label">☁ Cloudflare R2</span>
                        <span className="sa-settings-diagnostics-val" style={{ color: paymentKeys.r2_status === 'active' || !paymentKeys.r2_status ? '#15803D' : '#B45309' }}>
                          <span className={`sa-live-dot ${paymentKeys.r2_status === 'active' || !paymentKeys.r2_status ? 'active' : 'warning'}`} />
                          {paymentKeys.r2_status === 'active' || !paymentKeys.r2_status ? 'Configured & Active' : 'Fallback Mode'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* RIGHT: Active Tab Configuration Form */}
                <div className="sa-settings-main-card">
                  {/* Alerts */}
                  {securityError && <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '10px 14px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 800 }}>⚠️ {securityError}</div>}
                  {securitySuccess && <div style={{ background: '#EAF4EE', color: '#047857', padding: '10px 14px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 800 }}>{securitySuccess}</div>}
                  {keysMsg && (
                    <div
                      role="status"
                      style={{
                        background: keysMsg.startsWith('⚠️') ? '#FEF2F2' : '#F0FDF4',
                        color: keysMsg.startsWith('⚠️') ? '#B91C1C' : '#15803D',
                        border: keysMsg.startsWith('⚠️') ? '1px solid #FECACA' : '1px solid #BBF7D0',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        fontSize: '0.8rem',
                        fontWeight: 800
                      }}
                    >
                      {keysMsg}
                    </div>
                  )}

                  {/* 🛡️ TAB 1: MASTER SECURITY */}
                  {secTab === 'security' && (
                    <form onSubmit={handleSecuritySubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <div className="sa-settings-form-header">
                        <div>
                          <h3 className="sa-settings-form-title">🛡️ Master Security & Authentication</h3>
                          <p className="sa-settings-form-desc">Update master super admin credentials and login access.</p>
                        </div>
                      </div>

                      <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '0.76rem', color: 'var(--sa-text-muted)', fontWeight: 700 }}>
                        ℹ️ For security, your current master password is required to save any credential changes.
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">🔑 Current Password (Required) *</label>
                        <div className="sa-settings-input-wrap">
                          <input
                            type={showCurPass ? 'text' : 'password'}
                            required
                            placeholder="Enter current password"
                            value={securityForm.currentPassword}
                            onChange={(e) => setSecurityForm({ ...securityForm, currentPassword: e.target.value })}
                            className="sa-settings-input"
                            style={{ paddingRight: '40px' }}
                          />
                          <button type="button" onClick={() => setShowCurPass(!showCurPass)} className="sa-settings-toggle-pass-btn">
                            {showCurPass ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">👤 Master Login Username</label>
                        <input
                          type="text"
                          required
                          value={securityForm.newUsername}
                          onChange={(e) => setSecurityForm({ ...securityForm, newUsername: e.target.value })}
                          className="sa-settings-input"
                        />
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">🔒 New Password (Optional)</label>
                        <div className="sa-settings-input-wrap">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            placeholder="Leave blank to keep unchanged"
                            value={securityForm.newPassword}
                            onChange={(e) => setSecurityForm({ ...securityForm, newPassword: e.target.value })}
                            className="sa-settings-input"
                            style={{ paddingRight: '40px' }}
                          />
                          <button type="button" onClick={() => setShowNewPass(!showNewPass)} className="sa-settings-toggle-pass-btn">
                            {showNewPass ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={securitySubmitting}
                        className="sa-btn sa-btn-accent"
                        style={{ padding: '12px', fontWeight: 900, alignSelf: 'flex-start', minWidth: '220px' }}
                      >
                        {securitySubmitting ? 'Updating Credentials...' : '💾 Save Master Credentials'}
                      </button>
                    </form>
                  )}

                  {/* 💳 TAB 2: CASHFREE GATEWAY */}
                  {secTab === 'gateway' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <div className="sa-settings-form-header">
                        <div>
                          <h3 className="sa-settings-form-title">💳 Cashfree Payment Gateway</h3>
                          <p className="sa-settings-form-desc">Configure live payment credentials, subscriptions API, and test sandbox.</p>
                        </div>
                      </div>

                      {/* Runtime Precedence Notification */}
                      {paymentKeys._runtime_env_source === 'environment_variable' && (
                        <div style={{ background: '#EFF6FF', padding: '12px 14px', borderRadius: '10px', border: '1px solid #BFDBFE', fontSize: '0.78rem', color: '#1E40AF', fontWeight: 700 }}>
                          ⚡ <strong>Runtime Precedence:</strong> Live payment requests currently use <code>process.env.CASHFREE_ENVIRONMENT</code> (<strong>{(paymentKeys._runtime_cashfree_env || 'sandbox').toUpperCase()}</strong>). Environment variables take precedence over database settings.
                        </div>
                      )}

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">CASHFREE ENVIRONMENT</label>
                        <select
                          value={paymentKeys.cashfree_env || 'sandbox'}
                          onChange={(e) => {
                            const newEnv = e.target.value;
                            if (newEnv === 'production' && paymentKeys._saved_env !== 'production') {
                              setProdModalOpen(true);
                            }
                            setPaymentKeys({ ...paymentKeys, cashfree_env: newEnv });
                          }}
                          className="sa-settings-input"
                          style={{ fontWeight: 800 }}
                        >
                          <option value="sandbox">🟢 SANDBOX (TEST MODE - SAFE)</option>
                          <option value="production">⚡ PRODUCTION (LIVE TRANSACTIONS)</option>
                        </select>
                      </div>

                      {paymentKeys.cashfree_env === 'production' && (
                        <div style={{ background: '#FFFBEB', padding: '12px 14px', borderRadius: '10px', border: '1px solid #FCD34D', fontSize: '0.76rem', color: '#B45309', fontWeight: 800 }}>
                          ⚠️ Production gateway mode requires Super Admin password verification before activation and enables live customer billing.
                        </div>
                      )}

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">CASHFREE APP ID (CLIENT ID) *</label>
                        <input
                          type="text"
                          placeholder="e.g. 1029384756"
                          value={paymentKeys.cashfree_app_id || ''}
                          onChange={(e) => setPaymentKeys({ ...paymentKeys, cashfree_app_id: e.target.value })}
                          className="sa-settings-input"
                        />
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">CASHFREE SECRET KEY *</label>
                        <div className="sa-settings-input-wrap">
                          <input
                            type={showSecretKey ? 'text' : 'password'}
                            placeholder="••••••••••••••••••••••••"
                            value={paymentKeys.cashfree_secret_key || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, cashfree_secret_key: e.target.value })}
                            className="sa-settings-input"
                            style={{ paddingRight: '40px' }}
                          />
                          <button type="button" onClick={() => setShowSecretKey(!showSecretKey)} className="sa-settings-toggle-pass-btn">
                            {showSecretKey ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        <span style={{ fontSize: '0.72rem', color: 'var(--sa-text-muted)', marginTop: '4px', display: 'block' }}>
                          * Leave as masked dots or blank to keep currently configured secret intact.
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={keysSaving}
                        onClick={async () => {
                          if (paymentKeys.cashfree_env === 'production' && paymentKeys._saved_env !== 'production') {
                            setProdModalOpen(true);
                            return;
                          }

                          setKeysSaving(true);
                          setKeysMsg('');
                          try {
                            const res = await fetch('/api/superadmin/settings', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                              body: JSON.stringify({
                                cashfree_env: paymentKeys.cashfree_env,
                                cashfree_app_id: paymentKeys.cashfree_app_id,
                                cashfree_secret_key: paymentKeys.cashfree_secret_key
                              })
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok) {
                              setKeysMsg(data.message || '✅ Gateway credentials saved successfully!');
                              setPaymentKeys(prev => ({ ...prev, _saved_env: prev.cashfree_env }));
                            } else {
                              setKeysMsg(`⚠️ ${data.message || data.error || 'Failed to save gateway credentials'}`);
                            }
                          } catch {
                            setKeysMsg('⚠️ Failed to save gateway credentials');
                          } finally {
                            setKeysSaving(false);
                          }
                        }}
                        className="sa-btn sa-btn-primary"
                        style={{ padding: '12px', fontWeight: 900, alignSelf: 'flex-start', minWidth: '220px' }}
                      >
                        {keysSaving ? 'Saving Gateway Keys...' : '💾 Save Gateway Credentials'}
                      </button>
                    </div>
                  )}

                  {/* 🖼️ TAB 3: BRANDING */}
                  {secTab === 'branding' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0, width: '100%', maxWidth: '100%', overflow: 'hidden' }}>
                      <div className="sa-settings-form-header">
                        <div>
                          <h3 className="sa-settings-form-title">🖼️ Platform Branding</h3>
                          <p className="sa-settings-form-desc">Manage logo assets hosted on Cloudflare R2 with Neon DB mirror.</p>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', background: '#F8FAFC', padding: '14px', borderRadius: '12px', border: '1px solid #E2E8F0', minWidth: 0, width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                        {logoPreview || (paymentKeys.platform_logo_url && !logoErr) ? (
                          <img
                            src={logoPreview || resolveImageUrl(paymentKeys.platform_logo_url)}
                            alt="Logo"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              setLogoErr(true);
                            }}
                            style={{ width: '56px', height: '56px', borderRadius: '12px', objectFit: 'contain', background: '#FFF', padding: '3px', border: '1.5px solid #D4AF37', flexShrink: 0 }}
                          />
                        ) : (
                          <TqSquareBadge size={56} />
                        )}
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px', overflow: 'hidden' }}>
                          <strong style={{ fontSize: '0.84rem', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Platform Master Logo</strong>
                          <span style={{ fontSize: '0.70rem', color: 'var(--sa-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>PNG, WebP, or SVG (512x512 max)</span>
                          
                          <label 
                            className="sa-btn sa-btn-secondary sa-btn-sm" 
                            style={{ 
                              cursor: 'pointer', 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '6px', 
                              width: 'fit-content', 
                              padding: '6px 12px', 
                              marginTop: '4px',
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              background: '#FFFFFF',
                              border: '1px solid #CBD5E1',
                              borderRadius: '8px'
                            }}
                          >
                            <Upload size={14} />
                            <span>{uploadingLogo ? 'Uploading...' : 'Upload New Logo'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              style={{ display: 'none' }}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                setUploadingLogo(true);
                                try {
                                  const uploadedData = await uploadImage(file, token, 'superadmin');
                                  const newUrl = typeof uploadedData === 'string' ? uploadedData : (uploadedData?.r2ProxyUrl || uploadedData?.url || uploadedData?.path);
                                  if (!newUrl) throw new Error('Image upload did not return a valid URL');
                                  const saveRes = await fetch('/api/superadmin/settings', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                    body: JSON.stringify({ platform_logo_url: newUrl })
                                  });
                                  const saveData = await saveRes.json().catch(() => ({}));
                                  if (!saveRes.ok) throw new Error(saveData.message || saveData.error || 'Failed to persist logo setting');
                                  setPaymentKeys(prev => ({ ...prev, platform_logo_url: newUrl }));
                                  setLogoErr(false);
                                  setLogoPreview(null);
                                  safeStorageSet('touchqr_platform_logo_url', newUrl);
                                  setKeysMsg('✅ Platform Logo updated successfully!');
                                } catch (err) {
                                  alert('Logo upload failed: ' + err.message);
                                } finally {
                                  setUploadingLogo(false);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>
                          {paymentKeys.platform_logo_url && (
                            <button
                              type="button"
                              disabled={uploadingLogo || keysSaving}
                              onClick={async () => {
                                if (!window.confirm('Reset platform logo back to default?')) return;
                                setKeysSaving(true);
                                setKeysMsg('');
                                try {
                                  const saveRes = await fetch('/api/superadmin/settings', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                    body: JSON.stringify({ platform_logo_url: '' })
                                  });
                                  const saveData = await saveRes.json().catch(() => ({}));
                                  if (!saveRes.ok) throw new Error(saveData.message || saveData.error || 'Failed to reset logo');
                                  setPaymentKeys(prev => ({ ...prev, platform_logo_url: '' }));
                                  setLogoErr(false);
                                  setLogoPreview(null);
                                  safeStorageRemove('touchqr_platform_logo_url');
                                  setKeysMsg('✅ Platform logo reset to default.');
                                } catch (err) {
                                  setKeysMsg(`⚠️ ${err.message || 'Failed to reset platform logo'}`);
                                } finally {
                                  setKeysSaving(false);
                                }
                              }}
                              className="sa-btn sa-btn-danger sa-btn-sm"
                              style={{ width: 'fit-content', marginTop: '6px', padding: '5px 10px', fontSize: '0.72rem' }}
                            >
                              Reset to Default Logo
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 📞 TAB 4: SUPPORT CHANNELS */}
                  {secTab === 'support' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <div className="sa-settings-form-header">
                        <div>
                          <h3 className="sa-settings-form-title">📞 Support & Emergency Channels</h3>
                          <p className="sa-settings-form-desc">Configure direct contact touchpoints displayed to shops and invoices.</p>
                        </div>
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">SUPPORT WHATSAPP NUMBER</label>
                        <input
                          type="text"
                          placeholder="e.g. 919876543210"
                          value={paymentKeys.support_whatsapp || ''}
                          onChange={(e) => setPaymentKeys({ ...paymentKeys, support_whatsapp: e.target.value })}
                          className="sa-settings-input"
                        />
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">SUPPORT PHONE NUMBER</label>
                        <input
                          type="text"
                          placeholder="e.g. +91 98765 43210"
                          value={paymentKeys.support_phone || ''}
                          onChange={(e) => setPaymentKeys({ ...paymentKeys, support_phone: e.target.value })}
                          className="sa-settings-input"
                        />
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">SUPPORT EMAIL ADDRESS</label>
                        <input
                          type="email"
                          placeholder="e.g. support@touchqr.in"
                          value={paymentKeys.support_email || ''}
                          onChange={(e) => setPaymentKeys({ ...paymentKeys, support_email: e.target.value })}
                          className="sa-settings-input"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={keysSaving}
                        onClick={async () => {
                          setKeysSaving(true);
                          setKeysMsg('');
                          try {
                            const supportPayload = {
                              support_phone: paymentKeys.support_phone || '',
                              support_email: paymentKeys.support_email || ''
                            };
                            if (String(paymentKeys.support_whatsapp || '').trim()) {
                              supportPayload.support_whatsapp = String(paymentKeys.support_whatsapp).trim();
                            }
                            const res = await fetch('/api/superadmin/settings', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                              body: JSON.stringify(supportPayload)
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok) {
                              setKeysMsg(data.message || '✅ Support channels saved successfully!');
                              if (paymentKeys.support_whatsapp) setMasterWhatsapp(paymentKeys.support_whatsapp);
                            } else {
                              setKeysMsg(`⚠️ ${data.message || data.error || 'Failed to save support channels'}`);
                            }
                          } catch {
                            setKeysMsg('⚠️ Failed to save support channels');
                          } finally {
                            setKeysSaving(false);
                          }
                        }}
                        className="sa-btn sa-btn-accent"
                        style={{ padding: '12px', fontWeight: 900, alignSelf: 'flex-start', minWidth: '220px' }}
                      >
                        {keysSaving ? 'Saving Support Channels...' : '💾 Save Support Channels'}
                      </button>

                      {/* 1-Click Test Email Verification (Resend / DNS Check) */}
                      <div
                        style={{
                          marginTop: '12px',
                          padding: '18px',
                          borderRadius: '12px',
                          border: '1px solid var(--sa-border, #E2E8F0)',
                          background: 'var(--sa-surface-subtle, #F8FAFC)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '12px'
                        }}
                      >
                        <div>
                          <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 900, color: 'var(--sa-text-main, #0F172A)' }}>
                            📧 Test Email Delivery (Resend)
                          </h4>
                          <p style={{ margin: '4px 0 0 0', fontSize: '0.78rem', color: 'var(--sa-text-muted, #64748B)' }}>
                            Verify that RESEND_API_KEY and DNS records are working by sending a quick test email.
                          </p>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                          <input
                            type="email"
                            placeholder={paymentKeys.support_email || 'you@domain.com'}
                            value={testEmailTo}
                            onChange={(e) => setTestEmailTo(e.target.value)}
                            className="sa-settings-input"
                            style={{ flex: '1 1 240px', margin: 0 }}
                          />
                          <button
                            type="button"
                            disabled={testEmailSending}
                            onClick={async () => {
                              const recipient = (testEmailTo || paymentKeys.support_email || '').trim();
                              if (!recipient || !recipient.includes('@')) {
                                setTestEmailResult({ ok: false, text: 'Please enter a valid recipient email address.' });
                                return;
                              }
                              setTestEmailSending(true);
                              setTestEmailResult(null);
                              try {
                                const res = await fetch('/api/superadmin/email/test', {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    Authorization: `Bearer ${token}`
                                  },
                                  body: JSON.stringify({ to: recipient })
                                });
                                const data = await res.json().catch(() => ({}));
                                if (res.ok && data.success) {
                                  setTestEmailResult({ ok: true, text: `✅ ${data.message || `Test email sent to ${recipient}`}` });
                                } else if (data.error === 'EMAIL_NOT_CONFIGURED') {
                                  setTestEmailResult({ ok: false, text: '⚠️ RESEND_API_KEY is not configured in server environment yet.' });
                                } else {
                                  setTestEmailResult({ ok: false, text: `⚠️ ${data.message || data.error || 'Failed to send test email.'}` });
                                }
                              } catch {
                                setTestEmailResult({ ok: false, text: '⚠️ Network error while sending test email.' });
                              } finally {
                                setTestEmailSending(false);
                              }
                            }}
                            className="sa-btn sa-btn-primary"
                            style={{ padding: '10px 18px', fontWeight: 800, whiteSpace: 'nowrap' }}
                          >
                            {testEmailSending ? 'Sending...' : '📤 Send Test Email'}
                          </button>
                        </div>

                        {testEmailResult && (
                          <div
                            style={{
                              padding: '10px 12px',
                              borderRadius: '8px',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              background: testEmailResult.ok ? 'rgba(22, 163, 74, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                              color: testEmailResult.ok ? '#15803D' : '#B91C1C',
                              border: `1px solid ${testEmailResult.ok ? 'rgba(22, 163, 74, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`
                            }}
                          >
                            {testEmailResult.text}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ⏳ TAB 5: SUBSCRIPTION & FREE TRIAL TERMS */}
                  {secTab === 'trial' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <div className="sa-settings-form-header">
                        <div>
                          <h3 className="sa-settings-form-title">⏳ SaaS Subscription & Free Trial Terms</h3>
                          <p className="sa-settings-form-desc">Configure default free trial days and grace period for new registrations.</p>
                        </div>
                      </div>

                      <div className="sa-settings-field-group">
                        <label className="sa-settings-label">🎁 DEFAULT FREE TRIAL DURATION (DAYS)</label>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                          <input
                            type="number"
                            min="1"
                            max="365"
                            placeholder="16"
                            value={paymentKeys.default_trial_days || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, default_trial_days: e.target.value })}
                            className="sa-settings-input"
                            style={{ maxWidth: '140px', fontWeight: 900, fontSize: '1rem' }}
                          />
                          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#B45309' }}>
                            Days Free Trial for New Signups
                          </span>
                        </div>
                        <span style={{ fontSize: '0.74rem', color: 'var(--sa-text-muted)', marginTop: '4px', display: 'block', fontWeight: 600 }}>
                          * Database-driven. New restaurant registrations automatically receive this free trial duration before subscription billing begins.
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={keysSaving}
                        onClick={async () => {
                          const trialNum = Number(paymentKeys.default_trial_days);
                          if (!Number.isInteger(trialNum) || trialNum < 1 || trialNum > 365) {
                            setKeysMsg('⚠️ Default trial days must be a whole number between 1 and 365.');
                            return;
                          }
                          setKeysSaving(true);
                          setKeysMsg('');
                          try {
                            const res = await fetch('/api/superadmin/settings', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                              body: JSON.stringify({ default_trial_days: paymentKeys.default_trial_days })
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok) setKeysMsg(data.message || '✅ Free trial terms saved successfully!');
                            else setKeysMsg(`⚠️ ${data.message || data.error || 'Failed to save free trial terms'}`);
                          } catch {
                            setKeysMsg('⚠️ Failed to save free trial terms');
                          } finally {
                            setKeysSaving(false);
                          }
                        }}
                        className="sa-btn sa-btn-accent"
                        style={{ padding: '12px', fontWeight: 900, alignSelf: 'flex-start', minWidth: '220px' }}
                      >
                        {keysSaving ? 'Saving Trial Terms...' : '💾 Save Free Trial Terms'}
                      </button>

                      {/* Supplier GST & Invoice Configuration */}
                      <div style={{ marginTop: '12px', paddingTop: '18px', borderTop: '1px solid var(--sa-border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div>
                          <h4 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 900, color: 'var(--sa-text)' }}>🧾 Supplier GST &amp; Invoice Configuration</h4>
                          <p style={{ margin: '2px 0 0 0', fontSize: '0.76rem', color: 'var(--sa-text-muted)' }}>
                            Keep disabled before GST registration. Enabling GST applies only to new invoices on/after the effective date.
                          </p>
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={String(paymentKeys.supplier_gst_registered || 'false').toLowerCase() === 'true'}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_gst_registered: e.target.checked ? 'true' : 'false' })}
                            style={{ width: '17px', height: '17px' }}
                          />
                          <span>Supplier Registered Under GST</span>
                        </label>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                          <input
                            type="text"
                            placeholder="Supplier Legal Name (e.g. TouchQR)"
                            value={paymentKeys.supplier_legal_name || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_legal_name: e.target.value })}
                            className="sa-settings-input"
                          />
                          <input
                            type="text"
                            placeholder="Supplier State (e.g. Bihar)"
                            value={paymentKeys.supplier_state || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_state: e.target.value })}
                            className="sa-settings-input"
                          />
                          <input
                            type="text"
                            placeholder="SAC Code (e.g. 998314)"
                            value={paymentKeys.supplier_sac_code || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_sac_code: e.target.value })}
                            className="sa-settings-input"
                          />
                          <input
                            type="number"
                            min="0"
                            max="28"
                            placeholder="GST Rate % (e.g. 18)"
                            value={paymentKeys.supplier_gst_rate || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_gst_rate: e.target.value })}
                            className="sa-settings-input"
                          />
                          <input
                            type="text"
                            maxLength={15}
                            placeholder="Supplier GSTIN (when registered)"
                            value={paymentKeys.supplier_gstin || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_gstin: e.target.value.toUpperCase() })}
                            className="sa-settings-input"
                          />
                          <input
                            type="date"
                            title="GST Effective Date"
                            value={paymentKeys.supplier_gst_effective_date || ''}
                            onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_gst_effective_date: e.target.value })}
                            className="sa-settings-input"
                          />
                        </div>

                        <input
                          type="text"
                          placeholder="Supplier Registered Address"
                          value={paymentKeys.supplier_address || ''}
                          onChange={(e) => setPaymentKeys({ ...paymentKeys, supplier_address: e.target.value })}
                          className="sa-settings-input"
                        />

                        <button
                          type="button"
                          disabled={keysSaving}
                          onClick={async () => {
                            setKeysSaving(true);
                            setKeysMsg('');
                            try {
                              const res = await fetch('/api/superadmin/settings', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                body: JSON.stringify({
                                  supplier_gst_registered: paymentKeys.supplier_gst_registered || 'false',
                                  supplier_legal_name: paymentKeys.supplier_legal_name || 'TouchQR',
                                  supplier_state: paymentKeys.supplier_state || '',
                                  supplier_sac_code: paymentKeys.supplier_sac_code || '998314',
                                  supplier_gst_rate: paymentKeys.supplier_gst_rate || '18',
                                  supplier_gstin: paymentKeys.supplier_gstin || '',
                                  supplier_gst_effective_date: paymentKeys.supplier_gst_effective_date || '',
                                  supplier_address: paymentKeys.supplier_address || ''
                                })
                              });
                              const data = await res.json().catch(() => ({}));
                              if (res.ok) setKeysMsg(data.message || '✅ Supplier GST configuration saved!');
                              else setKeysMsg(`⚠️ ${data.message || data.error || 'Failed to save GST configuration'}`);
                            } catch {
                              setKeysMsg('⚠️ Failed to save GST configuration');
                            } finally {
                              setKeysSaving(false);
                            }
                          }}
                          className="sa-btn sa-btn-accent"
                          style={{ padding: '12px', fontWeight: 900, alignSelf: 'flex-start', minWidth: '220px' }}
                        >
                          {keysSaving ? 'Saving GST Config...' : '💾 Save GST Configuration'}
                        </button>
                      </div>
                    </div>
                  )}

                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 8: GLOBAL BROADCAST NOTICES                                          */}
          {/* ========================================================================= */}
          {activeView === 'communication' && (
            <div style={{ maxWidth: '840px', margin: '0 auto', width: '100%' }}>
              <CommunicationView
                announcementsList={announcementsList}
                onSendAnnouncement={async ({ message, type, audience }) => {
                  try {
                    await createAnnouncement(message.trim(), type, token, audience || 'all');
                    try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_broadcast_channel');
          bc.postMessage({ type: 'ANNOUNCEMENTS_UPDATED' });
          bc.close();
        }
      } catch (e) {}
      alert('📢 Announcement broadcasted successfully to all shop dashboards!');
                    loadSuperAnnouncements();
                  } catch (err) {
                    alert(err.message || 'Failed to broadcast announcement');
                    throw err;
                  }
                }}
                onDeleteAnnouncement={handleDeleteAnnouncement}
                onClearAll={handleClearAllAnnouncements}
              />
            </div>
          )}

          {/* ========================================================================= */}
          {/* VIEW 9: SUPPORT TICKETS COMMAND CENTER                                    */}
          {/* ========================================================================= */}
          {activeView === 'tickets' && (
            <div style={{ maxWidth: '1240px', margin: '0 auto', width: '100%' }}>
              <SupportTicketsView 
                token={token} 
                setSelectedTenant360={setSelectedTenant360} 
                onImpersonate={handleImpersonate}
                restaurants={restaurants}
              />
            </div>
          )}
          </Suspense>
          </ErrorBoundary>
        </main>

        {/* 📱 MOBILE FIXED BOTTOM NAVIGATION BAR */}
        <BottomNavigation
          activeView={activeView}
          setActiveView={(v) => {
            setActiveView(v);
            setShowMobileMoreDrawer(false);
          }}
          onOpenMoreDrawer={() => setShowMobileMoreDrawer(true)}
          openTicketsCount={openTicketsCount}
        />
      </div>

      {/* 📱 SUPER ADMIN 2.2 ULTRA-LUXURY MOBILE NAVIGATION DRAWER */}
      <Drawer
        isOpen={showMobileMoreDrawer}
        onClose={() => setShowMobileMoreDrawer(false)}
        title="TouchQR Super Admin"
        subtitle="Platform Command Center v2.2"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingBottom: '20px' }}>
          {/* Status Header Badge with Master Logo */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', background: 'linear-gradient(135deg, #0A2315 0%, #163E26 100%)', padding: '12px 14px', borderRadius: '14px', border: '1px solid rgba(212, 175, 55, 0.35)', boxShadow: '0 4px 12px rgba(10, 35, 21, 0.15)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
              {paymentKeys.platform_logo_url && !logoErr ? (
                <img
                  src={resolveImageUrl(paymentKeys.platform_logo_url)}
                  alt="Super Admin Logo"
                  referrerPolicy="no-referrer"
                  onError={(e) => { e.currentTarget.onerror = null; setLogoErr(true); }}
                  style={{ width: '36px', height: '36px', borderRadius: '9px', objectFit: 'contain', background: '#FFFFFF', padding: '2px', border: '1.5px solid #DFBA67', flexShrink: 0 }}
                />
              ) : (
                <TqSquareBadge size={36} />
              )}
              <div>
                <span style={{ fontSize: '0.84rem', fontWeight: 900, display: 'block', lineHeight: 1.2 }}><TouchQrWordmark darkBg={true} /> <span style={{ color: '#FFFFFF' }}>Command</span></span>
                <span style={{ fontSize: '0.68rem', color: '#A7F3D0', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#4ADE80', display: 'inline-block' }} />
                  All Systems Operational
                </span>
              </div>
            </div>
            <span style={{ fontSize: '0.66rem', fontWeight: 900, letterSpacing: '0.5px', background: 'rgba(21, 128, 61, 0.5)', color: '#86EFAC', padding: '3px 9px', borderRadius: '999px', border: '1px solid rgba(134, 239, 172, 0.4)' }}>
              LIVE
            </span>
          </div>

          {/* Section 1: Core Operations Grouped Card */}
          <div>
            <span style={{ fontSize: '0.65rem', fontWeight: 900, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.8px', display: 'block', marginBottom: '6px', paddingLeft: '6px' }}>
              Core Operations
            </span>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--sa-border)', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
              {[
                { id: 'overview', label: 'Overview & KPIs', desc: 'Real-time telemetry & stats', icon: LayoutGrid, count: null, color: '#2563EB', bg: '#EFF6FF' },
                { id: 'tenants', label: 'Shops Directory', desc: 'Manage client accounts & access', icon: Store, count: restaurants.length, color: '#059669', bg: '#EAF4EE' },
                { id: 'tickets', label: 'Support Tickets Desk', desc: 'Manage tenant tickets & replies', icon: MessageSquare, count: openTicketsCount > 0 ? openTicketsCount : null, color: '#059669', bg: '#EAF4EE' },
                { id: 'billing', label: 'Billing & Subscriptions', desc: 'Cashfree mandates & renewals', icon: CreditCard, count: restaurants.filter(r => getTenantStatus(r) === 'active').length, color: '#7C3AED', bg: '#F5F3FF' },
              ].map((item, idx, arr) => {
                const isActive = activeView === item.id;
                const Icon = item.icon;
                const isLast = idx === arr.length - 1;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveView(item.id);
                      setShowMobileMoreDrawer(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      width: '100%',
                      border: 'none',
                      borderBottom: isLast ? 'none' : '1px solid #F1F5F9',
                      background: isActive ? '#0A2315' : 'transparent',
                      color: isActive ? '#DFBA67' : 'var(--sa-text-main)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                      <div style={{
                        width: '32px', height: '32px', borderRadius: '10px',
                        background: isActive ? 'rgba(212, 175, 55, 0.2)' : item.bg,
                        color: isActive ? '#DFBA67' : item.color,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Icon size={16} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ display: 'block', fontSize: '0.84rem', color: isActive ? '#FFFFFF' : 'var(--sa-text-main)', lineHeight: 1.2 }}>
                          {item.label}
                        </strong>
                        <span style={{ fontSize: '0.70rem', color: isActive ? '#A7F3D0' : '#64748B', fontWeight: 600 }}>
                          {item.desc}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {item.count !== null && (
                        <span style={{
                          fontSize: '0.70rem', fontWeight: 800,
                          padding: '2px 8px', borderRadius: '999px',
                          background: isActive ? '#DFBA67' : '#F1F5F9',
                          color: isActive ? '#0A2315' : '#475569'
                        }}>
                          {item.count}
                        </span>
                      )}
                      <ChevronRight size={15} color={isActive ? '#DFBA67' : '#94A3B8'} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 2: Management & Controls Grouped Card */}
          <div>
            <span style={{ fontSize: '0.65rem', fontWeight: 900, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.8px', display: 'block', marginBottom: '6px', paddingLeft: '6px' }}>
              Management & Controls
            </span>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--sa-border)', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
              {[
                { id: 'plans', label: 'SaaS Plans & Pricing', desc: 'Pricing tiers & feature matrix', icon: Crown, count: null, color: '#D97706', bg: '#FFFBEB' },
                { id: 'coupons', label: 'Promo Coupons', desc: 'Discount codes & expiry rules', icon: Tag, count: null, color: '#7C3AED', bg: '#F5F3FF' },
                { id: 'operations', label: 'DB Health & Operations', desc: 'Neon DB compaction & maintenance', icon: Activity, count: null, color: '#DB2777', bg: '#FDF2F8' },
                { id: 'activity', label: 'Platform Audit Stream', desc: 'Real-time security event logs', icon: FileText, count: null, color: '#4F46E5', bg: '#EEF2FF' },
                { id: 'settings', label: 'System & Gateway Settings', desc: 'Cashfree keys, security & logo', icon: Settings, count: null, color: '#0D9488', bg: '#F0FDFA' },
                { id: 'communication', label: 'Broadcast Notices', desc: 'Flash banners to shop dashboards', icon: Megaphone, count: announcementsList.length > 0 ? announcementsList.length : null, color: '#EA580C', bg: '#FFF7ED' },
              ].map((item, idx, arr) => {
                const isActive = activeView === item.id;
                const Icon = item.icon;
                const isLast = idx === arr.length - 1;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveView(item.id);
                      setShowMobileMoreDrawer(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      width: '100%',
                      border: 'none',
                      borderBottom: isLast ? 'none' : '1px solid #F1F5F9',
                      background: isActive ? '#0A2315' : 'transparent',
                      color: isActive ? '#DFBA67' : 'var(--sa-text-main)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                      <div style={{
                        width: '32px', height: '32px', borderRadius: '10px',
                        background: isActive ? 'rgba(212, 175, 55, 0.2)' : item.bg,
                        color: isActive ? '#DFBA67' : item.color,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Icon size={16} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ display: 'block', fontSize: '0.84rem', color: isActive ? '#FFFFFF' : 'var(--sa-text-main)', lineHeight: 1.2 }}>
                          {item.label}
                        </strong>
                        <span style={{ fontSize: '0.70rem', color: isActive ? '#A7F3D0' : '#64748B', fontWeight: 600 }}>
                          {item.desc}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {item.count !== null && (
                        <span style={{
                          fontSize: '0.70rem', fontWeight: 800,
                          padding: '2px 8px', borderRadius: '999px',
                          background: isActive ? '#DFBA67' : '#EFF6FF',
                          color: isActive ? '#0A2315' : '#1D4ED8'
                        }}>
                          {item.count}
                        </span>
                      )}
                      <ChevronRight size={15} color={isActive ? '#DFBA67' : '#94A3B8'} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 3: WhatsApp Support */}
          <div>
            <span style={{ fontSize: '0.65rem', fontWeight: 900, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.8px', display: 'block', marginBottom: '6px', paddingLeft: '6px' }}>
              Direct Assistance
            </span>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #BBF7D0', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.02)' }}>
              <button
                onClick={() => {
                  setShowMobileMoreDrawer(false);
                  setShowWhatsappModal(true);
                }}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  border: 'none',
                  background: '#F0FDF4',
                  color: '#15803D',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  boxSizing: 'border-box'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: '#DCFCE7', color: '#15803D', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <MessageSquare size={16} />
                  </div>
                  <div style={{ textAlign: 'left', minWidth: 0, flex: 1 }}>
                    <strong style={{ display: 'block', fontSize: '0.84rem', color: '#15803D', lineHeight: 1.2 }}>WhatsApp Support Desk</strong>
                    <span style={{ fontSize: '0.70rem', color: '#166534', fontWeight: 600 }}>Direct hotline & client helpdesk</span>
                  </div>
                </div>
                <ChevronRight size={15} color="#15803D" style={{ flexShrink: 0 }} />
              </button>
            </div>
          </div>

          {/* Section 4: Master Account Profile & Logout Card */}
          <div style={{ marginTop: '2px', background: '#FFFFFF', padding: '12px 14px', borderRadius: '16px', border: '1px solid var(--sa-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', boxShadow: '0 1px 4px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)', color: '#DFBA67', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '0.92rem', border: '1.5px solid rgba(212, 175, 55, 0.4)', flexShrink: 0 }}>
                S
              </div>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: '0.84rem', color: 'var(--sa-text-main)', lineHeight: 1.2 }}>superadmin</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Master Administrator</span>
              </div>
            </div>

            <button
              onClick={onLogout}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid #FECACA',
                background: '#FEF2F2',
                color: '#DC2626',
                fontWeight: 800,
                fontSize: '0.74rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                transition: 'all 0.15s ease'
              }}
            >
              <LogOut size={13} />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </Drawer>

      {/* 🎯 Action Sheet / Quick Menu Modal for 3-Dots */}
      {selectedMoreResto && (
        <div
          onClick={() => setSelectedMoreResto(null)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.55)',
            backdropFilter: 'blur(5px)',
            zIndex: 2500,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 0
          }}
          className="sa-more-actions-overlay"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Actions for ${selectedMoreResto.name || 'Restaurant'}`}
            onClick={(e) => e.stopPropagation()}
            className="sa-more-actions-card"
            style={{
              background: '#FFFFFF',
              borderRadius: '24px 24px 0 0',
              width: '100%',
              maxWidth: '480px',
              padding: '16px 20px calc(24px + env(safe-area-inset-bottom, 0px)) 20px',
              boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.25)',
              borderTop: '2px solid #D4AF37',
              maxHeight: '85dvh',
              overflowY: 'auto',
              boxSizing: 'border-box'
            }}
          >
            {/* Top Drag Pill */}
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '14px' }}>
              <div style={{ width: '38px', height: '4px', background: '#E2E8F0', borderRadius: '2px' }} />
            </div>

            {/* Restaurant Summary Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '16px', paddingBottom: '12px', borderBottom: '1px solid #F1F5F9' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                <img
                  src={getRestaurantLogoUrl(selectedMoreResto.logo)}
                  alt={selectedMoreResto.name}
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
                  style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #D4AF37', flexShrink: 0 }}
                />
                <div style={{ minWidth: 0, overflow: 'hidden', flex: 1 }}>
                  <strong style={{ display: 'block', fontSize: '0.94rem', color: 'var(--sa-text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {selectedMoreResto.name}
                  </strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--sa-accent-hover, #B48F27)', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    /{selectedMoreResto.slug}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedMoreResto(null)}
                aria-label="Close actions sheet"
                style={{ background: '#F1F5F9', border: 'none', width: '38px', height: '38px', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', fontWeight: 900, flexShrink: 0 }}
              >
                ✕
              </button>
            </div>

            {/* Action Items */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {/* 1. VIP Grant / Extend / Revoke */}
              {isVipTenant(selectedMoreResto) ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setGrantModalResto(selectedMoreResto);
                      setSelectedMoreResto(null);
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#F3E8FF', border: '1px solid #E9D5FF', color: '#6B21A8', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
                  >
                    <Crown size={18} color="#7E22CE" style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block' }}>Extend / Update VIP Access</strong>
                      <span style={{ fontSize: '0.70rem', color: '#7E22CE', fontWeight: 600 }}>Extend duration, change plan tier, or grant lifetime</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRevokeModalResto(selectedMoreResto);
                      setSelectedMoreResto(null);
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
                  >
                    <Shield size={18} color="#DC2626" style={{ flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block' }}>Revoke VIP Access</strong>
                      <span style={{ fontSize: '0.70rem', color: '#B91C1C', fontWeight: 600 }}>Revert account back to normal billing</span>
                    </div>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGrantModalResto(selectedMoreResto);
                    setSelectedMoreResto(null);
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#F3E8FF', border: '1px solid #E9D5FF', color: '#6B21A8', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
                >
                  <Crown size={18} color="#7E22CE" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ display: 'block' }}>Grant VIP Access</strong>
                    <span style={{ fontSize: '0.70rem', color: '#7E22CE', fontWeight: 600 }}>Give complimentary 100% free VIP access</span>
                  </div>
                </button>
              )}

              {/* 2. Edit Restaurant Details */}
              <button
                type="button"
                onClick={() => {
                  setEditModalData(selectedMoreResto);
                  setSelectedMoreResto(null);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#334155', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
              >
                <Edit3 size={18} color="#475569" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>Edit Business Details</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 600 }}>Update business name, contact, slug and owner info</span>
                </div>
              </button>

              {/* 3. Live Customer Menu */}
              <a
                href={`/${selectedMoreResto.subdomain || selectedMoreResto.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setSelectedMoreResto(null)}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#334155', fontWeight: 800, fontSize: '0.84rem', textDecoration: 'none', cursor: 'pointer' }}
              >
                <ExternalLink size={18} color="#475569" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>Open Live Customer Menu</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 600 }}>Preview live digital menu seen by customers</span>
                </div>
              </a>

              {/* 4. Copy Menu URL Link */}
              <button
                type="button"
                onClick={async () => {
                  const url = `${window.location.origin}/${selectedMoreResto.subdomain || selectedMoreResto.slug}`;
                  await copyTextSafe(url);
                  setCopiedId(selectedMoreResto.id + '-menu');
                  setTimeout(() => setCopiedId(null), 2000);
                  setSelectedMoreResto(null);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#334155', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
              >
                <Copy size={18} color="#475569" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>{copiedId === selectedMoreResto.id + '-menu' ? '✅ Copied to Clipboard!' : 'Copy Menu URL Link'}</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 600 }}>Copy direct public menu URL link</span>
                </div>
              </button>

              {/* 5. Reactivate or Suspend */}
              <button
                type="button"
                onClick={() => {
                  handleToggleActive(selectedMoreResto.id, selectedMoreResto.active);
                  setSelectedMoreResto(null);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: !isTenantActiveFlag(selectedMoreResto.active) ? '#F0FDF4' : '#FFFBEB', border: !isTenantActiveFlag(selectedMoreResto.active) ? '1px solid #BBF7D0' : '1px solid #FDE68A', color: !isTenantActiveFlag(selectedMoreResto.active) ? '#15803D' : '#D97706', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left' }}
              >
                {!isTenantActiveFlag(selectedMoreResto.active) ? <ShieldCheck size={18} color="#16A34A" style={{ flexShrink: 0 }} /> : <Shield size={18} color="#D97706" style={{ flexShrink: 0 }} />}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>{!isTenantActiveFlag(selectedMoreResto.active) ? 'Reactivate Shop Access' : 'Suspend Shop Access'}</strong>
                  <span style={{ fontSize: '0.70rem', color: !isTenantActiveFlag(selectedMoreResto.active) ? '#15803D' : '#B45309', fontWeight: 600 }}>{!isTenantActiveFlag(selectedMoreResto.active) ? 'Unlock customer menu and ordering' : 'Temporarily disable customer menu access'}</span>
                </div>
              </button>

              {/* 6. Delete Restaurant */}
              <button
                type="button"
                onClick={() => {
                  handleDeleteRestaurant(selectedMoreResto.id, selectedMoreResto.name);
                  setSelectedMoreResto(null);
                }}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', textAlign: 'left', marginTop: '4px' }}
              >
                <Trash2 size={18} color="#DC2626" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>Delete Business Account</strong>
                  <span style={{ fontSize: '0.70rem', color: '#EF4444', fontWeight: 600 }}>Permanently remove business, menus and staff</span>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ➕ Multi-Step Wizard Modal: Add New Business V2 */}
      {showAddModal && (
        <Suspense fallback={null}>
          <AddBusinessModal
            show={showAddModal}
            onClose={() => setShowAddModal(false)}
            onSuccess={loadData}
            plansList={plansList}
            token={token}
            defaultTrialDays={paymentKeys.default_trial_days || 16}
            createTenantRestaurant={createTenantRestaurant}
          />
        </Suspense>
      )}

      {/* ✅ Modal: TouchQR Verified Onboarding Success */}
      {onboardingSuccessData && (
        <div
          onClick={() => setOnboardingSuccessData(null)}
          style={{
            position: 'fixed', inset: 0,
            background: 'rgba(5, 20, 11, 0.82)', backdropFilter: 'blur(8px)',
            zIndex: 2500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Business Onboarding Verified"
            onClick={(e) => e.stopPropagation()}
            style={{
            background: '#FFFFFF', borderRadius: '24px', maxWidth: '480px', width: '100%',
            maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
            padding: 'clamp(20px, 4vw, 28px) clamp(16px, 4vw, 24px)', boxShadow: '0 25px 60px rgba(0,0,0,0.45)', border: '2px solid #10B981',
            textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px'
          }}>
            <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#EAF4EE', border: '2px solid #10B981', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <CheckCircle size={32} color="#059669" />
            </div>

            <div style={{ minWidth: 0 }}>
              <h3 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: '0 0 4px' }}>
                Business Onboarding Verified
              </h3>
              <p style={{ fontSize: '0.82rem', color: '#64748B', margin: 0 }}>
                {onboardingSuccessData.msg || 'The business tenant has been provisioned with verified mandate authorization.'}
              </p>
            </div>

            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '14px', width: '100%', boxSizing: 'border-box', textAlign: 'left', fontSize: '0.82rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                <span style={{ color: '#64748B' }}>Business URL:</span>
                <strong style={{ color: '#B45309', overflowWrap: 'anywhere' }}>/r/{onboardingSuccessData.slug}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                <span style={{ color: '#64748B' }}>Billing Gateway:</span>
                <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 6px', borderRadius: '4px', fontWeight: 800, fontSize: '0.74rem' }}>
                  Cashfree Mandate Authorized
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ color: '#64748B' }}>Status:</span>
                <span style={{ color: '#059669', fontWeight: 800 }}>Awaiting First Recurring Payment</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', width: '100%', marginTop: '6px' }}>
              <a
                href={`/r/${onboardingSuccessData.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="sa-btn sa-btn-accent"
                style={{ flex: '1 1 160px', minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontWeight: 900, textDecoration: 'none' }}
              >
                <span>View Business Live</span> <ExternalLink size={16} />
              </a>
              <button
                type="button"
                onClick={() => setOnboardingSuccessData(null)}
                className="sa-btn sa-btn-secondary"
                style={{ flex: '1 1 140px', minHeight: '44px', fontWeight: 800 }}
              >
                Shop Directory
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ✏️ Modal: Edit Shop / Restaurant Info */}
      {editModalData && (
        <div
          onClick={() => { if (!editSaving) setEditModalData(null); }}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)',
            zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Edit Shop ${editModalData.name || ''}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF', borderRadius: '24px', maxWidth: '540px', width: '100%',
              padding: 'clamp(18px, 4vw, 28px) clamp(16px, 4vw, 24px)', boxShadow: '0 20px 60px rgba(0,0,0,0.4)', border: '2px solid #D4AF37',
              maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Edit3 size={20} />
                </div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--primary-emerald)', margin: 0, overflowWrap: 'break-word', minWidth: 0 }}>Edit Shop: {editModalData.name}</h3>
              </div>
              <button type="button" disabled={editSaving} onClick={() => setEditModalData(null)} aria-label="Close modal" style={{ background: '#F3F4F6', border: 'none', width: '38px', height: '38px', borderRadius: '50%', fontSize: '1.1rem', fontWeight: 700, cursor: editSaving ? 'not-allowed' : 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>✕</button>
            </div>

            <form onSubmit={handleUpdateRestaurant} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>SHOP / BUSINESS NAME</label>
                <input
                  type="text"
                  value={editModalData.name || ''}
                  onChange={(e) => setEditModalData({ ...editModalData, name: e.target.value })}
                  required
                  style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '1rem', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>BUSINESS TYPE</label>
                {(() => {
                  const rawType = String(editModalData.business_type || 'restaurant').trim().toLowerCase();
                  const aliasedType = BUSINESS_TYPE_ALIASES[rawType] || rawType;
                  const resolvedModel = resolveServiceModelForBusinessType(aliasedType);
                  const selectVal = BUSINESS_TYPE_METADATA[aliasedType]
                    ? aliasedType
                    : (resolvedModel === 'hotel' ? 'hotel_resort' : resolvedModel === 'cinema' ? 'cinema_theatre' : 'restaurant');
                  return (
                    <select
                      value={selectVal}
                      onChange={(e) => {
                        const bType = e.target.value;
                        const sModel = resolveServiceModelForBusinessType(bType);
                        setEditModalData({ ...editModalData, business_type: bType, service_model: sModel });
                      }}
                      style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '1rem', outline: 'none', background: '#FFFFFF', fontWeight: 700, boxSizing: 'border-box' }}
                    >
                      {BUSINESS_TYPES.map((bt) => {
                        const meta = BUSINESS_TYPE_METADATA[bt] || { icon: '🍽️', label: bt };
                        return (
                          <option key={bt} value={bt}>
                            {meta.icon} {meta.label}
                          </option>
                        );
                      })}
                    </select>
                  );
                })()}
              </div>

              {/* Dynamic Capacity Inputs for Hotels, Cinemas, Restaurants */}
              {(editModalData.service_model === 'cinema' || editModalData.business_type === 'cinema_theatre') ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>AUDITORIUM SCREENS</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={editModalData.total_screens ?? 3}
                      onChange={(e) => setEditModalData({ ...editModalData, total_screens: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>TOTAL SEATS</label>
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      value={editModalData.total_seats ?? 150}
                      onChange={(e) => setEditModalData({ ...editModalData, total_seats: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              ) : (editModalData.service_model === 'hotel' || editModalData.business_type === 'hotel_resort') ? (
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>TOTAL GUEST ROOMS / SUITES</label>
                  <input
                    type="number"
                    min="0"
                    max="1000"
                    value={editModalData.total_rooms ?? 20}
                    onChange={(e) => setEditModalData({ ...editModalData, total_rooms: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                    style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                  />
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>
                      {editModalData.service_model === 'counter' ? 'TOTAL SERVICE COUNTERS' : 'TOTAL DINING TABLES'}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="500"
                      value={editModalData.total_tables ?? 20}
                      onChange={(e) => setEditModalData({ ...editModalData, total_tables: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                      style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  {editModalData.service_model !== 'counter' && (
                    <>
                      <div>
                        <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>AC CABINS</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={editModalData.total_cabins ?? 0}
                          onChange={(e) => setEditModalData({ ...editModalData, total_cabins: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                          style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>VIP BOOTHS</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={editModalData.total_vip ?? 0}
                          onChange={(e) => setEditModalData({ ...editModalData, total_vip: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0) })}
                          style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>SUBSCRIPTION PLAN TIER</label>
                  <select
                    value={String(editModalData.plan_tier || 'pro').toLowerCase()}
                    onChange={(e) => setEditModalData({ ...editModalData, plan_tier: e.target.value })}
                    style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', outline: 'none', background: '#FFFFFF', fontWeight: 700, boxSizing: 'border-box' }}
                  >
                    {(Array.isArray(plansList) && plansList.length > 0 ? plansList : Object.values(SAAS_PLANS)).map((p) => {
                      const pKey = String(p.key || '').toLowerCase();
                      const ind = String(p.industry || '').toLowerCase();
                      const model = String(editModalData.service_model || '').toLowerCase();
                      const compatible = !ind || ind === 'all' || (model === 'cinema' ? ind === 'cinema' : model === 'hotel' ? ind === 'hotel' : ind === 'restaurant');
                      if (!compatible && pKey !== String(editModalData.plan_tier || '').toLowerCase()) return null;
                      return (
                        <option key={pKey} value={pKey}>
                          {p.name || pKey} (₹{Number(p.price || 0)})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>ORDER VERIFICATION MODE</label>
                  <select
                    value={editModalData.table_verification_mode || ((editModalData.service_model === 'cinema' || editModalData.business_type === 'cinema_theatre') ? 'QR_ONLY' : 'GPS_WITH_STAFF_FALLBACK')}
                    onChange={(e) => setEditModalData({ ...editModalData, table_verification_mode: e.target.value })}
                    style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', outline: 'none', background: '#FFFFFF', fontWeight: 700, boxSizing: 'border-box' }}
                  >
                    <option value="QR_ONLY">QR_ONLY (Cryptographic QR Only)</option>
                    <option value="GPS_WITH_STAFF_FALLBACK">GPS_WITH_STAFF_FALLBACK (Geo + Staff)</option>
                    <option value="GPS_ONLY">GPS_ONLY (Strict Geofence)</option>
                    <option value="STAFF_ONLY">STAFF_ONLY (Staff Approval)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>PHONE / WHATSAPP</label>
                  <input
                    type="tel"
                    placeholder="e.g. 9876543210"
                    value={editModalData.phone || editModalData.whatsapp_number || ''}
                    onChange={(e) => setEditModalData({ ...editModalData, phone: e.target.value, whatsapp_number: e.target.value })}
                    style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>STORE ADDRESS</label>
                  <input
                    type="text"
                    placeholder="City, locality, street"
                    value={editModalData.address || ''}
                    onChange={(e) => setEditModalData({ ...editModalData, address: e.target.value })}
                    style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>OWNER EMAIL (OPTIONAL / RECOVERY)</label>
                <input
                  type="email"
                  placeholder="e.g. owner@example.com"
                  value={editModalData.owner_email || ''}
                  onChange={(e) => setEditModalData({ ...editModalData, owner_email: e.target.value })}
                  style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>OWNER USERNAME</label>
                <input
                  type="text"
                  value={editModalData.owner_username || ''}
                  onChange={(e) => setEditModalData({ ...editModalData, owner_username: e.target.value })}
                  required
                  style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark)', marginBottom: '4px', display: 'block' }}>RESET PASSWORD (OPTIONAL)</label>
                <input
                  type="text"
                  minLength={6}
                  placeholder="Enter new password to reset (min 6 chars)"
                  value={editModalData.owner_password || ''}
                  onChange={(e) => setEditModalData({ ...editModalData, owner_password: e.target.value })}
                  style={{ width: '100%', padding: '11px 14px', borderRadius: '12px', border: '1.5px solid var(--border-light)', fontSize: '0.9rem', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E2E8F0', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', cursor: 'pointer', margin: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: '1rem', flexShrink: 0 }}>⚡</span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '0.82rem', color: '#1E293B', display: 'block' }}>Counter Quick POS & Instant Token Billing</strong>
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Enable or disable counter billing and takeaway tokens for this shop</span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={editModalData.counter_ordering_enabled === 1 || editModalData.counter_ordering_enabled === true || editModalData.counter_ordering_enabled === '1' || editModalData.counter_ordering_enabled === 'true'}
                    onChange={(e) => setEditModalData({ ...editModalData, counter_ordering_enabled: e.target.checked ? 1 : 0 })}
                    style={{ width: '18px', height: '18px', accentColor: 'var(--primary-emerald)', cursor: 'pointer', flexShrink: 0 }}
                  />
                </label>

                <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 200px' }}>
                    <span style={{ fontSize: '1rem', flexShrink: 0 }}>🛎️</span>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '0.82rem', color: '#1E293B', display: 'block' }}>Call Staff / Seat Assistance Override</strong>
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Cinema default is OFF unless turned ON per plan or per shop</span>
                    </div>
                  </div>
                  <select
                    value={
                      editModalData.seat_assistance_enabled === 1 || editModalData.seat_assistance_enabled === true || editModalData.seat_assistance_enabled === '1'
                        ? '1'
                        : (editModalData.seat_assistance_enabled === 0 || editModalData.seat_assistance_enabled === false || editModalData.seat_assistance_enabled === '0' ? '0' : 'inherit')
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditModalData({
                        ...editModalData,
                        seat_assistance_enabled: val === 'inherit' ? null : (val === '1' ? 1 : 0)
                      });
                    }}
                    style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    <option value="inherit">Follow Plan Default</option>
                    <option value="1">Force Enable (ON)</option>
                    <option value="0">Force Disable (OFF)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '14px' }}>
                <button type="button" disabled={editSaving} onClick={() => setEditModalData(null)} className="sa-btn sa-btn-secondary" style={{ flex: '1 1 130px' }}>Cancel</button>
                <button type="submit" disabled={editSaving} className="sa-btn sa-btn-accent" style={{ flex: '1 1 150px' }}>{editSaving ? 'Saving...' : '💾 Save Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 💬 WhatsApp Support Modal */}
      {showWhatsappModal && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 10000,
            background: 'rgba(10, 35, 21, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
          onClick={() => setShowWhatsappModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="WhatsApp Support Portal"
            onClick={e => e.stopPropagation()}
            style={{
            background: '#FFFFFF', borderRadius: '24px', maxWidth: '480px', width: '100%',
            maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
            padding: 'clamp(18px, 4vw, 28px) clamp(16px, 4vw, 24px)', boxShadow: '0 25px 60px rgba(0,0,0,0.45)', border: '2px solid #22C55E', position: 'relative'
          }}>
            <button
              type="button"
              onClick={() => setShowWhatsappModal(false)}
              aria-label="Close modal"
              style={{
                position: 'absolute', top: '14px', right: '14px', background: '#F3F4F6',
                border: 'none', width: '38px', height: '38px', borderRadius: '50%',
                cursor: 'pointer', fontWeight: 900, color: '#4B5563', display: 'flex',
                alignItems: 'center', justifyContent: 'center'
              }}
            >
              ✕
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px', paddingRight: '40px' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '14px', background: '#DCFCE7', color: '#15803D', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #86EFAC', flexShrink: 0 }}>
                <MessageSquare size={22} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0F172A' }}>💬 WhatsApp Support Portal</h3>
                <p style={{ margin: 0, fontSize: '0.76rem', color: '#64748B', fontWeight: 600 }}>
                  Manage the platform support contact shown to businesses.
                </p>
              </div>
            </div>

            <form onSubmit={async (e) => {
              e.preventDefault();
              setWhatsappError('');
              const digits = String(masterWhatsapp || '').replace(/[^0-9]/g, '');
              let canonical = '';
              if (digits.length === 10 && /^[6-9]/.test(digits)) {
                canonical = `91${digits}`;
              } else if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
                canonical = digits;
              } else {
                setWhatsappError('Enter a valid 10-digit Indian mobile number.');
                return;
              }

              setWhatsappSaving(true);
              try {
                const res = await fetch('/api/superadmin/settings', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                  body: JSON.stringify({ support_whatsapp: canonical })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.message || data.error || 'Failed to update');
                setMasterWhatsapp(canonical);
                setPaymentKeys(prev => ({ ...prev, support_whatsapp: canonical }));
                setToastMessage('✓ WhatsApp support number updated');
                setShowWhatsappModal(false);
              } catch (err) {
                setWhatsappError(err.message || 'Unable to update WhatsApp number. Please try again.');
              } finally {
                setWhatsappSaving(false);
              }
            }} style={{ marginTop: '16px' }}>

              {whatsappError && (
                <div style={{ padding: '10px 14px', background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#B91C1C', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 800, marginBottom: '14px' }}>
                  ⚠️ {whatsappError}
                </div>
              )}

              <div style={{ marginBottom: '16px', width: '100%', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 900, color: '#475569', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  MASTER PLATFORM WHATSAPP
                </label>
                <div style={{ display: 'flex', gap: '8px', width: '100%', boxSizing: 'border-box' }}>
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: '4px',
                    padding: '0 10px', background: '#F8FAFC', border: '1.5px solid #CBD5E1',
                    borderRadius: '12px', fontSize: '0.86rem', fontWeight: 900, color: '#334155',
                    flexShrink: 0
                  }}>
                    <span>🇮🇳</span>
                    <span>+91</span>
                  </div>
                  <input
                    type="tel"
                    required
                    placeholder="9876543210"
                    value={masterWhatsapp.replace(/^91/, '')}
                    onChange={e => {
                      const clean = e.target.value.replace(/[^0-9]/g, '');
                      setMasterWhatsapp(clean ? `91${clean}` : '');
                      setWhatsappError('');
                    }}
                    maxLength={10}
                    style={{
                      flex: 1, minWidth: 0, width: '100%', padding: '12px 14px', borderRadius: '12px',
                      border: '1.5px solid #CBD5E1', fontSize: '0.96rem', fontWeight: 800,
                      color: '#0F172A', boxSizing: 'border-box'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', gap: '4px' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 600 }}>
                    India (+91) • 10-digit mobile number
                  </span>
                  {masterWhatsapp && (
                    <span style={{ fontSize: '0.70rem', color: '#16A34A', fontWeight: 800, wordBreak: 'break-all' }}>
                      Preview: https://wa.me/{masterWhatsapp.replace(/[^0-9]/g, '')}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowWhatsappModal(false)}
                  className="sa-btn sa-btn-secondary"
                  style={{ flex: '1 1 120px', minHeight: '44px', fontWeight: 800 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={whatsappSaving}
                  className="sa-btn sa-btn-primary"
                  style={{
                    flex: '2 1 160px', minHeight: '44px', fontWeight: 900,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                    background: '#16A34A', borderColor: '#16A34A',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {whatsappSaving ? (
                    <>
                      <RefreshCw size={16} className="spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <MessageSquare size={16} />
                      <span className="sa-desktop-only">Save WhatsApp Number</span>
                      <span className="sa-mobile-only">Save Number</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Global Toast Notification Popup */}
      {toastMessage && (
        <div className="sa-toast-popup" style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 11000,
          background: '#0F172A', color: '#FFFFFF', padding: '12px 20px',
          borderRadius: '14px', boxShadow: '0 10px 30px rgba(0,0,0,0.3)',
          border: '1.5px solid #22C55E', fontSize: '0.84rem', fontWeight: 800,
          display: 'flex', alignItems: 'center', gap: '8px',
          animation: 'fadeInUp 0.25s ease', boxSizing: 'border-box'
        }}>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 🎁 Grant Free Access Modal */}
      <GrantFreeAccessModal
        resto={grantModalResto}
        plansList={plansList}
        isOpen={!!grantModalResto}
        onClose={() => setGrantModalResto(null)}
        onConfirmGrant={async (restoId, grantData) => {
          const res = await grantFreeAccess(restoId, grantData, token);
          await loadData();
          if (selectedTenant360?.id === restoId) {
            setSelectedTenant360(prev => prev ? {
              ...prev,
              is_vip: true,
              is_complimentary: true,
              subscription_type: 'ADMIN_GRANTED',
              mandate_status: 'admin_granted',
              plan_name: res?.plan_name || prev.plan_name || 'Enterprise VIP Access',
              effective_plan_tier: res?.plan_key || prev.effective_plan_tier || 'enterprise',
              plan_tier: res?.plan_key || prev.plan_tier,
              plan_price: 0,
              effective_plan_price: 0,
              access_until: res?.access_until || prev.access_until
            } : null);
            setTenant360RefreshTick(t => t + 1);
          }
          return res;
        }}
      />

      {/* 🔍 Shop 360 Drawer */}
      {Boolean(selectedTenant360) && (
        <Suspense fallback={null}>
          <TenantDetailsView
            resto={selectedTenant360}
            isOpen={Boolean(selectedTenant360)}
            refreshKey={tenant360RefreshTick}
            defaultTrialDays={parseInt(paymentKeys?.default_trial_days, 10) || 16}
            onClose={() => setSelectedTenant360(null)}
            onImpersonate={handleImpersonate}
            onEdit={(r) => setEditModalData(r)}
            onGrantFree={(r) => setGrantModalResto(r)}
            onRevokeFree={(r) => setRevokeModalResto(r)}
            onToggleActive={handleToggleActive}
            onDelete={handleDeleteRestaurant}
            onCustomDomainUpdated={(id, nextVal) => {
              setRestaurants(prev => prev.map(item => Number(item.id) === Number(id) ? { ...item, custom_domain_enabled: nextVal } : item));
            }}
            onCustomDealUpdated={(id, deal) => {
              setRestaurants(prev => prev.map(item => {
                if (Number(item.id) !== Number(id)) return item;
                const isVip = Boolean(item.is_vip || item.is_complimentary);
                const nextMonthly = isVip ? 0 : (deal.custom_plan_price ? Number(deal.custom_plan_price) : Number(item.plan_price || 0));
                const isYearly = String(item.billing_cycle || '').toLowerCase() === 'yearly';
                return {
                  ...item,
                  feature_overrides: deal.feature_overrides,
                  custom_plan_price: deal.custom_plan_price,
                  effective_plan_price: nextMonthly,
                  recurring_amount: isVip ? 0 : (isYearly ? nextMonthly * 10 : nextMonthly)
                };
              }));
            }}
            token={token}
          />
        </Suspense>
      )}

      
      {/* 📢 Super Admin 2.2 Luxury Global Broadcast Modal */}
      {showAnnounceModal && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 10000,
            background: 'rgba(10, 35, 21, 0.82)', backdropFilter: 'blur(10px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '14px'
          }}
          onClick={() => { if (!announceSubmitting) setShowAnnounceModal(false); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Global Broadcast Center"
            onClick={e => e.stopPropagation()}
            style={{
            background: '#FFFFFF', borderRadius: '20px', maxWidth: '620px', width: '100%',
            padding: 'clamp(16px, 4vw, 24px) clamp(14px, 4vw, 20px)', boxShadow: '0 25px 60px -15px rgba(0,0,0,0.35)', border: '1.5px solid rgba(212, 175, 55, 0.4)',
            maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box', position: 'relative', display: 'flex', flexDirection: 'column', gap: '16px'
          }}>
            {/* Close Button */}
            <button
              type="button"
              disabled={announceSubmitting}
              onClick={() => setShowAnnounceModal(false)}
              aria-label="Close broadcast modal"
              style={{
                position: 'absolute', top: '14px', right: '14px', background: '#F1F5F9',
                border: 'none', width: '38px', height: '38px', borderRadius: '50%',
                cursor: announceSubmitting ? 'not-allowed' : 'pointer', fontWeight: 800, color: '#64748B', display: 'flex',
                alignItems: 'center', justifyContent: 'center', zIndex: 10, transition: 'all 0.15s ease',
                opacity: announceSubmitting ? 0.6 : 1
              }}
            >
              ✕
            </button>

            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)', color: '#DFBA67', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid rgba(212, 175, 55, 0.3)', flexShrink: 0 }}>
                <Megaphone size={19} />
              </div>
              <div style={{ paddingRight: '42px', minWidth: 0, flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: 'var(--sa-primary)' }}>Global Broadcast Center</h3>
                <span style={{ fontSize: '0.74rem', color: 'var(--sa-text-muted)', fontWeight: 600 }}>Send real-time platform notification banners directly to business admin dashboards</span>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateAnnouncementSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Quick Template Chips */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <label style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--sa-text-main)' }}>
                    ANNOUNCEMENT MESSAGE *
                  </label>
                  <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)' }}>Quick Templates:</span>
                </div>

                {/* Template Chips */}
                <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                  {[
                    { label: '⚡ New Feature', type: 'success', text: '🎉 New Feature Released: WhatsApp Direct Ordering is now live for all businesses!' },
                    { label: '🛠️ Maintenance', type: 'warning', text: '⚠️ Scheduled maintenance tonight from 2:00 AM - 3:00 AM IST. QR menus remain online.' },
                    { label: '📢 System Update', type: 'info', text: 'ℹ️ Platform speed optimization complete. Dashboard loading 40% faster!' },
                  ].map((tpl, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => { setAnnounceMsg(tpl.text); if (tpl.type) setAnnounceType(tpl.type); }}
                      style={{
                        padding: '4px 8px', fontSize: '0.68rem', fontWeight: 700, borderRadius: '6px',
                        background: '#F1F5F9', border: '1px solid #E2E8F0', color: '#334155', cursor: 'pointer',
                        whiteSpace: 'nowrap', flexShrink: 0
                      }}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  placeholder="Type your broadcast announcement message here..."
                  value={announceMsg}
                  onChange={(e) => setAnnounceMsg(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--sa-border)',
                    fontSize: '0.86rem', outline: 'none', boxSizing: 'border-box', background: 'var(--sa-surface-subtle)',
                    color: 'var(--sa-text-main)', resize: 'vertical'
                  }}
                />
              </div>

              {/* Type Selector with luxury styled pills */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                {[
                  { id: 'info', label: 'ℹ️ Information', color: '#6366F1', bg: 'rgba(99, 102, 241, 0.08)', border: '#6366F1' },
                  { id: 'success', label: '🎉 Feature Release', color: '#10B981', bg: 'rgba(16, 185, 129, 0.08)', border: '#10B981' },
                  { id: 'warning', label: '⚠️ Maintenance', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.08)', border: '#F59E0B' },
                  { id: 'error', label: '🚨 Critical Alert', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.08)', border: '#EF4444' }
                ].map(type => {
                  const isSelected = announceType === type.id;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setAnnounceType(type.id)}
                      style={{
                        padding: '9px 8px', fontSize: '0.74rem', fontWeight: 800, borderRadius: '10px',
                        cursor: 'pointer', transition: 'all 0.15s ease', textAlign: 'center',
                        border: isSelected ? `2px solid ${type.color}` : '1px solid #E2E8F0',
                        background: isSelected ? type.bg : '#FFFFFF',
                        color: isSelected ? type.color : '#64748B',
                        boxShadow: isSelected ? '0 2px 6px rgba(0,0,0,0.06)' : 'none'
                      }}
                    >
                      {type.label}
                    </button>
                  );
                })}
              </div>

              {/* 1:1 Live Replica Preview */}
              {announceMsg.trim() && (() => {
                const previewThemes = {
                  warning: { bg: 'linear-gradient(135deg, #78350F 0%, #92400E 100%)', border: '#F59E0B', text: '#FEF3C7', icon: '#FDE68A', badge: 'MAINTENANCE ALERT', badgeBg: 'rgba(245,158,11,0.25)', badgeBorder: 'rgba(245,158,11,0.45)', badgeText: '#FDE68A' },
                  success: { bg: 'linear-gradient(135deg, #167A55 0%, #065F46 100%)', border: '#10B981', text: '#EAF4EE', icon: '#6EE7B7', badge: 'NEW FEATURE RELEASE', badgeBg: 'rgba(16,185,129,0.25)', badgeBorder: 'rgba(16,185,129,0.45)', badgeText: '#A7F3D0' },
                  error: { bg: 'linear-gradient(135deg, #7F1D1D 0%, #991B1B 100%)', border: '#EF4444', text: '#FEF2F2', icon: '#FCA5A5', badge: 'CRITICAL SYSTEM ALERT', badgeBg: 'rgba(239,68,68,0.25)', badgeBorder: 'rgba(239,68,68,0.45)', badgeText: '#FECACA' },
                  info: { bg: 'linear-gradient(135deg, #1E1B4B 0%, #312E81 100%)', border: '#6366F1', text: '#EEF2FF', icon: '#FBBF24', badge: 'PLATFORM ANNOUNCEMENT', badgeBg: 'rgba(99,102,241,0.25)', badgeBorder: 'rgba(99,102,241,0.45)', badgeText: '#C7D2FE' }
                };
                const pt = previewThemes[announceType] || previewThemes.info;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--sa-text-muted)', letterSpacing: '0.04em' }}>
                        👁️ Live Business Dashboard Preview:
                      </span>
                      <span style={{ fontSize: '0.66rem', color: '#10B981', fontWeight: 700 }}>● Exact Shop Replica</span>
                    </div>
                    <div style={{
                      background: pt.bg, borderRadius: '12px', padding: '11px 16px', color: pt.text, fontSize: '0.80rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', boxShadow: '0 6px 18px rgba(0,0,0,0.18)', border: `1px solid ${pt.border}`
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
                        <Megaphone size={15} color={pt.icon} style={{ flexShrink: 0 }} />
                        <span style={{ fontSize: '0.64rem', fontWeight: 800, padding: '2px 7px', borderRadius: '9999px', background: pt.badgeBg, border: `1px solid ${pt.badgeBorder}`, color: pt.badgeText, textTransform: 'uppercase', letterSpacing: '0.04em', flexShrink: 0 }}>
                          {pt.badge}
                        </span>
                        <span style={{ wordBreak: 'break-word', overflowWrap: 'anywhere', fontWeight: 600, flex: '1 1 160px', minWidth: 0 }}>
                          {announceMsg}
                        </span>
                      </div>
                      <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: '0.70rem', flexShrink: 0 }}>
                        ✕
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={announceSubmitting}
                className="sa-btn sa-btn-accent"
                style={{ padding: '12px', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
              >
                <Megaphone size={16} />
                <span>{announceSubmitting ? 'Broadcasting Announcement...' : 'Broadcast Notice Now'}</span>
              </button>
            </form>

            {/* Active Broadcasts History */}
            <div style={{ borderTop: '1px solid var(--sa-border)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h4 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 900, color: 'var(--sa-text-main)' }}>
                  Active Broadcast Banners ({announcementsList.length})
                </h4>
                {announcementsList.length > 0 && (
                  <button
                    type="button"
                    disabled={announceSubmitting}
                    onClick={handleClearAllAnnouncements}
                    className="sa-btn sa-btn-danger sa-btn-sm"
                    style={{ fontSize: '0.70rem', padding: '6px 10px', flexShrink: 0, opacity: announceSubmitting ? 0.65 : 1 }}
                  >
                    Clear All
                  </button>
                )}
              </div>

              {announcementsList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px', background: '#F8FAFC', borderRadius: '12px', border: '1px dashed #CBD5E1', color: 'var(--sa-text-muted)', fontSize: '0.78rem', fontWeight: 600 }}>
                  No active broadcast notices. Dashboard banners are clean.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '200px', overflowY: 'auto' }}>
                  {announcementsList.map(a => (
                    <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0', gap: '10px' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                          <span style={{ fontSize: '0.64rem', fontWeight: 900, background: a.type === 'warning' ? '#FEF3C7' : a.type === 'success' ? '#DCFCE7' : '#EFF6FF', color: a.type === 'warning' ? '#B45309' : a.type === 'success' ? '#15803D' : '#1E40AF', padding: '1px 6px', borderRadius: '4px' }}>
                            {(a.type || 'info').toUpperCase()}
                          </span>
                          <span style={{ fontSize: '0.68rem', color: 'var(--sa-text-muted)' }}>
                            {parseSaDateSafe(a.created_at)?.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' }) || ''}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.80rem', fontWeight: 700, color: 'var(--sa-text-main)', wordBreak: 'break-word' }}>
                          {a.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        className="sa-btn sa-btn-danger sa-btn-sm"
                        style={{ padding: '6px 8px', fontSize: '0.70rem', flexShrink: 0 }}
                        title="Delete announcement"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ⚠️ Revoke Free Access Modal */}
      <RevokeFreeAccessModal
        resto={revokeModalResto}
        isOpen={!!revokeModalResto}
        onClose={() => setRevokeModalResto(null)}
        onConfirmRevoke={async (restoId) => {
          const res = await revokeFreeAccess(restoId, token);
          await loadData();
          if (selectedTenant360?.id === restoId) {
            setSelectedTenant360(prev => prev ? {
              ...prev,
              is_vip: false,
              is_complimentary: false,
              subscription_type: 'PAID',
              mandate_status: res?.post_revoke_state === 'PAID_ACTIVE' ? 'active' : 'cancelled',
              plan_name: `${(prev.plan_tier || 'pro').toUpperCase()} Plan`,
              effective_plan_price: prev.plan_price || 999
            } : null);
            setTenant360RefreshTick(t => t + 1);
          }
          return res;
        }}
      />

      {/* ⚡ Production Switch Confirmation Modal */}
      {prodModalOpen && (
        <div
          onClick={() => { if (!keysSaving) closeProdModal(); }}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            zIndex: 99999, padding: '16px'
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Enable Cashfree Production Mode"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF', borderRadius: '18px', maxWidth: '520px', width: '100%',
              maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
              padding: 'clamp(16px, 4vw, 24px)', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', border: '2px solid #F59E0B'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem', flexShrink: 0 }}>
                ⚡
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#1E293B' }}>
                  Enable Cashfree Production Mode?
                </h3>
                <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>
                  High Security Environment Transition
                </span>
              </div>
            </div>

            <div style={{ background: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: '12px', padding: '14px', marginBottom: '16px', fontSize: '0.80rem', color: '#92400E', lineHeight: '1.45' }}>
              <strong>⚠️ CRITICAL NOTICE:</strong> Switching to <strong>PRODUCTION</strong> enables live payment transactions. All subscriber checkouts, UPI mandates, and automatic recurring renewals will charge <strong>REAL MONEY</strong> on customer accounts.
            </div>

            {prodError && (
              <div style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#B91C1C', padding: '10px 14px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 800, marginBottom: '14px' }}>
                ⚠️ {prodError}
              </div>
            )}

            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!prodConfirmChecked) {
                setProdError('You must check the confirmation checkbox to proceed.');
                return;
              }
              if (!prodPassword) {
                setProdError('Super Admin password is required.');
                return;
              }
              setKeysSaving(true);
              setProdError('');
              try {
                const res = await fetch('/api/superadmin/settings', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                  body: JSON.stringify({
                    cashfree_env: 'production',
                    cashfree_app_id: paymentKeys.cashfree_app_id || '',
                    cashfree_secret_key: paymentKeys.cashfree_secret_key || '',
                    currentPassword: prodPassword,
                    confirm_production_switch: true
                  })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                  setKeysMsg('✅ Switched to Production mode successfully!');
                  setPaymentKeys(prev => ({ ...prev, cashfree_env: 'production', _saved_env: 'production' }));
                  setProdModalOpen(false);
                  setProdPassword('');
                  setProdConfirmChecked(false);
                } else {
                  setProdError(data.message || data.error || 'Failed to switch to Production');
                }
              } catch (err) {
                setProdError('Network error: ' + err.message);
              } finally {
                setKeysSaving(false);
              }
            }}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '6px' }}>
                  🔑 ENTER SUPER ADMIN PASSWORD:
                </label>
                <input
                  type="password"
                  required
                  placeholder="Master Super Admin password"
                  value={prodPassword}
                  onChange={(e) => setProdPassword(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '20px' }}>
                <input
                  type="checkbox"
                  id="prod_confirm_check"
                  checked={prodConfirmChecked}
                  onChange={(e) => setProdConfirmChecked(e.target.checked)}
                  style={{ marginTop: '3px', width: '16px', height: '16px', cursor: 'pointer', flexShrink: 0 }}
                />
                <label htmlFor="prod_confirm_check" style={{ fontSize: '0.78rem', color: '#334155', fontWeight: 700, cursor: 'pointer', lineHeight: '1.4' }}>
                  I understand this will enable Cashfree production payments and live customer transactions.
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  disabled={keysSaving}
                  onClick={closeProdModal}
                  className="sa-btn sa-btn-secondary"
                  style={{ padding: '10px 16px', fontWeight: 800 }}
                >
                  Cancel (Stay Sandbox)
                </button>
                <button
                  type="submit"
                  disabled={keysSaving}
                  className="sa-btn sa-btn-primary"
                  style={{ padding: '10px 20px', fontWeight: 900, background: '#D97706', borderColor: '#D97706', color: '#FFFFFF' }}
                >
                  {keysSaving ? 'Verifying...' : '⚡ Confirm & Enable Production'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
