import QRCode from 'qrcode';
import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { fetchCategories, fetchDishes, toggleDishAvailability, toggleCategoryActive, reorderCategories, deleteDish, deleteCategory, fetchRestaurantInfo, updateDishPrice, fetchAnnouncements, fetchAdminOrders, updateOrderStatus, uploadImage, fetchServiceRequests, resolveServiceRequest, approvePresenceRequest, rejectPresenceRequest, fetchAdminAnalytics, exportAdminAnalyticsCSV, exportAdminAnalyticsXLSX, fetchAdminCombos, createCombo, updateCombo, deleteCombo, toggleComboAvailability, optimizeDatabase, updateTenantSettings, generateQrTokensApi, fetchAdminSubscriptionStatus } from '../../api/client';
import { getPlanDetails, getPlansForIndustry } from '../../config/plans';
import { normalizeSpaceType, normalizeSpaceNumber } from '../../utils/qrSecurity';
import { getSpaceConfig, resolveBusinessProfile, getBusinessTerminology } from '../../utils/businessTaxonomy';
import { resolveTenantCapabilities } from '../../utils/planCapabilities';
import { soundManager, unlockNotificationSound, playKitchenSiren, stopKitchenSiren, playPresenceAlert, stopPresenceAlert, playWaiterAlert, stopWaiterAlert, subscribeAudioState, isNotificationSoundReady } from '../../utils/soundManager';
import { ensureAdminPushSubscription, registerTouchQrServiceWorker, removeAdminPushSubscription, requestScreenWakeLock } from '../../utils/pushNotifications';
import { getCurrencySymbol, formatPriceNumber } from '../../utils/currencyHelper';
import { formatOrderLabel, formatOrderBillNumber, resolveBusinessOrderNumber, resolveTakeawayToken } from '../../utils/orderNumberHelper';
import { resolveTheme } from '../../constants/themes';
import DishFormModal from './DishFormModal';
import CategoryFormModal from './CategoryFormModal';
import ComboFormModal from './ComboFormModal';
import { Plus, Edit, Trash2, Eye, EyeOff, LogOut, ArrowLeft, Layers, Utensils, QrCode, Printer, Settings, Star, CheckCircle, Lock, ExternalLink, Megaphone, MessageSquare, Palette, Sparkles, Clock, CheckCircle2, XCircle, Upload, X, BarChart2, TrendingUp, Download, Award, MapPin, RefreshCw, CreditCard } from 'lucide-react';

import PaymentModal from '../PaymentModal';
import DayClosingModal from './DayClosingModal';
import { calculateBillDetails, formatOrderLocation, buildUpiPaymentUri } from '../../utils/billingHelper';
import { startAnalyticsPolling } from '../../utils/analyticsPolling';
import { safeStorageGet, safeStorageSet, safeStorageRemove } from '../../utils/chunkRecovery';
import { buildTqMarkSvgHtml } from '../../utils/standeeTemplates';
import ErrorBoundary from '../ErrorBoundary';

import './styles/Admin.css';
import AdminSidebar from './components/AdminSidebar';
import AdminHeader from './components/AdminHeader';
import PlanLockedCard from './components/PlanLockedCard';
import AdminBottomNavigation from './components/AdminBottomNavigation';
import SectionSkeleton from '../Common/SectionSkeleton';
import { canAccessAdminTab } from './adminNavigation';
import HomeView from './views/HomeView';
const OrdersView = lazy(() => import('./views/OrdersView'));
const AnalyticsView = lazy(() => import('./views/AnalyticsView'));
const MenuView = lazy(() => import('./views/MenuView'));
const SetupView = lazy(() => import('./views/SetupView'));
const QrGeneratorView = lazy(() => import('./views/QrGeneratorView'));
const NotificationView = lazy(() => import('./views/NotificationView'));
const SupportView = lazy(() => import('./views/SupportView'));
const OffersView = lazy(() => import('./views/OffersView'));
const CustomersView = lazy(() => import('./views/CustomersView'));
const BillingView = lazy(() => import('./views/BillingView'));
const PosBillingView = lazy(() => import('./views/PosBillingView'));
const ReviewView = lazy(() => import('./views/ReviewView'));

const escapeHtml = (val) => String(val ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const safeParseItems = (rawItems) => {
  if (!rawItems) return [];
  if (Array.isArray(rawItems)) return rawItems;
  if (typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }
  return [];
};

const safeParseModifiers = (rawModifiers) => {
  if (!rawModifiers) return [];
  if (Array.isArray(rawModifiers)) return rawModifiers;
  if (typeof rawModifiers === 'string') {
    try {
      const parsed = JSON.parse(rawModifiers);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const VALID_ADMIN_TABS = new Set([
  'home', 'orders', 'floor-map', 'service-requests', 'kds', 'pos',
  'dishes', 'categories', 'combos', 'analytics', 'customers', 'offers', 'reviews',
  'qr-generator', 'billing', 'subscription', 'notifications', 'support', 'settings'
]);

const VALID_SETUP_SECTIONS = new Set([
  'profile', 'menu-preferences', 'orders-devices', 'subscription', 'location', 'security', 'database'
]);

const normalizeSetupSection = (raw) => {
  if (!raw) return null;
  if (raw === 'devices') return 'orders-devices';
  if (raw === 'billing') return 'subscription';
  if (raw === 'gps') return 'location';
  if (raw === 'credentials') return 'security';
  if (raw === 'database-tools' || raw === 'optimize') return 'database';
  return VALID_SETUP_SECTIONS.has(raw) ? raw : null;
};

const getInitialAdminTabFromUrl = () => {
  if (typeof window === 'undefined') return 'home';
  try {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    if (tabParam && VALID_ADMIN_TABS.has(tabParam)) {
      return tabParam;
    }
  } catch { }
  return 'home';
};

const getInitialSetupSectionFromUrl = () => {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeSetupSection(new URLSearchParams(window.location.search).get('section'));
  } catch { }
  return null;
};

export default function AdminDashboard({
  token,
  username,
  slug: propSlug = '',
  isImpersonating: propIsImpersonating = false,
  impersonatedRestoName: propImpersonatedRestoName = '',
  onExitImpersonation,
  onLogout,
  onReturnToMenu,
  onTokenUpdated
}) {
  const isImpersonating = propIsImpersonating || safeStorageGet('touchqr_superadmin_impersonating', '', 'local') === 'true';
  const impersonatedRestoName = propImpersonatedRestoName || safeStorageGet('touchqr_impersonated_resto_name', '', 'local') || '';

  const handleDashboardLogout = (expectedToken = null) => {
    const tok = (typeof expectedToken === 'string' && expectedToken) ? expectedToken : token;
    if (tok && !isImpersonating) void removeAdminPushSubscription(tok);
    if (onLogout) onLogout(expectedToken);
  };

  const handleExitImpersonation = async () => {
    if (onExitImpersonation) {
      onExitImpersonation();
    } else {
      safeStorageRemove('touchqr_superadmin_impersonating', 'local');
      safeStorageRemove('touchqr_impersonated_resto_name', 'local');
      safeStorageRemove('touchqr_impersonated_resto_id', 'local');
      safeStorageRemove('touchqr_admin_token', 'local');
      safeStorageRemove('touchqr_admin_user', 'local');
      safeStorageRemove('touchqr_admin_slug', 'local');
      window.location.href = '/superadmin';
    }
  };

  const resolveAdminSlug = () => {
    const raw = propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || '';
    return (raw && raw !== 'undefined' && raw !== 'null') ? String(raw).trim() : '';
  };

  const getInitialAdminState = (key, fallback) => {
    try {
      const currentSlug = resolveAdminSlug();
      if (!currentSlug) return fallback;
      const saved = localStorage.getItem(`admin_cache_${currentSlug}_${key}`);
      if (!saved) return fallback;
      const parsed = JSON.parse(saved);
      if (key === 'info') {
        if (!parsed || typeof parsed !== 'object' || !parsed.id) return fallback;
        if (parsed.slug && String(parsed.slug).trim().toLowerCase() !== currentSlug.toLowerCase()) {
          return fallback;
        }
      }
      return parsed;
    } catch {
      return fallback;
    }
  };

  const DEFAULT_FILTER_VISIBILITY = {
    must_try: true, combo: true, special: true, under100: true,
    veg: true, nonveg: true, egg: true, customizable: true
  };

  const buildAdminSettingsForm = (infoData, currentSlug = '') => {
    if (infoData && typeof infoData === 'object') {
      const bizProfile = resolveBusinessProfile(infoData);
      const fallbackSpacePrefix = bizProfile.service_model === 'hotel'
        ? 'room'
        : bizProfile.service_model === 'cinema'
          ? 'cinema_seat'
          : 'table';
      const storedPrefix = currentSlug ? safeStorageGet(`touchqr_table_prefix_${currentSlug}`, '', 'local') : '';
      return {
        id: infoData.id,
        name: infoData.name || '',
        slug: infoData.slug || '',
        tagline: infoData.tagline || '',
        logo: infoData.logo || '',
        phone: infoData.phone || '',
        address: infoData.address || '',
        openingHours: infoData.openingHours || '',
        google_review_url: infoData.google_review_url || '',
        google_maps_url: infoData.google_maps_url || '',
        instagram_url: infoData.instagram_url || '',
        facebook_url: infoData.facebook_url || '',
        website_url: infoData.website_url || '',
        hotel_wifi_ssid: infoData.hotel_wifi_ssid || '',
        hotel_wifi_password: infoData.hotel_wifi_password || '',
        hotel_reception_phone: infoData.hotel_reception_phone || '',
        hotel_breakfast_hours: infoData.hotel_breakfast_hours || '',
        hotel_checkin_time: infoData.hotel_checkin_time || '',
        hotel_checkout_time: infoData.hotel_checkout_time || '',
        hotel_facilities_hours: infoData.hotel_facilities_hours || '',
        hotel_nearby_places: infoData.hotel_nearby_places || '',
        currency_symbol: (infoData.currency_symbol !== null && infoData.currency_symbol !== undefined) ? infoData.currency_symbol : '₹',
        fssai_lic_no: infoData.fssai_lic_no || '',
        resto_type: infoData.resto_type || 'pure_veg',
        business_type: infoData.business_type !== undefined ? infoData.business_type : null,
        food_type: infoData.food_type !== undefined ? infoData.food_type : null,
        service_model: infoData.service_model || bizProfile.service_model || 'dine_in',
        latitude: infoData.latitude !== undefined && infoData.latitude !== null ? infoData.latitude : 26.6500,
        longitude: infoData.longitude !== undefined && infoData.longitude !== null ? infoData.longitude : 84.9167,
        max_distance_meters: infoData.max_distance_meters || 100,
        gst_enabled: infoData.gst_enabled !== undefined ? infoData.gst_enabled : false,
        gstin_number: infoData.gstin_number || '',
        total_tables: infoData.total_tables !== undefined && infoData.total_tables !== null ? Number(infoData.total_tables) : 0,
        total_cabins: infoData.total_cabins !== undefined && infoData.total_cabins !== null ? Number(infoData.total_cabins) : 0,
        total_rooms: infoData.total_rooms !== undefined && infoData.total_rooms !== null ? Number(infoData.total_rooms) : 0,
        total_vip: infoData.total_vip !== undefined && infoData.total_vip !== null ? Number(infoData.total_vip) : 0,
        total_screens: infoData.total_screens !== undefined && infoData.total_screens !== null ? Number(infoData.total_screens) : 0,
        total_seats: infoData.total_seats !== undefined && infoData.total_seats !== null ? Number(infoData.total_seats) : 0,
        inactive_spaces: infoData.inactive_spaces || '',
        table_prefix: storedPrefix || infoData.table_prefix || fallbackSpacePrefix,
        counter_ordering_enabled: Boolean(infoData.counter_ordering_enabled === 1 || infoData.counter_ordering_enabled === true || infoData.counter_ordering_enabled === '1'),
        counter_payment_mode: infoData.counter_payment_mode || infoData.menu_preferences?.counter_payment_mode || 'allow_pay_later',
        order_retention_days: infoData.order_retention_days || (String(infoData.plan_tier || '').toLowerCase() === 'basic' ? 30 : 90),
        custom_domain: infoData.custom_domain || '',
        watermark_removal_enabled: infoData.watermark_removal_enabled === 1 || infoData.watermark_removal_enabled === true || infoData.watermark_removal_enabled === '1',
        custom_domain_enabled: infoData.custom_domain_enabled === 1 || infoData.custom_domain_enabled === true || infoData.custom_domain_enabled === '1',
        analytics_export_enabled: Boolean(
          infoData.is_vip ||
          infoData.is_complimentary ||
          infoData.analytics_export_enabled === 1 ||
          infoData.analytics_export_enabled === true ||
          infoData.analytics_export_enabled === '1'
        ),
        gst_invoice_enabled: (infoData.gst_invoice_enabled !== undefined && infoData.gst_invoice_enabled !== null)
          ? Boolean(infoData.gst_invoice_enabled === 1 || infoData.gst_invoice_enabled === true || infoData.gst_invoice_enabled === '1')
          : true,
        ai_review_enabled: infoData.ai_review_enabled === 1 || infoData.ai_review_enabled === true || infoData.ai_review_enabled === '1',
        ai_review_tone: infoData.ai_review_tone || 'warm',
        ai_review_language: infoData.ai_review_language || 'English',
        ai_brand_instructions: infoData.ai_brand_instructions || '',
        ai_auto_replies: (infoData.ai_auto_replies !== undefined && infoData.ai_auto_replies !== null) ? Boolean(infoData.ai_auto_replies === 1 || infoData.ai_auto_replies === true) : true,
        ai_require_approval: (infoData.ai_require_approval !== undefined && infoData.ai_require_approval !== null) ? Boolean(infoData.ai_require_approval === 1 || infoData.ai_require_approval === true) : true,
        bluetooth_kot_enabled: infoData.bluetooth_kot_enabled === 1 || infoData.bluetooth_kot_enabled === true || infoData.bluetooth_kot_enabled === '1',
        kds_enabled: (infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === 1 || (infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === true || (infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === '1',
        kds_screen_enabled: infoData.kds_screen_enabled !== undefined
          ? infoData.kds_screen_enabled
          : (((infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === 1 || (infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === true || (infoData.kds_enabled ?? infoData.permissions?.kds_enabled) === '1') ? 1 : 0),
        dual_printer_enabled: (infoData.dual_printer_enabled ?? infoData.permissions?.dual_printer_enabled) === 1 || (infoData.dual_printer_enabled ?? infoData.permissions?.dual_printer_enabled) === true || (infoData.dual_printer_enabled ?? infoData.permissions?.dual_printer_enabled) === '1',
        theme_color: infoData.theme_color || 'gold',
        table_verification_mode: infoData.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK',
        staff_verification_timeout_seconds: infoData.staff_verification_timeout_seconds !== undefined ? Number(infoData.staff_verification_timeout_seconds) : 120,
        order_alarm_enabled: infoData.order_alarm_enabled !== undefined ? (infoData.order_alarm_enabled !== false && infoData.order_alarm_enabled !== 0 && infoData.order_alarm_enabled !== '0') : true,
        printer_mode: infoData.printer_mode || 'single',
        printer_paper_width: infoData.printer_paper_width || '80mm',
        auto_print_kot: Boolean(infoData.auto_print_kot === 1 || infoData.auto_print_kot === true),
        auto_print_bill: Boolean(infoData.auto_print_bill === 1 || infoData.auto_print_bill === true),
        upi_id: infoData.upi_id || '',
        upi_payee_name: infoData.upi_payee_name || '',
        print_upi_qr: (infoData.print_upi_qr !== undefined && infoData.print_upi_qr !== null) ? Number(infoData.print_upi_qr) : 1,
        ...(infoData.menu_preferences && typeof infoData.menu_preferences === 'object' ? infoData.menu_preferences : {}),
        menu_preferences: infoData.menu_preferences || {},
        filters_visibility: { ...DEFAULT_FILTER_VISIBILITY, ...infoData.filters_visibility }
      };
    }
    return {
      name: '',
      tagline: '',
      phone: '',
      address: '',
      openingHours: '',
      google_review_url: '',
      google_maps_url: '',
      instagram_url: '',
      facebook_url: '',
      website_url: '',
      hotel_wifi_ssid: '',
      hotel_wifi_password: '',
      hotel_reception_phone: '',
      hotel_breakfast_hours: '',
      hotel_checkin_time: '',
      hotel_checkout_time: '',
      hotel_facilities_hours: '',
      hotel_nearby_places: '',
      currency_symbol: '₹',
      fssai_lic_no: '',
      resto_type: '',
      business_type: null,
      food_type: null,
      service_model: null,
      theme_color: 'gold',
      custom_domain: '',
      total_tables: 0,
      total_cabins: 0,
      total_rooms: 0,
      total_vip: 0,
      total_screens: 0,
      total_seats: 0,
      table_prefix: '',
      counter_ordering_enabled: false,
      counter_payment_mode: 'allow_pay_later',
      watermark_removal_enabled: false,
      custom_domain_enabled: false,
      analytics_export_enabled: false,
      gst_invoice_enabled: false,
      ai_review_enabled: false,
      bluetooth_kot_enabled: false,
      kds_enabled: false,
      kds_screen_enabled: 0,
      dual_printer_enabled: false,
      latitude: 26.6500,
      longitude: 84.9167,
      max_distance_meters: 100,
      gst_enabled: false,
      gstin_number: '',
      order_retention_days: 90,
      table_verification_mode: 'GPS_WITH_STAFF_FALLBACK',
      staff_verification_timeout_seconds: 120,
      order_alarm_enabled: true,
      upi_id: '',
      upi_payee_name: '',
      print_upi_qr: 1,
      filters_visibility: DEFAULT_FILTER_VISIBILITY
    };
  };

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentModalPlan, setPaymentModalPlan] = useState(null);
  const [billingRefreshSeq, setBillingRefreshSeq] = useState(0);
  const userRole = useMemo(() => {
    try {
      const part = String(token || '').split('.')[1];
      if (!part) return 'restaurant_admin';
      const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
      return String(payload?.role || 'restaurant_admin').toLowerCase();
    } catch {
      return 'restaurant_admin';
    }
  }, [token]);

  const [activeTab, setActiveTab] = useState(getInitialAdminTabFromUrl); // 'home', 'orders', 'dishes', 'analytics', 'settings'

  useEffect(() => {
    if (!canAccessAdminTab(activeTab, userRole)) {
      setActiveTab('home');
    }
  }, [activeTab, userRole]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('touchqr_admin_sidebar_collapsed') === '1'; } catch { return false; }
  });
  const [storeStatusSaving, setStoreStatusSaving] = useState(false);
  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('touchqr_admin_sidebar_collapsed', next ? '1' : '0'); } catch { }
      return next;
    });
  }, []);
  const [initialSetupDrawer, setInitialSetupDrawer] = useState(null);
  const [activeSubPage, setActiveSubPage] = useState(() => (
    getInitialAdminTabFromUrl() === 'settings' ? getInitialSetupSectionFromUrl() : null
  ));
  const [historyRestoreSeq, setHistoryRestoreSeq] = useState(0);
  const latestNavStateRef = useRef({ tab: activeTab, section: activeSubPage });
  latestNavStateRef.current = { tab: activeTab, section: activeSubPage };
  const pendingHistorySyncRef = useRef(false);

  useEffect(() => {
    if (pendingHistorySyncRef.current) {
      pendingHistorySyncRef.current = false;
      return;
    }
    if (activeTab !== 'settings') {
      if (initialSetupDrawer) setInitialSetupDrawer(null);
      if (activeSubPage !== null) setActiveSubPage(null);
    }
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      let changed = false;
      const desiredSection = (activeTab === 'settings' && activeSubPage && VALID_SETUP_SECTIONS.has(activeSubPage)) ? activeSubPage : null;
      if (desiredSection) {
        if (url.searchParams.get('section') !== desiredSection) {
          url.searchParams.set('section', desiredSection);
          changed = true;
        }
      } else if (url.searchParams.has('section')) {
        url.searchParams.delete('section');
        changed = true;
      }
      if (activeTab === 'home') {
        if (url.searchParams.has('tab')) {
          url.searchParams.delete('tab');
          changed = true;
        }
      } else if (url.searchParams.get('tab') !== activeTab) {
        url.searchParams.set('tab', activeTab);
        changed = true;
      }
      if (url.searchParams.has('verified') || url.searchParams.has('status')) {
        const verifiedVal = url.searchParams.get('verified');
        const statusVal = url.searchParams.get('status');
        url.searchParams.delete('verified');
        url.searchParams.delete('status');
        changed = true;
        if (verifiedVal === 'true') {
          setToastMessage(statusVal === 'active'
            ? '🎉 Cashfree Mandate Authorized Successfully! AutoPay is now active.'
            : '⏳ Mandate received and pending bank approval.');
          setTimeout(() => setToastMessage(''), 5000);
        } else if (verifiedVal === 'false') {
          setToastMessage(`⚠️ Mandate verification incomplete (${statusVal || 'cancelled'}). Please retry from Billing.`);
          setTimeout(() => setToastMessage(''), 5000);
        }
      }
      if (changed) {
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch { }
  }, [activeTab, activeSubPage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncTabFromHistory = () => {
      const nextTab = getInitialAdminTabFromUrl();
      const nextSection = nextTab === 'settings' ? getInitialSetupSectionFromUrl() : null;
      setHistoryRestoreSeq(n => n + 1);
      setInitialSetupDrawer(null);
      if (latestNavStateRef.current.tab === nextTab && latestNavStateRef.current.section === nextSection) {
        return;
      }
      pendingHistorySyncRef.current = true;
      setActiveTab(nextTab);
      setActiveSubPage(nextSection);
    };
    window.addEventListener('popstate', syncTabFromHistory);
    return () => window.removeEventListener('popstate', syncTabFromHistory);
  }, []);

  const handleNavigateToSetup = (drawer = null) => {
    setInitialSetupDrawer(drawer);
    setActiveSubPage(normalizeSetupSection(drawer));
    setActiveTab('settings');
  };
  const [categories, setCategories] = useState(() => getInitialAdminState('categories', []));
  const [dishes, setDishes] = useState(() => getInitialAdminState('dishes', []));
  const [announcements, setAnnouncements] = useState(() => { try { const cached = localStorage.getItem('touchqr_cached_announcements'); return cached ? JSON.parse(cached) : []; } catch { return []; } });
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState(() => { try { const raw = localStorage.getItem('touchqr_dismissed_notice_ids'); if (raw) return JSON.parse(raw); const legacy = localStorage.getItem('touchqr_dismissed_notice_id'); return legacy ? [String(legacy)] : []; } catch { return []; } });
  const [dismissingNoticeId, setDismissingNoticeId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [initialBootstrapPending, setInitialBootstrapPending] = useState(() => !(
    Boolean(getInitialAdminState('info', null)?.id) &&
    Boolean(getInitialAdminState('subscription_status', null))
  ));
  const [search, setSearch] = useState('');
  const [selectedCatFilter, setSelectedCatFilter] = useState('all');
  const [editingPriceId, setEditingPriceId] = useState(null);
  const [quickPriceVal, setQuickPriceVal] = useState({ price: '', price_half: '' });

  // QR Code Generator State
  const [tableNumber, setTableNumber] = useState('1');
  const [qrGenerated, setQrGenerated] = useState(false);

  // Live Orders (KOT) & Analytics State
  const [orders, setOrders] = useState(() => getInitialAdminState('orders', []));
  const [serviceRequests, setServiceRequests] = useState([]);
  const [analyticsData, setAnalyticsData] = useState(() => getInitialAdminState('analytics', null));
  const [lifetimeAnalyticsData, setLifetimeAnalyticsData] = useState(() => getInitialAdminState('analytics', null));
  const [billOrderModal, setBillOrderModal] = useState(null);
  const [showModalUpiQr, setShowModalUpiQr] = useState(false);
  const [modalUpiQrUrl, setModalUpiQrUrl] = useState(null);
  const [modalUpiQrSnapshotKey, setModalUpiQrSnapshotKey] = useState(null);
  const [isSettlingOrder, setIsSettlingOrder] = useState(false);
  const [settlingMethod, setSettlingMethod] = useState(null);
  const [settleModalError, setSettleModalError] = useState('');
  const [shouldPrintOnSettle, setShouldPrintOnSettle] = useState(true);
  const modalQrRequestRef = useRef(0);
  const [acceptRoutingModal, setAcceptRoutingModal] = useState(null); // { order, show: true }
  const [isRoutingSubmitting, setIsRoutingSubmitting] = useState(false);
  const [kotFilter, setKotFilter] = useState('all');
  const [prevPendingCount, setPrevPendingCount] = useState(0);
  const [restaurantInfo, setRestaurantInfo] = useState(() => getInitialAdminState('info', null));
  const [exportingReport, setExportingReport] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [showDayClosingModal, setShowDayClosingModal] = useState(false);

  // Settings State
  const [settingsForm, setSettingsForm] = useState(() => buildAdminSettingsForm(getInitialAdminState('info', null), resolveAdminSlug()));
  const settingsFormRef = useRef(settingsForm);
  settingsFormRef.current = settingsForm;

  const [combos, setCombos] = useState(() => getInitialAdminState('combos', []));
  const [comboModalData, setComboModalData] = useState(null);
  const [permissionsGranted, setPermissionsGranted] = useState(false);
  const [masterSupportPhone, setMasterSupportPhone] = useState('');
  const [showOnboardingGuide, setShowOnboardingGuide] = useState(true);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showPrinterModal, setShowPrinterModal] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const acceptingOrders = restaurantInfo?.accepting_orders === undefined || restaurantInfo?.accepting_orders === null
    ? true
    : (restaurantInfo.accepting_orders !== 0 && restaurantInfo.accepting_orders !== false && restaurantInfo.accepting_orders !== '0' && String(restaurantInfo.accepting_orders).toLowerCase() !== 'false');

  const handleToggleStoreStatus = useCallback(async () => {
    if (storeStatusSaving || !token) return;
    const nextAccepting = !acceptingOrders;
    setStoreStatusSaving(true);
    try {
      const res = await fetch('/api/admin/store-status', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ accepting_orders: nextAccepting })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setRestaurantInfo(prev => (prev ? { ...prev, accepting_orders: data.accepting_orders } : prev));
        setSettingsForm(prev => (prev ? { ...prev, accepting_orders: data.accepting_orders } : prev));
        setToastMessage(data.accepting_orders ? '✅ Store is now OPEN for QR orders.' : '⏸️ Store PAUSED — new QR orders disabled.');
        setTimeout(() => setToastMessage(''), 3500);
      } else {
        setToastMessage(`⚠️ ${data.message || data.error || 'Could not update store status.'}`);
        setTimeout(() => setToastMessage(''), 4000);
      }
    } catch (_) {
      setToastMessage('⚠️ Network error while updating store status.');
      setTimeout(() => setToastMessage(''), 4000);
    } finally {
      setStoreStatusSaving(false);
    }
  }, [storeStatusSaving, token, acceptingOrders]);

  useEffect(() => {
    if (!showPrinterModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowPrinterModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPrinterModal]);

  useEffect(() => {
    if (!showHelpModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowHelpModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showHelpModal]);

  const [subscriptionStatus, setSubscriptionStatus] = useState(() => getInitialAdminState('subscription_status', null));
  const isSubBlockedForEffects = Boolean(subscriptionStatus?.billing_required || subscriptionStatus?.is_expired || String(subscriptionStatus?.status || '').toLowerCase() === 'expired');

  // Settings Accordion Folders State
  const [openSettingsSections, setOpenSettingsSections] = useState({
    profile: true,
    permissions: false,
    billing: false,
    security: false
  });

  const toggleSettingsSection = (sectionKey) => {
    setOpenSettingsSections(prev => ({
      ...prev,
      [sectionKey]: !prev[sectionKey]
    }));
  };

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) {
          setMasterSupportPhone(data.support_whatsapp);
        }
      })
      .catch(() => { });
  }, []);

  const getModalQrSnapshotKey = (modalOrder, billData, upiId = '', payeeName = '') => {
    if (!modalOrder || !billData) return null;
    const sessionIds = Array.isArray(billData.sessionOrders)
      ? billData.sessionOrders.map(o => String(o.id)).join(',')
      : String(modalOrder.id);
    return `${modalOrder.id}|${sessionIds}|${Number(billData.grandTotal || 0).toFixed(2)}|${billData.spaceLabel || ''}|${upiId || ''}|${payeeName || ''}`;
  };

  useEffect(() => {
    const requestId = ++modalQrRequestRef.current;
    let cancelled = false;

    setModalUpiQrUrl(null);
    setModalUpiQrSnapshotKey(null);

    if (!billOrderModal) {
      setShowModalUpiQr(false);
      return () => {
        cancelled = true;
      };
    }

    if (!showModalUpiQr) {
      return () => {
        cancelled = true;
      };
    }

    const upiId = restaurantInfo?.upi_id || settingsForm?.upi_id;
    const payeeName = restaurantInfo?.upi_payee_name || settingsForm?.upi_payee_name || restaurantInfo?.name || settingsForm?.name;
    if (upiId) {
      const billData = billOrderModal.__billSnapshot || calculateBillDetails(billOrderModal, orders, restaurantInfo, settingsForm);
      if (Number(billData.grandTotal) > 0) {
        const snapshotKey = getModalQrSnapshotKey(billOrderModal, billData, upiId, payeeName);
        const anchorOrder = billData?.sessionOrders?.[0] || billOrderModal;
        const uri = buildUpiPaymentUri({
          upiId,
          payeeName,
          amount: billData.grandTotal,
          invoiceId: resolveBusinessOrderNumber(anchorOrder),
          spaceLabel: billData.spaceLabel
        });
        if (uri) {
          QRCode.toDataURL(uri, { width: 220, margin: 1, errorCorrectionLevel: 'M' })
            .then(url => {
              if (cancelled || modalQrRequestRef.current !== requestId) return;
              setModalUpiQrUrl(url);
              setModalUpiQrSnapshotKey(snapshotKey);
            })
            .catch(() => {
              if (cancelled || modalQrRequestRef.current !== requestId) return;
              setModalUpiQrUrl(null);
              setModalUpiQrSnapshotKey(null);
            });
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [billOrderModal, showModalUpiQr, restaurantInfo, settingsForm]);

  const billModalComputed = useMemo(() => {
    if (!billOrderModal) return null;
    const freshTargetOrder = Array.isArray(orders)
      ? orders.find(o => String(o.id) === String(billOrderModal.id))
      : null;
    const billData = billOrderModal.__billSnapshot || calculateBillDetails(billOrderModal, orders, restaurantInfo, settingsForm);
    const liveBillData = freshTargetOrder
      ? calculateBillDetails(freshTargetOrder, orders, restaurantInfo, settingsForm)
      : { sessionOrders: [], totalRoundsCount: 0, subtotal: 0, cgst: 0, sgst: 0, grandTotal: 0, isGst: false };
    const capIds = Array.isArray(billData?.sessionOrders) ? billData.sessionOrders.map(o => String(o.id)) : [String(billOrderModal.id)];
    const liveIds = Array.isArray(liveBillData?.sessionOrders) ? liveBillData.sessionOrders.map(o => String(o.id)) : [];
    const capIdSet = new Set(capIds);
    const targetSettledLive = Boolean(freshTargetOrder && (freshTargetOrder.is_settled === 1 || freshTargetOrder.is_settled === '1' || freshTargetOrder.is_settled === true));
    const isOrderSettledOrRemoved = !freshTargetOrder || targetSettledLive;
    const hasBillSnapshotChanged = !isOrderSettledOrRemoved && (
      capIds.length !== liveIds.length ||
      liveIds.some(id => !capIdSet.has(id)) ||
      Math.abs(Number(billData?.grandTotal || 0) - Number(liveBillData?.grandTotal || 0)) > 0.01
    );
    const rawCurrency = (restaurantInfo?.currency_symbol !== undefined && restaurantInfo?.currency_symbol !== null)
      ? restaurantInfo.currency_symbol
      : (settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹');
    const currency = getCurrencySymbol(rawCurrency);
    const upiId = restaurantInfo?.upi_id || settingsForm?.upi_id;
    const payeeName = restaurantInfo?.upi_payee_name || settingsForm?.upi_payee_name || restaurantInfo?.name || settingsForm?.name;
    const currentQrSnapshotKey = getModalQrSnapshotKey(billOrderModal, billData, upiId, payeeName);
    const settleLocationLabel = billData.spaceLabel || formatOrderLocation(billOrderModal, restaurantInfo || settingsForm) || formatOrderLabel(billOrderModal);
    const modalTaxTotal = Number(billData.cgst || 0) + Number(billData.sgst || 0);
    const modalServiceCharge = Number(billData.serviceChargeAmount || 0);
    return {
      billData,
      liveBillData,
      isOrderSettledOrRemoved,
      hasBillSnapshotChanged,
      currency,
      upiId,
      currentQrSnapshotKey,
      settleLocationLabel,
      modalTaxTotal,
      modalServiceCharge
    };
  }, [billOrderModal, orders, restaurantInfo, settingsForm]);

  useEffect(() => {
    if (!billOrderModal && !acceptRoutingModal) return undefined;
    const handleEscKey = (e) => {
      if (e.key !== 'Escape') return;
      if (billOrderModal && !isSettlingOrder) {
        setSettleModalError('');
        setBillOrderModal(null);
      } else if (acceptRoutingModal && !isRoutingSubmitting) {
        setAcceptRoutingModal(null);
      }
    };
    window.addEventListener('keydown', handleEscKey);
    return () => window.removeEventListener('keydown', handleEscKey);
  }, [billOrderModal, acceptRoutingModal, isSettlingOrder, isRoutingSubmitting]);

  const getDaysRemaining = (expiryStr) => {
    if (!expiryStr) return null;
    const expiry = new Date(expiryStr);
    const now = new Date();
    const diffTime = expiry - now;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const [isAudioReady, setIsAudioReady] = useState(() => {
    return typeof window !== 'undefined' ? isNotificationSoundReady() : false;
  });
  const [audioBannerDismissed, setAudioBannerDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('touchqr_admin_audio_banner_dismissed') === 'true';
    } catch (e) {
      return false;
    }
  });
  const [hasSoundSetupCompleted, setHasSoundSetupCompleted] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('touchqr_admin_sound_setup_v1') === 'enabled';
    } catch (e) {
      return false;
    }
  });
  const [incomingOrderAlert, setIncomingOrderAlert] = useState(null);
  const incomingOrderTimerRef = useRef(null);

  useEffect(() => {
    // 🔔 1. Inspect Browser Push Notification Permission & register Service Worker
    void registerTouchQrServiceWorker();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        setPermissionsGranted(true);
        if (token && !isImpersonating) void ensureAdminPushSubscription(token);
      } else {
        setPermissionsGranted(false);
      }
    }

    const handleSwMessage = (event) => {
      const msgType = event?.data?.type;
      if (msgType === 'TOUCHQR_PUSH_CLICKED' && isMountedRef.current) {
        const targetTab = event?.data?.data?.tab;
        if (targetTab && ['orders', 'service-requests', 'notifications', 'home'].includes(targetTab)) {
          setActiveTab(targetTab);
        }
        void loadOrders();
      } else if (msgType === 'TOUCHQR_PUSH_SUBSCRIPTION_CHANGED' && token && !isImpersonating) {
        void ensureAdminPushSubscription(token);
      }
    };
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.addEventListener) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    // 🔊 2. Subscribe to central audio service readiness state
    const unsubscribeAudio = subscribeAudioState((ready) => {
      setIsAudioReady(ready);
    });

    // 🔊 3. Attempt silent audio unlock on mount only if user activation already occurred
    if (typeof navigator === 'undefined' || !navigator.userActivation || navigator.userActivation.hasBeenActive) {
      unlockNotificationSound().catch(() => { });
    }

    // 🔊 4. Unlock notification audio on first user gesture and remove listeners once running
    const gestureEvents = ['click', 'pointerdown', 'touchstart', 'keydown', 'mousedown'];
    const handleUserGestureUnlock = () => {
      if (isNotificationSoundReady()) {
        gestureEvents.forEach(evt => window.removeEventListener(evt, handleUserGestureUnlock));
        return;
      }
      unlockNotificationSound().then((success) => {
        if (success) {
          setIsAudioReady(true);
          setHasSoundSetupCompleted(true);
          safeStorageSet('touchqr_admin_sound_setup_v1', 'enabled', 'local');
          gestureEvents.forEach(evt => window.removeEventListener(evt, handleUserGestureUnlock));
        }
      });
    };

    gestureEvents.forEach(evt => window.addEventListener(evt, handleUserGestureUnlock, { passive: true }));

    return () => {
      unsubscribeAudio();
      gestureEvents.forEach(evt => window.removeEventListener(evt, handleUserGestureUnlock));
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.removeEventListener) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [token, isImpersonating]);

  // 🔆 Keep Kitchen/Admin screen awake while live audio alerts are active (graceful no-op if unsupported)
  useEffect(() => {
    if (!token || !isAudioReady || typeof document === 'undefined') return undefined;
    let wakeSentinel = null;
    let pendingRequest = null;
    let disposed = false;

    const acquire = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      if ((wakeSentinel && !wakeSentinel.released) || pendingRequest) return;
      pendingRequest = requestScreenWakeLock();
      try {
        const sentinel = await pendingRequest;
        if (disposed) {
          if (sentinel && typeof sentinel.release === 'function') {
            sentinel.release().catch(() => { });
          }
          return;
        }
        wakeSentinel = sentinel;
      } finally {
        pendingRequest = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeSentinel && typeof wakeSentinel.release === 'function') {
        wakeSentinel.release().catch(() => { });
      }
    };
  }, [token, isAudioReady]);

  const handleEnableSound = () => {
    unlockNotificationSound().then((success) => {
      if (success) {
        setIsAudioReady(true);
        setAudioBannerDismissed(true);
        setHasSoundSetupCompleted(true);
        try {
          localStorage.setItem('touchqr_admin_sound_setup_v1', 'enabled');
          localStorage.setItem('touchqr_admin_audio_banner_dismissed', 'true');
        } catch (e) { }
        setToastMessage('🔊 Alert Sounds Unlocked & Active!');
        setTimeout(() => setToastMessage(''), 3000);
      } else {
        setToastMessage('⚠️ Sound could not be enabled. Tap Enable to try again.');
        setTimeout(() => setToastMessage(''), 4000);
      }
    });
  };

  const handleDismissAudioBanner = () => {
    setAudioBannerDismissed(true);
    try {
      localStorage.setItem('touchqr_admin_audio_banner_dismissed', 'true');
    } catch (e) { }
  };

  const pendingLoopRef = useRef(null);
  const orderAlarmEnabledRef = useRef(true);
  const deviceMuteStorageKey = useMemo(
    () => `touchqr_device_alarm_muted_${String(propSlug || restaurantInfo?.slug || 'default').toLowerCase()}`,
    [propSlug, restaurantInfo?.slug]
  );
  const [deviceAlarmMuted, setDeviceAlarmMuted] = useState(() => {
    try {
      return safeStorageGet(
        `touchqr_device_alarm_muted_${String(propSlug || 'default').toLowerCase()}`,
        '0',
        'local'
      ) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      setDeviceAlarmMuted(safeStorageGet(deviceMuteStorageKey, '0', 'local') === '1');
    } catch { }
  }, [deviceMuteStorageKey]);
  const pendingUpdatesRef = useRef(new Map());
  const statusUpdateSeqRef = useRef(new Map());
  const activeSettlementIdRef = useRef(0);
  const isSettlingOrderRef = useRef(false);
  const activeTenantKeyRef = useRef('');
  const activeRequestIdRef = useRef(0);

  const stopPendingAlarm = () => {
    if (pendingLoopRef.current) {
      clearInterval(pendingLoopRef.current);
      pendingLoopRef.current = null;
    }
    stopKitchenSiren();
  };

  const playKitchenChime = () => {
    if (!orderAlarmEnabledRef.current) {
      return;
    }
    try {
      playKitchenSiren();
    } catch (e) {
      console.warn('Loud Kitchen Alarm error:', e);
    }
  };

  const requestAudioPermission = () => {
    try {
      handleEnableSound();
      playKitchenChime();
    } catch (e) {
      console.warn('Audio test error:', e);
    }
  };

  const requestNotificationPermission = async () => {
    try {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          setPermissionsGranted(true);
          if (token) void ensureAdminPushSubscription(token);
          setToastMessage('🔔 Push Notifications are already granted.');
          setTimeout(() => setToastMessage(''), 3000);
          return 'granted';
        }
        if (Notification.permission === 'denied') {
          setPermissionsGranted(false);
          setToastMessage('⚠️ Notifications Blocked. Please allow notifications in browser permissions.');
          setTimeout(() => setToastMessage(''), 4000);
          return 'denied';
        }
        const res = await Notification.requestPermission();
        if (res === 'granted') {
          setPermissionsGranted(true);
          if (token) void ensureAdminPushSubscription(token);
          setToastMessage('🔔 Push Notifications Granted! You will receive live order popups even in background.');
        } else {
          setPermissionsGranted(false);
          setToastMessage('⚠️ Notifications Blocked. Please allow notifications in browser permissions.');
        }
        setTimeout(() => setToastMessage(''), 4000);
        return res;
      } else {
        setToastMessage('⚠️ Push notifications not supported on this browser.');
        setTimeout(() => setToastMessage(''), 4000);
        return 'unsupported';
      }
    } catch (e) {
      console.warn('Notification error:', e);
      return 'denied';
    }
  };

  const tenantCaps = resolveTenantCapabilities(restaurantInfo, settingsForm, subscriptionStatus);
  const isStaffRbacPlanEnabled = Boolean(tenantCaps?.staff_roles_enabled) && Number(tenantCaps?.max_staff_accounts ?? 5) > 0;
  const isEffectiveDeviceMuted = isStaffRbacPlanEnabled && deviceAlarmMuted;

  const hasPendingOrders = useMemo(() => {
    const isAlarmSettingOn =
      settingsForm?.order_alarm_enabled !== false &&
      settingsForm?.order_alarm_enabled !== 0 &&
      settingsForm?.order_alarm_enabled !== '0';
    const effectiveOn = isAlarmSettingOn && !isEffectiveDeviceMuted;
    orderAlarmEnabledRef.current = effectiveOn;
    if (!effectiveOn) return false;
    return Array.isArray(orders) && orders.some(o => {
      if (String(o.payment_status || '').toLowerCase() === 'awaiting_pg') return false;
      const st = String(o.status || '').toLowerCase();
      return st === 'pending' || st === 'ordered' || st === 'placed' || st === 'new';
    });
  }, [orders, settingsForm?.order_alarm_enabled, isEffectiveDeviceMuted]);

  const handleToggleDeviceAlarmMute = useCallback(() => {
    setDeviceAlarmMuted((prev) => {
      const next = !prev;
      try { safeStorageSet(deviceMuteStorageKey, next ? '1' : '0', 'local'); } catch { }
      if (next) {
        stopPendingAlarm();
        showToast('Order alarm muted on this device only');
      } else {
        showToast('Order alarm enabled on this device');
      }
      return next;
    });
  }, [deviceMuteStorageKey]);

  useEffect(() => {
    if (hasPendingOrders && orderAlarmEnabledRef.current) {
      if (!pendingLoopRef.current) {
        playKitchenChime();
        pendingLoopRef.current = setInterval(() => {
          playKitchenChime();
        }, 2600);
      }
    } else {
      stopPendingAlarm();
    }
    return () => {
      stopPendingAlarm();
    };
  }, [hasPendingOrders]);

  const showDashboardNotification = async (title, options, vibratePattern) => {
    try {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        const reg = (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistration)
          ? await navigator.serviceWorker.getRegistration('/').catch(() => null)
          : null;
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, options);
        } else {
          const notif = new Notification(title, options);
          notif.onclick = () => {
            try { window.focus(); } catch { }
            try { notif.close(); } catch { }
          };
        }
      }
      if (vibratePattern && typeof navigator !== 'undefined' && 'vibrate' in navigator && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) {
        navigator.vibrate(vibratePattern);
      }
    } catch (e) {
      console.warn('[NOTIFICATION_SOUND] Display notification notice:', e?.message || e);
    }
  };

  const triggerWaiterCallNotification = (tableLabel, requestType, requestId) => {
    void showDashboardNotification(`🛎️ ${tableLabel}: STAFF CALL!`, {
      body: `Customer requested "${requestType || 'Staff Assistance'}". Click to view.`,
      icon: '/icon-192.png?v=2',
      badge: '/badge-96.png?v=2',
      tag: `waiter-call-${requestId}`,
      requireInteraction: true,
      vibrate: [300, 100, 300],
      data: { url: '/admin?tab=service-requests', tab: 'service-requests' }
    }, [300, 100, 300]);
  };

  const triggerPresenceVerificationNotification = (tableLabel, requestId) => {
    void showDashboardNotification(`🛡️ ${tableLabel}: PRESENCE VERIFICATION!`, {
      body: `Customer is requesting presence verification for ${tableLabel} (Request P-${requestId}). Click to approve.`,
      icon: '/icon-192.png?v=2',
      badge: '/badge-96.png?v=2',
      tag: `presence-${requestId}`,
      requireInteraction: true,
      vibrate: [400, 150, 400, 150, 400],
      data: { url: '/admin?tab=service-requests', tab: 'service-requests' }
    }, [400, 150, 400, 150, 400]);
  };

  const triggerBackgroundNotification = (count) => {
    void showDashboardNotification('🛎️ NEW LIVE ORDER RECEIVED!', {
      body: `You have ${count} active pending/kitchen order(s)! Click to view order details & print KOT.`,
      icon: '/icon-192.png?v=2',
      badge: '/badge-96.png?v=2',
      tag: 'new-order',
      requireInteraction: true,
      vibrate: [300, 100, 300, 100, 300],
      data: { url: '/admin?tab=orders', tab: 'orders' }
    }, [300, 100, 300, 100, 300]);
  };

  const triggerFoodPreparedNotification = (tblNum) => {
    void showDashboardNotification('🍳 FOOD PREPARED IN KITCHEN!', {
      body: `🛎️ ${tblNum} Food is Prepared in Kitchen! Ready to serve to customer.`,
      icon: '/icon-192.png?v=2',
      badge: '/badge-96.png?v=2',
      tag: 'food-prepared',
      requireInteraction: true,
      vibrate: [200, 100, 200, 100, 400],
      data: { url: '/admin?tab=orders', tab: 'orders' }
    }, [200, 100, 200, 100, 400]);
  };

  const prevServiceReqIdsRef = useRef(new Set());
  const pendingResolvedServiceReqIdsRef = useRef(new Map());
  const isInitialServiceReqFetchRef = useRef(true);
  const prevPendingCountRef = useRef(0);
  const seenActiveOrderIdsRef = useRef(null);
  const serviceRequestsTenantKeyRef = useRef('');

  const ordersRequestSeqRef = useRef(0);
  const serviceReqSeqRef = useRef(0);
  const activeTokenRef = useRef(token);
  const lastAcceptedOrdersRef = useRef(orders);
  const ordersRef = useRef(orders);
  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);
  const lastOrdersSignatureRef = useRef('');
  const lastServiceReqSigRef = useRef('');
  const ordersCacheTimerRef = useRef(null);
  const notifiedPreparedIdsRef = useRef(new Set());
  const hasSyncedOrdersOnceRef = useRef(false);

  const isAdminCounterOrder = (o) => {
    if (!o) return false;
    const tbl = String(o?.table_number || '').trim().toLowerCase();
    const sp = String(o?.space_type || '').trim().toLowerCase();
    const ot = String(o?.order_type || '').trim().toLowerCase();
    if (ot === 'delivery' || /^delivery/i.test(tbl)) return false;
    return Boolean(
      tbl === 'counter' ||
      tbl === 'counter:counter' ||
      /^counter\s*#?\d*$/i.test(tbl) ||
      sp === 'counter' ||
      /^(takeaway|parcel|pickup)$/i.test(tbl) ||
      (!tbl && (ot === 'takeaway' || o?.token_display || o?.token_number))
    );
  };

  const buildOrdersSignature = (list) => {
    if (!Array.isArray(list) || list.length === 0) return '0';
    return `${list.length}:${list.map(o => `${o.id}|${o.order_number || ''}|${o.status}|${o.is_settled ?? 0}|${o.kitchen_prepared ?? 0}|${o.sent_to_kds ?? 0}|${o.round_number ?? 1}|${o.session_id || ''}|${o.parent_order_id || ''}|${o.subtotal_amount ?? 0}|${o.tax_amount ?? 0}|${o.total_amount ?? 0}|${o.token_display || ''}|${o.payment_method || ''}|${o.payment_status || ''}|${o.payment_reference || ''}|${o.runner_name || ''}|${o.delivery_slot || ''}|${o.delivery_code || ''}|${o.interval_batch_fired ?? 0}|${o.terminal_at || ''}`).join(';')}`;
  };

  useEffect(() => {
    return () => {
      activeTokenRef.current = '';
      stopKitchenSiren();
      stopWaiterAlert();
      stopPresenceAlert();
      if (lifetimeRetryTimerRef.current) {
        clearTimeout(lifetimeRetryTimerRef.current);
        lifetimeRetryTimerRef.current = null;
      }
      if (ordersCacheTimerRef.current) {
        clearTimeout(ordersCacheTimerRef.current);
        ordersCacheTimerRef.current = null;
      }
      if (incomingOrderTimerRef.current) {
        clearTimeout(incomingOrderTimerRef.current);
        incomingOrderTimerRef.current = null;
      }
    };
  }, []);

  const fetchOrdersOnly = async () => {
    if (!token || activeTokenRef.current !== token) return;
    const reqToken = token;
    const reqTenantKey = activeTenantKeyRef.current || `${reqToken}_${propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || ''}`;
    const ordersSeq = ++ordersRequestSeqRef.current;
    const FETCH_FAILED = Symbol('fetchFailed');

    const data = await fetchAdminOrders(reqToken, 'live', { useEtag: true }).catch((err) => {
      if (err && (err.isUnauthorized || err.status === 401 || err.message?.includes('401'))) {
        if (onLogout && isMountedRef.current && activeTokenRef.current === reqToken) handleDashboardLogout(reqToken);
      }
      return FETCH_FAILED;
    });

    const isCurrentTenant = !activeTenantKeyRef.current || activeTenantKeyRef.current === reqTenantKey;
    if (!isMountedRef.current || activeTokenRef.current !== reqToken || ordersSeq !== ordersRequestSeqRef.current || !isCurrentTenant) {
      return;
    }
    if (data === FETCH_FAILED || (data && data.__notModified)) {
      return;
    }
    const safeData = (Array.isArray(data) ? data : []).filter(o => o.status !== 'rejected' && o.status !== 'cancelled');

    // Total active live orders (includes active prepaid PG/UPI orders in progress, excludes abandoned awaiting_pg)
    const activeLiveOrders = safeData.filter(o => {
      if (String(o.payment_status || '').toLowerCase() === 'awaiting_pg') return false;
      const isSettled = Boolean(o.is_settled === 1 || o.is_settled === '1' || o.is_settled === true);
      const isPrepaidActive = isSettled && (
        String(o.payment_status || '').toLowerCase() === 'paid' ||
        ['phonepe_pg', 'cashfree_pg', 'upi_direct'].includes(String(o.payment_method || '').toLowerCase())
      );
      const st = String(o.status || '').toLowerCase();
      return (!isSettled || isPrepaidActive) && ['pending', 'ordered', 'placed', 'new', 'kitchen', 'accepted', 'preparing', 'ready'].includes(st);
    });
    const activeOrderCount = activeLiveOrders.length;
    const nextActiveIds = new Set(activeLiveOrders.map(o => String(o.id)));
    const newIncomingOrders = seenActiveOrderIdsRef.current !== null
      ? activeLiveOrders.filter(o => !seenActiveOrderIdsRef.current.has(String(o.id)))
      : [];
    const customerIncomingOrders = newIncomingOrders.filter(o => String(o?.order_source || '').toLowerCase() !== 'pos');
    const hasNewIncomingOrder = customerIncomingOrders.length > 0;
    if (hasNewIncomingOrder) {
      triggerBackgroundNotification(activeOrderCount);
      setLifetimeRetryTick(t => t + 1);

      const latestOrd = customerIncomingOrders[0];
      const hasAnyPendingIncoming = customerIncomingOrders.some(o =>
        ['pending', 'ordered', 'placed', 'new'].includes(String(o?.status || '').toLowerCase())
      );
      if (!hasAnyPendingIncoming && orderAlarmEnabledRef.current) {
        try {
          playWaiterAlert();
        } catch (soundErr) {
          console.warn('[SOUND] New incoming order alert failed:', soundErr);
        }
      }

      const locLabel = formatOrderLocation(latestOrd, restaurantInfo || settingsForm) || formatOrderLabel(latestOrd);
      const ordNumLabel = formatOrderLabel(latestOrd);
      const isPaidOrder = Boolean(
        latestOrd?.is_settled === 1 ||
        latestOrd?.is_settled === '1' ||
        latestOrd?.is_settled === true ||
        String(latestOrd?.payment_status || '').toLowerCase() === 'paid'
      );
      const currSym = getCurrencySymbol(
        settingsForm?.currency_symbol !== undefined && settingsForm?.currency_symbol !== null
          ? settingsForm.currency_symbol
          : restaurantInfo?.currency_symbol || '₹'
      );
      const totalVal = formatPriceNumber(latestOrd?.grand_total_amount ?? latestOrd?.total_amount ?? 0);
      setIncomingOrderAlert({
        id: latestOrd.id,
        count: customerIncomingOrders.length,
        orderLabel: ordNumLabel,
        locationLabel: locLabel,
        totalText: `${currSym}${totalVal}`,
        isPaid: isPaidOrder,
        needsAudioUnlock: !isNotificationSoundReady() && orderAlarmEnabledRef.current
      });
      if (incomingOrderTimerRef.current) clearTimeout(incomingOrderTimerRef.current);
      incomingOrderTimerRef.current = setTimeout(() => {
        setIncomingOrderAlert(null);
        incomingOrderTimerRef.current = null;
      }, 12000);
    }
    seenActiveOrderIdsRef.current = nextActiveIds;
    prevPendingCountRef.current = activeOrderCount;
    setPrevPendingCount(activeOrderCount);

    // Merge safeData with pendingUpdatesRef so optimistic state is never overwritten during background polling
    const mergedOrders = safeData.map(backendOrd => {
      const override = pendingUpdatesRef.current.get(String(backendOrd.id));
      if (override) {
        return { ...backendOrd, ...override };
      }
      return backendOrd;
    });

    // Compare authoritative server snapshots outside setOrders updater and collect every newly prepared order
    const prevOrders = lastAcceptedOrdersRef.current;
    // Clear recalled orders (kitchen_prepared returned to 0) so subsequent re-prep triggers alert again
    safeData.forEach(newOrd => {
      const isPrep = newOrd.kitchen_prepared === 1 || newOrd.kitchen_prepared === true || newOrd.kitchen_prepared === '1';
      if (!isPrep) {
        notifiedPreparedIdsRef.current.delete(String(newOrd.id));
      }
    });
    const allowPreparedAlert = hasSyncedOrdersOnceRef.current;
    hasSyncedOrdersOnceRef.current = true;
    if (allowPreparedAlert && Array.isArray(prevOrders) && prevOrders.length > 0) {
      const prevPreparedMap = new Map(
        prevOrders.map(o => [String(o.id), o.kitchen_prepared === 1 || o.kitchen_prepared === true || o.kitchen_prepared === '1'])
      );
      const newlyPreparedList = safeData.filter(newOrd => {
        const oid = String(newOrd.id);
        if (notifiedPreparedIdsRef.current.has(oid)) return false;
        const newIsPrep = newOrd.kitchen_prepared === 1 || newOrd.kitchen_prepared === true || newOrd.kitchen_prepared === '1';
        const oldIsPrep = prevPreparedMap.get(oid) === true;
        return newIsPrep && !oldIsPrep;
      });

      if (newlyPreparedList.length > 0) {
        newlyPreparedList.forEach(o => notifiedPreparedIdsRef.current.add(String(o.id)));
        if (orderAlarmEnabledRef.current) {
          playWaiterAlert();
        }
        const labels = newlyPreparedList.map(o => formatOrderLocation(o, restaurantInfo || settingsForm) || `Order ${o.id}`);
        const combinedLabel = labels.join(', ');
        triggerFoodPreparedNotification(combinedLabel);
        showToast(
          newlyPreparedList.length === 1
            ? `🛎️ ${labels[0]} Food is PREPARED in Kitchen! Ready to Serve.`
            : `🛎️ ${newlyPreparedList.length} Orders PREPARED in Kitchen (${combinedLabel})! Ready to Serve.`,
          7000
        );
      }
    }
    lastAcceptedOrdersRef.current = safeData;
    const nextOrdersSig = buildOrdersSignature(mergedOrders);
    if (nextOrdersSig === lastOrdersSignatureRef.current) {
      return;
    }
    lastOrdersSignatureRef.current = nextOrdersSig;
    setOrders(mergedOrders);
    if (ordersCacheTimerRef.current) clearTimeout(ordersCacheTimerRef.current);
    const cacheSlug = propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || (restaurantInfo && restaurantInfo.slug) || '';
    ordersCacheTimerRef.current = setTimeout(() => {
      ordersCacheTimerRef.current = null;
      const serialized = JSON.stringify(mergedOrders);
      if (cacheSlug) {
        safeStorageSet(`admin_cache_${cacheSlug}_orders`, serialized, 'local');
      }
    }, 0);
  };

  const fetchServiceRequestsOnly = async () => {
    if (!token || activeTokenRef.current !== token) return;
    const reqToken = token;
    const reqTenantKey = activeTenantKeyRef.current || `${reqToken}_${propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || ''}`;
    const reqsSeq = ++serviceReqSeqRef.current;
    const FETCH_FAILED = Symbol('fetchFailed');

    const reqsData = await fetchServiceRequests(reqToken).catch((err) => {
      if (err && (err.isUnauthorized || err.status === 401 || err.message?.includes('401'))) {
        if (onLogout && isMountedRef.current && activeTokenRef.current === reqToken) handleDashboardLogout(reqToken);
      }
      return FETCH_FAILED;
    });

    const isCurrentTenant = !activeTenantKeyRef.current || activeTenantKeyRef.current === reqTenantKey;
    if (!isMountedRef.current || activeTokenRef.current !== reqToken || reqsSeq !== serviceReqSeqRef.current || !isCurrentTenant) {
      return;
    }
    if (reqsData === FETCH_FAILED) {
      if (serviceRequestsTenantKeyRef.current !== reqTenantKey) {
        setServiceRequests([]);
        prevServiceReqIdsRef.current = new Set();
        isInitialServiceReqFetchRef.current = true;
      }
      return;
    }
    const rawSafeReqs = Array.isArray(reqsData) ? reqsData : [];
    const nowMs = Date.now();
    // Prune resolved IDs once server omits them or after 10s
    const rawReqIdSet = new Set(rawSafeReqs.map(r => String(r.id)));
    for (const [ridKey, resolvedAt] of pendingResolvedServiceReqIdsRef.current.entries()) {
      if (!rawReqIdSet.has(ridKey) || nowMs - resolvedAt > 10000) {
        pendingResolvedServiceReqIdsRef.current.delete(ridKey);
      }
    }
    const safeReqs = rawSafeReqs.filter(r => !pendingResolvedServiceReqIdsRef.current.has(String(r.id)));

    // 🛎️ Dedicated Waiter Call / Service Request Alert Trigger
    const newServiceCalls = safeReqs.filter(r => !prevServiceReqIdsRef.current.has(String(r.id)));
    if (newServiceCalls.length > 0 && !isInitialServiceReqFetchRef.current) {
      const presenceCalls = newServiceCalls.filter(r => r.request_type === 'presence_verification');
      const waiterCalls = newServiceCalls.filter(r => r.request_type !== 'presence_verification');

      if (presenceCalls.length > 0) {
        const latestCall = presenceCalls[0];
        const formattedTbl = formatOrderLocation(latestCall, restaurantInfo || settingsForm);
        console.log('[SOUND_DEBUG] presence_request_detected', { id: latestCall.id, table: formattedTbl });
        if (orderAlarmEnabledRef.current) {
          playPresenceAlert();
        }
        triggerPresenceVerificationNotification(formattedTbl, latestCall.id);
        showToast(`🛡️ ${formattedTbl}: Presence Verification Requested!`, 7000);
      }
      if (waiterCalls.length > 0) {
        const latestCall = waiterCalls[0];
        const notifLocation = formatOrderLocation(latestCall, restaurantInfo || settingsForm);
        console.log('[SOUND_DEBUG] waiter_request_detected', { id: latestCall.id, type: latestCall.request_type, table: notifLocation });
        if (orderAlarmEnabledRef.current && presenceCalls.length === 0) {
          playWaiterAlert();
        }
        triggerWaiterCallNotification(notifLocation, latestCall.request_type, latestCall.id);
        showToast(
          waiterCalls.length > 1
            ? `🛎️ ${waiterCalls.length} New Service Calls (${notifLocation}: "${latestCall.request_type}")!`
            : `🛎️ ${notifLocation} Calling Staff: "${latestCall.request_type}"!`,
          7000
        );
      }
    }
    isInitialServiceReqFetchRef.current = false;
    prevServiceReqIdsRef.current = new Set(safeReqs.map(r => String(r.id)));
    serviceRequestsTenantKeyRef.current = reqTenantKey;
    const nextReqSig = `${safeReqs.length}:${safeReqs.map(r => `${r.id}|${r.status || ''}|${r.request_type || ''}|${r.is_expired ? 1 : 0}|${r.note || ''}|${r.table_number || ''}|${r.space_type || ''}`).join(';')}`;
    if (nextReqSig === lastServiceReqSigRef.current) return;
    lastServiceReqSigRef.current = nextReqSig;
    setServiceRequests(safeReqs);
  };

  const loadOrders = async () => {
    if (!token || activeTokenRef.current !== token) return;
    try {
      await Promise.all([fetchOrdersOnly(), fetchServiceRequestsOnly()]);
    } catch (err) {
      console.error('Failed to load orders & requests:', err);
    }
  };

  const triggerBlobDownload = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // Defer revocation so Safari/iOS WebKit finishes async download handoff before blob URL is freed
    setTimeout(() => {
      try { URL.revokeObjectURL(url); } catch (_) { }
    }, 1500);
  };

  const handleExportError = (err, fallbackMsg) => {
    if (err?.isUnauthorized) {
      if (handleDashboardLogout) handleDashboardLogout();
      return;
    }
    if (err?.isSubscriptionExpired || err?.code === 'SUBSCRIPTION_EXPIRED') {
      alert('Your subscription has expired. Please renew your plan to export reports.');
      return;
    }
    if (err?.feature === 'analytics_export_enabled' || err?.status === 403) {
      alert('Sales Report Export is not enabled on your current subscription plan tier.');
      return;
    }
    alert(err?.message || fallbackMsg);
  };

  // 📊 Export Selected Period CSV Report
  const handleExportSalesCSV = async (period = 'all', year = null, month = null, fallbackFilename = 'Sales_Report.csv', fallbackError = 'Unable to generate CSV sales report. Please try again.') => {
    if (exportingAll) return;
    setExportingAll(true);
    try {
      const blob = await exportAdminAnalyticsCSV(token, period, year, month);
      triggerBlobDownload(blob, blob?.filename || fallbackFilename);
    } catch (err) {
      handleExportError(err, fallbackError);
    } finally {
      setExportingAll(false);
    }
  };

  // 📅 Export Today's / Daily Sales (Since 12:00 AM Midnight Today)
  const handleDownloadTodaySalesReport = () => {
    const todayISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    return handleExportSalesCSV('today', null, null, `Daily_Sales_Report_${todayISO}.csv`, 'Failed to export daily sales report');
  };

  // 📊 Unified 1-Click Professional Sales Report Export (XLSX)
  const handleExportSalesReport = async (period = 'all', year = null, month = null) => {
    if (exportingReport) return;
    setExportingReport(true);
    try {
      const { blob, filename } = await exportAdminAnalyticsXLSX(token, period, year, month);
      triggerBlobDownload(blob, filename || 'Sales_Report.xlsx');
    } catch (err) {
      handleExportError(err, 'Unable to generate sales report. Please try again.');
    } finally {
      setExportingReport(false);
    }
  };

  const [processingBannerReqIds, setProcessingBannerReqIds] = useState({});

  const handleResolveServiceRequest = async (id) => {
    try {
      await resolveServiceRequest(id, token);
      pendingResolvedServiceReqIdsRef.current.set(String(id), Date.now());
      lastServiceReqSigRef.current = '';
      setServiceRequests(prev => prev.filter(r => r.id !== id));
    } catch (err) {
      alert(err.message || 'Failed to resolve request');
      throw err;
    }
  };

  const handleApprovePresenceRequest = async (id) => {
    setProcessingBannerReqIds(prev => ({ ...prev, [id]: 'approving' }));
    try {
      const res = await approvePresenceRequest(id, token);
      pendingResolvedServiceReqIdsRef.current.set(String(id), Date.now());
      lastServiceReqSigRef.current = '';
      setServiceRequests(prev => prev.filter(r => r.id !== id));
      setToastMessage(res.message || '✓ Presence approved successfully');
      setTimeout(() => setToastMessage(''), 4000);
      return res;
    } catch (err) {
      alert(err.message || 'Failed to approve presence verification');
      throw err;
    } finally {
      setProcessingBannerReqIds(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleRejectPresenceRequest = async (id, reason) => {
    setProcessingBannerReqIds(prev => ({ ...prev, [id]: 'rejecting' }));
    try {
      const res = await rejectPresenceRequest(id, token, reason);
      pendingResolvedServiceReqIdsRef.current.set(String(id), Date.now());
      lastServiceReqSigRef.current = '';
      setServiceRequests(prev => prev.filter(r => r.id !== id));
      setToastMessage(res.message || 'Presence verification rejected');
      setTimeout(() => setToastMessage(''), 4000);
      return res;
    } catch (err) {
      alert(err.message || 'Failed to reject presence verification');
      throw err;
    } finally {
      setProcessingBannerReqIds(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const parseDateRobust = (dateStr) => {
    if (!dateStr) return new Date();
    let str = String(dateStr).trim();
    if (!str.includes('Z') && !str.includes('+') && !str.includes('T')) {
      str = str.replace(' ', 'T') + 'Z';
    } else if (!str.includes('Z') && !str.includes('+')) {
      str = str + 'Z';
    }
    let d = new Date(str);
    if (isNaN(d.getTime())) d = new Date(dateStr);
    return d;
  };

  const formatDateTime = (dateStr) => {
    if (!dateStr) return { timeStr: '', agoStr: '' };
    try {
      let d = parseDateRobust(dateStr);
      const now = new Date();
      const diffMins = Math.floor((now - d) / 60000);
      const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      if (diffMins < 1) return { timeStr, agoStr: 'Just now' };
      let agoStr = 'Just now';
      if (diffMins >= 1 && diffMins < 60) agoStr = `${diffMins}m ago`;
      else if (diffMins >= 60) {
        const hrs = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        agoStr = `${hrs}h ${mins}m ago`;
      }
      return { timeStr, agoStr };
    } catch (e) { }
    return { timeStr: String(dateStr), agoStr: '' };
  };

  const formatDateTimeString = (dateStr) => {
    if (!dateStr) return '';
    try {
      const d = parseDateRobust(dateStr);
      if (isNaN(d.getTime())) return String(dateStr);
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch (e) {
      return String(dateStr);
    }
  };

  const isAutoPrintKotEnabled = () => Boolean(
    settingsForm?.auto_print_kot === 1 ||
    settingsForm?.auto_print_kot === true ||
    restaurantInfo?.auto_print_kot === 1 ||
    restaurantInfo?.auto_print_kot === true
  );

  const isAutoPrintBillEnabled = () => Boolean(
    settingsForm?.auto_print_bill === 1 ||
    settingsForm?.auto_print_bill === true ||
    restaurantInfo?.auto_print_bill === 1 ||
    restaurantInfo?.auto_print_bill === true
  );

  const broadcastOrderLiveSignal = (orderId, meta = {}) => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('touchqr_live_orders');
        bc.postMessage({ type: 'order_update', order_id: orderId, ...meta, ts: Date.now() });
        bc.close();
      }
    } catch { }
  };

  const handleUpdateStatus = async (orderId, newStatus, extraParams = {}) => {
    const key = String(orderId);
    const prevOrderBeforeOptimistic = (Array.isArray(ordersRef.current) ? ordersRef.current : orders).find(o => String(o.id) === key);
    const reqSeq = (statusUpdateSeqRef.current.get(key) || 0) + 1;
    statusUpdateSeqRef.current.set(key, reqSeq);
    const { skipAutoKot, silent, ...apiExtraParams } = extraParams || {};
    pendingUpdatesRef.current.set(key, { status: newStatus, ...apiExtraParams });

    // ⚡ Optimistic UI update (0ms lag, zero flickering)
    setOrders(prev => {
      const next = (newStatus === 'rejected' || newStatus === 'cancelled')
        ? prev.filter(o => String(o.id) !== key)
        : prev.map(o => String(o.id) === key ? { ...o, status: newStatus, ...apiExtraParams } : o);
      lastOrdersSignatureRef.current = buildOrdersSignature(next);
      return next;
    });

    try {
      const statusRes = await updateOrderStatus(orderId, newStatus, token, apiExtraParams);
      const isLatestForOrder = statusUpdateSeqRef.current.get(key) === reqSeq;
      if (isLatestForOrder) {
        broadcastOrderLiveSignal(orderId, {
          status: statusRes?.status || newStatus,
          kitchen_prepared: statusRes?.kitchen_prepared ?? apiExtraParams.kitchen_prepared
        });
        setTimeout(() => {
          if (statusUpdateSeqRef.current.get(key) === reqSeq) {
            pendingUpdatesRef.current.delete(key);
          }
        }, 400);
      } else {
        return true;
      }

      const currentOrdersList = Array.isArray(ordersRef.current) ? ordersRef.current : orders;
      const prevOrder = prevOrderBeforeOptimistic || currentOrdersList.find(o => String(o.id) === key);
      const prevStatus = String(prevOrder?.status || '').toLowerCase();
      const wasAlreadyInKds = prevStatus === 'kitchen' || prevStatus === 'preparing' || Number(prevOrder?.sent_to_kds) === 1;
      const isMarkingPrepared =
        apiExtraParams.kitchen_prepared === 1 ||
        apiExtraParams.kitchen_prepared === '1' ||
        apiExtraParams.kitchen_prepared === true;
      const isKotRouting =
        !isMarkingPrepared &&
        !wasAlreadyInKds &&
        (newStatus === 'kitchen' || (newStatus === 'accepted' && apiExtraParams.sent_to_kds === 1)) &&
        apiExtraParams.sent_to_kds !== 0;
      if (isKotRouting && !skipAutoKot && !silent && isAutoPrintKotEnabled()) {
        const prevMatched = prevOrder || currentOrdersList.find(o => String(o.id) === key);
        if (prevMatched) {
          const acceptedOrder = { ...prevMatched, status: newStatus, ...apiExtraParams };
          handlePrintKOT(acceptedOrder);
        }
      }

      if (extraParams.kitchen_prepared === 1 || extraParams.kitchen_prepared === '1' || extraParams.kitchen_prepared === true) {
        notifiedPreparedIdsRef.current.add(key);
        if (!extraParams.silent) {
          try {
            playWaiterAlert();
          } catch (soundErr) {
            console.warn('[SOUND] Kitchen prepared notification sound failed:', soundErr);
          }
        }
        const targetOrder = prevOrder || currentOrdersList.find(o => String(o.id) === key);
        const tblNum = formatOrderLocation(targetOrder, restaurantInfo || settingsForm) || formatOrderLabel(targetOrder);
        showToast(`🛎️ ${tblNum} Food is PREPARED in Kitchen! Ready to Serve.`, 5000);
      } else if (newStatus === 'served' || newStatus === 'completed') {
        if (!extraParams.silent) {
          try {
            playWaiterAlert();
          } catch (soundErr) {
            console.warn('[SOUND] Order completion notification sound failed:', soundErr);
          }
        }
        const targetOrder = prevOrder || currentOrdersList.find(o => String(o.id) === key);
        const tblNum = formatOrderLocation(targetOrder, restaurantInfo || settingsForm) || formatOrderLabel(targetOrder);
        const msg = newStatus === 'served' ? `✓ ${tblNum} Marked Ready / Served!` : `💳 ${tblNum} Served & Bill Completed!`;
        showToast(msg, 4000);
      }
      return true;
    } catch (err) {
      if (statusUpdateSeqRef.current.get(key) === reqSeq) {
        pendingUpdatesRef.current.delete(key);
        lastOrdersSignatureRef.current = '';
        if (!silent) alert(err.message || 'Failed to update order status');
        loadOrders(); // rollback on failure
      }
      return false;
    }
  };

  // 🧹 Clean Address Helper (Deduplicates repeated locality, city, state tokens)
  const formatCleanAddress = (addr) => {
    if (!addr) return '';
    const parts = String(addr).split(',').map(s => s.trim()).filter(Boolean);
    const seen = new Set();
    const deduped = [];
    for (const p of parts) {
      const key = p.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(p);
      }
    }
    return deduped.join(', ');
  };

  const escapeThermalHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  // ⚡ RawBT Direct Thermal Printer ESC/POS Generator
  const generateRawBTText = (order, type = 'kot', restoInfo = {}, isReprint = false, paymentMode = 'CASH', upiUri = null, paperWidth = '80mm', billDataOverride = null) => {
    let text = '';
    const effectiveInfo = { ...(restoInfo || {}), ...(settingsForm || {}) };
    const orderItems = safeParseItems(order.items);
    const currency = getCurrencySymbol(effectiveInfo?.currency_symbol);
    const is80mm = (paperWidth || settingsForm?.printer_paper_width) !== '58mm';
    const colWidth = is80mm ? 42 : 32;
    const eqLine = '='.repeat(colWidth) + '\n';
    const dashLine = '-'.repeat(colWidth) + '\n';
    const bizType = String(effectiveInfo?.business_type || '').toLowerCase();
    const svcModel = String(effectiveInfo?.service_model || '').toLowerCase();
    const isHotel = bizType === 'hotel_resort' || svcModel === 'hotel' || svcModel === 'in_room_dining';
    const isCinema = bizType === 'cinema_theatre' || svcModel === 'cinema' || svcModel === 'seat_service';
    const spaceLoc = formatOrderLocation(order, effectiveInfo);
    const cleanToken = resolveTakeawayToken(order) || null;

    if (type === 'kot') {
      const kotHeaderTitle = isHotel ? '*** IN-ROOM KOT ***' : isCinema ? '*** CONCESSION KOT ***' : '*** KITCHEN KOT ***';
      let totalKotQty = 0;
      text += eqLine;
      text += `  ${kotHeaderTitle}\n`;
      if (isReprint) {
        text += '      *** [ REPRINT ] ***\n';
      }
      text += eqLine;
      text += `KOT No: ${resolveBusinessOrderNumber(order)}\n`;
      if (cleanToken) {
        text += `*** TOKEN: ${cleanToken} [TAKEAWAY] ***\n`;
      }
      text += `Time: ${formatDateTimeString(order.created_at || Date.now())}\n`;
      text += `Location: ${spaceLoc}\n`;
      if (isCinema) {
        const slotTxt = String(order.delivery_slot || '').toLowerCase() === 'interval' ? 'AT INTERVAL' : 'DELIVER NOW';
        text += `Slot: ${slotTxt}${order.delivery_code ? ` | Code: ${order.delivery_code}` : ''}\n`;
      }
      text += `Guest: ${order.customer_name || (isHotel ? 'In-Room Guest' : isCinema ? 'Cinema Guest' : 'Dine-In Guest')}\n`;
      text += dashLine;
      text += 'QTY  ITEM NAME\n';
      text += dashLine;
      orderItems.forEach(i => {
        const q = Number(i.qty ?? i.quantity ?? 1) || 1;
        totalKotQty += q;
        const itemTitle = String(i.name || 'Item');
        const name = itemTitle + (i.portion ? ` (${i.portion})` : '');
        const qtyStr = String(q).padEnd(4);
        text += `${qtyStr} ${name}\n`;
        const comboDesc = i.includes || i.comboIncludes;
        if (comboDesc) {
          text += `     [Items: ${comboDesc}]\n`;
        }
        const mods = safeParseModifiers(i.modifiers);
        if (mods.length > 0) {
          text += `     + ${mods.map(m => m.name || m).join(', ')}\n`;
        }
      });
      text += dashLine;
      const kotRawNote = String(order.notes || order.special_instructions || order.customer_notes || '').trim();
      if (kotRawNote) {
        text += `*** KITCHEN NOTE: ${kotRawNote} ***\n`;
        text += dashLine;
      }
      text += `TOTAL ITEMS IN TICKET: ${totalKotQty}\n`;
      text += eqLine;
      text += '  *** COOK ONLY ITEMS LISTED IN KOT ***\n\n\n';
    } else {
      const gstin = effectiveInfo?.gstin_number || '';
      const fssai = effectiveInfo?.fssai_lic_no || '';

      const billData = billDataOverride || calculateBillDetails(order, orders, effectiveInfo, settingsForm);
      const { sessionOrders, totalRoundsCount, subtotal, cgst, sgst, grandTotal, serviceChargeAmount, savingsAmount, isGst: computedIsGst, gstRate } = billData;
      const isGst = Boolean(computedIsGst ?? (cgst > 0 || sgst > 0));
      const halfRateStr = `${(Number(gstRate || 5) / 2)}%`;
      const cleanAddress = formatCleanAddress(effectiveInfo?.address);

      const isTakeaway = Boolean(order.token_display || order.token_number || order.counter_token || order.order_type === 'takeaway' || order.order_type === 'counter');
      const rawCust = (order.customer_name || '').trim();
      const isAutoName = !rawCust || /^(Takeaway Guest|Counter Customer|Valued Guest|Walk-in Guest)/i.test(rawCust) || (cleanToken && rawCust.includes(cleanToken));
      const customerDisplayName = isAutoName ? (isTakeaway ? 'Walk-in Guest' : isHotel ? 'In-Room Guest' : isCinema ? 'Cinema Guest' : 'Dine-in Guest') : rawCust;
      const cleanModeUpper = String(paymentMode || '').toUpperCase().trim();
      const isPaidMode = cleanModeUpper === 'CASH' || cleanModeUpper === 'CARD' || cleanModeUpper === 'UPI' || cleanModeUpper === 'UPI / QR' || cleanModeUpper === 'QR';
      const isUnsettledSlip = paymentMode === 'CHECK_SLIP' || (!order.is_settled && !isPaidMode);
      const rawBillAnchor = sessionOrders[0] || order;
      const rawBillNumberText = formatOrderBillNumber(rawBillAnchor, isGst);
      const checkSlipLabel = isHotel ? 'ROOM CHECK SLIP' : isCinema ? 'ORDER CHECK SLIP' : isTakeaway ? 'COUNTER CHECK SLIP' : 'TABLE CHECK SLIP';

      text += eqLine;
      text += `   ${(effectiveInfo?.name || 'TOUCHQR OUTLET').toUpperCase()}\n`;
      if (cleanAddress) text += `   ${cleanAddress}\n`;
      if (effectiveInfo?.phone) text += `   Ph: ${effectiveInfo.phone}\n`;
      if (fssai) text += `   FSSAI Lic: ${fssai}\n`;
      if (gstin) text += `   GSTIN: ${gstin}\n`;
      text += `   --- ${paymentMode === 'CHECK_SLIP' ? checkSlipLabel : (isGst ? 'TAX INVOICE' : 'RETAIL BILL')} ---\n`;
      if (isReprint) {
        text += '      *** [ REPRINT ] ***\n';
      }
      text += eqLine;
      if (cleanToken) {
        text += `*** TOKEN: ${cleanToken} [TAKEAWAY] ***\n`;
      } else {
        text += `Location: ${spaceLoc}\n`;
      }
      text += `${isGst ? 'Invoice No:' : 'Bill No:'} ${rawBillNumberText}\n`;
      text += `Date: ${formatDateTimeString(order.created_at || Date.now())}\n`;
      if (!isAutoName) {
        text += `Customer: ${customerDisplayName}\n`;
      }
      if (paymentMode) {
        text += `Payment: ${paymentMode === 'CHECK_SLIP' ? 'UNPAID SLIP' : paymentMode}\n`;
      }
      if (totalRoundsCount > 1) {
        text += `Consolidated: ${totalRoundsCount} Ordering Rounds\n`;
      }
      text += dashLine;
      const nameCol = is80mm ? 28 : 18;
      text += `${'QTY'.padEnd(4)} ${'ITEM NAME'.padEnd(nameCol)} ${'AMOUNT'.padStart(colWidth - nameCol - 6)}\n`;
      text += dashLine;
      sessionOrders.forEach((ord, oIdx) => {
        const ordItems = safeParseItems(ord.items);
        if (totalRoundsCount > 1) {
          text += `--- ROUND ${ord.round_number || (oIdx + 1)} (KOT ${resolveBusinessOrderNumber(ord)}) ---\n`;
        }
        ordItems.forEach(i => {
          const qtyNum = Number(i.qty ?? i.quantity ?? 1) || 1;
          const itemLineTotal = (Number(i.price) || 0) * qtyNum;
          const itemTitle = String(i.name || 'Item');
          const fullName = itemTitle + (i.portion ? ` (${i.portion})` : '');
          const qty = String(qtyNum).padEnd(4);
          const amtText = `${currency}${formatPriceNumber(itemLineTotal)}`;
          const maxLeftWidth = Math.max(8, colWidth - qty.length - amtText.length - 2);
          const namePart = fullName.length > maxLeftWidth
            ? fullName.slice(0, Math.max(1, maxLeftWidth - 1)) + '.'
            : fullName;
          const leftRow = `${qty} ${namePart}`;
          const gap = ' '.repeat(Math.max(1, colWidth - leftRow.length - amtText.length));
          text += `${leftRow}${gap}${amtText}\n`;
          const mods = safeParseModifiers(i.modifiers);
          if (mods.length > 0) {
            text += `     + ${mods.map(m => m.name || m).join(', ')}\n`;
          }
        });
      });
      text += dashLine;
      const amtPad = colWidth - 15;
      if (isGst) {
        text += `${'Subtotal:'.padEnd(15)}${(currency + formatPriceNumber(subtotal)).padStart(amtPad)}\n`;
        text += `${(`CGST (${halfRateStr}):`).padEnd(15)}${(currency + formatPriceNumber(cgst)).padStart(amtPad)}\n`;
        text += `${(`SGST (${halfRateStr}):`).padEnd(15)}${(currency + formatPriceNumber(sgst)).padStart(amtPad)}\n`;
        if (serviceChargeAmount > 0) {
          text += `${'Service Chg:'.padEnd(15)}${(currency + formatPriceNumber(serviceChargeAmount)).padStart(amtPad)}\n`;
        }
        text += dashLine;
        text += `${'Grand Total:'.padEnd(15)}${(currency + formatPriceNumber(grandTotal)).padStart(amtPad)}\n`;
      } else {
        if (Math.abs(subtotal - grandTotal) > 0.01) {
          text += `${'Subtotal:'.padEnd(15)}${(currency + formatPriceNumber(subtotal)).padStart(amtPad)}\n`;
        }
        if (serviceChargeAmount > 0) {
          text += `${'Service Chg:'.padEnd(15)}${(currency + formatPriceNumber(serviceChargeAmount)).padStart(amtPad)}\n`;
        }
        text += `${'Grand Total:'.padEnd(15)}${(currency + formatPriceNumber(grandTotal)).padStart(amtPad)}\n`;
      }
      if (savingsAmount > 0) {
        text += `You Saved: ${currency}${formatPriceNumber(savingsAmount)} on offers!\n`;
      }
      text += eqLine;
      const upiId = effectiveInfo?.upi_id;
      if (!isUnsettledSlip) {
        text += dashLine;
        text += `   *** PAID (${String(paymentMode || 'CASH').toUpperCase()}) ***\n`;
        text += `   Amount: ${currency}${formatPriceNumber(grandTotal)}\n`;
        text += dashLine;
      } else if (type !== 'kot' && upiUri && upiId && Number(grandTotal) > 0) {
        upiUri = String(upiUri).replace(/[<>]/g, '');
        text += dashLine;
        text += '     SCAN TO PAY VIA UPI\n';
        text += ' GPay • PhonePe • Paytm • BHIM\n';
        text += `<qrcode size="5">${upiUri}</qrcode>\n`;
        text += `UPI ID: ${upiId}\n`;
        text += dashLine;
      }
      text += '   Thank you! Visit Again 🙏\n\n\n';
    }
    return text;
  };

  const resolvePaperWidthForType = (type = 'kot') => {
    if (settingsForm?.printer_mode === 'dual') {
      if (type === 'kot') {
        return settingsForm?.kot_paper_width || settingsForm?.menu_preferences?.kot_paper_width || settingsForm?.printer_paper_width || '80mm';
      }
      return settingsForm?.bill_paper_width || settingsForm?.menu_preferences?.bill_paper_width || settingsForm?.printer_paper_width || '80mm';
    }
    return settingsForm?.printer_paper_width || '80mm';
  };

  // 🖨️ Silent Thermal Printer Engine (Dual LAN Print Bridge / RawBT / Hidden Iframe)
  const silentIframePrint = async (htmlContent, order = null, type = 'kot', isReprint = false, paymentMode = 'CASH', upiUri = null, billDataOverride = null) => {
    if (order) {
      const isDual = (settingsForm?.printer_mode === 'dual' && Boolean(
        restaurantInfo?.dual_printer_enabled === 1 ||
        restaurantInfo?.permissions?.dual_printer_enabled ||
        resolveTenantCapabilities(restaurantInfo, settingsForm)?.dual_printer_enabled
      ));
      const rawTarget = isDual
        ? (type === 'kot' ? settingsForm?.kot_printer_target || settingsForm?.kot_printer : settingsForm?.bill_printer_target || settingsForm?.bill_printer)
        : settingsForm?.main_printer;
      const cleanTarget = String(rawTarget || '').trim();
      const isLanTarget = /^(\d{1,3}(?:\.\d{1,3}){3}|[a-zA-Z0-9-]+\.local)(?::\d{1,5})?$/.test(cleanTarget);

      if (isLanTarget) {
        try {
          const rawText = generateRawBTText(order, type, mergedRestaurantInfo, isReprint, paymentMode, upiUri, resolvePaperWidthForType(type), billDataOverride);
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
          const bridgeRes = await fetch('http://127.0.0.1:9101/print', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target: cleanTarget, rawText }),
            ...(controller ? { signal: controller.signal } : {})
          });
          if (timer) clearTimeout(timer);
          if (bridgeRes.ok) {
            const bridgeData = await bridgeRes.json().catch(() => null);
            if (bridgeData?.ok) {
              return true;
            }
          }
        } catch (bridgeErr) {
          console.warn('Local Print Bridge unavailable, falling back to browser/RawBT print:', bridgeErr?.message || bridgeErr);
        }
      }
    }

    return new Promise((resolve, reject) => {
      try {
        const isAndroid = /Android/i.test(navigator.userAgent);
        if (isAndroid && order) {
          try {
            const rawText = generateRawBTText(order, type, mergedRestaurantInfo, isReprint, paymentMode, upiUri, settingsForm?.printer_paper_width || '80mm', billDataOverride);
            const b64Data = btoa(unescape(encodeURIComponent(rawText)));
            window.location.href = `intent:base64,${b64Data}#Intent;scheme=rawbt;package=ru.a2o.rawbtprinter;end;`;
            resolve(true);
            return;
          } catch (e) {
            console.warn('RawBT intent fallback to iframe print:', e);
          }
        }

        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0px';
        iframe.style.height = '0px';
        iframe.style.border = '0';
        iframe.style.visibility = 'hidden';
        document.body.appendChild(iframe);

        const iframeDoc = iframe.contentWindow || iframe.contentDocument;
        const targetDoc = iframeDoc.document || iframeDoc;

        targetDoc.open();
        targetDoc.write(htmlContent);
        targetDoc.close();

        let printed = false;
        const cleanup = () => {
          setTimeout(() => {
            try { iframe.remove(); } catch (_) { }
          }, 3500);
        };

        const triggerPrint = () => {
          if (printed) return;
          printed = true;
          try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
            cleanup();
            resolve(true);
          } catch (err) {
            cleanup();
            reject(err);
          }
        };

        // Guarantee image decoding (e.g. UPI QR code) completes before opening print spooler
        try {
          const images = targetDoc.querySelectorAll('img');
          if (images && images.length > 0) {
            let pending = images.length;
            const onImgDone = () => {
              pending--;
              if (pending <= 0) setTimeout(triggerPrint, 100);
            };
            images.forEach(img => {
              if (img.complete) {
                onImgDone();
              } else {
                img.onload = onImgDone;
                img.onerror = onImgDone;
              }
            });
            setTimeout(triggerPrint, 800);
          } else {
            setTimeout(triggerPrint, 250);
          }
        } catch (_) {
          setTimeout(triggerPrint, 300);
        }
      } catch (err) {
        reject(err);
      }
    });
  };

  const [printingOrderId, setPrintingOrderId] = useState(null);
  const [printingType, setPrintingType] = useState(null);
  const [printToast, setPrintToast] = useState(null);
  const [printedOrdersMap, setPrintedOrdersMap] = useState({}); // { orderId_type: count }
  const activePrintKeysRef = useRef(new Set());
  const printQueueRef = useRef(Promise.resolve());
  const printToastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (printToastTimerRef.current) clearTimeout(printToastTimerRef.current);
    };
  }, []);

  const showPrintToast = (type, message, order = null, printType = null, paymentMode = 'CASH', billDataOverride = null) => {
    if (printToastTimerRef.current) {
      clearTimeout(printToastTimerRef.current);
      printToastTimerRef.current = null;
    }
    const toastId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setPrintToast({ id: toastId, type, message, order, printType, paymentMode, billDataOverride });
    if (type === 'success') {
      printToastTimerRef.current = setTimeout(() => {
        setPrintToast(prev => (prev?.id === toastId ? null : prev));
        printToastTimerRef.current = null;
      }, 3500);
    }
  };

  const getKOTHTML = (order, isReprint = false, paperWidth = '80mm') => {
    let totalQty = 0;
    let itemsHtml = '';
    const parsedItems = safeParseItems(order.items);
    const selectedWidth = (paperWidth || settingsForm.printer_paper_width) === '58mm' ? '58mm' : '80mm';
    const bodyWidth = selectedWidth === '58mm' ? '48mm' : '72mm';
    const spaceLoc = formatOrderLocation(order, mergedRestaurantInfo);
    const bizType = String(mergedRestaurantInfo?.business_type || '').toLowerCase();
    const svcModel = String(mergedRestaurantInfo?.service_model || '').toLowerCase();
    const isHotel = bizType === 'hotel_resort' || svcModel === 'hotel' || svcModel === 'in_room_dining';
    const isCinema = bizType === 'cinema_theatre' || svcModel === 'cinema' || svcModel === 'seat_service';
    const ticketTitle = isHotel ? 'IN-ROOM DINING TICKET' : isCinema ? 'CONCESSION DISPATCH TICKET' : 'KITCHEN ORDER TICKET';

    parsedItems.forEach(i => {
      const q = Number(i.qty ?? i.quantity ?? 1) || 1;
      totalQty += q;
      const portionText = i.portion ? ` [${escapeThermalHtml(i.portion)}]` : '';
      const mods = safeParseModifiers(i.modifiers);
      const modText = mods.length > 0
        ? `<div style="font-size:11px;color:#222;font-weight:600;padding-left:14px;margin-top:2px;word-break:break-word;">👉 ${mods.map(m => escapeThermalHtml(m.name || m)).join(', ')}</div>`
        : '';
      const comboText = (i.includes || i.comboIncludes)
        ? `<div style="font-size:11px;color:#444;font-style:italic;padding-left:14px;margin-top:2px;word-break:break-word;">📦 ${escapeThermalHtml(i.includes || i.comboIncludes)}</div>`
        : '';

      itemsHtml += `
        <tr style="border-bottom:1px solid #000;">
          <td style="padding:6px 0;vertical-align:top;word-break:break-word;">
            <div style="display:flex;align-items:flex-start;">
              <span style="font-size:16px;font-weight:900;min-width:28px;flex-shrink:0;">${q}x</span>
              <div style="flex:1;min-width:0;word-break:break-word;overflow-wrap:break-word;">
                <span style="font-size:14px;font-weight:900;letter-spacing:-0.2px;word-break:break-word;">${escapeThermalHtml(i.name)}${portionText}</span>
                ${comboText}
                ${modText}
              </div>
            </div>
          </td>
        </tr>
      `;
    });

    const isRoundAddon = Number(order.round_number) > 1;
    const kotInstructionText = String(order.notes || order.special_instructions || order.customer_notes || '').trim();

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>KOT ${escapeThermalHtml(resolveBusinessOrderNumber(order))}</title>
          <style>
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            @page {
              margin: 0;
              size: ${selectedWidth} auto;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              width: ${bodyWidth};
              max-width: ${bodyWidth};
              margin: 0 auto;
              padding: ${selectedWidth === '58mm' ? '2mm 1mm' : '4mm 2mm'};
              color: #000;
              word-break: break-word;
              overflow-wrap: break-word;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .reprint-banner {
              background: #000;
              color: #FFF;
              text-align: center;
              font-weight: 900;
              font-size: 12px;
              padding: 3px 0;
              margin-bottom: 6px;
              letter-spacing: 1px;
              border-radius: 4px;
            }
            .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 6px; }
            .header h2 { margin: 0; font-size: ${selectedWidth === '58mm' ? '15px' : '18px'}; font-weight: 900; letter-spacing: 0.5px; word-break: break-word; }
            .table-badge {
              border: 2px solid #000;
              padding: 3px 8px;
              font-size: ${selectedWidth === '58mm' ? '14px' : '17px'};
              font-weight: 900;
              display: inline-block;
              margin: 4px 0;
              word-break: break-word;
            }
            .round-badge {
              background: #000;
              color: #FFF;
              padding: 3px 6px;
              font-size: 11px;
              font-weight: 900;
              display: block;
              margin: 4px auto 0 auto;
              border-radius: 4px;
              border: 1px solid #000;
            }
            .meta { border-bottom: 1.5px dashed #000; padding-bottom: 6px; margin-bottom: 6px; font-size: 11px; line-height: 1.4; word-break: break-word; }
            table { width: 100%; font-size: 13px; border-collapse: collapse; margin-bottom: 6px; table-layout: fixed; }
            th, td { word-break: break-word; overflow-wrap: break-word; }
            .total-qty { border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 5px 0; font-weight: 900; font-size: 14px; display: flex; justify-content: space-between; margin-top: 4px; }
            .footer { text-align: center; font-size: 10px; margin-top: 8px; font-weight: bold; border-top: 1px dashed #000; padding-top: 5px; word-break: break-word; }
          </style>
        </head>
        <body>
          ${isReprint ? `<div class="reprint-banner">*** [ REPRINT ] ***</div>` : ''}
          <div class="header">
            <h2>${escapeThermalHtml(ticketTitle)}</h2>
            <div class="table-badge">${escapeThermalHtml(spaceLoc.toUpperCase())}</div>
            ${(order.token_display || order.token_number)
        ? `<div style="font-size:${selectedWidth === '58mm' ? '18px' : '22px'};font-weight:900;border:2px dashed #000;padding:5px;margin:5px 0;background:#000;color:#FFF;letter-spacing:1px;border-radius:4px;word-break:break-word;">TOKEN ${escapeThermalHtml(order.token_display || order.token_number)}</div>`
        : ''
      }
            <div style="font-size:12px;font-weight:900;margin-top:2px;">KOT No: ${escapeThermalHtml(resolveBusinessOrderNumber(order))}</div>
            ${isRoundAddon
        ? `<div class="round-badge">🔄 ROUND ${escapeThermalHtml(order.round_number)} (ADD-ON ORDER)</div>`
        : `<div style="font-weight:900;font-size:12px;margin-top:2px;">ROUND 1 (NEW ORDER)</div>`
      }
          </div>

          <div class="meta">
            <div><strong>Location:</strong> ${escapeThermalHtml(spaceLoc)}</div>
            ${isCinema ? `<div><strong>Delivery Slot:</strong> ${String(order.delivery_slot || '').toLowerCase() === 'interval' ? 'AT INTERVAL' : 'DELIVER NOW'}${order.delivery_code ? ` • <strong>Code:</strong> ${escapeThermalHtml(order.delivery_code)}` : ''}</div>` : ''}
            <div><strong>Date & Time:</strong> ${escapeThermalHtml(formatDateTimeString(order.created_at || Date.now()))}</div>
            <div><strong>Customer:</strong> ${escapeThermalHtml(order.customer_name || (isHotel ? 'In-Room Guest' : isCinema ? 'Cinema Guest' : 'Dine-In Guest'))}</div>
          </div>

          ${kotInstructionText ? `
            <div style="border:2px dashed #000;padding:6px;margin-bottom:6px;font-size:12px;font-weight:900;background:#F3F4F6;word-break:break-word;">
              <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">🍳 COOKING INSTRUCTIONS:</div>
              <div>${escapeThermalHtml(kotInstructionText)}</div>
            </div>
          ` : ''}

          <table>
            <thead>
              <tr style="border-bottom:2px solid #000;text-align:left;font-size:12px;">
                <th style="padding-bottom:4px;">ITEMS TO PREPARE</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div class="total-qty">
            <span>TOTAL ITEMS IN TICKET:</span>
            <span>${totalQty}</span>
          </div>

          <div class="footer">
            *** COOK ONLY THE ITEMS LISTED IN THIS KOT ***
          </div>
        </body>
      </html>
    `;
  };

  const getBillHTML = (order, paymentMode = 'CASH', isReprint = false, paperWidth = '80mm', upiQrDataUrl = null, upiDetails = null, billDataOverride = null) => {
    const gstin = mergedRestaurantInfo?.gstin_number || '';
    const fssai = mergedRestaurantInfo?.fssai_lic_no || '';
    const selectedWidth = (paperWidth || settingsForm.printer_paper_width) === '58mm' ? '58mm' : '80mm';
    const bodyWidth = selectedWidth === '58mm' ? '48mm' : '72mm';

    const billData = calculateBillDetails(order, orders, restaurantInfo, settingsForm);
    const activeBillData = billDataOverride || billData;
    const { sessionOrders, totalRoundsCount, subtotal, cgst, sgst, grandTotal, serviceChargeAmount, savingsAmount, spaceLabel, gstRate } = activeBillData;
    const currency = activeBillData.currency || getCurrencySymbol(mergedRestaurantInfo?.currency_symbol);
    const resolvedSpace = spaceLabel || formatOrderLocation(order, mergedRestaurantInfo);
    const isGst = Boolean(activeBillData.isGst !== undefined ? activeBillData.isGst : (cgst > 0 || sgst > 0));
    const halfGstRateLabel = `${Number(gstRate || 5) / 2}%`;
    const bizType = String(mergedRestaurantInfo?.business_type || '').toLowerCase();
    const svcModel = String(mergedRestaurantInfo?.service_model || '').toLowerCase();
    const isHotel = bizType === 'hotel_resort' || svcModel === 'hotel' || svcModel === 'in_room_dining';
    const isCinema = bizType === 'cinema_theatre' || svcModel === 'cinema' || svcModel === 'seat_service';
    const cleanAddress = formatCleanAddress(mergedRestaurantInfo?.address);

    const isTakeaway = Boolean(order.token_display || order.token_number || order.counter_token || order.order_type === 'takeaway' || order.order_type === 'counter');
    const cleanToken = resolveTakeawayToken(order) || null;
    const rawCust = (order.customer_name || '').trim();
    const isAutoName = !rawCust || /^(Takeaway Guest|Counter Customer|Valued Guest|Walk-in Guest)/i.test(rawCust) || (cleanToken && rawCust.includes(cleanToken));
    const customerDisplayName = isAutoName ? (isTakeaway ? 'Walk-in Guest' : isHotel ? 'In-Room Guest' : isCinema ? 'Cinema Guest' : 'Dine-in Guest') : rawCust;

    const cleanModeUpper = String(paymentMode || '').toUpperCase().trim();
    const isPaidMode = cleanModeUpper === 'CASH' || cleanModeUpper === 'CARD' || cleanModeUpper === 'UPI' || cleanModeUpper === 'UPI / QR' || cleanModeUpper === 'QR';
    const isUnsettledSlip = paymentMode === 'CHECK_SLIP' || (!order.is_settled && !isPaidMode);
    const cleanPaymentMode = paymentMode === 'CHECK_SLIP' ? 'UNPAID' : (cleanModeUpper || 'CASH');
    const checkSlipHeading = isHotel ? 'ROOM CHECK SLIP' : isCinema ? 'ORDER CHECK SLIP' : isTakeaway ? 'COUNTER CHECK SLIP' : 'TABLE CHECK SLIP';

    const billAnchorOrder = sessionOrders[0] || order;
    const billNumberDisplay = formatOrderBillNumber(billAnchorOrder, isGst);

    let totalItemCount = 0;
    let itemsHtml = '';

    sessionOrders.forEach((ord, oIdx) => {
      const parsed = safeParseItems(ord.items);
      if (totalRoundsCount > 1) {
        itemsHtml += `
          <tr style="background:#F1F5F9;">
            <td colspan="2" style="padding:4px 6px;font-weight:900;font-size:11px;color:#334155;border-top:1px solid #000;">
              ROUND ${escapeThermalHtml(ord.round_number || (oIdx + 1))} • KOT No: ${escapeThermalHtml(resolveBusinessOrderNumber(ord))}
            </td>
          </tr>
        `;
      }
      parsed.forEach(i => {
        const qtyNum = Number(i.qty ?? i.quantity ?? 1) || 1;
        totalItemCount += qtyNum;
        const portionText = i.portion ? ` (${escapeThermalHtml(i.portion)})` : '';
        const mods = safeParseModifiers(i.modifiers);
        const modText = mods.length > 0
          ? `<div style="font-size:10px;color:#333;font-weight:normal;padding-left:4px;margin-top:2px;word-break:break-word;">+ ${mods.map(m => `${escapeThermalHtml(m.name || m)} (+${escapeThermalHtml(currency)}${formatPriceNumber(m.price)})`).join(', ')}</div>`
          : '';
        const lineTotal = (Number(i.price) || 0) * qtyNum;
        itemsHtml += `
          <tr>
            <td style="padding:4px 6px 4px 0;font-weight:bold;font-size:${selectedWidth === '58mm' ? '11px' : '12px'};border-bottom:1px dashed #888;vertical-align:top;word-break:break-word;">
              ${qtyNum}x ${escapeThermalHtml(i.name || 'Item')}${portionText}
              ${modText}
            </td>
            <td style="padding:4px 0;text-align:right;font-weight:bold;font-size:${selectedWidth === '58mm' ? '11px' : '12px'};border-bottom:1px dashed #888;vertical-align:top;white-space:nowrap;">${escapeThermalHtml(currency)}${formatPriceNumber(lineTotal)}</td>
          </tr>
        `;
      });
    });

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Customer Bill ${escapeThermalHtml(cleanToken || billNumberDisplay)}</title>
          <style>
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            @page {
              margin: 0;
              size: ${selectedWidth} auto;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              width: ${bodyWidth};
              max-width: ${bodyWidth};
              margin: 0 auto;
              padding: ${selectedWidth === '58mm' ? '2mm 1mm' : '4mm 2mm'};
              color: #000;
              word-break: break-word;
              overflow-wrap: break-word;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .reprint-banner {
              background: #000;
              color: #FFF;
              text-align: center;
              font-weight: 900;
              font-size: 12px;
              padding: 3px 0;
              margin-bottom: 6px;
              letter-spacing: 1px;
              border-radius: 4px;
            }
            .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 6px; }
            .header h2 { margin: 0; font-size: ${selectedWidth === '58mm' ? '15px' : '17px'}; font-weight: 900; word-break: break-word; text-transform: uppercase; }
            .header p { margin: 2px 0; font-size: 10px; word-break: break-word; }
            .meta { border-bottom: 1px dashed #000; padding-bottom: 5px; margin-bottom: 6px; font-size: 11px; line-height: 1.4; word-break: break-word; }
            table { width: 100%; font-size: 12px; border-collapse: collapse; margin-bottom: 6px; table-layout: auto; }
            th, td { word-break: break-word; overflow-wrap: break-word; }
            .totals { border-top: 1px dashed #000; padding-top: 5px; margin-bottom: 6px; }
            .grand-total { border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 5px 0; font-weight: 900; font-size: 15px; display: flex; justify-content: space-between; margin-top: 4px; }
            .footer { text-align: center; font-size: 10px; margin-top: 8px; word-break: break-word; }
            .badge { display: inline-block; padding: 2px 6px; background: #000; color: #fff; font-size: 10px; font-weight: bold; border-radius: 4px; }
          </style>
        </head>
        <body>
          ${isReprint ? `<div class="reprint-banner">*** [ REPRINT ] ***</div>` : ''}
          <div class="header">
            <h2>${escapeThermalHtml(mergedRestaurantInfo?.name || 'TouchQR Store')}</h2>
            ${cleanAddress ? `<p>${escapeThermalHtml(cleanAddress)}</p>` : ''}
            ${mergedRestaurantInfo?.phone ? `<p>Tel: ${escapeThermalHtml(mergedRestaurantInfo.phone)}</p>` : ''}
            ${gstin ? `<p style="font-weight:bold;">GSTIN: ${escapeThermalHtml(gstin)}</p>` : ''}
            ${fssai ? `<p>FSSAI: ${escapeThermalHtml(fssai)}</p>` : ''}
          </div>

          <div class="meta">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${paymentMode === 'CHECK_SLIP' ? checkSlipHeading : (isGst ? 'TAX INVOICE' : 'RETAIL BILL')}</strong>
              <span class="badge" style="${paymentMode === 'CHECK_SLIP' ? 'background:#7E22CE;' : ''}">
                ${paymentMode === 'CHECK_SLIP' ? 'UNSETTLED SLIP' : escapeThermalHtml(cleanPaymentMode)}
              </span>
            </div>
            ${cleanToken
        ? `<div style="text-align:center;font-size:${selectedWidth === '58mm' ? '18px' : '22px'};font-weight:900;border:2px solid #000;padding:6px 4px;margin:6px 0;letter-spacing:1px;border-radius:4px;background:#FFF;color:#000;word-break:break-word;">TOKEN ${escapeThermalHtml(cleanToken)}</div>`
        : `<div style="text-align:center;font-size:${selectedWidth === '58mm' ? '15px' : '18px'};font-weight:900;border:2px solid #000;padding:5px 4px;margin:5px 0;border-radius:4px;letter-spacing:0.5px;word-break:break-word;">${escapeThermalHtml(resolvedSpace.toUpperCase())}</div>`
      }
            ${isTakeaway ? `<div><strong>Order Type:</strong> Takeaway / Counter</div>` : `<div><strong>Location:</strong> ${escapeThermalHtml(resolvedSpace)}</div>`}
            <div><strong>Date:</strong> ${escapeThermalHtml(formatDateTimeString(order.created_at || Date.now()))}</div>
            <div><strong>${isGst ? 'Invoice No:' : 'Bill No:'}</strong> ${escapeThermalHtml(billNumberDisplay)}</div>
            ${!isAutoName ? `<div><strong>Customer:</strong> ${escapeThermalHtml(customerDisplayName)}</div>` : ''}
            ${totalRoundsCount > 1 ? `<div style="font-weight:bold;color:#0F766E;">Consolidated Bill: ${totalRoundsCount} Rounds</div>` : ''}
          </div>

          <table style="table-layout:auto;">
            <thead>
              <tr style="border-bottom:1.5px solid #000;text-align:left;font-size:11px;">
                <th style="padding-bottom:3px;">ITEM</th>
                <th style="text-align:right;padding-bottom:3px;white-space:nowrap;">AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div class="totals">
            <div style="display:flex;justify-content:space-between;font-size:11px;color:#475569;margin-bottom:2px;">
              <span>Total Items:</span>
              <span>${totalItemCount} items</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;">
              <span>Subtotal:</span>
              <span>${escapeThermalHtml(currency)}${formatPriceNumber(subtotal)}</span>
            </div>
            ${isGst ? `
              <div style="display:flex;justify-content:space-between;font-size:11px;color:#333;">
                <span>CGST @ ${escapeThermalHtml(halfGstRateLabel)}:</span>
                <span>${escapeThermalHtml(currency)}${formatPriceNumber(cgst)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:11px;color:#333;">
                <span>SGST @ ${escapeThermalHtml(halfGstRateLabel)}:</span>
                <span>${escapeThermalHtml(currency)}${formatPriceNumber(sgst)}</span>
              </div>
            ` : ''}
            ${serviceChargeAmount > 0 ? `
              <div style="display:flex;justify-content:space-between;font-size:11px;color:#333;">
                <span>Service Charge:</span>
                <span>${escapeThermalHtml(currency)}${formatPriceNumber(serviceChargeAmount)}</span>
              </div>
            ` : ''}
            <div class="grand-total">
              <span>GRAND TOTAL:</span>
              <span>${escapeThermalHtml(currency)}${formatPriceNumber(grandTotal)}</span>
            </div>
            ${savingsAmount > 0 ? `
              <div style="display:flex;justify-content:space-between;font-size:10px;color:#047857;font-weight:800;margin-top:3px;">
                <span>Offer Savings:</span>
                <span>-${escapeThermalHtml(currency)}${formatPriceNumber(savingsAmount)}</span>
              </div>
            ` : ''}
          </div>

          ${!isUnsettledSlip ? `
            <div style="margin: 8px auto 4px auto; text-align: center; border: 1.5px solid #000; padding: 6px; border-radius: 4px; background: #FFF;">
              <div style="font-size: 13px; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase;">
                ✓ PAID (${escapeThermalHtml(cleanPaymentMode)})
              </div>
              <div style="font-size: 9.5px; color: #333; margin-top: 2px;">
                Amount: ${escapeThermalHtml(currency)}${formatPriceNumber(grandTotal)}
              </div>
            </div>
          ` : (upiQrDataUrl ? `
            <div style="margin: 8px auto 4px auto; text-align: center; border: 1.5px dashed #000; padding: 6px 4px; border-radius: 6px; background: #FFF;">
              <div style="font-size: 10px; font-weight: 900; letter-spacing: 0.5px; text-transform: uppercase; margin-bottom: 2px;">
                ⚡ SCAN TO PAY VIA UPI
              </div>
              <div style="font-size: 8.5px; color: #333; margin-bottom: 4px; font-weight: 600;">
                GPay • PhonePe • Paytm • BHIM • Cred
              </div>
              <div style="display: flex; justify-content: center; align-items: center; margin: 4px 0;">
                <img src="${upiQrDataUrl}" style="width: ${selectedWidth === '58mm' ? '110px' : '135px'}; height: ${selectedWidth === '58mm' ? '110px' : '135px'}; display: block; margin: 0 auto; image-rendering: pixelated;" alt="Scan UPI to Pay" />
              </div>
              <div style="font-size: 12px; font-weight: 900; margin-top: 3px;">
                EXACT AMOUNT: ${escapeThermalHtml(currency)}${formatPriceNumber(grandTotal)}
              </div>
              ${upiDetails?.upiId ? `<div style="font-size: 9px; color: #444; word-break: break-all; margin-top: 2px;">UPI ID: <strong>${escapeThermalHtml(upiDetails.upiId)}</strong></div>` : ''}
              ${upiDetails?.payeeName ? `<div style="font-size: 8.5px; color: #666; margin-top: 1px;">Payee: ${escapeThermalHtml(upiDetails.payeeName)}</div>` : ''}
            </div>
          ` : '')}

          <div class="footer">
            <p style="margin:0;font-weight:bold;">${isHotel ? 'Thank you for choosing In-Room Dining!' : isCinema ? 'Enjoy the show and your snacks!' : 'Thank you for dining with us!'}</p>
            <p style="margin:2px 0 0 0;">${isHotel ? 'Have a wonderful stay 🙏' : 'Please Visit Again 🙏'}</p>
          </div>
        </body>
      </html>
    `;
  };

  const handlePrintKOT = (order) => {
    const printKey = order ? `${order.id}_kot` : '';
    if (!order || activePrintKeysRef.current.has(printKey)) return Promise.resolve();
    activePrintKeysRef.current.add(printKey);

    const runJob = async () => {
      setPrintingOrderId(order.id);
      setPrintingType('kot');
      let isReprint = Boolean(printedOrdersMap[printKey]);

      try {
        const isDual = (settingsForm.printer_mode === 'dual' && Boolean(
          restaurantInfo?.dual_printer_enabled === 1 ||
          restaurantInfo?.permissions?.dual_printer_enabled ||
          resolveTenantCapabilities(restaurantInfo, settingsForm)?.dual_printer_enabled
        ));
        const printerRole = isDual ? 'kitchen' : 'single';
        const paperWidth = resolvePaperWidthForType('kot');

        // Log print attempt and sync cross-device reprint state
        try {
          const logRes = await fetch('/api/admin/print/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({
              order_id: order.id,
              session_id: order.session_id || null,
              round_number: order.round_number || 1,
              print_type: 'kot',
              printer_role: printerRole,
              status: 'printed'
            })
          });
          if (logRes?.ok) {
            const logData = await logRes.json().catch(() => null);
            if (logData && Number(logData.is_reprint) === 1) {
              isReprint = true;
            }
          }
        } catch (logErr) {
          console.warn('Notice logging print job:', logErr);
        }

        const htmlContent = getKOTHTML(order, isReprint, paperWidth);
        await silentIframePrint(htmlContent, order, 'kot', isReprint);
        setPrintedOrdersMap(prev => ({ ...prev, [printKey]: (prev[printKey] || 0) + 1 }));
        setPrintingOrderId(null);
        setPrintingType(null);
        showPrintToast('success', isReprint ? '✓ KOT re-printed' : '✓ KOT printed', order, 'kot');
      } catch (err) {
        console.error('KOT printing error:', err);
        setPrintingOrderId(null);
        setPrintingType(null);
        showPrintToast('error', '⚠ Printer unavailable', order, 'kot');
      } finally {
        activePrintKeysRef.current.delete(printKey);
      }
    };

    const queued = printQueueRef.current.then(runJob, runJob);
    printQueueRef.current = queued.catch(() => { });
    return queued;
  };

  const openBillModalWithSnapshot = (order) => {
    setSettleModalError('');
    if (!order) {
      setBillOrderModal(null);
      return;
    }
    setShouldPrintOnSettle(isAutoPrintBillEnabled());
    const capturedSnapshot = order.__billSnapshot || calculateBillDetails(order, orders, restaurantInfo, settingsForm);
    setBillOrderModal({ ...order, __billSnapshot: capturedSnapshot });
  };

  const handleTestPrinterOutput = async (sampleOrder, testType = 'kot') => {
    const paperWidth = resolvePaperWidthForType(testType);
    try {
      const htmlContent = testType === 'kot'
        ? getKOTHTML(sampleOrder, false, paperWidth)
        : getBillHTML(sampleOrder, 'CASH', false, paperWidth);
      await silentIframePrint(htmlContent, sampleOrder, testType, false, 'CASH');
      showPrintToast('success', testType === 'kot' ? '✓ Sample KOT printed' : '✓ Sample Bill printed');
    } catch (err) {
      console.error('Test printer output error:', err);
      showPrintToast('error', '⚠ Printer unavailable');
    }
  };

  const handleDirectBluetoothPrint = (order, printType = 'kot') => {
    if (printType === 'kot') {
      handlePrintKOT(order);
    } else {
      openBillModalWithSnapshot(order);
    }
  };

  const handlePrintCustomerBill = (order, paymentMode = 'CASH', billDataOverride = null) => {
    const cleanModePre = String(paymentMode || '').toUpperCase().trim();
    const isPaidJob = cleanModePre !== 'CHECK_SLIP' && (
      Boolean(order?.is_settled) ||
      ['CASH', 'CARD', 'UPI', 'UPI / QR', 'QR'].includes(cleanModePre)
    );
    const printKey = order ? `${order.id}_bill_${isPaidJob ? 'paid' : 'slip'}` : '';
    const reprintMapKey = order ? `${order.id}_bill` : '';
    if (!order || activePrintKeysRef.current.has(printKey)) return Promise.resolve();
    activePrintKeysRef.current.add(printKey);

    const runJob = async () => {
      setPrintingOrderId(order.id);
      setPrintingType('bill');
      let isReprint = Boolean(printedOrdersMap[reprintMapKey]);

      try {
        const isDual = (settingsForm.printer_mode === 'dual' && Boolean(
          restaurantInfo?.dual_printer_enabled === 1 ||
          restaurantInfo?.permissions?.dual_printer_enabled ||
          resolveTenantCapabilities(restaurantInfo, settingsForm)?.dual_printer_enabled
        ));
        const printerRole = isDual ? 'billing' : 'single';
        const paperWidth = resolvePaperWidthForType('bill');

        // Log print attempt and sync cross-device reprint state
        try {
          const logRes = await fetch('/api/admin/print/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({
              order_id: order.id,
              session_id: order.session_id || null,
              round_number: order.round_number || 1,
              print_type: 'bill',
              printer_role: printerRole,
              status: 'printed'
            })
          });
          if (logRes?.ok) {
            const logData = await logRes.json().catch(() => null);
            if (logData && Number(logData.is_reprint) === 1) {
              isReprint = true;
            }
          }
        } catch (logErr) {
          console.warn('Notice logging print job:', logErr);
        }

        // 📱 Resolve Dynamic UPI Payment QR (Only for Unpaid Check Slips with amount > 0)
        const upiId = mergedRestaurantInfo?.upi_id;
        const payeeName = mergedRestaurantInfo?.upi_payee_name || mergedRestaurantInfo?.name;
        const printUpiQr = mergedRestaurantInfo?.print_upi_qr !== 0 && String(mergedRestaurantInfo?.print_upi_qr) !== '0' && mergedRestaurantInfo?.print_upi_qr !== false;
        const cleanModeUpper = String(paymentMode || '').toUpperCase().trim();
        const isPaidMode = cleanModeUpper === 'CASH' || cleanModeUpper === 'CARD' || cleanModeUpper === 'UPI' || cleanModeUpper === 'UPI / QR' || cleanModeUpper === 'QR';
        const isUnsettledSlip = paymentMode === 'CHECK_SLIP' || (!order.is_settled && !isPaidMode);

        let upiQrDataUrl = null;
        let upiUri = null;
        const billData = billDataOverride || calculateBillDetails(order, orders, restaurantInfo, settingsForm);
        if (printUpiQr && upiId && isUnsettledSlip && Number(billData.grandTotal) > 0) {
          const anchorOrder = billData?.sessionOrders?.[0] || order;
          upiUri = buildUpiPaymentUri({
            upiId,
            payeeName,
            amount: billData.grandTotal,
            invoiceId: resolveBusinessOrderNumber(anchorOrder),
            spaceLabel: billData.spaceLabel
          });
          if (upiUri) {
            try {
              upiQrDataUrl = await QRCode.toDataURL(upiUri, {
                width: 160,
                margin: 1,
                errorCorrectionLevel: 'M',
                color: { dark: '#000000', light: '#FFFFFF' }
              });
            } catch (qrErr) {
              console.warn('Failed to generate bill UPI QR data URL:', qrErr);
            }
          }
        }

        const htmlContent = getBillHTML(order, paymentMode, isReprint, paperWidth, upiQrDataUrl, { upiId, payeeName }, billDataOverride);
        await silentIframePrint(htmlContent, order, 'bill', isReprint, paymentMode, upiUri, billDataOverride);
        setPrintedOrdersMap(prev => ({ ...prev, [reprintMapKey]: (prev[reprintMapKey] || 0) + 1 }));
        setPrintingOrderId(null);
        setPrintingType(null);
        showPrintToast('success', isReprint ? '✓ Bill re-printed' : '✓ Bill printed', order, 'bill', paymentMode, billDataOverride);
      } catch (err) {
        console.error('Bill printing error:', err);
        setPrintingOrderId(null);
        setPrintingType(null);
        showPrintToast('error', '⚠ Printer unavailable', order, 'bill', paymentMode, billDataOverride);
      } finally {
        activePrintKeysRef.current.delete(printKey);
      }
    };

    const queued = printQueueRef.current.then(runJob, runJob);
    printQueueRef.current = queued.catch(() => { });
    return queued;
  };

  const handleSettleAndCompleteOrder = async (order, paymentMode = 'CASH', explicitSnapshot = null, printReceiptOverride = null) => {
    if (!order || isSettlingOrder || isSettlingOrderRef.current) return;
    isSettlingOrderRef.current = true;
    const settlementAttemptId = ++activeSettlementIdRef.current;
    setIsSettlingOrder(true);
    setSettlingMethod(paymentMode);
    setSettleModalError('');

    const settleMethod = paymentMode === 'CARD' ? 'card' : (paymentMode.startsWith('UPI') ? 'upi' : 'cash');
    const orderId = order.id;
    const key = String(orderId);

    try {
      // 1. Compare retained payment-time snapshot with current live orders before settling
      const freshTargetOrder = Array.isArray(orders)
        ? orders.find(o => String(o.id) === String(orderId))
        : null;
      const paidSnapshot = explicitSnapshot || order.__billSnapshot || (billOrderModal?.id === orderId ? billOrderModal.__billSnapshot : null) || calculateBillDetails(order, orders, restaurantInfo, settingsForm);
      const latestBillSnapshot = freshTargetOrder
        ? calculateBillDetails(freshTargetOrder, orders, restaurantInfo, settingsForm)
        : paidSnapshot;
      const paidIds = Array.isArray(paidSnapshot?.sessionOrders) ? paidSnapshot.sessionOrders.map(o => String(o.id)) : [key];
      const latestIds = Array.isArray(latestBillSnapshot?.sessionOrders) ? latestBillSnapshot.sessionOrders.map(o => String(o.id)) : [key];
      const paidIdSet = new Set(paidIds);
      const idsChanged = paidIds.length !== latestIds.length || latestIds.some(id => !paidIdSet.has(id));
      const totalChanged = Math.abs(Number(paidSnapshot?.grandTotal || 0) - Number(latestBillSnapshot?.grandTotal || 0)) > 0.01;
      if (idsChanged || totalChanged) {
        setBillOrderModal({ ...order, __billSnapshot: latestBillSnapshot });
        setSettleModalError('Order updated with new items or rounds. Please review the refreshed bill total above and confirm payment again.');
        return;
      }

      const expectedOrderIds = Array.isArray(paidSnapshot?.sessionOrders)
        ? paidSnapshot.sessionOrders.map(o => o.id)
        : [orderId];
      const settleResult = await updateOrderStatus(orderId, 'completed', token, {
        settle: {
          method: settleMethod,
          expected_order_ids: expectedOrderIds,
          expected_total: paidSnapshot?.grandTotal
        }
      });

      if (!settleResult || settleResult.error) {
        throw new Error(settleResult?.error || settleResult?.message || 'Settlement failed');
      }

      const confirmedStatus = settleResult.status || 'completed';
      const confirmedSettled = settleResult.is_settled ?? 1;
      const confirmedPaymentMethod = settleResult.payment_method || settleMethod;
      broadcastOrderLiveSignal(orderId, {
        status: confirmedStatus,
        is_settled: confirmedSettled,
        expected_order_ids: expectedOrderIds
      });

      // 2. Settlement confirmed by backend: preserve sibling lifecycle statuses while applying financial reconciliation
      expectedOrderIds.forEach((settledId) => {
        const sKey = String(settledId);
        const settleSeq = (statusUpdateSeqRef.current.get(sKey) || 0) + 1;
        statusUpdateSeqRef.current.set(sKey, settleSeq);
        const override = sKey === key
          ? { status: confirmedStatus, is_settled: confirmedSettled, payment_method: confirmedPaymentMethod }
          : { is_settled: confirmedSettled, payment_method: confirmedPaymentMethod };
        pendingUpdatesRef.current.set(sKey, override);
        setTimeout(() => {
          if (statusUpdateSeqRef.current.get(sKey) === settleSeq) {
            pendingUpdatesRef.current.delete(sKey);
          }
        }, 3000);
      });

      lastOrdersSignatureRef.current = '';
      setOrders(prev => prev.map(o => {
        const oKey = String(o.id);
        if (oKey === key) {
          return {
            ...o,
            status: confirmedStatus,
            is_settled: confirmedSettled,
            payment_method: confirmedPaymentMethod
          };
        }
        const matchesSession = Boolean(order.session_id && o.session_id === order.session_id);
        const matchesParent = Boolean(
          (order.parent_order_id && (o.id === order.parent_order_id || o.parent_order_id === order.parent_order_id)) ||
          (!order.session_id && (o.parent_order_id === order.id || o.id === order.id))
        );
        if (matchesSession || matchesParent || expectedOrderIds.some(eid => String(eid) === oKey)) {
          return {
            ...o,
            is_settled: confirmedSettled,
            payment_method: confirmedPaymentMethod
          };
        }
        return o;
      }));

      setBillOrderModal(null);
      setSettleModalError('');
      if (activeSettlementIdRef.current === settlementAttemptId) {
        isSettlingOrderRef.current = false;
        setIsSettlingOrder(false);
        setSettlingMethod(null);
      }

      // 3. Audio & Notification feedback
      try {
        playWaiterAlert();
      } catch (soundErr) {
        console.warn('[SOUND] Completion sound error:', soundErr);
      }
      const targetOrder = orders.find(o => String(o.id) === key) || order;
      const tblNum = formatOrderLocation(targetOrder, restaurantInfo || settingsForm) || formatOrderLabel(targetOrder);
      setToastMessage(`💳 ${tblNum} Payment Settled & Order Completed!`);
      setTimeout(() => setToastMessage(''), 4000);

      // 4. Authoritative sync in background (never block UI modal/spinner)
      loadOrders().catch(() => { });

      // 5. Generate / Print Customer Bill only when print toggle / auto_print_bill is active
      const willPrintReceipt = printReceiptOverride !== null ? Boolean(printReceiptOverride) : Boolean(shouldPrintOnSettle);
      if (willPrintReceipt) {
        try {
          const settledOrderSnapshot = { ...order, is_settled: 1, payment_method: paymentMode };
          await handlePrintCustomerBill(settledOrderSnapshot, paymentMode, paidSnapshot);
        } catch (printErr) {
          console.warn('Post-settlement print notice:', printErr);
        }
      }
    } catch (err) {
      console.error('Settlement error:', err);
      if (err && (err.status === 409 || err.code === 'bill_snapshot_stale')) {
        await loadOrders().catch(() => { });
      }
      setSettleModalError(err.message || 'Payment settlement failed. Order remains unsettled.');
    } finally {
      if (activeSettlementIdRef.current === settlementAttemptId) {
        isSettlingOrderRef.current = false;
        setIsSettlingOrder(false);
        setSettlingMethod(null);
      }
    }
  };

  const handlePreviewPrint = async (order, type = 'kot', paymentMode = 'CASH') => {
    const printWindow = window.open('', '_blank', 'width=400,height=700');
    if (!printWindow) {
      alert('Please allow popups to open the print preview.');
      return;
    }
    try { printWindow.opener = null; } catch (_) { }
    const isReprint = Boolean(printedOrdersMap[`${order.id}_${type}`]);
    let htmlContent = '';
    if (type === 'kot') {
      htmlContent = getKOTHTML(order, isReprint, resolvePaperWidthForType('kot'));
    } else {
      const upiId = mergedRestaurantInfo?.upi_id;
      const payeeName = mergedRestaurantInfo?.upi_payee_name || mergedRestaurantInfo?.name;
      const printUpiQr = mergedRestaurantInfo?.print_upi_qr !== 0 && String(mergedRestaurantInfo?.print_upi_qr) !== '0' && mergedRestaurantInfo?.print_upi_qr !== false;
      const cleanModeUpper = String(paymentMode || '').toUpperCase().trim();
      const isPaidMode = cleanModeUpper === 'CASH' || cleanModeUpper === 'CARD' || cleanModeUpper === 'UPI' || cleanModeUpper === 'UPI / QR' || cleanModeUpper === 'QR';
      const isUnsettledSlip = paymentMode === 'CHECK_SLIP' || (!order.is_settled && !isPaidMode);
      let upiQrDataUrl = null;
      const billData = calculateBillDetails(order, orders, restaurantInfo, settingsForm);
      if (printUpiQr && upiId && isUnsettledSlip && Number(billData.grandTotal) > 0) {
        const anchorOrder = billData?.sessionOrders?.[0] || order;
        const upiUri = buildUpiPaymentUri({
          upiId,
          payeeName,
          amount: billData.grandTotal,
          invoiceId: resolveBusinessOrderNumber(anchorOrder),
          spaceLabel: billData.spaceLabel
        });
        if (upiUri) {
          try {
            upiQrDataUrl = await QRCode.toDataURL(upiUri, {
              width: 160,
              margin: 1,
              errorCorrectionLevel: 'M',
              color: { dark: '#000000', light: '#FFFFFF' }
            });
          } catch (_) { }
        }
      }
      htmlContent = getBillHTML(order, paymentMode, isReprint, resolvePaperWidthForType('bill'), upiQrDataUrl, { upiId, payeeName });
    }
    printWindow.document.write(`
      ${htmlContent}
      <script>
        function doPrint() {
          window.focus();
          window.print();
        }
        if (document.readyState === 'complete') {
          setTimeout(doPrint, 250);
        } else {
          window.addEventListener('load', function() {
            setTimeout(doPrint, 250);
          });
        }
      </script>
    `);
    printWindow.document.close();
  };

  const [analyticsFilterState, setAnalyticsFilterState] = useState({ period: 'all', year: null, month: null });
  const analyticsFilterRef = useRef({ period: 'all', year: null, month: null });
  const analyticsRequestSeqRef = useRef(0);
  const lifetimeRequestSeqRef = useRef(0);
  const lifetimeAcceptedSeqRef = useRef(0);
  const lifetimeInFlightKeyRef = useRef('');
  const lifetimeRetryCountRef = useRef(0);
  const lifetimeRetryTimerRef = useRef(null);
  const [lifetimeRetryTick, setLifetimeRetryTick] = useState(0);
  const isMountedRef = useRef(true);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const prevAnalyticsTokenRef = useRef(token);
  const [analyticsSyncState, setAnalyticsSyncState] = useState({ status: 'idle', error: null });
  const [analyticsRetryKey, setAnalyticsRetryKey] = useState(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const acceptLifetimeAnalytics = (data, reqSeq) => {
    if (!isMountedRef.current || !data || reqSeq === null || reqSeq === undefined) return false;
    if (data.selected_period && data.selected_period !== 'all') return false;
    if (reqSeq !== lifetimeRequestSeqRef.current || reqSeq <= lifetimeAcceptedSeqRef.current) {
      return false;
    }
    lifetimeAcceptedSeqRef.current = reqSeq;
    setLifetimeAnalyticsData(data);
    return true;
  };

  useEffect(() => {
    analyticsFilterRef.current = analyticsFilterState;
  }, [analyticsFilterState]);

  const resetAnalyticsFilterAndSync = () => {
    const resetFilter = { period: 'all', year: null, month: null };
    analyticsFilterRef.current = resetFilter;
    setAnalyticsFilterState(resetFilter);
    setAnalyticsSyncState({ status: 'idle', error: null });
    analyticsRequestSeqRef.current += 1;
    lifetimeRequestSeqRef.current += 1;
    lifetimeAcceptedSeqRef.current = lifetimeRequestSeqRef.current;
  };

  useEffect(() => {
    if (prevAnalyticsTokenRef.current === token) return;
    prevAnalyticsTokenRef.current = token;
    resetAnalyticsFilterAndSync();
  }, [token]);

  useEffect(() => {
    if (['home', 'dishes', 'categories', 'combos'].includes(activeTab)) {
      lifetimeRetryCountRef.current = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'analytics' || !token) return undefined;
    const effectToken = token;
    const effectSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || '';
    const effectTenantKey = activeTenantKeyRef.current || `${effectToken}_${effectSlug}`;
    const isAllTimeFilter =
      analyticsFilterState.period === 'all' &&
      !analyticsFilterState.year &&
      !analyticsFilterState.month;

    return startAnalyticsPolling({
      fetchAnalytics: async () => {
        const pollLifetimeSeq = isAllTimeFilter ? ++lifetimeRequestSeqRef.current : null;
        if (isAllTimeFilter) {
          lifetimeInFlightKeyRef.current = effectTenantKey;
        }
        try {
          const data = await fetchAdminAnalytics(
            effectToken,
            analyticsFilterState.period,
            analyticsFilterState.year,
            analyticsFilterState.month
          );
          if (
            pollLifetimeSeq !== null &&
            activeTokenRef.current === effectToken &&
            (!activeTenantKeyRef.current || effectTenantKey === activeTenantKeyRef.current)
          ) {
            if (acceptLifetimeAnalytics(data, pollLifetimeSeq)) {
              lifetimeRetryCountRef.current = 0;
            }
          }
          return data;
        } finally {
          if (isAllTimeFilter && lifetimeInFlightKeyRef.current === effectTenantKey) {
            lifetimeInFlightKeyRef.current = '';
          }
        }
      },
      onSuccess: (data) => {
        setAnalyticsData(data);
        if (
          isAllTimeFilter &&
          effectSlug &&
          analyticsFilterRef.current.period === 'all' &&
          !analyticsFilterRef.current.year &&
          !analyticsFilterRef.current.month &&
          activeTokenRef.current === effectToken &&
          (!activeTenantKeyRef.current || effectTenantKey === activeTenantKeyRef.current)
        ) {
          try {
            localStorage.setItem(`admin_cache_${effectSlug}_analytics`, JSON.stringify(data));
          } catch (_) { }
        }
      },
      onStatusChange: (nextState) => setAnalyticsSyncState(nextState),
      onError: (err) => {
        console.warn('Analytics polling notice:', err);
        if (err?.isUnauthorized && handleDashboardLogout) {
          handleDashboardLogout();
        }
      },
      seqRef: analyticsRequestSeqRef,
      intervalMs: 10000
    });
  }, [activeTab, token, propSlug, analyticsFilterState, analyticsRetryKey]);

  const handleFilterAnalytics = (period = 'all', year = null, month = null) => {
    const nextFilter = { period, year, month };
    analyticsFilterRef.current = nextFilter;
    analyticsRequestSeqRef.current += 1;
    setAnalyticsFilterState(nextFilter);
  };

  useEffect(() => {
    const isAlarmOn =
      settingsForm?.order_alarm_enabled !== false &&
      settingsForm?.order_alarm_enabled !== 0 &&
      settingsForm?.order_alarm_enabled !== '0' &&
      !isEffectiveDeviceMuted;
    orderAlarmEnabledRef.current = isAlarmOn;
    if (!isAlarmOn) {
      stopPendingAlarm();
    } else if (hasPendingOrders && !pendingLoopRef.current) {
      playKitchenChime();
      pendingLoopRef.current = setInterval(() => {
        playKitchenChime();
      }, 2600);
    }
  }, [settingsForm?.order_alarm_enabled, isEffectiveDeviceMuted, hasPendingOrders]);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState(false);
  const toastTimeoutRef = useRef(null);

  const showToast = (msg, duration = 2500) => {
    if (!isMountedRef.current) return;
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToastMessage(msg);
    if (duration > 0) {
      toastTimeoutRef.current = setTimeout(() => {
        if (isMountedRef.current) setToastMessage('');
      }, duration);
    }
  };

  const [newFeedbackCount, setNewFeedbackCount] = useState(0);
  const [feedbackRefreshSeq, setFeedbackRefreshSeq] = useState(0);
  const prevFeedbackIdsRef = useRef(null);

  const pollPrivateFeedback = useCallback(async () => {
    if (!token || !isMountedRef.current) return;
    try {
      const res = await fetch('/api/admin/private-feedback', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.items) || !isMountedRef.current) return;

      const unread = data.items.filter((f) => f.status !== 'resolved');
      setNewFeedbackCount(unread.length);

      const currentIds = new Set(data.items.map((f) => f.id));
      if (prevFeedbackIdsRef.current !== null) {
        const arrived = data.items.filter((f) => f.status !== 'resolved' && !prevFeedbackIdsRef.current.has(f.id));
        if (arrived.length > 0) {
          showToast(`New private feedback received (${arrived[0].rating} / 5)`, 4500);
          setFeedbackRefreshSeq((s) => s + 1);
        }
      }
      prevFeedbackIdsRef.current = currentIds;
    } catch {
      // ignore transient network errors
    }
  }, [token, isAudioReady]);

  useEffect(() => {
    if (!token) {
      prevFeedbackIdsRef.current = null;
      setNewFeedbackCount(0);
      return;
    }
    pollPrivateFeedback();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pollPrivateFeedback();
    }, 20000);
    return () => clearInterval(timer);
  }, [token, pollPrivateFeedback]);

  const getSpaceField = (prefix) => {
    const t = String(prefix || settingsForm.table_prefix || 'table').toLowerCase();
    if (t === 'cabin') return 'total_cabins';
    if (t === 'room') return 'total_rooms';
    if (t === 'vip' || t === 'lounge') return 'total_vip';
    return 'total_tables';
  };

  // Credential Change State
  const [credForm, setCredForm] = useState({ currentPassword: '', newUsername: '', newPassword: '', confirmPassword: '' });
  const [credMsg, setCredMsg] = useState({ text: '', type: '' }); // type: 'success' | 'error'

  // Modals
  const [dishModalData, setDishModalData] = useState(null); // null (closed), 'new', or dish object
  const [catModalData, setCatModalData] = useState(null);
  const [comboLimitModalInfo, setComboLimitModalInfo] = useState(null);

  const handleOpenCreateCombo = () => {
    const currentCount = (combos || []).length;
    const caps = resolveTenantCapabilities(restaurantInfo, settingsForm, subscriptionStatus);
    const maxCombos = Number(caps?.max_combos ?? 9999);
    const planKey = String(settingsForm?.plan_tier || restaurantInfo?.plan_tier || 'pro').toLowerCase();

    if (currentCount >= maxCombos) {
      setComboLimitModalInfo({
        currentCount,
        maxCombos,
        planTier: planKey.toUpperCase()
      });
      return;
    }
    setComboModalData('new');
  };

  const handleAddTable = async (customCount = null, targetPrefix = null) => {
    const latestForm = settingsFormRef.current || settingsForm || {};
    const prefix = targetPrefix || latestForm.table_prefix || 'table';
    const prevPrefix = latestForm.table_prefix || 'table';
    const field = getSpaceField(prefix);
    const spaceInfo = getSpaceConfig(prefix);
    const currentCount = Number(latestForm[field]) || 0;
    const newCount = customCount !== null ? Math.max(0, Number(customCount)) : (currentCount + 1);
    const updatedForm = { ...latestForm, [field]: newCount, table_prefix: prefix };
    settingsFormRef.current = updatedForm;
    setSettingsForm(updatedForm);
    setRestaurantInfo(prev => prev ? ({ ...prev, [field]: newCount, table_prefix: prefix }) : prev);
    setTableNumber(String(Math.max(1, newCount)));
    showToast(`✅ Total ${spaceInfo.plural}: ${newCount}`, 2000);

    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || (restaurantInfo && restaurantInfo.slug) || '';
    const restoreAddCache = () => {
      if (!currentSlug) return;
      try {
        localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, prevPrefix);
        const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed[field] = currentCount;
          parsed.table_prefix = prevPrefix;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        }
      } catch { }
    };
    if (currentSlug) {
      try {
        localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, prefix);
        const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed[field] = newCount;
          parsed.table_prefix = prefix;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        }
      } catch { }
    }

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ [field]: newCount, table_prefix: prefix })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setSettingsForm(prev => {
          const rolled = { ...(prev || {}), [field]: currentCount, table_prefix: prevPrefix };
          settingsFormRef.current = rolled;
          return rolled;
        });
        setRestaurantInfo(prev => prev ? ({ ...prev, [field]: currentCount, table_prefix: prevPrefix }) : prev);
        restoreAddCache();
        alert(errData.message || errData.error || 'Cannot update space count. Plan limit reached or feature locked.');
        return false;
      }
      return true;
    } catch (err) {
      console.error('Failed to add space unit:', err);
      setSettingsForm(prev => {
        const rolled = { ...(prev || {}), [field]: currentCount, table_prefix: prevPrefix };
        settingsFormRef.current = rolled;
        return rolled;
      });
      setRestaurantInfo(prev => prev ? ({ ...prev, [field]: currentCount, table_prefix: prevPrefix }) : prev);
      restoreAddCache();
      return false;
    }
  };

  const handleDeleteTable = async (tableNumToDelete = null, targetPrefix = null) => {
    const latestForm = settingsFormRef.current || settingsForm || {};
    const prefix = targetPrefix || latestForm.table_prefix || 'table';
    const prevPrefix = latestForm.table_prefix || 'table';
    const field = getSpaceField(prefix);
    const spaceInfo = getSpaceConfig(prefix);
    const currentCount = Number(latestForm[field]) || 0;
    if (currentCount <= 0) {
      showToast(`⚠️ No ${spaceInfo.plural.toLowerCase()} to remove!`, 2000);
      return false;
    }
    const targetNum = (tableNumToDelete !== null && tableNumToDelete !== undefined) ? tableNumToDelete : currentCount;

    // 🛡️ Live Order Safety Shield: Check if there is an active/unpaid order on this space
    const activeOrderOnSpace = (orders || []).find(o => {
      const status = String(o.status || '').toLowerCase();
      const isLive = status !== 'completed' && status !== 'cancelled' && status !== 'rejected';
      if (!isLive) return false;

      const tblStr = String(o.table_number || '').trim().toLowerCase();
      const tgtStr = String(targetNum).trim().toLowerCase();

      if (prefix === 'table') {
        return tblStr === tgtStr || tblStr === `table ${tgtStr}` || tblStr === `t-${tgtStr}` || tblStr === `table no. ${tgtStr}`;
      }
      if (prefix === 'cabin') {
        return tblStr === `cabin ${tgtStr}` || tblStr === `cabin no. ${tgtStr}` || (tblStr.includes('cabin') && tblStr.includes(tgtStr));
      }
      if (prefix === 'vip') {
        return tblStr === `lounge ${tgtStr}` || tblStr === `vip lounge ${tgtStr}` || (tblStr.includes('lounge') && tblStr.includes(tgtStr)) || (tblStr.includes('vip') && tblStr.includes(tgtStr));
      }
      if (prefix === 'room') {
        const isRoomOrd = String(o.order_type || '').toLowerCase() === 'room_service' || String(o.space_type || '').toLowerCase() === 'room' || (resolveBusinessProfile(latestForm).service_model === 'hotel' && String(o.space_type || '').toLowerCase() !== 'table');
        const matchesRoomNum = (numStr) => (
          tblStr === `room ${numStr}` ||
          tblStr === `room no. ${numStr}` ||
          tblStr === `room #${numStr}` ||
          (isRoomOrd && tblStr === numStr)
        );
        return matchesRoomNum(tgtStr) || (String(targetNum) !== String(currentCount) && matchesRoomNum(String(currentCount).toLowerCase()));
      }
      return tblStr === tgtStr;
    });

    if (activeOrderOnSpace) {
      alert(`⚠️ Cannot delete ${spaceInfo.singular} ${targetNum}!\n\nActive ${formatOrderLabel(activeOrderOnSpace)} is currently in progress (${(activeOrderOnSpace.status || 'ACTIVE').toUpperCase()}).\nPlease settle the bill or complete/cancel the order before removing this space.`);
      return false;
    }

    const newCount = Math.max(0, currentCount - 1);
    const prevInactive = latestForm.inactive_spaces || '';
    const keyToRemove = `${prefix}:${targetNum}`.toLowerCase();
    const numOnlyToRemove = String(targetNum).trim().toLowerCase();
    const nextInactive = String(prevInactive)
      .split(',')
      .map(k => k.trim())
      .filter(Boolean)
      .filter(k => {
        const kl = k.toLowerCase();
        if (kl === keyToRemove) return false;
        if (prefix === 'table' && kl === numOnlyToRemove) return false;
        return true;
      })
      .join(',');

    const updatedForm = { ...latestForm, [field]: newCount, table_prefix: prefix, inactive_spaces: nextInactive };
    settingsFormRef.current = updatedForm;
    setSettingsForm(updatedForm);
    setRestaurantInfo(prev => prev ? ({ ...prev, [field]: newCount, table_prefix: prefix, inactive_spaces: nextInactive }) : prev);
    setTableNumber(String(Math.max(1, Math.min(Number(tableNumber || 1), newCount))));
    showToast(`🗑️ ${spaceInfo.singular} ${targetNum} removed. Total: ${newCount}`, 2000);

    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || (restaurantInfo && restaurantInfo.slug) || '';
    const restoreDeleteCache = () => {
      if (!currentSlug) return;
      try {
        localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, prevPrefix);
        const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed[field] = currentCount;
          parsed.table_prefix = prevPrefix;
          parsed.inactive_spaces = prevInactive;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        }
      } catch { }
    };
    if (currentSlug) {
      try {
        localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, prefix);
        const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed[field] = newCount;
          parsed.table_prefix = prefix;
          parsed.inactive_spaces = nextInactive;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        }
      } catch { }
    }

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ [field]: newCount, table_prefix: prefix, inactive_spaces: nextInactive })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setSettingsForm(prev => {
          const rolled = { ...(prev || {}), [field]: currentCount, table_prefix: prevPrefix, inactive_spaces: prevInactive };
          settingsFormRef.current = rolled;
          return rolled;
        });
        setRestaurantInfo(prev => prev ? ({ ...prev, [field]: currentCount, table_prefix: prevPrefix, inactive_spaces: prevInactive }) : prev);
        restoreDeleteCache();
        alert(errData.message || errData.error || 'Cannot remove space while active orders exist or server rejected request.');
        return false;
      }
      return true;
    } catch (err) {
      console.error('Failed to delete space unit:', err);
      setSettingsForm(prev => {
        const rolled = { ...(prev || {}), [field]: currentCount, table_prefix: prevPrefix, inactive_spaces: prevInactive };
        settingsFormRef.current = rolled;
        return rolled;
      });
      setRestaurantInfo(prev => prev ? ({ ...prev, [field]: currentCount, table_prefix: prevPrefix, inactive_spaces: prevInactive }) : prev);
      restoreDeleteCache();
      return false;
    }
  };

  // ⏸️ / 🟢 Toggle Space Active / Paused State
  const handleToggleSpaceActive = async (spaceKey) => {
    if (!spaceKey) return;
    const latestForm = settingsFormRef.current || settingsForm || {};
    const prevInactiveStr = latestForm.inactive_spaces || '';
    const keyLower = String(spaceKey).trim().toLowerCase();
    const currentInactive = String(prevInactiveStr).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const isNowActive = currentInactive.includes(keyLower);
    const nextInactiveList = isNowActive
      ? currentInactive.filter(k => k !== keyLower)
      : [...currentInactive, keyLower];
    const nextInactiveStr = nextInactiveList.join(',');

    const nextForm = { ...latestForm, inactive_spaces: nextInactiveStr };
    settingsFormRef.current = nextForm;
    setSettingsForm(nextForm);
    setRestaurantInfo(prev => prev ? ({ ...prev, inactive_spaces: nextInactiveStr }) : prev);

    showToast(isNowActive ? `🟢 ${spaceKey} is now Active (Online)` : `⏸️ ${spaceKey} is now Paused (Offline)`, 2500);

    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || (restaurantInfo && restaurantInfo.slug) || '';
    const writeInactiveCache = (valStr) => {
      if (!currentSlug) return;
      try {
        const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
        if (cached) {
          const parsed = JSON.parse(cached);
          parsed.inactive_spaces = valStr;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        }
      } catch { }
    };
    writeInactiveCache(nextInactiveStr);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ inactive_spaces: nextInactiveStr })
      });
      if (!res.ok) {
        setSettingsForm(prev => {
          const rolled = { ...(prev || {}), inactive_spaces: prevInactiveStr };
          settingsFormRef.current = rolled;
          return rolled;
        });
        setRestaurantInfo(prev => prev ? ({ ...prev, inactive_spaces: prevInactiveStr }) : prev);
        writeInactiveCache(prevInactiveStr);
        showToast('❌ Failed to update space status on server.', 2500);
      }
    } catch (err) {
      console.error('Failed to toggle space status:', err);
      setSettingsForm(prev => {
        const rolled = { ...(prev || {}), inactive_spaces: prevInactiveStr };
        settingsFormRef.current = rolled;
        return rolled;
      });
      setRestaurantInfo(prev => prev ? ({ ...prev, inactive_spaces: prevInactiveStr }) : prev);
      writeInactiveCache(prevInactiveStr);
    }
  };

  const loadData = async (silent = false) => {
    const requestId = ++activeRequestIdRef.current;
    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || (restaurantInfo && restaurantInfo.slug) || '';
    const requestTenantKey = `${token}_${currentSlug}`;

    if (!silent && dishes.length === 0) {
      setLoading(true);
    }
    try {
      const isAnalyticsTabActive = activeTabRef.current === 'analytics';
      const loadAnalyticsSeq = isAnalyticsTabActive ? null : ++analyticsRequestSeqRef.current;
      const loadLifetimeSeq = isAnalyticsTabActive ? null : ++lifetimeRequestSeqRef.current;
      if (!isAnalyticsTabActive) {
        lifetimeInFlightKeyRef.current = requestTenantKey;
      }
      const infoPromise = fetchRestaurantInfo({ token, slug: currentSlug })
        .catch((err) => { console.warn('[MENU] fetchRestaurantInfo notice:', err); return null; });
      const subStatusPromise = fetchAdminSubscriptionStatus(token)
        .then(r => (r && r.ok ? r.data : null))
        .catch(() => null);
      const catPromise = fetchCategories({ adminView: true, token, slug: currentSlug }).catch(() => null);
      const dishPromise = fetchDishes({ adminView: true, token, slug: currentSlug }).catch(() => null);
      const comboPromise = fetchAdminCombos(token).catch(() => null);
      const analyticsPromise = (isAnalyticsTabActive || isSubBlockedForEffects)
        ? Promise.resolve(undefined)
        : fetchAdminAnalytics(token, 'all').catch(() => null);

      const [infoData, subStatusData] = await Promise.all([infoPromise, subStatusPromise]);

      // Apply authoritative tenant identity & subscription state as soon as metadata resolves (never block UI on heavy analytics)
      if (requestId !== activeRequestIdRef.current || (activeTenantKeyRef.current && requestTenantKey !== activeTenantKeyRef.current)) {
        return;
      }

      if (infoData) {
        const syncedInfoData = (
          subStatusData?.permissions?.seat_assistance_enabled !== undefined &&
          (infoData.seat_assistance_override === undefined || infoData.seat_assistance_override === null)
        )
          ? {
            ...infoData,
            seat_assistance_enabled: subStatusData.permissions.seat_assistance_enabled,
            permissions: { ...(infoData.permissions || {}), seat_assistance_enabled: subStatusData.permissions.seat_assistance_enabled }
          }
          : infoData;
        setRestaurantInfo(syncedInfoData);
        setSettingsForm(buildAdminSettingsForm(syncedInfoData, currentSlug));
        if (currentSlug) localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(syncedInfoData));
      } else {
        setRestaurantInfo(currentSlug ? getInitialAdminState('info', null) : null);
      }

      setSubscriptionStatus(subStatusData || null);
      if (currentSlug && subStatusData) {
        localStorage.setItem(`admin_cache_${currentSlug}_subscription_status`, JSON.stringify(subStatusData));
      }
      setInitialBootstrapPending(false);

      let [catData, dishData, comboData, analyticsResp] = await Promise.all([
        catPromise,
        dishPromise,
        comboPromise,
        analyticsPromise
      ]);
      if (lifetimeInFlightKeyRef.current === requestTenantKey) {
        lifetimeInFlightKeyRef.current = '';
      }

      // Guard: Late response from an earlier tenant request or superseded request must not overwrite current state
      if (requestId !== activeRequestIdRef.current || (activeTenantKeyRef.current && requestTenantKey !== activeTenantKeyRef.current)) {
        return;
      }

      const safeCats = Array.isArray(catData) ? catData : categories;
      const safeDishes = Array.isArray(dishData) ? dishData : dishes;

      console.log('[MENU] requested slug:', currentSlug || '(authenticated tenant)');
      console.log('[MENU] resolved restaurant id:', infoData ? infoData.id : 'none');
      console.log('[MENU] API dishes count:', safeDishes.length);
      console.log('[MENU] API categories count:', safeCats.length);
      console.log('[MENU] final dishes count:', safeDishes.length);

      if (Array.isArray(catData)) setCategories(catData);
      if (Array.isArray(dishData)) setDishes(dishData);
      if (Array.isArray(comboData)) setCombos(comboData);

      const shouldApplyLoadAnalytics =
        loadAnalyticsSeq !== null &&
        activeTabRef.current !== 'analytics' &&
        analyticsFilterRef.current.period === 'all' &&
        !analyticsFilterRef.current.year &&
        loadAnalyticsSeq === analyticsRequestSeqRef.current;

      if (currentSlug) {
        if (Array.isArray(catData)) localStorage.setItem(`admin_cache_${currentSlug}_categories`, JSON.stringify(catData));
        if (Array.isArray(dishData)) localStorage.setItem(`admin_cache_${currentSlug}_dishes`, JSON.stringify(dishData));
        if (Array.isArray(comboData)) localStorage.setItem(`admin_cache_${currentSlug}_combos`, JSON.stringify(comboData));
        if (shouldApplyLoadAnalytics && analyticsResp) {
          localStorage.setItem(`admin_cache_${currentSlug}_analytics`, JSON.stringify(analyticsResp));
        }
      }

      if (analyticsResp) {
        lifetimeRetryCountRef.current = 0;
        acceptLifetimeAnalytics(analyticsResp, loadLifetimeSeq);
      } else if (analyticsResp === null && !isAnalyticsTabActive) {
        const needsHomeLifetime = ['home', 'dishes', 'categories', 'combos'].includes(activeTabRef.current);
        const hasExistingLifetime = Boolean(
          lifetimeAnalyticsData && (!lifetimeAnalyticsData.selected_period || lifetimeAnalyticsData.selected_period === 'all')
        );
        if (needsHomeLifetime && !hasExistingLifetime && lifetimeRetryCountRef.current < 2) {
          lifetimeRetryCountRef.current += 1;
          if (lifetimeRetryTimerRef.current) clearTimeout(lifetimeRetryTimerRef.current);
          lifetimeRetryTimerRef.current = setTimeout(() => {
            if (isMountedRef.current && activeTokenRef.current === token) {
              setLifetimeRetryTick(t => t + 1);
            }
          }, 1200 * lifetimeRetryCountRef.current);
        }
      }
      if (shouldApplyLoadAnalytics) {
        setAnalyticsData(analyticsResp || null);
      }
    } catch (err) {
      console.error('Error loading admin dashboard data:', err);
    } finally {
      if (requestId === activeRequestIdRef.current) {
        setLoading(false);
        setInitialBootstrapPending(false);
      }
    }
  };

  // Sync active luxury brand theme with document attribute
  useEffect(() => {
    const currentTheme = settingsForm?.theme_color || restaurantInfo?.theme_color || 'gold';
    document.documentElement.setAttribute('data-theme', resolveTheme(currentTheme).key);
  }, [settingsForm?.theme_color, restaurantInfo?.theme_color]);

  useEffect(() => {
    if (!token) {
      if (onLogout) onLogout();
      return;
    }

    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || '';
    const currentTenantKey = `${token}_${currentSlug}`;
    const isTenantSwitch = activeTenantKeyRef.current !== '' && activeTenantKeyRef.current !== currentTenantKey;
    activeTokenRef.current = token;
    activeTenantKeyRef.current = currentTenantKey;

    if (isTenantSwitch) {
      // Promptly clear previous tenant in-memory state before loading new tenant
      const nextCachedInfo = currentSlug ? getInitialAdminState('info', null) : null;
      const nextCachedSub = currentSlug ? getInitialAdminState('subscription_status', null) : null;
      setInitialBootstrapPending(!(Boolean(nextCachedInfo?.id) && Boolean(nextCachedSub)));
      setRestaurantInfo(nextCachedInfo);
      setCategories(currentSlug ? getInitialAdminState('categories', []) : []);
      setDishes(currentSlug ? getInitialAdminState('dishes', []) : []);
      setCombos(currentSlug ? getInitialAdminState('combos', []) : []);
      setOrders(currentSlug ? getInitialAdminState('orders', []) : []);
      setServiceRequests([]);
      setBillOrderModal(null);
      prevServiceReqIdsRef.current = new Set();
      isInitialServiceReqFetchRef.current = true;
      serviceRequestsTenantKeyRef.current = currentTenantKey;
      prevPendingCountRef.current = 0;
      seenActiveOrderIdsRef.current = null;
      setPrevPendingCount(0);
      ordersRequestSeqRef.current += 1;
      serviceReqSeqRef.current += 1;
      setAnalyticsData(currentSlug ? getInitialAdminState('analytics', null) : null);
      resetAnalyticsFilterAndSync();
      lifetimeInFlightKeyRef.current = '';
      lifetimeRetryCountRef.current = 0;
      if (lifetimeRetryTimerRef.current) {
        clearTimeout(lifetimeRetryTimerRef.current);
        lifetimeRetryTimerRef.current = null;
      }
      notifiedPreparedIdsRef.current = new Set();
      hasSyncedOrdersOnceRef.current = false;
      pendingUpdatesRef.current.clear();
      statusUpdateSeqRef.current.clear();
      isSettlingOrderRef.current = false;
      setAcceptRoutingModal(null);
      setIsSettlingOrder(false);
      setSettleModalError('');
      setShowModalUpiQr(false);
      setIncomingOrderAlert(null);
      if (incomingOrderTimerRef.current) {
        clearTimeout(incomingOrderTimerRef.current);
        incomingOrderTimerRef.current = null;
      }
      lastAcceptedOrdersRef.current = [];
      lastOrdersSignatureRef.current = '';
      lastServiceReqSigRef.current = '';
      setLifetimeAnalyticsData(currentSlug ? getInitialAdminState('analytics', null) : null);
      setSubscriptionStatus(nextCachedSub);
      setSettingsForm(buildAdminSettingsForm(nextCachedInfo, currentSlug));
    } else if (!serviceRequestsTenantKeyRef.current) {
      serviceRequestsTenantKeyRef.current = currentTenantKey;
    }

    loadData();
    fetchAnnouncements().then(data => {
      if (Array.isArray(data)) { setAnnouncements(data); try { localStorage.setItem('touchqr_cached_announcements', JSON.stringify(data)); } catch { } }
    }).catch(() => { });
  }, [token, propSlug]);

  // Real-time Admin SSE + BroadcastChannel + Focus + Fast Sequential Polling
  useEffect(() => {
    if (!token || isSubBlockedForEffects) return undefined;
    ordersRequestSeqRef.current += 1;
    serviceReqSeqRef.current += 1;
    lastOrdersSignatureRef.current = '';
    lastServiceReqSigRef.current = '';

    let cancelled = false;
    let ordersTimerId = null;
    let serviceReqTimerId = null;
    let streamReconnectTimer = null;
    let hasLiveStream = false;
    let disableStreamReconnect = false;
    let isPollingOrders = false;
    let ordersSyncQueued = false;
    let sseReconnectAttempt = 0;
    const streamAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

    const triggerImmediateSync = () => {
      if (cancelled) return;
      if (ordersTimerId) {
        clearTimeout(ordersTimerId);
        ordersTimerId = null;
      }
      if (isPollingOrders) {
        ordersSyncQueued = true;
        return;
      }
      void pollOrders();
    };

    const pollOrders = async () => {
      if (cancelled || isPollingOrders) return;
      if (typeof document !== 'undefined' && document.hidden) {
        ordersTimerId = setTimeout(pollOrders, 7000);
        return;
      }
      isPollingOrders = true;
      try {
        do {
          ordersSyncQueued = false;
          await fetchOrdersOnly();
        } while (!cancelled && ordersSyncQueued);
      } finally {
        isPollingOrders = false;
      }
      if (!cancelled) {
        const delayMs = hasLiveStream ? 4000 : 7000;
        ordersTimerId = setTimeout(pollOrders, delayMs);
      }
    };

    const pollServiceRequests = async () => {
      if (cancelled) return;
      if (typeof document === 'undefined' || !document.hidden) {
        await fetchServiceRequestsOnly();
      }
      if (!cancelled) {
        const srDelayMs = hasLiveStream ? 5000 : 9000;
        serviceReqTimerId = setTimeout(pollServiceRequests, srDelayMs);
      }
    };

    const connectOrderStream = async () => {
      if (cancelled || typeof fetch !== 'function' || !streamAbort) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        streamReconnectTimer = setTimeout(() => {
          if (!cancelled && !disableStreamReconnect) void connectOrderStream();
        }, 5000);
        return;
      }
      try {
        const res = await fetch('/api/admin/orders/stream', {
          headers: { Authorization: `Bearer ${token}` },
          signal: streamAbort.signal,
          cache: 'no-store'
        });
        if (cancelled) return;
        if (res?.status === 401) {
          disableStreamReconnect = true;
          hasLiveStream = false;
          if (onLogout && isMountedRef.current && activeTokenRef.current === token) {
            handleDashboardLogout(token);
          }
          return;
        }
        if (res?.status === 400 || res?.status === 403 || res?.status === 404) {
          disableStreamReconnect = true;
          hasLiveStream = false;
          if (res?.status === 403) {
            cancelled = true;
            if (ordersTimerId) clearTimeout(ordersTimerId);
            if (serviceReqTimerId) clearTimeout(serviceReqTimerId);
          }
          return;
        }
        const streamCt = String(res?.headers?.get?.('content-type') || '').toLowerCase();
        if (res?.ok && streamCt && !streamCt.includes('text/event-stream')) {
          disableStreamReconnect = true;
          hasLiveStream = false;
          return;
        }
        if (!res?.ok || !res.body || typeof res.body.getReader !== 'function') {
          hasLiveStream = false;
          sseReconnectAttempt = Math.min(4, sseReconnectAttempt + 1);
          return;
        }
        hasLiveStream = true;
        sseReconnectAttempt = 0;
        const reader = res.body.getReader();
        const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
        let buffer = '';
        let hitEof = false;
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) {
            hitEof = true;
            break;
          }
          if (!decoder || !value) continue;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() || '';
          for (const frame of frames) {
            if (frame.includes('event: serverless_mode')) {
              disableStreamReconnect = true;
              hasLiveStream = false;
            } else if (frame.includes('event: order_update')) {
              if (frame.includes('"service_request')) {
                void fetchServiceRequestsOnly();
              } else {
                triggerImmediateSync();
              }
            }
          }
          if (disableStreamReconnect) break;
        }
        if (hitEof && !disableStreamReconnect) {
          sseReconnectAttempt = Math.min(4, sseReconnectAttempt + 1);
        }
      } catch (_) {
        sseReconnectAttempt = Math.min(4, sseReconnectAttempt + 1);
      } finally {
        hasLiveStream = false;
        if (!cancelled && !disableStreamReconnect) {
          const backoffMs = Math.min(30000, 3000 * Math.pow(2, sseReconnectAttempt));
          streamReconnectTimer = setTimeout(() => {
            if (!cancelled && !disableStreamReconnect) void connectOrderStream();
          }, backoffMs);
        }
      }
    };

    let bcChannel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bcChannel = new BroadcastChannel('touchqr_live_orders');
        bcChannel.onmessage = (event) => {
          const msg = event?.data;
          if (!msg) return;
          if (msg.type === 'order_created' || msg.type === 'order_update') {
            triggerImmediateSync();
          }
        };
      }
    } catch (_) { }

    const handleWakeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      triggerImmediateSync();
      void fetchServiceRequestsOnly();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWakeSync);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleWakeSync);
    }

    void pollOrders();
    void pollServiceRequests();
    void connectOrderStream();
    return () => {
      cancelled = true;
      if (ordersTimerId) clearTimeout(ordersTimerId);
      if (serviceReqTimerId) clearTimeout(serviceReqTimerId);
      if (streamReconnectTimer) clearTimeout(streamReconnectTimer);
      try { streamAbort?.abort(); } catch (_) { }
      try { if (bcChannel) bcChannel.close(); } catch (_) { }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', handleWakeSync);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleWakeSync);
      }
    };
  }, [token, propSlug, isSubBlockedForEffects]);

  // Keep Home dashboard analytics synchronized live while on Home tab
  useEffect(() => {
    if (activeTab !== 'home' || !token || isSubBlockedForEffects) return undefined;
    const effectToken = token;
    const effectSlug = propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || '';
    const effectTenantKey = activeTenantKeyRef.current || `${effectToken}_${effectSlug}`;
    const homeSeqRef = { current: lifetimeRequestSeqRef.current };

    return startAnalyticsPolling({
      fetchAnalytics: async () => {
        const data = await fetchAdminAnalytics(effectToken, 'all');
        return data;
      },
      onSuccess: (data) => {
        if (!isMountedRef.current || activeTokenRef.current !== effectToken) return;
        if (activeTenantKeyRef.current && activeTenantKeyRef.current !== effectTenantKey) return;
        acceptLifetimeAnalytics(data, ++lifetimeRequestSeqRef.current);
      },
      seqRef: homeSeqRef,
      intervalMs: 15000
    });
  }, [activeTab, token, propSlug, lifetimeRetryTick, isSubBlockedForEffects]);

  // Fetch tenant-scoped lifetime analytics whenever Home or Menu needs it and no lifetime snapshot is available (with bounded retry)
  useEffect(() => {
    const needsLifetime = activeTab === 'home' || ['dishes', 'categories', 'combos'].includes(activeTab);
    if (!needsLifetime || !token || isSubBlockedForEffects) return undefined;
    const hasValidLifetime = Boolean(
      lifetimeAnalyticsData &&
      (!lifetimeAnalyticsData.selected_period || lifetimeAnalyticsData.selected_period === 'all')
    );
    if (hasValidLifetime) return undefined;

    const currentSlug = propSlug || safeStorageGet('touchqr_admin_slug', '', 'local') || (restaurantInfo && restaurantInfo.slug) || '';
    const requestTenantKey = `${token}_${currentSlug}`;
    if (lifetimeInFlightKeyRef.current === requestTenantKey) return undefined;

    lifetimeInFlightKeyRef.current = requestTenantKey;
    const reqToken = token;
    const reqSeq = ++lifetimeRequestSeqRef.current;

    fetchAdminAnalytics(reqToken, 'all')
      .then((data) => {
        const isCurrentTenant = !activeTenantKeyRef.current || activeTenantKeyRef.current === requestTenantKey;
        if (!isMountedRef.current || activeTokenRef.current !== reqToken || !isCurrentTenant) return;
        lifetimeRetryCountRef.current = 0;
        acceptLifetimeAnalytics(data, reqSeq);
      })
      .catch(() => {
        const isCurrentTenant = !activeTenantKeyRef.current || activeTenantKeyRef.current === requestTenantKey;
        if (isMountedRef.current && activeTokenRef.current === reqToken && isCurrentTenant && lifetimeRetryCountRef.current < 2) {
          lifetimeRetryCountRef.current += 1;
          if (lifetimeRetryTimerRef.current) clearTimeout(lifetimeRetryTimerRef.current);
          lifetimeRetryTimerRef.current = setTimeout(() => {
            if (isMountedRef.current && activeTokenRef.current === reqToken) {
              setLifetimeRetryTick(t => t + 1);
            }
          }, 1200 * lifetimeRetryCountRef.current);
        }
      })
      .finally(() => {
        if (lifetimeInFlightKeyRef.current === requestTenantKey) {
          lifetimeInFlightKeyRef.current = '';
        }
      });

    return () => {
      if (lifetimeRetryTimerRef.current) {
        clearTimeout(lifetimeRetryTimerRef.current);
        lifetimeRetryTimerRef.current = null;
      }
    };
  }, [activeTab, token, propSlug, lifetimeRetryTick]);

  // 📢 Real-Time Platform Broadcast Sync (Cross-Tab BroadcastChannel + Tab Focus + 45s Polling)
  useEffect(() => {
    const refreshAnnouncements = () => {
      fetchAnnouncements().then(data => {
        if (Array.isArray(data)) {
          setAnnouncements(data);
          try { localStorage.setItem('touchqr_cached_announcements', JSON.stringify(data)); } catch { }
        }
      }).catch(() => { });
    };

    const pollTimer = setInterval(refreshAnnouncements, 45000);
    window.addEventListener('focus', refreshAnnouncements);

    let bc = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('touchqr_broadcast_channel');
        bc.onmessage = (event) => {
          if (event.data?.type === 'ANNOUNCEMENTS_UPDATED') {
            refreshAnnouncements();
          }
        };
      }
    } catch { }

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener('focus', refreshAnnouncements);
      if (bc) {
        try { bc.close(); } catch { }
      }
    };
  }, []);

  const handleToggleDish = async (id, nextAvailable, { silent = false } = {}) => {
    try {
      const dish = dishes.find(d => String(d.id) === String(id));
      const currentAvail = dish ? (dish.available !== false && dish.available !== 0 && dish.available !== '0' && dish.available !== 'false' && dish.is_available !== false) : true;
      const isNext = typeof nextAvailable === 'boolean' ? nextAvailable : !currentAvail;

      // Optimistic state update
      setDishes(prev => prev.map(d => String(d.id) === String(id) ? { ...d, available: isNext, is_available: isNext } : d));

      await toggleDishAvailability(id, isNext, token);
    } catch (err) {
      console.error('Failed to update dish availability:', err);
      if (!silent) {
        alert('Failed to update dish availability: ' + (err.message || ''));
        loadData(true);
      } else {
        throw err;
      }
    }
  };

  const handleToggleBadge = async (dish, targetBadge) => {
    const isTarget = (dish.badge || '').toLowerCase().includes(targetBadge.toLowerCase()) ||
      (targetBadge.toLowerCase().includes('must try') && Boolean(dish.must_try));
    const newBadge = isTarget ? '' : targetBadge;
    const newMustTry = newBadge.toLowerCase().includes('must try') ? 1 : 0;

    try {
      // Optimistic state update matching persisted backend field (`badge`)
      setDishes(prev => prev.map(d => String(d.id) === String(dish.id) ? { ...d, badge: newBadge, must_try: newMustTry } : d));

      const res = await fetch(`/api/admin/dishes/${dish.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          badge: newBadge
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || 'Failed to update badge');
    } catch (err) {
      console.error('Badge toggle error:', err);
      alert(err.message || `Failed to update ${targetBadge} badge`);
      loadData(true);
    }
  };

  const handleDeleteDish = async (id, { silent = false } = {}) => {
    try {
      await deleteDish(id, token);
      setDishes(prev => prev.filter(d => String(d.id) !== String(id)));
    } catch (err) {
      if (!silent) {
        alert('Failed to delete dish: ' + (err.message || ''));
      } else {
        throw err;
      }
    }
  };

  const handleDeleteCategory = async (id) => {
    try {
      await deleteCategory(id, token);
      if (String(selectedCatFilter) === String(id)) {
        setSelectedCatFilter('all');
      }
      await loadData(true);
    } catch (err) {
      alert('Failed to delete category: ' + (err.message || ''));
    }
  };

  const isCatActive = (activeVal) => {
    return activeVal === true || activeVal === 1 || activeVal === '1' || activeVal === 'true' || activeVal === undefined;
  };

  const handleToggleCategory = async (catId, nextActive) => {
    try {
      const cat = categories.find(c => String(c.id) === String(catId));
      const currentActive = cat ? isCatActive(cat.active) : true;
      const isNext = typeof nextActive === 'boolean' ? nextActive : !currentActive;

      // Optimistic update
      setCategories(prev => prev.map(c => String(c.id) === String(catId) ? { ...c, active: isNext, is_active: isNext } : c));

      await toggleCategoryActive(catId, isNext, token);
    } catch (err) {
      alert(err.message || 'Failed to update category status');
      loadData(true);
    }
  };

  const handleReorderCategories = async (newOrderedCategories) => {
    try {
      // Optimistic update
      setCategories(newOrderedCategories);

      const payload = newOrderedCategories.map((cat, index) => ({
        id: cat.id,
        sort_order: index
      }));

      await reorderCategories(payload, token);
    } catch (err) {
      console.error('Failed to reorder categories:', err);
      alert('Failed to save category order: ' + (err.message || ''));
      loadData(true);
    }
  };

  const handleDeleteCombo = async (id) => {
    try {
      await deleteCombo(id, token);
      setCombos(prev => prev.filter(c => String(c.id) !== String(id)));
    } catch (err) {
      alert('Failed to delete combo: ' + (err.message || ''));
    }
  };

  const handleToggleComboAvailability = async (id, nextAvailable) => {
    try {
      const combo = combos.find(c => String(c.id) === String(id));
      const currentAvail = combo ? (combo.available !== false && combo.available !== 0 && combo.is_available !== false) : true;
      const isNext = typeof nextAvailable === 'boolean' ? nextAvailable : !currentAvail;

      // Optimistic update
      setCombos(prev => prev.map(c => String(c.id) === String(id) ? { ...c, available: isNext ? 1 : 0, is_available: isNext } : c));

      await toggleComboAvailability(id, isNext, token);
    } catch (err) {
      alert('Failed to update combo availability: ' + (err.message || ''));
      loadData(true);
    }
  };

  const ensureTableCreated = async (numStr) => {
    const num = parseInt(numStr, 10);
    if (isNaN(num) || num <= 0) return;
    const currentCount = (settingsForm.total_tables !== undefined && settingsForm.total_tables !== null) ? Number(settingsForm.total_tables) : 0;
    if (num > currentCount) {
      setSettingsForm(prev => ({ ...prev, total_tables: num }));

      try {
        const res = await fetch('/api/admin/settings', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ total_tables: num })
        });
        if (!res.ok) {
          setSettingsForm(prev => ({ ...prev, total_tables: currentCount }));
          return;
        }
        setToastMessage(`✨ Table ${num} automatically created!`);
        loadData(true);
      } catch (err) {
        console.error('Failed to auto-create table:', err);
        setSettingsForm(prev => ({ ...prev, total_tables: currentCount }));
      }
    }
  };

  const handleUpdateSpaceType = async (newType) => {
    const prevType = settingsForm.table_prefix || restaurantInfo?.table_prefix || 'table';
    const currentSlug = propSlug || localStorage.getItem('touchqr_admin_slug') || (restaurantInfo && restaurantInfo.slug) || '';
    if (currentSlug) {
      localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, newType);
      const cached = localStorage.getItem(`admin_cache_${currentSlug}_info`);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          parsed.table_prefix = newType;
          localStorage.setItem(`admin_cache_${currentSlug}_info`, JSON.stringify(parsed));
        } catch { }
      }
    }

    setSettingsForm(prev => ({ ...prev, table_prefix: newType }));
    setRestaurantInfo(prev => prev ? ({ ...prev, table_prefix: newType }) : prev);
    const spaceInfo = getSpaceConfig(newType);
    showToast(`✅ Switched to ${spaceInfo.singular}!`, 2000);

    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ table_prefix: newType })
      });
      if (!res.ok) {
        setSettingsForm(prev => ({ ...prev, table_prefix: prevType }));
        setRestaurantInfo(prev => prev ? ({ ...prev, table_prefix: prevType }) : prev);
        if (currentSlug) {
          localStorage.setItem(`touchqr_table_prefix_${currentSlug}`, prevType);
        }
      }
    } catch (err) {
      console.error('Failed to update space type:', err);
    }
  };

  // Popup-blocker-free hidden iframe print engine
  const printViaHiddenIframe = (htmlContent, title) => {
    const existingFrame = document.getElementById('touchqr-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'touchqr-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '-9999px';
    iframe.style.width = '800px';
    iframe.style.height = '1000px';
    iframe.style.border = '0';
    iframe.style.zIndex = '-9999';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(htmlContent);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        console.error('Print iframe error, fallback to window:', err);
        const win = window.open('', '_blank');
        if (win) {
          try { win.opener = null; } catch (_) { }
          win.document.open();
          win.document.write(htmlContent);
          win.document.close();
          win.focus();
          setTimeout(() => win.print(), 350);
        }
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 10000);
      }
    };

    setTimeout(triggerPrint, 350);
  };

  const resolveQrBaseOrigin = () => {
    const cleanDomain = (settingsForm.custom_domain_enabled && settingsForm.custom_domain)
      ? String(settingsForm.custom_domain).trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
      : '';
    if (cleanDomain && typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
      return `https://${cleanDomain}`;
    }
    return window.location.origin;
  };

  const handlePrintQR = async (overrideNum, targetPrefix = null) => {
    const activeTableNum = overrideNum || tableNumber || '1';
    const prefix = targetPrefix || settingsForm.table_prefix || restaurantInfo?.table_prefix || 'table';
    const isCinema = prefix === 'cinema_seat' || prefix === 'cinema';
    const isHotel = prefix === 'room';

    if (!isCinema && prefix === 'table') {
      ensureTableCreated(activeTableNum);
    }

    const spaceConfig = getSpaceConfig(prefix);
    const paramName = prefix === 'counter' ? 'counter' : (isCinema ? 'cinema' : (prefix === 'cabin' ? 'cabin' : prefix === 'room' ? 'room' : prefix === 'vip' ? 'vip' : 'table'));
    const liveOrigin = resolveQrBaseOrigin();
    const activeSlug = settingsForm.slug || restaurantInfo?.slug || '';

    let targetUrl = '';
    try {
      const res = await generateQrTokensApi(token, {
        space_type: prefix === 'counter' ? 'counter' : (isCinema ? 'cinema_seat' : paramName),
        space_number: prefix === 'counter' ? 'COUNTER' : activeTableNum
      });
      if (res?.token) {
        targetUrl = `${liveOrigin}${res.relative_url}`;
      }
    } catch (e) {
      console.warn('Server QR token generation notice:', e.message);
    }
    if (!targetUrl) {
      alert('Unable to generate secure signed QR code. Please check server connection.');
      return;
    }

    // Generate native high-resolution black QR code locally (zero CORS, zero lag)
    let qrImgUrl = '';
    try {
      qrImgUrl = await QRCode.toDataURL(targetUrl, {
        width: 900,
        margin: 1,
        errorCorrectionLevel: 'H',
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    } catch (e) {
      alert('Failed to generate local QR image. Please try again.');
      return;
    }

    const currentName = escapeHtml(settingsForm.name || 'Digital Menu');
    const currentTagline = escapeHtml(settingsForm.tagline || (isCinema ? 'In-Seat Food Ordering' : 'Scan QR Code for Digital Menu'));
    const safeAddress = escapeHtml(settingsForm.address || restaurantInfo?.address || '');
    const safePhone = escapeHtml(settingsForm.phone || restaurantInfo?.phone || '');

    let badgeText = '';
    if (prefix === 'counter') {
      badgeText = 'BILLING COUNTER';
    } else if (isCinema) {
      const match = String(activeTableNum).match(/^S(\d+)-([A-Za-z0-9]+)-(\d+)$/i);
      badgeText = match ? `SCREEN ${match[1]} • ROW ${match[2].toUpperCase()} • SEAT ${match[3]}` : `CINEMA SEAT ${activeTableNum}`;
    } else {
      const rawType = prefix.toUpperCase();
      const typeWord = rawType === 'CABIN' ? 'CABIN' : rawType === 'VIP' ? 'VIP LOUNGE' : rawType === 'ROOM' ? 'ROOM' : 'TABLE';
      badgeText = `${typeWord} NO. ${activeTableNum}`;
    }
    const safeBadgeText = escapeHtml(badgeText);

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${currentName} - ${safeBadgeText} QR Standee</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');
            @page {
              size: auto;
              margin: 8mm;
            }
            body {
              margin: 0;
              padding: 24px;
              background-color: #F8FAFC;
              font-family: 'Plus Jakarta Sans', sans-serif;
              display: flex;
              justify-content: center;
              align-items: center;
              min-height: 100vh;
              box-sizing: border-box;
            }
            .standee-card {
              width: 360px;
              background: #FFFFFF;
              border-radius: 26px;
              border: 3.5px solid #D4AF37;
              box-shadow: 0 16px 36px rgba(10,35,21,0.12);
              padding: 28px 22px 20px 22px;
              text-align: center;
              box-sizing: border-box;
              position: relative;
            }
            .inner-frame {
              position: absolute;
              top: 7px;
              left: 7px;
              right: 7px;
              bottom: 7px;
              border: 1.5px solid #E5C07B;
              border-radius: 20px;
              pointer-events: none;
            }
            .table-badge {
              display: inline-block;
              background: #0A2315;
              color: #DFBA67;
              font-size: 0.82rem;
              font-weight: 800;
              padding: 5px 18px;
              border-radius: 20px;
              letter-spacing: 1px;
              margin-bottom: 12px;
              border: 1.5px solid #D4AF37;
            }
            .logo-title {
              font-family: 'Playfair Display', serif;
              font-size: 1.55rem;
              font-weight: 900;
              color: #0A2315;
              margin: 0 0 3px 0;
              line-height: 1.25;
            }
            .gold-divider {
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
              margin: 3px 0 6px 0;
              color: #D4AF37;
              font-size: 0.70rem;
            }
            .subtitle {
              font-size: 0.76rem;
              font-weight: 700;
              color: #15803D;
              margin-bottom: 14px;
            }
            .qr-box {
              background: #FFFFFF;
              padding: 14px;
              border-radius: 18px;
              border: 1.5px solid #E2E8F0;
              display: inline-block;
              margin-bottom: 12px;
              box-shadow: 0 4px 14px rgba(0,0,0,0.06);
              position: relative;
            }
            .scan-pill {
              position: absolute;
              top: -11px;
              left: 50%;
              transform: translateX(-50%);
              background: #0A2315;
              color: #DFBA67;
              font-size: 0.62rem;
              font-weight: 900;
              padding: 2px 10px;
              border-radius: 10px;
              border: 1px solid #D4AF37;
              white-space: nowrap;
            }
            .qr-box img {
              width: 190px;
              height: 190px;
              display: block;
            }
            .instruction-en {
              font-size: 0.88rem;
              font-weight: 800;
              color: #0A2315;
              letter-spacing: 0.4px;
              margin-bottom: 2px;
            }
            .instruction-hi {
              font-size: 0.76rem;
              font-weight: 600;
              color: #64748B;
              margin-bottom: 8px;
            }
            .steps-bar {
              background: #FAF8F5;
              border: 1px solid #EAE5DF;
              border-radius: 10px;
              padding: 5px 8px;
              font-size: 0.66rem;
              font-weight: 800;
              color: #334155;
              margin-bottom: 6px;
            }
            .reassurance {
              font-size: 0.65rem;
              font-weight: 800;
              color: #059669;
              margin-bottom: 8px;
            }
            .footer-info {
              border-top: 1px solid #F1F5F9;
              padding-top: 10px;
              font-size: 0.68rem;
              color: #94A3B8;
              line-height: 1.4;
            }
            @media print {
              body {
                background: none !important;
                padding: 0 !important;
              }
              .standee-card {
                box-shadow: none !important;
                border: 3.5px solid #D4AF37 !important;
                margin: 0 auto !important;
                page-break-inside: avoid;
              }
            }
          </style>
        </head>
        <body>
          <div class="standee-card">
            <div class="inner-frame"></div>
            <div class="table-badge">✦ ${safeBadgeText} ✦</div>
            <h1 class="logo-title">${currentName}</h1>
            <div class="gold-divider">── ◆ ──</div>
            <div class="subtitle">${currentTagline}</div>
            <div class="qr-box">
              <div class="scan-pill">${isCinema ? '📷 SCAN FOR FOOD' : '📷 SCAN TO ORDER'}</div>
              <img src="${qrImgUrl}" alt="${safeBadgeText} QR Code" />
            </div>
            <div class="instruction-en">📱 POINT CAMERA AT QR TO ORDER</div>
            <div class="instruction-hi">कैमरे से स्कैन करें और खाना ऑर्डर करें</div>
            <div class="steps-bar">① Open Camera &nbsp;➔&nbsp; ② Scan QR &nbsp;➔&nbsp; ③ Order Food</div>
            <div class="reassurance">✓ No App Required • ${isCinema ? 'Fast & Direct In-Seat Ordering' : isHotel ? 'Fast & Direct In-Room Service' : 'Fast & Direct Contactless Dining'}</div>
            <div class="footer-info">
              ${safeAddress ? `<div>📍 ${safeAddress}</div>` : ''}
              ${safePhone ? `<div style="font-weight: 700; color: #0A2315;">📞 Phone: ${safePhone}</div>` : ''}
              ${!settingsForm.watermark_removal_enabled ? `<div style="margin-top:4px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:0.62rem;color:#475569;font-weight:700;"><span style="font-style:italic;">Powered by</span>${buildTqMarkSvgHtml({ width: 18, height: 12, withPill: true })}<span style="font-weight:900;"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></span></div>` : ''}
            </div>
          </div>
        </body>
      </html>
    `;

    printViaHiddenIframe(htmlContent, badgeText);
  };

  const handlePrintAllQRs = async (targetPrefix = null, cinemaSeatsList = null) => {
    const prefix = targetPrefix || settingsForm.table_prefix || restaurantInfo?.table_prefix || 'table';
    const isCinema = prefix === 'cinema_seat' || prefix === 'cinema' || (!targetPrefix && resolveBusinessProfile({ ...(restaurantInfo || {}), ...(settingsForm || {}) }).service_model === 'cinema');

    const pausedSpacesSet = new Set(
      String(settingsForm?.inactive_spaces || '')
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    );

    const liveOrigin = resolveQrBaseOrigin();
    const currentName = escapeHtml(settingsForm.name || 'Digital Menu');
    const currentTagline = escapeHtml(settingsForm.tagline || (isCinema ? 'In-Seat Food Ordering' : 'Scan QR Code for Digital Menu'));
    const safeAddr = escapeHtml(settingsForm.address || '');
    const safeTel = escapeHtml(settingsForm.phone || '');
    const activeSlug = settingsForm.slug || restaurantInfo?.slug || '';

    if (isCinema) {
      let activeSeats = Array.isArray(cinemaSeatsList)
        ? cinemaSeatsList.filter(s => {
          if (s.active === false || s.active === 0 || s.active === '0') return false;
          if (s.screen_active === false || s.screen_active === 0 || s.screen_active === '0') return false;
          const seatCode = `S${s.screen_number || '1'}-${s.row_label || 'A'}-${s.seat_number || '1'}`.toLowerCase();
          return !pausedSpacesSet.has(`cinema_seat:${seatCode}`) && !pausedSpacesSet.has(seatCode);
        })
        : [];
      if (activeSeats.length === 0) {
        alert('No cinema seats found to print. Please configure seats first in Setup.');
        return;
      }

      let tokenLookup = {};
      try {
        const batchSpaces = activeSeats.map(seat => {
          const sNum = seat.screen_number || '1';
          const rLabel = seat.row_label || 'A';
          const stNum = seat.seat_number || '1';
          return { space_type: 'cinema_seat', space_number: `S${sNum}-${rLabel}-${stNum}` };
        });
        for (let idx = 0; idx < batchSpaces.length; idx += 150) {
          const chunk = batchSpaces.slice(idx, idx + 150);
          const batchRes = await generateQrTokensApi(token, { spaces: chunk });
          if (batchRes?.items) {
            batchRes.items.forEach(item => {
              if (item.canonical_space_number && item.token) {
                tokenLookup[item.canonical_space_number] = item.token;
              }
            });
          }
        }
      } catch (e) {
        console.warn('Batch cinema QR generation notice:', e.message);
      }

      const missingSeats = activeSeats.filter(seat => {
        const sNum = seat.screen_number || '1';
        const rLabel = seat.row_label || 'A';
        const stNum = seat.seat_number || '1';
        return !tokenLookup[`S${sNum}-${rLabel}-${stNum}`];
      });
      if (missingSeats.length > 0) {
        alert(`Cannot print: secure server signatures are missing for ${missingSeats.length} cinema seat(s). Please retry.`);
        return;
      }

      let qrDataUrls;
      try {
        qrDataUrls = await Promise.all(activeSeats.map(async (seat) => {
          const sNum = seat.screen_number || '1';
          const rLabel = seat.row_label || 'A';
          const stNum = seat.seat_number || '1';
          const seatCode = `S${sNum}-${rLabel}-${stNum}`;
          const qrSig = tokenLookup[seatCode];
          const targetUrl = `${liveOrigin}/${activeSlug}?cinema=${encodeURIComponent(seatCode)}&tkn=${encodeURIComponent(qrSig)}`;
          return await QRCode.toDataURL(targetUrl, { width: 700, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#000000', light: '#FFFFFF' } });
        }));
      } catch (err) {
        alert('Failed to generate local QR images for cinema seats: ' + err.message);
        return;
      }

      let cardsHtml = '';
      activeSeats.forEach((seat, idx) => {
        const sNum = seat.screen_number || '1';
        const rLabel = seat.row_label || 'A';
        const stNum = seat.seat_number || '1';
        const seatCode = `S${sNum}-${rLabel}-${stNum}`;
        const qrImgUrl = qrDataUrls[idx];

        cardsHtml += `
          <div class="standee-card">
            <div class="inner-frame"></div>
            <div class="table-badge">✦ SCREEN ${escapeHtml(sNum)} • ROW ${escapeHtml(rLabel)} • SEAT ${escapeHtml(stNum)} ✦</div>
            <h2 class="logo-title">${currentName}</h2>
            <div class="gold-divider">── ◆ ──</div>
            <div class="subtitle">${currentTagline}</div>
            <div class="qr-box">
              <img src="${qrImgUrl}" alt="Cinema Seat ${escapeHtml(seatCode)} QR Code" />
            </div>
            <div class="instruction-en">📱 POINT CAMERA AT QR TO ORDER</div>
            <div class="instruction-hi">स्कैन करें और सीट पर खाना मंगाएं</div>
            <div class="steps-bar">① Open Camera &nbsp;➔&nbsp; ② Scan QR &nbsp;➔&nbsp; ③ Order Food</div>
            <div class="footer-info">
              ${safeAddr}${safeTel ? ' • Phone: ' + safeTel : ''}
              ${!settingsForm.watermark_removal_enabled ? `<div style="margin-top:4px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:0.65rem;color:#475569;font-weight:700;"><span style="font-style:italic;">Powered by</span>${buildTqMarkSvgHtml({ width: 18, height: 12, withPill: true })}<span style="font-weight:900;"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></span></div>` : ''}
            </div>
          </div>
        `;
      });

      const htmlContent = `
        <!DOCTYPE html>
        <html>
          <head>
            <title>Cinema Seats QR Standees - ${currentName}</title>
            <style>
              @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');
              body { margin: 0; padding: 24px; background-color: #FFFFFF; font-family: 'Plus Jakarta Sans', sans-serif; display: flex; flex-wrap: wrap; gap: 20px; justify-content: center; }
              .standee-card { width: 320px; padding: 26px 18px 20px 18px; border: 3px solid #D4AF37; border-radius: 22px; background: #FFFFFF; text-align: center; box-shadow: 0 6px 20px rgba(10,35,21,0.08); page-break-inside: avoid; margin-bottom: 20px; position: relative; }
              .inner-frame { position: absolute; top: 6px; left: 6px; right: 6px; bottom: 6px; border: 1.5px solid #E5C07B; border-radius: 16px; pointer-events: none; }
              .table-badge { display: inline-block; background: #0A2315; color: #DFBA67; padding: 5px 16px; border-radius: 20px; font-size: 0.80rem; font-weight: 800; border: 1px solid #D4AF37; margin-bottom: 10px; }
              .logo-title { font-family: 'Playfair Display', serif; font-size: 1.25rem; font-weight: 900; color: #0A2315; margin: 0 0 4px 0; }
              .gold-divider { color: #D4AF37; font-size: 0.70rem; margin: 2px 0 6px 0; }
              .subtitle { font-size: 0.72rem; font-weight: 800; color: #15803D; margin-bottom: 12px; }
              .qr-box { background: #FFFFFF; padding: 12px; border-radius: 16px; border: 1px solid #E2E8F0; display: inline-block; margin-bottom: 12px; }
              .qr-box img { width: 170px; height: 170px; display: block; }
              .instruction-en { font-size: 0.82rem; font-weight: 800; color: #0A2315; margin-bottom: 2px; }
              .instruction-hi { font-size: 0.74rem; font-weight: 600; color: #64748B; margin-bottom: 8px; }
              .steps-bar { background: #FAF8F5; border: 1px solid #EAE5DF; border-radius: 10px; padding: 4px 8px; font-size: 0.65rem; font-weight: 800; color: #334155; margin-bottom: 8px; }
              .footer-info { font-size: 0.68rem; color: #94A3B8; border-top: 1px solid #F1F5F9; padding-top: 8px; }
              @media print { body { padding: 0; background: none; } .standee-card { box-shadow: none; page-break-inside: avoid; } }
            </style>
          </head>
          <body>
            ${cardsHtml}
          </body>
        </html>
      `;

      printViaHiddenIframe(htmlContent, 'Cinema Standees');
      return;
    }

    const field = getSpaceField(prefix);
    const spaceConfig = getSpaceConfig(prefix);
    const paramName = prefix === 'cabin' ? 'cabin' : prefix === 'room' ? 'room' : prefix === 'vip' ? 'vip' : 'table';
    const totalCount = Number(settingsForm[field]) || 0;
    if (totalCount === 0) {
      alert(`No ${spaceConfig.plural.toLowerCase()} added yet! Click "+ Add ${spaceConfig.singular}" to create QR standees.`);
      return;
    }

    const tableNumbers = [];
    for (let t = 1; t <= totalCount; t++) {
      const spaceKey = `${paramName}:${t}`.toLowerCase();
      if (pausedSpacesSet.has(spaceKey) || (paramName === 'table' && pausedSpacesSet.has(String(t)))) continue;
      tableNumbers.push(t);
    }
    if (tableNumbers.length === 0) {
      alert(`All ${spaceConfig.plural.toLowerCase()} are currently paused. Reactivate at least one space in QR Standees before printing.`);
      return;
    }

    let tokenLookup = {};
    try {
      const batchSpaces = tableNumbers.map(tNum => ({ space_type: paramName, space_number: String(tNum) }));
      for (let idx = 0; idx < batchSpaces.length; idx += 150) {
        const chunk = batchSpaces.slice(idx, idx + 150);
        const batchRes = await generateQrTokensApi(token, { spaces: chunk });
        if (batchRes?.items) {
          batchRes.items.forEach(item => {
            if (item.canonical_space_number && item.token) {
              tokenLookup[String(item.canonical_space_number)] = item.token;
            }
          });
        }
      }
    } catch (e) {
      console.warn('Batch QR generation notice:', e.message);
    }

    const missingTables = tableNumbers.filter(tNum => !tokenLookup[String(tNum)]);
    if (missingTables.length > 0) {
      alert(`Cannot print: secure server signatures are missing for ${missingTables.length} ${spaceConfig.plural.toLowerCase()}. Please retry.`);
      return;
    }

    let qrDataUrls;
    try {
      qrDataUrls = await Promise.all(tableNumbers.map(async (tNum) => {
        const qrSig = tokenLookup[String(tNum)];
        const targetUrl = `${liveOrigin}/${activeSlug}?${paramName}=${tNum}&tkn=${encodeURIComponent(qrSig)}`;
        return await QRCode.toDataURL(targetUrl, { width: 700, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#000000', light: '#FFFFFF' } });
      }));
    } catch (err) {
      alert('Failed to generate local QR images: ' + err.message);
      return;
    }

    let cardsHtml = '';
    tableNumbers.forEach((tNum, idx) => {
      const qrImgUrl = qrDataUrls[idx];
      cardsHtml += `
        <div class="standee-card">
          <div class="inner-frame"></div>
          <div class="table-badge">✦ ${escapeHtml(spaceConfig.badge)} ${escapeHtml(tNum)} ✦</div>
          <h2 class="logo-title">${currentName}</h2>
          <div class="gold-divider">── ◆ ──</div>
          <div class="subtitle">${currentTagline}</div>
          <div class="qr-box">
            <img src="${qrImgUrl}" alt="${escapeHtml(spaceConfig.singular)} ${escapeHtml(tNum)} QR Code" />
          </div>
          <div class="instruction-en">📱 POINT CAMERA AT QR TO ORDER</div>
          <div class="instruction-hi">कैमरे से स्कैन करें और खाना ऑर्डर करें</div>
          <div class="steps-bar">① Open Camera &nbsp;➔&nbsp; ② Scan QR &nbsp;➔&nbsp; ③ Order Food</div>
          <div class="footer-info">
            ${safeAddr}${safeTel ? ' • Phone: ' + safeTel : ''}
            ${!settingsForm.watermark_removal_enabled ? `<div style="margin-top:4px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:0.65rem;color:#475569;font-weight:700;"><span style="font-style:italic;">Powered by</span>${buildTqMarkSvgHtml({ width: 18, height: 12, withPill: true })}<span style="font-weight:900;"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></span></div>` : ''}
          </div>
        </div>
      `;
    });

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>All ${spaceConfig.plural} QR Standees - ${currentName}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');
            body { margin: 0; padding: 24px; background-color: #FFFFFF; font-family: 'Plus Jakarta Sans', sans-serif; display: flex; flex-wrap: wrap; gap: 20px; justify-content: center; }
            .standee-card { width: 320px; padding: 26px 18px 20px 18px; border: 3px solid #D4AF37; border-radius: 22px; background: #FFFFFF; text-align: center; box-shadow: 0 6px 20px rgba(10,35,21,0.08); page-break-inside: avoid; margin-bottom: 20px; position: relative; }
            .inner-frame { position: absolute; top: 6px; left: 6px; right: 6px; bottom: 6px; border: 1.5px solid #E5C07B; border-radius: 16px; pointer-events: none; }
            .table-badge { display: inline-block; background: #0A2315; color: #DFBA67; padding: 5px 16px; border-radius: 20px; font-size: 0.80rem; font-weight: 800; border: 1px solid #D4AF37; margin-bottom: 10px; }
            .logo-title { font-family: 'Playfair Display', serif; font-size: 1.25rem; font-weight: 900; color: #0A2315; margin: 0 0 4px 0; }
            .gold-divider { color: #D4AF37; font-size: 0.70rem; margin: 2px 0 6px 0; }
            .subtitle { font-size: 0.72rem; font-weight: 800; color: #15803D; margin-bottom: 12px; }
            .qr-box { background: #FFFFFF; padding: 12px; border-radius: 16px; border: 1px solid #E2E8F0; display: inline-block; margin-bottom: 12px; }
            .qr-box img { width: 170px; height: 170px; display: block; }
            .instruction-en { font-size: 0.82rem; font-weight: 800; color: #0A2315; margin-bottom: 2px; }
            .instruction-hi { font-size: 0.74rem; font-weight: 600; color: #64748B; margin-bottom: 8px; }
            .steps-bar { background: #FAF8F5; border: 1px solid #EAE5DF; border-radius: 10px; padding: 4px 8px; font-size: 0.65rem; font-weight: 800; color: #334155; margin-bottom: 8px; }
            .footer-info { font-size: 0.68rem; color: #94A3B8; border-top: 1px solid #F1F5F9; padding-top: 8px; }
            @media print { body { padding: 0; background: none; } .standee-card { box-shadow: none; page-break-inside: avoid; } }
          </style>
        </head>
        <body>
          ${cardsHtml}
        </body>
      </html>
    `;

    printViaHiddenIframe(htmlContent, 'All Standees');
  };

  const saveCatalogEntity = async ({ url, isEdit, payload, fallbackError }) => {
    const res = await fetch(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const rawText = await res.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = {};
    }

    if (!res.ok) {
      throw new Error(data.message || data.error || fallbackError);
    }

    return data;
  };

  const handleSaveDish = async (dishData) => {
    const isEdit = Boolean(dishModalData?.id);
    const url = isEdit ? `/api/admin/dishes/${dishModalData.id}` : '/api/admin/dishes';

    await saveCatalogEntity({
      url,
      isEdit,
      payload: dishData,
      fallbackError: 'Failed to save dish'
    });

    if (search && dishData?.name && !dishData.name.toLowerCase().includes(search.toLowerCase().trim())) {
      setSearch('');
    }
    if (selectedCatFilter !== 'all' && dishData?.category_id && String(dishData.category_id) !== String(selectedCatFilter)) {
      setSelectedCatFilter(String(dishData.category_id));
    }

    await loadData(true);
    setDishModalData(null);
    showToast(`✅ ${dishData?.name || 'Item'} ${isEdit ? 'updated' : 'added to menu'}`, 2600);
  };

  const handleSaveCategory = async (catData) => {
    const isEdit = Boolean(catModalData?.id);
    const url = isEdit ? `/api/admin/categories/${catModalData.id}` : '/api/admin/categories';

    await saveCatalogEntity({
      url,
      isEdit,
      payload: catData,
      fallbackError: 'Failed to save category'
    });

    if (search && catData?.name && !catData.name.toLowerCase().includes(search.toLowerCase().trim())) {
      setSearch('');
    }

    await loadData(true);
    setCatModalData(null);
    showToast(`✅ Category '${catData?.name || ''}' ${isEdit ? 'updated' : 'added'}`, 2600);
  };

  const handleSaveSettings = async (overrideForm = null) => {
    try {
      const payload = (overrideForm && typeof overrideForm === 'object') ? overrideForm : settingsForm;
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update restaurant settings');
      }

      setSettingsSavedMsg(true);
      if (payload.theme_color) {
        document.documentElement.setAttribute('data-theme', resolveTheme(payload.theme_color).key);
      }
      await loadData();
      setTimeout(() => setSettingsSavedMsg(false), 3000);
      return { success: true };
    } catch (err) {
      alert(err.message);
      throw err;
    }
  };

  const handleChangeCredentials = async () => {
    setCredMsg({ text: '', type: '' });

    if (!credForm.currentPassword) {
      setCredMsg({ text: 'Current password is required', type: 'error' });
      return;
    }
    if (!credForm.newUsername && !credForm.newPassword) {
      setCredMsg({ text: 'Enter a new username or new password', type: 'error' });
      return;
    }
    if (credForm.newPassword && credForm.newPassword !== credForm.confirmPassword) {
      setCredMsg({ text: 'New passwords do not match', type: 'error' });
      return;
    }
    if (credForm.newPassword && credForm.newPassword.length < 6) {
      setCredMsg({ text: 'Password must be at least 6 characters', type: 'error' });
      return;
    }

    try {
      const res = await fetch('/api/admin/change-credentials', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          currentPassword: credForm.currentPassword,
          newUsername: credForm.newUsername || undefined,
          newPassword: credForm.newPassword || undefined
        })
      });

      const data = await res.json();

      if (!res.ok) {
        setCredMsg({ text: data.error || 'Failed to update', type: 'error' });
        return;
      }

      // Update token in localStorage and active dashboard state if returned
      if (data.token) {
        localStorage.setItem('touchqr_admin_token', data.token);
        localStorage.setItem('admin_token', data.token);
        if (data.username) {
          localStorage.setItem('touchqr_admin_user', data.username);
          localStorage.setItem('admin_username', data.username);
        }
        if (onTokenUpdated) {
          onTokenUpdated(data.token, data.username);
        }
      }

      setCredMsg({ text: '✅ Credentials updated! Use new login next time.', type: 'success' });
      setCredForm({ currentPassword: '', newUsername: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setCredMsg({ text: 'Network error, please try again', type: 'error' });
    }
  };
  const handleQuickPriceSave = async (dishId, newPrice, newPriceHalf) => {
    try {
      const rawFull = newPrice !== undefined ? newPrice : quickPriceVal.price;
      const pFull = Number(rawFull);
      if (rawFull === '' || rawFull === null || !Number.isFinite(pFull) || pFull < 0) {
        alert('Please enter a valid non-negative price.');
        return;
      }
      const rawHalf = newPriceHalf !== undefined ? newPriceHalf : quickPriceVal.price_half;
      const pHalf = (rawHalf !== undefined && rawHalf !== null && rawHalf !== '') ? Number(rawHalf) : null;
      if (pHalf !== null && (!Number.isFinite(pHalf) || pHalf < 0 || pHalf > pFull)) {
        alert('Half price must be non-negative and cannot exceed the full price.');
        return;
      }
      await updateDishPrice(dishId, pFull, pHalf, token);
      setDishes(prev => prev.map(d => String(d.id) === String(dishId) ? { ...d, price: pFull, price_half: pHalf } : d));
      setEditingPriceId(null);
    } catch (err) {
      alert('Failed to update price: ' + (err.message || ''));
    }
  };

  const safeDishes = Array.isArray(dishes) ? dishes : [];
  const safeCategories = Array.isArray(categories) ? categories : [];
  const mergedRestaurantInfo = useMemo(() => ({
    ...(restaurantInfo || {}),
    ...(settingsForm || {})
  }), [restaurantInfo, settingsForm]);

  const filteredDishes = safeDishes.filter(d => {
    if (!d) return false;
    const nameStr = (d.name || '').toLowerCase();
    const searchStr = (search || '').toLowerCase();
    const matchesSearch = nameStr.includes(searchStr) ||
      (d.name_hi && String(d.name_hi).toLowerCase().includes(searchStr));
    const matchesCategory = selectedCatFilter === 'all' || String(d.category_id) === String(selectedCatFilter);
    return matchesSearch && matchesCategory;
  });

  const totalTablesCount = Number(settingsForm.total_tables) || 0;

  const isSuspended = Boolean(
    restaurantInfo?.active === false ||
    restaurantInfo?.active === 0 ||
    restaurantInfo?.active === '0' ||
    restaurantInfo?.active === 'false' ||
    String(subscriptionStatus?.status || '').toLowerCase() === 'suspended'
  );
  const isComplimentaryActive = Boolean(
    subscriptionStatus
      ? (subscriptionStatus.is_complimentary || subscriptionStatus.is_vip) && !isSuspended
      : tenantCaps?.is_complimentary && !isSuspended
  );
  const effectiveSubStatusStr = String(subscriptionStatus?.status || restaurantInfo?.subscription_status || '').toLowerCase();
  const isTrial = Boolean(
    !isComplimentaryActive &&
    (effectiveSubStatusStr === 'trialing' ||
      String(subscriptionStatus?.subscription_type || restaurantInfo?.subscription_type || '').toUpperCase() === 'TRIAL')
  );
  const effectiveExpiryStr = (subscriptionStatus?.access_until && subscriptionStatus.access_until !== 'Lifetime')
    ? subscriptionStatus.access_until
    : (subscriptionStatus?.current_period_end || subscriptionStatus?.trial_ends_at || restaurantInfo?.plan_expires_at);
  const daysLeft = getDaysRemaining(effectiveExpiryStr);
  const hasResolvedTenant = Boolean(restaurantInfo?.id || subscriptionStatus);
  const isExpired = hasResolvedTenant && (isSuspended || (
    subscriptionStatus && subscriptionStatus.billing_required !== undefined
      ? Boolean(subscriptionStatus.billing_required)
      : (!isComplimentaryActive && daysLeft !== null && daysLeft <= 0)
  ));
  const isAnalyticsEnabled = true;
  const hasLiveOrders = Array.isArray(orders) && orders.length > 0;
  const isDirectOrderingRestoActive = (
    restaurantInfo?.direct_ordering_enabled === 1 ||
    restaurantInfo?.direct_ordering_enabled === true ||
    restaurantInfo?.direct_ordering_enabled === '1' ||
    settingsForm?.direct_ordering_enabled === 1 ||
    settingsForm?.direct_ordering_enabled === true ||
    settingsForm?.direct_ordering_enabled === '1'
  );
  const isDirectOrderingEnabled = Boolean(
    tenantCaps.direct_ordering_enabled ||
    isDirectOrderingRestoActive ||
    hasLiveOrders
  );

  // Neutral Business-Agnostic Initial Skeleton Gate (prevents 1-2s flash of restaurant fallback UI before tenant metadata & plan resolve)
  if (initialBootstrapPending || (!restaurantInfo && loading)) {
    return (
      <div
        className="adm-app-shell-root"
        data-testid="admin-loading-skeleton"
        aria-label="Loading Business Workspace"
        style={{ minHeight: '100vh', background: '#F8FAFC', margin: 0, padding: 0 }}
      >
        <style>{`
          @media (max-width: 900px) {
            .adm-app-shell-root { padding-bottom: 70px !important; }
            .adm-desktop-sidebar { display: none !important; }
          }
          @media (min-width: 901px) {
            .adm-app-shell-root { padding-bottom: 0 !important; }
            .adm-desktop-sidebar { display: block !important; }
          }
        `}</style>
        {isImpersonating && (
          <div
            data-testid="impersonation-safety-banner"
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 999999,
              background: 'linear-gradient(90deg, #78350F 0%, #92400E 100%)',
              color: '#FEF3C7',
              padding: '10px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              boxShadow: '0 4px 20px rgba(0,0,0,0.35)',
              borderBottom: '3px solid #F59E0B'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '1.4rem' }}>⚠️</span>
              <div>
                <div style={{ fontWeight: 900, fontSize: '0.95rem', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>You are impersonating:</span>
                  <span style={{ color: '#FDE68A', textDecoration: 'underline', fontWeight: 900 }}>
                    {impersonatedRestoName || 'Business Outlet'}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#FCD34D', fontWeight: 600 }}>
                  Super Admin access is active for this tenant.
                </div>
              </div>
            </div>
            <button
              onClick={handleExitImpersonation}
              style={{
                background: '#F59E0B',
                color: '#1E293B',
                border: 'none',
                borderRadius: '8px',
                padding: '7px 16px',
                fontWeight: 900,
                fontSize: '0.84rem',
                cursor: 'pointer'
              }}
            >
              ↩️ Exit Impersonation
            </button>
          </div>
        )}
        <div className="adm-dashboard-shell" style={{ display: 'flex', width: '100%', minHeight: '100vh', background: '#F6F7F8' }}>
          <div className="adm-desktop-sidebar" style={{ width: '248px', flexShrink: 0, background: '#FFFFFF', borderRight: '1px solid #E6E8EB', padding: '20px 16px', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '26px' }}>
              <div className="tq-skeleton" style={{ width: '36px', height: '36px', borderRadius: '10px' }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div className="tq-skeleton" style={{ height: '13px', width: '78%' }} />
                <div className="tq-skeleton" style={{ height: '10px', width: '54%' }} />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[76, 64, 72, 60, 68, 56, 70].map((w, idx) => (
                <div key={idx} className="tq-skeleton" style={{ height: '34px', width: `${w}%`, borderRadius: '8px' }} />
              ))}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
            <div style={{ height: '62px', background: '#FFFFFF', borderBottom: '1px solid #E2E8F0', padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', boxSizing: 'border-box' }}>
              <div className="tq-skeleton" style={{ width: 'min(180px, 42vw)', height: '18px', borderRadius: '8px', flexShrink: 1 }} />
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexShrink: 0 }}>
                <div className="tq-skeleton" style={{ width: '88px', height: '30px', borderRadius: '9999px' }} />
                <div className="tq-skeleton" style={{ width: '32px', height: '32px', borderRadius: '50%' }} />
              </div>
            </div>
            <div style={{ padding: '20px clamp(14px, 3vw, 26px)', display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '1360px', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: '14px' }}>
                {[0, 1, 2, 3].map(idx => (
                  <div key={idx} style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0, boxSizing: 'border-box' }}>
                    <div className="tq-skeleton" style={{ width: '48%', height: '12px' }} />
                    <div className="tq-skeleton" style={{ width: '62%', height: '24px' }} />
                    <div className="tq-skeleton" style={{ width: '36%', height: '10px' }} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '16px' }}>
                <div style={{ background: '#FFFFFF', borderRadius: '18px', border: '1px solid #E2E8F0', padding: '20px', minHeight: '220px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, boxSizing: 'border-box' }}>
                  <div className="tq-skeleton" style={{ width: '40%', height: '16px' }} />
                  <div className="tq-skeleton" style={{ width: '100%', height: '140px', borderRadius: '12px' }} />
                </div>
                <div style={{ background: '#FFFFFF', borderRadius: '18px', border: '1px solid #E2E8F0', padding: '20px', minHeight: '220px', display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0, boxSizing: 'border-box' }}>
                  <div className="tq-skeleton" style={{ width: '44%', height: '16px' }} />
                  <div className="tq-skeleton" style={{ width: '100%', height: '42px', borderRadius: '10px' }} />
                  <div className="tq-skeleton" style={{ width: '100%', height: '42px', borderRadius: '10px' }} />
                  <div className="tq-skeleton" style={{ width: '85%', height: '42px', borderRadius: '10px' }} />
                </div>
              </div>
              <div style={{ textAlign: 'center', fontSize: '0.78rem', fontWeight: 700, color: '#64748B', paddingTop: '4px' }}>
                Loading business workspace...
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-app-shell-root" style={{ minHeight: '100vh', background: '#F8FAFC', margin: 0, padding: 0 }}>
      <style>{`
        @media (max-width: 900px) {
          .adm-app-shell-root { padding-bottom: 70px !important; }
          .adm-desktop-sidebar { display: none !important; }
          .admin-desktop-nav { display: none !important; }
          .admin-mobile-nav { display: flex !important; }
        }
        @media (min-width: 901px) {
          .adm-app-shell-root { padding-bottom: 0 !important; }
          .adm-desktop-sidebar { display: block !important; }
          .admin-desktop-nav { display: none !important; }
          .admin-mobile-nav { display: none !important; }
        }
      `}</style>


      {/* 🔒 SUBSCRIPTION EXPIRED / ACCOUNT SUSPENDED LOCKOUT OVERLAY */}
      {isExpired && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="adm-lockout-title"
          style={{
            position: 'fixed', inset: 0, zIndex: 10000,
            background: 'rgba(10, 15, 25, 0.96)', backdropFilter: 'blur(12px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px'
          }}
        >
          <div style={{
            background: '#111827', border: `2px solid ${isSuspended ? '#EF4444' : '#DFBA67'}`, borderRadius: '24px',
            padding: '28px 20px', maxWidth: '500px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box', textAlign: 'center', color: '#FFFFFF',
            boxShadow: '0 25px 60px rgba(0,0,0,0.8)'
          }}>
            <div style={{ fontSize: '3.5rem', marginBottom: '14px' }}>{isSuspended ? '⛔' : '🔒'}</div>
            <h2 id="adm-lockout-title" style={{ fontSize: '1.4rem', fontWeight: 900, color: isSuspended ? '#F87171' : '#DFBA67', margin: '0 0 8px 0' }}>
              {isSuspended ? 'Account Suspended' : 'Subscription Plan Expired!'}
            </h2>
            <p style={{ color: '#9CA3AF', fontSize: '0.88rem', lineHeight: 1.5, margin: '0 0 24px 0' }}>
              {isSuspended ? (
                <>
                  Your account for <strong>'{restaurantInfo?.name || 'your business'}'</strong> has been temporarily suspended by TouchQR Platform Support.
                  Please contact Super Admin to review and restore access.
                </>
              ) : (
                <>
                  The free trial or subscription plan for <strong>'{restaurantInfo?.name || 'your business'}'</strong> has ended.
                  Renew your plan to reactivate your Digital Menu & QR Orders.
                </>
              )}
            </p>

            {/* Plan Upgrade Options (Only for expired / inactive billing, never for admin-suspended accounts) */}
            {!isSuspended && (
              <div style={{
                background: 'rgba(223,186,103,0.08)', border: '1px solid rgba(223,186,103,0.25)',
                borderRadius: '16px', padding: '16px', marginBottom: '24px', textAlign: 'left'
              }}>
                <div style={{ color: '#DFBA67', fontWeight: 800, fontSize: '0.85rem', marginBottom: '10px' }}>
                  💳 Select Renewal Plan &amp; Pay Online:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.82rem' }}>
                  {(() => {
                    const expiredIndustryPlans = getPlansForIndustry(restaurantInfo?.business_category || restaurantInfo?.business_type || 'restaurant');
                    const activeSelectedPlan = (paymentModalPlan || restaurantInfo?.plan_tier || expiredIndustryPlans[1]?.key || 'pro').toLowerCase();
                    return expiredIndustryPlans.map((plan, idx) => {
                      const isPicked = plan.key.toLowerCase() === activeSelectedPlan;
                      return (
                        <button
                          key={plan.key}
                          type="button"
                          onClick={() => setPaymentModalPlan(plan.key)}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            width: '100%',
                            textAlign: 'left',
                            background: isPicked ? 'rgba(223,186,103,0.16)' : 'transparent',
                            border: isPicked ? '1px solid rgba(223,186,103,0.55)' : '1px solid transparent',
                            borderBottom: !isPicked && idx < expiredIndustryPlans.length - 1 ? '1px solid rgba(255,255,255,0.08)' : (isPicked ? '1px solid rgba(223,186,103,0.55)' : '1px solid transparent'),
                            borderRadius: '10px',
                            padding: '8px 10px',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                            fontSize: '0.82rem'
                          }}
                        >
                          <span>
                            <strong>{plan.name}</strong>{plan.description ? ` — ${plan.description}` : ''}
                          </span>
                          <strong style={{ color: '#DFBA67', flexShrink: 0 }}>
                            ₹{formatPriceNumber(
                              String(plan.key || '').toLowerCase() === String(restaurantInfo?.plan_tier || '').toLowerCase() && Number(restaurantInfo?.custom_plan_price) > 0
                                ? Number(restaurantInfo.custom_plan_price)
                                : plan.price
                            )}/mo
                          </strong>
                        </button>
                      );
                    });
                  })()}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {!isSuspended && (
                <button
                  onClick={() => {
                    const expiredIndustryPlans = getPlansForIndustry(restaurantInfo?.business_category || restaurantInfo?.business_type || 'restaurant');
                    const currentKey = (restaurantInfo?.plan_tier || '').toLowerCase();
                    const fallbackKey = expiredIndustryPlans.some(p => p.key.toLowerCase() === currentKey)
                      ? currentKey
                      : (expiredIndustryPlans[1]?.key || expiredIndustryPlans[0]?.key || 'pro');
                    setPaymentModalPlan(paymentModalPlan || fallbackKey);
                    setShowPaymentModal(true);
                  }}
                  style={{
                    width: '100%', padding: '14px', borderRadius: '14px', border: 'none',
                    background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)', color: '#FFFFFF',
                    fontWeight: 900, fontSize: '0.95rem', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    boxShadow: '0 4px 16px rgba(16,185,129,0.4)'
                  }}
                >
                  💳 Pay &amp; Reactivate Instant (UPI / Gateway)
                </button>
              )}

              <a
                href={String(masterSupportPhone || '').replace(/[^0-9]/g, '').length >= 10 ? `https://wa.me/${String(masterSupportPhone).replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Hello Super Admin, my business subscription for '${restaurantInfo?.name || username}' has expired. Please renew my plan.`)}` : '/contact'}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  width: '100%', padding: '12px', borderRadius: '14px', border: 'none',
                  background: 'linear-gradient(135deg, #15803D, #22C55E)', color: '#FFFFFF',
                  fontWeight: 800, fontSize: '0.86rem', textDecoration: 'none',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
              >
                💬 Contact Super Admin on WhatsApp
              </a>

              <button
                onClick={handleDashboardLogout}
                style={{
                  width: '100%', padding: '12px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.2)',
                  background: 'rgba(255,255,255,0.05)', color: '#9CA3AF', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer'
                }}
              >
                ← Exit / Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ⚠️ Super Admin Impersonation Safety Banner */}
      {isImpersonating && (
        <div
          data-testid="impersonation-safety-banner"
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 999999,
            background: 'linear-gradient(90deg, #78350F 0%, #92400E 100%)',
            color: '#FEF3C7',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            boxShadow: '0 4px 20px rgba(0,0,0,0.35)',
            borderBottom: '3px solid #F59E0B'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '1.4rem' }}>⚠️</span>
            <div>
              <div style={{ fontWeight: 900, fontSize: '0.95rem', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>You are impersonating:</span>
                <span style={{ color: '#FDE68A', textDecoration: 'underline', fontWeight: 900 }}>
                  {impersonatedRestoName || restaurantInfo?.name || 'Business Outlet'}
                </span>
              </div>
              <div style={{ fontSize: '0.78rem', color: '#FCD34D', fontWeight: 600 }}>
                Super Admin access is active for this tenant.
              </div>
            </div>
          </div>
          <button
            onClick={handleExitImpersonation}
            style={{
              background: '#F59E0B',
              color: '#1E293B',
              border: 'none',
              borderRadius: '8px',
              padding: '7px 16px',
              fontWeight: 900,
              fontSize: '0.84rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 10px rgba(0,0,0,0.25)',
              transition: 'all 0.15s ease'
            }}
          >
            ↩️ Exit Impersonation
          </button>
        </div>
      )}

      {/* Complete Responsive Dashboard Shell */}
      <div
        className="adm-dashboard-shell"
        inert={isExpired ? '' : undefined}
        aria-hidden={isExpired ? 'true' : undefined}
        style={{ display: 'flex', width: '100%', minHeight: '100vh', pointerEvents: isExpired ? 'none' : undefined }}
      >
        {/* Desktop Left Sidebar */}
        <div className={`adm-desktop-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <AdminSidebar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            restaurantInfo={restaurantInfo}
            username={username}
            pendingOrdersCount={orders.filter(o => o.status === 'pending' || o.status === 'ordered').length}
            newFeedbackCount={newFeedbackCount}
            onLogout={handleDashboardLogout}
            onOpenHelp={() => setActiveTab('support')}
            onReturnToMenu={onReturnToMenu}
            capabilities={tenantCaps}
            ordersEnabled={isDirectOrderingEnabled}
            collapsed={sidebarCollapsed}
            onToggleCollapse={handleToggleSidebar}
            acceptingOrders={acceptingOrders}
            onToggleStoreStatus={handleToggleStoreStatus}
            storeStatusSaving={storeStatusSaving}
            userRole={userRole}
          />
        </div>

        {/* Right Main Dashboard Area */}
        <div className={`adm-dashboard-container ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${activeTab === 'pos' ? 'pos-active-dashboard' : ''}`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {/* 📢 Global System Announcement Banner (Theme-Aware & Persistent Dismissal) */}
          {(() => {
            const currentNotice = announcements.find(a => {
              const idKey = String(a.id || a.message);
              if (dismissedNoticeIds.includes(idKey)) return false;
              if (a.audience === 'trial' && !isTrial) return false;
              if (a.audience === 'active' && isTrial) return false;
              return true;
            });
            if (!currentNotice) return null;

            const getAnnouncementTheme = (type) => {
              switch (type) {
                case 'warning':
                  return {
                    bg: 'linear-gradient(135deg, rgba(120, 53, 15, 0.96) 0%, rgba(146, 64, 14, 0.96) 100%)',
                    border: 'rgba(245, 158, 11, 0.45)',
                    textColor: '#FEF3C7',
                    iconColor: '#FDE68A',
                    badgeBg: 'rgba(245, 158, 11, 0.22)',
                    badgeText: '#FDE68A',
                    badgeBorder: 'rgba(245, 158, 11, 0.45)',
                    badgeLabel: 'Maintenance Alert',
                    dotColor: '#F59E0B'
                  };
                case 'success':
                  return {
                    bg: 'linear-gradient(135deg, rgba(6, 78, 59, 0.96) 0%, rgba(6, 95, 70, 0.96) 100%)',
                    border: 'rgba(16, 185, 129, 0.45)',
                    textColor: '#ECFDF5',
                    iconColor: '#6EE7B7',
                    badgeBg: 'rgba(16, 185, 129, 0.22)',
                    badgeText: '#A7F3D0',
                    badgeBorder: 'rgba(16, 185, 129, 0.45)',
                    badgeLabel: 'New Feature Release',
                    dotColor: '#10B981'
                  };
                case 'error':
                  return {
                    bg: 'linear-gradient(135deg, rgba(127, 29, 29, 0.96) 0%, rgba(153, 27, 27, 0.96) 100%)',
                    border: 'rgba(239, 68, 68, 0.45)',
                    textColor: '#FEF2F2',
                    iconColor: '#FCA5A5',
                    badgeBg: 'rgba(239, 68, 68, 0.22)',
                    badgeText: '#FECACA',
                    badgeBorder: 'rgba(239, 68, 68, 0.45)',
                    badgeLabel: 'Critical System Alert',
                    dotColor: '#EF4444'
                  };
                case 'info':
                default:
                  return {
                    bg: 'linear-gradient(135deg, rgba(30, 27, 75, 0.96) 0%, rgba(49, 46, 129, 0.96) 100%)',
                    border: 'rgba(99, 102, 241, 0.45)',
                    textColor: '#EEF2FF',
                    iconColor: '#FBBF24',
                    badgeBg: 'rgba(99, 102, 241, 0.22)',
                    badgeText: '#C7D2FE',
                    badgeBorder: 'rgba(99, 102, 241, 0.45)',
                    badgeLabel: 'Platform Announcement',
                    dotColor: '#6366F1'
                  };
              }
            };

            const theme = getAnnouncementTheme(currentNotice.type);
            const idToDismiss = String(currentNotice.id || currentNotice.message);
            const isBeingDismissed = dismissingNoticeId === idToDismiss;

            // Helper to render message with clickable links if URL present
            const renderMessageContent = (text) => {
              if (!text) return null;
              const urlRegex = /(https?:\/\/[^\s]+)/g;
              const parts = text.split(urlRegex);
              return parts.map((part, index) => {
                if (part.match(urlRegex)) {
                  return (
                    <a
                      key={index}
                      href={part}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: '#FFFFFF',
                        fontWeight: 800,
                        textDecoration: 'underline',
                        textUnderlineOffset: '3px',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: 'rgba(255, 255, 255, 0.15)',
                        marginLeft: '4px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      {part} ↗
                    </a>
                  );
                }
                return part;
              });
            };

            return (
              <div
                style={{
                  background: theme.bg,
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  color: theme.textColor,
                  padding: '11px clamp(12px, 3vw, 20px)',
                  fontSize: '0.83rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  borderBottom: `1px solid ${theme.border}`,
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.16)',
                  position: 'relative',
                  zIndex: 50,
                  opacity: isBeingDismissed ? 0 : 1,
                  transform: isBeingDismissed ? 'translateY(-12px)' : 'translateY(0)',
                  maxHeight: isBeingDismissed ? '0px' : '260px',
                  overflow: 'hidden',
                  transition: 'all 0.28s cubic-bezier(0.4, 0, 0.2, 1)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1, flexWrap: 'wrap' }}>
                  <div style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Megaphone size={15} color={theme.iconColor} />
                  </div>

                  {/* Status Badge with Glowing Dot */}
                  <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    background: theme.badgeBg,
                    color: theme.badgeText,
                    border: `1px solid ${theme.badgeBorder}`,
                    padding: '3px 9px',
                    borderRadius: '9999px',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    flexShrink: 0
                  }}>
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        backgroundColor: theme.dotColor,
                        boxShadow: `0 0 8px ${theme.dotColor}`,
                        display: 'inline-block'
                      }}
                    />
                    {theme.badgeLabel}
                  </div>

                  {/* Message Content */}
                  <div style={{
                    color: theme.textColor,
                    wordBreak: 'break-word',
                    lineHeight: 1.45,
                    fontWeight: 600,
                    flex: 1,
                    minWidth: 'min(220px, 100%)'
                  }}>
                    {renderMessageContent(currentNotice.message)}
                  </div>
                </div>

                {/* Dismiss Button with Smooth Micro-Interaction */}
                <button
                  onClick={() => {
                    setDismissingNoticeId(idToDismiss);
                    setTimeout(() => {
                      const nextDismissed = [...dismissedNoticeIds, idToDismiss];
                      setDismissedNoticeIds(nextDismissed);
                      setDismissingNoticeId(null);
                      try {
                        localStorage.setItem('touchqr_dismissed_notice_ids', JSON.stringify(nextDismissed));
                      } catch (e) {
                        console.warn('Failed to save dismissed notice id:', e);
                      }
                    }, 280);
                  }}
                  style={{
                    width: '32px',
                    height: '32px',
                    background: 'rgba(255, 255, 255, 0.12)',
                    border: '1px solid rgba(255, 255, 255, 0.2)',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    flexShrink: 0,
                    transition: 'all 0.18s ease'
                  }}
                  title="Dismiss announcement"
                  aria-label="Dismiss announcement"
                >
                  <X size={15} />
                </button>
              </div>
            );
          })()}

          {/* 🔔 1. Audio Unlock Prompt Banner (Shown whenever browser AudioContext is suspended until gesture) */}
          {!isAudioReady && !audioBannerDismissed && (
            <div style={{
              background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
              color: '#FFFFFF',
              padding: '10px 16px',
              borderBottom: '2px solid #F59E0B',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '240px' }}>
                <span style={{ fontSize: '1.4rem' }}>🔔</span>
                <div>
                  <strong style={{ fontSize: '0.88rem', color: '#FBBF24', display: 'block' }}>
                    Enable Alert Sounds
                  </strong>
                  <span style={{ fontSize: '0.76rem', color: '#94A3B8', fontWeight: 600 }}>
                    Enable sound alerts for orders, kitchen, and staff service notifications.
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  onClick={handleEnableSound}
                  style={{
                    background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                    color: '#FFFFFF',
                    border: 'none',
                    padding: '7px 16px',
                    borderRadius: '9999px',
                    fontWeight: 800,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(245,158,11,0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  🔔 Enable
                </button>
                <button
                  onClick={handleDismissAudioBanner}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#64748B',
                    cursor: 'pointer',
                    fontSize: '1rem',
                    padding: '4px 8px'
                  }}
                  title="Dismiss"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* 🚨 Payment Failed / Grace Period Dunning Banner */}
          {!isComplimentaryActive && (String(subscriptionStatus?.status || '').toLowerCase() === 'payment_failed' || subscriptionStatus?.grace_period_active) && (
            <div style={{
              background: 'linear-gradient(135deg, #FEE2E2 0%, #FECACA 100%)',
              borderBottom: '2px solid #EF4444',
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              color: '#7F1D1D'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>🚨</span>
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  Monthly AutoPay debit failed! You are in your grace period{subscriptionStatus?.grace_period_expires_at ? ` until ${new Date(subscriptionStatus.grace_period_expires_at).toLocaleDateString('en-IN')}` : ''}. Update your mandate to avoid service pause.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('billing')}
                style={{
                  background: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 14px',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Retry / Update AutoPay →
              </button>
            </div>
          )}

          {/* ⏳ Trial Expiry Warning Banner (only shown for active trials without an authorized AutoPay mandate) */}
          {isTrial && !isComplimentaryActive && String(subscriptionStatus?.mandate_status || restaurantInfo?.mandate_status || '').toLowerCase() !== 'active' && daysLeft !== null && daysLeft <= 3 && daysLeft > 0 && (
            <div style={{
              background: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%)',
              borderBottom: '2px solid #F59E0B',
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              color: '#78350F'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>⏳</span>
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  Your Free Trial ends in <strong style={{ color: '#B45309', fontSize: '0.88rem' }}>{daysLeft} day{daysLeft > 1 ? 's' : ''}</strong>! Authorize AutoPay now to prevent menu interruption.
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => {
                    setPaymentModalPlan(restaurantInfo?.plan_tier || 'pro');
                    setShowPaymentModal(true);
                  }}
                  style={{
                    background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)', color: '#FFFFFF', padding: '6px 14px', borderRadius: '10px',
                    border: 'none', fontWeight: 900, fontSize: '0.78rem', cursor: 'pointer', boxShadow: '0 2px 8px rgba(16,185,129,0.4)', whiteSpace: 'nowrap'
                  }}
                >
                  💳 Pay &amp; Renew Instant
                </button>
                <a
                  href={String(masterSupportPhone || '').replace(/[^0-9]/g, '').length >= 10 ? `https://wa.me/${String(masterSupportPhone).replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Hello Super Admin, I want to renew/upgrade my business subscription plan for '${restaurantInfo?.name || 'my business'}'.`)}` : '/contact'}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    background: '#B45309', color: '#FFFFFF', padding: '6px 14px', borderRadius: '10px',
                    textDecoration: 'none', fontWeight: 900, fontSize: '0.78rem', boxShadow: '0 2px 8px rgba(180,83,9,0.3)', whiteSpace: 'nowrap'
                  }}
                >
                  💬 WhatsApp Support
                </a>
              </div>
            </div>
          )}

          <AdminHeader
            restaurantInfo={restaurantInfo}
            username={username}
            onLogout={handleDashboardLogout}
            onReturnToMenu={onReturnToMenu}
            onOpenHelp={() => setActiveTab('support')}
            onOpenDayClosing={() => setShowDayClosingModal(true)}
            supportPhone={masterSupportPhone}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            pendingOrdersCount={orders.filter(o => o.status === 'pending' || o.status === 'ordered').length}
            newFeedbackCount={newFeedbackCount}
            pendingCallsCount={serviceRequests.filter(r => r.status === 'pending').length}
            analyticsEnabled={isAnalyticsEnabled}
            ordersEnabled={isDirectOrderingEnabled}
            capabilities={tenantCaps}
            acceptingOrders={acceptingOrders}
            onToggleStoreStatus={handleToggleStoreStatus}
            storeStatusSaving={storeStatusSaving}
            userRole={userRole}
            showDeviceAlarmMute={isStaffRbacPlanEnabled}
            deviceAlarmMuted={deviceAlarmMuted}
            onToggleDeviceAlarmMute={handleToggleDeviceAlarmMute}
          />

          <main className={`adm-main-canvas ${activeTab === 'pos' ? 'pos-active-main' : ''}`}>
            <div className={`adm-content-body ${activeTab === 'pos' ? 'pos-active-body' : ''}`}>
              {/* 🛡️ Real-Time Instant Presence Verification Action Banner */}
              {Array.isArray(serviceRequests) && serviceRequests.some(r => r.request_type === 'presence_verification' && r.status === 'pending') && (
                <div style={{
                  margin: '0 0 16px 0',
                  background: 'linear-gradient(135deg, #1E1B4B 0%, #312E81 100%)',
                  border: '2px solid #818CF8',
                  borderRadius: '16px',
                  padding: '14px 18px',
                  boxShadow: '0 8px 24px rgba(79, 70, 229, 0.28)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '14px',
                  flexWrap: 'wrap',
                  position: 'relative',
                  zIndex: 40
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 200px' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#4F46E5',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.25rem',
                      flexShrink: 0
                    }}>
                      🛡️
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: '#FFFFFF', fontWeight: 800, fontSize: '0.94rem', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <span>Guest Awaiting Presence Verification</span>
                        <span style={{ background: '#EF4444', color: '#FFFFFF', padding: '2px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 900 }}>ACTION NEEDED</span>
                      </div>
                      <div style={{ color: '#C7D2FE', fontSize: '0.80rem', marginTop: '2px' }}>
                        {serviceRequests.filter(r => r.request_type === 'presence_verification' && r.status === 'pending').map(r => (
                          formatOrderLocation(r, mergedRestaurantInfo)
                        )).join(', ')} • Guest waiting to place order. Approve to confirm physical presence.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {serviceRequests.filter(r => r.request_type === 'presence_verification' && r.status === 'pending').map(req => {
                      const tblLabel = formatOrderLocation(req, mergedRestaurantInfo);
                      const isProcessing = Boolean(processingBannerReqIds[req.id]);
                      return (
                        <div key={req.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleApprovePresenceRequest(req.id).catch(() => { })}
                            style={{
                              padding: '9px 16px',
                              borderRadius: '10px',
                              background: '#10B981',
                              color: '#FFFFFF',
                              border: 'none',
                              fontWeight: 800,
                              fontSize: '0.82rem',
                              cursor: isProcessing ? 'wait' : 'pointer',
                              opacity: isProcessing ? 0.65 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.4)'
                            }}
                          >
                            {processingBannerReqIds[req.id] === 'approving' ? 'Approving...' : `✓ Approve ${tblLabel}`}
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleRejectPresenceRequest(req.id, 'Customer not present at location').catch(() => { })}
                            style={{
                              padding: '9px 12px',
                              borderRadius: '10px',
                              background: 'rgba(239, 68, 68, 0.15)',
                              color: '#FCA5A5',
                              border: '1px solid rgba(239, 68, 68, 0.4)',
                              fontWeight: 700,
                              fontSize: '0.82rem',
                              cursor: isProcessing ? 'wait' : 'pointer',
                              opacity: isProcessing ? 0.65 : 1
                            }}
                          >
                            {processingBannerReqIds[req.id] === 'rejecting' ? 'Rejecting...' : '✕ Reject'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <ErrorBoundary compact onReset={() => setActiveTab('home')}>
                <Suspense fallback={<SectionSkeleton />}>
                  {/* HOME VIEW (Business Command Center) */}
                  {activeTab === 'home' && (
                    <HomeView
                      restaurantInfo={mergedRestaurantInfo}
                      analyticsData={lifetimeAnalyticsData || (!analyticsData?.selected_period || analyticsData.selected_period === 'all' ? analyticsData : null)}
                      orders={orders}
                      serviceRequests={serviceRequests}
                      dishes={safeDishes}
                      categories={safeCategories}
                      combos={combos}
                      totalTablesCount={totalTablesCount}
                      settingsForm={settingsForm}
                      isAudioReady={isAudioReady}
                      subscriptionStatus={subscriptionStatus}
                      capabilities={tenantCaps}
                      onNavigateTab={(tab) => setActiveTab(tab)}
                      onOpenAddDish={() => setDishModalData('new')}
                      onOpenAddCategory={() => setCatModalData('new')}
                      onReturnToMenu={onReturnToMenu}
                      onNavigateToSetup={handleNavigateToSetup}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                    />
                  )}

                  {/* ORDERS VIEW */}
                  {['orders', 'floor-map', 'service-requests', 'kds'].includes(activeTab) && (
                    <OrdersView
                      orders={orders}
                      activeSubTab={activeTab}
                      setActiveSubTab={setActiveTab}
                      kotFilter={kotFilter}
                      setKotFilter={setKotFilter}
                      onUpdateStatus={handleUpdateStatus}
                      onOpenAcceptRouting={(order) => {
                        if (String(order?.delivery_slot || '').toLowerCase() === 'interval' && Number(order?.interval_batch_fired) !== 1) {
                          handleUpdateStatus(order.id, 'accepted', { sent_to_kds: 0 });
                          return;
                        }
                        const isKdsPlanAllowed = tenantCaps?.kds_enabled !== false;
                        const isKdsEnabled = isKdsPlanAllowed && settingsForm.kds_screen_enabled !== 0 && settingsForm.kds_screen_enabled !== false && restaurantInfo?.kds_screen_enabled !== 0 && restaurantInfo?.kds_screen_enabled !== false;
                        const isCounter = isAdminCounterOrder(order);
                        if (isCounter || isKdsEnabled) {
                          setAcceptRoutingModal(order);
                        } else {
                          handleUpdateStatus(order.id, 'accepted', { sent_to_kds: 0 });
                        }
                      }}
                      onOpenBillModal={openBillModalWithSnapshot}
                      onPrintBill={(order, mode) => handlePrintCustomerBill(order, mode || 'CASH')}
                      serviceRequests={serviceRequests}
                      onResolveServiceRequest={handleResolveServiceRequest}
                      onApprovePresenceRequest={handleApprovePresenceRequest}
                      onRejectPresenceRequest={handleRejectPresenceRequest}
                      restaurantInfo={mergedRestaurantInfo}
                      onPrintQR={handlePrintQR}
                      onDirectPrint={handleDirectBluetoothPrint}
                      onPreviewPrint={handlePreviewPrint}
                      printingOrderId={printingOrderId}
                      printingType={printingType}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                      capabilities={tenantCaps}
                      settingsForm={settingsForm}
                      token={token}
                      onRefreshOrders={fetchOrdersOnly}
                      onNavigateToSetup={handleNavigateToSetup}
                      onOpenDayClosing={() => setShowDayClosingModal(true)}
                      onToggleSpaceActive={handleToggleSpaceActive}
                      ordersEnabled={isDirectOrderingEnabled}
                    />
                  )}

                  {/* COUNTER POS BILLING VIEW */}
                  {activeTab === 'pos' && (
                    tenantCaps.counter_ordering_enabled === false ? (
                      <div style={{ maxWidth: '720px', margin: '40px auto', padding: '0 16px' }}>
                        <PlanLockedCard
                          featureKey="counter_ordering_enabled"
                          title="Counter Quick POS & Token Billing"
                          description="Fast cashier counter ordering, instant takeaway token generation (TK-01), and thermal bill printing."
                          minTier="Pro"
                          onUpgrade={() => setActiveTab('billing')}
                        />
                      </div>
                    ) : (
                      <PosBillingView
                        dishes={safeDishes}
                        categories={safeCategories}
                        combos={combos}
                        orders={orders}
                        onUpdateStatus={handleUpdateStatus}
                        restaurantInfo={mergedRestaurantInfo}
                        settingsForm={settingsForm}
                        modifiersEnabled={tenantCaps.modifiers_enabled !== false}
                        intervalRushEnabled={tenantCaps.interval_rush_mode_enabled !== false && tenantCaps.direct_ordering_enabled !== false}
                        token={token}
                        currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                        onPrintBill={(order, mode) => handlePrintCustomerBill(order, mode || 'CASH')}
                        onPrintKot={(order) => handlePrintKOT(order)}
                        onOrderCreated={(newOrder) => {
                          if (newOrder) {
                            setOrders(prev => [newOrder, ...prev.filter(o => o.id !== newOrder.id)]);
                          }
                        }}
                        onNavigateToOrders={() => setActiveTab('orders')}
                      />
                    )
                  )}

                  {/* ANALYTICS VIEW */}
                  {activeTab === 'analytics' && (
                    <AnalyticsView
                      analyticsData={analyticsData}
                      selectedFilterPeriod={
                        analyticsFilterState.year && analyticsFilterState.month
                          ? `month:${analyticsFilterState.year}-${String(analyticsFilterState.month).padStart(2, '0')}`
                          : analyticsFilterState.period
                      }
                      onExportReport={handleExportSalesReport}
                      onDownloadAllCSV={handleExportSalesCSV}
                      onFilterPeriod={handleFilterAnalytics}
                      syncStatus={analyticsSyncState.status}
                      syncError={analyticsSyncState.error}
                      onRetrySync={() => setAnalyticsRetryKey(prev => prev + 1)}
                      exporting={exportingReport}
                      exportingAll={exportingAll}
                      analyticsExportEnabled={tenantCaps.analytics_export_enabled}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                      categories={safeCategories}
                      dishes={safeDishes}
                      combos={combos}
                      orders={orders}
                      restaurantInfo={mergedRestaurantInfo}
                      onViewOrders={() => setActiveTab('orders')}
                    />
                  )}

                  {/* MENU VIEW */}
                  {['dishes', 'categories', 'combos'].includes(activeTab) && (
                    <MenuView
                      token={token}
                      dishes={safeDishes}
                      categories={safeCategories}
                      combos={combos}
                      activeSubTab={activeTab}
                      setActiveSubTab={setActiveTab}
                      search={search}
                      setSearch={setSearch}
                      selectedCatFilter={selectedCatFilter}
                      setSelectedCatFilter={setSelectedCatFilter}
                      onToggleAvailability={handleToggleDish}
                      onOpenAddDish={() => setDishModalData('new')}
                      onOpenEditDish={(dish) => setDishModalData(dish)}
                      onDeleteDish={handleDeleteDish}
                      onUpdateQuickPrice={handleQuickPriceSave}
                      onToggleCategoryActive={handleToggleCategory}
                      onReorderCategories={handleReorderCategories}
                      onDeleteCategory={handleDeleteCategory}
                      onOpenAddCategory={() => setCatModalData('new')}
                      onOpenEditCategory={(cat) => setCatModalData(cat)}
                      onOpenAddCombo={handleOpenCreateCombo}
                      onOpenEditCombo={(combo) => setComboModalData(combo)}
                      onDeleteCombo={handleDeleteCombo}
                      onToggleComboAvailability={handleToggleComboAvailability}
                      onToggleBadge={handleToggleBadge}
                      onRefreshData={loadData}
                      onReturnToMenu={onReturnToMenu}
                      restaurantInfo={mergedRestaurantInfo}
                      analyticsData={lifetimeAnalyticsData || (!analyticsData?.selected_period || analyticsData.selected_period === 'all' ? analyticsData : null)}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                      maxDishes={tenantCaps.max_dishes}
                      maxCategories={tenantCaps.max_categories}
                      maxCombos={tenantCaps.max_combos}
                      onUpgrade={() => {
                        setActiveTab('billing');
                      }}
                    />
                  )}

                  {/* QR GENERATOR VIEW */}
                  {activeTab === 'qr-generator' && (
                    <QrGeneratorView
                      tableNumber={tableNumber}
                      setTableNumber={setTableNumber}
                      totalTablesCount={totalTablesCount}
                      onAddTable={(count, prefix) => handleAddTable(count, prefix)}
                      onDeleteTable={(num, prefix) => handleDeleteTable(num, prefix)}
                      onPrintQR={handlePrintQR}
                      onPrintAllQRs={handlePrintAllQRs}
                      settingsForm={settingsForm}
                      token={token}
                      restaurantInfo={mergedRestaurantInfo}
                      capabilities={tenantCaps}
                      userRole={userRole}
                      onReturnToMenu={onReturnToMenu}
                      onBackToSetup={(drawer = null) => {
                        setInitialSetupDrawer(drawer);
                        setActiveSubPage(drawer ? normalizeSetupSection(drawer) : null);
                        setActiveTab('settings');
                      }}
                      onUpgrade={() => {
                        setActiveTab('billing');
                      }}
                      onUpdateSpaceType={handleUpdateSpaceType}
                      onToggleSpaceActive={handleToggleSpaceActive}
                      orders={orders}
                    />
                  )}

                  {/* OFFERS & PROMOTIONS VIEW */}
                  {activeTab === 'offers' && (
                    <OffersView
                      restaurantInfo={mergedRestaurantInfo}
                      settingsForm={settingsForm}
                      dishes={dishes}
                      combos={combos}
                      categories={categories}
                      token={token}
                      capabilities={tenantCaps}
                      onOffersUpdated={() => loadData(true)}
                      onUpgrade={() => {
                        setActiveTab('billing');
                      }}
                      onNavigate={(tab) => setActiveTab(tab)}
                    />
                  )}

                  {/* CUSTOMERS & GUEST INSIGHTS VIEW */}
                  {activeTab === 'customers' && (
                    <CustomersView
                      restaurantInfo={mergedRestaurantInfo}
                      settingsForm={settingsForm}
                      orders={orders}
                      token={token}
                      capabilities={tenantCaps}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                      onUpgrade={() => {
                        setActiveTab('billing');
                      }}
                      onNavigate={(tab) => setActiveTab(tab)}
                    />
                  )}

                  {/* REVIEWS & PRIVATE FEEDBACK VIEW */}
                  {activeTab === 'reviews' && (
                    <ReviewView
                      settingsForm={settingsForm}
                      setSettingsForm={setSettingsForm}
                      handleSaveSettings={handleSaveSettings}
                      token={token}
                      restaurantInfo={mergedRestaurantInfo}
                      capabilities={tenantCaps}
                      userRole={userRole}
                      onUpgrade={() => setActiveTab('billing')}
                      onBackToSetup={() => setActiveTab('settings')}
                      refreshTrigger={feedbackRefreshSeq}
                      onFeedbackUpdated={pollPrivateFeedback}
                    />
                  )}

                  {/* BILLING & SUBSCRIPTION VIEW (FULL-PAGE WORKSPACE) */}
                  {(activeTab === 'billing' || activeTab === 'subscription') && (
                    <BillingView
                      restaurantInfo={mergedRestaurantInfo}
                      settingsForm={settingsForm}
                      dishes={safeDishes}
                      categories={safeCategories}
                      combos={combos}
                      totalTablesCount={totalTablesCount}
                      token={token}
                      capabilities={tenantCaps}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                      onUpgrade={(planKey) => {
                        setPaymentModalPlan(planKey || 'pro');
                        setShowPaymentModal(true);
                      }}
                      onOpenBillingModal={(planKey) => {
                        setPaymentModalPlan(planKey || 'pro');
                        setShowPaymentModal(true);
                      }}
                      supportPhone={masterSupportPhone}
                      refreshKey={billingRefreshSeq}
                      onNavigate={(tab) => setActiveTab(tab)}
                      onRefreshInfo={() => loadData(true)}
                    />
                  )}

                  {/* NOTIFICATIONS & ALERTS CENTER VIEW */}
                  {activeTab === 'notifications' && (
                    <NotificationView
                      orders={orders}
                      serviceRequests={serviceRequests}
                      dishes={safeDishes}
                      restaurantInfo={mergedRestaurantInfo}
                      settingsForm={settingsForm}
                      capabilities={tenantCaps}
                      isAudioReady={isAudioReady}
                      token={token}
                      onNavigate={(tab, drawer = null) => {
                        if (drawer) {
                          setInitialSetupDrawer(drawer);
                          setActiveSubPage(normalizeSetupSection(drawer));
                        }
                        setActiveTab(tab);
                      }}
                      onBackToDashboard={() => setActiveTab('home')}
                      onResolveServiceRequest={handleResolveServiceRequest}
                      onApprovePresenceRequest={handleApprovePresenceRequest}
                      onRejectPresenceRequest={handleRejectPresenceRequest}
                    />
                  )}

                  {/* HELP & SUPPORT CENTER VIEW */}
                  {activeTab === 'support' && (
                    <SupportView
                      restaurantInfo={mergedRestaurantInfo}
                      settingsForm={settingsForm}
                      capabilities={tenantCaps}
                      token={token}
                      onNavigate={(tab, drawer = null) => {
                        if (drawer) {
                          setInitialSetupDrawer(drawer);
                          setActiveSubPage(normalizeSetupSection(drawer));
                        }
                        setActiveTab(tab);
                      }}
                      onBackToDashboard={() => setActiveTab('home')}
                      onBackToSettings={() => setActiveTab('settings')}
                    />
                  )}

                  {/* SETUP VIEW */}
                  {activeTab === 'settings' && (
                    <SetupView
                      initialDrawer={initialSetupDrawer}
                      historyRestoreSeq={historyRestoreSeq}
                      controlledSubPage={activeSubPage}
                      onSubPageChange={(nextSection) => {
                        if (!nextSection && initialSetupDrawer) setInitialSetupDrawer(null);
                        setActiveSubPage(nextSection);
                      }}
                      restaurantInfo={mergedRestaurantInfo}
                      capabilities={tenantCaps}
                      userRole={userRole}
                      dishes={safeDishes}
                      categories={safeCategories}
                      combos={combos}
                      totalTablesCount={totalTablesCount}
                      billingRefreshSeq={billingRefreshSeq}
                      onUpgrade={(planKey) => {
                        if (typeof planKey === 'string' && planKey.trim()) setPaymentModalPlan(planKey.trim());
                        setActiveTab('billing');
                      }}
                      settingsForm={settingsForm}
                      setSettingsForm={setSettingsForm}
                      handleSaveSettings={handleSaveSettings}
                      credForm={credForm}
                      setCredForm={setCredForm}
                      handleChangeCredentials={handleChangeCredentials}
                      credMsg={credMsg}
                      token={token}
                      uploadImage={uploadImage}
                      setShowPrinterModal={setShowPrinterModal}
                      setShowHelpModal={setShowHelpModal}
                      onOpenBillingModal={(planKey) => {
                        if (planKey) setPaymentModalPlan(planKey);
                        setShowPaymentModal(true);
                      }}
                      onRefreshInfo={loadData}
                      supportPhone={masterSupportPhone}
                      onOptimizeDatabase={async () => {
                        try {
                          await optimizeDatabase(token, 90);
                          alert('⚡ Database optimized successfully!');
                        } catch (e) {
                          alert('Optimization failed: ' + (e.message || 'Server error'));
                        }
                      }}
                      onNavigate={(tab) => {
                        setInitialSetupDrawer(null);
                        setActiveTab(tab === 'qr-codes' ? 'qr-generator' : tab);
                      }}
                    />
                  )}

                  {/* SAFE FALLBACK FOR UNRECOGNIZED / INVALID TABS */}
                  {!['home', 'orders', 'floor-map', 'service-requests', 'kds', 'analytics', 'dishes', 'categories', 'combos', 'qr-generator', 'offers', 'reviews', 'customers', 'billing', 'subscription', 'notifications', 'support', 'settings', 'pos'].includes(activeTab) && (
                    <HomeView
                      restaurantInfo={mergedRestaurantInfo}
                      analyticsData={lifetimeAnalyticsData || (!analyticsData?.selected_period || analyticsData.selected_period === 'all' ? analyticsData : null)}
                      orders={orders}
                      serviceRequests={serviceRequests}
                      dishes={safeDishes}
                      categories={safeCategories}
                      combos={combos}
                      totalTablesCount={totalTablesCount}
                      settingsForm={settingsForm}
                      isAudioReady={isAudioReady}
                      subscriptionStatus={subscriptionStatus}
                      capabilities={tenantCaps}
                      onNavigateTab={(tab) => setActiveTab(tab)}
                      onOpenAddDish={() => setDishModalData('new')}
                      onOpenAddCategory={() => setCatModalData('new')}
                      onReturnToMenu={onReturnToMenu}
                      onNavigateToSetup={handleNavigateToSetup}
                      currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
                    />
                  )}
                </Suspense>
              </ErrorBoundary>
            </div>
          </main>

          <AdminBottomNavigation
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            pendingOrdersCount={orders.filter(o => o.status === 'pending' || o.status === 'ordered').length}
            newFeedbackCount={newFeedbackCount}
            analyticsEnabled={isAnalyticsEnabled}
            ordersEnabled={isDirectOrderingEnabled}
            restaurantInfo={restaurantInfo}
            capabilities={tenantCaps}
            userRole={userRole}
          />
        </div>
      </div>

      {/* Dish & Category Form Modals */}
      {dishModalData && (
        <DishFormModal
          dish={dishModalData === 'new' ? null : dishModalData}
          defaultCategoryId={selectedCatFilter !== 'all' ? selectedCatFilter : ''}
          categories={categories}
          token={token}
          modifiersEnabled={tenantCaps.modifiers_enabled !== false}
          currencySymbol={mergedRestaurantInfo?.currency_symbol !== undefined && mergedRestaurantInfo?.currency_symbol !== null ? mergedRestaurantInfo.currency_symbol : '₹'}
          restaurantInfo={mergedRestaurantInfo}
          onSave={handleSaveDish}
          onClose={() => setDishModalData(null)}
        />
      )}

      {catModalData && (
        <CategoryFormModal
          category={catModalData === 'new' ? null : catModalData}
          token={token}
          restaurantInfo={mergedRestaurantInfo}
          onSave={handleSaveCategory}
          onClose={() => setCatModalData(null)}
        />
      )}

      {comboModalData && (
        <ComboFormModal
          combo={comboModalData === 'new' ? null : comboModalData}
          dishes={dishes}
          token={token}
          restaurantInfo={mergedRestaurantInfo}
          onSave={async (data) => {
            const isNew = comboModalData === 'new';
            if (isNew) {
              await createCombo(data, token);
            } else {
              await updateCombo(comboModalData.id, data, token);
            }
            if (search && data?.name && !data.name.toLowerCase().includes(search.toLowerCase().trim())) {
              setSearch('');
            }
            const updated = await fetchAdminCombos(token).catch(() => null);
            if (Array.isArray(updated)) {
              setCombos(updated);
            }
            setComboModalData(null);
            showToast(`✅ ${data?.name || 'Combo'} ${isNew ? 'added' : 'updated'}`, 2600);
          }}
          onClose={() => setComboModalData(null)}
        />
      )}

      {/* 🔒 SaaS Plan Combo Limit Exceeded Modal */}
      {comboLimitModalInfo && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 10050,
          background: 'rgba(10, 35, 21, 0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
        }} onClick={() => setComboLimitModalInfo(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: '#111827', border: '2px solid #F59E0B', borderRadius: '24px',
            padding: '28px 20px', maxWidth: '440px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
            color: '#FFFFFF', boxShadow: '0 20px 50px rgba(0,0,0,0.5)', textAlign: 'center'
          }}>
            <div style={{ fontSize: '3.5rem', marginBottom: '12px' }}>🔒</div>
            <h2 style={{ fontSize: '1.3rem', fontWeight: 900, color: '#F59E0B', margin: '0 0 8px 0' }}>
              Combo Limit Reached!
            </h2>
            <p style={{ color: '#9CA3AF', fontSize: '0.88rem', lineHeight: 1.6, margin: '0 0 20px 0' }}>
              Your <strong style={{ color: '#FFD700' }}>{comboLimitModalInfo.planTier}</strong> plan allows a maximum of <strong style={{ color: '#FFFFFF' }}>{comboLimitModalInfo.maxCombos} combos</strong>. You currently have {comboLimitModalInfo.currentCount} active combos.
            </p>
            <div style={{
              background: 'rgba(255,255,255,0.05)', borderRadius: '14px', padding: '14px',
              border: '1px solid rgba(255,215,0,0.2)', marginBottom: '20px', textAlign: 'left'
            }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#FFD700', marginBottom: '6px' }}>👑 Upgrade your SaaS Plan to unlock:</div>
              <div style={{ fontSize: '0.78rem', color: '#D1D5DB', lineHeight: 1.5 }}>
                • <strong>Higher Tier Plans:</strong> Expanded Combo Deal quotas<br />
                • <strong>Enterprise / VIP Tiers:</strong> Unlimited Combos &amp; Full Automation
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => setComboLimitModalInfo(null)} style={{
                flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.2)',
                background: 'transparent', color: '#CCCCCC', fontWeight: 700, cursor: 'pointer'
              }}>Close</button>
              <button onClick={() => {
                setComboLimitModalInfo(null);
                setActiveTab('billing');
              }} style={{
                flex: 1, padding: '12px', borderRadius: '12px', border: 'none',
                background: 'linear-gradient(135deg, #FFD700, #F59E0B)', color: '#0A0A0A',
                fontWeight: 900, cursor: 'pointer', boxShadow: '0 4px 14px rgba(245,158,11,0.4)'
              }}>🚀 View Upgrade Plans</button>
            </div>
          </div>
        </div>
      )}

      {/* 🍳 Accept Order & Kitchen KDS Routing Modal */}
      {acceptRoutingModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.78)',
          zIndex: 10025,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '440px',
            width: '100%',
            maxHeight: '90dvh',
            overflowY: 'auto',
            boxSizing: 'border-box',
            padding: '22px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.1rem', color: 'var(--adm-primary)', minWidth: 0, flex: 1 }}>
                🍳 Accept Order & KDS Routing
              </strong>
              <button
                onClick={() => setAcceptRoutingModal(null)}
                aria-label="Close modal"
                style={{ background: '#F1F5F9', border: 'none', borderRadius: '50%', width: '38px', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', cursor: 'pointer', color: 'var(--adm-muted)', flexShrink: 0 }}
              >
                ✕
              </button>
            </div>

            <div style={{ background: 'var(--adm-surface-subtle)', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--adm-border)', overflowWrap: 'anywhere' }}>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-primary)' }}>
                {acceptRoutingModal.token_display
                  ? `⚡ Takeaway • Token ${acceptRoutingModal.token_display}`
                  : (isAdminCounterOrder(acceptRoutingModal) ? '⚡ Billing Counter' : (formatOrderLocation(acceptRoutingModal, mergedRestaurantInfo) || 'Takeaway'))
                } • {formatOrderLabel(acceptRoutingModal)}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--adm-muted)', marginTop: '2px' }}>
                Customer: {acceptRoutingModal.customer_name || 'Guest'} • Total: {getCurrencySymbol(settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹')}{formatPriceNumber(acceptRoutingModal.total_amount)}
              </div>
            </div>

            {acceptRoutingModal && isAdminCounterOrder(acceptRoutingModal) && (
              <div style={{
                background: '#FFFBEB',
                border: '1.5px solid #F59E0B',
                borderRadius: '12px',
                padding: '12px 14px',
                display: 'flex',
                gap: '10px',
                alignItems: 'flex-start'
              }}>
                <span style={{ fontSize: '1.2rem', lineHeight: 1 }}>⚡</span>
                <div>
                  <strong style={{ color: '#92400E', fontSize: '0.84rem', display: 'block', fontWeight: 800 }}>
                    Counter Order Staff Confirmation
                  </strong>
                  <span style={{ color: '#B45309', fontSize: '0.74rem', lineHeight: 1.4, display: 'block', marginTop: '2px' }}>
                    Confirm customer is physically present at the billing counter to authorize sending this order to the kitchen.
                  </span>
                </div>
              </div>
            )}

            <p style={{ fontSize: '0.82rem', color: 'var(--adm-text)', margin: 0, fontWeight: 700 }}>
              Where would you like to route this order for preparation?
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {(tenantCaps?.kds_enabled !== false && settingsForm.kds_screen_enabled !== 0 && settingsForm.kds_screen_enabled !== false) && (
                <>
                  <button
                    disabled={isRoutingSubmitting}
                    onClick={async () => {
                      if (isRoutingSubmitting) return;
                      setIsRoutingSubmitting(true);
                      try {
                        const targetId = acceptRoutingModal.id;
                        const isCounter = isAdminCounterOrder(acceptRoutingModal);
                        const extra = { sent_to_kds: 1 };
                        if (isCounter) {
                          extra.counter_acknowledgement = {
                            confirmed: true,
                            acknowledged_at: new Date().toISOString()
                          };
                        }
                        await handleUpdateStatus(targetId, 'kitchen', extra);
                        setAcceptRoutingModal(null);
                      } finally {
                        setIsRoutingSubmitting(false);
                      }
                    }}
                    style={{
                      padding: '14px',
                      borderRadius: '12px',
                      background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
                      color: '#38BDF8',
                      border: '1px solid #38BDF8',
                      fontWeight: 900,
                      fontSize: '0.92rem',
                      cursor: isRoutingSubmitting ? 'not-allowed' : 'pointer',
                      opacity: isRoutingSubmitting ? 0.7 : 1,
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px'
                    }}
                  >
                    <span style={{ fontSize: '1.4rem', flexShrink: 0 }}>🍳</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: 'block', color: '#F8FAFC' }}>
                        {isAutoPrintKotEnabled() ? 'Send to Kitchen KDS + Print KOT' : 'Send to Kitchen KDS Screen'}
                      </strong>
                      <span style={{ fontSize: '0.74rem', color: '#94A3B8', fontWeight: 600 }}>
                        {isAutoPrintKotEnabled()
                          ? 'Hot food, freshly cooked dishes • Auto-prints Kitchen KOT'
                          : 'Hot food, freshly cooked dishes for Chef Display'}
                      </span>
                    </div>
                  </button>

                  {!isAutoPrintKotEnabled() && (
                    <button
                      disabled={isRoutingSubmitting}
                      onClick={async () => {
                        if (isRoutingSubmitting) return;
                        setIsRoutingSubmitting(true);
                        try {
                          const targetOrder = acceptRoutingModal;
                          const isCounter = isAdminCounterOrder(targetOrder);
                          const extra = { sent_to_kds: 1, skipAutoKot: true };
                          if (isCounter) {
                            extra.counter_acknowledgement = {
                              confirmed: true,
                              acknowledged_at: new Date().toISOString()
                            };
                          }
                          await handleUpdateStatus(targetOrder.id, 'kitchen', extra);
                          handlePrintKOT(targetOrder);
                          setAcceptRoutingModal(null);
                        } finally {
                          setIsRoutingSubmitting(false);
                        }
                      }}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '12px',
                        background: '#F8FAFC',
                        color: '#0F172A',
                        border: '1px solid #CBD5E1',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: isRoutingSubmitting ? 'not-allowed' : 'pointer',
                        opacity: isRoutingSubmitting ? 0.7 : 1,
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px'
                      }}
                    >
                      <span style={{ fontSize: '1.25rem', flexShrink: 0 }}>🖨️</span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ display: 'block' }}>Send to Kitchen KDS + Print KOT</strong>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>Sends to Chef screen and prints paper KOT ticket</span>
                      </div>
                    </button>
                  )}
                </>
              )}

              <button
                disabled={isRoutingSubmitting}
                onClick={async () => {
                  if (isRoutingSubmitting) return;
                  setIsRoutingSubmitting(true);
                  try {
                    const targetId = acceptRoutingModal.id;
                    const isCounter = isAdminCounterOrder(acceptRoutingModal);
                    const extra = { sent_to_kds: 0, skipAutoKot: true };
                    if (isCounter) {
                      extra.counter_acknowledgement = {
                        confirmed: true,
                        acknowledged_at: new Date().toISOString()
                      };
                    }
                    await handleUpdateStatus(targetId, 'accepted', extra);
                    setAcceptRoutingModal(null);
                  } finally {
                    setIsRoutingSubmitting(false);
                  }
                }}
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: 'var(--adm-surface-subtle)',
                  color: 'var(--adm-primary)',
                  border: '1px solid var(--adm-border)',
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  cursor: isRoutingSubmitting ? 'not-allowed' : 'pointer',
                  opacity: isRoutingSubmitting ? 0.7 : 1,
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}
              >
                <span style={{ fontSize: '1.4rem', flexShrink: 0 }}>📦</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block' }}>Counter / Direct Fulfillment</strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--adm-muted)', fontWeight: 600 }}>Ready sweets, bakery, packaged items (Skips Kitchen KDS)</span>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🧾 Select Payment Mode Modal before Printing Bill */}
      {billOrderModal && billModalComputed && (() => {
        const {
          billData,
          liveBillData,
          isOrderSettledOrRemoved,
          hasBillSnapshotChanged,
          currency,
          upiId,
          currentQrSnapshotKey,
          settleLocationLabel,
          modalTaxTotal,
          modalServiceCharge
        } = billModalComputed;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Settle & Print Final Customer Bill"
            onClick={(e) => {
              if (e.target === e.currentTarget && !isSettlingOrder) {
                setSettleModalError('');
                setBillOrderModal(null);
              }
            }}
            style={{
              position: 'fixed',
              top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(15, 23, 42, 0.78)',
              zIndex: 10020,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: '#FFFFFF',
                borderRadius: '22px',
                maxWidth: '410px',
                width: '100%',
                maxHeight: '90dvh',
                overflowY: 'auto',
                boxSizing: 'border-box',
                padding: '20px',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.42)',
                textAlign: 'left',
                border: '1px solid #E2E8F0'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '12px' }}>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ fontSize: '1.12rem', fontWeight: 900, color: '#0F172A', margin: 0, lineHeight: 1.25 }}>
                    💳 Settle & Print Final Bill
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      color: '#0F766E',
                      background: '#F0FDFA',
                      border: '1px solid #99F6E4',
                      padding: '2px 8px',
                      borderRadius: '9999px'
                    }}>
                      {settleLocationLabel}
                    </span>
                    {billOrderModal.customer_name && (
                      <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 700 }}>
                        {billOrderModal.customer_name}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSettlingOrder}
                  onClick={() => {
                    if (isSettlingOrder) return;
                    setSettleModalError('');
                    setBillOrderModal(null);
                  }}
                  aria-label="Close payment modal"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '9999px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    color: '#475569',
                    fontSize: '0.92rem',
                    fontWeight: 900,
                    cursor: isSettlingOrder ? 'not-allowed' : 'pointer',
                    flexShrink: 0
                  }}
                >
                  ✕
                </button>
              </div>

              <div style={{
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '14px',
                padding: '12px 14px',
                marginBottom: '14px'
              }}>
                {billData.isMultiRound ? (
                  <span id="payment-modal-order-summary" style={{ fontSize: '0.76rem', color: '#0F766E', fontWeight: 800, display: 'block', marginBottom: '6px' }}>
                    Session Total: {currency}{billData.grandTotal} • {billData.totalRoundsCount} Rounds
                  </span>
                ) : (
                  <span id="payment-modal-order-summary" style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 700, display: 'block', marginBottom: '6px' }}>
                    Order No: {resolveBusinessOrderNumber(billOrderModal) || billOrderModal.id} • Total: {currency}{billOrderModal.total_amount}
                  </span>
                )}
                {(modalTaxTotal > 0 || modalServiceCharge > 0 || Number(billData.subtotal || 0) !== Number(billData.grandTotal || 0)) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', paddingBottom: '6px', marginBottom: '6px', borderBottom: '1px dashed #CBD5E1', fontSize: '0.76rem', color: '#475569', fontWeight: 600 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Subtotal</span>
                      <span>{currency}{formatPriceNumber(billData.subtotal)}</span>
                    </div>
                    {modalTaxTotal > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Taxes (GST)</span>
                        <span>{currency}{formatPriceNumber(modalTaxTotal)}</span>
                      </div>
                    )}
                    {modalServiceCharge > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Service Charge</span>
                        <span>{currency}{formatPriceNumber(modalServiceCharge)}</span>
                      </div>
                    )}
                    {Number(billData.savingsAmount || 0) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#047857' }}>
                        <span>Offer Savings</span>
                        <span>-{currency}{formatPriceNumber(billData.savingsAmount)}</span>
                      </div>
                    )}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#334155' }}>Final Payable</span>
                  <strong style={{ fontSize: '1.22rem', fontWeight: 900, color: '#0F172A' }}>
                    {currency}{formatPriceNumber(billData.grandTotal)}
                  </strong>
                </div>
              </div>

              {settleModalError && (
                <div style={{
                  marginBottom: '12px',
                  padding: '10px 12px',
                  background: '#FEF2F2',
                  border: '1px solid #FCA5A5',
                  borderRadius: '10px',
                  color: '#991B1B',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  lineHeight: 1.4
                }}>
                  ⚠ {settleModalError}
                </div>
              )}

              {isOrderSettledOrRemoved && (
                <div style={{ marginBottom: '14px', padding: '10px 12px', background: '#EFF6FF', border: '1px solid #93C5FD', borderRadius: '12px', textAlign: 'left' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#1E40AF', marginBottom: '6px' }}>
                    ℹ This order was already settled or removed in another update.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSettleModalError('');
                      setBillOrderModal(null);
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      background: '#2563EB',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Close Payment Modal
                  </button>
                </div>
              )}

              {hasBillSnapshotChanged && (
                <div style={{ marginBottom: '14px', padding: '10px 12px', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '12px', textAlign: 'left' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#92400E', marginBottom: '6px' }}>
                    ⚠ Order updated! New total: {currency}{formatPriceNumber(liveBillData.grandTotal)} ({liveBillData.totalRoundsCount} rounds)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSettleModalError('');
                      setBillOrderModal({ ...billOrderModal, __billSnapshot: liveBillData });
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      background: '#D97706',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Review & Use Updated Bill
                  </button>
                </div>
              )}

              {/* Dynamic UPI On-Screen QR Option */}
              {upiId && (
                <div style={{ marginBottom: '14px' }}>
                  <button
                    type="button"
                    onClick={() => setShowModalUpiQr(prev => !prev)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      background: showModalUpiQr ? '#EFF6FF' : '#F8FAFC',
                      border: '1px solid #BFDBFE',
                      borderRadius: '12px',
                      color: '#1D4ED8',
                      fontSize: '0.80rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <span>{showModalUpiQr ? '▲ Hide On-Screen UPI QR' : '📱 Show UPI QR Code on Screen'}</span>
                  </button>

                  {showModalUpiQr && (
                    modalUpiQrUrl && modalUpiQrSnapshotKey === currentQrSnapshotKey ? (
                      <div style={{ marginTop: '10px', padding: '12px', background: '#F8FAFC', borderRadius: '14px', border: '1.5px dashed #3B82F6', textAlign: 'center', animation: 'tqCardIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#1E40AF', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                          Scan & Pay via GPay • PhonePe • Paytm
                        </span>
                        <img src={modalUpiQrUrl} alt="UPI Payment QR" style={{ width: '150px', height: '150px', margin: '8px auto', display: 'block', borderRadius: '8px', background: '#FFFFFF', padding: '6px', border: '1px solid #E2E8F0' }} />
                        <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F172A' }}>
                          Pay Exact: {currency}{formatPriceNumber(billData.grandTotal)}
                        </div>
                        <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '2px', overflowWrap: 'anywhere', wordBreak: 'break-all' }}>
                          UPI ID: <strong>{upiId}</strong>
                        </div>
                      </div>
                    ) : (
                      <div style={{ marginTop: '8px', padding: '12px', background: '#F8FAFC', borderRadius: '12px', border: '1px dashed #CBD5E1', textAlign: 'center', fontSize: '0.76rem', color: '#64748B', fontWeight: 700 }}>
                        Generating UPI QR code...
                      </div>
                    )
                  )}
                </div>
              )}

              <label style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
                padding: '9px 12px',
                background: '#F8FAFC',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: '#334155',
                marginBottom: '14px',
                cursor: isSettlingOrder ? 'not-allowed' : 'pointer'
              }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input
                    type="checkbox"
                    checked={shouldPrintOnSettle}
                    disabled={isSettlingOrder}
                    onChange={(e) => setShouldPrintOnSettle(e.target.checked)}
                  />
                  <span>🖨️ Print paper bill receipt after settling</span>
                </span>
                {!shouldPrintOnSettle && (
                  <span style={{ fontSize: '0.70rem', color: '#0F766E', fontWeight: 700, paddingLeft: '22px' }}>
                    📱 Digital paid bill goes automatically to customer&apos;s phone
                  </span>
                )}
              </label>

              <p style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', margin: '0 0 10px 0' }}>
                Confirm Payment Received Via:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', marginBottom: '12px' }}>
                {[
                  { id: 'CASH', title: '💵 Cash Received', sub: 'Drawer / counter cash payment', bg: '#059669', color: '#FFFFFF' },
                  { id: 'UPI / QR', title: '📱 UPI / GPay / Paytm', sub: 'Customer scanned QR or paid via UPI', bg: '#2563EB', color: '#FFFFFF' },
                  { id: 'CARD', title: '💳 Credit / Debit Card', sub: 'POS swipe or tap machine', bg: '#7C3AED', color: '#FFFFFF' }
                ].map(m => {
                  const isThisSettling = isSettlingOrder && settlingMethod === m.id;
                  const isOtherSettling = isSettlingOrder && !isThisSettling;
                  const isBlocked = isSettlingOrder || hasBillSnapshotChanged || isOrderSettledOrRemoved;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      id={`settle-payment-btn-${m.id.toLowerCase().replace(/[^a-z]/g, '')}`}
                      disabled={isBlocked}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSettleAndCompleteOrder(billOrderModal, m.id, billData);
                      }}
                      style={{
                        background: (hasBillSnapshotChanged || isOrderSettledOrRemoved)
                          ? '#94A3B8'
                          : (isOtherSettling ? '#E2E8F0' : m.bg),
                        color: (hasBillSnapshotChanged || isOrderSettledOrRemoved)
                          ? '#FFFFFF'
                          : (isOtherSettling ? '#64748B' : m.color),
                        border: isThisSettling ? '2px solid #0F172A' : 'none',
                        padding: '11px 14px',
                        borderRadius: '12px',
                        fontWeight: 800,
                        cursor: isBlocked ? 'not-allowed' : 'pointer',
                        boxShadow: isBlocked ? 'none' : '0 4px 12px rgba(15, 23, 42, 0.14)',
                        opacity: hasBillSnapshotChanged ? 0.72 : (isOtherSettling ? 0.55 : 1),
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        textAlign: 'left',
                        touchAction: 'manipulation',
                        WebkitTapHighlightColor: 'transparent'
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.88rem', fontWeight: 900 }}>
                          {isThisSettling ? `⏳ Settling via ${m.id}...` : m.title}
                        </div>
                        <div style={{ fontSize: '0.70rem', opacity: 0.9, fontWeight: 600 }}>
                          {m.sub}
                        </div>
                      </div>
                      <span style={{ fontSize: '0.82rem', fontWeight: 900, whiteSpace: 'nowrap' }}>
                        {isThisSettling ? '⏳' : `${currency}${formatPriceNumber(billData.grandTotal)} →`}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={isSettlingOrder}
                onClick={() => {
                  if (isSettlingOrder) return;
                  setSettleModalError('');
                  setBillOrderModal(null);
                }}
                style={{
                  width: '100%',
                  background: '#F1F5F9',
                  border: '1px solid #E2E8F0',
                  borderRadius: '10px',
                  color: isSettlingOrder ? '#94A3B8' : '#475569',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: isSettlingOrder ? 'not-allowed' : 'pointer',
                  minHeight: '40px',
                  padding: '8px 18px'
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        );
      })()}

      {/* 📖 Interactive System Help & Video Guide Modal */}
      {showHelpModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TouchQR Owner Guide and Help Center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHelpModal(false);
          }}
          style={{
            position: 'fixed', inset: 0, zIndex: 11000,
            background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
        >
          <div style={{
            background: '#111827', border: '2px solid #DFBA67', borderRadius: '24px',
            padding: '24px', maxWidth: '640px', width: '100%', maxHeight: '90dvh',
            boxSizing: 'border-box',
            overflowY: 'auto', color: '#FFFFFF', boxShadow: '0 25px 60px rgba(0,0,0,0.9)',
            position: 'relative'
          }}>
            <button
              onClick={() => setShowHelpModal(false)}
              aria-label="Close help modal"
              style={{
                position: 'absolute', top: '14px', right: '14px',
                background: 'rgba(255,255,255,0.12)', border: 'none',
                color: '#FFFFFF', borderRadius: '50%', width: '38px', height: '38px',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid #1F2937', paddingBottom: '14px', paddingRight: '38px' }}>
              <span style={{ fontSize: '2rem', flexShrink: 0 }}>📖</span>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#DFBA67' }}>
                  TouchQR Owner Guide & Help Center
                </h3>
                <span style={{ fontSize: '0.82rem', color: '#9CA3AF' }}>
                  Learn how to manage your digital menu, QR standees, & live orders
                </span>
              </div>
            </div>

            {/* Quick 5 Step System Visual Guide */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>

              {/* Guide 1: Categories & Dishes */}
              <div style={{ background: '#1F2937', borderRadius: '16px', padding: '16px', border: '1px solid #374151' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#FFD700', marginBottom: '6px' }}>
                  📁 1. How to Add Categories & Dishes (व्यंजन कैसे जोड़ें)
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#D1D5DB', lineHeight: 1.6 }}>
                  <li>Click <strong>Menu Tab ➔ Category Manager ➔ "+ Add Category"</strong> (e.g. Starters, Sweets, Beverages).</li>
                  <li>Click <strong>"+ Add New Dish"</strong>: Enter dish name, Full/Half price, upload photo URL, and set veg/non-veg badge.</li>
                  <li>Toggle availability switches anytime to show or hide items live on customer smartphones.</li>
                </ul>
              </div>

              {/* Guide 2: Combo Deals Builder */}
              <div style={{ background: '#1F2937', borderRadius: '16px', padding: '16px', border: '1px solid #374151' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#FFD700', marginBottom: '6px' }}>
                  🍱 2. Combo Deals Builder (कॉम्बो डील्स कैसे बनाएं)
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#D1D5DB', lineHeight: 1.6 }}>
                  <li>Go to <strong>Menu Tab ➔ Combos ➔ "+ Add Combo"</strong>.</li>
                  <li>Enter Combo Name, set discounted price, and select included items to bundle together.</li>
                </ul>
              </div>

              {/* Guide 3: Space QR Generator & Printing */}
              {(() => {
                const helpTerms = getBusinessTerminology(mergedRestaurantInfo);
                const spSing = helpTerms.spaceSingular || 'Space';
                const spPlur = helpTerms.spacePlural || 'Spaces';
                const isCinemaHelp = helpTerms.serviceModel === 'cinema';
                const isHotelHelp = helpTerms.serviceModel === 'hotel';
                const sampleSpace = isCinemaHelp ? 'Seat A1' : isHotelHelp ? 'Room 101' : `${spSing} 4`;
                const servedText = isCinemaHelp ? 'Delivered to Seat' : isHotelHelp ? 'Delivered to Room' : `Served to ${spSing}`;
                return (
                  <>
                    <div style={{ background: '#1F2937', borderRadius: '16px', padding: '16px', border: '1px solid #374151' }}>
                      <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#FFD700', marginBottom: '6px' }}>
                        🖨️ 3. {spSing} QR Generator &amp; Printing (क्यूआर कोड स्टीकर)
                      </div>
                      <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#D1D5DB', lineHeight: 1.6 }}>
                        <li>Go to <strong>Setup Tab ➔ QR Standees</strong>.</li>
                        <li>Configure your {spPlur.toLowerCase()} ({spSing} 1, {spSing} 2, {spSing} 3...) or screens/seats for instant QR codes.</li>
                        <li>Click <strong>&quot;🖨️ Print All QR Standees&quot;</strong> to print identical framed standee stickers in 1-click!</li>
                      </ul>
                    </div>

                    {/* Guide 4: Live Kitchen Orders & Siren */}
                    <div style={{ background: '#1F2937', borderRadius: '16px', padding: '16px', border: '1px solid #374151' }}>
                      <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#FFD700', marginBottom: '6px' }}>
                        🔔 4. Live {helpTerms.serviceStation || 'Kitchen'} Siren &amp; KOT Management (लाइव ऑर्डर सायरन)
                      </div>
                      <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#D1D5DB', lineHeight: 1.6 }}>
                        <li>When a customer scans QR on {sampleSpace} and orders, your phone/laptop will ring a <strong>Live Order Alert Ringtone 🔊</strong>.</li>
                        <li>Click <strong>&quot;Accept Order&quot; ➔ &quot;Preparing&quot; ➔ &quot;{servedText}&quot; ➔ &quot;Complete &amp; Paid&quot;</strong>.</li>
                        <li>Click <strong>&quot;🖨️ Print Thermal Receipt KOT&quot;</strong> for kitchen printing.</li>
                      </ul>
                    </div>
                  </>
                );
              })()}

              {/* Guide 5: GPS Location & Settings */}
              <div style={{ background: '#1F2937', borderRadius: '16px', padding: '16px', border: '1px solid #374151' }}>
                <div style={{ fontSize: '0.92rem', fontWeight: 900, color: '#FFD700', marginBottom: '6px' }}>
                  📍 5. GPS Geo-Fencing & Profile Settings (सुरक्षा और प्रोफाइल)
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '0.82rem', color: '#D1D5DB', lineHeight: 1.6 }}>
                  <li>Go to <strong>Setup Tab ➔ Settings</strong> to update Logo, Phone Number, FSSAI License, & Currency.</li>
                  <li>Click <strong>"Enable Location"</strong> to auto-save GPS coordinates so customers outside your premises cannot place fake orders.</li>
                </ul>
              </div>

            </div>

            <button
              onClick={() => setShowHelpModal(false)}
              style={{
                width: '100%', marginTop: '20px', padding: '13px', borderRadius: '9999px',
                border: 'none', background: 'linear-gradient(135deg, #FFD700 0%, #D4AF37 100%)',
                color: '#0A0A0A', fontWeight: 900, fontSize: '0.9rem', cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(255,215,0,0.3)'
              }}
            >
              ✅ Got it! Return to Dashboard
            </button>
          </div>
        </div>
      )}

      {/* 🖨️ Custom Bluetooth Thermal Printer Setup Modal */}
      {showPrinterModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thermal Printer Setup & Pairing Guide"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowPrinterModal(false);
          }}
          style={{
            position: 'fixed', inset: 0, zIndex: 11000,
            background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
        >
          <div style={{
            background: '#111827', border: '2px solid #0EA5E9', borderRadius: '24px',
            padding: '24px', maxWidth: '540px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box', color: '#FFFFFF',
            boxShadow: '0 25px 60px rgba(0,0,0,0.9)', position: 'relative'
          }}>
            <button
              type="button"
              aria-label="Close printer setup modal"
              onClick={() => setShowPrinterModal(false)}
              style={{
                position: 'absolute', top: '16px', right: '16px',
                background: 'rgba(255,255,255,0.12)', border: 'none',
                color: '#FFFFFF', borderRadius: '50%', width: '32px', height: '32px',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid #1F2937', paddingBottom: '14px', paddingRight: '38px' }}>
              <span style={{ fontSize: '2rem' }}>🖨️</span>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#38BDF8' }}>
                  Thermal Printer Setup & Pairing Guide
                </h3>
                <span style={{ fontSize: '0.8rem', color: '#9CA3AF' }}>
                  58mm (2-inch) & 80mm (3-inch) ESC/POS Thermal Printers
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '0.84rem', color: '#E2E8F0' }}>
              <div style={{ background: '#1F2937', padding: '12px 14px', borderRadius: '12px', border: '1px solid #38BDF8' }}>
                <strong style={{ color: '#38BDF8', display: 'block', marginBottom: '4px', fontSize: '0.9rem' }}>💻 Counter Laptop / PC Setup:</strong>
                For zero-dialog instant printing on Windows/macOS/Linux: Launch Chrome with <code>--kiosk-printing</code> flag pointing to your admin URL.
              </div>

              <div style={{ background: '#1F2937', padding: '12px 14px', borderRadius: '12px', border: '1px solid #DFBA67' }}>
                <strong style={{ color: '#DFBA67', display: 'block', marginBottom: '4px', fontSize: '0.9rem' }}>📱 Android Phone / Tablet Setup:</strong>
                Supports native browser print or 1-tap direct RawBT ESC/POS printing (Install <em>RawBT Print Service</em> from Play Store).
              </div>

              <div style={{ background: '#1F2937', padding: '12px 14px', borderRadius: '12px', border: '1px solid #374151' }}>
                <strong style={{ color: '#9CA3AF', display: 'block', marginBottom: '4px' }}>📶 Bluetooth Thermal Pairing:</strong>
                Turn on thermal printer, pair via Bluetooth settings to <code>POS-58</code> or <code>POS-80</code> (PIN: <code>0000</code> or <code>1234</code>).
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '20px', flexWrap: 'wrap' }}>
              {(() => {
                const isDual = (settingsForm.printer_mode === 'dual' && Boolean(
                  restaurantInfo?.dual_printer_enabled === 1 ||
                  restaurantInfo?.permissions?.dual_printer_enabled ||
                  resolveTenantCapabilities(restaurantInfo, settingsForm)?.dual_printer_enabled
                ));
                const sampleProfile = resolveBusinessProfile({ ...(restaurantInfo || {}), ...(settingsForm || {}) });
                const sampleSpaceLabel = sampleProfile.service_model === 'cinema'
                  ? 'S1-A-1'
                  : sampleProfile.service_model === 'hotel'
                    ? 'Room 101'
                    : '1';
                const sampleItems = sampleProfile.service_model === 'cinema'
                  ? [{ name: 'Caramel Popcorn (Large)', quantity: 1, price: 220 }, { name: 'Cold Beverage', quantity: 1, price: 110 }]
                  : [{ name: 'Paneer Butter Masala', quantity: 1, price: 220 }, { name: 'Butter Naan', quantity: 2, price: 30 }];
                const sampleTotal = sampleProfile.service_model === 'cinema' ? 330 : 280;
                const sampleKOT = { id: 999, table_number: sampleSpaceLabel, ...(sampleProfile.service_model === 'cinema' ? { space_type: 'cinema_seat' } : sampleProfile.service_model === 'hotel' ? { space_type: 'room' } : {}), customer_name: 'Sample Guest', total_amount: sampleTotal, items: sampleItems };
                const sampleBill = { id: 999, table_number: sampleSpaceLabel, ...(sampleProfile.service_model === 'cinema' ? { space_type: 'cinema_seat' } : sampleProfile.service_model === 'hotel' ? { space_type: 'room' } : {}), customer_name: 'Sample Guest', total_amount: sampleTotal, items: sampleItems };

                return isDual ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPrinterModal(false);
                        handleTestPrinterOutput(sampleKOT, 'kot');
                      }}
                      style={{
                        flex: 1, minWidth: '140px', padding: '10px 14px', borderRadius: '9999px', border: 'none',
                        background: '#F59E0B', color: '#000', fontWeight: 900, fontSize: '0.80rem', cursor: 'pointer'
                      }}
                    >
                      🍳 Test Kitchen KOT
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPrinterModal(false);
                        handleTestPrinterOutput(sampleBill, 'bill');
                      }}
                      style={{
                        flex: 1, minWidth: '140px', padding: '10px 14px', borderRadius: '9999px', border: 'none',
                        background: '#0284C7', color: '#FFF', fontWeight: 900, fontSize: '0.80rem', cursor: 'pointer'
                      }}
                    >
                      🧾 Test Counter Bill
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPrinterModal(false);
                        handleTestPrinterOutput(sampleKOT, 'kot');
                      }}
                      style={{
                        flex: 1, minWidth: '140px', padding: '10px 14px', borderRadius: '9999px', border: 'none',
                        background: 'linear-gradient(135deg, #0EA5E9 0%, #0284C7 100%)',
                        color: '#FFFFFF', fontWeight: 900, fontSize: '0.80rem', cursor: 'pointer'
                      }}
                    >
                      ⚡ Test KOT Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPrinterModal(false);
                        handleTestPrinterOutput(sampleBill, 'bill');
                      }}
                      style={{
                        flex: 1, minWidth: '140px', padding: '10px 14px', borderRadius: '9999px', border: 'none',
                        background: '#10B981', color: '#FFFFFF', fontWeight: 900, fontSize: '0.80rem', cursor: 'pointer'
                      }}
                    >
                      🧾 Test Customer Bill
                    </button>
                  </>
                );
              })()}
              <button
                onClick={() => setShowPrinterModal(false)}
                style={{
                  padding: '10px 18px', borderRadius: '9999px', border: '1px solid #374151',
                  background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 💳 Payment Checkout Modal */}
      {showPaymentModal && (() => {
        const modalPlanTier = paymentModalPlan || restaurantInfo?.plan_tier || 'pro';
        const isCurrentPlan = modalPlanTier.toLowerCase() === String(restaurantInfo?.plan_tier || '').toLowerCase();
        const modalPlanPrice = isCurrentPlan
          ? (Number(restaurantInfo?.custom_plan_price) > 0
            ? Number(restaurantInfo.custom_plan_price)
            : (restaurantInfo?.plan_price !== undefined && restaurantInfo?.plan_price !== null && Number(restaurantInfo.plan_price) > 0
              ? Number(restaurantInfo.plan_price)
              : null))
          : null;
        return (
          <PaymentModal
            restoInfo={restaurantInfo}
            token={token}
            planTier={modalPlanTier}
            planPrice={modalPlanPrice}
            currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
            onClose={() => {
              try { sessionStorage.removeItem('billing_intent'); } catch {}
              setShowPaymentModal(false);
              setPaymentModalPlan(null);
            }}
            onSuccess={(res) => {
              try { sessionStorage.removeItem('billing_intent'); } catch {}
              const isYearlyOneTime = res?.mode === 'one_time_order' || res?.billing_cycle === 'yearly';
              setToastMessage(isYearlyOneTime
                ? '🎉 Yearly Payment Successful! Your 1-year plan is now active (no auto-debit).'
                : '🎉 Cashfree UPI AutoPay Authorized! Automatic monthly billing is active.');
              setTimeout(() => setToastMessage(''), 4000);
              loadData(true);
              setBillingRefreshSeq(seq => seq + 1);
              setShowPaymentModal(false);
              setPaymentModalPlan(null);
            }}
          />
        );
      })()}

      {/* 🌙 Day-End Closing & Cashier Shift Modal */}
      {showDayClosingModal && (
        <DayClosingModal
          isOpen={showDayClosingModal}
          onClose={() => setShowDayClosingModal(false)}
          token={token}
          restaurantInfo={restaurantInfo}
          settingsForm={settingsForm}
          onSilentPrint={silentIframePrint}
        />
      )}

      {/* 🔔 Floating Toast Notification Banner */}
      {toastMessage && (
        <div style={{
          position: 'fixed', bottom: 'calc(74px + env(safe-area-inset-bottom, 0px))', left: '50%', transform: 'translateX(-50%)',
          zIndex: 12000, background: '#0A2315', color: '#DFBA67', border: '2px solid #DFBA67',
          padding: '10px 18px', borderRadius: '9999px', fontWeight: 900, fontSize: '0.84rem',
          maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', textAlign: 'center',
          boxShadow: '0 10px 30px rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', gap: '8px'
        }}>
          {toastMessage}
        </div>
      )}

      {/* 🛎️ Live New Incoming Order Visual Banner (Cross-Tab) */}
      {incomingOrderAlert && (
        <div
          role="status"
          aria-live="assertive"
          style={{
            position: 'fixed',
            top: 'max(14px, env(safe-area-inset-top, 14px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 12100,
            background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
            color: '#FFFFFF',
            padding: '10px 14px',
            borderRadius: '14px',
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.38)',
            border: '1.5px solid #F59E0B',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
            maxWidth: '94vw',
            width: 'max-content'
          }}
        >
          <span style={{ fontSize: '1.15rem', lineHeight: 1 }}>🛎️</span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span>
                {incomingOrderAlert.count > 1
                  ? `${incomingOrderAlert.count} New Orders Received`
                  : `New Order ${incomingOrderAlert.orderLabel}`}
              </span>
              {incomingOrderAlert.isPaid && (
                <span style={{ background: '#16A34A', color: '#FFFFFF', fontSize: '0.66rem', fontWeight: 900, padding: '2px 6px', borderRadius: '6px' }}>
                  PAID
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.76rem', color: '#CBD5E1', fontWeight: 600 }}>
              {incomingOrderAlert.locationLabel} • {incomingOrderAlert.totalText}
            </div>
          </div>
          {incomingOrderAlert.needsAudioUnlock && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await unlockNotificationSound();
                  playWaiterAlert();
                  setIsAudioReady(true);
                  setIncomingOrderAlert(prev => prev ? { ...prev, needsAudioUnlock: false } : null);
                } catch (_) { }
              }}
              style={{
                background: 'rgba(245, 158, 11, 0.2)',
                color: '#FDE68A',
                border: '1px solid rgba(245, 158, 11, 0.5)',
                padding: '6px 10px',
                borderRadius: '8px',
                fontSize: '0.74rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              🔇 Enable Sound
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab('orders');
              setIncomingOrderAlert(null);
            }}
            style={{
              background: '#F59E0B',
              color: '#0F172A',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '0.76rem',
              fontWeight: 900,
              cursor: 'pointer'
            }}
          >
            View Orders →
          </button>
          <button
            type="button"
            aria-label="Dismiss new order alert"
            onClick={() => setIncomingOrderAlert(null)}
            style={{
              background: 'rgba(255,255,255,0.14)',
              border: 'none',
              color: '#FFFFFF',
              borderRadius: '50%',
              width: '24px',
              height: '24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* 🖨️ Thermal Printer Toast Notification */}
      {printToast && (
        <div style={{
          position: 'fixed',
          bottom: toastMessage
            ? 'calc(126px + env(safe-area-inset-bottom, 0px))'
            : 'calc(76px + env(safe-area-inset-bottom, 0px))',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 12000,
          background: printToast.type === 'success' ? '#0A2315' : '#7F1D1D',
          color: '#FFFFFF',
          padding: '10px 18px',
          borderRadius: '9999px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '0.85rem',
          fontWeight: 800,
          border: `1.5px solid ${printToast.type === 'success' ? '#22C55E' : '#EF4444'}`,
          maxWidth: '90vw'
        }}>
          <span>{printToast.message}</span>
          {printToast.type === 'error' && printToast.order && (
            <button
              type="button"
              onClick={() => {
                setPrintToast(null);
                if (printToast.printType === 'kot') {
                  handlePrintKOT(printToast.order);
                } else {
                  handlePrintCustomerBill(printToast.order, printToast.paymentMode, printToast.billDataOverride ?? null);
                }
              }}
              style={{
                background: '#EF4444',
                color: '#FFF',
                border: 'none',
                padding: '4px 10px',
                borderRadius: '12px',
                fontSize: '0.75rem',
                fontWeight: 900,
                cursor: 'pointer'
              }}
            >
              🔄 Retry
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss print notification"
            onClick={() => setPrintToast(null)}
            style={{
              background: 'rgba(255,255,255,0.18)',
              border: 'none',
              color: '#FFFFFF',
              borderRadius: '50%',
              width: '22px',
              height: '22px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

