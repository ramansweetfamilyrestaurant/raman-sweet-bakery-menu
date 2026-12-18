import React, { useState, useMemo, useEffect } from 'react';
import { 
  Headphones, 
  Search, 
  MessageCircle, 
  BookOpen, 
  Send, 
  ArrowLeft, 
  ChevronRight, 
  ChevronLeft,
  CheckCircle2, 
  AlertCircle, 
  AlertTriangle,
  Clock, 
  ShoppingBag, 
  Utensils, 
  QrCode, 
  Tv, 
  CreditCard, 
  BarChart2, 
  Settings, 
  Printer, 
  ExternalLink, 
  FileText, 
  X, 
  ShieldCheck,
  CheckCheck,
  HelpCircle,
  Phone,
  Sparkles,
  RefreshCw,
  MessageSquare
} from 'lucide-react';
import { resolveTenantCapabilities } from '../../../utils/planCapabilities';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { 
  createTenantSupportTicket, 
  fetchTenantSupportTickets, 
  fetchTenantSupportTicketDetails, 
  addTenantSupportTicketReply 
} from '../../../api/client';

export default function SupportView({
  restaurantInfo = {},
  settingsForm = {},
  capabilities = {},
  token,
  onNavigate,
  onBackToDashboard,
  onBackToSettings
}) {
  const effectiveToken = token || (typeof window !== 'undefined' ? (localStorage.getItem('token') || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken')) : null);
  const resolvedCaps = capabilities || resolveTenantCapabilities(restaurantInfo, settingsForm);
  const terms = getBusinessTerminology(restaurantInfo || settingsForm);

  // Main Tab State: 'guides' | 'tickets' | 'status'
  const [supportTab, setSupportTab] = useState('guides');

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all'); // 'all' | 'orders' | 'menu' | 'qr' | 'kds' | 'billing' | 'analytics' | 'settings'

  // Selected Troubleshooting Guide Modal State
  const [activeGuide, setActiveGuide] = useState(null);

  // Contact Support Form State
  const [supportSubject, setSupportSubject] = useState('');
  const [supportCategory, setSupportCategory] = useState('orders');
  const [supportPriority, setSupportPriority] = useState('medium');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportError, setSupportError] = useState('');
  const [supportSuccessToast, setSupportSuccessToast] = useState('');
  const [confirmedTicket, setConfirmedTicket] = useState(null);

  // Support WhatsApp Number from Restaurant or System Config (no fabricated fallback)
  const [serverWhatsapp, setServerWhatsapp] = useState('');
  const supportWhatsapp = serverWhatsapp || settingsForm?.support_whatsapp || restaurantInfo?.support_whatsapp || '';
  const cleanWhatsappNumber = supportWhatsapp.replace(/[^0-9]/g, '');
  const hasWhatsappSupport = cleanWhatsappNumber.length >= 8;
  const [healthState, setHealthState] = useState({ status: 'idle', rttMs: null, checkedAt: null, dbStatus: null });
  const businessSlug = settingsForm?.slug || restaurantInfo?.slug || 'default';
  const restoName = settingsForm?.name || restaurantInfo?.name || 'My Business';

  // Real Backend Persistent Tickets State
  const [tickets, setTickets] = useState([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketsError, setTicketsError] = useState('');
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPagination, setTicketPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });

  // Conversation History Drawer / Modal State
  const [activeTicketId, setActiveTicketId] = useState(null);
  const [activeTicketData, setActiveTicketData] = useState(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState('');

  // Fetch real tickets from backend
  const loadTickets = async (p = 1) => {
    if (!effectiveToken) return;
    setLoadingTickets(true);
    setTicketsError('');
    try {
      const res = await fetchTenantSupportTickets(effectiveToken, { page: p, limit: 10 });
      setTickets(res.tickets || []);
      setTicketPagination(res.pagination || { page: 1, limit: 10, total: 0, totalPages: 1 });
      if (res.support_whatsapp) setServerWhatsapp(res.support_whatsapp);
    } catch (err) {
      console.warn('Failed to load support tickets from server:', err.message);
      setTicketsError(err.message || 'Failed to load support tickets. Please try again.');
    } finally {
      setLoadingTickets(false);
    }
  };

  useEffect(() => {
    loadTickets(ticketPage);
  }, [effectiveToken, ticketPage]);

  // Load ticket conversation thread when a ticket is opened
  const loadTicketThread = async (id, silent = false) => {
    if (!effectiveToken || !id) return;
    if (!silent) setLoadingThread(true);
    setReplyError('');
    try {
      const res = await fetchTenantSupportTicketDetails(id, effectiveToken);
      setActiveTicketData(res);
    } catch (err) {
      console.warn('Failed to load ticket thread:', err.message);
      setReplyError('Failed to load conversation thread. Please try again.');
    } finally {
      if (!silent) setLoadingThread(false);
    }
  };

  useEffect(() => {
    setReplyText('');
    setReplyError('');
    if (activeTicketId) {
      loadTicketThread(activeTicketId);
      const interval = setInterval(() => {
        loadTicketThread(activeTicketId, true);
      }, 25000);
      return () => clearInterval(interval);
    } else {
      setActiveTicketData(null);
    }
  }, [activeTicketId, effectiveToken]);

  const checkLiveSystemHealth = async () => {
    setHealthState((prev) => ({ ...prev, status: 'checking' }));
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      const ended = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rtt = Math.max(1, Math.round(ended - started));
      if (!res.ok) {
        setHealthState({ status: 'error', rttMs: rtt, checkedAt: new Date().toLocaleTimeString(), dbStatus: data?.database || 'error' });
        return;
      }
      setHealthState({
        status: 'ok',
        rttMs: rtt,
        checkedAt: new Date().toLocaleTimeString(),
        dbStatus: data?.database || data?.status || 'ok'
      });
    } catch {
      setHealthState({ status: 'error', rttMs: null, checkedAt: new Date().toLocaleTimeString(), dbStatus: 'unreachable' });
    }
  };

  useEffect(() => {
    if (supportTab === 'status') {
      checkLiveSystemHealth();
    }
  }, [supportTab]);

  useEffect(() => {
    if (!activeGuide && !activeTicketId) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (activeTicketId) {
        if (!replySubmitting) {
          setActiveTicketId(null);
          setActiveTicketData(null);
          setReplyText('');
        }
        return;
      }
      if (activeGuide) setActiveGuide(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeGuide, activeTicketId, replySubmitting]);

  // Real backend submission with mandatory server persistence confirmation
  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (supportSubmitting) return;
    if (!supportSubject.trim() || !supportMessage.trim()) {
      setSupportError('Please enter both a subject and a description for your support request.');
      return;
    }

    setSupportSubmitting(true);
    setSupportError('');

    try {
      const res = await createTenantSupportTicket({
        subject: supportSubject.trim(),
        category: supportCategory,
        message: supportMessage.trim(),
        priority: supportPriority
      }, effectiveToken);

      if (res && res.ticket) {
        // Backend confirmed and persisted!
        setConfirmedTicket(res.ticket);
        setTickets(prev => [res.ticket, ...prev.filter(t => t.id !== res.ticket.id)]);
        setSupportSubject('');
        setSupportMessage('');
        setSupportPriority('medium');
        setSupportSuccessToast(`✓ Support inquiry #${res.ticket.ticket_ref} submitted and confirmed.`);
        setTimeout(() => setSupportSuccessToast(''), 8000);
      } else {
        throw new Error(res.message || 'Ticket creation failed.');
      }
    } catch (err) {
      console.error('Ticket creation error:', err);
      // Preserve form values so user can retry safely
      setSupportError(err.message || 'Failed to submit ticket. Please check your connection and retry.');
    } finally {
      setSupportSubmitting(false);
    }
  };

  // Real backend tenant reply handler
  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !activeTicketId || replySubmitting) return;

    setReplySubmitting(true);
    setReplyError('');
    try {
      const res = await addTenantSupportTicketReply(activeTicketId, replyText.trim(), effectiveToken);
      if (res && res.message) {
        setActiveTicketData(prev => ({
          ...prev,
          ticket: { ...prev.ticket, status: res.ticket_status },
          messages: [...(prev.messages || []), res.message]
        }));
        setTickets(prev => prev.map(t => (
          t.id === activeTicketId ? { ...t, status: res.ticket_status, updated_at: res.message.created_at } : t
        )));
        setReplyText('');
      } else {
        throw new Error(res?.message || 'Failed to send reply.');
      }
    } catch (err) {
      setReplyError(err.message || 'Failed to send reply message.');
    } finally {
      setReplySubmitting(false);
    }
  };


  // Troubleshooting Guides Definition
  const troubleshootingGuides = [
    {
      id: 'trouble-orders',
      category: 'orders',
      icon: <ShoppingBag size={18} color="#EA580C" />,
      title: 'Orders not appearing in dashboard',
      subtitle: 'Check ordering toggle, connection status and siren sound alerts',
      steps: [
        '1. Verify that Direct Ordering is enabled in Settings > Orders & Devices.',
        '2. Confirm your device has an active internet connection (check the green "Online" badge in the sidebar).',
        '3. Tap "Test Siren" in audio settings to ensure browser audio autoplay permissions are granted.',
        `4. If using ${terms.spaceSingular || 'Space'} Presence verification, check if customers are scanning within the configured GPS geofence.`
      ],
      actionLabel: 'Go to Orders',
      actionTab: 'orders'
    },
    {
      id: 'trouble-qr',
      category: 'qr',
      icon: <QrCode size={18} color="#059669" />,
      title: 'QR codes not scanning or loading wrong menu',
      subtitle: `Verify QR configuration, ${(terms.spaceSingular || 'space').toLowerCase()} pairing, and business slug`,
      steps: [
        '1. Open the QR Standees manager from the Marketing / QR tab.',
        '2. Ensure your business slug matches your active storefront URL.',
        `3. If you recently updated spaces or ${(terms.spacePlural || 'spaces').toLowerCase()}, download and print the latest SVG/PNG standees.`,
        '4. Test scanning with a phone camera to confirm it routes to the correct ordering space.'
      ],
      actionLabel: 'Go to QR Manager',
      actionTab: 'qr-generator'
    },
    {
      id: 'trouble-printer',
      category: 'settings',
      icon: <Printer size={18} color="#167A55" />,
      title: 'Thermal receipt printer not printing automatically',
      subtitle: 'Check printer connection, browser print dialog, and paper status',
      steps: [
        '1. In Settings > Orders & Devices, verify that "Thermal Auto-Print" is toggled ON.',
        '2. Check that your 58mm or 80mm ESC/POS USB or Bluetooth printer is powered on with paper loaded.',
        '3. Ensure your browser is not blocking popups or automatic print prompts.',
        '4. Print a test slip from the Orders page to verify formatting.'
      ],
      actionLabel: 'Open Printer Settings',
      actionTab: 'settings',
      actionDrawer: 'orders-devices'
    },
    {
      id: 'trouble-billing',
      category: 'billing',
      icon: <CreditCard size={18} color="#D97706" />,
      title: 'Billing, subscription, or payment mandate issue',
      subtitle: 'Check subscription renewal date, mandate status and Cashfree invoices',
      steps: [
        '1. Navigate to Settings > Billing & Subscription to view your current active plan.',
        '2. Verify that your Cashfree recurring mandate is active and that your payment method has not expired.',
        '3. Invoices are automatically generated and downloadable directly from the Billing page.',
        '4. If your plan needs an upgrade for KDS or AI features, click "Upgrade Plan".'
      ],
      actionLabel: 'Open Billing',
      actionTab: 'settings',
      actionDrawer: 'subscription'
    },
    {
      id: 'trouble-kds',
      category: 'kds',
      icon: <Tv size={18} color="#DC2626" />,
      title: 'KDS kitchen display not updating or locked',
      subtitle: 'Check KDS PIN, kitchen audio permissions and real-time sync',
      steps: [
        '1. Confirm that your kitchen tablet is logged into the Standalone KDS display using your 4-digit PIN.',
        '2. If you forgot your KDS PIN, view or change it in Settings > Security & Credentials.',
        '3. Tap anywhere on the kitchen display to unlock real-time chime sounds on incoming tickets.',
        '4. Kitchen tickets update in zero-latency real time as soon as admin marks an order accepted.'
      ],
      actionLabel: 'View Security & KDS PIN',
      actionTab: 'settings',
      actionDrawer: 'security'
    }
  ];

  // Popular Knowledge Base Guides
  const popularGuides = [
    {
      id: 'guide-start',
      category: 'settings',
      icon: <BookOpen size={18} color="#167A55" />,
      title: 'Getting Started with TouchQR',
      desc: 'Complete walkthrough on setting up your business profile, logo, address, and spaces.',
      actionTab: 'settings',
      actionDrawer: 'profile'
    },
    {
      id: 'guide-menu',
      category: 'menu',
      icon: <Utensils size={18} color="#EA580C" />,
      title: 'Managing Items, Categories & Combos',
      desc: 'How to add high-resolution photos, mark items Sold Out, and configure value meal combos.',
      actionTab: 'dishes'
    },
    {
      id: 'guide-qr',
      category: 'qr',
      icon: <QrCode size={18} color="#059669" />,
      title: `Setting Up ${terms.spaceSingular || 'Space'} & QR Standees`,
      desc: `Generate printable QR standees with customized ${(terms.spaceSingular || 'space').toLowerCase()} numbers and brand themes.`,
      actionTab: 'qr-generator'
    },
    {
      id: 'guide-orders',
      category: 'orders',
      icon: <ShoppingBag size={18} color="#D97706" />,
      title: 'Accepting, Preparing & Serving Orders',
      desc: 'Manage live counter orders, kitchen tickets, staff service calls, and counter bill completions.',
      actionTab: 'orders'
    },
    {
      id: 'guide-analytics',
      category: 'analytics',
      icon: <BarChart2 size={18} color="#0284C7" />,
      title: 'Reading Sales & Performance Analytics',
      desc: 'Understand gross sales, average order value (AOV), peak hours, and export CSV/Excel reports.',
      actionTab: 'analytics'
    },
    {
      id: 'guide-billing',
      category: 'billing',
      icon: <CreditCard size={18} color="#7C3AED" />,
      title: 'Managing Subscription Plans & Invoices',
      desc: 'Understand features across Basic, Pro, and Enterprise tiers with Cashfree automatic billing.',
      actionTab: 'settings',
      actionDrawer: 'subscription'
    }
  ];

  // Filtered Troubleshooting & Guides by search and category
  const filteredTroubleshooting = useMemo(() => {
    return troubleshootingGuides.filter(g => {
      if (activeCategory !== 'all' && g.category !== activeCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return g.title.toLowerCase().includes(q) || g.subtitle.toLowerCase().includes(q);
      }
      return true;
    });
  }, [troubleshootingGuides, activeCategory, searchQuery]);

  const filteredPopularGuides = useMemo(() => {
    return popularGuides.filter(g => {
      if (activeCategory !== 'all' && g.category !== activeCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return g.title.toLowerCase().includes(q) || g.desc.toLowerCase().includes(q);
      }
      return true;
    });
  }, [popularGuides, activeCategory, searchQuery]);

  const handleOpenWhatsApp = () => {
    if (!hasWhatsappSupport) return;
    const restoName = restaurantInfo?.name || settingsForm?.name || 'My Business';
    const msg = encodeURIComponent(`Hello TouchQR Support Team, I am an admin of "${restoName}". I need assistance with my TouchQR dashboard.`);
    window.open(`https://wa.me/${cleanWhatsappNumber}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
      maxWidth: '1240px',
      margin: '0 auto',
      width: '100%',
      boxSizing: 'border-box',
      paddingBottom: '120px',
      overflowX: 'hidden',
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif"
    }}>
      {/* Responsive Styles */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .spin-animate {
          animation: spin 1s linear infinite;
        }
        .support-page-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.65fr) minmax(320px, 1fr);
          gap: 16px;
          align-items: flex-start;
          width: 100%;
          box-sizing: border-box;
        }
        .support-fast-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          width: 100%;
          box-sizing: border-box;
        }
        .support-fast-card {
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #E6E8EB;
          padding: 16px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 12px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          box-sizing: border-box;
          transition: all 0.15s ease;
        }
        .support-fast-card:hover {
          border-color: #CBD5E1;
          box-shadow: 0 4px 12px rgba(0,0,0,0.04);
        }
        .support-chip-btn {
          padding: 6px 14px;
          border-radius: 20px;
          font-size: 0.76rem;
          font-weight: 800;
          cursor: pointer;
          border: 1px solid #E6E8EB;
          background: #F6F7F8;
          color: #64748B;
          transition: all 0.15s ease;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .support-chip-btn.active {
          background: #167A55;
          color: #FFFFFF;
          border-color: #167A55;
          box-shadow: 0 2px 6px rgba(6, 78, 59, 0.20);
        }
        .support-list-item {
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid #E6E8EB;
          padding: 14px 16px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          cursor: pointer;
          transition: all 0.15s ease;
          box-sizing: border-box;
        }
        .support-list-item:hover {
          border-color: #CBD5E1;
          box-shadow: 0 3px 8px rgba(0,0,0,0.03);
          background: #FDFBF7;
        }
        .support-header-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid #E6E8EB;
          padding: 16px 20px;
          box-shadow: 0 1px 3px rgba(0,0,0,0.02);
          box-sizing: border-box;
          width: 100%;
          flex-wrap: wrap;
          gap: 12px;
        }
        @media (max-width: 960px) {
          .support-page-grid {
            grid-template-columns: 100% !important;
            gap: 14px !important;
          }
          .support-fast-grid {
            grid-template-columns: 1fr !important;
            gap: 10px !important;
          }
        }
        @media (max-width: 640px) {
          .support-header-container {
            padding: 12px 14px !important;
            gap: 10px !important;
          }
        }
      `}</style>

      {/* Global Toast Message */}
      {supportSuccessToast && (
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
          <span>{supportSuccessToast}</span>
          <button
            type="button"
            onClick={() => setSupportSuccessToast('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* =========================================================================
          PAGE HEADER (Clean & Actionable)
         ========================================================================= */}
      <div className="support-header-container">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
          {(onBackToSettings || onBackToDashboard) && (
            <button
              type="button"
              onClick={onBackToSettings || onBackToDashboard}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '8px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.76rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={15} />
              <span>{onBackToSettings ? 'Settings' : 'Dashboard'}</span>
            </button>
          )}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: '1.12rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <Headphones size={17} color="#167A55" style={{ flexShrink: 0 }} />
              <span>Help & Support Desk</span>
            </h2>
            <p style={{ fontSize: '0.72rem', color: '#64748B', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              How can we help you run {restoName} smoothly?
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {hasWhatsappSupport && (
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              style={{
                height: '34px',
                padding: '0 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#167A55',
                color: '#FFFFFF',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                whiteSpace: 'nowrap'
              }}
            >
              <MessageCircle size={15} />
              <span>Chat on WhatsApp</span>
              <ExternalLink size={12} />
            </button>
          )}

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 12px',
            borderRadius: '20px',
            background: '#EAF4EE',
            color: '#059669',
            border: '1px solid #A7F3D0',
            fontSize: '0.74rem',
            fontWeight: 800,
            whiteSpace: 'nowrap'
          }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#059669' }} />
            <span>Live Help Desk Active</span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          CLEAN SEGMENTED TABS (Option 1)
         ========================================================================= */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        background: '#F6F7F8',
        padding: '5px',
        borderRadius: '14px',
        border: '1px solid #E6E8EB',
        overflowX: 'auto',
        WebkitOverflowScrolling: 'touch'
      }}>
        <button
          type="button"
          onClick={() => setSupportTab('guides')}
          style={{
            flex: '1 0 auto',
            minWidth: 'max-content',
            height: '38px',
            padding: '0 14px',
            borderRadius: '10px',
            border: 'none',
            background: supportTab === 'guides' ? '#167A55' : 'transparent',
            color: supportTab === 'guides' ? '#FFFFFF' : '#475569',
            fontSize: '0.80rem',
            fontWeight: supportTab === 'guides' ? 900 : 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            boxShadow: supportTab === 'guides' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <BookOpen size={15} color={supportTab === 'guides' ? '#A7F3D0' : '#64748B'} />
          <span>Guides & Troubleshooting</span>
        </button>

        <button
          type="button"
          onClick={() => setSupportTab('tickets')}
          style={{
            flex: '1 0 auto',
            minWidth: 'max-content',
            height: '38px',
            padding: '0 14px',
            borderRadius: '10px',
            border: 'none',
            background: supportTab === 'tickets' ? '#167A55' : 'transparent',
            color: supportTab === 'tickets' ? '#FFFFFF' : '#475569',
            fontSize: '0.80rem',
            fontWeight: supportTab === 'tickets' ? 900 : 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            boxShadow: supportTab === 'tickets' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <Headphones size={15} color={supportTab === 'tickets' ? '#A7F3D0' : '#64748B'} />
          <span>Official Support Tickets</span>
          {tickets.length > 0 && (
            <span style={{
              fontSize: '0.64rem',
              fontWeight: 900,
              padding: '1px 6px',
              borderRadius: '10px',
              background: supportTab === 'tickets' ? '#059669' : '#E2E8F0',
              color: '#FFFFFF'
            }}>
              {tickets.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSupportTab('status')}
          style={{
            flex: '1 1 0',
            minWidth: '135px',
            height: '38px',
            padding: '0 14px',
            borderRadius: '10px',
            border: 'none',
            background: supportTab === 'status' ? '#167A55' : 'transparent',
            color: supportTab === 'status' ? '#FFFFFF' : '#475569',
            fontSize: '0.80rem',
            fontWeight: supportTab === 'status' ? 900 : 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '7px',
            boxShadow: supportTab === 'status' ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none',
            transition: 'all 0.15s ease',
            whiteSpace: 'nowrap'
          }}
        >
          <ShieldCheck size={15} color={supportTab === 'status' ? '#A7F3D0' : '#64748B'} />
          <span>System Status</span>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10B981' }} />
        </button>
      </div>

      {/* =========================================================================
          TAB 1: GUIDES & TROUBLESHOOTING
         ========================================================================= */}
      {supportTab === 'guides' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Search Field & Category Chips */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px 18px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            {/* Search Field */}
            <div style={{ position: 'relative', width: '100%' }}>
              <Search size={17} color="#94A3B8" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search help articles, guides and troubleshooting..."
                style={{
                  width: '100%',
                  height: '42px',
                  borderRadius: '12px',
                  border: '1.5px solid #E2E8F0',
                  padding: '0 14px 0 40px',
                  fontSize: '0.84rem',
                  color: '#0F172A',
                  background: '#F6F7F8',
                  outline: 'none',
                  boxSizing: 'border-box',
                  fontWeight: 600
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {/* Category Filter Chips */}
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '2px', WebkitOverflowScrolling: 'touch' }}>
              {[
                { id: 'all', label: 'All' },
                { id: 'orders', label: 'Orders' },
                { id: 'menu', label: 'Menu' },
                { id: 'qr', label: 'QR Codes' },
                { id: 'kds', label: 'KDS' },
                { id: 'billing', label: 'Billing' },
                { id: 'analytics', label: 'Analytics' },
                { id: 'settings', label: 'Settings' }
              ].map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`support-chip-btn ${activeCategory === cat.id ? 'active' : ''}`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Troubleshooting Card */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                  Quick Troubleshooting
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Step-by-step resolution for common business operational questions
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredTroubleshooting.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.78rem', color: '#64748B' }}>
                  No troubleshooting guides matching "{searchQuery}".
                </div>
              ) : (
                filteredTroubleshooting.map(guide => (
                  <div
                    key={guide.id}
                    className="support-list-item"
                    onClick={() => setActiveGuide(guide)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {guide.icon}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {guide.title}
                        </strong>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {guide.subtitle}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#167A55', fontSize: '0.74rem', fontWeight: 800, flexShrink: 0 }}>
                      <span>View Guide</span>
                      <ChevronRight size={14} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Popular Guides & Knowledge Base Card */}
          <div id="support-popular-guides" style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <div>
              <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                Popular Guides & Knowledge Base
              </strong>
              <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                Master menu customization, QR standees, ordering, and reporting
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {filteredPopularGuides.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.78rem', color: '#64748B' }}>
                  No guides matching "{searchQuery}".
                </div>
              ) : (
                filteredPopularGuides.map(guide => (
                  <div
                    key={guide.id}
                    className="support-list-item"
                    onClick={() => {
                      if (guide.actionTab && onNavigate) {
                        onNavigate(guide.actionTab, guide.actionDrawer || null);
                      }
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {guide.icon}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 800, display: 'block' }}>
                          {guide.title}
                        </strong>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', display: 'block', lineHeight: 1.35 }}>
                          {guide.desc}
                        </span>
                      </div>
                    </div>

                    <ChevronRight size={16} color="#94A3B8" style={{ flexShrink: 0 }} />
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Bottom Callout Banner */}
          <div style={{
            background: '#F6F7F8',
            borderRadius: '14px',
            border: '1px dashed #CBD5E1',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <HelpCircle size={18} color="#167A55" style={{ flexShrink: 0 }} />
              <div>
                <strong style={{ fontSize: '0.82rem', color: '#0F172A', fontWeight: 800 }}>
                  Didn't find what you're looking for?
                </strong>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748B' }}>
                  Open an official support ticket or chat with our team on WhatsApp.
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setSupportTab('tickets')}
                style={{
                  height: '32px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  border: '1px solid #167A55',
                  background: '#FFFFFF',
                  color: '#167A55',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Open Support Ticket
              </button>
              {hasWhatsappSupport && (
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <MessageCircle size={13} />
                  <span>WhatsApp Help</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: SUPPORT TICKETS & CONVERSATIONS
         ========================================================================= */}
      {supportTab === 'tickets' && (
        <div className="support-page-grid">
          {/* LEFT COLUMN: CONTACT SUPPORT FORM */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div id="support-contact-form" style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                  Open Official Support Ticket
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Create a persistent support ticket. Our team responds directly here, with optional WhatsApp escalation.
                </span>
              </div>

              {/* Error Message with Preserved Input */}
              {supportError && (
                <div style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#DC2626',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{supportError}</span>
                </div>
              )}

              {/* Confirmed Ticket Notice */}
              {confirmedTicket && (
                <div style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: '#EAF4EE',
                  border: '1px solid #A7F3D0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#167A55' }}>
                    <CheckCircle2 size={18} color="#059669" />
                    <strong style={{ fontSize: '0.82rem', fontWeight: 900 }}>
                      Ticket #{confirmedTicket.ticket_ref} Confirmed & Persisted!
                    </strong>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.74rem', color: '#047857', lineHeight: 1.4 }}>
                    Subject: <em>"{confirmedTicket.subject}"</em>. Our team has received your ticket and will update you directly here in your dashboard.
                  </p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                    <button
                      type="button"
                      onClick={() => setActiveTicketId(confirmedTicket.id)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        border: '1px solid #059669',
                        background: '#FFFFFF',
                        color: '#059669',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <MessageSquare size={13} />
                      <span>View Conversation Thread</span>
                    </button>
                    {hasWhatsappSupport && (
                      <button
                        type="button"
                        onClick={() => {
                          const text = `*TouchQR Support Escalation*\n*Ticket Ref:* ${confirmedTicket.ticket_ref}\n*Business:* ${restoName} (${businessSlug})\n*Subject:* ${confirmedTicket.subject}\n\nI created this ticket on the dashboard and am reaching out on WhatsApp for urgent assistance.`;
                          window.open(`https://wa.me/${cleanWhatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#167A55',
                          color: '#FFFFFF',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <MessageCircle size={13} />
                      <span>Chat on WhatsApp with #{confirmedTicket.ticket_ref}</span>
                      <ExternalLink size={11} />
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmedTicket(null)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'transparent',
                        color: '#64748B',
                        fontSize: '0.70rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      Submit Another
                    </button>
                  </div>
                </div>
              )}

              {!confirmedTicket && (
                <form onSubmit={handleCreateTicket} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                      Subject *
                    </label>
                    <input
                      type="text"
                      value={supportSubject}
                      onChange={(e) => setSupportSubject(e.target.value)}
                      placeholder="e.g. Thermal receipt printer disconnect on KOT"
                      required
                      style={{
                        width: '100%',
                        height: '38px',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        padding: '0 12px',
                        fontSize: '0.80rem',
                        color: '#0F172A',
                        background: '#F6F7F8',
                        outline: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                    <div>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                        Category *
                      </label>
                      <select
                        value={supportCategory}
                        onChange={(e) => setSupportCategory(e.target.value)}
                        style={{
                          width: '100%',
                          minHeight: '38px',
                          height: '38px',
                          borderRadius: '10px',
                          border: '1px solid #CBD5E1',
                          padding: '0 10px',
                          fontSize: '0.82rem',
                          color: '#0F172A',
                          background: '#F6F7F8',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      >
                        <option value="orders">Orders & POS</option>
                        <option value="menu">Menu & Dishes</option>
                        <option value="qr">QR Standees & Spaces</option>
                        <option value="kds">Kitchen Display (KDS)</option>
                        <option value="billing">Billing & Mandate</option>
                        <option value="printer">Thermal Printers & Hardware</option>
                        <option value="analytics">Sales & Analytics</option>
                        <option value="settings">Settings & Branding</option>
                        <option value="other">General / Account</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                        Priority
                      </label>
                      <select
                        value={supportPriority}
                        onChange={(e) => setSupportPriority(e.target.value)}
                        style={{
                          width: '100%',
                          minHeight: '38px',
                          height: '38px',
                          borderRadius: '10px',
                          border: '1px solid #CBD5E1',
                          padding: '0 10px',
                          fontSize: '0.82rem',
                          color: '#0F172A',
                          background: '#F6F7F8',
                          outline: 'none',
                          boxSizing: 'border-box',
                          fontWeight: supportPriority === 'urgent' ? 800 : 600
                        }}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Normal</option>
                        <option value="high">High</option>
                        <option value="urgent">🚨 Urgent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px' }}>
                      Problem Description *
                    </label>
                    <textarea
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      placeholder="Describe the issue in detail, device used, or error messages seen..."
                      rows={3}
                      required
                      style={{
                        width: '100%',
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        padding: '8px 12px',
                        fontSize: '0.80rem',
                        color: '#0F172A',
                        background: '#F6F7F8',
                        outline: 'none',
                        boxSizing: 'border-box',
                        resize: 'vertical'
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={supportSubmitting}
                    style={{
                      height: '42px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#167A55',
                      color: '#FFFFFF',
                      fontSize: '0.82rem',
                      fontWeight: 900,
                      cursor: supportSubmitting ? 'default' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      marginTop: '4px',
                      boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)',
                      opacity: supportSubmitting ? 0.75 : 1
                    }}
                  >
                    {supportSubmitting ? (
                      <>
                        <RefreshCw size={15} className="spin-animate" />
                        <span>Submitting to Server...</span>
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        <span>Submit Support Ticket</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: YOUR SUPPORT TICKETS & WHATSAPP CARD */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '18px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A' }}>
                  Your Support Tickets
                </strong>
                <button
                  type="button"
                  onClick={() => loadTickets(ticketPage)}
                  disabled={loadingTickets}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#64748B',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <RefreshCw size={12} className={loadingTickets ? 'spin-animate' : ''} />
                  <span>Refresh</span>
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {ticketsError && (
                  <div style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#B91C1C',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px'
                  }}>
                    <span>{ticketsError}</span>
                    <button
                      type="button"
                      onClick={() => loadTickets(ticketPage)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '6px',
                        border: '1px solid #FCA5A5',
                        background: '#FFFFFF',
                        color: '#B91C1C',
                        fontSize: '0.70rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        flexShrink: 0
                      }}
                    >
                      Retry
                    </button>
                  </div>
                )}
                {loadingTickets && tickets.length === 0 ? (
                  <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.76rem', color: '#64748B', background: '#F6F7F8', borderRadius: '10px' }}>
                    Loading support tickets...
                  </div>
                ) : tickets.length === 0 && !ticketsError ? (
                  <div style={{ padding: '20px', textAlign: 'center', fontSize: '0.76rem', color: '#64748B', background: '#F6F7F8', borderRadius: '10px' }}>
                    No support tickets created yet. Use the form above to submit an inquiry.
                  </div>
                ) : (
                  tickets.map(ticket => {
                    const statusMap = {
                      open: { label: 'Open', bg: '#EFF6FF', color: '#2563EB', border: '#BFDBFE' },
                      in_progress: { label: 'In Progress', bg: '#FEF3C7', color: '#D97706', border: '#FDE68A' },
                      waiting_on_tenant: { label: 'Waiting on You', bg: '#F3E8FF', color: '#7E22CE', border: '#DDD6FE' },
                      resolved: { label: 'Resolved', bg: '#EAF4EE', color: '#059669', border: '#A7F3D0' },
                      closed: { label: 'Closed', bg: '#F1F5F9', color: '#64748B', border: '#CBD5E1' }
                    };
                    const st = statusMap[ticket.status] || statusMap.open;
                    const isUrgent = ticket.priority === 'urgent';
                    const isHigh = ticket.priority === 'high';

                    return (
                      <div
                        key={ticket.id}
                        onClick={() => setActiveTicketId(ticket.id)}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '12px',
                          background: '#F6F7F8',
                          border: '1px solid #E6E8EB',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.borderColor = '#CBD5E1'}
                        onMouseLeave={(e) => e.currentTarget.style.borderColor = '#E6E8EB'}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                            {isUrgent && <span style={{ fontSize: '0.62rem', fontWeight: 900, padding: '2px 5px', borderRadius: '4px', background: '#FEE2E2', color: '#DC2626' }}>🚨 URGENT</span>}
                            {isHigh && <span style={{ fontSize: '0.62rem', fontWeight: 900, padding: '2px 5px', borderRadius: '4px', background: '#FFEDD5', color: '#EA580C' }}>⚡ HIGH</span>}
                            <strong style={{ fontSize: '0.80rem', color: '#0F172A', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {ticket.subject}
                            </strong>
                          </div>
                          <span style={{
                            fontSize: '0.64rem',
                            fontWeight: 900,
                            padding: '2px 7px',
                            borderRadius: '6px',
                            background: st.bg,
                            color: st.color,
                            border: `1px solid ${st.border}`,
                            flexShrink: 0
                          }}>
                            {st.label}
                          </span>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.68rem', color: '#94A3B8' }}>
                          <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#475569' }}>
                            #{ticket.ticket_ref}
                          </span>
                          <span>
                            {ticket.created_at ? new Date(ticket.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Recently'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pagination Controls */}
              {ticketPagination.totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                  <button
                    type="button"
                    disabled={ticketPage <= 1}
                    onClick={() => setTicketPage(p => Math.max(1, p - 1))}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.70rem',
                      fontWeight: 700,
                      cursor: ticketPage <= 1 ? 'default' : 'pointer',
                      opacity: ticketPage <= 1 ? 0.5 : 1
                    }}
                  >
                    Previous
                  </button>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 700 }}>
                    Page {ticketPage} of {ticketPagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={ticketPage >= ticketPagination.totalPages}
                    onClick={() => setTicketPage(p => p + 1)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '0.70rem',
                      fontWeight: 700,
                      cursor: ticketPage >= ticketPagination.totalPages ? 'default' : 'pointer',
                      opacity: ticketPage >= ticketPagination.totalPages ? 0.5 : 1
                    }}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {/* TOUCHQR WHATSAPP ESCALATION CARD */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              border: '1px solid #E6E8EB',
              padding: '16px 18px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <MessageCircle size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: '0.84rem', color: '#0F172A', fontWeight: 900, display: 'block' }}>
                    TouchQR WhatsApp Desk
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#64748B', display: 'block' }}>
                    Available as secondary escalation channel
                  </span>
                </div>
              </div>

              {hasWhatsappSupport && (
                <button
                  type="button"
                  onClick={handleOpenWhatsApp}
                  style={{
                    height: '34px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    flexShrink: 0
                  }}
                >
                  <span>Chat</span>
                  <ExternalLink size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: SYSTEM STATUS & SERVICE HEALTH
         ========================================================================= */}
      {supportTab === 'status' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Main Status Hero Card */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '20px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: healthState.status === 'error' ? '#FEF2F2' : '#EAF4EE',
                color: healthState.status === 'error' ? '#DC2626' : '#167A55',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <ShieldCheck size={24} />
              </div>
              <div style={{ minWidth: 0 }}>
                <strong style={{ fontSize: '1rem', fontWeight: 800, color: '#171A1F', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span>TouchQR API Connectivity</span>
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: healthState.status === 'error' ? '#FEF2F2' : (healthState.status === 'checking' ? '#F6F7F8' : '#EAF4EE'),
                    color: healthState.status === 'error' ? '#DC2626' : (healthState.status === 'checking' ? '#667085' : '#167A55'),
                    border: healthState.status === 'error' ? '1px solid #FECACA' : (healthState.status === 'checking' ? '1px solid #E6E8EB' : '1px solid #C6E3D5')
                  }}>
                    {healthState.status === 'checking'
                      ? 'Checking...'
                      : healthState.status === 'error'
                        ? 'API Unreachable'
                        : healthState.status === 'ok'
                          ? 'API Connected'
                          : 'Ready'}
                  </span>
                </strong>
                <span style={{ fontSize: '0.74rem', color: '#667085', display: 'block', marginTop: '2px' }}>
                  {healthState.status === 'ok'
                    ? `Live /api/health check passed${healthState.rttMs ? ` (${healthState.rttMs}ms round-trip)` : ''}${healthState.checkedAt ? ` • Checked ${healthState.checkedAt}` : ''}.`
                    : healthState.status === 'error'
                      ? 'Could not reach /api/health. Check your internet connection or try refreshing.'
                      : 'Checking live API connectivity from your browser...'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={checkLiveSystemHealth}
              disabled={healthState.status === 'checking'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 14px',
                borderRadius: '8px',
                background: '#F6F7F8',
                border: '1px solid #E6E8EB',
                fontSize: '0.74rem',
                color: '#171A1F',
                fontWeight: 700,
                cursor: healthState.status === 'checking' ? 'wait' : 'pointer'
              }}
            >
              <RefreshCw size={13} className={healthState.status === 'checking' ? 'animate-spin' : ''} />
              <span>{healthState.status === 'checking' ? 'Checking...' : 'Check Now'}</span>
            </button>
          </div>

          {/* Live Check Breakdown */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <strong style={{ fontSize: '0.88rem', fontWeight: 800, color: '#171A1F' }}>
              Verified Connection Checks
            </strong>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
              gap: '12px'
            }}>
              {[
                {
                  name: 'Backend API (/api/health)',
                  desc: 'Live HTTP reachability from this device',
                  icon: <ShoppingBag size={17} color={healthState.status === 'error' ? '#DC2626' : '#167A55'} />,
                  status: healthState.status === 'ok' ? 'Connected' : (healthState.status === 'error' ? 'Unreachable' : 'Checking...'),
                  latency: healthState.rttMs ? `${healthState.rttMs}ms RTT` : '—'
                },
                {
                  name: 'Browser Network',
                  desc: 'Local device internet connection state',
                  icon: <Utensils size={17} color={(typeof navigator === 'undefined' || navigator.onLine) ? '#167A55' : '#DC2626'} />,
                  status: (typeof navigator === 'undefined' || navigator.onLine) ? 'Online' : 'Offline',
                  latency: 'Local'
                },
                {
                  name: 'Thermal Receipt Print',
                  desc: 'Browser / OS print dialog & local spooler',
                  icon: <Printer size={17} color="#167A55" />,
                  status: 'Device-managed',
                  latency: 'Local'
                }
              ].map(svc => (
                <div
                  key={svc.name}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '12px',
                    background: '#F6F7F8',
                    border: '1px solid #E6E8EB',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#FFFFFF', border: '1px solid #E6E8EB', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {svc.icon}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: '0.80rem', color: '#171A1F', fontWeight: 700, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {svc.name}
                      </strong>
                      <span style={{ fontSize: '0.68rem', color: '#667085', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {svc.desc}
                      </span>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.74rem', color: svc.status === 'Unreachable' || svc.status === 'Offline' ? '#DC2626' : '#167A55', fontWeight: 700, display: 'block' }}>
                      {svc.status}
                    </span>
                    <span style={{ fontSize: '0.64rem', color: '#667085', fontWeight: 600 }}>
                      {svc.latency}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          FOCUSED TROUBLESHOOTING GUIDE MODAL
         ========================================================================= */}
      {activeGuide && (
        <div
          onClick={() => setActiveGuide(null)}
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
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeGuide.title || 'Troubleshooting guide'}
            onClick={(e) => e.stopPropagation()}
            style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '520px', maxHeight: '90dvh', overflowY: 'auto',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F6F7F8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {activeGuide.icon}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 900, color: '#0F172A' }}>
                    {activeGuide.title}
                  </h3>
                  <span style={{ fontSize: '0.70rem', color: '#64748B' }}>
                    Resolution Guide · Category: {activeGuide.category.toUpperCase()}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveGuide(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '14px', borderRadius: '12px', background: '#F6F7F8', border: '1px solid #E6E8EB', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <strong style={{ fontSize: '0.78rem', color: '#0F172A', fontWeight: 800 }}>
                Recommended Steps:
              </strong>
              {activeGuide.steps.map((step, idx) => (
                <div key={idx} style={{ fontSize: '0.76rem', color: '#334155', lineHeight: 1.45 }}>
                  {step}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setActiveGuide(null)}
                style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
              >
                Close
              </button>

              {activeGuide.actionLabel && (
                <button
                  type="button"
                  onClick={() => {
                    const actionTab = activeGuide.actionTab;
                    const actionDrawer = activeGuide.actionDrawer;
                    setActiveGuide(null);
                    if (actionTab && onNavigate) onNavigate(actionTab, actionDrawer);
                  }}
                  style={{ flex: 1.4, height: '38px', borderRadius: '10px', border: 'none', background: '#167A55', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                >
                  {activeGuide.actionLabel} →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          TICKET CONVERSATION DRAWER & THREAD MODAL
         ========================================================================= */}
      {activeTicketId && (
        <div
          onClick={() => {
            if (replySubmitting) return;
            setActiveTicketId(null);
            setActiveTicketData(null);
            setReplyText('');
          }}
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
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeTicketData?.ticket?.subject || 'Support ticket conversation'}
            onClick={(e) => e.stopPropagation()}
            style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '640px',
            width: '100%',
            maxHeight: '90vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box',
            overflow: 'hidden'
          }}>
            {/* Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid #E6E8EB',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px',
              background: '#F6F7F8'
            }}>
              <div style={{ minWidth: 0, flex: '1 1 200px', paddingRight: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                  <span style={{
                    fontFamily: 'monospace',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px',
                    background: '#E2E8F0',
                    color: '#1E293B'
                  }}>
                    #{activeTicketData?.ticket?.ticket_ref || '...'}
                  </span>
                  {activeTicketData?.ticket && (
                    <span style={{
                      fontSize: '0.66rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      padding: '2px 6px',
                      borderRadius: '6px',
                      background: activeTicketData.ticket.priority === 'urgent' ? '#FEE2E2' : '#EFF6FF',
                      color: activeTicketData.ticket.priority === 'urgent' ? '#DC2626' : '#2563EB'
                    }}>
                      {activeTicketData.ticket.priority} priority
                    </span>
                  )}
                  {activeTicketData?.ticket?.status && (
                    <span style={{
                      fontSize: '0.66rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      padding: '2px 6px',
                      borderRadius: '6px',
                      background: activeTicketData.ticket.status === 'resolved' ? '#EAF4EE' : (activeTicketData.ticket.status === 'closed' ? '#F1F5F9' : '#FEF3C7'),
                      color: activeTicketData.ticket.status === 'resolved' ? '#059669' : (activeTicketData.ticket.status === 'closed' ? '#64748B' : '#D97706')
                    }}>
                      {activeTicketData.ticket.status.replace('_', ' ')}
                    </span>
                  )}
                </div>
                <h3 style={{
                  margin: 0,
                  fontSize: '0.98rem',
                  fontWeight: 900,
                  color: '#0F172A',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {activeTicketData?.ticket?.subject || 'Support Ticket'}
                </h3>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {hasWhatsappSupport && activeTicketData?.ticket && activeTicketData.ticket.status !== 'closed' && (
                  <a
                    href={`https://wa.me/${cleanWhatsappNumber}?text=${encodeURIComponent(`*Support Ticket Escalation*\n\nRef: #${activeTicketData.ticket.ticket_ref}\nSubject: ${activeTicketData.ticket.subject}\nBusiness: ${restoName} (/${businessSlug})\n\nNeed urgent update on this ticket.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      background: '#EAF4EE',
                      border: '1px solid #A7F3D0',
                      color: '#065F46',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textDecoration: 'none'
                    }}
                    title="Directly message TouchQR Support Team on WhatsApp"
                  >
                    <MessageCircle size={13} color="#059669" />
                    <span>Escalate on WhatsApp</span>
                  </a>
                )}
                <button
                  type="button"
                  disabled={replySubmitting}
                  aria-label="Close ticket conversation"
                  onClick={() => {
                    if (replySubmitting) return;
                    setActiveTicketId(null);
                    setActiveTicketData(null);
                    setReplyText('');
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: replySubmitting ? 'not-allowed' : 'pointer',
                    color: '#64748B',
                    padding: '4px',
                    opacity: replySubmitting ? 0.5 : 1
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Conversation Messages Thread */}
            <div style={{
              flex: 1,
              padding: '16px 20px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              background: '#FFFFFF'
            }}>
              {loadingThread ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748B', fontSize: '0.80rem' }}>
                  <RefreshCw size={18} className="spin-animate" style={{ marginBottom: '8px' }} />
                  <div>Loading message history...</div>
                </div>
              ) : activeTicketData?.messages?.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748B', fontSize: '0.80rem' }}>
                  No messages recorded in this ticket yet.
                </div>
              ) : (
                activeTicketData?.messages?.map(msg => {
                  const isTenant = msg.sender_type === 'tenant';
                  const isSuperAdmin = msg.sender_type === 'superadmin';

                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: isTenant ? 'flex-end' : 'flex-start',
                        width: '100%'
                      }}
                    >
                      <div style={{
                        maxWidth: '85%',
                        padding: '12px 14px',
                        borderRadius: isTenant ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                        background: isTenant ? '#167A55' : '#F1F5F9',
                        color: isTenant ? '#FFFFFF' : '#0F172A',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                        fontSize: '0.80rem',
                        lineHeight: 1.45,
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap'
                      }}>
                        <div style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          marginBottom: '4px',
                          color: isTenant ? '#A7F3D0' : '#475569',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          {isTenant ? (
                            <span>You ({terms.businessNoun ? `${terms.businessNoun} Admin` : 'Business Admin'})</span>
                          ) : isSuperAdmin ? (
                            <>
                              <ShieldCheck size={12} color="#059669" />
                              <span>TouchQR Support Desk</span>
                            </>
                          ) : (
                            <span>System Note</span>
                          )}
                        </div>
                        {msg.message}
                      </div>
                      <span style={{ fontSize: '0.64rem', color: '#94A3B8', marginTop: '3px', padding: '0 4px' }}>
                        {msg.created_at ? new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) : ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Error display */}
            {replyError && (
              <div style={{
                margin: '0 20px 8px 20px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#DC2626',
                fontSize: '0.74rem',
                fontWeight: 700
              }}>
                {replyError}
              </div>
            )}

            {/* Footer / Reply Composer */}
            <div style={{
              padding: '14px 20px',
              borderTop: '1px solid #E6E8EB',
              background: '#F6F7F8'
            }}>
              {activeTicketData?.ticket?.status === 'closed' ? (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  background: '#F1F5F9',
                  color: '#475569',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  textAlign: 'center'
                }}>
                  🔒 This support ticket has been closed. Further replies are disabled. Please submit a new ticket if you need additional help.
                </div>
              ) : (
                <form onSubmit={handleSendReply} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Type your response to support..."
                      rows={2}
                      required
                      style={{
                        flex: 1,
                        borderRadius: '10px',
                        border: '1px solid #CBD5E1',
                        padding: '8px 12px',
                        fontSize: '0.80rem',
                        color: '#0F172A',
                        background: '#FFFFFF',
                        outline: 'none',
                        resize: 'none',
                        boxSizing: 'border-box'
                      }}
                    />
                    <button
                      type="submit"
                      disabled={replySubmitting || !replyText.trim()}
                      style={{
                        height: '42px',
                        padding: '0 16px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#167A55',
                        color: '#FFFFFF',
                        fontSize: '0.78rem',
                        fontWeight: 900,
                        cursor: (replySubmitting || !replyText.trim()) ? 'default' : 'pointer',
                        opacity: (replySubmitting || !replyText.trim()) ? 0.6 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        flexShrink: 0
                      }}
                    >
                      {replySubmitting ? <RefreshCw size={14} className="spin-animate" /> : <Send size={14} />}
                      <span>Send</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.68rem', color: '#64748B' }}>
                      Sending a reply will notify our support desk.
                    </span>
                    {hasWhatsappSupport && activeTicketData?.ticket?.ticket_ref && (
                      <button
                        type="button"
                        onClick={() => {
                          const text = `*TouchQR Support Escalation*\n*Ticket Ref:* ${activeTicketData.ticket.ticket_ref}\n*Business:* ${restoName} (${businessSlug})\n*Subject:* ${activeTicketData.ticket.subject}\n\nI am contacting on WhatsApp regarding open ticket #${activeTicketData.ticket.ticket_ref}.`;
                          window.open(`https://wa.me/${cleanWhatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#16A34A',
                          fontSize: '0.70rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: 0
                        }}
                      >
                        <MessageCircle size={12} />
                        <span>Escalate on WhatsApp</span>
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
