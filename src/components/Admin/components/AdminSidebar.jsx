import React from 'react';
import { 
  Headphones,
  LogOut,
  ArrowRight,
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { DESKTOP_SIDEBAR_ITEMS, ADMIN_NAV_GROUPS, isNavItemActive, getLocalizedNavLabel, canAccessNavItem } from '../adminNavigation';

export default function AdminSidebar({
  activeTab,
  setActiveTab,
  restaurantInfo = {},
  username = '',
  pendingOrdersCount = 0,
  newFeedbackCount = 0,
  onLogout,
  onOpenHelp,
  onReturnToMenu,
  capabilities = {},
  ordersEnabled = true,
  collapsed = false,
  onToggleCollapse,
  acceptingOrders = true,
  onToggleStoreStatus,
  storeStatusSaving = false,
  userRole = ''
}) {
  const hasTenantIdentity = Boolean(restaurantInfo && (restaurantInfo.business_type || restaurantInfo.service_model || restaurantInfo.id));
  const restoName = restaurantInfo?.name || 'Business Admin';
  const logoUrl = restaurantInfo?.logo;
  const resolvedLogo = resolveImageUrl(logoUrl);
  const terms = getBusinessTerminology(restaurantInfo || {});
  const categoryLabel = hasTenantIdentity ? (terms?.venueName || 'Business Portal') : 'Business Portal';

  const [logoFailed, setLogoFailed] = React.useState(false);
  const [isOnline, setIsOnline] = React.useState(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  React.useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  React.useEffect(() => {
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

  const isHelpActive = activeTab === 'support';

  return (
    <aside style={{
      width: '100%',
      height: '100dvh',
      background: '#090C0A',
      color: '#FFFFFF',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: collapsed ? '18px 10px 14px 10px' : '20px 16px 14px 16px',
      boxSizing: 'border-box',
      overflow: 'hidden',
      position: 'relative',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      <style>{`
        .sidebar-nav-scroll::-webkit-scrollbar { width: 4px; }
        .sidebar-nav-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 4px; }
        .sidebar-nav-item {
          transition: all 0.15s ease;
        }
        .sidebar-nav-item:hover {
          background-color: rgba(255, 255, 255, 0.05) !important;
          color: #FFFFFF !important;
        }
        .sidebar-support-card:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          border-color: rgba(255, 255, 255, 0.16) !important;
        }
        .sidebar-logout-btn:hover {
          color: #EF4444 !important;
          background: rgba(239, 68, 68, 0.1) !important;
        }
      `}</style>

      {/* TOP SECTION: BRAND + PROFILE + NAV */}
      <div className="sidebar-nav-scroll" style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        overflowY: 'auto',
        overflowX: 'hidden',
        flex: 1,
        paddingRight: collapsed ? '0' : '2px',
        zIndex: 2
      }}>
        
        {/* 👑 BUSINESS HERO HEADER */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'flex-start',
          gap: collapsed ? '0' : '10px',
          padding: collapsed ? '4px 0 12px 0' : '6px 2px 14px 2px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}>
          {/* Logo / Brand Initial */}
          <div
            title={collapsed ? `${restoName} (${isOnline ? 'Online' : 'Offline'})` : undefined}
            style={{
              width: collapsed ? '38px' : '42px',
              height: collapsed ? '38px' : '42px',
              borderRadius: '11px',
              border: '1.5px solid rgba(212, 175, 55, 0.45)',
              background: 'linear-gradient(135deg, #1E293B 0%, #0F172A 100%)',
              flexShrink: 0,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 3px 10px rgba(0,0,0,0.45)',
              position: 'relative'
            }}
          >
            {!logoFailed && resolvedLogo ? (
              <img
                src={resolvedLogo}
                alt={restoName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <span style={{ color: '#D4AF37', fontWeight: 900, fontSize: '1.1rem', letterSpacing: '0.02em' }}>
                {(restoName || 'R').charAt(0).toUpperCase()}
              </span>
            )}
            {collapsed && (
              <span
                style={{
                  position: 'absolute',
                  bottom: '2px',
                  right: '2px',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  border: '1.5px solid #090C0A',
                  backgroundColor: !isOnline ? '#EF4444' : (acceptingOrders ? '#22C55E' : '#F59E0B')
                }}
              />
            )}
          </div>

          {!collapsed && (
            /* Business Info */
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{
                fontSize: '0.94rem',
                color: '#FFFFFF',
                display: 'block',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                lineHeight: 1.25,
                fontWeight: 800,
                letterSpacing: '-0.01em'
              }} title={username ? `${restoName} (${username})` : restoName}>
                {restoName}
              </strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '3px' }}>
                {isOnline ? (
                  typeof onToggleStoreStatus === 'function' ? (
                    <button
                      type="button"
                      disabled={storeStatusSaving}
                      onClick={onToggleStoreStatus}
                      title={acceptingOrders ? 'Accepting QR orders — click to pause store' : 'Store paused — click to resume accepting QR orders'}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '1px 6px',
                        borderRadius: '999px',
                        border: acceptingOrders ? '1px solid rgba(34,197,94,0.35)' : '1px solid rgba(245,158,11,0.45)',
                        background: acceptingOrders ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.15)',
                        color: acceptingOrders ? '#4ADE80' : '#FBBF24',
                        fontSize: '0.66rem',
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
                      <span style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        backgroundColor: acceptingOrders ? '#22C55E' : '#F59E0B',
                        boxShadow: acceptingOrders ? '0 0 6px #22C55E' : '0 0 6px #F59E0B'
                      }} />
                      <span style={{ fontSize: '0.68rem', color: acceptingOrders ? '#22C55E' : '#FBBF24', fontWeight: 700 }}>
                        {acceptingOrders ? 'Open' : 'Paused'}
                      </span>
                    </>
                  )
                ) : (
                  <>
                    <span style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: '#EF4444',
                      boxShadow: '0 0 6px #EF4444'
                    }} />
                    <span style={{ fontSize: '0.68rem', color: '#F87171', fontWeight: 700 }}>
                      Offline
                    </span>
                  </>
                )}
                <span style={{ fontSize: '0.65rem', color: '#475569' }}>•</span>
                <span style={{
                  fontSize: '0.68rem',
                  color: '#94A3B8',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {categoryLabel}
                </span>
              </div>
            </div>
          )}

          {!collapsed && typeof onToggleCollapse === 'function' && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="sidebar-nav-item"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)',
                color: '#94A3B8',
                borderRadius: '8px',
                width: '28px',
                height: '28px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
                padding: 0
              }}
            >
              <PanelLeftClose size={14} />
            </button>
          )}
        </div>

        {collapsed && typeof onToggleCollapse === 'function' && (
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="sidebar-nav-item"
            style={{
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.08)',
              color: '#94A3B8',
              borderRadius: '8px',
              width: '100%',
              height: '30px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0
            }}
          >
            <PanelLeftOpen size={14} />
          </button>
        )}

        {/* 3. PRIMARY NAVIGATION LINKS (GROUPED) */}
        <nav style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          {ADMIN_NAV_GROUPS.map((grp, grpIdx) => {
            const grpItems = DESKTOP_SIDEBAR_ITEMS.filter(
              item => item.group === grp.id && canAccessNavItem(item, userRole)
            );
            if (grpItems.length === 0) return null;
            return (
              <div key={grp.id} style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: grpIdx > 0 ? '8px' : '0' }}>
                {!collapsed ? (
                  <div style={{
                    fontSize: '0.62rem',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    color: '#64748B',
                    padding: '2px 10px 3px 10px',
                    userSelect: 'none'
                  }}>
                    {grp.label}
                  </div>
                ) : grpIdx > 0 ? (
                  <div style={{ height: '1px', background: 'rgba(255,255,255,0.07)', margin: '2px 6px 4px 6px' }} />
                ) : null}
                {grpItems.map(item => {
            const Icon = item.icon;
            const isActive = isNavItemActive(item, activeTab, 'desktop');

            // Style variations matching existing design
            let border = '1px solid transparent';
            let background = 'transparent';
            let color = '#94A3B8';
            let iconColor = '#94A3B8';
            let fontWeight = 500;
            let boxShadow = 'none';

            if (isActive) {
              if (item.id === 'pos') {
                border = '1px solid rgba(16, 185, 129, 0.4)';
                background = '#064E3B';
                color = '#FFFFFF';
                iconColor = '#34D399';
                fontWeight = 800;
                boxShadow = '0 2px 8px rgba(6, 78, 59, 0.4)';
              } else if (item.id === 'dishes') {
                border = '1px solid rgba(217, 119, 6, 0.35)';
                background = '#3D271D';
                color = '#FFFFFF';
                iconColor = '#FB923C';
                fontWeight = 800;
                boxShadow = '0 2px 8px rgba(61, 39, 29, 0.4)';
              } else if (['customers', 'offers', 'reviews', 'qr-generator', 'billing'].includes(item.id)) {
                border = '1px solid #1E293B';
                background = '#0F172A';
                color = '#FFFFFF';
                iconColor = '#10B981';
                fontWeight = 700;
              } else {
                border = '1px solid rgba(255,255,255,0.1)';
                background = '#1C1917';
                color = '#FFFFFF';
                iconColor = '#FFFFFF';
                fontWeight = 700;
              }
            }

            const navLabel = getLocalizedNavLabel(item, restaurantInfo, 'desktop');
            const isPosLocked = item.id === 'pos' && capabilities?.counter_ordering_enabled === false;
            const isOrdersLocked = item.id === 'orders' && ordersEnabled === false;
            const isLocked = isPosLocked || isOrdersLocked;

            return (
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                title={collapsed ? (isLocked ? `${navLabel} (Plan locked)` : navLabel) : undefined}
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`sidebar-nav-item ${isActive ? 'active' : ''}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: collapsed ? 'center' : 'space-between',
                  width: '100%',
                  padding: collapsed ? '10px 0' : '9px 12px',
                  borderRadius: '10px',
                  border,
                  cursor: 'pointer',
                  background,
                  color,
                  fontWeight,
                  fontSize: '0.84rem',
                  boxShadow,
                  position: 'relative'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: collapsed ? '0' : '10px' }}>
                  <Icon size={17} color={iconColor} />
                  {!collapsed && <span>{navLabel}</span>}
                </div>
                {!collapsed && isPosLocked && (
                  <span style={{
                    background: 'rgba(239, 68, 68, 0.15)',
                    color: '#F87171',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    fontSize: '0.62rem',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px'
                  }}>
                    🔒 PRO
                  </span>
                )}
                {!collapsed && item.id === 'pos' && !isPosLocked && (
                  <span style={{
                    background: '#059669',
                    color: '#FFFFFF',
                    fontSize: '0.62rem',
                    fontWeight: 900,
                    padding: '2px 6px',
                    borderRadius: '6px'
                  }}>
                    ⚡ FAST
                  </span>
                )}
                {!collapsed && isOrdersLocked && (
                  <span style={{
                    background: 'rgba(239, 68, 68, 0.15)',
                    color: '#F87171',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    fontSize: '0.62rem',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px'
                  }}>
                    🔒 PRO
                  </span>
                )}
                {!collapsed && item.hasBadge && !isOrdersLocked && pendingOrdersCount > 0 && (
                  <span style={{
                    background: '#EA580C',
                    color: '#FFFFFF',
                    fontSize: '0.66rem',
                    fontWeight: 900,
                    padding: '1px 7px',
                    borderRadius: '10px'
                  }}>
                    {pendingOrdersCount}
                  </span>
                )}
                {!collapsed && item.id === 'reviews' && newFeedbackCount > 0 && (
                  <span style={{
                    background: '#D97706',
                    color: '#FFFFFF',
                    fontSize: '0.66rem',
                    fontWeight: 900,
                    padding: '1px 7px',
                    borderRadius: '10px'
                  }}>
                    {newFeedbackCount}
                  </span>
                )}
                {collapsed && isLocked && (
                  <span style={{ position: 'absolute', top: '4px', right: '6px', fontSize: '0.58rem', lineHeight: 1 }}>🔒</span>
                )}
                {collapsed && !isLocked && item.hasBadge && pendingOrdersCount > 0 && (
                  <span style={{ position: 'absolute', top: '4px', right: '6px', width: '8px', height: '8px', borderRadius: '50%', background: '#EA580C' }} />
                )}
                {collapsed && item.id === 'reviews' && newFeedbackCount > 0 && (
                  <span style={{ position: 'absolute', top: '4px', right: '6px', width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
                )}
              </button>
            );
                })}
              </div>
            );
          })}
        </nav>
      </div>

      {/* BOTTOM SECTION: NEED HELP CARD + LOGOUT + FOOTER */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        paddingTop: '10px',
        zIndex: 2
      }}>
        
        {/* Support Card (Warm Terracotta Tone) */}
        <div
          role="button"
          tabIndex={0}
          title={collapsed ? 'Need Help? Quick Support & Tickets' : undefined}
          aria-current={isHelpActive ? 'page' : undefined}
          onClick={onOpenHelp}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenHelp?.();
            }
          }}
          className="sidebar-support-card"
          style={{
            background: isHelpActive ? 'rgba(249, 115, 22, 0.14)' : 'rgba(255, 255, 255, 0.04)',
            border: isHelpActive ? '1px solid rgba(249, 115, 22, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '14px',
            padding: collapsed ? '8px' : '10px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
            cursor: 'pointer',
            transition: 'all 0.15s ease'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: collapsed ? '0' : '10px' }}>
            <div style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              background: 'rgba(249, 115, 22, 0.15)',
              color: '#FB923C',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              <Headphones size={15} />
            </div>
            {!collapsed && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#FFFFFF' }}>
                  Need Help?
                </div>
                <div style={{ fontSize: '0.64rem', color: '#94A3B8' }}>
                  Quick Support & Tickets
                </div>
              </div>
            )}
          </div>
          
          {!collapsed && (
            <div style={{
              width: '22px',
              height: '22px',
              borderRadius: '50%',
              background: '#C2410C',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF'
            }}>
              <ArrowRight size={12} strokeWidth={2.5} />
            </div>
          )}
        </div>

        {/* View Live Menu (opens in new tab so active orders stay open) */}
        {(restaurantInfo?.slug || typeof onReturnToMenu === 'function') && (
          <button
            type="button"
            title={collapsed ? 'View Live Menu (New Tab)' : undefined}
            aria-label="View Live Menu"
            onClick={() => {
              if (restaurantInfo?.slug && typeof window !== 'undefined') {
                window.open(`${window.location.origin}/${encodeURIComponent(restaurantInfo.slug)}`, '_blank', 'noopener,noreferrer');
              } else if (typeof onReturnToMenu === 'function') {
                onReturnToMenu(restaurantInfo?.slug);
              }
            }}
            className="sidebar-nav-item"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'flex-start',
              gap: collapsed ? '0' : '8px',
              width: '100%',
              padding: collapsed ? '8px 0' : '6px 8px',
              borderRadius: '8px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              cursor: 'pointer',
              background: 'rgba(255, 255, 255, 0.03)',
              color: '#CBD5E1',
              fontSize: '0.76rem',
              fontWeight: 700,
              transition: 'all 0.15s ease'
            }}
          >
            <ExternalLink size={13} />
            {!collapsed && <span>View Live Menu</span>}
          </button>
        )}

        {/* Logout */}
        <button
          type="button"
          title={collapsed ? 'Logout' : undefined}
          aria-label="Logout"
          onClick={onLogout}
          className="sidebar-logout-btn"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: collapsed ? '0' : '8px',
            width: '100%',
            padding: collapsed ? '8px 0' : '6px 8px',
            borderRadius: '8px',
            border: 'none',
            cursor: 'pointer',
            background: 'transparent',
            color: '#94A3B8',
            fontSize: '0.78rem',
            fontWeight: 600,
            transition: 'all 0.15s ease'
          }}
        >
          <LogOut size={14} />
          {!collapsed && <span>Logout</span>}
        </button>

        {/* Branding Footer */}
        {!collapsed && (
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '8px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.64rem', color: '#64748B' }}>TouchQR v1.0.0</div>
            <div style={{ fontSize: '0.62rem', color: '#94A3B8', marginTop: '2px' }}>🇮🇳 Made with ❤️ in India</div>
          </div>
        )}
      </div>
    </aside>
  );
}
