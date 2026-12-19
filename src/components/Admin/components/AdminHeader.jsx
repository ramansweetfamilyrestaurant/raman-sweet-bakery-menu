import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Store, 
  Bell, 
  Menu, 
  HelpCircle, 
  LogOut, 
  X,
  Volume2,
  VolumeX
} from 'lucide-react';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { DESKTOP_SIDEBAR_ITEMS, MOBILE_DRAWER_ITEMS, ADMIN_NAV_GROUPS, isNavItemActive, getLocalizedNavLabel, canAccessNavItem } from '../adminNavigation';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';

export default function AdminHeader({
  restaurantInfo,
  username = 'admin',
  onLogout,
  onReturnToMenu,
  onOpenHelp,
  onOpenDayClosing,
  supportPhone,
  activeTab,
  setActiveTab,
  pendingOrdersCount = 0,
  newFeedbackCount = 0,
  pendingCallsCount = 0,
  analyticsEnabled = true,
  ordersEnabled = true,
  capabilities = {},
  acceptingOrders = true,
  onToggleStoreStatus,
  storeStatusSaving = false,
  userRole = '',
  showDeviceAlarmMute = false,
  deviceAlarmMuted = false,
  onToggleDeviceAlarmMute
}) {
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [mobileLogoFailed, setMobileLogoFailed] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);
  const userMenuContainerRef = useRef(null);
  const hasTenantIdentity = Boolean(restaurantInfo && (restaurantInfo.business_type || restaurantInfo.service_model || restaurantInfo.id));
  const terms = getBusinessTerminology(restaurantInfo || {});
  const isCinema = terms?.serviceModel === 'cinema';
  const isHotel = terms?.serviceModel === 'hotel';
  const restoMobileName = restaurantInfo?.name || 'Business Admin';
  const resolvedMobileLogo = resolveImageUrl(restaurantInfo?.logo);
  const categoryMobileLabel = hasTenantIdentity ? (terms?.venueName || 'Business Portal') : 'Business Portal';

  useEffect(() => {
    setMobileLogoFailed(false);
  }, [resolvedMobileLogo]);

  const quickNavActions = useMemo(() => {
    const navItems = DESKTOP_SIDEBAR_ITEMS
      .filter((item) => {
        if (!canAccessNavItem(item, userRole)) return false;
        if (item.id === 'analytics' && !analyticsEnabled) return false;
        if (item.id === 'orders' && !ordersEnabled) return false;
        return true;
      })
      .map((item) => ({
        id: item.id,
        label: getLocalizedNavLabel(item, restaurantInfo, 'desktopSidebar'),
        onSelect: () => {
          if (setActiveTab) setActiveTab(item.id);
        }
      }));
    if (ordersEnabled && canAccessNavItem({ id: 'notifications' }, userRole)) {
      navItems.push({
        id: 'notifications',
        label: 'Notifications & Alerts',
        onSelect: () => {
          if (setActiveTab) setActiveTab('notifications');
        }
      });
    }
    if (onOpenDayClosing) {
      navItems.push({
        id: 'action-day-closing',
        label: isCinema ? 'Cinema Shift Closing' : isHotel ? 'Hotel Night Audit' : 'Day Closing Report',
        onSelect: () => onOpenDayClosing()
      });
    }
    if (onOpenHelp) {
      navItems.push({
        id: 'action-help',
        label: 'Help & Support',
        onSelect: () => onOpenHelp()
      });
    }
    return navItems;
  }, [analyticsEnabled, ordersEnabled, restaurantInfo, setActiveTab, onOpenDayClosing, onOpenHelp, isCinema, isHotel]);

  const filteredQuickActions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return quickNavActions;
    return quickNavActions.filter((entry) =>
      entry.label.toLowerCase().includes(q) || entry.id.toLowerCase().includes(q)
    );
  }, [quickNavActions, searchQuery]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (showLogoutConfirm || showMobileDrawer) return;
        if (typeof window !== 'undefined' && window.innerWidth <= 900) return;
        e.preventDefault();
        setShowSearchResults(true);
        searchInputRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        if (showLogoutConfirm) setShowLogoutConfirm(false);
        if (showMobileDrawer) setShowMobileDrawer(false);
        if (showUserMenu) setShowUserMenu(false);
        if (showSearchResults) {
          setShowSearchResults(false);
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showUserMenu, showLogoutConfirm, showMobileDrawer, showSearchResults]);

  useEffect(() => {
    if (!showUserMenu && !showSearchResults) return;
    const handlePointerDown = (e) => {
      if (showUserMenu && userMenuContainerRef.current && !userMenuContainerRef.current.contains(e.target)) {
        setShowUserMenu(false);
      }
      if (showSearchResults && searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchResults(false);
      }
    };
    const handleFocusIn = (e) => {
      if (showSearchResults && searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchResults(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('focusin', handleFocusIn);
    };
  }, [showUserMenu, showSearchResults]);

  const currentHour = new Date().getHours();
  const greeting = currentHour < 12 ? 'Good morning' : currentHour < 17 ? 'Good afternoon' : 'Good evening';
  const initials = (username || 'AD').substring(0, 2).toUpperCase();

  return (
    <header style={{
      height: '68px',
      background: '#FFFFFF',
      borderBottom: '1px solid #E2E8F0',
      padding: '0 clamp(10px, 3vw, 20px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      boxSizing: 'border-box',
      width: '100%',
      position: 'sticky',
      top: 0,
      zIndex: 90,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      <style>{`
        .adm-header-mobile-toggle { display: none !important; }
        .header-biz-text { display: inline !important; }
        .header-global-search { display: flex !important; }
        @media (min-width: 901px) and (max-width: 1120px) {
          .header-global-search { width: 160px !important; }
        }
        @media (max-width: 900px) {
          .adm-header-mobile-toggle { display: flex !important; }
          .header-global-search { display: none !important; }
        }
        @media (max-width: 640px) {
          .header-biz-text { display: none !important; }
          .header-biz-chevron { display: none !important; }
          .header-desktop-subtitle { display: none !important; }
          .hide-on-mobile { display: none !important; }
        }
        @media (max-width: 360px) {
          .adm-header-right { gap: 4px !important; }
        }
      `}</style>

      {/* LEFT: Menu Toggle + Dynamic Greeting */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
        <button
          onClick={() => setShowMobileDrawer(true)}
          className="adm-header-mobile-toggle"
          style={{
            background: 'transparent',
            border: 'none',
            color: '#0F172A',
            cursor: 'pointer',
            padding: '4px',
            minWidth: '36px',
            minHeight: '36px',
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'center'
          }}
          title="Open Navigation Menu"
        >
          <Menu size={22} />
        </button>

        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 600, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {greeting},
          </div>
          <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.2, letterSpacing: '-0.01em', display: 'flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
            <span>Admin!</span>
            <span>👋</span>
          </div>
        </div>
      </div>

      {/* RIGHT: Global Search + Storefront + Bell + User Avatar */}
      <div className="adm-header-right" style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative', flexShrink: 0 }}>
        {/* Global Search Bar (Desktop) */}
        <div
          ref={searchContainerRef}
          className="header-global-search"
          style={{
            position: 'relative',
            alignItems: 'center',
            background: '#F8FAFC',
            border: showSearchResults ? '1px solid #94A3B8' : '1px solid #E2E8F0',
            borderRadius: '10px',
            padding: '6px 12px',
            width: '240px'
          }}
        >
          <span style={{ color: '#94A3B8', fontSize: '0.80rem', marginRight: '6px' }}>🔍</span>
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Quick navigation search"
            value={searchQuery}
            onFocus={() => setShowSearchResults(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSearchResults(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filteredQuickActions.length > 0) {
                e.preventDefault();
                filteredQuickActions[0].onSelect();
                setSearchQuery('');
                setShowSearchResults(false);
                searchInputRef.current?.blur();
              }
            }}
            placeholder="Jump to section..."
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: '0.78rem',
              color: '#0F172A',
              width: '100%'
            }}
          />
          <span style={{
            fontSize: '0.62rem',
            color: '#94A3B8',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '4px',
            padding: '1px 5px',
            fontWeight: 700,
            whiteSpace: 'nowrap'
          }}>
            Ctrl K
          </span>

          {showSearchResults && (
            <div style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              left: 0,
              right: 0,
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '12px',
              boxShadow: '0 12px 28px rgba(15, 23, 42, 0.14)',
              padding: '6px',
              maxHeight: '280px',
              overflowY: 'auto',
              zIndex: 120
            }}>
              {filteredQuickActions.length === 0 ? (
                <div style={{ padding: '10px', fontSize: '0.76rem', color: '#64748B', textAlign: 'center' }}>
                  No matching admin section
                </div>
              ) : (
                filteredQuickActions.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      entry.onSelect();
                      setSearchQuery('');
                      setShowSearchResults(false);
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: 'none',
                      background: entry.id === activeTab ? '#F1F5F9' : 'transparent',
                      color: '#0F172A',
                      fontSize: '0.78rem',
                      fontWeight: entry.id === activeTab ? 800 : 600,
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span>{entry.label}</span>
                    {entry.id === activeTab && (
                      <span style={{ fontSize: '0.64rem', color: '#64748B', fontWeight: 700 }}>Active</span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Business View Storefront Button (New Tab) */}
        <button
          type="button"
          onClick={() => {
            if (restaurantInfo?.slug && typeof window !== 'undefined') {
              window.open(`${window.location.origin}/${encodeURIComponent(restaurantInfo.slug)}`, '_blank', 'noopener,noreferrer');
            } else if (onReturnToMenu) {
              onReturnToMenu(restaurantInfo?.slug);
            }
          }}
          style={{
            height: '36px',
            minWidth: '36px',
            padding: '0 10px',
            borderRadius: '10px',
            border: '1px solid #E2E8F0',
            background: '#FFFFFF',
            color: '#0F172A',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            flexShrink: 0,
            boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
          }}
          title="Open Public Menu & Storefront"
        >
          <Store size={16} color="#0F172A" />
          <span className="header-biz-text">Storefront</span>
        </button>

        {/* 🌙 Day-End Closing & Shift Summary Button */}
        {onOpenDayClosing && (
          <button
            onClick={onOpenDayClosing}
            style={{
              height: '36px',
              minWidth: '36px',
              padding: '0 12px',
              borderRadius: '10px',
              border: '1px solid #B7DEC8',
              background: '#EAF4EE',
              color: '#167A55',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              flexShrink: 0,
              cursor: 'pointer',
              fontSize: '0.78rem',
              fontWeight: 800,
              boxShadow: '0 1px 2px rgba(6,78,59,0.08)'
            }}
            title={isCinema ? "Cinema Concessions & Seat Shift Closing" : isHotel ? "Hotel Night Audit & Day Closing" : "Day-End Closing & Cash Tally"}
          >
            <span>{isCinema ? '🎬' : isHotel ? '🏨' : '🌙'}</span>
            <span className="hide-on-mobile">{isCinema ? 'Shift Closing' : isHotel ? 'Night Audit' : 'Day Closing'}</span>
          </button>
        )}

        {/* Notification Bell */}
        {(() => {
          const totalBellCount = Number(pendingOrdersCount || 0) + Number(pendingCallsCount || 0);
          return (
            <>
            {showDeviceAlarmMute && onToggleDeviceAlarmMute && (
              <button
                type="button"
                onClick={onToggleDeviceAlarmMute}
                aria-label={deviceAlarmMuted ? 'Unmute order alarm on this device' : 'Mute order alarm on this device'}
                title={deviceAlarmMuted ? 'Order alarm muted on this device (click to unmute)' : 'Mute order alarm on this device only'}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  border: `1px solid ${deviceAlarmMuted ? '#FECACA' : '#E2E8F0'}`,
                  background: deviceAlarmMuted ? '#FEF2F2' : '#FFFFFF',
                  color: deviceAlarmMuted ? '#B42318' : '#0F172A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  cursor: 'pointer'
                }}
              >
                {deviceAlarmMuted ? <VolumeX size={17} color="#B42318" /> : <Volume2 size={17} color="#0F172A" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (setActiveTab) setActiveTab('notifications');
              }}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                color: '#0F172A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                cursor: 'pointer',
                position: 'relative'
              }}
              aria-label={`Notifications & Live Orders (${totalBellCount} pending)`}
              title="Notifications & Live Orders"
            >
              <Bell size={17} color="#0F172A" />
              {totalBellCount > 0 && (
                <span style={{
                  position: 'absolute',
                  top: '-2px',
                  right: '-2px',
                  background: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: '0.58rem',
                  fontWeight: 900,
                  minWidth: '15px',
                  height: '15px',
                  padding: '0 4px',
                  boxSizing: 'border-box',
                  borderRadius: '9999px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1.5px solid #FFFFFF'
                }}>
                  {totalBellCount}
                </span>
              )}
            </button>
            </>
          );
        })()}

        {/* User Avatar Circle & Dropdown */}
        <div ref={userMenuContainerRef} style={{ position: 'relative', flexShrink: 0 }}>
          <div
            role="button"
            tabIndex={0}
            aria-haspopup="menu"
            aria-expanded={showUserMenu}
            aria-label={`Account menu for ${username}`}
            onClick={() => setShowUserMenu(!showUserMenu)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setShowUserMenu(prev => !prev);
              }
            }}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              background: '#0F172A',
              color: '#FFFFFF',
              fontSize: '0.80rem',
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
              userSelect: 'none'
            }}
            title={`Admin User: ${username}`}
          >
            {initials}
          </div>

          {/* Dropdown Menu */}
          {showUserMenu && (
            <div style={{
              position: 'absolute',
              top: '46px',
              right: 0,
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '12px',
              boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
              padding: '8px',
              width: '180px',
              zIndex: 100
            }}>
              <div style={{ padding: '6px 10px', borderBottom: '1px solid #F1F5F9', marginBottom: '4px' }}>
                <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>{username}</strong>
                <span style={{ fontSize: '0.70rem', color: '#64748B' }}>{terms.businessNoun ? `${terms.businessNoun} Admin` : 'Business Admin'}</span>
              </div>

              <button
                onClick={() => {
                  setShowUserMenu(false);
                  if (onOpenDayClosing) onOpenDayClosing();
                }}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  fontSize: '0.78rem',
                  color: '#167A55',
                  fontWeight: 700,
                  cursor: 'pointer',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <span>{isCinema ? '🎬' : isHotel ? '🏨' : '🌙'}</span> {isCinema ? 'Cinema Shift Closing' : isHotel ? 'Hotel Night Audit' : 'Day Closing Report'}
              </button>

              <button
                onClick={() => {
                  setShowUserMenu(false);
                  if (onOpenHelp) onOpenHelp();
                }}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  fontSize: '0.78rem',
                  color: '#334155',
                  cursor: 'pointer',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <HelpCircle size={14} /> Help & Support
              </button>

              <button
                onClick={() => {
                  setShowUserMenu(false);
                  setShowLogoutConfirm(true);
                }}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  fontSize: '0.78rem',
                  color: '#DC2626',
                  cursor: 'pointer',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <LogOut size={14} /> Logout
              </button>
            </div>
          )}
        </div>

        {/* Logout Confirmation Modal (Portaled to document.body above AdminBottomNavigation) */}
        {showLogoutConfirm && typeof document !== 'undefined' && createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Logout"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowLogoutConfirm(false);
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '16px'
            }}
          >
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              padding: '24px',
              maxWidth: '360px',
              width: '100%',
              maxHeight: '90dvh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              textAlign: 'center',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
            }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0F172A', margin: '0 0 8px 0' }}>
                Confirm Logout
              </h3>
              <p style={{ fontSize: '0.84rem', color: '#64748B', margin: '0 0 20px 0' }}>
                Are you sure you want to log out of the admin panel?
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setShowLogoutConfirm(false)}
                  style={{
                    padding: '10px 18px',
                    minHeight: '42px',
                    borderRadius: '10px',
                    border: '1px solid #CBD5E1',
                    background: '#F8FAFC',
                    color: '#334155',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={onLogout}
                  style={{
                    padding: '10px 18px',
                    minHeight: '42px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#DC2626',
                    color: '#FFFFFF',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Yes, Logout
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
        {/* Mobile Navigation Drawer (Portaled to document.body above AdminBottomNavigation) */}
        {showMobileDrawer && typeof document !== 'undefined' && createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Admin Navigation"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 10000,
              display: 'flex'
            }}
          >
            {/* Backdrop */}
            <div
              onClick={() => setShowMobileDrawer(false)}
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0, 0, 0, 0.65)',
                backdropFilter: 'blur(3px)'
              }}
            />

            {/* Slide-out Panel */}
            <div style={{
              position: 'relative',
              width: '82%',
              maxWidth: '310px',
              height: '100dvh',
              background: '#FFFFFF',
              color: '#171A1F',
              borderRight: '1px solid #E6E8EB',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '20px 16px calc(24px + env(safe-area-inset-bottom, 0px))',
              boxSizing: 'border-box',
              boxShadow: '4px 0 24px rgba(16, 24, 40, 0.12)',
              zIndex: 10001,
              overflowY: 'auto'
            }}>
              <div>
                {/* Header: Business-First */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', paddingBottom: '14px', borderBottom: '1px solid #E6E8EB' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                    <div style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      border: '1px solid #E6E8EB',
                      background: '#EAF4EE',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      overflow: 'hidden'
                    }}>
                      {resolvedMobileLogo && !mobileLogoFailed ? (
                        <img
                          src={resolvedMobileLogo}
                          alt={restoMobileName}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={() => setMobileLogoFailed(true)}
                        />
                      ) : (
                        <span style={{ color: '#167A55', fontWeight: 800, fontSize: '1.05rem' }}>
                          {(restoMobileName || 'R').charAt(0).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{
                        fontSize: '0.90rem',
                        color: '#171A1F',
                        display: 'block',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }} title={restoMobileName}>
                        {restoMobileName}
                      </strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                        {isOnline ? (
                          typeof onToggleStoreStatus === 'function' ? (
                            <button
                              type="button"
                              disabled={storeStatusSaving}
                              onClick={onToggleStoreStatus}
                              title={acceptingOrders ? 'Accepting QR orders — tap to pause store' : 'Store paused — tap to resume accepting QR orders'}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '1px 6px',
                                borderRadius: '999px',
                                border: acceptingOrders ? '1px solid rgba(34,197,94,0.35)' : '1px solid rgba(245,158,11,0.45)',
                                background: acceptingOrders ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.15)',
                                color: acceptingOrders ? '#4ADE80' : '#FBBF24',
                                fontSize: '0.64rem',
                                fontWeight: 800,
                                cursor: storeStatusSaving ? 'wait' : 'pointer',
                                lineHeight: 1.3
                              }}
                            >
                              <span style={{
                                width: '5px',
                                height: '5px',
                                borderRadius: '50%',
                                backgroundColor: acceptingOrders ? '#22C55E' : '#F59E0B'
                              }} />
                              {storeStatusSaving ? '...' : (acceptingOrders ? 'Open' : 'Paused')}
                            </button>
                          ) : (
                            <>
                              <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: acceptingOrders ? '#22C55E' : '#F59E0B' }} />
                              <span style={{ fontSize: '0.65rem', color: acceptingOrders ? '#22C55E' : '#FBBF24', fontWeight: 700 }}>
                                {acceptingOrders ? 'Open' : 'Paused'}
                              </span>
                            </>
                          )
                        ) : (
                          <>
                            <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#EF4444' }} />
                            <span style={{ fontSize: '0.65rem', color: '#F87171', fontWeight: 700 }}>Offline</span>
                          </>
                        )}
                        <span style={{ fontSize: '0.62rem', color: '#64748B' }}>•</span>
                        <span style={{
                          fontSize: '0.65rem',
                          color: '#94A3B8',
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}>
                          {categoryMobileLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label="Close navigation menu"
                    onClick={() => setShowMobileDrawer(false)}
                    style={{
                      background: '#F6F7F8',
                      border: '1px solid #E6E8EB',
                      color: '#667085',
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginLeft: '8px'
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Navigation Links (Grouped) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {ADMIN_NAV_GROUPS.map((grp, grpIdx) => {
                    const grpItems = MOBILE_DRAWER_ITEMS.filter(
                      item => item.group === grp.id && canAccessNavItem(item, userRole)
                    );
                    if (grpItems.length === 0) return null;
                    return (
                      <div key={grp.id} style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: grpIdx > 0 ? '8px' : '0' }}>
                        <div style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          letterSpacing: '0.08em',
                          color: '#64748B',
                          padding: '2px 10px 2px 10px'
                        }}>
                          {grp.label}
                        </div>
                        {grpItems.map(item => {
                    const Icon = item.icon;
                    const isActive = isNavItemActive(item, activeTab, 'mobileDrawer');
                    const isPosLocked = item.id === 'pos' && capabilities?.counter_ordering_enabled === false;
                    const isOrdersLocked = item.id === 'orders' && ordersEnabled === false;
                    const isLocked = isPosLocked || isOrdersLocked;
                    const showBadge = item.hasBadge && !isOrdersLocked && pendingOrdersCount > 0;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setShowMobileDrawer(false);
                          if (setActiveTab) setActiveTab(item.id);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: isActive ? '1px solid #B7DEC8' : '1px solid transparent',
                          background: isActive ? '#EAF4EE' : 'transparent',
                          color: isActive ? '#167A55' : '#667085',
                          fontSize: '0.84rem',
                          fontWeight: isActive ? 600 : 500,
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <Icon size={17} color={isActive ? '#167A55' : '#667085'} />
                          <span style={{ color: isActive ? '#167A55' : '#171A1F' }}>
                            {getLocalizedNavLabel(item, restaurantInfo, 'mobileDrawer')}
                          </span>
                        </div>

                        {isLocked && (
                          <span style={{
                            background: 'rgba(239, 68, 68, 0.15)',
                            color: '#F87171',
                            fontSize: '0.62rem',
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: '6px',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            letterSpacing: '0.02em'
                          }}>
                            🔒 PRO
                          </span>
                        )}

                        {showBadge && (
                          <span style={{
                            background: '#DC2626',
                            color: '#FFFFFF',
                            fontSize: '0.66rem',
                            fontWeight: 900,
                            padding: '1px 6px',
                            borderRadius: '10px'
                          }}>
                            {pendingOrdersCount}
                          </span>
                        )}
                        {item.id === 'reviews' && newFeedbackCount > 0 && (
                          <span style={{
                            background: '#D97706',
                            color: '#FFFFFF',
                            fontSize: '0.66rem',
                            fontWeight: 900,
                            padding: '1px 6px',
                            borderRadius: '10px'
                          }}>
                            {newFeedbackCount}
                          </span>
                        )}
                      </button>
                    );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Support & Logout in Drawer */}
              <div style={{ borderTop: '1px solid #E6E8EB', paddingTop: '14px', marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  onClick={() => {
                    setShowMobileDrawer(false);
                    if (onOpenHelp) onOpenHelp();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #E6E8EB',
                    background: '#F6F7F8',
                    color: '#171A1F',
                    fontSize: '0.80rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <HelpCircle size={16} color="#167A55" />
                  <span>Need Help? Support</span>
                </button>

                <button
                  onClick={() => {
                    setShowMobileDrawer(false);
                    setShowLogoutConfirm(true);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #FECDCA',
                    background: '#FEF3F2',
                    color: '#B42318',
                    fontSize: '0.80rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <LogOut size={16} color="#B42318" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    </header>
  );
}
