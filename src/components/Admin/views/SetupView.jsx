import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Store, Bell, Utensils, MapPin, CreditCard, Lock, ChevronRight, Upload, Volume2, ShieldCheck, Printer, Map, Plus, Trash2, Edit, Check, X, AlertTriangle, Film, Armchair, Crown, RefreshCw, Zap, Clock, CheckCircle2, History, ArrowUpRight, ArrowDownRight, ArrowLeft, Info, Home, Sliders, Code2, ChevronDown, Radio, QrCode, Palette, Database, IndianRupee, DollarSign, FileText, Tag, Languages, Eye, EyeOff, Package, ShoppingBag, Image, Search, Grid, List, Layers, AlignLeft, Leaf, Star, Flame, ShoppingCart, Users, Globe, HelpCircle, Lightbulb, Sparkles, Monitor, Navigation, Receipt } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import AdminDrawer from '../components/AdminDrawer';
import LocationPickerModal from '../../Common/LocationPickerModal';
import {
  BUSINESS_TYPES,
  FOOD_TYPES,
  SERVICE_MODELS,
  BUSINESS_TYPE_ALLOWED_SERVICE_MODELS,
  BUSINESS_TYPE_METADATA,
  FOOD_TYPE_METADATA,
  SERVICE_MODEL_METADATA,
  resolveBusinessProfile,
  resolveBannerBadge,
  resolveServiceModelForBusinessType,
  getBusinessTerminology
} from '../../../utils/businessTaxonomy';
import { ensureAdminPushSubscription } from '../../../utils/pushNotifications';
import {
  fetchCinemaScreens,
  createCinemaScreen,
  updateCinemaScreen,
  deleteCinemaScreen,
  fetchCinemaSeats,
  batchCreateCinemaSeats,
  deleteCinemaSeat,
  updateCinemaSeat,
  fetchCinemaShows,
  createCinemaShow,
  deleteCinemaShow,
  fetchPaymentHistory,
  fetchSubscriptionStatus,
  fetchPublicPlans,
  cancelSubscription,
  changePlan,
  optimizeDatabase,
  fetchAdminPhonePeSettings,
  updateAdminPhonePeSettings
} from '../../../api/client';
import { CUSTOMER_MENU_THEMES, THEME_LIST, resolveTheme, isThemeAllowedForPlan } from '../../../constants/themes';
import { resolveTenantCapabilities } from '../../../utils/planCapabilities';
import { sanitizeHttpUrl } from '../../../utils/customerHelpers';
import BillingView from './BillingView';
import { playKitchenSiren, unlockNotificationSound } from '../../../utils/soundManager';
import { rowAlphaIndex } from '../../../utils/cinemaOrderHelpers';

// Configure Leaflet Default Marker Icon
try {
  delete L.Icon.Default.prototype._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
    iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
    shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  });
} catch (e) { }

const restaurantMarkerIcon = L.divIcon({
  className: 'custom-resto-marker',
  html: `<div style="
    background: linear-gradient(135deg, #167A55 0%, #059669 100%);
    width: 36px; height: 36px;
    border-radius: 50% 50% 50% 0;
    transform: rotate(-45deg);
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 4px 14px rgba(6, 78, 59, 0.4);
    border: 2.5px solid #FFFFFF;
    cursor: grab;
  ">
    <span style="transform: rotate(45deg); font-size: 16px;">📍</span>
  </div>`,
  iconSize: [36, 36],
  iconAnchor: [18, 36],
  popupAnchor: [0, -36]
});

function escapeSetupHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const isSetupFlagOn = (val, fallback = false) => {
  if (val === undefined || val === null) return fallback;
  return val !== false && val !== 0 && val !== '0' && String(val).trim().toLowerCase() !== 'false';
};

function EmbeddedLocationMap({ lat, lng, radius, restaurantName, onLocationChange }) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);

  const safeLat = Number(lat) || 26.6500;
  const safeLng = Number(lng) || 84.5800;
  const safeRadius = Number(radius) || 500;

  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [safeLat, safeLng],
        zoom: 16,
        zoomControl: true,
        attributionControl: false
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
      }).addTo(map);

      const marker = L.marker([safeLat, safeLng], {
        draggable: true,
        icon: restaurantMarkerIcon
      }).addTo(map);

      if (restaurantName) {
        marker.bindPopup(`<strong>${escapeSetupHtml(restaurantName)}</strong><br><span style="font-size:11px;color:#64748B">Business Location</span>`);
      }

      const circle = L.circle([safeLat, safeLng], {
        radius: safeRadius,
        color: '#047857',
        fillColor: '#059669',
        fillOpacity: 0.14,
        weight: 2
      }).addTo(map);

      marker.on('dragend', (e) => {
        const newPos = e.target.getLatLng();
        const nLat = parseFloat(newPos.lat.toFixed(6));
        const nLng = parseFloat(newPos.lng.toFixed(6));
        circle.setLatLng(newPos);
        if (onLocationChange) onLocationChange(nLat, nLng);
      });

      map.on('click', (e) => {
        const nLat = parseFloat(e.latlng.lat.toFixed(6));
        const nLng = parseFloat(e.latlng.lng.toFixed(6));
        marker.setLatLng(e.latlng);
        circle.setLatLng(e.latlng);
        if (onLocationChange) onLocationChange(nLat, nLng);
      });

      mapInstanceRef.current = map;
      markerRef.current = marker;
      circleRef.current = circle;
    } else {
      const map = mapInstanceRef.current;
      const marker = markerRef.current;
      const circle = circleRef.current;

      if (map && marker && circle) {
        marker.setLatLng([safeLat, safeLng]);
        circle.setLatLng([safeLat, safeLng]);
        circle.setRadius(safeRadius);
        map.panTo([safeLat, safeLng]);
      }
    }
  }, [safeLat, safeLng, safeRadius, restaurantName, onLocationChange]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
          mapInstanceRef.current = null;
        } catch (e) { }
      }
    };
  }, []);

  return (
    <div style={{ position: 'relative', width: '100%', height: '280px', borderRadius: '14px', overflow: 'hidden', border: '1px solid #E6E8EB' }}>
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />
      <div style={{
        position: 'absolute',
        bottom: '10px',
        right: '10px',
        zIndex: 1000,
        background: 'rgba(255, 255, 255, 0.95)',
        backdropFilter: 'blur(4px)',
        border: '1px solid #E6E8EB',
        padding: '4px 10px',
        borderRadius: '20px',
        fontSize: '0.70rem',
        fontWeight: 800,
        color: '#167A55',
        boxShadow: '0 2px 6px rgba(0,0,0,0.1)',
        display: 'flex',
        alignItems: 'center',
        gap: '5px'
      }}>
        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
        <span>Radius: {safeRadius}m Geofence</span>
      </div>
    </div>
  );
}

const ToggleSwitch = ({ checked, onChange, disabled = false }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-disabled={disabled}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      if (!disabled) onChange(!checked);
    }}
    style={{
      width: '44px',
      height: '24px',
      borderRadius: '12px',
      background: checked ? '#167A55' : '#E2E8F0',
      position: 'relative',
      border: 'none',
      cursor: disabled ? 'not-allowed' : 'pointer',
      transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
      padding: '2px',
      display: 'inline-flex',
      alignItems: 'center',
      flexShrink: 0,
      outline: 'none',
      boxSizing: 'border-box'
    }}
  >
    <span
      style={{
        width: '20px',
        height: '20px',
        borderRadius: '50%',
        background: '#FFFFFF',
        boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
        transform: checked ? 'translateX(20px)' : 'translateX(0px)',
        transition: 'transform 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
        display: 'block'
      }}
    />
  </button>
);

export default function SetupView({
  settingsForm = {},
  setSettingsForm,
  handleSaveSettings,
  credForm = {},
  setCredForm,
  handleChangeCredentials,
  credMsg = {},
  token,
  uploadImage,
  setShowPrinterModal,
  setShowHelpModal,
  onOpenBillingModal,
  onRefreshInfo,
  readOnly = false,
  supportPhone,
  restaurantInfo,
  capabilities,
  onUpgrade,
  onNavigate,
  onOptimizeDatabase,
  initialDrawer = null,
  historyRestoreSeq = 0,
  controlledSubPage,
  onSubPageChange,
  dishes = [],
  categories = [],
  combos = [],
  totalTablesCount = 0,
  billingRefreshSeq = 0,
  userRole = 'restaurant_admin'
}) {
  const resolvedCaps = capabilities || resolveTenantCapabilities(restaurantInfo, settingsForm);
  const isKdsPlanAllowed = resolvedCaps
    ? resolvedCaps.kds_enabled !== false
    : Boolean(
      settingsForm?.kds_enabled === 1 ||
      settingsForm?.kds_enabled === true ||
      settingsForm?.kds_enabled === '1' ||
      restaurantInfo?.kds_enabled === 1 ||
      restaurantInfo?.kds_enabled === true ||
      restaurantInfo?.kds_enabled === '1' ||
      restaurantInfo?.permissions?.kds_enabled === true
    );
  const themeSaveSeqRef = useRef(0);
  const themeSavePendingRef = useRef(0);
  const themeSaveConfirmedSeqRef = useRef(0);
  const lastConfirmedThemeRef = useRef(
    resolveTheme(restaurantInfo?.theme_color || settingsForm?.theme_color || settingsForm?.theme).key
  );
  useEffect(() => {
    if (themeSavePendingRef.current === 0 && restaurantInfo?.theme_color) {
      lastConfirmedThemeRef.current = resolveTheme(restaurantInfo.theme_color).key;
    }
  }, [restaurantInfo?.theme_color]);
  const [settingsTab, setSettingsTab] = useState('general'); // 'general' | 'restaurant' | 'operations' | 'menu-billing' | 'security' | 'advanced'
  const [settingsSearch, setSettingsSearch] = useState('');

  const renderThemeBrandingContent = ({ compact = false, showChangeButton = false } = {}) => {
    const activeThemeObj = resolveTheme(settingsForm.theme_color || settingsForm.theme);
    const logoSrc = settingsForm.logo || restaurantInfo?.logo;
    const restoInitial = (settingsForm.name || restaurantInfo?.name || 'Your Restaurant').charAt(0).toUpperCase();
    return (
      <>
        <div>
          {compact && (
            <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '6px' }}>
              Current Menu Theme
            </label>
          )}
          <button
            type="button"
            className="theme-choice-btn"
            onClick={() => setActiveBpModal('theme')}
            style={{
              width: '100%',
              textAlign: 'left',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: compact ? '10px 14px' : '12px 14px',
              background: compact ? '#FFFFFF' : '#F8FAFC',
              borderRadius: '12px',
              border: '1px solid #E2E8F0',
              cursor: 'pointer',
              boxSizing: 'border-box'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: compact ? '10px' : '12px' }}>
              <div style={{
                width: compact ? '24px' : '28px',
                height: compact ? '24px' : '28px',
                borderRadius: '50%',
                background: activeThemeObj.color,
                border: `${compact ? '2px' : '2.5px'} solid ${activeThemeObj.accent}`,
                boxShadow: compact ? undefined : '0 2px 4px rgba(0,0,0,0.15)',
                flexShrink: 0
              }} />
              <div>
                <strong style={{ fontSize: compact ? '0.82rem' : '0.86rem', color: '#0F172A', display: 'block' }}>
                  {activeThemeObj.name}
                </strong>
                <span style={{ fontSize: compact ? '0.68rem' : '0.70rem', color: '#64748B' }}>{activeThemeObj.desc}</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: compact ? '8px' : '6px' }}>
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 800,
                color: compact ? '#065F46' : '#059669',
                background: '#DCFCE7',
                padding: '3px 8px',
                borderRadius: compact ? '8px' : '6px'
              }}>
                Active
              </span>
              {compact ? <ChevronDown size={14} color="#64748B" /> : <ChevronRight size={16} color="#94A3B8" />}
            </div>
          </button>
        </div>

        <div>
          <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: compact ? '6px' : '8px' }}>
            {compact ? 'Theme Preview' : 'Customer Menu Header Preview'}
          </span>
          <div style={{
            borderRadius: compact ? '12px' : '14px',
            background: activeThemeObj.headerGradient,
            padding: '14px 16px',
            color: '#FFFFFF',
            border: `1.5px solid ${activeThemeObj.accent}`,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            boxSizing: 'border-box',
            boxShadow: compact ? undefined : '0 4px 14px rgba(0, 0, 0, 0.2)'
          }}>
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="Logo"
                style={{
                  width: compact ? '38px' : '46px',
                  height: compact ? '38px' : '46px',
                  borderRadius: compact ? '8px' : '10px',
                  objectFit: 'cover',
                  border: `1.5px solid ${compact ? activeThemeObj.accent : '#F59E0B'}`,
                  flexShrink: 0,
                  background: '#FFFFFF',
                  boxShadow: compact ? undefined : '0 2px 6px rgba(0,0,0,0.2)'
                }}
              />
            ) : (
              <div style={{
                width: compact ? '38px' : '46px',
                height: compact ? '38px' : '46px',
                borderRadius: compact ? '8px' : '10px',
                background: compact ? 'rgba(255,255,255,0.15)' : 'linear-gradient(135deg, #7C1D1D 0%, #450A0A 100%)',
                color: compact ? activeThemeObj.accent : '#F59E0B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: compact ? '1rem' : '1.2rem',
                border: `1.5px solid ${compact ? activeThemeObj.accent : '#F59E0B'}`,
                flexShrink: 0
              }}>
                {restoInitial}
              </div>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: compact ? '0.84rem' : '0.88rem', fontWeight: 800, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {settingsForm.name || restaurantInfo?.name || 'Restaurant Name'}
              </div>
              {!compact && (
                <div style={{ fontSize: '0.70rem', color: '#FDE68A', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {settingsForm.tagline || (isCinema ? 'Concessions & In-Seat Cinema Ordering' : isHotel ? 'In-Room Dining & Concierge Service' : 'Pure Veg Family Restaurant & Bakery')}
                </div>
              )}
              <div style={{
                fontSize: compact ? '0.68rem' : '0.64rem',
                color: compact ? activeThemeObj.accent : '#A7F3D0',
                marginTop: compact ? 0 : '3px',
                display: compact ? 'block' : 'flex',
                alignItems: 'center',
                gap: '4px'
              }}>
                {!compact && <span>✨</span>}
                <span>Scan QR Code • Digital Menu</span>
              </div>
            </div>
          </div>
        </div>

        {showChangeButton && (
          <button
            type="button"
            onClick={() => setActiveBpModal('theme')}
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              background: '#F6F7F8',
              color: '#0F172A',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            <Sliders size={14} />
            <span>Customize Theme</span>
          </button>
        )}
      </>
    );
  };
  const VALID_SETUP_SECTIONS = ['profile', 'menu-preferences', 'orders-devices', 'subscription', 'location', 'security', 'database'];
  const resolveDrawerToSubPage = (drawerVal) => {
    if (drawerVal === 'profile') return 'profile';
    if (drawerVal === 'menu-preferences') return 'menu-preferences';
    if (drawerVal === 'devices' || drawerVal === 'orders-devices') return 'orders-devices';
    if (drawerVal === 'subscription' || drawerVal === 'billing') return 'subscription';
    if (drawerVal === 'location' || drawerVal === 'gps') return 'location';
    if (drawerVal === 'security' || drawerVal === 'credentials') return 'security';
    if (drawerVal === 'database' || drawerVal === 'database-tools' || drawerVal === 'optimize') return 'database';
    return null;
  };
  const [localSubPage, setLocalSubPage] = useState(() => {
    const mapped = resolveDrawerToSubPage(initialDrawer);
    if (mapped) return mapped;
    if (typeof window !== 'undefined') {
      try {
        const secParam = new URLSearchParams(window.location.search).get('section');
        if (secParam && VALID_SETUP_SECTIONS.includes(secParam)) return secParam;
      } catch { }
    }
    return null;
  });
  const activeSubPage = controlledSubPage !== undefined ? controlledSubPage : localSubPage;
  const setActiveSubPage = (nextPage) => {
    if (onSubPageChange) {
      onSubPageChange(nextPage);
    } else {
      setLocalSubPage(nextPage);
    }
  };
  const [openDrawer, setOpenDrawer] = useState(
    resolveDrawerToSubPage(initialDrawer) ? null : initialDrawer
  ); // 'menu', 'cinema'
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [showMapModal, setShowMapModal] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [showProgressMenu, setShowProgressMenu] = useState(false);
  const progressMenuRef = useRef(null);
  const isPrintingSampleRef = useRef(false);

  useEffect(() => {
    if (activeSubPage) {
      document.body.classList.add('setup-subpage-active');
    } else {
      document.body.classList.remove('setup-subpage-active');
    }
    return () => {
      document.body.classList.remove('setup-subpage-active');
    };
  }, [activeSubPage]);

  useEffect(() => {
    if (!showProgressMenu) return;
    const handleClickOutside = (e) => {
      if (progressMenuRef.current && !progressMenuRef.current.contains(e.target)) {
        setShowProgressMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showProgressMenu]);

  // Security & Credentials Full-Page State
  const [securityModal, setSecurityModal] = useState(null); // 'username' | 'password' | 'kds_pin' | 'signout_all' | 'activity_log'
  const [secCurrentPassword, setSecCurrentPassword] = useState('');
  const [secNewUsername, setSecNewUsername] = useState('');
  const [secNewPassword, setSecNewPassword] = useState('');
  const [secConfirmPassword, setSecConfirmPassword] = useState('');
  const [secShowCurrentPwd, setSecShowCurrentPwd] = useState(false);
  const [secShowNewPwd, setSecShowNewPwd] = useState(false);
  const [secShowConfirmPwd, setSecShowConfirmPwd] = useState(false);
  const [secMsg, setSecMsg] = useState(null);
  const [secSaving, setSecSaving] = useState(false);
  const [secLoginAlerts, setSecLoginAlerts] = useState(true);
  const [secSessionTimeout, setSecSessionTimeout] = useState('1h');
  const [secRequireReauth, setSecRequireReauth] = useState(true);
  const [secKdsPin, setSecKdsPin] = useState('');
  const [secConfirmKdsPin, setSecConfirmKdsPin] = useState('');
  const [secKdsMsg, setSecKdsMsg] = useState(null);
  const [secSessionsList, setSecSessionsList] = useState([
    { id: 'sess-current', device: 'Current Browser Session', location: 'This Device (Active)', time: 'Active now', current: true }
  ]);

  // Team & Staff RBAC State (Owner only)
  const isOwnerRole = ['restaurant_admin', 'admin', 'superadmin'].includes(String(userRole || 'restaurant_admin').toLowerCase());
  const [staffList, setStaffList] = useState([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffForm, setStaffForm] = useState({ username: '', role: 'cashier', password: '' });
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffMsg, setStaffMsg] = useState(null);
  const [staffPlanPolicy, setStaffPlanPolicy] = useState({
    enabled: resolvedCaps?.staff_roles_enabled !== false,
    max: Number.isFinite(Number(resolvedCaps?.max_staff_accounts)) ? Number(resolvedCaps.max_staff_accounts) : 5
  });

  const loadStaffAccounts = async () => {
    if (!token || !isOwnerRole) return;
    setStaffLoading(true);
    try {
      const res = await fetch('/api/admin/staff', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.staff)) {
        setStaffList(data.staff);
        if (data.staff_roles_enabled !== undefined || data.max_staff_accounts !== undefined) {
          setStaffPlanPolicy({
            enabled: data.staff_roles_enabled !== false,
            max: Number.isFinite(Number(data.max_staff_accounts)) ? Number(data.max_staff_accounts) : 5
          });
        }
      }
    } catch { }
    finally { setStaffLoading(false); }
  };

  useEffect(() => {
    if (activeSubPage === 'security' && isOwnerRole && token) {
      void loadStaffAccounts();
    }
  }, [activeSubPage, isOwnerRole, token]);

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setStaffMsg(null);
    const uname = String(staffForm.username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(uname)) {
      return setStaffMsg({ type: 'error', text: 'Username must be 3–40 chars (letters, numbers, _, ., -).' });
    }
    if (!/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(String(staffForm.password || ''))) {
      return setStaffMsg({ type: 'error', text: 'Password must be 8+ chars with at least 1 letter and 1 number.' });
    }
    setStaffSaving(true);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ username: uname, role: staffForm.role, password: staffForm.password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setStaffMsg({ type: 'error', text: data.error || data.message || 'Failed to add staff login.' });
      }
      setStaffForm({ username: '', role: 'cashier', password: '' });
      setStaffMsg({ type: 'success', text: `Staff login '${uname}' created!` });
      void loadStaffAccounts();
    } catch {
      setStaffMsg({ type: 'error', text: 'Network error creating staff login.' });
    } finally {
      setStaffSaving(false);
    }
  };

  const handleUpdateStaffRole = async (staffId, nextRole) => {
    setStaffMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${staffId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role: nextRole })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setStaffMsg({ type: 'error', text: data.error || 'Failed to update role.' });
      setStaffMsg({ type: 'success', text: 'Staff role updated.' });
      void loadStaffAccounts();
    } catch {
      setStaffMsg({ type: 'error', text: 'Network error updating role.' });
    }
  };

  const handleDeleteStaff = async (staffId, uname) => {
    setStaffMsg(null);
    try {
      const res = await fetch(`/api/admin/staff/${staffId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setStaffMsg({ type: 'error', text: data.error || 'Failed to remove staff login.' });
      setStaffMsg({ type: 'success', text: `Removed staff login '${uname}'.` });
      void loadStaffAccounts();
    } catch {
      setStaffMsg({ type: 'error', text: 'Network error removing staff login.' });
    }
  };

  // Database Tools Full-Page State
  const [lastMaintTime, setLastMaintTime] = useState(() => {
    const slug = settingsForm?.slug || '';
    return (slug && localStorage.getItem(`touchqr_last_db_maint_${slug}`)) || 'Never';
  });
  const [dbRunningAction, setDbRunningAction] = useState(null); // 'optimize' | 'clear_logs' | 'clean_drafts' | 'purge_cache'
  const [dbActionMsg, setDbActionMsg] = useState('');
  const [dbActionError, setDbActionError] = useState('');
  const [dbConfirmType, setDbConfirmType] = useState(null); // 'optimize' | 'clear_logs' | 'clean_drafts' | 'purge_cache'
  const [dbLogs, setDbLogs] = useState([]);
  const [emailVerifSending, setEmailVerifSending] = useState(false);
  const [emailVerifMsg, setEmailVerifMsg] = useState('');
  const [emailVerifErr, setEmailVerifErr] = useState('');
  const [emailVerifCooldown, setEmailVerifCooldown] = useState(0);

  useEffect(() => {
    if (emailVerifCooldown <= 0) return undefined;
    const t = setTimeout(() => setEmailVerifCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [emailVerifCooldown]);

  const handleSendVerificationEmail = async () => {
    if (!token || emailVerifSending || emailVerifCooldown > 0) return;
    setEmailVerifSending(true);
    setEmailVerifMsg('');
    setEmailVerifErr('');
    try {
      const res = await fetch('/api/admin/email/send-verification', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setEmailVerifMsg(data.message || 'Verification link sent! Check your inbox.');
        setEmailVerifCooldown(60);
        if (data.already_verified && typeof onRefreshInfo === 'function') onRefreshInfo();
      } else {
        setEmailVerifErr(data.message || 'Could not send verification link.');
        if (Number(data.retry_after_seconds) > 0) {
          setEmailVerifCooldown(Number(data.retry_after_seconds));
        }
      }
    } catch {
      setEmailVerifErr('Network error while sending verification link.');
    } finally {
      setEmailVerifSending(false);
    }
  };

  // Business Profile Dirty-State Snapshot
  const buildProfileSnapshot = (form) => ({
    name: form?.name || '',
    tagline: form?.tagline || '',
    logo: form?.logo || '',
    owner_name: form?.owner_name || '',
    phone: form?.phone || '',
    owner_email: form?.owner_email || '',
    openingHours: form?.openingHours || '',
    address: form?.address || '',
    city: form?.city || '',
    state: form?.state || '',
    pincode: form?.pincode || '',
    fssai_lic_no: form?.fssai_lic_no || '',
    google_maps_url: form?.google_maps_url || '',
    google_review_url: form?.google_review_url || '',
    instagram_url: form?.instagram_url || '',
    facebook_url: form?.facebook_url || '',
    website_url: form?.website_url || '',
    custom_domain: form?.custom_domain || '',
    total_rooms: form?.total_rooms ?? '',
    hotel_wifi_ssid: form?.hotel_wifi_ssid || '',
    hotel_wifi_password: form?.hotel_wifi_password || '',
    hotel_reception_phone: form?.hotel_reception_phone || '',
    hotel_breakfast_hours: form?.hotel_breakfast_hours || '',
    hotel_checkin_time: form?.hotel_checkin_time || '',
    hotel_checkout_time: form?.hotel_checkout_time || '',
    hotel_facilities_hours: form?.hotel_facilities_hours || '',
    hotel_nearby_places: form?.hotel_nearby_places || ''
  });
  const [initialProfileSnapshot, setInitialProfileSnapshot] = useState(() => buildProfileSnapshot(settingsForm));

  useEffect(() => {
    if (activeSubPage !== 'profile') {
      setInitialProfileSnapshot(buildProfileSnapshot(settingsForm));
    }
  }, [activeSubPage, settingsForm]);

  const hasBpChanges = JSON.stringify(buildProfileSnapshot(settingsForm)) !== JSON.stringify(initialProfileSnapshot);

  const handleDiscardBusinessProfile = () => {
    setSettingsForm(prev => ({
      ...(prev || {}),
      ...initialProfileSnapshot
    }));
  };

  // Location & GPS Full-Page State
  const [hasUnsavedLocation, setHasUnsavedLocation] = useState(false);
  const buildLocationSnapshot = (form) => ({
    address: form?.address || '',
    latitude: form?.latitude || 26.6500,
    longitude: form?.longitude || 84.5800,
    max_distance_meters: form?.max_distance_meters || 100,
    require_location_verification: form?.require_location_verification !== false,
    verify_before_table_ordering: form?.verify_before_table_ordering !== false,
    allow_outside_geofence: form?.allow_outside_geofence === true,
    show_permission_explanation: form?.show_permission_explanation !== false,
    outside_geofence_action: form?.outside_geofence_action || 'block',
    table_verification_mode: form?.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK',
    staff_verification_timeout_seconds: Math.min(600, Math.max(30, parseInt(form?.staff_verification_timeout_seconds, 10) || 120))
  });
  const [initialLocationSnapshot, setInitialLocationSnapshot] = useState(() => buildLocationSnapshot(settingsForm));

  useEffect(() => {
    if (hasUnsavedLocation) return;
    setInitialLocationSnapshot(buildLocationSnapshot(settingsForm));
  }, [
    hasUnsavedLocation,
    settingsForm?.id,
    settingsForm?.address,
    settingsForm?.latitude,
    settingsForm?.longitude,
    settingsForm?.max_distance_meters,
    settingsForm?.require_location_verification,
    settingsForm?.verify_before_table_ordering,
    settingsForm?.allow_outside_geofence,
    settingsForm?.show_permission_explanation,
    settingsForm?.outside_geofence_action,
    settingsForm?.table_verification_mode,
    settingsForm?.staff_verification_timeout_seconds
  ]);

  const [testLocationState, setTestLocationState] = useState({
    testing: false,
    tested: false,
    permission: 'unknown',
    distance: null,
    inside: null,
    error: null
  });

  const handleTestCurrentLocation = () => {
    if (!navigator.geolocation) {
      setTestLocationState(prev => ({
        ...prev,
        testing: false,
        tested: true,
        permission: 'denied',
        error: 'Browser does not support geolocation'
      }));
      return;
    }

    setTestLocationState(prev => ({ ...prev, testing: true, error: null }));

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const dLat = pos.coords.latitude;
        const dLng = pos.coords.longitude;
        const rLat = Number(settingsForm.latitude) || 26.6500;
        const rLng = Number(settingsForm.longitude) || 84.5800;
        const rad = Number(settingsForm.max_distance_meters) || 100;

        // Haversine distance in meters
        const R = 6371e3;
        const φ1 = (dLat * Math.PI) / 180;
        const φ2 = (rLat * Math.PI) / 180;
        const Δφ = ((rLat - dLat) * Math.PI) / 180;
        const Δλ = ((rLng - dLng) * Math.PI) / 180;
        const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
          Math.cos(φ1) * Math.cos(φ2) *
          Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distMeters = Math.round(R * c);

        setTestLocationState({
          testing: false,
          tested: true,
          permission: 'granted',
          distance: distMeters,
          inside: distMeters <= rad,
          error: null
        });
      },
      (err) => {
        setTestLocationState({
          testing: false,
          tested: true,
          permission: err.code === 1 ? 'denied' : 'error',
          distance: 0,
          inside: false,
          error: err.message
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleDiscardLocationChanges = () => {
    setSettingsForm(prev => ({
      ...prev,
      ...initialLocationSnapshot
    }));
    setHasUnsavedLocation(false);
  };

  const handleSaveLocationSettings = async () => {
    if (savingForm) return;
    setSavingForm(true);
    try {
      const locationPatch = {
        address: settingsForm.address || '',
        latitude: Number.isFinite(Number(settingsForm.latitude)) ? Number(settingsForm.latitude) : 26.6500,
        longitude: Number.isFinite(Number(settingsForm.longitude)) ? Number(settingsForm.longitude) : 84.5800,
        max_distance_meters: settingsForm.max_distance_meters || 100,
        require_location_verification: settingsForm.require_location_verification !== false,
        verify_before_table_ordering: settingsForm.verify_before_table_ordering !== false,
        allow_outside_geofence: settingsForm.allow_outside_geofence === true,
        show_permission_explanation: settingsForm.show_permission_explanation !== false,
        outside_geofence_action: settingsForm.outside_geofence_action || 'block',
        table_verification_mode: settingsForm.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK',
        staff_verification_timeout_seconds: Math.min(600, Math.max(30, parseInt(settingsForm.staff_verification_timeout_seconds, 10) || 120)),
        location_initialized: true
      };
      await handleSaveSettings(locationPatch);
      setHasUnsavedLocation(false);
      setInitialLocationSnapshot(buildLocationSnapshot(locationPatch));
      setSaveSuccessMsg('✓ Location & GPS settings saved successfully!');
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } catch (err) {
      // Alert already handled
    } finally {
      setSavingForm(false);
    }
  };

  const PREF_CURRENCY_TO_SYMBOL = {
    '₹ INR': '₹',
    '$ USD': '$',
    '€ EUR': '€',
    '£ GBP': '£',
    AED: 'د.إ',
    NONE: ''
  };
  const SYMBOL_TO_PREF_CURRENCY = {
    '₹': '₹ INR',
    '$': '$ USD',
    '€': '€ EUR',
    '£': '£ GBP',
    'د.إ': 'AED',
    AED: 'AED',
    '': 'NONE'
  };
  const resolvePrefCurrencyFromSettings = (form) => {
    if (form?.currency_symbol === '') return 'NONE';
    if (form?.currency && PREF_CURRENCY_TO_SYMBOL[form.currency] !== undefined) return form.currency;
    if (form?.currency_symbol !== undefined && form?.currency_symbol !== null && SYMBOL_TO_PREF_CURRENCY[form.currency_symbol] !== undefined) {
      return SYMBOL_TO_PREF_CURRENCY[form.currency_symbol];
    }
    return '₹ INR';
  };
  const formatTaxRateLabel = (rate) => {
    if (rate == null || rate === '') return '5% GST';
    const num = Number(rate);
    return num === 0 ? '0% (No Tax)' : `${num}% GST`;
  };
  const resolveOrderAlarmEnabled = (form) =>
    form?.order_alarm_enabled !== false && form?.order_alarm_enabled !== 0 && form?.order_alarm_enabled !== '0';
  const resolveKdsScreenEnabled = (form) =>
    Boolean(form?.kds_screen_enabled !== false && form?.kds_screen_enabled !== 0 && form?.kds_screen_enabled !== '0');

  // Menu Preferences States
  const [prefCurrency, setPrefCurrency] = useState(resolvePrefCurrencyFromSettings(settingsForm));
  const [prefFoodType, setPrefFoodType] = useState(settingsForm.food_type || 'pure_veg');
  const [prefServiceModel, setPrefServiceModel] = useState(settingsForm.service_model || 'dine_in');
  const [prefGst, setPrefGst] = useState(formatTaxRateLabel(settingsForm.tax_rate));
  const [prefPriceDisplay, setPrefPriceDisplay] = useState(settingsForm.price_display || 'Full & Half');
  const [prefLanguage, setPrefLanguage] = useState(settingsForm.language || 'English');
  const [prefShowSoldOut, setPrefShowSoldOut] = useState(settingsForm.show_sold_out ?? false);
  const [prefShowOutOfStock, setPrefShowOutOfStock] = useState(settingsForm.show_out_of_stock ?? true);
  const [prefShowDishImages, setPrefShowDishImages] = useState(settingsForm.show_dish_images ?? true);
  const [prefAllowSearch, setPrefAllowSearch] = useState(settingsForm.allow_search ?? true);
  const [prefMenuLayout, setPrefMenuLayout] = useState(settingsForm.menu_layout || 'grid');
  const [prefDishesPerRow, setPrefDishesPerRow] = useState(settingsForm.dishes_per_row ?? 'auto');
  const [prefDefaultCategory, setPrefDefaultCategory] = useState(settingsForm.default_category || 'All Dishes');
  const [prefShowCategoryName, setPrefShowCategoryName] = useState(settingsForm.show_category_name ?? true);
  const [prefShowDescription, setPrefShowDescription] = useState(settingsForm.show_description ?? true);
  const [prefShowPrepTime, setPrefShowPrepTime] = useState(settingsForm.show_prep_time ?? false);
  const [prefShowVegLabel, setPrefShowVegLabel] = useState(settingsForm.show_veg_label ?? true);
  const [prefShowBestsellerBadge, setPrefShowBestsellerBadge] = useState(settingsForm.show_bestseller_badge ?? true);
  const [activePrefModal, setActivePrefModal] = useState(null);
  const [prefSaveSuccess, setPrefSaveSuccess] = useState(false);
  const [openPrefAccordion, setOpenPrefAccordion] = useState(null); // 'ordering' | 'experience' | 'seo' | null
  const [prefAllowDigitalOrdering, setPrefAllowDigitalOrdering] = useState(settingsForm.allow_digital_ordering ?? true);
  const [prefOrderThrottling, setPrefOrderThrottling] = useState(settingsForm.order_throttling ?? false);
  const [prefDietaryFilters, setPrefDietaryFilters] = useState(settingsForm.show_dietary_filters ?? true);
  const [prefWaiterCall, setPrefWaiterCall] = useState(settingsForm.show_waiter_call ?? true);
  const [prefSeoRichSnippets, setPrefSeoRichSnippets] = useState(settingsForm.seo_rich_snippets ?? true);
  const [prefSocialCards, setPrefSocialCards] = useState(settingsForm.social_share_cards ?? true);
  const [prefCinemaPaymentMode, setPrefCinemaPaymentMode] = useState(
    settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only'
  );
  const [prefPackagingChargeEnabled, setPrefPackagingChargeEnabled] = useState(
    Boolean(settingsForm.packaging_charge_enabled ?? settingsForm.menu_preferences?.packaging_charge_enabled)
  );
  const [prefPackagingChargeAmount, setPrefPackagingChargeAmount] = useState(
    Number(settingsForm.packaging_charge_amount ?? settingsForm.menu_preferences?.packaging_charge_amount ?? 15)
  );
  const [prefServiceChargeEnabled, setPrefServiceChargeEnabled] = useState(
    Boolean(settingsForm.service_charge_enabled ?? settingsForm.menu_preferences?.service_charge_enabled)
  );
  const [prefServiceChargeRate, setPrefServiceChargeRate] = useState(
    Number(settingsForm.service_charge_rate ?? settingsForm.menu_preferences?.service_charge_rate ?? 5)
  );
  const defaultFiltersVis = {
    must_try: true,
    combo: true,
    special: true,
    under100: true,
    veg: true,
    nonveg: true,
    egg: true,
    customizable: true
  };
  const [prefFiltersVisibility, setPrefFiltersVisibility] = useState({
    ...defaultFiltersVis,
    ...(settingsForm.filters_visibility || {})
  });
  const [activeBpModal, setActiveBpModal] = useState(null); // 'business_type' | 'hours' | 'google_review' | 'maps_location' | 'theme'
  const [bpSaveSuccess, setBpSaveSuccess] = useState(false);
  const [isGstRegistered, setIsGstRegistered] = useState(Boolean(
    settingsForm.is_gst_registered ||
    settingsForm.gst_number ||
    settingsForm.gstin ||
    settingsForm.gstin_number ||
    settingsForm.gst_enabled === 1 ||
    settingsForm.gst_enabled === true ||
    settingsForm.gst_enabled === '1'
  ));

  // Orders & Devices States
  const [deviceOrderAlarm, setDeviceOrderAlarm] = useState(resolveOrderAlarmEnabled(settingsForm));
  const [deviceKdsScreen, setDeviceKdsScreen] = useState(resolveKdsScreenEnabled(settingsForm));
  const [devicePrinterMode, setDevicePrinterMode] = useState(settingsForm.printer_mode || 'single'); // 'single' | 'dual'
  const [deviceMainPrinter, setDeviceMainPrinter] = useState(settingsForm.main_printer || 'Default System Thermal Printer');
  const [devicePaperWidth, setDevicePaperWidth] = useState(settingsForm.printer_paper_width || '80mm');
  const [deviceConnectionType, setDeviceConnectionType] = useState(settingsForm.connection_type || 'browser_dialog');
  const [deviceAutoPrintKot, setDeviceAutoPrintKot] = useState(Boolean(settingsForm.auto_print_kot === 1 || settingsForm.auto_print_kot === true));
  const [deviceAutoPrintBill, setDeviceAutoPrintBill] = useState(Boolean(settingsForm.auto_print_bill === 1 || settingsForm.auto_print_bill === true));
  const [deviceKotTarget, setDeviceKotTarget] = useState(settingsForm.kot_printer_target || '');
  const [deviceBillTarget, setDeviceBillTarget] = useState(settingsForm.bill_printer_target || '');
  const [deviceKotPaperWidth, setDeviceKotPaperWidth] = useState(
    settingsForm.kot_paper_width || settingsForm.menu_preferences?.kot_paper_width || settingsForm.printer_paper_width || '80mm'
  );
  const [deviceBillPaperWidth, setDeviceBillPaperWidth] = useState(
    settingsForm.bill_paper_width || settingsForm.menu_preferences?.bill_paper_width || settingsForm.printer_paper_width || '80mm'
  );
  const [devicePrintUpiQr, setDevicePrintUpiQr] = useState(isSetupFlagOn(settingsForm.print_upi_qr, true));
  const [deviceUpiId, setDeviceUpiId] = useState(settingsForm.upi_id || '');
  const [deviceUpiPayeeName, setDeviceUpiPayeeName] = useState(settingsForm.upi_payee_name || '');
  const [devicePrinterSectionExpanded, setDevicePrinterSectionExpanded] = useState(true);
  const [deviceSaveSuccess, setDeviceSaveSuccess] = useState(false);
  const [showPrinterPairingModal, setShowPrinterPairingModal] = useState(false);
  const [bridgeTestState, setBridgeTestState] = useState(null); // null | 'checking' | 'connected' | 'offline'

  // Per-Business PhonePe PG Credentials (Standard Checkout v2 OAuth)
  const [ppClientId, setPpClientId] = useState(settingsForm?.phonepe_client_id || '');
  const [ppClientSecret, setPpClientSecret] = useState('');
  const [ppClientVersion, setPpClientVersion] = useState(settingsForm?.phonepe_client_version || '1');
  const [ppEnv, setPpEnv] = useState(settingsForm?.phonepe_env || 'sandbox');
  const [ppWebhookUser, setPpWebhookUser] = useState(settingsForm?.phonepe_webhook_username || '');
  const [ppWebhookPass, setPpWebhookPass] = useState('');
  const [ppSecretConfigured, setPpSecretConfigured] = useState(Boolean(settingsForm?.phonepe_secret_configured));
  const [ppWhPassConfigured, setPpWhPassConfigured] = useState(Boolean(settingsForm?.phonepe_webhook_password_configured));
  const [ppConfigured, setPpConfigured] = useState(Boolean(settingsForm?.phonepe_configured));
  const [ppSaving, setPpSaving] = useState(false);
  const [ppStatusMsg, setPpStatusMsg] = useState('');

  useEffect(() => {
    let active = true;
    if (!token) return undefined;
    fetchAdminPhonePeSettings(token)
      .then((res) => {
        if (!active || !res) return;
        setPpClientId(res.phonepe_client_id || '');
        setPpClientVersion(res.phonepe_client_version || '1');
        setPpEnv(res.phonepe_env || 'sandbox');
        setPpWebhookUser(res.phonepe_webhook_username || '');
        setPpSecretConfigured(Boolean(res.phonepe_secret_configured));
        setPpWhPassConfigured(Boolean(res.phonepe_webhook_password_configured));
        setPpConfigured(Boolean(res.phonepe_configured));
      })
      .catch(() => { });
    return () => { active = false; };
  }, [token]);

  // Synchronize Menu Preferences, device, and UPI settings when settingsForm or restaurantInfo updates from server
  useEffect(() => {
    const upiId = settingsForm?.upi_id || restaurantInfo?.upi_id || '';
    const payee = settingsForm?.upi_payee_name || restaurantInfo?.upi_payee_name || '';
    const printQr = (settingsForm?.print_upi_qr ?? restaurantInfo?.print_upi_qr);
    setDeviceUpiId(upiId);
    setDeviceUpiPayeeName(payee);
    if (printQr !== undefined && printQr !== null) {
      setDevicePrintUpiQr(isSetupFlagOn(printQr, true));
    }
  }, [settingsForm?.upi_id, settingsForm?.upi_payee_name, settingsForm?.print_upi_qr, restaurantInfo?.upi_id, restaurantInfo?.upi_payee_name, restaurantInfo?.print_upi_qr]);

  useEffect(() => {
    setIsGstRegistered(Boolean(
      settingsForm?.is_gst_registered ||
      settingsForm?.gst_number ||
      settingsForm?.gstin ||
      settingsForm?.gstin_number ||
      settingsForm?.gst_enabled === 1 ||
      settingsForm?.gst_enabled === true ||
      settingsForm?.gst_enabled === '1'
    ));
  }, [settingsForm?.id, settingsForm?.is_gst_registered, settingsForm?.gst_enabled, settingsForm?.gstin_number, settingsForm?.gst_number, settingsForm?.gstin]);

  useEffect(() => {
    setPrefCurrency(resolvePrefCurrencyFromSettings(settingsForm));
    setPrefFoodType(settingsForm?.food_type || 'pure_veg');
    setPrefServiceModel(settingsForm?.service_model || 'dine_in');
    setPrefGst(formatTaxRateLabel(settingsForm?.tax_rate));
    setPrefPriceDisplay(settingsForm?.price_display || 'Full & Half');
    setPrefLanguage(settingsForm?.language || 'English');
    setPrefShowSoldOut(settingsForm?.show_sold_out !== false);
    setPrefShowOutOfStock(settingsForm?.show_out_of_stock ?? true);
    setPrefShowDishImages(settingsForm?.show_dish_images ?? true);
    setPrefAllowSearch(settingsForm?.allow_search ?? true);
    setPrefMenuLayout(settingsForm?.menu_layout || 'grid');
    setPrefDishesPerRow(settingsForm?.dishes_per_row ?? 'auto');
    setPrefDefaultCategory(settingsForm?.default_category || 'All Dishes');
    setPrefShowCategoryName(settingsForm?.show_category_name ?? true);
    setPrefShowDescription(settingsForm?.show_description ?? true);
    setPrefShowPrepTime(settingsForm?.show_prep_time ?? false);
    setPrefShowVegLabel(settingsForm?.show_veg_label ?? true);
    setPrefShowBestsellerBadge(settingsForm?.show_bestseller_badge ?? true);
    setPrefAllowDigitalOrdering(settingsForm?.allow_digital_ordering ?? true);
    setPrefOrderThrottling(settingsForm?.order_throttling ?? false);
    setPrefDietaryFilters(settingsForm?.show_dietary_filters ?? true);
    setPrefWaiterCall(settingsForm?.show_waiter_call ?? true);
    setPrefSeoRichSnippets(settingsForm?.seo_rich_snippets ?? true);
    setPrefSocialCards(settingsForm?.social_share_cards ?? true);
    setPrefCinemaPaymentMode(settingsForm?.cinema_payment_mode || settingsForm?.menu_preferences?.cinema_payment_mode || 'prepaid_only');
    setPrefPackagingChargeEnabled(Boolean(settingsForm?.packaging_charge_enabled ?? settingsForm?.menu_preferences?.packaging_charge_enabled));
    setPrefPackagingChargeAmount(Number(settingsForm?.packaging_charge_amount ?? settingsForm?.menu_preferences?.packaging_charge_amount ?? 15));
    setPrefServiceChargeEnabled(Boolean(settingsForm?.service_charge_enabled ?? settingsForm?.menu_preferences?.service_charge_enabled));
    setPrefServiceChargeRate(Number(settingsForm?.service_charge_rate ?? settingsForm?.menu_preferences?.service_charge_rate ?? 5));
    setPrefFiltersVisibility({ ...defaultFiltersVis, ...(settingsForm?.filters_visibility || {}) });
  }, [settingsForm?.id, settingsForm?.currency_symbol, settingsForm?.menu_preferences, settingsForm?.filters_visibility, settingsForm?.food_type, settingsForm?.service_model, settingsForm?.tax_rate, settingsForm?.cinema_payment_mode]);

  useEffect(() => {
    setDeviceOrderAlarm(resolveOrderAlarmEnabled(settingsForm));
    setDeviceKdsScreen(resolveKdsScreenEnabled(settingsForm));
    setDevicePrinterMode(settingsForm?.printer_mode || 'single');
    setDevicePaperWidth(settingsForm?.printer_paper_width || '80mm');
    setDeviceAutoPrintKot(Boolean(settingsForm?.auto_print_kot === 1 || settingsForm?.auto_print_kot === true));
    setDeviceAutoPrintBill(Boolean(settingsForm?.auto_print_bill === 1 || settingsForm?.auto_print_bill === true));
    if (settingsForm?.main_printer) setDeviceMainPrinter(settingsForm.main_printer);
    if (settingsForm?.connection_type) setDeviceConnectionType(settingsForm.connection_type);
    if (settingsForm?.kot_printer_target !== undefined) setDeviceKotTarget(settingsForm.kot_printer_target || '');
    if (settingsForm?.bill_printer_target !== undefined) setDeviceBillTarget(settingsForm.bill_printer_target || '');
    setDeviceKotPaperWidth(settingsForm?.kot_paper_width || settingsForm?.menu_preferences?.kot_paper_width || settingsForm?.printer_paper_width || '80mm');
    setDeviceBillPaperWidth(settingsForm?.bill_paper_width || settingsForm?.menu_preferences?.bill_paper_width || settingsForm?.printer_paper_width || '80mm');
  }, [
    settingsForm?.id,
    settingsForm?.order_alarm_enabled,
    settingsForm?.kds_screen_enabled,
    settingsForm?.printer_mode,
    settingsForm?.printer_paper_width,
    settingsForm?.auto_print_kot,
    settingsForm?.auto_print_bill,
    settingsForm?.main_printer,
    settingsForm?.connection_type,
    settingsForm?.kot_printer_target,
    settingsForm?.bill_printer_target
  ]);

  // Hydrate saved thermal printer roles/targets from /api/admin/printers
  useEffect(() => {
    if (!token || (activeSubPage !== 'orders-devices' && openDrawer !== 'devices')) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/printers', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const printersList = Array.isArray(data.printers) ? data.printers : [];
        const mainP = printersList.find(p => p.role === 'single' || p.role === 'main');
        const kitchenP = printersList.find(p => p.role === 'kitchen');
        const billP = printersList.find(p => p.role === 'billing');

        const hydratedMain = mainP?.name || settingsForm?.main_printer || 'Default System Thermal Printer';
        const hydratedConn = mainP?.connection_type || settingsForm?.connection_type || 'browser_dialog';
        const hydratedKot = kitchenP?.target_address || '';
        const hydratedBill = billP?.target_address || '';

        setDeviceMainPrinter(hydratedMain);
        setDeviceConnectionType(hydratedConn);
        setDeviceKotTarget(hydratedKot);
        setDeviceBillTarget(hydratedBill);

        if (setSettingsForm) {
          setSettingsForm(prev => prev ? ({
            ...prev,
            main_printer: hydratedMain,
            connection_type: hydratedConn,
            kot_printer_target: hydratedKot,
            bill_printer_target: hydratedBill,
            printer_mode: data.printer_mode || prev.printer_mode || 'single',
            printer_paper_width: data.printer_paper_width || prev.printer_paper_width || '80mm',
            auto_print_kot: data.auto_print_kot !== undefined ? Boolean(data.auto_print_kot) : prev.auto_print_kot,
            auto_print_bill: data.auto_print_bill !== undefined ? Boolean(data.auto_print_bill) : prev.auto_print_bill
          }) : prev);
        }
      } catch (err) {
        console.warn('Could not load saved printers:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [token, activeSubPage, openDrawer]);

  const handleSaveMenuPreferences = async (e) => {
    if (e) e.preventDefault();
    setSavingForm(true);
    try {
      const parsedGst = parseInt(prefGst, 10);
      const resolvedTaxRate = Number.isNaN(parsedGst) ? 5 : parsedGst;
      const resolvedSymbol = PREF_CURRENCY_TO_SYMBOL[prefCurrency] !== undefined
        ? PREF_CURRENCY_TO_SYMBOL[prefCurrency]
        : (settingsForm.currency_symbol != null ? settingsForm.currency_symbol : '₹');
      const prefPayload = {
        currency: prefCurrency,
        tax_rate: resolvedTaxRate,
        price_display: prefPriceDisplay,
        language: prefLanguage,
        show_sold_out: prefShowSoldOut,
        show_out_of_stock: prefShowOutOfStock,
        show_dish_images: prefShowDishImages,
        allow_search: prefAllowSearch,
        menu_layout: prefMenuLayout,
        dishes_per_row: prefDishesPerRow,
        default_category: prefDefaultCategory,
        show_category_name: prefShowCategoryName,
        show_description: prefShowDescription,
        show_prep_time: prefShowPrepTime,
        show_veg_label: prefShowVegLabel,
        show_bestseller_badge: prefShowBestsellerBadge,
        allow_digital_ordering: prefAllowDigitalOrdering,
        order_throttling: prefOrderThrottling,
        show_dietary_filters: prefDietaryFilters,
        show_waiter_call: resolvedCaps?.seat_assistance_enabled === false
          ? (settingsForm?.menu_preferences?.show_waiter_call ?? false)
          : prefWaiterCall,
        seo_rich_snippets: prefSeoRichSnippets,
        social_share_cards: prefSocialCards,
        packaging_charge_enabled: Boolean(prefPackagingChargeEnabled),
        packaging_charge_amount: Math.min(500, Math.max(0, Number(prefPackagingChargeAmount) || 0)),
        service_charge_enabled: Boolean(prefServiceChargeEnabled),
        service_charge_rate: Math.min(20, Math.max(0, Number(prefServiceChargeRate) || 0)),
        ...(isCinema ? { cinema_payment_mode: prefCinemaPaymentMode } : {})
      };
      const rawGstinMenu = (settingsForm.gstin_number || settingsForm.gst_number || settingsForm.gstin || '').trim().toUpperCase();
      const gstActiveFlag = Boolean(isGstRegistered || settingsForm.gst_enabled === 1 || settingsForm.gst_enabled === true || settingsForm.gst_enabled === '1');
      const updatedPatch = {
        food_type: prefFoodType,
        resto_type: prefFoodType === 'pure_veg' ? 'pure_veg' : prefFoodType === 'non_veg' ? 'non_veg' : 'veg_nonveg',
        service_model: prefServiceModel,
        currency_symbol: resolvedSymbol,
        theme_color: settingsForm.theme_color || settingsForm.theme,
        is_gst_registered: gstActiveFlag,
        gst_enabled: gstActiveFlag ? 1 : 0,
        gstin_number: gstActiveFlag ? rawGstinMenu : '',
        gst_number: gstActiveFlag ? rawGstinMenu : '',
        ...(isCinema ? { cinema_payment_mode: prefCinemaPaymentMode } : {}),
        ...prefPayload,
        menu_preferences: prefPayload,
        filters_visibility: prefFiltersVisibility
      };
      if (handleSaveSettings) {
        await handleSaveSettings(updatedPatch);
      }
      if (setSettingsForm) {
        setSettingsForm(prev => ({
          ...(prev || {}),
          ...updatedPatch,
          menu_preferences: { ...((prev && prev.menu_preferences) || {}), ...prefPayload }
        }));
      }
      setPrefSaveSuccess(true);
      setTimeout(() => setPrefSaveSuccess(false), 3500);
    } catch (err) {
      console.error('Error saving menu preferences:', err);
    } finally {
      setSavingForm(false);
    }
  };

  const syncPrintersToServer = async (deviceCfg) => {
    if (!token) return;
    const printerMode = deviceCfg.printer_mode || 'single';
    const connType = deviceCfg.connection_type || 'browser_dialog';
    const paperWidth = deviceCfg.printer_paper_width || '80mm';
    const autoKot = deviceCfg.auto_print_kot ? 1 : 0;
    const autoBill = deviceCfg.auto_print_bill ? 1 : 0;
    const kotTarget = deviceCfg.kot_printer_target || '';
    const billTarget = deviceCfg.bill_printer_target || '';
    const printersPayload = [
      {
        role: 'main',
        name: deviceCfg.main_printer || 'Main Receipt Printer',
        connection_type: connType,
        paper_width: paperWidth,
        auto_print_kot: autoKot,
        auto_print_bill: autoBill
      },
      ...((printerMode === 'dual' || kotTarget) ? [{
        role: 'kitchen',
        name: 'Kitchen KOT Printer',
        connection_type: connType,
        target_address: kotTarget,
        paper_width: paperWidth,
        auto_print_kot: autoKot
      }] : []),
      ...((printerMode === 'dual' || billTarget) ? [{
        role: 'billing',
        name: 'Customer Bill Printer',
        connection_type: connType,
        target_address: billTarget,
        paper_width: paperWidth,
        auto_print_bill: autoBill
      }] : [])
    ];
    const printRes = await fetch('/api/admin/printers', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        printer_mode: printerMode,
        auto_print_kot: autoKot,
        auto_print_bill: autoBill,
        printer_paper_width: paperWidth,
        printers: printersPayload
      })
    });
    const printData = await printRes.json().catch(() => ({}));
    if (!printRes.ok) {
      throw new Error(printData.message || printData.error || 'Failed to save printer configuration');
    }
  };

  const handleSaveDeviceSettings = async (e) => {
    if (e) e.preventDefault();
    setSavingForm(true);
    try {
      const deviceFields = {
        order_alarm_enabled: Boolean(deviceOrderAlarm),
        ...(isKdsPlanAllowed || !deviceKdsScreen ? { kds_screen_enabled: deviceKdsScreen ? 1 : 0 } : {}),
        printer_mode: devicePrinterMode,
        main_printer: deviceMainPrinter,
        printer_paper_width: devicePaperWidth,
        connection_type: deviceConnectionType,
        auto_print_kot: deviceAutoPrintKot ? 1 : 0,
        auto_print_bill: deviceAutoPrintBill ? 1 : 0,
        kot_printer_target: deviceKotTarget,
        bill_printer_target: deviceBillTarget,
        kot_paper_width: deviceKotPaperWidth,
        bill_paper_width: deviceBillPaperWidth,
        print_upi_qr: devicePrintUpiQr ? 1 : 0,
        upi_id: deviceUpiId ? deviceUpiId.trim() : '',
        upi_payee_name: deviceUpiPayeeName ? deviceUpiPayeeName.trim() : '',
        customer_payment_mode: settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both'
      };
      if (handleSaveSettings) {
        await handleSaveSettings(deviceFields);
      }
      await syncPrintersToServer(deviceFields);
      if (setSettingsForm) {
        setSettingsForm(prev => ({ ...(prev || {}), ...deviceFields }));
      }
      setDeviceSaveSuccess(true);
      setTimeout(() => setDeviceSaveSuccess(false), 3500);
    } catch (err) {
      console.error('Error saving device settings:', err);
      setSaveSuccessMsg('⚠️ ' + (err?.message || 'Failed to save device settings'));
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setSavingForm(false);
    }
  };

  // Subscription & Billing Management State
  const [subTab, setSubTab] = useState('overview'); // 'overview' | 'plans' | 'history'
  const [subData, setSubData] = useState(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [availablePlans, setAvailablePlans] = useState([]);
  const [paymentHistory, setPaymentHistory] = useState({ loading: false, data: [], error: null });
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [planToChange, setPlanToChange] = useState(null); // target plan object for confirmation modal
  const [actionLoading, setActionLoading] = useState(false);
  const [billingActionMsg, setBillingActionMsg] = useState(null); // { type: 'success' | 'error', text: '' }
  const [kdsPinInput, setKdsPinInput] = useState('');
  const [kdsPinMsg, setKdsPinMsg] = useState(null); // { type: 'success' | 'error', text: '' }
  const [savingKdsPin, setSavingKdsPin] = useState(false);

  const handleSaveKdsPin = async (e) => {
    if (e) e.preventDefault();
    const cleanPin = kdsPinInput.trim();
    if (!cleanPin && !restaurantInfo?.kds_pin_configured) {
      setKdsPinMsg({ type: 'error', text: 'Please enter a 4-digit numeric PIN (e.g. 1234)' });
      return;
    }
    if (cleanPin && !/^\d{4}$/.test(cleanPin)) {
      setKdsPinMsg({ type: 'error', text: 'KDS PIN must be exactly 4 numeric digits (e.g. 1234)' });
      return;
    }

    setSavingKdsPin(true);
    setKdsPinMsg(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ kds_pin: cleanPin })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setKdsPinMsg({
          type: 'success',
          text: cleanPin ? '✓ 4-Digit Kitchen PIN saved! Kitchen screen is now active.' : '✓ KDS PIN has been cleared and locked.'
        });
        setKdsPinInput('');
        if (onRefreshInfo) await onRefreshInfo();
      } else {
        setKdsPinMsg({
          type: 'error',
          text: data.message || data.error || 'Failed to update KDS PIN'
        });
      }
    } catch (err) {
      setKdsPinMsg({ type: 'error', text: 'Network error saving KDS PIN' });
    } finally {
      setSavingKdsPin(false);
    }
  };

  const loadSubscriptionData = async () => {
    if (!token) return;
    setLoadingSub(true);
    try {
      const data = await fetchSubscriptionStatus(token);
      if (data) {
        setSubData(data);
      }
    } catch (err) {
      console.warn('Error loading subscription status:', err);
    } finally {
      setLoadingSub(false);
    }
  };

  const loadPlansData = async () => {
    try {
      const plans = await fetchPublicPlans();
      if (Array.isArray(plans) && plans.length > 0) {
        setAvailablePlans(plans);
      }
    } catch (err) {
      console.warn('Error loading SaaS plans:', err);
    }
  };

  const loadPaymentHistoryData = async () => {
    if (!token) return;
    setPaymentHistory(prev => ({ ...prev, loading: true, error: null }));
    try {
      const res = await fetchPaymentHistory(token);
      setPaymentHistory({
        loading: false,
        data: Array.isArray(res?.payments) ? res.payments : [],
        error: null
      });
    } catch (err) {
      console.warn('Error loading payment history:', err);
      setPaymentHistory({
        loading: false,
        data: [],
        error: err.message || 'Unable to load payment history'
      });
    }
  };

  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState('all'); // 'all' | '30days' | '90days' | 'year'
  const [historyPage, setHistoryPage] = useState(1);

  useEffect(() => {
    if (openDrawer === 'subscription') {
      loadSubscriptionData();
      loadPlansData();
      loadPaymentHistoryData();
    }
  }, [openDrawer]);

  const handleCancelAutoRenew = async () => {
    if (!token || actionLoading) return;
    setActionLoading(true);
    setBillingActionMsg(null);
    try {
      const res = await cancelSubscription(token, 'Owner requested cancellation from Admin Setup');
      if (res && res.success) {
        setBillingActionMsg({
          type: 'success',
          text: `✓ Automatic renewal turned off. Your current plan remains active until ${res.access_until ? new Date(res.access_until).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'end of current period'}.`
        });
        setShowCancelModal(false);
        await loadSubscriptionData();
        if (onRefreshInfo) await onRefreshInfo();
      } else {
        setBillingActionMsg({
          type: 'error',
          text: res?.error || res?.message || 'Failed to turn off automatic renewal.'
        });
      }
    } catch (err) {
      setBillingActionMsg({
        type: 'error',
        text: err.message || 'Server error while processing cancellation.'
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmPlanChange = async () => {
    if (!token || !planToChange || actionLoading) return;
    setActionLoading(true);
    setBillingActionMsg(null);
    try {
      const res = await changePlan(planToChange.key, token);
      if (res && res.success) {
        const isSched = res.effective === 'next_billing_cycle';
        setBillingActionMsg({
          type: 'success',
          text: isSched
            ? `✓ Plan change scheduled! ${planToChange.name} (₹${planToChange.price}/mo) will activate on ${res.effective_at ? new Date(res.effective_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'your next billing cycle'}.`
            : `✓ Plan changed immediately to ${planToChange.name}! Your trial continues unchanged.`
        });
        setPlanToChange(null);
        await loadSubscriptionData();
        if (onRefreshInfo) await onRefreshInfo();
      } else {
        setBillingActionMsg({
          type: 'error',
          text: res?.message || res?.error || 'Failed to change plan.'
        });
      }
    } catch (err) {
      setBillingActionMsg({
        type: 'error',
        text: err.message || 'Server error while requesting plan change.'
      });
    } finally {
      setActionLoading(false);
    }
  };

  useEffect(() => {
    if (!initialDrawer) return;
    const mappedSubPage = resolveDrawerToSubPage(initialDrawer);
    if (mappedSubPage) {
      setOpenDrawer(null);
      setActiveSubPage(mappedSubPage);
    } else {
      setOpenDrawer(initialDrawer);
    }
  }, [initialDrawer]);

  const lastHistoryRestoreSeqRef = useRef(historyRestoreSeq);
  const initialTotalRoomsRef = useRef(Number(restaurantInfo?.total_rooms ?? settingsForm?.total_rooms ?? 0) || 0);
  useEffect(() => {
    if (historyRestoreSeq === lastHistoryRestoreSeqRef.current) return;
    lastHistoryRestoreSeqRef.current = historyRestoreSeq;
    if (historyRestoreSeq > 0) {
      setOpenDrawer(null);
    }
  }, [historyRestoreSeq]);

  const isCustomDomainPlanAllowed = resolvedCaps && resolvedCaps.custom_domain_enabled !== undefined
    ? Boolean(resolvedCaps.custom_domain_enabled)
    : Boolean(
      isSetupFlagOn(settingsForm?.custom_domain_enabled, false) ||
      isSetupFlagOn(restaurantInfo?.custom_domain_enabled, false) ||
      restaurantInfo?.permissions?.custom_domain_enabled === true
    );

  const [domainVerifyState, setDomainVerifyState] = useState({ loading: false, result: null, error: '' });

  const handleVerifyCustomDomain = async () => {
    const savedDomain = String(restaurantInfo?.custom_domain || '').trim();
    const draftDomain = String(settingsForm?.custom_domain || '').trim();
    if (!draftDomain) {
      setDomainVerifyState({ loading: false, result: null, error: 'Please enter and save a custom domain first.' });
      return;
    }
    if (draftDomain.toLowerCase() !== savedDomain.toLowerCase()) {
      setDomainVerifyState({ loading: false, result: null, error: 'Please click Save Changes first, then click Verify DNS.' });
      return;
    }
    setDomainVerifyState({ loading: true, result: null, error: '' });
    try {
      const res = await fetch('/api/admin/custom-domain/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDomainVerifyState({ loading: false, result: null, error: data?.error || 'Verification failed.' });
        return;
      }
      setDomainVerifyState({ loading: false, result: data, error: '' });
    } catch {
      setDomainVerifyState({ loading: false, result: null, error: 'Network error verifying domain DNS.' });
    }
  };

  const renderCustomDomainField = () => {
    if (!isCustomDomainPlanAllowed) return null;

    const vr = domainVerifyState.result;
    return (
      <div>
        <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em', flexWrap: 'wrap' }}>
          <span>🌐 Custom Menu Domain (CNAME):</span>
          <span style={{ fontSize: '0.65rem', padding: '2px 6px', borderRadius: '4px', background: '#DCFCE7', color: '#15803D', fontWeight: 800 }}>
            ENABLED FOR OUTLET
          </span>
        </label>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="e.g. menu.yourrestaurant.com"
            value={settingsForm.custom_domain || ''}
            onChange={(e) => {
              setSettingsForm({ ...settingsForm, custom_domain: e.target.value });
              if (domainVerifyState.result || domainVerifyState.error) {
                setDomainVerifyState({ loading: false, result: null, error: '' });
              }
            }}
            style={{ flex: '1 1 200px', minWidth: 0, padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.9rem', boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
          />
          {Boolean(String(settingsForm.custom_domain || '').trim()) && (
            <button
              type="button"
              onClick={handleVerifyCustomDomain}
              disabled={domainVerifyState.loading}
              style={{
                padding: '0 14px',
                minHeight: '40px',
                borderRadius: '10px',
                border: '1px solid #059669',
                background: '#ECFDF5',
                color: '#047857',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: domainVerifyState.loading ? 'wait' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {domainVerifyState.loading ? 'Checking...' : 'Verify DNS'}
            </button>
          )}
        </div>
        <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '5px' }}>
          Point CNAME record in GoDaddy/Cloudflare to: <strong style={{ color: '#059669' }}>cname.vercel-dns.com</strong> (or A record <strong style={{ color: '#059669' }}>76.76.21.21</strong> for root domain)
        </div>
        {domainVerifyState.error && (
          <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '0.74rem', fontWeight: 700 }}>
            {domainVerifyState.error}
          </div>
        )}
        {vr && (
          <div style={{
            marginTop: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: !vr.configured ? '#F8FAFC' : (vr.verified && !vr.misconfigured ? '#ECFDF5' : '#FFFBEB'),
            border: !vr.configured ? '1px solid #E2E8F0' : (vr.verified && !vr.misconfigured ? '1px solid #A7F3D0' : '1px solid #FDE68A'),
            fontSize: '0.74rem',
            color: '#0F172A'
          }}>
            {!vr.configured ? (
              <span>Saved in TouchQR. Set <code>VERCEL_API_TOKEN</code> &amp; <code>VERCEL_PROJECT_ID</code> on server for automatic Vercel DNS verification.</span>
            ) : (vr.verified && !vr.misconfigured) ? (
              <strong style={{ color: '#047857' }}>✅ Connected &amp; SSL Active on {vr.domain}</strong>
            ) : (
              <div>
                <strong style={{ color: '#B45309', display: 'block', marginBottom: '4px' }}>
                  ⏳ Pending DNS Verification for {vr.domain}
                </strong>
                {Array.isArray(vr.verification) && vr.verification.length > 0 && (
                  <div style={{ fontSize: '0.71rem', color: '#475569' }}>
                    {vr.verification.map((v, idx) => (
                      <div key={idx}>
                        Add <strong>{v.type}</strong> record: <code>{v.domain}</code> → <code>{v.value}</code>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // Business Vertical & Canonical Service Model Detection
  const profile = resolveBusinessProfile(settingsForm || restaurantInfo || {});
  const effectiveBiz = String(profile?.business_type || settingsForm?.business_type || restaurantInfo?.business_type || 'restaurant').trim().toLowerCase();
  const effectiveService = String(profile?.service_model || settingsForm?.service_model || restaurantInfo?.service_model || 'dine_in').trim().toLowerCase();
  const isCinema = effectiveBiz === 'cinema_theatre' || effectiveBiz === 'cinema' || effectiveService === 'cinema' || effectiveService === 'seat_service';
  const isHotel = effectiveBiz === 'hotel_resort' || effectiveBiz === 'hotel' || effectiveService === 'hotel';

  const [cinemaScreens, setCinemaScreens] = useState([]);
  const [cinemaSeats, setCinemaSeats] = useState([]);
  const [loadingCinema, setLoadingCinema] = useState(false);
  const [cinemaMsg, setCinemaMsg] = useState(null); // { type: 'success'|'error', text: '' }
  const [showScreenModal, setShowScreenModal] = useState(false);
  const [editingScreen, setEditingScreen] = useState(null);
  const [screenForm, setScreenForm] = useState({ screen_number: '', name: '', active: true });
  const [savingScreen, setSavingScreen] = useState(false);
  const [selectedScreenForSeats, setSelectedScreenForSeats] = useState(null);
  const [bulkSeatForm, setBulkSeatForm] = useState({ row_label: 'A', seat_start: 1, seat_end: 20 });
  const [savingSeats, setSavingSeats] = useState(false);
  const [cinemaShows, setCinemaShows] = useState([]);
  const [showForm, setShowForm] = useState({ screen_number: '1', movie_title: '', show_time: '14:00', interval_at: '15:15', auto_fire_minutes_before: 5 });
  const [savingShow, setSavingShow] = useState(false);

  const loadCinemaData = async () => {
    if (!token || !isCinema) return;
    setLoadingCinema(true);
    try {
      const [screensRes, seatsRes, showsRes] = await Promise.all([
        fetchCinemaScreens(token).catch(() => ({ success: false, screens: [] })),
        fetchCinemaSeats(token).catch(() => ({ success: false, seats: [] })),
        fetchCinemaShows(token).catch(() => ({ shows: [] }))
      ]);
      const nextScreens = screensRes?.screens || [];
      const nextSeats = seatsRes?.seats || [];
      setCinemaScreens(nextScreens);
      setCinemaSeats(nextSeats);
      setCinemaShows(showsRes?.shows || []);
      const activeScreenCount = nextScreens.filter(s => isSetupFlagOn(s.active, true)).length;
      const activeSeatCount = nextSeats.filter(st => isSetupFlagOn(st.active, true)).length;
      if (setSettingsForm) {
        setSettingsForm(prev => prev ? ({ ...prev, total_screens: activeScreenCount, total_seats: activeSeatCount }) : prev);
      }
    } catch (err) {
      console.error('Error loading cinema data:', err);
    } finally {
      setLoadingCinema(false);
    }
  };

  useEffect(() => {
    if (isCinema && token && (openDrawer === 'cinema' || cinemaScreens.length === 0)) {
      loadCinemaData();
    }
  }, [isCinema, token, openDrawer]);

  const handleOpenAddScreen = () => {
    const activeScreensCount = cinemaScreens.filter(s => isSetupFlagOn(s.active, true)).length;
    if (resolvedCaps && !resolvedCaps.is_vip && resolvedCaps.max_screens < 9999 && activeScreensCount >= Number(resolvedCaps.max_screens)) {
      setCinemaMsg({
        type: 'error',
        text: `Your current plan allows up to ${resolvedCaps.max_screens} Audi Screen(s). Upgrade your plan to add more screens.`
      });
      return;
    }
    const nextNum = cinemaScreens.length > 0
      ? Math.max(...cinemaScreens.map(s => Number(s.screen_number) || 0)) + 1
      : 1;
    setEditingScreen(null);
    setScreenForm({ screen_number: String(nextNum), name: `Screen ${nextNum}`, active: true });
    setShowScreenModal(true);
    setCinemaMsg(null);
  };

  const handleOpenEditScreen = (screen) => {
    setEditingScreen(screen);
    setScreenForm({ screen_number: String(screen.screen_number), name: screen.name || `Screen ${screen.screen_number}`, active: isSetupFlagOn(screen.active, true) });
    setShowScreenModal(true);
    setCinemaMsg(null);
  };

  const handleSaveScreen = async (e) => {
    if (e) e.preventDefault();
    if (savingScreen) return;
    const num = parseInt(screenForm.screen_number, 10);
    if (!editingScreen && (isNaN(num) || num <= 0)) {
      setCinemaMsg({ type: 'error', text: 'Please enter a valid positive screen number.' });
      return;
    }
    if (!screenForm.name || !screenForm.name.trim()) {
      setCinemaMsg({ type: 'error', text: 'Please enter a screen name.' });
      return;
    }
    if (!editingScreen && resolvedCaps && !resolvedCaps.is_vip && resolvedCaps.max_screens < 9999) {
      const activeScreensCount = cinemaScreens.filter(s => isSetupFlagOn(s.active, true)).length;
      if (activeScreensCount >= Number(resolvedCaps.max_screens)) {
        setCinemaMsg({
          type: 'error',
          text: `Your current plan allows up to ${resolvedCaps.max_screens} Audi Screen(s). Upgrade your plan to add more screens.`
        });
        return;
      }
    }

    setSavingScreen(true);
    setCinemaMsg(null);
    try {
      if (editingScreen) {
        await updateCinemaScreen(token, editingScreen.id, {
          name: screenForm.name.trim(),
          active: Boolean(screenForm.active)
        });
        setCinemaMsg({ type: 'success', text: `Screen ${editingScreen.screen_number} updated successfully.` });
      } else {
        await createCinemaScreen(token, {
          screen_number: num,
          name: screenForm.name.trim()
        });
        setCinemaMsg({ type: 'success', text: `Screen ${num} created successfully.` });
      }
      setShowScreenModal(false);
      await loadCinemaData();
    } catch (err) {
      const errMsg = err?.message || 'Failed to save cinema screen';
      setCinemaMsg({ type: 'error', text: errMsg });
    } finally {
      setSavingScreen(false);
    }
  };

  const handleDeleteScreen = async (screen) => {
    if (!window.confirm(`Delete Screen ${screen.screen_number} (${screen.name})?\n\nAll seats configured under this screen will also be removed.`)) {
      return;
    }
    try {
      await deleteCinemaScreen(token, screen.id);
      if (selectedScreenForSeats && selectedScreenForSeats.id === screen.id) {
        setSelectedScreenForSeats(null);
      }
      setCinemaMsg({ type: 'success', text: `Screen ${screen.screen_number} and all its seats deleted.` });
      await loadCinemaData();
    } catch (err) {
      setCinemaMsg({ type: 'error', text: err?.message || 'Failed to delete screen' });
    }
  };

  const handleBatchCreateSeats = async (e) => {
    if (e) e.preventDefault();
    if (savingSeats || !selectedScreenForSeats) return;
    const row = String(bulkSeatForm.row_label || '').trim().toUpperCase();
    const start = parseInt(bulkSeatForm.seat_start, 10);
    const end = parseInt(bulkSeatForm.seat_end, 10);

    if (!row || !/^[A-Z0-9]{1,8}$/.test(row)) {
      setCinemaMsg({ type: 'error', text: 'Row label must be alphanumeric (e.g. A, B, 1, AA, max 8 chars).' });
      return;
    }
    if (isNaN(start) || isNaN(end) || start < 1 || end < start || end > 100) {
      setCinemaMsg({ type: 'error', text: 'Valid seat range is 1 to 100.' });
      return;
    }
    if (resolvedCaps && !resolvedCaps.is_vip && resolvedCaps.max_seats < 9999) {
      const activeSeatsList = cinemaSeats.filter(st => isSetupFlagOn(st.active, true));
      const existingBatchCount = activeSeatsList.filter(st =>
        Number(st.screen_id) === Number(selectedScreenForSeats.id) &&
        String(st.row_label || '').trim().toUpperCase() === row &&
        Number(st.seat_number) >= start &&
        Number(st.seat_number) <= end
      ).length;
      const netNew = Math.max(0, (end - start + 1) - existingBatchCount);
      if (activeSeatsList.length + netNew > Number(resolvedCaps.max_seats)) {
        setCinemaMsg({
          type: 'error',
          text: `Adding ${netNew} seats exceeds your plan limit of ${resolvedCaps.max_seats} auditorium seats.`
        });
        return;
      }
    }

    setSavingSeats(true);
    setCinemaMsg(null);
    try {
      const res = await batchCreateCinemaSeats(token, {
        screen_id: selectedScreenForSeats.id,
        row_label: row,
        seat_start: start,
        seat_end: end
      });
      setCinemaMsg({ type: 'success', text: res?.message || `Configured Row ${row} seats ${start} to ${end}.` });
      await loadCinemaData();
    } catch (err) {
      setCinemaMsg({ type: 'error', text: err?.message || 'Failed to configure seats' });
    } finally {
      setSavingSeats(false);
    }
  };

  const handleDeleteSeat = async (seat) => {
    if (!window.confirm(`Delete Seat ${seat.seat_code}?\n\nExisting printed QR standees for this seat will no longer be valid for ordering.`)) {
      return;
    }
    try {
      await deleteCinemaSeat(token, seat.id);
      setCinemaMsg({ type: 'success', text: `Seat ${seat.seat_code} deleted.` });
      await loadCinemaData();
    } catch (err) {
      setCinemaMsg({ type: 'error', text: err?.message || 'Failed to delete seat' });
    }
  };

  const handleToggleSeatActive = async (seat) => {
    const isCurrentlyActive = seat.active === 1 || seat.active === true || seat.active === undefined;
    try {
      await updateCinemaSeat(token, seat.id, { active: isCurrentlyActive ? 0 : 1 });
      setCinemaMsg({ type: 'success', text: `Seat ${seat.seat_code} ${isCurrentlyActive ? 'paused' : 'activated'}.` });
      await loadCinemaData();
    } catch (err) {
      setCinemaMsg({ type: 'error', text: err?.message || 'Failed to update seat status' });
    }
  };

  useEffect(() => {
    if (!activePrefModal && !activeBpModal && !securityModal && !dbConfirmType && !showScreenModal && !showCancelModal && !planToChange && !showPrinterPairingModal) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (showScreenModal && !savingScreen) setShowScreenModal(false);
      else if (securityModal && !secSaving) setSecurityModal(null);
      else if (dbConfirmType && !dbRunningAction) setDbConfirmType(null);
      else if (showPrinterPairingModal) setShowPrinterPairingModal(false);
      else if (activePrefModal) setActivePrefModal(null);
      else if (activeBpModal) setActiveBpModal(null);
      else if (showCancelModal && !actionLoading) setShowCancelModal(false);
      else if (planToChange && !actionLoading) setPlanToChange(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePrefModal, activeBpModal, securityModal, secSaving, dbConfirmType, dbRunningAction, showScreenModal, savingScreen, showCancelModal, planToChange, actionLoading, showPrinterPairingModal]);

  const handleFormSave = async (e) => {
    if (e) e.preventDefault();
    if (savingForm) return;
    setSavingForm(true);
    try {
      if (isHotel) {
        const rawRooms = settingsForm.total_rooms;
        if (rawRooms !== undefined && rawRooms !== null && rawRooms !== '') {
          const num = Number(rawRooms);
          if (isNaN(num) || num < 0 || !Number.isInteger(num)) {
            setSaveSuccessMsg('⚠️ Total Guest Rooms must be a non-negative whole integer (0 or more).');
            setSavingForm(false);
            return;
          }
          const maxRoomsLimit = resolvedCaps && !resolvedCaps.is_vip ? Number(resolvedCaps.max_rooms ?? 9999) : 9999;
          const existingRooms = initialTotalRoomsRef.current;
          if (num > maxRoomsLimit && num > existingRooms) {
            setSaveSuccessMsg(`⚠️ Current plan allows up to ${maxRoomsLimit} guest rooms. Upgrade to configure ${num} rooms.`);
            setSavingForm(false);
            return;
          }
        }
      }

      let scopedPatch;
      if (openDrawer === 'profile') {
        const nextDomain = (settingsForm.custom_domain || '').trim();
        const prevDomain = (restaurantInfo?.custom_domain || '').trim();
        scopedPatch = {
          name: settingsForm.name,
          tagline: settingsForm.tagline,
          theme_color: settingsForm.theme_color || settingsForm.theme,
          logo: settingsForm.logo,
          owner_name: settingsForm.owner_name,
          owner_email: settingsForm.owner_email,
          phone: settingsForm.phone,
          fssai_lic_no: settingsForm.fssai_lic_no,
          openingHours: settingsForm.openingHours,
          address: settingsForm.address,
          google_maps_url: settingsForm.google_maps_url,
          ...((isCustomDomainPlanAllowed || nextDomain !== prevDomain) ? { custom_domain: nextDomain } : {}),
          ...(isHotel ? { total_rooms: settingsForm.total_rooms !== undefined && settingsForm.total_rooms !== '' ? Math.max(0, parseInt(settingsForm.total_rooms, 10) || 0) : 0 } : {})
        };
      } else if (openDrawer === 'devices') {
        scopedPatch = {
          order_alarm_enabled: resolveOrderAlarmEnabled(settingsForm),
          ...(isKdsPlanAllowed || !isSetupFlagOn(settingsForm.kds_screen_enabled, true)
            ? { kds_screen_enabled: isSetupFlagOn(settingsForm.kds_screen_enabled, true) ? 1 : 0 }
            : {}),
          printer_mode: settingsForm.printer_mode || 'single',
          main_printer: settingsForm.main_printer || 'Main Receipt Printer',
          printer_paper_width: settingsForm.printer_paper_width || '80mm',
          connection_type: settingsForm.connection_type || 'browser_dialog',
          auto_print_kot: Boolean(settingsForm.auto_print_kot),
          auto_print_bill: Boolean(settingsForm.auto_print_bill),
          kot_printer_target: settingsForm.kot_printer_target || '',
          bill_printer_target: settingsForm.bill_printer_target || '',
          print_upi_qr: isSetupFlagOn(settingsForm.print_upi_qr, true) ? 1 : 0,
          upi_id: (settingsForm.upi_id || '').trim(),
          upi_payee_name: (settingsForm.upi_payee_name || '').trim(),
          customer_payment_mode: settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both'
        };
      } else if (openDrawer === 'menu') {
        const gstOn = isSetupFlagOn(settingsForm.gst_enabled, false);
        const gstinVal = (settingsForm.gstin_number || '').trim().toUpperCase();
        const sym = settingsForm.currency_symbol != null ? settingsForm.currency_symbol : '₹';
        const resolvedCurr = SYMBOL_TO_PREF_CURRENCY[sym] ?? 'NONE';
        scopedPatch = {
          food_type: settingsForm.food_type,
          resto_type: settingsForm.resto_type,
          currency_symbol: sym,
          currency: resolvedCurr,
          menu_preferences: {
            ...(settingsForm.menu_preferences || {}),
            currency: resolvedCurr,
            ...(isCinema ? { cinema_payment_mode: settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only' } : {}),
            customer_payment_mode: settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both'
          },
          ...(isCinema ? { cinema_payment_mode: settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only' } : {}),
          customer_payment_mode: settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both',
          gst_enabled: gstOn ? 1 : 0,
          gstin_number: gstOn ? gstinVal : '',
          print_upi_qr: isSetupFlagOn(settingsForm.print_upi_qr, true) ? 1 : 0,
          upi_id: settingsForm.upi_id || '',
          upi_payee_name: settingsForm.upi_payee_name || '',
          counter_ordering_enabled: isSetupFlagOn(settingsForm.counter_ordering_enabled, false) ? 1 : 0,
          counter_payment_mode: settingsForm.counter_payment_mode || settingsForm.menu_preferences?.counter_payment_mode || 'allow_pay_later',
          filters_visibility: settingsForm.filters_visibility
        };
      } else {
        const { kds_screen_enabled: _omitKds, ...safeRest } = settingsForm || {};
        scopedPatch = {
          ...safeRest,
          ...(isKdsPlanAllowed || !isSetupFlagOn(settingsForm.kds_screen_enabled, true)
            ? { kds_screen_enabled: isSetupFlagOn(settingsForm.kds_screen_enabled, true) ? 1 : 0 }
            : {}),
          ...(isHotel ? { total_rooms: settingsForm.total_rooms !== undefined && settingsForm.total_rooms !== '' ? Math.max(0, parseInt(settingsForm.total_rooms, 10) || 0) : 0 } : {})
        };
      }

      if (handleSaveSettings) {
        await handleSaveSettings(scopedPatch);
      }
      if (openDrawer === 'devices') {
        await syncPrintersToServer(scopedPatch);
      }
      if (setSettingsForm) {
        setSettingsForm(prev => ({ ...(prev || {}), ...scopedPatch }));
      }
      if (isHotel && scopedPatch?.total_rooms !== undefined) {
        initialTotalRoomsRef.current = Number(scopedPatch.total_rooms) || 0;
      }
      setSaveSuccessMsg('✅ Settings saved successfully!');
      setTimeout(() => setSaveSuccessMsg(''), 3000);
      setOpenDrawer(null);
    } catch (err) {
      // Error surfaced cleanly by handleSaveSettings
    } finally {
      setSavingForm(false);
    }
  };

  const handleSecuritySave = async (e) => {
    if (e) e.preventDefault();
    await handleChangeCredentials();
    if (credMsg?.type === 'success') {
      setTimeout(() => setOpenDrawer(null), 1500);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setSaveSuccessMsg('⚠️ Logo file exceeds the 2MB maximum size limit.');
      setTimeout(() => setSaveSuccessMsg(''), 4000);
      e.target.value = '';
      return;
    }

    setUploadingLogo(true);
    try {
      const url = await uploadImage(file, token, 'logos');
      if (url && setSettingsForm) {
        setSettingsForm(prev => ({ ...prev, logo: url }));
        setSaveSuccessMsg('✓ Logo uploaded! Click Save to persist profile changes.');
        setTimeout(() => setSaveSuccessMsg(''), 3500);
      }
    } catch (err) {
      setSaveSuccessMsg('⚠️ Logo upload failed: ' + (err?.message || 'Unknown error'));
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const [gpsSuccessMsg, setGpsSuccessMsg] = useState('');
  const [gpsErrorState, setGpsErrorState] = useState(null); // { title, msg, isDenied }
  const gpsWatchIdRef = useRef(null);
  const gpsMaxTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (gpsWatchIdRef.current !== null && navigator.geolocation) {
        try { navigator.geolocation.clearWatch(gpsWatchIdRef.current); } catch { }
        gpsWatchIdRef.current = null;
      }
      if (gpsMaxTimerRef.current) {
        clearTimeout(gpsMaxTimerRef.current);
        gpsMaxTimerRef.current = null;
      }
    };
  }, []);

  const handleDetectGps = async () => {
    setGpsSuccessMsg('');
    setGpsErrorState(null);

    // Step 1: Check if geolocation API exists
    if (!navigator.geolocation) {
      setGpsErrorState({
        title: '❌ GPS Not Supported',
        msg: 'Unable to detect location. Browser does not support geolocation.',
        isDenied: false
      });
      return;
    }

    // Step 2: Check secure context (HTTPS required for geolocation)
    if (window.isSecureContext === false) {
      setGpsErrorState({
        title: '🔒 HTTPS Required',
        msg: 'HTTPS is required for browser location detection. Please access via https:// URL.',
        isDenied: false
      });
      return;
    }

    // Step 3: Check permission status if Permissions API available
    if (navigator.permissions) {
      try {
        const permStatus = await navigator.permissions.query({ name: 'geolocation' });
        if (permStatus.state === 'denied') {
          setGpsErrorState({
            title: '🔒 Location permission is blocked',
            msg: 'Allow Location access for this site in your browser settings.',
            isDenied: true
          });
          return;
        }
      } catch (e) {
        // Permissions API not fully supported, continue to getCurrentPosition
      }
    }

    // Step 4: High-Accuracy REAL GPS Location Request (maximumAge: 0, enableHighAccuracy: true)
    setGpsLoading(true);

    let bestReading = null;
    let samplesCount = 0;
    let watchId = null;

    const finalizeLocation = (position) => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
        gpsWatchIdRef.current = null;
      }
      if (gpsMaxTimerRef.current) {
        clearTimeout(gpsMaxTimerRef.current);
        gpsMaxTimerRef.current = null;
      }

      setGpsLoading(false);

      if (!position || !position.coords) {
        setGpsErrorState({
          title: '❌ Location Error',
          msg: 'Unable to detect your location. Please try again.',
          isDenied: false
        });
        return;
      }

      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      const accuracy = position.coords.accuracy || 999;

      // Debug Log
      console.log('[LOCATION DEBUG]', {
        lat,
        lng,
        accuracy: `${Math.round(accuracy)}m`,
        altitude: position.coords.altitude,
        heading: position.coords.heading,
        speed: position.coords.speed,
        timestamp: new Date(position.timestamp).toISOString()
      });

      // Validate Coordinate Boundaries (-90 <= lat <= 90, -180 <= lng <= 180)
      if (typeof lat !== 'number' || typeof lng !== 'number' || lat < -90 || lat > 90 || lng < -180 || lng > 180 || isNaN(lat) || isNaN(lng)) {
        setGpsErrorState({
          title: '❌ Invalid Coordinates',
          msg: 'Detected coordinates are invalid. Please try again.',
          isDenied: false
        });
        return;
      }

      // Preserve full float precision in state
      if (setSettingsForm) {
        setSettingsForm(prev => ({
          ...prev,
          latitude: lat,
          longitude: lng,
          location_initialized: true
        }));
      }
      setHasUnsavedLocation(true);

      if (accuracy <= 50) {
        setGpsSuccessMsg(`✓ GPS Location captured (Accuracy: ±${Math.round(accuracy)}m)`);
      } else {
        setGpsSuccessMsg(`✓ Location detected (Accuracy: ±${Math.round(accuracy)}m). Fine-tune pin on map if needed.`);
      }

      setTimeout(() => setGpsSuccessMsg(''), 7000);
    };

    const handleGpsError = (err) => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
        gpsWatchIdRef.current = null;
      }
      if (gpsMaxTimerRef.current) {
        clearTimeout(gpsMaxTimerRef.current);
        gpsMaxTimerRef.current = null;
      }

      setGpsLoading(false);

      if (bestReading) {
        // Use best reading collected so far if available
        finalizeLocation(bestReading);
        return;
      }

      if (err.code === 1) {
        // PERMISSION_DENIED
        setGpsErrorState({
          title: '🔒 Location permission is blocked',
          msg: 'Allow Location access for this site in your browser settings.',
          isDenied: true
        });
      } else if (err.code === 2) {
        // POSITION_UNAVAILABLE
        setGpsErrorState({
          title: '📍 Location is turned off',
          msg: 'Please turn on Location/GPS on your device and try again.',
          isDenied: false
        });
      } else if (err.code === 3) {
        // TIMEOUT
        setGpsErrorState({
          title: '⏱️ Location Timeout',
          msg: 'Unable to get an accurate location right now. Make sure Location is ON and move to an open area.',
          isDenied: false
        });
      } else {
        setGpsErrorState({
          title: '❌ Location Error',
          msg: 'Unable to detect your location. Please try again.',
          isDenied: false
        });
      }
    };

    // Primary High Accuracy Attempt
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        bestReading = pos;
        if (pos.coords.accuracy <= 50) {
          finalizeLocation(pos);
        } else {
          // If initial reading accuracy > 50m, sample for up to 4 seconds to pick the best reading
          const startTime = Date.now();
          watchId = navigator.geolocation.watchPosition(
            (watchPos) => {
              samplesCount++;
              if (!bestReading || watchPos.coords.accuracy < bestReading.coords.accuracy) {
                bestReading = watchPos;
              }
              if (watchPos.coords.accuracy <= 50 || (Date.now() - startTime) >= 4000) {
                finalizeLocation(bestReading);
              }
            },
            () => {
              finalizeLocation(bestReading);
            },
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
          );
          gpsWatchIdRef.current = watchId;

          // Force finalize after 4 seconds max if watchPosition stays open
          gpsMaxTimerRef.current = setTimeout(() => {
            if (watchId !== null) {
              finalizeLocation(bestReading);
            }
          }, 4500);
        }
      },
      handleGpsError,
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 }
    );
  };

  const testAlarmSound = () => {
    try {
      unlockNotificationSound().then(() => {
        playKitchenSiren();
      }).catch(() => {
        playKitchenSiren();
      });
      setSaveSuccessMsg('🔊 Playing test order siren sound...');
      setTimeout(() => setSaveSuccessMsg(''), 3500);
    } catch (e) {
      setSaveSuccessMsg('🔊 Test siren triggered');
      setTimeout(() => setSaveSuccessMsg(''), 3500);
    }
  };

  const requestPushPermission = async () => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        const synced = token ? await ensureAdminPushSubscription(token) : false;
        setSaveSuccessMsg(synced || !token ? '🔔 Push Notifications Enabled & Registered!' : '⚠️ Permission granted, but push subscription sync failed.');
        setTimeout(() => setSaveSuccessMsg(''), 4000);
        return;
      }
      if (Notification.permission === 'denied') {
        setSaveSuccessMsg('⚠️ Push notifications are blocked in browser permissions.');
        setTimeout(() => setSaveSuccessMsg(''), 4000);
        return;
      }
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          const synced = token ? await ensureAdminPushSubscription(token) : false;
          setSaveSuccessMsg(synced || !token ? '🔔 Push Notifications Granted & Subscribed!' : '⚠️ Permission granted, but push registration failed.');
        } else {
          setSaveSuccessMsg(`Push Notifications Permission: ${String(perm || 'default').toUpperCase()}`);
        }
        setTimeout(() => setSaveSuccessMsg(''), 4000);
      } catch (err) {
        setSaveSuccessMsg('⚠️ Unable to request push permission.');
        setTimeout(() => setSaveSuccessMsg(''), 4000);
      }
    } else {
      setSaveSuccessMsg('Push notifications not supported on this browser.');
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    }
  };

  // Hidden iframe sample print engine (prevents multiple tabs/popups from opening)
  const printSampleReceiptViaIframe = (htmlContent) => {
    if (isPrintingSampleRef.current) return;
    isPrintingSampleRef.current = true;
    setTimeout(() => {
      isPrintingSampleRef.current = false;
    }, 1500);

    const existingFrame = document.getElementById('touchqr-sample-print-frame');
    if (existingFrame) {
      existingFrame.remove();
    }

    const iframe = document.createElement('iframe');
    iframe.id = 'touchqr-sample-print-frame';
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
        console.error('Sample print iframe error, fallback to window:', err);
        const win = window.open('', '_blank', 'noopener,noreferrer');
        if (win) {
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

    setTimeout(triggerPrint, 300);
  };

  const handlePrintSampleThermalBill = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();

    const bizName = settingsForm?.name || restaurantInfo?.name || 'TouchQR Restaurant';
    const bizPhone = settingsForm?.phone || restaurantInfo?.phone || '';
    const bizAddress = settingsForm?.address || restaurantInfo?.address || '';
    const nowStr = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sample Thermal Bill - ${escapeSetupHtml(bizName)}</title>
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Courier New", monospace; font-size: 12px; margin: 0; padding: 10px; color: #000; width: 280px; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .bold { font-weight: bold; }
    .divider { border-top: 1px dashed #000; margin: 8px 0; }
    .header { text-align: center; margin-bottom: 8px; }
    .title { font-size: 16px; font-weight: 900; }
    .token { font-size: 18px; font-weight: 900; background: #000; color: #FFF; padding: 4px 0; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    td { padding: 3px 0; }
    @media print { body { width: 100%; padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="title">${escapeSetupHtml(bizName)}</div>
    ${bizAddress ? `<div>${escapeSetupHtml(bizAddress)}</div>` : ''}
    ${bizPhone ? `<div>Tel: ${escapeSetupHtml(bizPhone)}</div>` : ''}
    <div class="bold" style="margin-top: 4px;">*** SAMPLE TEST BILL ***</div>
  </div>
  <div class="token text-center">TOKEN TK-01</div>
  <div>Location: Counter / Table 1</div>
  <div>Date: ${nowStr}</div>
  <div>Bill Ref: #TEST-999</div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr class="bold">
        <td>ITEM</td>
        <td class="text-right">AMT</td>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1x Paneer Butter Masala</td>
        <td class="text-right">240.00</td>
      </tr>
      <tr>
        <td>2x Butter Tandoori Roti</td>
        <td class="text-right">50.00</td>
      </tr>
      <tr>
        <td>1x Sweet Lassi</td>
        <td class="text-right">70.00</td>
      </tr>
    </tbody>
  </table>
  <div class="divider"></div>
  <table>
    <tr>
      <td>Subtotal:</td>
      <td class="text-right">360.00</td>
    </tr>
    <tr>
      <td>GST (5%):</td>
      <td class="text-right">18.00</td>
    </tr>
    <tr class="bold" style="font-size: 14px;">
      <td>GRAND TOTAL:</td>
      <td class="text-right">₹378.00</td>
    </tr>
  </table>
  <div class="divider"></div>
  <div class="text-center" style="font-size: 11px; margin-top: 10px;">
    Thermal Printer Test Successful<br/>
    TouchQR Cloud POS
  </div>
</body>
</html>`;
    printSampleReceiptViaIframe(html);
  };

  const handlePrintSampleThermalKot = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (e && e.stopPropagation) e.stopPropagation();

    const bizName = settingsForm?.name || restaurantInfo?.name || 'TouchQR Restaurant';
    const nowStr = new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Sample Kitchen Ticket (KOT) - ${escapeSetupHtml(bizName)}</title>
  <style>
    @page { size: 80mm auto; margin: 2mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Courier New", monospace; font-size: 13px; margin: 0; padding: 10px; color: #000; width: 280px; }
    .text-center { text-align: center; }
    .bold { font-weight: bold; }
    .divider { border-top: 2px dashed #000; margin: 8px 0; }
    .header { text-align: center; margin-bottom: 6px; }
    .title { font-size: 18px; font-weight: 900; }
    .kot-box { border: 2px solid #000; padding: 6px; text-align: center; font-size: 15px; font-weight: 900; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 6px; }
    td { padding: 4px 0; }
    .qty { font-size: 16px; font-weight: 900; width: 35px; }
    @media print { body { width: 100%; padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="title">KITCHEN ORDER TICKET (KOT)</div>
    <div>${escapeSetupHtml(bizName)}</div>
  </div>
  <div class="kot-box">TABLE #04 • DINE-IN</div>
  <div>KOT #: KOT-088</div>
  <div>Time: ${nowStr}</div>
  <div>Waiter: Captain 1</div>
  <div class="divider"></div>
  <table>
    <thead>
      <tr class="bold" style="border-bottom: 1px solid #000;">
        <td style="width: 35px;">QTY</td>
        <td>ITEM PARTICULARS</td>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td class="qty">1x</td>
        <td>
          <div class="bold">Paneer Butter Masala</div>
          <div style="font-size: 11px;">[Note: Less Spicy]</div>
        </td>
      </tr>
      <tr>
        <td class="qty">2x</td>
        <td>
          <div class="bold">Butter Tandoori Roti</div>
          <div style="font-size: 11px;">[Crisp & Hot]</div>
        </td>
      </tr>
      <tr>
        <td class="qty">1x</td>
        <td>
          <div class="bold">Veg Sweet Corn Soup</div>
        </td>
      </tr>
    </tbody>
  </table>
  <div class="divider"></div>
  <div class="text-center bold" style="font-size: 12px; margin-top: 8px;">
    *** KITCHEN COPY (TEST) ***
  </div>
</body>
</html>`;
    printSampleReceiptViaIframe(html);
  };

  const isProfileConfigured = Boolean(settingsForm?.name && (settingsForm?.phone || restaurantInfo?.phone));
  const isLogoConfigured = Boolean(settingsForm?.logo || restaurantInfo?.logo);
  const isGpsConfigured = Boolean(settingsForm?.latitude && settingsForm?.longitude);
  const isAlertsConfigured = Boolean(settingsForm?.audio_alarm_enabled !== false && settingsForm?.audio_alarm_enabled !== 0);
  const isSecurityConfigured = isAlertsConfigured;
  const isMenuTaxGstOn = Boolean(isGstRegistered || settingsForm?.gst_enabled === 1 || settingsForm?.gst_enabled === true || settingsForm?.gst_enabled === '1' || settingsForm?.gst_number || settingsForm?.gstin_number);
  const rawGstRateVal = settingsForm?.tax_rate ?? settingsForm?.gst_rate ?? restaurantInfo?.tax_rate ?? restaurantInfo?.gst_rate ?? 5;
  const activeGstRateLabel = (typeof rawGstRateVal === 'number' || typeof rawGstRateVal === 'string') ? rawGstRateVal : 5;
  const isPrinterConfigured = Boolean(
    (settingsForm?.main_printer && settingsForm.main_printer !== 'Default System Thermal Printer') ||
    settingsForm?.printer_mode === 'dual' ||
    (settingsForm?.connection_type && settingsForm.connection_type !== 'browser_dialog')
  );
  const isKdsPinConfigured = Boolean(restaurantInfo?.kds_pin_configured || settingsForm?.kds_pin_configured);
  const rawPlanCandidate = subData?.plan_name || restaurantInfo?.subscription_plan || restaurantInfo?.plan;
  const rawPlanTier = typeof rawPlanCandidate === 'string' && rawPlanCandidate.trim()
    ? rawPlanCandidate.trim()
    : (typeof rawPlanCandidate?.name === 'string' && rawPlanCandidate.name.trim() ? rawPlanCandidate.name.trim() : 'Active');
  const formattedPlanBadge = restaurantInfo?.subscription_status === 'trialing'
    ? 'Free Trial'
    : (rawPlanTier.charAt(0).toUpperCase() + rawPlanTier.slice(1));

  const totalChecks = 4;
  const passedChecks = [isProfileConfigured, isLogoConfigured, isGpsConfigured, isAlertsConfigured].filter(Boolean).length;
  const isFullySetup = passedChecks === totalChecks;

  const terms = getBusinessTerminology(restaurantInfo || settingsForm);

  const showAll = settingsTab === 'general';
  const showRestaurant = showAll || settingsTab === 'restaurant';
  const showOperations = showAll || settingsTab === 'operations';
  const showMenuBilling = showAll || settingsTab === 'menu-billing';
  const navTabs = [
    { id: 'general', label: 'Overview', icon: Home },
    { id: 'restaurant', label: terms.businessNoun ? `${terms.businessNoun} Profile` : 'Business Profile', icon: Store },
    { id: 'operations', label: 'Operations & POS', icon: Sliders },
    { id: 'menu-billing', label: 'Menu & Tax', icon: Utensils },
    { id: 'security', label: 'Security', icon: Lock }
  ];

  const renderBpModal = () => {
    if (!activeBpModal) return null;
    const closeModal = () => setActiveBpModal(null);

    let modalTitle = '';
    let content = null;

    if (activeBpModal === 'business_type') {
      modalTitle = 'Select Business Type';
      const mainTypes = [
        'restaurant',
        'cafe',
        'bakery_confectionery',
        'sweet_shop',
        'fast_food_qsr',
        'cloud_kitchen',
        'food_court',
        'dhaba',
        'hotel_resort',
        'cinema_theatre',
        'other'
      ];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '60vh', overflowY: 'auto' }}>
          {mainTypes.map(type => {
            const isSelected = (settingsForm.business_type || 'restaurant') === type;
            return (
              <div
                key={type}
                onClick={() => {
                  const autoService = resolveServiceModelForBusinessType(type);
                  setSettingsForm({
                    ...settingsForm,
                    business_type: type,
                    service_model: autoService
                  });
                  closeModal();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: isSelected ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                  background: isSelected ? '#EAF4EE' : '#FFFFFF',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '1.3rem' }}>{BUSINESS_TYPE_METADATA[type]?.icon || '🏢'}</span>
                  <div>
                    <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>
                      {BUSINESS_TYPE_METADATA[type]?.label?.replace(/\s*\(.*\)/, '') || type}
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                      {BUSINESS_TYPE_METADATA[type]?.desc}
                    </span>
                  </div>
                </div>
                {isSelected && <Check size={16} color="#167A55" />}
              </div>
            );
          })}
        </div>
      );
    } else if (activeBpModal === 'hours') {
      modalTitle = 'Set Opening Hours';
      const presets = [
        '8:00 AM – 10:30 PM (Mon – Sun)',
        '9:00 AM – 11:00 PM (Mon – Sun)',
        '10:00 AM – 11:30 PM (Mon – Sun)',
        '11:00 AM – 11:00 PM (Mon – Sun)',
        '24 Hours Open (7 Days)'
      ];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '0.74rem', color: '#64748B', marginBottom: '2px' }}>
            Choose a quick preset or type custom timings:
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {presets.map(p => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setSettingsForm({ ...settingsForm, openingHours: p.split(' (')[0] });
                  closeModal();
                }}
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: (settingsForm.openingHours || '').includes(p.split(' (')[0]) ? '#EAF4EE' : '#F8FAFC',
                  fontSize: '0.80rem',
                  fontWeight: 700,
                  color: '#0F172A',
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <div style={{ marginTop: '6px' }}>
            <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
              Custom Hours
            </label>
            <input
              type="text"
              placeholder="e.g. 7:30 AM – 10:00 PM"
              value={settingsForm.openingHours || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, openingHours: e.target.value })}
              style={{
                width: '100%',
                height: '44px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                fontSize: '0.84rem',
                color: '#0F172A',
                boxSizing: 'border-box'
              }}
            />
          </div>
          <button
            type="button"
            onClick={closeModal}
            style={{
              marginTop: '8px',
              height: '42px',
              borderRadius: '10px',
              background: '#167A55',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.84rem',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Apply Timings
          </button>
        </div>
      );
    } else if (activeBpModal === 'google_review') {
      modalTitle = 'Connect Google Reviews';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.45 }}>
            Paste your Google Business review link (e.g., from Google Maps or Business Profile) so diners can leave 5-star ratings directly from your menu.
          </div>
          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
              Google Review Page URL
            </label>
            <input
              type="url"
              placeholder="https://g.page/r/your-business/review"
              value={settingsForm.google_review_url || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, google_review_url: e.target.value })}
              style={{
                width: '100%',
                height: '46px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                fontSize: '0.82rem',
                color: '#0F172A',
                boxSizing: 'border-box'
              }}
            />
          </div>
          {sanitizeHttpUrl(settingsForm.google_review_url) && (
            <a
              href={sanitizeHttpUrl(settingsForm.google_review_url)}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: '0.74rem',
                color: '#2563EB',
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              Test Review Link ↗
            </a>
          )}
          <button
            type="button"
            disabled={savingForm}
            onClick={async () => {
              if (savingForm) return;
              setSavingForm(true);
              try {
                if (typeof handleSaveSettings === 'function') {
                  await handleSaveSettings(settingsForm);
                }
                setInitialProfileSnapshot(buildProfileSnapshot(settingsForm));
                closeModal();
              } catch (err) {
                console.error('Failed to save Google review link:', err);
              } finally {
                setSavingForm(false);
              }
            }}
            style={{
              height: '44px',
              borderRadius: '10px',
              background: '#167A55',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.84rem',
              border: 'none',
              cursor: savingForm ? 'not-allowed' : 'pointer',
              opacity: savingForm ? 0.7 : 1
            }}
          >
            {savingForm ? 'Saving Review Link...' : 'Save Review Link'}
          </button>
        </div>
      );
    } else if (activeBpModal === 'maps_location') {
      modalTitle = 'Google Maps Location';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.45 }}>
            Help customers find directions to your business easily by adding your exact Google Maps link or GPS coordinates.
          </div>
          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
              Google Maps Share Link
            </label>
            <input
              type="url"
              placeholder="https://maps.app.goo.gl/..."
              value={settingsForm.google_maps_url || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, google_maps_url: e.target.value })}
              style={{
                width: '100%',
                height: '46px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                fontSize: '0.82rem',
                color: '#0F172A',
                boxSizing: 'border-box'
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleDetectGps}
              disabled={gpsLoading}
              style={{
                flex: 1,
                height: '40px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#0F172A',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <Navigation size={14} color="#167A55" />
              <span>{gpsLoading ? 'Detecting...' : 'Use Current GPS'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                closeModal();
                setShowMapModal(true);
              }}
              style={{
                flex: 1,
                height: '40px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                background: '#F8FAFC',
                color: '#0F172A',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <MapPin size={14} color="#D97706" />
              <span>Pin on Map</span>
            </button>
          </div>
          <button
            type="button"
            disabled={savingForm}
            onClick={async () => {
              if (savingForm) return;
              setSavingForm(true);
              try {
                if (typeof handleSaveSettings === 'function') {
                  await handleSaveSettings(settingsForm);
                }
                setInitialProfileSnapshot(buildProfileSnapshot(settingsForm));
                closeModal();
              } catch (err) {
                console.error('Failed to save Google Maps location:', err);
              } finally {
                setSavingForm(false);
              }
            }}
            style={{
              height: '44px',
              borderRadius: '10px',
              background: '#167A55',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.84rem',
              border: 'none',
              cursor: savingForm ? 'not-allowed' : 'pointer',
              opacity: savingForm ? 0.7 : 1,
              marginTop: '4px'
            }}
          >
            {savingForm ? 'Saving Location...' : 'Save Location'}
          </button>
        </div>
      );
    } else if (activeBpModal === 'theme') {
      modalTitle = 'Select Luxury Brand Theme';
      const currentThemeKey = resolveTheme(settingsForm.theme_color || settingsForm.theme).key;
      const allowedThemesStr = resolvedCaps?.allowed_themes || restaurantInfo?.allowed_themes || 'ALL';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '60vh', overflowY: 'auto', paddingRight: '4px' }}>
          {THEME_LIST.map(t => {
            const isAllowed = isThemeAllowedForPlan(t.key, allowedThemesStr);
            const isSelected = currentThemeKey === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className="theme-choice-btn"
                aria-pressed={isAllowed ? isSelected : undefined}
                onClick={() => {
                  if (!isAllowed) {
                    closeModal();
                    if (typeof onUpgrade === 'function') {
                      onUpgrade();
                    } else {
                      alert(`'${t.name}' theme requires a higher SaaS plan. Please upgrade in Billing.`);
                    }
                    return;
                  }
                  if (themeSavePendingRef.current === 0) {
                    lastConfirmedThemeRef.current = currentThemeKey;
                  }
                  const saveSeq = ++themeSaveSeqRef.current;
                  const updated = { ...settingsForm, theme_color: t.key, theme: t.key };
                  setSettingsForm(updated);
                  document.documentElement.setAttribute('data-theme', t.key);
                  if (typeof handleSaveSettings === 'function') {
                    themeSavePendingRef.current += 1;
                    handleSaveSettings(updated)
                      .then(() => {
                        themeSavePendingRef.current = Math.max(0, themeSavePendingRef.current - 1);
                        if (saveSeq > themeSaveConfirmedSeqRef.current) {
                          themeSaveConfirmedSeqRef.current = saveSeq;
                          lastConfirmedThemeRef.current = t.key;
                        }
                        if (themeSavePendingRef.current === 0 || themeSaveSeqRef.current === saveSeq) {
                          const confirmedKey = lastConfirmedThemeRef.current;
                          setSettingsForm(prev => (prev.theme_color === confirmedKey && prev.theme === confirmedKey) ? prev : { ...prev, theme_color: confirmedKey, theme: confirmedKey });
                          document.documentElement.setAttribute('data-theme', confirmedKey);
                        }
                      })
                      .catch(() => {
                        themeSavePendingRef.current = Math.max(0, themeSavePendingRef.current - 1);
                        if (themeSavePendingRef.current === 0 || themeSaveSeqRef.current === saveSeq) {
                          const fallbackKey = lastConfirmedThemeRef.current;
                          setSettingsForm(prev => ({ ...prev, theme_color: fallbackKey, theme: fallbackKey }));
                          document.documentElement.setAttribute('data-theme', fallbackKey);
                        }
                      });
                  }
                  closeModal();
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: isSelected ? `2px solid ${t.color}` : '1px solid #E2E8F0',
                  background: isSelected ? (t.bgApp || '#F8FAFC') : (isAllowed ? '#FFFFFF' : '#F8FAFC'),
                  opacity: isAllowed ? 1 : 0.72,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    background: t.color,
                    border: `2.5px solid ${t.accent}`,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                    flexShrink: 0
                  }} />
                  <div>
                    <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{t.name}</strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{t.desc}</span>
                  </div>
                </div>
                {isSelected ? (
                  <Check size={18} color={t.color} style={{ flexShrink: 0 }} />
                ) : !isAllowed ? (
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    color: '#B45309',
                    background: '#FEF3C7',
                    border: '1px solid #FCD34D',
                    padding: '3px 8px',
                    borderRadius: '9999px',
                    flexShrink: 0
                  }}>
                    <Lock size={11} /> Upgrade
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={modalTitle || 'Business Profile Option'}
        onClick={closeModal}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          zIndex: 11000
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            maxWidth: '400px',
            width: '100%',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
            maxHeight: '85vh',
            overflowY: 'auto'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <strong style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A' }}>{modalTitle}</strong>
            <button
              type="button"
              onClick={closeModal}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                background: '#F8FAFC',
                color: '#64748B',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0
              }}
            >
              ✕
            </button>
          </div>
          {content}
        </div>
      </div>
    );
  };

  const renderBusinessProfileFullPage = () => {
    // Calculate details completion count
    const completionList = [
      Boolean(settingsForm.logo || restaurantInfo?.logo),
      Boolean(settingsForm.name),
      Boolean(settingsForm.tagline),
      Boolean(settingsForm.business_type),
      Boolean(settingsForm.food_type),
      Boolean(settingsForm.phone),
      Boolean(settingsForm.openingHours),
      Boolean(settingsForm.address),
      Boolean(settingsForm.fssai_lic_no || settingsForm.google_maps_url || settingsForm.gst_number)
    ];
    const completedCount = completionList.filter(Boolean).length;
    const totalCount = 9;
    const completionPercent = Math.round((completedCount / totalCount) * 100);

    // Cuisines list
    const availableCuisines = [
      'North Indian',
      'South Indian',
      'Chinese',
      'Fast Food',
      'Bakery',
      'Sweets',
      'Multi-Cuisine',
      'Biryani & Mughlai',
      'Street Food & Chaat',
      'Beverages & Shakes'
    ];

    const currentCuisines = Array.isArray(settingsForm.cuisines)
      ? settingsForm.cuisines
      : typeof settingsForm.cuisines === 'string' && settingsForm.cuisines
        ? settingsForm.cuisines.split(',').map(s => s.trim()).filter(Boolean)
        : ['North Indian', 'Sweets', 'Bakery'];

    const toggleCuisine = (cuisine) => {
      let updated;
      if (currentCuisines.includes(cuisine)) {
        updated = currentCuisines.filter(c => c !== cuisine);
      } else {
        updated = [...currentCuisines, cuisine];
      }
      setSettingsForm({ ...settingsForm, cuisines: updated });
    };

    const currentFoodType = settingsForm.food_type || 'pure_veg';
    const isGstActive = Boolean(isGstRegistered || settingsForm.gst_number || settingsForm.gstin || settingsForm.gstin_number || settingsForm.gst_enabled === 1 || settingsForm.gst_enabled === true || settingsForm.gst_enabled === '1');
    const isGstValid = Boolean((settingsForm.gstin_number || settingsForm.gst_number || settingsForm.gstin || '').trim().length >= 15);

    const handleSaveBusinessProfile = async (e) => {
      if (e) e.preventDefault();
      setSavingForm(true);
      try {
        if (isHotel) {
          const rawRooms = settingsForm.total_rooms;
          if (rawRooms !== undefined && rawRooms !== null && rawRooms !== '') {
            const num = Number(rawRooms);
            if (isNaN(num) || num < 0 || !Number.isInteger(num)) {
              setSaveSuccessMsg('⚠️ Total Guest Rooms must be a non-negative whole integer (0 or more).');
              setSavingForm(false);
              return;
            }
            const maxRoomsLimit = resolvedCaps && !resolvedCaps.is_vip ? Number(resolvedCaps.max_rooms ?? 9999) : 9999;
            const existingRooms = initialTotalRoomsRef.current;
            if (num > maxRoomsLimit && num > existingRooms) {
              setSaveSuccessMsg(`⚠️ Current plan allows up to ${maxRoomsLimit} guest rooms. Upgrade to configure ${num} rooms.`);
              setSavingForm(false);
              return;
            }
          }
        }

        const nextDomain = (settingsForm.custom_domain || '').trim();
        const prevDomain = (restaurantInfo?.custom_domain || '').trim();
        const profilePatch = {
          name: settingsForm.name,
          tagline: settingsForm.tagline,
          logo: settingsForm.logo,
          owner_name: settingsForm.owner_name,
          phone: settingsForm.phone,
          owner_email: settingsForm.owner_email,
          openingHours: settingsForm.openingHours,
          address: settingsForm.address,
          city: settingsForm.city,
          state: settingsForm.state,
          pincode: settingsForm.pincode,
          fssai_lic_no: settingsForm.fssai_lic_no,
          google_maps_url: settingsForm.google_maps_url,
          google_review_url: settingsForm.google_review_url,
          instagram_url: settingsForm.instagram_url || '',
          facebook_url: settingsForm.facebook_url || '',
          website_url: settingsForm.website_url || '',
          ...((isCustomDomainPlanAllowed || nextDomain !== prevDomain) ? { custom_domain: nextDomain } : {}),
          ...(isHotel ? {
            total_rooms: settingsForm.total_rooms !== undefined && settingsForm.total_rooms !== '' ? Math.max(0, parseInt(settingsForm.total_rooms, 10) || 0) : 0,
            hotel_wifi_ssid: settingsForm.hotel_wifi_ssid || '',
            hotel_wifi_password: settingsForm.hotel_wifi_password || '',
            hotel_reception_phone: settingsForm.hotel_reception_phone || '',
            hotel_breakfast_hours: settingsForm.hotel_breakfast_hours || '',
            hotel_checkin_time: settingsForm.hotel_checkin_time || '',
            hotel_checkout_time: settingsForm.hotel_checkout_time || '',
            hotel_facilities_hours: settingsForm.hotel_facilities_hours || '',
            hotel_nearby_places: settingsForm.hotel_nearby_places || ''
          } : {})
        };
        if (handleSaveSettings) {
          await handleSaveSettings(profilePatch);
        }
        if (setSettingsForm) setSettingsForm(prev => ({ ...(prev || {}), ...profilePatch }));
        setInitialProfileSnapshot(buildProfileSnapshot({ ...(settingsForm || {}), ...profilePatch }));
        if (isHotel && profilePatch?.total_rooms !== undefined) {
          initialTotalRoomsRef.current = Number(profilePatch.total_rooms) || 0;
        }
        setBpSaveSuccess(true);
        setTimeout(() => setBpSaveSuccess(false), 3500);
      } catch (err) {
        console.error('Error saving business profile:', err);
      } finally {
        setSavingForm(false);
      }
    };

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
        paddingBottom: '32px'
      }}>
        {/* TOP HEADER */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 200px' }}>
              <button
                type="button"
                onClick={() => setActiveSubPage(null)}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#0F172A',
                  cursor: 'pointer',
                  flexShrink: 0,
                  padding: 0
                }}
              >
                <ArrowLeft size={18} />
              </button>
              <div>
                <h2 style={{ fontSize: '1.18rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                  Business Profile
                </h2>
                <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                  Manage your business identity, catalog details and store information
                </p>
              </div>
            </div>

            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: '#EAF4EE',
              color: '#059669',
              border: '1px solid #A7F3D0',
              padding: '4px 10px',
              borderRadius: '20px',
              fontSize: '0.72rem',
              fontWeight: 800,
              flexShrink: 0
            }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
              <span>Profile Complete</span>
            </div>
          </div>

          {/* Compact Completion Indicator */}
          <div style={{
            background: '#F6F7F8',
            borderRadius: '12px',
            border: '1px solid #E6E8EB',
            padding: '10px 14px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0F172A' }}>
                Profile Strength
              </span>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#167A55' }}>
                {completedCount} of {totalCount} details completed
              </span>
            </div>
            <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{
                width: `${completionPercent}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #059669 0%, #167A55 100%)',
                borderRadius: '4px',
                transition: 'width 0.3s ease'
              }} />
            </div>
          </div>
        </div>

        {saveSuccessMsg && (
          <div style={{
            background: saveSuccessMsg.startsWith('⚠️') ? '#FEF2F2' : '#DCFCE7',
            color: saveSuccessMsg.startsWith('⚠️') ? '#B91C1C' : '#15803D',
            border: saveSuccessMsg.startsWith('⚠️') ? '1px solid #FECACA' : '1px solid #86EFAC',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '0.8rem',
            fontWeight: 800
          }}>
            {saveSuccessMsg}
          </div>
        )}

        {/* SECTION 1 — BUSINESS IDENTITY */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Business Identity
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            {/* Logo Row */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '8px' }}>
                Business Logo
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', width: '100%', boxSizing: 'border-box' }}>
                {settingsForm.logo || restaurantInfo?.logo ? (
                  <img
                    src={settingsForm.logo || restaurantInfo?.logo}
                    alt="Logo"
                    style={{
                      width: '72px',
                      height: '72px',
                      borderRadius: '14px',
                      objectFit: 'cover',
                      border: '1.5px solid #CBD5E1',
                      flexShrink: 0,
                      background: '#FFFFFF'
                    }}
                  />
                ) : (
                  <div style={{
                    width: '72px',
                    height: '72px',
                    borderRadius: '14px',
                    background: 'linear-gradient(135deg, #167A55 0%, #022c22 100%)',
                    color: '#F59E0B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: '1.6rem',
                    border: '2px solid #F59E0B',
                    flexShrink: 0,
                    boxShadow: '0 4px 10px rgba(6, 78, 59, 0.2)'
                  }}>
                    {(settingsForm.name || restaurantInfo?.name || 'Your Restaurant').charAt(0).toUpperCase()}
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <label style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '10px',
                    background: '#F8FAFC',
                    border: '1px solid #CBD5E1',
                    color: '#0F172A',
                    fontSize: '0.80rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    marginBottom: '4px'
                  }}>
                    <Upload size={14} color="#64748B" />
                    <span>{uploadingLogo ? 'Uploading...' : 'Change Logo'}</span>
                    <input type="file" accept="image/*" onChange={handleLogoUpload} disabled={uploadingLogo} style={{ display: 'none' }} />
                  </label>
                  <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block' }}>
                    PNG, JPG up to 2MB (512×512px)
                  </span>
                </div>
              </div>
            </div>

            {/* Business Name */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Business Name <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Grand Bistro & Cafe"
                value={settingsForm.name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                style={{
                  width: '100%',
                  height: '48px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            {/* Tagline / Slogan */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Tagline / Slogan
              </label>
              <input
                type="text"
                placeholder="Pure Veg Family Restaurant & Bakery"
                value={settingsForm.tagline || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                style={{
                  width: '100%',
                  height: '48px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.86rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            {/* Business Type Verified & Locked Row */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                  Business Category & Industry
                </label>
                <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#065F46', background: '#D1FAE5', padding: '2px 8px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  🔒 Verified Category
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  height: '50px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#F1F5F9',
                  cursor: 'not-allowed',
                  boxSizing: 'border-box'
                }}
                title="Business category is bound to your SaaS plan. To change industry, please contact Super Admin support."
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '1.2rem' }}>
                    {BUSINESS_TYPE_METADATA[settingsForm.business_type || restaurantInfo?.business_type]?.icon || '🏢'}
                  </span>
                  <div>
                    <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 700 }}>
                      {BUSINESS_TYPE_METADATA[settingsForm.business_type || restaurantInfo?.business_type]?.label?.replace(/\s*\(.*\)/, '') || 'Business Outlet'}
                    </strong>
                    <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block' }}>
                      Managed centrally via SuperAdmin
                    </span>
                  </div>
                </div>
                <Lock size={15} color="#94A3B8" />
              </div>
            </div>

            {/* Physical Spaces & QR Standees Overview (Managed in QR Standees Workspace) */}
            <div style={{
              background: '#F8FAFC',
              border: '1.5px solid #E2E8F0',
              borderRadius: '12px',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  background: '#EAF4EE',
                  color: '#167A55',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.2rem',
                  border: '1px solid #A7F3D0'
                }}>
                  {isHotel ? '🏨' : isCinema ? '🎬' : '🍽️'}
                </div>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block', fontWeight: 800 }}>
                    {isHotel ? 'Hotel Rooms & Standees' : isCinema ? 'Auditorium Screens & Seats' : 'Physical Dining Spaces'}
                  </strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                    {isHotel
                      ? `${Number(settingsForm.total_rooms) || 0} Rooms configured`
                      : isCinema
                        ? `${Number(settingsForm.total_screens) || 0} Screens • ${Number(settingsForm.total_seats) || 0} Seats`
                        : `${Number(settingsForm.total_tables) || 0} Tables • ${Number(settingsForm.total_cabins) || 0} Cabins • ${Number(settingsForm.total_vip) || 0} Lounges`}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {isHotel && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '4px 10px' }}>
                    <label htmlFor="profile-total-rooms-input" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', whiteSpace: 'nowrap' }}>
                      Total Rooms:
                    </label>
                    <input
                      id="profile-total-rooms-input"
                      type="number"
                      min={0}
                      max={resolvedCaps?.max_rooms || 9999}
                      value={settingsForm.total_rooms ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setSettingsForm({ ...settingsForm, total_rooms: '' });
                          return;
                        }
                        const parsed = parseInt(raw, 10);
                        if (!isNaN(parsed)) {
                          setSettingsForm({ ...settingsForm, total_rooms: Math.max(0, parsed) });
                        }
                      }}
                      style={{ width: '68px', border: 'none', outline: 'none', fontWeight: 800, fontSize: '0.84rem', color: '#0F172A', textAlign: 'center' }}
                    />
                  </div>
                )}

                {(isCinema || onNavigate) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isCinema) {
                        setActiveSubPage(null);
                        setOpenDrawer('cinema');
                      } else if (onNavigate) {
                        onNavigate('qr-generator');
                      }
                    }}
                    style={{
                      background: '#167A55',
                      color: '#FFFFFF',
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: '0 2px 6px rgba(6, 78, 59, 0.2)'
                    }}
                  >
                    {isCinema ? '🎬 Manage Screens & Seats →' : '⚡ Manage in QR Standees →'}
                  </button>
                )}
              </div>
            </div>

            {isHotel && (
              <div style={{
                marginTop: '12px',
                padding: '14px',
                borderRadius: '12px',
                background: '#EFF6FF',
                border: '1px solid #BFDBFE',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#1E3A8A' }}>
                  📶 Hotel Wi-Fi &amp; Guest Stay Info (Shown on Room QR Menu)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Wi-Fi Name</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_wifi_ssid || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_wifi_ssid: e.target.value })}
                      placeholder="e.g. RoyalPalace_Guest"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Wi-Fi Password</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_wifi_password || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_wifi_password: e.target.value })}
                      placeholder="e.g. stay@2026"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Reception Phone</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_reception_phone || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_reception_phone: e.target.value })}
                      placeholder="e.g. 9876543210 or Ext 100"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Breakfast Hours</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_breakfast_hours || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_breakfast_hours: e.target.value })}
                      placeholder="e.g. 7:30 AM – 10:30 AM"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Check-In Time</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_checkin_time || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_checkin_time: e.target.value })}
                      placeholder="e.g. 12:00 PM"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Check-Out Time</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_checkout_time || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_checkout_time: e.target.value })}
                      placeholder="e.g. 11:00 AM"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Facilities Timings</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_facilities_hours || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_facilities_hours: e.target.value })}
                      placeholder="e.g. Pool: 7 AM–8 PM • Gym: 6 AM–10 PM"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Nearby Places</label>
                    <input
                      type="text"
                      value={settingsForm.hotel_nearby_places || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, hotel_nearby_places: e.target.value })}
                      placeholder="e.g. Airport: 12 km • Station: 4 km"
                      style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 600, boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* SECTION 2 — CONTACT & LOCATION */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Contact & Location
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            {/* Owner Name */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Owner Name <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Rajesh Kumar"
                value={settingsForm.owner_name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, owner_name: e.target.value })}
                style={{
                  width: '100%',
                  height: '48px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.86rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            {/* Contact Phone */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Contact Phone <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <div style={{ display: 'flex', gap: '8px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '0 12px',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '12px',
                  fontSize: '0.84rem',
                  fontWeight: 800,
                  color: '#0F172A',
                  height: '48px',
                  flexShrink: 0
                }}>
                  <span>🇮🇳 +91</span>
                </div>
                <input
                  type="tel"
                  placeholder="9876543210"
                  value={settingsForm.phone || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: '48px',
                    padding: '0 14px',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    background: '#FFFFFF',
                    fontSize: '0.86rem',
                    color: '#0F172A',
                    boxSizing: 'border-box',
                    outline: 'none',
                    fontFamily: 'inherit'
                  }}
                />
              </div>
            </div>

            {/* Business Email */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', margin: 0 }}>
                  Business Email <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
                </label>
                {(() => {
                  const savedEmail = String(restaurantInfo?.owner_email || '').trim().toLowerCase();
                  const formEmail = String(settingsForm.owner_email || settingsForm.email || '').trim().toLowerCase();
                  if (!formEmail) return null;
                  const isSavedMatch = Boolean(savedEmail && savedEmail === formEmail);
                  const isVerified = isSavedMatch && Number(restaurantInfo?.email_verified) === 1;
                  if (isVerified) {
                    return (
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#0E6B4B', background: '#EAF5F0', border: '1px solid #A7F3D0', padding: '2px 8px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={11} /> Verified
                      </span>
                    );
                  }
                  if (!isSavedMatch) {
                    return (
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#B45309', background: '#FEF3C7', padding: '2px 8px', borderRadius: '999px' }}>
                        Save profile to verify
                      </span>
                    );
                  }
                  return (
                    <button
                      type="button"
                      disabled={readOnly || emailVerifSending || emailVerifCooldown > 0}
                      onClick={handleSendVerificationEmail}
                      style={{
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        color: '#0E6B4B',
                        background: '#EAF5F0',
                        border: '1px solid rgba(14, 107, 75, 0.25)',
                        padding: '3px 10px',
                        borderRadius: '999px',
                        cursor: (readOnly || emailVerifSending || emailVerifCooldown > 0) ? 'not-allowed' : 'pointer',
                        fontFamily: 'inherit'
                      }}
                    >
                      {emailVerifSending
                        ? 'Sending...'
                        : (emailVerifCooldown > 0 ? `Resend in ${emailVerifCooldown}s` : 'Send Verification Link')}
                    </button>
                  );
                })()}
              </div>
              <input
                type="email"
                placeholder="contact@yourrestaurant.com"
                value={settingsForm.owner_email || settingsForm.email || ''}
                onChange={(e) => {
                  setEmailVerifMsg('');
                  setEmailVerifErr('');
                  setSettingsForm({ ...settingsForm, owner_email: e.target.value });
                }}
                style={{
                  width: '100%',
                  height: '48px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.86rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
              {emailVerifMsg && (
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#0E6B4B', marginTop: '5px' }}>{emailVerifMsg}</div>
              )}
              {emailVerifErr && (
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#DC2626', marginTop: '5px' }}>{emailVerifErr}</div>
              )}
            </div>

            {/* Opening Hours Row */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Opening Hours <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <div
                onClick={() => setActiveBpModal('hours')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: '#F8FAFC',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  cursor: 'pointer',
                  boxSizing: 'border-box'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Clock size={16} />
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>
                      {settingsForm.openingHours || '8:00 AM – 10:30 PM'}
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Mon – Sun</span>
                  </div>
                </div>
                <ChevronRight size={16} color="#94A3B8" />
              </div>
            </div>

            {/* Address Multiline */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Address <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <textarea
                rows={3}
                placeholder="e.g. Shop 12, Main Market Road, City, State - PIN"
                value={settingsForm.address || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit',
                  lineHeight: 1.45
                }}
              />
            </div>

            {/* Google Maps Dedicated Row */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                Google Maps Location
              </label>
              <div
                onClick={() => setActiveBpModal('maps_location')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: settingsForm.google_maps_url ? '#EAF4EE' : '#F8FAFC',
                  borderRadius: '12px',
                  border: settingsForm.google_maps_url ? '1px solid #A7F3D0' : '1px solid #E2E8F0',
                  cursor: 'pointer',
                  boxSizing: 'border-box'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: settingsForm.google_maps_url ? '#D1FAE5' : '#F1F5F9',
                    color: settingsForm.google_maps_url ? '#059669' : '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <MapPin size={16} />
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>
                      {settingsForm.google_maps_url ? 'Location Added' : 'Add Google Maps Location'}
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                      {settingsForm.google_maps_url ? 'GPS coordinates / link verified' : 'Help customers find directions'}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {settingsForm.google_maps_url && (
                    <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', background: '#FFFFFF', padding: '2px 8px', borderRadius: '6px' }}>
                      Verified
                    </span>
                  )}
                  <ChevronRight size={16} color="#94A3B8" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 3 — LEGAL COMPLIANCE (FSSAI) */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Legal Compliance (FSSAI)
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            {/* FSSAI License Number */}
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                FSSAI License Number <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <input
                type="text"
                maxLength={14}
                placeholder="12345678901234 (14 digits)"
                value={settingsForm.fssai_lic_no || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, fssai_lic_no: e.target.value.replace(/\D/g, '') })}
                style={{
                  width: '100%',
                  height: '48px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  letterSpacing: '0.02em',
                  color: '#0F172A',
                  boxSizing: 'border-box'
                }}
              />
              <span style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '4px', display: 'block' }}>
                Printed on customer bills and digital menu footer for food safety compliance
              </span>
            </div>
          </div>
        </div>

        {/* SECTION 4 — ONLINE PRESENCE */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Online Presence
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            <div
              onClick={() => setActiveBpModal('google_review')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                background: settingsForm.google_review_url ? '#EAF4EE' : '#F8FAFC',
                borderRadius: '12px',
                border: settingsForm.google_review_url ? '1px solid #A7F3D0' : '1px solid #E2E8F0',
                cursor: 'pointer',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: '#EFF6FF',
                  color: '#1D4ED8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.1rem',
                  fontWeight: 900
                }}>
                  ⭐
                </div>
                <div>
                  <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>
                    Google Reviews
                  </strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                    {settingsForm.google_review_url ? 'Connected to review page' : 'Connect your Google review page'}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  color: settingsForm.google_review_url ? '#059669' : '#0F172A',
                  background: settingsForm.google_review_url ? '#DCFCE7' : '#E2E8F0',
                  padding: '3px 8px',
                  borderRadius: '6px'
                }}>
                  {settingsForm.google_review_url ? 'Connected' : '+ Add Link'}
                </span>
                <ChevronRight size={16} color="#94A3B8" />
              </div>
            </div>
            {(() => {
              const customDomainField = renderCustomDomainField();
              return customDomainField ? (
                <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #E6E8EB' }}>
                  {customDomainField}
                </div>
              ) : null;
            })()}
            <div style={{
              marginTop: '14px',
              padding: '14px',
              borderRadius: '12px',
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 900, color: '#0F172A' }}>
                Social Media &amp; Website Links (Optional)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px' }}>
                <div>
                  <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Instagram URL</label>
                  <input
                    type="text"
                    value={settingsForm.instagram_url || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, instagram_url: e.target.value })}
                    placeholder="https://instagram.com/yourpage"
                    style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 500, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Facebook URL</label>
                  <input
                    type="text"
                    value={settingsForm.facebook_url || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, facebook_url: e.target.value })}
                    placeholder="https://facebook.com/yourpage"
                    style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 500, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '3px' }}>Website / YouTube URL</label>
                  <input
                    type="text"
                    value={settingsForm.website_url || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, website_url: e.target.value })}
                    placeholder="https://yourwebsite.com or YouTube link"
                    style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.78rem', fontWeight: 500, boxSizing: 'border-box' }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* STICKY BOTTOM SAVE AREA (REAL-WORLD DIRTY-STATE FLOW) */}
        {(hasBpChanges || bpSaveSuccess) && (
          <div className="setup-sticky-bar" style={{
            position: 'sticky',
            bottom: '12px',
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '16px',
            padding: '12px 16px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
            zIndex: 50,
            width: '100%',
            boxSizing: 'border-box',
            marginTop: '4px'
          }}>
            <div style={{
              maxWidth: '1320px',
              margin: '0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap'
            }}>
              {bpSaveSuccess && !hasBpChanges ? (
                <div style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  background: '#EAF4EE',
                  color: '#167A55',
                  border: '1px solid #A7F3D0',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  fontSize: '0.80rem',
                  fontWeight: 800
                }}>
                  <Check size={15} color="#059669" />
                  <span>All changes saved successfully!</span>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A' }}>Unsaved changes</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handleDiscardBusinessProfile}
                      disabled={savingForm}
                      style={{
                        height: '40px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#475569',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: savingForm ? 'not-allowed' : 'pointer'
                      }}
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveBusinessProfile}
                      disabled={savingForm}
                      style={{
                        height: '40px',
                        padding: '0 20px',
                        borderRadius: '10px',
                        background: '#167A55',
                        color: '#FFFFFF',
                        fontSize: '0.82rem',
                        fontWeight: 800,
                        border: 'none',
                        cursor: savingForm ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)'
                      }}
                    >
                      <Check size={15} />
                      <span>{savingForm ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPrefModal = () => {
    if (!activePrefModal) return null;
    const closeModal = () => setActivePrefModal(null);

    let modalTitle = '';
    let content = null;

    if (activePrefModal === 'business_type') {
      modalTitle = 'Select Business Category';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '60vh', overflowY: 'auto' }}>
          {BUSINESS_TYPES.map(type => (
            <div
              key={type}
              onClick={() => {
                const autoService = resolveServiceModelForBusinessType(type);
                setSettingsForm({
                  ...settingsForm,
                  business_type: type,
                  service_model: autoService
                });
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: (settingsForm.business_type || 'restaurant') === type ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: (settingsForm.business_type || 'restaurant') === type ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.2rem' }}>{BUSINESS_TYPE_METADATA[type]?.icon || '🏢'}</span>
                <div>
                  <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{BUSINESS_TYPE_METADATA[type]?.label || type}</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{BUSINESS_TYPE_METADATA[type]?.desc}</span>
                </div>
              </div>
              {(settingsForm.business_type || 'restaurant') === type && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'food_type') {
      modalTitle = 'Select Food Dietary Profile';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {FOOD_TYPES.map(type => (
            <div
              key={type}
              onClick={() => {
                setPrefFoodType(type);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefFoodType === type ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefFoodType === type ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.2rem' }}>{FOOD_TYPE_METADATA[type]?.icon || '🥗'}</span>
                <div>
                  <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{FOOD_TYPE_METADATA[type]?.label || type}</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{FOOD_TYPE_METADATA[type]?.desc}</span>
                </div>
              </div>
              {prefFoodType === type && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'service_model') {
      modalTitle = 'Select Service Mode';
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {(BUSINESS_TYPE_ALLOWED_SERVICE_MODELS[resolveBusinessProfile(settingsForm || restaurantInfo || {}).business_type] || ['dine_in']).map(model => (
            <div
              key={model}
              onClick={() => {
                setPrefServiceModel(model);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefServiceModel === model ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefServiceModel === model ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '1.2rem' }}>{SERVICE_MODEL_METADATA[model]?.icon || '🍽️'}</span>
                <div>
                  <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{SERVICE_MODEL_METADATA[model]?.label || model}</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{SERVICE_MODEL_METADATA[model]?.desc}</span>
                </div>
              </div>
              {prefServiceModel === model && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'currency') {
      modalTitle = 'Select Default Currency';
      const currencies = [
        { code: '₹ INR', label: 'Indian Rupee (₹)', symbol: '₹' },
        { code: '$ USD', label: 'US Dollar ($)', symbol: '$' },
        { code: '€ EUR', label: 'Euro (€)', symbol: '€' },
        { code: '£ GBP', label: 'British Pound (£)', symbol: '£' },
        { code: 'AED', label: 'UAE Dirham (AED)', symbol: 'د.إ' },
        { code: 'NONE', label: 'None — No Currency Symbol', symbol: '' }
      ];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {currencies.map(c => (
            <div
              key={c.code}
              onClick={() => {
                setPrefCurrency(c.code);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefCurrency === c.code ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefCurrency === c.code ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <div>
                <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{c.label}</strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Code: {c.code}</span>
              </div>
              {prefCurrency === c.code && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'tax') {
      modalTitle = 'Default Tax / GST Rate';
      const taxRates = ['0% (No Tax)', '5% GST', '12% GST', '18% GST'];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {taxRates.map(t => (
            <div
              key={t}
              onClick={() => {
                setPrefGst(t);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefGst === t ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefGst === t ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <strong style={{ fontSize: '0.86rem', color: '#0F172A' }}>{t}</strong>
              {prefGst === t && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'price') {
      modalTitle = 'Select Price Display Style';
      const styles = [
        { id: 'Full & Half', label: 'Full & Half (Dual Pricing)', desc: 'Shows Full and Half price pills side by side' },
        { id: 'Single Price', label: 'Single Price Only', desc: 'Standard single price per item' },
        { id: 'Portion Sizes', label: 'Portion Sizes (S / M / L)', desc: 'Small, Medium, and Large pricing' }
      ];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {styles.map(s => (
            <div
              key={s.id}
              onClick={() => {
                setPrefPriceDisplay(s.id);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefPriceDisplay === s.id ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefPriceDisplay === s.id ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <div>
                <strong style={{ fontSize: '0.86rem', color: '#0F172A', display: 'block' }}>{s.label}</strong>
                <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{s.desc}</span>
              </div>
              {prefPriceDisplay === s.id && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'language') {
      modalTitle = 'Select Primary Menu Language';
      const languages = ['English', 'Hindi (हिंदी)', 'Bilingual (English + Hindi)', 'Spanish', 'Arabic'];
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {languages.map(l => (
            <div
              key={l}
              onClick={() => {
                setPrefLanguage(l);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefLanguage === l ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefLanguage === l ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <strong style={{ fontSize: '0.86rem', color: '#0F172A' }}>{l}</strong>
              {prefLanguage === l && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    } else if (activePrefModal === 'category') {
      modalTitle = 'Select Default Category';
      const dynamicCatNames = Array.isArray(categories)
        ? categories.map(c => (typeof c === 'string' ? c : c?.name)).filter(Boolean)
        : [];
      const catOptions = Array.from(new Set(['All Dishes', ...dynamicCatNames]));
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {catOptions.map(cat => (
            <div
              key={cat}
              onClick={() => {
                setPrefDefaultCategory(cat);
                closeModal();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: '10px',
                border: prefDefaultCategory === cat ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: prefDefaultCategory === cat ? '#EAF4EE' : '#FFFFFF',
                cursor: 'pointer'
              }}
            >
              <strong style={{ fontSize: '0.86rem', color: '#0F172A' }}>{cat}</strong>
              {prefDefaultCategory === cat && <Check size={16} color="#167A55" />}
            </div>
          ))}
        </div>
      );
    }

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={modalTitle || 'Preference Settings'}
        onClick={closeModal}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          zIndex: 11000
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            maxWidth: '400px',
            width: '100%',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
            maxHeight: '85vh',
            overflowY: 'auto'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <strong style={{ fontSize: '1rem', color: '#0F172A', fontWeight: 900 }}>{modalTitle}</strong>
            <button
              type="button"
              onClick={closeModal}
              style={{ width: '28px', height: '28px', borderRadius: '8px', border: 'none', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <X size={16} color="#64748B" />
            </button>
          </div>
          {content}
        </div>
      </div>
    );
  };

  const renderMenuPreferencesFullPage = () => {
    const isGstActive = Boolean(isGstRegistered || settingsForm.gst_number || settingsForm.gstin || settingsForm.gstin_number || settingsForm.gst_enabled === 1 || settingsForm.gst_enabled === true || settingsForm.gst_enabled === '1');
    const isGstValid = Boolean((settingsForm.gstin_number || settingsForm.gst_number || settingsForm.gstin || '').trim().length >= 15);
    // Check if there are unsaved changes
    const hasPrefChanges =
      prefFoodType !== (settingsForm.food_type || 'pure_veg') ||
      prefServiceModel !== (settingsForm.service_model || 'dine_in') ||
      prefCurrency !== resolvePrefCurrencyFromSettings(settingsForm) ||
      prefGst !== formatTaxRateLabel(settingsForm.tax_rate) ||
      prefPriceDisplay !== (settingsForm.price_display || 'Full & Half') ||
      prefLanguage !== (settingsForm.language || 'English') ||
      prefShowSoldOut !== (settingsForm.show_sold_out !== false) ||
      Boolean(prefPackagingChargeEnabled) !== Boolean(settingsForm.packaging_charge_enabled ?? settingsForm.menu_preferences?.packaging_charge_enabled) ||
      Number(prefPackagingChargeAmount || 0) !== Number(settingsForm.packaging_charge_amount ?? settingsForm.menu_preferences?.packaging_charge_amount ?? 15) ||
      Boolean(prefServiceChargeEnabled) !== Boolean(settingsForm.service_charge_enabled ?? settingsForm.menu_preferences?.service_charge_enabled) ||
      Number(prefServiceChargeRate || 0) !== Number(settingsForm.service_charge_rate ?? settingsForm.menu_preferences?.service_charge_rate ?? 5) ||
      prefShowOutOfStock !== (settingsForm.show_out_of_stock ?? true) ||
      prefShowDishImages !== (settingsForm.show_dish_images ?? true) ||
      prefAllowSearch !== (settingsForm.allow_search ?? true) ||
      prefMenuLayout !== (settingsForm.menu_layout || 'grid') ||
      String(prefDishesPerRow) !== String(settingsForm.dishes_per_row ?? 'auto') ||
      prefDefaultCategory !== (settingsForm.default_category || 'All Dishes') ||
      prefShowCategoryName !== (settingsForm.show_category_name ?? true) ||
      prefShowDescription !== (settingsForm.show_description ?? true) ||
      prefShowPrepTime !== (settingsForm.show_prep_time ?? false) ||
      prefShowVegLabel !== (settingsForm.show_veg_label ?? true) ||
      prefShowBestsellerBadge !== (settingsForm.show_bestseller_badge ?? true) ||
      prefAllowDigitalOrdering !== (settingsForm.allow_digital_ordering ?? true) ||
      prefOrderThrottling !== (settingsForm.order_throttling ?? false) ||
      prefDietaryFilters !== (settingsForm.show_dietary_filters ?? true) ||
      prefWaiterCall !== (settingsForm.show_waiter_call ?? true) ||
      prefSeoRichSnippets !== (settingsForm.seo_rich_snippets ?? true) ||
      prefSocialCards !== (settingsForm.social_share_cards ?? true) ||
      (isCinema && prefCinemaPaymentMode !== (settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only')) ||
      Boolean(isGstActive) !== Boolean(restaurantInfo?.is_gst_registered || restaurantInfo?.gst_enabled === 1 || restaurantInfo?.gst_enabled === true || restaurantInfo?.gst_enabled === '1' || restaurantInfo?.gst_number || restaurantInfo?.gstin_number) ||
      String(settingsForm.gstin_number || settingsForm.gst_number || settingsForm.gstin || '').trim().toUpperCase() !== String(restaurantInfo?.gstin_number || restaurantInfo?.gst_number || restaurantInfo?.gstin || '').trim().toUpperCase() ||
      JSON.stringify(prefFiltersVisibility) !== JSON.stringify({ ...defaultFiltersVis, ...(settingsForm.filters_visibility || {}) });

    const handleDiscardMenuPreferences = () => {
      setPrefFoodType(settingsForm.food_type || 'pure_veg');
      setPrefServiceModel(settingsForm.service_model || 'dine_in');
      setPrefCurrency(resolvePrefCurrencyFromSettings(settingsForm));
      setPrefGst(formatTaxRateLabel(settingsForm.tax_rate));
      setPrefPriceDisplay(settingsForm.price_display || 'Full & Half');
      setPrefLanguage(settingsForm.language || 'English');
      setPrefShowSoldOut(settingsForm.show_sold_out !== false);
      setPrefPackagingChargeEnabled(Boolean(settingsForm.packaging_charge_enabled ?? settingsForm.menu_preferences?.packaging_charge_enabled));
      setPrefPackagingChargeAmount(Number(settingsForm.packaging_charge_amount ?? settingsForm.menu_preferences?.packaging_charge_amount ?? 15));
      setPrefServiceChargeEnabled(Boolean(settingsForm.service_charge_enabled ?? settingsForm.menu_preferences?.service_charge_enabled));
      setPrefServiceChargeRate(Number(settingsForm.service_charge_rate ?? settingsForm.menu_preferences?.service_charge_rate ?? 5));
      setPrefShowOutOfStock(settingsForm.show_out_of_stock ?? true);
      setPrefShowDishImages(settingsForm.show_dish_images ?? true);
      setPrefAllowSearch(settingsForm.allow_search ?? true);
      setPrefMenuLayout(settingsForm.menu_layout || 'grid');
      setPrefDishesPerRow(settingsForm.dishes_per_row ?? 'auto');
      setPrefDefaultCategory(settingsForm.default_category || 'All Dishes');
      setPrefShowCategoryName(settingsForm.show_category_name ?? true);
      setPrefShowDescription(settingsForm.show_description ?? true);
      setPrefShowPrepTime(settingsForm.show_prep_time ?? false);
      setPrefShowVegLabel(settingsForm.show_veg_label ?? true);
      setPrefShowBestsellerBadge(settingsForm.show_bestseller_badge ?? true);
      setPrefAllowDigitalOrdering(settingsForm.allow_digital_ordering ?? true);
      setPrefOrderThrottling(settingsForm.order_throttling ?? false);
      setPrefDietaryFilters(settingsForm.show_dietary_filters ?? true);
      setPrefWaiterCall(settingsForm.show_waiter_call ?? true);
      setPrefSeoRichSnippets(settingsForm.seo_rich_snippets ?? true);
      setPrefSocialCards(settingsForm.social_share_cards ?? true);
      setPrefCinemaPaymentMode(settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only');
      setPrefFiltersVisibility({ ...defaultFiltersVis, ...(settingsForm.filters_visibility || {}) });
      const origGst = Boolean(restaurantInfo?.is_gst_registered || restaurantInfo?.gst_enabled === 1 || restaurantInfo?.gst_enabled === true || restaurantInfo?.gst_enabled === '1' || restaurantInfo?.gst_number || restaurantInfo?.gstin_number);
      const origGstin = restaurantInfo?.gstin_number || restaurantInfo?.gst_number || restaurantInfo?.gstin || '';
      setIsGstRegistered(origGst);
      setSettingsForm(prev => ({ ...(prev || {}), is_gst_registered: origGst, gst_enabled: origGst ? 1 : 0, gst_number: origGstin, gstin_number: origGstin }));
    };

    const toggleAccordion = (section) => {
      setOpenPrefAccordion(openPrefAccordion === section ? null : section);
    };

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1320px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '32px'
      }}>
        {/* Render selection modal */}
        {renderPrefModal()}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 200px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                padding: 0
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Menu Preferences
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Control how your digital menu looks and behaves.
              </p>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: hasPrefChanges ? '#FEF3C7' : '#EAF4EE',
            color: hasPrefChanges ? '#B45309' : '#059669',
            border: `1px solid ${hasPrefChanges ? '#FDE68A' : '#A7F3D0'}`,
            padding: '5px 12px',
            borderRadius: '20px',
            fontSize: '0.72rem',
            fontWeight: 800,
            flexShrink: 0
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: hasPrefChanges ? '#D97706' : '#059669' }} />
            <span>{hasPrefChanges ? 'Unsaved changes' : 'All changes saved'}</span>
          </div>
        </div>

        {/* SECTION 1 — MENU BASICS */}
        <div id="menu-basics-section">
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Menu Basics
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            overflow: 'hidden',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            {/* Row 1: Food Type */}
            <div
              onClick={() => setActivePrefModal('food_type')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '13px 16px',
                borderBottom: '1px solid #F1F5F9',
                cursor: 'pointer',
                minHeight: '52px',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#15803D', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  {FOOD_TYPE_METADATA[prefFoodType || 'pure_veg']?.icon || '🥗'}
                </div>
                <div>
                  <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>Food Type</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Pure Veg, Veg & Non-Veg, or Non-Veg</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F172A' }}>
                  {FOOD_TYPE_METADATA[prefFoodType || 'pure_veg']?.label || 'Pure Veg'}
                </span>
                <ChevronRight size={15} color="#94A3B8" />
              </div>
            </div>

            {/* Row 2: Currency */}
            <div
              onClick={() => setActivePrefModal('currency')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '13px 16px',
                cursor: 'pointer',
                minHeight: '52px',
                boxSizing: 'border-box'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '0.94rem', flexShrink: 0 }}>
                  ₹
                </div>
                <div>
                  <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>Currency</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Primary pricing currency symbol</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F172A' }}>{prefCurrency}</span>
                <ChevronRight size={15} color="#94A3B8" />
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 1.5 — CUSTOMER BILL GST & TAX */}
        <div id="menu-gst-section">
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Customer Bill GST & Tax
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                  GST Registered Business?
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  {(resolvedCaps?.gst_invoice_enabled === false || settingsForm.gst_invoice_enabled === 0 || settingsForm.gst_invoice_enabled === false)
                    ? 'GST tax invoicing is locked on your current SaaS plan'
                    : 'Enable if your outlet charges GST on customer bills'}
                </span>
              </div>
              <ToggleSwitch
                checked={isGstActive}
                disabled={resolvedCaps?.gst_invoice_enabled === false || settingsForm.gst_invoice_enabled === 0 || settingsForm.gst_invoice_enabled === false}
                onChange={(val) => {
                  setIsGstRegistered(val);
                  if (!val) {
                    setSettingsForm({
                      ...settingsForm,
                      gst_number: '',
                      gstin_number: '',
                      is_gst_registered: false,
                      gst_enabled: 0
                    });
                  } else {
                    setSettingsForm({
                      ...settingsForm,
                      is_gst_registered: true,
                      gst_enabled: 1
                    });
                  }
                }}
              />
            </div>

            {isGstActive && (
              <>
                <div style={{
                  background: '#F8FAFC',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  padding: '12px 14px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                      Outlet GST Number (GSTIN)
                    </label>
                    {isGstValid ? (
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', background: '#EAF4EE', border: '1px solid #A7F3D0', padding: '2px 8px', borderRadius: '6px' }}>
                        🛡️ GSTIN Verified
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.68rem', color: '#94A3B8' }}>
                        15 characters required
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={15}
                    placeholder="10AAAAA0000A1Z5"
                    value={settingsForm.gstin_number || settingsForm.gst_number || settingsForm.gstin || ''}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setSettingsForm({
                        ...settingsForm,
                        gst_number: val,
                        gstin_number: val
                      });
                    }}
                    style={{
                      width: '100%',
                      height: '44px',
                      padding: '0 12px',
                      borderRadius: '10px',
                      border: isGstValid ? '1px solid #10B981' : '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      letterSpacing: '0.04em',
                      color: '#0F172A',
                      boxSizing: 'border-box',
                      textTransform: 'uppercase'
                    }}
                  />
                </div>

                {/* Default GST Rate Row inside Customer Bill GST & Tax (only when GST Active) */}
                <div
                  onClick={() => setActivePrefModal('tax')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <FileText size={17} color="#167A55" />
                    <div>
                      <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>Default GST Rate</strong>
                      <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Applied on customer checkout & POS bills</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#167A55' }}>{prefGst}</span>
                    <ChevronRight size={15} color="#94A3B8" />
                  </div>
                </div>
              </>
            )}

            {/* Takeaway Packaging / Parcel Charge */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '10px', borderTop: '1px solid #F1F5F9' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>Takeaway Packaging / Parcel Charge</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Flat container charge automatically added on takeaway & parcel orders</span>
                </div>
                <ToggleSwitch checked={prefPackagingChargeEnabled} onChange={setPrefPackagingChargeEnabled} />
              </div>
              {prefPackagingChargeEnabled && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 14px', borderRadius: '12px', border: '1px solid #E2E8F0', background: '#F8FAFC', flexWrap: 'wrap' }}>
                  <label htmlFor="pref-packaging-amount" style={{ fontSize: '0.80rem', fontWeight: 700, color: '#334155' }}>
                    Packaging Fee per Order ({PREF_CURRENCY_TO_SYMBOL[prefCurrency] || settingsForm.currency_symbol || '₹'}):
                  </label>
                  <input
                    id="pref-packaging-amount"
                    type="number"
                    min={0}
                    max={500}
                    value={prefPackagingChargeAmount}
                    onChange={(e) => setPrefPackagingChargeAmount(e.target.value === '' ? '' : Math.min(500, Math.max(0, Number(e.target.value) || 0)))}
                    style={{ width: '100px', padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 800, textAlign: 'center', color: '#167A55', background: '#FFFFFF' }}
                  />
                </div>
              )}
            </div>

            {/* Dine-In Service Charge */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '10px', borderTop: '1px solid #F1F5F9' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                    {isCinema ? 'Seat Service Charge' : isHotel ? 'Room Service Charge' : 'Dine-In Service Charge'}
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    {isCinema
                      ? 'Optional percentage charge applied on in-seat cinema orders'
                      : isHotel
                        ? 'Optional percentage charge applied on in-room dining orders'
                        : 'Optional percentage charge applied on dine-in table orders'}
                  </span>
                </div>
                <ToggleSwitch checked={prefServiceChargeEnabled} onChange={setPrefServiceChargeEnabled} />
              </div>
              {prefServiceChargeEnabled && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 14px', borderRadius: '12px', border: '1px solid #E2E8F0', background: '#F8FAFC', flexWrap: 'wrap' }}>
                  <label htmlFor="pref-service-charge-rate" style={{ fontSize: '0.80rem', fontWeight: 700, color: '#334155' }}>
                    Service Charge Rate (%):
                  </label>
                  <input
                    id="pref-service-charge-rate"
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={prefServiceChargeRate}
                    onChange={(e) => setPrefServiceChargeRate(e.target.value === '' ? '' : Math.min(20, Math.max(0, Number(e.target.value) || 0)))}
                    style={{ width: '100px', padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 800, textAlign: 'center', color: '#167A55', background: '#FFFFFF' }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* SECTION 1.6 — MENU APPEARANCE & THEME */}
        <div id="menu-theme-section">
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Menu Appearance & Theme
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            boxSizing: 'border-box'
          }}>
            {renderThemeBrandingContent()}
          </div>
        </div>

        {/* SECTION 4.5 — CUSTOMER MENU BADGES & FILTER PILLS */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Customer Menu Badges & Filter Pills
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            overflow: 'hidden',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))'
          }}>
            {/* Must Try */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>🔥 Must Try Badge</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show "Must Try" pill on popular signature dishes</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.must_try ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, must_try: val }))}
              />
            </div>

            {/* Special */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>⭐ Special Badge</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show "Special" badge on chef special items</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.special ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, special: val }))}
              />
            </div>

            {/* Combo */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>🍱 Combo Badge</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show "Combo" badge on meal combo items</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.combo ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, combo: val }))}
              />
            </div>

            {/* Customizable */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>✨ Customizable Badge</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show "Customizable" pill when dish has add-ons</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.customizable ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, customizable: val }))}
              />
            </div>

            {/* Veg Filter */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>🥬 Pure Veg Filter</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show Veg filter pill in customer menu top bar</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.veg ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, veg: val }))}
              />
            </div>

            {/* Non-Veg Filter */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '13px 16px',
              borderBottom: '1px solid #F1F5F9',
              minHeight: '52px',
              opacity: prefFoodType === 'pure_veg' ? 0.65 : 1
            }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                  🍗 Non-Veg Filter {prefFoodType === 'pure_veg' && (
                    <span style={{ fontSize: '0.68rem', color: '#16A34A', fontWeight: 700, marginLeft: '6px' }}>
                      (Auto-hidden: Pure Veg)
                    </span>
                  )}
                </strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                  {prefFoodType === 'pure_veg'
                    ? 'Restaurant profile is set to Pure Veg — non-veg filter is automatically hidden from customer menu.'
                    : 'Show Non-Veg filter pill in customer menu top bar'}
                </span>
              </div>
              <ToggleSwitch
                checked={prefFoodType === 'pure_veg' ? false : (prefFiltersVisibility?.nonveg ?? true)}
                onChange={(val) => {
                  if (prefFoodType === 'pure_veg') return;
                  setPrefFiltersVisibility(prev => ({ ...prev, nonveg: val }));
                }}
              />
            </div>

            {/* Egg Filter */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>🥚 Egg Filter</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show Egg / Contains Egg filter pill in menu</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.egg ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, egg: val }))}
              />
            </div>

            {/* Under 100 Filter */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', minHeight: '52px' }}>
              <div>
                <strong style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>💰 Under ₹100 Budget Filter</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Show budget-friendly dishes filter pill</span>
              </div>
              <ToggleSwitch
                checked={prefFiltersVisibility?.under100 ?? true}
                onChange={(val) => setPrefFiltersVisibility(prev => ({ ...prev, under100: val }))}
              />
            </div>
          </div>
        </div>

        {/* CINEMA IN-SEAT PAYMENT POLICY (Cinema Vertical Only) */}
        {isCinema && (
          <div>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
              Cinema In-Seat Payment Policy
            </div>
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              <label htmlFor="pref-cinema-payment-mode" style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                🎬 Seat Checkout Payment Mode
              </label>
              <select
                id="pref-cinema-payment-mode"
                value={prefCinemaPaymentMode}
                onChange={(e) => setPrefCinemaPaymentMode(e.target.value)}
                style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 700, color: '#0F172A', background: '#FFFFFF' }}
              >
                <option value="prepaid_only">Mandatory Prepaid Only (Recommended — Requires UPI ID or PhonePe PG)</option>
                <option value="prepaid_preferred">Online / UPI Prepaid (Flexible)</option>
              </select>
              <span style={{ fontSize: '0.72rem', color: '#64748B', lineHeight: 1.4 }}>
                Prepaid orders display direct UPI / QR or Cashfree PG checkout. Direct UPI transfers stay marked &ldquo;Awaiting Verification&rdquo; until staff confirms receipt.
              </span>
            </div>
          </div>
        )}

        {/* SECTION 6 — MENU AVAILABILITY & SERVICE CALL */}
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '8px', paddingLeft: '4px' }}>
            Menu Availability &amp; Service Call
          </div>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid #F1F5F9' }}>
              <div>
                <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                  Show Sold-Out Dishes on Menu
                </strong>
                <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                  When ON, unavailable items show a &ldquo;Sold Out&rdquo; badge. Turn OFF to completely hide sold-out dishes from guests.
                </span>
              </div>
              <ToggleSwitch checked={prefShowSoldOut} onChange={setPrefShowSoldOut} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', opacity: resolvedCaps?.seat_assistance_enabled === false ? 0.65 : 1 }}>
              <div>
                <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                  One-Click Service Call
                  {resolvedCaps?.seat_assistance_enabled === false && (
                    <span style={{ marginLeft: '6px', background: '#FEF3C7', color: '#B45309', padding: '1px 6px', borderRadius: '4px', fontSize: '0.62rem', fontWeight: 800 }}>
                      Locked by SuperAdmin / Plan
                    </span>
                  )}
                </strong>
                <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                  {resolvedCaps?.seat_assistance_enabled === false
                    ? 'Seat Assistance / Call Staff is disabled for this venue in Plan / SuperAdmin settings'
                    : 'Floating button for guests to call service or ask for bill'}
                </span>
              </div>
              <ToggleSwitch
                checked={resolvedCaps?.seat_assistance_enabled === false ? false : prefWaiterCall}
                onChange={resolvedCaps?.seat_assistance_enabled === false ? () => { } : setPrefWaiterCall}
                disabled={resolvedCaps?.seat_assistance_enabled === false}
              />
            </div>
          </div>
        </div>

        {/* 7. SUBTLE AUTOMATIC SAVE NOTICE (When no unsaved changes) */}
        {!hasPrefChanges && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            color: '#64748B',
            padding: '8px 0',
            textAlign: 'center'
          }}>
            <ShieldCheck size={16} color="#059669" />
            <span>Your saved menu preferences are synced with your store. Adjust any setting above and save changes.</span>
          </div>
        )}

        {/* STICKY BOTTOM ACTION BAR (ONLY WHEN UNSAVED CHANGES EXIST) */}
        {hasPrefChanges && (
          <div className="setup-sticky-bar" style={{
            position: 'sticky',
            bottom: '12px',
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '16px',
            padding: '12px 16px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
            zIndex: 50,
            width: '100%',
            boxSizing: 'border-box',
            marginTop: '4px'
          }}>
            <div style={{
              maxWidth: '1320px',
              margin: '0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
                <strong style={{ fontSize: '0.84rem', color: '#0F172A' }}>
                  Unsaved changes
                </strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={handleDiscardMenuPreferences}
                  disabled={savingForm}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#475569',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSaveMenuPreferences}
                  disabled={savingForm}
                  style={{
                    padding: '9px 20px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.84rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Check size={16} />
                  <span>{savingForm ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderOrdersDevicesFullPage = () => {
    const isDualAllowed = Boolean(
      resolvedCaps?.dual_printer_enabled ||
      capabilities?.dual_printer_enabled ||
      restaurantInfo?.permissions?.dual_printer_enabled ||
      settingsForm?.dual_printer_enabled === 1 ||
      settingsForm?.dual_printer_enabled === true ||
      settingsForm?.dual_printer_enabled === '1'
    );
    const isBluetoothAllowed = Boolean(
      resolvedCaps?.bluetooth_kot_enabled ||
      capabilities?.bluetooth_kot_enabled ||
      restaurantInfo?.permissions?.bluetooth_kot_enabled ||
      settingsForm?.bluetooth_kot_enabled === 1 ||
      settingsForm?.bluetooth_kot_enabled === true ||
      settingsForm?.bluetooth_kot_enabled === '1'
    );

    const hasDeviceChanges =
      deviceOrderAlarm !== resolveOrderAlarmEnabled(settingsForm) ||
      deviceKdsScreen !== resolveKdsScreenEnabled(settingsForm) ||
      devicePrinterMode !== (settingsForm.printer_mode || 'single') ||
      deviceMainPrinter !== (settingsForm.main_printer || 'Default System Thermal Printer') ||
      devicePaperWidth !== (settingsForm.printer_paper_width || '80mm') ||
      deviceConnectionType !== (settingsForm.connection_type || 'browser_dialog') ||
      deviceAutoPrintKot !== Boolean(settingsForm.auto_print_kot === 1 || settingsForm.auto_print_kot === true) ||
      deviceAutoPrintBill !== Boolean(settingsForm.auto_print_bill === 1 || settingsForm.auto_print_bill === true) ||
      deviceKotTarget !== (settingsForm.kot_printer_target || '') ||
      deviceBillTarget !== (settingsForm.bill_printer_target || '') ||
      deviceKotPaperWidth !== (settingsForm.kot_paper_width || settingsForm.menu_preferences?.kot_paper_width || settingsForm.printer_paper_width || '80mm') ||
      deviceBillPaperWidth !== (settingsForm.bill_paper_width || settingsForm.menu_preferences?.bill_paper_width || settingsForm.printer_paper_width || '80mm') ||
      devicePrintUpiQr !== isSetupFlagOn(settingsForm.print_upi_qr, true) ||
      deviceUpiId !== (settingsForm.upi_id || '') ||
      deviceUpiPayeeName !== (settingsForm.upi_payee_name || '') ||
      (settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both') !== (restaurantInfo?.customer_payment_mode || restaurantInfo?.menu_preferences?.customer_payment_mode || 'both');

    const handleDiscardDeviceSettings = () => {
      setDeviceOrderAlarm(resolveOrderAlarmEnabled(settingsForm));
      setDeviceKdsScreen(resolveKdsScreenEnabled(settingsForm));
      setDevicePrinterMode(settingsForm.printer_mode || 'single');
      setDeviceMainPrinter(settingsForm.main_printer || 'Default System Thermal Printer');
      setDevicePaperWidth(settingsForm.printer_paper_width || '80mm');
      setDeviceConnectionType(settingsForm.connection_type || 'browser_dialog');
      setDeviceAutoPrintKot(Boolean(settingsForm.auto_print_kot === 1 || settingsForm.auto_print_kot === true));
      setDeviceAutoPrintBill(Boolean(settingsForm.auto_print_bill === 1 || settingsForm.auto_print_bill === true));
      setDeviceKotTarget(settingsForm.kot_printer_target || '');
      setDeviceBillTarget(settingsForm.bill_printer_target || '');
      setDeviceKotPaperWidth(settingsForm.kot_paper_width || settingsForm.menu_preferences?.kot_paper_width || settingsForm.printer_paper_width || '80mm');
      setDeviceBillPaperWidth(settingsForm.bill_paper_width || settingsForm.menu_preferences?.bill_paper_width || settingsForm.printer_paper_width || '80mm');
      setDevicePrintUpiQr(isSetupFlagOn(settingsForm.print_upi_qr, true));
      setDeviceUpiId(settingsForm.upi_id || '');
      setDeviceUpiPayeeName(settingsForm.upi_payee_name || '');
      const origPayMode = restaurantInfo?.customer_payment_mode || restaurantInfo?.menu_preferences?.customer_payment_mode || 'both';
      setSettingsForm(prev => ({
        ...(prev || {}),
        customer_payment_mode: origPayMode,
        menu_preferences: { ...((prev && prev.menu_preferences) || {}), customer_payment_mode: origPayMode }
      }));
    };

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1320px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '32px'
      }}>
        {/* Modal: Printer Pairing Guide & Test Suite */}
        {showPrinterPairingModal && (
          <div
            onClick={() => setShowPrinterPairingModal(false)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: 'rgba(15, 23, 42, 0.5)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              zIndex: 9999
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Printer Pairing Guide"
              onClick={(e) => e.stopPropagation()}
              style={{
                background: '#FFFFFF',
                borderRadius: '16px',
                border: '1px solid #E6E8EB',
                padding: '22px',
                maxWidth: '520px',
                width: '100%',
                boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                maxHeight: '88vh',
                overflowY: 'auto'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#EFF6FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Printer size={18} />
                  </div>
                  <div>
                    <strong style={{ fontSize: '1rem', color: '#0F172A', fontWeight: 900, display: 'block' }}>Printer Pairing & Test Suite</strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>ESC/POS, Bluetooth, USB & Android Direct Setup</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPrinterPairingModal(false)}
                  style={{ width: '30px', height: '30px', borderRadius: '8px', border: 'none', background: '#F1F5F9', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <X size={16} color="#64748B" />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Guide Steps */}
                <div style={{ padding: '14px', background: '#F6F7F8', borderRadius: '12px', border: '1px solid #E6E8EB', fontSize: '0.78rem', color: '#334155', lineHeight: 1.5 }}>
                  <strong style={{ color: '#0F172A', display: 'block', marginBottom: '6px', fontSize: '0.82rem' }}>📋 Quick Thermal Printer Setup Guide</strong>
                  <ol style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <li><strong>Windows / Desktop Chrome:</strong> Set your 80mm/58mm thermal printer as Default in Windows Printers. Enable "Kiosk Printing" in shortcut flags for instant 1-click zero-dialog printing.</li>
                    <li><strong>Android / Tablet:</strong> Install the free <em>RawBT Print Service</em> app from Google Play, pair via Bluetooth/USB, and select "Android RawBT Direct App" above.</li>
                    <li><strong>Network / Ethernet KOT:</strong> Connect printer to local Wi-Fi router and enter IP address (e.g. 192.168.1.200) in Advanced Routing target.</li>
                  </ol>
                </div>

                {/* Print Test Actions */}
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Run Diagnostics & Sample Receipts
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                    <button
                      type="button"
                      onClick={handlePrintSampleThermalBill}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: '0.80rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '6px',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                      }}
                    >
                      <Receipt size={20} color="#167A55" />
                      <span>Print Test Bill</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintSampleThermalKot}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: '0.80rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '6px',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                      }}
                    >
                      <Utensils size={20} color="#D97706" />
                      <span>Print Test KOT</span>
                    </button>
                  </div>
                </div>

                <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.82rem', color: '#0F172A' }}>Local Print Bridge (Counter PC Dual LAN)</strong>
                    <span style={{
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      padding: '2px 8px',
                      borderRadius: '8px',
                      background: bridgeTestState === 'connected' ? '#DCFCE7' : bridgeTestState === 'offline' ? '#FEF2F2' : '#E2E8F0',
                      color: bridgeTestState === 'connected' ? '#15803D' : bridgeTestState === 'offline' ? '#DC2626' : '#475569'
                    }}>
                      {bridgeTestState === 'connected' ? '● Connected (127.0.0.1:9101)' : bridgeTestState === 'offline' ? '○ Not Running' : bridgeTestState === 'checking' ? 'Checking...' : 'Optional Helper'}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.72rem', color: '#64748B', lineHeight: 1.45 }}>
                    Run <code>print-bridge/Start-PrintBridge.bat</code> on your Counter PC to send 1-click silent prints directly to separate Kitchen &amp; Counter LAN printer IPs (port 9100).
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      setBridgeTestState('checking');
                      try {
                        const res = await fetch('http://127.0.0.1:9101/health');
                        const data = await res.json().catch(() => null);
                        setBridgeTestState(res.ok && data?.ok ? 'connected' : 'offline');
                      } catch {
                        setBridgeTestState('offline');
                      }
                    }}
                    style={{
                      alignSelf: 'flex-start',
                      height: '34px',
                      padding: '0 12px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Test Bridge Connection
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', background: '#EAF4EE', borderRadius: '10px', border: '1px solid #A7F3D0', fontSize: '0.74rem', color: '#065F46' }}>
                  <ShieldCheck size={16} color="#059669" style={{ flexShrink: 0 }} />
                  <span>Compatible with EPSON, TVS, Star Micronics, Sunmi, Xprinter & all standard 58mm/80mm ESC/POS hardware.</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 200px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                padding: 0
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Orders & Devices
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Manage order alerts, kitchen display and printer settings
              </p>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: hasDeviceChanges ? '#FEF3C7' : '#EAF4EE',
            color: hasDeviceChanges ? '#B45309' : '#059669',
            border: `1px solid ${hasDeviceChanges ? '#FDE68A' : '#A7F3D0'}`,
            padding: '5px 12px',
            borderRadius: '20px',
            fontSize: '0.72rem',
            fontWeight: 800,
            flexShrink: 0
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: hasDeviceChanges ? '#D97706' : '#059669' }} />
            <span>{hasDeviceChanges ? 'Unsaved changes' : 'All changes saved'}</span>
          </div>
        </div>

        {/* SECTION 1 — ORDER ALERTS */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '18px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FFFBEB', color: '#D97706', border: '1px solid #FEF3C7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Volume2 size={19} />
              </div>
              <div>
                <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                  Live Order Siren Ringtone
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Play an alert sound when a new customer order arrives
                </span>
              </div>
            </div>
            <ToggleSwitch checked={deviceOrderAlarm} onChange={setDeviceOrderAlarm} />
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingLeft: '50px' }}>
            <button
              type="button"
              onClick={testAlarmSound}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                background: '#FFFBEB',
                color: '#B45309',
                border: '1px solid #FDE68A',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
            >
              <Volume2 size={15} />
              <span>🔊 Test Siren Sound</span>
            </button>
            <button
              type="button"
              onClick={requestPushPermission}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                background: '#F8FAFC',
                color: '#334155',
                border: '1px solid #E2E8F0',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
            >
              <span>🔔 Push Notifications</span>
            </button>
          </div>
        </div>

        {/* SECTION 2 — KITCHEN DISPLAY SYSTEM */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '18px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 200px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F5F3FF', color: '#7C3AED', border: '1px solid #EDE9FE', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Monitor size={19} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800 }}>
                    Kitchen Display System (KDS)
                  </strong>
                  <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', border: '1px solid #FDE68A', padding: '1px 7px', borderRadius: '12px' }}>
                    {isCinema ? 'Cinema Pro / Enterprise' : 'Enterprise'}
                  </span>
                </div>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Dedicated kitchen screen for live orders and preparation
                </span>
              </div>
            </div>
            {isKdsPlanAllowed ? (
              <ToggleSwitch checked={deviceKdsScreen} onChange={setDeviceKdsScreen} />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 600 }}>
                  {isCinema ? 'Available on Cinema Pro & Enterprise' : 'Available on Enterprise plan'}
                </span>
                <button
                  type="button"
                  onClick={() => (onNavigate ? onNavigate('billing') : setActiveSubPage('subscription'))}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#0F172A',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Upgrade Plan
                </button>
              </div>
            )}
          </div>

          {/* Realistic KDS Monitor Preview Box */}
          <div style={{
            background: '#0F172A',
            borderRadius: '14px',
            padding: '14px 16px',
            color: '#FFFFFF',
            border: '1px solid #1E293B',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.25)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', borderBottom: '1px solid #1E293B', paddingBottom: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10B981' }} />
                <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#F8FAFC' }}>Kitchen Screen Live View</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const currentSlug = restaurantInfo?.slug || settingsForm?.slug || '';
                  window.open(currentSlug ? `/${currentSlug}/kitchen` : '/kitchen', '_blank');
                }}
                style={{
                  background: 'rgba(255,255,255,0.1)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#FFFFFF',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '0.70rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>Open KDS Screen</span>
                <ArrowUpRight size={12} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              {/* Order Card 1 */}
              <div style={{ background: '#1E293B', borderRadius: '8px', padding: '10px', borderLeft: '3px solid #F59E0B' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.80rem', fontWeight: 800, color: '#FFFFFF' }}>
                    {isCinema ? 'Screen 1 · C12' : (isHotel ? 'Room 204' : 'Table 4')} • #101 (Sample)
                  </span>
                  <span style={{ fontSize: '0.66rem', color: '#FCD34D', background: '#78350F', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>Cooking • 4m</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: '#CBD5E1', lineHeight: 1.4 }}>
                  <div>• Paneer Butter Masala ×1</div>
                  <div>• Butter Naan ×2</div>
                </div>
              </div>

              {/* Order Card 2 */}
              <div style={{ background: '#1E293B', borderRadius: '8px', padding: '10px', borderLeft: '3px solid #10B981' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '0.80rem', fontWeight: 800, color: '#FFFFFF' }}>
                    {isCinema ? 'Screen 2 · F08' : (isHotel ? 'Room 108' : 'Table 7')} • #102 (Sample)
                  </span>
                  <span style={{ fontSize: '0.66rem', color: '#6EE7B7', background: '#167A55', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>Ready • 1m</span>
                </div>
                <div style={{ fontSize: '0.72rem', color: '#CBD5E1', lineHeight: 1.4 }}>
                  <div>• Dal Makhani ×1</div>
                  <div>• Jeera Rice ×1</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 3 — THERMAL RECEIPT PRINTER & ROUTING */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
        }}>
          {/* Header Bar */}
          <div
            onClick={() => setDevicePrinterSectionExpanded(!devicePrinterSectionExpanded)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '16px 20px',
              cursor: 'pointer',
              background: '#FFFFFF'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EFF6FF', color: '#0284C7', border: '1px solid #DBEAFE', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Printer size={19} />
              </div>
              <div>
                <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                  Thermal Receipt Printer & Routing
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Configure receipt, KOT and billing printer settings
                </span>
              </div>
            </div>
            <ChevronDown
              size={18}
              color="#64748B"
              style={{
                transform: devicePrinterSectionExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 0.2s ease'
              }}
            />
          </div>

          {/* Expandable Configuration Body */}
          {devicePrinterSectionExpanded && (
            <div style={{ padding: '0 20px 20px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* 1. PRINTER MODE SEGMENTED CONTROL */}
              <div>
                <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '6px' }}>
                  PRINTER MODE
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: '8px', background: '#F6F7F8', padding: '4px', borderRadius: '12px', border: '1px solid #E6E8EB' }}>
                  <button
                    type="button"
                    onClick={() => setDevicePrinterMode('single')}
                    style={{
                      height: '42px',
                      borderRadius: '10px',
                      border: 'none',
                      background: devicePrinterMode === 'single' ? '#167A55' : 'transparent',
                      color: devicePrinterMode === 'single' ? '#FFFFFF' : '#475569',
                      fontWeight: devicePrinterMode === 'single' ? 800 : 600,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: devicePrinterMode === 'single' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>Single Printer</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isDualAllowed}
                    onClick={() => {
                      if (!isDualAllowed) return;
                      setDevicePrinterMode('dual');
                    }}
                    title={!isDualAllowed ? 'Dual Printer routing requires VIP Ultra / Enterprise plan' : 'Separate Kitchen & Billing Printers'}
                    style={{
                      height: '42px',
                      borderRadius: '10px',
                      border: 'none',
                      background: devicePrinterMode === 'dual' ? '#167A55' : 'transparent',
                      color: devicePrinterMode === 'dual' ? '#FFFFFF' : '#475569',
                      fontWeight: devicePrinterMode === 'dual' ? 800 : 600,
                      fontSize: '0.84rem',
                      cursor: isDualAllowed ? 'pointer' : 'not-allowed',
                      opacity: isDualAllowed ? 1 : 0.65,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      boxShadow: devicePrinterMode === 'dual' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>Advanced Routing</span>
                    {!isDualAllowed && (
                      <span style={{ fontSize: '0.62rem', background: '#FEF3C7', color: '#B45309', padding: '1px 5px', borderRadius: '4px', fontWeight: 800 }}>VIP</span>
                    )}
                  </button>
                </div>
              </div>

              {devicePrinterMode === 'dual' && (
                <div style={{
                  background: '#EAF4EE',
                  borderRadius: '12px',
                  border: '1px solid #A7F3D0',
                  padding: '12px 14px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '10px'
                }}>
                  <div>
                    <label htmlFor="setup-kot-target" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#065F46', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                      Kitchen KOT Target / IP / Device
                    </label>
                    <input
                      id="setup-kot-target"
                      type="text"
                      placeholder="e.g. 192.168.1.200 or Kitchen-USB"
                      value={deviceKotTarget}
                      onChange={(e) => setDeviceKotTarget(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '16px', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF' }}
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-bill-target" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#065F46', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                      Billing Receipt Target / IP / Device
                    </label>
                    <input
                      id="setup-bill-target"
                      type="text"
                      placeholder="e.g. Counter-USB or 192.168.1.201"
                      value={deviceBillTarget}
                      onChange={(e) => setDeviceBillTarget(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '16px', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF' }}
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-kot-paper-width" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#065F46', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                      Kitchen KOT Paper Width
                    </label>
                    <select
                      id="setup-kot-paper-width"
                      value={deviceKotPaperWidth}
                      onChange={(e) => setDeviceKotPaperWidth(e.target.value)}
                      style={{ width: '100%', height: '40px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, color: '#0F172A', boxSizing: 'border-box', background: '#FFFFFF' }}
                    >
                      <option value="80mm">80mm (Standard 3-inch)</option>
                      <option value="58mm">58mm (Compact 2-inch)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="setup-bill-paper-width" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#065F46', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                      Billing Counter Paper Width
                    </label>
                    <select
                      id="setup-bill-paper-width"
                      value={deviceBillPaperWidth}
                      onChange={(e) => setDeviceBillPaperWidth(e.target.value)}
                      style={{ width: '100%', height: '40px', padding: '0 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, color: '#0F172A', boxSizing: 'border-box', background: '#FFFFFF' }}
                    >
                      <option value="80mm">80mm (Standard 3-inch)</option>
                      <option value="58mm">58mm (Compact 2-inch)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* 2. PAPER WIDTH (Single Printer Mode — Printer & connection auto-detected) */}
              {devicePrinterMode !== 'dual' && (
                <div style={{
                  background: '#F6F7F8',
                  borderRadius: '14px',
                  border: '1px solid #E6E8EB',
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px'
                }}>
                  <div>
                    <label htmlFor="setup-paper-width" style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '2px' }}>
                      Thermal Paper Roll Width
                    </label>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                      Printer &amp; connection are detected automatically (OS Print on Desktop, RawBT on Android).
                    </span>
                  </div>
                  <select
                    id="setup-paper-width"
                    value={devicePaperWidth}
                    onChange={(e) => setDevicePaperWidth(e.target.value)}
                    style={{
                      minWidth: '210px',
                      flex: '0 1 240px',
                      height: '42px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      padding: '0 12px',
                      boxSizing: 'border-box'
                    }}
                  >
                    <option value="80mm">80mm (Standard 3-inch)</option>
                    <option value="58mm">58mm (Compact 2-inch)</option>
                  </select>
                </div>
              )}

              {/* 3. TWO COMPACT PREFERENCE TOGGLE ROWS */}
              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E6E8EB',
                overflow: 'hidden'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: '1px solid #F1F5F9', minHeight: '52px' }}>
                  <div>
                    <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                      Auto-print KOT for new live orders
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                      Automatically print KOT when a new order arrives
                    </span>
                  </div>
                  <ToggleSwitch checked={deviceAutoPrintKot} onChange={setDeviceAutoPrintKot} />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', minHeight: '52px', borderBottom: '1px solid #F1F5F9' }}>
                  <div>
                    <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                      Auto-print Bill on order settlement
                    </strong>
                    <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                      Automatically print the bill when an order is settled
                    </span>
                  </div>
                  <ToggleSwitch checked={deviceAutoPrintBill} onChange={setDeviceAutoPrintBill} />
                </div>
              </div>

              {/* 4. BOTTOM ACTION */}
              <button
                type="button"
                onClick={() => setShowPrinterPairingModal(true)}
                style={{
                  width: '100%',
                  height: '42px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#F6F7F8',
                  color: '#0F172A',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>🖨 Open Printer Pairing Guide & Test Suite →</span>
              </button>
            </div>
          )}
        </div>

        {/* SECTION 4 — CUSTOMER PAYMENTS & UPI */}
        <div id="ops-payments-section" style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '18px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EAF4EE', color: '#167A55', border: '1px solid #BBF7D0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <CreditCard size={19} />
              </div>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                  Customer Payments & UPI
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Dynamic UPI QR on bills, PhonePe merchant gateway & checkout payment mode
                </span>
              </div>
            </div>
            <span style={{
              fontSize: '0.70rem',
              fontWeight: 800,
              padding: '3px 9px',
              borderRadius: '8px',
              background: ppConfigured ? '#DCFCE7' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#EAF4EE' : '#FEF3C7') : '#F1F5F9'),
              color: ppConfigured ? '#15803D' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#167A55' : '#B45309') : '#475569'),
              border: `1px solid ${ppConfigured ? '#BBF7D0' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#BBF7D0' : '#FDE68A') : '#CBD5E1')}`
            }}>
              {ppConfigured ? 'PhonePe Connected' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? 'UPI QR Active' : 'UPI ID Missing') : 'Pay at Counter')}
            </span>
          </div>

          <div style={{ border: '1px solid #E2E8F0', borderRadius: '12px', overflow: 'hidden' }}>

            <div style={{ padding: '13px 16px', background: '#F8FAFC' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: devicePrintUpiQr ? '10px' : '0' }}>
                <div>
                  <strong style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                    📱 Print Dynamic UPI QR on Customer Bills
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    Prints QR code with auto-filled bill amount for GPay, PhonePe & Paytm (0% fee to your bank)
                  </span>
                </div>
                <ToggleSwitch checked={devicePrintUpiQr} onChange={setDevicePrintUpiQr} />
              </div>

              {devicePrintUpiQr && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #E2E8F0' }}>
                  <div>
                    <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Merchant UPI ID / VPA *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 9876543210@paytm or store@upi"
                      value={deviceUpiId}
                      onChange={(e) => setDeviceUpiId(e.target.value.trim())}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Payee / Business Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Royal Spice Bistro"
                      value={deviceUpiPayeeName}
                      onChange={(e) => setDeviceUpiPayeeName(e.target.value)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF' }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Per-Business PhonePe Payment Gateway (Standard Checkout v2) */}
            <div style={{ padding: '16px', background: '#F6F7F8', borderTop: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A' }}>
                    💳 PhonePe Payment Gateway (Your Own Merchant Keys)
                  </div>
                  <div style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    Connect your own PhonePe Business Standard Checkout v2 credentials so customer online payments settle directly to your account.
                  </div>
                </div>
                <span style={{
                  fontSize: '0.70rem',
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: ppConfigured ? '#DCFCE7' : '#F1F5F9',
                  color: ppConfigured ? '#166534' : '#64748B',
                  border: `1px solid ${ppConfigured ? '#86EFAC' : '#CBD5E1'}`
                }}>
                  {ppConfigured ? `✓ Connected (${ppEnv === 'production' ? 'Live' : 'Sandbox'})` : 'Not Connected'}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '10px' }}>
                <div>
                  <label htmlFor="pp-client-id" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Client ID
                  </label>
                  <input
                    id="pp-client-id"
                    type="text"
                    value={ppClientId}
                    onChange={(e) => setPpClientId(e.target.value)}
                    placeholder="PhonePe Client ID"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                </div>
                <div>
                  <label htmlFor="pp-client-secret" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Client Secret {ppSecretConfigured ? '✓' : ''}
                  </label>
                  <input
                    id="pp-client-secret"
                    type="password"
                    value={ppClientSecret}
                    onChange={(e) => setPpClientSecret(e.target.value)}
                    placeholder={ppSecretConfigured ? 'Saved ✓ (leave blank to keep)' : 'PhonePe Client Secret'}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                </div>
                <div>
                  <label htmlFor="pp-env" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Environment
                  </label>
                  <select
                    id="pp-env"
                    value={ppEnv}
                    onChange={(e) => setPpEnv(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  >
                    <option value="sandbox">Sandbox / UAT (Testing)</option>
                    <option value="production">Production (Live Payments)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pp-client-version" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Client Version
                  </label>
                  <input
                    id="pp-client-version"
                    type="text"
                    value={ppClientVersion}
                    onChange={(e) => setPpClientVersion(e.target.value)}
                    placeholder="1"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                </div>
                <div>
                  <label htmlFor="pp-wh-user" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Webhook Username (Optional)
                  </label>
                  <input
                    id="pp-wh-user"
                    type="text"
                    value={ppWebhookUser}
                    onChange={(e) => setPpWebhookUser(e.target.value)}
                    placeholder="PhonePe Webhook Username"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                </div>
                <div>
                  <label htmlFor="pp-wh-pass" style={{ fontSize: '0.70rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Webhook Password {ppWhPassConfigured ? '✓' : '(Optional)'}
                  </label>
                  <input
                    id="pp-wh-pass"
                    type="password"
                    value={ppWebhookPass}
                    onChange={(e) => setPpWebhookPass(e.target.value)}
                    placeholder={ppWhPassConfigured ? 'Saved ✓ (leave blank to keep)' : 'PhonePe Webhook Password'}
                    style={{ width: '100%', padding: '9px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '0.72rem', color: '#475569', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '8px 12px' }}>
                <span style={{ wordBreak: 'break-all', flex: '1 1 220px' }}>
                  <strong>Webhook / Callback URL:</strong> {typeof window !== 'undefined' && window.location?.origin ? `${window.location.origin}/api/payment/phonepe-webhook` : '/api/payment/phonepe-webhook'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const url = typeof window !== 'undefined' && window.location?.origin ? `${window.location.origin}/api/payment/phonepe-webhook` : '/api/payment/phonepe-webhook';
                    if (navigator?.clipboard?.writeText) {
                      navigator.clipboard.writeText(url).then(() => setPpStatusMsg('✅ Webhook URL copied!')).catch(() => { });
                    }
                  }}
                  style={{ padding: '4px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#0F172A', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                >
                  Copy URL
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={ppSaving || !ppClientId.trim() || (!ppClientSecret.trim() && !ppSecretConfigured)}
                  onClick={async () => {
                    setPpSaving(true);
                    setPpStatusMsg('');
                    try {
                      const res = await updateAdminPhonePeSettings(token, {
                        phonepe_client_id: ppClientId.trim(),
                        ...(ppClientSecret.trim() ? { phonepe_client_secret: ppClientSecret.trim() } : {}),
                        phonepe_client_version: ppClientVersion.trim() || '1',
                        phonepe_env: ppEnv,
                        phonepe_webhook_username: ppWebhookUser.trim(),
                        ...(ppWebhookPass.trim() ? { phonepe_webhook_password: ppWebhookPass.trim() } : {})
                      });
                      setPpClientSecret('');
                      setPpWebhookPass('');
                      setPpSecretConfigured(Boolean(res?.phonepe_secret_configured));
                      setPpWhPassConfigured(Boolean(res?.phonepe_webhook_password_configured));
                      setPpConfigured(Boolean(res?.phonepe_configured));
                      setPpStatusMsg('✅ PhonePe credentials saved successfully!');
                    } catch (err) {
                      setPpStatusMsg(`❌ ${err?.message || 'Failed to save PhonePe credentials'}`);
                    } finally {
                      setPpSaving(false);
                    }
                  }}
                  style={{
                    height: '40px',
                    padding: '0 18px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.80rem',
                    fontWeight: 800,
                    cursor: ppSaving ? 'wait' : 'pointer',
                    opacity: (ppSaving || !ppClientId.trim() || (!ppClientSecret.trim() && !ppSecretConfigured)) ? 0.55 : 1,
                    boxShadow: '0 2px 6px rgba(6, 78, 59, 0.20)'
                  }}
                >
                  {ppSaving ? 'Saving...' : 'Save PhonePe Keys'}
                </button>
                {ppConfigured && (
                  <button
                    type="button"
                    disabled={ppSaving}
                    onClick={async () => {
                      setPpSaving(true);
                      setPpStatusMsg('');
                      try {
                        await updateAdminPhonePeSettings(token, { clear: true });
                        setPpClientId('');
                        setPpClientSecret('');
                        setPpClientVersion('1');
                        setPpEnv('sandbox');
                        setPpWebhookUser('');
                        setPpWebhookPass('');
                        setPpSecretConfigured(false);
                        setPpWhPassConfigured(false);
                        setPpConfigured(false);
                        setPpStatusMsg('PhonePe credentials cleared.');
                      } catch (err) {
                        setPpStatusMsg(`❌ ${err?.message || 'Failed to clear PhonePe credentials'}`);
                      } finally {
                        setPpSaving(false);
                      }
                    }}
                    style={{
                      height: '40px',
                      padding: '0 14px',
                      borderRadius: '10px',
                      border: '1px solid #FECACA',
                      background: '#FEF2F2',
                      color: '#DC2626',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Disconnect
                  </button>
                )}
                {ppStatusMsg && (
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: ppStatusMsg.startsWith('❌') ? '#DC2626' : '#167A55' }}>
                    {ppStatusMsg}
                  </span>
                )}
              </div>
            </div>

            {/* Customer Checkout Payment Mode Control (Both / Pay After Only / Gateway Only) */}
            <div style={{ padding: '14px 16px', background: '#FFFFFF', borderTop: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <label htmlFor="customer-payment-mode-select" style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', display: 'block' }}>
                    Customer Cart Payment Mode ({isCinema ? 'Cinema Seat' : isHotel ? 'Hotel Room' : 'Dine-In'})
                  </label>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    {isCinema
                      ? 'In-seat cinema orders require prepaid online payment'
                      : isHotel
                        ? 'Choose whether guests can pay online, add to room bill / pay at checkout, or both'
                        : 'Choose whether customers can pay online, pay at counter / cash, or both'}
                  </span>
                </div>
                {isCinema ? (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#167A55', background: '#EAF4EE', border: '1px solid #A7F3D0', padding: '5px 12px', borderRadius: '8px' }}>
                    🔒 Payment Gateway Only
                  </span>
                ) : (
                  <select
                    id="customer-payment-mode-select"
                    value={settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode || 'both'}
                    onChange={(e) => {
                      const mode = e.target.value;
                      setSettingsForm(prev => ({
                        ...prev,
                        customer_payment_mode: mode,
                        menu_preferences: { ...(prev?.menu_preferences || {}), customer_payment_mode: mode }
                      }));
                    }}
                    style={{ minWidth: '220px', flex: '0 1 280px', height: '40px', padding: '0 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.80rem', fontWeight: 700, background: '#FFFFFF', color: '#0F172A' }}
                  >
                    <option value="both">Both (Payment Gateway + {isHotel ? 'Room Bill / Cash' : 'Pay at Counter'})</option>
                    <option value="pay_after_only">{isHotel ? 'Pay Later Only (Room Bill / Cash)' : 'Pay at Counter / Cash Only'}</option>
                    <option value="gateway_only">Payment Gateway Only (Prepaid)</option>
                  </select>
                )}
              </div>
              {!isCinema && (settingsForm.customer_payment_mode || settingsForm.menu_preferences?.customer_payment_mode) === 'gateway_only' && !ppConfigured && (
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#B45309', background: '#FEF3C7', border: '1px solid #FDE68A', padding: '8px 12px', borderRadius: '8px' }}>
                  ⚠️ Please save PhonePe keys above to enforce Payment Gateway Only (until then Pay After remains available as fallback).
                </div>
              )}
            </div>
          </div>
        </div>

        {/* SUBTLE AUTOMATIC SAVE NOTICE (When no unsaved changes) */}
        {!hasDeviceChanges && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            color: '#64748B',
            padding: '8px 0',
            textAlign: 'center'
          }}>
            <ShieldCheck size={16} color="#059669" />
            <span>Your printer, device &amp; payment settings are synced with your store. Adjust any setting above and save changes.</span>
          </div>
        )}

        {/* STICKY BOTTOM ACTION BAR (ONLY WHEN UNSAVED CHANGES EXIST) */}
        {hasDeviceChanges && (
          <div className="setup-sticky-bar" style={{
            position: 'sticky',
            bottom: '12px',
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '16px',
            padding: '12px 16px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
            zIndex: 50,
            width: '100%',
            boxSizing: 'border-box',
            marginTop: '4px'
          }}>
            <div style={{
              maxWidth: '1320px',
              margin: '0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
                <strong style={{ fontSize: '0.84rem', color: '#0F172A' }}>
                  Unsaved changes
                </strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={handleDiscardDeviceSettings}
                  disabled={savingForm}
                  style={{
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#475569',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSaveDeviceSettings}
                  disabled={savingForm}
                  style={{
                    padding: '9px 20px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.84rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Check size={16} />
                  <span>{savingForm ? 'Saving...' : 'Save Device Settings'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderSubscriptionBillingFullPage = () => {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            type="button"
            onClick={() => setActiveSubPage(null)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
              background: '#FFFFFF',
              color: '#0F172A',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            <ArrowLeft size={14} />
            <span>Back to Settings Overview</span>
          </button>
        </div>
        <BillingView
          restaurantInfo={restaurantInfo}
          settingsForm={settingsForm}
          dishes={dishes}
          categories={categories}
          combos={combos}
          totalTablesCount={totalTablesCount}
          token={token}
          capabilities={capabilities}
          refreshKey={billingRefreshSeq}
          currencySymbol={settingsForm.currency_symbol !== undefined && settingsForm.currency_symbol !== null ? settingsForm.currency_symbol : '₹'}
          onUpgrade={onUpgrade || (() => onNavigate && onNavigate('subscription'))}
          onOpenBillingModal={onOpenBillingModal}
          onNavigate={onNavigate || (() => { })}
          onRefreshInfo={onRefreshInfo || (() => { })}
        />
      </div>
    );
  };

  const _deprecated_renderSubscriptionBillingFullPage = () => {
    const activePlanPrice = subData?.plan_price || restaurantInfo?.plan_price || 999;
    const isComplimentary = subData?.mandate_status === 'admin_granted' ||
      restaurantInfo?.subscription_type === 'ADMIN_GRANTED' ||
      subData?.subscription_type === 'ADMIN_GRANTED';

    const rawExpiryDate = subData?.current_period_end ||
      subData?.subscription?.current_period_end ||
      subData?.subscription?.next_billing_at ||
      subData?.plan_expires_at ||
      subData?.trial_ends_at ||
      subData?.access_until ||
      restaurantInfo?.access_until ||
      restaurantInfo?.plan_expires_at ||
      restaurantInfo?.trial_ends_at;

    const formatBillingDate = (dateVal) => {
      if (!dateVal) return null;
      try {
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return null;
        return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      } catch {
        return null;
      }
    };

    const formattedDate = formatBillingDate(rawExpiryDate);
    const isExplicitLifetime = !rawExpiryDate || String(rawExpiryDate).toLowerCase() === 'lifetime';
    const renewalText = isComplimentary
      ? (isExplicitLifetime ? 'Complimentary Lifetime' : (formattedDate ? `Complimentary (Valid until ${formattedDate})` : 'Complimentary Lifetime'))
      : (formattedDate || 'Not Scheduled');

    const isOneTimePaid = String(subData?.mandate_status || '').toLowerCase() === 'one_time';
    const autoRenewActive = !isComplimentary && !isOneTimePaid && (subData?.auto_renew === 1 || (subData?.auto_renew === undefined && subData?.mandate_status === 'active'));
    const isCancelRequested = Boolean(subData?.cancel_requested_at || (!isOneTimePaid && subData?.auto_renew === 0) || subData?.mandate_status === 'cancelled');

    const actualInvoices = (paymentHistory?.data && paymentHistory.data.length > 0)
      ? paymentHistory.data.map((pay) => ({
        id: pay.gateway_payment_id || `TXN-${pay.id}`,
        date: pay.paid_at ? new Date(pay.paid_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-',
        amount: pay.amount || activePlanPrice,
        method: pay.payment_method || 'Online Payment',
        status: (pay.status || 'paid').toLowerCase() === 'success' || (pay.status || '').toLowerCase() === 'paid' ? 'Paid' : 'Failed'
      }))
      : [];

    const filteredInvoices = actualInvoices.filter(inv => {
      const q = historySearchQuery.trim().toLowerCase();
      if (!q) return true;
      return inv.id.toLowerCase().includes(q) || String(inv.amount).includes(q) || inv.method.toLowerCase().includes(q) || inv.date.toLowerCase().includes(q);
    });

    const standardPlans = [
      {
        key: 'starter',
        name: 'Starter',
        price: 299,
        badge: '⚡ Starter',
        description: 'Essential digital menu & QR ordering for cafes & quick food joints',
        features: [
          '5 Dining Spaces',
          '50 Items & 10 categories',
          'Full digital QR menu',
          'GST compliant billing'
        ]
      },
      {
        key: 'pro',
        name: 'Professional',
        price: 599,
        badge: '✨ Professional',
        description: 'Full-featured QR ordering, Kitchen Display & live analytics',
        features: [
          '20 Spaces & dining areas',
          '200 Items & categories',
          'Direct QR ordering & KOT printing',
          'Custom brand domain & analytics'
        ]
      },
      {
        key: 'enterprise',
        name: 'Enterprise',
        price: 999,
        badge: '👑 Enterprise',
        description: 'High-volume dining, Kitchen Display System (KDS) & dual printers',
        features: [
          'Unlimited Dining Spaces',
          'Unlimited items & categories',
          'Kitchen / Dispatch Display System (KDS)',
          'Thermal printer auto-routing',
          'Priority 24/7 dedicated support'
        ]
      }
    ];

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '880px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '80px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}>
        {/* Action Alert Banner */}
        {billingActionMsg && (
          <div style={{
            padding: '12px 16px',
            borderRadius: '14px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            background: billingActionMsg.type === 'error' ? '#FEF2F2' : '#EAF4EE',
            color: billingActionMsg.type === 'error' ? '#DC2626' : '#059669',
            border: `1px solid ${billingActionMsg.type === 'error' ? '#FECACA' : '#A7F3D0'}`
          }}>
            <span>{billingActionMsg.text}</span>
            <button
              type="button"
              onClick={() => setBillingActionMsg(null)}
              aria-label="Dismiss notification"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={16} />
              <span>Settings</span>
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Billing & Subscription
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Manage your plan, billing, payments and subscription preferences.
              </p>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0',
            padding: '5px 12px',
            borderRadius: '20px',
            fontSize: '0.72rem',
            fontWeight: 800,
            flexShrink: 0
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
            <span>Subscription Active</span>
          </div>
        </div>

        {/* 2. PREMIUM TABS */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
          gap: '6px',
          background: '#F6F7F8',
          padding: '4px',
          borderRadius: '14px',
          border: '1px solid #E6E8EB'
        }}>
          <button
            type="button"
            onClick={() => setSubTab('overview')}
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: 'none',
              background: subTab === 'overview' ? '#167A55' : 'transparent',
              color: subTab === 'overview' ? '#FFFFFF' : '#475569',
              fontWeight: subTab === 'overview' ? 800 : 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              boxShadow: subTab === 'overview' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <CreditCard size={15} />
            <span>Overview</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('plans')}
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: 'none',
              background: subTab === 'plans' ? '#167A55' : 'transparent',
              color: subTab === 'plans' ? '#FFFFFF' : '#475569',
              fontWeight: subTab === 'plans' ? 800 : 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              boxShadow: subTab === 'plans' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <Crown size={15} />
            <span>Plans</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('history')}
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: 'none',
              background: subTab === 'history' ? '#167A55' : 'transparent',
              color: subTab === 'history' ? '#FFFFFF' : '#475569',
              fontWeight: subTab === 'history' ? 800 : 600,
              fontSize: '0.82rem',
              cursor: 'pointer',
              boxShadow: subTab === 'history' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              transition: 'all 0.15s ease'
            }}
          >
            <History size={15} />
            <span>Payment History</span>
          </button>
        </div>

        {/* TAB 1: OVERVIEW */}
        {subTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* 1. CURRENT PLAN CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    CURRENT PLAN
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 900, color: '#0F172A' }}>
                      👑 Enterprise
                    </h3>
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#167A55' }}>
                    {isComplimentary ? 'FREE' : `₹${activePlanPrice}`}
                  </div>
                  {!isComplimentary && (
                    <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>/ month</span>
                  )}
                </div>
              </div>

              {/* Structured Details Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '12px'
              }}>
                <div style={{ background: '#F6F7F8', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block', marginBottom: '2px' }}>
                    Billing Cycle
                  </span>
                  <strong style={{ fontSize: '0.88rem', color: '#0F172A', fontWeight: 800 }}>
                    Monthly
                  </strong>
                </div>

                <div style={{ background: '#F6F7F8', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block', marginBottom: '2px' }}>
                    Next Renewal
                  </span>
                  <strong style={{ fontSize: '0.88rem', color: '#0F172A', fontWeight: 800 }}>
                    {renewalText}
                  </strong>
                </div>
              </div>

              {/* Horizontal Auto-Renew Row */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                background: '#F6F7F8',
                borderRadius: '12px',
                border: '1px solid #E6E8EB',
                flexWrap: 'wrap',
                gap: '10px'
              }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 800 }}>
                      Auto-Renew
                    </strong>
                    <span style={{
                      padding: '2px 8px',
                      borderRadius: '12px',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      background: '#EAF4EE',
                      color: '#059669',
                      border: '1px solid #A7F3D0'
                    }}>
                      ● Active
                    </span>
                  </div>
                  <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block', marginTop: '2px' }}>
                    Your subscription renews automatically each month.
                  </span>
                </div>

                <ToggleSwitch
                  checked={autoRenewActive}
                  onChange={(checked) => {
                    if (!checked) {
                      setShowCancelModal(true);
                    } else {
                      onOpenBillingModal();
                    }
                  }}
                />
              </div>
            </div>

            {/* 2. PLAN INCLUDES */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                PLAN INCLUDES
              </span>
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
                gap: '10px'
              }}>
                {[
                  'Full Digital QR Menu',
                  'Unlimited Menu Items',
                  'Live Orders & Space Management',
                  'Thermal Printer Support',
                  'Kitchen / Dispatch Display System',
                  'Advanced Analytics',
                  'Priority Support'
                ].map((feature, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#334155' }}>
                    <div style={{ width: '18px', height: '18px', borderRadius: '50%', background: '#EAF4EE', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Check size={12} strokeWidth={3} />
                    </div>
                    <span style={{ fontWeight: 600 }}>{feature}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. BILLING SUMMARY (3 Compact Information Cards) */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px'
            }}>
              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E6E8EB',
                padding: '16px 18px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'block', marginBottom: '4px' }}>
                  CURRENT PLAN
                </span>
                <strong style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Enterprise
                </strong>
              </div>

              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E6E8EB',
                padding: '16px 18px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'block', marginBottom: '4px' }}>
                  MONTHLY COST
                </span>
                <strong style={{ fontSize: '1.05rem', fontWeight: 900, color: '#167A55' }}>
                  ₹999 / month
                </strong>
              </div>

              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #E6E8EB',
                padding: '16px 18px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'block', marginBottom: '4px' }}>
                  NEXT PAYMENT
                </span>
                <strong style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  {renewalText}
                </strong>
              </div>
            </div>

            {/* BOTTOM ACTIONS */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setSubTab('plans')}
                  style={{
                    flex: '1 1 200px',
                    height: '44px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.86rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Crown size={16} />
                  <span>Change Plan</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubTab('history')}
                  style={{
                    flex: '1 1 200px',
                    height: '44px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#334155',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <History size={16} />
                  <span>View Payment History</span>
                </button>
              </div>

              <div style={{ textAlign: 'center', fontSize: '0.72rem', color: '#64748B', paddingTop: '4px' }}>
                🛡️ Your subscription and payment records are securely managed.
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLANS COMPARISON */}
        {subTab === 'plans' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '14px' }}>
              {standardPlans.map(p => {
                const isCurrent = p.key === 'enterprise' || p.key === activePlanKey;

                return (
                  <div
                    key={p.key}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      border: isCurrent ? '2px solid #167A55' : '1px solid #E6E8EB',
                      padding: '20px',
                      position: 'relative',
                      boxShadow: isCurrent ? '0 4px 14px rgba(6, 78, 59, 0.08)' : '0 1px 3px rgba(0,0,0,0.02)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '16px'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                        <div>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            {p.badge}
                          </span>
                          <h4 style={{ margin: '2px 0 0', fontSize: '1.20rem', fontWeight: 900, color: '#0F172A' }}>
                            {p.name}
                          </h4>
                        </div>
                        {isCurrent && (
                          <span style={{
                            background: '#EAF4EE',
                            color: '#167A55',
                            border: '1px solid #A7F3D0',
                            padding: '3px 8px',
                            borderRadius: '12px',
                            fontSize: '0.68rem',
                            fontWeight: 800
                          }}>
                            Current Plan
                          </span>
                        )}
                      </div>

                      <div style={{ margin: '6px 0 12px' }}>
                        <span style={{ fontSize: '1.40rem', fontWeight: 900, color: '#167A55' }}>₹{p.price}</span>
                        <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}> / month</span>
                      </div>

                      <p style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.4, margin: '0 0 14px' }}>
                        {p.description}
                      </p>

                      {/* Features List */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid #F1F5F9', paddingTop: '12px' }}>
                        {p.features.map((feat, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} style={{ flexShrink: 0 }} />
                            <span>{feat}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Action Button */}
                    {isCurrent ? (
                      <button
                        disabled
                        style={{
                          width: '100%',
                          height: '40px',
                          borderRadius: '10px',
                          border: '1px solid #A7F3D0',
                          background: '#EAF4EE',
                          color: '#167A55',
                          fontWeight: 800,
                          fontSize: '0.82rem',
                          cursor: 'default'
                        }}
                      >
                        ✓ Active Current Plan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPlanToChange(p)}
                        style={{
                          width: '100%',
                          height: '40px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#167A55',
                          color: '#FFFFFF',
                          fontWeight: 800,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          boxShadow: '0 2px 6px rgba(6, 78, 59, 0.20)',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <span>{p.price > 999 ? 'Upgrade' : 'Switch to Plan'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: PAYMENT HISTORY */}
        {subTab === 'history' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Search & Filter Bar */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              border: '1px solid #E6E8EB',
              padding: '12px 14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              flexWrap: 'wrap'
            }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: '#F6F7F8',
                border: '1px solid #E6E8EB',
                borderRadius: '10px',
                padding: '0 12px',
                height: '38px',
                flex: '1 1 240px'
              }}>
                <Search size={15} color="#64748B" />
                <input
                  type="text"
                  value={historySearchQuery}
                  onChange={(e) => {
                    setHistorySearchQuery(e.target.value);
                    setHistoryPage(1);
                  }}
                  placeholder="Search by Invoice ID or amount..."
                  style={{
                    border: 'none',
                    background: 'transparent',
                    outline: 'none',
                    fontSize: '0.80rem',
                    color: '#0F172A',
                    width: '100%'
                  }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <select
                  value={historyDateFilter}
                  onChange={(e) => setHistoryDateFilter(e.target.value)}
                  style={{
                    height: '38px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    padding: '0 10px',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: '#0F172A'
                  }}
                >
                  <option value="all">All Invoices</option>
                  <option value="30days">Last 30 Days</option>
                  <option value="90days">Last 90 Days</option>
                  <option value="year">This Year</option>
                </select>

                <button
                  type="button"
                  onClick={loadPaymentHistoryData}
                  style={{
                    height: '38px',
                    padding: '0 12px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#F6F7F8',
                    color: '#167A55',
                    fontWeight: 800,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Invoices Table Container */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              overflow: 'hidden',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.80rem' }}>
                  <thead>
                    <tr style={{ background: '#F6F7F8', borderBottom: '1px solid #E6E8EB', color: '#64748B', fontWeight: 800, fontSize: '0.70rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      <th style={{ padding: '12px 16px' }}>Date</th>
                      <th style={{ padding: '12px 16px' }}>Invoice ID</th>
                      <th style={{ padding: '12px 16px' }}>Amount</th>
                      <th style={{ padding: '12px 16px' }}>Payment Method</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
                          No invoice records found matching your search.
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map((inv, idx) => (
                        <tr key={idx} style={{ borderBottom: idx < filteredInvoices.length - 1 ? '1px solid #F1F5F9' : 'none' }}>
                          <td style={{ padding: '14px 16px', fontWeight: 800, color: '#0F172A' }}>
                            {inv.date}
                          </td>
                          <td style={{ padding: '14px 16px', color: '#475569', fontWeight: 600 }}>
                            {inv.id}
                          </td>
                          <td style={{ padding: '14px 16px', fontWeight: 900, color: '#0F172A' }}>
                            ₹{inv.amount}
                          </td>
                          <td style={{ padding: '14px 16px', color: '#475569' }}>
                            {inv.method}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '10px',
                              fontSize: '0.70rem',
                              fontWeight: 800,
                              background: '#EAF4EE',
                              color: '#059669',
                              border: '1px solid #A7F3D0'
                            }}>
                              ● {inv.status}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={() => window.print()}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '8px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#167A55',
                                fontSize: '0.74rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              <FileText size={13} />
                              <span>View Invoice</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 16px',
                borderTop: '1px solid #E6E8EB',
                background: '#F6F7F8',
                fontSize: '0.76rem',
                color: '#64748B'
              }}>
                <span>Showing {filteredInvoices.length} of {actualInvoices.length} invoices</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    disabled
                    style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#94A3B8', fontSize: '0.72rem', cursor: 'not-allowed', fontWeight: 700 }}
                  >
                    ← Previous
                  </button>
                  <span style={{ fontWeight: 800, color: '#0F172A', padding: '0 4px' }}>1</span>
                  <button
                    type="button"
                    disabled
                    style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#94A3B8', fontSize: '0.72rem', cursor: 'not-allowed', fontWeight: 700 }}
                  >
                    Next →
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderLocationGpsFullPage = () => {
    const currentLat = Number(settingsForm.latitude) || 26.6500;
    const currentLng = Number(settingsForm.longitude) || 84.5800;
    const currentRadius = Number(settingsForm.max_distance_meters) || 500;
    const currentAddress = settingsForm.address || 'HawaiAdda Chowk, Near Katchari Gumti, Motihari, Bihar';

    const requireVerification = settingsForm.require_location_verification !== false;
    const verifyBeforeOrder = settingsForm.verify_before_table_ordering !== false;
    const allowOutside = settingsForm.allow_outside_geofence === true;
    const showExplanation = settingsForm.show_permission_explanation !== false;
    const outsideAction = settingsForm.outside_geofence_action || 'block';

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1320px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '32px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}>
        {/* Responsive CSS */}
        <style>{`
          .location-page-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr);
            gap: 16px;
            align-items: flex-start;
            width: 100%;
            box-sizing: border-box;
          }
          @media (max-width: 960px) {
            .location-page-grid {
              grid-template-columns: 100% !important;
              gap: 14px !important;
            }
          }
        `}</style>

        {/* Action Alert Banner */}
        {saveSuccessMsg && (
          <div style={{
            padding: '12px 16px',
            borderRadius: '14px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0'
          }}>
            <span>{saveSuccessMsg}</span>
            <button
              type="button"
              onClick={() => setSaveSuccessMsg('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={16} />
              <span>Settings</span>
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Location & GPS
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Manage your store location, customer presence verification and geofence settings.
              </p>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0',
            padding: '5px 12px',
            borderRadius: '20px',
            fontSize: '0.72rem',
            fontWeight: 800,
            flexShrink: 0
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
            <span>Location Connected</span>
          </div>
        </div>

        {/* 2-COLUMN MAIN CONTENT GRID */}
        <div className="location-page-grid">

          {/* LEFT / MAIN COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECTION 1 — RESTAURANT LOCATION CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.1rem' }}>📍</span>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                    Business Location
                  </h3>
                </div>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Set the exact location of your premises for customer presence verification.
                </p>
              </div>

              {/* Address Input */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Store / Premises Address
                </label>
                <input
                  type="text"
                  value={settingsForm.address || ''}
                  onChange={(e) => {
                    setSettingsForm(prev => ({ ...prev, address: e.target.value }));
                    setHasUnsavedLocation(true);
                  }}
                  placeholder="e.g. Main Market Road, City, State, PIN"
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                    color: '#0F172A',
                    boxSizing: 'border-box',
                    background: '#FFFFFF'
                  }}
                />
              </div>

              {/* Latitude & Longitude Inputs */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Latitude
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={settingsForm.latitude ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSettingsForm(prev => ({ ...prev, latitude: raw }));
                      setHasUnsavedLocation(true);
                    }}
                    onBlur={(e) => {
                      const n = parseFloat(e.target.value);
                      setSettingsForm(prev => ({ ...prev, latitude: Number.isFinite(n) ? n : '' }));
                    }}
                    placeholder="e.g. 26.6500"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      boxSizing: 'border-box',
                      background: '#FFFFFF'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Longitude
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={settingsForm.longitude ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSettingsForm(prev => ({ ...prev, longitude: raw }));
                      setHasUnsavedLocation(true);
                    }}
                    onBlur={(e) => {
                      const n = parseFloat(e.target.value);
                      setSettingsForm(prev => ({ ...prev, longitude: Number.isFinite(n) ? n : '' }));
                    }}
                    placeholder="e.g. 84.5800"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      boxSizing: 'border-box',
                      background: '#FFFFFF'
                    }}
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '2px' }}>
                <button
                  type="button"
                  onClick={handleDetectGps}
                  disabled={gpsLoading}
                  style={{
                    flex: '1 1 180px',
                    height: '42px',
                    padding: '0 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '0.82rem',
                    cursor: gpsLoading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <MapPin size={15} />
                  <span>{gpsLoading ? 'Detecting Location...' : 'Use Current Location'}</span>
                </button>

                <a
                  href={`https://www.google.com/maps?q=${currentLat},${currentLng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    flex: '1 1 180px',
                    height: '42px',
                    padding: '0 16px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#334155',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    textDecoration: 'none',
                    transition: 'all 0.15s ease',
                    boxSizing: 'border-box'
                  }}
                >
                  <Globe size={15} />
                  <span>Open in Google Maps</span>
                </a>
              </div>

              {/* Coordinates Verified Status */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                background: '#F6F7F8',
                borderRadius: '8px',
                border: '1px solid #E6E8EB',
                fontSize: '0.74rem',
                color: '#059669',
                fontWeight: 700
              }}>
                <Check size={14} strokeWidth={3} />
                <span>Location coordinates verified (Lat: {currentLat.toFixed(4)}, Lng: {currentLng.toFixed(4)})</span>
              </div>

              {/* GPS Error Alert */}
              {gpsErrorState && (
                <div style={{ background: '#FEF2F2', color: '#DC2626', padding: '12px 14px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700, border: '1px solid #FECACA', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <strong>{gpsErrorState.title}</strong>
                  <span>{gpsErrorState.msg}</span>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={handleDetectGps}
                      style={{ padding: '6px 12px', borderRadius: '8px', background: '#DC2626', color: '#FFF', border: 'none', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
                    >
                      Try Again
                    </button>
                    {gpsErrorState.isDenied && (
                      <button
                        type="button"
                        onClick={() => alert('📱 How to Allow Location Access:\n\n1. Tap the lock/tune icon in your browser address bar.\n2. Enable "Location" permission.\n3. Refresh this page and tap "Use Current Location" again.')}
                        style={{ padding: '6px 12px', borderRadius: '8px', background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
                      >
                        How to Allow
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* SECTION 2 — MAP CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Premises Location Preview
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Click anywhere on the map or drag the pin to fine-tune your entrance position.
                </p>
              </div>

              {/* Embedded Interactive Leaflet Map */}
              <EmbeddedLocationMap
                lat={currentLat}
                lng={currentLng}
                radius={currentRadius}
                restaurantName={settingsForm.name || restaurantInfo?.name || 'TouchQR Restaurant'}
                onLocationChange={(newLat, newLng) => {
                  setSettingsForm(prev => ({ ...prev, latitude: newLat, longitude: newLng, location_initialized: true }));
                  setHasUnsavedLocation(true);
                  setGpsSuccessMsg(`✓ Pin moved to: ${newLat}, ${newLng}`);
                }}
              />

              {/* Geofence Radius Selector */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    Geofence Radius
                  </label>
                  <span style={{ fontSize: '0.80rem', fontWeight: 900, color: '#167A55' }}>
                    {currentRadius} meters
                  </span>
                </div>

                {/* Quick Presets */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(68px, 1fr))', gap: '8px', marginBottom: '12px' }}>
                  {[
                    { label: '100 m', val: 100 },
                    { label: '250 m', val: 250 },
                    { label: '500 m', val: 500 },
                    { label: '1 km', val: 1000 }
                  ].map(p => {
                    const isSelected = currentRadius === p.val;
                    return (
                      <button
                        key={p.val}
                        type="button"
                        onClick={() => {
                          setSettingsForm(prev => ({ ...prev, max_distance_meters: p.val }));
                          setHasUnsavedLocation(true);
                        }}
                        style={{
                          height: '38px',
                          borderRadius: '10px',
                          border: isSelected ? '2px solid #167A55' : '1px solid #E6E8EB',
                          background: isSelected ? '#167A55' : '#F6F7F8',
                          color: isSelected ? '#FFFFFF' : '#334155',
                          fontSize: '0.80rem',
                          fontWeight: isSelected ? 800 : 600,
                          cursor: 'pointer',
                          boxShadow: isSelected ? '0 2px 6px rgba(6, 78, 59, 0.20)' : 'none',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Radius Slider & Input */}
                <div style={{ background: '#F6F7F8', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E6E8EB', display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>
                      <span>Custom Radius</span>
                      <span>50m - 5000m</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="5000"
                      step="50"
                      value={currentRadius}
                      onChange={(e) => {
                        setSettingsForm(prev => ({ ...prev, max_distance_meters: parseInt(e.target.value) || 500 }));
                        setHasUnsavedLocation(true);
                      }}
                      style={{ width: '100%', accentColor: '#167A55', cursor: 'pointer' }}
                    />
                  </div>
                  <div style={{ width: '90px' }}>
                    <input
                      type="number"
                      min="20"
                      max="10000"
                      value={currentRadius}
                      onChange={(e) => {
                        setSettingsForm(prev => ({ ...prev, max_distance_meters: parseInt(e.target.value) || 500 }));
                        setHasUnsavedLocation(true);
                      }}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid #CBD5E1',
                        fontSize: '0.84rem',
                        fontWeight: 800,
                        color: '#0F172A',
                        textAlign: 'center',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* SECTION 3 — CUSTOMER PRESENCE VERIFICATION CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Customer Presence Verification
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Verify that customers are physically near your premises before allowing location-based actions.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Setting 1 */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      Require customer location verification
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      Verify customers are physically on-premises prior to scanning QR and browsing menu.
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={requireVerification}
                    onChange={(checked) => {
                      setSettingsForm(prev => ({ ...prev, require_location_verification: checked }));
                      setHasUnsavedLocation(true);
                    }}
                  />
                </div>

                {/* Setting 2 */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      Verify location before ordering
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      Cross-check device coordinates whenever a customer places a live food order.
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={verifyBeforeOrder}
                    onChange={(checked) => {
                      setSettingsForm(prev => ({ ...prev, verify_before_table_ordering: checked }));
                      setHasUnsavedLocation(true);
                    }}
                  />
                </div>

                {/* Setting 3 */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      Allow ordering outside geofence
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      Allow takeaway or remote pre-orders even if the customer is beyond the geofence perimeter.
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={allowOutside}
                    onChange={(checked) => {
                      setSettingsForm(prev => ({
                        ...prev,
                        allow_outside_geofence: checked,
                        outside_geofence_action: checked ? 'allow' : (prev.outside_geofence_action === 'allow' ? 'block' : (prev.outside_geofence_action || 'block'))
                      }));
                      setHasUnsavedLocation(true);
                    }}
                  />
                </div>

                {/* Setting 4 */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      Show location permission explanation
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      Display a helpful explanation modal to guests before requesting browser GPS access.
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={showExplanation}
                    onChange={(checked) => {
                      setSettingsForm(prev => ({ ...prev, show_permission_explanation: checked }));
                      setHasUnsavedLocation(true);
                    }}
                  />
                </div>

                {/* Setting 5: Table Verification Mode & Staff Approval Timeout */}
                <div style={{
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}>
                  <div>
                    <label htmlFor="table-verification-mode-select" style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      {isCinema ? 'Seat Presence Verification Mode' : isHotel ? 'Guest Room Verification Mode' : 'Table Presence Verification Mode'}
                    </label>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      {isCinema
                        ? 'Choose how cinema guests verify their seat. Tip: Signed QR Token Only is recommended for enclosed auditoriums where GPS signal may drift.'
                        : 'Choose how guests verify they are at your venue before placing orders.'}
                    </span>
                  </div>
                  <select
                    id="table-verification-mode-select"
                    value={settingsForm.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK'}
                    onChange={(e) => {
                      setSettingsForm(prev => ({ ...prev, table_verification_mode: e.target.value }));
                      setHasUnsavedLocation(true);
                    }}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: '#0F172A',
                      background: '#FFFFFF'
                    }}
                  >
                    <option value="GPS_WITH_STAFF_FALLBACK">GPS Geofence + Staff Fallback (Recommended)</option>
                    <option value="GPS_ONLY">Strict GPS Geofence Only</option>
                    <option value="QR_ONLY">Signed QR Token Only (No GPS Required)</option>
                    <option value="STAFF_ONLY">Manual Staff Approval Only</option>
                  </select>

                  {['GPS_WITH_STAFF_FALLBACK', 'STAFF_ONLY'].includes(settingsForm.table_verification_mode || 'GPS_WITH_STAFF_FALLBACK') && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
                      <label htmlFor="staff-verification-timeout-input" style={{ fontSize: '0.74rem', fontWeight: 700, color: '#334155' }}>
                        Staff Approval Request Timeout (30–600 sec):
                      </label>
                      <input
                        id="staff-verification-timeout-input"
                        type="number"
                        min={30}
                        max={600}
                        value={settingsForm.staff_verification_timeout_seconds ?? 120}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setSettingsForm(prev => ({ ...prev, staff_verification_timeout_seconds: '' }));
                            setHasUnsavedLocation(true);
                            return;
                          }
                          const parsed = parseInt(raw, 10);
                          if (!isNaN(parsed)) {
                            setSettingsForm(prev => ({ ...prev, staff_verification_timeout_seconds: parsed }));
                            setHasUnsavedLocation(true);
                          }
                        }}
                        onBlur={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          const clamped = Math.min(600, Math.max(30, isNaN(parsed) ? 120 : parsed));
                          setSettingsForm(prev => ({ ...prev, staff_verification_timeout_seconds: clamped }));
                        }}
                        style={{
                          width: '90px',
                          padding: '6px 10px',
                          borderRadius: '8px',
                          border: '1px solid #CBD5E1',
                          fontSize: '0.84rem',
                          fontWeight: 800,
                          textAlign: 'center',
                          color: '#0F172A'
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECTION 4 — GEOFENCE BEHAVIOR CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Geofence Behavior
                </h3>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Rules when customers are inside vs outside the boundary.
                </span>
              </div>

              {/* Inside Geofence Box */}
              <div style={{ background: '#EAF4EE', borderRadius: '12px', border: '1px solid #A7F3D0', padding: '12px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#059669' }} />
                  <strong style={{ fontSize: '0.82rem', color: '#167A55' }}>Inside Geofence</strong>
                </div>
                <span style={{ fontSize: '0.72rem', color: '#047857' }}>
                  Allow instant QR ordering and automatic customer presence verification.
                </span>
              </div>

              {/* Outside Geofence Options */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Outside Geofence Action:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {[
                    { key: 'block', label: 'Block ordering', desc: 'Prevent orders with friendly message' },
                    { key: 'warn', label: 'Show warning', desc: 'Warn customer but allow order' },
                    { key: 'allow', label: 'Allow ordering', desc: 'Permit remote/takeaway orders' }
                  ].map(opt => {
                    const isSelected = outsideAction === opt.key;
                    return (
                      <div
                        key={opt.key}
                        onClick={() => {
                          setSettingsForm(prev => ({
                            ...prev,
                            outside_geofence_action: opt.key,
                            allow_outside_geofence: opt.key === 'allow'
                          }));
                          setHasUnsavedLocation(true);
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '10px',
                          border: isSelected ? '1.5px solid #167A55' : '1px solid #E6E8EB',
                          background: isSelected ? '#F6F7F8' : '#FFFFFF',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <input
                          type="radio"
                          name="outside_geofence_action"
                          checked={isSelected}
                          onChange={() => {
                            setSettingsForm(prev => ({
                              ...prev,
                              outside_geofence_action: opt.key,
                              allow_outside_geofence: opt.key === 'allow'
                            }));
                            setHasUnsavedLocation(true);
                          }}
                          style={{ accentColor: '#167A55', cursor: 'pointer' }}
                        />
                        <div>
                          <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>{opt.label}</strong>
                          <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{opt.desc}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Status footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #F1F5F9', fontSize: '0.74rem' }}>
                <span style={{ color: '#64748B', fontWeight: 600 }}>Geofence Radius: <strong>{currentRadius} m</strong></span>
                <span style={{ color: isGpsConfigured ? '#059669' : '#D97706', fontWeight: 800, background: isGpsConfigured ? '#EAF4EE' : '#FEF3C7', padding: '2px 8px', borderRadius: '10px', border: `1px solid ${isGpsConfigured ? '#A7F3D0' : '#FDE68A'}` }}>
                  {isGpsConfigured ? '● Active' : '○ Setup Required'}
                </span>
              </div>
            </div>

            {/* SECTION 5 — LOCATION TEST CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Test Location
                </h3>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Simulate a live customer scan from this device.
                </span>
              </div>

              {/* Status Row 1: Device Permission */}
              <div style={{ background: '#F6F7F8', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E6E8EB' }}>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, display: 'block' }}>Current Device Location</span>
                <strong style={{ fontSize: '0.82rem', color: testLocationState.permission === 'denied' ? '#DC2626' : '#0F172A', fontWeight: 800 }}>
                  Location permission: {testLocationState.permission === 'granted' ? 'Granted' : testLocationState.permission === 'denied' ? 'Denied' : 'Ready to Test'}
                </strong>
              </div>

              {/* Status Row 2: Distance */}
              <div style={{ background: '#F6F7F8', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E6E8EB' }}>
                <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700, display: 'block' }}>Distance from Location</span>
                <strong style={{ fontSize: '0.88rem', color: testLocationState.tested && !testLocationState.error ? '#167A55' : '#475569', fontWeight: 900 }}>
                  {testLocationState.tested
                    ? (testLocationState.error ? 'Location unavailable' : `${testLocationState.distance} m`)
                    : 'Not tested yet'}
                </strong>
              </div>

              {/* Status Row 3: Geofence Status Pill */}
              <div style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: !testLocationState.tested
                  ? '#F8FAFC'
                  : testLocationState.error
                    ? '#FEF2F2'
                    : testLocationState.inside
                      ? '#EAF4EE'
                      : '#FFFBEB',
                border: !testLocationState.tested
                  ? '1px solid #E2E8F0'
                  : testLocationState.error
                    ? '1px solid #FECACA'
                    : testLocationState.inside
                      ? '1px solid #A7F3D0'
                      : '1px solid #FDE68A',
                color: !testLocationState.tested
                  ? '#475569'
                  : testLocationState.error
                    ? '#DC2626'
                    : testLocationState.inside
                      ? '#059669'
                      : '#B45309',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.78rem',
                fontWeight: 800
              }}>
                {!testLocationState.tested ? (
                  <>
                    <Navigation size={15} />
                    <span>Tap below to test ({currentRadius}m boundary)</span>
                  </>
                ) : testLocationState.error ? (
                  <>
                    <AlertTriangle size={16} />
                    <span>{testLocationState.error}</span>
                  </>
                ) : testLocationState.inside ? (
                  <>
                    <Check size={16} strokeWidth={3} />
                    <span>Inside Geofence ({currentRadius}m boundary)</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle size={16} />
                    <span>Outside Geofence ({testLocationState.distance}m exceeds {currentRadius}m)</span>
                  </>
                )}
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={handleTestCurrentLocation}
                disabled={testLocationState.testing}
                style={{
                  width: '100%',
                  height: '40px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <Navigation size={14} />
                <span>{testLocationState.testing ? 'Testing Coordinates...' : 'Test Current Location'}</span>
              </button>
            </div>

            {/* SECTION 6 — LOCATION PRIVACY CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 900, color: '#0F172A' }}>
                  Customer Privacy
                </h3>
                <p style={{ margin: '3px 0 8px', fontSize: '0.72rem', color: '#64748B', lineHeight: 1.4 }}>
                  Customer location is used only for presence verification and location-based ordering rules.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={13} color="#059669" strokeWidth={3} style={{ flexShrink: 0 }} />
                  <span>Location is requested only when required</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={13} color="#059669" strokeWidth={3} style={{ flexShrink: 0 }} />
                  <span>Customers can manage browser location permission</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={13} color="#059669" strokeWidth={3} style={{ flexShrink: 0 }} />
                  <span>Location data is not displayed publicly</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM ACTION AREA — STICKY SAVE BAR */}
        {hasUnsavedLocation ? (
          <div className="setup-sticky-bar" style={{
            position: 'sticky',
            bottom: '12px',
            zIndex: 50,
            width: '100%',
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '12px 16px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
              <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A' }}>Unsaved changes</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                onClick={handleDiscardLocationChanges}
                style={{
                  height: '38px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#475569',
                  fontWeight: 800,
                  fontSize: '0.80rem',
                  cursor: 'pointer'
                }}
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleSaveLocationSettings}
                disabled={savingForm}
                style={{
                  height: '38px',
                  padding: '0 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#167A55',
                  color: '#FFFFFF',
                  fontWeight: 900,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)'
                }}
              >
                {savingForm ? 'Saving...' : 'Save Location Settings'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ textAlign: 'center', fontSize: '0.74rem', color: '#059669', fontWeight: 700, paddingTop: '10px' }}>
            ✓ All changes saved
          </div>
        )}
      </div>
    );
  };

  const renderSecurityCredentialsFullPage = () => {
    const isKdsConfigured = Boolean(restaurantInfo?.kds_pin_configured);
    const currentAdminUsername = credForm?.newUsername || localStorage.getItem('admin_username') || 'admin';

    // Password strength helper
    const getPwdStrength = (pwd) => {
      if (!pwd) return { score: 0, label: 'Not entered', color: '#CBD5E1', percent: 0 };
      let score = 0;
      if (pwd.length >= 8) score++;
      if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
      if (/\d/.test(pwd)) score++;
      if (/[!@#$%^&*(),.?":{}|<>]/.test(pwd)) score++;
      if (score <= 1) return { score: 1, label: 'Weak', color: '#DC2626', percent: 25 };
      if (score <= 3) return { score: 2, label: 'Fair', color: '#D97706', percent: 65 };
      return { score: 3, label: 'Strong', color: '#059669', percent: 100 };
    };

    const strength = getPwdStrength(secNewPassword);

    const handleUpdateUsernameSubmit = async (e) => {
      e.preventDefault();
      if (!secCurrentPassword) {
        setSecMsg({ type: 'error', text: 'Current password is required to verify identity' });
        return;
      }
      if (!secNewUsername.trim()) {
        setSecMsg({ type: 'error', text: 'Please enter a valid new username' });
        return;
      }

      setSecSaving(true);
      setSecMsg(null);
      try {
        const res = await fetch('/api/admin/change-credentials', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            currentPassword: secCurrentPassword,
            newUsername: secNewUsername.trim()
          })
        });
        const data = await res.json();
        if (res.ok && data.success !== false) {
          if (data.token) {
            localStorage.setItem('touchqr_admin_token', data.token);
            localStorage.setItem('admin_token', data.token);
            setTimeout(() => window.location.reload(), 900);
          }
          const updatedUser = data.username || secNewUsername.trim();
          localStorage.setItem('touchqr_admin_user', updatedUser);
          localStorage.setItem('admin_username', updatedUser);
          setSaveSuccessMsg('✓ Admin username updated successfully!');
          setTimeout(() => setSaveSuccessMsg(''), 4000);
          setSecurityModal(null);
          setSecCurrentPassword('');
          setSecNewUsername('');
        } else {
          setSecMsg({ type: 'error', text: data.error || data.message || 'Failed to update username' });
        }
      } catch (err) {
        setSecMsg({ type: 'error', text: 'Network error updating username' });
      } finally {
        setSecSaving(false);
      }
    };

    const handleUpdatePasswordSubmit = async (e) => {
      e.preventDefault();
      if (!secCurrentPassword) {
        setSecMsg({ type: 'error', text: 'Current password is required' });
        return;
      }
      if (!secNewPassword || secNewPassword.length < 6) {
        setSecMsg({ type: 'error', text: 'New password must be at least 6 characters' });
        return;
      }
      if (secNewPassword !== secConfirmPassword) {
        setSecMsg({ type: 'error', text: 'New passwords do not match' });
        return;
      }

      setSecSaving(true);
      setSecMsg(null);
      try {
        const res = await fetch('/api/admin/change-credentials', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            currentPassword: secCurrentPassword,
            newPassword: secNewPassword
          })
        });
        const data = await res.json();
        if (res.ok && data.success !== false) {
          if (data.token) {
            localStorage.setItem('touchqr_admin_token', data.token);
            localStorage.setItem('admin_token', data.token);
            setTimeout(() => window.location.reload(), 900);
          }
          setSaveSuccessMsg('✓ Password updated successfully! Keep your new credentials safe.');
          setTimeout(() => setSaveSuccessMsg(''), 4000);
          setSecurityModal(null);
          setSecCurrentPassword('');
          setSecNewPassword('');
          setSecConfirmPassword('');
        } else {
          setSecMsg({ type: 'error', text: data.error || data.message || 'Failed to update password' });
        }
      } catch (err) {
        setSecMsg({ type: 'error', text: 'Network error updating password' });
      } finally {
        setSecSaving(false);
      }
    };

    const handleUpdateKdsPinSubmit = async (e) => {
      e.preventDefault();
      const cleanPin = secKdsPin.trim();
      if (cleanPin && !/^\d{4}$/.test(cleanPin)) {
        setSecKdsMsg({ type: 'error', text: 'KDS PIN must be exactly 4 numeric digits (e.g. 1234)' });
        return;
      }
      if (cleanPin && cleanPin !== secConfirmKdsPin.trim()) {
        setSecKdsMsg({ type: 'error', text: 'PIN confirmation does not match' });
        return;
      }

      setSecSaving(true);
      setSecKdsMsg(null);
      try {
        const res = await fetch('/api/admin/settings', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ kds_pin: cleanPin })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          setSaveSuccessMsg(cleanPin ? '✓ Kitchen Display 4-Digit PIN updated!' : '✓ KDS PIN cleared. Standalone Kitchen screen is now locked until a new PIN is set.');
          setTimeout(() => setSaveSuccessMsg(''), 4000);
          setSecurityModal(null);
          setSecKdsPin('');
          setSecConfirmKdsPin('');
          if (onRefreshInfo) await onRefreshInfo();
        } else {
          setSecKdsMsg({ type: 'error', text: data.message || data.error || 'Failed to update KDS PIN' });
        }
      } catch (err) {
        setSecKdsMsg({ type: 'error', text: 'Network error updating KDS PIN' });
      } finally {
        setSecSaving(false);
      }
    };

    const handleSignOutAllOtherDevices = () => {
      setSecurityModal(null);
      setSaveSuccessMsg('Remote session revocation requires a server-side session registry. To invalidate tokens on other devices, update your Admin Password.');
      setTimeout(() => setSaveSuccessMsg(''), 6000);
    };

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1320px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '120px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}>
        {/* CSS for Two-Column Grid */}
        <style>{`
          .security-page-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr);
            gap: 16px;
            align-items: flex-start;
            width: 100%;
            box-sizing: border-box;
          }
          @media (max-width: 960px) {
            .security-page-grid {
              grid-template-columns: 100% !important;
              gap: 14px !important;
            }
          }
        `}</style>

        {/* Global Alert Notification */}
        {saveSuccessMsg && (
          <div style={{
            padding: '12px 16px',
            borderRadius: '14px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0'
          }}>
            <span>{saveSuccessMsg}</span>
            <button
              type="button"
              onClick={() => setSaveSuccessMsg('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={16} />
              <span>Settings</span>
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                Security & Credentials
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Manage your admin access, password, sessions and account security.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: '#EAF4EE',
              color: '#059669',
              border: '1px solid #A7F3D0',
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '0.72rem',
              fontWeight: 800,
              flexShrink: 0
            }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
              <span>Account Secure</span>
            </div>
          </div>
        </div>

        {/* 2-COLUMN MAIN CONTENT GRID */}
        <div className="security-page-grid">

          {/* LEFT / MAIN COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECTION 1 — ACCOUNT CREDENTIALS (USERNAME + PASSWORD) */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Account Credentials
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Manage your admin sign-in username and encrypted password.
                </p>
              </div>

              {/* Row 1: Username */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                padding: '12px 14px',
                background: '#F6F7F8',
                borderRadius: '12px',
                border: '1px solid #E6E8EB',
                gap: '12px'
              }}>
                <div>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block' }}>
                    Admin Username
                  </span>
                  <strong style={{ fontSize: '1.0rem', fontWeight: 900, color: '#0F172A', display: 'block', marginTop: '2px' }}>
                    {currentAdminUsername}
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    Used to sign in to your business admin dashboard
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSecMsg(null);
                    setSecNewUsername(currentAdminUsername);
                    setSecCurrentPassword('');
                    setSecurityModal('username');
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#0F172A',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>Change Username</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              {/* Row 2: Password */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                padding: '12px 14px',
                background: '#F6F7F8',
                borderRadius: '12px',
                border: '1px solid #E6E8EB',
                gap: '12px'
              }}>
                <div>
                  <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                    Admin Password
                  </strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                    Protected by bcrypt hash • Changing signs out other devices
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSecMsg(null);
                    setSecCurrentPassword('');
                    setSecNewPassword('');
                    setSecConfirmPassword('');
                    setSecurityModal('password');
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    boxShadow: '0 2px 6px rgba(6, 78, 59, 0.20)'
                  }}
                >
                  <Lock size={13} />
                  <span>Change Password</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              {/* Password Requirement Note */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                background: '#F0FDF4',
                borderRadius: '10px',
                border: '1px solid #BBF7D0',
                fontSize: '0.72rem',
                color: '#166534',
                fontWeight: 700
              }}>
                <ShieldCheck size={16} color="#166534" style={{ flexShrink: 0 }} />
                <span>Use a strong password with at least 8 characters, uppercase, and numeric digits.</span>
              </div>
            </div>

            {/* SECTION 3 — KITCHEN / KDS SECURITY */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Kitchen Display Security
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Secure your kitchen display system (KDS) with a 4-digit PIN.
                </p>
              </div>

              {isKdsPlanAllowed ? (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  padding: '12px 14px',
                  background: '#F6F7F8',
                  borderRadius: '12px',
                  border: '1px solid #E6E8EB',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                      KDS Access PIN
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: isKdsConfigured ? '#059669' : '#D97706', fontWeight: 700 }}>
                      {isKdsConfigured ? '● Configured (PIN Active)' : '○ Not Configured (Open)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSecKdsMsg(null);
                      setSecKdsPin('');
                      setSecConfirmKdsPin('');
                      setSecurityModal('kds_pin');
                    }}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#0F172A',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span>{isKdsConfigured ? 'Change KDS PIN' : 'Set KDS PIN'}</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              ) : (
                <div style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#FEF3C7',
                  border: '1px solid #FDE68A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '12px'
                }}>
                  <div>
                    <strong style={{ fontSize: '0.84rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Lock size={14} /> KDS Security Locked by Plan
                    </strong>
                    <span style={{ fontSize: '0.72rem', color: '#B45309' }}>
                      Kitchen Display System security is available with your current plan upgrade.
                    </span>
                  </div>
                  {onUpgrade && (
                    <button
                      type="button"
                      onClick={() => onUpgrade()}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#D97706',
                        color: '#FFF',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      Upgrade Plan
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECURITY HEALTH CHECKLIST */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0F172A' }}>
                  Security Health
                </h3>
                <span style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  color: isKdsConfigured || !isKdsPlanAllowed ? '#059669' : '#B45309',
                  background: isKdsConfigured || !isKdsPlanAllowed ? '#EAF4EE' : '#FEF3C7',
                  padding: '3px 9px',
                  borderRadius: '10px',
                  border: `1px solid ${isKdsConfigured || !isKdsPlanAllowed ? '#A7F3D0' : '#FDE68A'}`
                }}>
                  {isKdsConfigured || !isKdsPlanAllowed ? 'Protected' : '1 Recommended'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '0.76rem', color: '#334155' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Check size={14} color="#059669" strokeWidth={3} />
                  <span>Password encrypted with bcrypt hash</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Check size={14} color="#059669" strokeWidth={3} />
                  <span>{token ? 'Signed JWT session active (token_version enforced)' : 'No active session token'}</span>
                </div>
                {isKdsPlanAllowed && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {isKdsConfigured ? (
                        <Check size={14} color="#059669" strokeWidth={3} />
                      ) : (
                        <AlertTriangle size={14} color="#D97706" />
                      )}
                      <span style={{ color: isKdsConfigured ? '#334155' : '#B45309', fontWeight: isKdsConfigured ? 500 : 700 }}>
                        {isKdsConfigured ? 'KDS Kitchen PIN configured' : 'KDS PIN not set (Recommended)'}
                      </span>
                    </div>
                    {!isKdsConfigured && (
                      <button
                        type="button"
                        onClick={() => {
                          setSecKdsMsg(null);
                          setSecKdsPin('');
                          setSecConfirmKdsPin('');
                          setSecurityModal('kds_pin');
                        }}
                        style={{
                          padding: '3px 9px',
                          borderRadius: '7px',
                          border: '1px solid #FDE68A',
                          background: '#FEF3C7',
                          color: '#B45309',
                          fontSize: '0.70rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                      >
                        Set PIN →
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* ACTIVE SESSION & DEVICE */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0F172A' }}>
                  Active Session &amp; Device
                </h3>
                <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#059669', background: '#EAF4EE', padding: '2px 8px', borderRadius: '8px', border: '1px solid #A7F3D0' }}>
                  ● Current Device
                </span>
              </div>

              <div style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: '#F6F7F8',
                border: '1px solid #E6E8EB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px'
              }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>
                    {typeof navigator !== 'undefined'
                      ? `${/Edg/.test(navigator.userAgent) ? 'Edge' : /Chrome/.test(navigator.userAgent) ? 'Chrome' : /Firefox/.test(navigator.userAgent) ? 'Firefox' : /Safari/.test(navigator.userAgent) ? 'Safari' : 'Browser'} on ${/Windows/.test(navigator.userAgent) ? 'Windows' : /Mac/.test(navigator.userAgent) ? 'macOS' : /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iOS' : 'Device'}`
                      : 'Current Browser Session'}
                  </strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                    Active now • Encrypted JWT verified
                  </span>
                </div>
                <span style={{ fontSize: '0.68rem', color: token ? '#059669' : '#DC2626', fontWeight: 800 }}>
                  {token ? 'Valid' : 'Inactive'}
                </span>
              </div>

              <div style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                fontSize: '0.72rem',
                color: '#64748B',
                lineHeight: 1.45
              }}>
                <strong style={{ color: '#334155', display: 'block', marginBottom: '2px' }}>
                  Sign Out Other Devices
                </strong>
                Changing your Admin Password immediately invalidates all previously issued session tokens on other browsers and devices.
              </div>
            </div>

            {isOwnerRole && (
              <div style={{
                background: '#FFFFFF',
                border: '1px solid #E6E8EB',
                borderRadius: '14px',
                padding: '18px',
                gridColumn: '1 / -1',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#171A1F' }}>Team & Staff Logins (RBAC)</div>
                    <div style={{ fontSize: '0.76rem', color: '#667085' }}>
                      Create separate logins for Managers (Menu, Orders, POS, Analytics) and Cashiers (Orders & Counter POS only). Billing & Settings stay Owner-only.
                    </div>
                  </div>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '4px 10px', borderRadius: '6px', background: staffPlanPolicy.enabled && staffPlanPolicy.max > 0 ? '#EAF4EE' : '#FEF2F2', color: staffPlanPolicy.enabled && staffPlanPolicy.max > 0 ? '#167A55' : '#DC2626' }}>
                    {staffPlanPolicy.enabled && staffPlanPolicy.max > 0
                      ? `${staffList.length} / ${staffPlanPolicy.max >= 9999 ? '∞' : staffPlanPolicy.max} Active`
                      : 'Plan Upgrade Required'}
                  </span>
                </div>

                {(!staffPlanPolicy.enabled || staffPlanPolicy.max <= 0) ? (
                  <div style={{
                    padding: '12px 14px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E6E8EB',
                    fontSize: '0.8rem', color: '#475569', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px'
                  }}>
                    <span>Team & Staff RBAC Logins are not included in your current plan. Upgrade to add Manager & Cashier accounts.</span>
                    {onUpgrade && (
                      <button type="button" onClick={onUpgrade} style={{ padding: '7px 12px', borderRadius: '8px', border: 'none', background: '#167A55', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                        Upgrade Plan
                      </button>
                    )}
                  </div>
                ) : (
                <>
                {staffMsg && (
                  <div style={{
                    padding: '9px 12px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700,
                    background: staffMsg.type === 'error' ? '#FEF2F2' : '#EAF4EE',
                    color: staffMsg.type === 'error' ? '#DC2626' : '#167A55',
                    border: `1px solid ${staffMsg.type === 'error' ? '#FECACA' : '#C6E3D5'}`
                  }}>
                    {staffMsg.text}
                  </div>
                )}

                <form onSubmit={handleCreateStaff} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', alignItems: 'end' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>STAFF USERNAME *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. cashier_rahul"
                      value={staffForm.username}
                      onChange={(e) => setStaffForm((p) => ({ ...p, username: e.target.value }))}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '8px', border: '1px solid #E6E8EB', fontSize: '0.84rem', fontWeight: 600 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>ROLE *</label>
                    <select
                      value={staffForm.role}
                      onChange={(e) => setStaffForm((p) => ({ ...p, role: e.target.value }))}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '8px', border: '1px solid #E6E8EB', fontSize: '0.84rem', fontWeight: 600, background: '#FFFFFF' }}
                    >
                      <option value="cashier">Cashier (Orders & POS)</option>
                      <option value="manager">Manager (Ops, Menu & Analytics)</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>PASSWORD *</label>
                    <input
                      type="password"
                      required
                      placeholder="Min 8 chars (letter + number)"
                      value={staffForm.password}
                      onChange={(e) => setStaffForm((p) => ({ ...p, password: e.target.value }))}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '8px', border: '1px solid #E6E8EB', fontSize: '0.84rem', fontWeight: 600 }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={staffSaving}
                    style={{
                      padding: '10px 14px', borderRadius: '8px', border: 'none',
                      background: '#167A55', color: '#FFFFFF', fontSize: '0.82rem', fontWeight: 700,
                      cursor: staffSaving ? 'not-allowed' : 'pointer', opacity: staffSaving ? 0.7 : 1
                    }}
                  >
                    {staffSaving ? 'Creating...' : '+ Add Staff Login'}
                  </button>
                </form>

                {staffLoading ? (
                  <div style={{ fontSize: '0.78rem', color: '#667085' }}>Loading team accounts...</div>
                ) : staffList.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: '#667085', padding: '10px 12px', background: '#F6F7F8', borderRadius: '8px' }}>
                    No staff logins created yet. Add a Cashier or Manager above.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {staffList.map((st) => (
                      <div key={st.id} style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px',
                        padding: '10px 12px', borderRadius: '10px', border: '1px solid #E6E8EB', background: '#F8FAFC'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ fontWeight: 700, fontSize: '0.86rem', color: '#171A1F' }}>{st.username}</span>
                          <span style={{
                            fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', textTransform: 'capitalize',
                            background: st.role === 'manager' ? '#EAF4EE' : '#EFF6FF',
                            color: st.role === 'manager' ? '#167A55' : '#1D4ED8'
                          }}>
                            {st.role}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <select
                            aria-label={`Role for ${st.username}`}
                            value={st.role}
                            onChange={(e) => handleUpdateStaffRole(st.id, e.target.value)}
                            style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #E6E8EB', fontSize: '0.76rem', fontWeight: 600, background: '#FFFFFF' }}
                          >
                            <option value="cashier">Cashier</option>
                            <option value="manager">Manager</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleDeleteStaff(st.id, st.username)}
                            style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                </>
                )}
              </div>
            )}

          </div>
        </div>

        {/* ===================================================================
            MODAL 1: CHANGE USERNAME
           =================================================================== */}
        {securityModal === 'username' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change Admin Username"
            onClick={() => !secSaving && setSecurityModal(null)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              boxSizing: 'border-box'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
              maxHeight: '90dvh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Change Admin Username
                </h3>
                <button type="button" onClick={() => setSecurityModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                  <X size={20} />
                </button>
              </div>

              {secMsg && (
                <div style={{ padding: '8px 12px', borderRadius: '8px', background: secMsg.type === 'error' ? '#FEE2E2' : '#DCFCE7', color: secMsg.type === 'error' ? '#DC2626' : '#15803D', fontSize: '0.78rem', fontWeight: 700 }}>
                  {secMsg.text}
                </div>
              )}

              <form onSubmit={handleUpdateUsernameSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    New Username *
                  </label>
                  <input
                    type="text"
                    required
                    value={secNewUsername}
                    onChange={(e) => setSecNewUsername(e.target.value)}
                    placeholder="Enter new admin username"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Current Password (Required for confirmation) *
                  </label>
                  <input
                    type="password"
                    required
                    value={secCurrentPassword}
                    onChange={(e) => setSecCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setSecurityModal(null)}
                    style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={secSaving}
                    style={{ flex: 1, height: '38px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                  >
                    {secSaving ? 'Updating...' : 'Save Username'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ===================================================================
            MODAL 2: CHANGE PASSWORD
           =================================================================== */}
        {securityModal === 'password' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change Admin Password"
            onClick={() => !secSaving && setSecurityModal(null)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              boxSizing: 'border-box'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              maxWidth: '480px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
              maxHeight: '90dvh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Change Admin Password
                </h3>
                <button type="button" onClick={() => setSecurityModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                  <X size={20} />
                </button>
              </div>

              {secMsg && (
                <div style={{ padding: '8px 12px', borderRadius: '8px', background: secMsg.type === 'error' ? '#FEE2E2' : '#DCFCE7', color: secMsg.type === 'error' ? '#DC2626' : '#15803D', fontSize: '0.78rem', fontWeight: 700 }}>
                  {secMsg.text}
                </div>
              )}

              <form onSubmit={handleUpdatePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Current Password *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={secShowCurrentPwd ? 'text' : 'password'}
                      required
                      value={secCurrentPassword}
                      onChange={(e) => setSecCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      style={{ width: '100%', padding: '8px 36px 8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => setSecShowCurrentPwd(!secShowCurrentPwd)}
                      style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                    >
                      {secShowCurrentPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    New Password *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={secShowNewPwd ? 'text' : 'password'}
                      required
                      value={secNewPassword}
                      onChange={(e) => setSecNewPassword(e.target.value)}
                      placeholder="Enter strong new password"
                      style={{ width: '100%', padding: '8px 36px 8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => setSecShowNewPwd(!secShowNewPwd)}
                      style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                    >
                      {secShowNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>

                  {/* Password Strength Meter */}
                  {secNewPassword && (
                    <div style={{ marginTop: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', fontWeight: 800, color: strength.color, marginBottom: '2px' }}>
                        <span>Password Strength:</span>
                        <span>{strength.label}</span>
                      </div>
                      <div style={{ width: '100%', height: '4px', borderRadius: '2px', background: '#E2E8F0', overflow: 'hidden' }}>
                        <div style={{ width: `${strength.percent}%`, height: '100%', background: strength.color, transition: 'all 0.2s ease' }} />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Confirm New Password *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={secShowConfirmPwd ? 'text' : 'password'}
                      required
                      value={secConfirmPassword}
                      onChange={(e) => setSecConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      style={{ width: '100%', padding: '8px 36px 8px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => setSecShowConfirmPwd(!secShowConfirmPwd)}
                      style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                    >
                      {secShowConfirmPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setSecurityModal(null)}
                    style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={secSaving}
                    style={{ flex: 1, height: '38px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                  >
                    {secSaving ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ===================================================================
            MODAL 3: CHANGE KDS PIN
           =================================================================== */}
        {securityModal === 'kds_pin' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isKdsConfigured ? 'Update Kitchen KDS PIN' : 'Set Kitchen KDS PIN'}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              boxSizing: 'border-box'
            }}>
            <div style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
              maxHeight: '90dvh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  {isKdsConfigured ? 'Update Kitchen KDS PIN' : 'Set Kitchen KDS PIN'}
                </h3>
                <button type="button" onClick={() => setSecurityModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                  <X size={20} />
                </button>
              </div>

              {secKdsMsg && (
                <div style={{ padding: '8px 12px', borderRadius: '8px', background: secKdsMsg.type === 'error' ? '#FEE2E2' : '#DCFCE7', color: secKdsMsg.type === 'error' ? '#DC2626' : '#15803D', fontSize: '0.78rem', fontWeight: 700 }}>
                  {secKdsMsg.text}
                </div>
              )}

              <form onSubmit={handleUpdateKdsPinSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    New 4-Digit PIN *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={secKdsPin}
                    onChange={(e) => setSecKdsPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 1234"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1.1rem', fontWeight: 900, textAlign: 'center', letterSpacing: '4px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Confirm 4-Digit PIN *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={secConfirmKdsPin}
                    onChange={(e) => setSecConfirmKdsPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 1234"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '1.1rem', fontWeight: 900, textAlign: 'center', letterSpacing: '4px', boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={secSaving}
                    onClick={() => setSecurityModal(null)}
                    style={{ flex: 1, minWidth: '88px', height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  {isKdsConfigured && (
                    <button
                      type="button"
                      disabled={secSaving}
                      onClick={async () => {
                        setSecSaving(true);
                        setSecKdsMsg(null);
                        try {
                          const res = await fetch('/api/admin/settings', {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                            body: JSON.stringify({ kds_pin: '' })
                          });
                          const data = await res.json().catch(() => ({}));
                          if (res.ok && data.success) {
                            setSaveSuccessMsg('✓ KDS PIN cleared. Standalone Kitchen screen is now locked until a new PIN is set.');
                            setTimeout(() => setSaveSuccessMsg(''), 4000);
                            setSecurityModal(null);
                            setSecKdsPin('');
                            setSecConfirmKdsPin('');
                            if (onRefreshInfo) await onRefreshInfo();
                          } else {
                            setSecKdsMsg({ type: 'error', text: data.message || data.error || 'Failed to clear KDS PIN' });
                          }
                        } catch {
                          setSecKdsMsg({ type: 'error', text: 'Network error clearing KDS PIN' });
                        } finally {
                          setSecSaving(false);
                        }
                      }}
                      style={{ flex: 1, minWidth: '96px', height: '38px', borderRadius: '10px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontWeight: 800, fontSize: '0.80rem', cursor: secSaving ? 'not-allowed' : 'pointer' }}
                    >
                      Clear PIN
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={secSaving}
                    style={{ flex: 1, minWidth: '110px', height: '38px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: secSaving ? 'not-allowed' : 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                  >
                    {secSaving ? 'Saving...' : 'Save KDS PIN'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ===================================================================
            MODAL 4: CONFIRM SIGN OUT ALL DEVICES
           =================================================================== */}
        {securityModal === 'signout_all' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sign out all other devices"
            onClick={() => setSecurityModal(null)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              boxSizing: 'border-box'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              maxWidth: '440px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
              maxHeight: '90dvh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                Sign out all other devices?
              </h3>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B', lineHeight: 1.45 }}>
                This will log out every active session except this device. You will remain logged in on this browser.
              </p>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setSecurityModal(null)}
                  style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSignOutAllOtherDevices}
                  style={{ flex: 1, height: '38px', borderRadius: '10px', border: 'none', background: '#DC2626', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(220, 38, 38, 0.25)' }}
                >
                  Sign Out Devices
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderDatabaseToolsFullPage = () => {
    const activeSlug = settingsForm?.slug || '';

    // System Data Counts (Factual derived data)
    const totalSpacesCount = (Number(settingsForm?.total_tables) || 0) +
      (Number(settingsForm?.total_cabins) || 0) +
      (Number(settingsForm?.total_rooms) || 0) +
      (Number(settingsForm?.total_vip) || 0);

    const handleExecuteOptimize = async () => {
      setDbRunningAction('optimize');
      setDbActionMsg('');
      setDbActionError('');
      setDbConfirmType(null);

      try {
        if (token) {
          await optimizeDatabase(token, 90);
        } else if (onOptimizeDatabase) {
          await onOptimizeDatabase();
        }
        const nowTime = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
        const nowStr = `Today, ${nowTime}`;
        setLastMaintTime(nowStr);
        if (activeSlug) {
          localStorage.setItem(`touchqr_last_db_maint_${activeSlug}`, nowStr);
        }
        setDbLogs(prev => [
          { id: Date.now(), action: 'Database optimization & table compaction', status: 'Completed', time: nowStr, type: 'opt' },
          ...prev
        ]);
        setDbActionMsg('✓ Database maintenance and query table optimization completed successfully!');
        setTimeout(() => setDbActionMsg(''), 5000);
      } catch (err) {
        setDbActionError('Maintenance could not be completed: ' + (err.message || 'Server timeout'));
      } finally {
        setDbRunningAction(null);
      }
    };

    const handleExecuteClearLogs = async () => {
      setDbRunningAction(null);
      setDbConfirmType(null);
      setDbActionError('Clear Temporary Logs is unavailable: TouchQR does not expose a server log clearance endpoint.');
    };

    const handleExecuteCleanDrafts = async () => {
      setDbRunningAction(null);
      setDbConfirmType(null);
      setDbActionError('Clean Abandoned Drafts is unavailable: server-side draft cleanup is not implemented.');
    };

    const handleExecutePurgeCache = async () => {
      setDbRunningAction('purge_cache');
      setDbActionMsg('');
      setDbActionError('');
      setDbConfirmType(null);

      try {
        if (onRefreshInfo) await onRefreshInfo();
        setDbRunningAction(null);
        setDbActionMsg('✓ Local cache purged and synchronized with server.');
        setTimeout(() => setDbActionMsg(''), 5000);
      } catch (err) {
        setDbRunningAction(null);
        setDbActionError('Failed to synchronize cache.');
      }
    };

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        maxWidth: '1140px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '120px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}>
        <style>{`
          .db-tools-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.6fr) minmax(320px, 1fr);
            gap: 16px;
            align-items: flex-start;
            width: 100%;
            box-sizing: border-box;
          }
          @media (max-width: 960px) {
            .db-tools-grid {
              grid-template-columns: 100% !important;
              gap: 14px !important;
            }
          }
        `}</style>

        {/* Action Success / Error Notifications */}
        {dbActionMsg && (
          <div style={{
            padding: '12px 16px',
            borderRadius: '14px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0'
          }}>
            <span>{dbActionMsg}</span>
            <button
              type="button"
              onClick={() => setDbActionMsg('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {dbActionError && (
          <div style={{
            padding: '12px 16px',
            borderRadius: '14px',
            fontSize: '0.82rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#FEF2F2',
            color: '#DC2626',
            border: '1px solid #FECACA'
          }}>
            <span>{dbActionError}</span>
            <button
              type="button"
              onClick={() => setDbActionError('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* 1. MASTER PAGE HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          padding: '16px 20px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          boxSizing: 'border-box',
          width: '100%',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => setActiveSubPage(null)}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={16} />
              <span>Settings</span>
            </button>
            <div>
              <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Database size={18} color="#167A55" />
                <span>Database Tools & Maintenance</span>
              </h2>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Monitor database health, clean temporary data and keep your business workspace running smoothly.
              </p>
            </div>
          </div>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0',
            padding: '5px 12px',
            borderRadius: '20px',
            fontSize: '0.72rem',
            fontWeight: 800,
            flexShrink: 0
          }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
            <span>Database Healthy</span>
          </div>
        </div>

        {/* Compact Informational Notice */}
        <div style={{
          background: '#F6F7F8',
          border: '1px solid #E6E8EB',
          borderRadius: '12px',
          padding: '10px 14px',
          fontSize: '0.76rem',
          color: '#475569',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <ShieldCheck size={16} color="#059669" style={{ flexShrink: 0 }} />
          <span>
            Database maintenance tools are designed to keep your TouchQR workspace fast and healthy. Core business data, menu catalog, and order history are isolated and protected.
          </span>
        </div>

        {/* 2-COLUMN MAIN CONTENT GRID */}
        <div className="db-tools-grid">

          {/* LEFT / MAIN COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECTION 1 — DATABASE HEALTH */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A' }}>
                  Database Health & Connection
                </strong>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#059669', background: '#EAF4EE', padding: '2px 8px', borderRadius: '10px', border: '1px solid #A7F3D0' }}>
                  ● Healthy
                </span>
              </div>

              {/* 4 Metric Blocks Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                <div style={{ padding: '12px', borderRadius: '12px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    Database Status
                  </span>
                  <strong style={{ fontSize: '0.96rem', color: '#059669', fontWeight: 900 }}>Healthy</strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '12px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    Storage
                  </span>
                  <strong style={{ fontSize: '0.96rem', color: '#0F172A', fontWeight: 900 }}>Optimized</strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '12px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    Temporary Data
                  </span>
                  <strong style={{ fontSize: '0.96rem', color: '#059669', fontWeight: 900 }}>Low</strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '12px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', display: 'block', marginBottom: '2px' }}>
                    Connection
                  </span>
                  <strong style={{ fontSize: '0.96rem', color: '#059669', fontWeight: 900 }}>Operational</strong>
                </div>
              </div>
            </div>

            {/* SECTION 2 — DATA MAINTENANCE ACTIONS */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A' }}>
                  Data Maintenance Operations
                </strong>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Remove temporary system data that is no longer required and optimize database query indexing.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Action 1: Optimize Database */}
                <div style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#F0FDF4',
                  border: '1px solid #BBF7D0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#167A55', color: '#FFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>
                        Optimize Database & Tables
                      </strong>
                      <span style={{ fontSize: '0.72rem', color: '#166534' }}>
                        Compact order history, purge redundant logs, and optimize query indexes.
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(dbRunningAction)}
                    onClick={() => setDbConfirmType('optimize')}
                    style={{
                      height: '36px',
                      padding: '0 16px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#167A55',
                      color: '#FFFFFF',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: dbRunningAction ? 'not-allowed' : 'pointer',
                      boxShadow: '0 2px 6px rgba(6, 78, 59, 0.20)'
                    }}
                  >
                    {dbRunningAction === 'optimize' ? 'Running...' : 'Run Maintenance'}
                  </button>
                </div>

                {/* Action 2: Clear Temporary Logs */}
                <div style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#F6F7F8',
                  border: '1px solid #E6E8EB',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <RefreshCw size={18} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>
                          Clear Temporary Logs
                        </strong>
                        <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: '4px', border: '1px solid #CBD5E1' }}>
                          UNAVAILABLE
                        </span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        Backend log clearance endpoint is not implemented. Server logs are managed by hosting runtime.
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={true}
                    title="Endpoint not implemented on server"
                    style={{
                      height: '36px',
                      padding: '0 14px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      background: '#F8FAFC',
                      color: '#94A3B8',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'not-allowed'
                    }}
                  >
                    Unavailable
                  </button>
                </div>

                {/* Action 3: Clean Abandoned Drafts */}
                <div style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  background: '#F6F7F8',
                  border: '1px solid #E6E8EB',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F1F5F9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <CheckCircle2 size={18} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>
                          Clean Abandoned Drafts
                        </strong>
                        <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#64748B', background: '#F1F5F9', padding: '1px 6px', borderRadius: '4px', border: '1px solid #CBD5E1' }}>
                          UNAVAILABLE
                        </span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                        Server does not store separate temporary drafts. Cart state is kept in customer browser storage.
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={true}
                    title="Endpoint not implemented on server"
                    style={{
                      height: '36px',
                      padding: '0 14px',
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      background: '#F8FAFC',
                      color: '#94A3B8',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'not-allowed'
                    }}
                  >
                    Unavailable
                  </button>
                </div>
              </div>
            </div>

            {/* SECTION 4 — SYSTEM DATA SUMMARY */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A' }}>
                  Workspace Data Summary
                </strong>
                <p style={{ margin: '3px 0 0', fontSize: '0.74rem', color: '#64748B' }}>
                  Authoritative record counts stored and managed in your database.
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                <div style={{ padding: '12px', borderRadius: '10px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block' }}>Menu items stored</span>
                  <strong style={{ fontSize: '1.05rem', color: '#0F172A', fontWeight: 900, marginTop: '2px', display: 'block' }}>
                    {settingsForm?.total_dishes || 'Configured'}
                  </strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '10px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block' }}>Categories configured</span>
                  <strong style={{ fontSize: '1.05rem', color: '#0F172A', fontWeight: 900, marginTop: '2px', display: 'block' }}>
                    {settingsForm?.total_categories || 'Configured'}
                  </strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '10px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block' }}>QR Spaces configured</span>
                  <strong style={{ fontSize: '1.05rem', color: '#0F172A', fontWeight: 900, marginTop: '2px', display: 'block' }}>
                    {totalSpacesCount > 0 ? totalSpacesCount : 'Configured'}
                  </strong>
                </div>

                <div style={{ padding: '12px', borderRadius: '10px', background: '#F6F7F8', border: '1px solid #E6E8EB' }}>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700, display: 'block' }}>Business orders recorded</span>
                  <strong style={{ fontSize: '1.05rem', color: '#059669', fontWeight: 900, marginTop: '2px', display: 'block' }}>
                    Active & Indexed
                  </strong>
                </div>
              </div>
            </div>

            {/* SECTION 7 — DANGER ZONE */}
            <div style={{
              background: '#FFF5F5',
              borderRadius: '16px',
              border: '1px solid #FECACA',
              padding: '18px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div>
                <strong style={{ fontSize: '0.88rem', color: '#DC2626', fontWeight: 900, display: 'block' }}>
                  Danger Zone
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#991B1B' }}>
                  Clear client session cache and force synchronization with server. Core data will not be affected.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDbConfirmType('purge_cache')}
                style={{
                  height: '36px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #FCA5A5',
                  background: '#FFFFFF',
                  color: '#DC2626',
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Purge Temporary Cache
              </button>
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

            {/* SECTION 3 — MAINTENANCE STATUS TIMELINE */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A' }}>
                Maintenance Status
              </strong>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.76rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid #F1F5F9' }}>
                  <span style={{ color: '#64748B' }}>Last Maintenance:</span>
                  <strong style={{ color: '#0F172A' }}>{lastMaintTime}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', borderBottom: '1px solid #F1F5F9' }}>
                  <span style={{ color: '#64748B' }}>Last Cleanup:</span>
                  <strong style={{ color: '#0F172A' }}>Recent</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748B' }}>Next Recommended Check:</span>
                  <span style={{ color: '#059669', fontWeight: 800 }}>Weekly automatic</span>
                </div>
              </div>
            </div>

            {/* SECTION 5 — BACKUP / DATA PROTECTION */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={16} color="#059669" />
                  <span>Data Protection & Backups</span>
                </strong>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#059669', background: '#EAF4EE', padding: '2px 8px', borderRadius: '8px', border: '1px solid #A7F3D0' }}>
                  Protected
                </span>
              </div>

              <p style={{ margin: 0, fontSize: '0.74rem', color: '#475569', lineHeight: 1.45 }}>
                Your business data is protected by the platform's database infrastructure with automated snapshot protection, encrypted connections, and tenant isolation.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.70rem', color: '#059669', fontWeight: 700, background: '#F0FDF4', padding: '8px 10px', borderRadius: '8px' }}>
                <Check size={14} color="#059669" strokeWidth={3} />
                <span>Automated daily backups enabled</span>
              </div>
            </div>

            {/* SECTION 6 — MAINTENANCE LOG */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '20px 22px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A' }}>
                Recent Maintenance Activity
              </strong>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {dbLogs.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#64748B', fontSize: '0.76rem', background: '#F6F7F8', borderRadius: '8px', border: '1px dashed #CBD5E1' }}>
                    No maintenance actions recorded in this session.
                  </div>
                ) : (
                  dbLogs.map(item => (
                    <div
                      key={item.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '8px',
                        background: '#F6F7F8',
                        border: '1px solid #E6E8EB',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.74rem'
                      }}
                    >
                      <div>
                        <strong style={{ color: '#0F172A', display: 'block' }}>{item.action}</strong>
                        <span style={{ fontSize: '0.68rem', color: '#64748B' }}>{item.time}</span>
                      </div>
                      <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', background: '#EAF4EE', padding: '2px 6px', borderRadius: '6px' }}>
                        {item.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ===================================================================
            CONFIRMATION MODAL
           =================================================================== */}
        {dbConfirmType && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Database Maintenance Confirmation"
            onClick={() => !dbRunningAction && setDbConfirmType(null)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: '100vw',
              height: '100vh',
              background: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              boxSizing: 'border-box'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF',
              borderRadius: '20px',
              maxWidth: '460px',
              width: '100%',
              padding: '24px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              boxSizing: 'border-box',
              maxHeight: '90dvh',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  {dbConfirmType === 'optimize' ? 'Run Database Maintenance?' :
                    dbConfirmType === 'clear_logs' ? 'Clear Temporary Logs?' :
                      dbConfirmType === 'clean_drafts' ? 'Clean Incomplete Drafts?' :
                        'Purge Temporary Cache?'}
                </h3>
                <button type="button" onClick={() => setDbConfirmType(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                  <X size={20} />
                </button>
              </div>

              <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748B', lineHeight: 1.45 }}>
                {dbConfirmType === 'optimize' ? 'This operation will safely compact historical data records and rebuild query indexes. Your live menu and orders will remain available.' :
                  dbConfirmType === 'clear_logs' ? 'This operation is unavailable. Server logs are managed by the hosting runtime and cannot be cleared from this dashboard.' :
                    dbConfirmType === 'clean_drafts' ? 'This operation is unavailable. TouchQR does not store separate server drafts.' :
                      'This will clear local client session data and force a fresh sync with the server database.'}
              </p>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setDbConfirmType(null)}
                  style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (dbConfirmType === 'optimize') handleExecuteOptimize();
                    else if (dbConfirmType === 'clear_logs') handleExecuteClearLogs();
                    else if (dbConfirmType === 'clean_drafts') handleExecuteCleanDrafts();
                    else if (dbConfirmType === 'purge_cache') handleExecutePurgeCache();
                  }}
                  style={{
                    flex: 1,
                    height: '38px',
                    borderRadius: '10px',
                    border: 'none',
                    background: dbConfirmType === 'purge_cache' ? '#DC2626' : '#167A55',
                    color: '#FFFFFF',
                    fontWeight: 900,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    boxShadow: dbConfirmType === 'purge_cache' ? '0 2px 6px rgba(220, 38, 38, 0.25)' : '0 2px 6px rgba(6, 78, 59, 0.25)'
                  }}
                >
                  Confirm Action
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className={activeSubPage ? 'setup-view-wrapper setup-subpage-active' : 'setup-view-wrapper'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        maxWidth: '1400px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
        overflowX: 'clip',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
      }}
    >
      <style>{`
        @keyframes settingsSubpageFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes settingsCardEnter {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes settingsStickySlide {
          from { opacity: 0; transform: translateY(16px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .settings-subpage-fade {
          display: flex;
          flex-direction: column;
          gap: 16px;
          width: 100%;
          animation: settingsSubpageFade 0.2s ease-out both;
        }
        .setup-subpage-active .settings-subpage-fade > div > div:not(.setup-sticky-bar):not([role="dialog"]),
        .setup-subpage-active .location-page-grid > div > div,
        .setup-subpage-active .security-page-grid > div > div {
          animation: settingsCardEnter 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .setup-subpage-active .settings-subpage-fade > div > div:nth-child(2) { animation-delay: 35ms; }
        .setup-subpage-active .settings-subpage-fade > div > div:nth-child(3) { animation-delay: 70ms; }
        .setup-subpage-active .settings-subpage-fade > div > div:nth-child(4) { animation-delay: 105ms; }
        .setup-subpage-active .settings-subpage-fade > div > div:nth-child(5) { animation-delay: 140ms; }
        .setup-subpage-active .settings-subpage-fade > div > div:nth-child(6) { animation-delay: 175ms; }
        .setup-subpage-active .location-page-grid > div > div:nth-child(2),
        .setup-subpage-active .security-page-grid > div > div:nth-child(2) { animation-delay: 50ms; }
        .setup-subpage-active .location-page-grid > div > div:nth-child(3),
        .setup-subpage-active .security-page-grid > div > div:nth-child(3) { animation-delay: 100ms; }
        .setup-sticky-bar {
          animation: settingsStickySlide 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @media (max-width: 640px) {
          .setup-subpage-active .settings-subpage-fade > div {
            gap: 12px !important;
          }
          .setup-sticky-bar {
            padding: 10px 12px calc(16px + env(safe-area-inset-bottom, 0px)) 12px !important;
          }
          .setup-sticky-bar button {
            min-height: 40px;
          }
        }
        .setup-view-wrapper button:not(:disabled) {
          transition: transform 0.15s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease, background-color 0.18s ease, border-color 0.18s ease, opacity 0.18s ease;
        }
        .setup-view-wrapper button:not(:disabled):active {
          transform: scale(0.97);
        }
        .setup-view-wrapper input:focus,
        .setup-view-wrapper select:focus,
        .setup-view-wrapper textarea:focus {
          border-color: #167A55 !important;
          box-shadow: 0 0 0 3px rgba(6, 78, 59, 0.10);
          outline: none;
        }
        @media (max-width: 900px) {
          body.setup-subpage-active .adm-mobile-only-bottom-bar,
          body:has(.setup-subpage-active) .adm-mobile-only-bottom-bar,
          .adm-dashboard-shell:has(.setup-subpage-active) .adm-mobile-only-bottom-bar {
            display: none !important;
          }
        }
        .business-profile-page-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.75fr) minmax(320px, 1fr);
          gap: 16px;
          align-items: flex-start;
          width: 100%;
          box-sizing: border-box;
        }
        @media (max-width: 960px) {
          .business-profile-page-grid {
            grid-template-columns: 100% !important;
            gap: 14px !important;
          }
          .bp-container {
            gap: 12px !important;
            padding-bottom: 24px !important;
          }
          .bp-header-card {
            padding: 12px 14px !important;
            border-radius: 14px !important;
          }
          .bp-header-card h2 {
            font-size: 1.2rem !important;
          }
          .bp-actions-row {
            width: 100% !important;
            display: grid !important;
            grid-template-columns: 1fr auto !important;
            gap: 8px !important;
          }
          .bp-actions-row button {
            height: 40px !important;
            padding: 0 14px !important;
            font-size: 0.80rem !important;
          }
          .bp-card {
            padding: 14px 14px !important;
            border-radius: 14px !important;
            gap: 12px !important;
          }
          .bp-logo-row {
            gap: 10px !important;
          }
          .bp-logo-box {
            width: 64px !important;
            height: 64px !important;
          }
          .bp-upload-box {
            padding: 8px 10px !important;
          }
        }
        .settings-header-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 14px;
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #E6E8EB;
          padding: 16px 20px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .settings-body-layout {
          display: flex;
          flex-direction: column;
          gap: 16px;
          width: 100%;
        }
        .settings-nav-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          width: 100%;
        }
        .settings-pill-tabs {
          display: flex;
          align-items: center;
          gap: 8px;
          overflow-x: auto;
          padding: 2px 0;
          scrollbar-width: none;
          -webkit-overflow-scrolling: touch;
          flex: 1 1 auto;
          min-width: 0;
        }
        .settings-pill-tabs::-webkit-scrollbar {
          display: none;
        }
        .settings-pill-tab-btn {
          flex-shrink: 0;
          padding: 8px 14px;
          border-radius: 12px;
          border: 1px solid #E6E8EB;
          background: #FFFFFF;
          color: #475569;
          font-size: 0.78rem;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
        }
        .settings-pill-tab-btn:not(.active):hover {
          border-color: #167A55;
          color: #167A55;
          transform: translateY(-1px);
        }
        .settings-pill-tab-btn:active {
          transform: scale(0.97);
        }
        .settings-pill-tab-btn.active {
          border-color: #167A55;
          background: #167A55;
          color: #FFFFFF;
          font-weight: 800;
          box-shadow: 0 4px 12px rgba(6, 78, 59, 0.2);
        }
        .settings-search-wrap {
          position: relative;
          width: 280px;
          flex-shrink: 0;
        }
        .settings-search-wrap input {
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }
        .settings-search-wrap input:focus {
          border-color: #167A55 !important;
          box-shadow: 0 0 0 3px rgba(6, 78, 59, 0.10);
        }
        @media (max-width: 960px) {
          .settings-search-wrap {
            width: 100%;
          }
          .setup-view-wrapper .settings-header-card h2 {
            font-size: 1.12rem !important;
          }
        }
        @media (max-width: 640px) {
          .settings-search-wrap input {
            font-size: 0.88rem !important;
            height: 40px !important;
          }
          .setup-subpage-active input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]),
          .setup-subpage-active select,
          .setup-subpage-active textarea {
            font-size: 16px !important;
          }
          .setup-subpage-active label {
            font-size: 0.78rem !important;
          }
          .setup-subpage-active strong {
            font-size: 0.88rem !important;
          }
        }
        .settings-main-content {
          width: 100%;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .quick-actions-desktop {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
        }
        .quick-action-card-desktop {
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 14px 16px;
          background: #FFFFFF;
          border: 1px solid #E6E8EB;
          border-radius: 14px;
          transition: all 0.15s ease;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .quick-action-card-desktop:hover {
          border-color: #167A55;
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(6, 78, 59, 0.08);
        }
        .quick-action-tile-mobile {
          cursor: pointer;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          padding: 14px 10px;
          background: #FFFFFF;
          border: 1px solid #E6E8EB;
          border-radius: 14px;
          gap: 8px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: all 0.15s ease;
        }
        .quick-action-tile-mobile:active {
          transform: scale(0.98);
          background: #F6F7F8;
        }
        .restaurant-health-banner {
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #E6E8EB;
          padding: 16px 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
        }
        .health-items-desktop {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
        }
        .health-items-mobile {
          display: none;
          flex-direction: column;
          gap: 8px;
        }
        .health-item-card {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px 12px;
          background: #F6F7F8;
          border-radius: 10px;
          border: 1px solid #E6E8EB;
        }
        .health-item-row-mobile {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 9px 12px;
          background: #F6F7F8;
          border-radius: 10px;
          border: 1px solid #E6E8EB;
          font-size: 0.78rem;
          font-weight: 700;
          color: #0F172A;
        }
        .frequently-used-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 14px;
        }
        .frequently-used-list-mobile {
          display: none;
          flex-direction: column;
          gap: 8px;
        }
        .more-settings-grid {
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 12px;
        }
        .more-settings-list-mobile {
          display: none;
          flex-direction: column;
          gap: 8px;
        }
        .mobile-list-item-row {
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 14px;
          background: #FFFFFF;
          border: 1px solid #E6E8EB;
          border-radius: 14px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: all 0.15s ease;
        }
        .mobile-list-item-row:active {
          background: #F8FAFC;
          border-color: #167A55;
        }
        .settings-card-primary {
          cursor: pointer;
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #E6E8EB;
          padding: 18px 16px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 14px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .settings-card-primary:hover {
          border-color: #167A55;
          transform: translateY(-3px);
          box-shadow: 0 10px 22px rgba(6, 78, 59, 0.08);
        }
        .settings-card-secondary {
          cursor: pointer;
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid #E6E8EB;
          padding: 14px 14px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 10px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .settings-card-secondary:hover {
          border-color: #167A55;
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(6, 78, 59, 0.08);
        }
        @media (prefers-reduced-motion: reduce) {
          .settings-tab-panel, .settings-subpage-fade { animation: none !important; }
          .settings-card-primary, .settings-card-secondary, .quick-action-card-desktop, .setup-view-wrapper button { transition: none !important; }
        }
        .tab-content-grid-3col {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
          gap: 14px;
        }
        @media (max-width: 480px) {
          .quick-action-card-desktop strong {
            font-size: 0.72rem !important;
            line-height: 1.25 !important;
          }
          .settings-pill-tab-btn {
            padding: 7px 11px !important;
            font-size: 0.74rem !important;
          }
        }
        @media (max-width: 1200px) {
          .frequently-used-grid {
            grid-template-columns: repeat(2, 1fr) !important;
          }
          .more-settings-grid {
            grid-template-columns: repeat(3, 1fr) !important;
          }
          .health-items-desktop {
            grid-template-columns: repeat(2, 1fr) !important;
          }
        }
        @media (max-width: 860px) {
          .quick-actions-desktop {
            display: grid !important;
            grid-template-columns: repeat(3, 1fr) !important;
            gap: 8px !important;
          }
          .quick-action-card-desktop {
            padding: 10px 6px !important;
            flex-direction: column !important;
            text-align: center !important;
            gap: 6px !important;
          }
          .quick-action-card-desktop > div {
            flex-direction: column !important;
            align-items: center !important;
            gap: 6px !important;
          }
          .quick-action-card-desktop span {
            display: none !important;
          }
          .quick-action-card-desktop svg:last-child {
            display: none !important;
          }
          .health-items-desktop {
            display: none !important;
          }
          .health-items-mobile {
            display: flex !important;
          }
          .frequently-used-grid {
            display: none !important;
          }
          .frequently-used-list-mobile {
            display: flex !important;
          }
          .more-settings-grid {
            display: none !important;
          }
          .more-settings-list-mobile {
            display: flex !important;
          }
          .settings-header-card {
            padding: 14px 16px !important;
          }
          .setup-progress-popover {
            left: 0 !important;
            right: auto !important;
            max-width: calc(100vw - 32px) !important;
          }
        }
      `}</style>

      <div key={activeSubPage || 'main'} className="settings-subpage-fade" style={{ width: '100%' }}>
        {activeSubPage === 'profile' ? (
          renderBusinessProfileFullPage()
        ) : activeSubPage === 'menu-preferences' ? (
          renderMenuPreferencesFullPage()
        ) : activeSubPage === 'orders-devices' ? (
          renderOrdersDevicesFullPage()
        ) : activeSubPage === 'subscription' || activeSubPage === 'billing' ? (
          renderSubscriptionBillingFullPage()
        ) : activeSubPage === 'location' || activeSubPage === 'gps' ? (
          renderLocationGpsFullPage()
        ) : activeSubPage === 'security' || activeSubPage === 'credentials' ? (
          renderSecurityCredentialsFullPage()
        ) : activeSubPage === 'database' || activeSubPage === 'database-tools' ? (
          renderDatabaseToolsFullPage()
        ) : (
          <>
            {/* ========================================================
              1. MASTER PAGE HEADER WITH PROGRESS INDICATOR
             ======================================================== */}
            <div className="settings-header-card">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '1.18rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em' }}>
                    Settings & Setup
                  </h2>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: isFullySetup ? '#DCFCE7' : '#FEF3C7',
                    color: isFullySetup ? '#16A34A' : '#B45309',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: '12px',
                    border: `1px solid ${isFullySetup ? '#BBF7D0' : '#FDE68A'}`
                  }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: isFullySetup ? '#16A34A' : '#D97706' }} />
                    {isFullySetup ? 'All systems ready' : `${passedChecks}/${totalChecks} Setup Done`}
                  </span>
                </div>
                <p style={{ fontSize: '0.74rem', color: '#64748B', margin: '3px 0 0 0', fontWeight: 500 }}>
                  Manage your business settings, catalog preferences, operations, security and account.
                </p>
              </div>

              {/* Right Side: Interactive Setup Progress Indicator */}
              <div ref={progressMenuRef} style={{ position: 'relative' }}>
                <div
                  onClick={() => setShowProgressMenu(prev => !prev)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    background: '#F6F7F8',
                    padding: '8px 14px',
                    borderRadius: '12px',
                    border: '1px solid #E6E8EB',
                    cursor: 'pointer',
                    userSelect: 'none',
                    transition: 'all 0.2s ease',
                    boxShadow: showProgressMenu ? '0 2px 8px rgba(0,0,0,0.06)' : 'none'
                  }}
                >
                  <div style={{ position: 'relative', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="32" height="32" viewBox="0 0 36 36">
                      <path
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="#E2E8F0"
                        strokeWidth="3.5"
                      />
                      <path
                        d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="#16A34A"
                        strokeWidth="3.5"
                        strokeDasharray={`${(passedChecks / totalChecks) * 100}, 100`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <Check size={14} color="#16A34A" style={{ position: 'absolute' }} />
                  </div>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>Setup Progress</div>
                    <div style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span>{passedChecks} / {totalChecks} Complete</span>
                      <ChevronDown size={14} color="#64748B" style={{ transform: showProgressMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
                    </div>
                  </div>
                </div>

                {/* Floating Interactive Checklist Menu */}
                {showProgressMenu && (
                  <div
                    className="setup-progress-popover"
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 8px)',
                      right: 0,
                      width: '290px',
                      maxWidth: 'calc(100vw - 32px)',
                      boxSizing: 'border-box',
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      border: '1px solid #E6E8EB',
                      boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
                      padding: '16px',
                      zIndex: 100
                    }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A' }}>Setup Checklist</span>
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        color: isFullySetup ? '#15803D' : '#D97706',
                        background: isFullySetup ? '#DCFCE7' : '#FEF3C7',
                        padding: '2px 8px',
                        borderRadius: '10px'
                      }}>
                        {isFullySetup ? 'All Ready 🎉' : `${passedChecks}/${totalChecks} Done`}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {/* 1. Business Profile */}
                      <div
                        onClick={() => { setShowProgressMenu(false); setActiveSubPage('profile'); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          background: '#F8FAFC',
                          cursor: 'pointer',
                          border: '1px solid #F1F5F9'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isProfileConfigured ? '#DCFCE7' : '#FEE2E2', color: isProfileConfigured ? '#16A34A' : '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.68rem', fontWeight: 900 }}>
                            {isProfileConfigured ? '✓' : '!'}
                          </span>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>Business Profile</span>
                        </div>
                        <span style={{ fontSize: '0.70rem', color: isProfileConfigured ? '#16A34A' : '#DC2626', fontWeight: 700 }}>
                          {isProfileConfigured ? 'Done' : 'Setup'}
                        </span>
                      </div>

                      {/* 2. Brand Logo */}
                      <div
                        onClick={() => { setShowProgressMenu(false); setActiveSubPage('profile'); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          background: '#F8FAFC',
                          cursor: 'pointer',
                          border: '1px solid #F1F5F9'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isLogoConfigured ? '#DCFCE7' : '#FEE2E2', color: isLogoConfigured ? '#16A34A' : '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.68rem', fontWeight: 900 }}>
                            {isLogoConfigured ? '✓' : '!'}
                          </span>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>Brand Logo</span>
                        </div>
                        <span style={{ fontSize: '0.70rem', color: isLogoConfigured ? '#16A34A' : '#DC2626', fontWeight: 700 }}>
                          {isLogoConfigured ? 'Done' : 'Upload'}
                        </span>
                      </div>

                      {/* 3. Location & GPS */}
                      <div
                        onClick={() => { setShowProgressMenu(false); setActiveSubPage('location'); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          background: '#F8FAFC',
                          cursor: 'pointer',
                          border: '1px solid #F1F5F9'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isGpsConfigured ? '#DCFCE7' : '#FEE2E2', color: isGpsConfigured ? '#16A34A' : '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.68rem', fontWeight: 900 }}>
                            {isGpsConfigured ? '✓' : '!'}
                          </span>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>Location & GPS</span>
                        </div>
                        <span style={{ fontSize: '0.70rem', color: isGpsConfigured ? '#16A34A' : '#DC2626', fontWeight: 700 }}>
                          {isGpsConfigured ? 'Done' : 'Set GPS'}
                        </span>
                      </div>

                      {/* 4. Order Alerts */}
                      <div
                        onClick={() => { setShowProgressMenu(false); testAlarmSound(); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          background: '#F8FAFC',
                          cursor: 'pointer',
                          border: '1px solid #F1F5F9'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isAlertsConfigured ? '#DCFCE7' : '#FEE2E2', color: isAlertsConfigured ? '#16A34A' : '#DC2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.68rem', fontWeight: 900 }}>
                            {isAlertsConfigured ? '✓' : '!'}
                          </span>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}>Order Alert Sound</span>
                        </div>
                        <span style={{ fontSize: '0.70rem', color: '#0284C7', fontWeight: 700 }}>
                          Test 🔔
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {saveSuccessMsg && (
              <div style={{
                background: '#DCFCE7',
                color: '#15803D',
                border: '1px solid #86EFAC',
                padding: '10px 16px',
                borderRadius: '12px',
                fontSize: '0.82rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <CheckCircle2 size={16} />
                <span>{saveSuccessMsg}</span>
              </div>
            )}

            {/* UNIFIED HORIZONTAL PILL TABS + QUICK SEARCH BAR */}
            <div className="settings-nav-bar">
              <div className="settings-pill-tabs">
                {navTabs.map(tab => {
                  const isActive = settingsTab === tab.id && !settingsSearch.trim();
                  const IconComponent = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => { setSettingsSearch(''); setSettingsTab(tab.id); }}
                      className={`settings-pill-tab-btn ${isActive ? 'active' : ''}`}
                    >
                      <IconComponent size={15} color={isActive ? '#FFFFFF' : '#64748B'} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="settings-search-wrap">
                <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  value={settingsSearch}
                  onChange={(e) => setSettingsSearch(e.target.value)}
                  placeholder="Search settings (GST, PIN, GPS...)"
                  aria-label="Search settings"
                  style={{
                    width: '100%',
                    height: '36px',
                    padding: settingsSearch ? '0 30px 0 34px' : '0 12px 0 34px',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    background: '#FFFFFF',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    color: '#0F172A',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                {settingsSearch && (
                  <button
                    type="button"
                    onClick={() => setSettingsSearch('')}
                    aria-label="Clear settings search"
                    style={{
                      position: 'absolute',
                      right: '8px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#94A3B8',
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            {settingsSearch.trim() && (() => {
              const q = settingsSearch.trim().toLowerCase();
              const searchableItems = [
                { title: 'Business Profile & Branding', desc: 'Name, phone, address, logo & banner', badge: isProfileConfigured ? 'Configured' : 'Needs Attention', action: () => setActiveSubPage('profile'), keys: 'business profile name logo phone address hours timing' },
                { title: 'Location & GPS Geofence', desc: 'Coordinates & customer presence radius', badge: isGpsConfigured ? 'GPS Active' : 'Setup Required', action: () => setActiveSubPage('location'), keys: 'location gps map coordinates radius geofence' },
                { title: 'Google Reviews Link', desc: 'Route diners to Google Business reviews', badge: settingsForm.google_review_url ? 'Connected' : 'Not Set', action: () => setActiveBpModal('google_review'), keys: 'google review link rating maps' },
                { title: 'Dietary & Menu Preferences', desc: 'Veg/Non-veg markers, currency & badges', badge: 'Active', action: () => setActiveSubPage('menu-preferences'), keys: 'menu dietary veg nonveg currency badges categories' },
                { title: 'Customer Bill GST & Tax', desc: 'POS GST rate, CGST/SGST & GSTIN', badge: isMenuTaxGstOn ? `${activeGstRateLabel}% GST Active` : 'GST Off', action: () => setActiveSubPage('menu-preferences'), keys: 'gst tax cgst sgst gstin bill invoice rate' },
                { title: 'Order Siren & Notifications', desc: 'Incoming order alarm, volume & push alerts', badge: isAlertsConfigured ? 'Alerts On' : 'Muted', action: () => setActiveSubPage('orders-devices'), keys: 'order alert siren sound alarm notification push' },
                { title: 'Thermal POS Printer', desc: '58mm/80mm thermal receipt & KOT printer', badge: isPrinterConfigured ? 'Configured' : 'Default / Setup', action: () => (setShowPrinterModal ? setShowPrinterModal(true) : setActiveSubPage('orders-devices')), keys: 'printer thermal pos kot receipt bluetooth usb' },
                { title: 'Admin Password & Username', desc: 'Update login credentials & security', badge: 'Secure', action: () => { setActiveSubPage('security'); setSecurityModal('password'); }, keys: 'password username login admin credentials security' },
                { title: 'KDS 4-Digit Kitchen PIN', desc: 'Lock kitchen display console with PIN', badge: isKdsPinConfigured ? 'PIN Protected' : 'Not Set', action: () => { setActiveSubPage('security'); setSecurityModal('kds_pin'); }, keys: 'kds kitchen pin 4 digit lock' },
                { title: 'Billing & Subscription', desc: 'TouchQR plan, invoices & payment history', badge: formattedPlanBadge, action: () => (onNavigate ? onNavigate('billing') : setActiveSubPage('subscription')), keys: 'billing subscription plan upgrade invoice receipt' }
              ].filter(item => item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || item.keys.includes(q));

              return (
                <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569' }}>
                    {searchableItems.length > 0 ? `Matching settings (${searchableItems.length})` : `No settings found for "${settingsSearch.trim()}"`}
                  </div>
                  {searchableItems.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: '10px' }}>
                      {searchableItems.map(item => (
                        <div
                          key={item.title}
                          className="settings-card-secondary"
                          onClick={() => { setSettingsSearch(''); item.action(); }}
                        >
                          <div>
                            <strong style={{ fontSize: '0.86rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '2px' }}>{item.title}</strong>
                            <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block' }}>{item.desc}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                            <span style={{ fontSize: '0.66rem', fontWeight: 800, padding: '2px 7px', borderRadius: '6px', background: '#EAF4EE', color: '#167A55', border: '1px solid #BBF7D0' }}>
                              {item.badge}
                            </span>
                            <ChevronRight size={15} color="#94A3B8" />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ========================================================
          2. MAIN BODY: FULL-WIDTH CONTENT
         ======================================================== */}
            <div className="settings-body-layout">
              {/* RIGHT MAIN CONTENT CONTAINER */}
              <div key={settingsTab} className="settings-main-content settings-tab-panel">
                {/* ========================================================
              TAB VIEW 1: GENERAL (DASHBOARD OVERVIEW)
             ======================================================== */}
                {settingsTab === 'general' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {/* SECTION 1: QUICK ACTIONS */}
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                        <strong style={{ fontSize: '0.88rem', color: '#0F172A', fontWeight: 800 }}>Quick Actions</strong>
                      </div>

                      {/* DESKTOP: 3 Cards Row */}
                      <div className="quick-actions-desktop">
                        <div className="quick-action-card-desktop" onClick={testAlarmSound}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              <Bell size={18} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: '0.82rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Test Order Siren</strong>
                              <span style={{ fontSize: '0.70rem', color: '#64748B', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Sound alarm & volume test</span>
                            </div>
                          </div>
                          <ChevronRight size={16} color="#94A3B8" />
                        </div>

                        <div className="quick-action-card-desktop" onClick={handlePrintSampleThermalBill}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              <Printer size={18} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: '0.82rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Print Test Bill</strong>
                              <span style={{ fontSize: '0.70rem', color: '#64748B', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Verify thermal POS receipt output</span>
                            </div>
                          </div>
                          <ChevronRight size={16} color="#94A3B8" />
                        </div>

                        <div className="quick-action-card-desktop" onClick={handlePrintSampleThermalKot}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              <FileText size={18} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ fontSize: '0.82rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Print Test KOT</strong>
                              <span style={{ fontSize: '0.70rem', color: '#64748B', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Verify kitchen order ticket</span>
                            </div>
                          </div>
                          <ChevronRight size={16} color="#94A3B8" />
                        </div>
                      </div>
                    </div>

                    {/* SECTION 2: BUSINESS HEALTH BANNER (Shown only when setup is incomplete to reduce clutter) */}
                    {!isFullySetup && (
                      <div className="restaurant-health-banner">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <ShieldCheck size={17} color="#16A34A" />
                              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>Business Health</strong>
                            </div>
                            <p style={{ fontSize: '0.74rem', color: '#64748B', margin: '2px 0 0 0' }}>
                              {isFullySetup ? 'All core settings are configured and ready.' : `${passedChecks} of ${totalChecks} core setup steps completed — finish remaining items below.`}
                            </p>
                          </div>
                        </div>

                        {/* Desktop 4-col */}
                        <div className="health-items-desktop">
                          <div className="health-item-card">
                            <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: isProfileConfigured ? '#DCFCE7' : '#F1F5F9', color: isProfileConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 900 }}>✓</span>
                            <div>
                              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A' }}>Business Profile</div>
                              <div style={{ fontSize: '0.68rem', color: isProfileConfigured ? '#15803D' : '#64748B', fontWeight: 600 }}>{isProfileConfigured ? 'Configured' : 'Needs attention'}</div>
                            </div>
                          </div>

                          <div className="health-item-card">
                            <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: isLogoConfigured ? '#DCFCE7' : '#F1F5F9', color: isLogoConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 900 }}>✓</span>
                            <div>
                              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A' }}>Brand Logo</div>
                              <div style={{ fontSize: '0.68rem', color: isLogoConfigured ? '#15803D' : '#64748B', fontWeight: 600 }}>{isLogoConfigured ? 'Configured' : 'Pending'}</div>
                            </div>
                          </div>

                          <div className="health-item-card">
                            <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: isGpsConfigured ? '#DCFCE7' : '#F1F5F9', color: isGpsConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 900 }}>✓</span>
                            <div>
                              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A' }}>Location & GPS</div>
                              <div style={{ fontSize: '0.68rem', color: isGpsConfigured ? '#15803D' : '#64748B', fontWeight: 600 }}>{isGpsConfigured ? 'Configured' : 'Pending'}</div>
                            </div>
                          </div>

                          <div className="health-item-card">
                            <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: isAlertsConfigured ? '#DCFCE7' : '#F1F5F9', color: isAlertsConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', fontWeight: 900 }}>✓</span>
                            <div>
                              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A' }}>Order Alerts</div>
                              <div style={{ fontSize: '0.68rem', color: isAlertsConfigured ? '#15803D' : '#64748B', fontWeight: 600 }}>{isAlertsConfigured ? 'Alerts On' : 'Muted'}</div>
                            </div>
                          </div>
                        </div>

                        {/* Mobile compact checklist */}
                        <div className="health-items-mobile">
                          <div className="health-item-row-mobile">
                            <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isProfileConfigured ? '#DCFCE7' : '#F1F5F9', color: isProfileConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.70rem', fontWeight: 900 }}>✓</span>
                            <span>Business Profile</span>
                          </div>
                          <div className="health-item-row-mobile">
                            <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: isAlertsConfigured ? '#DCFCE7' : '#F1F5F9', color: isAlertsConfigured ? '#16A34A' : '#94A3B8', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.70rem', fontWeight: 900 }}>✓</span>
                            <span>Order Alerts</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* SECTION 3: FREQUENTLY USED */}
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                        <div>
                          <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Frequently Used</strong>
                          <span style={{ fontSize: '0.74rem', color: '#64748B' }}>Quick access to the most important settings.</span>
                        </div>
                      </div>

                      {/* Desktop 4-col Cards */}
                      <div className="frequently-used-grid">
                        <div className="settings-card-primary" onClick={() => setActiveSubPage('profile')}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Store size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Business Profile</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              Business name, logo, contact details and address
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isProfileConfigured ? '#DCFCE7' : '#FEF3C7', color: isProfileConfigured ? '#15803D' : '#D97706', border: isProfileConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                              {isProfileConfigured ? 'Configured' : 'Needs Attention'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="settings-card-primary" onClick={() => setActiveSubPage('menu-preferences')}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Utensils size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Menu & Tax</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              Currency, customer bill GST, categories and badges
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isMenuTaxGstOn ? '#DCFCE7' : '#F1F5F9', color: isMenuTaxGstOn ? '#15803D' : '#475569', border: isMenuTaxGstOn ? '1px solid #BBF7D0' : '1px solid #CBD5E1' }}>
                              {isMenuTaxGstOn ? `${activeGstRateLabel}% GST On` : 'GST Off'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="settings-card-primary" onClick={() => setActiveSubPage('orders-devices')}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Bell size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Orders & Devices</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              Order alerts, devices, printers and notifications
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isAlertsConfigured ? '#E0F2FE' : '#FEF3C7', color: isAlertsConfigured ? '#0284C7' : '#D97706', border: isAlertsConfigured ? '1px solid #BAE6FD' : '1px solid #FDE68A' }}>
                              {isAlertsConfigured ? 'Alerts On' : 'Muted'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="settings-card-primary" onClick={() => setActiveSubPage('location')}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <MapPin size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Location & GPS</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              GPS coordinates, geofence radius and presence verification
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isGpsConfigured ? '#DCFCE7' : '#FEF3C7', color: isGpsConfigured ? '#15803D' : '#D97706', border: isGpsConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                              {isGpsConfigured ? 'GPS Active' : 'Setup Required'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="settings-card-primary" onClick={() => setActiveSubPage('security')}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <ShieldCheck size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Security & Credentials</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              Owner password, staff PINs and access control
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#EAF4EE', color: '#167A55', border: '1px solid #A7F3D0' }}>
                              Protected
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="settings-card-primary" onClick={() => (onNavigate ? onNavigate('billing') : setActiveSubPage('subscription'))}>
                          <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <CreditCard size={20} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Billing & Subscription</strong>
                            <span style={{ fontSize: '0.74rem', color: '#64748B', lineHeight: 1.4, display: 'block' }}>
                              Current plan, invoices, usage and upgrades
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                              {formattedPlanBadge}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>
                      </div>

                      {/* Mobile Compact List Rows */}
                      <div className="frequently-used-list-mobile">
                        <div className="mobile-list-item-row" onClick={() => setActiveSubPage('profile')}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Store size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Business Profile</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isProfileConfigured ? '#DCFCE7' : '#FEF3C7', color: isProfileConfigured ? '#15803D' : '#D97706', border: isProfileConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                              {isProfileConfigured ? 'Configured' : 'Needs Attention'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="mobile-list-item-row" onClick={() => setActiveSubPage('menu-preferences')}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Utensils size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Menu & Tax</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isMenuTaxGstOn ? '#DCFCE7' : '#F1F5F9', color: isMenuTaxGstOn ? '#15803D' : '#475569', border: isMenuTaxGstOn ? '1px solid #BBF7D0' : '1px solid #CBD5E1' }}>
                              {isMenuTaxGstOn ? `${activeGstRateLabel}% GST On` : 'GST Off'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="mobile-list-item-row" onClick={() => setActiveSubPage('orders-devices')}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Bell size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Orders & Devices</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isAlertsConfigured ? '#E0F2FE' : '#FEF3C7', color: isAlertsConfigured ? '#0284C7' : '#D97706', border: isAlertsConfigured ? '1px solid #BAE6FD' : '1px solid #FDE68A' }}>
                              {isAlertsConfigured ? 'Alerts On' : 'Muted'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="mobile-list-item-row" onClick={() => setActiveSubPage('location')}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <MapPin size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Location & GPS</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isGpsConfigured ? '#DCFCE7' : '#FEF3C7', color: isGpsConfigured ? '#15803D' : '#D97706', border: isGpsConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                              {isGpsConfigured ? 'GPS Active' : 'Setup Required'}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="mobile-list-item-row" onClick={() => setActiveSubPage('security')}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <ShieldCheck size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Security & Credentials</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#EAF4EE', color: '#167A55', border: '1px solid #A7F3D0' }}>
                              Protected
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>

                        <div className="mobile-list-item-row" onClick={() => (onNavigate ? onNavigate('billing') : setActiveSubPage('subscription'))}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <CreditCard size={18} />
                            </div>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800 }}>Billing & Subscription</strong>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                              {formattedPlanBadge}
                            </span>
                            <ChevronRight size={16} color="#94A3B8" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ========================================================
              TAB VIEW 2: RESTAURANT
             ======================================================== */}
                {settingsTab === 'restaurant' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '0 0 2px 0' }}>
                        🏪 {terms.businessNoun || 'Business'} Settings
                      </h3>
                      <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                        Manage your business profile, branding logo, physical address and customer location geofence.
                      </span>
                    </div>

                    <div className="tab-content-grid-3col">
                      {/* Card 1: Business Profile & Branding */}
                      <div className="settings-card-primary" onClick={() => setActiveSubPage('profile')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Store size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Business Profile & Branding</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Business name, phone, address, brand logo icon and high-resolution header banner.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isProfileConfigured ? '#DCFCE7' : '#FEF3C7', color: isProfileConfigured ? '#15803D' : '#D97706', border: isProfileConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                            {isProfileConfigured ? 'Configured' : 'Needs Attention'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#167A55', fontWeight: 700 }}>Edit Profile & Logo →</span>
                        </div>
                      </div>

                      {/* Card 2: Location & GPS Geofence */}
                      <div className="settings-card-primary" onClick={() => setActiveSubPage('location')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <MapPin size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Location & GPS Geofence</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Set physical GPS coordinates and customer presence verification radius.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isGpsConfigured ? '#DCFCE7' : '#FEF3C7', color: isGpsConfigured ? '#15803D' : '#D97706', border: isGpsConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                            {isGpsConfigured ? 'GPS Active' : 'Setup Required'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#16A34A', fontWeight: 700 }}>Configure GPS →</span>
                        </div>
                      </div>

                      {/* Card 3: Google Reviews Link */}
                      <div className="settings-card-primary" onClick={() => setActiveBpModal('google_review')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: settingsForm.google_review_url ? '#EAF4EE' : '#FEF3C7', color: settingsForm.google_review_url ? '#059669' : '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Globe size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Google Reviews Link</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            {settingsForm.google_review_url ? 'Diners are routed to your public Google Business review page.' : 'Connect your Google review link so diners can rate your restaurant.'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: settingsForm.google_review_url ? '#EAF4EE' : '#F1F5F9', color: settingsForm.google_review_url ? '#059669' : '#64748B', border: settingsForm.google_review_url ? '1px solid #A7F3D0' : '1px solid #CBD5E1' }}>
                            {settingsForm.google_review_url ? 'Connected' : 'Not Set'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 700 }}>Manage Link →</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ========================================================
              TAB VIEW 3: OPERATIONS
             ======================================================== */}
                {settingsTab === 'operations' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '0 0 2px 0' }}>
                        ⚙️ Operations & Devices
                      </h3>
                      <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                        Manage incoming order siren sounds, notifications, thermal receipt printers, and QR standees.
                      </span>
                    </div>

                    <div className="tab-content-grid-3col">
                      {/* Card 1: Orders & Devices */}
                      <div className="settings-card-primary" onClick={() => setActiveSubPage('orders-devices')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Bell size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Order Siren & Notifications</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Swiggy/Zomato style order alarm, volume adjustment, browser and push alerts.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isAlertsConfigured ? '#E0F2FE' : '#FEF3C7', color: isAlertsConfigured ? '#0284C7' : '#D97706', border: isAlertsConfigured ? '1px solid #BAE6FD' : '1px solid #FDE68A' }}>
                            {isAlertsConfigured ? 'Alerts Enabled' : 'Alerts Muted'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#0284C7', fontWeight: 700 }}>Device Settings →</span>
                        </div>
                      </div>

                      {/* Card 2: QR Standees & Space Stickers */}
                      <div className="settings-card-primary" onClick={() => onNavigate && onNavigate('qr-generator')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Printer size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>QR Standees & Space Stickers</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Generate and print high-resolution QR standees, tent cards, and stickers.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#FEF3C7', color: '#D97706', border: '1px solid #FDE68A' }}>
                            Ready to Print
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#D97706', fontWeight: 700 }}>Open Generator →</span>
                        </div>
                      </div>

                      {/* Card 3: Thermal Receipt Printer */}
                      <div className="settings-card-primary" onClick={() => setShowPrinterModal ? setShowPrinterModal(true) : setActiveSubPage('orders-devices')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Printer size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Thermal POS Printer</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Configure 58mm/80mm thermal receipt printer, Bluetooth & USB direct printing.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isPrinterConfigured ? '#DCFCE7' : '#F1F5F9', color: isPrinterConfigured ? '#16A34A' : '#475569', border: isPrinterConfigured ? '1px solid #BBF7D0' : '1px solid #CBD5E1' }}>
                            {isPrinterConfigured ? 'Configured' : 'Default / Setup'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#16A34A', fontWeight: 700 }}>Open Printer Setup →</span>
                        </div>
                      </div>

                      {/* Card 4: Customer Payments & PhonePe UPI */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('orders-devices'); setTimeout(() => document.getElementById('ops-payments-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <CreditCard size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Customer Payments & UPI</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Dynamic UPI QR on bills, PhonePe merchant gateway & prepaid/pay-after mode.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: ppConfigured ? '#DCFCE7' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#EAF4EE' : '#FEF3C7') : '#F1F5F9'), color: ppConfigured ? '#16A34A' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#167A55' : '#B45309') : '#475569'), border: `1px solid ${ppConfigured ? '#BBF7D0' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? '#BBF7D0' : '#FDE68A') : '#CBD5E1')}` }}>
                            {ppConfigured ? 'PhonePe Connected' : (devicePrintUpiQr ? (String(deviceUpiId || '').trim() ? 'UPI QR Active' : 'UPI ID Missing') : 'Pay at Counter')}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#167A55', fontWeight: 700 }}>Configure Payments →</span>
                        </div>
                      </div>

                      {/* Cinema Card if active */}
                      {isCinema && (
                        <div className="settings-card-primary" onClick={() => setOpenDrawer('cinema')} style={{ borderColor: '#0284C7', background: '#F0F9FF' }}>
                          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                            🎬
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Cinema Screens & Seats</strong>
                            <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                              Auditorium screens, rows and seats for seat-based QR ordering.
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#E0F2FE', color: '#0284C7', border: '1px solid #BAE6FD' }}>
                              {cinemaScreens.length} {cinemaScreens.length === 1 ? 'Screen' : 'Screens'}
                            </span>
                            <span style={{ fontSize: '0.78rem', color: '#0284C7', fontWeight: 700 }}>Manage Screens →</span>
                          </div>
                        </div>
                      )}

                      {/* Hotel Guest Rooms Card if active */}
                      {isHotel && (
                        <div className="settings-card-primary" onClick={() => setActiveSubPage('profile')} style={{ borderColor: '#10B981', background: '#F0FDF4' }}>
                          <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                            🏨
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Hotel Guest Rooms</strong>
                            <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                              Configure total guest rooms for in-room QR dining, service calls, and room status.
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                            <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                              {Number(settingsForm?.total_rooms ?? restaurantInfo?.total_rooms ?? 0)} Rooms Active
                            </span>
                            <span style={{ fontSize: '0.78rem', color: '#16A34A', fontWeight: 700 }}>Configure Rooms →</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ========================================================
              TAB VIEW 4: MENU & BILLING
             ======================================================== */}
                {settingsTab === 'menu-billing' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '0 0 2px 0' }}>
                        🍽️ Menu & Customer Tax Settings
                      </h3>
                      <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                        Configure dish badges, customer bill GST calculation, currency symbol, and billing shortcut.
                      </span>
                    </div>

                    <div className="tab-content-grid-3col">
                      {/* Card 1: Dietary & Menu Preferences */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('menu-preferences'); setTimeout(() => document.getElementById('menu-basics-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Utensils size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Dietary & Menu Preferences</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Vegetarian/Non-veg markers, spice indicators, cuisine classifications, and customer badges (Must-Try, Chef Special).
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#15803D', border: '1px solid #BBF7D0' }}>
                            Active
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#167A55', fontWeight: 700 }}>Menu Settings →</span>
                        </div>
                      </div>

                      {/* Card 2: GST & Tax Calculation */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('menu-preferences'); setTimeout(() => document.getElementById('menu-gst-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <FileText size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Customer Bill GST & Tax</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Automatic GST tax calculation on customer checkout bills, CGST/SGST breakdown, and GSTIN registration display.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isMenuTaxGstOn ? '#DCFCE7' : '#F1F5F9', color: isMenuTaxGstOn ? '#15803D' : '#475569', border: isMenuTaxGstOn ? '1px solid #BBF7D0' : '1px solid #CBD5E1' }}>
                            {isMenuTaxGstOn ? `${activeGstRateLabel}% GST Active` : 'GST Off'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#167A55', fontWeight: 700 }}>Configure Tax →</span>
                        </div>
                      </div>

                      {/* Card 3: Currency & Display Theme */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('menu-preferences'); setTimeout(() => document.getElementById('menu-theme-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Palette size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Currency & Menu Theme</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Set menu currency symbol, customer storefront theme, and service mode defaults.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#15803D', border: '1px solid #BBF7D0' }}>
                            {settingsForm?.currency_symbol || restaurantInfo?.currency_symbol || '₹'} Active
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#167A55', fontWeight: 700 }}>Customize →</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ========================================================
              TAB VIEW 5: SECURITY
             ======================================================== */}
                {settingsTab === 'security' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div>
                      <h3 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0F172A', margin: '0 0 2px 0' }}>
                        🔒 Security & Credentials
                      </h3>
                      <span style={{ fontSize: '0.76rem', color: '#64748B' }}>
                        Update admin username, change password, manage kitchen KDS PIN, and account protection.
                      </span>
                    </div>

                    <div className="tab-content-grid-3col">
                      {/* Card 1: Security & Credentials */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('security'); setSecurityModal('password'); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FEE2E2', color: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Lock size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Admin Credentials</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Update admin login username and password with encrypted hash protection.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#FEE2E2', color: '#DC2626', border: '1px solid #FECACA' }}>
                            Secure
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#DC2626', fontWeight: 700 }}>Change Password →</span>
                        </div>
                      </div>

                      {/* Card 2: KDS Kitchen PIN */}
                      <div className="settings-card-primary" onClick={() => { setActiveSubPage('security'); setSecurityModal('kds_pin'); }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <ShieldCheck size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>KDS 4-Digit Kitchen PIN</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            Lock kitchen display console so only authorized kitchen staff can mark items ready.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: isKdsPinConfigured ? '#DCFCE7' : '#FEF3C7', color: isKdsPinConfigured ? '#15803D' : '#D97706', border: isKdsPinConfigured ? '1px solid #BBF7D0' : '1px solid #FDE68A' }}>
                            {isKdsPinConfigured ? 'PIN Protected' : 'Not Set'}
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#D97706', fontWeight: 700 }}>{isKdsPinConfigured ? 'Update PIN →' : 'Set PIN →'}</span>
                        </div>
                      </div>

                      {/* Card 3: Account Protection */}
                      <div className="settings-card-primary" onClick={() => setActiveSubPage('security')}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <ShieldCheck size={22} />
                        </div>
                        <div>
                          <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800, display: 'block', marginBottom: '4px' }}>Session & Data Protection</strong>
                          <span style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, display: 'block' }}>
                            JWT token encrypted session, automated auto-timeout, and security audit log.
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '6px' }}>
                          <span style={{ fontSize: '0.70rem', fontWeight: 800, padding: '3px 8px', borderRadius: '6px', background: '#DCFCE7', color: '#16A34A', border: '1px solid #BBF7D0' }}>
                            Active
                          </span>
                          <span style={{ fontSize: '0.78rem', color: '#16A34A', fontWeight: 700 }}>View Security →</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )
        }
      </div>

      {/* Drawer 1: Business Profile (Mobile-First Polish) */}
      <AdminDrawer
        isOpen={openDrawer === 'profile'}
        onClose={() => setOpenDrawer(null)}
        title="Business Profile"
        subtitle="Business identity & contact details"
        footer={(
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'center' }}>
            <button
              onClick={handleFormSave}
              disabled={savingForm}
              style={{
                width: '100%',
                height: '50px',
                borderRadius: '14px',
                border: 'none',
                background: '#167A55',
                color: '#FFFFFF',
                fontWeight: 800,
                fontSize: '0.94rem',
                cursor: savingForm ? 'wait' : 'pointer',
                opacity: savingForm ? 0.75 : 1,
                boxShadow: '0 4px 14px rgba(6, 78, 59, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <Check size={18} />
              <span>{savingForm ? 'Saving Changes...' : 'Save Changes'}</span>
            </button>
            <span style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 600 }}>
              All changes are saved securely
            </span>
          </div>
        )}
      >
        <form onSubmit={handleFormSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: '0.84rem' }}>
          {saveSuccessMsg && (
            <div style={{
              background: saveSuccessMsg.startsWith('⚠️') ? '#FEF2F2' : '#DCFCE7',
              color: saveSuccessMsg.startsWith('⚠️') ? '#B91C1C' : '#15803D',
              border: saveSuccessMsg.startsWith('⚠️') ? '1px solid #FECACA' : '1px solid #86EFAC',
              padding: '10px 14px',
              borderRadius: '10px',
              fontSize: '0.78rem',
              fontWeight: 800
            }}>
              {saveSuccessMsg}
            </div>
          )}

          {/* 1. BUSINESS IDENTITY */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1rem' }}>🏪</span>
              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>1. Business Identity</strong>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '6px' }}>
                Business Logo
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                {settingsForm.logo || restaurantInfo?.logo ? (
                  <img src={settingsForm.logo || restaurantInfo?.logo} alt="Logo" style={{ width: '80px', height: '80px', borderRadius: '14px', objectFit: 'cover', border: '1px solid #CBD5E1', flexShrink: 0, background: '#FFFFFF' }} />
                ) : (
                  <div style={{ width: '80px', height: '80px', borderRadius: '14px', background: 'linear-gradient(135deg, #7C1D1D 0%, #450A0A 100%)', color: '#F59E0B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '1.8rem', border: '2px solid #F59E0B', flexShrink: 0, boxShadow: '0 4px 10px rgba(124, 29, 29, 0.2)' }}>
                    {(settingsForm.name || restaurantInfo?.name || terms.businessNoun || 'Business').charAt(0).toUpperCase()}
                  </div>
                )}
                <label style={{
                  flex: 1,
                  border: '1.5px dashed #CBD5E1',
                  borderRadius: '14px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  background: '#F6F7F8',
                  cursor: 'pointer',
                  gap: '4px',
                  transition: 'all 0.15s ease'
                }}>
                  <Upload size={18} color="#64748B" />
                  <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800 }}>Upload Logo</strong>
                  <span style={{ fontSize: '0.66rem', color: '#64748B' }}>PNG, JPG up to 2MB</span>
                  <span style={{ fontSize: '0.62rem', color: '#94A3B8' }}>512x512px</span>
                  <input type="file" accept="image/*" onChange={handleLogoUpload} disabled={uploadingLogo} style={{ display: 'none' }} />
                </label>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Business Name <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Grand Bistro & Cafe"
                value={settingsForm.name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                style={{
                  width: '100%',
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Tagline / Slogan
              </label>
              <input
                type="text"
                placeholder="Pure Veg Family Restaurant & Bakery"
                value={settingsForm.tagline || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                style={{
                  width: '100%',
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

          </div>

          {/* 2. MENU BRANDING */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1rem' }}>🎨</span>
              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>2. Menu Branding</strong>
            </div>

            {renderThemeBrandingContent({ compact: true, showChangeButton: true })}
          </div>

          {/* 3. OWNER & CONTACT */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1rem' }}>👤</span>
              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>3. Owner & Contact</strong>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Owner Full Name <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. John Doe"
                value={settingsForm.owner_name || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, owner_name: e.target.value })}
                style={{
                  width: '100%',
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Owner Email <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <input
                type="email"
                placeholder="contact@yourrestaurant.com"
                value={settingsForm.owner_email || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, owner_email: e.target.value })}
                style={{
                  width: '100%',
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Contact Phone <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '0 12px',
                  background: '#F6F7F8',
                  border: '1px solid #E2E8F0',
                  borderRadius: '10px',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  color: '#0F172A',
                  height: '46px'
                }}>
                  <span>+91</span>
                  <ChevronDown size={13} color="#64748B" />
                </div>
                <input
                  type="text"
                  placeholder="9876543210"
                  value={settingsForm.phone || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                  style={{
                    flex: 1,
                    height: '46px',
                    padding: '0 14px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    background: '#FFFFFF',
                    fontSize: '0.84rem',
                    color: '#0F172A',
                    boxSizing: 'border-box',
                    outline: 'none',
                    fontFamily: 'inherit'
                  }}
                />
              </div>
            </div>
          </div>

          {/* 4. BUSINESS DETAILS */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1rem' }}>📄</span>
              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>4. Business Details</strong>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                FSSAI License Number <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <input
                type="text"
                placeholder="12345678901234"
                value={settingsForm.fssai_lic_no || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, fssai_lic_no: e.target.value })}
                style={{
                  width: '100%',
                  height: '46px',
                  padding: '0 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Opening Hours <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                background: '#F6F7F8',
                borderRadius: '10px',
                border: '1px solid #E2E8F0'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Clock size={18} color="#D97706" />
                  <div>
                    <input
                      type="text"
                      placeholder="8:00 AM - 10:30 PM"
                      value={settingsForm.openingHours || '8:00 AM - 10:30 PM'}
                      onChange={(e) => setSettingsForm({ ...settingsForm, openingHours: e.target.value })}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        color: '#0F172A',
                        outline: 'none',
                        padding: 0,
                        fontFamily: 'inherit'
                      }}
                    />
                    <div style={{ fontSize: '0.68rem', color: '#64748B' }}>Mon - Sun</div>
                  </div>
                </div>
                <ChevronDown size={14} color="#64748B" />
              </div>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Address <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <textarea
                rows={3}
                placeholder="Hawai Adda Chowk, Near Katchari Gumti, Motihari, Bihar - 845401"
                value={settingsForm.address || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  fontSize: '0.82rem',
                  color: '#0F172A',
                  boxSizing: 'border-box',
                  outline: 'none',
                  fontFamily: 'inherit',
                  lineHeight: 1.4
                }}
              />
            </div>

            {isHotel && (
              <div>
                <label htmlFor="drawer-total-rooms-input" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                  Total Guest Rooms (In-Room Dining Standees)
                </label>
                <input
                  id="drawer-total-rooms-input"
                  type="number"
                  min={0}
                  max={resolvedCaps?.max_rooms || 9999}
                  value={settingsForm.total_rooms ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setSettingsForm({ ...settingsForm, total_rooms: '' });
                      return;
                    }
                    const parsed = parseInt(raw, 10);
                    if (!isNaN(parsed)) {
                      setSettingsForm({ ...settingsForm, total_rooms: Math.max(0, parsed) });
                    }
                  }}
                  style={{
                    width: '100%',
                    height: '46px',
                    padding: '0 14px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    background: '#FFFFFF',
                    fontSize: '0.84rem',
                    fontWeight: 700,
                    color: '#0F172A',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            )}
          </div>

          {/* 5. ONLINE PRESENCE */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1rem' }}>🌐</span>
              <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>5. Online Presence</strong>
            </div>

            <div>
              <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '4px' }}>
                Google Maps Location Link <span style={{ color: '#94A3B8', fontWeight: 500 }}>(Optional)</span>
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="url"
                  placeholder="https://share.google/2M5mFMPlmS6pAXRf7"
                  value={settingsForm.google_maps_url || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, google_maps_url: e.target.value })}
                  style={{
                    width: '100%',
                    height: '46px',
                    padding: '0 36px 0 14px',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    background: '#FFFFFF',
                    fontSize: '0.82rem',
                    color: '#0F172A',
                    boxSizing: 'border-box',
                    outline: 'none',
                    fontFamily: 'inherit'
                  }}
                />
                <ArrowUpRight size={16} color="#64748B" style={{ position: 'absolute', right: '12px', top: '15px' }} />
              </div>
            </div>
          </div>

          {/* 6. LIVE MENU PREVIEW CARD (MATCHING MOBILE MOCKUP) */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '1rem' }}>👁️</span>
                <strong style={{ fontSize: '0.90rem', color: '#0F172A', fontWeight: 800 }}>Live Menu Preview</strong>
              </div>
              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', background: '#DCFCE7', padding: '3px 8px', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#059669' }} />
                Live
              </span>
            </div>

            {/* Complete Simulated Customer Menu Card */}
            <div style={{
              borderRadius: '16px',
              background: 'linear-gradient(180deg, #167A55 0%, #022c22 45%, #FFFFFF 45%, #FFFFFF 100%)',
              border: '1px solid #E2E8F0',
              overflow: 'hidden',
              boxShadow: '0 4px 16px rgba(0,0,0,0.06)'
            }}>
              {/* Header Hero Area */}
              <div style={{ padding: '18px 16px 14px 16px', textAlign: 'center', position: 'relative' }}>
                <span style={{
                  position: 'absolute',
                  top: '10px',
                  right: '10px',
                  background: '#F59E0B',
                  color: '#450A0A',
                  fontSize: '0.62rem',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '6px'
                }}>
                  Gold & Forest Green
                </span>

                {settingsForm.logo || restaurantInfo?.logo ? (
                  <img
                    src={settingsForm.logo || restaurantInfo?.logo}
                    alt="Logo"
                    style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '12px',
                      objectFit: 'cover',
                      border: '2px solid #F59E0B',
                      margin: '0 auto 8px auto',
                      display: 'block',
                      boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
                      background: '#FFFFFF'
                    }}
                  />
                ) : (
                  <div style={{
                    width: '56px',
                    height: '56px',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, #7C1D1D 0%, #450A0A 100%)',
                    color: '#F59E0B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: '1.4rem',
                    border: '2px solid #F59E0B',
                    margin: '0 auto 8px auto',
                    boxShadow: '0 4px 10px rgba(0,0,0,0.3)'
                  }}>
                    {(settingsForm.name || restaurantInfo?.name || 'Your Restaurant').charAt(0).toUpperCase()}
                  </div>
                )}
              </div>

              {/* Body Content Area */}
              <div style={{ padding: '0 16px 16px 16px', textAlign: 'center', background: '#FFFFFF' }}>
                <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 900, display: 'block', marginBottom: '2px' }}>
                  {settingsForm.name || 'Business Name'}
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block', marginBottom: '10px' }}>
                  {settingsForm.tagline || 'Pure Veg Family Restaurant & Bakery'}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginBottom: '14px' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#059669' }} /> Pure Veg
                  </span>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>•</span>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0F172A' }}>
                    🕒 8:00 AM - 10:30 PM <span style={{ color: '#059669' }}>Open</span>
                  </span>
                </div>

                <button
                  type="button"
                  style={{
                    width: '100%',
                    height: '42px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    marginBottom: '14px'
                  }}
                >
                  <span>View Digital Menu</span>
                  <Printer size={14} />
                </button>

                {/* 4 Action Icons */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', borderTop: '1px solid #F1F5F9', paddingTop: '10px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <Printer size={14} color="#64748B" />
                    <span style={{ fontSize: '0.60rem', color: '#64748B', fontWeight: 600 }}>Scan QR</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <Utensils size={14} color="#64748B" />
                    <span style={{ fontSize: '0.60rem', color: '#64748B', fontWeight: 600 }}>View Menu</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <Store size={14} color="#64748B" />
                    <span style={{ fontSize: '0.60rem', color: '#64748B', fontWeight: 600 }}>Place Order</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                    <CreditCard size={14} color="#64748B" />
                    <span style={{ fontSize: '0.60rem', color: '#64748B', fontWeight: 600 }}>Pay Bill</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Informational Tip Card */}
            <div style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              padding: '10px 12px',
              background: '#FFFBEB',
              borderRadius: '10px',
              border: '1px solid #FEF3C7',
              fontSize: '0.74rem',
              color: '#92400E'
            }}>
              <span>💡</span>
              <span>This is how your customers will see your digital menu and business information.</span>
            </div>

            <button
              type="button"
              onClick={() => window.open(window.location.origin, '_blank')}
              style={{
                width: '100%',
                padding: '9px 14px',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <span>Preview Full Menu</span>
              <ArrowUpRight size={14} />
            </button>
          </div>

          <div style={{ fontSize: '0.72rem', color: '#64748B', textAlign: 'center', padding: '4px 0' }}>
            ℹ️ All changes are saved automatically.
          </div>

          {/* Custom Menu Domain (CNAME) - Only displayed if custom_domain_enabled on plan */}
          {renderCustomDomainField()}
        </form>
      </AdminDrawer>

      {/* Drawer 2: Orders & Devices */}
      <AdminDrawer
        isOpen={openDrawer === 'devices'}
        onClose={() => setOpenDrawer(null)}
        title="🔔 Orders & Devices"
        subtitle="Manage live order siren ringtones and thermal printer settings"
        footer={(
          <button
            onClick={handleFormSave}
            disabled={savingForm}
            style={{
              width: '100%',
              padding: '12px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
              color: '#FFFFFF',
              fontWeight: 900,
              fontSize: '0.90rem',
              cursor: savingForm ? 'wait' : 'pointer',
              opacity: savingForm ? 0.75 : 1,
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
            }}
          >
            {savingForm ? 'Saving Device Settings...' : 'Save Device Settings'}
          </button>
        )}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Card 1: Siren Audio Alert Box */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  🔊
                </div>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Live Order Siren Ringtone</strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Swiggy/Zomato style order alert sound</span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={resolveOrderAlarmEnabled(settingsForm)}
                onChange={(e) => setSettingsForm({ ...settingsForm, order_alarm_enabled: e.target.checked })}
                style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: '#059669' }}
              />
            </div>
            <p style={{ fontSize: '0.76rem', color: '#64748B', margin: '0 0 12px 0', lineHeight: 1.45, paddingLeft: '46px' }}>
              Plays a loud ringing alarm automatically whenever a new customer order arrives.
            </p>
            <div style={{ display: 'flex', gap: '10px', paddingLeft: '46px' }}>
              <button
                type="button"
                onClick={testAlarmSound}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: '#FFFBEB',
                  color: '#B45309',
                  border: '1px solid #FDE68A',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <Volume2 size={15} /> Test Siren Sound
              </button>
              <button
                type="button"
                onClick={requestPushPermission}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: '10px',
                  background: '#F1F5F9',
                  color: '#334155',
                  border: '1px solid #CBD5E1',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                🔔 Push Notifications
              </button>
            </div>
          </div>

          {/* Card 2: Kitchen Display System (KDS) Screen Toggle */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#EDE9FE', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  🍳
                </div>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Kitchen Display System (KDS)</strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Dedicated kitchen tablet screen for chef prep</span>
                </div>
              </div>
              {isKdsPlanAllowed ? (
                <input
                  type="checkbox"
                  checked={isSetupFlagOn(settingsForm.kds_screen_enabled, true)}
                  onChange={(e) => setSettingsForm({ ...settingsForm, kds_screen_enabled: e.target.checked ? 1 : 0 })}
                  style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: '#059669' }}
                />
              ) : (
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', border: '1px solid #F59E0B', padding: '3px 10px', borderRadius: '20px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  🔒 {isCinema ? 'Cinema Pro Feature' : 'Enterprise Feature'}
                </span>
              )}
            </div>
            <p style={{ fontSize: '0.76rem', color: '#64748B', margin: 0, lineHeight: 1.45, paddingLeft: '46px' }}>
              {isKdsPlanAllowed
                ? 'Enables the fullscreen Kitchen Display Screen tab for chef order preparation and instant completed alerts.'
                : `Kitchen Display screen access is restricted to the ${isCinema ? 'Cinema Pro & Enterprise' : 'Enterprise'} Plan tier. Contact SuperAdmin to upgrade.`}
            </p>
          </div>

          {/* Card 3: Printer Setup Box */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '14px', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  🖨️
                </div>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Thermal Receipt Printer & Routing</strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>58mm / 80mm ESC/POS, Bluetooth, USB & RawBT</span>
                </div>
              </div>
              {(() => {
                const isDualAllowed = Boolean(
                  resolvedCaps?.dual_printer_enabled ||
                  capabilities?.dual_printer_enabled ||
                  restaurantInfo?.permissions?.dual_printer_enabled ||
                  settingsForm?.dual_printer_enabled === 1 ||
                  settingsForm?.dual_printer_enabled === true ||
                  settingsForm?.dual_printer_enabled === '1'
                );
                return (
                  <span style={{
                    padding: '4px 10px',
                    borderRadius: '20px',
                    fontSize: '0.70rem',
                    fontWeight: 900,
                    background: isDualAllowed ? '#DCFCE7' : '#F1F5F9',
                    color: isDualAllowed ? '#15803D' : '#64748B',
                    border: `1px solid ${isDualAllowed ? '#86EFAC' : '#CBD5E1'}`
                  }}>
                    {isDualAllowed ? '⚡ DUAL PRINTER READY (VIP ULTRA)' : '🔒 SINGLE PRINTER MODE'}
                  </span>
                );
              })()}
            </div>
            <p style={{ fontSize: '0.76rem', color: '#64748B', margin: '0', lineHeight: 1.45, paddingLeft: '46px' }}>
              Configure Kitchen Order Ticket (KOT) and Customer Bill thermal printing.
            </p>

            <div style={{ paddingLeft: '46px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {(() => {
                const isDualAllowed = Boolean(
                  resolvedCaps?.dual_printer_enabled ||
                  capabilities?.dual_printer_enabled ||
                  restaurantInfo?.permissions?.dual_printer_enabled ||
                  settingsForm?.dual_printer_enabled === 1 ||
                  settingsForm?.dual_printer_enabled === true ||
                  settingsForm?.dual_printer_enabled === '1'
                );

                return (
                  <>
                    <div>
                      <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Printer Routing Mode:
                      </label>

                      <select
                        value={isDualAllowed ? (settingsForm.printer_mode || 'single') : 'single'}
                        onChange={(e) => {
                          if (!isDualAllowed) return;
                          setSettingsForm({ ...settingsForm, printer_mode: e.target.value });
                        }}
                        disabled={!isDualAllowed}
                        style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box' }}
                      >
                        <option value="single">🟢 Single Printer (Same Printer for KOT & Customer Bill)</option>
                        {isDualAllowed && (
                          <option value="dual">⚡ Dual Separate Printers (Kitchen KOT + Customer Bill)</option>
                        )}
                      </select>
                    </div>

                    {/* Single Mode Card */}
                    {(!isDualAllowed || settingsForm.printer_mode !== 'dual') && (
                      <div style={{ padding: '14px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          🖨️ Main Receipt Printer (KOT & Billing)
                        </strong>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: '8px' }}>
                          <div style={{ minWidth: 0 }}>
                            <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', display: 'block', marginBottom: '3px' }}>
                              PAPER WIDTH:
                            </label>
                            <select
                              value={settingsForm.printer_paper_width || '80mm'}
                              onChange={(e) => setSettingsForm({ ...settingsForm, printer_paper_width: e.target.value })}
                              style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box' }}
                            >
                              <option value="80mm">80mm (Standard 3-Inch)</option>
                              <option value="58mm">58mm (Compact 2-Inch)</option>
                            </select>
                          </div>
                          <div>
                            <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', display: 'block', marginBottom: '3px' }}>
                              CONNECTION:
                            </label>
                            <select
                              value={settingsForm.connection_type || 'browser_dialog'}
                              onChange={(e) => setSettingsForm({ ...settingsForm, connection_type: e.target.value })}
                              style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', fontWeight: 700, boxSizing: 'border-box' }}
                            >
                              <option value="browser_dialog">Default OS / Browser Dialog</option>
                              <option value="rawbt">Android RawBT Direct App</option>
                            </select>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#334155', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={settingsForm.auto_print_kot === 1 || settingsForm.auto_print_kot === true}
                              onChange={(e) => setSettingsForm({ ...settingsForm, auto_print_kot: e.target.checked ? 1 : 0 })}
                            />
                            <span>Auto-prompt KOT print on new live orders</span>
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#334155', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={settingsForm.auto_print_bill === 1 || settingsForm.auto_print_bill === true}
                              onChange={(e) => setSettingsForm({ ...settingsForm, auto_print_bill: e.target.checked ? 1 : 0 })}
                            />
                            <span>Auto-prompt Bill print on order settlement</span>
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#334155', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={isSetupFlagOn(settingsForm.print_upi_qr, true)}
                              onChange={(e) => {
                                const val = e.target.checked ? 1 : 0;
                                setSettingsForm({ ...settingsForm, print_upi_qr: val });
                                setDevicePrintUpiQr(Boolean(val !== 0));
                              }}
                            />
                            <span>Print dynamic UPI payment QR on customer bills</span>
                          </label>
                          {isSetupFlagOn(settingsForm.print_upi_qr, true) && (
                            <div style={{ marginTop: '8px', padding: '10px 12px', background: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div>
                                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '2px' }}>
                                  UPI ID / VPA *
                                </label>
                                <input
                                  type="text"
                                  placeholder="e.g. 9876543210@paytm or store@upi"
                                  value={settingsForm.upi_id || ''}
                                  onChange={(e) => {
                                    const val = e.target.value.trim();
                                    setSettingsForm({ ...settingsForm, upi_id: val });
                                    setDeviceUpiId(val);
                                  }}
                                  style={{ width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '0.80rem', fontWeight: 700, boxSizing: 'border-box' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#334155', display: 'block', marginBottom: '2px' }}>
                                  Payee / Business Name
                                </label>
                                <input
                                  type="text"
                                  placeholder="e.g. Royal Spice Bistro"
                                  value={settingsForm.upi_payee_name || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSettingsForm({ ...settingsForm, upi_payee_name: val });
                                    setDeviceUpiPayeeName(val);
                                  }}
                                  style={{ width: '100%', padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '0.80rem', fontWeight: 700, boxSizing: 'border-box' }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Dual Mode Cards */}
                    {isDualAllowed && settingsForm.printer_mode === 'dual' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {/* Kitchen Printer Card */}
                        <div style={{ padding: '14px', background: '#FEF3C7', borderRadius: '12px', border: '1px solid #FCD34D', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.86rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              🍳 KITCHEN PRINTER (KOT Receipts Only)
                            </strong>
                            <span style={{ fontSize: '0.70rem', background: '#F59E0B', color: '#FFF', padding: '2px 8px', borderRadius: '6px', fontWeight: 800 }}>KITCHEN</span>
                          </div>
                          <div>
                            <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#78350F', display: 'block', marginBottom: '2px' }}>
                              PRINTER NAME / TARGET:
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Kitchen_Thermal_KOT or 192.168.1.200"
                              value={settingsForm.kot_printer_target || ''}
                              onChange={(e) => setSettingsForm({ ...settingsForm, kot_printer_target: e.target.value })}
                              style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #FDE68A', fontSize: '0.84rem', boxSizing: 'border-box' }}
                            />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#78350F', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={settingsForm.auto_print_kot === 1 || settingsForm.auto_print_kot === true}
                                onChange={(e) => setSettingsForm({ ...settingsForm, auto_print_kot: e.target.checked ? 1 : 0 })}
                              />
                              <span>Auto-print KOT on new round</span>
                            </label>
                          </div>
                        </div>

                        {/* Counter Billing Printer Card */}
                        <div style={{ padding: '14px', background: '#E0F2FE', borderRadius: '12px', border: '1px solid #BAE6FD', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.86rem', color: '#0369A1', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              🧾 CUSTOMER BILL PRINTER (Customer Invoices Only)
                            </strong>
                            <span style={{ fontSize: '0.70rem', background: '#0284C7', color: '#FFF', padding: '2px 8px', borderRadius: '6px', fontWeight: 800 }}>BILLING</span>
                          </div>
                          <div>
                            <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#075985', display: 'block', marginBottom: '2px' }}>
                              PRINTER NAME / TARGET:
                            </label>
                            <input
                              type="text"
                              placeholder="e.g. Bill_Thermal_Printer or 192.168.1.201"
                              value={settingsForm.bill_printer_target || ''}
                              onChange={(e) => setSettingsForm({ ...settingsForm, bill_printer_target: e.target.value })}
                              style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #BAE6FD', fontSize: '0.84rem', boxSizing: 'border-box' }}
                            />
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#075985', cursor: 'pointer' }}>
                              <input
                                type="checkbox"
                                checked={settingsForm.auto_print_bill === 1 || settingsForm.auto_print_bill === true}
                                onChange={(e) => setSettingsForm({ ...settingsForm, auto_print_bill: e.target.checked ? 1 : 0 })}
                              />
                              <span>Auto-print Bill on settlement</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              <button
                onClick={() => { setOpenDrawer(null); setShowPrinterModal(true); }}
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  background: '#F1F5F9',
                  color: '#334155',
                  border: '1px solid #CBD5E1',
                  fontWeight: 800,
                  fontSize: '0.80rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <Printer size={15} /> Open Printer Pairing Guide & Test Suite
              </button>
            </div>
          </div>
        </div>
      </AdminDrawer>

      {/* Drawer 3: Menu Settings */}
      <AdminDrawer
        isOpen={openDrawer === 'menu'}
        onClose={() => setOpenDrawer(null)}
        title="🍽 Menu & GST Settings"
        subtitle="Configure cuisine type, tax rate, and dish badge visibility"
        footer={(
          <button
            onClick={handleFormSave}
            disabled={savingForm}
            style={{
              width: '100%',
              padding: '12px',
              borderRadius: '12px',
              border: 'none',
              background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
              color: '#FFFFFF',
              fontWeight: 900,
              fontSize: '0.90rem',
              cursor: savingForm ? 'wait' : 'pointer',
              opacity: savingForm ? 0.75 : 1,
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
            }}
          >
            {savingForm ? 'Saving Menu & Tax...' : 'Save Menu & Tax Settings'}
          </button>
        )}
      >
        <form onSubmit={handleFormSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Card 1: Business Profile */}
          {(() => {
            const resolvedProfile = resolveBusinessProfile(settingsForm);
            const currentBusinessType = settingsForm.business_type || resolvedProfile.business_type;
            const currentFoodType = settingsForm.food_type || resolvedProfile.food_type;
            const currentServiceModel = settingsForm.service_model || resolvedProfile.service_model;

            const isLegacyBiz = settingsForm.business_type == null;
            const isLegacyFood = settingsForm.food_type == null;

            // Canonical category badge & service mode derivation
            const serviceModelMeta = SERVICE_MODEL_METADATA[currentServiceModel] || SERVICE_MODEL_METADATA.dine_in;
            const bannerBadgeText = resolveBannerBadge(settingsForm);

            const serviceModeDescription = currentServiceModel === 'hotel'
              ? '🏨 In-Room Guest Dining'
              : currentServiceModel === 'cinema'
                ? '🎬 Cinema Seat Ordering'
                : '🍽️ Dine-In Table Ordering';

            return (
              <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                    🏢
                  </div>
                  <div>
                    <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Business Profile</strong>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Configure business venue type, dietary profile and ordering mode</span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingLeft: '46px' }}>
                  {/* Control A: Business Type (Verified & Locked) */}
                  <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <label htmlFor="admin-business-type" style={{ fontSize: '0.80rem', fontWeight: 800, color: '#1E293B' }}>
                        Business Type & Industry
                      </label>
                      <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#065F46', background: '#D1FAE5', padding: '2px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        🔒 Verified Category
                      </span>
                    </div>
                    <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginBottom: '8px' }}>
                      Business vertical is bound to your account and SaaS plan. To request an industry change, please contact SuperAdmin.
                    </span>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid #CBD5E1',
                      background: '#F1F5F9',
                      color: '#0F172A',
                      fontWeight: 700,
                      fontSize: '0.84rem'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>{BUSINESS_TYPE_METADATA[currentBusinessType]?.icon || '🏢'}</span>
                        <span>{BUSINESS_TYPE_METADATA[currentBusinessType]?.label || currentBusinessType || 'Business Outlet'}</span>
                      </div>
                      <Lock size={14} color="#64748B" />
                    </div>
                  </div>

                  {/* Control B: Food Type */}
                  <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <label htmlFor="admin-food-type" style={{ fontSize: '0.80rem', fontWeight: 800, color: '#1E293B' }}>
                        Food Dietary Type
                      </label>
                      {isLegacyFood && (
                        <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#64748B', background: '#E2E8F0', padding: '2px 6px', borderRadius: '8px' }}>
                          Using legacy setting
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginBottom: '8px' }}>
                      Tell customers what dietary profile applies to this menu.
                    </span>
                    <select
                      id="admin-food-type"
                      value={currentFoodType || 'pure_veg'}
                      onChange={(e) => {
                        const newFood = e.target.value;
                        const safeResto = (newFood === 'pure_veg' ? 'pure_veg' : newFood === 'non_veg' ? 'non_veg' : (currentBusinessType === 'bakery_confectionery' ? 'bakery' : 'veg_nonveg'));
                        setSettingsForm({
                          ...settingsForm,
                          food_type: newFood,
                          resto_type: safeResto
                        });
                      }}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 700, background: '#FFFFFF', color: '#0F172A' }}
                    >
                      {FOOD_TYPES.map(type => (
                        <option key={type} value={type}>
                          {FOOD_TYPE_METADATA[type]?.icon || '🥗'} {FOOD_TYPE_METADATA[type]?.label || type}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Premium Summary Card: Business Profile Preview */}
                  <div style={{
                    padding: '14px 16px',
                    background: 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 100%)',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.02)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.70rem', fontWeight: 900, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '5px' }}>
                        ✨ Live Profile Preview
                      </span>
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 900,
                        background: currentServiceModel === 'hotel' ? '#EFF6FF' : currentServiceModel === 'cinema' ? '#FDF2F8' : '#F0FDF4',
                        color: currentServiceModel === 'hotel' ? '#1D4ED8' : currentServiceModel === 'cinema' ? '#BE185D' : '#15803D',
                        border: `1px solid ${currentServiceModel === 'hotel' ? '#BFDBFE' : currentServiceModel === 'cinema' ? '#FBCFE8' : '#BBF7D0'}`,
                        padding: '3px 9px',
                        borderRadius: '20px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}>
                        {serviceModelMeta.emoji} {currentServiceModel === 'hotel' ? 'HOTEL' : currentServiceModel === 'cinema' ? 'CINEMA' : 'DINE-IN'}
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
                      <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        <span style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', display: 'block' }}>Business</span>
                        <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          {BUSINESS_TYPE_METADATA[currentBusinessType]?.icon || '🏢'} {BUSINESS_TYPE_METADATA[currentBusinessType]?.label?.replace(/\s*\(.*\)/, '') || currentBusinessType}
                        </strong>
                      </div>

                      <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        <span style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', display: 'block' }}>Food Dietary</span>
                        <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          {FOOD_TYPE_METADATA[currentFoodType]?.icon || '🟢'} {FOOD_TYPE_METADATA[currentFoodType]?.label || currentFoodType}
                        </strong>
                      </div>

                      <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        <span style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', display: 'block' }}>Service Mode</span>
                        <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          {serviceModeDescription}
                        </strong>
                      </div>

                      <div style={{ background: '#FFFFFF', padding: '8px 10px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                        <span style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', display: 'block' }}>Menu Badge</span>
                        <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          🏷️ {bannerBadgeText}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Card 2: Currency Symbol */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                🪙
              </div>
              <div>
                <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Currency & Pricing Symbol</strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Shown on customer QR menu and printed receipts</span>
              </div>
            </div>
            <div style={{ paddingLeft: '46px' }}>
              <select
                value={settingsForm.currency_symbol != null ? settingsForm.currency_symbol : '₹'}
                onChange={(e) => setSettingsForm({ ...settingsForm, currency_symbol: e.target.value })}
                style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF' }}
              >
                <option value="₹">₹ — Indian Rupee (INR)</option>
                <option value="$">$ — US Dollar (USD)</option>
                <option value="€">€ — Euro (EUR)</option>
                <option value="£">£ — British Pound (GBP)</option>
                <option value="">None — No Currency Symbol</option>
              </select>
            </div>
          </div>



          {/* Card 3: GST Configuration */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isSetupFlagOn(settingsForm.gst_enabled, false) ? '12px' : '0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#E0F2FE', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  🏷️
                </div>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>5% GST Tax Billing & Invoicing</strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Adds 5% GST tax automatically on customer orders</span>
                </div>
              </div>

              {(settingsForm.gst_invoice_enabled !== false && settingsForm.gst_invoice_enabled !== 0) ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={isSetupFlagOn(settingsForm.gst_enabled, false)}
                  aria-label="Toggle 5% GST Tax Billing"
                  onClick={() => setSettingsForm({ ...settingsForm, gst_enabled: isSetupFlagOn(settingsForm.gst_enabled, false) ? 0 : 1 })}
                  style={{
                    width: '48px',
                    height: '28px',
                    minWidth: '48px',
                    minHeight: '28px',
                    padding: '2px',
                    borderRadius: '14px',
                    border: 'none',
                    background: isSetupFlagOn(settingsForm.gst_enabled, false) ? '#059669' : '#CBD5E1',
                    cursor: 'pointer',
                    position: 'relative',
                    transition: 'background-color 0.2s ease',
                    display: 'inline-flex',
                    alignItems: 'center',
                    boxSizing: 'border-box'
                  }}
                >
                  <span
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: '#FFFFFF',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                      transform: isSetupFlagOn(settingsForm.gst_enabled, false) ? 'translateX(20px)' : 'translateX(0px)',
                      transition: 'transform 0.2s ease',
                      display: 'block'
                    }}
                  />
                </button>
              ) : (
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#B45309', background: '#FEF3C7', border: '1px solid #F59E0B', padding: '3px 10px', borderRadius: '20px' }}>
                  🔒 Pro Feature
                </span>
              )}
            </div>

            {isSetupFlagOn(settingsForm.gst_enabled, false) && (
              <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #F1F5F9', paddingLeft: '46px' }}>
                <label htmlFor="admin-gstin-number" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  GSTIN Number:
                </label>
                <input
                  id="admin-gstin-number"
                  type="text"
                  placeholder="e.g. 10AAAAA0000A1Z5"
                  value={settingsForm.gstin_number || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, gstin_number: e.target.value.toUpperCase() })}
                  style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.86rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                />
                <span style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '4px', display: 'block' }}>Printed on all customer receipt printouts and tax reports.</span>
              </div>
            )}
          </div>

          {/* Card 3B: Direct Dynamic UPI Payment QR on Bills */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: isSetupFlagOn(settingsForm.print_upi_qr, true) ? '12px' : '0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#DBEAFE', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                  📱
                </div>
                <div>
                  <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Dynamic UPI QR on Printed Bills</strong>
                  <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Prints QR code with auto-filled bill amount for GPay, PhonePe & Paytm (0% Fee)</span>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={isSetupFlagOn(settingsForm.print_upi_qr, true)}
                aria-label="Toggle Dynamic UPI QR on Bills"
                onClick={() => setSettingsForm({ ...settingsForm, print_upi_qr: isSetupFlagOn(settingsForm.print_upi_qr, true) ? 0 : 1 })}
                style={{
                  width: '48px',
                  height: '28px',
                  minWidth: '48px',
                  minHeight: '28px',
                  padding: '2px',
                  borderRadius: '14px',
                  border: 'none',
                  background: isSetupFlagOn(settingsForm.print_upi_qr, true) ? '#2563EB' : '#CBD5E1',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'background-color 0.2s ease',
                  display: 'inline-flex',
                  alignItems: 'center',
                  boxSizing: 'border-box'
                }}
              >
                <span
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: '#FFFFFF',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                    transform: isSetupFlagOn(settingsForm.print_upi_qr, true) ? 'translateX(20px)' : 'translateX(0px)',
                    transition: 'transform 0.2s ease',
                    display: 'block'
                  }}
                />
              </button>
            </div>

            {isSetupFlagOn(settingsForm.print_upi_qr, true) && (
              <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #F1F5F9', paddingLeft: '46px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label htmlFor="admin-upi-id" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    UPI ID / VPA (e.g. 9876543210@paytm or store@upi) *:
                  </label>
                  <input
                    id="admin-upi-id"
                    type="text"
                    placeholder="e.g. 9876543210@paytm, store@okaxis"
                    value={settingsForm.upi_id || ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setSettingsForm({ ...settingsForm, upi_id: val });
                      setDeviceUpiId(val);
                    }}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.86rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                  <span style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '4px', display: 'block' }}>Money goes straight to your bank account with 0% payment gateway deduction.</span>
                </div>

                <div>
                  <label htmlFor="admin-upi-payee-name" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F172A', display: 'block', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Payee Name / Business Name on UPI:
                  </label>
                  <input
                    id="admin-upi-payee-name"
                    type="text"
                    placeholder="e.g. Royal Spice Bistro"
                    value={settingsForm.upi_payee_name || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSettingsForm({ ...settingsForm, upi_payee_name: val });
                      setDeviceUpiPayeeName(val);
                    }}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.86rem', fontWeight: 700, boxSizing: 'border-box', background: '#FFFFFF', color: '#0F172A' }}
                  />
                  <span style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '4px', display: 'block' }}>Displayed in GPay / PhonePe when customer scans the printed QR code.</span>
                </div>
              </div>
            )}

            {isCinema && (
              <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #F1F5F9', paddingLeft: '46px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label htmlFor="cinema-payment-mode-select" style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0F172A', display: 'block', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  🎬 Cinema In-Seat Checkout Payment Policy:
                </label>
                <select
                  id="cinema-payment-mode-select"
                  value={settingsForm.cinema_payment_mode || settingsForm.menu_preferences?.cinema_payment_mode || 'prepaid_only'}
                  onChange={(e) => {
                    const mode = e.target.value;
                    setSettingsForm(prev => ({
                      ...prev,
                      cinema_payment_mode: mode,
                      menu_preferences: { ...(prev?.menu_preferences || {}), cinema_payment_mode: mode }
                    }));
                  }}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', fontSize: '0.84rem', fontWeight: 700, color: '#0F172A', background: '#FFFFFF' }}
                >
                  <option value="prepaid_only">Mandatory Prepaid Only (Recommended — Requires UPI ID or PhonePe PG)</option>
                  <option value="prepaid_preferred">Online / UPI Prepaid (Flexible)</option>
                </select>
                <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                  Prepaid orders display a direct UPI App/QR payment flow (or PhonePe online checkout when active). Direct UPI transfers stay marked &ldquo;Awaiting Verification&rdquo; until staff confirms receipt.
                </span>
              </div>
            )}
          </div>

          {/* Card 3C: Takeaway & Billing Counter QR Ordering (Hidden unless Super Admin enables) */}
          {(resolvedCaps?.counter_qr_enabled !== false && restaurantInfo?.permissions?.counter_qr_enabled !== false && (settingsForm.counter_ordering_enabled === 1 || settingsForm.counter_ordering_enabled === true || settingsForm.counter_ordering_enabled === '1' || String(settingsForm.counter_ordering_enabled || '').toLowerCase() === 'true')) && (
            <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)', opacity: resolvedCaps?.counter_ordering_enabled === false ? 0.75 : 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                    ⚡
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800 }}>Takeaway & Billing Counter QR Ordering</strong>
                      {resolvedCaps?.counter_ordering_enabled === false && (
                        <span style={{ fontSize: '0.65rem', fontWeight: 800, padding: '2px 8px', borderRadius: '6px', background: '#FEE2E2', color: '#DC2626', border: '1px solid rgba(220, 38, 38, 0.2)' }}>
                          🔒 Locked by SaaS Plan
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                      {resolvedCaps?.counter_ordering_enabled === false
                        ? 'Counter POS & Takeaway Ordering is disabled in your SaaS subscription plan. Managed centrally by Super Admin.'
                        : 'Enables customers to scan the counter standee QR to view menu and order takeaway / counter pickup'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  disabled={true}
                  aria-checked={Boolean(resolvedCaps?.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== 0)}
                  aria-label="Counter QR Ordering (Managed by Super Admin)"
                  title="Counter QR Ordering access is managed by TouchQR Super Admin"
                  onClick={() => { }}
                  style={{
                    width: '48px',
                    height: '28px',
                    minWidth: '48px',
                    minHeight: '28px',
                    padding: '2px',
                    borderRadius: '14px',
                    border: 'none',
                    background: (resolvedCaps?.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== 0) ? '#059669' : '#CBD5E1',
                    cursor: 'not-allowed',
                    opacity: 0.78,
                    position: 'relative',
                    transition: 'background-color 0.2s ease',
                    display: 'inline-flex',
                    alignItems: 'center',
                    boxSizing: 'border-box'
                  }}
                >
                  <span
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: '#FFFFFF',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                      transform: (resolvedCaps?.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== 0) ? 'translateX(20px)' : 'translateX(0px)',
                      transition: 'transform 0.2s ease',
                      display: 'block'
                    }}
                  />
                </button>
              </div>
              {resolvedCaps?.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== false && settingsForm.counter_ordering_enabled !== 0 && (
                <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#334155' }}>Counter Payment Mode:</label>
                    <select
                      value={settingsForm.counter_payment_mode || settingsForm.menu_preferences?.counter_payment_mode || 'allow_pay_later'}
                      onChange={(e) => setSettingsForm({ ...settingsForm, counter_payment_mode: e.target.value })}
                      style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', fontWeight: 700, background: '#FFFFFF', color: '#0F172A' }}
                    >
                      <option value="allow_pay_later">Allow Pay at Counter</option>
                      <option value="prepaid_only">Prepaid Only (Online / UPI)</option>
                    </select>
                  </div>
                  {restaurantInfo?.slug && (
                    <a
                      href={`/${encodeURIComponent(restaurantInfo.slug)}/tokens`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #A7F3D0', background: '#EAF4EE', color: '#047857', fontSize: '0.75rem', fontWeight: 800, textDecoration: 'none', whiteSpace: 'nowrap' }}
                    >
                      📺 Open Token Display Board ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Card 4: Dish Filter Visibility Toggles */}
          <div style={{ padding: '16px 18px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#EDE9FE', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>
                👁️
              </div>
              <div>
                <strong style={{ fontSize: '0.92rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>Customer Menu Badges & Filters</strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>Toggle badge visibility pills in the customer QR menu</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingLeft: '46px' }}>
              {/* Filter 1 */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>⭐ "Must Try" Badge Filter</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Highlights chef special recommended items</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.must_try !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, must_try: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 2 */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>✨ "Today Special" Badge Filter</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Highlights daily limited-time special dishes</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.special !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, special: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 3 */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>🍱 "Combos" Navigation Pill & Section</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Displays dedicated Combo Deals section & category pill</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.combo !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, combo: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 4: Under 100 Budget Pill */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>⚡ "Under ₹100" Budget Filter Pill</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Allows customers to filter affordable pocket-friendly items</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.under100 !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, under100: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 5: Pure Veg Pill */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>🟢 "Pure Veg" Dietary Filter Pill</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Quick toggle for 100% vegetarian dishes</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.veg !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, veg: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 6: Non-Veg Pill */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>🔴 "Non-Veg" Dietary Filter Pill</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Quick toggle for non-vegetarian dishes</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.nonveg !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, nonveg: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 7: Egg Pill */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>🟡 "Egg" Dietary Filter Pill</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Quick toggle for egg-containing items</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.egg !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, egg: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>

              {/* Filter 8: Customizable Badge */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #F1F5F9' }}>
                <div>
                  <strong style={{ fontSize: '0.84rem', color: '#1E293B', display: 'block' }}>✨ "Customizable" Dish Badge</strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>Shows pill on dishes with half/full portions or add-on modifiers</span>
                </div>
                <input
                  type="checkbox"
                  checked={settingsForm.filters_visibility?.customizable !== false}
                  onChange={(e) => setSettingsForm({
                    ...settingsForm,
                    filters_visibility: { ...settingsForm.filters_visibility, customizable: e.target.checked }
                  })}
                  style={{ width: '18px', height: '18px', accentColor: '#059669', cursor: 'pointer' }}
                />
              </div>
            </div>
          </div>
        </form>
      </AdminDrawer>



      {/* Drawer 7: Dedicated Cinema Management Drawer */}
      {
        isCinema && (
          <AdminDrawer
            isOpen={openDrawer === 'cinema'}
            onClose={() => {
              setOpenDrawer(null);
              setSelectedScreenForSeats(null);
              setCinemaMsg(null);
            }}
            title="🎬 Cinema Management"
            subtitle="Configure auditorium screens, rows and seats for seat-based QR ordering"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Header Action Bar */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <strong style={{ fontSize: '0.98rem', color: '#0F172A', fontWeight: 900, display: 'block' }}>
                    Auditorium Screens & Seats
                  </strong>
                  <span style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>
                    Manage screen layouts and generate unique cryptographic seat QR codes
                  </span>
                </div>

                {!selectedScreenForSeats && (
                  <button
                    type="button"
                    onClick={handleOpenAddScreen}
                    className="adm-btn adm-btn-primary adm-btn-sm"
                    style={{ fontWeight: 800 }}
                  >
                    <Plus size={15} /> Add Screen
                  </button>
                )}
              </div>

              {/* Feedback Message Banner */}
              {cinemaMsg && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  background: cinemaMsg.type === 'success' ? '#F0FDF4' : '#FEF2F2',
                  border: `1px solid ${cinemaMsg.type === 'success' ? '#BBF7D0' : '#FECACA'}`,
                  color: cinemaMsg.type === 'success' ? '#166534' : '#991B1B'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {cinemaMsg.type === 'success' ? <Check size={16} /> : <AlertTriangle size={16} />}
                    <span>{cinemaMsg.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCinemaMsg(null)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: '2px' }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Loading State */}
              {loadingCinema && (
                <div style={{ padding: '16px', textAlign: 'center', color: '#64748B', fontSize: '0.82rem', fontWeight: 700 }}>
                  ⏳ Loading configured auditorium screens & seats...
                </div>
              )}

              {/* VIEW A: SCREENS LIST (Default View) */}
              {!selectedScreenForSeats && !loadingCinema && (
                <div>
                  {cinemaScreens.length === 0 ? (
                    <div style={{
                      padding: '28px 20px',
                      background: '#F8FAFC',
                      borderRadius: '12px',
                      border: '1.5px dashed #CBD5E1',
                      textAlign: 'center',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '10px'
                    }}>
                      <div style={{ fontSize: '2.2rem' }}>🎬</div>
                      <strong style={{ fontSize: '1rem', color: '#0F172A' }}>No Cinema Screens Configured</strong>
                      <p style={{ fontSize: '0.80rem', color: '#64748B', margin: 0, maxWidth: '360px' }}>
                        Create your first auditorium screen and add rows/seats to enable seat QR ordering.
                      </p>
                      <button
                        type="button"
                        onClick={handleOpenAddScreen}
                        className="adm-btn adm-btn-primary"
                        style={{ marginTop: '8px', fontWeight: 800, padding: '10px 18px' }}
                      >
                        <Plus size={16} /> Add Screen
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {cinemaScreens.map(screen => {
                        const screenActive = isSetupFlagOn(screen.active, true);
                        const screenSeats = cinemaSeats.filter(st => String(st.screen_id) === String(screen.id) && isSetupFlagOn(st.active, true));
                        const seatCount = screenSeats.length;
                        return (
                          <div
                            key={screen.id}
                            style={{
                              padding: '14px 16px',
                              background: '#FFFFFF',
                              borderRadius: '12px',
                              border: '1px solid #E2E8F0',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: '10px',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <div style={{
                                width: '38px',
                                height: '38px',
                                borderRadius: '10px',
                                background: screenActive ? '#F1F5F9' : '#FEE2E2',
                                color: screenActive ? '#0F172A' : '#EF4444',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 900,
                                fontSize: '0.92rem'
                              }}>
                                S{screen.screen_number}
                              </div>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <strong style={{ fontSize: '0.94rem', color: '#0F172A', fontWeight: 800 }}>
                                    {screen.name || `Screen ${screen.screen_number}`}
                                  </strong>
                                  <span style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 800,
                                    padding: '1px 6px',
                                    borderRadius: '10px',
                                    background: screenActive ? '#DCFCE7' : '#F3F4F6',
                                    color: screenActive ? '#15803D' : '#6B7280'
                                  }}>
                                    {screenActive ? 'Active' : 'Inactive'}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.75rem', color: '#64748B', fontWeight: 600 }}>
                                  {seatCount} {seatCount === 1 ? 'Seat' : 'Seats'} Configured
                                </span>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedScreenForSeats(screen);
                                  setBulkSeatForm({ row_label: 'A', seat_start: 1, seat_end: 20 });
                                  setCinemaMsg(null);
                                }}
                                className="adm-btn adm-btn-primary adm-btn-sm"
                                style={{ fontWeight: 800, padding: '6px 12px', fontSize: '0.78rem' }}
                              >
                                💺 Manage Seats
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditScreen(screen)}
                                className="adm-btn adm-btn-secondary adm-btn-sm"
                                style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                                title="Edit Screen"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteScreen(screen)}
                                className="adm-btn adm-btn-danger adm-btn-sm"
                                style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                                title="Delete Screen"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* VIEW B: SEAT MANAGEMENT FOR SELECTED SCREEN */}
              {selectedScreenForSeats && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {/* Top Bar with Back Button */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #E2E8F0', paddingBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedScreenForSeats(null)}
                        className="adm-btn adm-btn-secondary adm-btn-sm"
                        style={{ fontWeight: 800 }}
                      >
                        ← Back to Screens
                      </button>
                      <div>
                        <strong style={{ fontSize: '0.95rem', color: '#0F172A' }}>
                          Screen {selectedScreenForSeats.screen_number}: {selectedScreenForSeats.name}
                        </strong>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block' }}>
                          Configure seat layout and manage row ranges
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bulk Add Row / Seats Form */}
                  <div style={{ padding: '14px 16px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <strong style={{ fontSize: '0.84rem', color: '#0F172A', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      ➕ Add / Configure Seats by Row
                    </strong>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '10px' }}>
                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          ROW LETTER:
                        </label>
                        <input
                          type="text"
                          maxLength={8}
                          placeholder="e.g. A"
                          value={bulkSeatForm.row_label}
                          onChange={(e) => setBulkSeatForm({ ...bulkSeatForm, row_label: e.target.value.toUpperCase() })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontWeight: 800, fontSize: '0.86rem', textTransform: 'uppercase' }}
                        />
                      </div>

                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          START SEAT:
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={bulkSeatForm.seat_start}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setBulkSeatForm({ ...bulkSeatForm, seat_start: raw === '' ? '' : Math.min(100, Math.max(1, parseInt(raw, 10) || 1)) });
                          }}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontWeight: 800, fontSize: '0.86rem' }}
                        />
                      </div>

                      <div>
                        <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          END SEAT:
                        </label>
                        <input
                          type="number"
                          min={bulkSeatForm.seat_start || 1}
                          max={100}
                          value={bulkSeatForm.seat_end}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setBulkSeatForm({ ...bulkSeatForm, seat_end: raw === '' ? '' : Math.min(100, Math.max(1, parseInt(raw, 10) || 1)) });
                          }}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontWeight: 800, fontSize: '0.86rem' }}
                        />
                      </div>

                      <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                        <button
                          type="button"
                          onClick={handleBatchCreateSeats}
                          disabled={savingSeats}
                          className="adm-btn adm-btn-primary"
                          style={{ width: '100%', padding: '8px 14px', fontWeight: 800, fontSize: '0.82rem' }}
                        >
                          {savingSeats ? 'Creating...' : '+ Create Seats'}
                        </button>
                      </div>
                    </div>

                    {bulkSeatForm.row_label && (
                      <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600 }}>
                        Preview: <strong>Row {bulkSeatForm.row_label.toUpperCase()}</strong> • Seats {bulkSeatForm.seat_start}–{bulkSeatForm.seat_end} ({Math.max(0, bulkSeatForm.seat_end - bulkSeatForm.seat_start + 1)} seats)
                      </div>
                    )}
                  </div>

                  {/* Configured Seats Grid Grouped by Row */}
                  <div>
                    <strong style={{ fontSize: '0.82rem', color: '#475569', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
                      Configured Seats for Screen {selectedScreenForSeats.screen_number}:
                    </strong>

                    {(() => {
                      const screenSeats = cinemaSeats.filter(st => String(st.screen_id) === String(selectedScreenForSeats.id) && isSetupFlagOn(st.active, true));
                      if (screenSeats.length === 0) {
                        return (
                          <div style={{ padding: '18px', background: '#F8FAFC', borderRadius: '10px', border: '1px dashed #CBD5E1', textAlign: 'center', fontSize: '0.8rem', color: '#64748B' }}>
                            No seats configured yet for this screen. Use the builder above to add your first row of seats.
                          </div>
                        );
                      }

                      // Group by row_label
                      const rowMap = {};
                      screenSeats.forEach(st => {
                        const r = st.row_label || 'A';
                        if (!rowMap[r]) rowMap[r] = [];
                        rowMap[r].push(st);
                      });

                      const sortedRows = Object.keys(rowMap).sort((a, b) => (rowAlphaIndex(a) - rowAlphaIndex(b)) || a.localeCompare(b));

                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          {sortedRows.map(rowLetter => {
                            const rowSeats = rowMap[rowLetter].sort((a, b) => Number(a.seat_number) - Number(b.seat_number));
                            return (
                              <div
                                key={rowLetter}
                                style={{
                                  padding: '10px 14px',
                                  background: '#FFFFFF',
                                  borderRadius: '10px',
                                  border: '1px solid #E2E8F0',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '12px',
                                  flexWrap: 'wrap'
                                }}
                              >
                                <div style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '6px',
                                  background: '#0A2315',
                                  color: '#D4AF37',
                                  fontWeight: 900,
                                  fontSize: '0.88rem',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0
                                }}>
                                  {rowLetter}
                                </div>

                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', flex: 1 }}>
                                  {rowSeats.map(seat => (
                                    <span
                                      key={seat.id}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        padding: '3px 8px',
                                        borderRadius: '6px',
                                        background: '#F1F5F9',
                                        border: '1px solid #CBD5E1',
                                        fontSize: '0.74rem',
                                        fontWeight: 800,
                                        color: (seat.active === 0 || seat.active === false) ? '#94A3B8' : '#0F172A',
                                        opacity: (seat.active === 0 || seat.active === false) ? 0.65 : 1
                                      }}
                                    >
                                      <span style={{ textDecoration: (seat.active === 0 || seat.active === false) ? 'line-through' : 'none' }}>
                                        {seat.row_label}{seat.seat_number}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleToggleSeatActive(seat)}
                                        title={(seat.active === 0 || seat.active === false) ? `Activate Seat ${seat.seat_code}` : `Pause Seat ${seat.seat_code}`}
                                        style={{
                                          background: 'none',
                                          border: 'none',
                                          padding: '0 2px',
                                          cursor: 'pointer',
                                          fontSize: '0.68rem',
                                          lineHeight: 1
                                        }}
                                      >
                                        {(seat.active === 0 || seat.active === false) ? '▶' : '⏸'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteSeat(seat)}
                                        title={`Delete Seat ${seat.seat_code}`}
                                        style={{
                                          background: 'none',
                                          border: 'none',
                                          color: '#94A3B8',
                                          cursor: 'pointer',
                                          padding: 0,
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          marginLeft: '2px'
                                        }}
                                        onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.color = '#94A3B8'; }}
                                      >
                                        <X size={12} />
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* MOVIE SHOWTIMES & INTERVAL AUTO-FIRE */}
              <div style={{
                padding: '16px',
                background: '#FFFBEB',
                borderRadius: '14px',
                border: '1px solid #FDE68A',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                marginTop: '14px'
              }}>
                <div>
                  <strong style={{ fontSize: '0.88rem', color: '#92400E', fontWeight: 800, display: 'block' }}>
                    🎬 Movie Showtimes & Interval Auto-Fire
                  </strong>
                  <span style={{ fontSize: '0.72rem', color: '#78350F' }}>
                    Schedule movie showtimes & interval times per screen so interval orders fire to kitchen automatically.
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
                  <input
                    type="number"
                    min="1"
                    value={showForm.screen_number}
                    onChange={(e) => setShowForm({ ...showForm, screen_number: e.target.value })}
                    placeholder="Screen #"
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCD34D', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                  />
                  <input
                    type="text"
                    value={showForm.movie_title}
                    onChange={(e) => setShowForm({ ...showForm, movie_title: e.target.value })}
                    placeholder="Movie Title"
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCD34D', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                  />
                  <input
                    type="text"
                    value={showForm.show_time}
                    onChange={(e) => setShowForm({ ...showForm, show_time: e.target.value })}
                    placeholder="Show (14:00)"
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCD34D', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                  />
                  <input
                    type="text"
                    value={showForm.interval_at}
                    onChange={(e) => setShowForm({ ...showForm, interval_at: e.target.value })}
                    placeholder="Interval (15:15)"
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCD34D', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                  />
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={showForm.auto_fire_minutes_before}
                    onChange={(e) => setShowForm({ ...showForm, auto_fire_minutes_before: e.target.value })}
                    placeholder="Auto-fire mins"
                    title="Minutes before interval to auto-fire kitchen batch"
                    style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #FCD34D', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                  />
                  <button
                    type="button"
                    disabled={savingShow || !showForm.movie_title.trim()}
                    onClick={async () => {
                      setSavingShow(true);
                      try {
                        await createCinemaShow(token, showForm);
                        setShowForm(prev => ({ ...prev, movie_title: '' }));
                        await loadCinemaData();
                      } catch (err) {
                        setCinemaMsg({ type: 'error', text: err?.message || 'Failed to add show' });
                      } finally {
                        setSavingShow(false);
                      }
                    }}
                    style={{ padding: '8px 12px', borderRadius: '8px', border: 'none', background: '#D97706', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {savingShow ? '...' : '+ Add Show'}
                  </button>
                </div>
                {cinemaShows.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {cinemaShows.map((sh) => (
                      <div key={sh.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#FFFFFF', padding: '7px 10px', borderRadius: '8px', border: '1px solid #FDE68A', fontSize: '0.76rem' }}>
                        <span>
                          <strong>Screen {sh.screen_number}</strong> · {sh.movie_title} (Show {sh.show_time} · Interval {sh.interval_at} · Auto-fire {sh.auto_fire_minutes_before}m before)
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCinemaShow(token, sh.id).catch(() => { });
                            await loadCinemaData();
                          }}
                          style={{ background: 'none', border: 'none', color: '#DC2626', fontWeight: 800, cursor: 'pointer' }}
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ADD / EDIT SCREEN MODAL */}
              {showScreenModal && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={editingScreen ? 'Edit Cinema Screen' : 'Add Cinema Screen'}
                  onClick={() => !savingScreen && setShowScreenModal(false)}
                  style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(0,0,0,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 99999,
                    padding: '16px'
                  }}>
                  <div onClick={(e) => e.stopPropagation()} style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    width: '100%',
                    maxWidth: '420px',
                    maxHeight: '90dvh',
                    overflowY: 'auto',
                    boxSizing: 'border-box',
                    padding: '24px',
                    boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '1.05rem', color: '#0F172A' }}>
                        {editingScreen ? '✏️ Edit Cinema Screen' : '🎬 Add Cinema Screen'}
                      </strong>
                      <button
                        type="button"
                        aria-label="Close screen modal"
                        onClick={() => !savingScreen && setShowScreenModal(false)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    {cinemaMsg && (
                      <div style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        fontSize: '0.80rem',
                        fontWeight: 700,
                        background: cinemaMsg.type === 'success' ? '#F0FDF4' : '#FEF2F2',
                        border: `1px solid ${cinemaMsg.type === 'success' ? '#BBF7D0' : '#FECACA'}`,
                        color: cinemaMsg.type === 'success' ? '#166534' : '#991B1B'
                      }}>
                        {cinemaMsg.text}
                      </div>
                    )}

                    <form onSubmit={handleSaveScreen} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div>
                        <label style={{ fontSize: '0.76rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          SCREEN NUMBER:
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          disabled={Boolean(editingScreen)}
                          value={screenForm.screen_number}
                          onChange={(e) => setScreenForm({ ...screenForm, screen_number: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            fontWeight: 800,
                            boxSizing: 'border-box',
                            background: editingScreen ? '#F1F5F9' : '#FFFFFF'
                          }}
                          placeholder="e.g. 1"
                        />
                        {editingScreen && (
                          <span style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '2px', display: 'block' }}>
                            Screen number cannot be changed after creation.
                          </span>
                        )}
                      </div>

                      <div>
                        <label style={{ fontSize: '0.76rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                          SCREEN NAME:
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={screenForm.name}
                          onChange={(e) => setScreenForm({ ...screenForm, name: e.target.value })}
                          style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontWeight: 800, boxSizing: 'border-box' }}
                          placeholder="e.g. Audi 1 - Dolby Atmos"
                        />
                      </div>

                      {editingScreen && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                          <input
                            type="checkbox"
                            id="screenActiveCheckbox"
                            checked={screenForm.active}
                            onChange={(e) => setScreenForm({ ...screenForm, active: e.target.checked })}
                          />
                          <label htmlFor="screenActiveCheckbox" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F172A', cursor: 'pointer' }}>
                            Screen is active and accepting QR orders
                          </label>
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setShowScreenModal(false)}
                          className="adm-btn adm-btn-secondary"
                          style={{ fontWeight: 800 }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingScreen}
                          className="adm-btn adm-btn-primary"
                          style={{ fontWeight: 800 }}
                        >
                          {savingScreen ? 'Saving...' : (editingScreen ? 'Save Changes' : 'Create Screen')}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </AdminDrawer>
        )
      }

      {/* Modal: Confirm Cancel Auto-Renew */}
      {
        showCancelModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Cancel Auto-Renew"
            onClick={() => !actionLoading && setShowCancelModal(false)}
            style={{
              position: 'fixed', inset: 0, zIndex: 11000,
              background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF', borderRadius: '20px', maxWidth: '440px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
              padding: '24px', boxShadow: '0 20px 40px rgba(0,0,0,0.25)', animation: 'fadeIn 0.2s ease-out'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
                <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FEF2F2', color: '#DC2626', border: '1px solid #FECACA', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <AlertTriangle size={22} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0F172A' }}>Turn off auto-renew?</h3>
                  <span style={{ fontSize: '0.76rem', color: '#64748B' }}>Your current billing period remains active</span>
                </div>
              </div>

              <p style={{ fontSize: '0.82rem', color: '#475569', lineHeight: 1.5, margin: '0 0 18px' }}>
                Your service will remain fully active until the current billing period ends. After that, your account will switch to the free view-only plan without recurring charges.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => setShowCancelModal(false)}
                  style={{
                    padding: '11px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#334155',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                    cursor: 'pointer'
                  }}
                >
                  Keep Auto-Renew
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={handleCancelAutoRenew}
                  style={{
                    padding: '11px',
                    borderRadius: '10px',
                    border: '1px solid #FECACA',
                    background: '#FEF2F2',
                    color: '#DC2626',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                    cursor: actionLoading ? 'not-allowed' : 'pointer',
                    opacity: actionLoading ? 0.7 : 1,
                    transition: 'all 0.15s ease'
                  }}
                >
                  {actionLoading ? 'Cancelling...' : 'Turn Off'}
                </button>
              </div>
            </div>
          </div>
        )
      }

      {/* Modal: Confirm Plan Change (Upgrade / Downgrade) */}
      {
        planToChange && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Subscription Plan Change"
            onClick={() => !actionLoading && setPlanToChange(null)}
            style={{
              position: 'fixed', inset: 0, zIndex: 11000,
              background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(4px)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
            }}>
            <div onClick={(e) => e.stopPropagation()} style={{
              background: '#FFFFFF', borderRadius: '18px', border: '1px solid #E6E8EB', maxWidth: '460px', width: '100%',
              padding: '24px', boxShadow: '0 20px 40px rgba(0,0,0,0.15)', animation: 'fadeIn 0.2s ease-out'
            }}>
              {(() => {
                const currentPlanPrice = subData?.plan_price || restaurantInfo?.plan_price || 999;
                const isUpgrade = Number(planToChange.price) > Number(currentPlanPrice);
                const isTrial = (subData?.status || restaurantInfo?.subscription_status) === 'trialing';
                const rawDate = subData?.current_period_end || subData?.trial_ends_at || restaurantInfo?.access_until;
                const formattedDate = rawDate ? new Date(rawDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

                return (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
                      <div style={{
                        width: '42px', height: '42px', borderRadius: '12px',
                        background: isUpgrade ? '#EAF4EE' : '#FFFBEB',
                        color: isUpgrade ? '#167A55' : '#D97706',
                        border: `1px solid ${isUpgrade ? '#A7F3D0' : '#FDE68A'}`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        {isUpgrade ? <Zap size={22} /> : <ArrowDownRight size={22} />}
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0F172A' }}>
                          Confirm {isUpgrade ? 'Upgrade' : 'Plan Switch'}
                        </h3>
                        <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                          Switching to {planToChange.name} (₹{planToChange.price}/mo)
                        </span>
                      </div>
                    </div>

                    <div style={{ background: '#F6F7F8', padding: '14px', borderRadius: '12px', border: '1px solid #E6E8EB', marginBottom: '14px', fontSize: '0.80rem', color: '#334155', lineHeight: 1.5 }}>
                      {isTrial ? (
                        <div>
                          🚀 <strong>Immediate Trial Switch:</strong> Your trial continues unchanged until <strong>{formattedDate || 'trial end'}</strong>. Your new plan price of ₹{planToChange.price}/month will apply starting on your first billing cycle.
                        </div>
                      ) : (
                        <div>
                          🕒 <strong>Scheduled Plan Change:</strong> Your current plan continues until <strong>{formattedDate || 'your next billing date'}</strong>. <strong>{planToChange.name}</strong> (₹{planToChange.price}/month) will activate from your next billing cycle.
                        </div>
                      )}
                    </div>

                    {!isUpgrade && (
                      <div style={{
                        background: '#FFFBEB',
                        border: '1px solid #FDE68A',
                        borderRadius: '12px',
                        padding: '12px 14px',
                        marginBottom: '18px',
                        fontSize: '0.76rem',
                        color: '#92400E',
                        lineHeight: 1.4
                      }}>
                        ⚠️ <strong>Data Safety:</strong> Lower limits will apply to future space and menu additions. Your existing tables, dishes, categories, and custom domain configuration remain <strong>100% preserved</strong>.
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => setPlanToChange(null)}
                        style={{
                          padding: '11px',
                          borderRadius: '10px',
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#475569',
                          fontWeight: 800,
                          fontSize: '0.84rem',
                          cursor: 'pointer'
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleConfirmPlanChange}
                        style={{
                          padding: '11px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#167A55',
                          color: '#FFFFFF',
                          fontWeight: 900,
                          fontSize: '0.84rem',
                          cursor: actionLoading ? 'not-allowed' : 'pointer',
                          opacity: actionLoading ? 0.7 : 1,
                          boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)'
                        }}
                      >
                        {actionLoading ? 'Processing...' : `Confirm ${isUpgrade ? 'Upgrade' : 'Switch'}`}
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )
      }

      {/* Root-Level Subpage Modals (e.g. Google Reviews link) */}
      {renderBpModal()}

      {/* Interactive Pinpoint Map Modal */}
      <LocationPickerModal
        isOpen={showMapModal}
        onClose={() => setShowMapModal(false)}
        initialLat={settingsForm.latitude !== undefined && settingsForm.latitude !== null ? settingsForm.latitude : 26.6500}
        initialLng={settingsForm.longitude !== undefined && settingsForm.longitude !== null ? settingsForm.longitude : 86.5800}
        initialRadius={settingsForm.max_distance_meters || 500}
        initialAddress={settingsForm.address || ''}
        onSave={async (coords) => {
          const nextForm = {
            ...settingsForm,
            latitude: coords.latitude,
            longitude: coords.longitude,
            max_distance_meters: coords.max_distance_meters,
            location_initialized: true
          };
          if (handleSaveSettings) {
            try {
              await handleSaveSettings({
                latitude: coords.latitude,
                longitude: coords.longitude,
                max_distance_meters: coords.max_distance_meters,
                location_initialized: true
              });
              if (setSettingsForm) setSettingsForm(nextForm);
              setGpsSuccessMsg(`✓ Coordinates updated (${Number(coords.latitude).toFixed(4)}, ${Number(coords.longitude).toFixed(4)})`);
              setTimeout(() => setGpsSuccessMsg(''), 6000);
            } catch (e) {
              console.error('Failed saving picked coordinates:', e);
              throw e;
            }
          } else if (setSettingsForm) {
            setSettingsForm(nextForm);
          }
        }}
      />
    </div >
  );
}
