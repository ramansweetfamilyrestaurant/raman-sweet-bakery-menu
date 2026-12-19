import React from 'react';
import { BOTTOM_NAV_ITEMS, isNavItemActive, getLocalizedNavLabel, canAccessNavItem } from '../adminNavigation';

export default function AdminBottomNavigation({ activeTab, setActiveTab, pendingOrdersCount = 0, analyticsEnabled = true, ordersEnabled = true, restaurantInfo = {}, capabilities = {}, userRole = '' }) {
  const visibleItems = BOTTOM_NAV_ITEMS.filter(item => {
    if (!canAccessNavItem(item, userRole)) return false;
    if (item.id === 'analytics' && !analyticsEnabled) return false;
    if (item.id === 'orders' && !ordersEnabled) return false;
    return true;
  });

  return (
    <>
      <style>{`
        .adm-mobile-only-bottom-bar {
          display: none !important;
        }
        @media (max-width: 900px) {
          .adm-mobile-only-bottom-bar {
            display: flex !important;
          }
          body.setup-subpage-active .adm-mobile-only-bottom-bar,
          body:has(.setup-subpage-active) .adm-mobile-only-bottom-bar,
          .adm-dashboard-shell:has(.setup-subpage-active) .adm-mobile-only-bottom-bar {
            display: none !important;
          }
        }
      `}</style>
      <nav 
        className="adm-mobile-only-bottom-bar"
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          minHeight: '62px',
          paddingTop: '6px',
          background: '#FFFFFF',
          borderTop: '1px solid #E2E8F0',
          boxShadow: '0 -2px 10px rgba(0, 0, 0, 0.04)',
          zIndex: 1000,
          alignItems: 'center',
          justifyContent: 'space-around',
          paddingBottom: 'calc(6px + env(safe-area-inset-bottom, 0px))',
          boxSizing: 'border-box',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
        }}
      >
        {visibleItems.map(item => {
          const Icon = item.icon;
          const isActive = isNavItemActive(item, activeTab, 'bottomNav');
          const activeColor = '#167A55';
          const color = isActive ? activeColor : '#667085';
          const label = getLocalizedNavLabel(item, restaurantInfo, 'bottomNav');
          const showBadge = item.hasBadge && pendingOrdersCount > 0;

          return (
            <button
              type="button"
              aria-current={isActive ? 'page' : undefined}
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '3px',
                color,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                flex: 1,
                minWidth: 0,
                minHeight: '50px',
                position: 'relative',
                padding: '0 2px'
              }}
            >
              <div style={{ position: 'relative', display: 'inline-flex' }}>
                {item.id === 'settings' ? (
                  <span style={{ fontSize: '1.25rem', lineHeight: 1, color }}>⋯</span>
                ) : (
                  <Icon size={20} color={color} strokeWidth={isActive ? 2.5 : 2} />
                )}
                {showBadge && (
                  <span style={{
                    position: 'absolute',
                    top: '-5px',
                    right: '-10px',
                    background: '#D97706',
                    color: '#FFFFFF',
                    fontSize: '0.58rem',
                    fontWeight: 900,
                    borderRadius: '10px',
                    padding: '1px 5px',
                    lineHeight: 1.2
                  }}>
                    {pendingOrdersCount}
                  </span>
                )}
                {item.id === 'pos' && capabilities?.counter_ordering_enabled === false && (
                  <span style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-8px',
                    background: '#EF4444',
                    color: '#FFFFFF',
                    fontSize: '0.50rem',
                    fontWeight: 900,
                    borderRadius: '6px',
                    padding: '0 3px',
                    lineHeight: 1.2
                  }}>
                    🔒
                  </span>
                )}
              </div>
              <span style={{ fontSize: '0.66rem', fontWeight: isActive ? 800 : 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                {label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
