import {
  Home,
  ShoppingBag,
  Utensils,
  BarChart2,
  Users,
  Tag,
  QrCode,
  CreditCard,
  Bell,
  Settings,
  MoreHorizontal,
  Receipt,
  Star
} from 'lucide-react';
import { getBusinessTerminology } from '../../utils/businessTaxonomy.js';

/**
 * TouchQR Centralized Admin Navigation Configuration
 * Single source of truth for desktop sidebar, mobile drawer, and bottom navigation.
 */
export const ADMIN_NAV_GROUPS = Object.freeze([
  { id: 'operations', label: 'OPERATIONS' },
  { id: 'growth', label: 'MENU & GROWTH' },
  { id: 'business', label: 'BUSINESS' }
]);

export const ADMIN_NAVIGATION_ITEMS = Object.freeze([
  {
    id: 'home',
    group: 'operations',
    label: 'Dashboard',
    bottomNavLabel: 'Home',
    icon: Home,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    matchTabs: ['home']
  },
  {
    id: 'orders',
    group: 'operations',
    label: 'Orders',
    bottomNavLabel: 'Orders',
    icon: ShoppingBag,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    hasBadge: true,
    matchTabs: ['orders', 'floor-map', 'service-requests', 'kds']
  },
  {
    id: 'pos',
    group: 'operations',
    label: 'Counter POS',
    bottomNavLabel: 'POS',
    icon: Receipt,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    highlight: true,
    matchTabs: ['pos']
  },
  {
    id: 'dishes',
    group: 'growth',
    label: 'Menu',
    bottomNavLabel: 'Menu',
    icon: Utensils,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    matchTabs: ['dishes', 'categories', 'combos']
  },
  {
    id: 'analytics',
    group: 'growth',
    label: 'Analytics',
    bottomNavLabel: 'Analytics',
    icon: BarChart2,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    matchTabs: ['analytics']
  },
  {
    id: 'customers',
    group: 'growth',
    label: 'Customers',
    icon: Users,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: false,
    highlight: true,
    matchTabs: ['customers']
  },
  {
    id: 'offers',
    group: 'growth',
    label: 'Offers & Deals',
    icon: Tag,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: false,
    highlight: true,
    matchTabs: ['offers']
  },
  {
    id: 'reviews',
    group: 'growth',
    label: 'Reviews & Feedback',
    icon: Star,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: false,
    highlight: true,
    matchTabs: ['reviews']
  },
  {
    id: 'qr-generator',
    group: 'business',
    label: 'QR Standees',
    icon: QrCode,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: false,
    matchTabs: ['qr-generator']
  },
  {
    id: 'billing',
    group: 'business',
    label: 'Billing',
    icon: CreditCard,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: false,
    matchTabs: ['billing', 'subscription']
  },
  {
    id: 'notifications',
    group: 'business',
    label: 'Notifications',
    icon: Bell,
    showInDesktopSidebar: false,
    showInMobileDrawer: true,
    showInBottomNav: false,
    matchTabs: ['notifications']
  },
  {
    id: 'settings',
    group: 'business',
    label: 'Settings',
    bottomNavLabel: 'More',
    icon: Settings,
    bottomNavIcon: MoreHorizontal,
    showInDesktopSidebar: true,
    showInMobileDrawer: true,
    showInBottomNav: true,
    matchTabs: ['settings']
  }
]);

export const DESKTOP_SIDEBAR_ITEMS = ADMIN_NAVIGATION_ITEMS.filter(
  item => item.showInDesktopSidebar
);

export const MOBILE_DRAWER_ITEMS = ADMIN_NAVIGATION_ITEMS.filter(
  item => item.showInMobileDrawer
);

export const BOTTOM_NAV_ITEMS = ADMIN_NAVIGATION_ITEMS.filter(
  item => item.showInBottomNav
);

const CASHIER_ALLOWED_TABS = new Set(['home', 'orders', 'pos', 'notifications']);
const MANAGER_BLOCKED_TABS = new Set(['billing', 'settings']);
const KDS_ALLOWED_TABS = new Set(['orders']);

/**
 * Role-aware sidebar access filter (Owner/Admin/Superadmin: full; Manager: all except Billing & Settings; Cashier: Home, Orders, POS, Notifications).
 */
export function canAccessNavItem(item, userRole = '') {
  if (!item) return false;
  const role = String(userRole || '').trim().toLowerCase();
  if (!role || ['owner', 'admin', 'restaurant_admin', 'tenant_admin', 'superadmin'].includes(role)) {
    return true;
  }
  if (role === 'manager') {
    return !MANAGER_BLOCKED_TABS.has(item.id);
  }
  if (role === 'cashier' || role === 'staff') {
    return CASHIER_ALLOWED_TABS.has(item.id);
  }
  if (role === 'kds' || role === 'kds_screen' || role === 'kitchen') {
    return KDS_ALLOWED_TABS.has(item.id);
  }
  return true;
}

export function canAccessAdminTab(tabName, userRole = '') {
  const role = String(userRole || '').trim().toLowerCase();
  if (!role || ['owner', 'admin', 'restaurant_admin', 'tenant_admin', 'superadmin'].includes(role)) {
    return true;
  }
  const tab = String(tabName || '').trim().toLowerCase();
  if (role === 'manager') {
    return !['billing', 'subscription', 'settings'].includes(tab);
  }
  if (role === 'cashier' || role === 'staff') {
    return ['home', 'orders', 'floor-map', 'service-requests', 'kds', 'pos', 'notifications', 'support'].includes(tab);
  }
  if (role === 'kds' || role === 'kds_screen' || role === 'kitchen') {
    return ['orders', 'kds'].includes(tab);
  }
  return true;
}

/**
 * Determine whether a navigation item is currently active.
 * Handles sub-routes (e.g. floor-map -> orders, categories -> dishes, subscription -> billing).
 * On mobile bottom bar, 'settings' also highlights when on qr-generator or review.
 */
export function isNavItemActive(item, activeTab, surface = 'desktop') {
  if (!item || !activeTab) return false;
  if (surface === 'bottomNav' && item.id === 'settings') {
    return ['settings', 'qr-generator', 'reviews', 'customers', 'offers', 'billing', 'notifications', 'support'].includes(activeTab);
  }
  if (item.matchTabs && Array.isArray(item.matchTabs)) {
    return item.matchTabs.includes(activeTab);
  }
  return activeTab === item.id;
}

/**
 * Returns dynamic, vertical-tailored navigation labels based on tenant industry.
 * - Hotel & Resort: Room Service Orders, In-Room Menu, Room QR Codes
 * - Cinema & Multiplex: In-Seat Orders, Concessions Menu, Seat QR Standees
 * - Restaurant & Dining: Orders, Menu, QR Standees
 */
export function getLocalizedNavLabel(item, restaurantInfo = {}, surface = 'desktop') {
  if (!item) return '';
  const terms = getBusinessTerminology(restaurantInfo);
  const isHotel = terms.serviceModel === 'hotel';
  const isCinema = terms.serviceModel === 'cinema';

  if (item.id === 'orders') {
    if (surface === 'bottomNav') {
      return isHotel ? 'Room Orders' : isCinema ? 'Seat Orders' : (item.bottomNavLabel || 'Orders');
    }
    return isHotel ? 'Room Service Orders' : isCinema ? 'In-Seat Orders' : 'Orders';
  }

  if (item.id === 'dishes') {
    if (surface === 'bottomNav') {
      return isHotel ? 'In-Room Menu' : isCinema ? 'Concessions' : (item.bottomNavLabel || 'Menu');
    }
    return isHotel ? 'In-Room Menu' : isCinema ? 'Concessions & Snacks' : 'Menu';
  }

  if (item.id === 'qr-generator') {
    return isHotel ? 'Room QR Codes' : isCinema ? 'Seat QR Standees' : 'QR Standees';
  }

  return surface === 'bottomNav' ? (item.bottomNavLabel || item.label) : item.label;
}
