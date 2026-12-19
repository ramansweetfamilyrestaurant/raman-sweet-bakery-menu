import React, { useState, useEffect, useMemo, useCallback, useRef, useId } from 'react';
import { 
  QrCode, 
  Printer, 
  Check, 
  ShieldCheck, 
  Film, 
  AlertTriangle,
  Search,
  Download,
  Eye,
  Sparkles,
  RefreshCw,
  Palette,
  CheckCircle2,
  ChevronRight,
  Settings,
  HelpCircle,
  Trash2,
  Plus,
  X
} from 'lucide-react';
import { normalizeSpaceType, normalizeSpaceNumber, isValidHmacTokenFormat } from '../../../utils/qrSecurity';
import { fetchCinemaScreens, fetchCinemaSeats, generateQrTokensApi, rotateQrSecretApi, updateTenantSettings } from '../../../api/client';
import { 
  STANDEE_THEMES, 
  STANDEE_FRAMES, 
  STANDEE_SVG_ART,
  CINEMA_TEMPLATE_SLOTS,
  resolveCinemaTemplateAssetUrl,
  resolveMetallicStops,
  resolveStandeeSpec,
  generateStandeePrintDocument, 
  renderStandeeToCanvas 
} from '../../../utils/standeeTemplates';
import QRCode from 'qrcode';
import { resolveBusinessProfile } from '../../../utils/businessTaxonomy';

function TqBrandMarkSvg({ width = 24, height = 17, withPill = true }) {
  const uid = useId().replace(/:/g, '');
  const m = STANDEE_SVG_ART.tqMark;
  return (
    <svg viewBox={withPill ? m.pillViewBox : m.viewBox} width={width} height={height} aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
      <defs>
        <linearGradient id={`${uid}_tGreen`} x1="8%" y1="22%" x2="76%" y2="58%">
          <stop offset="0%" stopColor="#00440F" />
          <stop offset="35%" stopColor="#009022" />
          <stop offset="72%" stopColor="#006616" />
          <stop offset="100%" stopColor="#002607" />
        </linearGradient>
        <linearGradient id={`${uid}_tFold`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#001D05" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#005212" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}_qGreen`} x1="20%" y1="10%" x2="80%" y2="92%">
          <stop offset="0%" stopColor="#003B0C" />
          <stop offset="42%" stopColor="#00821C" />
          <stop offset="80%" stopColor="#005812" />
          <stop offset="100%" stopColor="#003008" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldBack`} x1="20%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFCA0A" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldInner`} x1="10%" y1="35%" x2="92%" y2="65%">
          <stop offset="0%" stopColor="#FFF056" />
          <stop offset="48%" stopColor="#FFBB00" />
          <stop offset="100%" stopColor="#C86A00" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldFront`} x1="0%" y1="20%" x2="95%" y2="80%">
          <stop offset="0%" stopColor="#E59800" />
          <stop offset="28%" stopColor="#FFE638" />
          <stop offset="64%" stopColor="#FFC400" />
          <stop offset="100%" stopColor="#E28400" />
        </linearGradient>
        <linearGradient id={`${uid}_qTail`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF05A" />
          <stop offset="40%" stopColor="#FFCA08" />
          <stop offset="100%" stopColor="#C86A00" />
        </linearGradient>
      </defs>
      {withPill && <rect x="1.5" y="1.5" width="113" height="77" rx="18" fill="#FFFFFF" stroke="rgba(15,23,42,0.14)" strokeWidth="2.5" />}
      <g transform={withPill ? 'translate(8,7)' : undefined}>
        <path d={m.qGreen} fill={`url(#${uid}_qGreen)`} />
        <path d={m.qGoldBack} fill={`url(#${uid}_qGoldBack)`} />
        <path d={m.qGoldInner} fill={`url(#${uid}_qGoldInner)`} />
        <path d={m.qGoldFront} fill={`url(#${uid}_qGoldFront)`} />
        <path d={m.qTailShadow} fill="#002206" fillOpacity="0.22" />
        <path d={m.qTail} fill={`url(#${uid}_qTail)`} />
        <path d={m.tMain} fill={`url(#${uid}_tGreen)`} />
        <path d={m.tShadow} fill={`url(#${uid}_tFold)`} />
      </g>
    </svg>
  );
}

export default function QrGeneratorView({
  tableNumber,
  setTableNumber,
  totalTablesCount,
  onAddTable,
  onDeleteTable,
  onPrintQR,
  settingsForm,
  token,
  restaurantInfo,
  capabilities,
  onBackToSetup,
  onToggleSpaceActive,
  orders
}) {
  // Tenant Identity
  const standeeSvgUid = useId().replace(/:/g, '');
  const activeSlug = settingsForm?.slug || restaurantInfo?.slug || '';
  const restaurantId = settingsForm?.id || restaurantInfo?.id || '';
  const currentName = settingsForm?.name || restaurantInfo?.name || 'Digital Menu';
  const liveOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const resolveQrOrigin = useCallback(() => {
    const customDomainAllowed = capabilities && capabilities.custom_domain_enabled !== undefined
      ? Boolean(capabilities.custom_domain_enabled)
      : Boolean(
        settingsForm?.custom_domain_enabled === 1 ||
        settingsForm?.custom_domain_enabled === true ||
        settingsForm?.custom_domain_enabled === '1' ||
        restaurantInfo?.custom_domain_enabled === 1 ||
        restaurantInfo?.custom_domain_enabled === true ||
        restaurantInfo?.custom_domain_enabled === '1'
      );
    const rawDomain = settingsForm?.custom_domain || restaurantInfo?.custom_domain || '';
    const cleanDomain = customDomainAllowed && rawDomain
      ? String(rawDomain).trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
      : '';
    if (cleanDomain && typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
      return `https://${cleanDomain}`;
    }
    return liveOrigin;
  }, [
    liveOrigin,
    settingsForm?.custom_domain,
    settingsForm?.custom_domain_enabled,
    restaurantInfo?.custom_domain,
    restaurantInfo?.custom_domain_enabled,
    capabilities?.custom_domain_enabled
  ]);

  // Business Vertical & Cinema Detection
  const profile = resolveBusinessProfile(settingsForm || restaurantInfo || {});
  const rawBiz = String(settingsForm?.business_type || restaurantInfo?.business_type || '').trim().toLowerCase();
  const rawService = String(settingsForm?.service_model || restaurantInfo?.service_model || '').trim().toLowerCase();
  const effectiveBiz = String(profile?.business_type || 'restaurant').trim().toLowerCase();
  const effectiveService = String(profile?.service_model || 'dine_in').trim().toLowerCase();
  const isCinema = effectiveBiz === 'cinema_theatre' || effectiveService === 'cinema';
  const isHotel = effectiveBiz === 'hotel_resort' || effectiveService === 'hotel';

  // Appearance & Customization State (Smart defaults per business vertical + Local & Server Persistence)
  const storageKeyTheme = `touchqr_standee_theme_${activeSlug || restaurantId}`;
  const storageKeyFrame = `touchqr_standee_frame_${activeSlug || restaurantId}`;
  const storageKeyQrColor = `touchqr_standee_qr_color_${activeSlug || restaurantId}`;
  const storageKeyQrLogo = `touchqr_standee_qr_logo_${activeSlug || restaurantId}`;

  const savedTheme = settingsForm?.standee_theme || restaurantInfo?.standee_theme || (typeof window !== 'undefined' ? localStorage.getItem(storageKeyTheme) : null);
  const savedFrame = settingsForm?.standee_frame || restaurantInfo?.standee_frame || (typeof window !== 'undefined' ? localStorage.getItem(storageKeyFrame) : null);
  const savedQrColor = settingsForm?.standee_qr_color || restaurantInfo?.standee_qr_color || (typeof window !== 'undefined' ? localStorage.getItem(storageKeyQrColor) : null);
  const savedQrLogoMode = settingsForm?.standee_qr_logo_mode || restaurantInfo?.standee_qr_logo_mode || (typeof window !== 'undefined' ? localStorage.getItem(storageKeyQrLogo) : null) || 'auto';

  const defaultTheme = savedTheme || (isCinema ? 'cinema_amber' : 'emerald');
  const defaultFrame = savedFrame || (isCinema ? 'sticker' : isHotel ? 'tent_card' : 'acrylic');
  const [selectedTheme, setSelectedTheme] = useState(defaultTheme);
  const [selectedFrame, setSelectedFrame] = useState(defaultFrame);
  const [qrColor, setQrColor] = useState(savedQrColor || '#000000');
  const [qrLogoMode, setQrLogoMode] = useState(savedQrLogoMode);
  const showReassurance = true;
  const [showAllThemes, setShowAllThemes] = useState(false);

  const hasUserPickedDesignRef = useRef(false);

  const handleSelectTheme = (newTheme) => {
    hasUserPickedDesignRef.current = true;
    setSelectedTheme(newTheme);
    try {
      localStorage.setItem(storageKeyTheme, newTheme);
      if (token) {
        updateTenantSettings(token, { standee_theme: newTheme }).catch(() => {});
      }
    } catch (_) {}
  };

  const handleSelectFrame = (newFrame) => {
    hasUserPickedDesignRef.current = true;
    setSelectedFrame(newFrame);
    try {
      localStorage.setItem(storageKeyFrame, newFrame);
      if (token) {
        updateTenantSettings(token, { standee_frame: newFrame }).catch(() => {});
      }
    } catch (_) {}
  };

  const handleSelectQrColor = (newColor) => {
    hasUserPickedDesignRef.current = true;
    setQrColor(newColor);
    try {
      localStorage.setItem(storageKeyQrColor, newColor);
      if (token) {
        updateTenantSettings(token, { standee_qr_color: newColor }).catch(() => {});
      }
    } catch (_) {}
  };

  const handleSelectQrLogoMode = (newMode) => {
    setQrLogoMode(newMode);
    try {
      localStorage.setItem(storageKeyQrLogo, newMode);
      if (token) {
        updateTenantSettings(token, { standee_qr_logo_mode: newMode }).catch(() => {});
      }
    } catch (_) {}
  };

  const prevSavedDesignRef = useRef({
    slug: activeSlug,
    id: restaurantId,
    theme: savedTheme,
    frame: savedFrame,
    qrColor: savedQrColor,
    qrLogoMode: savedQrLogoMode,
    isCinema,
    isHotel
  });

  // Sync theme, frame & QR preferences on tenant switch, vertical resolution, or external update
  useEffect(() => {
    const prev = prevSavedDesignRef.current;
    const tenantChanged = prev.slug !== activeSlug || prev.id !== restaurantId;
    const verticalChanged = prev.isCinema !== isCinema || prev.isHotel !== isHotel;
    if (tenantChanged) {
      hasUserPickedDesignRef.current = false;
    }
    const fallbackTheme = isCinema ? 'cinema_amber' : 'emerald';
    const fallbackFrame = isCinema ? 'sticker' : isHotel ? 'tent_card' : 'acrylic';

    if (tenantChanged || (savedTheme && savedTheme !== prev.theme) || (verticalChanged && !savedTheme && !hasUserPickedDesignRef.current)) {
      setSelectedTheme(savedTheme || fallbackTheme);
    }
    if (tenantChanged || (savedFrame && savedFrame !== prev.frame) || (verticalChanged && !savedFrame && !hasUserPickedDesignRef.current)) {
      setSelectedFrame(savedFrame || fallbackFrame);
    }
    if (tenantChanged || (savedQrColor && savedQrColor !== prev.qrColor)) {
      setQrColor(savedQrColor || '#000000');
    }
    if (tenantChanged || (savedQrLogoMode && savedQrLogoMode !== prev.qrLogoMode)) {
      setQrLogoMode(savedQrLogoMode || 'auto');
    }

    prevSavedDesignRef.current = {
      slug: activeSlug,
      id: restaurantId,
      theme: savedTheme,
      frame: savedFrame,
      qrColor: savedQrColor,
      qrLogoMode: savedQrLogoMode,
      isCinema,
      isHotel
    };
  }, [activeSlug, restaurantId, isCinema, isHotel, savedTheme, savedFrame, savedQrColor, savedQrLogoMode]);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('all');
  const [showAddSpaceMenu, setShowAddSpaceMenu] = useState(false);

  // Close Add Space dropdown on outside click
  useEffect(() => {
    if (!showAddSpaceMenu) return;
    const handleOutsideClick = () => setShowAddSpaceMenu(false);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [showAddSpaceMenu]);

  // Inactive / Paused Spaces Derivation
  const inactiveList = useMemo(() => {
    return String(settingsForm?.inactive_spaces ?? restaurantInfo?.inactive_spaces ?? '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
  }, [settingsForm?.inactive_spaces, restaurantInfo?.inactive_spaces]);

  // Cinema Screens & Seats State
  const [cinemaScreens, setCinemaScreens] = useState([]);
  const [cinemaSeats, setCinemaSeats] = useState([]);
  const [loadingCinema, setLoadingCinema] = useState(false);
  const [cinemaScreenFilter, setCinemaScreenFilter] = useState('all');
  const [cinemaRowFilter, setCinemaRowFilter] = useState('all');

  // Cryptographic Token Cache (In-memory only, keyed by canonical space key)
  const [tokenMap, setTokenMap] = useState({});
  const tokenMapRef = useRef({});
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [tokenError, setTokenError] = useState(null);

  // Selection & Active Preview State
  const [selectedSpaceKeys, setSelectedSpaceKeys] = useState(new Set());
  const [activePreviewKey, setActivePreviewKey] = useState(null);
  const [mobileViewTab, setMobileViewTab] = useState('list'); // 'list' | 'preview'

  // Action / Progress State
  const [exportingPng, setExportingPng] = useState(false);
  const [printingBulk, setPrintingBulk] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [toastMessage, setToastMessage] = useState(null);

  // Quick Table Setup & Capacity State
  const [quickCount, setQuickCount] = useState(10);
  const [savingQuick, setSavingQuick] = useState(false);
  const [showCountModal, setShowCountModal] = useState(false);

  // Safe Permanent Deletion & Rotate Confirmation Modal States
  const [spaceToDelete, setSpaceToDelete] = useState(null);
  const [deletingSpace, setDeletingSpace] = useState(false);
  const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false);
  const [rotateImmediate, setRotateImmediate] = useState(false);
  const [rotateError, setRotateError] = useState('');

  useEffect(() => {
    if (!spaceToDelete && !rotateConfirmOpen) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (spaceToDelete && !deletingSpace) setSpaceToDelete(null);
      if (rotateConfirmOpen && !rotatingSecret) setRotateConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [spaceToDelete, deletingSpace, rotateConfirmOpen, rotatingSecret]);

  const handleConfirmDelete = async () => {
    if (!spaceToDelete || !onDeleteTable) return;
    setDeletingSpace(true);
    try {
      const spaceLabel = spaceToDelete.label || `Space ${spaceToDelete.spaceNumber}`;
      const success = await onDeleteTable(
        spaceToDelete.spaceNumber,
        spaceToDelete.spaceType || (isCinema ? 'cinema_seat' : isHotel ? 'room' : 'table')
      );
      if (success !== false) {
        showToast(`🗑️ ${spaceLabel} permanently removed.`);
      }
      setSpaceToDelete(null);
    } catch (err) {
      console.error('Failed to delete space:', err);
      showToast('⚠️ Failed to delete space. Please try again.');
    } finally {
      setDeletingSpace(false);
    }
  };

  const handleQuickSetSpaces = async (newCount) => {
    const count = Math.max(1, parseInt(newCount, 10) || 1);
    const maxAllowed = isHotel ? maxRooms : maxTables;
    const spaceEnabled = isHotel ? isRoomsEnabled : isTablesEnabled;
    if (!spaceEnabled) {
      showToast(`🔒 ${isHotel ? 'Guest Rooms are' : 'Dining Tables are'} disabled in your current SaaS plan.`);
      return;
    }
    if (count > maxAllowed) {
      showToast(`⚠️ Plan Limit: Max ${maxAllowed} ${isHotel ? 'guest rooms' : 'dining tables'} allowed on your current plan.`);
      return;
    }
    setSavingQuick(true);
    try {
      let ok = true;
      if (onAddTable) {
        ok = await onAddTable(count, isCinema ? 'cinema_seat' : isHotel ? 'room' : 'table');
      }
      if (ok !== false) {
        showToast(`✓ Configured ${count} ${isHotel ? 'guest rooms' : 'dining tables'}! Generating QR codes...`);
        setShowCountModal(false);
      }
    } catch (err) {
      console.error('Failed to update space count:', err);
      showToast('⚠️ Failed to set count: ' + (err.message || 'Error'));
    } finally {
      setSavingQuick(false);
    }
  };

  // Hidden Canvas Ref for High-Resolution Export
  const canvasRef = useRef(null);

  // Track Tenant Context to Prevent Race Conditions
  const tenantContextRef = useRef({ slug: activeSlug, id: restaurantId, reqId: 0 });

  // --------------------------------------------------------------------------
  // 1. AUTHORITATIVE PHYSICAL-SPACE INVENTORY DERIVATION (PHASE 1)
  // --------------------------------------------------------------------------

  // Fetch Cinema Data when in Cinema Mode
  useEffect(() => {
    if (isCinema && token) {
      setLoadingCinema(true);
      Promise.all([
        fetchCinemaScreens(token).catch(() => ({ success: false, screens: [] })),
        fetchCinemaSeats(token).catch(() => ({ success: false, seats: [] }))
      ]).then(([screensRes, seatsRes]) => {
        const isRowActive = (v) => v !== false && v !== 0 && v !== '0' && v !== 'false';
        const screensList = (screensRes?.screens || []).filter(s => isRowActive(s.active));
        const activeScreenIds = new Set(screensList.map(s => Number(s.id)));
        const seatsList = (seatsRes?.seats || []).filter(st => {
          if (!isRowActive(st.active)) return false;
          if (!isRowActive(st.screen_active)) return false;
          if (screensList.length > 0 && st.screen_id && !activeScreenIds.has(Number(st.screen_id))) return false;
          return true;
        });
        setCinemaScreens(screensList);
        setCinemaSeats(seatsList);
      }).catch(err => {
        console.warn('Failed to load cinema seats:', err);
      }).finally(() => {
        setLoadingCinema(false);
      });
    } else {
      setCinemaScreens([]);
      setCinemaSeats([]);
    }
  }, [isCinema, token, activeSlug]);

  // Build the complete server-authoritative inventory directly from configuration
  const configuredSpaces = useMemo(() => {
    const spaces = [];

    if (isCinema) {
      // Cinema Seats: Authoritative DB Records Only
      if (Array.isArray(cinemaSeats) && cinemaSeats.length > 0) {
        cinemaSeats.forEach(seat => {
          if (seat.active === false || seat.active === 0 || seat.active === '0' || seat.screen_active === false || seat.screen_active === 0) return;
          const sNum = seat.screen_number || '1';
          const rLabel = (seat.row_label || 'A').toUpperCase();
          const stNum = seat.seat_number || '1';
          const seatCode = `S${sNum}-${rLabel}-${stNum}`;
          const key = `cinema_seat:${seatCode}`;

          spaces.push({
            key,
            spaceType: 'cinema_seat',
            spaceNumber: seatCode,
            paramName: 'cinema',
            screenNumber: String(sNum),
            rowLabel: rLabel,
            seatNumber: String(stNum),
            label: `Screen ${sNum} • Row ${rLabel} • Seat ${stNum}`,
            badge: `SCREEN ${sNum} • ROW ${rLabel} • SEAT ${stNum}`,
            category: 'cinema_seat',
            categoryLabel: 'Cinema Seats',
            icon: '🎬'
          });
        });
      }
      const isCinemaCounterQrAllowed = (
        capabilities?.counter_qr_enabled !== false &&
        restaurantInfo?.permissions?.counter_qr_enabled !== false &&
        capabilities?.counter_ordering_enabled !== false
      );
      const isCinemaCounterEnabled = isCinemaCounterQrAllowed && Boolean(
        capabilities?.counter_qr_enabled === true ||
        restaurantInfo?.permissions?.counter_qr_enabled === true ||
        settingsForm?.counter_ordering_enabled === 1 ||
        settingsForm?.counter_ordering_enabled === true ||
        settingsForm?.counter_ordering_enabled === '1' ||
        restaurantInfo?.counter_ordering_enabled === 1 ||
        restaurantInfo?.counter_ordering_enabled === true ||
        restaurantInfo?.counter_ordering_enabled === '1'
      );
      if (isCinemaCounterEnabled) {
        spaces.push({
          key: 'counter:COUNTER',
          spaceType: 'counter',
          spaceNumber: 'COUNTER',
          paramName: 'counter',
          label: 'Concession / Billing Counter',
          badge: 'CONCESSION COUNTER',
          category: 'counter',
          categoryLabel: 'Concession Counter',
          icon: '🍿'
        });
      }
    } else if (isHotel) {
      // Hotel Rooms: 1 .. total_rooms
      const roomsCount = Math.max(0, Number(settingsForm?.total_rooms ?? restaurantInfo?.total_rooms ?? 0));
      for (let i = 1; i <= roomsCount; i++) {
        const numStr = String(i);
        spaces.push({
          key: `room:${numStr}`,
          spaceType: 'room',
          spaceNumber: numStr,
          paramName: 'room',
          label: `Room ${i}`,
          badge: `ROOM NO. ${i}`,
          category: 'room',
          categoryLabel: 'Hotel Rooms',
          icon: '🏨'
        });
      }
    } else {
      // Dining Tables: 1 .. total_tables
      const tablesCount = Math.max(0, Number(settingsForm?.total_tables ?? restaurantInfo?.total_tables ?? totalTablesCount ?? 0));
      for (let i = 1; i <= tablesCount; i++) {
        const numStr = String(i);
        spaces.push({
          key: `table:${numStr}`,
          spaceType: 'table',
          spaceNumber: numStr,
          paramName: 'table',
          label: `Table ${i}`,
          badge: `TABLE NO. ${i}`,
          category: 'table',
          categoryLabel: 'Dining Tables',
          icon: '🍽️'
        });
      }

      // Private Cabins: 1 .. total_cabins
      const cabinsCount = Math.max(0, Number(settingsForm?.total_cabins ?? restaurantInfo?.total_cabins ?? 0));
      for (let i = 1; i <= cabinsCount; i++) {
        const numStr = String(i);
        spaces.push({
          key: `cabin:${numStr}`,
          spaceType: 'cabin',
          spaceNumber: numStr,
          paramName: 'cabin',
          label: `Cabin ${i}`,
          badge: `CABIN NO. ${i}`,
          category: 'cabin',
          categoryLabel: 'Private Cabins',
          icon: '🛋️'
        });
      }

      // VIP Lounges: 1 .. total_vip
      const vipCount = Math.max(0, Number(settingsForm?.total_vip ?? restaurantInfo?.total_vip ?? 0));
      for (let i = 1; i <= vipCount; i++) {
        const numStr = String(i);
        spaces.push({
          key: `vip:${numStr}`,
          spaceType: 'vip',
          spaceNumber: numStr,
          paramName: 'vip',
          label: `VIP Lounge ${i}`,
          badge: `VIP LOUNGE ${i}`,
          category: 'vip',
          categoryLabel: 'VIP Lounges',
          icon: '👑'
        });
      }

      // Billing / Takeaway Counter (Respect explicit plan & Super Admin Counter QR opt-in flags)
      const isCounterDisabledExplicitly = (
        capabilities?.counter_qr_enabled === false ||
        restaurantInfo?.permissions?.counter_qr_enabled === false ||
        capabilities?.counter_ordering_enabled === false ||
        capabilities?.counter_ordering_enabled === 0 ||
        settingsForm?.counter_ordering_enabled === 0 ||
        settingsForm?.counter_ordering_enabled === false ||
        settingsForm?.counter_ordering_enabled === '0' ||
        settingsForm?.counter_ordering_enabled === 'false' ||
        restaurantInfo?.counter_ordering_enabled === 0 ||
        restaurantInfo?.counter_ordering_enabled === false ||
        restaurantInfo?.counter_ordering_enabled === '0' ||
        restaurantInfo?.counter_ordering_enabled === 'false'
      );
      // Counter QR standee is strictly Super Admin opt-in per outlet (separate from Counter POS Billing plan entitlement).
      const isCounterEnabled = !isCounterDisabledExplicitly && Boolean(
        capabilities?.counter_qr_enabled === true ||
        restaurantInfo?.permissions?.counter_qr_enabled === true ||
        settingsForm?.counter_ordering_enabled === 1 ||
        settingsForm?.counter_ordering_enabled === true ||
        settingsForm?.counter_ordering_enabled === '1' ||
        String(settingsForm?.counter_ordering_enabled || '').trim().toLowerCase() === 'true' ||
        restaurantInfo?.counter_ordering_enabled === 1 ||
        restaurantInfo?.counter_ordering_enabled === true ||
        restaurantInfo?.counter_ordering_enabled === '1' ||
        String(restaurantInfo?.counter_ordering_enabled || '').trim().toLowerCase() === 'true'
      );

      if (isCounterEnabled) {
        spaces.push({
          key: 'counter:COUNTER',
          spaceType: 'counter',
          spaceNumber: 'COUNTER',
          paramName: 'counter',
          label: 'Takeaway / Billing Counter',
          badge: 'COUNTER',
          category: 'counter',
          categoryLabel: 'Takeaway Counter',
          icon: '⚡'
        });
      }
    }

    return spaces;
  }, [
    isCinema, 
    isHotel,
    totalTablesCount,
    effectiveBiz,
    cinemaSeats, 
    settingsForm?.total_tables, 
    settingsForm?.total_cabins, 
    settingsForm?.total_rooms, 
    settingsForm?.total_vip, 
    settingsForm?.counter_ordering_enabled,
    restaurantInfo?.total_tables, 
    restaurantInfo?.total_cabins, 
    restaurantInfo?.total_rooms, 
    restaurantInfo?.total_vip,
    restaurantInfo?.counter_ordering_enabled
  ]);

  // Set Default Active Preview Space
  useEffect(() => {
    if (configuredSpaces.length > 0) {
      if (!activePreviewKey || !configuredSpaces.some(s => s.key === activePreviewKey)) {
        setActivePreviewKey(configuredSpaces[0].key);
      }
    } else {
      setActivePreviewKey(null);
    }
  }, [configuredSpaces, activePreviewKey]);

  // --------------------------------------------------------------------------
  // 2. TENANT ISOLATION & IMMEDIATE CACHE PURGE (PHASE 7)
  // --------------------------------------------------------------------------
  useEffect(() => {
    // Increment generation counter to discard responses from previous tenants
    tenantContextRef.current = {
      slug: activeSlug,
      id: restaurantId,
      reqId: tenantContextRef.current.reqId + 1
    };

    // Immediately purge token cache and selection upon tenant change
    tokenMapRef.current = {};
    setTokenMap({});
    setSelectedSpaceKeys(new Set());
    setTokenError(null);
  }, [activeSlug, restaurantId]);

  // --------------------------------------------------------------------------
  // 3. CRYPTOGRAPHIC TOKEN PREFETCH & VALIDATION (PHASE 4)
  // --------------------------------------------------------------------------
  const prefetchTokens = useCallback(async (forceRefresh = false) => {
    if (!token || !activeSlug || configuredSpaces.length === 0) return;

    const currentReqId = tenantContextRef.current.reqId;
    setLoadingTokens(true);
    setTokenError(null);

    try {
      const currentMap = forceRefresh ? {} : tokenMapRef.current;
      // Find spaces that need tokens
      const missingSpaces = configuredSpaces.filter(sp => {
        const existing = currentMap[sp.key];
        return !existing || !isValidHmacTokenFormat(existing);
      });

      if (missingSpaces.length === 0) {
        setLoadingTokens(false);
        return;
      }

      // Batch requests in chunks of 50
      const chunkSize = 50;
      const newTokenEntries = {};
      let hadPartialFailure = false;

      for (let i = 0; i < missingSpaces.length; i += chunkSize) {
        if (tenantContextRef.current.reqId !== currentReqId) return; // Tenant changed

        const chunk = missingSpaces.slice(i, i + chunkSize);
        const payload = {
          spaces: chunk.map(sp => ({
            space_type: sp.spaceType,
            space_number: sp.spaceNumber
          }))
        };

        try {
          const res = await generateQrTokensApi(token, payload);
          if (tenantContextRef.current.reqId !== currentReqId) return;

          if (res?.items && Array.isArray(res.items)) {
            res.items.forEach(item => {
              if (item.canonical_space_type && item.canonical_space_number && item.token) {
                if (isValidHmacTokenFormat(item.token)) {
                  const spaceKey = `${normalizeSpaceType(item.canonical_space_type)}:${normalizeSpaceNumber(item.canonical_space_number)}`;
                  newTokenEntries[spaceKey] = item.token;
                }
              }
            });
          } else {
            hadPartialFailure = true;
          }
        } catch (chunkErr) {
          console.warn('QR token chunk error:', chunkErr);
          hadPartialFailure = true;
        }
      }

      if (tenantContextRef.current.reqId !== currentReqId) return;
      const mergedMap = forceRefresh
        ? newTokenEntries
        : { ...tokenMapRef.current, ...newTokenEntries };
      tokenMapRef.current = mergedMap;
      setTokenMap(mergedMap);
      if (hadPartialFailure || Object.keys(newTokenEntries).length < missingSpaces.length) {
        setTokenError('Some secure QR tokens failed to load. Please click Sync Tokens.');
      }
    } catch (err) {
      console.warn('QR token prefetch error:', err);
      if (tenantContextRef.current.reqId === currentReqId) {
        setTokenError('Some secure QR tokens failed to load. Please click Sync Tokens.');
      }
    } finally {
      if (tenantContextRef.current.reqId === currentReqId) {
        setLoadingTokens(false);
      }
    }
  }, [token, activeSlug, configuredSpaces]);

  useEffect(() => {
    prefetchTokens(false);
  }, [prefetchTokens]);

  // --------------------------------------------------------------------------
  // 4. FILTERING & SEARCH
  // --------------------------------------------------------------------------
  const availableCategories = useMemo(() => {
    const isCounterActive = configuredSpaces.some(s => s.category === 'counter');
    if (isCinema) {
      const seatCountOnly = configuredSpaces.filter(s => s.category === 'cinema_seat').length;
      const cinCats = [{ id: 'cinema_seat', label: 'Cinema Seats', icon: '🎬', count: seatCountOnly }];
      if (isCounterActive) {
        cinCats.push({ id: 'counter', label: 'Concession Counter', icon: '🍿', count: 1 });
      }
      return cinCats;
    }
    if (isHotel) {
      const rCount = Math.max(0, Number(settingsForm?.total_rooms ?? restaurantInfo?.total_rooms ?? configuredSpaces.length));
      return [{ id: 'room', label: 'Guest Rooms', icon: '🏨', count: rCount }];
    }
    const tCount = Math.max(0, Number(settingsForm?.total_tables ?? restaurantInfo?.total_tables ?? totalTablesCount ?? 0));
    const cCount = Math.max(0, Number(settingsForm?.total_cabins ?? restaurantInfo?.total_cabins ?? 0));
    const vCount = Math.max(0, Number(settingsForm?.total_vip ?? restaurantInfo?.total_vip ?? 0));
    const isCabinsAllowed = Boolean(capabilities?.cabins_enabled);
    const isVipAllowed = Boolean(capabilities?.vip_enabled);

    const categoriesList = [
      { id: 'table', label: 'Dining Tables', icon: '🍽️', count: tCount },
      { id: 'cabin', label: isCabinsAllowed ? 'Private Cabins' : 'Private Cabins 🔒', icon: '🛋️', count: cCount },
      { id: 'vip', label: isVipAllowed ? 'VIP Lounges' : 'VIP Lounges 🔒', icon: '👑', count: vCount }
    ];
    if (isCounterActive) {
      categoriesList.push({ id: 'counter', label: 'Takeaway Counter', icon: '⚡', count: 1 });
    }
    return categoriesList;
  }, [
    isCinema,
    isHotel,
    configuredSpaces,
    capabilities?.cabins_enabled,
    capabilities?.vip_enabled,
    settingsForm?.total_tables,
    settingsForm?.total_cabins,
    settingsForm?.total_vip,
    settingsForm?.total_rooms,
    restaurantInfo?.total_tables,
    restaurantInfo?.total_cabins,
    restaurantInfo?.total_vip,
    restaurantInfo?.total_rooms,
    totalTablesCount
  ]);

  const availableCinemaScreens = useMemo(() => {
    if (!isCinema) return [];
    const nums = Array.from(new Set(
      configuredSpaces
        .filter(sp => sp.category === 'cinema_seat' && sp.screenNumber)
        .map(sp => String(sp.screenNumber))
    ));
    return nums.sort((a, b) => Number(a) - Number(b));
  }, [isCinema, configuredSpaces]);

  const availableCinemaRows = useMemo(() => {
    if (!isCinema) return [];
    const rows = Array.from(new Set(
      configuredSpaces
        .filter(sp => sp.category === 'cinema_seat' && sp.rowLabel && (cinemaScreenFilter === 'all' || String(sp.screenNumber) === String(cinemaScreenFilter)))
        .map(sp => String(sp.rowLabel))
    ));
    return rows.sort((a, b) => a.localeCompare(b));
  }, [isCinema, configuredSpaces, cinemaScreenFilter]);

  const filteredSpaces = useMemo(() => {
    return configuredSpaces.filter(sp => {
      // Category filter
      if (activeCategoryFilter !== 'all' && sp.category !== activeCategoryFilter) {
        return false;
      }
      if (isCinema && sp.category === 'cinema_seat') {
        if (cinemaScreenFilter !== 'all' && String(sp.screenNumber) !== String(cinemaScreenFilter)) {
          return false;
        }
        if (cinemaRowFilter !== 'all' && String(sp.rowLabel) !== String(cinemaRowFilter)) {
          return false;
        }
      }
      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const matchesLabel = sp.label.toLowerCase().includes(query);
        const matchesBadge = sp.badge.toLowerCase().includes(query);
        const matchesNum = sp.spaceNumber.toLowerCase().includes(query);
        return matchesLabel || matchesBadge || matchesNum;
      }
      return true;
    });
  }, [configuredSpaces, activeCategoryFilter, isCinema, cinemaScreenFilter, cinemaRowFilter, searchQuery]);

  // Multi-Selection Helpers
  const areAllFilteredSelected = filteredSpaces.length > 0 && filteredSpaces.every(sp => selectedSpaceKeys.has(sp.key));
  const selectedCount = selectedSpaceKeys.size;

  const handleToggleSelectAllFiltered = () => {
    const nextSet = new Set(selectedSpaceKeys);
    if (areAllFilteredSelected) {
      filteredSpaces.forEach(sp => nextSet.delete(sp.key));
    } else {
      filteredSpaces.forEach(sp => nextSet.add(sp.key));
    }
    setSelectedSpaceKeys(nextSet);
  };

  const handleToggleSpaceSelection = (spaceKey) => {
    const nextSet = new Set(selectedSpaceKeys);
    if (nextSet.has(spaceKey)) {
      nextSet.delete(spaceKey);
    } else {
      nextSet.add(spaceKey);
    }
    setSelectedSpaceKeys(nextSet);
  };

  // --------------------------------------------------------------------------
  // 5. ACTIVE PREVIEW DATA & QR DATA URL GENERATION
  // --------------------------------------------------------------------------
  const standeeRestaurant = {
    ...(restaurantInfo || {}),
    ...(settingsForm || {}),
    name: currentName,
    tagline: settingsForm?.tagline ?? restaurantInfo?.tagline ?? '',
    address: settingsForm?.address ?? restaurantInfo?.address ?? '',
    phone: settingsForm?.phone ?? restaurantInfo?.phone ?? '',
    watermark_removal_enabled: settingsForm?.watermark_removal_enabled ?? restaurantInfo?.watermark_removal_enabled
  };

  const activeSpace = useMemo(() => {
    return configuredSpaces.find(s => s.key === activePreviewKey) || configuredSpaces[0] || null;
  }, [configuredSpaces, activePreviewKey]);
  const effectiveThemeId = isCinema ? 'cinema_amber' : selectedTheme;
  const effectiveFrameStyle = isCinema ? 'sticker' : selectedFrame;
  const previewSpec = resolveStandeeSpec({
    space: activeSpace || { spaceType: isCinema ? 'cinema_seat' : (isHotel ? 'room' : 'table'), badge: 'NO SPACE SELECTED' },
    restaurant: standeeRestaurant,
    themeId: effectiveThemeId,
    frameStyle: effectiveFrameStyle,
    showReassurance,
    qrLogoMode
  });

  const renderQrCenterBadgeOverlay = (accent = '#F59E0B', width = 14, height = 10) => {
    const logoSpec = previewSpec.qrCenterLogo || { kind: 'none', src: '' };
    if (logoSpec.kind === 'business' && logoSpec.src) {
      return (
        <span style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '22%',
          height: '22%',
          background: '#FFFFFF',
          padding: '3px',
          borderRadius: '7px',
          border: '1px solid rgba(15,23,42,0.12)',
          boxShadow: '0 2px 6px rgba(0,0,0,0.22)',
          boxSizing: 'border-box',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden'
        }}>
          <img src={logoSpec.src} alt={`${previewSpec.currentName} Logo`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '5px', display: 'block' }} />
        </span>
      );
    }
    if (logoSpec.kind === 'tq') {
      return (
        <span style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: '#FFFFFF',
          padding: '3px 5px',
          borderRadius: '7px',
          border: '1.5px solid rgba(15,23,42,0.14)',
          boxShadow: '0 2px 6px rgba(0,0,0,0.22)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}>
          <TqBrandMarkSvg width={Math.max(20, width + 4)} height={Math.max(13, height + 3)} withPill={false} />
        </span>
      );
    }
    return null;
  };

  const activeToken = activeSpace ? tokenMap[activeSpace.key] : null;
  const isActiveTokenReady = Boolean(activeToken && isValidHmacTokenFormat(activeToken));

  const activeTargetUrl = useMemo(() => {
    if (!activeSpace || !isActiveTokenReady) return '';
    return `${resolveQrOrigin()}/${activeSlug}?${activeSpace.paramName}=${encodeURIComponent(activeSpace.spaceNumber)}&tkn=${encodeURIComponent(activeToken)}`;
  }, [resolveQrOrigin, activeSlug, activeSpace, activeToken, isActiveTokenReady]);

  const [activeQrDataUrl, setActiveQrDataUrl] = useState('');

  // Generate Local QR Data URL for active preview space
  useEffect(() => {
    if (!activeTargetUrl) {
      setActiveQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeTargetUrl, {
      width: 600,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: qrColor || '#000000', light: '#FFFFFF' }
    }).then(dataUrl => {
      if (!cancelled) setActiveQrDataUrl(dataUrl);
    }).catch(err => {
      console.warn('Failed to generate local preview QR:', err);
      if (!cancelled) setActiveQrDataUrl('');
    });
    return () => { cancelled = true; };
  }, [activeTargetUrl, qrColor]);

  // --------------------------------------------------------------------------
  // 6. SINGLE STANDEE PRINT & PNG EXPORT (PHASES 5 & 6)
  // --------------------------------------------------------------------------
  const toastTimerRef = useRef(null);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3500);
  };

  const handleRotateQrSecret = () => {
    if (!token || rotatingSecret) return;
    setRotateImmediate(false);
    setRotateError('');
    setRotateConfirmOpen(true);
  };

  const handleConfirmRotateQrSecret = async () => {
    if (!token || rotatingSecret) return;
    setRotatingSecret(true);
    setRotateError('');
    try {
      const res = await rotateQrSecretApi(token, { immediate: rotateImmediate });
      if (res?.success) {
        setRotateConfirmOpen(false);
        setRotateError('');
        tokenMapRef.current = {};
        setTokenMap({});
        await prefetchTokens(true);
        showToast(rotateImmediate
          ? '🔐 QR secret rotated immediately! Old printed standees revoked.'
          : '🔐 QR signing secret rotated! 24h grace period active for old standees.');
      } else {
        const msg = res?.message || res?.error || 'Failed to rotate QR signing secret';
        setRotateError(msg);
        setTokenError(msg);
      }
    } catch (err) {
      const msg = err?.message || 'Network error rotating QR signing secret';
      setRotateError(msg);
      setTokenError(msg);
    } finally {
      setRotatingSecret(false);
    }
  };

  const handlePrintSingleStandee = async () => {
    if (!activeSpace) return;
    if (!isActiveTokenReady || !activeTargetUrl) {
      showToast(`⚠️ Cannot print: Secure server signature is missing for ${activeSpace.label}.`);
      return;
    }
    if (!activeQrDataUrl) {
      showToast('⏳ Generating local QR code. Please try again in a moment.');
      return;
    }

    const htmlContent = generateStandeePrintDocument({
      cards: [{ space: activeSpace, qrDataUrl: activeQrDataUrl }],
      restaurant: standeeRestaurant,
      themeId: effectiveThemeId,
      frameStyle: effectiveFrameStyle,
      showReassurance,
      isBulk: false,
      qrLogoMode
    });

    executeIframePrint(htmlContent, `${activeSlug}_${activeSpace.spaceNumber}_standee`);
  };

  const handleDownloadPng = async (resMultiplier = 1) => {
    if (!activeSpace || !isActiveTokenReady || !activeQrDataUrl) {
      showToast(`⚠️ Cannot export: Secure server signature is missing for ${activeSpace?.label || 'space'}.`);
      return;
    }

    setExportingPng(true);
    try {
      const canvas = canvasRef.current || document.createElement('canvas');
      const targetWidth = 1200 * resMultiplier;
      const targetHeight = (previewSpec.isCinema && effectiveThemeId === 'cinema_amber' ? 1600 : 1650) * resMultiplier;

      await renderStandeeToCanvas(canvas, {
        space: activeSpace,
        restaurant: standeeRestaurant,
        themeId: effectiveThemeId,
        frameStyle: effectiveFrameStyle,
        qrDataUrl: activeQrDataUrl,
        targetWidth,
        targetHeight,
        showReassurance,
        qrLogoMode
      });

      const link = document.createElement('a');
      const rawName = `${activeSlug || 'menu'}_${activeSpace.spaceNumber}_standee_${targetWidth}x${targetHeight}.png`;
      link.download = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast(`✓ Downloaded ${activeSpace.label} standee (High-Res 300 DPI PNG)`);
    } catch (err) {
      console.error('Failed to export PNG standee:', err);
      showToast('⚠️ Failed to generate standee PNG: ' + (err.message || 'Error'));
    } finally {
      setExportingPng(false);
    }
  };

  // --------------------------------------------------------------------------
  // 7. BULK PRINT FOR SELECTED SPACES (PHASE 6)
  // --------------------------------------------------------------------------
  const handleBulkPrintSelected = async () => {
    const spacesToPrint = configuredSpaces.filter(sp => selectedSpaceKeys.has(sp.key));
    if (spacesToPrint.length === 0) {
      showToast('⚠️ Please select at least one space to print.');
      return;
    }

    // Verify all selected spaces have tokens
    const missingSpaces = spacesToPrint.filter(sp => !tokenMap[sp.key] || !isValidHmacTokenFormat(tokenMap[sp.key]));
    if (missingSpaces.length > 0) {
      showToast(`⚠️ Missing secure signatures for ${missingSpaces.length} space(s) (e.g. ${missingSpaces[0].label}). Click Sync Tokens.`);
      return;
    }

    setPrintingBulk(true);
    setBulkProgress({ current: 0, total: spacesToPrint.length });

    try {
      // Generate QR data URLs locally in batches of 10
      const cards = [];
      const batchSize = 10;

      for (let i = 0; i < spacesToPrint.length; i += batchSize) {
        const batch = spacesToPrint.slice(i, i + batchSize);
        const batchResults = await Promise.all(batch.map(async (sp) => {
          const sig = tokenMap[sp.key];
          const targetUrl = `${resolveQrOrigin()}/${activeSlug}?${sp.paramName}=${encodeURIComponent(sp.spaceNumber)}&tkn=${encodeURIComponent(sig)}`;
          const qrDataUrl = await QRCode.toDataURL(targetUrl, {
            width: 600,
            margin: 1,
            errorCorrectionLevel: 'H',
            color: { dark: qrColor || '#000000', light: '#FFFFFF' }
          });
          return { space: sp, qrDataUrl };
        }));

        cards.push(...batchResults);
        setBulkProgress({ current: Math.min(i + batchSize, spacesToPrint.length), total: spacesToPrint.length });
      }

      const htmlContent = generateStandeePrintDocument({
        cards,
        restaurant: standeeRestaurant,
        themeId: effectiveThemeId,
        frameStyle: effectiveFrameStyle,
        showReassurance,
        isBulk: true,
        qrLogoMode
      });

      executeIframePrint(htmlContent, `${activeSlug}_bulk_standees_${cards.length}`);
      showToast(`✓ Prepared ${cards.length} standees for printing`);
    } catch (err) {
      console.error('Bulk print generation failed:', err);
      showToast('⚠️ Bulk print failed: ' + (err.message || 'Error'));
    } finally {
      setPrintingBulk(false);
    }
  };

  const printTimersRef = useRef([]);
  useEffect(() => {
    return () => {
      printTimersRef.current.forEach(t => clearTimeout(t));
      printTimersRef.current = [];
    };
  }, []);

  const executeIframePrint = (htmlContent, title) => {
    printTimersRef.current.forEach(t => clearTimeout(t));
    printTimersRef.current = [];

    const oldIframe = document.getElementById('touchqr-standee-print-frame');
    if (oldIframe && oldIframe.parentNode) {
      oldIframe.parentNode.removeChild(oldIframe);
    }

    const iframe = document.createElement('iframe');
    iframe.id = 'touchqr-standee-print-frame';
    iframe.title = title || 'TouchQR Standee Print Frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const contentWin = iframe.contentWindow;
    if (!contentWin || !contentWin.document) {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      return;
    }

    let hasPrinted = false;
    let cleanedUp = false;
    const clearAllPrintTimers = () => {
      printTimersRef.current.forEach(t => clearTimeout(t));
      printTimersRef.current = [];
    };
    const cleanupIframe = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      iframe.onload = null;
      clearAllPrintTimers();
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };

    const triggerSinglePrint = () => {
      if (hasPrinted) return;
      hasPrinted = true;
      clearAllPrintTimers();
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (e) {
        console.error('Print trigger failed:', e);
      } finally {
        const postTimer = setTimeout(cleanupIframe, 60000);
        printTimersRef.current.push(postTimer);
      }
    };

    iframe.onload = () => {
      const onloadTimer = setTimeout(triggerSinglePrint, 100);
      printTimersRef.current.push(onloadTimer);
    };

    const doc = contentWin.document;
    doc.open();
    doc.write(htmlContent);
    doc.close();

    try {
      contentWin.addEventListener('afterprint', cleanupIframe, { once: true });
    } catch (_) {}

    const fallbackTimer = setTimeout(triggerSinglePrint, 900);
    printTimersRef.current.push(fallbackTimer);
  };

  // --------------------------------------------------------------------------
  // 7.5 AUTHORITATIVE SPACE PLAN LIMITS & FEATURE LOCK VALIDATION
  // --------------------------------------------------------------------------
  const currentTablesCount = Math.max(0, Number(settingsForm?.total_tables ?? restaurantInfo?.total_tables ?? totalTablesCount ?? 0));
  const currentCabinsCount = Math.max(0, Number(settingsForm?.total_cabins ?? restaurantInfo?.total_cabins ?? 0));
  const currentVipCount = Math.max(0, Number(settingsForm?.total_vip ?? restaurantInfo?.total_vip ?? 0));
  const currentRoomsCount = Math.max(0, Number(settingsForm?.total_rooms ?? restaurantInfo?.total_rooms ?? 0));

  const isTablesEnabled = capabilities?.tables_enabled !== false && capabilities?.tables_enabled !== 0;
  const isCabinsEnabled = Boolean(capabilities?.cabins_enabled);
  const isVipEnabled = Boolean(capabilities?.vip_enabled);
  const isRoomsEnabled = capabilities?.rooms_enabled !== false && capabilities?.rooms_enabled !== 0;

  const maxTables = capabilities?.max_tables ?? 20;
  const maxCabins = capabilities?.max_cabins ?? 0;
  const maxVip = capabilities?.max_vip ?? 0;
  const maxRooms = capabilities?.max_rooms ?? 60;

  const handleAddSpaceCheck = (spaceType) => {
    if (spaceType === 'table') {
      if (!isTablesEnabled) {
        showToast('🔒 Dining Tables are disabled in your current SaaS plan.');
        return;
      }
      if (currentTablesCount >= maxTables) {
        showToast(`⚠️ Plan Limit Reached: Max ${maxTables} dining tables allowed on your plan.`);
        return;
      }
      onAddTable(currentTablesCount + 1, 'table');
    } else if (spaceType === 'cabin') {
      if (!isCabinsEnabled) {
        showToast('🔒 Private Cabins are not included in your current SaaS plan. Upgrade to Pro.');
        return;
      }
      if (currentCabinsCount >= maxCabins) {
        showToast(`⚠️ Plan Limit Reached: Max ${maxCabins} private cabins allowed on your plan.`);
        return;
      }
      onAddTable(currentCabinsCount + 1, 'cabin');
    } else if (spaceType === 'vip') {
      if (!isVipEnabled) {
        showToast('🔒 VIP Lounges are not included in your current SaaS plan. Upgrade to Pro.');
        return;
      }
      if (currentVipCount >= maxVip) {
        showToast(`⚠️ Plan Limit Reached: Max ${maxVip} VIP lounges allowed on your plan.`);
        return;
      }
      onAddTable(currentVipCount + 1, 'vip');
    } else if (spaceType === 'room') {
      if (!isRoomsEnabled) {
        showToast('🔒 Guest Rooms are disabled in your current SaaS plan.');
        return;
      }
      if (currentRoomsCount >= maxRooms) {
        showToast(`⚠️ Plan Limit Reached: Max ${maxRooms} guest rooms allowed on your plan.`);
        return;
      }
      onAddTable(currentRoomsCount + 1, 'room');
    }
  };

  // --------------------------------------------------------------------------
  // 8. RENDER MASTER-DETAIL LAYOUT (PHASE 2)
  // --------------------------------------------------------------------------
  const theme = STANDEE_THEMES[effectiveThemeId] || STANDEE_THEMES.emerald;
  const cardMet = resolveMetallicStops(theme.cardBorder, theme.accentColor);
  const ribMet = resolveMetallicStops(theme.ribbonAccent, theme.accentColor);

  return (
    <div className="standee-workspace-wrapper">
      {/* Hidden Canvas for High-Resolution PNG Render */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', left: '12px', maxWidth: '420px', marginLeft: 'auto', boxSizing: 'border-box',
          right: '12px',
          background: '#0F172A',
          color: '#FFFFFF',
          padding: '12px 20px',
          borderRadius: '10px',
          boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '0.88rem',
          fontWeight: 600
        }}>
          <CheckCircle2 size={18} color="#10B981" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* WORKSPACE HEADER */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
        marginBottom: '20px',
        borderBottom: '1px solid #E2E8F0',
        paddingBottom: '16px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0F172A', margin: 0 }}>
              QR Standee Management
            </h1>
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.84rem', color: '#64748B' }}>
            {isHotel 
              ? 'Manage and print tamper-proof QR standees for your guest rooms.'
              : isCinema 
              ? 'Manage and print tamper-proof QR standees for your cinema screens and seats.'
              : 'Manage and print tamper-proof QR standees for your tables, cabins & lounges.'
            }
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => prefetchTokens(true)}
            disabled={loadingTokens}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: '0.80rem',
              fontWeight: 600,
              cursor: loadingTokens ? 'wait' : 'pointer'
            }}
            title="Refresh cryptographic signatures for all spaces"
          >
            <RefreshCw size={13} className={loadingTokens ? 'animate-spin' : ''} />
            <span>{loadingTokens ? 'Signing...' : 'Sync Tokens'}</span>
          </button>

          <button
            type="button"
            onClick={handleRotateQrSecret}
            disabled={rotatingSecret}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #FDE68A',
              background: '#FFFBEB',
              color: '#92400E',
              fontSize: '0.80rem',
              fontWeight: 700,
              cursor: rotatingSecret ? 'wait' : 'pointer'
            }}
            title="Rotate cryptographic QR signing key with 24-hour grace period"
          >
            <ShieldCheck size={13} />
            <span>{rotatingSecret ? 'Rotating...' : 'Rotate Secret'}</span>
          </button>

          {isCinema && onBackToSetup && (
            <button
              type="button"
              onClick={() => onBackToSetup('cinema')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 12px',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                background: '#F8FAFC',
                color: '#475569',
                fontSize: '0.80rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <Settings size={13} />
              <span>Cinema Setup</span>
            </button>
          )}
        </div>
      </div>

      {/* ERROR NOTICE IF TOKENS FAILED */}
      {tokenError && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '10px 16px',
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          borderRadius: '8px',
          color: '#991B1B',
          fontSize: '0.82rem',
          marginBottom: '16px'
        }}>
          <AlertTriangle size={16} />
          <span>{tokenError}</span>
          <button
            type="button"
            onClick={() => prefetchTokens(true)}
            style={{
              marginLeft: 'auto',
              background: 'transparent',
              border: 'none',
              color: '#991B1B',
              fontWeight: 700,
              textDecoration: 'underline',
              cursor: 'pointer'
            }}
          >
            Retry Now
          </button>
        </div>
      )}

      {/* MOBILE SEGMENTED VIEW SWITCHER (< 768px) */}
      <div className="standee-mobile-tabs">
        <button
          type="button"
          onClick={() => setMobileViewTab('list')}
          className={`standee-mobile-tab-btn ${mobileViewTab === 'list' ? 'active' : ''}`}
        >
          <span>📋 Spaces ({configuredSpaces.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileViewTab('preview')}
          className={`standee-mobile-tab-btn ${mobileViewTab === 'preview' ? 'active' : ''}`}
        >
          <span>👁️ Standee {activeSpace ? `(${activeSpace.label})` : 'Preview'}</span>
        </button>
      </div>

      {/* MASTER-DETAIL RESPONSIVE GRID */}
      <div className="standee-workspace-grid">
        
        {/* ================================================================= */}
        {/* LEFT PANEL: CONFIGURED SPACES & INVENTORY MANAGEMENT              */}
        {/* ================================================================= */}
        <div className={`standee-inventory-panel ${mobileViewTab !== 'list' ? 'mobile-hidden' : ''}`}>
          {/* Capacity Hub & Spaces Overview Deck */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
            {/* Header Title Row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Physical Spaces
                </span>
                <span style={{ fontSize: '0.74rem', fontWeight: 800, background: '#0F172A', color: '#DFBA67', padding: '2px 8px', borderRadius: '12px' }}>
                  {configuredSpaces.length} Total
                </span>
              </div>
              <div style={{ fontSize: '0.76rem', color: '#64748B' }}>
                {selectedCount === 1 
                  ? '1 space selected' 
                  : selectedCount > 1 
                  ? `${selectedCount} spaces selected for bulk print` 
                  : 'Click card to live-preview'}
              </div>
            </div>

            {/* Search Input Bar */}
            <div style={{ position: 'relative', width: '100%' }}>
              <Search
                size={16}
                color="#64748B"
                style={{
                  position: 'absolute',
                  left: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none'
                }}
              />
              <input
                type="text"
                placeholder={isHotel ? "Search rooms (e.g. Room 101)..." : isCinema ? "Search seats or screens..." : "Search tables, cabins, lounges..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="standee-search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: '#E2E8F0',
                    border: 'none',
                    borderRadius: '50%',
                    width: '18px',
                    height: '18px',
                    color: '#475569',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0
                  }}
                  title="Clear search"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            {/* Cinema Screen & Row Filter Dropdowns */}
            {isCinema && (availableCinemaScreens.length > 0 || availableCinemaRows.length > 0) && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%' }}>
                {availableCinemaScreens.length > 0 && (
                  <select
                    aria-label="Filter by Cinema Screen"
                    value={cinemaScreenFilter}
                    onChange={(e) => {
                      setCinemaScreenFilter(e.target.value);
                      setCinemaRowFilter('all');
                    }}
                    style={{
                      flex: '1 1 120px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="all">All Screens ({availableCinemaScreens.length})</option>
                    {availableCinemaScreens.map((sc) => (
                      <option key={sc} value={sc}>Screen {sc}</option>
                    ))}
                  </select>
                )}
                {availableCinemaRows.length > 0 && (
                  <select
                    aria-label="Filter by Cinema Row"
                    value={cinemaRowFilter}
                    onChange={(e) => setCinemaRowFilter(e.target.value)}
                    style={{
                      flex: '1 1 120px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="all">All Rows ({availableCinemaRows.length})</option>
                    {availableCinemaRows.map((rw) => (
                      <option key={rw} value={rw}>Row {rw}</option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Category Filter Chips & Contextual Section Add Action */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', width: '100%' }}>
              <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', flexWrap: 'nowrap', maxWidth: '100%', paddingBottom: '4px', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none' }}>
                <button
                  type="button"
                  onClick={() => setActiveCategoryFilter('all')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '16px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    border: activeCategoryFilter === 'all' ? '1.5px solid #0F172A' : '1px solid #E2E8F0',
                    background: activeCategoryFilter === 'all' ? '#0F172A' : '#FFFFFF',
                    color: activeCategoryFilter === 'all' ? '#FFFFFF' : '#475569',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                    whiteSpace: 'nowrap'
                  }}
                >
                  All ({configuredSpaces.length})
                </button>
                {availableCategories.map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategoryFilter(cat.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 12px',
                      borderRadius: '16px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      border: activeCategoryFilter === cat.id ? '1.5px solid #0F172A' : '1px solid #E2E8F0',
                      background: activeCategoryFilter === cat.id ? '#0F172A' : '#FFFFFF',
                      color: activeCategoryFilter === cat.id ? '#FFFFFF' : '#475569',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      flexShrink: 0,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label} ({cat.count})</span>
                  </button>
                ))}
              </div>

              {/* Contextual Single Add Button: Exclusively for Current Section with Plan Guard */}
              {!isCinema && onAddTable && (
                <div style={{ position: 'relative' }}>
                  {activeCategoryFilter === 'table' && (
                    <button
                      type="button"
                      onClick={() => handleAddSpaceCheck('table')}
                      disabled={savingQuick}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: currentTablesCount >= maxTables ? '#94A3B8' : '#167A55',
                        color: '#FFFFFF',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: savingQuick ? 'wait' : 'pointer',
                        boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)'
                      }}
                      title={currentTablesCount >= maxTables ? `Max limit of ${maxTables} dining tables reached` : "Add 1 more Dining Table"}
                    >
                      <Plus size={14} /> {currentTablesCount >= maxTables ? `Limit Reached (${maxTables})` : 'Add Table'}
                    </button>
                  )}

                  {activeCategoryFilter === 'cabin' && (
                    <button
                      type="button"
                      onClick={() => handleAddSpaceCheck('cabin')}
                      disabled={savingQuick}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: !isCabinsEnabled ? '#D97706' : (currentCabinsCount >= maxCabins ? '#94A3B8' : '#1E40AF'),
                        color: '#FFFFFF',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: savingQuick ? 'wait' : 'pointer',
                        boxShadow: '0 2px 6px rgba(30, 64, 175, 0.25)'
                      }}
                      title={!isCabinsEnabled ? "Private Cabins locked in current plan. Upgrade to Pro." : (currentCabinsCount >= maxCabins ? `Max limit of ${maxCabins} cabins reached` : "Add 1 more Private Cabin")}
                    >
                      <Plus size={14} /> {!isCabinsEnabled ? '🔒 Unlock Cabins (Pro)' : (currentCabinsCount >= maxCabins ? `Limit Reached (${maxCabins})` : 'Add Cabin')}
                    </button>
                  )}

                  {activeCategoryFilter === 'vip' && (
                    <button
                      type="button"
                      onClick={() => handleAddSpaceCheck('vip')}
                      disabled={savingQuick}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: !isVipEnabled ? '#D97706' : (currentVipCount >= maxVip ? '#94A3B8' : '#7C3AED'),
                        color: '#FFFFFF',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: savingQuick ? 'wait' : 'pointer',
                        boxShadow: '0 2px 6px rgba(124, 58, 237, 0.25)'
                      }}
                      title={!isVipEnabled ? "VIP Lounges locked in current plan. Upgrade to Pro." : (currentVipCount >= maxVip ? `Max limit of ${maxVip} lounges reached` : "Add 1 more VIP Lounge")}
                    >
                      <Plus size={14} /> {!isVipEnabled ? '🔒 Unlock Lounges (Pro)' : (currentVipCount >= maxVip ? `Limit Reached (${maxVip})` : 'Add Lounge')}
                    </button>
                  )}

                  {activeCategoryFilter === 'room' && (
                    <button
                      type="button"
                      onClick={() => handleAddSpaceCheck('room')}
                      disabled={savingQuick}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        border: 'none',
                        background: currentRoomsCount >= maxRooms ? '#94A3B8' : '#167A55',
                        color: '#FFFFFF',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: savingQuick ? 'wait' : 'pointer',
                        boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)'
                      }}
                      title={currentRoomsCount >= maxRooms ? `Max limit of ${maxRooms} rooms reached` : "Add 1 more Guest Room"}
                    >
                      <Plus size={14} /> {currentRoomsCount >= maxRooms ? `Limit Reached (${maxRooms})` : 'Add Room'}
                    </button>
                  )}

                  {activeCategoryFilter === 'all' && (
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowAddSpaceMenu(prev => !prev);
                        }}
                        disabled={savingQuick}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#0F172A',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: savingQuick ? 'wait' : 'pointer',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                        }}
                      >
                        <Plus size={14} /> Add Space ▾
                      </button>
                      {showAddSpaceMenu && (
                        <div
                          className="standee-add-dropdown"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isHotel ? (
                            <button
                              type="button"
                              onClick={() => {
                                setShowAddSpaceMenu(false);
                                handleAddSpaceCheck('room');
                              }}
                              style={{
                                width: '100%',
                                padding: '9px 14px',
                                textAlign: 'left',
                                background: 'none',
                                border: 'none',
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                color: '#0F172A',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                whiteSpace: 'nowrap'
                              }}
                              onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                              onMouseLeave={e => e.currentTarget.style.background = 'none'}
                            >
                              <span style={{ fontSize: '1rem', flexShrink: 0 }}>🏨</span>
                              <span>Add Room</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAddSpaceMenu(false);
                                  handleAddSpaceCheck('table');
                                }}
                                style={{
                                  width: '100%',
                                  padding: '9px 14px',
                                  textAlign: 'left',
                                  background: 'none',
                                  border: 'none',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  color: '#0F172A',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  whiteSpace: 'nowrap'
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                                onMouseLeave={e => e.currentTarget.style.background = 'none'}
                              >
                                <span style={{ fontSize: '1rem', flexShrink: 0 }}>🍽️</span>
                                <span>Add Table</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAddSpaceMenu(false);
                                  handleAddSpaceCheck('cabin');
                                }}
                                style={{
                                  width: '100%',
                                  padding: '9px 14px',
                                  textAlign: 'left',
                                  background: 'none',
                                  border: 'none',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  color: isCabinsEnabled ? '#0F172A' : '#94A3B8',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  whiteSpace: 'nowrap'
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                                onMouseLeave={e => e.currentTarget.style.background = 'none'}
                              >
                                <span style={{ fontSize: '1rem', flexShrink: 0 }}>🛋️</span>
                                <span>{isCabinsEnabled ? 'Add Cabin' : 'Add Cabin 🔒 (Pro)'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAddSpaceMenu(false);
                                  handleAddSpaceCheck('vip');
                                }}
                                style={{
                                  width: '100%',
                                  padding: '9px 14px',
                                  textAlign: 'left',
                                  background: 'none',
                                  border: 'none',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  color: isVipEnabled ? '#0F172A' : '#94A3B8',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  whiteSpace: 'nowrap'
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = '#F8FAFC'}
                                onMouseLeave={e => e.currentTarget.style.background = 'none'}
                              >
                                <span style={{ fontSize: '1rem', flexShrink: 0 }}>👑</span>
                                <span>{isVipEnabled ? 'Add Lounge' : 'Add Lounge 🔒 (Pro)'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bulk Selection Toolbar */}
            {filteredSpaces.length > 0 && (
              <div className="standee-bulk-toolbar">
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, color: '#334155' }}>
                  <input
                    type="checkbox"
                    checked={areAllFilteredSelected}
                    onChange={handleToggleSelectAllFiltered}
                    style={{ cursor: 'pointer' }}
                  />
                  <span>Select All Filtered ({filteredSpaces.length})</span>
                </label>

                {selectedCount > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedSpaceKeys(new Set())}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#64748B',
                        fontSize: '0.74rem',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                        padding: '2px 4px'
                      }}
                      title="Clear selection"
                    >
                      Clear
                    </button>
                    {selectedCount > 1 ? (
                      <button
                        type="button"
                        onClick={handleBulkPrintSelected}
                        disabled={printingBulk}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 14px',
                          borderRadius: '6px',
                          border: 'none',
                          background: '#0A2315',
                          color: '#DFBA67',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: printingBulk ? 'wait' : 'pointer',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        <Printer size={14} />
                        <span>
                          {printingBulk 
                            ? `Generating (${bulkProgress.current}/${bulkProgress.total})...`
                            : `Bulk Print (${selectedCount})`
                          }
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleBulkPrintSelected}
                        disabled={printingBulk}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 12px',
                          borderRadius: '6px',
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#0F172A',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: printingBulk ? 'wait' : 'pointer',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        <Printer size={13} />
                        <span>
                          {printingBulk ? 'Generating...' : 'Print Selected (1)'}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* SPACES LIST */}
          <div className="standee-spaces-list">
            {configuredSpaces.length === 0 ? (
              <div style={{ padding: '32px 20px', textAlign: 'center', background: '#F8FAFC', borderRadius: '16px', border: '1px solid #E2E8F0' }}>
                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#EAF4EE', color: '#065F46', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px auto', fontSize: '1.4rem' }}>
                  {isHotel ? '🏨' : isCinema ? '🎬' : '🍽️'}
                </div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '0 0 6px 0' }}>
                  {isCinema ? 'Cinema Setup Required' : isHotel ? 'Generate Room QR Standees' : 'Generate Table QR Standees'}
                </h3>
                <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '380px', margin: '0 auto 16px auto', lineHeight: 1.5 }}>
                  {isCinema
                    ? 'Cinema seat ordering requires configuring auditorium screens and seats in Cinema Setup.'
                    : isHotel
                    ? 'Enter your total number of guest rooms to instantly generate in-room QR standees with cryptographic signatures.'
                    : 'Enter your total number of dining tables to instantly generate unique QR standees for each table.'
                  }
                </p>

                {!isCinema ? (
                  <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: '8px', maxWidth: '100%', boxSizing: 'border-box', background: '#FFFFFF', padding: '8px 12px', borderRadius: '12px', border: '1.5px solid #CBD5E1' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#334155' }}>
                        {isHotel ? 'Total Rooms:' : 'Total Tables:'}
                      </span>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={quickCount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setQuickCount('');
                            return;
                          }
                          const parsed = parseInt(raw, 10);
                          if (!isNaN(parsed)) {
                            setQuickCount(Math.min(500, Math.max(0, parsed)));
                          }
                        }}
                        aria-label={isHotel ? 'Total Rooms' : 'Total Tables'}
                        style={{ width: '64px', minHeight: '36px', height: '36px', padding: '6px 8px', borderRadius: '8px', border: '1px solid #CBD5E1', fontWeight: 800, fontSize: '16px', textAlign: 'center', boxSizing: 'border-box' }}
                      />
                      <button
                        type="button"
                        onClick={() => handleQuickSetSpaces(quickCount)}
                        disabled={savingQuick || quickCount === '' || Number(quickCount) < 1}
                        style={{
                          padding: '8px 16px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#167A55',
                          color: '#FFFFFF',
                          fontWeight: 800,
                          fontSize: '0.84rem',
                          cursor: (savingQuick || quickCount === '' || Number(quickCount) < 1) ? 'not-allowed' : 'pointer',
                          opacity: (savingQuick || quickCount === '' || Number(quickCount) < 1) ? 0.65 : 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        {savingQuick ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        <span>{savingQuick ? 'Generating...' : (quickCount === '' || Number(quickCount) < 1) ? 'Enter Count' : `Generate ${parseInt(quickCount, 10)} QRs`}</span>
                      </button>
                    </div>
                    {onBackToSetup && (
                      <button
                        type="button"
                        onClick={() => onBackToSetup(isHotel ? 'profile' : 'general')}
                        style={{ background: 'none', border: 'none', color: '#64748B', fontSize: '0.76rem', textDecoration: 'underline', cursor: 'pointer' }}
                      >
                        Or configure in Business Settings
                      </button>
                    )}
                  </div>
                ) : (
                  onBackToSetup && (
                    <button
                      type="button"
                      onClick={() => onBackToSetup('cinema')}
                      style={{
                        padding: '10px 20px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#0F172A',
                        color: '#FFFFFF',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      🎬 Go to Cinema Setup
                    </button>
                  )
                )}
              </div>
            ) : filteredSpaces.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: '#64748B', fontSize: '0.85rem' }}>
                {searchQuery ? (
                  <>No spaces match "{searchQuery}". <button type="button" onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', color: '#2563EB', textDecoration: 'underline', cursor: 'pointer' }}>Clear search</button></>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '2rem' }}>
                      {activeCategoryFilter === 'cabin' ? '🛋️' : activeCategoryFilter === 'vip' ? '👑' : activeCategoryFilter === 'room' ? '🏨' : '🍽️'}
                    </span>
                    <strong style={{ fontSize: '0.92rem', color: '#334155' }}>
                      No {activeCategoryFilter === 'cabin' ? 'Private Cabins' : activeCategoryFilter === 'vip' ? 'VIP Lounges' : activeCategoryFilter === 'room' ? 'Guest Rooms' : 'Dining Tables'} Configured
                    </strong>
                    <span style={{ fontSize: '0.78rem', color: '#94A3B8', maxWidth: '300px' }}>
                      Click the "+ Add" button above to configure your first {activeCategoryFilter === 'cabin' ? 'private cabin' : activeCategoryFilter === 'vip' ? 'VIP lounge' : activeCategoryFilter === 'room' ? 'guest room' : 'dining table'}.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              filteredSpaces.map(sp => {
                const isSelectedForPrint = selectedSpaceKeys.has(sp.key);
                const isCurrentlyPreviewed = activePreviewKey === sp.key;
                const hasValidToken = Boolean(tokenMap[sp.key] && isValidHmacTokenFormat(tokenMap[sp.key]));
                const isSpaceInactive = inactiveList.includes(sp.key.toLowerCase()) || (!sp.key.startsWith('counter:') && inactiveList.includes(String(sp.spaceNumber || '').trim().toLowerCase()));

                return (
                  <div
                    key={sp.key}
                    onClick={() => {
                      setActivePreviewKey(sp.key);
                      setMobileViewTab('preview');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      borderRadius: '12px',
                      border: isCurrentlyPreviewed ? '2px solid #0A2315' : '1px solid #E2E8F0',
                      background: isCurrentlyPreviewed ? '#F0FDF4' : '#FFFFFF',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                      {/* Checkbox for selection with complete stopPropagation */}
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                        onTouchStart={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '6px',
                          margin: '-6px 0 -6px -4px',
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelectedForPrint}
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                          onChange={(e) => {
                            e.stopPropagation();
                            handleToggleSpaceSelection(sp.key);
                          }}
                          style={{ cursor: 'pointer', width: '18px', height: '18px', flexShrink: 0 }}
                        />
                      </div>

                      <span style={{ fontSize: '1.25rem', flexShrink: 0 }}>{sp.icon}</span>

                      {/* Info Column */}
                      <div style={{ minWidth: 0, flex: 1, paddingRight: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.94rem', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {sp.label}
                          </span>
                          {isCurrentlyPreviewed && (
                            <span style={{
                              fontSize: '0.62rem',
                              fontWeight: 900,
                              background: '#0A2315',
                              color: '#DFBA67',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              whiteSpace: 'nowrap',
                              flexShrink: 0
                            }}>
                              PREVIEW
                            </span>
                          )}
                        </div>
                        <div style={{ marginTop: '2px', fontSize: '0.72rem', color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sp.categoryLabel}
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Dedicated 2-Row Stack (Active Button + Secured Token) */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', gap: '4px', flexShrink: 0 }}>
                      {/* Active / Inactive Pause Toggle */}
                      {onToggleSpaceActive && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSpaceActive(sp.key);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            border: isSpaceInactive ? '1px solid #FCD34D' : '1px solid #BBF7D0',
                            background: isSpaceInactive ? '#FFFBEB' : '#EAF4EE',
                            color: isSpaceInactive ? '#B45309' : '#059669',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                          title={isSpaceInactive ? 'Space is paused (offline). Click to Activate.' : 'Space is active (online). Click to Pause.'}
                        >
                          {isSpaceInactive ? '⏸️ Paused' : '🟢 Active'}
                        </button>
                      )}

                      {/* Cryptographic Signature Status */}
                      <div style={{ fontSize: '0.68rem', lineHeight: 1 }}>
                        {hasValidToken ? (
                          <span style={{ color: '#059669', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>
                            <ShieldCheck size={11} /> Secured
                          </span>
                        ) : loadingTokens ? (
                          <span style={{ color: '#D97706', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>
                            <RefreshCw size={11} className="animate-spin" /> Signing...
                          </span>
                        ) : (
                          <span style={{ color: '#DC2626', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>
                            <AlertTriangle size={11} /> No Token
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ================================================================= */}
        {/* RIGHT PANEL: LIVE STANDEE PREVIEW & EXPORT ACTIONS               */}
        {/* ================================================================= */}
        <div className={`standee-preview-panel ${mobileViewTab !== 'preview' ? 'mobile-hidden' : ''}`}>
          {/* Mobile Quick Back to List Button */}
          <div className="standee-mobile-back-row">
            <button
              type="button"
              onClick={() => setMobileViewTab('list')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#334155',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              ← Back to Spaces List
            </button>
          </div>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #F1F5F9', paddingBottom: '12px' }}>
            <div>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Live Standee Preview
              </span>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '2px 0 0 0' }}>
                {activeSpace ? activeSpace.label : configuredSpaces.length === 0 ? 'No Spaces Configured' : 'Select a Space'}
              </h3>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {/* Token Status Indicator */}
              {isActiveTokenReady ? (
                <span style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: '#059669',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  <ShieldCheck size={14} /> Ready to Print
                </span>
              ) : activeSpace ? (
                <span style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: '#D97706',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  <RefreshCw size={14} className="animate-spin" /> Fetching Token...
                </span>
              ) : (
                <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748B' }}>
                  {configuredSpaces.length === 0 ? 'No Spaces' : 'Standby'}
                </span>
              )}

              {/* Safe Delete Active Space Button in Header (excluded for cinema & billing counter) */}
              {!isCinema && onDeleteTable && activeSpace && activeSpace.spaceType !== 'counter' && (
                <button
                  type="button"
                  onClick={() => setSpaceToDelete(activeSpace)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    color: '#64748B',
                    fontSize: '0.70rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#FECACA';
                    e.currentTarget.style.color = '#DC2626';
                    e.currentTarget.style.background = '#FEF2F2';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#E2E8F0';
                    e.currentTarget.style.color = '#64748B';
                    e.currentTarget.style.background = '#F8FAFC';
                  }}
                  title={`Delete ${activeSpace.label}`}
                >
                  <Trash2 size={12} />
                  <span>Delete Space</span>
                </button>
              )}
            </div>
          </div>

          {configuredSpaces.length === 0 ? (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '60px 24px',
              textAlign: 'center',
              background: '#F8FAFC',
              borderRadius: '16px',
              border: '2px dashed #CBD5E1',
              marginTop: '16px',
              minHeight: '380px'
            }}>
              <div style={{
                width: '64px',
                height: '64px',
                borderRadius: '16px',
                background: '#EAF4EE',
                color: '#065F46',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.8rem',
                marginBottom: '16px'
              }}>
                {isHotel ? '🏨' : isCinema ? '🎬' : '🍽️'}
              </div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0F172A', margin: '0 0 8px 0' }}>
                No Physical Spaces to Preview
              </h3>
              <p style={{ fontSize: '0.84rem', color: '#64748B', maxWidth: '320px', margin: '0 0 20px 0', lineHeight: 1.5 }}>
                You haven't created any {isHotel ? 'guest rooms' : isCinema ? 'cinema screens' : 'dining tables, cabins, or lounges'} yet. Create your first space to generate and preview standees.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (isCinema) {
                    if (onBackToSetup) onBackToSetup('cinema');
                    else setMobileViewTab('list');
                    return;
                  }
                  setMobileViewTab('list');
                  handleAddSpaceCheck(isCinema ? 'cinema_seat' : isHotel ? 'room' : 'table');
                }}
                disabled={savingQuick}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0A2315',
                  color: '#DFBA67',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: savingQuick ? 'wait' : 'pointer',
                  boxShadow: '0 4px 12px rgba(10,35,21,0.2)'
                }}
              >
                <Plus size={16} /> Add First {isHotel ? 'Room' : isCinema ? 'Screen' : 'Table'}
              </button>
            </div>
          ) : (
            <>
              {/* REALISTIC STANDEE PREVIEW CONTAINER */}
          <div style={{
            background: '#F8FAFC',
            borderRadius: '16px',
            border: '1px solid #E2E8F0',
            padding: '24px 16px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            position: 'relative',
            width: '100%',
            boxSizing: 'border-box'
          }}>
            {/* The Vertical-Aware Standee Card Frame */}
            <div
              className="standee-preview-card-frame"
              style={previewSpec.isCinema && theme.id === 'cinema_amber' ? {
                maxWidth: '324px',
                width: '100%',
                aspectRatio: '3 / 4',
                padding: 0,
                border: 'none',
                borderRadius: '12.5% / 9.38%',
                background: '#070D1D',
                textAlign: 'center',
                boxShadow: '0 14px 32px rgba(0,0,0,0.18)',
                position: 'relative',
                boxSizing: 'border-box',
                overflow: 'hidden'
              } : {
                maxWidth: '324px',
                width: '100%',
                padding: '16px 14px 0 14px',
                border: `${STANDEE_FRAMES[effectiveFrameStyle]?.borderWidth || '3.5px'} solid ${previewSpec.isCinema ? '#FFFFFF' : theme.cardBorder}`,
                borderRadius: previewSpec.isCinema ? '22px' : (STANDEE_FRAMES[effectiveFrameStyle]?.borderRadius || '24px'),
                background: previewSpec.isCinema
                  ? `linear-gradient(180deg, ${theme.isDark ? theme.cardBg : '#070D1D'} 0%, #091326 70%, #2D080E 100%)`
                  : (theme.isDark ? theme.cardBg : `radial-gradient(circle at 50% 38%, #FFFFFF 0%, ${theme.cardBg} 68%, #F6ECD4 100%)`),
                textAlign: 'center',
                boxShadow: '0 14px 32px rgba(0,0,0,0.14)',
                position: 'relative',
                boxSizing: 'border-box',
                overflow: 'hidden'
              }}
            >
              {/* Acrylic Top-Right Glare (Non-Cinema) */}
              {!previewSpec.isCinema && STANDEE_FRAMES[effectiveFrameStyle]?.hasGlare && (
                <div style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  width: '90px',
                  height: '90px',
                  background: 'radial-gradient(circle at top right, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 70%)',
                  borderRadius: '0 24px 0 0',
                  pointerEvents: 'none'
                }} />
              )}

              {/* Inner Frame (Non-Cinema) */}
              {!previewSpec.isCinema && STANDEE_FRAMES[effectiveFrameStyle]?.hasInnerFrame && (
                <div style={{
                  position: 'absolute',
                  top: '6px',
                  left: '6px',
                  right: '6px',
                  bottom: '6px',
                  border: `1.5px solid ${theme.innerBorder}`,
                  borderRadius: previewSpec.isHotel ? '12px' : '18px',
                  pointerEvents: 'none',
                  zIndex: 1
                }} />
              )}

              {previewSpec.isCinema && theme.id === 'cinema_amber' ? (
                <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                  <img
                    src={resolveCinemaTemplateAssetUrl()}
                    alt={`${previewSpec.currentName} Cinema QR Standee`}
                    style={{ width: '100%', height: '100%', display: 'block', objectFit: 'fill', transform: 'scale(1.012)' }}
                  />
                  {/* Header Cinema Business Name Overlay */}
                  <div style={{
                    position: 'absolute',
                    top: `${CINEMA_TEMPLATE_SLOTS.header.topPct}%`,
                    left: `${CINEMA_TEMPLATE_SLOTS.header.leftPct}%`,
                    width: `${CINEMA_TEMPLATE_SLOTS.header.widthPct}%`,
                    height: `${CINEMA_TEMPLATE_SLOTS.header.heightPct}%`,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textAlign: 'center',
                    zIndex: 2
                  }}>
                    <h3 style={{
                      fontFamily: "'Plus Jakarta Sans', sans-serif",
                      fontSize: '1.48rem',
                      fontWeight: 900,
                      letterSpacing: '-0.4px',
                      color: '#FFFFFF',
                      margin: 0,
                      lineHeight: 1.08,
                      wordBreak: 'break-word'
                    }}>
                      {previewSpec.currentName}
                    </h3>
                  </div>

                  {/* Square QR Overlay Centered Inside White Plaque */}
                  <div style={{
                    position: 'absolute',
                    left: `${CINEMA_TEMPLATE_SLOTS.qr.centerXPct}%`,
                    top: `${CINEMA_TEMPLATE_SLOTS.qr.centerYPct}%`,
                    width: `${CINEMA_TEMPLATE_SLOTS.qr.widthPct}%`,
                    aspectRatio: '1 / 1',
                    transform: 'translate(-50%, -50%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 2
                  }}>
                    {activeQrDataUrl ? (
                      <>
                        <img src={activeQrDataUrl} alt="Standee QR Code" style={{ width: '100%', height: '100%', display: 'block' }} />
                        {renderQrCenterBadgeOverlay('#F59E0B', 14, 10)}
                      </>
                    ) : (
                      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F1F5F9', borderRadius: '8px', color: '#64748B', fontSize: '0.58rem' }}>
                        {activeSpace ? 'Signing...' : 'No Seat'}
                      </div>
                    )}
                  </div>

                  {/* Seat Badge Text Inside White Ticket Pill */}
                  <div style={{
                    position: 'absolute',
                    left: `${CINEMA_TEMPLATE_SLOTS.seat.leftPct}%`,
                    top: `${CINEMA_TEMPLATE_SLOTS.seat.topPct}%`,
                    width: `${CINEMA_TEMPLATE_SLOTS.seat.widthPct}%`,
                    height: `${CINEMA_TEMPLATE_SLOTS.seat.heightPct}%`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 6px',
                    boxSizing: 'border-box',
                    zIndex: 2
                  }}>
                    <span style={{ color: '#090D16', fontSize: '0.94rem', fontWeight: 900, letterSpacing: '0.1px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '96%' }}>
                      {previewSpec.badgeLabel}
                    </span>
                  </div>
                  {previewSpec.showWatermark && (
                    <div style={{
                      position: 'absolute',
                      bottom: '3.4%',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'rgba(7, 13, 29, 0.80)',
                      border: '1px solid rgba(245, 158, 11, 0.42)',
                      padding: '2px 10px',
                      borderRadius: '999px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                      fontSize: '0.50rem',
                      color: '#E2E8F0',
                      letterSpacing: '0.2px',
                      zIndex: 2,
                      whiteSpace: 'nowrap'
                    }}>
                      <span style={{ fontStyle: 'italic', fontWeight: 500 }}>Powered by</span>
                      <TqBrandMarkSvg width={19} height={13} withPill={true} />
                      <span style={{ fontWeight: 900, letterSpacing: '-0.1px' }}>
                        <span style={{ color: '#22C55E' }}>Touch</span>
                        <span style={{ color: '#FFCA0A' }}>QR</span>
                      </span>
                    </div>
                  )}
                </div>
              ) : previewSpec.isCinema ? (
                <div style={{ position: 'relative', zIndex: 2 }}>
                  <svg viewBox={STANDEE_SVG_ART.cinemaFilmstrip.viewBox} width="82" height="86" style={{ position: 'absolute', top: '-16px', right: '-14px', pointerEvents: 'none' }} aria-hidden="true">
                    <path d={STANDEE_SVG_ART.cinemaFilmstrip.outerBand} stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="19" strokeOpacity="0.92" fill="none" />
                    <path d={STANDEE_SVG_ART.cinemaFilmstrip.sprocketTrack} stroke="#070D1D" strokeWidth="15" strokeDasharray="2.5 4.5" strokeOpacity="0.88" fill="none" />
                    <path d={STANDEE_SVG_ART.cinemaFilmstrip.innerFrames} stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="9.5" fill="none" />
                    <path d={STANDEE_SVG_ART.cinemaFilmstrip.innerFrames} stroke="#070D1D" strokeWidth="6.5" strokeDasharray="8 4" strokeOpacity="0.72" fill="none" />
                  </svg>
                  <h3 style={{
                    fontFamily: "'Plus Jakarta Sans', sans-serif",
                    fontSize: '1.30rem',
                    fontWeight: 900,
                    letterSpacing: '-0.4px',
                    color: '#FFFFFF',
                    margin: '0 0 8px 0',
                    wordBreak: 'break-word'
                  }}>
                    {previewSpec.currentName}
                  </h3>

                  {/* Hero 7-Stripe Popcorn Bucket & Tucked Red Beverage Cup Illustration */}
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '4px' }}>
                    <svg viewBox={STANDEE_SVG_ART.cinemaHero.viewBox} width="112" height="57" aria-hidden="true">
                      <defs>
                        <linearGradient id={`${standeeSvgUid}_cup`} x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor="#EF4444" />
                          <stop offset="55%" stopColor="#B91C1C" />
                          <stop offset="100%" stopColor="#7F1D1D" />
                        </linearGradient>
                        <linearGradient id={`${standeeSvgUid}_tubShade`} x1="0%" y1="0%" x2="100%" y2="100%">
                          <stop offset="0%" stopColor="#000000" stopOpacity="0" />
                          <stop offset="100%" stopColor="#090D16" stopOpacity="0.34" />
                        </linearGradient>
                      </defs>
                      <line x1="14" y1="30" x2="28" y2="25" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.6" strokeLinecap="round" />
                      <line x1="16" y1="41" x2="29" y2="38" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.6" strokeLinecap="round" />
                      <line x1="116" y1="30" x2="102" y2="25" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.6" strokeLinecap="round" />
                      <line x1="114" y1="41" x2="101" y2="38" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.6" strokeLinecap="round" />
                      <path d="M87,25 L92,9 L104,10" fill="none" stroke="#FFFFFF" strokeWidth="3.0" strokeLinecap="round" strokeLinejoin="round" />
                      <polygon points="71,29 96,29 91,63 75,63" fill={`url(#${standeeSvgUid}_cup)`} />
                      <ellipse cx="83.5" cy="27.8" rx="14" ry="3.4" fill="#FFFFFF" />
                      <rect x="69.5" y="25.5" width="28" height="3.2" rx="1.6" fill="#F8FAFC" />
                      {STANDEE_SVG_ART.cinemaHero.kernels.map((k, ki) => (
                        <circle key={ki} cx={k.cx} cy={k.cy} r={k.r} fill={k.fill} />
                      ))}
                      <polygon points="35,29 77,29 70,64 42,64" fill="#FFFFFF" />
                      <polygon points="35,29 41,29 45.5,64 42,64" fill="#DC2626" />
                      <polygon points="46.5,29 53,29 53.5,64 49,64" fill="#DC2626" />
                      <polygon points="58.5,29 65,29 62.5,64 58,64" fill="#DC2626" />
                      <polygon points="70.5,29 77,29 70,64 66.5,64" fill="#B91C1C" />
                      <polygon points="35,29 77,29 70,64 42,64" fill={`url(#${standeeSvgUid}_tubShade)`} />
                      <path d="M34,27.8 Q56,31 78,27.8" fill="none" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" />
                    </svg>
                  </div>

                  <div style={{ fontSize: '1.20rem', fontWeight: 900, fontStyle: 'italic', color: '#FFFFFF', letterSpacing: '0.4px', marginBottom: '2px' }}>
                    SCAN &amp; <span style={{ background: `linear-gradient(135deg, #FB923C, ${theme.isDark ? theme.cardBorder : '#F59E0B'})`, color: '#090D16', padding: '1px 11px', borderRadius: '9px', fontStyle: 'italic' }}>ORDER</span>
                  </div>
                  <div style={{ fontSize: '0.67rem', fontStyle: 'italic', fontWeight: 700, color: '#F8FAFC', marginBottom: '2px' }}>
                    {previewSpec.currentTagline}
                  </div>
                  <svg viewBox="0 0 180 8" width="158" height="6" style={{ display: 'block', margin: '0 auto 12px auto' }} aria-hidden="true">
                    <path d="M32,6 Q108,0.8 174,5" fill="none" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.8" strokeLinecap="round" />
                  </svg>

                  {/* Open 2-Column Split: L-Bracketed QR Left + Vertical Rule + Illustrated Steps Right */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '2px 0',
                    marginBottom: '12px'
                  }}>
                    <div style={{ flex: '0 0 auto', textAlign: 'center' }}>
                      <div style={{ position: 'relative', display: 'inline-block', padding: '7px' }}>
                        <span style={{ position: 'absolute', top: 0, left: 0, width: '19px', height: '19px', borderTop: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderLeft: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderTopLeftRadius: '9px' }} />
                        <span style={{ position: 'absolute', top: 0, right: 0, width: '19px', height: '19px', borderTop: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderRight: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderTopRightRadius: '9px' }} />
                        <span style={{ position: 'absolute', bottom: 0, left: 0, width: '19px', height: '19px', borderBottom: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderLeft: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderBottomLeftRadius: '9px' }} />
                        <span style={{ position: 'absolute', bottom: 0, right: 0, width: '19px', height: '19px', borderBottom: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderRight: `3.2px solid ${theme.isDark ? theme.cardBorder : '#F59E0B'}`, borderBottomRightRadius: '9px' }} />
                        {activeQrDataUrl ? (
                          <div style={{ position: 'relative', display: 'inline-block', background: '#FFF', borderRadius: '10px', padding: '5px' }}>
                            <img src={activeQrDataUrl} alt="Standee QR Code" style={{ width: '122px', height: '122px', display: 'block' }} />
                            {renderQrCenterBadgeOverlay(theme.isDark ? theme.cardBorder : '#F59E0B', 16, 11)}
                          </div>
                        ) : (
                          <div style={{ width: '122px', height: '122px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1E293B', borderRadius: '8px', color: '#94A3B8', fontSize: '0.58rem' }}>
                            {activeSpace ? 'Signing...' : 'No Seat'}
                          </div>
                        )}
                      </div>
                    </div>
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '14px', textAlign: 'left', borderLeft: '1.5px solid rgba(255,255,255,0.68)', paddingLeft: '11px' }}>
                      {previewSpec.steps.map((st, idx) => (
                        <div key={st.num} style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                          {idx === 0 ? (
                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" style={{ flexShrink: 0 }} aria-hidden="true">
                              <polygon points="6,10 18,10 16,21 8,21" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.4" />
                              <line x1="10" y1="10" x2="10.5" y2="21" stroke="#FFFFFF" strokeWidth="1.4" />
                              <line x1="14" y1="10" x2="13.5" y2="21" stroke="#FFFFFF" strokeWidth="1.4" />
                              <circle cx="9.5" cy="8.5" r="2.2" fill="#FDE68A" /><circle cx="12.5" cy="7.5" r="2.4" fill="#FBBF24" /><circle cx="15" cy="8.5" r="2" fill="#FDE68A" />
                            </svg>
                          ) : idx === 1 ? (
                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true">
                              <circle cx="9" cy="19.5" r="1.5" fill={theme.isDark ? theme.cardBorder : '#F59E0B'} /><circle cx="17.5" cy="19.5" r="1.5" fill={theme.isDark ? theme.cardBorder : '#F59E0B'} />
                              <path d="M2 4h3l2.2 10.5h11l2-6.5H6.5" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke={theme.isDark ? theme.cardBorder : '#F59E0B'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }} aria-hidden="true">
                              <path d="M4 17h17" /><path d="M6 17a6.5 6.5 0 0 1 13 0" /><path d="M12.5 10.5V8m-2 0h4" />
                              <line x1="2" y1="12" x2="4.5" y2="12" /><line x1="1.5" y1="14.5" x2="4" y2="14.5" />
                            </svg>
                          )}
                          <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#F8FAFC', lineHeight: 1.25 }}>{st.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '7px 10px',
                    borderRadius: '11px',
                    border: '2px solid rgba(255,255,255,0.48)',
                    background: `linear-gradient(180deg, #FBBF24 0%, ${theme.isDark ? theme.cardBorder : '#F59E0B'} 58%, #D97706 100%)`,
                    color: '#090D16',
                    fontSize: '0.80rem',
                    fontWeight: 900,
                    letterSpacing: '0.4px',
                    boxShadow: '0 4px 14px rgba(245,158,11,0.42)'
                  }}>
                    <span style={{ position: 'absolute', left: '-7px', top: '50%', transform: 'translateY(-50%)', width: '12px', height: '12px', borderRadius: '50%', background: '#091122' }} />
                    <svg viewBox={STANDEE_SVG_ART.cinemaChair.viewBox} width="23" height="23" style={{ flexShrink: 0 }} aria-hidden="true">
                      <path d={STANDEE_SVG_ART.cinemaChair.backrest} fill="#090D16" />
                      <path d={STANDEE_SVG_ART.cinemaChair.armsAndBase} fill="#090D16" />
                      <path d={STANDEE_SVG_ART.cinemaChair.feet} fill="#090D16" />
                    </svg>
                    <span style={{ background: 'rgba(255,255,255,0.96)', padding: '3px 14px', borderRadius: '8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {previewSpec.badgeLabel}
                    </span>
                  </div>

                  {previewSpec.showWatermark && (
                    <div style={{ marginTop: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '0.54rem', color: '#E2E8F0' }}>
                      <span style={{ fontStyle: 'italic', fontWeight: 500 }}>Powered by</span>
                      <TqBrandMarkSvg width={22} height={15} withPill={true} />
                      <span style={{ fontWeight: 900, letterSpacing: '-0.1px' }}>
                        <span style={{ color: '#22C55E' }}>Touch</span>
                        <span style={{ color: '#FFCA0A' }}>QR</span>
                      </span>
                    </div>
                  )}

                  <svg viewBox="0 0 324 46" preserveAspectRatio="none" style={{ display: 'block', width: 'calc(100% + 28px)', height: '38px', margin: '2px -14px 0 -14px' }} aria-hidden="true">
                    <defs>
                      <linearGradient id={`${standeeSvgUid}_seatBack`} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#991B1B" />
                        <stop offset="100%" stopColor="#2A0508" />
                      </linearGradient>
                      <linearGradient id={`${standeeSvgUid}_seatA`} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#EF4444" />
                        <stop offset="35%" stopColor="#B91C1C" />
                        <stop offset="100%" stopColor="#3B070B" />
                      </linearGradient>
                      <linearGradient id={`${standeeSvgUid}_seatB`} x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="#DC2626" />
                        <stop offset="40%" stopColor="#7F1D1D" />
                        <stop offset="100%" stopColor="#250406" />
                      </linearGradient>
                    </defs>
                    <path d="M18,46 L18,22 C18,15 36,15 44,15 C52,15 68,15 68,22 L68,46 Z" fill={`url(#${standeeSvgUid}_seatBack)`} />
                    <path d="M84,46 L84,21 C84,14 102,14 112,14 C122,14 138,14 138,21 L138,46 Z" fill={`url(#${standeeSvgUid}_seatBack)`} />
                    <path d="M156,46 L156,22 C156,15 174,15 184,15 C194,15 212,15 212,22 L212,46 Z" fill={`url(#${standeeSvgUid}_seatBack)`} />
                    <path d="M226,46 L226,20 C226,13 246,13 256,13 C266,13 282,13 282,20 L282,46 Z" fill={`url(#${standeeSvgUid}_seatBack)`} />
                    <path d="M-6,46 L-6,20 C-6,13 10,12 20,13 C30,14 38,20 38,27 L38,46 Z" fill={`url(#${standeeSvgUid}_seatA)`} />
                    <path d="M40,46 L40,26 C40,19 52,18 64,18 C76,18 86,20 86,27 L86,46 Z" fill={`url(#${standeeSvgUid}_seatB)`} />
                    <path d="M90,46 L90,24 C90,17 108,16 122,16 C136,16 148,18 148,25 L148,46 Z" fill={`url(#${standeeSvgUid}_seatA)`} />
                    <path d="M152,46 L152,25 C152,18 170,17 184,17 C198,17 210,19 210,26 L210,46 Z" fill={`url(#${standeeSvgUid}_seatB)`} />
                    <path d="M214,46 L214,22 C214,15 232,14 246,14 C260,14 270,17 270,24 L270,46 Z" fill={`url(#${standeeSvgUid}_seatA)`} />
                    <path d="M272,46 L272,18 C272,9 294,4 316,5 L328,7 L328,46 Z" fill={`url(#${standeeSvgUid}_seatA)`} />
                  </svg>
                </div>
              ) : (
                <>
                  {/* Gold Botanical Leaf Corner Flourishes */}
                  {[false, true].map((mirror) => {
                    const gradId = `${standeeSvgUid}_leaf_${mirror ? 'r' : 'l'}`;
                    return (
                      <svg
                        key={mirror ? 'r' : 'l'}
                        viewBox={STANDEE_SVG_ART.cornerLeaf.viewBox}
                        width="58"
                        height="58"
                        style={{
                          position: 'absolute',
                          top: '6px',
                          ...(mirror ? { right: '6px', transform: 'scaleX(-1)' } : { left: '6px' }),
                          opacity: previewSpec.isHotel ? 0.24 : 0.96,
                          pointerEvents: 'none',
                          zIndex: 2
                        }}
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor={cardMet.light} />
                            <stop offset="48%" stopColor={cardMet.bright} />
                            <stop offset="100%" stopColor={cardMet.mid} />
                          </linearGradient>
                        </defs>
                        {STANDEE_SVG_ART.cornerLeaf.stems.map((d, si) => (
                          <path key={si} d={d} fill="none" stroke={cardMet.deep} strokeOpacity="0.72" strokeWidth="1.35" strokeLinecap="round" />
                        ))}
                        {STANDEE_SVG_ART.cornerLeaf.leaves.map((lf, li) => (
                          <React.Fragment key={li}>
                            <path d={lf.full} fill={`url(#${gradId})`} stroke={cardMet.deep} strokeWidth="0.45" strokeOpacity="0.7" strokeLinejoin="round" />
                            <path d={lf.hi} fill={cardMet.light} fillOpacity="0.58" />
                            <path d={lf.vein} fill="none" stroke={cardMet.deep} strokeWidth="0.45" strokeOpacity="0.45" strokeLinecap="round" />
                          </React.Fragment>
                        ))}
                        {STANDEE_SVG_ART.cornerLeaf.pods.map((p, pi) => (
                          <ellipse key={pi} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} transform={`rotate(${p.rot} ${p.cx} ${p.cy})`} fill="#4D7C0F" fillOpacity="0.9" />
                        ))}
                      </svg>
                    );
                  })}

                  {/* Space Badge */}
                  <div style={{
                    display: 'inline-block',
                    background: theme.badgeBg,
                    color: theme.badgeText,
                    padding: '4px 14px',
                    borderRadius: '18px',
                    fontSize: '0.70rem',
                    fontWeight: 900,
                    letterSpacing: '0.5px',
                    border: `1.5px solid ${theme.badgeBorder}`,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
                    marginBottom: '6px',
                    maxWidth: '92%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    boxSizing: 'border-box',
                    position: 'relative',
                    zIndex: 2
                  }}>
                    ✦ {previewSpec.badgeLabel} ✦
                  </div>

                  {/* Full-width Business Name on top + Gold Lotus Divider below (adapts cleanly for long names) */}
                  <h3 style={{
                    fontFamily: "'Playfair Display', Georgia, serif",
                    fontSize: previewSpec.currentName.length > 38 ? '0.98rem' : previewSpec.currentName.length > 24 ? '1.14rem' : '1.36rem',
                    fontWeight: 900,
                    color: theme.titleColor,
                    lineHeight: 1.18,
                    margin: '0 0 2px 0',
                    padding: '0 6px',
                    wordBreak: 'break-word'
                  }}>
                    {previewSpec.currentName}
                  </h3>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', margin: '1px 0 3px 0' }}>
                    <span style={{ flex: 1, maxWidth: '54px', height: '1px', background: `linear-gradient(90deg, transparent, ${theme.cardBorder})` }} />
                    <svg viewBox={STANDEE_SVG_ART.lotus.viewBox} width="44" height="24" aria-hidden="true">
                      <defs>
                        <linearGradient id={`${standeeSvgUid}_lotus_d`} x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor={cardMet.isGold ? '#DFAD30' : cardMet.bright} />
                          <stop offset="55%" stopColor={cardMet.isGold ? '#C58A16' : cardMet.mid} />
                          <stop offset="100%" stopColor={cardMet.isGold ? '#9A6708' : cardMet.deep} />
                        </linearGradient>
                      </defs>
                      <path d={STANDEE_SVG_ART.lotus.lowerLeft} fill={theme.isDark ? 'rgba(253,230,138,0.14)' : 'rgba(254,245,220,0.78)'} stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="2.1" strokeLinejoin="round" />
                      <path d={STANDEE_SVG_ART.lotus.lowerRight} fill={theme.isDark ? 'rgba(253,230,138,0.14)' : 'rgba(254,245,220,0.78)'} stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="2.1" strokeLinejoin="round" />
                      <path d={STANDEE_SVG_ART.lotus.upperLeft} fill={theme.isDark ? 'rgba(253,230,138,0.14)' : 'rgba(254,245,220,0.78)'} stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="2.1" strokeLinejoin="round" />
                      <path d={STANDEE_SVG_ART.lotus.upperRight} fill={theme.isDark ? 'rgba(253,230,138,0.14)' : 'rgba(254,245,220,0.78)'} stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="2.1" strokeLinejoin="round" />
                      <path d={STANDEE_SVG_ART.lotus.centerPetal} fill={theme.isDark ? 'rgba(253,230,138,0.14)' : 'rgba(254,245,220,0.78)'} stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="2.2" strokeLinejoin="round" />
                      <path d={STANDEE_SVG_ART.lotus.innerFlame} fill="none" stroke={`url(#${standeeSvgUid}_lotus_d)`} strokeWidth="1.5" strokeLinejoin="round" />
                    </svg>
                    <span style={{ flex: 1, maxWidth: '54px', height: '1px', background: `linear-gradient(270deg, transparent, ${theme.cardBorder})` }} />
                  </div>

                  <div style={{
                    fontSize: '0.58rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.4px',
                    color: theme.subtitleColor,
                    marginBottom: previewSpec.isHotel ? '16px' : '7px',
                    padding: '0 6px',
                    wordBreak: 'break-word',
                    lineHeight: 1.3,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px'
                  }}>
                    <svg viewBox="0 0 18 14" width="13" height="10" style={{ flexShrink: 0, transform: 'scaleX(-1)' }} aria-hidden="true"><path d="M2.2,12.2 C3.0,4.5 9.0,1.6 16.2,1.6 C14.8,8.5 9.8,12.8 3.6,12.6 Z" fill={theme.isDark ? theme.accentColor : '#4B7F23'} stroke={theme.isDark ? theme.subtitleColor : '#2B5114'} strokeWidth="0.9" strokeLinejoin="round" /><path d="M1.8,12.6 L11.8,4.6 L4.2,12.8 Z" fill={theme.cardBg} /></svg>
                    <span>{previewSpec.currentTagline}</span>
                    <svg viewBox="0 0 18 14" width="13" height="10" style={{ flexShrink: 0 }} aria-hidden="true"><path d="M2.2,12.2 C3.0,4.5 9.0,1.6 16.2,1.6 C14.8,8.5 9.8,12.8 3.6,12.6 Z" fill={theme.isDark ? theme.accentColor : '#4B7F23'} stroke={theme.isDark ? theme.subtitleColor : '#2B5114'} strokeWidth="0.9" strokeLinejoin="round" /><path d="M1.8,12.6 L11.8,4.6 L4.2,12.8 Z" fill={theme.cardBg} /></svg>
                  </div>

                  {previewSpec.isHotel ? (
                    <>
                      {/* Hotel QR Plaque FIRST with overlapping IN-ROOM DINING pill */}
                      <div style={{
                        backgroundColor: theme.qrBoxBg,
                        padding: '11px',
                        borderRadius: '15px',
                        border: `1.5px solid ${theme.qrBoxBorder}`,
                        display: 'inline-block',
                        marginBottom: '8px',
                        position: 'relative',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.06)'
                      }}>
                        <div style={{
                          position: 'absolute',
                          top: '-10px',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          background: theme.pillBg,
                          color: theme.pillText,
                          border: `1.5px solid ${theme.pillBorder}`,
                          fontSize: '0.52rem',
                          fontWeight: 900,
                          padding: '2px 10px',
                          borderRadius: '9px',
                          whiteSpace: 'nowrap',
                          maxWidth: '92%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}>
                          {previewSpec.scanPillText}
                        </div>

                        {activeQrDataUrl ? (
                          <div style={{ position: 'relative', display: 'inline-block' }}>
                            <img src={activeQrDataUrl} alt="Standee QR Code" style={{ width: '162px', height: '162px', display: 'block' }} />
                            {renderQrCenterBadgeOverlay(theme.cardBorder || '#D4AF37', 18, 13)}
                          </div>
                        ) : activeSpace ? (
                          <div style={{ width: '162px', height: '162px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#F1F5F9', borderRadius: '8px', color: '#64748B', fontSize: '0.7rem', gap: '6px' }}>
                            <RefreshCw size={24} className="animate-spin" color="#94A3B8" />
                            <span>Signing Token...</span>
                          </div>
                        ) : (
                          <div style={{ width: '162px', height: '162px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', border: '1.5px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', fontSize: '0.7rem', gap: '6px', padding: '8px', boxSizing: 'border-box' }}>
                            <QrCode size={28} color="#94A3B8" />
                            <span style={{ textAlign: 'center', fontSize: '0.66rem' }}>
                              Configure guest rooms to generate QR
                            </span>
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '9px', margin: '0 auto 8px auto', textAlign: 'left' }}>
                        <svg viewBox="0 0 28 38" width="23" height="31" style={{ transform: 'rotate(-8deg)', flexShrink: 0 }} aria-hidden="true">
                          <rect x="3" y="2" width="22" height="34" rx="4" fill="#FFFDF8" stroke={theme.cardBorder} strokeWidth="2.2" />
                          <rect x="6" y="6" width="16" height="23" rx="1.5" fill={theme.stepBg} stroke={theme.dividerColor} strokeWidth="0.9" />
                          <circle cx="14" cy="32.5" r="1.5" fill={theme.cardBorder} />
                        </svg>
                        <div>
                          <div style={{ fontSize: '0.94rem', fontWeight: 900, letterSpacing: '0.2px', color: theme.instructionEn }}>
                            {previewSpec.instructionEn}
                          </div>
                          {previewSpec.subtitleEn && (
                            <div style={{ fontSize: '0.60rem', fontStyle: 'italic', color: theme.subtitleColor }}>
                              {previewSpec.subtitleEn}
                            </div>
                          )}
                          <svg viewBox="0 0 130 6" width="104" height="5" style={{ display: 'block', margin: '2px 0 0 auto' }} aria-hidden="true">
                            <path d="M4,4 Q65,0 126,3" fill="none" stroke={theme.cardBorder} strokeWidth="2" strokeLinecap="round" />
                          </svg>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Dining / Counter: Prominent Pill Bar & Hindi line ABOVE clean QR */}
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        background: theme.pillBg,
                        color: theme.pillText,
                        border: `1.5px solid ${theme.pillBorder}`,
                        borderRadius: '18px',
                        padding: '4px 14px',
                        fontSize: '0.62rem',
                        fontWeight: 900,
                        letterSpacing: '0.3px',
                        marginBottom: '6px',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.09)'
                      }}>
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke={theme.pillText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 18h20" /><path d="M4 18a8 8 0 0 1 16 0" /><path d="M12 10V7m-2 0h4" />
                        </svg>
                        <span>{previewSpec.scanPillText}</span>
                      </div>
                      <div style={{ fontSize: '0.67rem', fontWeight: 800, color: theme.instructionHi, marginBottom: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                        <span style={{ width: '14px', height: '1px', background: theme.cardBorder, opacity: 0.75 }} />
                        <span>{previewSpec.instructionHi}</span>
                        <span style={{ width: '14px', height: '1px', background: theme.cardBorder, opacity: 0.75 }} />
                      </div>

                      <div style={{
                        backgroundColor: theme.qrBoxBg,
                        padding: '11px',
                        borderRadius: '15px',
                        border: `1.5px solid ${theme.qrBoxBorder}`,
                        display: 'inline-block',
                        marginBottom: '10px',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.06)'
                      }}>
                        {activeQrDataUrl ? (
                          <div style={{ position: 'relative', display: 'inline-block' }}>
                            <img src={activeQrDataUrl} alt="Standee QR Code" style={{ width: '166px', height: '166px', display: 'block' }} />
                            {renderQrCenterBadgeOverlay(theme.cardBorder || '#D4AF37', 18, 13)}
                          </div>
                        ) : activeSpace ? (
                          <div style={{ width: '166px', height: '166px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#F1F5F9', borderRadius: '8px', color: '#64748B', fontSize: '0.7rem', gap: '6px' }}>
                            <RefreshCw size={24} className="animate-spin" color="#94A3B8" />
                            <span>Signing Token...</span>
                          </div>
                        ) : (
                          <div style={{ width: '166px', height: '166px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', border: '1.5px dashed #CBD5E1', borderRadius: '8px', color: '#64748B', fontSize: '0.7rem', gap: '6px', padding: '8px', boxSizing: 'border-box' }}>
                            <QrCode size={28} color="#94A3B8" />
                            <span style={{ textAlign: 'center', fontSize: '0.66rem' }}>
                              Configure tables to generate QR
                            </span>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* 3-Step Halo Row (32px golden icon halos + clean cream pills, numbered on Hotel) */}
                  <div style={{
                    color: theme.stepText,
                    padding: '2px 2px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    margin: '0 auto 8px auto',
                    boxSizing: 'border-box',
                    gap: '2px'
                  }}>
                    {previewSpec.steps.map((st, idx) => (
                      <React.Fragment key={st.num}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', flex: '1 1 0', minWidth: 0, textAlign: 'center' }}>
                          <span style={{ width: '32px', height: '32px', borderRadius: '50%', background: theme.stepBg, border: `1px solid ${theme.stepBorder}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                            {st.icon === 'camera' ? (
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={theme.titleColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M22 18.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3.5L9.2 4.5h5.6L16.5 7H20a2 2 0 0 1 2 2z" /><circle cx="12" cy="13.5" r="3.6" stroke={theme.titleColor} /><circle cx="6.2" cy="10.2" r="0.9" fill={theme.accentColor} stroke="none" /><circle cx="17.8" cy="10.2" r="0.9" fill={theme.accentColor} stroke="none" /></svg>
                            ) : st.icon === 'qr' ? (
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={theme.titleColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8V5.2A1.7 1.7 0 0 1 5.2 3.5H8" /><path d="M16 3.5h2.8a1.7 1.7 0 0 1 1.7 1.7V8" /><path d="M20.5 16v2.8a1.7 1.7 0 0 1-1.7 1.7H16" /><path d="M8 20.5H5.2a1.7 1.7 0 0 1-1.7-1.7V16" /><rect x="7.8" y="7.8" width="8.4" height="8.4" rx="1.8" fill={theme.accentColor} fillOpacity="0.26" stroke={theme.accentColor} strokeWidth="1.3" /></svg>
                            ) : st.icon === 'bag' ? (
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={theme.titleColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 7h12l1 14H5L6 7z" /><path d="M9 7V5a3 3 0 0 1 6 0v2" stroke={theme.accentColor} /></svg>
                            ) : st.icon === 'cloche' ? (
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={theme.titleColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 19h17" /><path d="M4.2 19a6.8 6.8 0 0 1 13.6 0" /><circle cx="11" cy="10.4" r="1.1" /><path d="M6.6 16.5a4.6 4.6 0 0 1 2.4-2.8" stroke={theme.accentColor} strokeWidth="1.5" /><path d="M16.2 8.2c0-1 .7-1.5.7-2.4" strokeWidth="1.4" /><path d="M18.6 8.8c0-1 .7-1.5.7-2.4" strokeWidth="1.4" /><path d="M20.8 9.2c0-.9.6-1.4.6-2.2" strokeWidth="1.3" /></svg>
                            ) : (
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={theme.titleColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20" /><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" stroke={theme.accentColor} /></svg>
                            )}
                          </span>
                          <span style={{ background: theme.stepBg, border: `1px solid ${theme.stepBorder}`, padding: '2px 8px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.55rem', fontWeight: 800, lineHeight: 1.15, whiteSpace: 'nowrap' }}>
                              {st.label}
                            </span>
                          </span>
                        </div>
                        {idx < previewSpec.steps.length - 1 && (
                          <svg viewBox="0 0 18 12" width="13" height="9" style={{ flexShrink: 0, marginBottom: '14px' }} aria-hidden="true">
                            <path d="M1,6 H15.5 M11.5,2 L16,6 L11.5,10" fill="none" stroke={theme.cardBorder} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </React.Fragment>
                    ))}
                  </div>

                  {previewSpec.showReassurance && (
                    <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', background: theme.isDark ? theme.stepBg : '#EAF4E8', border: `1px solid ${theme.isDark ? theme.stepBorder : '#CBE3C7'}`, color: theme.titleColor, borderRadius: '12px', padding: '3px 11px', fontSize: '0.56rem', fontWeight: 800, marginBottom: '7px' }}>
                      <svg viewBox="0 0 16 16" width="11" height="11" fill={theme.cardBorder} style={{ flexShrink: 0 }} aria-hidden="true">
                        <path d="M9.5 1L3 9h4.5L6.5 15L13 7H8.5L9.5 1z" />
                      </svg>
                      <span>Instant Digital Menu • No App Required</span>
                    </div>
                  )}

                  {(previewSpec.addressText || previewSpec.phoneText) && (
                    <div style={{ borderTop: `1px solid ${theme.cardBorder}55`, padding: '6px 0 6px 0', fontSize: '0.55rem', color: theme.isDark ? '#CBD5E1' : '#334155', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', textAlign: 'left' }}>
                      {previewSpec.addressText && (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          flex: '1 1 auto',
                          minWidth: 0,
                          borderRight: previewSpec.phoneText ? `1px solid ${theme.cardBorder}66` : 'none',
                          paddingRight: previewSpec.phoneText ? '8px' : 0,
                          justifyContent: previewSpec.phoneText ? 'flex-start' : 'center',
                          textAlign: previewSpec.phoneText ? 'left' : 'center'
                        }}>
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={theme.cardBorder} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                          <span style={{ overflowWrap: 'anywhere' }}>{previewSpec.addressText}</span>
                        </span>
                      )}
                      {previewSpec.phoneText && (
                        previewSpec.isHotel && /^Phone:\s*/i.test(previewSpec.phoneText) ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flex: '0 0 auto', whiteSpace: 'nowrap' }}>
                            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={theme.cardBorder} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                            <span style={{ display: 'inline-flex', flexDirection: 'column', lineHeight: 1.18 }}>
                              <span style={{ fontSize: '0.48rem', fontWeight: 600, opacity: 0.88 }}>Phone:</span>
                              <strong style={{ fontSize: '0.56rem', fontWeight: 800, color: theme.titleColor }}>{previewSpec.phoneText.replace(/^Phone:\s*/i, '')}</strong>
                            </span>
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flex: '0 0 auto', whiteSpace: 'nowrap' }}>
                            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={theme.cardBorder} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                            <span>{previewSpec.phoneText}</span>
                          </span>
                        )
                      )}
                    </div>
                  )}

                  <div style={{
                    position: 'relative',
                    zIndex: 3,
                    height: '50px',
                    margin: '2px -14px 0 -14px',
                    color: theme.ribbonText,
                    fontSize: '0.70rem',
                    fontWeight: 700,
                    overflow: 'hidden'
                  }}>
                    <svg viewBox={STANDEE_SVG_ART.bottomWave.viewBox} preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: '100%', margin: 0 }} aria-hidden="true">
                      <defs>
                        <linearGradient id={`${standeeSvgUid}_wing`} x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor={ribMet.bright} />
                          <stop offset="22%" stopColor={ribMet.deep} />
                          <stop offset="50%" stopColor={ribMet.mid} />
                          <stop offset="78%" stopColor={ribMet.deep} />
                          <stop offset="100%" stopColor={ribMet.bright} />
                        </linearGradient>
                        <linearGradient id={`${standeeSvgUid}_trim`} x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor={ribMet.mid} />
                          <stop offset="50%" stopColor={ribMet.rimCenter} />
                          <stop offset="100%" stopColor={ribMet.mid} />
                        </linearGradient>
                        <radialGradient id={`${standeeSvgUid}_arch`} cx="50%" cy="25%" r="70%">
                          <stop offset="0%" stopColor={theme.pillBg || theme.ribbonBg} />
                          <stop offset="100%" stopColor={theme.ribbonBg} />
                        </radialGradient>
                      </defs>
                      <path d={STANDEE_SVG_ART.bottomWave.goldWingPath} fill={`url(#${standeeSvgUid}_wing)`} />
                      <path d={STANDEE_SVG_ART.bottomWave.leftFold} fill={ribMet.deep} fillOpacity="0.34" />
                      <path d={STANDEE_SVG_ART.bottomWave.leftHighlight} fill={ribMet.light} fillOpacity="0.58" />
                      <path d={STANDEE_SVG_ART.bottomWave.rightFold} fill={ribMet.deep} fillOpacity="0.34" />
                      <path d={STANDEE_SVG_ART.bottomWave.rightHighlight} fill={ribMet.light} fillOpacity="0.58" />
                      <path d={STANDEE_SVG_ART.bottomWave.archBody} fill={`url(#${standeeSvgUid}_arch)`} />
                      <path d={STANDEE_SVG_ART.bottomWave.archTrim} fill="none" stroke={`url(#${standeeSvgUid}_trim)`} strokeWidth="1.9" />
                    </svg>
                    <div style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: '7px',
                      padding: '0 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px'
                    }}>
                      {previewSpec.showWatermark ? (
                        <>
                          <span style={{ width: '20px', height: '1px', background: theme.ribbonAccent, opacity: 0.45, borderRadius: '1px' }} />
                          <span style={{ fontStyle: 'italic', fontWeight: 500, fontSize: '0.62rem', color: theme.ribbonText, opacity: 0.94 }}>Powered by</span>
                          <TqBrandMarkSvg width={26} height={18} withPill={true} />
                          <span style={{ fontWeight: 900, fontSize: '0.76rem', letterSpacing: '-0.2px' }}>
                            <span style={{ color: '#22C55E' }}>Touch</span>
                            <span style={{ color: '#FFCA0A' }}>QR</span>
                          </span>
                          <span style={{ width: '20px', height: '1px', background: theme.ribbonAccent, opacity: 0.45, borderRadius: '1px' }} />
                        </>
                      ) : (
                        <span style={{ letterSpacing: '0.8px', fontWeight: 800, fontSize: '0.66rem', color: theme.ribbonAccent }}>✦ THANK YOU • VISIT AGAIN ✦</span>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Stand Base Shadow */}
            <div style={{
              width: '220px',
              maxWidth: '80%',
              height: '10px',
              background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0) 70%)',
              borderRadius: '50%',
              marginTop: '8px'
            }} />
          </div>

          {/* APPEARANCE CUSTOMIZER */}
          {(() => {
            const activeVerticalKey = isCinema ? 'cinema' : (isHotel ? 'hotel' : 'dining');
            const visibleThemes = Object.values(STANDEE_THEMES).filter(t =>
              showAllThemes || !Array.isArray(t.verticals) || t.verticals.includes(activeVerticalKey) || t.id === selectedTheme
            );
            const visibleFrames = Object.values(STANDEE_FRAMES).filter(f =>
              showAllThemes || !Array.isArray(f.verticals) || f.verticals.includes(activeVerticalKey) || f.id === selectedFrame
            );
            const isFixedTemplateCinema = previewSpec.isCinema && selectedTheme === 'cinema_amber';
            const effectiveQrLogoMode = (!previewSpec.showWatermark && qrLogoMode === 'touchqr') ? 'auto' : qrLogoMode;

            return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '1px solid #F1F5F9', paddingTop: '12px' }}>
              {isCinema ? (
                <div style={{
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  color: '#92400E',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  lineHeight: 1.4
                }}>
                  🎬 Fixed Cinema Amber template active — high-contrast dark armrest sticker optimized for auditorium scanning.
                </div>
              ) : (
              <>
                {/* Theme Selector (Dining / Hotel / Cinema) */}
                <div className="standee-control-row">
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Theme Palette
                  </span>
                  <div className="standee-control-buttons">
                    {visibleThemes.map(t => {
                      const isRec = Array.isArray(t.recommendedFor) && t.recommendedFor.includes(activeVerticalKey);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleSelectTheme(t.id)}
                          title={t.name}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 8px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: selectedTheme === t.id ? '2px solid #0A2315' : '1px solid #CBD5E1',
                            background: selectedTheme === t.id ? '#F1F5F9' : '#FFFFFF',
                            color: '#0F172A',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <span style={{
                            width: '10px',
                            height: '10px',
                            borderRadius: '50%',
                            background: t.cardBg,
                            border: `2px solid ${t.cardBorder}`,
                            display: 'inline-block',
                            flexShrink: 0
                          }} />
                          <span>{t.shortName || t.name}</span>
                          {isRec && <span style={{ color: '#B45309', fontSize: '0.62rem', lineHeight: 1 }}>★</span>}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setShowAllThemes(prev => !prev)}
                      style={{
                        padding: '4px 7px',
                        borderRadius: '6px',
                        fontSize: '0.64rem',
                        fontWeight: 700,
                        border: '1px dashed #CBD5E1',
                        background: '#F8FAFC',
                        color: '#64748B',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {showAllThemes ? 'Filter Vertical' : 'All Themes'}
                    </button>
                  </div>
                </div>

                {/* Frame Style (Dining / Hotel) */}
                <div className="standee-control-row">
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                    Stand Style
                  </span>
                  <div className="standee-control-buttons">
                    {visibleFrames.map(f => {
                      const isRec = Array.isArray(f.recommendedFor) && f.recommendedFor.includes(activeVerticalKey);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          disabled={isFixedTemplateCinema}
                          title={isFixedTemplateCinema ? 'Cinema Amber uses fixed multiplex armrest template' : f.name}
                          onClick={() => !isFixedTemplateCinema && handleSelectFrame(f.id)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '4px 8px',
                            borderRadius: '6px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            border: !isFixedTemplateCinema && selectedFrame === f.id ? '2px solid #0A2315' : '1px solid #CBD5E1',
                            background: isFixedTemplateCinema ? '#F8FAFC' : selectedFrame === f.id ? '#F1F5F9' : '#FFFFFF',
                            color: isFixedTemplateCinema ? '#94A3B8' : '#0F172A',
                            cursor: isFixedTemplateCinema ? 'not-allowed' : 'pointer',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <span>{f.name}</span>
                          {!isFixedTemplateCinema && isRec && <span style={{ color: '#B45309', fontSize: '0.62rem', lineHeight: 1 }}>★</span>}
                        </button>
                      );
                    })}
                    {isFixedTemplateCinema && (
                      <span style={{ fontSize: '0.64rem', color: '#64748B', fontStyle: 'italic' }}>
                        Fixed Cinema Amber template
                      </span>
                    )}
                  </div>
                </div>
              </>
              )}

            {/* QR Color Picker */}
            <div className="standee-control-row">
              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                QR Code Ink
              </span>
              <div className="standee-control-buttons">
                {[
                  { id: '#000000', label: 'Black' },
                  { id: '#0F172A', label: 'Slate' },
                  { id: '#92400E', label: 'Gold' },
                  { id: '#167A55', label: 'Emerald' }
                ].map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectQrColor(c.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      border: qrColor === c.id ? '2px solid #0A2315' : '1px solid #CBD5E1',
                      background: qrColor === c.id ? '#F1F5F9' : '#FFFFFF',
                      color: '#0F172A',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: c.id, display: 'inline-block' }} />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* QR Center Logo Selector */}
            <div className="standee-control-row">
              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                QR Center Logo
              </span>
              <div className="standee-control-buttons">
                <button
                  type="button"
                  onClick={() => handleSelectQrLogoMode('auto')}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    border: effectiveQrLogoMode === 'auto' ? '2px solid #0A2315' : '1px solid #CBD5E1',
                    background: effectiveQrLogoMode === 'auto' ? '#F1F5F9' : '#FFFFFF',
                    color: '#0F172A',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {previewSpec.qrCenterLogo?.hasCustomLogo ? 'Auto (My Logo)' : 'Auto'}
                </button>
                {previewSpec.qrCenterLogo?.hasCustomLogo ? (
                  <button
                    type="button"
                    onClick={() => handleSelectQrLogoMode('business')}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      border: effectiveQrLogoMode === 'business' ? '2px solid #0A2315' : '1px solid #CBD5E1',
                      background: effectiveQrLogoMode === 'business' ? '#F1F5F9' : '#FFFFFF',
                      color: '#0F172A',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    My Logo
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!onBackToSetup}
                    onClick={() => onBackToSetup && onBackToSetup(isHotel ? 'profile' : 'general')}
                    title={onBackToSetup ? 'Open Business Profile Setup to upload your logo' : 'Upload logo in Business Setup'}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      border: '1px dashed #94A3B8',
                      background: '#F8FAFC',
                      color: onBackToSetup ? '#0F172A' : '#94A3B8',
                      cursor: onBackToSetup ? 'pointer' : 'not-allowed',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Upload Logo →
                  </button>
                )}
                {previewSpec.showWatermark && (
                  <button
                    type="button"
                    onClick={() => handleSelectQrLogoMode('touchqr')}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      border: effectiveQrLogoMode === 'touchqr' ? '2px solid #0A2315' : '1px solid #CBD5E1',
                      background: effectiveQrLogoMode === 'touchqr' ? '#F1F5F9' : '#FFFFFF',
                      color: '#0F172A',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    TouchQR
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSelectQrLogoMode('none')}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    border: effectiveQrLogoMode === 'none' ? '2px solid #0A2315' : '1px solid #CBD5E1',
                    background: effectiveQrLogoMode === 'none' ? '#F1F5F9' : '#FFFFFF',
                    color: '#0F172A',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  Plain QR
                </button>
              </div>
            </div>
          </div>
            );
          })()}

          {/* PRIMARY EXPORT BUTTONS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid #F1F5F9', paddingTop: '12px' }}>
            <div className="standee-export-actions">
              {/* Single Print Button */}
              <button
                type="button"
                onClick={handlePrintSingleStandee}
                disabled={!isActiveTokenReady || !activeQrDataUrl}
                className="standee-export-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: isActiveTokenReady ? '#0A2315' : '#E2E8F0',
                  color: isActiveTokenReady ? '#DFBA67' : '#94A3B8',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: isActiveTokenReady ? 'pointer' : 'not-allowed'
                }}
                title={isActiveTokenReady ? 'Print Standee (A4 format with Save as PDF option)' : 'Waiting for secure server signature'}
              >
                <Printer size={16} />
                <span>Print Standee (A4)</span>
              </button>

              {/* PNG Download Button */}
              <button
                type="button"
                onClick={() => handleDownloadPng(1)}
                disabled={!isActiveTokenReady || !activeQrDataUrl || exportingPng}
                className="standee-export-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  background: isActiveTokenReady ? '#FFFFFF' : '#F8FAFC',
                  color: isActiveTokenReady ? '#0F172A' : '#94A3B8',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  cursor: isActiveTokenReady && !exportingPng ? 'pointer' : 'not-allowed'
                }}
                title={isActiveTokenReady ? 'Download High-Res 300 DPI PNG' : 'Waiting for secure server signature'}
              >
                <Download size={16} />
                <span>{exportingPng ? 'Exporting...' : 'Download PNG'}</span>
              </button>


            </div>

            {/* Print as PDF Note */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.72rem',
              color: '#64748B',
              background: '#F8FAFC',
              padding: '6px 10px',
              borderRadius: '6px'
            }}>
              <HelpCircle size={13} color="#059669" />
              <span>
                To save as PDF, click <strong>Print Standee</strong> and select <strong>Save as PDF</strong> in your browser's print dialog.
              </span>
            </div>
          </div>
        </>
      )}
    </div>

      </div>

      {/* ================================================================= */}
      {/* PERMANENT DELETION SAFETY CONFIRMATION MODAL                      */}
      {/* ================================================================= */}
      {spaceToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm physical space deletion"
          onClick={() => !deletingSpace && setSpaceToDelete(null)}
          onKeyDown={(e) => { if (e.key === 'Escape' && !deletingSpace) setSpaceToDelete(null); }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '460px', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
              background: '#FFFFFF',
              borderRadius: '20px',
              border: '1px solid #CBD5E1',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              overflowX: 'hidden'
            }}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '16px 20px',
              borderBottom: '1px solid #F1F5F9',
              background: '#FFF1F2'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: '#FEE2E2',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#DC2626'
                }}>
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#991B1B', margin: 0 }}>
                    Delete Physical Space?
                  </h4>
                  <span style={{ fontSize: '0.72rem', color: '#B91C1C', fontWeight: 600 }}>
                    Permanent Action • Destroys Printed Standee
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close delete confirmation modal"
                onClick={() => !deletingSpace && setSpaceToDelete(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94A3B8',
                  cursor: 'pointer',
                  padding: '4px',
                  borderRadius: '6px'
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Space Target Identifier */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '10px 14px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0'
              }}>
                <span style={{ fontSize: '1.4rem' }}>
                  {spaceToDelete.icon || '🍽️'}
                </span>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', display: 'block' }}>
                    {spaceToDelete.label}
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    {spaceToDelete.categoryLabel || 'Physical Space'}
                  </span>
                </div>
              </div>

              {/* Warning Callout */}
              <div style={{
                padding: '12px 14px',
                borderRadius: '12px',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                display: 'flex',
                gap: '10px'
              }}>
                <AlertTriangle size={18} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '0.78rem', color: '#991B1B', lineHeight: 1.45 }}>
                  <strong>Do you have a printed standee for this space?</strong>
                  <div style={{ marginTop: '4px' }}>
                    Deleting <strong>{spaceToDelete.label}</strong> will immediately and permanently revoke its cryptographic QR signature. If a customer scans the physical standee {spaceToDelete.spaceType === 'cinema_seat' || isCinema ? 'at this seat' : spaceToDelete.spaceType === 'room' || isHotel ? 'in this room' : 'on this table'}, they will get a <strong>"Space Not Found"</strong> error.
                  </div>
                </div>
              </div>

              {/* Safe Alternative Callout */}
              {onToggleSpaceActive && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  background: '#F0FDF4',
                  border: '1px solid #BBF7D0', flexWrap: 'wrap',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}>
                  <div style={{ fontSize: '0.74rem', color: '#166534', lineHeight: 1.4 }}>
                    <strong>💡 Safer Alternative:</strong> Just pause this space while not in use. Your physical QR standee stays valid.
                  </div>
                  <button
                    type="button"
                    disabled={deletingSpace}
                    onClick={() => {
                      onToggleSpaceActive(spaceToDelete.key);
                      showToast(`Space status updated for ${spaceToDelete.label}`);
                      setSpaceToDelete(null);
                    }}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid #86EFAC',
                      background: '#FFFFFF',
                      color: '#15803D',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0
                    }}
                  >
                    ⏸️ Pause Instead
                  </button>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end', flexWrap: 'wrap',
              gap: '10px',
              padding: '14px 20px',
              borderTop: '1px solid #F1F5F9',
              background: '#F8FAFC'
            }}>
              <button
                type="button"
                onClick={() => setSpaceToDelete(null)}
                disabled={deletingSpace}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#475569',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deletingSpace}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: deletingSpace ? 'wait' : 'pointer',
                  boxShadow: '0 2px 8px rgba(220, 38, 38, 0.3)'
                }}
              >
                {deletingSpace ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={14} />
                    <span>Permanently Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ================================================================= */}
      {/* QR SECRET ROTATION CONFIRMATION MODAL                             */}
      {/* ================================================================= */}
      {rotateConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm QR secret rotation"
          onClick={() => !rotatingSecret && setRotateConfirmOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '460px',
              background: '#FFFFFF',
              borderRadius: '20px',
              border: '1px solid #CBD5E1',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              overflow: 'hidden'
            }}
          >
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '16px 20px',
              borderBottom: '1px solid #F1F5F9',
              background: '#FFFBEB'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: '#FEF3C7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#D97706'
                }}>
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h4 style={{ fontSize: '0.98rem', fontWeight: 800, color: '#92400E', margin: 0 }}>
                    Rotate Cryptographic QR Secret
                  </h4>
                  <span style={{ fontSize: '0.72rem', color: '#B45309', fontWeight: 600 }}>
                    Re-signs all digital menu standees
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close QR secret rotation modal"
                onClick={() => !rotatingSecret && setRotateConfirmOpen(false)}
                style={{ background: 'none', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '4px', borderRadius: '6px' }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {rotateError && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '0.78rem',
                  fontWeight: 700
                }}>
                  ⚠️ {rotateError}
                </div>
              )}
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#334155', lineHeight: 1.5 }}>
                All newly printed standees will receive new HMAC-SHA256 signatures. Choose whether previously printed physical QR standees remain valid during a 24-hour grace period.
              </p>
              <label style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '10px',
                border: rotateImmediate ? '1.5px solid #DC2626' : '1px solid #E2E8F0',
                background: rotateImmediate ? '#FEF2F2' : '#F8FAFC',
                cursor: 'pointer',
                fontSize: '0.80rem',
                color: '#1E293B'
              }}>
                <input
                  type="checkbox"
                  checked={rotateImmediate}
                  onChange={(e) => setRotateImmediate(e.target.checked)}
                  style={{ marginTop: '2px' }}
                />
                <span>
                  <strong>Revoke old standees immediately (0h grace)</strong>
                  <span style={{ display: 'block', color: '#64748B', fontSize: '0.72rem', marginTop: '2px' }}>
                    Leave unchecked to keep existing standees valid for 24 hours while replacing prints.
                  </span>
                </span>
              </label>
            </div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '10px',
              padding: '14px 20px',
              borderTop: '1px solid #F1F5F9',
              background: '#F8FAFC'
            }}>
              <button
                type="button"
                disabled={rotatingSecret}
                onClick={() => setRotateConfirmOpen(false)}
                style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rotatingSecret}
                onClick={handleConfirmRotateQrSecret}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  background: rotateImmediate ? '#DC2626' : '#0A2315',
                  color: '#FFFFFF',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: rotatingSecret ? 'wait' : 'pointer'
                }}
              >
                <ShieldCheck size={14} />
                <span>{rotatingSecret ? 'Rotating...' : rotateImmediate ? 'Rotate & Revoke Now' : 'Rotate (24h Grace)'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
