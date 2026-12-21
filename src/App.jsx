import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
const EMPTY_CART_SLICE = [];
const useIsomorphicLayoutEffect = (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof window.requestAnimationFrame === 'function') ? useLayoutEffect : useEffect;
import CustomerHeader from './components/CustomerHeader';
import MenuCardItem from './components/MenuCardItem';
import SearchBar from './components/SearchBar';
import CategoryJumpRail from './components/CategoryJumpRail';
import DishCard from './components/DishCard';
import BottomDock from './components/BottomDock';
import Footer from './components/Footer';
import { fetchRestaurantInfo, fetchCategories, fetchDishes, toggleDishAvailability, deleteDish, createDirectOrder, trackOrderStatus, fetchActiveTableOrder, subscribeOrderLiveStream, fetchCombos, verifyCustomerPgOrder, fetchAdminSubscriptionStatus } from './api/client';
import { LayoutList, Grid, BookOpen, X, Sparkles, ShieldAlert, Phone, Plus, Edit3, Trash2, LogOut, Settings, Crown, CheckCircle, MessageSquare, XCircle } from 'lucide-react';
import CategoryImage from './components/CategoryImage';
import DietBadgeIcon from './components/Common/DietBadgeIcon';
import { resolveImageUrl, getDishImageUrl, getComboImageUrl } from './utils/imageHelper';
import { isValidQrTokenFormat, normalizeSpaceType, normalizeSpaceNumber } from './utils/qrSecurity';
import { resolveTheme, DEFAULT_THEME } from './constants/themes';
import { getCurrencySymbol, formatPriceNumber, formatPrice } from './utils/currencyHelper';
import { getValidDishModifiers } from './utils/billingHelper';
import { roundOfferCurrency } from './utils/offerPricing';
import { triggerHaptic } from './utils/haptics';
import { triggerFlyToCart } from './utils/flyToCart';
import ErrorBoundary from './components/ErrorBoundary';
import {
  clearBrowserCachesSafe,
  tryReserveChunkReload,
  readLastChunkReloadAt,
  performCacheBustedReload,
  clearChunkReloadGuards,
  safeStorageGet,
  safeStorageSet,
  safeStorageRemove
} from './utils/chunkRecovery';
import {
  isFlagEnabled,
  isCustomDomainHost,
  parseCustomerSpaceFromLocation,
  isCustomerSpaceValid,
  buildScopedStorageKey,
  sanitizeHttpUrl,
  openSafeExternalUrl,
  stripBadgeEmojis
} from './utils/customerHelpers';
import { formatOrderLabel, resolveBusinessOrderNumber } from './utils/orderNumberHelper';
import { resolveComboMeta } from './utils/comboHelper';
import { normalizeDishDietType } from './utils/dietHelper';
import { getComboTerminology, isAuthoritativePureVeg, resolveBusinessProfile } from './utils/businessTaxonomy';

// Robust Lazy Loading with automatic retry on new production deploys
const lazyWithRetry = (componentImport) =>
  lazy(async () => {
    try {
      const mod = await componentImport();
      if (!mod || !mod.default) {
        throw new Error('Chunk module resolved without default export (stale deploy)');
      }
      return mod;
    } catch (error) {
      console.warn('Chunk loading failed, reloading for updated deploy...', error);
      await Promise.race([clearBrowserCachesSafe(), new Promise(r => setTimeout(r, 600))]);
      const recentReload = readLastChunkReloadAt();
      const reloadAlreadyInFlight = Boolean(recentReload && (Date.now() - recentReload < 2000));
      if (tryReserveChunkReload() && typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
        try {
          performCacheBustedReload();
          return await new Promise((_, reject) => setTimeout(() => reject(error), 3500));
        } catch { }
      } else if (reloadAlreadyInFlight) {
        // Wait briefly so a parallel vite:preloadError reload finishes without flashing ErrorBoundary
        return await new Promise((_, reject) => setTimeout(() => reject(error), 1500));
      }
      throw error;
    }
  });

const AdminDashboard = lazyWithRetry(() => import('./components/Admin/AdminDashboard'));
const OnboardingSetup = lazyWithRetry(() => import('./components/Admin/OnboardingSetup'));
const LandingPage = lazyWithRetry(() => import('./components/Landing/LandingPage'));
const AdminLogin = lazyWithRetry(() => import('./components/Admin/AdminLogin'));
const SuperAdminLogin = lazyWithRetry(() => import('./components/SuperAdmin/SuperAdminLogin'));
const SuperAdminDashboard = lazyWithRetry(() => import('./components/SuperAdmin/SuperAdminDashboard'));
const RegisterPage = lazyWithRetry(() => import('./components/RegisterPage'));
const SubscriptionBillingPage = lazyWithRetry(() => import('./components/SubscriptionBillingPage'));
const PrivacyPolicy = lazyWithRetry(() => import('./components/Legal/PrivacyPolicy'));
const TermsOfService = lazyWithRetry(() => import('./components/Legal/TermsOfService'));
const RefundPolicy = lazyWithRetry(() => import('./components/Legal/RefundPolicy'));
const SecurityPolicy = lazyWithRetry(() => import('./components/Legal/SecurityPolicy'));
const ContactSupport = lazyWithRetry(() => import('./components/Legal/ContactSupport'));
const OwnerLoginModal = lazyWithRetry(() => import('./components/Landing/components/OwnerLoginModal'));
const StandaloneKdsPage = lazyWithRetry(() => import('./components/Admin/views/StandaloneKdsPage'));
const StandaloneRunnerPage = lazyWithRetry(() => import('./components/Admin/views/StandaloneRunnerPage'));
const StandaloneHotelStaffPage = lazyWithRetry(() => import('./components/Admin/views/StandaloneHotelStaffPage'));
const StandaloneWaiterPage = lazyWithRetry(() => import('./components/Admin/views/StandaloneWaiterPage'));
const StandaloneTokenBoardPage = lazyWithRetry(() => import('./components/StandaloneTokenBoardPage'));
const PresenceVerificationModal = lazyWithRetry(() => import('./components/PresenceVerificationModal'));
const DishModal = lazyWithRetry(() => import('./components/DishModal'));
const ComboModal = lazyWithRetry(() => import('./components/ComboModal'));
const RestaurantInfoModal = lazyWithRetry(() => import('./components/RestaurantInfoModal'));
const DishFormModal = lazyWithRetry(() => import('./components/Admin/DishFormModal'));
const CategoryFormModal = lazyWithRetry(() => import('./components/Admin/CategoryFormModal'));
const ServiceRequestModal = lazyWithRetry(() => import('./components/ServiceRequestModal'));
const CustomerReviewModal = lazyWithRetry(() => import('./components/CustomerReviewModal'));
const BillCompletedModal = lazyWithRetry(() => import('./components/BillCompletedModal'));
const CinemaPrepaidModal = lazyWithRetry(() => import('./components/CinemaPrepaidModal'));

// Pure URL helper functions declared at module level
export const getSlugFromUrl = () => {
  const rawPath = window.location.pathname || '';
  const path = rawPath.toLowerCase().replace(/\/+$/, '') || '/';
  const querySlug = typeof window !== 'undefined'
    ? (new URLSearchParams(window.location.search).get('slug') || '').trim()
    : '';
  if (!rawPath || path === '/' || path === '/admin' || path === '/super-admin' || path === '/superadmin' || path === '/register' || path === '/billing') {
    return (!rawPath || path === '/' || path === '/admin') ? querySlug : '';
  }

  if (path.startsWith('/r/')) {
    const parts = rawPath.split(/\/r\//i)[1]?.split('/').filter(Boolean) || [];
    return parts[0] || querySlug || '';
  }

  const cleanPath = rawPath.startsWith('/') ? rawPath.slice(1) : rawPath;
  const parts = cleanPath.split('/').filter(Boolean);
  const candidate = parts[0] || '';
  const lowerCandidate = candidate.toLowerCase();

  const reservedSegments = [
    'menu', 'admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets',
    'register', 'billing', 'kitchen', 'privacy', 'terms', 'privacy-policy',
    'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support',
    'table', 'cabin', 'room', 'vip', 'cinema', 'cinema_seat', 'seat', 'counter', 'takeaway'
  ];
  if (reservedSegments.includes(lowerCandidate)) {
    const slugFallbackAllowed =
      candidate.toLowerCase() === 'menu' ||
      candidate.toLowerCase() === 'admin' ||
      ['table', 'cabin', 'room', 'vip', 'cinema', 'cinema_seat', 'seat', 'counter', 'takeaway'].includes(lowerCandidate);
    return slugFallbackAllowed ? querySlug : '';
  }

  return candidate || querySlug || '';
};

export const isSlugKitchenPath = (rawPath) => {
  if (!rawPath) return false;
  const cleanPath = String(rawPath).toLowerCase().replace(/\/$/, '');
  if (cleanPath === '/kitchen' || cleanPath === 'kitchen') {
    return true;
  }
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'kitchen') {
    const slugCandidate = parts[0];
    return !['admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets', 'register', 'billing', 'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support'].includes(slugCandidate);
  }
  if (parts.length === 3 && parts[0] === 'r' && parts[2] === 'kitchen') {
    return true;
  }
  return false;
};

export const isSlugRunnerPath = (rawPath) => {
  if (!rawPath) return false;
  const cleanPath = String(rawPath).toLowerCase().replace(/\/$/, '');
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'runner') {
    const slugCandidate = parts[0];
    return !['admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets', 'register', 'billing', 'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support'].includes(slugCandidate);
  }
  if (parts.length === 3 && parts[0] === 'r' && parts[2] === 'runner') {
    return true;
  }
  return false;
};

export const isSlugHotelStaffPath = (rawPath) => {
  if (!rawPath) return false;
  const cleanPath = String(rawPath).toLowerCase().replace(/\/$/, '');
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'staff') {
    const slugCandidate = parts[0];
    return !['admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets', 'register', 'billing', 'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support'].includes(slugCandidate);
  }
  if (parts.length === 3 && parts[0] === 'r' && parts[2] === 'staff') {
    return true;
  }
  return false;
};

export const isSlugTokensPath = (rawPath) => {
  if (!rawPath) return false;
  const cleanPath = String(rawPath).toLowerCase().replace(/\/$/, '');
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'tokens') {
    const slugCandidate = parts[0];
    return !['admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets', 'register', 'billing', 'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support'].includes(slugCandidate);
  }
  if (parts.length === 3 && parts[0] === 'r' && parts[2] === 'tokens') {
    return true;
  }
  return false;
};

export const isSlugWaiterPath = (rawPath) => {
  if (!rawPath) return false;
  const cleanPath = String(rawPath).toLowerCase().replace(/\/$/, '');
  const parts = cleanPath.split('/').filter(Boolean);
  if (parts.length === 2 && parts[1] === 'waiter') {
    const slugCandidate = parts[0];
    return !['admin', 'superadmin', 'super-admin', 'api', 'uploads', 'assets', 'register', 'billing', 'privacy', 'terms', 'privacy-policy', 'terms-of-service', 'refund-policy', 'refunds', 'security', 'contact', 'support'].includes(slugCandidate);
  }
  if (parts.length === 3 && parts[0] === 'r' && parts[2] === 'waiter') {
    return true;
  }
  return false;
};

export default function App() {
  // 1. Canonical Scanned QR Identity from URL
  const getSpaceInfoFromUrl = () => {
    const { type, num, token } = parseCustomerSpaceFromLocation(window.location.search, window.location.pathname);

    const isScanned = Boolean(type && num);
    const isValidTokenShape = Boolean(token && isValidQrTokenFormat(token));

    let label = '';
    let badge = '';
    if (isScanned) {
      if (type === 'cinema_seat') {
        const cMatch = String(num).match(/^(?:screen\s*(\d+)[\s\-_•|]+row\s*([a-zA-Z0-9]+)[\s\-_•|]+seat\s*(\d+)|s?(\d+)[\-_:]([a-zA-Z0-9]+)[\-_:](\d+))/i);
        if (cMatch) {
          const sc = cMatch[1] || cMatch[4];
          const rw = (cMatch[2] || cMatch[5]).toUpperCase();
          const st = cMatch[3] || cMatch[6];
          label = `Screen ${sc} • Row ${rw} • Seat ${st}`;
          badge = `🎬 Screen ${sc} • Row ${rw} • Seat ${st}`;
        } else {
          label = `Seat ${num}`;
          badge = `🎬 Seat ${num}`;
        }
      }
      else if (type === 'counter') { label = 'Billing Counter'; badge = '⚡ Billing Counter'; }
      else if (type === 'cabin') { label = `Cabin ${num}`; badge = `🛋️ Cabin ${num}`; }
      else if (type === 'room') { label = `Room ${num}`; badge = `🏨 Room ${num}`; }
      else if (type === 'vip') { label = `VIP ${num}`; badge = `👑 VIP ${num}`; }
      else { label = `Table ${num}`; badge = `🍽️ Table ${num}`; }
    }

    return {
      isScanned,
      type,
      num,
      token,
      isValidTokenShape,
      label,
      badge
    };
  };

  // Menu Data State (Declared at top of component to avoid TDZ access)
  const [info, setInfo] = useState(null);

  // Master dietary profile resolution for Pure Veg compliance
  const isPureVegResto = isAuthoritativePureVeg(info);
  const initialSpaceInfo = getSpaceInfoFromUrl();
  const initialTableNum = initialSpaceInfo.num;
  const [currentTableNum, setCurrentTableNum] = useState(initialSpaceInfo.num);
  const [currentSpaceType, setCurrentSpaceType] = useState(initialSpaceInfo.type);
  const [currentTableToken, setCurrentTableToken] = useState(initialSpaceInfo.token);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isPostBillViewOnly, setIsPostBillViewOnly] = useState(false);
  const [autoKillSeconds, setAutoKillSeconds] = useState(null);
  const [billCompletedModal, setBillCompletedModal] = useState(null);
  const [showRunningOrderModal, setShowRunningOrderModal] = useState(false);
  const [lastCompletedBill, setLastCompletedBill] = useState(null);
  const [completedSpaceSnapshot, setCompletedSpaceSnapshot] = useState(null);
  const handledSettledOrderIdsRef = useRef(new Set());
  const lastActiveTableOrderIdRef = useRef(null);

  const buildViewOnlyUrl = () => {
    const pathSlug = getSlugFromUrl();
    if (pathSlug) return `/${pathSlug}?view=1`;
    return isCustomDomainHost(typeof window !== 'undefined' ? window.location.hostname : '') ? '/?view=1' : ((window.location.pathname || '/') + '?view=1');
  };

  const buildCleanTenantUrl = () => {
    if (typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)) {
      return '/';
    }
    const currentSlug = getSlugFromUrl() || (info && info.slug) || '';
    return currentSlug ? `/${currentSlug}` : '/';
  };

  // Validate if the table/space number exists within the restaurant's configured capacity & has valid token shape
  const isSpaceNumberValid = () => {
    const tokenShapeOk = currentTableToken
      ? isValidQrTokenFormat(currentTableToken)
      : initialSpaceInfo.isValidTokenShape;
    return isCustomerSpaceValid({
      currentTableNum,
      currentSpaceType: currentSpaceType || initialSpaceInfo.type,
      hasValidTokenShape: tokenShapeOk,
      info
    });
  };

  const isViewOnlyUrl = Boolean(
    new URLSearchParams(window.location.search).get('view') === '1' ||
    new URLSearchParams(window.location.search).get('view_only') === 'true' ||
    new URLSearchParams(window.location.search).get('mode') === 'view'
  );

  const isTableValid = isSpaceNumberValid();
  // Effective Table Number (Empty if session expired or scanned QR identity is unverified/invalid/out-of-range)
  const effectiveTableNum = (sessionExpired || isPostBillViewOnly || isViewOnlyUrl || !isTableValid) ? '' : currentTableNum;

  const formatCustomerLocation = (raw, overrideSpaceType = null) => {
    const target = raw !== undefined && raw !== null ? String(raw).trim() : String(effectiveTableNum || '').trim();
    if (!target) return '';
    const activeType = (overrideSpaceType || currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
    const isCinema = activeType === 'cinema_seat' || activeType === 'cinema' || target.toLowerCase().includes('screen') || target.toLowerCase().includes('seat');

    if (activeType === 'counter' || target.toLowerCase().includes('counter')) {
      return '🧾 Counter Order';
    }

    const cMatch = target.match(/^S?(\d+)[- •,_:]+(?:Row[- ]*)?([A-Za-z0-9]+)[- •,_:]+(?:Seat[- ]*)?(\d+)$/i) ||
      target.match(/Screen\s*(\d+)\s*[-•,|]\s*Row\s*([A-Za-z0-9]+)\s*[-•,|]\s*Seat\s*(\d+)/i);
    if (cMatch) {
      return `🎬 Screen ${cMatch[1]} • Row ${cMatch[2].toUpperCase()} • Seat ${cMatch[3]}`;
    }
    if (isCinema) {
      if (target.toLowerCase().startsWith('screen')) return `🎬 ${target}`;
      return `🎬 Seat ${target.replace(/^seat\s*#?/i, '')}`;
    }
    if (/^cabin\s*#?\d+/i.test(target) || activeType === 'cabin') {
      return `🛋️ ${target.toLowerCase().startsWith('cabin') ? target : `Cabin ${target}`}`;
    }
    if (/^room\s*#?\d+/i.test(target) || activeType === 'room' || (!['table', 'cabin', 'vip', 'cinema_seat', 'cinema'].includes(activeType) && isHotelVenue)) {
      return `🏨 ${target.toLowerCase().startsWith('room') ? target : `Room ${target}`}`;
    }
    if (/^vip\s*#?\d+/i.test(target) || activeType === 'vip') {
      return `👑 ${target.toLowerCase().startsWith('vip') ? target.toUpperCase() : `VIP ${target}`}`;
    }
    if (/^[\p{Extended_Pictographic}\u2000-\u3300]/u.test(target)) {
      return target;
    }
    return `🍽️ Table ${target.replace(/^table\s*#?/i, '')}`;
  };

  const getDynamicSpaceLabel = (raw, overrideSpaceType = null) => formatCustomerLocation(raw, overrideSpaceType);

  const hasScannedSpace = Boolean(
    currentTableNum &&
    String(currentTableNum).trim() !== '' &&
    (currentTableToken ? isValidQrTokenFormat(currentTableToken) : initialSpaceInfo.isValidTokenShape) &&
    isTableValid &&
    effectiveTableNum
  );

  // Check if Scanned Space is Paused / Inactive by Admin
  const isCurrentSpacePaused = useMemo(() => {
    if (!info?.inactive_spaces) return false;
    const targetType = normalizeSpaceType(currentSpaceType || initialSpaceInfo.type || 'table');
    const targetNum = normalizeSpaceNumber(effectiveTableNum || currentTableNum || initialSpaceInfo.num || '');
    if (!targetNum) return false;
    const key = `${targetType}:${targetNum}`.toLowerCase();
    const inactiveList = String(info.inactive_spaces)
      .split(',')
      .map(s => {
        const raw = s.trim();
        if (!raw) return '';
        const idx = raw.indexOf(':');
        if (idx > 0) {
          const st = normalizeSpaceType(raw.slice(0, idx));
          const sn = normalizeSpaceNumber(raw.slice(idx + 1));
          return sn ? `${st}:${sn}`.toLowerCase() : '';
        }
        return normalizeSpaceNumber(raw).toLowerCase();
      })
      .filter(Boolean);
    return inactiveList.includes(key) || inactiveList.includes(targetNum.toLowerCase());
  }, [info?.inactive_spaces, currentSpaceType, initialSpaceInfo, effectiveTableNum, currentTableNum]);

  const explicitScannedSpace = String(currentSpaceType || initialSpaceInfo?.type || info?.table_prefix || '').toLowerCase();
  const isCounterSpace = Boolean(
    explicitScannedSpace === 'counter' ||
    String(currentTableNum || '').trim().toUpperCase() === 'COUNTER'
  );

  // Direct Table Ordering (or Counter QR Ordering) is active ONLY when:
  // 1. Not in view-only URL mode / expired / paused
  // 2. An authenticated space QR code is scanned with valid token (hasScannedSpace)
  // 3. For counter: counter_ordering_enabled; for spaces: direct_ordering_enabled & plan permission
  const isDirectOrderingActive = Boolean(
    !isViewOnlyUrl &&
    !isPostBillViewOnly &&
    !isCurrentSpacePaused &&
    hasScannedSpace &&
    info && (
      isCounterSpace
        ? (
          !(info.counter_ordering_enabled === false || info.counter_ordering_enabled === 0 || info.counter_ordering_enabled === '0' || info.counter_ordering_enabled === 'false') &&
          (isFlagEnabled(info.counter_ordering_enabled, false) || Boolean(initialSpaceInfo.isValidTokenShape && info.resto_type !== 'cinema' && info.business_type !== 'cinema_theatre'))
        )
        : (
          isFlagEnabled(info.direct_ordering_enabled, false) &&
          isFlagEnabled(info.permissions?.direct_ordering_enabled, true)
        )
    )
  );

  const isCinemaVenue = Boolean(
    !isCounterSpace && (
      explicitScannedSpace === 'cinema_seat' ||
      explicitScannedSpace === 'cinema' ||
      (!['table', 'cabin', 'vip', 'room'].includes(explicitScannedSpace) && (
        info?.business_type === 'cinema_theatre' ||
        info?.service_model === 'cinema' ||
        info?.service_model === 'seat_service'
      )) ||
      String(currentTableNum || '').toLowerCase().includes('screen') ||
      String(currentTableNum || '').toLowerCase().includes('seat')
    )
  );

  const isHotelVenue = Boolean(
    !isCounterSpace &&
    !isCinemaVenue && (
      explicitScannedSpace === 'room' ||
      (!['table', 'cabin', 'vip'].includes(explicitScannedSpace) && (
        info?.business_type === 'hotel_resort' ||
        info?.service_model === 'hotel' ||
        info?.service_model === 'in_room_dining'
      )) ||
      String(currentTableNum || '').toLowerCase().includes('room')
    )
  );

  // Language State ('en' or 'hi')
  const [lang, setLang] = useState('en');

  // Network Connectivity State (Online / Offline detection)
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const chunkGuardTimer = setTimeout(() => {
      clearChunkReloadGuards();
    }, 15000);
    const handleStorageSync = (e) => {
      if (!e || !e.key) return;
      const cleanVal = (v) => (v && v !== 'undefined' && v !== 'null') ? v : '';
      if (e.key === 'touchqr_admin_token') {
        const next = cleanVal(e.newValue);
        adminTokenRef.current = next;
        setAdminToken(next);
      } else if (e.key === 'touchqr_admin_user') {
        setAdminUsername(cleanVal(e.newValue));
      } else if (e.key === 'touchqr_admin_slug') {
        setAdminSlug(cleanVal(e.newValue));
      } else if (e.key === 'touchqr_superadmin_impersonating') {
        setIsImpersonating(e.newValue === 'true');
      } else if (e.key === 'touchqr_impersonated_resto_name') {
        setImpersonatedRestoName(cleanVal(e.newValue));
      } else if (e.key === 'saas_super_token') {
        setSuperToken(cleanVal(e.newValue));
      } else if (e.key === 'saas_super_user') {
        setSuperUsername(cleanVal(e.newValue));
      }
    };
    window.addEventListener('storage', handleStorageSync);
    return () => {
      clearTimeout(chunkGuardTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, []);

  const getInitialView = () => {
    const path = (window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
    const segments = path.split('/').filter(Boolean);
    const isSuperAdminSegment = segments[0] === 'super-admin' || segments[0] === 'superadmin';
    const hasAdminSegment = !isSuperAdminSegment && segments.includes('admin');
    const isAdminSetupSegment = !isSuperAdminSegment && (
      path === '/admin/setup' ||
      (segments.length >= 2 && segments[segments.length - 2] === 'admin' && segments[segments.length - 1] === 'setup')
    );
    const hash = (window.location.hash || '').toLowerCase();
    const urlParams = new URLSearchParams(window.location.search);
    const parsedSpace = parseCustomerSpaceFromLocation(window.location.search, window.location.pathname);
    const isAuthRouteContext = path === '/' || path === '/register' || path === '/billing' || hasAdminSegment;
    const isAdminAuthCandidate = Boolean(
      (urlParams.get('code') && isAuthRouteContext) ||
      (urlParams.get('token') && !parsedSpace.isScanned && !urlParams.get('space_type') && (
        (urlParams.get('slug') && (path === '/' || hasAdminSegment)) ||
        (urlParams.get('username') && isAuthRouteContext)
      ))
    );

    // Prevent any AdminLogin flash during post-registration / Cashfree authorization code exchange
    if (isAdminAuthCandidate) {
      return 'auth-exchanging';
    }

    if (isSlugKitchenPath(path)) return 'kitchen-kds';
    if (path === '/privacy-policy' || path === '/privacy') return 'privacy-policy';
    if (path === '/terms' || path === '/terms-of-service') return 'terms';
    if (path === '/refund-policy' || path === '/refunds') return 'refund-policy';
    if (path === '/security') return 'security';
    if (path === '/contact' || path === '/support') return 'contact';
    const isCustomDomain = typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname);
    if (path === '/billing') return 'billing';
    if (!isCustomDomain && path === '/register') return 'register';
    if (!isCustomDomain && (isSuperAdminSegment || hash === '#super-admin' || hash === '#superadmin')) {
      const t = safeStorageGet('saas_super_token', '', 'local');
      return (t && t !== 'undefined' && t !== 'null') ? 'super-admin-dashboard' : 'super-admin-login';
    }
    if (isAdminSetupSegment || hash === '#setup') {
      const t = safeStorageGet('touchqr_admin_token', '', 'local');
      const storedSlug = (safeStorageGet('touchqr_admin_slug', '', 'local') || '').trim();
      const urlSlug = getSlugFromUrl();
      if (urlSlug && storedSlug && urlSlug.toLowerCase() !== storedSlug.toLowerCase()) return 'admin-login';
      return (t && t !== 'undefined' && t !== 'null') ? 'admin-setup' : 'admin-login';
    }
    if (hasAdminSegment || hash === '#admin') {
      const t = safeStorageGet('touchqr_admin_token', '', 'local');
      const storedSlug = (safeStorageGet('touchqr_admin_slug', '', 'local') || '').trim();
      const urlSlug = getSlugFromUrl();
      if (urlSlug && storedSlug && urlSlug.toLowerCase() !== storedSlug.toLowerCase()) return 'admin-login';
      const onb = safeStorageGet('touchqr_onboarding_completed', '', 'local');
      if (t && t !== 'undefined' && t !== 'null') {
        return (onb === 'false') ? 'admin-setup' : 'admin-dashboard';
      }
      return 'admin-login';
    }
    if (path === '' || path === '/') {
      return (isCustomDomainHost(window.location.hostname) || getSlugFromUrl()) ? 'menu' : 'landing';
    }
    return 'menu';
  };

  // Navigation State
  const [view, setView] = useState(getInitialView); // 'menu', 'admin-login', 'admin-dashboard', 'super-admin-login', 'super-admin-dashboard', 'billing', 'register'
  const viewRef = useRef(view);
  viewRef.current = view;
  const [layoutMode, setLayoutMode] = useState('list'); // 'list' or 'grid'

  const getInitialToken = () => {
    const t = safeStorageGet('touchqr_admin_token', '', 'local');
    return (t && t !== 'undefined' && t !== 'null') ? t : '';
  };
  const getInitialUser = () => {
    const u = safeStorageGet('touchqr_admin_user', '', 'local');
    return (u && u !== 'undefined' && u !== 'null') ? u : '';
  };
  const getInitialSlug = () => {
    const s = safeStorageGet('touchqr_admin_slug', '', 'local');
    return (s && s !== 'undefined' && s !== 'null') ? s : '';
  };

  const [adminToken, setAdminToken] = useState(getInitialToken());
  const adminTokenRef = useRef(adminToken);
  adminTokenRef.current = adminToken;
  const [adminUsername, setAdminUsername] = useState(getInitialUser());
  const [adminSlug, setAdminSlug] = useState(getInitialSlug());
  const [newlyRegisteredResto, setNewlyRegisteredResto] = useState(null);
  const [showLandingLoginModal, setShowLandingLoginModal] = useState(false);
  const [landingLoginMode, setLandingLoginMode] = useState('login'); // 'login' | 'forgot'
  const [loginSlugInput, setLoginSlugInput] = useState('');
  const [loginPassInput, setLoginPassInput] = useState('');
  const [landingNewPassInput, setLandingNewPassInput] = useState('');
  const [loginErrMessage, setLoginErrMessage] = useState('');
  const [landingSuccessMessage, setLandingSuccessMessage] = useState('');
  const [landingLoginLoading, setLandingLoginLoading] = useState(false);
  const [masterSupportPhone, setMasterSupportPhone] = useState('');
  const [trialDays, setTrialDays] = useState(16);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const [isImpersonating, setIsImpersonating] = useState(() => {
    return safeStorageGet('touchqr_superadmin_impersonating', '', 'local') === 'true';
  });
  const [impersonatedRestoName, setImpersonatedRestoName] = useState(() => {
    return safeStorageGet('touchqr_impersonated_resto_name', '', 'local') || '';
  });

  // Master Super Admin Tokens
  const getInitialSuperToken = () => {
    const t = safeStorageGet('saas_super_token', '', 'local');
    return (t && t !== 'undefined' && t !== 'null') ? t : '';
  };
  const getInitialSuperUser = () => {
    const u = safeStorageGet('saas_super_user', '', 'local');
    return (u && u !== 'undefined' && u !== 'null') ? u : '';
  };

  const [superToken, setSuperToken] = useState(getInitialSuperToken());
  const [superUsername, setSuperUsername] = useState(getInitialSuperUser());

  const clearAdminAuthState = () => {
    [
      'touchqr_superadmin_impersonating',
      'touchqr_impersonated_resto_name',
      'touchqr_impersonated_resto_id',
      'touchqr_admin_token',
      'touchqr_admin_user',
      'touchqr_admin_slug',
      'touchqr_onboarding_completed',
      'adminToken',
    ].forEach((k) => safeStorageRemove(k, 'local'));
    setIsImpersonating(false);
    setImpersonatedRestoName('');
    adminTokenRef.current = '';
    setAdminToken('');
    setAdminUsername('');
    setAdminSlug('');
  };

  const openAdminPortal = () => {
    const urlSlug = getSlugFromUrl();
    const currentSlug = urlSlug || (info && info.slug) || '';
    const storedSlug = (safeStorageGet('touchqr_admin_slug', '', 'local') || '').trim();
    const validStoredSlug = (storedSlug && storedSlug !== 'undefined' && storedSlug !== 'null') ? storedSlug : '';
    const targetSlug = currentSlug || validStoredSlug;
    const onboardingIncomplete = safeStorageGet('touchqr_onboarding_completed', '', 'local') === 'false';
    const slugMatches = !currentSlug || (validStoredSlug && validStoredSlug.toLowerCase() === currentSlug.toLowerCase());
    if (adminTokenRef.current && slugMatches) {
      const targetView = onboardingIncomplete ? 'admin-setup' : 'admin-dashboard';
      const targetUrl = targetSlug
        ? `/${targetSlug}${onboardingIncomplete ? '/admin/setup' : '/admin'}`
        : (onboardingIncomplete ? '/admin/setup' : '/admin');
      setView(targetView);
      window.history.pushState({}, '', targetUrl);
    } else {
      if (currentSlug && validStoredSlug && validStoredSlug.toLowerCase() !== currentSlug.toLowerCase()) {
        clearAdminAuthState();
      }
      setView('admin-login');
      window.history.pushState({}, '', targetSlug ? `/${targetSlug}/admin` : '/admin');
    }
  };

  const handleExitImpersonation = () => {
    const restoId = safeStorageGet('touchqr_impersonated_resto_id', '', 'local');
    const currentSuperToken = superToken || safeStorageGet('saas_super_token', '', 'local');
    if (restoId && currentSuperToken) {
      fetch(`/api/superadmin/restaurants/${encodeURIComponent(restoId)}/exit-impersonation`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${currentSuperToken}` }
      }).catch(() => { });
    }
    clearAdminAuthState();
    setInfo(null);
    setDishes([]);
    setCategories([]);
    setCombos([]);
    setView('super-admin-dashboard');
    window.history.pushState({}, '', '/super-admin');
  };

  const trialText = trialDays ? `${trialDays}` : '';
  const trialLabel = trialDays ? `${trialDays}-Day` : 'Free';
  const trialDaysLabel = trialDays ? `${trialDays} DAYS` : 'FREE';

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) setMasterSupportPhone(data.support_whatsapp);
        if (data && data.default_trial_days) {
          const days = parseInt(data.default_trial_days, 10);
          if (!isNaN(days) && days > 0) {
            setTrialDays(days);
          }
        }
      })
      .catch(console.error);

    // Read single-use authorization code from URL query params (when redirected back from Cashfree/Registration)
    const params = new URLSearchParams(window.location.search);
    const currentPath = (window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
    const currentSegs = currentPath.split('/').filter(Boolean);
    const isAuthRouteCtx =
      currentPath === '/' ||
      currentPath === '/register' ||
      currentPath === '/billing' ||
      (currentSegs[0] !== 'super-admin' && currentSegs[0] !== 'superadmin' && currentSegs.includes('admin'));
    const codeParam = params.get('code');
    const slugParam = params.get('slug');

    if (codeParam && isAuthRouteCtx) {
      // 1. Immediately wipe single-use code from address bar to prevent history/referrer leakage
      const cleanPath = slugParam ? `/${slugParam}/admin` : window.location.pathname;
      window.history.replaceState({}, '', cleanPath);

      // 2. Atomically exchange authorization code for JWT token
      fetch('/api/auth/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeParam })
      })
        .then(res => res.json())
        .then(data => {
          if (data && data.success && data.token) {
            handleAdminLoginSuccess(data.token, data.username || 'admin', data.slug || slugParam || '', data.restaurant);
          } else {
            console.warn('Authorization code exchange notice:', data?.error);
            setView('admin-login');
          }
        })
        .catch(err => {
          console.error('Authorization code exchange network error:', err);
          setView('admin-login');
        });
    } else {
      // Backward-compatibility fallback for legacy token links (strictly exclude customer space QR tokens)
      const tokenParam = params.get('token');
      const userParam = params.get('username');
      const hasCustomerSpaceParam = parseCustomerSpaceFromLocation(window.location.search, window.location.pathname).isScanned || Boolean(params.get('space_type'));
      if (tokenParam && slugParam && !hasCustomerSpaceParam && (isAuthRouteCtx || currentPath === '/')) {
        safeStorageSet('touchqr_admin_token', tokenParam, 'local');
        safeStorageSet('touchqr_admin_user', userParam || 'admin', 'local');
        safeStorageSet('touchqr_admin_slug', slugParam, 'local');
        adminTokenRef.current = tokenParam;
        setAdminToken(tokenParam);
        setAdminUsername(userParam || 'admin');
        setAdminSlug(slugParam);
        setView('admin-dashboard');
        window.history.replaceState({}, '', `/${slugParam}/admin`);
      }
    }
  }, []);

  // Menu Data State
  const [categories, setCategories] = useState([]);
  const [dishes, setDishes] = useState([]);

  // Filter & Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [activeQuickFilter, setActiveQuickFilter] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');

  // Reset dietary filter if switching to pure veg restaurant
  useEffect(() => {
    if (isPureVegResto && (activeQuickFilter === 'nonveg' || activeQuickFilter === 'egg')) {
      setActiveQuickFilter('');
    }
  }, [isPureVegResto, activeQuickFilter]);

  // Modals
  const [selectedDishModal, setSelectedDishModal] = useState(null);
  const [selectedDishInitialPortion, setSelectedDishInitialPortion] = useState(null);
  const [selectedDishModalMode, setSelectedDishModalMode] = useState('detail');
  const openDishCustomizationModal = useCallback((dish, initialPortion = null, modalMode = 'detail') => {
    setSelectedDishInitialPortion(initialPortion || null);
    setSelectedDishModalMode(modalMode === 'addon' ? 'addon' : 'detail');
    setSelectedDishModal(dish);
  }, []);
  const [selectedComboModal, setSelectedComboModal] = useState(null);
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showCategoryDrawer, setShowCategoryDrawer] = useState(false);
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [publicPlans, setPublicPlans] = useState([]);
  const [serviceToastMsg, setServiceToastMsg] = useState('');
  const [cinQueueMeta, setCinQueueMeta] = useState({});
  const [loading, setLoading] = useState(true);
  const [restaurantStatus, setRestaurantStatus] = useState('active'); // 'active' | 'not_found' | 'suspended'

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('review') === 'true' || params.get('review') === '1') {
      setShowReviewModal(true);
    }

    const currentPath = window.location.pathname.toLowerCase();
    const isPublicPlanRoute = currentPath === '/' || currentPath.includes('/register') || currentPath.includes('/billing') || currentPath.includes('/plan');
    if (isPublicPlanRoute) {
      fetch('/api/plans')
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data) && data.length > 0) {
            setPublicPlans(data);
          }
        })
        .catch(() => { });
    }
  }, []);

  // In-Context Owner Modals State
  const [ownerDishModalData, setOwnerDishModalData] = useState(null); // null, 'new', or dish object
  const [ownerCatModalData, setOwnerCatModalData] = useState(null); // null, 'new', or cat object

  // WhatsApp Direct Order Cart State & Handlers (persisted per tenant with 4h TTL so mobile refresh never wipes cart)
  const [cartItems, setCartItems] = useState(() => {
    try {
      const s = String(getSlugFromUrl() || '').trim().toLowerCase();
      if (!s) return [];
      const raw = localStorage.getItem(`touchqr_cart_${s}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && (!parsed.savedAt || Date.now() - parsed.savedAt < 4 * 3600 * 1000)) {
        return parsed.items;
      }
    } catch { }
    return [];
  });
  useEffect(() => {
    try {
      const s = String(getSlugFromUrl() || info?.slug || '').trim().toLowerCase();
      if (!s) return;
      const key = `touchqr_cart_${s}`;
      if (!cartItems || cartItems.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify({ items: cartItems, savedAt: Date.now() }));
      }
    } catch { }
  }, [cartItems, info?.slug]);
  const [combos, setCombos] = useState([]);
  const [showCartDrawer, setShowCartDrawer] = useState(false);

  const handleAddToCart = useCallback((dish, portionType = 'full', selectedModifiers = [], quantity = 1, sourceEl = null) => {
    if (!dish || !isFlagEnabled(dish.available, true)) return;
    triggerHaptic('success');
    if (sourceEl) {
      triggerFlyToCart({ sourceEl, imageSrc: getDishImageUrl(dish.image) });
    }
    const addQty = Math.min(99, Math.max(1, parseInt(quantity, 10) || 1));
    const hasHalfPrice = dish.price_half !== null && dish.price_half !== undefined && Number(dish.price_half) > 0;
    const isHalf = portionType === 'half' && hasHalfPrice;

    // Explicit portion label for clear Kitchen KOT receipt printing
    let portionName = '';
    if (hasHalfPrice) {
      portionName = isHalf ? (dish.portion_half_label || 'Half') : (dish.portion_full_label || 'Full');
    } else if (dish.portion && dish.portion.trim() !== '') {
      portionName = dish.portion.trim();
    }

    const regularBasePrice = roundOfferCurrency(isHalf ? (Number(dish.price_half) || 0) : (Number(dish.price) || 0));
    let effectiveBasePrice = regularBasePrice;
    if ((dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '') && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price) && !isHalf) {
      effectiveBasePrice = roundOfferCurrency(Number(dish.offer_price) || 0);
    }

    const normalizedMods = Array.isArray(selectedModifiers) ? selectedModifiers : [];
    const extraPrice = normalizedMods.reduce((acc, m) => acc + (Number(m.price) || 0), 0);
    const unitPrice = roundOfferCurrency(effectiveBasePrice + extraPrice);
    const regularUnitPrice = roundOfferCurrency(regularBasePrice + extraPrice);
    const discountAmount = Math.max(0, roundOfferCurrency(regularUnitPrice - unitPrice));

    // Unique cart key including selected modifiers (JSON-encoded to prevent '_' collisions)
    const modKey = normalizedMods.length > 0 ? JSON.stringify(normalizedMods.map(m => `${m.name}:${m.price}`).sort()) : '';
    const cartKey = `${dish.id}_${portionName || 'regular'}${modKey ? '_' + modKey : ''}`;

    setCartItems(prev => {
      const existingIndex = prev.findIndex(i => (i.key || i.dish?.id) === cartKey);
      if (existingIndex > -1) {
        return prev.map((item, idx) =>
          idx === existingIndex
            ? {
              ...item,
              dish,
              price: unitPrice,
              regular_price: regularUnitPrice,
              discount_amount: discountAmount,
              offer_id: dish.offer_id || null,
              quantity: Math.min(99, (Number(item.quantity) || 0) + addQty)
            }
            : item
        );
      }
      return [...prev, {
        key: cartKey,
        dish,
        portion: portionName,
        portion_type: isHalf ? 'half' : 'full',
        modifiers: normalizedMods,
        price: unitPrice,
        regular_price: regularUnitPrice,
        discount_amount: discountAmount,
        offer_id: dish.offer_id || null,
        quantity: addQty
      }];
    });
  }, []);

  const dishMapById = useMemo(() => {
    return new Map((dishes || []).map(d => [String(d.id), d]));
  }, [dishes]);

  const comboTerms = useMemo(() => getComboTerminology(info || {}), [info]);

  const handleAddComboToCart = (combo, sourceEl = null) => {
    const comboMeta = resolveComboMeta(combo, dishMapById);
    if (!comboMeta.isOrderable) {
      return;
    }
    triggerHaptic('success');
    if (sourceEl) {
      triggerFlyToCart({ sourceEl, imageSrc: getComboImageUrl(combo.image), fallbackSrc: '/images/default-combo.webp?v=3' });
    }
    const includesText = comboMeta.itemsSummaryText;
    const cartKey = `combo_${combo.id}`;
    const regularPrice = roundOfferCurrency(Number(combo.price) || 0);
    const effectivePrice = (combo.offer_price !== undefined && combo.offer_price !== null && combo.offer_price !== '' && Number(combo.offer_price) >= 0 && Number(combo.offer_price) < Number(combo.price))
      ? roundOfferCurrency(Number(combo.offer_price) || 0)
      : regularPrice;
    const discountAmount = Math.max(0, roundOfferCurrency(regularPrice - effectivePrice));

    setCartItems(prev => {
      const existingIndex = prev.findIndex(i => (i.key || i.dish?.id) === cartKey);
      if (existingIndex > -1) {
        return prev.map((item, idx) =>
          idx === existingIndex
            ? {
              ...item,
              dish: { id: `combo_${combo.id}`, name: combo.name, name_hi: combo.name_hi || '', image: combo.image },
              price: effectivePrice,
              regular_price: regularPrice,
              discount_amount: discountAmount,
              offer_id: combo.offer_id || null,
              comboIncludes: includesText,
              quantity: Math.min(99, (Number(item.quantity) || 0) + 1)
            }
            : item
        );
      }
      return [...prev, {
        key: cartKey,
        dish: { id: `combo_${combo.id}`, name: combo.name, name_hi: combo.name_hi || '', image: combo.image },
        portion: 'Combo',
        price: effectivePrice,
        regular_price: regularPrice,
        discount_amount: discountAmount,
        offer_id: combo.offer_id || null,
        quantity: 1,
        isCombo: true,
        comboIncludes: includesText
      }];
    });
  };

  // Re-price & prune cart items automatically when live offers/happy-hour schedules or menu items refresh
  useEffect(() => {
    if (!Array.isArray(dishes) || dishes.length === 0) return;
    setCartItems(prev => {
      if (!prev || prev.length === 0) return prev;
      let changed = false;
      const next = [];
      for (const item of prev) {
        if (item.isCombo) {
          const cid = String(item.dish?.id || item.key || '').replace(/^combo_/, '');
          const freshCombo = (combos || []).find(c => String(c.id) === cid);
          if (!freshCombo) {
            changed = true;
            continue;
          }
          const comboMeta = resolveComboMeta(freshCombo, dishMapById);
          if (!comboMeta.isOrderable) {
            changed = true;
            continue;
          }
          const regPrice = roundOfferCurrency(Number(freshCombo.price) || 0);
          const effPrice = (freshCombo.offer_price !== undefined && freshCombo.offer_price !== null && freshCombo.offer_price !== '' && Number(freshCombo.offer_price) >= 0 && Number(freshCombo.offer_price) < Number(freshCombo.price))
            ? roundOfferCurrency(Number(freshCombo.offer_price) || 0)
            : regPrice;
          const discAmt = Math.max(0, roundOfferCurrency(regPrice - effPrice));
          if (item.price !== effPrice || item.regular_price !== regPrice || item.offer_id !== (freshCombo.offer_id || null)) {
            changed = true;
            next.push({
              ...item,
              dish: { id: `combo_${freshCombo.id}`, name: freshCombo.name, name_hi: freshCombo.name_hi || '', image: freshCombo.image },
              price: effPrice,
              regular_price: regPrice,
              discount_amount: discAmt,
              offer_id: freshCombo.offer_id || null,
              comboIncludes: comboMeta.itemsSummaryText
            });
          } else {
            next.push(item);
          }
        } else {
          const freshDish = dishMapById.get(String(item.dish?.id));
          if (!freshDish || !isFlagEnabled(freshDish.available, true)) {
            changed = true;
            continue;
          }
          const isHalf = item.portion_type === 'half' && freshDish.price_half && Number(freshDish.price_half) > 0;
          const regBase = isHalf ? Number(freshDish.price_half) : (Number(freshDish.price) || 0);
          const hasFullOffer = !isHalf &&
            freshDish.offer_price !== undefined && freshDish.offer_price !== null && freshDish.offer_price !== '' &&
            Number(freshDish.offer_price) >= 0 && Number(freshDish.offer_price) < Number(freshDish.price);
          const effBase = hasFullOffer ? Number(freshDish.offer_price) : regBase;
          const modsExtra = (Array.isArray(item.modifiers) ? item.modifiers : []).reduce((s, m) => s + (Number(m.price) || 0), 0);
          const unitPrice = roundOfferCurrency(effBase + modsExtra);
          const regUnitPrice = roundOfferCurrency(regBase + modsExtra);
          const discAmt = Math.max(0, roundOfferCurrency(regUnitPrice - unitPrice));
          const nextOfferId = isHalf ? null : (freshDish.offer_id || null);
          if (item.price !== unitPrice || item.regular_price !== regUnitPrice || item.offer_id !== nextOfferId) {
            changed = true;
            next.push({
              ...item,
              dish: freshDish,
              price: unitPrice,
              regular_price: regUnitPrice,
              discount_amount: discAmt,
              offer_id: nextOfferId
            });
          } else {
            next.push(item);
          }
        }
      }
      return changed ? next : prev;
    });
  }, [dishes, combos, dishMapById]);

  const handleRemoveFromCart = (cartKey) => {
    triggerHaptic('light');
    setCartItems(prev => prev.filter(i => (i.key || i.dish?.id) !== cartKey));
  };

  const handleUpdateCartQuantity = useCallback((cartKey, delta) => {
    triggerHaptic('light');
    setCartItems(prev => prev.reduce((acc, item) => {
      if ((item.key || item.dish?.id) !== cartKey) {
        acc.push(item);
        return acc;
      }
      const nextQty = (Number(item.quantity) || 0) + delta;
      if (nextQty > 0) {
        acc.push({ ...item, quantity: Math.min(99, nextQty) });
      }
      return acc;
    }, []));
  }, []);

  const cartItemsByDishId = useMemo(() => {
    const map = new Map();
    for (const item of cartItems) {
      if (item.isCombo || (Array.isArray(item.modifiers) && item.modifiers.length > 0)) continue;
      const did = String(item.dish?.id || '');
      if (!did) continue;
      const arr = map.get(did);
      if (arr) arr.push(item);
      else map.set(did, [item]);
    }
    return map;
  }, [cartItems]);

  const handleClearCart = () => {
    triggerHaptic('light');
    setCartItems([]);
    setOrderNotesInput('');
    setHotelScheduleSlot('');
    setShowCartNotes(false);
    setDeliverySlotChoice('now');
    setCinemaPaymentChoice('auto');
    setUpiPrepaidRefInput('');
    setUpiPrepaidConfirmed(false);
    setUpiPrepaidQrUrl('');
  };

  const [orderTableInput, setOrderTableInput] = useState(initialTableNum || '1');
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [orderNotesInput, setOrderNotesInput] = useState('');
  const [showCartNotes, setShowCartNotes] = useState(false);
  const [deliverySlotChoice, setDeliverySlotChoice] = useState('now'); // Cinema: 'now' | 'interval'
  const [cinemaPaymentChoice, setCinemaPaymentChoice] = useState('auto'); // 'auto' | 'cashfree_pg' | 'upi_direct' | 'pay_at_seat' | 'room_folio'
  const [hotelScheduleSlot, setHotelScheduleSlot] = useState(''); // '' = Deliver Now, or '08:00 AM', etc.
  const [showRoomFolioModal, setShowRoomFolioModal] = useState(false);
  const [roomFolioData, setRoomFolioData] = useState(null);
  const [roomFolioLoading, setRoomFolioLoading] = useState(false);
  const [roomFolioError, setRoomFolioError] = useState('');
  const [upiPrepaidRefInput, setUpiPrepaidRefInput] = useState('');
  const [upiPrepaidConfirmed, setUpiPrepaidConfirmed] = useState(false);
  const [upiPrepaidQrUrl, setUpiPrepaidQrUrl] = useState('');
  const [cinemaPrepaidOrder, setCinemaPrepaidOrder] = useState(null);
  const [pgSuccessAnimating, setPgSuccessAnimating] = useState(false);
  const pgSuccessTimerRef = useRef(null);
  const [pgReturnNotice, setPgReturnNotice] = useState('');
  const [orderTypeChoice, setOrderTypeChoice] = useState(() => (currentSpaceType === 'counter' ? 'takeaway' : 'dine_in'));

  useEffect(() => {
    setDeliverySlotChoice('now');
    setCinemaPaymentChoice('auto');
    setUpiPrepaidRefInput('');
    setUpiPrepaidConfirmed(false);
    setUpiPrepaidQrUrl('');
  }, [info?.slug]);

  useEffect(() => {
    if (isCinemaVenue || isHotelVenue) {
      setOrderTypeChoice('dine_in');
    } else if (isCounterSpace) {
      setOrderTypeChoice('takeaway');
    }
  }, [isCinemaVenue, isHotelVenue, isCounterSpace]);
  const [orderSuccessModal, setOrderSuccessModal] = useState(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderConfirmed, setOrderConfirmed] = useState(false);
  const isPlacingOrderRef = useRef(false);

  // Lock background scroll & close bottom drawers / confirmation modal on Escape
  useEffect(() => {
    if (!showCategoryDrawer && !showCartDrawer && !orderSuccessModal && !showRunningOrderModal && !cinemaPrepaidOrder) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        if (cinemaPrepaidOrder) {
          setCinemaPrepaidOrder(null);
          return;
        }
        setShowCategoryDrawer(false);
        setShowCartDrawer(false);
        setOrderSuccessModal(null);
        setShowRunningOrderModal(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [showCategoryDrawer, showCartDrawer, orderSuccessModal, showRunningOrderModal, cinemaPrepaidOrder]);

  const handleSendWhatsAppOrder = () => {
    if (!info || cartItems.length === 0) return;
    if (nextOfferTransitionMsRef.current && Date.now() >= nextOfferTransitionMsRef.current) {
      nextOfferTransitionMsRef.current = null;
      loadMenuData(info?.slug || '', true);
      alert(lang === 'hi'
        ? 'कुछ ऑफर का समय बदल गया है। कृपया ताज़ा कीमतें जांचकर दोबारा ऑर्डर भेजें।'
        : 'An offer schedule just updated. Menu prices have been refreshed—please review your cart and tap Send again.');
      return;
    }
    const waPhoneDigits = String(customerPhoneInput || '').replace(/\D/g, '');
    if (waPhoneDigits.length > 0 && waPhoneDigits.length < 10) {
      alert(lang === 'hi'
        ? 'कृपया पूरा 10-अंकीय मोबाइल नंबर दर्ज करें (या खाली छोड़ दें)।'
        : 'Please enter all 10 digits of your mobile number or leave it blank.');
      return;
    }
    const rawPhone = info.whatsapp_number || info.phone || '';
    const phone = rawPhone.replace(/[^0-9]/g, '');
    if (!phone) {
      alert('WhatsApp number is not configured for this business yet.');
      return;
    }
    const locationText = getDynamicSpaceLabel() || (effectiveTableNum ? formatCustomerLocation(effectiveTableNum) : '');
    let msg = locationText
      ? `👋 Hello *${info.name}*!\nI would like to place an order from ${locationText}:\n\n`
      : `👋 Hello *${info.name}*!\nI would like to place an order:\n\n`;
    let grandTotal = 0;
    let totalOfferSavings = 0;
    const sym = getCurrencySymbol(info?.currency_symbol);
    cartItems.forEach(item => {
      const itemPrice = item.price * item.quantity;
      grandTotal += itemPrice;
      const itemSavings = (Number(item.discount_amount) || 0) * (Number(item.quantity) || 1);
      if (itemSavings > 0) totalOfferSavings += itemSavings;
      const portionText = item.portion ? ` (${item.portion})` : '';
      const modText = (item.modifiers && Array.isArray(item.modifiers) && item.modifiers.length > 0)
        ? `\n   ↳ Add-ons: ${item.modifiers.map(m => `+${m.name} (+${sym}${m.price})`).join(', ')}`
        : '';
      const comboText = (item.isCombo && item.comboIncludes)
        ? `\n   ↳ Included: ${item.comboIncludes}`
        : '';
      const savingsText = item.regular_price && item.regular_price > item.price
        ? ` _(Reg: ${sym}${formatPriceNumber(item.regular_price * item.quantity)})_`
        : '';
      msg += `• ${item.quantity}x *${item.dish.name}${portionText}* - ${sym}${formatPriceNumber(itemPrice)}${savingsText}${comboText}${modText}\n`;
    });
    if (totalOfferSavings > 0) {
      msg += `\n🎉 *Offer Savings:* -${sym}${formatPriceNumber(totalOfferSavings)}`;
    }
    const isGst = isFlagEnabled(info?.gst_enabled, false);
    if (isGst) {
      const gstRate = Number(info?.gst_rate) > 0 ? Number(info.gst_rate) : 5;
      const halfRate = gstRate / 200;
      const cgst = Math.round(grandTotal * halfRate * 100) / 100;
      const sgst = Math.round(grandTotal * halfRate * 100) / 100;
      const finalWithGst = Math.round((grandTotal + cgst + sgst) * 100) / 100;
      msg += `\n*Subtotal:* ${sym}${formatPriceNumber(grandTotal)}`;
      msg += `\n*GST (${gstRate}%):* ${sym}${formatPriceNumber(cgst + sgst)}`;
      msg += `\n*Grand Total:* ${sym}${formatPriceNumber(finalWithGst)}`;
    } else {
      msg += `\n*Total Amount:* ${sym}${formatPriceNumber(grandTotal)}`;
    }
    if (customerNameInput) {
      msg += `\n👤 *Customer Name:* ${customerNameInput}`;
    }
    if (customerPhoneInput) {
      msg += `\n📞 *Customer Phone:* ${customerPhoneInput}`;
    }
    const cleanWaNotes = String(orderNotesInput || '').trim().slice(0, 240);
    if (cleanWaNotes) {
      msg += `\n📝 *Cooking Note:* ${cleanWaNotes}`;
    }
    if (isCinemaVenue || currentSpaceType === 'cinema_seat') {
      msg += `\n🎬 *Delivery Timing:* ${deliverySlotChoice === 'interval' ? 'At Movie Interval' : 'Deliver Now to Seat'}`;
    }
    msg += `\n\nThank you!`;
    const targetPhone = phone.length === 10 ? `91${phone}` : phone;
    openSafeExternalUrl(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`);
  };

  useEffect(() => {
    if (currentSpaceType === 'counter') {
      setOrderTypeChoice('takeaway');
    }
  }, [currentSpaceType]);

  // Table Presence Verification State & Refs
  const [presenceToken, setPresenceToken] = useState(null);
  const presenceTokenRef = useRef(null);
  const [presenceModalOpen, setPresenceModalOpen] = useState(false);
  const [presencePolicy, setPresencePolicy] = useState(null);
  const pendingOrderPayloadRef = useRef(null);
  const menuTransitionTimerRef = useRef(null);
  const nextOfferTransitionMsRef = useRef(null);

  useEffect(() => {
    return () => {
      if (menuTransitionTimerRef.current) {
        clearTimeout(menuTransitionTimerRef.current);
        menuTransitionTimerRef.current = null;
      }
    };
  }, []);

  // Invalidate presence token when physical table or restaurant context changes
  useEffect(() => {
    setPresenceToken(null);
    presenceTokenRef.current = null;
    pendingOrderPayloadRef.current = null;
    setPresenceModalOpen(false);
  }, [currentTableNum, currentSpaceType, currentTableToken, info?.slug]);

  const getActiveStorageTenantSlug = () => {
    return String(getSlugFromUrl() || (info && info.slug) || '').trim().toLowerCase();
  };

  // FIX: Tenant + space scoped localStorage key (waits for resolved tenant slug)
  const getOrderStorageKey = (tbl, sType) => {
    const t = tbl || effectiveTableNum || orderTableInput;
    const tenantSlug = getActiveStorageTenantSlug();
    if (!t || !tenantSlug) return null;
    return buildScopedStorageKey('touchqr_active_order_id', {
      slug: tenantSlug,
      spaceType: sType || currentSpaceType || initialSpaceInfo.type || 'table',
      tableNumber: t
    });
  };

  const getInitialActiveOrderId = () => {
    const initialSlug = getSlugFromUrl();
    if (initialTableNum && initialSlug) {
      const key = buildScopedStorageKey('touchqr_active_order_id', {
        slug: initialSlug,
        spaceType: initialSpaceInfo.type || 'table',
        tableNumber: initialTableNum
      });
      return (key && safeStorageGet(key, null, 'local')) || null;
    }
    return null;
  };

  const [activeOrderId, setActiveOrderId] = useState(getInitialActiveOrderId);
  const [activeOrderTrack, setActiveOrderTrack] = useState(null);
  const trackingExpiredRef = useRef(false);
  const tableAccessBlockedRef = useRef(false);
  const scanTimeInitializedRef = useRef('');
  const activeOrderAttemptKeyRef = useRef({ sig: '', key: '' });
  const restoredTenantOrderRef = useRef(getSlugFromUrl() || '');
  const restoredCompletedBillSlugRef = useRef('');
  const completedBillMetaRef = useRef(null);
  const [restoredOrderSlug, setRestoredOrderSlug] = useState(() => getSlugFromUrl() || '');
  const COMPLETED_BILL_TTL_MS = 2 * 60 * 60 * 1000;

  const getCompletedBillStorageKey = (tenantSlugVal) => {
    const cleanSlug = String(tenantSlugVal || getActiveStorageTenantSlug() || '').trim().toLowerCase();
    return cleanSlug ? `touchqr_last_completed_bill_${cleanSlug}` : null;
  };

  const getCompletedBillIdentity = (bill) => {
    if (!bill || typeof bill !== 'object' || Array.isArray(bill)) return '';
    return String(bill.id || bill.bill_summary?.order_id || bill.order_id || '').trim();
  };

  const getCompletedBillStorages = () => ([
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    typeof localStorage !== 'undefined' ? localStorage : null
  ].filter(Boolean));

  const parseCompletedBillSlot = (rawStr) => {
    if (rawStr === null || rawStr === undefined) {
      return { present: false, hasValidShape: false, parsed: null, savedAtMs: NaN };
    }
    try {
      const parsed = JSON.parse(rawStr);
      const hasValidShape = Boolean(
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        parsed.bill &&
        typeof parsed.bill === 'object' &&
        !Array.isArray(parsed.bill)
      );
      const savedAtMs = hasValidShape ? Number(parsed.savedAt) : NaN;
      return { present: true, hasValidShape, parsed, savedAtMs };
    } catch {
      return { present: true, hasValidShape: false, parsed: null, savedAtMs: NaN };
    }
  };

  const persistLastCompletedBill = (tenantSlugVal, billPayload, reuseSnapshot = null, savedAtOverride = null, matchMeta = null) => {
    const resolvedSlug = String(tenantSlugVal || getActiveStorageTenantSlug() || '').trim().toLowerCase();
    const key = getCompletedBillStorageKey(resolvedSlug);
    if (!billPayload) {
      completedBillMetaRef.current = null;
      if (!key) return;
      for (const store of getCompletedBillStorages()) {
        try {
          if (!matchMeta) {
            store.removeItem(key);
            continue;
          }
          const raw = store.getItem(key);
          const slot = parseCompletedBillSlot(raw);
          if (!slot.present) continue;
          const matchesExpiredReceipt = Boolean(
            slot.hasValidShape &&
            getCompletedBillIdentity(slot.parsed.bill) === String(matchMeta.orderId || '') &&
            Number(slot.savedAtMs) === Number(matchMeta.savedAt)
          );
          if (!slot.hasValidShape || matchesExpiredReceipt) {
            store.removeItem(key);
          }
        } catch (e) { }
      }
      return;
    }

    const savedAtMs = Number(savedAtOverride) || Date.now();
    completedBillMetaRef.current = {
      tenantSlug: resolvedSlug,
      savedAt: savedAtMs,
      orderId: getCompletedBillIdentity(billPayload)
    };
    if (!key) return;
    try {
      const record = JSON.stringify({
        bill: billPayload,
        reuseSnapshot: reuseSnapshot || null,
        savedAt: savedAtMs
      });
      for (const store of getCompletedBillStorages()) {
        store.setItem(key, record);
      }
    } catch (e) { }
  };

  const readStoredCompletedBillRecord = (tenantSlugVal, { pruneInvalidOrExpired = false } = {}) => {
    const cleanSlug = String(tenantSlugVal || getActiveStorageTenantSlug() || '').trim().toLowerCase();
    const compKey = getCompletedBillStorageKey(cleanSlug);
    if (!compKey) return { compKey: null, tenantSlug: '', parsed: null, savedAtMs: NaN };

    let chosen = null;
    for (const store of getCompletedBillStorages()) {
      try {
        const slot = parseCompletedBillSlot(store.getItem(compKey));
        if (!slot.present) continue;
        const ageMs = Number.isFinite(slot.savedAtMs) && slot.savedAtMs > 0 ? (Date.now() - slot.savedAtMs) : NaN;
        const isRecent = Boolean(slot.hasValidShape && Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= COMPLETED_BILL_TTL_MS);
        if (!slot.hasValidShape || (pruneInvalidOrExpired && !isRecent)) {
          store.removeItem(compKey);
          continue;
        }
        if (!chosen && (!pruneInvalidOrExpired || isRecent)) {
          chosen = slot;
        }
      } catch (e) {
        try { store.removeItem(compKey); } catch { }
      }
    }

    return {
      compKey,
      tenantSlug: cleanSlug,
      parsed: chosen?.parsed || null,
      savedAtMs: chosen ? chosen.savedAtMs : NaN
    };
  };

  const readCinemaOrderQueueIds = (tableVal, spaceVal, slugOverride = null) => {
    try {
      const tSlug = String(slugOverride || getActiveStorageTenantSlug() || '').trim().toLowerCase();
      const sType = spaceVal || currentSpaceType || initialSpaceInfo.type || 'table';
      const tbl = tableVal || effectiveTableNum || currentTableNum;
      if (!tSlug || !tbl) return [];
      const cinQueueKey = buildScopedStorageKey('touchqr_cinema_orders', {
        slug: tSlug,
        spaceType: sType,
        tableNumber: tbl
      });
      if (!cinQueueKey) return [];
      const rawQ = JSON.parse(localStorage.getItem(cinQueueKey) || '[]');
      return Array.isArray(rawQ) ? rawQ.map(String).filter(Boolean) : [];
    } catch (_) {
      return [];
    }
  };

  const advanceCinemaOrderQueueOnEnd = (endedOrderId, tableVal, spaceVal, slugOverride = null) => {
    try {
      const tSlug = String(slugOverride || getActiveStorageTenantSlug() || '').trim().toLowerCase();
      const sType = spaceVal || currentSpaceType || initialSpaceInfo.type || 'table';
      const tbl = tableVal || effectiveTableNum || currentTableNum;
      if (!tSlug || !tbl || (sType !== 'cinema_seat' && !isCinemaVenue)) return null;
      const cinQueueKey = buildScopedStorageKey('touchqr_cinema_orders', {
        slug: tSlug,
        spaceType: sType,
        tableNumber: tbl
      });
      if (!cinQueueKey) return null;
      const rawQ = JSON.parse(localStorage.getItem(cinQueueKey) || '[]');
      const remaining = Array.isArray(rawQ)
        ? rawQ.map(String).filter(oid => oid && oid !== String(endedOrderId))
        : [];
      if (remaining.length > 0) {
        localStorage.setItem(cinQueueKey, JSON.stringify(remaining));
        const nextId = remaining[0];
        const activeIdKey = buildScopedStorageKey('touchqr_active_order_id', {
          slug: tSlug,
          spaceType: sType,
          tableNumber: tbl
        });
        if (activeIdKey) localStorage.setItem(activeIdKey, nextId);
        lastActiveTableOrderIdRef.current = nextId;
        return nextId;
      }
      localStorage.removeItem(cinQueueKey);
    } catch (_) { }
    return null;
  };

  // Restore saved order & recent completed receipt once tenant slug resolves (path-slug & custom-domain URLs)
  useEffect(() => {
    const tenantSlug = getActiveStorageTenantSlug();
    if (!tenantSlug || sessionExpired) return;
    let restoredActiveOrder = activeOrderId;
    if (restoredTenantOrderRef.current !== tenantSlug) {
      restoredTenantOrderRef.current = tenantSlug;
      if (initialTableNum && !activeOrderId) {
        const key = buildScopedStorageKey('touchqr_active_order_id', {
          slug: tenantSlug,
          spaceType: initialSpaceInfo.type || 'table',
          tableNumber: initialTableNum
        });
        const savedOrderId = key ? localStorage.getItem(key) : null;
        if (savedOrderId) {
          restoredActiveOrder = savedOrderId;
          setActiveOrderId(savedOrderId);
        }
      }
    }
    if (restoredCompletedBillSlugRef.current !== tenantSlug) {
      restoredCompletedBillSlugRef.current = tenantSlug;
      if (!restoredActiveOrder && !lastCompletedBill) {
        const { tenantSlug: ownerSlug, parsed: parsedCompleted, savedAtMs } = readStoredCompletedBillRecord(tenantSlug, { pruneInvalidOrExpired: true });
        if (parsedCompleted?.bill) {
          const billTableClean = normalizeSpaceNumber(parsedCompleted.bill.table_number || '');
          const curTableClean = normalizeSpaceNumber(effectiveTableNum || currentTableNum || '');
          const billBelongsToAnotherActiveTable = Boolean(
            hasScannedSpace &&
            !isViewOnlyUrl &&
            curTableClean &&
            billTableClean &&
            billTableClean.toLowerCase() !== curTableClean.toLowerCase()
          );
          if (!billBelongsToAnotherActiveTable) {
            completedBillMetaRef.current = {
              tenantSlug: ownerSlug,
              savedAt: savedAtMs,
              orderId: getCompletedBillIdentity(parsedCompleted.bill)
            };
            setLastCompletedBill(parsedCompleted.bill);
            if (parsedCompleted.reuseSnapshot) {
              setCompletedSpaceSnapshot(parsedCompleted.reuseSnapshot);
            } else if (isViewOnlyUrl) {
              setIsPostBillViewOnly(true);
            }
          }
        }
      }
    }
    if (restoredOrderSlug !== tenantSlug) {
      setRestoredOrderSlug(tenantSlug);
    }
  }, [info?.slug, sessionExpired]);

  // Live auto-expiry for in-memory completed e-bill (covers open/suspended mobile tabs past 2h without refresh)
  useEffect(() => {
    const activeBill = lastCompletedBill || billCompletedModal;
    if (!activeBill) return;

    let isEffectActive = true;
    let expiryTimer = null;

    const resolveActiveBillMeta = () => {
      const currentMeta = completedBillMetaRef.current;
      const activeBillOrderId = getCompletedBillIdentity(activeBill);
      if (
        currentMeta &&
        Number.isFinite(currentMeta.savedAt) &&
        currentMeta.savedAt > 0 &&
        (!activeBillOrderId || !currentMeta.orderId || currentMeta.orderId === activeBillOrderId)
      ) {
        return currentMeta;
      }
      const fallbackSlug = String(currentMeta?.tenantSlug || getActiveStorageTenantSlug() || '').trim().toLowerCase();
      const { parsed, savedAtMs } = readStoredCompletedBillRecord(fallbackSlug);
      const resolvedMeta = {
        tenantSlug: fallbackSlug,
        savedAt: Number.isFinite(savedAtMs) && savedAtMs > 0 ? savedAtMs : Date.now(),
        orderId: activeBillOrderId || getCompletedBillIdentity(parsed?.bill)
      };
      completedBillMetaRef.current = resolvedMeta;
      return resolvedMeta;
    };

    const scheduleNextExpiry = (delayMs) => {
      if (!isEffectActive) return;
      if (expiryTimer) clearTimeout(expiryTimer);
      expiryTimer = setTimeout(() => {
        if (isEffectActive) expireCompletedBillIfDue();
      }, Math.min(Math.max(1000, delayMs), 2147483647));
    };

    const expireCompletedBillIfDue = () => {
      if (!isEffectActive) return true;
      const meta = resolveActiveBillMeta();
      const elapsed = Date.now() - meta.savedAt;
      if (Number.isFinite(elapsed) && elapsed >= COMPLETED_BILL_TTL_MS) {
        completedBillMetaRef.current = null;
        setLastCompletedBill(null);
        setBillCompletedModal(null);
        setCompletedSpaceSnapshot(null);
        setIsPostBillViewOnly(false);
        persistLastCompletedBill(meta.tenantSlug, null, null, null, {
          orderId: meta.orderId,
          savedAt: meta.savedAt
        });
        return true;
      }
      const nextRemainingMs = Number.isFinite(elapsed)
        ? (COMPLETED_BILL_TTL_MS - elapsed + 50)
        : COMPLETED_BILL_TTL_MS;
      scheduleNextExpiry(nextRemainingMs);
      return false;
    };

    if (expireCompletedBillIfDue()) return;

    const handleWakeupExpiry = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        expireCompletedBillIfDue();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWakeupExpiry);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleWakeupExpiry);
    }

    return () => {
      isEffectActive = false;
      if (expiryTimer) clearTimeout(expiryTimer);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', handleWakeupExpiry);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleWakeupExpiry);
      }
    };
  }, [lastCompletedBill, billCompletedModal, info?.slug]);

  // Handle PhonePe customer order full-page return (?pp_cust_verify=1&order_id=...)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const params = new URLSearchParams(window.location.search || '');
    if (params.get('pp_cust_verify') !== '1' && params.get('cf_cust_verify') !== '1') return undefined;
    const retOrderId = params.get('order_id');
    if (!retOrderId) return undefined;

    const cleanSlug = getSlugFromUrl() || info?.slug || '';
    if (!cleanSlug) return undefined;

    let cancelled = false;
    const trkTok =
      sessionStorage.getItem(`tq_track_${retOrderId}`) ||
      localStorage.getItem(`tq_track_${retOrderId}`) ||
      sessionStorage.getItem(`tq_active_tracking_token_${cleanSlug}`) ||
      sessionStorage.getItem('tq_active_tracking_token') ||
      '';
    const clearReturnParams = () => {
      try {
        const nextParams = new URLSearchParams(window.location.search || '');
        nextParams.delete('pp_cust_verify');
        nextParams.delete('cf_cust_verify');
        nextParams.delete('order_id');
        const nextSearch = nextParams.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`);
      } catch (_) { }
    };

    if (!trkTok) {
      setActiveOrderId(String(retOrderId));
      setShowRunningOrderModal(true);
      setPgReturnNotice(lang === 'hi'
        ? 'भुगतान की पुष्टि देखने के लिए कृपया नीचे अपना ऑर्डर ट्रैकर जांचें।'
        : 'Returned from online checkout — checking your order payment status below.');
      clearReturnParams();
      return undefined;
    }
    verifyCustomerPgOrder(retOrderId, cleanSlug, trkTok)
      .then((res) => {
        if (cancelled) return;
        setActiveOrderId(String(retOrderId));
        lastActiveTableOrderIdRef.current = String(retOrderId);
        setShowRunningOrderModal(true);
        if (res?.verified) {
          const retSlug = String(cleanSlug || getActiveStorageTenantSlug() || '').trim().toLowerCase();
          const retSpaceType = currentSpaceType || initialSpaceInfo.type || 'table';
          const retTable = effectiveTableNum || currentTableNum || '';
          if (retSlug && retTable) {
            const retStorageKey = buildScopedStorageKey('touchqr_active_order_id', {
              slug: retSlug,
              spaceType: retSpaceType,
              tableNumber: retTable
            });
            if (retStorageKey) localStorage.setItem(retStorageKey, String(retOrderId));
            if (retSpaceType === 'cinema_seat' || isCinemaVenue) {
              const cinQKey = buildScopedStorageKey('touchqr_cinema_orders', {
                slug: retSlug,
                spaceType: retSpaceType,
                tableNumber: retTable
              });
              if (cinQKey) {
                let existingQ = [];
                try {
                  const parsedQ = JSON.parse(localStorage.getItem(cinQKey) || '[]');
                  if (Array.isArray(parsedQ)) existingQ = parsedQ.map(String);
                } catch { }
                const nextQ = [String(retOrderId), ...existingQ.filter(oid => oid !== String(retOrderId))].slice(0, 5);
                localStorage.setItem(cinQKey, JSON.stringify(nextQ));
              }
            }
          }
          setLastCompletedBill(null);
          setBillCompletedModal(null);
          setCompletedSpaceSnapshot(null);
          setIsPostBillViewOnly(false);
          persistLastCompletedBill(retSlug || getActiveStorageTenantSlug(), null);
          setPgReturnNotice('');
          setCartItems([]);
          setShowCartDrawer(false);
          setShowRunningOrderModal(false);
          trackOrderStatus(retOrderId, cleanSlug, trkTok)
            .then((freshOrd) => {
              if (!cancelled && freshOrd && freshOrd.id) {
                setActiveOrderTrack(freshOrd);
              }
            })
            .catch(() => { });
          setActiveOrderTrack((prev) => prev && String(prev.id) === String(retOrderId)
            ? { ...prev, payment_status: 'paid', payment_method: 'phonepe_pg', is_settled: 1, payment_reference: res.payment_reference }
            : prev);
        } else {
          setPgReturnNotice(res?.message || (lang === 'hi'
            ? 'ऑनलाइन भुगतान अभी पूर्ण नहीं हुआ है। पूरा करने के लिए नीचे "Complete Online Payment" पर टैप करें।'
            : 'Online payment is still pending confirmation. Tap "Complete Online Payment" to finish checkout.'));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setActiveOrderId(String(retOrderId));
        setShowRunningOrderModal(true);
        setPgReturnNotice(err?.message || (lang === 'hi'
          ? 'ऑनलाइन भुगतान सत्यापित नहीं हो सका। कृपया पुनः प्रयास करें।'
          : 'Could not verify online payment yet. Please open payment drawer to retry.'));
      })
      .finally(() => {
        clearReturnParams();
      });
    return () => { cancelled = true; };
  }, [info?.slug]);

  useEffect(() => {
    if (activeOrderId) trackingExpiredRef.current = false;
  }, [activeOrderId]);

  // Post-Bill Receipt Trigger (completed/settled) vs 5-Second Auto-Kill (cancelled/rejected)
  useEffect(() => {
    if (!activeOrderTrack) {
      setAutoKillSeconds(null);
      return;
    }

    const trackStatus = String(activeOrderTrack.status || '').toLowerCase();
    const isCancelledOrRejected = trackStatus === 'cancelled' || trackStatus === 'rejected';
    const resolvedTrackSpace = String(activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table').toLowerCase();
    const isFulfillmentPrepaidSpace = isCinemaVenue || isCounterSpace || resolvedTrackSpace === 'cinema_seat' || resolvedTrackSpace === 'counter';
    const isPrepaidFulfilling = !['completed', 'cancelled', 'rejected'].includes(trackStatus) && (
      isFulfillmentPrepaidSpace ||
      (trackStatus !== 'served' && (
        ['phonepe_pg', 'cashfree_pg', 'upi_direct'].includes(String(activeOrderTrack.payment_method || '').toLowerCase()) ||
        String(activeOrderTrack.payment_status || '').toLowerCase() === 'paid'
      ))
    );
    const isBillSettled = !isCancelledOrRejected && Boolean(
      trackStatus === 'completed' ||
      (!isPrepaidFulfilling && (
        activeOrderTrack.is_settled === 1 ||
        activeOrderTrack.is_settled === '1' ||
        activeOrderTrack.is_settled === true
      ))
    );

    if (isBillSettled) {
      setCinemaPrepaidOrder(null);
      const orderIdKey = String(activeOrderTrack.id || '');
      if (orderIdKey && handledSettledOrderIdsRef.current.has(orderIdKey)) {
        return;
      }
      const resolvedType = activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table';
      // Always lock into ?view=1 View-Only mode after an order completes/settles so users must re-scan QR to order again (prevents duplicate/spam orders).
      const canReuseForOrderAgain = false;
      const tokenForReuse = currentTableToken || initialSpaceInfo.token || '';
      const numForReuse = currentTableNum || activeOrderTrack.table_number || '';
      const reuseSnapshot = (canReuseForOrderAgain && numForReuse && tokenForReuse)
        ? {
          num: numForReuse,
          type: resolvedType,
          token: tokenForReuse
        }
        : null;

      // Check BEFORE clearing tenant fallback tokens whether Cinema seat still has another concurrent active order
      const activeTenantSlug = getActiveStorageTenantSlug();
      let remainingCinemaIds = [];
      let cinemaQueueStorageKey = null;
      if (isCinemaVenue && activeTenantSlug && numForReuse) {
        cinemaQueueStorageKey = buildScopedStorageKey('touchqr_cinema_orders', {
          slug: activeTenantSlug,
          spaceType: resolvedType,
          tableNumber: numForReuse
        });
        if (cinemaQueueStorageKey) {
          try {
            const rawQ = JSON.parse(localStorage.getItem(cinemaQueueStorageKey) || '[]');
            if (Array.isArray(rawQ)) {
              remainingCinemaIds = rawQ.map(String).filter((oid) => oid !== String(activeOrderTrack.id));
            }
          } catch { }
        }
      }

      if (orderIdKey) {
        handledSettledOrderIdsRef.current.add(orderIdKey);
        localStorage.removeItem(`touchqr_order_completed_time_${orderIdKey}`);
        try {
          const tenantSlug = activeTenantSlug;
          const scopedObsKey = tenantSlug
            ? buildScopedStorageKey('touchqr_observer_token', {
              slug: tenantSlug,
              spaceType: activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table',
              tableNumber: activeOrderTrack.table_number || effectiveTableNum || currentTableNum
            })
            : null;
          const scopedLastObsKey = tenantSlug && (activeOrderTrack.table_number || effectiveTableNum || currentTableNum)
            ? buildScopedStorageKey('touchqr_last_observed_order_id', {
              slug: tenantSlug,
              spaceType: activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table',
              tableNumber: activeOrderTrack.table_number || effectiveTableNum || currentTableNum
            })
            : null;
          sessionStorage.removeItem(`tq_track_${orderIdKey}`);
          localStorage.removeItem(`tq_track_${orderIdKey}`);
          sessionStorage.removeItem(`tq_obs_${orderIdKey}`);
          localStorage.removeItem(`tq_obs_${orderIdKey}`);
          if (remainingCinemaIds.length === 0) {
            if (scopedObsKey) localStorage.removeItem(scopedObsKey);
            if (scopedLastObsKey) {
              sessionStorage.removeItem(scopedLastObsKey);
              localStorage.removeItem(scopedLastObsKey);
            }
            if (tenantSlug) {
              sessionStorage.removeItem(`tq_active_tracking_token_${tenantSlug}`);
              sessionStorage.removeItem(`tq_active_observer_token_${tenantSlug}`);
            }
            sessionStorage.removeItem('tq_active_tracking_token');
            sessionStorage.removeItem('tq_active_observer_token');
          }
        } catch (e) { }
      }
      lastActiveTableOrderIdRef.current = null;

      setCompletedSpaceSnapshot(reuseSnapshot);

      const billPayload = {
        ...activeOrderTrack,
        spaceLabelSnapshot: getDynamicSpaceLabel(activeOrderTrack.table_number, resolvedType) || getDynamicSpaceLabel()
      };
      setLastCompletedBill(billPayload);
      setBillCompletedModal(billPayload);
      setOrderSuccessModal(null);
      setShowRunningOrderModal(false);
      persistLastCompletedBill(activeTenantSlug, billPayload, reuseSnapshot);

      if (cinemaQueueStorageKey) {
        if (remainingCinemaIds.length > 0) {
          localStorage.setItem(cinemaQueueStorageKey, JSON.stringify(remainingCinemaIds));
          const nextOrderId = remainingCinemaIds[0];
          const activeIdKey = getOrderStorageKey(activeOrderTrack.table_number, resolvedType);
          if (activeIdKey) localStorage.setItem(activeIdKey, nextOrderId);
          lastActiveTableOrderIdRef.current = nextOrderId;
          setActiveOrderId(nextOrderId);
          setActiveOrderTrack(null);
          setBillCompletedModal(billPayload);
          setOrderSuccessModal(null);
          return;
        }
        localStorage.removeItem(cinemaQueueStorageKey);
      }
      const tenantSlug = activeTenantSlug;

      // Silently clean active table lock & cart so next guest stays isolated, and lock Dine-In page into View-Only mode
      const key = getOrderStorageKey(activeOrderTrack.table_number, resolvedType);
      if (key) localStorage.removeItem(key);
      if (tenantSlug && numForReuse) {
        const scanKey = buildScopedStorageKey('touchqr_table_scan_time', {
          slug: tenantSlug,
          spaceType: resolvedType,
          tableNumber: numForReuse
        });
        if (scanKey) localStorage.removeItem(scanKey);
        const obsKey = buildScopedStorageKey('touchqr_observer_token', {
          slug: tenantSlug,
          spaceType: resolvedType,
          tableNumber: numForReuse
        });
        if (obsKey) localStorage.removeItem(obsKey);
        const lastObsKey = buildScopedStorageKey('touchqr_last_observed_order_id', {
          slug: tenantSlug,
          spaceType: resolvedType,
          tableNumber: numForReuse
        });
        if (lastObsKey) {
          localStorage.removeItem(lastObsKey);
          try { sessionStorage.removeItem(lastObsKey); } catch (e) { }
        }
      }
      setActiveOrderId(null);
      setActiveOrderTrack(null);
      if (canReuseForOrderAgain && reuseSnapshot) {
        setCurrentTableNum(reuseSnapshot.num);
        setCurrentSpaceType(reuseSnapshot.type);
        setCurrentTableToken(reuseSnapshot.token);
      } else {
        setCurrentTableNum('');
        setCurrentTableToken('');
      }
      setIsPostBillViewOnly(!canReuseForOrderAgain);
      setSessionExpired(false);
      setAutoKillSeconds(null);
      setCartItems([]);
      setShowCartDrawer(false);
      const pathSlug = getSlugFromUrl();
      let targetUrl = buildViewOnlyUrl();
      if (canReuseForOrderAgain && reuseSnapshot) {
        const reuseParams = new URLSearchParams();
        reuseParams.set('space_type', reuseSnapshot.type);
        reuseParams.set('table_num', reuseSnapshot.num);
        reuseParams.set('tkn', reuseSnapshot.token);
        const basePath = pathSlug ? `/${pathSlug}` : (window.location.pathname || '/');
        targetUrl = `${basePath}?${reuseParams.toString()}`;
      }
      window.history.replaceState({}, '', targetUrl);
      return;
    }

    if (!isCancelledOrRejected) {
      setAutoKillSeconds(null);
      return;
    }

    const summaryRounds = activeOrderTrack?.session_summary?.rounds || activeOrderTrack?.bill_summary?.rounds || activeOrderTrack?.rounds || [];
    const hasOpenSiblingRound = Array.isArray(summaryRounds) && summaryRounds.some(
      r => r && String(r.id) !== String(activeOrderTrack.id) &&
        ['pending', 'ordered', 'accepted', 'kitchen', 'preparing', 'ready', 'served'].includes(String(r.status || '').toLowerCase())
    );
    const isCancelledAddonRound = Boolean(
      effectiveTableNum &&
      (hasOpenSiblingRound || (summaryRounds.length === 0 && (Number(activeOrderTrack.round_number) > 1 || activeOrderTrack.parent_order_id)))
    );
    if (isCancelledAddonRound) {
      setAutoKillSeconds(null);
      const fallbackActiveRound = Array.isArray(summaryRounds)
        ? summaryRounds.find(r => r && String(r.id) !== String(activeOrderTrack.id) && !['cancelled', 'rejected', 'expired'].includes(String(r.status || '').toLowerCase()))
        : null;
      if (fallbackActiveRound?.id) {
        const spType = activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table';
        const activeIdKey = getOrderStorageKey(effectiveTableNum, spType);
        if (activeIdKey) localStorage.setItem(activeIdKey, String(fallbackActiveRound.id));
        setActiveOrderId(String(fallbackActiveRound.id));
        lastActiveTableOrderIdRef.current = String(fallbackActiveRound.id);
      } else {
        const spType = activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table';
        const activeIdKey = getOrderStorageKey(effectiveTableNum, spType);
        if (activeIdKey) localStorage.removeItem(activeIdKey);
        setActiveOrderId(null);
      }
      return;
    }

    const orderId = activeOrderTrack.id;
    const timeKey = `touchqr_order_completed_time_${orderId}`;
    let completedAt = Number(localStorage.getItem(timeKey));
    if (!completedAt || isNaN(completedAt)) {
      completedAt = Date.now();
      localStorage.setItem(timeKey, String(completedAt));
    }

    const updateCountdown = () => {
      const elapsedSec = Math.floor((Date.now() - completedAt) / 1000);
      const remainingSec = Math.max(0, 5 - elapsedSec);

      if (remainingSec <= 0) {
        // Auto-kill session cleanly after 5 seconds for cancelled/rejected orders
        localStorage.removeItem(timeKey);
        const tenantSlug = getActiveStorageTenantSlug();
        const nextCinId = advanceCinemaOrderQueueOnEnd(
          orderId,
          activeOrderTrack.table_number || effectiveTableNum || currentTableNum,
          activeOrderTrack.space_type || currentSpaceType,
          tenantSlug
        );
        try {
          const oid = String(activeOrderTrack.id || '');
          const scopedObsKey = tenantSlug
            ? buildScopedStorageKey('touchqr_observer_token', {
              slug: tenantSlug,
              spaceType: activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table',
              tableNumber: activeOrderTrack.table_number || effectiveTableNum || currentTableNum
            })
            : null;
          const scopedLastObsKey = tenantSlug && (activeOrderTrack.table_number || effectiveTableNum || currentTableNum)
            ? buildScopedStorageKey('touchqr_last_observed_order_id', {
              slug: tenantSlug,
              spaceType: activeOrderTrack.space_type || currentSpaceType || initialSpaceInfo.type || 'table',
              tableNumber: activeOrderTrack.table_number || effectiveTableNum || currentTableNum
            })
            : null;
          if (oid) {
            sessionStorage.removeItem(`tq_track_${oid}`);
            localStorage.removeItem(`tq_track_${oid}`);
            sessionStorage.removeItem(`tq_obs_${oid}`);
            localStorage.removeItem(`tq_obs_${oid}`);
          }
          if (!nextCinId) {
            if (scopedObsKey) localStorage.removeItem(scopedObsKey);
            if (scopedLastObsKey) {
              sessionStorage.removeItem(scopedLastObsKey);
              localStorage.removeItem(scopedLastObsKey);
            }
            if (tenantSlug) {
              sessionStorage.removeItem(`tq_active_tracking_token_${tenantSlug}`);
              sessionStorage.removeItem(`tq_active_observer_token_${tenantSlug}`);
            }
            sessionStorage.removeItem('tq_active_tracking_token');
            sessionStorage.removeItem('tq_active_observer_token');
          }
        } catch (e) { }
        if (nextCinId) {
          setActiveOrderId(nextCinId);
          setActiveOrderTrack(null);
          setAutoKillSeconds(null);
          return;
        }
        const key = getOrderStorageKey(activeOrderTrack.table_number, activeOrderTrack.space_type || currentSpaceType);
        if (key) localStorage.removeItem(key);
        lastActiveTableOrderIdRef.current = null;
        setActiveOrderId(null);
        setActiveOrderTrack(null);
        setCurrentTableNum('');
        setSessionExpired(true);
        setAutoKillSeconds(null);
        setCartItems([]);
        setShowCartDrawer(false);
        setShowRunningOrderModal(false);
        window.history.replaceState({}, '', buildCleanTenantUrl());
      } else {
        setAutoKillSeconds(remainingSec);
      }
    };

    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, [activeOrderTrack?.status, activeOrderTrack?.is_settled, activeOrderTrack?.id]);

  // 3-Minute Inactivity Auto-Kill for Table QR Scanned Customers who haven't added items or placed an order
  useEffect(() => {
    const tenantSlug = getActiveStorageTenantSlug();
    const isOrderRestorationComplete = Boolean(
      tenantSlug &&
      restoredTenantOrderRef.current === tenantSlug &&
      restoredOrderSlug === tenantSlug
    );
    const scanTimeKey = (tenantSlug && effectiveTableNum)
      ? buildScopedStorageKey('touchqr_table_scan_time', {
        slug: tenantSlug,
        spaceType: currentSpaceType || initialSpaceInfo.type || 'table',
        tableNumber: effectiveTableNum
      })
      : null;

    if (!isOrderRestorationComplete || isCounterSpace || isCinemaVenue || cartItems.length > 0 || !effectiveTableNum || sessionExpired || isPostBillViewOnly || isViewOnlyUrl || activeOrderId || lastActiveTableOrderIdRef.current || (activeOrderTrack && ['pending', 'ordered', 'accepted', 'kitchen', 'preparing', 'ready', 'served'].includes(String(activeOrderTrack.status || '').toLowerCase()))) {
      if (cartItems.length > 0 && scanTimeKey) {
        try { localStorage.removeItem(scanTimeKey); } catch { }
      }
      return;
    }

    const activeOrderKey = getOrderStorageKey(effectiveTableNum, currentSpaceType || initialSpaceInfo.type);
    if (activeOrderKey && localStorage.getItem(activeOrderKey)) {
      return;
    }

    if (!scanTimeKey) return;
    if (scanTimeInitializedRef.current !== scanTimeKey) {
      scanTimeInitializedRef.current = scanTimeKey;
      const existingScanTs = Number(localStorage.getItem(scanTimeKey));
      if (!existingScanTs || isNaN(existingScanTs) || (Date.now() - existingScanTs >= 180000)) {
        localStorage.setItem(scanTimeKey, String(Date.now()));
      }
    }
    let scanTime = Number(localStorage.getItem(scanTimeKey));
    if (!scanTime || isNaN(scanTime)) {
      scanTime = Date.now();
      localStorage.setItem(scanTimeKey, String(scanTime));
    }

    const checkInactivity = () => {
      const elapsedSec = Math.floor((Date.now() - scanTime) / 1000);
      const remainingSec = Math.max(0, 180 - elapsedSec);

      if (remainingSec <= 0) {
        // 3 minutes inactivity without placing an order -> shift to read-only menu
        localStorage.removeItem(scanTimeKey);
        setCurrentTableNum('');
        setSessionExpired(true);
        setCartItems([]);
        setShowCartDrawer(false);
        setShowRunningOrderModal(false);
        window.history.replaceState({}, '', buildCleanTenantUrl());
      }
    };

    checkInactivity();
    const timer = setInterval(checkInactivity, 1000);
    return () => clearInterval(timer);
  }, [info?.slug, restoredOrderSlug, effectiveTableNum, activeOrderId, activeOrderTrack?.status, sessionExpired, isCounterSpace, cartItems.length]);

  // Multi-Device Table-Level Live Sync Effect (Only runs if table QR code scanned OR order active in session)
  useEffect(() => {
    if (!effectiveTableNum && !activeOrderId) {
      setActiveOrderTrack(null);
      return;
    }

    let isCurrentEffect = true;
    const currentSlug = String(getSlugFromUrl() || (info && info.slug) || '').trim().toLowerCase();

    let streamAbort = null;
    let streamReconnectTimer = null;

    const readStoredObserverToken = (orderKeyId, spaceType) => {
      try {
        const storageSlug = currentSlug || getActiveStorageTenantSlug();
        const scopedObsKey = storageSlug
          ? buildScopedStorageKey('touchqr_observer_token', {
            slug: storageSlug,
            spaceType: spaceType || 'table',
            tableNumber: effectiveTableNum
          })
          : null;
        return (
          (orderKeyId && typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`tq_obs_${orderKeyId}`)) ||
          (orderKeyId && typeof localStorage !== 'undefined' && localStorage.getItem(`tq_obs_${orderKeyId}`)) ||
          (scopedObsKey && typeof localStorage !== 'undefined' && localStorage.getItem(scopedObsKey)) ||
          (storageSlug && typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`tq_active_observer_token_${storageSlug}`)) ||
          ''
        );
      } catch (e) {
        return '';
      }
    };

    const getObservedOrderStorageKey = (spaceType) => {
      const storageSlug = currentSlug || getActiveStorageTenantSlug();
      if (!storageSlug || !effectiveTableNum) return null;
      return buildScopedStorageKey('touchqr_last_observed_order_id', {
        slug: storageSlug,
        spaceType: spaceType || 'table',
        tableNumber: effectiveTableNum
      });
    };

    const readStoredObservedOrderId = (spaceType) => {
      try {
        const obsOrderKey = getObservedOrderStorageKey(spaceType);
        if (!obsOrderKey) return '';
        return (
          (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(obsOrderKey)) ||
          (typeof localStorage !== 'undefined' && localStorage.getItem(obsOrderKey)) ||
          ''
        );
      } catch (e) {
        return '';
      }
    };

    const persistStoredObservedOrderId = (orderIdVal, spaceType) => {
      if (!orderIdVal) return;
      try {
        const obsOrderKey = getObservedOrderStorageKey(spaceType);
        if (!obsOrderKey) return;
        const cleanVal = String(orderIdVal);
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(obsOrderKey, cleanVal);
        if (typeof localStorage !== 'undefined') localStorage.setItem(obsOrderKey, cleanVal);
      } catch (e) { }
    };

    const persistStoredObserverToken = (tok, orderIds = [], spaceType) => {
      if (!tok) return;
      try {
        orderIds.filter(Boolean).forEach((oid) => {
          if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(`tq_obs_${oid}`, tok);
          if (typeof localStorage !== 'undefined') localStorage.setItem(`tq_obs_${oid}`, tok);
        });
        const storageSlug = currentSlug || getActiveStorageTenantSlug();
        if (storageSlug && typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(`tq_active_observer_token_${storageSlug}`, tok);
        }
        const scopedObsKey = storageSlug
          ? buildScopedStorageKey('touchqr_observer_token', {
            slug: storageSlug,
            spaceType: spaceType || 'table',
            tableNumber: effectiveTableNum
          })
          : null;
        if (scopedObsKey && typeof localStorage !== 'undefined') {
          localStorage.setItem(scopedObsKey, tok);
        }
      } catch (e) { }
    };

    const checkTableStatus = async () => {
      try {
        if (!isCurrentEffect) {
          return;
        }
        if (activeOrderId && trackingExpiredRef.current) {
          return;
        }
        if (tableAccessBlockedRef.current && !activeOrderId) {
          return;
        }
        let trackRequestFailed = false;
        const storageSlug = currentSlug || getActiveStorageTenantSlug();
        if (activeOrderId) {
          let trackingToken = '';
          let trackObserverToken = '';
          try {
            trackObserverToken = readStoredObserverToken(activeOrderId, currentSpaceType || initialSpaceInfo.type || 'table');
            const activeTrkOrderId = storageSlug && typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(`tq_active_tracking_order_${storageSlug}`) : '';
            const canFallbackActiveTrk = !activeTrkOrderId || String(activeTrkOrderId) === String(activeOrderId) || !trackObserverToken;
            trackingToken = typeof sessionStorage !== 'undefined'
              ? (sessionStorage.getItem(`tq_track_${activeOrderId}`) || localStorage.getItem(`tq_track_${activeOrderId}`) || (storageSlug && canFallbackActiveTrk ? sessionStorage.getItem(`tq_active_tracking_token_${storageSlug}`) : '') || '')
              : '';
            const data = await trackOrderStatus(activeOrderId, currentSlug, trackingToken, trackObserverToken);
            if (!isCurrentEffect) return;
            if (data) {
              const dStatus = String(data.status || '').toLowerCase();
              const isDTerminal = Boolean(
                data.is_settled === 1 ||
                data.is_settled === '1' ||
                data.is_settled === true ||
                ['completed', 'cancelled', 'rejected', 'expired'].includes(dStatus)
              );
              const dataRounds = data.session_summary?.rounds || data.bill_summary?.rounds || data.rounds || [];
              const hasActiveSibling = Array.isArray(dataRounds) && dataRounds.some(
                r => r && String(r.id) !== String(data.id) &&
                  ['pending', 'ordered', 'accepted', 'kitchen', 'preparing', 'ready', 'served'].includes(String(r.status || '').toLowerCase())
              );
              const isCancelledAddon = ['cancelled', 'rejected'].includes(dStatus) && (
                hasActiveSibling ||
                (dataRounds.length === 0 && (Number(data.round_number) > 1 || Boolean(data.parent_order_id)))
              );
              const activeSpType = data.space_type || currentSpaceType || initialSpaceInfo.type || 'table';
              if (isCancelledAddon && effectiveTableNum && !isCounterSpace) {
                const activeAlt = Array.isArray(dataRounds)
                  ? dataRounds.find(r => r && String(r.id) !== String(data.id) && !['cancelled', 'rejected', 'expired'].includes(String(r.status || '').toLowerCase()))
                  : null;
                if (activeAlt?.id) {
                  const spKey = getOrderStorageKey(effectiveTableNum || currentTableNum, activeSpType);
                  if (spKey) localStorage.setItem(spKey, String(activeAlt.id));
                  setActiveOrderId(String(activeAlt.id));
                  lastActiveTableOrderIdRef.current = String(activeAlt.id);
                } else {
                  const spKey = getOrderStorageKey(effectiveTableNum || currentTableNum, activeSpType);
                  if (spKey) localStorage.removeItem(spKey);
                  setActiveOrderId(null);
                }
                // Let table-level sync recover active Round 1
              } else {
                if (!isDTerminal) {
                  lastActiveTableOrderIdRef.current = String(data.id || activeOrderId);
                }
                setActiveOrderTrack(data);
                // Silently inspect background Cinema concurrent orders on the same seat so completed/cancelled items prune cleanly and switcher badges stay current
                const activeSeatNum = data.table_number || effectiveTableNum || currentTableNum;
                const otherCinIds = isCinemaVenue
                  ? readCinemaOrderQueueIds(activeSeatNum, activeSpType).filter(qId => String(qId) !== String(data.id || activeOrderId))
                  : [];
                if (otherCinIds.length > 0 && storageSlug) {
                  Promise.all(otherCinIds.map(async (qId) => {
                    try {
                      const qTok = sessionStorage.getItem(`tq_track_${qId}`) || localStorage.getItem(`tq_track_${qId}`) || '';
                      if (!qTok) return { qId, remove: false, meta: null };
                      const qData = await trackOrderStatus(qId, currentSlug, qTok, '');
                      const qs = String(qData?.status || '').toLowerCase();
                      const isDone = !qData || ['completed', 'cancelled', 'rejected', 'expired'].includes(qs);
                      return {
                        qId,
                        remove: isDone,
                        meta: isDone ? null : {
                          delivery_slot: qData.delivery_slot,
                          status: qs,
                          order_number: qData.order_number || qId
                        }
                      };
                    } catch (qErr) {
                      return { qId, remove: qErr?.status === 410 || qErr?.status === 404, meta: null };
                    }
                  })).then((bgResults) => {
                    if (!isCurrentEffect) return;
                    const cinKey = buildScopedStorageKey('touchqr_cinema_orders', {
                      slug: storageSlug,
                      spaceType: activeSpType,
                      tableNumber: activeSeatNum
                    });
                    const removeSet = new Set(bgResults.filter(r => r.remove).map(r => String(r.qId)));
                    if (cinKey && removeSet.size > 0) {
                      const remaining = readCinemaOrderQueueIds(activeSeatNum, activeSpType).filter(id => !removeSet.has(String(id)));
                      if (remaining.length > 0) localStorage.setItem(cinKey, JSON.stringify(remaining));
                      else localStorage.removeItem(cinKey);
                      removeSet.forEach((rmId) => {
                        try {
                          sessionStorage.removeItem(`tq_track_${rmId}`);
                          localStorage.removeItem(`tq_track_${rmId}`);
                          sessionStorage.removeItem(`tq_obs_${rmId}`);
                          localStorage.removeItem(`tq_obs_${rmId}`);
                        } catch { }
                      });
                    }
                    setCinQueueMeta(prev => {
                      const next = { ...prev, [String(data.id || activeOrderId)]: { delivery_slot: data.delivery_slot, status: dStatus, order_number: data.order_number || data.id } };
                      bgResults.forEach(r => {
                        if (r.remove) delete next[String(r.qId)];
                        else if (r.meta) next[String(r.qId)] = r.meta;
                      });
                      return next;
                    });
                  }).catch(() => { });
                } else if (isCinemaVenue) {
                  setCinQueueMeta(prev => ({
                    ...prev,
                    [String(data.id || activeOrderId)]: { delivery_slot: data.delivery_slot, status: dStatus, order_number: data.order_number || data.id }
                  }));
                }
                return;
              }
            }
          } catch (trackErr) {
            if (!isCurrentEffect) return;
            // Order tracking expired (410) -> purge all stored credentials, stop polling/SSE, and reset or advance queued cinema order
            if (trackErr?.status === 410 || trackErr?.message?.includes('expired') || trackErr?.error === 'tracking_expired') {
              const spaceTypeKey = currentSpaceType || initialSpaceInfo.type || 'table';
              const nextCin410 = advanceCinemaOrderQueueOnEnd(activeOrderId, effectiveTableNum || currentTableNum, spaceTypeKey, storageSlug);
              try {
                sessionStorage.removeItem(`tq_track_${activeOrderId}`);
                localStorage.removeItem(`tq_track_${activeOrderId}`);
                sessionStorage.removeItem(`tq_obs_${activeOrderId}`);
                localStorage.removeItem(`tq_obs_${activeOrderId}`);
                if (storageSlug) {
                  if (sessionStorage.getItem(`tq_active_tracking_token_${storageSlug}`) === trackingToken) {
                    sessionStorage.removeItem(`tq_active_tracking_token_${storageSlug}`);
                  }
                  if (!nextCin410) {
                    sessionStorage.removeItem(`tq_active_observer_token_${storageSlug}`);
                    const scopedObsKey = buildScopedStorageKey('touchqr_observer_token', {
                      slug: storageSlug,
                      spaceType: spaceTypeKey,
                      tableNumber: effectiveTableNum || currentTableNum
                    });
                    if (scopedObsKey) localStorage.removeItem(scopedObsKey);
                    const scopedLastObsKey = getObservedOrderStorageKey(spaceTypeKey);
                    if (scopedLastObsKey) {
                      sessionStorage.removeItem(scopedLastObsKey);
                      localStorage.removeItem(scopedLastObsKey);
                    }
                  }
                }
                if (!nextCin410) {
                  const expiredKey = getOrderStorageKey(effectiveTableNum || currentTableNum, spaceTypeKey);
                  if (expiredKey) localStorage.removeItem(expiredKey);
                }
              } catch (e) { }
              if (streamAbort) {
                try { streamAbort.abort(); } catch { }
              }
              if (nextCin410) {
                setActiveOrderId(nextCin410);
                setActiveOrderTrack(null);
                return;
              }
              lastActiveTableOrderIdRef.current = null;
              trackingExpiredRef.current = true;
              setActiveOrderId(null);
              setActiveOrderTrack(null);
              return;
            }
            if (trackErr?.status === 401 || trackErr?.status === 403) {
              const spaceTypeKey = currentSpaceType || initialSpaceInfo.type || 'table';
              const nextCin401 = advanceCinemaOrderQueueOnEnd(activeOrderId, effectiveTableNum || currentTableNum, spaceTypeKey, storageSlug);
              try {
                sessionStorage.removeItem(`tq_track_${activeOrderId}`);
                localStorage.removeItem(`tq_track_${activeOrderId}`);
                sessionStorage.removeItem(`tq_obs_${activeOrderId}`);
                localStorage.removeItem(`tq_obs_${activeOrderId}`);
                if (storageSlug && !nextCin401) {
                  if (!nextCin401) {
                    sessionStorage.removeItem(`tq_active_observer_token_${storageSlug}`);
                    const scopedObsKey = buildScopedStorageKey('touchqr_observer_token', {
                      slug: storageSlug,
                      spaceType: spaceTypeKey,
                      tableNumber: effectiveTableNum || currentTableNum
                    });
                    if (scopedObsKey) localStorage.removeItem(scopedObsKey);
                    const scopedLastObsKey = getObservedOrderStorageKey(spaceTypeKey);
                    if (scopedLastObsKey) {
                      sessionStorage.removeItem(scopedLastObsKey);
                      localStorage.removeItem(scopedLastObsKey);
                    }
                  }
                }
                if (!nextCin401) {
                  const staleKey = getOrderStorageKey(effectiveTableNum || currentTableNum, spaceTypeKey);
                  if (staleKey) localStorage.removeItem(staleKey);
                }
              } catch (e) { }
              if (nextCin401) {
                setActiveOrderId(nextCin401);
                setActiveOrderTrack(null);
                return;
              }
              lastActiveTableOrderIdRef.current = null;
              setActiveOrderId(null);
              setActiveOrderTrack(null);
              if (!effectiveTableNum || isCounterSpace) {
                return;
              }
            } else if (trackErr?.message?.includes('not found') || trackErr?.status === 404 || String(trackErr).includes('404')) {
              const prevRoundNum = Number(activeOrderTrack?.round_number) || 1;
              const prevParentId = activeOrderTrack?.parent_order_id || null;
              setActiveOrderTrack({
                id: activeOrderId,
                status: 'cancelled',
                table_number: effectiveTableNum,
                ...(prevRoundNum > 1 ? { round_number: prevRoundNum } : {}),
                ...(prevParentId ? { parent_order_id: prevParentId } : {})
              });
              return;
            } else if (!trackErr?.status || trackErr.status >= 500 || trackErr.isTimeout) {
              trackRequestFailed = true;
            }
          }
        }
        if (!isCurrentEffect || tableAccessBlockedRef.current) return;
        // Multi-device table sync ONLY if table QR code was scanned
        if (effectiveTableNum && !sessionExpired && !isPostBillViewOnly && !isViewOnlyUrl) {
          const effectiveQrToken = currentTableToken || initialSpaceInfo.token || (new URLSearchParams(window.location.search).get('tkn') || '').trim();
          const targetSpaceType = currentSpaceType || initialSpaceInfo.type || 'table';
          const prevTrackedId = lastActiveTableOrderIdRef.current || activeOrderId || readStoredObservedOrderId(targetSpaceType) || '';
          const observerToken = readStoredObserverToken(prevTrackedId, targetSpaceType);
          let trackingToken = '';
          try {
            if (prevTrackedId) {
              const activeTrkOrdId = storageSlug && typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(`tq_active_tracking_order_${storageSlug}`) : '';
              const canFallbackTrk = !activeTrkOrdId || String(activeTrkOrdId) === String(prevTrackedId) || !observerToken;
              trackingToken =
                (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(`tq_track_${prevTrackedId}`) : '') ||
                (typeof localStorage !== 'undefined' ? localStorage.getItem(`tq_track_${prevTrackedId}`) : '') ||
                (storageSlug && canFallbackTrk && typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(`tq_active_tracking_token_${storageSlug}`) : '') ||
                '';
            }
          } catch (e) { }
          if (effectiveQrToken) {
            let tableData = null;
            try {
              tableData = await fetchActiveTableOrder(
                currentSlug,
                effectiveTableNum,
                effectiveQrToken,
                targetSpaceType,
                prevTrackedId,
                { observerToken, trackingToken }
              );
              if (!isCurrentEffect) return;
            } catch (tableErr) {
              if (!isCurrentEffect) return;
              const tableErrCode = String(tableErr?.error || '').toLowerCase();
              if (tableErr?.status === 403 && ['unauthorized_table_access', 'legacy_qr_deprecated', 'space_inactive', 'restaurant_inactive', 'subscription_expired'].includes(tableErrCode)) {
                tableAccessBlockedRef.current = true;
                return;
              }
              throw tableErr;
            }
            if (tableData) {
              if (tableData.session_observer_token) {
                persistStoredObserverToken(
                  tableData.session_observer_token,
                  [tableData.id, tableData.latest_order_id],
                  targetSpaceType
                );
              }
              const tdStatus = String(tableData.status || '').toLowerCase();
              const isTdTerminal = Boolean(
                tableData.is_settled === 1 ||
                tableData.is_settled === '1' ||
                tableData.is_settled === true ||
                ['completed', 'cancelled', 'rejected'].includes(tdStatus)
              );
              if (!isTdTerminal) {
                const observedId = String(tableData.latest_order_id || tableData.id);
                lastActiveTableOrderIdRef.current = observedId;
                persistStoredObservedOrderId(observedId, targetSpaceType);
              }
              setActiveOrderTrack(tableData);
            } else {
              // If activeOrderId tracking suffered a transient network/5xx/auth error, do not immediately expire the live session into a red alert banner
              if (activeOrderId && trackRequestFailed) {
                return;
              }
              // Only force View-Only lock when THIS session actually had a live tracked order that ended; otherwise just clear ancient stale localStorage ID
              if (lastActiveTableOrderIdRef.current && !isCounterSpace && !isHotelVenue && !isCinemaVenue && targetSpaceType !== 'counter' && targetSpaceType !== 'room' && targetSpaceType !== 'cinema_seat' && targetSpaceType !== 'cinema') {
                if (prevTrackedId && (trackingToken || observerToken)) {
                  try {
                    const recoveredOrder = await trackOrderStatus(prevTrackedId, currentSlug, trackingToken, observerToken);
                    if (!isCurrentEffect) return;
                    if (recoveredOrder) {
                      setActiveOrderTrack(recoveredOrder);
                      return;
                    }
                  } catch (e) { }
                }
                lastActiveTableOrderIdRef.current = null;
                const staleKey = getOrderStorageKey(effectiveTableNum, targetSpaceType);
                if (staleKey) localStorage.removeItem(staleKey);
                const obsOrderKey = getObservedOrderStorageKey(targetSpaceType);
                if (obsOrderKey) {
                  try { localStorage.removeItem(obsOrderKey); sessionStorage.removeItem(obsOrderKey); } catch (e) { }
                }
                const storageSlug = currentSlug || getActiveStorageTenantSlug();
                const scopedObsKey = storageSlug
                  ? buildScopedStorageKey('touchqr_observer_token', {
                    slug: storageSlug,
                    spaceType: targetSpaceType || 'table',
                    tableNumber: effectiveTableNum
                  })
                  : null;
                if (scopedObsKey) {
                  try { localStorage.removeItem(scopedObsKey); } catch (e) { }
                }
                try {
                  localStorage.removeItem(`tq_track_${prevTrackedId}`);
                  sessionStorage.removeItem(`tq_track_${prevTrackedId}`);
                  localStorage.removeItem(`tq_obs_${prevTrackedId}`);
                  sessionStorage.removeItem(`tq_obs_${prevTrackedId}`);
                } catch (e) { }
                setActiveOrderId(null);
                setActiveOrderTrack(null);
                setCurrentTableNum('');
                setCurrentTableToken('');
                setSessionExpired(false);
                setIsPostBillViewOnly(true);
                setCartItems([]);
                setShowCartDrawer(false);
                window.history.replaceState({}, '', buildViewOnlyUrl());
                return;
              }
              if (activeOrderId && prevTrackedId) {
                const staleKey = getOrderStorageKey(effectiveTableNum, targetSpaceType);
                if (staleKey) localStorage.removeItem(staleKey);
                setActiveOrderId(null);
              }
              const staleObsOrderKey = getObservedOrderStorageKey(targetSpaceType);
              if (staleObsOrderKey) {
                try { localStorage.removeItem(staleObsOrderKey); sessionStorage.removeItem(staleObsOrderKey); } catch (e) { }
              }
              lastActiveTableOrderIdRef.current = null;
              setActiveOrderTrack(null);
            }
          }
        }
      } catch (err) {
        if (!isCurrentEffect) return;
        console.error('Failed to sync table order:', err);
      }
    };

    let isChecking = false;
    let syncQueued = false;
    const runStatusSync = async () => {
      if (!isCurrentEffect) return;
      if (isChecking) {
        syncQueued = true;
        return;
      }
      isChecking = true;
      try {
        await checkTableStatus();
      } finally {
        isChecking = false;
        if (syncQueued && isCurrentEffect) {
          syncQueued = false;
          runStatusSync();
        }
      }
    };

    runStatusSync();

    // Sequential timer slows down when SSE live stream is connected; 1s fallback otherwise
    let hasLiveStream = false;
    let pollTimer = null;
    const scheduleNextCustomerPoll = () => {
      if (!isCurrentEffect) return;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = setTimeout(() => {
        pollTimer = null;
        if (!isCurrentEffect) return;
        if (typeof document === 'undefined' || !document.hidden) {
          void runStatusSync().finally(() => {
            if (isCurrentEffect) scheduleNextCustomerPoll();
          });
        } else {
          scheduleNextCustomerPoll();
        }
      }, hasLiveStream ? 4000 : 1200);
    };
    scheduleNextCustomerPoll();

    let bcChannel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bcChannel = new BroadcastChannel('touchqr_live_orders');
        bcChannel.onmessage = () => {
          if (isCurrentEffect) runStatusSync();
        };
      }
    } catch { }

    const handleWakeup = () => {
      if (!isCurrentEffect) return;
      if (typeof document === 'undefined' || !document.hidden) {
        runStatusSync();
      }
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWakeup);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', handleWakeup);
    }

    // Real-time SSE push stream for cross-device instant updates on Express/persistent hosts
    const startLiveStream = async () => {
      if (!isCurrentEffect || (activeOrderId && trackingExpiredRef.current) || tableAccessBlockedRef.current || sessionExpired || isPostBillViewOnly || isViewOnlyUrl) return;
      if (!currentSlug || typeof AbortController === 'undefined') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const streamQrToken = currentTableToken || initialSpaceInfo.token || (sp ? (sp.get('tkn') || sp.get('token') || sp.get('sig') || '').trim() : '');
      const streamSpaceType = currentSpaceType || initialSpaceInfo.type || info?.table_prefix || 'table';
      const trackedKey = activeOrderId || lastActiveTableOrderIdRef.current || '';
      const storageSlug = currentSlug || getActiveStorageTenantSlug();
      let streamTrackingTok = '';
      if (trackedKey) {
        streamTrackingTok =
          safeStorageGet(`tq_track_${trackedKey}`, '', 'session') ||
          safeStorageGet(`tq_track_${trackedKey}`, '', 'local') ||
          (storageSlug ? safeStorageGet(`tq_active_tracking_token_${storageSlug}`, '', 'session') : '') ||
          '';
      }
      const streamObserverTok = readStoredObserverToken(trackedKey, streamSpaceType);
      const canAuthOrder = Boolean(activeOrderId && (streamTrackingTok || streamObserverTok));
      const canAuthTable = Boolean(effectiveTableNum && streamQrToken && streamSpaceType !== 'counter' && streamSpaceType !== 'cinema_seat');
      if (!canAuthOrder && !canAuthTable) return;

      streamAbort = new AbortController();
      const result = await subscribeOrderLiveStream({
        slug: currentSlug,
        orderId: canAuthOrder ? activeOrderId : '',
        tableNumber: effectiveTableNum || '',
        spaceType: streamSpaceType,
        tableToken: streamQrToken,
        trackingToken: streamTrackingTok,
        observerToken: streamObserverTok,
        signal: streamAbort.signal,
        onOpen: () => {
          if (isCurrentEffect) hasLiveStream = true;
        },
        onEvent: () => {
          if (isCurrentEffect) runStatusSync();
        }
      });

      hasLiveStream = false;
      if (!isCurrentEffect || result?.aborted) return;
      // Stop reconnecting on serverless poll-mode or permanent 4xx errors; back off on 429 rate-limit
      if (result?.mode === 'poll' || result?.status === 401 || result?.status === 403 || result?.status === 404 || result?.status === 400 || result?.status === 410) return;
      const reconnectDelayMs = result?.status === 429 ? 15000 : 4000;
      streamReconnectTimer = setTimeout(() => {
        if (isCurrentEffect) startLiveStream();
      }, reconnectDelayMs);
    };
    startLiveStream();

    return () => {
      isCurrentEffect = false;
      hasLiveStream = false;
      if (pollTimer) clearTimeout(pollTimer);
      if (streamReconnectTimer) clearTimeout(streamReconnectTimer);
      if (streamAbort) {
        try { streamAbort.abort(); } catch { }
      }
      if (bcChannel) {
        try { bcChannel.close(); } catch { }
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', handleWakeup);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleWakeup);
      }
    };
  }, [activeOrderId, effectiveTableNum, currentSpaceType, currentTableToken, info?.slug, sessionExpired, isPostBillViewOnly]);

  const subtractSubmittedItems = (prevCart, submittedItems) => {
    if (!Array.isArray(prevCart) || prevCart.length === 0) return [];
    const remainingToSubtract = new Map();
    (submittedItems || []).forEach(si => {
      const key = `${si.dish_id}::${si.portion || ''}::${JSON.stringify(si.modifiers || [])}`;
      remainingToSubtract.set(key, (remainingToSubtract.get(key) || 0) + (Number(si.quantity) || 0));
    });
    return prevCart.reduce((acc, item) => {
      const key = `${item.dish?.id}::${item.portion || ''}::${JSON.stringify(item.modifiers || [])}`;
      const subQty = remainingToSubtract.get(key) || 0;
      if (subQty <= 0) {
        acc.push(item);
      } else {
        const itemQty = Number(item.quantity) || 0;
        const used = Math.min(itemQty, subQty);
        remainingToSubtract.set(key, subQty - used);
        const left = itemQty - used;
        if (left > 0) acc.push({ ...item, quantity: left });
      }
      return acc;
    }, []);
  };

  const buildOptimisticOrderTrack = (prev, res, orderItems, fallbackMeta) => {
    const nextRoundItems = Array.isArray(orderItems) ? orderItems : [];
    const primaryId = res.primary_order_id || res.order_id;
    const prevPrimaryId = prev?.session_summary?.rounds?.[0]?.id || prev?.parent_order_id || prev?.id;
    const matchesPrevSession = Boolean(
      prev && (
        String(prev.id) === String(primaryId) ||
        String(prevPrimaryId) === String(primaryId) ||
        (prev.session_id && res.session_id && prev.session_id === res.session_id)
      )
    );
    if (res.is_addon && matchesPrevSession) {
      const prevItems = Array.isArray(prev.session_summary?.items)
        ? prev.session_summary.items
        : (Array.isArray(prev.items) ? prev.items : []);
      const prevBaseSub = Number(prev.session_summary?.subtotal_amount ?? prev.subtotal_amount ?? 0) || 0;
      const prevBaseTax = Number(prev.session_summary?.tax_amount ?? prev.tax_amount ?? 0) || 0;
      const prevBaseGrand = Number(prev.session_summary?.grand_total_amount ?? prev.grand_total_amount ?? prev.total_amount ?? 0) || 0;
      const prevRounds = Array.isArray(prev.session_summary?.rounds)
        ? prev.session_summary.rounds
        : (Array.isArray(prev.rounds) ? prev.rounds : [{
          id: prev.id,
          round_number: Number(prev.round_number) || 1,
          status: prev.status,
          kitchen_prepared: Number(prev.kitchen_prepared) || 0,
          items: prevItems,
          subtotal_amount: prevBaseSub,
          tax_amount: prevBaseTax,
          grand_total_amount: prevBaseGrand
        }]);
      if (prevRounds.some(r => String(r?.id) === String(res.order_id))) {
        return prev;
      }
      const newRoundEntry = {
        id: res.order_id,
        order_number: res.order_number || res.order_id,
        round_number: res.round_number || (prevRounds.length + 1),
        status: res.status || 'pending',
        kitchen_prepared: 0,
        items: nextRoundItems,
        notes: res.notes || '',
        subtotal_amount: res.subtotal_amount || 0,
        tax_amount: res.tax_amount || 0,
        grand_total_amount: res.grand_total_amount || res.total_amount || 0
      };
      const mergedRounds = [...prevRounds, newRoundEntry];
      const mergedGrand = prevBaseGrand + (Number(res.grand_total_amount ?? res.total_amount ?? 0) || 0);
      const mergedSub = prevBaseSub + (Number(res.subtotal_amount || 0) || 0);
      const mergedTax = prevBaseTax + (Number(res.tax_amount || 0) || 0);
      const mergedItems = [...prevItems, ...nextRoundItems];
      return {
        ...prev,
        latest_order_id: res.order_id,
        status: res.status || 'pending',
        kitchen_prepared: 0,
        round_number: res.round_number || mergedRounds.length,
        items: mergedItems,
        total_amount: mergedGrand,
        subtotal_amount: mergedSub,
        tax_amount: mergedTax,
        grand_total_amount: mergedGrand,
        rounds: mergedRounds,
        ...(prev.session_summary ? {
          session_summary: {
            ...prev.session_summary,
            round_count: mergedRounds.length,
            rounds: mergedRounds,
            items: mergedItems,
            subtotal_amount: mergedSub,
            tax_amount: mergedTax,
            grand_total_amount: mergedGrand
          }
        } : {})
      };
    }
    return {
      id: primaryId,
      order_number: res.order_number || res.order_id,
      latest_order_id: res.order_id,
      session_id: res.session_id || null,
      table_number: res.table_number || fallbackMeta.tableNumber,
      space_type: fallbackMeta.spaceType,
      status: res.status || 'pending',
      kitchen_prepared: 0,
      round_number: res.round_number || 1,
      order_type: res.order_type || fallbackMeta.orderType,
      token_number: res.token_number || null,
      token_display: res.token_display || null,
      delivery_slot: res.delivery_slot || 'now',
      interval_batch_fired: Number(res.interval_batch_fired) === 1 ? 1 : 0,
      delivery_code: res.delivery_code || null,
      runner_name: res.runner_name || null,
      runner_flag: res.runner_flag || null,
      payment_method: res.payment_method || null,
      payment_status: res.payment_status || null,
      payment_reference: res.payment_reference || null,
      upi_pay_meta: res.upi_pay_meta || prev?.upi_pay_meta || null,
      total_amount: res.total_amount,
      subtotal_amount: res.subtotal_amount,
      tax_amount: res.tax_amount,
      grand_total_amount: res.grand_total_amount,
      notes: res.notes || '',
      items: nextRoundItems
    };
  };

  const isCinemaSeatPayCtx = Boolean(isCinemaVenue && !isCounterSpace);
  const customerPaymentMode = String(info?.customer_payment_mode || info?.menu_preferences?.customer_payment_mode || 'both').toLowerCase();
  const hasPgOptGlobal = Boolean(info?.phonepe_pg_enabled) && (isCinemaSeatPayCtx || customerPaymentMode !== 'pay_after_only');
  const hasUpiOptGlobal = Boolean(info?.upi_available || (info?.upi_id && String(info.upi_id).trim()));
  const cinPolicyGlobal = String(info?.cinema_payment_mode || 'prepaid_only').toLowerCase();
  const counterPolicyGlobal = String(info?.counter_payment_mode || 'allow_pay_later').toLowerCase();
  const isCounterPrepaidOnly = Boolean(isCounterSpace && counterPolicyGlobal === 'prepaid_only' && hasPgOptGlobal);
  const allowPayLaterGlobal = !isCinemaSeatPayCtx && !isCounterPrepaidOnly && !(customerPaymentMode === 'gateway_only' && hasPgOptGlobal);
  const defaultPayLaterId = isCounterSpace ? 'pay_at_counter' : 'pay_at_seat';
  const resolvedCartPaymentChoice = (() => {
    if (cinemaPaymentChoice === 'phonepe_pg' && hasPgOptGlobal) return 'phonepe_pg';
    if (cinemaPaymentChoice === 'room_folio' && isHotelVenue && !isCounterSpace && allowPayLaterGlobal) return 'room_folio';
    if ((cinemaPaymentChoice === 'pay_at_counter' || cinemaPaymentChoice === 'pay_at_seat') && allowPayLaterGlobal) return defaultPayLaterId;
    if (isCinemaSeatPayCtx) {
      return hasPgOptGlobal ? 'phonepe_pg' : '';
    }
    if (isCounterPrepaidOnly) {
      return hasPgOptGlobal ? 'phonepe_pg' : '';
    }
    if (customerPaymentMode === 'gateway_only' && hasPgOptGlobal) return 'phonepe_pg';
    if (isHotelVenue && !isCounterSpace) return 'room_folio';
    return defaultPayLaterId;
  })();
  const cleanPrepaidUpiRef = String(upiPrepaidRefInput || '').trim().replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64);
  const computeCustomerOrderCharges = (subtotalAmt, restoInfo, isTakeaway) => {
    const sub = Number(subtotalAmt) || 0;
    const isGst = isFlagEnabled(restoInfo?.gst_enabled, false);
    const gstRateNum = Number(restoInfo?.gst_rate) > 0 ? Number(restoInfo.gst_rate) : 5;
    const halfRate = gstRateNum / 200;
    const cgst = isGst ? Math.round(sub * halfRate * 100) / 100 : 0;
    const sgst = isGst ? Math.round(sub * halfRate * 100) / 100 : 0;
    const packagingCharge = (isTakeaway && restoInfo?.packaging_charge_enabled === true)
      ? Math.round(Math.min(500, Math.max(0, Number(restoInfo?.packaging_charge_amount) || 0)) * 100) / 100
      : 0;
    const serviceChargeRate = (!isTakeaway && restoInfo?.service_charge_enabled === true)
      ? Math.min(20, Math.max(0, Number(restoInfo?.service_charge_rate) || 0))
      : 0;
    const serviceCharge = serviceChargeRate > 0
      ? Math.round(sub * (serviceChargeRate / 100) * 100) / 100
      : 0;
    const grandTotal = Math.round((sub + cgst + sgst + packagingCharge + serviceCharge) * 100) / 100;
    return { isGst, gstRate: gstRateNum, cgst, sgst, packagingCharge, serviceCharge, serviceChargeRate, grandTotal };
  };
  const cartPaySubtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const cartPayGrandTotal = computeCustomerOrderCharges(cartPaySubtotal, info, isCounterSpace).grandTotal;
  const cartUpiId = String(info?.upi_id || '').trim();
  const cartUpiDeepLink = (resolvedCartPaymentChoice === 'upi_direct' && cartUpiId && cartPayGrandTotal > 0)
    ? `upi://pay?pa=${encodeURIComponent(cartUpiId).replace(/%40/g, '@')}&pn=${encodeURIComponent(String(info?.upi_payee_name || info?.name || 'Merchant').trim())}&am=${cartPayGrandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Order ${info?.name || ''}`.trim())}`
    : '';

  useEffect(() => {
    let active = true;
    if (!showCartDrawer || resolvedCartPaymentChoice !== 'upi_direct' || !cartUpiDeepLink) {
      setUpiPrepaidQrUrl('');
      return undefined;
    }
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(cartUpiDeepLink, { width: 170, margin: 1 }))
      .then((url) => { if (active) setUpiPrepaidQrUrl(url); })
      .catch(() => { if (active) setUpiPrepaidQrUrl(''); });
    return () => { active = false; };
  }, [showCartDrawer, resolvedCartPaymentChoice, cartUpiDeepLink]);

  useEffect(() => {
    if (!showCartDrawer || !hasPgOptGlobal || typeof document === 'undefined' || typeof window === 'undefined') return;
    if (typeof window.Cashfree === 'function') return;
    if (document.querySelector('script[src*="sdk.cashfree.com/js/v3/cashfree.js"]')) return;
    const s = document.createElement('script');
    s.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    s.async = true;
    document.body.appendChild(s);
  }, [showCartDrawer, hasPgOptGlobal]);

  const finalizePrepaidOrderPlacement = (prepaidOrder, patch = {}) => {
    if (!prepaidOrder?.order_id) return;
    const mergedOrder = { ...prepaidOrder, ...patch };
    const meta = prepaidOrder._spaceMeta || {};
    const finSlug = String(meta.slug || getActiveStorageTenantSlug() || '').trim().toLowerCase();
    const finSpaceType = meta.targetSpaceType || currentSpaceType || 'table';
    const finTable = meta.targetTable || effectiveTableNum || '';
    const finOrderType = meta.effectiveOrderType || 'dine_in';
    const submittedItems = Array.isArray(prepaidOrder._submittedItems) ? prepaidOrder._submittedItems : [];

    // When opened from RunningOrderModal or OrderSuccessModal (not Cart checkout), update active tracking in-place without opening Cart Drawer or wiping items
    if (submittedItems.length === 0) {
      setActiveOrderTrack(prev => prev && String(prev.id) === String(mergedOrder.order_id)
        ? { ...prev, ...patch }
        : prev);
      setOrderSuccessModal(prev => prev && String(prev.order_id) === String(mergedOrder.order_id)
        ? { ...prev, ...patch }
        : prev);
      setCinemaPrepaidOrder(null);
      return;
    }

    if (finSlug) {
      const storageKey = buildScopedStorageKey('touchqr_active_order_id', {
        slug: finSlug,
        spaceType: finSpaceType,
        tableNumber: finTable
      });
      if (storageKey) localStorage.setItem(storageKey, String(mergedOrder.order_id));
      if (finSpaceType === 'cinema_seat') {
        const cinQueueKey = buildScopedStorageKey('touchqr_cinema_orders', {
          slug: finSlug,
          spaceType: finSpaceType,
          tableNumber: finTable
        });
        if (cinQueueKey) {
          let existingQueue = [];
          try {
            const parsedQ = JSON.parse(localStorage.getItem(cinQueueKey) || '[]');
            if (Array.isArray(parsedQ)) existingQueue = parsedQ.map(String);
          } catch { }
          const nextQueue = [String(mergedOrder.order_id), ...existingQueue.filter(oid => oid !== String(mergedOrder.order_id))].slice(0, 5);
          localStorage.setItem(cinQueueKey, JSON.stringify(nextQueue));
        }
      }
      persistPlacedOrderObserverKeys(finSlug, finSpaceType, finTable, mergedOrder.order_id, mergedOrder.session_observer_token);
      const scanKey = buildScopedStorageKey('touchqr_table_scan_time', {
        slug: finSlug,
        spaceType: finSpaceType,
        tableNumber: finTable
      });
      if (scanKey) localStorage.removeItem(scanKey);
    }

    lastActiveTableOrderIdRef.current = String(mergedOrder.order_id);
    setActiveOrderId(String(mergedOrder.order_id));
    setActiveOrderTrack(prev => buildOptimisticOrderTrack(prev, mergedOrder, submittedItems, {
      tableNumber: finTable,
      spaceType: finSpaceType,
      orderType: finOrderType
    }));
    setLastCompletedBill(null);
    setBillCompletedModal(null);
    setCompletedSpaceSnapshot(null);
    setIsPostBillViewOnly(false);
    persistLastCompletedBill(finSlug || getActiveStorageTenantSlug(), null);
    setCinemaPrepaidOrder(null);
    setOrderSuccessModal(null);
    setShowRunningOrderModal(false);
    setShowCartDrawer(true);
    setPgSuccessAnimating(true);
    setPlacingOrder(true);
    setOrderConfirmed(true);
    if (pgSuccessTimerRef.current) {
      clearTimeout(pgSuccessTimerRef.current);
      pgSuccessTimerRef.current = null;
    }
    pgSuccessTimerRef.current = setTimeout(() => {
      pgSuccessTimerRef.current = null;
      if (submittedItems.length > 0) {
        setCartItems(prev => subtractSubmittedItems(prev, submittedItems));
      }
      setOrderNotesInput('');
    setHotelScheduleSlot('');
      setDeliverySlotChoice('now');
      setUpiPrepaidRefInput('');
      setUpiPrepaidConfirmed(false);
      setUpiPrepaidQrUrl('');
      setShowCartDrawer(false);
      setPgSuccessAnimating(false);
      setOrderConfirmed(false);
      setPlacingOrder(false);
    }, 2200);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('touchqr_live_orders');
        bc.postMessage({ type: 'order_created', slug: finSlug || (info && info.slug) || '', order_id: mergedOrder.order_id, ts: Date.now() });
        bc.close();
      }
    } catch { }
  };

  const handleSendDirectOrder = async () => {
    const slug = getSlugFromUrl() || (info && info.slug) || '';
    if (cartItems.length === 0) return;
    if (info?.accepting_orders === false) {
      alert(lang === 'hi'
        ? 'स्टोर अभी अस्थायी रूप से रोका गया है और नए ऑर्डर स्वीकार नहीं कर रहा है। कृपया स्टाफ से संपर्क करें।'
        : 'This store is temporarily paused and not accepting new orders right now. Please contact staff.');
      return;
    }
    if (isPlacingOrderRef.current || placingOrder) return;
    if (nextOfferTransitionMsRef.current && Date.now() >= nextOfferTransitionMsRef.current) {
      nextOfferTransitionMsRef.current = null;
      loadMenuData(slug, true);
      alert(lang === 'hi'
        ? 'एक सीमित-समय ऑफर अभी अपडेट हुआ है। कृपया कार्ट की जांच करके दोबारा ऑर्डर भेजें।'
        : 'A limited-time offer just updated. Menu refreshed — please review your cart and tap Send Order again.');
      return;
    }
    const directPhoneDigits = String(customerPhoneInput || '').replace(/\D/g, '');
    if (directPhoneDigits.length > 0 && directPhoneDigits.length < 10) {
      alert(lang === 'hi'
        ? 'कृपया पूरा 10-अंकीय मोबाइल नंबर दर्ज करें (या खाली छोड़ दें)।'
        : 'Please enter all 10 digits of your mobile number or leave it blank.');
      return;
    }
    isPlacingOrderRef.current = true;
    setOrderConfirmed(false);
    setPlacingOrder(true);
    let openedPresenceModal = false;

    const targetSpaceType = currentSpaceType || initialSpaceInfo.type || 'table';
    const effectiveQrToken = currentTableToken || initialSpaceInfo.token || (new URLSearchParams(window.location.search).get('tkn') || '').trim();
    const targetTable = targetSpaceType === 'counter'
      ? 'COUNTER'
      : (effectiveTableNum || currentTableNum || initialSpaceInfo.num || (new URLSearchParams(window.location.search).get('table') || '').trim() || '1');

    if (!targetTable || !effectiveQrToken) {
      const spaceAlertName = targetSpaceType === 'room' ? 'room' : targetSpaceType === 'cinema_seat' ? 'seat' : targetSpaceType === 'counter' ? 'counter' : 'table';
      alert(`Invalid or missing QR. Please scan the official QR code at your ${spaceAlertName} to place an order.`);
      setPlacingOrder(false);
      isPlacingOrderRef.current = false;
      return;
    }

    if (targetSpaceType === 'counter') {
      const isCounterDisabledExplicit = info && (
        info.counter_ordering_enabled === false ||
        info.counter_ordering_enabled === 0 ||
        info.counter_ordering_enabled === '0' ||
        info.counter_ordering_enabled === 'false'
      );
      const isCounterEnabled = !isCounterDisabledExplicit && (!info || (
        info.counter_ordering_enabled === true ||
        info.counter_ordering_enabled === 1 ||
        info.counter_ordering_enabled === '1' ||
        Boolean(initialSpaceInfo.isValidTokenShape && info.resto_type !== 'cinema' && info.business_type !== 'cinema_theatre')
      ));
      if (!isCounterEnabled) {
        alert('Counter ordering is currently not enabled for this business.');
        setPlacingOrder(false);
        isPlacingOrderRef.current = false;
        return;
      }
    }

    const itemsPayload = cartItems.map(item => ({
      dish_id: item.isCombo ? item.dish.id : item.dish.id,
      name: item.dish.name,
      portion: item.portion || '',
      portion_type: item.portion_type || (String(item.portion || '').toLowerCase().includes('half') ? 'half' : 'full'),
      modifiers: item.modifiers || [],
      price: item.price,
      quantity: item.quantity,
      ...(item.isCombo ? { type: 'combo', includes: item.comboIncludes || '' } : {})
    }));
    const grandTotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const effectiveOrderType = isCounterSpace ? 'takeaway' : ((isCinemaVenue || isHotelVenue) ? 'dine_in' : orderTypeChoice);
    const rawTrimmedNotes = String(orderNotesInput || '').trim();
    const trimmedNotes = (isHotelVenue && !isCounterSpace && hotelScheduleSlot
      ? `[⏰ Deliver at ${hotelScheduleSlot}] ${rawTrimmedNotes}`
      : rawTrimmedNotes
    ).trim().slice(0, 240);
    const intervalRushAllowed = info?.interval_rush_mode_enabled !== false && info?.permissions?.interval_rush_mode_enabled !== false;
    const effectiveDeliverySlot = (isCinemaVenue && !isCounterSpace && intervalRushAllowed && deliverySlotChoice === 'interval') ? 'interval' : 'now';

    const resolvedCinemaPaymentIntent = resolvedCartPaymentChoice;
    if (isCounterSpace && String(customerNameInput || '').trim().length < 2) {
      alert(lang === 'hi'
        ? 'कृपया काउंटर ऑर्डर के लिए अपना नाम (कम से कम 2 अक्षर) लिखें।'
        : 'Please enter your name (at least 2 letters) for counter pickup.');
      setPlacingOrder(false);
      isPlacingOrderRef.current = false;
      return;
    }
    const isPrepaidIntentSelected = resolvedCinemaPaymentIntent === 'phonepe_pg' || resolvedCinemaPaymentIntent === 'upi_direct';
    if (resolvedCinemaPaymentIntent === 'upi_direct' && !upiPrepaidConfirmed) {
      alert(lang === 'hi'
        ? 'कृपया पहले ऊपर UPI से भुगतान करें और "मैंने UPI पेमेंट पूरा कर दिया है" पर टैप करें।'
        : 'Please complete the UPI payment above and tap "I have completed UPI payment" before placing the order.');
      setPlacingOrder(false);
      isPlacingOrderRef.current = false;
      return;
    }
    const attemptPayloadSig = JSON.stringify({
      slug,
      targetTable,
      targetSpaceType,
      effectiveOrderType,
      effectiveDeliverySlot,
      resolvedCinemaPaymentIntent,
      cleanPrepaidUpiRef,
      trimmedNotes,
      items: itemsPayload.map(i => [i.dish_id, i.portion_type, i.quantity, (i.modifiers || []).length])
    });
    if (activeOrderAttemptKeyRef.current?.sig !== attemptPayloadSig || !activeOrderAttemptKeyRef.current?.key) {
      activeOrderAttemptKeyRef.current = {
        sig: attemptPayloadSig,
        key: `attempt_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`
      };
    }
    const attemptIdempKey = activeOrderAttemptKeyRef.current.key;

    const orderPayload = {
      slug,
      table_number: targetTable,
      space_type: targetSpaceType,
      order_type: effectiveOrderType,
      table_token: effectiveQrToken,
      customer_name: customerNameInput || (targetSpaceType === 'room' ? 'Room Guest' : (targetSpaceType === 'cinema_seat' || targetSpaceType === 'cinema') ? 'Seat Guest' : targetSpaceType === 'counter' ? 'Counter Customer' : 'Guest'),
      customer_phone: customerPhoneInput || '',
      items: itemsPayload,
      total_amount: grandTotal,
      idempotency_key: attemptIdempKey,
      ...(isCinemaVenue && !isCounterSpace ? { delivery_slot: effectiveDeliverySlot } : {}),
      ...((isCinemaVenue && !isCounterSpace) || isPrepaidIntentSelected || resolvedCinemaPaymentIntent === 'room_folio' ? { payment_intent: resolvedCinemaPaymentIntent } : {}),
      ...(resolvedCinemaPaymentIntent === 'upi_direct' && cleanPrepaidUpiRef.length >= 4 ? { payment_reference: cleanPrepaidUpiRef } : {}),
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      ...(presenceTokenRef.current ? { presence_token: presenceTokenRef.current } : {})
    };

    // Instant 0ms pre-flight trigger: open PresenceVerificationModal immediately without waiting
    // for a wasted POST /api/orders 403 round-trip when presenceToken is not yet obtained.
    if (!presenceTokenRef.current && info && isDirectOrderingActive) {
      pendingOrderPayloadRef.current = {
        slug,
        table_number: targetTable,
        space_type: targetSpaceType,
        order_type: effectiveOrderType,
        table_token: effectiveQrToken,
        customer_name: customerNameInput || (targetSpaceType === 'room' ? 'Room Guest' : (targetSpaceType === 'cinema_seat' || targetSpaceType === 'cinema') ? 'Seat Guest' : targetSpaceType === 'counter' ? 'Counter Customer' : 'Guest'),
        customer_phone: customerPhoneInput || '',
        items: itemsPayload,
        total_amount: grandTotal,
        idempotency_key: attemptIdempKey,
        ...(isCinemaVenue && !isCounterSpace ? { delivery_slot: effectiveDeliverySlot } : {}),
        ...((isCinemaVenue && !isCounterSpace) || isPrepaidIntentSelected ? { payment_intent: resolvedCinemaPaymentIntent } : {}),
        ...(resolvedCinemaPaymentIntent === 'upi_direct' && cleanPrepaidUpiRef.length >= 4 ? { payment_reference: cleanPrepaidUpiRef } : {}),
        ...(trimmedNotes ? { notes: trimmedNotes } : {})
      };
      const isLocInit = info?.gps_configured !== undefined ? Boolean(info.gps_configured) : isFlagEnabled(info?.location_initialized, false);
      const rawVerifMode = String(info?.table_verification_mode || '').trim().toUpperCase();
      const computedMode = rawVerifMode === 'STAFF_ONLY'
        ? 'STAFF_ONLY'
        : rawVerifMode === 'QR_ONLY' || (!rawVerifMode && !isLocInit)
          ? 'QR_ONLY'
          : rawVerifMode === 'GPS_ONLY'
            ? (isLocInit ? 'GPS_ONLY' : 'QR_ONLY')
            : (isLocInit ? 'GPS_WITH_STAFF_FALLBACK' : 'QR_ONLY');
      const computedMethods = computedMode === 'STAFF_ONLY'
        ? ['STAFF']
        : computedMode === 'QR_ONLY'
          ? ['QR']
          : computedMode === 'GPS_ONLY'
            ? ['GPS']
            : ['GPS', 'STAFF'];
      setPresencePolicy({
        mode: computedMode,
        allowed_methods: computedMethods,
        staff_fallback_allowed: computedMode !== 'GPS_ONLY',
        staff_timeout_seconds: Number(info?.staff_verification_timeout_seconds) || 120
      });
      setPresenceModalOpen(true);
      setOrderConfirmed(false);
      setPlacingOrder(false);
      isPlacingOrderRef.current = false;
      return;
    }

    try {
      const minAnimDelay = new Promise(resolve => setTimeout(resolve, 2150));
      const res = await createDirectOrder(orderPayload);
      const storageSlug = String(slug || getActiveStorageTenantSlug() || '').trim().toLowerCase();

      const isAwaitingPgLaunch = res?.payment_status === 'awaiting_pg';
      if (res && res.order_id) {
        if (res.tracking_token) {
          try {
            sessionStorage.setItem(`tq_track_${res.order_id}`, res.tracking_token);
            localStorage.setItem(`tq_track_${res.order_id}`, res.tracking_token);
            if (storageSlug) {
              sessionStorage.setItem(`tq_active_tracking_token_${storageSlug}`, res.tracking_token);
              sessionStorage.setItem(`tq_active_tracking_order_${storageSlug}`, String(res.order_id));
            }
          } catch (e) { }
        }
        if (res.session_observer_token) {
          try {
            sessionStorage.setItem(`tq_obs_${res.order_id}`, res.session_observer_token);
            localStorage.setItem(`tq_obs_${res.order_id}`, res.session_observer_token);
            if (res.primary_order_id) {
              sessionStorage.setItem(`tq_obs_${res.primary_order_id}`, res.session_observer_token);
              localStorage.setItem(`tq_obs_${res.primary_order_id}`, res.session_observer_token);
            }
            if (storageSlug) {
              sessionStorage.setItem(`tq_active_observer_token_${storageSlug}`, res.session_observer_token);
            }
          } catch (e) { }
        }
        if (!isAwaitingPgLaunch) {
          if (storageSlug) {
            const storageKey = buildScopedStorageKey('touchqr_active_order_id', {
              slug: storageSlug,
              spaceType: targetSpaceType,
              tableNumber: targetTable
            });
            if (storageKey) localStorage.setItem(storageKey, String(res.order_id));
            if (targetSpaceType === 'cinema_seat') {
              const cinQueueKey = buildScopedStorageKey('touchqr_cinema_orders', {
                slug: storageSlug,
                spaceType: targetSpaceType,
                tableNumber: targetTable
              });
              if (cinQueueKey) {
                let existingQueue = [];
                try {
                  const parsedQ = JSON.parse(localStorage.getItem(cinQueueKey) || '[]');
                  if (Array.isArray(parsedQ)) existingQueue = parsedQ.map(String);
                } catch { }
                const nextQueue = [String(res.order_id), ...existingQueue.filter(oid => oid !== String(res.order_id))].slice(0, 5);
                localStorage.setItem(cinQueueKey, JSON.stringify(nextQueue));
              }
            }
            persistPlacedOrderObserverKeys(storageSlug, targetSpaceType, targetTable, res.order_id, res.session_observer_token);
            const scanKey = buildScopedStorageKey('touchqr_table_scan_time', {
              slug: storageSlug,
              spaceType: targetSpaceType,
              tableNumber: targetTable
            });
            if (scanKey) localStorage.removeItem(scanKey);
          }
          lastActiveTableOrderIdRef.current = String(res.order_id);
          setActiveOrderId(String(res.order_id));
          setActiveOrderTrack(prev => buildOptimisticOrderTrack(prev, res, itemsPayload, {
            tableNumber: targetTable,
            spaceType: targetSpaceType,
            orderType: effectiveOrderType
          }));
        }
      }

      if (isAwaitingPgLaunch) {
        pendingOrderPayloadRef.current = null;
        activeOrderAttemptKeyRef.current = { sig: '', key: '' };
        setCinemaPrepaidOrder({
          ...res,
          _autoLaunchPg: true,
          _submittedItems: itemsPayload,
          _spaceMeta: { slug, targetTable, targetSpaceType, effectiveOrderType, grandTotal }
        });
        return;
      }

      setOrderConfirmed(true);
      setLastCompletedBill(null);
      setBillCompletedModal(null);
      setCompletedSpaceSnapshot(null);
      setIsPostBillViewOnly(false);
      persistLastCompletedBill(slug || getActiveStorageTenantSlug(), null);
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_live_orders');
          bc.postMessage({ type: 'order_created', slug: slug || (info && info.slug) || '', order_id: res.order_id, ts: Date.now() });
          bc.close();
        }
      } catch { }
      pendingOrderPayloadRef.current = null;
      activeOrderAttemptKeyRef.current = { sig: '', key: '' };
      await minAnimDelay;
      const serverSub = Number(res?.subtotal_amount);
      const hasPriceDrift = Number.isFinite(serverSub) && Math.abs(serverSub - grandTotal) >= 0.01;
      if (hasPriceDrift) {
        loadMenuData(slug, true);
      }
      if (!res?.order_id || lastActiveTableOrderIdRef.current === String(res.order_id)) {
        if (res && res.payment_status === 'awaiting_verification' && !res.payment_reference) {
          setCinemaPrepaidOrder(res);
        } else {
          setOrderSuccessModal(hasPriceDrift ? { ...res, _priceAdjustedFrom: grandTotal } : res);
        }
      }
      setCartItems(prev => subtractSubmittedItems(prev, itemsPayload));
      setOrderNotesInput('');
    setHotelScheduleSlot('');
      setDeliverySlotChoice('now');
      setUpiPrepaidRefInput('');
      setUpiPrepaidConfirmed(false);
      setUpiPrepaidQrUrl('');
      setShowCartDrawer(false);
    } catch (err) {
      const errMsg = String(err.message || '');
      const errCode = err.error || err.code || '';
      console.error('[ORDER SUBMISSION ERROR]', err);

      if (errCode === 'presence_required' || errCode === 'presence_expired') {
        // Save snapshot of order payload for controlled single retry once verified
        pendingOrderPayloadRef.current = {
          slug,
          table_number: targetTable,
          space_type: targetSpaceType,
          order_type: effectiveOrderType,
          table_token: effectiveQrToken,
          customer_name: customerNameInput || (targetSpaceType === 'room' ? 'Room Guest' : (targetSpaceType === 'cinema_seat' || targetSpaceType === 'cinema') ? 'Seat Guest' : targetSpaceType === 'counter' ? 'Counter Customer' : 'Guest'),
          customer_phone: customerPhoneInput || '',
          items: itemsPayload,
          total_amount: grandTotal,
          idempotency_key: attemptIdempKey,
          ...(isCinemaVenue && !isCounterSpace ? { delivery_slot: effectiveDeliverySlot } : {}),
          ...((isCinemaVenue && !isCounterSpace) || isPrepaidIntentSelected ? { payment_intent: resolvedCinemaPaymentIntent } : {}),
          ...(resolvedCinemaPaymentIntent === 'upi_direct' && cleanPrepaidUpiRef.length >= 4 ? { payment_reference: cleanPrepaidUpiRef } : {}),
          ...(trimmedNotes ? { notes: trimmedNotes } : {})
        };
        setPresenceToken(null);
        presenceTokenRef.current = null;
        setPresencePolicy(err.data || { mode: 'GPS_WITH_STAFF_FALLBACK', allowed_methods: ['GPS', 'STAFF'] });
        openedPresenceModal = true;
        setPresenceModalOpen(true);
        return;
      }

      if (errCode === 'invalid_presence') {
        setPresenceToken(null);
        presenceTokenRef.current = null;
        if (err.data) setPresencePolicy(err.data);
        pendingOrderPayloadRef.current = {
          slug,
          table_number: targetTable,
          space_type: targetSpaceType,
          order_type: effectiveOrderType,
          table_token: effectiveQrToken,
          customer_name: customerNameInput || (targetSpaceType === 'room' ? 'Room Guest' : (targetSpaceType === 'cinema_seat' || targetSpaceType === 'cinema') ? 'Seat Guest' : targetSpaceType === 'counter' ? 'Counter Customer' : 'Guest'),
          customer_phone: customerPhoneInput || '',
          items: itemsPayload,
          total_amount: grandTotal,
          idempotency_key: attemptIdempKey,
          ...(isCinemaVenue && !isCounterSpace ? { delivery_slot: effectiveDeliverySlot } : {}),
          ...((isCinemaVenue && !isCounterSpace) || isPrepaidIntentSelected ? { payment_intent: resolvedCinemaPaymentIntent } : {}),
          ...(resolvedCinemaPaymentIntent === 'upi_direct' && cleanPrepaidUpiRef.length >= 4 ? { payment_reference: cleanPrepaidUpiRef } : {}),
          ...(trimmedNotes ? { notes: trimmedNotes } : {})
        };
        openedPresenceModal = true;
        setPresenceModalOpen(true);
        return;
      }

      if (errCode === 'store_paused') {
        setInfo(prev => (prev ? { ...prev, accepting_orders: false } : prev));
        alert(lang === 'hi'
          ? 'स्टोर अभी अस्थायी रूप से रोका गया है और नए ऑर्डर स्वीकार नहीं कर रहा है। कृपया स्टाफ से संपर्क करें।'
          : (errMsg || 'This store is temporarily paused and not accepting new QR orders right now.'));
      } else if (errCode === 'invalid_qr' || errMsg.toLowerCase().includes('qr')) {
        const spaceAlertName = targetSpaceType === 'room' ? 'room' : targetSpaceType === 'cinema_seat' ? 'seat' : targetSpaceType === 'counter' ? 'counter' : 'table';
        alert(errMsg || `Invalid or unverified QR code. Please scan the official QR code at your ${spaceAlertName}.`);
      } else {
        alert(errMsg || 'Failed to place order. Please try again.');
      }
    } finally {
      setOrderConfirmed(false);
      setPlacingOrder(false);
      if (openedPresenceModal) {
        isPlacingOrderRef.current = false;
      } else {
        setTimeout(() => {
          isPlacingOrderRef.current = false;
        }, 300);
      }
    }
  };

  const persistPlacedOrderObserverKeys = (tenantSlugVal, spaceTypeVal, tableNumVal, orderIdVal, observerTok) => {
    if (!tenantSlugVal || !orderIdVal || spaceTypeVal === 'counter') return;
    const obsOrderKey = buildScopedStorageKey('touchqr_last_observed_order_id', {
      slug: tenantSlugVal,
      spaceType: spaceTypeVal,
      tableNumber: tableNumVal
    });
    if (obsOrderKey) {
      try {
        localStorage.setItem(obsOrderKey, String(orderIdVal));
        sessionStorage.setItem(obsOrderKey, String(orderIdVal));
      } catch (e) { }
    }
    if (observerTok) {
      const scopedObsKey = buildScopedStorageKey('touchqr_observer_token', {
        slug: tenantSlugVal,
        spaceType: spaceTypeVal,
        tableNumber: tableNumVal
      });
      if (scopedObsKey) {
        try { localStorage.setItem(scopedObsKey, observerTok); } catch (e) { }
      }
    }
  };

  // Dedicated single-shot retry with verified presence token
  const executePendingOrderRetry = async (verifiedToken) => {
    const payload = pendingOrderPayloadRef.current;
    if (!payload) return;
    if (isPlacingOrderRef.current || placingOrder) return;
    pendingOrderPayloadRef.current = null;
    isPlacingOrderRef.current = true;
    setOrderConfirmed(false);
    setPlacingOrder(true);

    try {
      const orderPayloadWithToken = {
        ...payload,
        presence_token: verifiedToken
      };

      const minAnimDelay = new Promise(resolve => setTimeout(resolve, 2150));
      const res = await createDirectOrder(orderPayloadWithToken);
      const retrySlug = String(payload.slug || getActiveStorageTenantSlug() || '').trim().toLowerCase();

      const isAwaitingPgRetryLaunch = res?.payment_status === 'awaiting_pg';
      const retrySpaceType = payload.space_type || currentSpaceType || 'table';
      if (res && res.order_id) {
        if (res.tracking_token) {
          try {
            sessionStorage.setItem(`tq_track_${res.order_id}`, res.tracking_token);
            localStorage.setItem(`tq_track_${res.order_id}`, res.tracking_token);
            if (retrySlug) {
              sessionStorage.setItem(`tq_active_tracking_token_${retrySlug}`, res.tracking_token);
              sessionStorage.setItem(`tq_active_tracking_order_${retrySlug}`, String(res.order_id));
            }
          } catch (e) { }
        }
        if (res.session_observer_token) {
          try {
            sessionStorage.setItem(`tq_obs_${res.order_id}`, res.session_observer_token);
            localStorage.setItem(`tq_obs_${res.order_id}`, res.session_observer_token);
            if (res.primary_order_id) {
              sessionStorage.setItem(`tq_obs_${res.primary_order_id}`, res.session_observer_token);
              localStorage.setItem(`tq_obs_${res.primary_order_id}`, res.session_observer_token);
            }
            if (retrySlug) {
              sessionStorage.setItem(`tq_active_observer_token_${retrySlug}`, res.session_observer_token);
            }
          } catch (e) { }
        }
        if (!isAwaitingPgRetryLaunch) {
          if (retrySlug) {
            const storageKey = buildScopedStorageKey('touchqr_active_order_id', {
              slug: retrySlug,
              spaceType: retrySpaceType,
              tableNumber: payload.table_number
            });
            if (storageKey) localStorage.setItem(storageKey, String(res.order_id));
            if (retrySpaceType === 'cinema_seat') {
              const cinQueueKey = buildScopedStorageKey('touchqr_cinema_orders', {
                slug: retrySlug,
                spaceType: retrySpaceType,
                tableNumber: payload.table_number
              });
              if (cinQueueKey) {
                let existingQueue = [];
                try {
                  const parsedQ = JSON.parse(localStorage.getItem(cinQueueKey) || '[]');
                  if (Array.isArray(parsedQ)) existingQueue = parsedQ.map(String);
                } catch { }
                const nextQueue = [String(res.order_id), ...existingQueue.filter(oid => oid !== String(res.order_id))].slice(0, 5);
                localStorage.setItem(cinQueueKey, JSON.stringify(nextQueue));
              }
            }
            persistPlacedOrderObserverKeys(retrySlug, retrySpaceType, payload.table_number, res.order_id, res.session_observer_token);
            const scanKey = buildScopedStorageKey('touchqr_table_scan_time', {
              slug: retrySlug,
              spaceType: retrySpaceType,
              tableNumber: payload.table_number
            });
            if (scanKey) localStorage.removeItem(scanKey);
          }
          lastActiveTableOrderIdRef.current = String(res.order_id);
          setActiveOrderId(String(res.order_id));
          setActiveOrderTrack(prev => buildOptimisticOrderTrack(prev, res, payload.items, {
            tableNumber: payload.table_number,
            spaceType: retrySpaceType,
            orderType: payload.order_type
          }));
        }
      }

      if (isAwaitingPgRetryLaunch) {
        activeOrderAttemptKeyRef.current = { sig: '', key: '' };
        setCinemaPrepaidOrder({
          ...res,
          _autoLaunchPg: true,
          _submittedItems: payload.items,
          _spaceMeta: {
            slug: payload.slug,
            targetTable: payload.table_number,
            targetSpaceType: retrySpaceType,
            effectiveOrderType: payload.order_type,
            grandTotal: payload.total_amount
          }
        });
        return;
      }

      setOrderConfirmed(true);
      setLastCompletedBill(null);
      setBillCompletedModal(null);
      setCompletedSpaceSnapshot(null);
      setIsPostBillViewOnly(false);
      persistLastCompletedBill(payload?.slug || getActiveStorageTenantSlug(), null);
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('touchqr_live_orders');
          bc.postMessage({ type: 'order_created', slug: payload?.slug || (info && info.slug) || '', order_id: res.order_id, ts: Date.now() });
          bc.close();
        }
      } catch { }
      activeOrderAttemptKeyRef.current = { sig: '', key: '' };
      await minAnimDelay;
      const cartSub = payload.items.reduce((sum, it) => sum + ((Number(it.price) || 0) * (Number(it.quantity) || 1)), 0);
      const serverSub = Number(res?.subtotal_amount);
      const hasPriceDrift = Number.isFinite(serverSub) && Math.abs(serverSub - cartSub) >= 0.01;
      if (hasPriceDrift) {
        loadMenuData(payload?.slug || '', true);
      }
      if (!res?.order_id || lastActiveTableOrderIdRef.current === String(res.order_id)) {
        if (res && res.payment_status === 'awaiting_verification' && !res.payment_reference) {
          setCinemaPrepaidOrder(res);
        } else {
          setOrderSuccessModal(hasPriceDrift ? { ...res, _priceAdjustedFrom: cartSub } : res);
        }
      }
      setCartItems(prev => subtractSubmittedItems(prev, payload.items));
      setOrderNotesInput('');
    setHotelScheduleSlot('');
      setDeliverySlotChoice('now');
      setUpiPrepaidRefInput('');
      setUpiPrepaidConfirmed(false);
      setUpiPrepaidQrUrl('');
      setShowCartDrawer(false);
    } catch (err) {
      console.error('[PRESENCE RETRY ORDER ERROR]', err);
      const errMsg = String(err.message || '');
      const errCode = err.error || err.code || '';
      if (errCode === 'store_paused') {
        setInfo(prev => (prev ? { ...prev, accepting_orders: false } : prev));
        alert(lang === 'hi'
          ? 'स्टोर अभी अस्थायी रूप से रोका गया है और नए ऑर्डर स्वीकार नहीं कर रहा है। कृपया स्टाफ से संपर्क करें।'
          : (errMsg || 'This store is temporarily paused and not accepting new QR orders right now.'));
      } else if (errCode === 'presence_expired' || errCode === 'invalid_presence') {
        setPresenceToken(null);
        presenceTokenRef.current = null;
        if (err.data) setPresencePolicy(err.data);
        pendingOrderPayloadRef.current = payload;
        setPresenceModalOpen(true);
      } else {
        alert(errMsg || 'Failed to place order after verification. Please try again.');
      }
    } finally {
      setOrderConfirmed(false);
      setPlacingOrder(false);
      setTimeout(() => {
        isPlacingOrderRef.current = false;
      }, 300);
    }
  };

  // Called when customer table presence is verified (via GPS or Staff)
  const handlePresenceVerified = (verifiedToken, method) => {
    setPresenceToken(verifiedToken);
    presenceTokenRef.current = verifiedToken;
    setPresenceModalOpen(false);

    if (pendingOrderPayloadRef.current) {
      executePendingOrderRetry(verifiedToken);
    }
  };

  // Load Menu Data (sequence-guarded against stale out-of-order responses)
  const menuLoadSeqRef = useRef(0);
  const loadMenuData = async (forcedSlug = '', silent = false) => {
    const reqSeq = ++menuLoadSeqRef.current;
    const rawPath = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    if (rawPath === '/kitchen' || isSlugKitchenPath(window.location.pathname)) {
      if (reqSeq === menuLoadSeqRef.current) setLoading(false);
      return;
    }
    const urlSlug = getSlugFromUrl();
    const pathSegments = rawPath.split('/').filter(Boolean);
    const isSuperAdminSeg = pathSegments[0] === 'super-admin' || pathSegments[0] === 'superadmin';
    const isRootAdminRoute = rawPath === '/admin' || isSuperAdminSeg;
    const isAdminRoute = isRootAdminRoute || (!isSuperAdminSeg && pathSegments.includes('admin')) || window.location.hash === '#admin';
    const slug = forcedSlug || urlSlug || (isRootAdminRoute ? (safeStorageGet('touchqr_admin_slug', '', 'local') || '') : '');

    // Skip full menu load for superadmin dashboard or standalone kitchen KDS
    if (view === 'super-admin-dashboard' || isSlugKitchenPath(window.location.pathname)) {
      if (reqSeq === menuLoadSeqRef.current) setLoading(false);
      return;
    }
    // If root system admin route without tenant slug, render admin directly
    if (!slug && isRootAdminRoute) {
      if (reqSeq === menuLoadSeqRef.current) setLoading(false);
      return;
    }

    if (!silent && !info) {
      setLoading(true);
    }
    setRestaurantStatus('active');
    const isCustomDomainMenu = !slug && (rawPath === '' || rawPath === '/') && isCustomDomainHost(typeof window !== 'undefined' ? window.location.hostname : '');
    const isSystemNonMenuRoute = ['/', '/register', '/billing', '/super-admin', '/superadmin', '/privacy-policy', '/privacy', '/terms', '/terms-of-service', '/refund-policy', '/refunds', '/security', '/contact', '/support'].includes(rawPath);
    if (!slug && isSystemNonMenuRoute && !isCustomDomainMenu) {
      if (reqSeq === menuLoadSeqRef.current) setLoading(false);
      return;
    }
    const isAdminMode = Boolean(adminToken && isAdminRoute);
    if (!slug && !isAdminMode && !isCustomDomainMenu) {
      if (reqSeq === menuLoadSeqRef.current) {
        setRestaurantStatus('not_found');
        setLoading(false);
      }
      return;
    }
    console.log('[PUBLIC TENANT] URL slug:', urlSlug || '(none)');
    console.log('[PUBLIC TENANT] resolved slug:', slug || '(none)');
    try {
      let infoData = null;
      let catData = [];
      let dishData = [];
      let comboData = [];

      // Check session scan deduplication for customer view (avoids inflating scans on reload/search)
      let isNewScanSession = false;
      let spaceTypeParam = '';
      let tableNumParam = '';
      if (!isAdminMode) {
        const spaceInfo = getSpaceInfoFromUrl();
        if (spaceInfo?.type) spaceTypeParam = spaceInfo.type;
        if (spaceInfo?.num) tableNumParam = spaceInfo.num;
        if (typeof window !== 'undefined' && window.sessionStorage) {
          try {
            const spaceKey = spaceInfo?.type && spaceInfo?.num ? `${spaceInfo.type}_${spaceInfo.num}` : 'main';
            const tenantKey = slug || (typeof window !== 'undefined' ? window.location.hostname : 'host') || 'host';
            const sessionKey = `touchqr_scan_${tenantKey}_${spaceKey}`;
            if (!sessionStorage.getItem(sessionKey)) {
              isNewScanSession = true;
              sessionStorage.setItem(sessionKey, String(Date.now()));
            }
          } catch (e) {
            isNewScanSession = true;
          }
        }
      }

      // Fast single-bundle fetch for public customer view
      if (!isAdminMode) {
        try {
          const scanParam = isNewScanSession ? '1' : '0';
          const spaceQuery = spaceTypeParam ? `&space_type=${encodeURIComponent(spaceTypeParam)}&table_num=${encodeURIComponent(tableNumParam)}` : '';
          const slugQuery = slug ? `slug=${encodeURIComponent(slug)}&` : '';
          const bundleRes = await fetch(`/api/menu-bundle?${slugQuery}scan=${scanParam}${spaceQuery}`, { cache: 'no-store' });
          if (bundleRes.ok) {
            const bundle = await bundleRes.json();
            if (bundle && bundle.info) {
              infoData = bundle.info;
              catData = bundle.categories || [];
              dishData = bundle.dishes || [];
              comboData = bundle.combos || [];
              if (menuTransitionTimerRef.current) {
                clearTimeout(menuTransitionTimerRef.current);
                menuTransitionTimerRef.current = null;
              }
              nextOfferTransitionMsRef.current = null;
              if (bundle.next_transition_at) {
                const nextMs = new Date(bundle.next_transition_at).getTime();
                if (!Number.isNaN(nextMs)) {
                  nextOfferTransitionMsRef.current = nextMs;
                  const delayMs = Math.min(2147483647, Math.max(500, nextMs - Date.now() + 250));
                  menuTransitionTimerRef.current = setTimeout(() => {
                    loadMenuData(infoData?.slug || slug || '', true);
                  }, delayMs);
                }
              }
              console.log('[PUBLIC TENANT] resolved restaurant id:', infoData.id);
              console.log('[PUBLIC TENANT] resolved restaurant name:', infoData.name);
            }
          } else if (bundleRes.status === 403) {
            const errPayload = await bundleRes.json().catch(() => ({}));
            if (errPayload?.suspended || errPayload?.subscription_expired) {
              setRestaurantStatus('suspended');
              if (errPayload.name) setInfo(prev => ({ ...(prev || {}), name: errPayload.name, slug: errPayload.slug || slug, suspended: true }));
              setLoading(false);
              return;
            }
            console.warn('[MENU] menu-bundle HTTP status:', bundleRes.status);
          } else if (bundleRes.status === 404) {
            setRestaurantStatus('not_found');
            setLoading(false);
            return;
          } else {
            console.warn('[MENU] menu-bundle HTTP status:', bundleRes.status);
          }
        } catch (e) {
          console.warn('[MENU] menu-bundle fetch error:', e);
        }
      }

      // Fallback or Admin/Search view: parallel fetch
      if (!infoData) {
        const publicToken = isAdminMode ? adminToken : undefined;
        const [resInfo, resCat, resDish, resCombo] = await Promise.all([
          fetchRestaurantInfo({
            token: publicToken,
            slug,
            scan: isNewScanSession ? '1' : '0',
            space_type: spaceTypeParam,
            table_num: tableNumParam
          }),
          fetchCategories({ slug, adminView: isAdminMode, token: publicToken }),
          fetchDishes({ slug, adminView: isAdminMode, token: publicToken }),
          fetchCombos(slug).catch((err) => { console.warn('[MENU] fetchCombos notice:', err); return []; })
        ]);
        if (!infoData) infoData = resInfo;
        if (!catData || catData.length === 0) catData = resCat || [];
        if (!dishData || dishData.length === 0) dishData = resDish || [];
        if (!comboData || comboData.length === 0) comboData = resCombo || [];
      }


      if ((!infoData || infoData.notFound) && (!dishData || dishData.length === 0)) {
        console.warn('[MENU] Restaurant not found for slug:', slug);
        setRestaurantStatus('not_found');
        setLoading(false);
        return;
      }
      if (infoData.suspended) {
        console.warn('[MENU] Restaurant suspended:', infoData.name);
        setRestaurantStatus('suspended');
        // Apply restaurant theme synchronously BEFORE React renders/paints infoData to prevent 1-frame theme flash (FOUC)
        if (infoData?.theme_color && typeof document !== 'undefined') {
          const preResolved = resolveTheme(infoData.theme_color);
          document.documentElement.setAttribute('data-theme', preResolved.key);
          try {
            const slugKey = String(infoData.slug || slug || '').trim().toLowerCase();
            if (slugKey) localStorage.setItem(`touchqr_theme_${slugKey}`, preResolved.key);
            if (typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)) {
              localStorage.setItem(`touchqr_theme_${window.location.hostname.toLowerCase()}`, preResolved.key);
            }
          } catch { }
        }

        setInfo(infoData);
        setLoading(false);
        return;
      }

      console.log('[MENU] resolved restaurant id:', infoData ? infoData.id : 'none');
      console.log('[MENU] API dishes count:', dishData ? dishData.length : 0);
      console.log('[MENU] API categories count:', catData ? catData.length : 0);
      console.log('[MENU] final dishes count:', dishData ? dishData.length : 0);

      if (reqSeq !== menuLoadSeqRef.current) return;

      // Apply restaurant theme synchronously BEFORE React renders/paints infoData to prevent 1-frame theme flash (FOUC)
      if (infoData?.theme_color && typeof document !== 'undefined') {
        const preResolved = resolveTheme(infoData.theme_color);
        document.documentElement.setAttribute('data-theme', preResolved.key);
        const slugKey = String(infoData.slug || slug || '').trim().toLowerCase();
        if (slugKey) safeStorageSet(`touchqr_theme_${slugKey}`, preResolved.key, 'local');
        if (typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)) {
          safeStorageSet(`touchqr_theme_${window.location.hostname.toLowerCase()}`, preResolved.key, 'local');
        }
      }

      setInfo(infoData);
      setCategories(catData);
      setDishes(dishData);
      setCombos(Array.isArray(comboData) ? comboData : []);
      const isCustomDomainRoot = window.location.pathname === '/' && isCustomDomainHost(window.location.hostname);
      if (infoData && infoData.name && ((window.location.pathname !== '/' && window.location.pathname !== '/register') || isCustomDomainRoot)) {
        document.title = `${infoData.name} - Digital Menu & Ordering`;
      } else if (window.location.pathname === '/' && !isCustomDomainRoot) {
        document.title = 'TouchQR - Digital Menu & QR Ordering Platform';
      }
    } catch (err) {
      if (reqSeq !== menuLoadSeqRef.current) return;
      console.error('Error loading digital menu data:', err);
      const errMsg = String(err.message || '');
      if (err.isSubscriptionExpired || errMsg.includes('403') || errMsg.toLowerCase().includes('suspended') || errMsg.toLowerCase().includes('subscription expired')) {
        setRestaurantStatus('suspended');
      } else if (errMsg.includes('404') || errMsg.toLowerCase().includes('not found')) {
        setRestaurantStatus('not_found');
      }
    } finally {
      if (reqSeq === menuLoadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const rawPath = window.location.pathname.toLowerCase().replace(/\/$/, '');
    const isRootAdminRoute = rawPath === '/admin' || rawPath === '/super-admin' || rawPath === '/superadmin';
    const isNonMenuSystemView = ['landing', 'admin-dashboard', 'admin-login', 'admin-setup', 'auth-exchanging', 'super-admin-dashboard', 'super-admin-login', 'register', 'billing', 'privacy-policy', 'terms', 'refund-policy', 'security', 'contact'].includes(view);
    const slug = getSlugFromUrl();

    if (isNonMenuSystemView || isRootAdminRoute || isSlugKitchenPath(window.location.pathname)) {
      setLoading(false);
      if (view === 'menu' && slug) {
        loadMenuData(slug, true);
      }
    } else {
      loadMenuData();
    }
  }, [adminToken, view]);

  // Dynamic Theme Color Engine Applicator (runs synchronously before paint to prevent theme flash)
  useIsomorphicLayoutEffect(() => {
    if (['menu', 'customer', 'admin', 'admin-dashboard', 'admin-setup', 'menu-preview'].includes(view)) {
      let rawTheme = info?.theme_color;
      if (!rawTheme) {
        const slugHint = getSlugFromUrl()
          || (view.startsWith('admin') ? safeStorageGet('touchqr_admin_slug', '', 'local') : '')
          || (typeof window !== 'undefined' ? window.location.hostname : '')
          || '';
        const cacheKey = String(slugHint || '').trim().toLowerCase();
        if (cacheKey) rawTheme = safeStorageGet(`touchqr_theme_${cacheKey}`, '', 'local') || '';
      }
      const resolved = resolveTheme(rawTheme);
      document.documentElement.setAttribute('data-theme', resolved.key);
      if (info?.theme_color) {
        const slugKey = String(info?.slug || getSlugFromUrl() || '').trim().toLowerCase();
        if (slugKey) safeStorageSet(`touchqr_theme_${slugKey}`, resolved.key, 'local');
        if (typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)) {
          safeStorageSet(`touchqr_theme_${window.location.hostname.toLowerCase()}`, resolved.key, 'local');
        }
      }
    } else if (!['super-admin-dashboard', 'super-admin-login'].includes(view)) {
      document.documentElement.setAttribute('data-theme', DEFAULT_THEME);
    }
  }, [info?.theme_color, info?.slug, view]);

  const [subscriptionLoading, setSubscriptionLoading] = useState(false);

  // Check restaurant mandate / subscription status server-side to gate Admin Dashboard access
  const checkMandateGating = async (tokenToCheck, slugToCheck, retries = 2) => {
    if (!tokenToCheck) return { allowed: false, unauthorized: true };
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (adminTokenRef.current !== tokenToCheck) {
        return { allowed: true, aborted: true };
      }
      try {
        const subRes = await fetchAdminSubscriptionStatus(tokenToCheck, { force: attempt > 0 });
        if (subRes.ok) {
          const data = subRes.data || {};
          const isSuspended = data.suspended === true || data.reason === 'suspended' || data.status === 'suspended';
          if (isSuspended) {
            return { allowed: true, suspended: true };
          }
          const isTrial = data.status === 'trialing' || data.is_trial === true;
          const isAllowed = data.is_allowed !== undefined ? Boolean(data.is_allowed) : (data.active === true || data.status === 'active' || isTrial);
          const billingReq = data.billing_required !== undefined ? Boolean(data.billing_required) : false;
          return { allowed: isAllowed && (!billingReq || isTrial), unauthorized: false };
        }
        if (subRes.status === 401 || subRes.status === 403) {
          const errData = subRes.data || {};
          if (
            subRes.status === 403 &&
            (errData.subscription_expired === true ||
              errData.error === 'SUBSCRIPTION_EXPIRED' ||
              errData.suspended === true ||
              errData.status === 'suspended')
          ) {
            return { allowed: false, unauthorized: false };
          }
          console.warn('Unauthorized or expired token in checkMandateGating. Clearing stored credentials.');
          clearAdminAuthState();
          return { allowed: false, unauthorized: true };
        }
      } catch (e) {
        console.warn(`Attempt ${attempt + 1} failed to verify mandate gating:`, e);
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 400));
        }
      }
    }
    // Network retry exhausted: default to allowing access if token exists (don't force to billing on network lag)
    return { allowed: true, unauthorized: false };
  };

  // Handle URL route changes (/super-admin, /admin, /, /r/:slug, #super-admin, #admin)
  useEffect(() => {
    const handleRouteCheck = async () => {
      const path = (window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
      const segments = path.split('/').filter(Boolean);
      const hash = window.location.hash.toLowerCase();

      // If someone types bare /admin without restaurant slug
      const searchSuffix = window.location.search || '';
      const safeStoredToken = (t) => (t && t !== 'undefined' && t !== 'null') ? t : '';
      const liveAdminToken = safeStoredToken(safeStorageGet('touchqr_admin_token', '', 'local')) || adminToken;
      const liveSuperToken = safeStoredToken(safeStorageGet('saas_super_token', '', 'local')) || superToken;

      if (path === '/admin') {
        const querySlug = (new URLSearchParams(window.location.search).get('slug') || '').trim();
        const storedSlug = safeStorageGet('touchqr_admin_slug', '', 'local');
        if (!querySlug && storedSlug && storedSlug !== 'undefined' && storedSlug !== 'null') {
          window.history.replaceState({}, '', `/${storedSlug}/admin${searchSuffix}`);
        }
      }

      // Route: /super-admin or /superadmin → Super Admin Portal
      const isSuperAdminPath = segments[0] === 'super-admin' || segments[0] === 'superadmin';
      const isSuperAdminHash = hash === '#super-admin' || hash === '#superadmin';
      const isSuperAdmin = isSuperAdminPath || isSuperAdminHash;

      // Route: /register → Registration Page
      const isRegister = path === '/register';

      // Route: /:slug/admin → Restaurant Admin
      const isRouteAdmin = (!isSuperAdmin && segments.includes('admin')) || (hash === '#admin' && !isSuperAdmin);
      const isSetupSegment = !isSuperAdmin && (
        path === '/admin/setup' ||
        (segments.length >= 2 && segments[segments.length - 2] === 'admin' && segments[segments.length - 1] === 'setup')
      );

      // Route: / (root) → Landing Page
      const isRootPath = path === '' || path === '/';

      // Route: /billing → Subscription Billing Page
      const isBilling = path === '/billing';

      // Route: /kitchen without slug → 404 Invalid URL
      const isGenericKitchen = path === '/kitchen';

      // Route: /:slug/kitchen → Dedicated KDS Screen (slug required)
      const isKitchen = isSlugKitchenPath(path);
      const isRunner = isSlugRunnerPath(path);
      const isHotelStaff = isSlugHotelStaffPath(path);
      const isWaiterApp = isSlugWaiterPath(path);
      const isTokenBoard = isSlugTokensPath(path);

      // Legal & Support Routes
      const isPrivacy = path === '/privacy-policy' || path === '/privacy';
      const isTerms = path === '/terms' || path === '/terms-of-service';
      const isRefund = path === '/refund-policy' || path === '/refunds';
      const isSecurity = path === '/security';
      const isContact = path === '/contact' || path === '/support';

      if (isGenericKitchen || isKitchen) {
        setView('kitchen-kds');
        document.title = 'Kitchen KDS Display System';
      } else if (isRunner) {
        setView('cinema-runner');
        document.title = 'Cinema Seat Runner Dispatch';
      } else if (isHotelStaff) {
        setView('hotel-staff');
        document.title = 'Hotel Staff App';
      } else if (isWaiterApp) {
        setView('waiter-app');
        document.title = 'Waiter App';
      } else if (isTokenBoard) {
        setView('token-board');
        document.title = 'Token Display Board';
      } else if (isPrivacy) {
        setView('privacy-policy');
        document.title = 'TouchQR - Privacy Policy';
      } else if (isTerms) {
        setView('terms');
        document.title = 'TouchQR - Terms of Service';
      } else if (isRefund) {
        setView('refund-policy');
        document.title = 'TouchQR - Refund & Cancellation Policy';
      } else if (isSecurity) {
        setView('security');
        document.title = 'TouchQR - Security & Data Protection';
      } else if (isContact) {
        setView('contact');
        document.title = 'TouchQR - Contact & Support';
      } else if (isSuperAdmin) {
        if (isCustomDomainHost(window.location.hostname)) {
          window.history.replaceState({}, '', '/');
          setView('menu');
        } else if (liveSuperToken) {
          setView('super-admin-dashboard');
        } else {
          setView('super-admin-login');
        }
      } else if (isBilling) {
        if (liveAdminToken) {
          let storedSlug = safeStorageGet('touchqr_admin_slug', '', 'local');
          if (storedSlug === 'undefined' || storedSlug === 'null') storedSlug = '';
          const effectiveSlug = getSlugFromUrl() || (info && info.slug) || storedSlug || '';
          setView('billing');
          checkMandateGating(liveAdminToken, effectiveSlug).then(gate => {
            if (!gate || gate.aborted) return;
            if (gate.unauthorized) {
              setView('admin-login');
              return;
            }
            if (gate.allowed) {
              const targetAdminUrl = effectiveSlug ? `/${effectiveSlug}/admin` : '/admin';
              window.history.replaceState({}, '', targetAdminUrl);
              setView('admin-dashboard');
            }
          }).catch(() => { });
        } else {
          if (isCustomDomainHost(window.location.hostname)) {
            window.history.replaceState({}, '', '/');
            setView('menu');
          } else {
            window.history.replaceState({}, '', '/register');
            setView('register');
          }
        }
      } else if (isRegister) {
        if (isCustomDomainHost(window.location.hostname)) {
          window.history.replaceState({}, '', '/');
          setView('menu');
        } else {
          setView('register');
        }
      } else if (isRouteAdmin) {
        let storedSlug = safeStorageGet('touchqr_admin_slug', '', 'local');
        if (storedSlug === 'undefined' || storedSlug === 'null') storedSlug = '';

        const urlSlug = getSlugFromUrl();
        let currentSlug = urlSlug || (info && info.slug);
        if (!currentSlug || currentSlug === 'admin' || currentSlug === 'undefined' || currentSlug === 'null') {
          currentSlug = storedSlug;
        }

        let effectiveSlug = currentSlug || storedSlug;
        if (effectiveSlug === 'undefined' || effectiveSlug === 'null') effectiveSlug = '';

        if (liveAdminToken) {
          if (urlSlug && storedSlug && urlSlug.toLowerCase() !== storedSlug.toLowerCase()) {
            console.warn(`URL slug '${urlSlug}' does not match stored admin token slug '${storedSlug}'. Prompting fresh login for '${urlSlug}'.`);
            clearAdminAuthState();
            setView('admin-login');
            return;
          }

          const isSetupPath = isSetupSegment || hash === '#setup';
          const storedOnboarding = safeStorageGet('touchqr_onboarding_completed', '', 'local');
          const isOnboardingIncomplete = storedOnboarding === 'false' || (info && (info.onboarding_completed === false || info.onboarding_completed === 0 || info.onboarding_completed === 'false'));

          if (isSetupPath || isOnboardingIncomplete) {
            setView('admin-setup');
            const setupUrl = (effectiveSlug && effectiveSlug !== 'undefined' && effectiveSlug !== 'null') ? `/${effectiveSlug}/admin/setup` : '/admin/setup';
            if (window.location.pathname !== setupUrl) {
              window.history.replaceState({}, '', `${setupUrl}${searchSuffix}`);
            }
          } else {
            setView('admin-dashboard');
            const cleanUrl = (effectiveSlug && effectiveSlug !== 'undefined' && effectiveSlug !== 'null') ? `/${effectiveSlug}/admin` : '/admin';
            if (window.location.pathname !== cleanUrl) {
              window.history.replaceState({}, '', `${cleanUrl}${searchSuffix}`);
            }
          }

          // Fetch fresh tenant info to accurately evaluate onboarding & mandate status
          fetchRestaurantInfo({ token: liveAdminToken, slug: effectiveSlug }).then(freshInfo => {
            if (!adminTokenRef.current || adminTokenRef.current !== liveAdminToken) return;
            if (freshInfo) {
              setInfo(freshInfo);
              const freshOnboardingComplete = (freshInfo.onboarding_completed !== false && freshInfo.onboarding_completed !== 0 && freshInfo.onboarding_completed !== 'false');
              safeStorageSet('touchqr_onboarding_completed', freshOnboardingComplete ? 'true' : 'false', 'local');
              if (!freshOnboardingComplete && viewRef.current !== 'billing' && viewRef.current !== 'admin-login') {
                setView('admin-setup');
                const setupUrl = (effectiveSlug && effectiveSlug !== 'undefined' && effectiveSlug !== 'null') ? `/${effectiveSlug}/admin/setup` : '/admin/setup';
                if (window.location.pathname !== setupUrl) {
                  window.history.replaceState({}, '', `${setupUrl}${window.location.search || ''}`);
                }
              }
            }
          }).catch(() => { });

          // Silent Mandate Verification in Background
          checkMandateGating(liveAdminToken, effectiveSlug).then(gate => {
            if (!gate || gate.aborted) return;
            if (gate.unauthorized) {
              setView('admin-login');
              return;
            }
            if (!gate.allowed) {
              window.history.replaceState({}, '', '/billing');
              setView('billing');
            }
          }).catch(() => { });
        } else {
          const currentUrlParams = new URLSearchParams(window.location.search);
          if ((currentUrlParams.get('code') || currentUrlParams.get('token')) && viewRef.current === 'auth-exchanging') {
            return;
          }
          setView('admin-login');
        }
      } else if (isRootPath) {
        if (isCustomDomainHost(window.location.hostname) || getSlugFromUrl()) {
          setView('menu');
          if (info && info.name) {
            document.title = `${info.name} - Digital Menu & Ordering`;
          }
        } else {
          setView('landing');
          document.title = 'TouchQR - Digital Menu & QR Ordering Platform';
        }
      } else if (path === '/menu' && !getSlugFromUrl()) {
        setRestaurantStatus('not_found');
        setLoading(false);
        setView('menu');
      } else {
        setView('menu');
        if (info && info.name) {
          document.title = `${info.name} - Digital Menu & Ordering`;
        }
      }
    };

    handleRouteCheck();
    window.addEventListener('hashchange', handleRouteCheck);
    window.addEventListener('popstate', handleRouteCheck);
    return () => {
      window.removeEventListener('hashchange', handleRouteCheck);
      window.removeEventListener('popstate', handleRouteCheck);
    };
  }, []);

  async function handleAdminLoginSuccess(token, username, slug, initialRestoInfo = null) {
    // 1. Immediately clear old tenant & impersonation state to prevent cross-tenant flash
    setDishes([]);
    setCategories([]);
    setCombos([]);
    safeStorageRemove('touchqr_superadmin_impersonating', 'local');
    safeStorageRemove('touchqr_impersonated_resto_name', 'local');
    safeStorageRemove('touchqr_impersonated_resto_id', 'local');
    setIsImpersonating(false);
    setImpersonatedRestoName('');

    let currentSlug = slug || '';
    let restoInfo = initialRestoInfo || null;

    if (restoInfo && restoInfo.slug) {
      currentSlug = restoInfo.slug;
    }

    if (!currentSlug) {
      currentSlug = (restoInfo && restoInfo.slug) || slug || '';
    }

    const isOnboardingComplete = (restoInfo && (!restoInfo.slug || !currentSlug || restoInfo.slug === currentSlug))
      ? (restoInfo.onboarding_completed !== false && restoInfo.onboarding_completed !== 0 && restoInfo.onboarding_completed !== 'false')
      : true;

    const targetUrl = !isOnboardingComplete
      ? ((currentSlug && currentSlug !== 'undefined' && currentSlug !== 'null') ? `/${currentSlug}/admin/setup` : '/admin/setup')
      : ((currentSlug && currentSlug !== 'undefined' && currentSlug !== 'null') ? `/${currentSlug}/admin` : '/admin');

    // 2. SYNCHRONOUSLY update URL & localStorage FIRST so browser path instantly matches new tenant
    if (currentSlug && currentSlug !== 'undefined' && currentSlug !== 'null') {
      safeStorageSet('touchqr_admin_slug', currentSlug, 'local');
    } else {
      safeStorageRemove('touchqr_admin_slug', 'local');
    }
    safeStorageSet('touchqr_admin_token', token, 'local');
    safeStorageSet('touchqr_admin_user', username, 'local');
    safeStorageSet('touchqr_onboarding_completed', isOnboardingComplete ? 'true' : 'false', 'local');
    window.history.replaceState({}, '', targetUrl);

    // 3. Update React state & route to OnboardingSetup wizard if onboarding not yet completed
    adminTokenRef.current = token;
    setAdminToken(token);
    setAdminUsername(username);
    setAdminSlug(currentSlug);
    if (restoInfo) setInfo(restoInfo);

    if (!isOnboardingComplete) {
      setView('admin-setup');
      return;
    }

    const targetAdminUrl = (currentSlug && currentSlug !== 'undefined' && currentSlug !== 'null') ? `/${currentSlug}/admin` : '/admin';
    if (window.location.pathname === '/billing' || window.location.pathname === '/login') {
      window.history.replaceState({}, '', targetAdminUrl);
    }

    // Fast path: when login returned restoInfo, mount AdminDashboard immediately and verify mandate gating in parallel
    if (restoInfo) {
      setView('admin-dashboard');
      checkMandateGating(token, currentSlug).then((gate) => {
        if (gate?.aborted) return;
        if (gate?.unauthorized) {
          setView('admin-login');
          return;
        }
        if (gate && !gate.allowed) {
          setView('billing');
          window.history.replaceState({}, '', '/billing');
        }
      }).catch(() => {});
      return;
    }

    // Fallback when no restoInfo was passed (e.g. session restore): verify subscription mandate before mounting
    try {
      const gate = await checkMandateGating(token, currentSlug);
      if (gate?.aborted) return;
      if (gate?.unauthorized) {
        setView('admin-login');
        return;
      }
      if (gate && !gate.allowed) {
        setView('billing');
        window.history.replaceState({}, '', '/billing');
        return;
      }
    } catch (_) { }

    setView('admin-dashboard');
  }

  const handleAdminLogout = (expectedToken = null) => {
    if (typeof expectedToken === 'string' && expectedToken && expectedToken !== adminTokenRef.current) {
      return;
    }
    const currentSlug = getSlugFromUrl() || (info && info.slug) || '';
    clearAdminAuthState();
    safeStorageRemove('selected_plan_tier', 'local');
    safeStorageRemove('selected_plan_tier', 'session');
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('admin_cache_')) safeStorageRemove(k, 'local');
      });
    } catch { }
    setView('menu');
    window.history.pushState({}, '', currentSlug ? `/${currentSlug}` : '/');
    loadMenuData(currentSlug);
  };

  const handleSuperAdminLoginSuccess = (token, username) => {
    safeStorageSet('saas_super_token', token, 'local');
    safeStorageSet('saas_super_user', username, 'local');
    setSuperToken(token);
    setSuperUsername(username);
    setView('super-admin-dashboard');
    window.history.pushState({}, '', '/super-admin');
  };

  const handleSuperAdminLogout = () => {
    safeStorageRemove('saas_super_token', 'local');
    safeStorageRemove('saas_super_user', 'local');
    setSuperToken('');
    setSuperUsername('');
    setView('super-admin-login');
    window.history.pushState({}, '', '/super-admin');
  };

  // In-Context Owner Modals State
  const saveInlineCatalogEntity = async ({ url, isEdit, payload, fallbackError }) => {
    const res = await fetch(url, {
      method: isEdit ? 'PUT' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`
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

  // In-Context Owner Handlers
  const handleSaveInlineDish = async (dishData) => {
    const isEdit = Boolean(ownerDishModalData?.id);
    const url = isEdit ? `/api/admin/dishes/${ownerDishModalData.id}` : '/api/admin/dishes';

    await saveInlineCatalogEntity({
      url,
      isEdit,
      payload: dishData,
      fallbackError: 'Failed to save dish'
    });

    await loadMenuData(info?.slug || '', true);
    setOwnerDishModalData(null);
  };

  const handleSaveInlineCategory = async (catData) => {
    const isEdit = Boolean(ownerCatModalData?.id);
    const url = isEdit ? `/api/admin/categories/${ownerCatModalData.id}` : '/api/admin/categories';

    await saveInlineCatalogEntity({
      url,
      isEdit,
      payload: catData,
      fallbackError: 'Failed to save category'
    });

    await loadMenuData(info?.slug || '', true);
    setOwnerCatModalData(null);
  };

  const handleInlineToggleDish = async (dishId, currentAvailable) => {
    try {
      const nextAvail = !currentAvailable;
      await toggleDishAvailability(dishId, nextAvail, adminToken);
      setDishes(dishes.map(d => d.id === dishId ? { ...d, available: nextAvail } : d));
    } catch (err) {
      alert(err.message || 'Failed to toggle availability');
    }
  };

  const handleInlineDeleteDish = async (dishId, dishName) => {
    if (!window.confirm(`Are you sure you want to delete '${dishName}'?`)) return;
    try {
      await deleteDish(dishId, adminToken);
      setDishes(dishes.filter(d => d.id !== dishId));
    } catch (err) {
      alert(err.message || 'Failed to delete dish');
    }
  };

  const parsedCombosMetaMap = useMemo(() => {
    const map = new Map();
    for (const c of (combos || [])) {
      if (!c) continue;
      map.set(c.id, resolveComboMeta(c, dishMapById));
    }
    return map;
  }, [combos, dishMapById]);

  // Filter combos matching search query or active filter
  const filteredCombos = useMemo(() => {
    if (info?.filters_visibility?.combo === false) return [];
    let list = Array.isArray(combos) ? combos : [];
    if (list.length === 0) return [];

    // Filter by quick filter
    if (activeQuickFilter) {
      if (activeQuickFilter === 'combo') {
        // Show all combos
      } else if (activeQuickFilter === 'under100') {
        list = list.filter(c => {
          const hasOffer = c.offer_price !== undefined && c.offer_price !== null && c.offer_price !== '';
          const p = hasOffer ? Number(c.offer_price) : Number(c.price || 0);
          return (hasOffer ? p >= 0 : p > 0) && p <= 100;
        });
      } else if (activeQuickFilter === 'must_try') {
        list = list.filter(c => String(c.badge || '').toLowerCase().includes('must'));
      } else if (activeQuickFilter === 'special') {
        list = list.filter(c => {
          const basePrice = Number(c.regular_price ?? c.price ?? 0);
          const hasOffer = c.offer_price !== undefined && c.offer_price !== null && c.offer_price !== '' && Number(c.offer_price) >= 0 && Number(c.offer_price) < basePrice;
          return String(c.badge || '').toLowerCase().includes('special') || hasOffer;
        });
      } else if (activeQuickFilter === 'veg') {
        list = list.filter(c => {
          if (isPureVegResto) return true;
          const meta = parsedCombosMetaMap.get(c.id);
          return (meta?.dietType || 'veg') === 'veg';
        });
      } else if (activeQuickFilter === 'nonveg') {
        list = list.filter(c => {
          if (isPureVegResto) return false;
          const meta = parsedCombosMetaMap.get(c.id);
          const dt = meta?.dietType || 'veg';
          return dt === 'nonveg' || dt === 'egg';
        });
      } else if (activeQuickFilter === 'egg') {
        list = list.filter(c => {
          if (isPureVegResto) return false;
          const meta = parsedCombosMetaMap.get(c.id);
          return meta?.dietType === 'egg';
        });
      }
    }

    // Filter by search query
    const q = (searchQuery || '').trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      list = list.filter(c => {
        const meta = parsedCombosMetaMap.get(c.id);
        const itemsStr = meta?.itemsSummaryText || '';
        const haystack = `${c.name || ''} ${c.description || ''} ${c.badge || ''} ${itemsStr} combo combos pack packs box boxes meal platter thali thalis कॉम्बो पैक थाली स्पेशल`.toLowerCase();
        return tokens.every(token => haystack.includes(token));
      });
    }

    return list;
  }, [combos, parsedCombosMetaMap, activeQuickFilter, searchQuery, isPureVegResto]);

  // Group dishes by category with in-memory multi-field tokenized search & quick filters
  const { groupedDishes, totalMatchingDishesCount } = useMemo(() => {
    let list = Array.isArray(dishes) ? dishes : [];
    if (info?.show_sold_out === false) {
      list = list.filter(d => d && isFlagEnabled(d.available, true));
    }

    // 1. Quick Filter (Dietary / Badge / Price)
    if (activeQuickFilter) {
      if (activeQuickFilter === 'combo') {
        list = [];
      } else {
        list = list.filter(d => {
          if (!d) return false;
          const normalizedDiet = normalizeDishDietType(d.type);
          if (activeQuickFilter === 'veg') {
            return normalizedDiet === 'veg';
          }
          if (activeQuickFilter === 'nonveg') {
            if (isPureVegResto) return false;
            return normalizedDiet === 'nonveg';
          }
          if (activeQuickFilter === 'egg') {
            if (isPureVegResto) return false;
            return normalizedDiet === 'egg';
          }
          if (activeQuickFilter === 'must_try') {
            const badge = String(d.badge || '').toLowerCase();
            return Boolean(d.must_try || d.is_must_try || badge.includes('must'));
          }
          if (activeQuickFilter === 'special') {
            const badge = String(d.badge || '').toLowerCase();
            const basePrice = Number(d.regular_price ?? d.price ?? d.portion_full_price ?? 0);
            const hasValidOfferPrice = d.offer_price !== undefined && d.offer_price !== null && d.offer_price !== '' && Number(d.offer_price) >= 0 && Number(d.offer_price) < basePrice;
            const hasOffer = Boolean(d.offer_badge || (d.offer && d.offer.offer_badge) || hasValidOfferPrice);
            return Boolean(d.special || d.is_special || badge.includes('special') || badge.includes('chef') || hasOffer);
          }
          if (activeQuickFilter === 'under100') {
            const hasOffer = d.offer_price !== undefined && d.offer_price !== null && d.offer_price !== '';
            const fullPrice = hasOffer
              ? Number(d.offer_price)
              : (Number(d.price) > 0 ? Number(d.price) : Number(d.portion_full_price) || 0);
            const halfPrice = (d.price_half !== undefined && d.price_half !== null && d.price_half !== '') ? Number(d.price_half) : null;
            const matchesFull = (hasOffer ? fullPrice >= 0 : fullPrice > 0) && fullPrice <= 100;
            const matchesHalf = halfPrice !== null && Number.isFinite(halfPrice) && halfPrice > 0 && halfPrice <= 100;
            return matchesFull || matchesHalf;
          }
          return true;
        });
      }
    }

    // Category dictionary for lookup (Map preserves insertion order for numeric keys)
    const catMap = new Map();
    (categories || []).forEach(c => {
      if (c && c.id) catMap.set(String(c.id), c);
    });

    // 2. Tokenized Multi-Field Search Matching
    const q = (searchQuery || '').trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      list = list.filter(d => {
        if (!d) return false;
        const cat = catMap.get(String(d.category_id));
        const catName = String(cat?.name || '').toLowerCase();
        const catNameHi = String(cat?.name_hi || '').toLowerCase();
        const name = String(d.name || '').toLowerCase();
        const nameHi = String(d.name_hi || '').toLowerCase();
        const desc = String(d.description || '').toLowerCase();
        const descHi = String(d.description_hi || '').toLowerCase();
        const ingredients = String(d.ingredients || '').toLowerCase();
        const taste = String(d.taste_profile || '').toLowerCase();
        const badge = String(d.badge || '').toLowerCase();

        // Combined searchable text for this dish
        const haystack = `${name} ${nameHi} ${desc} ${descHi} ${ingredients} ${taste} ${badge} ${catName} ${catNameHi}`;

        // Every typed word/token must match somewhere in the dish or its category
        return tokens.every(token => haystack.includes(token));
      });
    }

    // 3. Group by category (using Map so integer category IDs never re-sort in V8 object key order)
    const map = new Map();
    (categories || []).forEach(c => {
      if (c && c.id) {
        map.set(String(c.id), { category: c, items: [] });
      }
    });

    list.forEach(d => {
      const catKey = d && d.category_id !== undefined && d.category_id !== null ? String(d.category_id) : '';
      if (d && catKey && map.has(catKey)) {
        map.get(catKey).items.push(d);
      } else if (d) {
        if (!map.has('uncategorized')) {
          map.set('uncategorized', { category: { id: 'uncategorized', name: 'Special Treats' }, items: [] });
        }
        map.get('uncategorized').items.push(d);
      }
    });

    let results = Array.from(map.values()).filter(group => group.items.length > 0);

    // 4. Apply selectedCategory filter only when NOT in active search/filter
    if (selectedCategory !== 'all' && !q && !activeQuickFilter) {
      if (selectedCategory === 'combos-section') {
        results = [];
      } else {
        results = results.filter(g => String(g.category?.id) === String(selectedCategory));
      }
    }

    const visibleDishesCount = results.reduce((sum, g) => sum + g.items.length, 0)
      + ((q || activeQuickFilter || selectedCategory === 'combos-section') ? filteredCombos.length : 0);

    return { groupedDishes: results, totalMatchingDishesCount: visibleDishesCount };
  }, [dishes, categories, searchQuery, activeQuickFilter, selectedCategory, filteredCombos, isPureVegResto, info?.show_sold_out]);

  // Categories that contain at least one dish (auto-hides blank categories for customers)
  const populatedCategories = useMemo(() => {
    if (!Array.isArray(categories)) return [];
    const visibleDishes = info?.show_sold_out === false
      ? (dishes || []).filter(d => d && isFlagEnabled(d.available, true))
      : (dishes || []);
    const dishCatIds = new Set(
      visibleDishes
        .map(d => d && d.category_id !== null && d.category_id !== undefined ? String(d.category_id) : null)
        .filter(Boolean)
    );
    const activeCatIdSet = new Set(categories.filter(c => c && c.id).map(c => String(c.id)));
    const result = categories.filter(c => c && c.id && dishCatIds.has(String(c.id)));
    const hasOrphaned = visibleDishes.some(d => d && (!d.category_id || !activeCatIdSet.has(String(d.category_id))));
    if (hasOrphaned) {
      result.push({ id: 'uncategorized', name: 'Special Treats', name_hi: 'विशेष व्यंजन' });
    }
    return result;
  }, [categories, dishes, info?.show_sold_out]);

  const handleSearchChange = (val) => {
    setSearchQuery(val);
    if (val && String(val).trim() && selectedCategory !== 'all') {
      setSelectedCategory('all');
    }
  };

  const handleQuickFilterChange = (filterId) => {
    setActiveQuickFilter(filterId);
    if (filterId && selectedCategory !== 'all') {
      setSelectedCategory('all');
    }
  };

  const handleClearAllSearchAndFilters = () => {
    setSearchQuery('');
    setActiveQuickFilter('');
    setSelectedCategory('all');
  };

  const specialOfferItems = useMemo(() => {
    const offerDishes = (dishes || []).filter(d => {
      if (!isFlagEnabled(d.available, true)) return false;
      const basePrice = Number(d.regular_price ?? d.price ?? d.portion_full_price ?? 0);
      return d.offer_price !== undefined && d.offer_price !== null && d.offer_price !== '' && Number(d.offer_price) >= 0 && Number(d.offer_price) < basePrice;
    });
    const combosVisible = info?.filters_visibility?.combo !== false;
    const offerCombos = combosVisible ? (combos || []).filter(c => {
      const meta = parsedCombosMetaMap.get(c.id);
      if (meta && !meta.isOrderable) return false;
      if (!isFlagEnabled(c.available, true)) return false;
      const basePrice = Number(c.regular_price ?? c.price ?? 0);
      return c.offer_price !== undefined && c.offer_price !== null && c.offer_price !== '' && Number(c.offer_price) >= 0 && Number(c.offer_price) < basePrice;
    }) : [];
    return [...offerDishes.map(d => ({ ...d, _type: 'dish' })), ...offerCombos.map(c => ({ ...c, _type: 'combo' }))];
  }, [dishes, combos, parsedCombosMetaMap, info?.filters_visibility?.combo]);

  const scrollToCategory = useCallback((catId) => {
    triggerHaptic('light');
    if (searchQuery) setSearchQuery('');
    if (activeQuickFilter) setActiveQuickFilter('');
    setSelectedCategory(catId);
    setShowCategoryDrawer(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [searchQuery, activeQuickFilter]);

  const handleRateUsClick = () => {
    if (!isFlagEnabled(info?.google_reviews_enabled, false)) return;

    const isAiReviewEnabled = info?.ai_review_enabled !== false && info?.ai_review_enabled !== 0 && info?.ai_review_enabled !== '0';

    if (isAiReviewEnabled) {
      setShowReviewModal(true);
    } else {
      const targetUrl = sanitizeHttpUrl(info?.google_review_url)
        || sanitizeHttpUrl(info?.google_maps_url)
        || `https://www.google.com/search?q=${encodeURIComponent((info?.name || 'TouchQR Store') + ' ' + (info?.address || ''))}`;

      openSafeExternalUrl(targetUrl);
    }
  };

  const reviewQueryHandledRef = useRef(false);
  useEffect(() => {
    if (reviewQueryHandledRef.current || !info || !isFlagEnabled(info?.google_reviews_enabled, false)) return;
    const params = new URLSearchParams(window.location.search);
    const wantsReview = params.get('review') === '1' || params.get('open_review') === '1';
    if (!wantsReview) return;
    reviewQueryHandledRef.current = true;
    handleRateUsClick();
  }, [info]);

  const handleLandingAdminLoginSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!loginSlugInput.trim() || !loginPassInput) return;

    setLandingLoginLoading(true);
    setLoginErrMessage('');
    setLandingSuccessMessage('');

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: loginSlugInput.trim(),
          password: loginPassInput
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Login failed');
      }

      setShowLandingLoginModal(false);
      await handleAdminLoginSuccess(data.token, data.username, data.slug, data.restaurant);
    } catch (err) {
      console.error('Landing login error:', err);
      setLoginErrMessage(err.message);
    } finally {
      setLandingLoginLoading(false);
    }
  };

  const handleLandingGoogleLogin = async (idToken) => {
    setLandingLoginLoading(true);
    setLoginErrMessage('');
    setLandingSuccessMessage('');
    try {
      const res = await fetch('/api/admin/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: idToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Google login failed');
      }
      setShowLandingLoginModal(false);
      await handleAdminLoginSuccess(data.token, data.username, data.slug, data.restaurant);
    } catch (err) {
      setLoginErrMessage(err.message);
    } finally {
      setLandingLoginLoading(false);
    }
  };

  const handleLandingPasswordResetSubmit = async (e, turnstileToken = '') => {
    if (e && e.preventDefault) e.preventDefault();
    const cleanId = loginSlugInput.trim();
    if (!cleanId) {
      setLoginErrMessage('Please enter your registered email, mobile number, or username.');
      return;
    }
    setLandingLoginLoading(true);
    setLoginErrMessage('');
    setLandingSuccessMessage('');
    try {
      const res = await fetch('/api/admin/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: cleanId,
          ...(turnstileToken ? { turnstile_token: turnstileToken } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginErrMessage(data?.message || data?.error || 'Unable to send reset link. Please contact TouchQR Support on WhatsApp.');
        return;
      }
      setLandingSuccessMessage(
        data?.message || 'If an account matches that email, mobile, or username, a password reset link has been sent (valid for 15 minutes).'
      );
    } catch {
      setLoginErrMessage('Network error requesting password reset.');
    } finally {
      setLandingLoginLoading(false);
    }
  };

  useEffect(() => {
    if (view === 'landing') {
      const t = setTimeout(() => {
        import('./components/Landing/components/OwnerLoginModal').catch(() => {});
        import('./components/RegisterPage').catch(() => {});
      }, 700);
      return () => clearTimeout(t);
    }
    if (view === 'admin-login') {
      import('./components/Admin/AdminDashboard').catch(() => {});
    }
    if (view === 'super-admin-login') {
      import('./components/SuperAdmin/SuperAdminDashboard').catch(() => {});
    }
  }, [view]);

  useEffect(() => {
    if (showLandingLoginModal) {
      import('./components/Admin/AdminDashboard').catch(() => {});
    }
  }, [showLandingLoginModal]);

  const renderSharedLoginModal = () => (
    <Suspense fallback={null}>
      <OwnerLoginModal
        show={showLandingLoginModal}
        onClose={() => { setShowLandingLoginModal(false); setLandingLoginMode('login'); setLoginErrMessage(''); setLandingSuccessMessage(''); setLoginPassInput(''); }}
        mode={landingLoginMode}
        setMode={setLandingLoginMode}
        usernameInput={loginSlugInput}
        setUsernameInput={setLoginSlugInput}
        passwordInput={loginPassInput}
        setPasswordInput={setLoginPassInput}
        newPasswordInput={landingNewPassInput}
        setNewPasswordInput={setLandingNewPassInput}
        errMessage={loginErrMessage}
        setErrMessage={setLoginErrMessage}
        successMessage={landingSuccessMessage}
        setSuccessMessage={setLandingSuccessMessage}
        loading={landingLoginLoading}
        onSubmitLogin={handleLandingAdminLoginSubmit}
        onSubmitResetPassword={handleLandingPasswordResetSubmit}
        onGoogleLogin={handleLandingGoogleLogin}
      />
    </Suspense>
  );

  // Landing Page View — Public SaaS Home
  if (view === 'landing') {
    return (
      <ErrorBoundary>
        <Suspense fallback={
          <div style={{
            minHeight: '100vh', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', background: '#F6F7F8',
            color: '#171A1F', fontWeight: 700, fontFamily: "'Inter', sans-serif"
          }}>
            <div style={{
              width: '36px', height: '36px', border: '3px solid #E6E8EB',
              borderTopColor: '#167A55', borderRadius: '50%', marginBottom: '12px',
              animation: 'spin 0.8s linear infinite'
            }} />
            <span style={{ fontSize: '0.88rem', color: '#667085' }}>Loading TouchQR...</span>
          </div>
        }>
          <LandingPage
            publicPlans={publicPlans}
            trialDays={trialDays}
            showLoginModal={showLandingLoginModal}
            setShowLoginModal={setShowLandingLoginModal}
            loginMode={landingLoginMode}
            setLoginMode={setLandingLoginMode}
            loginSlugInput={loginSlugInput}
            setLoginSlugInput={setLoginSlugInput}
            adminUsernameInput={loginSlugInput}
            setAdminUsernameInput={setLoginSlugInput}
            adminPasswordInput={loginPassInput}
            setAdminPasswordInput={setLoginPassInput}
            newPasswordInput={landingNewPassInput}
            setNewPasswordInput={setLandingNewPassInput}
            loginErrMessage={loginErrMessage}
            setLoginErrMessage={setLoginErrMessage}
            successMessage={landingSuccessMessage}
            setSuccessMessage={setLandingSuccessMessage}
            loginLoading={landingLoginLoading}
            onSubmitLogin={handleLandingAdminLoginSubmit}
            onSubmitResetPassword={handleLandingPasswordResetSubmit}
            onGoogleLogin={handleLandingGoogleLogin}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Legal & Support Views
  if (view === 'privacy-policy') {
    return (
      <>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0A2315', fontWeight: 800 }}>Loading Privacy Policy...</div>}>
            <PrivacyPolicy onOpenLogin={() => setShowLandingLoginModal(true)} onStartTrial={() => { window.history.pushState({}, '', '/register'); window.dispatchEvent(new PopStateEvent('popstate')); }} />
          </Suspense>
        </ErrorBoundary>
        {renderSharedLoginModal()}
      </>
    );
  }

  if (view === 'terms') {
    return (
      <>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0A2315', fontWeight: 800 }}>Loading Terms of Service...</div>}>
            <TermsOfService onOpenLogin={() => setShowLandingLoginModal(true)} onStartTrial={() => { window.history.pushState({}, '', '/register'); window.dispatchEvent(new PopStateEvent('popstate')); }} />
          </Suspense>
        </ErrorBoundary>
        {renderSharedLoginModal()}
      </>
    );
  }

  if (view === 'refund-policy') {
    return (
      <>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0A2315', fontWeight: 800 }}>Loading Refund Policy...</div>}>
            <RefundPolicy onOpenLogin={() => setShowLandingLoginModal(true)} onStartTrial={() => { window.history.pushState({}, '', '/register'); window.dispatchEvent(new PopStateEvent('popstate')); }} />
          </Suspense>
        </ErrorBoundary>
        {renderSharedLoginModal()}
      </>
    );
  }

  if (view === 'security') {
    return (
      <>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0A2315', fontWeight: 800 }}>Loading Security Policy...</div>}>
            <SecurityPolicy onOpenLogin={() => setShowLandingLoginModal(true)} onStartTrial={() => { window.history.pushState({}, '', '/register'); window.dispatchEvent(new PopStateEvent('popstate')); }} />
          </Suspense>
        </ErrorBoundary>
        {renderSharedLoginModal()}
      </>
    );
  }

  if (view === 'contact') {
    return (
      <>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0A2315', fontWeight: 800 }}>Loading Contact Support...</div>}>
            <ContactSupport onOpenLogin={() => setShowLandingLoginModal(true)} onStartTrial={() => { window.history.pushState({}, '', '/register'); window.dispatchEvent(new PopStateEvent('popstate')); }} />
          </Suspense>
        </ErrorBoundary>
        {renderSharedLoginModal()}
      </>
    );
  }

  // Explicit Subscription Status Loading Guard (Requirement 4: Never redirect while subscription state is still loading)
  if (subscriptionLoading && adminToken) {
    return (
      <div style={{
        minHeight: '100vh',
        background: '#0A0A0A',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#DFBA67',
        fontFamily: "'Inter', sans-serif"
      }}>
        <div style={{ fontSize: '2.4rem', marginBottom: '14px' }}>🔐</div>
        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#FFFFFF', letterSpacing: '0.2px' }}>
          Verifying Access & Subscription Status...
        </div>
        <div style={{ fontSize: '0.82rem', color: '#9CA3AF', marginTop: '6px' }}>
          Please wait while backend authorization resolves
        </div>
      </div>
    );
  }

  // Register Page View — Self-Service Free Trial Registration Wizard
  if (view === 'register') {
    return (
      <ErrorBoundary>
        <Suspense fallback={
          <div style={{ minHeight: '100vh', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#667085', fontWeight: 700, fontSize: '0.9rem' }}>
            Loading registration...
          </div>
        }>
          <RegisterPage onRegisterSuccess={(res) => {
            setAdminToken(res.token);
            setAdminUsername(res.username || 'Admin');
            setAdminSlug(res.slug);
            setNewlyRegisteredResto(res);
            handleAdminLoginSuccess(res.token, res.username || 'Admin', res.slug, res.restaurant || res);
          }} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Subscription Billing & Onboarding View
  if (view === 'billing' || view === 'subscription') {
    return (
      <ErrorBoundary>
        <Suspense fallback={
          <div style={{ minHeight: '100vh', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#667085', fontWeight: 700, fontSize: '0.9rem' }}>
            Loading subscription &amp; billing...
          </div>
        }>
          <SubscriptionBillingPage
            restoInfo={newlyRegisteredResto}
            token={adminToken}
            onProceedToDashboard={() => {
              handleAdminLoginSuccess(adminToken, adminUsername, adminSlug);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Super Admin Portal Views
  if (view === 'super-admin-login') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F6F7F8', color: '#667085', fontWeight: 700, fontSize: '0.9rem' }}>Loading Master Portal...</div>}>
          <SuperAdminLogin
            onLoginSuccess={handleSuperAdminLoginSuccess}
            onCancel={() => {
              setView('landing');
              window.history.pushState({}, '', '/');
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (view === 'super-admin-dashboard') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F6F7F8', color: '#667085', fontWeight: 700, fontSize: '0.9rem' }}>Loading Master Dashboard...</div>}>
          <SuperAdminDashboard
            token={superToken}
            username={superUsername}
            onCredentialsUpdated={(newToken, newUsername) => {
              if (newToken) {
                safeStorageSet('saas_super_token', newToken, 'local');
                setSuperToken(newToken);
              }
              if (newUsername) {
                safeStorageSet('saas_super_user', newUsername, 'local');
                setSuperUsername(newUsername);
              }
            }}
            onLogout={handleSuperAdminLogout}
            onImpersonate={(tenantToken, tenantUsername, tenantSlug, tenantName, tenantId) => {
              const targetSlug = tenantSlug || (info && info.slug) || '';
              const targetName = tenantName || targetSlug;
              setInfo(null);
              setDishes([]);
              setCategories([]);
              setCombos([]);
              safeStorageSet('touchqr_admin_token', tenantToken, 'local');
              safeStorageSet('touchqr_admin_user', tenantUsername, 'local');
              safeStorageSet('touchqr_admin_slug', targetSlug, 'local');
              safeStorageSet('touchqr_superadmin_impersonating', 'true', 'local');
              safeStorageSet('touchqr_impersonated_resto_name', targetName, 'local');
              if (tenantId) safeStorageSet('touchqr_impersonated_resto_id', String(tenantId), 'local');

              adminTokenRef.current = tenantToken;
              setAdminToken(tenantToken);
              setAdminUsername(tenantUsername);
              setAdminSlug(targetSlug);
              setIsImpersonating(true);
              setImpersonatedRestoName(targetName);
              setView('admin-dashboard');
              window.history.pushState({}, '', targetSlug ? `/${targetSlug}/admin` : '/admin');
            }}
            onReturnToMenu={(tenantSlug) => {
              const targetSlug = tenantSlug || (info && info.slug) || getSlugFromUrl() || '';
              setView('menu');
              window.history.pushState({}, '', targetSlug ? `/${targetSlug}` : '/');
              loadMenuData(targetSlug, true);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const renderMenuSkeletonCards = (neutral = false) => (
    <div aria-label="Loading Digital Menu" style={{ padding: '4px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', padding: '0 2px' }}>
        <div className="tq-skeleton" style={{ height: '16px', width: '132px', borderRadius: '6px' }} />
        <div className="tq-skeleton" style={{ height: '14px', width: '48px', borderRadius: '9999px' }} />
      </div>
      <div className="dish-list-grid">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            style={{
              background: neutral ? '#FFFFFF' : 'var(--theme-card-bg, var(--bg-card, #FFFFFF))',
              borderRadius: 'var(--radius-md, 14px)',
              border: '1px solid rgba(148, 163, 184, 0.24)',
              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}
          >
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div className="tq-skeleton" style={{ width: '12px', height: '12px', borderRadius: '2px', flexShrink: 0 }} />
                <div className="tq-skeleton" style={{ height: '14px', width: idx % 2 === 0 ? '64%' : '54%' }} />
              </div>
              <div className="tq-skeleton" style={{ height: '10px', width: '88%' }} />
              <div className="tq-skeleton" style={{ height: '10px', width: '62%' }} />
              {idx % 2 === 0 && (
                <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
                  <div className="tq-skeleton" style={{ width: '42px', height: '18px', borderRadius: '9999px' }} />
                  <div className="tq-skeleton" style={{ width: '42px', height: '18px', borderRadius: '9999px' }} />
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <div className="tq-skeleton" style={{ height: '16px', width: '36px' }} />
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                <div className="tq-skeleton" style={{ width: '62px', height: '62px', borderRadius: '10px' }} />
                <div className="tq-skeleton" style={{ width: '52px', height: '22px', borderRadius: '9999px' }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  // Global Initial Loading Skeleton Guard (Pure neutral skeleton to avoid theme/color flashing before business theme loads)
  if (loading && view === 'menu' && !info) {
    return (
      <div style={{ minHeight: '100vh', background: '#F8FAFC', display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {/* Neutral Header Skeleton matching CustomerHeader.jsx proportions */}
        <header style={{
          background: '#FFFFFF',
          padding: 'max(9px, env(safe-area-inset-top, 0px)) 14px 10px',
          borderBottom: '1px solid #E2E8F0',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px' }}>
            <div className="tq-skeleton" style={{ width: '74px', height: '22px', borderRadius: '9999px' }} />
            <div style={{ display: 'flex', gap: '6px' }}>
              <div className="tq-skeleton" style={{ width: '68px', height: '22px', borderRadius: '9999px' }} />
              <div className="tq-skeleton" style={{ width: '64px', height: '22px', borderRadius: '9999px' }} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="tq-skeleton" style={{ width: '40px', height: '40px', borderRadius: '12px', flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div className="tq-skeleton" style={{ width: '52%', height: '16px' }} />
              <div className="tq-skeleton" style={{ width: '38%', height: '10px' }} />
            </div>
          </div>
        </header>

        {/* Search Bar Skeleton */}
        <div style={{ maxWidth: '800px', width: '100%', margin: '0 auto', padding: '10px 12px 4px' }}>
          <div className="tq-skeleton" style={{ height: '40px', width: '100%', borderRadius: '9999px' }} />
        </div>

        {/* Category Jump Rail Skeleton */}
        <div style={{
          background: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          padding: '6px 0'
        }}>
          <div style={{ maxWidth: '800px', margin: '0 auto', width: '100%', padding: '0 12px', display: 'flex', gap: '7px', overflow: 'hidden' }}>
            {[64, 88, 78, 92, 72].map((w, i) => (
              <div key={i} className="tq-skeleton" style={{ height: '28px', width: `${w}px`, borderRadius: '9999px', flexShrink: 0 }} />
            ))}
          </div>
        </div>

        {/* Toolbar + Main Dish Card Skeletons */}
        <div style={{ maxWidth: '800px', width: '100%', margin: '0 auto', padding: '6px 12px 96px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px' }}>
            <div className="tq-skeleton" style={{ width: '64px', height: '16px' }} />
            <div className="tq-skeleton" style={{ width: '108px', height: '26px', borderRadius: '9999px' }} />
          </div>
          {renderMenuSkeletonCards(true)}
        </div>

        {/* Neutral Slim Bottom Dock Placeholder */}
        <div style={{
          position: 'fixed',
          bottom: 'calc(10px + env(safe-area-inset-bottom, 0px))',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'calc(100% - 28px)',
          maxWidth: '440px',
          background: '#FFFFFF',
          borderRadius: '9999px',
          border: '1px solid #E2E8F0',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
          padding: '7px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div className="tq-skeleton" style={{ width: '58px', height: '24px', borderRadius: '9999px' }} />
          <div className="tq-skeleton" style={{ width: '88px', height: '30px', borderRadius: '9999px' }} />
          <div className="tq-skeleton" style={{ width: '58px', height: '24px', borderRadius: '9999px' }} />
        </div>
      </div>
    );
  }

  // Check if requested restaurant is deleted / not found
  if (restaurantStatus === 'not_found') {
    const isDemoSlug = getSlugFromUrl() === 'touchqr-demo';
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', padding: '32px 20px',
        background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
        color: '#FFFFFF', textAlign: 'center'
      }}>
        <div style={{
          fontSize: '4.5rem', marginBottom: '16px', filter: 'drop-shadow(0 4px 16px rgba(239,68,68,0.3))'
        }}>{isDemoSlug ? '🍽️' : '❌'}</div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 900, color: isDemoSlug ? '#E2E8F0' : '#F87171', margin: '0 0 8px 0' }}>
          {isDemoSlug ? 'Live Demo Unavailable' : '404 - Page Not Found'}
        </h1>
        <p style={{ fontSize: '0.92rem', color: '#94A3B8', maxWidth: '440px', margin: '0 auto 24px auto', lineHeight: 1.6 }}>
          {isDemoSlug
            ? 'The interactive demo preview is not provisioned in this environment. You can explore TouchQR features from the homepage or start a free trial.'
            : 'The page you are looking for does not exist or has been moved.'}
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            onClick={() => { window.location.href = '/'; }}
            style={{
              padding: '13px 30px',
              borderRadius: '9999px',
              border: 'none',
              background: '#167A55',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.92rem',
              cursor: 'pointer'
            }}
          >
            🏠 Go to TouchQR Homepage
          </button>
          {isDemoSlug && (
            <button
              onClick={() => { window.location.href = '/register'; }}
              style={{
                padding: '13px 30px',
                borderRadius: '9999px',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.1)',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '0.92rem',
                cursor: 'pointer'
              }}
            >
              ⚡ Start Free Trial
            </button>
          )}
        </div>
      </div>
    );
  }

  // Check if requested restaurant is suspended by Super Admin
  if (restaurantStatus === 'suspended') {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', padding: '32px 20px',
        background: 'linear-gradient(135deg, #0A2315 0%, #164E2A 100%)',
        color: '#FFFFFF', textAlign: 'center'
      }}>
        <div style={{ fontSize: '4.5rem', marginBottom: '16px' }}>🔒</div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 900, color: '#FFD700', margin: '0 0 8px 0' }}>
          Outlet Temporarily Offline
        </h1>
        <p style={{ fontSize: '0.92rem', color: '#E2E8F0', maxWidth: '440px', margin: '0 auto 24px auto', lineHeight: 1.6 }}>
          <strong>{info?.name || 'Yeh business'}</strong> ki digital menu service filhal suspended hai. Kripya business administration se sampark karein.
        </p>
      </div>
    );
  }

  // Dedicated Kitchen Display System (KDS) View Render
  if (view === 'kitchen-kds') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ padding: '60px 20px', textAlign: 'center', background: '#090D16', color: '#F8FAFC', minHeight: '100dvh', boxSizing: 'border-box', fontWeight: 800 }}>🍳 Loading Kitchen Display System...</div>}>
          <StandaloneKdsPage slug={getSlugFromUrl() || new URLSearchParams(window.location.search).get('slug') || ''} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Dedicated Cinema Seat Runner Dispatch View Render
  if (view === 'cinema-runner') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ padding: '60px 20px', textAlign: 'center', background: '#0B1120', color: '#F8FAFC', minHeight: '100dvh', boxSizing: 'border-box', fontWeight: 800 }}>🏃 Loading Runner Dispatch...</div>}>
          <StandaloneRunnerPage slug={getSlugFromUrl() || new URLSearchParams(window.location.search).get('slug') || ''} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Dedicated Hotel Staff Web App (Room Service & Housekeeping)
  if (view === 'hotel-staff') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ padding: '60px 20px', textAlign: 'center', background: '#0B1120', color: '#F8FAFC', minHeight: '100dvh', boxSizing: 'border-box', fontWeight: 800 }}>🏨 Loading Hotel Staff App...</div>}>
          <StandaloneHotelStaffPage slug={getSlugFromUrl() || new URLSearchParams(window.location.search).get('slug') || ''} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Dedicated Waiter Web App (Dine-In Ready Alerts & Table Requests)
  if (view === 'waiter-app') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ padding: '60px 20px', textAlign: 'center', background: '#020617', color: '#F8FAFC', minHeight: '100dvh', boxSizing: 'border-box', fontWeight: 800 }}>🧑‍🍳 Loading Waiter App...</div>}>
          <StandaloneWaiterPage slug={getSlugFromUrl() || new URLSearchParams(window.location.search).get('slug') || ''} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Dedicated Public Counter Token Display Board (/<slug>/tokens)
  if (view === 'token-board') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ padding: '60px 20px', textAlign: 'center', background: '#07120C', color: '#F8FAFC', minHeight: '100dvh', boxSizing: 'border-box', fontWeight: 800 }}>🎟️ Loading Token Display...</div>}>
          <StandaloneTokenBoardPage slug={getSlugFromUrl() || new URLSearchParams(window.location.search).get('slug') || ''} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Dedicated Auth Exchanging Screen (Prevents 1.5s flash of AdminLogin screen after registration / Cashfree redirect)
  if (view === 'auth-exchanging') {
    return (
      <div style={{
        minHeight: '100vh',
        background: '#F6F7F8',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#171A1F',
        fontFamily: "'Inter', sans-serif",
        textAlign: 'center',
        padding: '24px'
      }}>
        <div style={{
          width: '48px', height: '48px',
          border: '4px solid #E6E8EB',
          borderTopColor: '#167A55',
          borderRadius: '50%',
          marginBottom: '20px',
          animation: 'spin 0.8s linear infinite'
        }} />
        <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#171A1F', letterSpacing: '0.2px' }}>
          Welcome to TouchQR
        </div>
        <p style={{ fontSize: '0.88rem', color: '#667085', marginTop: '8px', fontWeight: 500, maxWidth: '380px', lineHeight: 1.5 }}>
          Setting up your portal security & launching Admin Dashboard...
        </p>
      </div>
    );
  }

  // Restaurant Admin View Render
  if (view === 'admin-login') {
    if (loading) {
      return (
        <div style={{
          minHeight: '100vh', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', background: '#F6F7F8',
          color: '#171A1F', fontFamily: "'Inter', sans-serif", fontWeight: 700
        }}>
          <div style={{
            width: '44px', height: '44px', border: '3.5px solid rgba(223,186,103,0.2)',
            borderTopColor: '#DFBA67', borderRadius: '50%', marginBottom: '16px',
            animation: 'spin 0.8s linear infinite'
          }} />
          <span style={{ fontSize: '0.92rem' }}>🔑 Verifying Portal Security...</span>
        </div>
      );
    }
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F6F7F8', color: '#667085', fontWeight: 700, fontSize: '0.9rem' }}>Loading Sign In...</div>}>
          <AdminLogin
            restaurantName={info?.name}
            targetSlug={getSlugFromUrl() || (info && info.slug) || ''}
            onLoginSuccess={handleAdminLoginSuccess}
            onCancel={() => {
              const targetSlug = getSlugFromUrl() || (info && info.slug) || '';
              setView('menu');
              window.history.pushState({}, '', targetSlug ? `/${targetSlug}` : '/');
              loadMenuData(targetSlug);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (view === 'admin-setup') {
    const activeAdminSlug = adminSlug || getSlugFromUrl() || (info && info.slug) || safeStorageGet('touchqr_admin_slug', '', 'local') || '';
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ minHeight: '100vh', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div style={{ width: '36px', height: '36px', border: '3px solid #E6E8EB', borderTopColor: '#167A55', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} /></div>}>
          <OnboardingSetup
            token={adminToken}
            restaurantInfo={info}
            setRestaurantInfo={setInfo}
            onComplete={() => {
              safeStorageSet('touchqr_onboarding_completed', 'true', 'local');
              setInfo(prev => prev ? { ...prev, onboarding_completed: true } : { onboarding_completed: true });
              setView('admin-dashboard');
              window.history.pushState({}, '', activeAdminSlug ? `/${activeAdminSlug}/admin` : '/admin');
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (view === 'admin-dashboard') {
    const activeAdminSlug = adminSlug || (info && info.slug) || getSlugFromUrl() || safeStorageGet('touchqr_admin_slug', '', 'local') || '';
    return (
      <ErrorBoundary>
        <Suspense fallback={
          <div style={{
            minHeight: '100vh', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', background: '#F6F7F8',
            color: '#171A1F', fontWeight: 700
          }}>
            <div style={{
              width: '36px', height: '36px', border: '3px solid #E6E8EB',
              borderTopColor: '#167A55', borderRadius: '50%', marginBottom: '12px',
              animation: 'spin 0.8s linear infinite'
            }} />
            <span style={{ fontSize: '0.88rem', color: '#667085' }}>Loading Admin Dashboard...</span>
          </div>
        }>
          <AdminDashboard
            token={adminToken}
            username={adminUsername}
            slug={activeAdminSlug}
            isImpersonating={isImpersonating}
            impersonatedRestoName={impersonatedRestoName}
            onExitImpersonation={handleExitImpersonation}
            onLogout={handleAdminLogout}
            onTokenUpdated={(newToken, newUser) => {
              if (newToken) {
                safeStorageSet('touchqr_admin_token', newToken, 'local');
                adminTokenRef.current = newToken;
                setAdminToken(newToken);
              }
              if (newUser) {
                safeStorageSet('touchqr_admin_user', newUser, 'local');
                setAdminUsername(newUser);
              }
            }}
            onReturnToMenu={(tenantSlug) => {
              const targetSlug = tenantSlug || activeAdminSlug || (info && info.slug) || getSlugFromUrl() || '';
              setView('menu');
              window.history.pushState({}, '', targetSlug ? `/${targetSlug}` : '/');
              loadMenuData(targetSlug, true);
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Handle Suspended Restaurant Subscription Page
  if (info && info.active === false) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'var(--header-gradient, #0A2315)',
        color: '#FFFFFF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        textAlign: 'center'
      }}>
        <div style={{
          maxWidth: '420px',
          background: 'var(--theme-modal-bg, #FFFFFF)',
          color: 'var(--text-dark, #1C1917)',
          borderRadius: '24px',
          padding: '36px 24px',
          border: '2px solid var(--gold-bright, #D4AF37)',
          boxShadow: '0 20px 50px rgba(0,0,0,0.5)'
        }}>
          <div style={{
            width: '60px',
            height: '60px',
            borderRadius: '50%',
            background: '#FEE2E2',
            color: '#DC2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px'
          }}>
            <ShieldAlert size={32} />
          </div>

          <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: 'var(--primary-emerald, #0A2315)', marginBottom: '8px' }}>
            {info.name}
          </h2>
          <div style={{
            background: '#FEE2E2',
            color: '#DC2626',
            padding: '6px 16px',
            borderRadius: '9999px',
            fontSize: '0.8rem',
            fontWeight: 800,
            display: 'inline-block',
            marginBottom: '16px'
          }}>
            SUBSCRIPTION SUSPENDED
          </div>

          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted, #666157)', marginBottom: '24px', lineHeight: 1.4 }}>
            The Digital Menu service for this business is currently suspended or past subscription renewal. Please contact business administration.
          </p>

          <a
            href={`tel:${info.phone || ''}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              background: 'var(--theme-btn-gradient, #0A2315)',
              color: 'var(--theme-btn-text, #DFBA67)',
              padding: '12px 24px',
              borderRadius: '9999px',
              fontWeight: 800,
              textDecoration: 'none',
              fontSize: '0.9rem'
            }}
          >
            <Phone size={16} /> Contact Business Management
          </a>
        </div>
      </div>
    );
  }

  // Customer Digital Menu Render (Clean public view — NO admin controls)
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', position: 'relative' }}>

      {/* 📶 Offline / Network Status Banner */}
      {!isOnline && (
        <div style={{
          background: 'linear-gradient(135deg, #334155 0%, #1E293B 100%)',
          color: '#F8FAFC',
          padding: '8px 14px',
          borderBottom: '1.5px solid #64748B',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.76rem',
          fontWeight: 800,
          position: 'sticky',
          top: 0,
          zIndex: 4000,
          boxShadow: '0 4px 12px rgba(0,0,0,0.25)'
        }}>
          <span>📶</span>
          <span>{lang === 'hi' ? 'ऑफ़लाइन मोड • सहेजा गया मेनू प्रदर्शित हो रहा है' : 'Offline Mode • Showing saved digital menu'}</span>
        </div>
      )}

      {/* Customer Header */}
      <CustomerHeader
        info={info}
        lang={lang}
        tableNum={effectiveTableNum}
        spaceType={currentSpaceType}
        spaceLabel={getDynamicSpaceLabel()}
        onToggleLang={() => {
          triggerHaptic('light');
          setLang(lang === 'en' ? 'hi' : 'en');
        }}
        onOpenInfoModal={() => {
          triggerHaptic('light');
          setShowInfoModal(true);
        }}
        onCallStaff={!isCurrentSpacePaused && !(currentTableNum && info && !isTableValid) && isFlagEnabled(info?.permissions?.seat_assistance_enabled, true) && isFlagEnabled(info?.seat_assistance_enabled, true) ? () => setShowServiceModal(true) : null}
        onOpenReviewModal={handleRateUsClick}
      />

      {/* Compact Room Stay Bill Trigger (Full Wi-Fi & Stay Info lives in Info Modal) */}
      {isHotelVenue && !isCounterSpace && effectiveTableNum && (currentTableToken || initialSpaceInfo.token) && (
        <div style={{
          maxWidth: '776px',
          width: 'calc(100% - 24px)',
          margin: '8px auto 0',
          display: 'flex',
          justifyContent: 'flex-end',
          boxSizing: 'border-box'
        }}>
          <button
            type="button"
            onClick={async () => {
              setShowRoomFolioModal(true);
              setRoomFolioLoading(true);
              setRoomFolioError('');
              try {
                const tok = currentTableToken || initialSpaceInfo.token || '';
                const params = new URLSearchParams({
                  slug: info?.slug || '',
                  table_number: String(effectiveTableNum),
                  space_type: currentSpaceType || 'room',
                  tkn: tok
                });
                const res = await fetch(`/api/hotel/room-folio?${params.toString()}`);
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data?.message || 'Could not load room bill');
                setRoomFolioData(data);
              } catch (e) {
                setRoomFolioError(e?.message || 'Could not load room bill');
              } finally {
                setRoomFolioLoading(false);
              }
            }}
            style={{
              padding: '5px 12px',
              borderRadius: '999px',
              border: '1px solid #93C5FD',
              background: '#1D4ED8',
              color: '#FFFFFF',
              fontSize: '0.72rem',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            🧾 {lang === 'hi' ? 'कमरे का बिल' : 'Stay Bill'}
          </button>
        </div>
      )}

      {/* Inactive / Paused Space Customer Banner */}
      {isCurrentSpacePaused && (
        <div style={{
          background: '#FFFBEB',
          border: '1px solid #FCD34D',
          borderRadius: '14px',
          padding: '10px 14px',
          maxWidth: '776px',
          width: 'calc(100% - 24px)',
          margin: '10px auto 2px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          color: '#92400E',
          boxShadow: '0 2px 8px rgba(245, 158, 11, 0.14)',
          animation: 'tqCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          <span style={{ fontSize: '1.3rem', flexShrink: 0 }}>⏸️</span>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: '0.86rem', color: '#92400E', overflowWrap: 'break-word' }}>
              {lang === 'hi'
                ? `${getDynamicSpaceLabel() || 'यह स्थान'} अस्थायी रूप से रोका गया है`
                : `${getDynamicSpaceLabel() || 'This space'} is temporarily paused`}
            </strong>
            <span style={{ fontSize: '0.75rem', color: '#B45309', display: 'block', marginTop: '2px', lineHeight: 1.35 }}>
              {lang === 'hi'
                ? 'इस स्थान के लिए डिजिटल ऑर्डरिंग अभी बंद है। कृपया स्टाफ से संपर्क करें।'
                : 'Digital ordering is offline for this space. Please contact staff for assistance.'}
            </span>
          </div>
        </div>
      )}

      {info?.accepting_orders === false && (
        <div style={{
          background: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
          border: '1px solid rgba(245, 158, 11, 0.45)',
          borderRadius: '14px',
          padding: '12px 16px',
          maxWidth: '900px',
          width: 'calc(100% - 24px)',
          margin: '10px auto 2px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          color: '#92400E',
          boxShadow: '0 2px 8px rgba(245, 158, 11, 0.14)',
          animation: 'tqCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          <span style={{ fontSize: '1.3rem', flexShrink: 0 }}>⏸️</span>
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: 'block', fontSize: '0.86rem', color: '#92400E', overflowWrap: 'break-word' }}>
              {lang === 'hi'
                ? 'स्टोर अस्थायी रूप से रोका गया है'
                : 'Store is temporarily paused'}
            </strong>
            <span style={{ fontSize: '0.75rem', color: '#B45309', display: 'block', marginTop: '2px', lineHeight: 1.35 }}>
              {lang === 'hi'
                ? 'अभी नए QR ऑर्डर स्वीकार नहीं किए जा रहे हैं। कृपया स्टाफ से संपर्क करें।'
                : 'New QR orders are temporarily paused. Please contact staff for assistance.'}
            </span>
          </div>
        </div>
      )}

      {/* Live Customer Order Tracker Banner */}
      {activeOrderTrack && (isCounterSpace || (info?.direct_ordering_enabled !== false && info?.direct_ordering_enabled !== 0)) && (() => {
        const statusRaw = String(activeOrderTrack.status || '').toLowerCase();
        const trackRoundsArr = Array.isArray(activeOrderTrack.session_summary?.rounds)
          ? activeOrderTrack.session_summary.rounds
          : (Array.isArray(activeOrderTrack.rounds) ? activeOrderTrack.rounds : []);
        const getRoundStatusMeta = (rObj, idx = 0) => {
          const roundNum = rObj?.round_number || (idx + 1);
          const raw = String(rObj?.status || 'pending').toLowerCase();
          const rDone = raw === 'completed';
          const rCancelled = raw === 'cancelled' || raw === 'rejected';
          const rServed = raw === 'served';
          const rPrepared = !rDone && !rCancelled && !rServed && (
            raw === 'ready' ||
            rObj?.kitchen_prepared === 1 ||
            rObj?.kitchen_prepared === '1' ||
            rObj?.kitchen_prepared === true
          );
          const rPreparing = !rDone && !rCancelled && !rServed && !rPrepared && (
            raw === 'accepted' || raw === 'kitchen' || raw === 'preparing'
          );
          const shortLabel = rDone
            ? (lang === 'hi' ? 'पूर्ण' : 'Completed')
            : rCancelled
              ? (lang === 'hi' ? 'रद्द' : 'Cancelled')
              : rServed
                ? (lang === 'hi' ? 'सर्व ✓' : 'Served ✓')
                : rPrepared
                  ? (lang === 'hi' ? 'तैयार 🛎️' : 'Ready 🛎️')
                  : rPreparing
                    ? (lang === 'hi' ? 'बन रहा है 👨‍🍳' : 'Preparing 👨‍🍳')
                    : (lang === 'hi' ? 'प्रतीक्षा 🟡' : 'Pending 🟡');
          const modalBg = rCancelled ? '#FEF2F2' : (rDone || rServed) ? '#ECFDF5' : rPrepared ? '#DCFCE7' : rPreparing ? '#EFF6FF' : '#FFFBEB';
          const modalColor = rCancelled ? '#B91C1C' : (rDone || rServed) ? '#047857' : rPrepared ? '#15803D' : rPreparing ? '#1D4ED8' : '#B45309';
          const modalBorder = rCancelled ? '#FECACA' : (rDone || rServed) ? '#A7F3D0' : rPrepared ? '#86EFAC' : rPreparing ? '#BFDBFE' : '#FDE68A';
          const pillBg = rCancelled ? 'rgba(248, 113, 113, 0.22)' : (rDone || rServed || rPrepared) ? 'rgba(74, 222, 128, 0.22)' : rPreparing ? 'rgba(56, 189, 248, 0.22)' : 'rgba(251, 191, 36, 0.22)';
          const pillBorder = rCancelled ? 'rgba(248, 113, 113, 0.45)' : (rDone || rServed || rPrepared) ? 'rgba(74, 222, 128, 0.45)' : rPreparing ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 191, 36, 0.45)';
          return { roundNum, raw, rDone, rCancelled, rServed, rPrepared, rPreparing, shortLabel, modalBg, modalColor, modalBorder, pillBg, pillBorder };
        };
        const roundMetas = trackRoundsArr.map((r, i) => getRoundStatusMeta(r, i));
        const latestRoundObj = trackRoundsArr.length > 0 ? trackRoundsArr[trackRoundsArr.length - 1] : null;
        const effectiveStatusRaw = String((latestRoundObj?.status || statusRaw || '')).toLowerCase();
        const hasRoundPrepared = trackRoundsArr.some(r =>
          (r.kitchen_prepared === 1 || r.kitchen_prepared === '1' || r.kitchen_prepared === true) &&
          !['served', 'completed', 'cancelled', 'rejected'].includes(String(r.status || '').toLowerCase())
        );
        const isCompleted = statusRaw === 'completed' || (effectiveStatusRaw === 'completed' && trackRoundsArr.length > 0 && trackRoundsArr.every(r => String(r.status || '').toLowerCase() === 'completed'));
        const isCancelled = statusRaw === 'cancelled' || statusRaw === 'rejected';
        const isServed = trackRoundsArr.length > 0
          ? (roundMetas.some(m => m.rServed) && roundMetas.every(m => m.rServed || m.rDone || m.rCancelled))
          : (effectiveStatusRaw === 'served');
        const isPrepared = trackRoundsArr.length > 0
          ? Boolean(
            effectiveStatusRaw === 'ready' ||
            latestRoundObj?.kitchen_prepared === 1 ||
            latestRoundObj?.kitchen_prepared === '1' ||
            latestRoundObj?.kitchen_prepared === true ||
            hasRoundPrepared
          )
          : Boolean(
            activeOrderTrack.kitchen_prepared === 1 ||
            activeOrderTrack.kitchen_prepared === '1' ||
            activeOrderTrack.kitchen_prepared === true ||
            statusRaw === 'ready'
          );
        const isPreparing = trackRoundsArr.length > 0
          ? (!isServed && !isPrepared && (effectiveStatusRaw === 'accepted' || effectiveStatusRaw === 'kitchen' || effectiveStatusRaw === 'preparing' || roundMetas.some(m => m.rPreparing)))
          : (effectiveStatusRaw === 'accepted' || effectiveStatusRaw === 'kitchen' || effectiveStatusRaw === 'preparing');
        const isActiveCooking = trackRoundsArr.length > 0
          ? (!isCompleted && !isCancelled && roundMetas.some(m => !m.rDone && !m.rCancelled && !m.rServed))
          : (!isCompleted && !isCancelled && !isServed);

        const bizType = String(info?.business_type || '').toLowerCase();
        const trackSpaceType = String(activeOrderTrack.space_type || currentSpaceType || '').trim().toLowerCase();
        const spaceStr = String(activeOrderTrack.table_number || '').toLowerCase();
        const isExplicitCounter = trackSpaceType === 'counter' || spaceStr.includes('counter');
        const isExplicitCinema = !isExplicitCounter && (trackSpaceType === 'cinema_seat' || trackSpaceType === 'cinema' || spaceStr.includes('screen') || spaceStr.includes('seat'));
        const isExplicitRoom = !isExplicitCounter && !isExplicitCinema && (trackSpaceType === 'room' || spaceStr.includes('room'));
        const isExplicitNonCounterSpace = ['table', 'cabin', 'vip', 'room', 'cinema_seat', 'cinema'].includes(trackSpaceType) ||
          spaceStr.includes('table') || spaceStr.includes('cabin') || spaceStr.includes('vip');
        const isCounter = isExplicitCounter || (!trackSpaceType && !isExplicitNonCounterSpace && ['bakery_confectionery', 'sweet_shop', 'fast_food_qsr', 'cloud_kitchen', 'food_truck'].includes(bizType));
        const isCinema = !isCounter && (isExplicitCinema || (!trackSpaceType && !isExplicitNonCounterSpace && bizType === 'cinema_theatre'));
        const isRoom = !isCounter && !isCinema && (isExplicitRoom || (!trackSpaceType && !isExplicitNonCounterSpace && bizType === 'hotel_resort'));

        const stepIdx = isCancelled ? -1 : (isCompleted || isServed) ? 3 : isPrepared ? 2 : isPreparing ? 1 : 0;
        const dotColor = isCancelled ? '#F87171' : (isCompleted || isServed || isPrepared) ? '#4ADE80' : isPreparing ? '#38BDF8' : '#FBBF24';
        const timerText = autoKillSeconds
          ? ` (${lang === 'hi' ? 'बंद होगा' : 'Closes in'} ${autoKillSeconds >= 60 ? `${Math.floor(autoKillSeconds / 60)}m ${autoKillSeconds % 60}s` : `${autoKillSeconds}s`})`
          : '';

        const rejectReasonText = (isCancelled && activeOrderTrack.rejection_reason)
          ? String(activeOrderTrack.rejection_reason).trim()
          : '';
        const readyRoundNums = roundMetas.filter(m => m.rPrepared).map(m => m.roundNum);
        const pendingOrPrepRounds = roundMetas.filter(m => !m.rPrepared && !m.rServed && !m.rDone && !m.rCancelled);
        const hasMixedReadyAndCooking = roundMetas.length > 1 && readyRoundNums.length > 0 && pendingOrPrepRounds.length > 0;
        const statusLabel = isCompleted
          ? (lang === 'hi' ? `ऑर्डर पूर्ण और भुगतान सफल 🏁${timerText}` : `Order Completed & Paid 🏁${timerText}`)
          : isCancelled
            ? (lang === 'hi'
              ? `ऑर्डर रद्द किया गया 🔴${rejectReasonText ? ` — ${rejectReasonText}` : ''}${timerText}`
              : `Order Cancelled 🔴${rejectReasonText ? ` — ${rejectReasonText}` : ''}${timerText}`)
            : hasMixedReadyAndCooking
              ? (lang === 'hi'
                ? `राउंड ${readyRoundNums.join(', ')} तैयार 🛎️ • राउंड ${pendingOrPrepRounds.map(m => m.roundNum).join(', ')} ${pendingOrPrepRounds.some(m => m.rPreparing) ? 'बन रहा है 👨‍🍳' : 'प्रतीक्षा में 🟡'}`
                : `Round ${readyRoundNums.join(', ')} Ready 🛎️ • Round ${pendingOrPrepRounds.map(m => m.roundNum).join(', ')} ${pendingOrPrepRounds.some(m => m.rPreparing) ? 'Preparing 👨‍🍳' : 'Pending 🟡'}`)
              : isServed
                ? (isCinema ? (lang === 'hi' ? 'सीट पर ऑर्डर सर्व किया गया 🎬' : 'Delivered to Seat 🎬 Enjoy!')
                  : isRoom ? (lang === 'hi' ? 'रूम में ऑर्डर डिलीवर हो गया 🏨' : 'Delivered to Room 🏨 Enjoy!')
                    : isCounter ? (lang === 'hi' ? 'काउंटर पर ऑर्डर दिया गया 🧾' : 'Handed Over at Counter 🧾')
                      : (lang === 'hi' ? 'टेबल पर ऑर्डर सर्व हो गया 🍽️' : 'Served to Table 🍽️ Enjoy!'))
                : isPrepared
                  ? (isCinema ? (lang === 'hi' ? 'ऑर्डर तैयार है! सीट पर आ रहा है 🎬' : 'Order Ready! Staff bringing to seat 🎬')
                    : isRoom ? (lang === 'hi' ? 'ऑर्डर तैयार है! रूम में आ रहा है 🏨' : 'Order Ready! Delivering to room 🏨')
                      : isCounter ? (lang === 'hi' ? 'ऑर्डर तैयार है! काउंटर से लें ⚡' : 'Order Ready! Pickup at counter ⚡')
                        : (lang === 'hi' ? 'ऑर्डर तैयार है! टेबल पर आ रहा है 🛎️' : 'Order Ready! Staff bringing to table 🛎️'))
                  : isPreparing
                    ? ((String(activeOrderTrack?.delivery_slot || '').toLowerCase() === 'interval' && Number(activeOrderTrack?.interval_batch_fired) !== 1 && Number(activeOrderTrack?.sent_to_kds) !== 1)
                      ? (lang === 'hi' ? 'स्वीकृत — इंटरवल बैच के लिए होल्ड ⏸️' : 'Accepted — Held for Interval ⏸️')
                      : (lang === 'hi' ? 'ऑर्डर स्वीकार — तैयार हो रहा है 👨‍🍳' : 'Accepted — Preparing Now 👨‍🍳'))
                    : String(activeOrderTrack?.payment_status || '').toLowerCase() === 'awaiting_pg'
                      ? (lang === 'hi' ? 'ऑनलाइन भुगतान लंबित — पूरा करें 💳' : 'Online Payment Pending 💳')
                      : effectiveStatusRaw === 'pending'
                        ? (lang === 'hi' ? 'स्वीकृति की प्रतीक्षा में 🟡' : 'Pending Acceptance 🟡')
                        : (lang === 'hi' ? 'ऑर्डर प्राप्त हुआ 🟢' : 'Order Received 🟢');

        const handleEndTrackingSession = () => {
          const isAwaitingPgOnly = String(activeOrderTrack?.payment_status || '').toLowerCase() === 'awaiting_pg';
          if (isActiveCooking && !isAwaitingPgOnly) {
            const msg = lang === 'hi'
              ? 'आपका ऑर्डर अभी चल रहा है। क्या आप वाकई लाइव ट्रैकिंग बंद करना चाहते हैं?'
              : 'Your order is still active. Are you sure you want to end live tracking?';
            if (!window.confirm(msg)) return;
          }
          triggerHaptic('light');
          const currentSlug = String(getSlugFromUrl() || (info && info.slug) || '').trim().toLowerCase();
          const nextCinId = activeOrderTrack?.id
            ? advanceCinemaOrderQueueOnEnd(
              activeOrderTrack.id,
              activeOrderTrack.table_number || effectiveTableNum || currentTableNum,
              activeOrderTrack.space_type || currentSpaceType,
              currentSlug
            )
            : null;
          if (activeOrderTrack?.id) {
            localStorage.removeItem(`touchqr_order_completed_time_${activeOrderTrack.id}`);
            try {
              sessionStorage.removeItem(`tq_track_${activeOrderTrack.id}`);
              localStorage.removeItem(`tq_track_${activeOrderTrack.id}`);
              sessionStorage.removeItem(`tq_obs_${activeOrderTrack.id}`);
              localStorage.removeItem(`tq_obs_${activeOrderTrack.id}`);
            } catch { }
          }
          if (nextCinId) {
            setPgReturnNotice('');
            setActiveOrderId(nextCinId);
            setActiveOrderTrack(null);
            setAutoKillSeconds(null);
            return;
          }
          try {
            if (currentSlug) {
              sessionStorage.removeItem(`tq_active_tracking_token_${currentSlug}`);
              sessionStorage.removeItem(`tq_active_observer_token_${currentSlug}`);
            }
            sessionStorage.removeItem('tq_active_tracking_token');
            sessionStorage.removeItem('tq_active_observer_token');
          } catch { }
          const scopedKey = getOrderStorageKey(activeOrderTrack?.table_number, activeOrderTrack?.space_type || currentSpaceType);
          if (scopedKey) localStorage.removeItem(scopedKey);
          setPgReturnNotice('');
          setActiveOrderId(null);
          setActiveOrderTrack(null);
          setAutoKillSeconds(null);
          setShowRunningOrderModal(false);
          if (isAwaitingPgOnly) {
            return;
          }
          setCurrentTableNum('');
          setSessionExpired(true);
          setCartItems([]);
          setShowCartDrawer(false);
          window.history.replaceState({}, '', buildCleanTenantUrl());
        };

        const consolidatedSummary = activeOrderTrack.session_summary || activeOrderTrack.bill_summary || (Array.isArray(activeOrderTrack.rounds) ? activeOrderTrack : null);
        const trackRounds = Array.isArray(consolidatedSummary?.rounds) && consolidatedSummary.rounds.length > 1
          ? consolidatedSummary.rounds
          : [];
        let trackParsedItems = [];
        try {
          const rawSummaryItems = consolidatedSummary?.items || activeOrderTrack.items;
          trackParsedItems = typeof rawSummaryItems === 'string'
            ? JSON.parse(rawSummaryItems)
            : (Array.isArray(rawSummaryItems) ? rawSummaryItems : []);
        } catch {
          trackParsedItems = [];
        }
        const trackCurrency = getCurrencySymbol(info?.currency_symbol);
        const trackSubtotal = Number(consolidatedSummary?.subtotal_amount ?? activeOrderTrack.subtotal_amount ?? 0);
        const trackTax = Number(consolidatedSummary?.tax_amount ?? activeOrderTrack.tax_amount ?? 0);
        const trackGrandTotal = Number(consolidatedSummary?.grand_total_amount ?? activeOrderTrack.grand_total_amount ?? activeOrderTrack.total_amount ?? 0);
        const trackNotes = activeOrderTrack.notes ? String(activeOrderTrack.notes).trim() : '';

        const renderTrackItemRow = (it, idx, showDivider, compact = false) => {
          const qty = Number(it.quantity) || 1;
          const name = it.name || it.dish_name || 'Item';
          const portion = it.portion && it.portion !== 'Regular' ? ` (${it.portion})` : '';
          const mods = Array.isArray(it.modifiers) && it.modifiers.length > 0
            ? ` + ${it.modifiers.map(m => m.name || m).join(', ')}`
            : '';
          const linePrice = Number(it.price || 0) * qty;
          return (
            <div key={idx} style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '10px',
              ...(compact
                ? { paddingTop: '4px', borderTop: showDivider ? '1px dashed var(--border-light, #E2E8F0)' : 'none' }
                : { paddingBottom: '8px', borderBottom: showDivider ? '1px dashed var(--border-light, #E2E8F0)' : 'none' })
            }}>
              <div style={{ fontSize: compact ? '0.82rem' : '0.84rem', fontWeight: 700, color: 'var(--text-dark, #0F172A)', lineHeight: 1.35 }}>
                <span style={{ color: 'var(--primary-emerald, #047857)', fontWeight: 900 }}>{qty}×</span> {name}{portion}
                {mods && <div style={{ fontSize: compact ? '0.72rem' : '0.74rem', color: 'var(--text-muted, #64748B)', fontWeight: 600 }}>{mods}</div>}
              </div>
              <div style={{ fontSize: compact ? '0.82rem' : '0.84rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)', whiteSpace: 'nowrap' }}>
                {trackCurrency}{formatPriceNumber(linePrice)}
              </div>
            </div>
          );
        };

        return (
          <>
            <div style={{
              background: 'var(--header-gradient, linear-gradient(135deg, #0A2315 0%, #143A24 100%))',
              color: '#FFFFFF',
              padding: '9px 14px 10px',
              borderBottom: '1px solid rgba(255, 255, 255, 0.16)',
              boxShadow: '0 4px 14px rgba(0, 0, 0, 0.18)',
              animation: 'tqCardIn 0.24s cubic-bezier(0.16, 1, 0.3, 1)'
            }}>
              <div style={{
                maxWidth: '800px',
                margin: '0 auto',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, flex: '1 1 200px' }}>
                  <span
                    className={(!isCompleted && !isCancelled) ? 'tq-live-beacon' : undefined}
                    style={{
                      '--beacon-color': dotColor,
                      position: 'relative',
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      background: dotColor,
                      boxShadow: `0 0 0 3px rgba(255,255,255,0.14)`,
                      flexShrink: 0
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ fontSize: '0.84rem', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span>
                        {(activeOrderTrack.token_display || activeOrderTrack.token_number)
                          ? `${lang === 'hi' ? 'टोकन' : 'Token'} ${activeOrderTrack.token_display || `TK-${String(activeOrderTrack.token_number).padStart(2, '0')}`}`
                          : formatCustomerLocation(activeOrderTrack.table_number, activeOrderTrack.space_type || currentSpaceType)}
                      </span>
                      {formatOrderLabel(activeOrderTrack, lang) && (
                        <span style={{ fontSize: '0.68rem', background: 'rgba(255,255,255,0.18)', padding: '1px 7px', borderRadius: '9999px', fontWeight: 900 }}>
                          {formatOrderLabel(activeOrderTrack, lang)}
                        </span>
                      )}
                      {activeOrderTrack.round_number && Number(activeOrderTrack.round_number) > 1 && (
                        <span style={{ fontSize: '0.68rem', background: 'rgba(255,255,255,0.16)', padding: '1px 7px', borderRadius: '9999px', fontWeight: 800 }}>
                          {lang === 'hi' ? `राउंड ${activeOrderTrack.round_number}` : `Round ${activeOrderTrack.round_number}`}
                        </span>
                      )}
                      {(String(activeOrderTrack.payment_status || '').toLowerCase() === 'paid' || activeOrderTrack.is_settled === 1 || activeOrderTrack.is_settled === '1' || activeOrderTrack.is_settled === true) && (
                        <span style={{ fontSize: '0.64rem', background: 'rgba(22, 163, 74, 0.85)', color: '#FFFFFF', padding: '1px 7px', borderRadius: '9999px', fontWeight: 900 }}>
                          ✓ {lang === 'hi' ? 'भुगतान सफल' : 'PAID'}
                        </span>
                      )}
                    </strong>
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.88)', fontWeight: 700, display: 'block', overflowWrap: 'break-word', marginTop: '1px' }}>
                      {statusLabel}
                    </span>
                    {roundMetas.length > 1 && !isCompleted && !isCancelled && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginTop: '5px' }}>
                        {roundMetas.map((rm, rmIdx) => (
                          <span
                            key={`banner-round-${rm.roundNum}-${rmIdx}`}
                            style={{
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              color: '#FFFFFF',
                              background: rm.pillBg,
                              border: `1px solid ${rm.pillBorder}`,
                              padding: '1px 7px',
                              borderRadius: '9999px',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {`R${rm.roundNum}: ${rm.shortLabel}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="tq-tap"
                    onClick={() => { triggerHaptic('light'); setShowRunningOrderModal(true); }}
                    style={{
                      background: '#FFFFFF',
                      color: '#0F172A',
                      border: 'none',
                      padding: '6px 12px',
                      borderRadius: 'var(--radius-pill)',
                      fontSize: '0.74rem',
                      fontWeight: 900,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      boxShadow: '0 2px 6px rgba(0, 0, 0, 0.16)'
                    }}
                  >
                    🧾 {lang === 'hi' ? 'मेरा ऑर्डर' : 'View Order'}
                  </button>
                  <button
                    type="button"
                    className="tq-tap"
                    onClick={handleEndTrackingSession}
                    aria-label={isActiveCooking ? (lang === 'hi' ? 'सेशन बंद करें' : 'End Session') : (lang === 'hi' ? 'हटाएं' : 'Dismiss')}
                    title={isActiveCooking ? (lang === 'hi' ? 'लाइव ट्रैकिंग बंद करें' : 'End Live Tracking') : (lang === 'hi' ? 'हटाएं' : 'Dismiss')}
                    style={{
                      background: 'rgba(255, 255, 255, 0.14)',
                      color: '#FFFFFF',
                      border: '1px solid rgba(255, 255, 255, 0.28)',
                      width: '28px',
                      height: '28px',
                      borderRadius: '9999px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {stepIdx >= 0 && (
                <div style={{ maxWidth: '800px', margin: '8px auto 0', display: 'flex', gap: '5px' }} aria-label="Order progress">
                  {[0, 1, 2, 3].map((step) => (
                    <div
                      key={step}
                      style={{
                        flex: 1,
                        height: '4px',
                        borderRadius: '9999px',
                        background: step <= stepIdx ? dotColor : 'rgba(255, 255, 255, 0.2)',
                        animation: (step === stepIdx && !isCompleted && !isCancelled) ? 'tqProgressPulse 1.6s ease-in-out infinite' : undefined,
                        transition: 'background 0.25s ease'
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            {showRunningOrderModal && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={lang === 'hi' ? 'आपका ऑर्डर विवरण' : 'Running Order Summary'}
                onClick={(e) => { if (e.target === e.currentTarget) setShowRunningOrderModal(false); }}
                style={{
                  position: 'fixed',
                  inset: 0,
                  background: 'rgba(15, 23, 42, 0.72)',
                  backdropFilter: 'blur(6px)',
                  WebkitBackdropFilter: 'blur(6px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '16px',
                  zIndex: 10040,
                  animation: 'sheetBackdropFade 0.18s ease-out'
                }}
              >
                <div
                  style={{
                    background: 'var(--theme-modal-bg, #FFFFFF)',
                    color: 'var(--text-dark, #0F172A)',
                    borderRadius: '22px',
                    width: '100%',
                    maxWidth: '430px',
                    maxHeight: '85dvh',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
                    animation: 'tqPopIn 0.22s cubic-bezier(0.34, 1.56, 0.64, 1)'
                  }}
                >
                  <div style={{
                    padding: '16px 18px',
                    borderBottom: '1px solid var(--border-light, #E2E8F0)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px'
                  }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)' }}>
                        🧾 {lang === 'hi' ? 'आपका ऑर्डर विवरण' : 'Running Order Summary'}
                      </h3>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted, #475569)', fontWeight: 700, marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>
                          {(activeOrderTrack.token_display || activeOrderTrack.token_number)
                            ? `${lang === 'hi' ? 'टोकन' : 'Token'} ${activeOrderTrack.token_display || `TK-${String(activeOrderTrack.token_number).padStart(2, '0')}`}`
                            : formatCustomerLocation(activeOrderTrack.table_number, activeOrderTrack.space_type || currentSpaceType)}
                        </span>
                        {formatOrderLabel(activeOrderTrack, lang) && (
                          <span style={{ background: '#ECFDF5', color: '#065F46', padding: '1px 7px', borderRadius: '9999px', fontSize: '0.70rem', fontWeight: 900 }}>
                            {formatOrderLabel(activeOrderTrack, lang)}
                          </span>
                        )}
                        {activeOrderTrack.round_number && Number(activeOrderTrack.round_number) > 1 && (
                          <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '1px 7px', borderRadius: '9999px', fontSize: '0.70rem', fontWeight: 800 }}>
                            {lang === 'hi' ? `राउंड ${activeOrderTrack.round_number}` : `Round ${activeOrderTrack.round_number}`}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRunningOrderModal(false)}
                      aria-label={lang === 'hi' ? 'बंद करें' : 'Close'}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '9999px',
                        border: '1px solid var(--border-light, #E2E8F0)',
                        background: 'var(--bg-secondary, #F8FAFC)',
                        color: 'var(--text-dark, #334155)',
                        fontWeight: 900,
                        cursor: 'pointer'
                      }}
                    >
                      ✕
                    </button>
                  </div>

                  <div style={{ padding: '16px 18px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {(() => {
                      const cinQueueList = isCinema
                        ? readCinemaOrderQueueIds(activeOrderTrack?.table_number || effectiveTableNum || currentTableNum, activeOrderTrack?.space_type || currentSpaceType)
                        : [];
                      if (cinQueueList.length <= 1) return null;
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--text-muted, #475569)' }}>
                            {lang === 'hi' ? 'आपके सीट ऑर्डर:' : 'Your Seat Orders:'}
                          </span>
                          {cinQueueList.map((qId, qIdx) => {
                            const selectedId = String(activeOrderId || activeOrderTrack.id);
                            const isCurrent = String(qId) === selectedId;
                            const isLoadingTarget = isCurrent && String(activeOrderTrack.id) !== String(qId);
                            const qMeta = isCurrent && !isLoadingTarget ? activeOrderTrack : cinQueueMeta[String(qId)];
                            const slotBadge = qMeta?.delivery_slot === 'interval' ? '⏸️ Interval' : (qMeta ? '⚡ Now' : '');
                            return (
                              <button
                                key={qId}
                                type="button"
                                onClick={() => {
                                  setActiveOrderId(String(qId));
                                }}
                                style={{
                                  padding: '3px 9px',
                                  borderRadius: '9999px',
                                  border: isCurrent ? '1px solid #D97706' : '1px solid var(--border-light, #CBD5E1)',
                                  background: isCurrent ? '#FEF3C7' : 'var(--bg-secondary, #F8FAFC)',
                                  color: isCurrent ? '#92400E' : 'var(--text-dark, #334155)',
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  cursor: 'pointer'
                                }}
                              >
                                {isLoadingTarget ? `#${qIdx + 1}…` : `#${qIdx + 1}${slotBadge ? ` · ${slotBadge}` : ''}`}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                    {pgReturnNotice && (
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '12px',
                        background: '#FEF3C7',
                        border: '1px solid #F59E0B',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        color: '#92400E',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px'
                      }}>
                        <span>{pgReturnNotice}</span>
                        <button
                          type="button"
                          onClick={() => setPgReturnNotice('')}
                          style={{ background: 'none', border: 'none', color: '#92400E', fontWeight: 900, cursor: 'pointer' }}
                        >
                          ✕
                        </button>
                      </div>
                    )}
                    <div style={{
                      padding: '10px 12px',
                      borderRadius: '12px',
                      background: isCancelled ? 'var(--alert-error-bg, #FEF2F2)' : 'var(--alert-success-bg, #F0FDF4)',
                      border: `1px solid ${isCancelled ? 'var(--alert-error-border, #FECACA)' : 'var(--alert-success-border, #BBF7D0)'}`,
                      fontSize: '0.80rem',
                      fontWeight: 800,
                      color: isCancelled ? 'var(--alert-error-text, #991B1B)' : 'var(--alert-success-text, #14532D)'
                    }}>
                      {isCinemaVenue && activeOrderId && activeOrderTrack && String(activeOrderTrack.id) !== String(activeOrderId)
                        ? (lang === 'hi' ? 'चयनित ऑर्डर लोड हो रहा है...' : 'Loading selected order details...')
                        : statusLabel}
                    </div>

                    {!(isCinemaVenue && activeOrderId && activeOrderTrack && String(activeOrderTrack.id) !== String(activeOrderId)) && (activeOrderTrack?.delivery_slot === 'interval' || activeOrderTrack?.delivery_code || activeOrderTrack?.runner_name || activeOrderTrack?.runner_flag === 'not_at_seat' || activeOrderTrack?.payment_status === 'awaiting_pg' || activeOrderTrack?.payment_status === 'awaiting_verification' || activeOrderTrack?.payment_status === 'paid') && (
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '12px',
                        background: 'var(--callout-bg, rgba(245, 158, 11, 0.10))',
                        border: '1px solid var(--callout-border, rgba(245, 158, 11, 0.35))',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        fontSize: '0.76rem'
                      }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {activeOrderTrack?.delivery_slot === 'interval' && (
                            <span style={{ fontWeight: 900, color: 'var(--callout-text, #B45309)' }}>
                              {Number(activeOrderTrack?.interval_batch_fired) === 1
                                ? (lang === 'hi' ? '🔥 इंटरवल बैच किचन में शुरू!' : '🔥 Interval Batch Fired in Kitchen!')
                                : (lang === 'hi' ? '⏸️ इंटरवल डिलीवरी शेड्यूल्ड' : '⏸️ Scheduled for Interval Delivery')}
                            </span>
                          )}
                          {activeOrderTrack?.runner_name && (
                            <span style={{ fontWeight: 800, color: 'var(--text-dark, #1E293B)' }}>
                              🏃 {isCinema ? (lang === 'hi' ? 'सीट रनर:' : 'Seat Runner:') : (lang === 'hi' ? 'स्टाफ:' : 'Assigned Staff:')} {activeOrderTrack.runner_name}
                            </span>
                          )}
                          {activeOrderTrack?.runner_flag === 'not_at_seat' && (
                            <span style={{
                              display: 'inline-block',
                              marginTop: '2px',
                              padding: '4px 8px',
                              borderRadius: '8px',
                              background: '#FEF2F2',
                              border: '1px solid #FECACA',
                              color: '#B91C1C',
                              fontSize: '0.72rem',
                              fontWeight: 800
                            }}>
                              ⚠️ {lang === 'hi'
                                ? 'रनर को आप सीट पर नहीं मिले — कृपया अपनी सीट पर रहें या काउंटर से संपर्क करें।'
                                : 'Runner could not find you at your seat — please stay at your seat or check at the counter.'}
                            </span>
                          )}
                          {activeOrderTrack?.payment_status === 'paid' && (
                            <span style={{ fontWeight: 900, color: 'var(--alert-success-text, #167A55)' }}>
                              ✓ {lang === 'hi' ? 'ऑनलाइन / प्रीपेड भुगतान पूर्ण' : 'Prepaid Payment Verified'}
                            </span>
                          )}
                          {(activeOrderTrack?.payment_status === 'awaiting_pg' || activeOrderTrack?.payment_status === 'awaiting_verification') && (
                            <button
                              type="button"
                              onClick={() => {
                                const curSlug = String(getSlugFromUrl() || info?.slug || '').trim().toLowerCase();
                                const trkTok =
                                  sessionStorage.getItem(`tq_track_${activeOrderTrack.id}`) ||
                                  localStorage.getItem(`tq_track_${activeOrderTrack.id}`) ||
                                  (curSlug ? sessionStorage.getItem(`tq_active_tracking_token_${curSlug}`) : '') ||
                                  sessionStorage.getItem('tq_active_tracking_token') ||
                                  '';
                                setShowRunningOrderModal(false);
                                setCinemaPrepaidOrder({
                                  order_id: activeOrderTrack.id,
                                  order_number: activeOrderTrack.order_number,
                                  table_number: activeOrderTrack.table_number,
                                  grand_total_amount: activeOrderTrack.grand_total_amount || activeOrderTrack.total_amount,
                                  delivery_code: activeOrderTrack.delivery_code,
                                  payment_method: activeOrderTrack.payment_method,
                                  payment_status: activeOrderTrack.payment_status,
                                  payment_reference: activeOrderTrack.payment_reference || '',
                                  upi_pay_meta: activeOrderTrack.upi_pay_meta || (info?.upi_id ? {
                                    upi_id: info.upi_id,
                                    upi_payee_name: info.upi_payee_name || info.name || ''
                                  } : null),
                                  tracking_token: trkTok
                                });
                              }}
                              style={{
                                marginTop: '3px',
                                alignSelf: 'flex-start',
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#F59E0B',
                                color: '#090B10',
                                fontWeight: 900,
                                fontSize: '0.72rem',
                                cursor: 'pointer'
                              }}
                            >
                              {(activeOrderTrack?.payment_method === 'phonepe_pg' || activeOrderTrack?.payment_method === 'cashfree_pg')
                                ? (lang === 'hi' ? '💳 भुगतान पूरा करें' : '💳 Complete Online Payment')
                                : (lang === 'hi' ? '📲 UPI QR / UTR दर्ज करें' : '📲 View UPI QR / Submit UTR')}
                            </button>
                          )}
                        </div>
                        {activeOrderTrack?.delivery_code && (
                          <div style={{
                            padding: '4px 10px',
                            borderRadius: '10px',
                            background: '#0F172A',
                            color: '#FBBF24',
                            border: '1px solid rgba(251, 191, 36, 0.4)',
                            fontWeight: 900,
                            letterSpacing: '1.5px',
                            fontSize: '0.82rem'
                          }}>
                            🔑 CODE {activeOrderTrack.delivery_code}
                          </div>
                        )}
                      </div>
                    )}

                    {trackNotes && (
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '12px',
                        background: 'var(--callout-bg, #FFFBEB)',
                        border: '1px solid var(--callout-border, #FDE68A)',
                        fontSize: '0.78rem',
                        color: 'var(--callout-text, #92400E)',
                        fontWeight: 700
                      }}>
                        📝 {lang === 'hi' ? 'किचन नोट:' : 'Kitchen Note:'} {trackNotes}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {trackRounds.length > 1 ? (
                        trackRounds.map((rnd, rIdx) => {
                          const rItems = Array.isArray(rnd.items) ? rnd.items : [];
                          const rMeta = getRoundStatusMeta(rnd, rIdx);
                          return (
                            <div key={rnd.id || rIdx} style={{
                              background: 'var(--bg-secondary, #F8FAFC)',
                              border: '1px solid var(--border-light, #E2E8F0)',
                              borderRadius: '12px',
                              padding: '10px 12px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.72rem', fontWeight: 900, color: 'var(--accent-round-title, #1D4ED8)' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                  <span>{lang === 'hi' ? `राउंड ${rMeta.roundNum}` : `Round ${rMeta.roundNum}`}</span>
                                  <span style={{
                                    background: rMeta.modalBg,
                                    color: rMeta.modalColor,
                                    border: `1px solid ${rMeta.modalBorder}`,
                                    padding: '1px 7px',
                                    borderRadius: '9999px',
                                    fontSize: '0.66rem',
                                    fontWeight: 800,
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {rMeta.shortLabel}
                                  </span>
                                </div>
                                <span style={{ color: 'var(--text-muted, #475569)', fontWeight: 700 }}>{trackCurrency}{formatPriceNumber(rnd.grand_total_amount || 0)}</span>
                              </div>
                              {rnd.notes && String(rnd.notes).trim() && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--callout-text, #92400E)', fontWeight: 700 }}>
                                  📝 {String(rnd.notes).trim()}
                                </div>
                              )}
                              {rItems.map((it, idx) => renderTrackItemRow(it, idx, idx > 0, true))}
                            </div>
                          );
                        })
                      ) : trackParsedItems.map((it, idx) => renderTrackItemRow(it, idx, idx < trackParsedItems.length - 1, false))}
                    </div>

                    <div style={{
                      background: 'var(--bg-secondary, #F8FAFC)',
                      borderRadius: '14px',
                      border: '1px solid var(--border-light, #E2E8F0)',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px'
                    }}>
                      {trackTax > 0 && trackSubtotal > 0 && (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted, #475569)', fontWeight: 600 }}>
                            <span>{lang === 'hi' ? 'सबटोटल' : 'Subtotal'}</span>
                            <span>{trackCurrency}{formatPriceNumber(trackSubtotal)}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--text-muted, #475569)', fontWeight: 600 }}>
                            <span>{lang === 'hi' ? 'टैक्स / GST' : 'Taxes & GST'}</span>
                            <span>{trackCurrency}{formatPriceNumber(trackTax)}</span>
                          </div>
                        </>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.96rem', fontWeight: 900, color: 'var(--text-dark, #0F172A)', paddingTop: trackTax > 0 ? '4px' : 0 }}>
                        <span>{lang === 'hi' ? 'कुल राशि' : 'Running Total'}</span>
                        <span>{trackCurrency}{formatPriceNumber(trackGrandTotal)}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ padding: '14px 18px calc(14px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid var(--border-light, #E2E8F0)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <button
                      type="button"
                      className="tq-tap"
                      onClick={() => setShowRunningOrderModal(false)}
                      style={{
                        width: '100%',
                        padding: '11px',
                        borderRadius: 'var(--radius-pill)',
                        border: 'none',
                        background: 'var(--theme-btn-gradient, #0F172A)',
                        color: 'var(--theme-btn-text, #FFFFFF)',
                        fontSize: '0.88rem',
                        fontWeight: 900,
                        cursor: 'pointer'
                      }}
                    >
                      {lang === 'hi' ? 'ठीक है' : 'Done'}
                    </button>
                    <button
                      type="button"
                      onClick={handleEndTrackingSession}
                      style={{
                        width: '100%',
                        padding: '8px',
                        borderRadius: 'var(--radius-pill)',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--danger-text, #DC2626)',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      {isActiveCooking
                        ? (lang === 'hi' ? 'लाइव ट्रैकिंग सेशन बंद करें' : 'End Live Tracking Session')
                        : (lang === 'hi' ? 'ट्रैकिंग हटाएं' : 'Dismiss Order Tracker')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        );
      })()}

      {/* Polite Post-Bill Completed Banner */}
      {!activeOrderTrack && !sessionExpired && lastCompletedBill && (() => {
        const summary = lastCompletedBill.bill_summary || lastCompletedBill;
        const sym = getCurrencySymbol(
          summary.currency_symbol !== undefined && summary.currency_symbol !== null
            ? summary.currency_symbol
            : info?.currency_symbol
        );
        const totalPaid = Number(summary.grand_total_amount) > 0
          ? Number(summary.grand_total_amount)
          : (Number(lastCompletedBill.total_amount) || 0);
        const spaceTxt = lastCompletedBill.spaceLabelSnapshot || getDynamicSpaceLabel(lastCompletedBill.table_number) || '';

        return (
          <div style={{
            background: 'var(--theme-btn-gradient, #167A55)',
            color: '#FFFFFF',
            padding: '10px 14px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.2)',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.16)',
            animation: 'tqCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{
              maxWidth: '800px',
              margin: '0 auto',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px'
            }}>
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <strong style={{ fontSize: '0.84rem', display: 'block', lineHeight: 1.3 }}>
                  {isCinemaVenue
                    ? (lang === 'hi' ? '🎬 ऑर्डर पूर्ण — मूवी का आनंद लें!' : '🎬 Order Completed — Enjoy the show!')
                    : (lang === 'hi' ? '🙏 बिल भुगतान पूर्ण — पधारने के लिए धन्यवाद!' : '🙏 Visit Completed — Thanks for dining with us!')}
                </strong>
                <span style={{ fontSize: '0.73rem', color: '#D1FAE5', fontWeight: 700, display: 'block', marginTop: '1px' }}>
                  {spaceTxt ? `${spaceTxt} • ` : ''}{lang === 'hi' ? 'भुगतान:' : 'Paid'} {sym}{formatPriceNumber(totalPaid)}
                  {(isPostBillViewOnly || isViewOnlyUrl) && (
                    <span style={{ marginLeft: '6px', padding: '1px 7px', borderRadius: '999px', background: 'rgba(255,255,255,0.18)', fontSize: '0.66rem', fontWeight: 800 }}>
                      👀 {lang === 'hi' ? 'केवल देखने के लिए मेनू' : 'View-Only Menu'}
                    </span>
                  )}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, flexWrap: 'wrap' }}>
                {completedSpaceSnapshot && (
                  <button
                    type="button"
                    className="tq-tap"
                    onClick={() => {
                      triggerHaptic('light');
                      const { num, type, token } = completedSpaceSnapshot;
                      setCurrentTableNum(num);
                      setCurrentSpaceType(type);
                      setCurrentTableToken(token);
                      setSessionExpired(false);
                      setIsPostBillViewOnly(false);
                      setLastCompletedBill(null);
                      setCompletedSpaceSnapshot(null);
                      persistLastCompletedBill(getActiveStorageTenantSlug(), null);
                      try {
                        const reuseParams = new URLSearchParams();
                        if (type) reuseParams.set('space_type', type);
                        if (num) reuseParams.set('table_num', num);
                        if (token) reuseParams.set('tkn', token);
                        const slugPart = getSlugFromUrl() || getActiveStorageTenantSlug();
                        const basePath = slugPart ? `/${slugPart}` : (window.location.pathname || '/');
                        window.history.replaceState({}, '', `${basePath}?${reuseParams.toString()}`);
                      } catch { }
                    }}
                    style={{
                      background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                      color: '#090B10',
                      border: 'none',
                      borderRadius: '9999px',
                      padding: '5px 11px',
                      fontSize: '0.73rem',
                      fontWeight: 900,
                      cursor: 'pointer'
                    }}
                  >
                    {isCinemaVenue ? (lang === 'hi' ? 'और ऑर्डर करें 🍿' : 'Order More 🍿') : (lang === 'hi' ? 'फिर ऑर्डर करें ⚡' : 'Order Again ⚡')}
                  </button>
                )}
                <button
                  type="button"
                  className="tq-tap"
                  onClick={() => { triggerHaptic('light'); setBillCompletedModal(lastCompletedBill); }}
                  style={{
                    background: '#FFFFFF',
                    color: 'var(--theme-primary, #167A55)',
                    border: 'none',
                    borderRadius: '9999px',
                    padding: '5px 11px',
                    fontSize: '0.73rem',
                    fontWeight: 900,
                    cursor: 'pointer'
                  }}
                >
                  🧾 {lang === 'hi' ? 'बिल देखें' : 'View Receipt'}
                </button>
                {isFlagEnabled(info?.google_reviews_enabled, false) && (
                  <button
                    type="button"
                    className="tq-tap"
                    onClick={() => { triggerHaptic('light'); handleRateUsClick(); }}
                    style={{
                      background: 'linear-gradient(135deg, #FDE047 0%, #F59E0B 100%)',
                      color: '#0F172A',
                      border: 'none',
                      borderRadius: '9999px',
                      padding: '5px 11px',
                      fontSize: '0.73rem',
                      fontWeight: 900,
                      cursor: 'pointer'
                    }}
                  >
                    ⭐ {lang === 'hi' ? 'रेट करें' : 'Rate Us'}
                  </button>
                )}
                <button
                  type="button"
                  className="tq-tap"
                  aria-label="Dismiss completed banner"
                  onClick={() => { triggerHaptic('light'); setLastCompletedBill(null); setCompletedSpaceSnapshot(null); persistLastCompletedBill(getActiveStorageTenantSlug(), null); }}
                  style={{
                    background: 'rgba(255, 255, 255, 0.16)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.28)',
                    borderRadius: '50%',
                    width: '26px',
                    height: '26px',
                    padding: 0,
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Quiet Post-Settle View-Only Indicator (remains active if completed banner is dismissed) */}
      {!activeOrderTrack && !sessionExpired && !lastCompletedBill && isPostBillViewOnly && (
        <div style={{
          background: 'var(--theme-card-bg, #F8FAFC)',
          color: 'var(--theme-text-muted, #475569)',
          padding: '8px 14px',
          borderBottom: '1px solid var(--theme-card-border, #E2E8F0)',
          textAlign: 'center',
          fontSize: '0.76rem',
          fontWeight: 700
        }}>
          👀 {isCinemaVenue
            ? (lang === 'hi'
              ? 'मेनू केवल देखने के लिए है • नया ऑर्डर करने के लिए सीट का QR कोड दोबारा स्कैन करें।'
              : 'View-Only Menu • Scan your seat QR code again to place a new order.')
            : isHotelVenue
              ? (lang === 'hi'
                ? 'मेनू केवल देखने के लिए है • नया ऑर्डर करने के लिए रूम का QR कोड दोबारा स्कैन करें।'
                : 'View-Only Menu • Scan your room QR code again to place a new order.')
              : isCounterSpace
                ? (lang === 'hi'
                  ? 'मेनू केवल देखने के लिए है • नया ऑर्डर करने के लिए काउंटर का QR कोड दोबारा स्कैन करें।'
                  : 'View-Only Menu • Scan the counter QR code again to place a new order.')
                : (lang === 'hi'
                  ? 'मेनू केवल देखने के लिए है • नया ऑर्डर करने के लिए टेबल का QR कोड दोबारा स्कैन करें।'
                  : 'View-Only Menu • Scan your table QR code again to place a new order.')}
        </div>
      )}

      {/* Session Expired & Invalid Space Warning Banners */}
      {(() => {
        const isInvalidSpace = Boolean(currentTableNum && info && !isTableValid);
        if (!sessionExpired && !isInvalidSpace) return null;

        const activeType = (currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
        const isCounter = isCounterSpace || activeType === 'counter' || String(currentTableNum || '').toLowerCase().includes('counter');
        const isRoom = !isCounter && (isHotelVenue || activeType === 'room' || String(currentTableNum || '').toLowerCase().includes('room'));
        const isCin = !isCounter && (isCinemaVenue || activeType === 'cinema_seat' || activeType === 'cinema' || String(currentTableNum || '').toLowerCase().includes('screen') || String(currentTableNum || '').toLowerCase().includes('seat'));

        const alerts = [];
        if (sessionExpired) {
          alerts.push({
            key: 'session-expired',
            icon: '📱',
            title: lang === 'hi' ? 'सेशन समाप्त (केवल देखने के लिए मेनू):' : 'Session Expired (Read-Only Menu):',
            body: isCin
              ? (lang === 'hi' ? 'सीट सेशन समाप्त हो गया है। नया ऑर्डर करने के लिए सीट QR कोड दोबारा स्कैन करें।' : 'Seat session ended. Please scan the seat QR code again to place a new order.')
              : isRoom
                ? (lang === 'hi' ? 'रूम सेशन समाप्त हो गया है। नया ऑर्डर करने के लिए रूम QR कोड दोबारा स्कैन करें।' : 'Room session ended. Please scan the room QR code again to place a new order.')
                : isCounter
                  ? (lang === 'hi' ? 'काउंटर सेशन समाप्त हो गया है। नया ऑर्डर करने के लिए काउंटर QR कोड दोबारा स्कैन करें।' : 'Counter session ended. Please scan the counter QR code again to place a new order.')
                  : (lang === 'hi' ? 'टेबल सेशन समाप्त हो गया है। नया ऑर्डर करने के लिए टेबल QR कोड दोबारा स्कैन करें।' : 'Table session ended. Please scan the table QR code again to place a new order.'),
            onDismiss: () => setSessionExpired(false)
          });
        }
        if (isInvalidSpace) {
          const scanPrompt = isCin
            ? (lang === 'hi' ? 'ऑर्डर करने के लिए अपनी सिनेमा सीट पर लगा आधिकारिक QR कोड स्कैन करें।' : 'Please scan the official QR code at your cinema seat to order.')
            : isRoom
              ? (lang === 'hi' ? 'ऑर्डर करने के लिए अपने रूम का आधिकारिक QR कोड स्कैन करें।' : 'Please scan the official QR code in your room to order.')
              : isCounter
                ? (lang === 'hi' ? 'ऑर्डर करने के लिए काउंटर का आधिकारिक QR कोड स्कैन करें।' : 'Please scan the official QR code at the counter to order.')
                : (lang === 'hi' ? 'ऑर्डर करने के लिए अपनी टेबल का आधिकारिक QR कोड स्कैन करें।' : 'Please scan the official QR code at your dining table to order.');
          const locationDisplay = formatCustomerLocation(currentTableNum);

          alerts.push({
            key: 'invalid-space',
            icon: '⚠️',
            title: isCin
              ? (lang === 'hi' ? 'अमान्य सीट QR:' : 'Invalid Seat QR:')
              : isRoom
                ? (lang === 'hi' ? 'अमान्य रूम QR:' : 'Invalid Room QR:')
                : isCounter
                  ? (lang === 'hi' ? 'अमान्य काउंटर QR:' : 'Invalid Counter QR:')
                  : (lang === 'hi' ? 'अमान्य टेबल QR:' : 'Invalid Table QR:'),
            body: !(currentTableToken ? isValidQrTokenFormat(currentTableToken) : initialSpaceInfo.isValidTokenShape)
              ? (lang === 'hi' ? `यह QR कोड अधूरा या बदला हुआ है। ${scanPrompt} (मेनू केवल देखने के लिए है)।` : `This QR code is incomplete or modified. ${scanPrompt} (Menu in View-Only mode).`)
              : (lang === 'hi' ? `${locationDisplay} पंजीकृत नहीं है। ${scanPrompt} (मेनू केवल देखने के लिए है)।` : `${locationDisplay} is not registered. ${scanPrompt} (Menu in View-Only mode).`),
            onDismiss: () => {
              setCurrentTableNum('');
              setCurrentTableToken('');
              try {
                if (typeof buildCleanTenantUrl === 'function') {
                  window.history.replaceState({}, '', buildCleanTenantUrl());
                }
              } catch { }
            }
          });
        }

        return alerts.map((al) => (
          <div
            key={al.key}
            style={{
              background: 'linear-gradient(135deg, #7F1D1D 0%, #991B1B 100%)',
              color: '#FFFFFF',
              padding: '10px 14px',
              borderBottom: '1.5px solid #F87171',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.24)',
              animation: 'tqCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <div style={{
              maxWidth: '800px',
              margin: '0 auto',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              fontSize: '0.82rem',
              fontWeight: 700
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 200px' }}>
                <span style={{ fontSize: '1.15rem', flexShrink: 0 }}>{al.icon}</span>
                <span style={{ minWidth: 0, overflowWrap: 'break-word', lineHeight: 1.4 }}>
                  <strong>{al.title}</strong> {al.body}
                </span>
              </div>
              <button
                type="button"
                className="tq-tap"
                onClick={() => { triggerHaptic('light'); al.onDismiss(); }}
                style={{
                  background: '#FFFFFF',
                  color: '#991B1B',
                  border: 'none',
                  borderRadius: '9999px',
                  padding: '4px 11px',
                  fontWeight: 900,
                  cursor: 'pointer',
                  fontSize: '0.74rem',
                  flexShrink: 0,
                  whiteSpace: 'nowrap'
                }}
              >
                {lang === 'hi' ? 'ठीक है ✕' : 'Got it ✕'}
              </button>
            </div>
          </div>
        ));
      })()}

      {/* Live Search Bar & Quick Micro-Filter Pills */}
      <SearchBar
        value={searchQuery}
        onChange={handleSearchChange}
        onClear={() => setSearchQuery('')}
        activeQuickFilter={activeQuickFilter}
        onQuickFilter={handleQuickFilterChange}
        totalResultsCount={totalMatchingDishesCount}
        filtersVisibility={info?.filters_visibility}
        businessType={info?.business_type}
        serviceModel={info?.service_model}
        restoType={info?.resto_type}
        foodType={info?.food_type}
        isPureVeg={isPureVegResto}
        lang={lang}
        currencySymbol={getCurrencySymbol(info?.currency_symbol)}
      />

      {/* Sticky Category Quick Jump Rail (only shows populated categories to customers) */}
      <CategoryJumpRail
        categories={populatedCategories}
        lang={lang}
        selectedCategory={selectedCategory}
        onSelectCategory={(catId) => {
          if (searchQuery) setSearchQuery('');
          if (activeQuickFilter) setActiveQuickFilter('');
          setSelectedCategory(catId);
        }}
        hasCombos={combos.length > 0 && info?.filters_visibility?.combo !== false}
        businessType={info?.business_type}
        serviceModel={info?.service_model}
        restoType={info?.resto_type}
      />

      {/* Toolbar: View Switcher */}
      <div style={{
        maxWidth: '800px',
        margin: '0 auto',
        width: '100%',
        padding: '6px 12px 0',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '8px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
          <h2 style={{
            fontSize: '0.96rem',
            fontWeight: 800,
            color: 'var(--text-dark, var(--primary-emerald))',
            margin: 0
          }}>
            {lang === 'hi' ? 'मेनू' : 'Menu'}
          </h2>
          {(searchQuery || activeQuickFilter || selectedCategory !== 'all') && (
            <>
              <span style={{
                fontSize: '0.72rem',
                background: 'var(--bg-secondary, #F1F5F9)',
                color: 'var(--text-muted, #475569)',
                border: '1px solid var(--theme-card-border, rgba(148, 163, 184, 0.28))',
                padding: '2px 8px',
                borderRadius: 'var(--radius-pill)',
                fontWeight: 700,
                whiteSpace: 'nowrap'
              }}>
                {totalMatchingDishesCount} {lang === 'hi' ? 'आइटम्स' : (totalMatchingDishesCount === 1 ? 'item' : 'items')}
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  handleClearAllSearchAndFilters();
                }}
                style={{
                  fontSize: '0.70rem',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--bg-secondary, #F1F5F9)',
                  color: '#DC2626',
                  border: '1px solid rgba(220, 38, 38, 0.25)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                ✕ {lang === 'hi' ? 'रीसेट' : 'Reset'}
              </button>
            </>
          )}
        </div>

        {/* List vs Grid Layout Switcher */}
        <div style={{
          display: 'flex',
          background: 'var(--bg-secondary)',
          padding: '3px',
          borderRadius: 'var(--radius-pill)',
          border: '1px solid var(--border-light)',
          flexShrink: 0
        }}>
          <button
            onClick={() => {
              triggerHaptic('light');
              setLayoutMode('list');
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-pill)',
              background: layoutMode === 'list' ? 'var(--primary-emerald)' : 'transparent',
              color: layoutMode === 'list' ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-muted)',
              fontSize: '0.75rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'var(--transition-fast)',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <LayoutList size={14} />
            {lang === 'hi' ? 'सूची' : 'List'}
          </button>

          <button
            onClick={() => {
              triggerHaptic('light');
              setLayoutMode('grid');
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-pill)',
              background: layoutMode === 'grid' ? 'var(--primary-emerald)' : 'transparent',
              color: layoutMode === 'grid' ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-muted)',
              fontSize: '0.75rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              transition: 'var(--transition-fast)',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <Grid size={14} />
            {lang === 'hi' ? 'ग्रिड' : 'Grid'}
          </button>
        </div>
      </div>

      {/* Main Dishes List Content Area */}
      <main style={{
        flex: 1,
        maxWidth: '800px',
        margin: '0 auto',
        width: '100%',
        padding: '8px 12px 16px'
      }}>
        {loading ? renderMenuSkeletonCards() : restaurantStatus === 'not_found' ? (
          <div style={{
            textAlign: 'center',
            padding: '60px 20px',
            background: 'var(--theme-modal-bg, #FFFFFF)',
            borderRadius: '24px',
            border: '1.5px solid #FEE2E2',
            boxShadow: 'var(--theme-shadow, 0 10px 30px rgba(0,0,0,0.06))',
            margin: '20px 0'
          }}>
            <div style={{ fontSize: '4rem', marginBottom: '14px' }}>❌</div>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#EF4444', margin: '0 0 8px 0' }}>
              Business / Outlet Not Found
            </h2>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-muted, #64748B)', maxWidth: '420px', margin: '0 auto 20px auto', lineHeight: 1.5 }}>
              Yeh outlet ab platform par active nahi hai ya iska link delete kar diya gaya hai.
            </p>
            <button
              onClick={() => { window.location.href = '/'; }}
              style={{
                padding: '12px 26px',
                borderRadius: '9999px',
                border: 'none',
                background: 'var(--theme-btn-gradient, linear-gradient(135deg, #0A2315 0%, #164E2A 100%))',
                color: 'var(--theme-btn-text, #FFD700)',
                fontWeight: 900,
                fontSize: '0.88rem',
                cursor: 'pointer',
                boxShadow: 'var(--theme-shadow, 0 4px 14px rgba(10,35,21,0.25))'
              }}
            >
              🏠 Go to Main Platform
            </button>
          </div>
        ) : restaurantStatus === 'suspended' ? (
          <div style={{
            textAlign: 'center',
            padding: '60px 20px',
            background: 'var(--theme-modal-bg, #FFFFFF)',
            borderRadius: '24px',
            border: '1.5px solid var(--theme-modal-border, #FEF3C7)',
            boxShadow: 'var(--theme-shadow, 0 10px 30px rgba(0,0,0,0.06))',
            margin: '20px 0'
          }}>
            <div style={{ fontSize: '4rem', marginBottom: '14px' }}>🔒</div>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 900, color: '#F59E0B', margin: '0 0 8px 0' }}>
              Business Temporarily Offline
            </h2>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-muted, #64748B)', maxWidth: '420px', margin: '0 auto 20px auto', lineHeight: 1.5 }}>
              <strong>{info?.name || 'Yeh outlet'}</strong> ki digital menu service filhal suspended hai. Kripya business owner se sampark karein.
            </p>
          </div>
        ) : (groupedDishes.length === 0 && filteredCombos.length === 0) ? (
          <div style={{
            textAlign: 'center',
            padding: '44px 20px',
            background: 'var(--theme-card-bg, var(--bg-card, #FFFFFF))',
            borderRadius: 'var(--radius-md)',
            border: '1.5px solid var(--theme-card-border, var(--border-light))',
            boxShadow: 'var(--theme-shadow, var(--shadow-sm))'
          }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '8px' }}>🍽️</div>
            <p style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-dark)', margin: '0 0 6px 0' }}>
              {(searchQuery || activeQuickFilter)
                ? (lang === 'hi' ? 'कोई व्यंजन नहीं मिला' : 'No dishes found')
                : selectedCategory !== 'all'
                  ? (lang === 'hi' ? 'इस श्रेणी में अभी कोई व्यंजन नहीं है' : 'No items in this category yet')
                  : (lang === 'hi' ? '✨ मेनू जल्द ही आ रहा है' : '✨ Digital Menu Coming Soon')}
            </p>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: '0 0 16px 0', lineHeight: 1.5 }}>
              {(searchQuery || activeQuickFilter)
                ? (lang === 'hi' ? 'कृपया अपनी खोज शब्द बदलें या फ़िल्टर हटाएं' : 'Try searching for something else or clear filters')
                : selectedCategory !== 'all'
                  ? (lang === 'hi' ? 'अन्य श्रेणियां या सभी व्यंजन देखने के लिए नीचे क्लिक करें।' : 'Check out our other delicious categories or all items.')
                  : (lang === 'hi' ? 'आउटलेट अपने मेनू आइटम्स जोड़ रहा है।' : 'The outlet is preparing exciting items for you!')}
            </p>
            {(searchQuery || activeQuickFilter || selectedCategory !== 'all') && (
              <button
                onClick={handleClearAllSearchAndFilters}
                style={{
                  padding: '9px 20px',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--theme-btn-gradient, var(--gold-gradient))',
                  color: 'var(--theme-btn-text, #FFFFFF)',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  boxShadow: 'var(--theme-shadow, var(--shadow-sm))',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>❖</span>
                <span>{lang === 'hi' ? 'सभी व्यंजन देखें (View All Items)' : 'View All Items'}</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* 🔥 SPECIAL OFFERS BANNER */}
            {!searchQuery && !activeQuickFilter && selectedCategory === 'all' && specialOfferItems.length > 0 && (() => {
              const allOfferItems = specialOfferItems;
              const sym = getCurrencySymbol(info?.currency_symbol);
              return (
                <section style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '1rem' }}>🔥</span>
                        <h2 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                          {lang === 'hi' ? 'स्पेशल ऑफर्स' : 'Special Offers'}
                        </h2>
                        <span style={{
                          background: '#FEF3C7', color: '#92400E', fontSize: '0.65rem', fontWeight: 700,
                          padding: '1.5px 7px', borderRadius: '20px'
                        }}>
                          {allOfferItems.length} {lang === 'hi' ? 'ऑफर' : allOfferItems.length === 1 ? 'deal' : 'deals'}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#64748B', marginLeft: '22px' }}>
                        {lang === 'hi' ? 'चयनित व्यंजनों पर विशेष छूट' : 'Save on selected dishes & combos'}
                      </span>
                    </div>
                  </div>
                  <div style={{
                    display: 'flex', gap: '10px', overflowX: 'auto', paddingBottom: '6px',
                    WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', msOverflowStyle: 'none'
                  }}>
                    {allOfferItems.slice(0, 10).map((item, idx) => {
                      const regularPrice = item._type === 'combo' ? (item.regular_price || item.price) : (item.regular_price || item.price || item.portion_full_price);
                      const offerPrice = item.offer_price;
                      const offerDietType = isPureVegResto
                        ? 'veg'
                        : (item._type === 'combo'
                          ? ((parsedCombosMetaMap.get(item.id) || resolveComboMeta(item, dishMapById))?.dietType || 'veg')
                          : normalizeDishDietType(item.type));
                      return (
                        <div
                          key={`offer-${item._type}-${item.id}-${idx}`}
                          onClick={() => {
                            if (item._type === 'dish') {
                              openDishCustomizationModal(item);
                            } else {
                              setSelectedComboModal(item);
                            }
                          }}
                          style={{
                            minWidth: '148px', maxWidth: '170px', flex: '0 0 auto', overflow: 'hidden',
                            background: 'var(--theme-card-bg, var(--bg-card, #FFFFFF))', borderRadius: '12px',
                            border: '1.5px solid var(--theme-card-border, var(--border-light))', padding: '10px',
                            cursor: 'pointer', position: 'relative',
                            boxShadow: 'var(--theme-shadow, var(--shadow-sm))',
                            display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
                          }}
                        >
                          <div>
                            {item.offer_badge && (
                              <span style={{
                                position: 'absolute', top: '6px', right: '6px',
                                background: 'linear-gradient(135deg, #EF4444, #DC2626)',
                                color: '#FFFFFF', fontSize: '0.58rem', fontWeight: 800,
                                padding: '2px 6px', borderRadius: '6px', letterSpacing: '0.02em',
                                maxWidth: 'calc(100% - 12px)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                zIndex: 2
                              }}>
                                {stripBadgeEmojis(item.offer_badge)}
                              </span>
                            )}
                            {item.image ? (
                              <img
                                src={item._type === 'combo' ? getComboImageUrl(item.image) : getDishImageUrl(item.image)}
                                alt={item.name}
                                style={{
                                  width: '100%', height: '74px', objectFit: 'cover',
                                  borderRadius: '8px', marginBottom: '6px'
                                }}
                              />
                            ) : (
                              <div style={{
                                width: '100%', height: '74px', borderRadius: '8px',
                                marginBottom: '6px', background: 'var(--bg-secondary)',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontSize: '1.5rem'
                              }}>
                                {item._type === 'combo' ? '🍱' : '🍽️'}
                              </div>
                            )}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', margin: '0 0 4px 0', minWidth: 0 }}>
                              <DietBadgeIcon dietType={offerDietType} lang={lang} size={14} />
                              <p style={{
                                margin: 0, fontSize: '0.80rem', fontWeight: 800,
                                color: 'var(--text-dark)', lineHeight: 1.2,
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0
                              }}>
                                {item.name}
                              </p>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginTop: '6px', gap: '6px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                              <span style={{
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                color: 'var(--theme-price-color, var(--primary-emerald, #059669))',
                                whiteSpace: 'nowrap',
                                lineHeight: 1.15
                              }}>
                                {sym}{formatPriceNumber(offerPrice)}
                              </span>
                              {Number(regularPrice) > Number(offerPrice) && (
                                <span style={{
                                  fontSize: '0.70rem',
                                  color: '#94A3B8',
                                  textDecoration: 'line-through',
                                  fontWeight: 600,
                                  lineHeight: 1
                                }}>
                                  {sym}{formatPriceNumber(regularPrice)}
                                </span>
                              )}
                            </div>

                            {isDirectOrderingActive && (() => {
                              if (item._type === 'combo') {
                                const inCartCombo = cartItems.find(i => (i.key || i.dish?.id) === `combo_${item.id}`);
                                const comboQty = inCartCombo ? inCartCombo.quantity : 0;
                                if (comboQty > 0) {
                                  return (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        background: 'var(--theme-card-bg, #FFFFFF)',
                                        border: '1.5px solid var(--primary-emerald, #10B981)',
                                        borderRadius: 'var(--radius-pill)',
                                        padding: '2px 4px',
                                        flexShrink: 0
                                      }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateCartQuantity(inCartCombo.key || inCartCombo.dish?.id, -1)}
                                        aria-label="Decrease quantity"
                                        style={{
                                          background: 'var(--bg-secondary, #F1F5F9)',
                                          color: 'var(--text-dark, #0F172A)',
                                          border: 'none',
                                          width: '24px',
                                          height: '24px',
                                          padding: 0,
                                          flexShrink: 0,
                                          borderRadius: '50%',
                                          fontWeight: 900,
                                          cursor: 'pointer',
                                          fontSize: '0.82rem',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          lineHeight: 1
                                        }}
                                      >
                                        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                          <path d="M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                                        </svg>
                                      </button>
                                      <span style={{
                                        minWidth: '16px',
                                        textAlign: 'center',
                                        fontSize: '0.72rem',
                                        fontWeight: 900,
                                        color: 'var(--theme-price-color, var(--primary-emerald, #10B981))'
                                      }}>
                                        {comboQty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateCartQuantity(inCartCombo.key || inCartCombo.dish?.id, 1)}
                                        aria-label="Increase quantity"
                                        style={{
                                          background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                          color: 'var(--theme-btn-text, #FFFFFF)',
                                          border: 'none',
                                          width: '24px',
                                          height: '24px',
                                          padding: 0,
                                          flexShrink: 0,
                                          borderRadius: '50%',
                                          fontWeight: 900,
                                          cursor: 'pointer',
                                          fontSize: '0.82rem',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          lineHeight: 1
                                        }}
                                      >
                                        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                          <path d="M6 2.5V9.5M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                                        </svg>
                                      </button>
                                    </div>
                                  );
                                }
                              } else {
                                const hasHalf = item.price_half !== null && item.price_half !== undefined && Number(item.price_half) > 0;
                                const hasModifiers = isFlagEnabled(info?.modifiers_enabled, true) && getValidDishModifiers(item.modifiers).length > 0;
                                if (!hasHalf && !hasModifiers) {
                                  const inCartDish = cartItems.find(i => !i.isCombo && String(i.dish?.id) === String(item.id) && (!i.modifiers || i.modifiers.length === 0) && String(i.portion_type || 'full') === 'full');
                                  const dishQty = inCartDish ? inCartDish.quantity : 0;
                                  if (dishQty > 0) {
                                    return (
                                      <div
                                        onClick={(e) => e.stopPropagation()}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                          background: 'var(--theme-card-bg, #FFFFFF)',
                                          border: '1.5px solid var(--primary-emerald, #10B981)',
                                          borderRadius: 'var(--radius-pill)',
                                          padding: '2px 4px',
                                          flexShrink: 0
                                        }}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => handleUpdateCartQuantity(inCartDish.key || inCartDish.dish?.id, -1)}
                                          aria-label="Decrease quantity"
                                          style={{
                                            background: 'var(--bg-secondary, #F1F5F9)',
                                            color: 'var(--text-dark, #0F172A)',
                                            border: 'none',
                                            width: '24px',
                                            height: '24px',
                                            padding: 0,
                                            flexShrink: 0,
                                            borderRadius: '50%',
                                            fontWeight: 900,
                                            cursor: 'pointer',
                                            fontSize: '0.82rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            lineHeight: 1
                                          }}
                                        >
                                          −
                                        </button>
                                        <span style={{
                                          minWidth: '16px',
                                          textAlign: 'center',
                                          fontSize: '0.72rem',
                                          fontWeight: 900,
                                          color: 'var(--theme-price-color, var(--primary-emerald, #10B981))'
                                        }}>
                                          {dishQty}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleUpdateCartQuantity(inCartDish.key || inCartDish.dish?.id, 1)}
                                          aria-label="Increase quantity"
                                          style={{
                                            background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                            color: 'var(--theme-btn-text, #FFFFFF)',
                                            border: 'none',
                                            width: '24px',
                                            height: '24px',
                                            padding: 0,
                                            flexShrink: 0,
                                            borderRadius: '50%',
                                            fontWeight: 900,
                                            cursor: 'pointer',
                                            fontSize: '0.82rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            lineHeight: 1
                                          }}
                                        >
                                          +
                                        </button>
                                      </div>
                                    );
                                  }
                                }
                              }

                              return (
                                <button
                                  type="button"
                                  className="tq-tap"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (item._type === 'combo') {
                                      handleAddComboToCart(item, e.currentTarget);
                                    } else {
                                      const hasHalf = item.price_half !== null && item.price_half !== undefined && Number(item.price_half) > 0;
                                      const hasModifiers = isFlagEnabled(info?.modifiers_enabled, true) && getValidDishModifiers(item.modifiers).length > 0;
                                      if (hasHalf || hasModifiers) {
                                        openDishCustomizationModal(item, null, 'addon');
                                      } else {
                                        handleAddToCart(item, 'full', [], 1, e.currentTarget);
                                      }
                                    }
                                  }}
                                  style={{
                                    background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                    color: 'var(--theme-btn-text, #FFFFFF)',
                                    border: 'none',
                                    padding: '4px 9px',
                                    borderRadius: 'var(--radius-pill)',
                                    fontSize: '0.70rem',
                                    fontWeight: 900,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '2px',
                                    boxShadow: 'var(--theme-shadow, 0 2px 6px rgba(0, 0, 0, 0.2))',
                                    flexShrink: 0
                                  }}
                                >
                                  <span>+</span>
                                  <span>{lang === 'hi' ? 'जोड़ें' : 'ADD'}</span>
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })()}
            {/* 🛒 COMBO DEALS SECTION - ULTRA SLIM & MOBILE-NATIVE */}
            {filteredCombos.length > 0 && info?.filters_visibility?.combo !== false && (selectedCategory === 'all' || selectedCategory === 'combos-section' || searchQuery || activeQuickFilter === 'combo') && (
              <section id="combos-section" style={{ marginBottom: '12px', scrollMarginTop: '110px' }}>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  marginBottom: '6px', paddingBottom: '2px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <h2 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                      {lang === 'hi' ? comboTerms.sectionHi : comboTerms.sectionEn}
                    </h2>
                    <span style={{
                      fontSize: '0.62rem', fontWeight: 800, color: '#B45309',
                      background: '#FEF3C7', padding: '1px 6px', borderRadius: '10px',
                      border: '1px solid #FCD34D'
                    }}>{filteredCombos.length}</span>
                  </div>
                  {selectedCategory !== 'combos-section' && (
                    <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#059669' }}>
                      Swipe →
                    </span>
                  )}
                </div>

                {/* Slim Horizontal Scroll List (or Multi-column Wrap when dedicated combos view) */}
                <div style={{
                  display: 'flex',
                  gap: '8px',
                  overflowX: selectedCategory === 'combos-section' ? 'visible' : 'auto',
                  flexWrap: selectedCategory === 'combos-section' ? 'wrap' : 'nowrap',
                  paddingBottom: '4px',
                  scrollSnapType: selectedCategory === 'combos-section' ? 'none' : 'x mandatory',
                  WebkitOverflowScrolling: 'touch',
                  scrollbarWidth: 'none',
                  msOverflowStyle: 'none'
                }}>
                  {filteredCombos.map(combo => {
                    const comboMeta = parsedCombosMetaMap.get(combo.id) || resolveComboMeta(combo, dishMapById);
                    const originalTotal = comboMeta ? comboMeta.originalTotal : 0;
                    const itemsSummaryText = comboMeta ? comboMeta.itemsSummaryText : '';
                    const isComboOrderable = comboMeta ? comboMeta.isOrderable : isFlagEnabled(combo.available, true);

                    const regularPrice = (combo.regular_price !== undefined && combo.regular_price !== null && combo.regular_price !== '') ? Number(combo.regular_price) : Number(combo.price || 0);
                    const hasValidOffer = combo.offer_price !== undefined && combo.offer_price !== null && combo.offer_price !== '' && Number(combo.offer_price) >= 0 && Number(combo.offer_price) < regularPrice;
                    const effectivePrice = hasValidOffer ? Number(combo.offer_price) : regularPrice;
                    const hasDiscount = (originalTotal > effectivePrice) || (regularPrice > effectivePrice);
                    const comparePrice = originalTotal > effectivePrice ? originalTotal : regularPrice;

                    const comboDietType = isPureVegResto ? 'veg' : (comboMeta?.dietType || 'veg');

                    {/* Combo Card Container */ }
                    return (
                      <div
                        key={combo.id}
                        onClick={() => setSelectedComboModal(combo)}
                        style={{
                          minWidth: selectedCategory === 'combos-section' ? 'min(280px, 100%)' : 'min(268px, 82vw)',
                          maxWidth: selectedCategory === 'combos-section' ? '100%' : '295px',
                          flex: selectedCategory === 'combos-section' ? '1 1 260px' : '0 0 auto',
                          scrollSnapAlign: 'start',
                          background: 'var(--theme-card-bg, var(--bg-card, #FFFFFF))',
                          borderRadius: '12px',
                          padding: '8px 10px',
                          border: '1.5px solid var(--theme-card-border, var(--border-light))',
                          boxShadow: 'var(--theme-shadow, var(--shadow-sm))',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: 'pointer',
                          justifyContent: 'space-between',
                          opacity: isComboOrderable ? 1 : 0.68
                        }}
                      >
                        {/* Left: Compact Image + Info */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                          <div style={{
                            width: '50px', height: '50px', borderRadius: '8px', overflow: 'hidden',
                            background: 'var(--bg-secondary)', border: '1px solid var(--theme-card-border, var(--border-light))', flexShrink: 0,
                            position: 'relative'
                          }}>
                            <img
                              src={getComboImageUrl(combo.image)}
                              alt={combo.name}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = '/images/default-combo.webp?v=3';
                              }}
                            />
                          </div>

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                              <DietBadgeIcon dietType={comboDietType} lang={lang} size={14} />
                              <h4 style={{
                                margin: 0, fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-dark)',
                                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                              }}>
                                {(lang === 'hi' && combo.name_hi) ? combo.name_hi : combo.name}
                              </h4>
                            </div>

                            <p style={{
                              margin: '2px 0 4px', fontSize: '0.66rem', color: 'var(--text-muted)',
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
                            }}>
                              {itemsSummaryText || combo.description || (lang === 'hi' ? comboTerms.fallbackCardHi : comboTerms.fallbackCardEn)}
                            </p>
                            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginTop: '3px' }}>
                              <span style={{
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                color: 'var(--theme-price-color, var(--primary-emerald, #059669))',
                                whiteSpace: 'nowrap',
                                lineHeight: 1.15
                              }}>
                                {getCurrencySymbol(info?.currency_symbol)}{formatPriceNumber(effectivePrice)}
                              </span>
                              {hasDiscount && (
                                <span style={{
                                  fontSize: '0.70rem',
                                  color: '#94A3B8',
                                  textDecoration: 'line-through',
                                  fontWeight: 600,
                                  lineHeight: 1
                                }}>
                                  {getCurrencySymbol(info?.currency_symbol)}{formatPriceNumber(comparePrice)}
                                </span>
                              )}
                              {(combo.offer_badge || (hasDiscount && comparePrice > effectivePrice)) && (
                                <span style={{
                                  fontSize: '0.62rem',
                                  fontWeight: 800,
                                  color: combo.offer_badge ? '#FFFFFF' : '#15803D',
                                  background: combo.offer_badge ? 'linear-gradient(135deg, #EF4444, #DC2626)' : '#DCFCE7',
                                  border: combo.offer_badge ? 'none' : '1px solid #BBF7D0',
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  lineHeight: 1.1,
                                  letterSpacing: '0.02em'
                                }}>
                                  {stripBadgeEmojis(combo.offer_badge) || `${Math.round(((comparePrice - effectivePrice) / comparePrice) * 100)}% OFF`}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: + ADD button or Stepper when ordering active */}
                        {!isComboOrderable ? (
                          <span style={{
                            fontSize: '0.62rem',
                            fontWeight: 800,
                            color: '#DC2626',
                            background: '#FEE2E2',
                            border: '1px solid #FECACA',
                            padding: '3px 7px',
                            borderRadius: '6px',
                            flexShrink: 0
                          }}>
                            {lang === 'hi' ? 'अनुपलब्ध' : 'Sold Out'}
                          </span>
                        ) : isDirectOrderingActive && (() => {
                          const inCartItem = cartItems.find(i => (i.key || i.dish?.id) === `combo_${combo.id}`);
                          const inCartQty = inCartItem ? inCartItem.quantity : 0;

                          if (inCartQty > 0) {
                            return (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  background: 'var(--theme-card-bg, #FFFFFF)',
                                  border: '1.5px solid var(--primary-emerald, #10B981)',
                                  borderRadius: 'var(--radius-pill)',
                                  padding: '2px 4px',
                                  flexShrink: 0,
                                  boxShadow: '0 2px 6px rgba(0,0,0,0.08)'
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCartQuantity(inCartItem.key || inCartItem.dish?.id, -1)}
                                  aria-label="Decrease combo quantity"
                                  style={{
                                    background: 'var(--bg-secondary, #F1F5F9)',
                                    color: 'var(--text-dark, #0F172A)',
                                    border: 'none',
                                    width: '24px',
                                    height: '24px',
                                    padding: 0,
                                    flexShrink: 0,
                                    borderRadius: '50%',
                                    fontWeight: 900,
                                    cursor: 'pointer',
                                    fontSize: '0.85rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    lineHeight: 1
                                  }}
                                >
                                  −
                                </button>
                                <span style={{
                                  minWidth: '16px',
                                  textAlign: 'center',
                                  fontSize: '0.74rem',
                                  fontWeight: 900,
                                  color: 'var(--theme-price-color, var(--primary-emerald, #10B981))'
                                }}>
                                  {inCartQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateCartQuantity(inCartItem.key || inCartItem.dish?.id, 1)}
                                  aria-label="Increase combo quantity"
                                  style={{
                                    background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                    color: 'var(--theme-btn-text, #FFFFFF)',
                                    border: 'none',
                                    width: '24px',
                                    height: '24px',
                                    padding: 0,
                                    flexShrink: 0,
                                    borderRadius: '50%',
                                    fontWeight: 900,
                                    cursor: 'pointer',
                                    fontSize: '0.85rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    lineHeight: 1
                                  }}
                                >
                                  +
                                </button>
                              </div>
                            );
                          }

                          return (
                            <button
                              type="button"
                              className="tq-tap"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAddComboToCart(combo, e.currentTarget);
                              }}
                              style={{
                                background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                color: 'var(--theme-btn-text, #FFFFFF)',
                                border: 'none',
                                padding: '5px 9px',
                                borderRadius: 'var(--radius-pill)',
                                fontSize: '0.68rem',
                                fontWeight: 900,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '2px',
                                boxShadow: 'var(--theme-shadow, 0 2px 6px rgba(0, 0, 0, 0.2))',
                                flexShrink: 0
                              }}
                            >
                              <span>+</span>
                              <span>{lang === 'hi' ? 'जोड़ें' : 'ADD'}</span>
                            </button>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {groupedDishes.map((group) => (
              <section
                key={group.category.id}
                id={`cat-sec-${group.category.id}`}
                className="dish-category-section"
                style={{
                  marginBottom: '28px',
                  scrollMarginTop: '110px'
                }}
              >
                {/* Category Header */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '12px',
                  borderBottom: '2px solid var(--border-light)',
                  paddingBottom: '6px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{
                      fontSize: '1.1rem',
                      fontWeight: 800,
                      color: 'var(--primary-emerald)',
                      margin: 0
                    }}>
                      {(lang === 'hi' && group.category.name_hi) ? group.category.name_hi : group.category.name}
                    </h3>
                    <span style={{
                      fontSize: '0.72rem',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-muted)',
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-pill)',
                      fontWeight: 700
                    }}>
                      {group.items.length}
                    </span>
                  </div>
                </div>

                {/* Dishes Grid/List based on layout switcher */}
                {layoutMode === 'list' ? (
                  <div className="dish-list-grid">
                    {group.items.map((dish) => (
                      <MenuCardItem
                        key={dish.id}
                        dish={dish}
                        lang={lang}
                        currencySymbol={getCurrencySymbol(info?.currency_symbol)}
                        filtersVisibility={info?.filters_visibility}
                        modifiersEnabled={isFlagEnabled(info?.modifiers_enabled, true)}
                        onClick={openDishCustomizationModal}
                        onAddToCart={isDirectOrderingActive ? handleAddToCart : undefined}
                        onUpdateCartQuantity={isDirectOrderingActive ? handleUpdateCartQuantity : undefined}
                        dishCartItems={cartItemsByDishId.get(String(dish.id)) || EMPTY_CART_SLICE}
                      />
                    ))}
                  </div>
                ) : (
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(min(155px, 100%), 1fr))',
                    gap: '10px'
                  }}>
                    {group.items.map((dish) => (
                      <DishCard
                        key={dish.id}
                        dish={dish}
                        lang={lang}
                        currencySymbol={getCurrencySymbol(info?.currency_symbol)}
                        filtersVisibility={info?.filters_visibility}
                        modifiersEnabled={isFlagEnabled(info?.modifiers_enabled, true)}
                        onClick={openDishCustomizationModal}
                        onAddToCart={isDirectOrderingActive ? handleAddToCart : undefined}
                        onUpdateCartQuantity={isDirectOrderingActive ? handleUpdateCartQuantity : undefined}
                        dishCartItems={cartItemsByDishId.get(String(dish.id)) || EMPTY_CART_SLICE}
                      />
                    ))}
                  </div>
                )}
              </section>
            ))}
          </>
        )}
      </main>

      {/* 🛒 Zomato-Style Floating Cart Bar (Appears ONLY when cart has items AND direct ordering is active) */}
      {cartItems.length > 0 && isDirectOrderingActive && !showCategoryDrawer && !selectedComboModal && !showInfoModal && (
        <div style={{
          position: 'fixed',
          bottom: 'calc(66px + env(safe-area-inset-bottom, 0px))',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 2100,
          width: 'calc(100% - 28px)',
          maxWidth: '440px'
        }}>
          {(() => {
            const isCinemaSeatCart = isCinemaVenue && !isCounterSpace && (currentSpaceType === 'cinema_seat' || currentSpaceType === 'cinema');
            const isAddon = !isCounterSpace && !isCinemaSeatCart && Boolean((activeOrderId || lastActiveTableOrderIdRef.current) && activeOrderTrack && ['pending', 'accepted', 'kitchen', 'preparing', 'ready', 'served'].includes(String(activeOrderTrack.status || '').toLowerCase()));
            const nextRound = (Number(activeOrderTrack?.current_round) || Number(activeOrderTrack?.round_number) || 1) + 1;
            return (
              <button
                className="tq-tap"
                onClick={() => { triggerHaptic('light'); setShowCartDrawer(true); }}
                style={{
                  width: '100%',
                  background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                  color: 'var(--theme-btn-text, #FFFFFF)',
                  padding: '10px 16px',
                  borderRadius: '14px',
                  fontWeight: 900,
                  fontSize: '0.88rem',
                  border: '1.5px solid rgba(255, 255, 255, 0.75)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  boxShadow: 'var(--theme-shadow, 0 10px 30px rgba(0, 0, 0, 0.35))',
                  animation: 'tqSlideUpFade 0.28s cubic-bezier(0.16, 1, 0.3, 1)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                  <span
                    id="tq-floating-cart-badge"
                    className="tq-qty-pop"
                    style={{ background: '#FFFFFF', color: '#0F172A', width: '22px', height: '22px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.78rem', fontWeight: 900, flexShrink: 0 }}
                  >
                    {cartItems.reduce((acc, i) => acc + i.quantity, 0)}
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left', lineHeight: 1.15 }}>
                    <span style={{ fontSize: '0.88rem', fontWeight: 900, color: 'var(--theme-btn-text, #FFFFFF)', whiteSpace: 'nowrap' }}>
                      {(() => {
                        const sym = getCurrencySymbol(info?.currency_symbol);
                        const subtotal = cartItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
                        const { grandTotal } = computeCustomerOrderCharges(subtotal, info, isCounterSpace);
                        return `${sym}${formatPriceNumber(grandTotal)}`;
                      })()}
                    </span>
                    <span style={{ fontSize: '0.68rem', fontWeight: 700, opacity: 0.9, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {isAddon ? (lang === 'hi' ? `अतिरिक्त (${getDynamicSpaceLabel() || 'ऑर्डर'} R${nextRound})` : `Add-on (${getDynamicSpaceLabel() || 'Order'} R${nextRound})`) : (lang === 'hi' ? 'कुल अनुमानित राशि' : 'Estimated total')}
                    </span>
                  </div>
                </div>

                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  flexShrink: 0,
                  background: 'rgba(255, 255, 255, 0.2)',
                  padding: '5px 11px',
                  borderRadius: '9999px',
                  fontSize: '0.78rem',
                  fontWeight: 900
                }}>
                  <span>{lang === 'hi' ? 'कार्ट देखें' : 'View Cart'}</span>
                  <span>→</span>
                </div>
              </button>
            );
          })()}
        </div>
      )}

      {/* 🛎️ Service Request Modal & Toast */}
      {showServiceModal && !isCounterSpace && !(info?.permissions?.seat_assistance_enabled === false || info?.permissions?.seat_assistance_enabled === 0 || info?.permissions?.seat_assistance_enabled === '0' || String(info?.permissions?.seat_assistance_enabled).toLowerCase() === 'false') && !(info?.seat_assistance_enabled === false || info?.seat_assistance_enabled === 0 || info?.seat_assistance_enabled === '0' || String(info?.seat_assistance_enabled).toLowerCase() === 'false') && !(info?.show_waiter_call === false || info?.show_waiter_call === 0 || info?.show_waiter_call === '0') && (() => {
        const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const resolvedCallToken = currentTableToken || initialSpaceInfo.token || (sp ? (sp.get('tkn') || sp.get('token') || sp.get('sig') || '').trim() : '');
        return (
          <Suspense fallback={null}>
            <ServiceRequestModal
              tableNum={effectiveTableNum || currentTableNum || '1'}
              spaceType={currentSpaceType || initialSpaceInfo.type || ''}
              tableToken={resolvedCallToken}
              slug={getSlugFromUrl() || (info && info.slug)}
              info={info}
              lang={lang}
              onClose={() => setShowServiceModal(false)}
              onSuccess={(msg) => {
                setServiceToastMsg(msg);
                setTimeout(() => setServiceToastMsg(''), 6000);
              }}
            />
          </Suspense>
        );
      })()}

      {/* 🧾 Post-Bill Settled Receipt & Review Sheet */}
      {billCompletedModal && (
        <Suspense fallback={null}>
          <BillCompletedModal
          bill={billCompletedModal}
          info={info}
          lang={lang}
          spaceLabel={billCompletedModal.spaceLabelSnapshot || getDynamicSpaceLabel(billCompletedModal.table_number, billCompletedModal.space_type)}
          canOrderAgain={Boolean(completedSpaceSnapshot)}
          orderAgainLabel={(() => {
            if (!completedSpaceSnapshot) return '';
            if (completedSpaceSnapshot.type === 'room' || isHotelVenue) {
              return lang === 'hi' ? 'रूम मेनू पर जाएं 🏨' : 'Back to Room Menu';
            }
            if (completedSpaceSnapshot.type === 'cinema_seat' || completedSpaceSnapshot.type === 'cinema' || isCinemaVenue) {
              return lang === 'hi' ? 'और आइटम ऑर्डर करें 🍿' : 'Order More 🍿';
            }
            return lang === 'hi' ? 'नया ऑर्डर करें ⚡' : 'Order Again ⚡';
          })()}
          onOrderAgain={() => {
            if (!completedSpaceSnapshot) return;
            const { num, type, token } = completedSpaceSnapshot;
            setCurrentTableNum(num);
            setCurrentSpaceType(type);
            setCurrentTableToken(token);
            setSessionExpired(false);
            setIsPostBillViewOnly(false);
            setBillCompletedModal(null);
            setLastCompletedBill(null);
            setCompletedSpaceSnapshot(null);
            persistLastCompletedBill(getActiveStorageTenantSlug(), null);
            const params = new URLSearchParams();
            params.set('space_type', type);
            params.set('table_num', num);
            params.set('tkn', token);
            const pathSlug = getSlugFromUrl();
            const basePath = pathSlug ? `/${pathSlug}` : (window.location.pathname || '/');
            window.history.replaceState({}, '', `${basePath}?${params.toString()}`);
          }}
          onOpenReview={isFlagEnabled(info?.google_reviews_enabled, false) ? handleRateUsClick : undefined}
          onClose={() => setBillCompletedModal(null)}
        />
        </Suspense>
      )}

      {/* 🌟 Smart AI Google Review Booster Modal */}
      {showReviewModal && isFlagEnabled(info?.google_reviews_enabled, false) && (
        <Suspense fallback={null}>
          <CustomerReviewModal
          info={info}
          lang={lang}
          spaceLabel={(() => {
            if (effectiveTableNum) {
              return `${getDynamicSpaceLabel()} ${effectiveTableNum}`.trim();
            }
            const snap = completedSpaceSnapshot;
            const bill = billCompletedModal || lastCompletedBill;
            const billTs = bill?.completed_at ? new Date(bill.completed_at).getTime()
              : (bill?.created_at ? new Date(bill.created_at).getTime() : Date.now());
            const isRecent = Number.isFinite(billTs) && (Date.now() - billTs) <= 2 * 60 * 60 * 1000;
            if (snap?.tableNum && isRecent) {
              return `${snap.spaceLabel || getDynamicSpaceLabel()} ${snap.tableNum}`.trim();
            }
            return '';
          })()}
          orderedItems={(() => {
            const bill = billCompletedModal || lastCompletedBill;
            const rounds = Array.isArray(bill?.rounds) ? bill.rounds : [];
            const names = [];
            rounds.forEach((r) => {
              (r?.items || []).forEach((it) => {
                const n = String(it?.name || it?.dish_name || '').trim();
                if (n && !names.includes(n)) names.push(n);
              });
            });
            return names.slice(0, 5);
          })()}
          onClose={() => setShowReviewModal(false)}
        />
        </Suspense>
      )}

      {/* 📍 Table Presence Verification Modal */}
      {presenceModalOpen && isDirectOrderingActive && (
        <Suspense fallback={null}>
          <PresenceVerificationModal
            isOpen={presenceModalOpen}
            onClose={() => {
              setPresenceModalOpen(false);
              pendingOrderPayloadRef.current = null;
            }}
            restaurantInfo={info}
            tableNumber={effectiveTableNum || currentTableNum || '1'}
            spaceType={currentSpaceType || initialSpaceInfo.type || ''}
            tableToken={currentTableToken || initialSpaceInfo.token || (new URLSearchParams(window.location.search).get('tkn') || '').trim()}
            tableLabel={getDynamicSpaceLabel()}
            presencePolicy={presencePolicy}
            lang={lang}
            onVerified={handlePresenceVerified}
          />
        </Suspense>
      )}

      {serviceToastMsg && (
        <div style={{
          position: 'fixed',
          top: '80px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'max-content',
          maxWidth: 'calc(100vw - 32px)',
          zIndex: 10010,
          pointerEvents: 'none'
        }}>
          <div style={{
            background: 'var(--dock-gradient, var(--header-gradient))',
            color: '#FFFFFF',
            boxSizing: 'border-box',
            padding: '10px 16px',
            borderRadius: '14px',
            border: '1px solid rgba(255, 255, 255, 0.25)',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
            fontWeight: 800,
            fontSize: '0.84rem',
            textAlign: 'center',
            animation: 'tqSlideUpFade 0.26s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            {serviceToastMsg}
          </div>
        </div>
      )}

      {/* 🛒 Cart Modal / Bottom Drawer */}
      {showCartDrawer && (
        <div
          onClick={() => setShowCartDrawer(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.72)',
            backdropFilter: 'blur(6px)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            animation: 'sheetBackdropFade 0.2s ease-out'
          }}
        >
          {(() => {
            const isCinemaSeatCart = isCinemaVenue && !isCounterSpace && (currentSpaceType === 'cinema_seat' || currentSpaceType === 'cinema');
            const isAddon = !isCounterSpace && !isCinemaSeatCart && Boolean((activeOrderId || lastActiveTableOrderIdRef.current) && activeOrderTrack && ['pending', 'accepted', 'kitchen', 'preparing', 'ready', 'served'].includes(String(activeOrderTrack.status || '').toLowerCase()));
            const nextRound = (Number(activeOrderTrack?.current_round) || Number(activeOrderTrack?.round_number) || 1) + 1;
            const sym = getCurrencySymbol(info?.currency_symbol);
            const cartTotal = cartItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
            const subtotal = cartTotal;
            const { isGst, gstRate, cgst, sgst, packagingCharge, serviceCharge, serviceChargeRate, grandTotal } = computeCustomerOrderCharges(subtotal, info, isCounterSpace);
            const totalItemCount = cartItems.reduce((acc, i) => acc + i.quantity, 0);

            return (
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  background: 'var(--theme-modal-bg, #FFFFFF)',
                  borderRadius: '24px 24px 0 0',
                  maxWidth: '520px',
                  width: '100%',
                  boxShadow: '0 -12px 40px rgba(0,0,0,0.45)',
                  border: '1.5px solid var(--theme-modal-border, var(--border-light, transparent))',
                  borderBottom: 'none',
                  maxHeight: '90dvh',
                  boxSizing: 'border-box',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  animation: 'sheetSlideUp 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
                  color: 'var(--text-dark)'
                }}
              >
                {/* Pinned Header */}
                <div style={{
                  padding: '10px 18px 12px',
                  borderBottom: '1px solid var(--border-light)',
                  flexShrink: 0,
                  background: 'var(--theme-modal-bg, #FFFFFF)'
                }}>
                  <div style={{
                    width: '38px',
                    height: '4px',
                    borderRadius: '9999px',
                    background: '#CBD5E1',
                    margin: '0 auto 10px'
                  }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ fontSize: '1.05rem', color: 'var(--theme-price-color, var(--primary-emerald))', display: 'block' }}>
                        {isAddon
                          ? (lang === 'hi' ? `🛒 राउंड ${nextRound} (अतिरिक्त आइटम)` : `🛒 Round ${nextRound} (Add-on Items)`)
                          : (lang === 'hi' ? `🛒 मेरे ऑर्डर आइटम (${totalItemCount})` : `🛒 My Order Items (${totalItemCount})`)}
                      </strong>
                      {(isAddon || effectiveTableNum) && (
                        <span style={{ fontSize: '0.72rem', color: isAddon ? '#059669' : 'var(--text-muted, #64748B)', fontWeight: 800 }}>
                          {isAddon ? (lang === 'hi' ? 'सक्रिय सत्र: ' : 'Active Session: ') : ''}
                          {getDynamicSpaceLabel() || (isHotelVenue ? `${lang === 'hi' ? 'रूम' : 'Room'} ${effectiveTableNum || '101'}` : isCinemaVenue ? `${lang === 'hi' ? 'सीट' : 'Seat'} ${effectiveTableNum || '1'}` : isCounterSpace ? (lang === 'hi' ? 'काउंटर' : 'Counter') : `${lang === 'hi' ? 'टेबल' : 'Table'} ${effectiveTableNum || '1'}`)}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      {cartItems.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearCart}
                          aria-label={lang === 'hi' ? 'कार्ट खाली करें' : 'Clear cart'}
                          style={{
                            background: 'var(--bg-secondary, #F1F5F9)',
                            color: 'var(--danger-text, #DC2626)',
                            border: '1px solid var(--border-light, #E2E8F0)',
                            borderRadius: '9999px',
                            padding: '5px 10px',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            lineHeight: 1
                          }}
                        >
                          <Trash2 size={12} />
                          <span>{lang === 'hi' ? 'साफ़ करें' : 'Clear'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={lang === 'hi' ? 'कार्ट बंद करें' : 'Close cart'}
                        onClick={() => setShowCartDrawer(false)}
                        style={{
                          background: 'var(--bg-secondary, #F3F4F6)',
                          color: 'var(--text-dark, #374151)',
                          border: 'none',
                          width: '32px',
                          height: '32px',
                          padding: 0,
                          borderRadius: '50%',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          lineHeight: 1,
                          flexShrink: 0
                        }}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                </div>

                {cartItems.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '44px 18px', color: 'var(--text-muted)' }}>
                    <MessageSquare size={40} color="#10B981" style={{ marginBottom: '10px', opacity: 0.6 }} />
                    <p style={{ fontSize: '0.95rem', margin: '0 0 6px 0', fontWeight: 800, color: 'var(--text-dark)' }}>
                      {lang === 'hi' ? 'आपका ऑर्डर कार्ट खाली है।' : 'Your order cart is empty.'}
                    </p>
                    <p style={{ fontSize: '0.8rem', opacity: 0.75, margin: 0 }}>
                      {lang === 'hi' ? <>आइटम जोड़ने के लिए किसी भी डिश पर <strong>"+ जोड़ें"</strong> दबाएं!</> : <>Tap <strong>"+ ADD"</strong> on any item to add items!</>}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Scrollable Cart Items + Order Form Area */}
                    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {isAddon && (
                        <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '8px 12px', borderRadius: '12px', fontSize: '0.78rem', color: '#065F46', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span>🔄</span>
                          <span>
                            {(() => {
                              const activeType = (currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
                              const isCounter = activeType === 'counter' || String(effectiveTableNum).toLowerCase().includes('counter');
                              const isCin = activeType === 'cinema_seat' || activeType === 'cinema' || String(effectiveTableNum).toLowerCase().includes('screen') || String(effectiveTableNum).toLowerCase().includes('seat');
                              const isRoom = activeType === 'room' || String(effectiveTableNum).toLowerCase().includes('room');
                              if (isCounter) return lang === 'hi' ? <>ये नए आइटम <strong>राउंड {nextRound} डिस्पैच</strong> के रूप में आपके काउंटर ऑर्डर में जुड़ेंगे।</> : <>These new items will be sent as <strong>Round {nextRound} Dispatch</strong> and added to your counter order.</>;
                              if (isCin) return lang === 'hi' ? <>ये नए आइटम <strong>राउंड {nextRound} KOT</strong> के रूप में आपके चल रहे सीट ऑर्डर में जुड़ेंगे।</> : <>These new items will be sent as <strong>Round {nextRound} KOT</strong> and merged with your running seat order/bill.</>;
                              if (isRoom) return lang === 'hi' ? <>ये नए आइटम <strong>राउंड {nextRound} KOT</strong> के रूप में आपके चल रहे रूम बिल में जुड़ेंगे।</> : <>These new items will be sent as <strong>Round {nextRound} KOT</strong> and merged with your running room order/bill.</>;
                              return lang === 'hi' ? <>ये नए आइटम <strong>राउंड {nextRound} KOT</strong> के रूप में आपके चल रहे टेबल बिल में जुड़ेंगे।</> : <>These new items will be sent as <strong>Round {nextRound} KOT</strong> and merged with your running table bill.</>;
                            })()}
                          </span>
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flexShrink: 0 }}>
                        {cartItems.map((item) => {
                          const itemKey = item.key || item.dish.id;
                          const itemDisplayName = (lang === 'hi' && item.dish?.name_hi) ? item.dish.name_hi : item.dish?.name;
                          return (
                            <div key={itemKey} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexShrink: 0, background: 'var(--theme-card-bg, var(--bg-card, #FFFFFF))', padding: '10px 12px', borderRadius: '12px', border: '1px solid var(--theme-card-border, var(--border-light))' }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <strong style={{ fontSize: '0.9rem', color: 'var(--text-dark)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', lineHeight: 1.3 }}>
                                  <span>{itemDisplayName}</span>
                                  {item.isCombo ? (
                                    <span style={{ background: '#D1FAE5', color: '#059669', fontSize: '0.66rem', padding: '2px 6px', borderRadius: '4px', border: '1px solid #6EE7B7', fontWeight: 900 }}>
                                      COMBO
                                    </span>
                                  ) : item.portion && (
                                    <span style={{ background: '#FEF3C7', color: '#B45309', fontSize: '0.68rem', padding: '2px 6px', borderRadius: '4px', border: '1px solid #FCD34D', fontWeight: 900 }}>
                                      {item.portion}
                                    </span>
                                  )}
                                </strong>
                                {item.isCombo && item.comboIncludes && (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                                    📦 {item.comboIncludes}
                                  </span>
                                )}
                                {item.modifiers && item.modifiers.length > 0 && (
                                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '4px', marginBottom: '2px' }}>
                                    {item.modifiers.map((m, mIdx) => (
                                      <span key={mIdx} style={{ fontSize: '0.68rem', background: 'var(--bg-secondary, #F1F5F9)', color: 'var(--text-dark, #334155)', padding: '1px 6px', borderRadius: '4px', border: '1px solid var(--border-light, #CBD5E1)', fontWeight: 700 }}>
                                        + {m.name} (+{sym}{formatPriceNumber(m.price)})
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                                  <span style={{ fontSize: '0.82rem', color: 'var(--theme-price-color, var(--primary-emerald, #064E3B))', fontWeight: 800 }}>
                                    {sym}{formatPriceNumber(item.price)} x {item.quantity} = {sym}{formatPriceNumber(item.price * item.quantity)}
                                  </span>
                                  {item.regular_price && item.regular_price > item.price && (
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94A3B8)', textDecoration: 'line-through' }}>
                                      {sym}{formatPriceNumber(item.regular_price * item.quantity)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                {/* Unified − qty + Stepper Pill */}
                                <div style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '2px',
                                  height: '32px',
                                  padding: '2px',
                                  borderRadius: '9999px',
                                  background: 'var(--bg-secondary, #F8FAFC)',
                                  border: '1.5px solid var(--primary-emerald, #059669)',
                                  flexShrink: 0
                                }}>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateCartQuantity(itemKey, -1)}
                                    aria-label="Decrease quantity"
                                    style={{
                                      background: 'var(--theme-card-bg, #FFFFFF)',
                                      color: 'var(--text-dark, #0F172A)',
                                      border: '1px solid var(--border-light, #CBD5E1)',
                                      width: '26px',
                                      height: '26px',
                                      padding: 0,
                                      borderRadius: '50%',
                                      fontWeight: 900,
                                      cursor: 'pointer',
                                      fontSize: '0.95rem',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      lineHeight: 1,
                                      flexShrink: 0
                                    }}
                                  >
                                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                      <path d="M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                                    </svg>
                                  </button>
                                  <span style={{ fontSize: '0.86rem', fontWeight: 900, color: 'var(--text-dark)', minWidth: '22px', textAlign: 'center', lineHeight: 1 }}>
                                    {item.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateCartQuantity(itemKey, 1)}
                                    aria-label="Increase quantity"
                                    style={{
                                      background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                                      color: 'var(--theme-btn-text, #FFFFFF)',
                                      border: 'none',
                                      width: '26px',
                                      height: '26px',
                                      padding: 0,
                                      borderRadius: '50%',
                                      fontWeight: 900,
                                      cursor: 'pointer',
                                      fontSize: '0.95rem',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      lineHeight: 1,
                                      flexShrink: 0
                                    }}
                                  >
                                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                                      <path d="M6 2.5V9.5M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                                    </svg>
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleRemoveFromCart(itemKey)}
                                  aria-label="Remove item"
                                  title="Remove item"
                                  style={{
                                    background: '#FEE2E2',
                                    color: '#DC2626',
                                    border: '1px solid #FECACA',
                                    width: '28px',
                                    height: '28px',
                                    padding: 0,
                                    borderRadius: '50%',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    lineHeight: 1,
                                    flexShrink: 0
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--border-light)', paddingTop: '12px', flexShrink: 0 }}>
                        {/* 🛎️ Service Mode / Dining Choice (Available in both Initial & Add-on Rounds) */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {isCounterSpace ? (
                            <div style={{
                              background: 'rgba(16, 185, 129, 0.10)',
                              border: '1px solid rgba(5, 150, 105, 0.4)',
                              borderRadius: '10px',
                              padding: '6px 10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              color: 'var(--text-dark, #0F172A)'
                            }}>
                              <span>⚡</span>
                              <span>{lang === 'hi' ? 'काउंटर पिकअप — पैकिंग के बाद पिकअप टोकन मिलेगा' : 'Counter Pickup — Pickup token assigned after packing'}</span>
                            </div>
                          ) : isCinemaVenue ? (
                            <div style={{
                              background: 'var(--callout-bg, rgba(56, 189, 248, 0.10))',
                              border: '1px solid var(--callout-border, rgba(2, 132, 199, 0.35))',
                              borderRadius: '10px',
                              padding: '6px 10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              color: 'var(--callout-text, #0369A1)'
                            }}>
                              <span>🎬</span>
                              <span>{lang === 'hi' ? 'सीट डिलीवरी — ऑर्डर सीधे आपकी सिनेमा सीट पर आएगा' : 'In-Seat Delivery — Delivered straight to your cinema seat'}</span>
                            </div>
                          ) : isHotelVenue ? (
                            <div style={{
                              background: 'var(--callout-bg, rgba(245, 158, 11, 0.10))',
                              border: '1px solid var(--callout-border, rgba(217, 119, 6, 0.35))',
                              borderRadius: '10px',
                              padding: '6px 10px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              color: 'var(--callout-text, #B45309)'
                            }}>
                              <span>🏨</span>
                              <span>{lang === 'hi' ? 'इन-रूम डाइनिंग — सीधे आपके रूम के दरवाज़े तक' : 'In-Room Dining — Delivered straight to your room door'}</span>
                            </div>
                          ) : (
                            <>
                              {/* 🍽️ Dine-In vs 📦 Takeaway Mode Toggle */}
                              <div style={{
                                display: 'flex',
                                background: 'var(--bg-secondary, #F1F5F9)',
                                padding: '3px',
                                borderRadius: '12px',
                                marginBottom: '2px',
                                gap: '4px'
                              }}>
                                <button
                                  type="button"
                                  onClick={() => setOrderTypeChoice('dine_in')}
                                  style={{
                                    flex: 1,
                                    padding: '8px 10px',
                                    borderRadius: '9px',
                                    border: 'none',
                                    fontSize: '0.80rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '6px',
                                    transition: 'all 0.15s ease',
                                    background: orderTypeChoice === 'dine_in' ? 'var(--theme-card-bg, #FFFFFF)' : 'transparent',
                                    color: orderTypeChoice === 'dine_in' ? 'var(--text-dark, #0F172A)' : 'var(--text-muted, #64748B)',
                                    boxShadow: orderTypeChoice === 'dine_in' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none'
                                  }}
                                >
                                  <span>🍽️</span>
                                  <span>{lang === 'hi' ? 'डाइन-इन' : 'Dine-In'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOrderTypeChoice('takeaway')}
                                  style={{
                                    flex: 1,
                                    padding: '8px 10px',
                                    borderRadius: '9px',
                                    border: 'none',
                                    fontSize: '0.80rem',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '6px',
                                    transition: 'all 0.15s ease',
                                    background: orderTypeChoice === 'takeaway' ? 'var(--primary-emerald, #10B981)' : 'transparent',
                                    color: orderTypeChoice === 'takeaway' ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-muted, #64748B)',
                                    boxShadow: orderTypeChoice === 'takeaway' ? '0 1px 4px rgba(16,185,129,0.3)' : 'none'
                                  }}
                                >
                                  <span>📦</span>
                                  <span>{lang === 'hi' ? 'टेकअवे / पार्सल' : 'Takeaway / Parcel'}</span>
                                </button>
                              </div>

                              {orderTypeChoice === 'takeaway' && (
                                <div style={{
                                  background: 'var(--callout-bg, #FFFBEB)',
                                  border: '1px solid var(--callout-border, #FDE68A)',
                                  borderRadius: '10px',
                                  padding: '6px 10px',
                                  fontSize: '0.74rem',
                                  color: 'var(--callout-text, #92400E)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px'
                                }}>
                                  <span>📦</span>
                                  <span>{lang === 'hi' ? <><strong>टेकअवे मोड:</strong> खाना पैक किया जाएगा और आपको पिकअप टोकन मिलेगा।</> : <><strong>Takeaway Mode:</strong> Food will be packed. A Pickup Token will be assigned.</>}</span>
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {/* Customer Information (Name, Mobile, and Space input only if not scanned) - Locked for Add-on Rounds */}
                        {!isAddon && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {!effectiveTableNum && (
                              <div>
                                <label style={{ fontSize: '0.70rem', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                                  {(() => {
                                    const activeType = (currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
                                    const isCounter = isCounterSpace || activeType === 'counter';
                                    const isCin = isCinemaVenue && !isCounter;
                                    const isRoom = !isCin && !isCounter && (isHotelVenue || activeType === 'room');
                                    const isCabin = activeType === 'cabin';
                                    const isVip = activeType === 'vip';
                                    if (isCounter) return lang === 'hi' ? 'काउंटर' : 'COUNTER';
                                    if (isCin) return lang === 'hi' ? 'सीट' : 'SEAT';
                                    if (isRoom) return lang === 'hi' ? 'रूम' : 'ROOM';
                                    if (isCabin) return lang === 'hi' ? 'केबिन' : 'CABIN';
                                    if (isVip) return 'VIP';
                                    return lang === 'hi' ? 'टेबल' : 'TABLE';
                                  })()}
                                </label>
                                <input
                                  type="text"
                                  value={orderTableInput}
                                  onChange={(e) => setOrderTableInput(e.target.value)}
                                  placeholder="e.g. 1"
                                  style={{
                                    width: '100%',
                                    padding: '7px 10px',
                                    borderRadius: '10px',
                                    border: '1.5px solid var(--border-light, #CBD5E1)',
                                    fontSize: '1rem',
                                    boxSizing: 'border-box',
                                    fontWeight: 800,
                                    background: 'var(--theme-input-bg, #FFFFFF)',
                                    color: 'var(--text-dark, #0F172A)'
                                  }}
                                />
                              </div>
                            )}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                              <div style={{ minWidth: 0 }}>
                                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: isCounterSpace ? '#B45309' : 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                                  {isCounterSpace
                                    ? (lang === 'hi' ? 'नाम * (ज़रूरी)' : 'NAME * (REQUIRED)')
                                    : (lang === 'hi' ? 'नाम (वैकल्पिक)' : 'NAME (OPTIONAL)')}
                                </label>
                                <input
                                  type="text"
                                  value={customerNameInput}
                                  onChange={(e) => setCustomerNameInput(e.target.value)}
                                  placeholder="e.g. Rahul"
                                  style={{ width: '100%', padding: '7px 10px', borderRadius: '10px', border: '1.5px solid var(--border-light, #CBD5E1)', fontSize: '1rem', boxSizing: 'border-box', background: 'var(--theme-input-bg, #FFFFFF)', color: 'var(--text-dark, #0F172A)' }}
                                />
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                                  📞 {lang === 'hi' ? 'मोबाइल (वैकल्पिक)' : 'MOBILE (OPTIONAL)'}
                                </label>
                                <input
                                  type="tel"
                                  inputMode="numeric"
                                  maxLength="10"
                                  value={customerPhoneInput}
                                  onChange={(e) => setCustomerPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                  placeholder="9876543210"
                                  style={{ width: '100%', padding: '7px 10px', borderRadius: '10px', border: customerPhoneInput && customerPhoneInput.length < 10 ? '1.5px solid #F59E0B' : '1.5px solid var(--border-light, #CBD5E1)', fontSize: '1rem', boxSizing: 'border-box', background: 'var(--theme-input-bg, #FFFFFF)', color: 'var(--text-dark, #0F172A)' }}
                                />
                              </div>
                            </div>
                            {customerPhoneInput && customerPhoneInput.length > 0 && customerPhoneInput.length < 10 && (
                              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#D97706' }}>
                                {lang === 'hi' ? 'कृपया पूरा 10-अंकीय मोबाइल नंबर दर्ज करें (या खाली छोड़ दें)' : 'Enter all 10 digits or leave blank'}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 🎬 Cinema Delivery Timing (Now vs Interval Rush Batch) */}
                        {isCinemaVenue && !isCounterSpace && (info?.interval_rush_mode_enabled !== false && info?.permissions?.interval_rush_mode_enabled !== false) && (() => {
                          const scrMatch = String(effectiveTableNum || currentTableNum || '').match(/^(?:S|Screen\s*)(\d+)/i);
                          const scrNum = scrMatch ? Number(scrMatch[1]) : null;
                          const activeShow = Array.isArray(info?.cinema_roster?.shows)
                            ? info.cinema_roster.shows.find(s => !scrNum || Number(s.screen_number) === scrNum)
                            : null;
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--text-muted)' }}>
                                🎬 {lang === 'hi' ? 'डिलीवरी का समय चुनें' : 'WHEN DO YOU WANT IT AT YOUR SEAT?'}
                              </label>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                {[
                                  {
                                    id: 'now',
                                    title: lang === 'hi' ? '⚡ अभी डिलीवर करें' : '⚡ Deliver Now',
                                    sub: lang === 'hi' ? 'तुरंत सीट पर लाएं' : 'Prepare immediately'
                                  },
                                  {
                                    id: 'interval',
                                    title: lang === 'hi' ? '⏸️ इंटरवल में लाएं' : '⏸️ At Interval',
                                    sub: activeShow
                                      ? `🎬 ${activeShow.movie_title} · ${activeShow.interval_at}`
                                      : (lang === 'hi' ? 'गरम इंटरवल बैच में' : 'Fresh during intermission')
                                  }
                                ].map((opt) => {
                                  const active = deliverySlotChoice === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      className="tq-tap"
                                      onClick={() => { triggerHaptic('light'); setDeliverySlotChoice(opt.id); }}
                                      style={{
                                        padding: '8px 10px',
                                        borderRadius: '11px',
                                        border: active ? '1.5px solid var(--theme-primary, #F59E0B)' : '1px solid var(--border-light, #CBD5E1)',
                                        background: active ? 'var(--theme-nav-active, #064E3B)' : 'var(--bg-secondary, #F8FAFC)',
                                        color: active ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark, #0F172A)',
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '2px'
                                      }}
                                    >
                                      <span style={{ fontSize: '0.76rem', fontWeight: 900 }}>{opt.title}</span>
                                      <span style={{ fontSize: '0.66rem', opacity: active ? 0.9 : 0.72, fontWeight: 600 }}>{opt.sub}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}

                        {/* 🏨 Hotel Room Delivery Schedule (Deliver Now vs Scheduled Time) */}
                        {isHotelVenue && !isCounterSpace && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <label style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--text-muted)' }}>
                              ⏰ {lang === 'hi' ? 'डिलीवरी का समय (वैकल्पिक)' : 'ROOM DELIVERY TIME'}
                            </label>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {[
                                { val: '', label: lang === 'hi' ? '⚡ अभी लाएं' : '⚡ Deliver Now' },
                                { val: '08:00 AM (Breakfast)', label: '🌅 8:00 AM' },
                                { val: '01:00 PM (Lunch)', label: '☀️ 1:00 PM' },
                                { val: '08:00 PM (Dinner)', label: '🌙 8:00 PM' }
                              ].map((slot) => {
                                const active = hotelScheduleSlot === slot.val;
                                return (
                                  <button
                                    key={slot.val || 'now'}
                                    type="button"
                                    onClick={() => setHotelScheduleSlot(slot.val)}
                                    style={{
                                      padding: '6px 10px',
                                      borderRadius: '999px',
                                      border: active ? '1.5px solid var(--primary)' : '1px solid var(--border-light, #CBD5E1)',
                                      background: active ? 'var(--primary)' : 'var(--theme-input-bg, #FFFFFF)',
                                      color: active ? '#FFFFFF' : 'var(--text-dark, #0F172A)',
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    {slot.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* 💳 Payment Options (All Spaces: PhonePe Payment Gateway / Room Folio / Pay Later) */}
                        {isDirectOrderingActive && (hasPgOptGlobal || isCinemaSeatPayCtx || isHotelVenue) && (() => {
                          const isHotelRoomPayCtx = Boolean(isHotelVenue && !isCounterSpace);
                          const payLaterTitle = isCinemaSeatPayCtx
                            ? (lang === 'hi' ? '🪑 सीट पर भुगतान' : '🪑 Pay at Seat')
                            : isHotelRoomPayCtx
                              ? (lang === 'hi' ? '🏨 रूम बिल में जोड़ें' : '🏨 Add to Room Bill')
                              : isCounterSpace
                                ? (lang === 'hi' ? '🏪 काउंटर पर भुगतान' : '🏪 Pay at Counter')
                                : (lang === 'hi' ? '💵 बाद में / कैश' : '💵 Pay Later / Cash');
                          const payLaterSub = isCinemaSeatPayCtx
                            ? (lang === 'hi' ? 'डिलीवरी पर कैश/कार्ड' : 'Pay runner on delivery')
                            : isHotelRoomPayCtx
                              ? (lang === 'hi' ? 'चेक-आउट पर एक साथ पे करें' : 'Pay at check-out')
                              : isCounterSpace
                                ? (lang === 'hi' ? 'काउंटर पर भुगतान करें' : 'Cash or QR at counter')
                                : (lang === 'hi' ? 'बिल पर भुगतान करें' : 'Pay on final bill');
                          const opts = [];
                          if (hasPgOptGlobal) {
                            opts.push({
                              id: 'phonepe_pg',
                              title: lang === 'hi' ? '💳 PhonePe / ऑनलाइन पे' : '💳 Pay via PhonePe',
                              sub: lang === 'hi' ? 'UPI, कार्ड, वॉलेट (PhonePe)' : 'UPI, Cards, Wallets'
                            });
                          }
                          if (allowPayLaterGlobal) {
                            opts.push({
                              id: isHotelRoomPayCtx ? 'room_folio' : (isCounterSpace ? 'pay_at_counter' : 'pay_at_seat'),
                              title: payLaterTitle,
                              sub: payLaterSub
                            });
                          }
                          if (opts.length === 0) {
                            if (!isCinemaSeatPayCtx) return null;
                            return (
                              <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--callout-bg, #FEF3C7)', border: '1px solid var(--callout-border, #F59E0B)', color: 'var(--callout-text, #92400E)', fontSize: '0.76rem', fontWeight: 700 }}>
                                {lang === 'hi'
                                  ? '⚠️ इस सिनेमा में अभी ऑनलाइन पेमेंट गेटवे सेट नहीं है। कृपया काउंटर से ऑर्डर करें।'
                                  : '⚠️ Online payment gateway is not configured for this cinema yet. Please order at the concession counter.'}
                              </div>
                            );
                          }

                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--text-muted)' }}>
                                💳 {lang === 'hi' ? 'भुगतान विकल्प चुनें' : 'PAYMENT METHOD'}
                              </label>
                              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(opts.length, 3)}, 1fr)`, gap: '6px' }}>
                                {opts.map((opt) => {
                                  const selected = resolvedCartPaymentChoice === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      className="tq-tap"
                                      onClick={() => {
                                        triggerHaptic('light');
                                        setCinemaPaymentChoice(opt.id);
                                        if (opt.id !== 'upi_direct') {
                                          setUpiPrepaidConfirmed(false);
                                        }
                                      }}
                                      style={{
                                        padding: '8px 8px',
                                        borderRadius: '10px',
                                        border: selected ? '1.5px solid var(--theme-primary, #F59E0B)' : '1px solid var(--border-light, #CBD5E1)',
                                        background: selected ? 'var(--theme-nav-active, #064E3B)' : 'var(--bg-secondary, #F8FAFC)',
                                        color: selected ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark, #0F172A)',
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '2px'
                                      }}
                                    >
                                      <span style={{ fontSize: '0.74rem', fontWeight: 900 }}>{opt.title}</span>
                                      <span style={{ fontSize: '0.64rem', opacity: selected ? 0.9 : 0.72, fontWeight: 600 }}>{opt.sub}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              {resolvedCartPaymentChoice === 'upi_direct' && (
                                <div style={{
                                  background: 'var(--callout-bg, #FFFBEB)',
                                  border: '1.5px solid var(--callout-border, #FDE68A)',
                                  borderRadius: '12px',
                                  padding: '10px 12px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '8px'
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                    {upiPrepaidQrUrl && (
                                      <img
                                        src={upiPrepaidQrUrl}
                                        alt="Merchant UPI QR"
                                        style={{ width: '88px', height: '88px', borderRadius: '8px', background: '#FFFFFF', padding: '4px', border: '1px solid #E2E8F0', flexShrink: 0 }}
                                      />
                                    )}
                                    <div style={{ flex: 1, minWidth: '160px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                      <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--callout-text, #92400E)' }}>
                                        {lang === 'hi'
                                          ? `पहले ${sym}${formatPriceNumber(cartPayGrandTotal)} UPI से पे करें, फिर नीचे ऑर्डर कन्फर्म करें:`
                                          : `Pay ${sym}${formatPriceNumber(cartPayGrandTotal)} via UPI first, then confirm below:`}
                                      </div>
                                      {cartUpiId && (
                                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #64748B)', fontWeight: 700, wordBreak: 'break-all' }}>
                                          UPI ID: {cartUpiId}
                                        </div>
                                      )}
                                      {cartUpiDeepLink && (
                                        <a
                                          href={cartUpiDeepLink}
                                          style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px',
                                            padding: '7px 10px',
                                            borderRadius: '8px',
                                            background: '#0F172A',
                                            color: '#FFFFFF',
                                            fontSize: '0.74rem',
                                            fontWeight: 800,
                                            textDecoration: 'none',
                                            width: 'fit-content'
                                          }}
                                        >
                                          📲 {lang === 'hi' ? 'UPI ऐप खोलें' : 'Open UPI App'}
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      triggerHaptic('light');
                                      setUpiPrepaidConfirmed(prev => !prev);
                                    }}
                                    style={{
                                      width: '100%',
                                      padding: '8px 10px',
                                      borderRadius: '8px',
                                      border: upiPrepaidConfirmed ? '1.5px solid var(--alert-success-border, #16A34A)' : '1px solid var(--border-light, #CBD5E1)',
                                      background: upiPrepaidConfirmed ? 'var(--alert-success-bg, #DCFCE7)' : 'var(--theme-input-bg, #FFFFFF)',
                                      color: upiPrepaidConfirmed ? 'var(--alert-success-text, #166534)' : 'var(--text-dark, #334155)',
                                      fontSize: '0.76rem',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '8px'
                                    }}
                                  >
                                    <span>{upiPrepaidConfirmed ? '✅' : '⬜'}</span>
                                    <span>
                                      {lang === 'hi'
                                        ? `मैंने ${sym}${formatPriceNumber(cartPayGrandTotal)} का UPI पेमेंट पूरा कर दिया है`
                                        : `I have completed ${sym}${formatPriceNumber(cartPayGrandTotal)} UPI payment`}
                                    </span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* 📝 Cooking / Kitchen Instructions (Collapsible to keep Cart sleek) */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => { triggerHaptic('light'); setShowCartNotes(prev => !prev); }}
                            style={{
                              width: '100%',
                              padding: '7px 10px',
                              borderRadius: '10px',
                              border: '1px dashed var(--border-light, #CBD5E1)',
                              background: 'var(--bg-secondary, #F8FAFC)',
                              color: 'var(--text-dark, #334155)',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '6px'
                            }}
                          >
                            <span>📝 {lang === 'hi' ? 'किचन / पैकिंग निर्देश जोड़ें (वैकल्पिक)' : 'Add cooking / packing note (optional)'}</span>
                            <span style={{ fontSize: '0.70rem', color: 'var(--text-muted)' }}>
                              {orderNotesInput.length > 0 ? `${orderNotesInput.length}/240 ` : ''}{(showCartNotes || orderNotesInput.trim().length > 0) ? '▲' : '＋'}
                            </span>
                          </button>

                          {(showCartNotes || orderNotesInput.trim().length > 0) && (
                            <>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                {(() => {
                                  const resolvedBiz = resolveBusinessProfile(info || {}).business_type;
                                  const isBakery = resolvedBiz === 'bakery_confectionery';
                                  const isSweetShop = resolvedBiz === 'sweet_shop';
                                  const isBeverageOrCafe = ['cafe', 'juice_beverage', 'ice_cream_dessert'].includes(resolvedBiz);
                                  const presetList = lang === 'hi'
                                    ? (isCinemaVenue
                                      ? ['एक्स्ट्रा बटर', 'चीज़ डिप', 'पेरी-पेरी', 'बिना बर्फ', 'गरम रखें']
                                      : isBakery
                                        ? (isPureVegResto
                                          ? ['केक पर नाम लिखें', 'गिफ्ट पैकिंग', 'कम मीठा', 'नैपकिन/चम्मच दें']
                                          : ['केक पर नाम लिखें', 'एगलेस', 'गिफ्ट पैकिंग', 'कम मीठा', 'नैपकिन/चम्मच दें'])
                                        : isSweetShop
                                          ? ['गिफ्ट पैकिंग', 'कम मीठा', 'नैपकिन/चम्मच दें', 'ताज़ा पैक करें']
                                          : isBeverageOrCafe
                                            ? ['कम चीनी', 'कम बर्फ', 'बिना चीनी', 'अलग से पैक करें']
                                            : ['कम तीखा', 'बिना प्याज-लहसुन', 'अतिरिक्त चटनी', 'चम्मच/कटलरी दें'])
                                    : (isCinemaVenue
                                      ? ['Extra Butter', 'Cheese Dip', 'Peri-Peri', 'No Ice', 'Keep Hot']
                                      : isBakery
                                        ? (isPureVegResto
                                          ? ['Message on Cake', 'Gift Packing', 'Less Sweet', 'Add Cutlery/Napkins']
                                          : ['Message on Cake', 'Eggless', 'Gift Packing', 'Less Sweet', 'Add Cutlery/Napkins'])
                                        : isSweetShop
                                          ? ['Gift Packing', 'Less Sweet', 'Add Cutlery/Napkins', 'Pack Fresh']
                                          : isBeverageOrCafe
                                            ? ['Less Sugar', 'Less Ice', 'No Sugar', 'Pack Separately']
                                            : ['Less Spicy', 'No Onion/Garlic', 'Extra Chutney', 'Send Cutlery']);

                                  return presetList.map((chip) => {
                                    const currentParts = orderNotesInput
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean);
                                    const isSelected = currentParts.some((p) => p.toLowerCase() === chip.toLowerCase());
                                    return (
                                      <button
                                        key={chip}
                                        type="button"
                                        className="tq-tap"
                                        onClick={() => {
                                          triggerHaptic('light');
                                          if (isSelected) {
                                            setOrderNotesInput(currentParts.filter((p) => p.toLowerCase() !== chip.toLowerCase()).join(', '));
                                          } else {
                                            const next = [...currentParts, chip].join(', ').slice(0, 240);
                                            setOrderNotesInput(next);
                                          }
                                        }}
                                        style={{
                                          padding: '4px 9px',
                                          borderRadius: '9999px',
                                          border: isSelected
                                            ? '1.5px solid var(--theme-primary, #10B981)'
                                            : '1px solid var(--border-light, #CBD5E1)',
                                          background: isSelected
                                            ? 'var(--theme-nav-active, #064E3B)'
                                            : 'var(--bg-secondary, #F8FAFC)',
                                          color: isSelected
                                            ? 'var(--theme-nav-active-text, #FFFFFF)'
                                            : 'var(--text-dark, #334155)',
                                          fontSize: '0.70rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                          lineHeight: 1.3
                                        }}
                                      >
                                        {isSelected ? '✓ ' : '+ '}{chip}
                                      </button>
                                    );
                                  });
                                })()}
                              </div>

                              <textarea
                                rows={2}
                                maxLength={240}
                                value={orderNotesInput}
                                onChange={(e) => setOrderNotesInput(e.target.value)}
                                placeholder={lang === 'hi'
                                  ? 'जैसे: कम नमक/चीनी, बच्चों के लिए हल्का, या पैकिंग निर्देश...'
                                  : 'e.g. Less oil/sugar, mild for kids, or packing request...'}
                                style={{
                                  width: '100%',
                                  padding: '8px 12px',
                                  borderRadius: '10px',
                                  border: '1.5px solid var(--border-light, #CBD5E1)',
                                  fontSize: '1rem',
                                  lineHeight: 1.35,
                                  resize: 'none',
                                  fontFamily: 'inherit',
                                  boxSizing: 'border-box',
                                  background: 'var(--theme-input-bg, #FFFFFF)',
                                  color: 'var(--text-dark, #0F172A)'
                                }}
                              />
                            </>
                          )}
                        </div>

                        {/* 🏷️ Authoritative Bill & Offer Savings Summary */}
                        {(() => {
                          const totalSavings = cartItems.reduce((sum, item) => sum + ((item.discount_amount || 0) * (item.quantity || 1)), 0);
                          if (!isGst && totalSavings <= 0 && packagingCharge <= 0 && serviceCharge <= 0) return null;
                          return (
                            <div style={{
                              background: 'var(--bg-card-soft, #F8FAFC)',
                              borderRadius: '12px',
                              padding: '10px 14px',
                              border: '1.5px solid var(--border-light, #E2E8F0)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                              fontSize: '0.8rem'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)' }}>
                                <span>{lang === 'hi' ? 'आइटम्स उप-योग' : 'Items Subtotal'}</span>
                                <span>{sym}{formatPriceNumber(subtotal)}</span>
                              </div>
                              {totalSavings > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669', fontWeight: 600 }}>
                                  <span>{lang === 'hi' ? '🎉 ऑफर बचत' : '🎉 Offer Savings'}</span>
                                  <span>-{sym}{formatPriceNumber(totalSavings)}</span>
                                </div>
                              )}
                              {packagingCharge > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)' }}>
                                  <span>{lang === 'hi' ? 'पैकेजिंग शुल्क' : 'Packaging Charge'}</span>
                                  <span>{sym}{formatPriceNumber(packagingCharge)}</span>
                                </div>
                              )}
                              {serviceCharge > 0 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)' }}>
                                  <span>{lang === 'hi' ? `सर्विस चार्ज (${serviceChargeRate}%)` : `Service Charge (${serviceChargeRate}%)`}</span>
                                  <span>{sym}{formatPriceNumber(serviceCharge)}</span>
                                </div>
                              )}
                              {isGst && (
                                <>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)' }}>
                                    <span>CGST ({gstRate / 2}%)</span>
                                    <span>{sym}{formatPriceNumber(cgst)}</span>
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)' }}>
                                    <span>SGST ({gstRate / 2}%)</span>
                                    <span>{sym}{formatPriceNumber(sgst)}</span>
                                  </div>
                                </>
                              )}
                              {(isGst || packagingCharge > 0 || serviceCharge > 0) && (
                                <div style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontWeight: 800,
                                  color: 'var(--text-dark, #0F172A)',
                                  borderTop: '1px dashed var(--border-light, #CBD5E1)',
                                  paddingTop: '4px',
                                  marginTop: '2px'
                                }}>
                                  <span>{lang === 'hi' ? (isGst ? `कुल योग (${gstRate}% GST सहित)` : 'कुल देय राशि') : (isGst ? `Grand Total (Inc. ${gstRate}% GST)` : 'Grand Total')}</span>
                                  <span>{sym}{formatPriceNumber(grandTotal)}</span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Pinned Sticky Checkout Footer */}
                    <div style={{
                      padding: '12px 18px calc(16px + env(safe-area-inset-bottom, 0px))',
                      borderTop: '1px solid var(--border-light)',
                      background: 'var(--theme-modal-bg, #FFFFFF)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      flexShrink: 0
                    }}>
                      {isDirectOrderingActive && (() => {
                        const isStorePaused = info?.accepting_orders === false;
                        const isUpiGatedWait = false;
                        const isCinemaMissingPrepaid = Boolean(isCinemaSeatPayCtx && !hasPgOptGlobal);
                        const isPgLaunchingNow = Boolean(!pgSuccessAnimating && ((placingOrder && resolvedCartPaymentChoice === 'phonepe_pg') || (cinemaPrepaidOrder && cinemaPrepaidOrder._autoLaunchPg && cinemaPrepaidOrder.payment_status === 'awaiting_pg')));
                        const isCheckoutDisabled = isStorePaused || placingOrder || pgSuccessAnimating || isPgLaunchingNow || isUpiGatedWait || isCinemaMissingPrepaid;
                        return (
                          <button
                            type="button"
                            className="tq-tap"
                            onClick={handleSendDirectOrder}
                            disabled={isCheckoutDisabled}
                            style={{
                              width: '100%',
                              minHeight: '50px',
                              background: isStorePaused ? '#94A3B8' : 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
                              color: 'var(--theme-btn-text, #FFFFFF)',
                              padding: (placingOrder && !isPgLaunchingNow) ? '7px 18px' : '14px 18px',
                              borderRadius: 'var(--radius-pill)',
                              fontWeight: 900,
                              fontSize: '0.96rem',
                              border: 'none',
                              cursor: isCheckoutDisabled ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '8px',
                              boxShadow: 'var(--theme-shadow, 0 6px 20px rgba(0, 0, 0, 0.3))',
                              position: 'relative',
                              overflow: 'hidden',
                              opacity: (isStorePaused || isUpiGatedWait || isCinemaMissingPrepaid) ? 0.65 : 1
                            }}
                          >
                            {isStorePaused ? (
                              <span>{lang === 'hi' ? '⏸️ स्टोर अभी रोका गया है' : '⏸️ Store Temporarily Paused'}</span>
                            ) : isPgLaunchingNow ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }} aria-live="polite">
                                <span
                                  style={{
                                    width: '16px',
                                    height: '16px',
                                    borderRadius: '50%',
                                    border: '2px solid rgba(255, 255, 255, 0.35)',
                                    borderTopColor: '#FFFFFF',
                                    animation: 'spin 0.75s linear infinite',
                                    flexShrink: 0
                                  }}
                                />
                                <span>{lang === 'hi' ? 'पेमेंट गेटवे खुल रहा है...' : 'Opening Secure Payment Gateway...'}</span>
                              </span>
                            ) : placingOrder ? (
                              <span className="tq-truck-stage" aria-live="polite">
                                <span className="tq-truck-road" />
                                <span className="tq-truck-mover">
                                  <svg
                                    className="tq-parcel-box"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    aria-hidden="true"
                                  >
                                    <rect x="2" y="4" width="20" height="17" rx="3" fill="#D97706" stroke="#78350F" strokeWidth="1.4" />
                                    <path d="M2 9.5H22" stroke="#92400E" strokeWidth="1.4" />
                                    <rect x="9.5" y="4" width="5" height="6.5" rx="0.8" fill="#FDE68A" />
                                    <path d="M7 15H13" stroke="#FEF3C7" strokeWidth="1.5" strokeLinecap="round" />
                                  </svg>
                                  <svg
                                    className="tq-truck-svg"
                                    viewBox="0 0 68 34"
                                    fill="none"
                                    aria-hidden="true"
                                  >
                                    {/* Cargo body */}
                                    <rect x="4" y="4" width="38" height="21" rx="4" fill="#FFFFFF" />
                                    <rect x="4" y="18" width="38" height="7" rx="2" fill="#F1F5F9" />
                                    {/* Brand accent stripe */}
                                    <rect x="7" y="9" width="30" height="4.5" rx="2.2" fill="#F59E0B" />
                                    <rect x="7" y="15.5" width="16" height="2" rx="1" fill="#CBD5E1" />
                                    {/* Reverse tail-light */}
                                    <rect className="tq-truck-taillight" x="2.5" y="18.5" width="3" height="4.5" rx="1.2" fill="#EF4444" />
                                    {/* Cab */}
                                    <path d="M42 9H54.5C57.5 9 59.8 11 61 13.8L63.4 19.2C63.8 20.1 64 21 64 22V23.5C64 24.6 63.1 25.5 62 25.5H42V9Z" fill="#F8FAFC" />
                                    {/* Windshield */}
                                    <path d="M46 11.5H54.2C56.1 11.5 57.7 12.7 58.4 14.5L59.8 17.8H46V11.5Z" fill="#0F172A" fillOpacity="0.85" />
                                    {/* Headlight */}
                                    <rect x="61.5" y="20" width="3" height="3" rx="1.2" fill="#FDE047" />
                                    {/* Chassis bar */}
                                    <rect x="5" y="24" width="57" height="2.5" rx="1.2" fill="#334155" />
                                    {/* Rear wheel */}
                                    <circle cx="17" cy="27" r="5" fill="#0F172A" />
                                    <circle cx="17" cy="27" r="2.2" fill="#E2E8F0" />
                                    {/* Front wheel */}
                                    <circle cx="52" cy="27" r="5" fill="#0F172A" />
                                    <circle cx="52" cy="27" r="2.2" fill="#E2E8F0" />
                                  </svg>
                                </span>
                                <span className="tq-order-done">
                                  {orderConfirmed ? (
                                    <>
                                      <svg
                                        className="tq-order-done-check"
                                        width="20"
                                        height="20"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        aria-hidden="true"
                                      >
                                        <circle cx="12" cy="12" r="10.5" fill="rgba(255,255,255,0.22)" stroke="#FFFFFF" strokeWidth="1.8" />
                                        <path
                                          d="M7.5 12.5L10.5 15.5L16.8 9"
                                          stroke="#FFFFFF"
                                          strokeWidth="2.4"
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          pathLength="1"
                                        />
                                      </svg>
                                      <span>{lang === 'hi' ? 'ऑर्डर हो गया!' : 'Order Placed!'}</span>
                                    </>
                                  ) : (
                                    <>
                                      <span
                                        style={{
                                          width: '15px',
                                          height: '15px',
                                          borderRadius: '50%',
                                          border: '2px solid rgba(255, 255, 255, 0.35)',
                                          borderTopColor: '#FFFFFF',
                                          animation: 'spin 0.75s linear infinite',
                                          flexShrink: 0
                                        }}
                                      />
                                      <span>
                                        {resolvedCartPaymentChoice === 'phonepe_pg'
                                          ? (lang === 'hi' ? 'PhonePe गेटवे खुल रहा है...' : 'Opening PhonePe Checkout...')
                                          : (lang === 'hi' ? 'किचन में भेजा जा रहा है...' : 'Confirming Order...')}
                                      </span>
                                    </>
                                  )}
                                </span>
                              </span>
                            ) : (
                              <>
                                <Sparkles size={18} color="var(--theme-btn-text, #FDE047)" />
                                <span>
                                  {isAddon
                                    ? (orderTypeChoice === 'takeaway'
                                      ? (lang === 'hi' ? `📦 राउंड ${nextRound} पार्सल ऑर्डर दें (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})` : `📦 Place Round ${nextRound} Parcel Order (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})`)
                                      : (lang === 'hi' ? `⚡ राउंड ${nextRound} ऑर्डर कन्फर्म करें (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})` : `⚡ Confirm & Place Round ${nextRound} Order (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})`))
                                    : (() => {
                                      const activeType = (currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
                                      const isCin = isCinemaVenue && !isCounterSpace;
                                      const isRoom = !isCin && !isCounterSpace && (isHotelVenue || activeType === 'room' || String(effectiveTableNum || '').toLowerCase().includes('room'));
                                      const amtLabel = `${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)}`;
                                      if (resolvedCartPaymentChoice === 'upi_direct') {
                                        if (!upiPrepaidConfirmed) {
                                          return lang === 'hi' ? `📲 पहले ऊपर UPI पेमेंट कन्फर्म करें` : `📲 Complete & Confirm UPI Payment First`;
                                        }
                                        return lang === 'hi' ? `✓ पेमेंट कन्फर्म — ऑर्डर दें (${amtLabel})` : `✓ Payment Confirmed — Place Order (${amtLabel})`;
                                      }
                                      if (resolvedCartPaymentChoice === 'phonepe_pg') {
                                        return lang === 'hi' ? `💳 PhonePe से पे करें (${amtLabel})` : `💳 Pay via PhonePe (${amtLabel})`;
                                      }
                                      if (isCin) {
                                        if (deliverySlotChoice === 'interval') {
                                          return lang === 'hi' ? `⏸️ इंटरवल के लिए शेड्यूल करें (${amtLabel})` : `⏸️ Schedule for Interval (${amtLabel})`;
                                        }
                                        return lang === 'hi' ? `🍿 सीट पर ऑर्डर मंगवाएं (${amtLabel})` : `🍿 Deliver to Seat Now (${amtLabel})`;
                                      }
                                      if (isRoom) return lang === 'hi' ? `🛎️ रूम में ऑर्डर मंगवाएं (${amtLabel})` : `🛎️ Place In-Room Order (${amtLabel})`;
                                      return lang === 'hi' ? `⚡ ऑर्डर कन्फर्म करें (${amtLabel})` : `⚡ Confirm & Place Order (${amtLabel})`;
                                    })()}
                                </span>
                              </>
                            )}
                          </button>
                        );
                      })()}

                      {info && isFlagEnabled(info.whatsapp_enabled, true) && (
                        <button
                          type="button"
                          onClick={handleSendWhatsAppOrder}
                          style={{
                            width: '100%',
                            background: '#25D366',
                            color: '#FFFFFF',
                            padding: '12px 18px',
                            borderRadius: 'var(--radius-pill)',
                            fontWeight: 800,
                            fontSize: '0.86rem',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            boxShadow: '0 4px 14px rgba(37, 211, 102, 0.3)'
                          }}
                        >
                          <MessageSquare size={16} />
                          <span>{lang === 'hi' ? `व्हाट्सएप से ऑर्डर करें (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})` : `Order via WhatsApp (${sym}${formatPriceNumber(isGst ? grandTotal : subtotal)})`}</span>
                        </button>
                      )}

                      {!isDirectOrderingActive && !(info && isFlagEnabled(info.whatsapp_enabled, true)) && (
                        <div style={{
                          padding: '10px 12px',
                          borderRadius: '10px',
                          background: 'var(--bg-secondary, #F8FAFC)',
                          border: '1px solid var(--border-light, #E2E8F0)',
                          color: 'var(--text-muted, #64748B)',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          textAlign: 'center'
                        }}>
                          {lang === 'hi'
                            ? 'ऑर्डरिंग अभी उपलब्ध नहीं है। मेनू केवल देखने के लिए है।'
                            : 'Ordering is currently unavailable. Menu is in View-Only mode.'}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Direct Kitchen Order Success Confirmation Modal */}
      {orderSuccessModal && (() => {
        const hasToken = Boolean(orderSuccessModal.token_display || orderSuccessModal.token_number);
        const tokenCode = orderSuccessModal.token_display || `TK-${String(orderSuccessModal.token_number).padStart(2, '0')}`;
        const roundNum = Number(orderSuccessModal.round_number) || 1;
        const isAddonRound = roundNum > 1;
        const activeSpace = (orderSuccessModal?.space_type || currentSpaceType || String(info?.table_prefix || 'table')).toLowerCase();
        const isCounter = activeSpace === 'counter' || String(orderSuccessModal.table_number).toLowerCase().includes('counter');
        const isTakeaway = orderSuccessModal?.order_type === 'takeaway' || isCounter || hasToken;
        const isCin = !isCounter && !isTakeaway && (isCinemaVenue || activeSpace === 'cinema_seat' || activeSpace === 'cinema' || String(orderSuccessModal.table_number).toLowerCase().includes('screen') || String(orderSuccessModal.table_number).toLowerCase().includes('seat'));
        const isRoom = activeSpace === 'room' || String(orderSuccessModal.table_number).toLowerCase().includes('room');
        const isCabin = activeSpace === 'cabin' || String(orderSuccessModal.table_number).toLowerCase().includes('cabin');

        const destinationMsg = isTakeaway
          ? (lang === 'hi'
            ? 'आपका टेकअवे ऑर्डर किचन में भेज दिया गया है! पैक होते ही स्टाफ आपका टोकन नंबर पुकारेगा।'
            : 'Your takeaway order has been sent to the kitchen! Staff will call your token when ready for counter pickup.')
          : isCin
            ? (lang === 'hi'
              ? 'आपका ऑर्डर भेज दिया गया है! तैयार होते ही स्टाफ आपकी सीट तक लाएगा।'
              : 'Your order has been sent! Our staff will prepare and bring it to your seat shortly.')
            : isRoom
              ? (lang === 'hi'
                ? 'आपका ऑर्डर भेज दिया गया है! तैयार होते ही सीधे आपके रूम में डिलीवर किया जाएगा।'
                : 'Your order has been sent! It will be prepared fresh and delivered to your room shortly.')
              : isCabin
                ? (lang === 'hi'
                  ? 'आपका ऑर्डर भेज दिया गया है! तैयार होते ही आपके केबिन तक सर्व किया जाएगा।'
                  : 'Your order has been sent! It will be prepared and delivered to your cabin shortly.')
                : (lang === 'hi'
                  ? 'आपका ऑर्डर किचन में भेज दिया गया है! तैयार होते ही आपकी टेबल पर सर्व किया जाएगा।'
                  : 'Your order has been sent directly to the kitchen! It will be prepared and served to your table shortly.');

        const liveMatchTrack = activeOrderTrack && (
          String(activeOrderTrack.id) === String(orderSuccessModal.primary_order_id || orderSuccessModal.order_id) ||
          String(activeOrderTrack.latest_order_id || '') === String(orderSuccessModal.order_id) ||
          (orderSuccessModal.session_id && activeOrderTrack.session_id === orderSuccessModal.session_id)
        ) ? activeOrderTrack : null;
        const liveRoundsArr = Array.isArray(liveMatchTrack?.session_summary?.rounds)
          ? liveMatchTrack.session_summary.rounds
          : (Array.isArray(liveMatchTrack?.rounds) ? liveMatchTrack.rounds : []);
        const liveLatestRound = liveRoundsArr.length > 0 ? liveRoundsArr[liveRoundsArr.length - 1] : null;
        const liveModalStatus = String((liveLatestRound?.status || liveMatchTrack?.status || orderSuccessModal.status || 'pending')).toLowerCase();
        const hasLiveRoundPrepared = liveRoundsArr.some(r =>
          (r.kitchen_prepared === 1 || r.kitchen_prepared === '1' || r.kitchen_prepared === true) &&
          !['served', 'completed', 'cancelled', 'rejected'].includes(String(r.status || '').toLowerCase())
        );
        const isLiveModalPrepared = liveRoundsArr.length > 0
          ? Boolean(
            liveModalStatus === 'ready' ||
            liveLatestRound?.kitchen_prepared === 1 ||
            liveLatestRound?.kitchen_prepared === '1' ||
            liveLatestRound?.kitchen_prepared === true ||
            hasLiveRoundPrepared
          )
          : Boolean(
            liveMatchTrack?.kitchen_prepared === 1 ||
            liveMatchTrack?.kitchen_prepared === '1' ||
            liveMatchTrack?.kitchen_prepared === true ||
            liveModalStatus === 'ready'
          );
        const modalStatusLabel = liveModalStatus === 'served'
          ? (isTakeaway
            ? (lang === 'hi' ? 'काउंटर पर ऑर्डर दिया गया 🧾' : 'Picked Up / Handed Over 🧾')
            : isRoom
              ? (lang === 'hi' ? 'रूम में डिलीवर हो चुका है 🏨' : 'Delivered to Room 🏨')
              : isCin
                ? (lang === 'hi' ? 'सीट पर डिलीवर हो चुका है 🎬' : 'Delivered to Seat 🎬')
                : (lang === 'hi' ? 'सर्व हो चुका है 🍽️' : 'Served to Table 🍽️'))
          : isLiveModalPrepared
            ? (lang === 'hi' ? 'ऑर्डर तैयार है! अभी आ रहा है 🛎️' : 'Order Ready! Coming Shortly 🛎️')
            : ['accepted', 'kitchen', 'preparing'].includes(liveModalStatus)
              ? ((String((liveMatchTrack?.delivery_slot || orderSuccessModal?.delivery_slot) || '').toLowerCase() === 'interval' && Number(liveMatchTrack?.interval_batch_fired ?? orderSuccessModal?.interval_batch_fired) !== 1 && Number(liveMatchTrack?.sent_to_kds ?? orderSuccessModal?.sent_to_kds) !== 1)
                ? (lang === 'hi' ? 'स्वीकृत — इंटरवल बैच के लिए होल्ड ⏸️' : 'Accepted — Held for Interval ⏸️')
                : (lang === 'hi' ? 'स्वीकृत — किचन में बन रहा है 👨‍🍳' : 'Accepted — Preparing Now 👨‍🍳'))
              : (isAddonRound
                ? (lang === 'hi' ? 'रनिंग बिल में जुड़ा 🟢' : 'Added to Active Order 🟢')
                : (lang === 'hi' ? 'स्वीकृति की प्रतीक्षा में 🟡' : 'Pending Acceptance 🟡'));
        const modalStatusColor = (liveModalStatus === 'served' || isLiveModalPrepared)
          ? '#4ADE80'
          : ['accepted', 'kitchen', 'preparing'].includes(liveModalStatus)
            ? '#38BDF8'
            : '#FCD34D';

        return (
          <div
            key={orderSuccessModal.order_id || 'order-success'}
            onClick={() => setOrderSuccessModal(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.78)',
              backdropFilter: 'blur(8px)',
              WebkitBackdropFilter: 'blur(8px)',
              zIndex: 20000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              animation: 'tqBackdropSmooth 0.32s cubic-bezier(0.22, 1, 0.36, 1) both'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: 'var(--dock-gradient, var(--header-gradient, linear-gradient(135deg, #0A2315 0%, #143A24 100%)))',
                border: '1.5px solid rgba(255, 255, 255, 0.22)',
                borderRadius: '22px',
                maxWidth: '410px',
                width: '100%',
                maxHeight: '90dvh',
                overflowY: 'auto',
                boxSizing: 'border-box',
                padding: '22px 18px',
                textAlign: 'center',
                boxShadow: '0 24px 48px rgba(0, 0, 0, 0.45)',
                color: '#FFFFFF',
                willChange: 'transform, opacity',
                animation: 'tqOrderModalEnter 0.48s cubic-bezier(0.22, 1, 0.36, 1) both'
              }}
            >
              <div style={{ position: 'relative', width: '62px', height: '62px', margin: '0 auto 14px' }}>
                {[
                  { sx: '-38px', sy: '-24px', size: 6, bg: '#4ADE80' },
                  { sx: '38px', sy: '-22px', size: 6, bg: '#FBBF24' },
                  { sx: '-44px', sy: '12px', size: 5, bg: '#38BDF8' },
                  { sx: '44px', sy: '14px', size: 5, bg: '#4ADE80' },
                  { sx: '0px', sy: '-42px', size: 5, bg: '#FDE047' },
                  { sx: '-18px', sy: '-38px', size: 4, bg: '#A7F3D0' }
                ].map((sp, sIdx) => (
                  <span
                    key={sIdx}
                    className="tq-sparkle-dot"
                    style={{
                      width: `${sp.size}px`,
                      height: `${sp.size}px`,
                      marginLeft: `-${sp.size / 2}px`,
                      marginTop: `-${sp.size / 2}px`,
                      background: sp.bg,
                      '--sx': sp.sx,
                      '--sy': sp.sy
                    }}
                  />
                ))}
                <div
                  className="tq-check-ripple"
                  style={{
                    position: 'relative',
                    width: '62px',
                    height: '62px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #25D366 0%, #10B981 100%)',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 10px 26px rgba(16, 185, 129, 0.5)',
                    willChange: 'transform, opacity',
                    animation: 'tqCheckCircleBounce 0.54s cubic-bezier(0.34, 1.56, 0.64, 1) 0.08s both'
                  }}
                >
                  <svg className="tq-svg-check" viewBox="0 0 28 28" width="30" height="30" fill="none" aria-hidden="true">
                    <path
                      pathLength="1"
                      d="M6.5 14.5 L11.5 19.5 L21.5 9"
                      stroke="#FFFFFF"
                      strokeWidth="3.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>

              <h2 style={{
                fontSize: '1.3rem',
                fontWeight: 900,
                color: '#FFFFFF',
                margin: '0 0 6px 0',
                lineHeight: 1.25,
                animation: 'tqCardIn 0.36s cubic-bezier(0.22, 1, 0.36, 1) 0.16s both'
              }}>
                {isAddonRound
                  ? (lang === 'hi' ? `राउंड ${roundNum} आइटम जुड़ गए!` : `Round ${roundNum} Items Sent!`)
                  : (lang === 'hi' ? 'ऑर्डर सफलतापूर्वक दर्ज हो गया!' : 'Order Placed Successfully!')}
              </h2>

              <div style={{
                background: 'rgba(255, 255, 255, 0.08)',
                borderRadius: '16px',
                padding: '14px',
                margin: '14px 0',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                animation: 'tqCardIn 0.38s cubic-bezier(0.22, 1, 0.36, 1) 0.22s both'
              }}>
                {hasToken ? (
                  <div
                    className="tq-token-sheen"
                    style={{
                      background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(217, 119, 6, 0.32) 100%)',
                      border: '1.5px dashed #FBBF24',
                      borderRadius: '12px',
                      padding: '10px',
                      marginBottom: '10px',
                      textAlign: 'center'
                    }}
                  >
                    <div style={{ fontSize: '0.70rem', textTransform: 'uppercase', letterSpacing: '1.4px', color: '#FDE68A', fontWeight: 800 }}>
                      ⚡ {lang === 'hi' ? 'टेकअवे पिकअप टोकन' : 'Takeaway Pickup Token'}
                    </div>
                    <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#FFFFFF', letterSpacing: '2px', lineHeight: 1.12, margin: '4px 0' }}>
                      {tokenCode}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'rgba(255, 255, 255, 0.86)' }}>
                      {lang === 'hi' ? 'पार्सल लेने के लिए यह टोकन काउंटर पर दिखाएं' : 'Show this token at the counter to collect your order'}
                    </div>
                    {resolveBusinessOrderNumber(orderSuccessModal) && (
                      <div style={{ fontSize: '0.74rem', color: '#FDE68A', fontWeight: 900, marginTop: '4px' }}>
                        {formatOrderLabel(orderSuccessModal, lang)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ fontSize: '1.12rem', fontWeight: 900, color: '#4ADE80', marginBottom: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span>{formatCustomerLocation(orderSuccessModal.table_number, orderSuccessModal.space_type || currentSpaceType)}</span>
                    {resolveBusinessOrderNumber(orderSuccessModal) && (
                      <span style={{ fontSize: '0.74rem', padding: '2px 8px', borderRadius: '9999px', background: 'rgba(255, 255, 255, 0.18)', color: '#FFFFFF', fontWeight: 900 }}>
                        {formatOrderLabel(orderSuccessModal, lang)}
                      </span>
                    )}
                    {isAddonRound && (
                      <span style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: '9999px', background: 'rgba(255, 255, 255, 0.16)', color: '#FDE68A' }}>
                        {lang === 'hi' ? `राउंड ${roundNum}` : `Round ${roundNum}`}
                      </span>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.8)' }}>
                    {lang === 'hi' ? 'स्थिति:' : 'Status:'}
                  </span>
                  <strong style={{ fontSize: '0.80rem', color: modalStatusColor }}>
                    {modalStatusLabel}
                  </strong>
                </div>

                {(isCin || orderSuccessModal.delivery_code || orderSuccessModal.delivery_slot === 'interval') && (
                  <div style={{
                    marginTop: '10px',
                    paddingTop: '10px',
                    borderTop: '1px dashed rgba(255, 255, 255, 0.2)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '6px'
                  }}>
                    {orderSuccessModal.delivery_slot === 'interval' && (
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 900,
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        background: 'rgba(245, 158, 11, 0.25)',
                        border: '1px solid rgba(251, 191, 36, 0.55)',
                        color: '#FDE68A'
                      }}>
                        {lang === 'hi' ? '⏸️ इंटरवल डिलीवरी के लिए शेड्यूल्ड' : '⏸️ Scheduled for Interval Delivery'}
                      </span>
                    )}
                    {orderSuccessModal.delivery_code && (
                      <div style={{
                        background: 'rgba(0, 0, 0, 0.35)',
                        border: '1.5px solid #FBBF24',
                        borderRadius: '10px',
                        padding: '6px 14px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px'
                      }}>
                        <span style={{ fontSize: '0.70rem', color: '#FDE68A', fontWeight: 800, textTransform: 'uppercase' }}>
                          {lang === 'hi' ? 'सीट कोड:' : 'Seat Code:'}
                        </span>
                        <span style={{ fontSize: '1.2rem', fontWeight: 900, color: '#FFFFFF', letterSpacing: '2px' }}>
                          {orderSuccessModal.delivery_code}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {orderSuccessModal._priceAdjustedFrom !== undefined && orderSuccessModal.subtotal_amount !== undefined && (
                <div style={{
                  margin: '0 0 12px 0',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  background: 'rgba(254, 243, 199, 0.16)',
                  border: '1px solid rgba(253, 224, 71, 0.45)',
                  color: '#FDE68A',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  lineHeight: 1.4
                }}>
                  {lang === 'hi'
                    ? `नोट: ताज़ा ऑफर/मेनू दर के अनुसार सबटोटल ${getCurrencySymbol(info?.currency_symbol)}${formatPriceNumber(orderSuccessModal.subtotal_amount)} पर अपडेट किया गया है।`
                    : `Note: Live menu/offer rates updated at checkout. Verified subtotal is ${getCurrencySymbol(info?.currency_symbol)}${formatPriceNumber(orderSuccessModal.subtotal_amount)}.`}
                </div>
              )}

              <p style={{
                fontSize: '0.84rem',
                color: 'rgba(255, 255, 255, 0.86)',
                lineHeight: 1.5,
                margin: '0 0 18px 0',
                animation: 'tqCardIn 0.38s cubic-bezier(0.22, 1, 0.36, 1) 0.28s both'
              }}>
                {destinationMsg}
              </p>

              {(orderSuccessModal.payment_status === 'awaiting_pg' || orderSuccessModal.payment_status === 'awaiting_verification') && (
                <button
                  type="button"
                  className="tq-tap"
                  onClick={() => { triggerHaptic('light'); setCinemaPrepaidOrder(orderSuccessModal); }}
                  style={{
                    width: '100%',
                    background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                    color: '#090B10',
                    padding: '11px',
                    borderRadius: 'var(--radius-pill)',
                    fontWeight: 900,
                    fontSize: '0.88rem',
                    border: 'none',
                    cursor: 'pointer',
                    marginBottom: '8px'
                  }}
                >
                  {(orderSuccessModal.payment_method === 'phonepe_pg' || orderSuccessModal.payment_method === 'cashfree_pg')
                    ? (lang === 'hi' ? '💳 ऑनलाइन भुगतान पूरा करें' : '💳 Complete Online Payment')
                    : (lang === 'hi' ? '📲 UPI QR / रेफरेंस खोलें' : '📲 Open UPI Pay / Submit Ref')}
                </button>
              )}

              <button
                type="button"
                className="tq-tap"
                onClick={() => { triggerHaptic('light'); setOrderSuccessModal(null); }}
                style={{
                  width: '100%',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  padding: '12px',
                  borderRadius: 'var(--radius-pill)',
                  fontWeight: 900,
                  fontSize: '0.94rem',
                  border: 'none',
                  cursor: 'pointer',
                  boxShadow: '0 6px 18px rgba(0, 0, 0, 0.25)',
                  animation: 'tqCardIn 0.38s cubic-bezier(0.22, 1, 0.36, 1) 0.34s both'
                }}
              >
                {lang === 'hi' ? 'ठीक है, लाइव स्टेटस देखें' : 'Track Live Order →'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Floating Bottom Navigation Dock */}
      {cinemaPrepaidOrder && (
        <Suspense fallback={null}>
          <CinemaPrepaidModal
          key={cinemaPrepaidOrder.order_id}
          orderData={cinemaPrepaidOrder}
          info={info}
          slug={getSlugFromUrl() || info?.slug || ''}
          lang={lang}
          onClose={() => {
            const closingOrder = cinemaPrepaidOrder;
            setCinemaPrepaidOrder(null);
            if (closingOrder?.order_id && Array.isArray(closingOrder._submittedItems) && closingOrder._submittedItems.length > 0) {
              const cMeta = closingOrder._spaceMeta || {};
              const cSlug = String(cMeta.slug || getActiveStorageTenantSlug() || '').trim().toLowerCase();
              const cSpaceType = cMeta.targetSpaceType || currentSpaceType || 'table';
              const cTable = cMeta.targetTable || effectiveTableNum || '';
              if (cSlug && cTable) {
                const cKey = buildScopedStorageKey('touchqr_active_order_id', { slug: cSlug, spaceType: cSpaceType, tableNumber: cTable });
                if (cKey) localStorage.setItem(cKey, String(closingOrder.order_id));
                if (cSpaceType === 'cinema_seat') {
                  const cinQKey = buildScopedStorageKey('touchqr_cinema_orders', { slug: cSlug, spaceType: cSpaceType, tableNumber: cTable });
                  if (cinQKey) {
                    let existingQ = [];
                    try {
                      const parsedQ = JSON.parse(localStorage.getItem(cinQKey) || '[]');
                      if (Array.isArray(parsedQ)) existingQ = parsedQ.map(String);
                    } catch { }
                    const nextQ = [String(closingOrder.order_id), ...existingQ.filter(oid => oid !== String(closingOrder.order_id))].slice(0, 5);
                    localStorage.setItem(cinQKey, JSON.stringify(nextQ));
                  }
                }
                persistPlacedOrderObserverKeys(cSlug, cSpaceType, cTable, closingOrder.order_id, closingOrder.session_observer_token);
              }
              lastActiveTableOrderIdRef.current = String(closingOrder.order_id);
              setActiveOrderId(String(closingOrder.order_id));
              setActiveOrderTrack(prev => buildOptimisticOrderTrack(prev, closingOrder, closingOrder._submittedItems, {
                tableNumber: cTable,
                spaceType: cSpaceType,
                orderType: cMeta.effectiveOrderType || 'dine_in'
              }));
              setCartItems(prev => subtractSubmittedItems(prev, closingOrder._submittedItems));
              setOrderNotesInput('');
    setHotelScheduleSlot('');
              setDeliverySlotChoice('now');
              setShowCartDrawer(false);
              setShowRunningOrderModal(true);
            }
          }}
          onPaymentUpdated={(patch) => {
            const prevPrepaid = cinemaPrepaidOrder;
            if (patch && (patch.payment_status === 'paid' || patch.is_settled === 1 || patch.payment_status === 'awaiting_verification')) {
              finalizePrepaidOrderPlacement(prevPrepaid, patch);
              return;
            }
            setCinemaPrepaidOrder((prev) => prev ? { ...prev, ...patch } : prev);
            setOrderSuccessModal((prev) => prev && String(prev.order_id) === String(prevPrepaid?.order_id) ? { ...prev, ...patch } : prev);
            setActiveOrderTrack((prev) => prev && String(prev.id) === String(prevPrepaid?.order_id) ? { ...prev, ...patch } : prev);
          }}
        />
        </Suspense>
      )}

      <BottomDock
        categoriesCount={categories.length}
        lang={lang}
        onOpenCategories={() => setShowCategoryDrawer(true)}
        onOpenInfo={() => setShowInfoModal(true)}
        onOpenAdmin={openAdminPortal}
      />

      {/* Category Selection Drawer */}
      {showCategoryDrawer && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(4px)',
          zIndex: 10015,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end'
        }}>
          <div
            onClick={() => setShowCategoryDrawer(false)}
            style={{ flex: 1 }}
          />

          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--theme-modal-bg, var(--bg-app, #FFFFFF))',
              borderTopLeftRadius: '22px',
              borderTopRightRadius: '22px',
              padding: '10px 16px calc(20px + env(safe-area-inset-bottom, 0px))',
              maxWidth: '520px',
              width: '100%',
              boxSizing: 'border-box',
              margin: '0 auto',
              boxShadow: '0 -12px 36px rgba(0, 0, 0, 0.28)',
              maxHeight: '82dvh',
              overflowY: 'auto',
              borderTop: '1px solid var(--theme-modal-border, rgba(226, 232, 240, 0.9))',
              animation: 'sheetSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <div style={{
              width: '38px',
              height: '4px',
              borderRadius: '9999px',
              background: '#CBD5E1',
              margin: '0 auto 10px'
            }} />

            {/* Drawer Header */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '12px',
              paddingBottom: '10px',
              borderBottom: '1px solid var(--border-light, #E2E8F0)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BookOpen size={18} color="var(--primary-emerald)" />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-dark, var(--primary-emerald))', margin: 0 }}>
                  {lang === 'hi' ? 'मेनू श्रेणियां' : 'Menu Categories'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryDrawer(false)}
                aria-label="Close categories"
                style={{
                  color: 'var(--text-dark, #334155)',
                  border: 'none',
                  background: 'var(--bg-secondary, #F1F5F9)',
                  borderRadius: '50%',
                  cursor: 'pointer',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Category List Buttons */}
            {(() => {
              const activeCatIdSet = new Set((categories || []).filter(c => c && c.id).map(c => String(c.id)));
              const categoryCountMap = new Map();
              let uncategorizedCount = 0;
              (dishes || []).forEach(d => {
                if (!d) return;
                const cid = (d.category_id !== null && d.category_id !== undefined) ? String(d.category_id) : '';
                if (cid && activeCatIdSet.has(cid)) {
                  categoryCountMap.set(cid, (categoryCountMap.get(cid) || 0) + 1);
                } else {
                  uncategorizedCount += 1;
                }
              });
              const visibleCombosCount = (combos || []).filter(c => {
                if (!c) return false;
                if (isPureVegResto) {
                  const meta = parsedCombosMetaMap.get(c.id);
                  if (meta?.dietType && meta.dietType !== 'veg') return false;
                }
                return true;
              }).length;

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  <button
                    type="button"
                    className="tq-pill-smooth"
                    onClick={() => scrollToCategory('all')}
                    style={{
                      padding: '10px 13px',
                      borderRadius: '12px',
                      textAlign: 'left',
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      background: selectedCategory === 'all' ? 'var(--theme-nav-active, var(--primary-emerald))' : 'var(--bg-secondary, #F8FAFC)',
                      color: selectedCategory === 'all' ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark)',
                      border: selectedCategory === 'all' ? '1px solid var(--theme-primary, var(--primary-emerald))' : '1px solid var(--border-light, #E2E8F0)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <span style={{
                        width: '26px',
                        height: '26px',
                        minWidth: '26px',
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: selectedCategory === 'all' ? 'rgba(255,255,255,0.18)' : 'var(--theme-card-bg, #FFFFFF)',
                        border: selectedCategory === 'all' ? '1.5px solid rgba(255,255,255,0.65)' : '1px solid rgba(0,0,0,0.08)',
                        color: selectedCategory === 'all' ? '#FFFFFF' : 'var(--primary-emerald)'
                      }}>
                        <Grid size={13} />
                      </span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {lang === 'hi' ? 'सभी श्रेणियां' : 'All Categories'}
                      </span>
                    </div>
                    <span style={{
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      background: selectedCategory === 'all' ? 'rgba(255,255,255,0.2)' : 'var(--theme-card-bg, #FFFFFF)',
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-pill)',
                      flexShrink: 0
                    }}>
                      {dishes.length + (info?.filters_visibility?.combo !== false ? visibleCombosCount : 0)}
                    </span>
                  </button>

                  {visibleCombosCount > 0 && info?.filters_visibility?.combo !== false && (
                    <button
                      type="button"
                      className="tq-pill-smooth"
                      onClick={() => scrollToCategory('combos-section')}
                      style={{
                        padding: '10px 13px',
                        borderRadius: '12px',
                        textAlign: 'left',
                        fontSize: '0.88rem',
                        fontWeight: 700,
                        background: selectedCategory === 'combos-section' ? 'var(--theme-nav-active, var(--primary-emerald))' : 'var(--bg-secondary, #F8FAFC)',
                        color: selectedCategory === 'combos-section' ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark)',
                        border: selectedCategory === 'combos-section' ? '1px solid var(--theme-primary, var(--primary-emerald))' : '1px solid var(--border-light, #E2E8F0)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <span style={{
                          width: '26px',
                          height: '26px',
                          minWidth: '26px',
                          borderRadius: '50%',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          background: selectedCategory === 'combos-section' ? 'rgba(255,255,255,0.18)' : 'var(--theme-card-bg, #FFFFFF)',
                          border: selectedCategory === 'combos-section' ? '1.5px solid rgba(255,255,255,0.65)' : '1px solid rgba(0,0,0,0.08)',
                          color: selectedCategory === 'combos-section' ? '#FFFFFF' : 'var(--gold-bright, #D97706)'
                        }}>
                          <Sparkles size={13} />
                        </span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {lang === 'hi' ? comboTerms.navHi : comboTerms.navEn}
                        </span>
                      </div>
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        background: selectedCategory === 'combos-section' ? 'rgba(255,255,255,0.2)' : 'var(--theme-card-bg, #FFFFFF)',
                        padding: '2px 8px',
                        borderRadius: 'var(--radius-pill)',
                        flexShrink: 0
                      }}>
                        {visibleCombosCount}
                      </span>
                    </button>
                  )}

                  {populatedCategories.map((cat, catIdx) => {
                    const isSelected = String(selectedCategory) === String(cat.id);
                    const catDisplayName = (lang === 'hi' && cat.name_hi) ? cat.name_hi : cat.name;
                    const itemCount = cat.id === 'uncategorized'
                      ? uncategorizedCount
                      : (categoryCountMap.get(String(cat.id)) || 0);

                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className="tq-pill-smooth"
                        onClick={() => scrollToCategory(cat.id)}
                        style={{
                          padding: '10px 13px',
                          borderRadius: '12px',
                          textAlign: 'left',
                          fontSize: '0.88rem',
                          fontWeight: 700,
                          background: isSelected ? 'var(--theme-nav-active, var(--primary-emerald))' : 'var(--bg-secondary, #F8FAFC)',
                          color: isSelected ? 'var(--theme-nav-active-text, #FFFFFF)' : 'var(--text-dark)',
                          border: isSelected ? '1px solid var(--theme-primary, var(--primary-emerald))' : '1px solid var(--border-light, #E2E8F0)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          animation: 'tqCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) both',
                          animationDelay: `${Math.min(catIdx * 24, 160)}ms`,
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                          <CategoryImage
                            image={cat.image}
                            name={cat.name}
                            size={26}
                            isSelected={isSelected}
                          />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{catDisplayName}</span>
                        </div>

                        <span style={{
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          background: isSelected ? 'rgba(255,255,255,0.2)' : 'var(--theme-card-bg, #FFFFFF)',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-pill)',
                          flexShrink: 0
                        }}>
                          {itemCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Customer Dish Detail / Add-on Customization Modal */}
      {selectedDishModal && (() => {
        const liveDish = (dishes || []).find(d => String(d.id) === String(selectedDishModal.id)) || selectedDishModal;
        return (
          <Suspense fallback={null}>
            <DishModal
            key={`${liveDish.id}_${selectedDishModalMode}_${selectedDishInitialPortion || 'default'}`}
            dish={liveDish}
            lang={lang}
            currencySymbol={getCurrencySymbol(info?.currency_symbol)}
            initialPortion={selectedDishInitialPortion}
            modifiersEnabled={isFlagEnabled(info?.modifiers_enabled, true)}
            addonOnly={selectedDishModalMode === 'addon'}
            onAddToCart={isDirectOrderingActive ? handleAddToCart : undefined}
            onClose={() => {
              setSelectedDishModal(null);
              setSelectedDishInitialPortion(null);
              setSelectedDishModalMode('detail');
            }}
          />
          </Suspense>
        );
      })()}

      {/* Customer Thali / Combo Detail Modal */}
      {selectedComboModal && (() => {
        const liveCombo = (combos || []).find(c => String(c.id) === String(selectedComboModal.id)) || selectedComboModal;
        return (
          <Suspense fallback={null}>
            <ComboModal
            combo={liveCombo}
            onClose={() => setSelectedComboModal(null)}
            onAddToCart={isDirectOrderingActive ? handleAddComboToCart : undefined}
            onUpdateQuantity={isDirectOrderingActive ? handleUpdateCartQuantity : undefined}
            onOpenCart={() => {
              setSelectedComboModal(null);
              setShowCartDrawer(true);
            }}
            cartQuantity={(() => {
              const inCart = cartItems.find(i => (i.key || i.dish?.id) === `combo_${liveCombo.id}`);
              return inCart ? inCart.quantity : 0;
            })()}
            cartKey={`combo_${liveCombo.id}`}
            dishes={dishes}
            canOrder={isDirectOrderingActive}
            currencySymbol={getCurrencySymbol(info?.currency_symbol)}
            lang={lang}
            businessType={info?.business_type}
            restoType={info?.resto_type}
            foodType={info?.food_type}
            isPureVeg={isPureVegResto}
          />
          </Suspense>
        );
      })()}

      {/* Hotel Guest Stay Bill Modal */}
      {showRoomFolioModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setShowRoomFolioModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10030,
            background: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '14px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              color: '#0F172A',
              borderRadius: '18px',
              width: '100%',
              maxWidth: '400px',
              maxHeight: '80dvh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 20px 44px rgba(0,0,0,0.3)'
            }}
          >
            <div style={{ padding: '14px 16px', background: '#1E3A8A', color: '#FFFFFF', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, fontSize: '0.96rem' }}>
                🧾 {lang === 'hi'
                  ? `${/^room/i.test(String(effectiveTableNum || '')) ? effectiveTableNum : `रूम ${effectiveTableNum}`} का बिल`
                  : `${/^room/i.test(String(effectiveTableNum || '')) ? effectiveTableNum : `Room ${effectiveTableNum}`} Stay Bill`}
              </div>
              <button
                type="button"
                onClick={() => setShowRoomFolioModal(false)}
                style={{ border: 'none', background: 'rgba(255,255,255,0.2)', color: '#FFFFFF', borderRadius: '999px', width: '28px', height: '28px', cursor: 'pointer', fontWeight: 900 }}
              >
                ×
              </button>
            </div>
            <div style={{ padding: '14px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {roomFolioLoading && <div style={{ textAlign: 'center', padding: '18px', color: '#64748B', fontSize: '0.82rem', fontWeight: 700 }}>{lang === 'hi' ? 'बिल लोड हो रहा है...' : 'Loading stay bill...'}</div>}
              {!roomFolioLoading && roomFolioError && <div style={{ color: '#DC2626', fontSize: '0.8rem', fontWeight: 700 }}>{roomFolioError}</div>}
              {!roomFolioLoading && !roomFolioError && roomFolioData && (
                roomFolioData.orders?.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '18px', color: '#64748B', fontSize: '0.82rem', fontWeight: 700 }}>
                    {lang === 'hi' ? 'अभी कोई बकाया रूम बिल नहीं है।' : 'No unpaid room charges right now.'}
                  </div>
                ) : (
                  <>
                    {roomFolioData.orders.map((o) => {
                      const itemsSummary = Array.isArray(o.items) && o.items.length > 0
                        ? o.items.map((it) => `${it.quantity || 1}× ${it.name}`).join(', ')
                        : '';
                      const timeLabel = o.created_at
                        ? new Date(o.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
                        : '';
                      return (
                        <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', padding: '9px 11px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.8rem' }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 800 }}>Order #{o.order_number}</div>
                            {itemsSummary && (
                              <div style={{ fontSize: '0.73rem', color: '#334155', fontWeight: 600, marginTop: '2px', lineHeight: 1.35 }}>
                                {itemsSummary}
                              </div>
                            )}
                            <div style={{ fontSize: '0.68rem', color: '#64748B', textTransform: 'capitalize', marginTop: '2px' }}>
                              {timeLabel ? `${timeLabel} • ` : ''}{o.status}{o.payment_method === 'room_folio' ? ' • Charged to Room' : ''}
                            </div>
                          </div>
                          <div style={{ fontWeight: 900, color: '#0F172A', whiteSpace: 'nowrap' }}>
                            {roomFolioData.currency_symbol || '₹'}{Number(o.total || 0).toFixed(2)}
                          </div>
                        </div>
                      );
                    })}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 11px 4px', borderTop: '1.5px solid #CBD5E1', marginTop: '4px', fontSize: '0.95rem', fontWeight: 900, color: '#1E3A8A' }}>
                      <span>{lang === 'hi' ? 'कुल बकाया' : 'Total Unpaid'}</span>
                      <span>{roomFolioData.currency_symbol || '₹'}{Number(roomFolioData.total || 0).toFixed(2)}</span>
                    </div>
                  </>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Restaurant Information Modal */}
      {showInfoModal && (
        <Suspense fallback={null}>
          <RestaurantInfoModal
            info={info}
            lang={lang}
            onClose={() => setShowInfoModal(false)}
            onOpenReviewModal={handleRateUsClick}
          />
        </Suspense>
      )}

      {/* Owner Dish Edit/Add Form Modal */}
      {ownerDishModalData && (
        <Suspense fallback={null}>
          <DishFormModal
            dish={ownerDishModalData === 'new' ? null : ownerDishModalData}
            categories={categories}
            token={adminToken}
            modifiersEnabled={isFlagEnabled(info?.modifiers_enabled, true)}
            currencySymbol={getCurrencySymbol(info?.currency_symbol)}
            restaurantInfo={info}
            onSave={handleSaveInlineDish}
            onClose={() => setOwnerDishModalData(null)}
          />
        </Suspense>
      )}

      {/* Owner Category Edit/Add Form Modal */}
      {ownerCatModalData && (
        <Suspense fallback={null}>
          <CategoryFormModal
            category={ownerCatModalData === 'new' ? null : ownerCatModalData}
            token={adminToken}
            onSave={handleSaveInlineCategory}
            onClose={() => setOwnerCatModalData(null)}
          />
        </Suspense>
      )}

      {/* Footer */}
      <Footer
        info={info}
        lang={lang}
        onOpenReviewModal={handleRateUsClick}
      />
    </div>
  );
}

