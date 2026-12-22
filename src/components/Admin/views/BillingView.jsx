import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Calendar,
  Clock,
  ArrowRight,
  ChevronRight,
  RefreshCw,
  Zap,
  Crown,
  Rocket,
  Lock,
  Check,
  X,
  HelpCircle,
  Download,
  Printer,
  FileText,
  Sparkles,
  ExternalLink,
  Layers,
  Utensils,
  ShoppingBag,
  TrendingUp,
  Tag,
  AlertTriangle,
  Info
} from 'lucide-react';
import {
  fetchSubscriptionStatus,
  fetchPaymentHistory,
  fetchBillingInvoices,
  updateBillingDetails,
  fetchMonthlyBillingReport,
  downloadBillingCsv,
  downloadBillingInvoicePdf,
  fetchPublicPlans,
  cancelSubscription,
  reactivateSubscription,
  changePlan,
  createCashfreeSubscription,
  verifyCashfreeSubscription,
  fetchDishes,
  fetchCategories
} from '../../../api/client';
import { printBillingDocument, printMonthlyBillingReport } from '../../../utils/billingDocumentPrinter';
import {
  PaymentHistorySection,
  BillingDetailsSection
} from './BillingSubSections';
import { resolveTenantCapabilities } from '../../../utils/planCapabilities';
import { getCurrencySymbol, formatPriceNumber } from '../../../utils/currencyHelper';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { SAAS_PLANS, getPlanDetails } from '../../../config/plans';
import PlanLockedCard from '../components/PlanLockedCard';

export default function BillingView({
  restaurantInfo = {},
  settingsForm = {},
  dishes = [],
  categories = [],
  combos = [],
  totalTablesCount = 0,
  token,
  capabilities,
  currencySymbol = '₹',
  supportPhone = '',
  refreshKey = 0,
  onUpgrade,
  onOpenBillingModal,
  onNavigate,
  onRefreshInfo
}) {
  const sym = getCurrencySymbol(settingsForm?.currency_symbol !== undefined ? settingsForm.currency_symbol : (restaurantInfo?.currency_symbol || currencySymbol));
  const sanitizedSupportPhone = String(supportPhone || '').replace(/[^0-9]/g, '');
  const resolvedCaps = capabilities || resolveTenantCapabilities(restaurantInfo, settingsForm);
  const terminology = useMemo(() => getBusinessTerminology(restaurantInfo || settingsForm || {}), [restaurantInfo, settingsForm]);

  const targetBiz = (settingsForm?.business_type || restaurantInfo?.business_type || 'restaurant').toLowerCase();
  const targetService = (settingsForm?.service_model || restaurantInfo?.service_model || 'dine_in').toLowerCase();
  const isHotel = terminology.serviceModel === 'hotel';
  const isCinema = terminology.serviceModel === 'cinema';
  const targetIndustry = isHotel ? 'hotel' : (isCinema ? 'cinema' : 'restaurant');

  // Active Internal Tab: 'overview' | 'plans' | 'history' | 'invoices'
  const [activeTab, setActiveTab] = useState('overview');
  const [plansBillingCycle, setPlansBillingCycle] = useState(() => {
    try { return sessionStorage.getItem('selected_billing_cycle') === 'yearly' ? 'yearly' : 'monthly'; } catch { return 'monthly'; }
  });

  // Subscription & Billing Data State
  const [subData, setSubData] = useState(null);
  const [paymentsList, setPaymentsList] = useState([]);
  const [invoicesList, setInvoicesList] = useState([]);
  const [planHistoryList, setPlanHistoryList] = useState([]);
  const [billingDetails, setBillingDetails] = useState(null);
  const [billingSummary, setBillingSummary] = useState(null);
  const [supplierGstConfig, setSupplierGstConfig] = useState(null);
  const [paymentPagination, setPaymentPagination] = useState({ page: 1, limit: 10, total: 0, total_pages: 1 });
  const [historyFilters, setHistoryFilters] = useState({ search: '', status: 'all', page: 1 });
  const [exportingReport, setExportingReport] = useState(false);
  const [plansCatalog, setPlansCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionSuccessMsg, setActionSuccessMsg] = useState('');

  // Auto-Renew Confirmation Modal State
  const [showAutoRenewModal, setShowAutoRenewModal] = useState(false);
  const [cancellingAutoRenew, setCancellingAutoRenew] = useState(false);
  const [autoRenewError, setAutoRenewError] = useState('');
  const [reactivatingAutoRenew, setReactivatingAutoRenew] = useState(false);

  // Selected Invoice Modal for Viewing / Printing
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedDocKind, setSelectedDocKind] = useState('PAYMENT_RECEIPT');

  const openDocumentPreview = useCallback((doc, kind = 'PAYMENT_RECEIPT') => {
    setSelectedDocKind(kind);
    setSelectedInvoice(doc);
  }, []);

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (selectedInvoice) setSelectedInvoice(null);
      else if (showAutoRenewModal && !cancellingAutoRenew) setShowAutoRenewModal(false);
    };
    if (selectedInvoice || showAutoRenewModal) {
      window.addEventListener('keydown', onEsc);
      return () => window.removeEventListener('keydown', onEsc);
    }
  }, [selectedInvoice, showAutoRenewModal, cancellingAutoRenew]);

  // Plan Change In-Progress State
  const [changingPlanKey, setChangingPlanKey] = useState(null);
  const [showAllFeatures, setShowAllFeatures] = useState(false);
  const [showUsageDetails, setShowUsageDetails] = useState(false);
  const [paymentsSubView, setPaymentsSubView] = useState('invoices'); // 'invoices' | 'transactions' | 'reports'

  // Load live subscription status, payment history, and public plans catalog
  const loadBillingData = useCallback(async (isManual = false) => {
    if (!token) return;
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setErrorMsg('');

    try {
      const [subRes, payRes, plansRes] = await Promise.allSettled([
        fetchSubscriptionStatus(token),
        fetchPaymentHistory(token, { ...historyFilters, limit: 10 }),
        fetchPublicPlans()
      ]);

      if (subRes.status === 'fulfilled' && subRes.value) {
        setSubData(subRes.value);
      }
      if (payRes.status === 'fulfilled' && payRes.value) {
        const payData = payRes.value;
        setPaymentsList(Array.isArray(payData?.payments) ? payData.payments : []);
        if (Array.isArray(payData?.invoices)) setInvoicesList(payData.invoices);
        if (Array.isArray(payData?.plan_history)) setPlanHistoryList(payData.plan_history);
        if (payData?.billing_details) setBillingDetails(payData.billing_details);
        if (payData?.summary) setBillingSummary(payData.summary);
        if (payData?.supplier_gst_config) setSupplierGstConfig(payData.supplier_gst_config);
        if (payData?.pagination) setPaymentPagination(payData.pagination);
      }
      if (plansRes.status === 'fulfilled' && plansRes.value) {
        const plans = Array.isArray(plansRes.value) ? plansRes.value : [];
        setPlansCatalog(plans);
      }
    } catch (err) {
      console.warn('Failed to load billing data:', err);
      setErrorMsg('Failed to load live billing details. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadBillingData();
  }, [loadBillingData]);

  useEffect(() => {
    if (refreshKey > 0) {
      loadBillingData(true);
    }
  }, [refreshKey, loadBillingData]);

  const handleDownloadDirectPdf = useCallback(async (doc, kind = 'invoice') => {
    if (!token || !doc?.id) return;
    setErrorMsg('');
    try {
      const pdfBlob = await downloadBillingInvoicePdf(token, doc.id, kind);
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      const code = (kind === 'receipt' ? (doc.receipt_number || doc.invoice_number) : doc.invoice_number) || `TouchQR-${doc.id}`;
      a.href = url;
      a.download = `${String(code).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to download PDF.');
    }
  }, [token]);

  const handleHistoryFilterChange = useCallback(async (nextFilters, nextPage = 1) => {
    const merged = { ...nextFilters, page: nextPage };
    setHistoryFilters(merged);
    if (!token) return;
    try {
      const payData = await fetchPaymentHistory(token, { ...merged, limit: 10 });
      setPaymentsList(Array.isArray(payData?.payments) ? payData.payments : []);
      if (payData?.pagination) setPaymentPagination(payData.pagination);
    } catch (err) {
      console.warn('Filter payments error:', err);
    }
  }, [token]);

  const handleSaveBillingDetails = useCallback(async (payload) => {
    const res = await updateBillingDetails(token, payload);
    if (res?.billing_details) setBillingDetails(res.billing_details);
    if (typeof onRefreshInfo === 'function') onRefreshInfo();
    return res;
  }, [token, onRefreshInfo]);

  const handleExportCsvReport = useCallback(async (mode = 'invoices') => {
    if (!token) return;
    setExportingReport(true);
    setErrorMsg('');
    try {
      const csvText = await downloadBillingCsv(token, { mode });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `touchqr-${mode}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to export CSV report.');
    } finally {
      setExportingReport(false);
    }
  }, [token]);

  const handleDownloadMonthlyPdfReport = useCallback(async () => {
    if (!token) return;
    setExportingReport(true);
    setErrorMsg('');
    try {
      const rep = await fetchMonthlyBillingReport(token, {});
      printMonthlyBillingReport({
        reportData: rep,
        billingDetails,
        sym: getCurrencySymbol(settingsForm?.currency_symbol !== undefined ? settingsForm.currency_symbol : (restaurantInfo?.currency_symbol || currencySymbol)),
        onPopupBlocked: () => setErrorMsg('Popup blocked by browser. Please allow popups for this site to print the report.')
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to generate monthly report.');
    } finally {
      setExportingReport(false);
    }
  }, [token, billingDetails, settingsForm, restaurantInfo, currencySymbol]);

  // Current Active Plan Details from Server
  const currentPlanTier = (
    subData?.plan_tier ||
    restaurantInfo?.plan_tier ||
    settingsForm?.plan_tier ||
    'pro'
  ).toLowerCase();

  // Parse lifecycle dates
  const parseSafeDate = (d) => {
    if (!d) return null;
    if (d instanceof Date) return isNaN(d.getTime()) ? null : d;
    const raw = String(d).trim();
    if (!raw || raw.toLowerCase() === 'lifetime') return null;
    const str = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59Z` : raw.replace(' ', 'T');
    const parsed = new Date(str);
    return isNaN(parsed.getTime()) ? null : parsed;
  };

  const hasVipMarkers = Boolean(
    restaurantInfo?.subscription_type === 'ADMIN_GRANTED' ||
    restaurantInfo?.mandate_status === 'admin_granted' ||
    restaurantInfo?.is_complimentary ||
    restaurantInfo?.is_vip ||
    subData?.subscription_type === 'ADMIN_GRANTED' ||
    subData?.mandate_status === 'admin_granted' ||
    subData?.is_complimentary ||
    subData?.is_vip ||
    currentPlanTier === 'vip' ||
    currentPlanTier === 'vip_ultra' ||
    currentPlanTier === 'vip_ultra_plan'
  );
  const vipExpiryCheck = parseSafeDate(subData?.access_until || restaurantInfo?.plan_expires_at || subData?.plan_expires_at);
  const isVipExpired = Boolean(vipExpiryCheck && vipExpiryCheck.getTime() < Date.now());
  const isComplimentary = subData && subData.is_complimentary !== undefined
    ? Boolean(subData.is_complimentary)
    : Boolean(hasVipMarkers && !isVipExpired && resolvedCaps?.is_complimentary !== false);
  const customPlanPriceVal = Number(subData?.custom_plan_price ?? restaurantInfo?.custom_plan_price ?? 0);
  const hasCustomDeal = !isComplimentary && Number.isFinite(customPlanPriceVal) && customPlanPriceVal > 0;

  const currentPlanPrice = isComplimentary
    ? 0
    : Number(
      subData?.plan_price ??
      restaurantInfo?.plan_price ??
      getPlanDetails(currentPlanTier)?.price ??
      999
    );

  const nextBillingDateObj = parseSafeDate(
    subData?.subscription?.current_period_end ||
    subData?.subscription?.next_billing_at ||
    subData?.access_until ||
    subData?.trial_ends_at ||
    restaurantInfo?.trial_ends_at ||
    restaurantInfo?.plan_expires_at
  );

  const formattedRenewalDate = nextBillingDateObj
    ? nextBillingDateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Active';

  // Subscription Status Calculation (Factual Mapping)
  const rawStatus = (subData?.status || restaurantInfo?.subscription_status || 'active').toLowerCase();
  const resolvedMandateStatus = (subData?.mandate_status || restaurantInfo?.mandate_status || '').toLowerCase();
  const isOneTimePaid = resolvedMandateStatus === 'one_time';
  const subBillingCycle = String(subData?.subscription?.billing_cycle || '').toLowerCase();
  const isYearlyPlan = subBillingCycle === 'yearly' || (isOneTimePaid && !subBillingCycle);
  const isMandateActive = resolvedMandateStatus
    ? resolvedMandateStatus === 'active'
    : Boolean(restaurantInfo?.mandate_id);
  const autoRenewEnabled = Boolean(
    isMandateActive &&
    subData &&
    subData.auto_renew !== 0 &&
    subData.auto_renew !== false &&
    subData.auto_renew !== '0' &&
    !subData.cancel_requested_at
  );
  const scheduledPlanKey = (subData?.scheduled_plan_key || '').toLowerCase();
  const scheduledPlanEffectiveDate = parseSafeDate(subData?.plan_change_effective_at);
  const scheduledPlanInfo = scheduledPlanKey ? getPlanDetails(scheduledPlanKey) : null;

  const isExplicitLifetime = Boolean(
    subData?.is_lifetime ||
    restaurantInfo?.is_lifetime ||
    String(subData?.access_until).toLowerCase() === 'lifetime'
  );
  const isLifetimeVip = isComplimentary && (isExplicitLifetime || (nextBillingDateObj && !isNaN(nextBillingDateObj.getTime()) && nextBillingDateObj.getFullYear() > 2030));

  const statusConfig = useMemo(() => {
    if (isComplimentary) {
      return {
        label: isLifetimeVip ? 'VIP (Lifetime Complimentary)' : 'VIP (Complimentary)',
        bg: '#FAF5FF',
        color: '#7E22CE',
        border: '#E9D5FF',
        icon: Crown,
        desc: isLifetimeVip
          ? 'Lifetime complimentary SaaS access granted by platform.'
          : `Complimentary VIP access granted until ${formattedRenewalDate}.`
      };
    }
    if (rawStatus === 'trialing') {
      return { label: 'Free Trial', bg: '#FEF3C7', color: '#D97706', border: '#FDE68A', icon: Sparkles, desc: `Trial period active until ${formattedRenewalDate}.` };
    }
    if (rawStatus === 'awaiting_charge') {
      return { label: 'Awaiting First Charge', bg: '#F5F3FF', color: '#6D28D9', border: '#DDD6FE', icon: Clock, desc: 'Mandate verified. Awaiting initial scheduled billing charge.' };
    }
    if (rawStatus === 'payment_failed') {
      return { label: 'Payment Failed', bg: '#FEE2E2', color: '#DC2626', border: '#FCA5A5', icon: AlertTriangle, desc: 'Payment requires attention to keep subscription active.' };
    }
    if (rawStatus === 'cancelled' || subData?.cancel_requested_at) {
      return { label: 'Cancelled (Active Period)', bg: '#F1F5F9', color: '#475569', border: '#CBD5E1', icon: AlertCircle, desc: `Auto-renew is OFF. Plan access remains active until ${formattedRenewalDate}.` };
    }
    return {
      label: 'Active',
      bg: '#EAF4EE',
      color: '#167A55',
      border: '#A7F3D0',
      icon: CheckCircle2,
      desc: isYearlyPlan
        ? `Annual one-time plan active until ${formattedRenewalDate}.`
        : isOneTimePaid
          ? `One-time monthly plan active until ${formattedRenewalDate}.`
          : `Subscription active. Renews automatically on ${formattedRenewalDate}.`
    };
  }, [rawStatus, isComplimentary, subData, formattedRenewalDate, isLifetimeVip, isOneTimePaid, isYearlyPlan]);

  // Quota usage computations
  const isUnlimitedPlan = Boolean(
    currentPlanTier?.includes('enterprise') ||
    currentPlanTier?.includes('vip') ||
    currentPlanTier === 'vip_ultra' ||
    resolvedCaps?.is_vip ||
    isComplimentary
  );
  const maxDishes = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_dishes ?? (subData?.permissions?.max_dishes || 9999));
  const maxCategories = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_categories ?? (subData?.permissions?.max_categories || 9999));
  const maxCombos = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_combos ?? (subData?.permissions?.max_combos || 10));
  const maxTables = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_tables ?? (subData?.permissions?.max_tables || 9999));
  const maxRooms = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_rooms ?? (subData?.permissions?.max_rooms || 9999));
  const maxScreens = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_screens ?? (subData?.permissions?.max_screens || 9999));
  const maxSeats = isUnlimitedPlan ? 9999 : (resolvedCaps?.max_seats ?? (subData?.permissions?.max_seats || 9999));

  // Internal fallback count state in case props are empty or not yet loaded
  const [internalDishesCount, setInternalDishesCount] = useState(0);
  const [internalCategoriesCount, setInternalCategoriesCount] = useState(0);
  const [internalCombosCount, setInternalCombosCount] = useState(0);

  useEffect(() => {
    if (Array.isArray(dishes) && dishes.length > 0) {
      setInternalDishesCount(dishes.length);
      return;
    }
    const activeSlug = settingsForm?.slug || restaurantInfo?.slug || '';
    try {
      if (activeSlug) {
        const cachedDishes = JSON.parse(localStorage.getItem(`admin_cache_${activeSlug}_dishes`) || '[]');
        if (Array.isArray(cachedDishes) && cachedDishes.length > 0) {
          setInternalDishesCount(cachedDishes.length);
        }
      }
    } catch (e) { }

    if (token) {
      fetchDishes({ adminView: true, token, slug: activeSlug }).then(d => {
        if (Array.isArray(d)) setInternalDishesCount(d.length);
      }).catch(() => { });
    }
  }, [dishes, token, settingsForm?.slug, restaurantInfo?.slug]);

  useEffect(() => {
    if (Array.isArray(categories) && categories.length > 0) {
      setInternalCategoriesCount(categories.length);
      return;
    }
    const activeSlug = settingsForm?.slug || restaurantInfo?.slug || '';
    try {
      if (activeSlug) {
        const cachedCats = JSON.parse(localStorage.getItem(`admin_cache_${activeSlug}_categories`) || '[]');
        if (Array.isArray(cachedCats) && cachedCats.length > 0) {
          setInternalCategoriesCount(cachedCats.length);
        }
      }
    } catch (e) { }

    if (token) {
      fetchCategories({ adminView: true, token, slug: activeSlug }).then(c => {
        if (Array.isArray(c)) setInternalCategoriesCount(c.length);
      }).catch(() => { });
    }
  }, [categories, token, settingsForm?.slug, restaurantInfo?.slug]);

  useEffect(() => {
    if (Array.isArray(combos) && combos.length > 0) {
      setInternalCombosCount(combos.length);
      return;
    }
    const activeSlug = settingsForm?.slug || restaurantInfo?.slug || '';
    try {
      if (activeSlug) {
        const cachedCombos = JSON.parse(localStorage.getItem(`admin_cache_${activeSlug}_combos`) || '[]');
        if (Array.isArray(cachedCombos) && cachedCombos.length > 0) {
          setInternalCombosCount(cachedCombos.length);
        }
      }
    } catch (e) { }
  }, [combos, settingsForm?.slug, restaurantInfo?.slug]);

  const dishesCount = Array.isArray(dishes) && dishes.length > 0 ? dishes.length : internalDishesCount;
  const categoriesCount = Array.isArray(categories) && categories.length > 0 ? categories.length : internalCategoriesCount;
  const combosCount = Array.isArray(combos) && combos.length > 0 ? combos.length : internalCombosCount;
  const tablesCount = Number(totalTablesCount || restaurantInfo?.total_tables || 0);
  const roomsCount = Number(restaurantInfo?.total_rooms ?? settingsForm?.total_rooms ?? 0);
  const screensCount = Number(restaurantInfo?.total_screens ?? settingsForm?.total_screens ?? (isCinema ? 1 : 0));
  const seatsCount = Number(restaurantInfo?.total_seats ?? settingsForm?.total_seats ?? 0);

  const primarySpaceCount = isHotel ? roomsCount : isCinema ? seatsCount : tablesCount;
  const primarySpaceMax = isHotel ? maxRooms : isCinema ? maxSeats : maxTables;
  const primarySpaceIcon = isHotel ? '🏨' : isCinema ? '🎬' : '🪑';
  const primarySpaceLabel = isHotel ? (terminology.spacePlural || 'Guest Rooms') : isCinema ? 'Auditorium Seats' : (terminology.spacePlural || 'Tables & Counters');

  // Auto-renew toggle handlers
  const handleConfirmCancelAutoRenew = async () => {
    setCancellingAutoRenew(true);
    setAutoRenewError('');
    try {
      const res = await cancelSubscription(token, 'Owner disabled auto-renew from dashboard');
      if (res && res.success) {
        setActionSuccessMsg('✓ Auto-renew has been turned off. Your current access continues until the end of this billing period.');
        setShowAutoRenewModal(false);
        await loadBillingData(true);
        if (onRefreshInfo) onRefreshInfo();
        setTimeout(() => setActionSuccessMsg(''), 5000);
      } else {
        setAutoRenewError(res?.error || res?.message || 'Failed to update auto-renew settings');
      }
    } catch (err) {
      setAutoRenewError(err.message || 'Failed to update auto-renew settings');
    } finally {
      setCancellingAutoRenew(false);
    }
  };

  const handleReactivateAutoRenew = async () => {
    setReactivatingAutoRenew(true);
    setErrorMsg('');
    try {
      const res = await reactivateSubscription(token);
      if (res && res.success) {
        setActionSuccessMsg('✓ Auto-renew has been reactivated successfully.');
        await loadBillingData(true);
        if (onRefreshInfo) onRefreshInfo();
        setTimeout(() => setActionSuccessMsg(''), 5000);
      }
    } catch (err) {
      if ((err.reauthorization_required || err.data?.reauthorization_required) && typeof onOpenBillingModal === 'function') {
        onOpenBillingModal(currentPlanTier);
      } else {
        setErrorMsg(err.message || 'Failed to reactivate auto-renew.');
      }
    } finally {
      setReactivatingAutoRenew(false);
    }
  };

  // Plan Upgrade / Change handler
  const handleInitiatePlanChange = async (targetPlan) => {
    if (!targetPlan) return;
    const targetKey = (targetPlan.key || '').toLowerCase();
    if (targetKey === currentPlanTier) return;
    if (isComplimentary) {
      setActionSuccessMsg('🛡️ Complimentary VIP access is managed by TouchQR Super Admin. Contact support to modify your tier.');
      return;
    }
    if (scheduledPlanKey && targetKey === scheduledPlanKey) {
      setActionSuccessMsg(`ℹ️ ${targetPlan.name} is already scheduled for your next billing cycle.`);
      return;
    }
    setChangingPlanKey(targetPlan.key);

    const openCheckoutModal = (planKey, cycle = plansBillingCycle, intent = '') => {
      try {
        sessionStorage.setItem('selected_billing_cycle', cycle);
        if (intent) sessionStorage.setItem('billing_intent', intent);
        else sessionStorage.removeItem('billing_intent');
      } catch {}
      if (typeof onOpenBillingModal === 'function') {
        onOpenBillingModal(planKey);
        return true;
      }
      if (typeof onUpgrade === 'function') {
        onUpgrade(planKey);
        return true;
      }
      return false;
    };

    try {
      // 1. Yearly one-time checkout OR no active mandate on file -> open Cashfree checkout modal directly
      if (plansBillingCycle === 'yearly') {
        if (openCheckoutModal(targetPlan.key, 'yearly', 'switch_to_yearly')) return;
      }
      if (!isMandateActive) {
        if (openCheckoutModal(targetPlan.key, plansBillingCycle, isOneTimePaid && plansBillingCycle === 'monthly' ? 'switch_to_autopay' : '')) return;
      }

      // 2. If mandate exists on Monthly, call server changePlan endpoint
      const res = await changePlan(targetPlan.key, token);
      if (res && res.success) {
        if (res.reauthorization_required) {
          setActionSuccessMsg(`✓ Plan upgrade to ${targetPlan.name} scheduled! Opening Cashfree to authorize new amount...`);
          await loadBillingData(true);
          if (onRefreshInfo) onRefreshInfo();
          openCheckoutModal(targetPlan.key, 'monthly', 'switch_to_autopay');
        } else {
          setActionSuccessMsg(`✓ Plan change to ${targetPlan.name} scheduled successfully!`);
          await loadBillingData(true);
          if (onRefreshInfo) onRefreshInfo();
          setTimeout(() => setActionSuccessMsg(''), 5000);
        }
      } else {
        // Fallback to Cashfree checkout modal
        if (!openCheckoutModal(targetPlan.key)) {
          const checkoutRes = await createCashfreeSubscription(targetPlan.key, token, window.location.href);
          if (checkoutRes?.auth_link) {
            window.location.href = checkoutRes.auth_link;
          }
        }
      }
    } catch (err) {
      console.warn('Plan change notice:', err);
      setErrorMsg(err?.message || 'Failed to initiate plan change. Please check your subscription status.');
    } finally {
      setChangingPlanKey(null);
    }
  };

  const formatReceiptCode = (invoice) => {
    const parsed = parseSafeDate(invoice?.paid_at || invoice?.created_at);
    const invYear = parsed ? parsed.getFullYear() : new Date().getFullYear();
    const invMonth = parsed ? parsed.getMonth() : new Date().getMonth();
    const fyStart = invMonth >= 3 ? invYear : invYear - 1;
    const fyLabel = `FY${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
    const seqNo = String(invoice?.id ?? '0').replace(/\D/g, '').padStart(4, '0');
    return `TQ-${fyLabel}-${seqNo}`;
  };

  // Dedicated clean payment receipt printing handler
  const handlePrintInvoice = (invoice) => {
    if (!invoice) return;
    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const parsedInvDate = parseSafeDate(invoice.paid_at || invoice.created_at);
    const safeInvCode = escapeHtml(formatReceiptCode(invoice));
    const safeInvId = escapeHtml(invoice.id);
    const rawPayRef = String(invoice.gateway_payment_id || '');
    const safePayRef = escapeHtml(rawPayRef);
    const derivedPayMethod = invoice.payment_method
      || (rawPayRef.startsWith('ren_') || rawPayRef.startsWith('yr_') ? 'Cashfree Online Payment' : 'AutoPay Mandate / Online UPI');
    const safePayMethod = escapeHtml(derivedPayMethod);
    const payTypeLow = String(invoice.payment_type || '').toLowerCase();
    const isYearlyCycle = payTypeLow.includes('yearly') || (!payTypeLow.includes('monthly') && String(invoice.billing_cycle || '').toLowerCase() === 'yearly');
    const safeCycleLabel = escapeHtml(isYearlyCycle ? 'Yearly' : 'Monthly');
    const invDate = escapeHtml(parsedInvDate?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) || 'Recent');
    const bizName = escapeHtml(restaurantInfo?.name || 'Business Partner');
    const bizPhone = escapeHtml(restaurantInfo?.phone || '');
    const bizGst = escapeHtml(restaurantInfo?.gstin_number || '');
    const rawAddrParts = String(restaurantInfo?.address || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const seenAddr = new Set();
    const dedupedAddr = [];
    for (const part of rawAddrParts) {
      const low = part.toLowerCase();
      if (!seenAddr.has(low)) {
        seenAddr.add(low);
        dedupedAddr.push(part);
      }
    }
    const bizAddress = escapeHtml(dedupedAddr.join(', '));
    const planName = escapeHtml(invoice.plan_name || (invoice.plan_key || currentPlanTier).toUpperCase());
    const formattedAmount = escapeHtml(formatPriceNumber(invoice.amount));
    const safeSym = escapeHtml(sym);

    const printWindow = window.open('', '_blank', 'width=700,height=800');
    if (!printWindow) {
      setErrorMsg('Popup blocked by browser. Please allow popups for this site to print the invoice.');
      return;
    }
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Payment Receipt ${safeInvCode} - TouchQR</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0F172A; margin: 0; padding: 28px 32px; font-size: 13px; line-height: 1.5; background: #FFFFFF; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #167A55; padding-bottom: 16px; margin-bottom: 22px; }
    .brand { font-size: 26px; font-weight: 900; color: #167A55; letter-spacing: -0.5px; }
    .subbrand { font-size: 12px; color: #475569; margin-top: 2px; font-weight: 600; }
    .brand-meta { font-size: 11px; color: #64748B; margin-top: 4px; }
    .invoice-title { text-align: right; }
    .invoice-title h2 { margin: 0; font-size: 20px; font-weight: 900; color: #0F172A; letter-spacing: 0.3px; }
    .invoice-title .badge { display: inline-block; background: #EAF4EE; color: #059669; border: 1px solid #A7F3D0; font-size: 11px; font-weight: 800; padding: 2px 10px; border-radius: 999px; margin-bottom: 5px; text-transform: uppercase; }
    .inv-num { font-size: 12px; color: #475569; font-weight: 700; margin-top: 2px; }
    .details-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 22px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 14px 18px; }
    .details-grid .detail-heading { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: #64748B; margin-bottom: 6px; font-weight: 800; }
    .table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
    .table th { background: #167A55; color: #FFFFFF; text-align: left; padding: 10px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
    .table td { padding: 13px 12px; border-bottom: 1px solid #E2E8F0; font-size: 13px; }
    .summary-box { margin-left: auto; width: 270px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 16px; margin-bottom: 28px; }
    .summary-row { display: flex; justify-content: space-between; font-size: 12.5px; color: #475569; padding: 3px 0; }
    .summary-total { display: flex; justify-content: space-between; font-size: 15px; font-weight: 900; color: #167A55; border-top: 1.5px solid #167A55; margin-top: 6px; padding-top: 8px; }
    .footer { text-align: center; margin-top: 36px; font-size: 11px; color: #64748B; border-top: 1px solid #E2E8F0; padding-top: 16px; line-height: 1.6; }
    @media print {
      body { padding: 16mm 14mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand"><span style="color:#0A7A22;">Touch</span><span style="color:#D97706;">QR</span></div>
      <div class="subbrand">Smart QR Ordering &amp; Operations Platform</div>
      <div class="brand-meta">touchqr.in &bull; support@touchqr.in</div>
    </div>
    <div class="invoice-title">
      <span class="badge">Paid</span>
      <h2>PAYMENT RECEIPT</h2>
      <div class="inv-num">${safeInvCode}</div>
    </div>
  </div>

  <div class="details-grid">
    <div>
      <span class="detail-heading">Billed To</span>
      <div style="font-weight: 800; font-size: 14px; color: #0F172A; margin-bottom: 2px;">${bizName}</div>
      ${bizPhone ? `<div>Ph: ${bizPhone}</div>` : ''}
      ${bizGst ? `<div>GSTIN: ${bizGst}</div>` : ''}
      ${bizAddress ? `<div style="color:#475569; margin-top:2px;">${bizAddress}</div>` : ''}
    </div>
    <div style="text-align: right;">
      <span class="detail-heading">Receipt Details</span>
      <div><strong>Date:</strong> ${invDate}</div>
      <div><strong>Ref ID:</strong> ${safePayRef || safeInvId}</div>
      <div><strong>Payment Method:</strong> ${safePayMethod}</div>
      <div><strong>Status:</strong> <span style="color:#059669; font-weight:800;">PAID</span></div>
    </div>
  </div>

  <table class="table">
    <thead>
      <tr>
        <th>Description</th>
        <th style="text-align: center; width: 110px;">Cycle</th>
        <th style="text-align: right; width: 120px;">Amount</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>
          <div style="font-weight: 700; color: #0F172A;">TouchQR ${planName} Subscription</div>
          <div style="font-size: 11px; color: #64748B; margin-top: 2px;">Cloud SaaS access for QR menus, POS billing, KDS, Waiter App and reports</div>
        </td>
        <td style="text-align: center; color: #475569; font-weight: 600;">${safeCycleLabel}</td>
        <td style="text-align: right; font-weight: 700;">${safeSym}${formattedAmount}</td>
      </tr>
    </tbody>
  </table>

  <div class="summary-box">
    <div class="summary-row">
      <span>Subtotal</span>
      <span>${safeSym}${formattedAmount}</span>
    </div>
    <div class="summary-row">
      <span>Balance Due</span>
      <span>${safeSym}0</span>
    </div>
    <div class="summary-total">
      <span>Total Paid</span>
      <span>${safeSym}${formattedAmount}</span>
    </div>
  </div>

  <div class="footer">
    <strong>Thank you for partnering with TouchQR.</strong><br/>
    This is a computer-generated subscription payment receipt (no signature required). For queries, contact support@touchqr.in
  </div>

  <script>
    window.focus();
    setTimeout(function() { window.print(); }, 250);
  </script>
</body>
</html>`;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };

  // Feature capability items list for "Included in your plan"
  const planFeaturesList = useMemo(() => {
    return [
      { name: 'Digital QR Code Menu', enabled: true, benefit: 'Browse items & photos on customer smartphones' },
      { name: 'Counter Quick POS & Instant Token Billing', enabled: Boolean(resolvedCaps?.counter_ordering_enabled), benefit: 'Cashier quick-billing, takeaway token generation (TK-01), and thermal bill printing' },
      { name: 'Direct Digital QR Ordering', enabled: Boolean(resolvedCaps?.direct_ordering_enabled), benefit: 'Customers place live orders directly from tables, rooms, or counters' },
      { name: 'Kitchen / Dispatch Display (KDS)', enabled: Boolean(resolvedCaps?.kds_enabled), benefit: 'Live preparation & packing screen with sound alerts' },
      { name: 'Bluetooth Thermal KOT & Receipt Printing', enabled: Boolean(resolvedCaps?.bluetooth_kot_enabled), benefit: 'Print 58mm/80mm tickets and final receipts' },
      ...(isHotel ? [{ name: 'Hotel Amenities & Toiletries Booking', enabled: Boolean(resolvedCaps?.amenities_booking_enabled), benefit: 'Guests can request room amenities, toiletries, and housekeeping' }] : []),
      ...(isCinema ? [
        { name: 'In-Seat Direct Delivery Ordering', enabled: Boolean(resolvedCaps?.direct_ordering_enabled && (resolvedCaps?.cinema_ordering_enabled || resolvedCaps?.seat_runner_dispatch_enabled)), benefit: 'Audi, row & seat QR codes for in-seat delivery' },
        { name: 'Movie Interval Express Rush Mode', enabled: Boolean(resolvedCaps?.direct_ordering_enabled && resolvedCaps?.interval_rush_mode_enabled), benefit: 'Prioritize fast-prep snacks and drinks during 10-minute intervals' },
        { name: 'In-Seat Runner Dispatch Terminal', enabled: Boolean(resolvedCaps?.direct_ordering_enabled && resolvedCaps?.seat_runner_dispatch_enabled), benefit: 'Dispatch usher and runner staff directly to auditorium seat rows' }
      ] : []),
      { name: 'Dual Printer Routing', enabled: Boolean(resolvedCaps?.dual_printer_enabled), benefit: 'Route kitchen tickets to kitchen and bills to counter' },
      { name: 'Sales Analytics & Heatmaps', enabled: true, benefit: 'Daily trends, revenue summaries, and peak hour matrix' },
      { name: 'CSV & Excel Report Export', enabled: Boolean(resolvedCaps?.analytics_export_enabled), benefit: 'Download RFC 4180 CSV & XLSX spreadsheets' },
      { name: '5% GST Tax Invoicing', enabled: Boolean(resolvedCaps?.gst_invoice_enabled), benefit: 'Automatic CGST/SGST tax calculation on orders' },
      { name: 'Google Reviews Smart Redirect', enabled: Boolean(resolvedCaps?.google_reviews_enabled), benefit: 'Direct happy customers to your Google Maps review page' },
      { name: 'AI Smart Review Highlights', enabled: Boolean(resolvedCaps?.ai_review_enabled), benefit: 'AI-generated review sentiments and badges' },
      { name: 'Item Modifiers & Add-ons', enabled: Boolean(resolvedCaps?.modifiers_enabled), benefit: 'Customizable toppings, crusts, and portion sizes' },
      { name: isCinema ? 'Call Staff / Seat Usher Assistance' : 'One-Click Call Staff Button', enabled: Boolean(resolvedCaps?.seat_assistance_enabled), benefit: isCinema ? 'Optional customer-to-usher assistance button at cinema seats' : 'Allow guests to summon waiter or room attendant directly' },
      { name: 'Watermark Removal (White-Label)', enabled: Boolean(resolvedCaps?.watermark_removal_enabled), benefit: 'Remove TouchQR branding from customer menu footer' },
      { name: 'GPS Presence Verification', enabled: Boolean(resolvedCaps?.presence_verification_enabled), benefit: 'Verify customer is physically at outlet before ordering' }
    ];
  }, [resolvedCaps, isHotel, isCinema]);

  // Master Plans Catalog dynamically filtered to current tenant's industry & normalized for both API + fallback shapes
  const masterPlans = useMemo(() => {
    const normalizePlanEntry = (p) => {
      const k = String(p.key || '').toLowerCase();
      const feats = p.features || {};
      const isEnterprise = k.includes('enterprise');
      const isBasic = k === 'basic' || k.endsWith('_basic') || k.endsWith('basic');
      const whatsappEnabled = p.whatsapp_ordering_enabled ?? p.whatsapp_enabled ?? feats.whatsapp_ordering_enabled ?? feats.whatsapp_enabled ?? feats.whatsapp_ordering ?? !isBasic;
      const counterEnabled = p.counter_ordering_enabled ?? feats.counter_ordering_enabled ?? feats.counter_ordering ?? !isBasic;
      const directEnabled = p.direct_ordering_enabled ?? feats.direct_ordering_enabled ?? feats.direct_ordering ?? isEnterprise;
      const kdsEnabled = p.kds_enabled ?? feats.kds_enabled ?? feats.kds ?? !isBasic;
      const amenitiesEnabled = p.amenities_booking_enabled ?? feats.amenities_booking_enabled ?? feats.amenities_booking ?? (isHotel ? true : directEnabled);
      const intervalRushEnabled = p.interval_rush_mode_enabled ?? feats.interval_rush_mode_enabled ?? feats.interval_rush_mode ?? !isBasic;
      const runnerDispatchEnabled = p.seat_runner_dispatch_enabled ?? feats.seat_runner_dispatch_enabled ?? feats.seat_runner_dispatch ?? directEnabled;
      const seatAssistanceEnabled = p.seat_assistance_enabled ?? feats.seat_assistance_enabled ?? (!isCinema && !k.startsWith('cinema_'));
      return {
        ...p,
        max_tables: p.max_tables ?? p.maxTables ?? 9999,
        max_combos: p.max_combos ?? p.maxCombos ?? (isBasic ? 3 : 10),
        max_rooms: p.max_rooms ?? p.maxRooms ?? 9999,
        max_screens: p.max_screens ?? p.maxScreens ?? 9999,
        max_seats: p.max_seats ?? p.maxSeats ?? 9999,
        whatsapp_ordering_enabled: Boolean(whatsappEnabled),
        whatsapp_enabled: Boolean(whatsappEnabled),
        counter_ordering_enabled: Boolean(counterEnabled),
        direct_ordering_enabled: Boolean(directEnabled),
        kds_enabled: Boolean(kdsEnabled),
        amenities_booking_enabled: Boolean(amenitiesEnabled),
        interval_rush_mode_enabled: Boolean(intervalRushEnabled),
        seat_runner_dispatch_enabled: Boolean(runnerDispatchEnabled),
        seat_assistance_enabled: Boolean(seatAssistanceEnabled),
        waiter_app_enabled: Boolean(p.waiter_app_enabled ?? feats.waiter_app_enabled ?? false),
        dual_printer_enabled: Boolean(p.dual_printer_enabled ?? feats.dual_printer_enabled ?? isEnterprise),
        bluetooth_kot_enabled: Boolean(p.bluetooth_kot_enabled ?? feats.bluetooth_kot_enabled ?? !isBasic),
        gst_invoice_enabled: Boolean(p.gst_invoice_enabled ?? feats.gst_invoice_enabled ?? true),
        watermark_removal_enabled: Boolean(p.watermark_removal_enabled ?? feats.watermark_removal_enabled ?? false)
      };
    };
    const raw = (plansCatalog.length > 0 ? plansCatalog : Object.values(SAAS_PLANS)).map(normalizePlanEntry);
    const filtered = raw.filter(p => (p.industry || 'restaurant').toLowerCase() === targetIndustry || p.key.startsWith(targetIndustry));
    return filtered.length > 0 ? filtered : raw.filter(p => ['basic', 'pro', 'enterprise'].includes(p.key));
  }, [plansCatalog, targetIndustry]);

  return (
    <div className="billing-view-root" style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
      padding: '0 0 40px 0',
      width: '100%',
      maxWidth: '1440px',
      margin: '0 auto',
      boxSizing: 'border-box',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      <style>{`
        @keyframes billingTabEnter {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes billingModalBackdrop {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes billingModalPop {
          from {
            opacity: 0;
            transform: translateY(10px) scale(0.965);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        @keyframes billingStatusPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.35); }
          50% { box-shadow: 0 0 0 6px rgba(16, 185, 129, 0); }
        }
        @keyframes billingHeroShimmer {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }
        .billing-tab-panel {
          animation: billingTabEnter 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .billing-tab-panel > div > * {
          animation: billingTabEnter 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .billing-tab-panel > div > *:nth-child(1) { animation-delay: 0ms; }
        .billing-tab-panel > div > *:nth-child(2) { animation-delay: 45ms; }
        .billing-tab-panel > div > *:nth-child(3) { animation-delay: 90ms; }
        .billing-tab-panel > div > *:nth-child(4) { animation-delay: 135ms; }
        .billing-hero-accent {
          background-size: 200% 200%;
          animation: billingHeroShimmer 6s ease-in-out infinite;
        }
        .billing-view-root button:not(:disabled) {
          transition: transform 0.15s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease, background-color 0.18s ease, border-color 0.18s ease, opacity 0.18s ease;
        }
        .billing-view-root button:not(:disabled):active {
          transform: scale(0.97);
        }
        .billing-view-root tbody tr {
          transition: background-color 0.15s ease;
        }
        .billing-view-root tbody tr:hover {
          background-color: #F8FAFC;
        }
        .billing-modal-backdrop {
          animation: billingModalBackdrop 0.18s ease-out both;
        }
        .billing-modal-card {
          animation: billingModalPop 0.24s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .billing-status-dot-pulse {
          display: inline-block;
          width: 7px;
          height: 7px;
          border-radius: 999px;
          background: currentColor;
          animation: billingStatusPulse 2.2s ease-in-out infinite;
        }
        .billing-nav-tab-btn {
          transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
        }
        .billing-nav-tab-btn:not(.is-active):hover {
          border-color: #167A55 !important;
          color: #167A55 !important;
          transform: translateY(-1px);
        }
        .billing-nav-tab-btn:active {
          transform: scale(0.97);
        }
        .billing-nav-tab-btn.is-active {
          color: #FFFFFF !important;
          box-shadow: 0 4px 12px rgba(6, 78, 59, 0.22);
        }
        .plan-card-item {
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.22s ease, border-color 0.22s ease;
        }
        .plan-card-item:hover {
          transform: translateY(-4px);
          box-shadow: 0 12px 24px rgba(6, 78, 59, 0.08) !important;
        }
        @media (prefers-reduced-motion: reduce) {
          .billing-tab-panel,
          .billing-tab-panel > div > *,
          .billing-hero-accent,
          .billing-modal-backdrop,
          .billing-modal-card,
          .billing-status-dot-pulse {
            animation: none !important;
          }
          .billing-view-root button,
          .billing-nav-tab-btn,
          .plan-card-item {
            transition: none !important;
          }
        }
        @media (max-width: 900px) {
          .billing-main-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
          .billing-desktop-table {
            display: none !important;
          }
          .billing-mobile-cards {
            display: flex !important;
          }
          .plans-grid-container {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }
        }
        @media (max-width: 640px) {
          .plans-grid-container {
            grid-template-columns: minmax(0, 1fr) !important;
          }
          .billing-hero-price-box {
            width: 100%;
            text-align: left !important;
            box-sizing: border-box;
          }
          .billing-modal-card {
            padding: 18px !important;
          }
          .billing-modal-actions > button {
            flex: 1 1 120px;
            justify-content: center;
          }
        }
        @media (min-width: 901px) {
          .billing-desktop-table {
            display: block !important;
          }
          .billing-mobile-cards {
            display: none !important;
          }
          .plans-grid-container {
            grid-template-columns: repeat(3, 1fr) !important;
          }
        }
      `}</style>

      {/* =========================================================================
          1. PAGE HEADER (Breadcrumb + Title + Live Status Badge)
         ========================================================================= */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1px solid #E6E8EB',
        padding: '16px 20px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '14px'
      }}>
        {/* Left: Breadcrumb + Title */}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.68rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '2px' }}>
            <span>Settings</span>
            <span>/</span>
            <span style={{ color: '#167A55' }}>Billing & Subscription</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 style={{
              fontSize: '1.24rem',
              fontWeight: 900,
              color: '#0F172A',
              margin: 0,
              letterSpacing: '-0.02em',
              lineHeight: 1.2
            }}>
              Billing & Subscription
            </h1>
          </div>
          <p style={{ fontSize: '0.76rem', color: '#64748B', margin: '2px 0 0 0' }}>
            Manage your TouchQR plan, subscription, payments and invoices.
          </p>
        </div>

        {/* Right: Status Badge & Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Status Badge */}
          <div style={{
            background: statusConfig.bg,
            color: statusConfig.color,
            border: `1px solid ${statusConfig.border}`,
            borderRadius: '12px',
            padding: '6px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.76rem',
            fontWeight: 800
          }}>
            <span className="billing-status-dot-pulse" aria-hidden="true" />
            <span>{statusConfig.label}</span>
          </div>

          {/* Refresh Action */}
          <button
            type="button"
            onClick={() => loadBillingData(true)}
            disabled={refreshing || loading}
            title="Refresh billing status"
            style={{
              height: '36px',
              padding: '0 12px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              background: '#FFFFFF',
              color: '#475569',
              fontSize: '0.74rem',
              fontWeight: 700,
              cursor: (refreshing || loading) ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
            }}
          >
            <RefreshCw size={13} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>{refreshing ? 'Updating...' : 'Refresh'}</span>
          </button>

          {/* Need Help CTA */}
          <button
            type="button"
            onClick={() => onNavigate ? onNavigate('support') : (sanitizedSupportPhone.length >= 10 ? window.open(`https://wa.me/${sanitizedSupportPhone}`, '_blank', 'noopener,noreferrer') : (window.location.href = '/contact'))}
            style={{
              height: '36px',
              padding: '0 14px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              background: '#F6F7F8',
              color: '#0F172A',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <HelpCircle size={14} color="#167A55" />
            <span>Need Help?</span>
          </button>
        </div>
      </div>

      {/* Action Success Toast */}
      {actionSuccessMsg && (
        <div style={{
          background: '#EAF4EE',
          border: '1px solid #A7F3D0',
          borderRadius: '12px',
          padding: '12px 16px',
          color: '#167A55',
          fontSize: '0.78rem',
          fontWeight: 800,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <CheckCircle2 size={16} color="#059669" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* Error Message Toast */}
      {errorMsg && (
        <div style={{
          background: '#FEE2E2',
          border: '1px solid #FCA5A5',
          borderRadius: '12px',
          padding: '12px 16px',
          color: '#DC2626',
          fontSize: '0.78rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => loadBillingData(true)}
            style={{
              background: '#FFFFFF',
              border: '1px solid #FCA5A5',
              borderRadius: '6px',
              padding: '3px 8px',
              color: '#DC2626',
              fontSize: '0.70rem',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* =========================================================================
          2. BILLING INTERNAL NAVIGATION (Overview, Plans, Payment History, Invoices)
         ========================================================================= */}
      <div style={{
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1px solid #E6E8EB',
        padding: '8px 12px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        overflowX: 'auto',
        scrollbarWidth: 'none'
      }}>
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'plans', label: 'Plans' },
          { id: 'invoices', label: invoicesList.length > 0 ? `Payments & Invoices (${invoicesList.length})` : 'Payments & Invoices' },
          { id: 'details', label: 'Billing Details' }
        ].map(tab => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`billing-nav-tab-btn ${active ? 'is-active' : ''}`}
              style={{
                padding: '8px 16px',
                borderRadius: '10px',
                fontSize: '0.76rem',
                fontWeight: active ? 800 : 600,
                border: active ? '1.5px solid #167A55' : '1px solid #E2E8F0',
                background: active ? '#167A55' : '#FFFFFF',
                color: active ? '#FFFFFF' : '#475569',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* =========================================================================
          3. TAB CONTENT (animated per tab switch)
         ========================================================================= */}
      <div key={activeTab} className="billing-tab-panel" style={{ width: '100%' }}>
      {activeTab === 'overview' && (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
          width: '100%',
          boxSizing: 'border-box'
        }}>
          {/* 1. HERO ACTIVE SUBSCRIPTION CARD */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            border: '1.5px solid #E6E8EB',
            padding: '24px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.03)',
            position: 'relative',
            overflow: 'hidden'
          }}>
            {/* Top Accent Gradient Bar */}
            <div className="billing-hero-accent" style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: '4px',
              background: isComplimentary
                ? 'linear-gradient(90deg, #7E22CE 0%, #D4AF37 100%)'
                : 'linear-gradient(90deg, #167A55 0%, #10B981 100%)'
            }} />

            {/* Top Row: Plan Name, Badge, Price */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: '16px',
              marginBottom: '20px'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 900,
                    color: currentPlanTier.includes('enterprise') ? '#7E22CE' : (currentPlanTier.includes('basic') ? '#0284C7' : '#B45309'),
                    background: currentPlanTier.includes('enterprise') ? '#FAF5FF' : (currentPlanTier.includes('basic') ? '#F0F9FF' : '#FEF3C7'),
                    border: `1px solid ${currentPlanTier.includes('enterprise') ? '#E9D5FF' : (currentPlanTier.includes('basic') ? '#BAE6FD' : '#FDE68A')}`,
                    padding: '3px 10px',
                    borderRadius: '20px',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em'
                  }}>
                    {currentPlanTier.includes('enterprise') ? '🚀 ENTERPRISE' : currentPlanTier.includes('basic') ? '⚡ BASIC STARTER' : '👑 PRO LUXURY'}
                  </span>
                  <div style={{
                    background: statusConfig.bg,
                    color: statusConfig.color,
                    border: `1px solid ${statusConfig.border}`,
                    borderRadius: '20px',
                    padding: '3px 10px',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}>
                    <statusConfig.icon size={13} />
                    <span>● {statusConfig.label}</span>
                  </div>
                </div>

                <h2 style={{ fontSize: '1.65rem', fontWeight: 900, color: '#0F172A', margin: '0 0 6px 0', letterSpacing: '-0.02em' }}>
                  {subData?.plan_name || getPlanDetails(currentPlanTier)?.name || 'SaaS Subscription Plan'}
                </h2>
                <p style={{ fontSize: '0.80rem', color: '#64748B', margin: 0 }}>
                  {isComplimentary
                    ? (isLifetimeVip ? 'Permanent complimentary SaaS access sponsored by TouchQR platform.' : `Complimentary platform access granted until ${formattedRenewalDate}.`)
                    : `${statusConfig.desc}`}
                </p>
              </div>

              {/* Price Display */}
              <div className="billing-hero-price-box" style={{ textAlign: 'right', background: '#F8FAFC', padding: '12px 18px', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: '1.75rem', fontWeight: 900, color: '#167A55', lineHeight: 1 }}>
                  {isComplimentary ? `${sym}0` : `${sym}${formatPriceNumber(isYearlyPlan ? Number(subData?.subscription?.amount || ((!hasCustomDeal && Number(masterPlans.find(p => (p.key || '').toLowerCase() === currentPlanTier)?.yearly_price) > 0) ? Number(masterPlans.find(p => (p.key || '').toLowerCase() === currentPlanTier).yearly_price) : currentPlanPrice * 10)) : currentPlanPrice)}`}
                  {!isComplimentary && <span style={{ fontSize: '0.80rem', fontWeight: 600, color: '#64748B' }}> {isYearlyPlan ? '/ year' : '/ month'}</span>}
                </div>
                <span style={{ fontSize: '0.70rem', color: isComplimentary ? '#7E22CE' : (hasCustomDeal ? '#059669' : '#64748B'), display: 'block', marginTop: '4px', fontWeight: (isComplimentary || hasCustomDeal) ? 800 : 600 }}>
                  {isComplimentary ? '🛡️ Super Admin Sponsored' : (hasCustomDeal ? '🎛️ Custom Deal Active' : 'All-Inclusive (Tax Invoice Included)')}
                </span>
              </div>
            </div>

            {/* Middle Strip: Metadata Grid */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '12px',
              background: '#F6F7F8',
              borderRadius: '12px',
              padding: '14px 16px',
              border: '1px solid #E6E8EB',
              marginBottom: '20px'
            }}>
              <div>
                <span style={{ fontSize: '0.66rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {isComplimentary ? 'Access Valid Until' : 'Next Renewal / Period'}
                </span>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F172A', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Calendar size={14} color="#167A55" />
                  <span>{isComplimentary ? (isLifetimeVip ? '👑 Lifetime Access' : formattedRenewalDate) : formattedRenewalDate}</span>
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.66rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Billing Frequency
                </span>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F172A', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={14} color="#167A55" />
                  <span>{isComplimentary ? 'Complimentary Access' : isYearlyPlan ? 'Yearly (One-Time)' : isOneTimePaid ? 'Monthly (One-Time)' : 'Monthly Recurring'}</span>
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.66rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Auto-Renewal Mandate
                </span>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: isComplimentary ? '#64748B' : (isOneTimePaid ? '#059669' : (autoRenewEnabled ? '#059669' : (isMandateActive ? '#DC2626' : '#D97706'))), marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <RefreshCw size={14} />
                  <span>
                    {isComplimentary
                      ? 'N/A (Sponsored)'
                      : (loading && !subData)
                        ? 'Checking...'
                        : isOneTimePaid
                          ? 'One-Time Paid (No Auto-Debit)'
                          : !isMandateActive
                            ? 'Not Activated'
                            : autoRenewEnabled
                              ? 'Active (AutoPay)'
                              : 'Paused (Manual)'}
                  </span>
                </div>
              </div>

              <div>
                <span style={{ fontSize: '0.66rem', color: '#64748B', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Last Payment
                </span>
                <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0F172A', marginTop: '3px' }}>
                  {billingSummary?.last_payment_amount != null
                    ? `${sym}${formatPriceNumber(billingSummary.last_payment_amount)} • ${parseSafeDate(billingSummary.last_payment_date)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) || 'Recent'}`
                    : 'No paid invoice yet'}
                </div>
              </div>
            </div>

            {scheduledPlanKey && scheduledPlanKey !== currentPlanTier && (
              <div style={{
                background: '#EFF6FF',
                border: '1px solid #BFDBFE',
                color: '#1E40AF',
                borderRadius: '10px',
                padding: '10px 14px',
                marginBottom: '16px',
                fontSize: '0.78rem',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <Clock size={15} style={{ flexShrink: 0 }} />
                <span>
                  Scheduled Plan Change: Switching to{' '}
                  <strong>{masterPlans.find(p => p.key.toLowerCase() === scheduledPlanKey)?.name || scheduledPlanInfo?.name || scheduledPlanKey.toUpperCase()}</strong> on{' '}
                  <strong>{scheduledPlanEffectiveDate ? scheduledPlanEffectiveDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : formattedRenewalDate}</strong>.
                </span>
              </div>
            )}

            {/* Actions Bar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setActiveTab('plans')}
                  style={{
                    padding: '10px 20px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#167A55',
                    color: '#FFFFFF',
                    fontSize: '0.80rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: '0 2px 8px rgba(6, 78, 59, 0.25)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Sparkles size={15} />
                  <span>{currentPlanTier === 'enterprise' && isLifetimeVip ? 'Explore All Plans & Features' : 'Upgrade / Change Plan'}</span>
                </button>

                {autoRenewEnabled && !isComplimentary && (
                  <button
                    type="button"
                    onClick={() => { setAutoRenewError(''); setShowAutoRenewModal(true); }}
                    style={{
                      padding: '10px 16px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#475569',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    Manage Auto-Renew
                  </button>
                )}

                {!autoRenewEnabled && !isComplimentary && subData?.cancel_requested_at && rawStatus !== 'cancelled' && rawStatus !== 'expired' && (
                  <button
                    type="button"
                    disabled={reactivatingAutoRenew}
                    onClick={handleReactivateAutoRenew}
                    style={{
                      padding: '10px 16px',
                      borderRadius: '10px',
                      border: '1.5px solid #059669',
                      background: '#EAF4EE',
                      color: '#065F46',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: reactivatingAutoRenew ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {reactivatingAutoRenew ? 'Reactivating...' : 'Resume Auto-Renew'}
                  </button>
                )}

                {!isMandateActive && !isOneTimePaid && !isComplimentary && typeof onOpenBillingModal === 'function' && (
                  <button
                    type="button"
                    onClick={() => onOpenBillingModal(currentPlanTier)}
                    style={{
                      padding: '10px 16px',
                      borderRadius: '10px',
                      border: '1.5px solid #0284C7',
                      background: '#F0F9FF',
                      color: '#0369A1',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {resolvedMandateStatus === 'bank_approval_pending' ? 'Verify Mandate Status' : 'Authorize AutoPay'}
                  </button>
                )}

                {isYearlyPlan && !isComplimentary && typeof onOpenBillingModal === 'function' && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('selected_billing_cycle', 'monthly');
                        sessionStorage.setItem('billing_intent', 'switch_to_autopay');
                      } catch {}
                      onOpenBillingModal(currentPlanTier);
                    }}
                    style={{
                      padding: '10px 16px',
                      borderRadius: '10px',
                      border: '1.5px solid #0284C7',
                      background: '#F0F9FF',
                      color: '#0369A1',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Switch to Monthly AutoPay
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate ? onNavigate('support') : (sanitizedSupportPhone.length >= 10 ? window.open(`https://wa.me/${sanitizedSupportPhone}`, '_blank', 'noopener,noreferrer') : (window.location.href = '/contact'))}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  color: '#64748B',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <HelpCircle size={14} color="#167A55" />
                <span>Billing Help & FAQs</span>
              </button>
            </div>
          </div>

          {/* 2. COMPACT EXPANDABLE PLAN CAPACITY & FEATURES */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '14px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <TrendingUp size={17} color="#167A55" />
              <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A' }}>
                Plan Usage &amp; Included Features
              </span>
              <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                ({dishes.length} items • {categories.length} categories • {totalTablesCount} {isHotel ? 'rooms' : isCinema ? 'seats' : 'tables'})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowUsageDetails((v) => !v)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#F6F7F8',
                color: '#167A55',
                fontSize: '0.74rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {showUsageDetails ? 'Hide Details' : 'View Details'}
            </button>
          </div>

          {showUsageDetails && (
          <>
          {/* 2. PLAN CAPACITY & USAGE (CLEAN 4-METRIC STRIP) */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={18} color="#167A55" />
                <h3 style={{ fontSize: '0.98rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                  Plan Capacity & Usage
                </h3>
              </div>
              <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                Active Limits for {currentPlanTier.toUpperCase()}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              {/* Dishes */}
              <div style={{ background: '#F6F7F8', borderRadius: '12px', padding: '14px 16px', border: '1px solid #E6E8EB' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 700, color: '#0F172A' }}>🍽️ Menu Dishes</span>
                  <strong style={{ color: '#167A55' }}>{dishesCount} / {maxDishes >= 9999 ? 'Unlimited' : maxDishes}</strong>
                </div>
                <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{
                    width: maxDishes >= 9999
                      ? (dishesCount > 0 ? `${Math.min(30, Math.max(8, Math.round(dishesCount * 0.5)))}%` : '0%')
                      : `${Math.min(100, Math.round((dishesCount / maxDishes) * 100))}%`,
                    height: '100%',
                    background: '#167A55',
                    borderRadius: '3px'
                  }} />
                </div>
              </div>

              {/* Categories */}
              <div style={{ background: '#F6F7F8', borderRadius: '12px', padding: '14px 16px', border: '1px solid #E6E8EB' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 700, color: '#171A1F' }}>📂 Categories</span>
                  <strong style={{ color: '#167A55' }}>{categoriesCount} / {maxCategories >= 9999 ? 'Unlimited' : maxCategories}</strong>
                </div>
                <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{
                    width: maxCategories >= 9999
                      ? (categoriesCount > 0 ? `${Math.min(30, Math.max(8, Math.round(categoriesCount * 0.8)))}%` : '0%')
                      : `${Math.min(100, Math.round((categoriesCount / maxCategories) * 100))}%`,
                    height: '100%',
                    background: '#167A55',
                    borderRadius: '3px'
                  }} />
                </div>
              </div>

              {/* Combos */}
              <div style={{ background: '#F6F7F8', borderRadius: '12px', padding: '14px 16px', border: '1px solid #E6E8EB' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 700, color: '#171A1F' }}>🍱 Combos & Deals</span>
                  <strong style={{ color: combosCount >= maxCombos && maxCombos < 9999 ? '#DC2626' : '#167A55' }}>
                    {combosCount} / {maxCombos >= 9999 ? 'Unlimited' : maxCombos}
                  </strong>
                </div>
                <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{
                    width: maxCombos >= 9999
                      ? (combosCount > 0 ? `${Math.min(30, Math.max(8, Math.round(combosCount * 4)))}%` : '0%')
                      : `${Math.min(100, Math.round((combosCount / maxCombos) * 100))}%`,
                    height: '100%',
                    background: combosCount >= maxCombos && maxCombos < 9999 ? '#DC2626' : '#167A55',
                    borderRadius: '3px'
                  }} />
                </div>
              </div>

              {/* Spaces / Tables / Rooms / Screens & Seats */}
              {isCinema && (
                <div style={{ background: '#F6F7F8', borderRadius: '12px', padding: '14px 16px', border: '1px solid #E6E8EB' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '6px' }}>
                    <span style={{ fontWeight: 700, color: '#171A1F' }}>🎬 Audi Screens</span>
                    <strong style={{ color: '#167A55' }}>{screensCount} / {maxScreens >= 9999 ? 'Unlimited' : maxScreens}</strong>
                  </div>
                  <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{
                      width: maxScreens >= 9999
                        ? (screensCount > 0 ? `${Math.min(30, Math.max(12, Math.round(screensCount * 5)))}%` : '0%')
                        : `${Math.min(100, Math.round((screensCount / Math.max(1, maxScreens)) * 100))}%`,
                      height: '100%',
                      background: '#167A55',
                      borderRadius: '3px'
                    }} />
                  </div>
                </div>
              )}
              <div style={{ background: '#F6F7F8', borderRadius: '12px', padding: '14px 16px', border: '1px solid #E6E8EB' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginBottom: '6px' }}>
                  <span style={{ fontWeight: 700, color: '#171A1F' }}>{primarySpaceIcon} {primarySpaceLabel}</span>
                  <strong style={{ color: '#167A55' }}>{primarySpaceCount} / {primarySpaceMax >= 9999 ? 'Unlimited' : primarySpaceMax}</strong>
                </div>
                <div style={{ width: '100%', height: '6px', background: '#E2E8F0', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{
                    width: primarySpaceMax >= 9999
                      ? (primarySpaceCount > 0 ? `${Math.min(30, Math.max(8, Math.round(primarySpaceCount * 1.5)))}%` : '0%')
                      : `${Math.min(100, Math.round((primarySpaceCount / primarySpaceMax) * 100))}%`,
                    height: '100%',
                    background: '#167A55',
                    borderRadius: '3px'
                  }} />
                </div>
              </div>
            </div>
          </div>

          {/* 3. WHAT'S INCLUDED (COMPACT COLLAPSIBLE ACCORDION) */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              marginBottom: showAllFeatures ? '16px' : 0
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={18} color="#167A55" />
                <h3 style={{ fontSize: '0.98rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                  Included in Your Plan
                </h3>
                <span style={{ fontSize: '0.70rem', color: '#167A55', background: '#EAF4EE', padding: '2px 8px', borderRadius: '12px', fontWeight: 800 }}>
                  {planFeaturesList.filter(f => f.enabled).length} Features Active
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowAllFeatures(!showAllFeatures)}
                style={{
                  background: '#F6F7F8',
                  border: '1px solid #CBD5E1',
                  borderRadius: '8px',
                  padding: '5px 12px',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  color: '#0F172A',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>{showAllFeatures ? 'Hide Feature Details ▲' : 'View All Features ▼'}</span>
              </button>
            </div>

            {/* When Collapsed: Quick Highlights Chips */}
            {!showAllFeatures && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
                {planFeaturesList.filter(f => f.enabled).slice(0, 5).map((f, i) => (
                  <span key={i} style={{
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: '#167A55',
                    background: '#EAF4EE',
                    border: '1px solid #A7F3D0',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}>
                    <Check size={12} strokeWidth={2.5} />
                    <span>{f.name}</span>
                  </span>
                ))}
                {Math.max(0, planFeaturesList.filter(f => f.enabled).length - 5) > 0 && (
                  <span style={{ fontSize: '0.72rem', color: '#64748B', alignSelf: 'center', paddingLeft: '4px' }}>
                    +{Math.max(0, planFeaturesList.filter(f => f.enabled).length - 5)} more features enabled
                  </span>
                )}
              </div>
            )}

            {/* When Expanded: Full Grid */}
            {showAllFeatures && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '10px' }}>
                {planFeaturesList.map((f, i) => (
                  <div
                    key={i}
                    style={{
                      background: f.enabled ? '#F6F7F8' : '#FFFFFF',
                      borderRadius: '10px',
                      padding: '10px 12px',
                      border: f.enabled ? '1px solid #E6E8EB' : '1px dashed #CBD5E1',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      opacity: f.enabled ? 1 : 0.6
                    }}
                  >
                    <div style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '6px',
                      background: f.enabled ? '#EAF4EE' : '#F1F5F9',
                      color: f.enabled ? '#059669' : '#94A3B8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '1px'
                    }}>
                      {f.enabled ? <Check size={12} strokeWidth={2.5} /> : <Lock size={11} />}
                    </div>
                    <div>
                      <div style={{ fontSize: '0.78rem', fontWeight: 800, color: f.enabled ? '#0F172A' : '#64748B' }}>
                        {f.name}
                      </div>
                      <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginTop: '2px', lineHeight: 1.3 }}>
                        {f.benefit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </>
          )}

          {/* 4. RECENT INVOICES & RECEIPTS EMBEDDED DIRECTLY */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            border: '1px solid #E6E8EB',
            padding: '20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={18} color="#167A55" />
                <h3 style={{ fontSize: '0.98rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                  Recent Invoices & Receipts
                </h3>
              </div>
              {(() => {
                const recentDocs = invoicesList.length > 0
                  ? invoicesList
                  : paymentsList.filter(p => String(p.status || '').toUpperCase() === 'SUCCESS' && Number(p.amount || 0) > 0 && p.payment_type !== 'authorization');
                return recentDocs.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('invoices')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#167A55',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <span>View all ({recentDocs.length})</span>
                    <ArrowRight size={13} />
                  </button>
                ) : null;
              })()}
            </div>

            {(() => {
              const recentDocs = invoicesList.length > 0
                ? invoicesList
                : paymentsList.filter(p => String(p.status || '').toUpperCase() === 'SUCCESS' && Number(p.amount || 0) > 0 && p.payment_type !== 'authorization');
              if (recentDocs.length === 0) {
                return (
                  <div style={{ padding: '24px 16px', textAlign: 'center', background: '#F6F7F8', borderRadius: '12px', border: '1px solid #E6E8EB' }}>
                    <p style={{ fontSize: '0.78rem', color: '#64748B', margin: 0 }}>
                      {isComplimentary
                        ? '🛡️ This account currently has Complimentary VIP access granted by the platform. No invoices or charges are pending.'
                        : 'No payment invoices generated yet. Your receipt will appear here upon completion of your billing cycle.'}
                    </p>
                  </div>
                );
              }
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {recentDocs.slice(0, 3).map(doc => {
                    const payDate = parseSafeDate(doc.issued_at || doc.paid_at || doc.created_at);
                    const isStructuredInv = Boolean(doc.invoice_number);
                    const amtVal = doc.total_amount ?? doc.amount ?? 0;
                    return (
                      <div
                        key={doc.id}
                        style={{
                          background: '#F6F7F8',
                          borderRadius: '12px',
                          border: '1px solid #E6E8EB',
                          padding: '12px 16px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <FileText size={16} />
                          </div>
                          <div>
                            <strong style={{ fontSize: '0.82rem', color: '#0F172A' }}>
                              {isStructuredInv ? `Receipt ${doc.receipt_number || doc.invoice_number}` : `Payment Receipt ${formatReceiptCode(doc)}`}
                            </strong>
                            <div style={{ fontSize: '0.70rem', color: '#64748B' }}>
                              {payDate ? payDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'} • {sym}{formatPriceNumber(amtVal)}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => isStructuredInv
                            ? openDocumentPreview(doc, 'PAYMENT_RECEIPT')
                            : openDocumentPreview(doc, 'PAYMENT_RECEIPT')}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '8px',
                            border: '1px solid #E2E8F0',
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
                          <Printer size={13} />
                          <span>Print / View</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {activeTab === 'plans' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Header Note + Monthly/Yearly Toggle */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E6E8EB',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
            <div>
              <h2 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                Choose the Right TouchQR Plan for Your Business
              </h2>
              <span style={{ fontSize: '0.74rem', color: '#64748B' }}>
                Monthly via Cashfree UPI AutoPay • Yearly via One-Time Payment (12 months validity, no auto-debit).
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '999px', border: '1px solid #CBD5E1' }}>
                <button
                  type="button"
                  onClick={() => setPlansBillingCycle('monthly')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '999px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    background: plansBillingCycle === 'monthly' ? '#167A55' : 'transparent',
                    color: plansBillingCycle === 'monthly' ? '#FFFFFF' : '#475569'
                  }}
                >
                  Monthly (AutoPay)
                </button>
                <button
                  type="button"
                  onClick={() => setPlansBillingCycle('yearly')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '999px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    background: plansBillingCycle === 'yearly' ? '#167A55' : 'transparent',
                    color: plansBillingCycle === 'yearly' ? '#FFFFFF' : '#167A55'
                  }}
                >
                  Yearly · 12 MO · SAVE
                </button>
              </div>
              <span style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 800, background: '#EAF4EE', padding: '4px 9px', borderRadius: '6px', border: '1px solid #A7F3D0' }}>
                🔒 Secure Cashfree Billing
              </span>
            </div>
          </div>

          {hasCustomDeal && (
            <div style={{
              background: '#FEF3C7',
              border: '1px solid #FDE68A',
              color: '#92400E',
              borderRadius: '12px',
              padding: '12px 16px',
              fontSize: '0.78rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <span>
                🎛️ <strong>Custom Deal Active ({sym}{formatPriceNumber(customPlanPriceVal)}/mo):</strong> Upgrading or downgrading to another standard plan will automatically reset your custom price & feature overrides to standard plan defaults.
              </span>
              <a
                href={sanitizedSupportPhone.length >= 10 ? `https://wa.me/${sanitizedSupportPhone}?text=${encodeURIComponent(`Hi TouchQR Support, I want to modify my custom plan for ${restaurantInfo?.name || 'my business'}.`)}` : '/contact'}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: '#92400E', fontWeight: 900, textDecoration: 'underline', whiteSpace: 'nowrap' }}
              >
                Contact Support →
              </a>
            </div>
          )}

          {/* Responsive Plan Cards Grid */}
          <div className="plans-grid-container" style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '16px'
          }}>
            {masterPlans.map(plan => {
              const planKeyNorm = (plan.key || '').toLowerCase();
              const isCurrent = planKeyNorm === currentPlanTier;
              const isScheduledTarget = Boolean(scheduledPlanKey && planKeyNorm === scheduledPlanKey);
              const isEnterpriseTier = planKeyNorm.includes('enterprise');
              const isBasicTier = planKeyNorm.includes('basic');
              const currentTierPrice = masterPlans.find(p => (p.key || '').toLowerCase() === currentPlanTier)?.price || Number(restaurantInfo?.plan_price) || Number(subData?.subscription?.amount) || getPlanDetails(currentPlanTier)?.price || 0;
              const isUpgrade = !isCurrent && Number(plan.price) > Number(currentTierPrice);
              const cardMonthlyBase = (isCurrent && hasCustomDeal) ? customPlanPriceVal : Number(plan.price || 0);
              const customYearlyVal = Number(plan.yearly_price);
              const cardYearlyTotal = (!isCurrent || !hasCustomDeal) && Number.isFinite(customYearlyVal) && customYearlyVal > 0
                ? customYearlyVal
                : cardMonthlyBase * 10;
              const cardEffectiveMonthly = Math.max(1, Math.round(cardYearlyTotal / 12));
              const cardCyclePrice = plansBillingCycle === 'yearly' ? cardEffectiveMonthly : cardMonthlyBase;
              const cardYearlyStrike = cardMonthlyBase * 12;
              const cardYearlySave = Math.max(0, cardYearlyStrike - cardYearlyTotal);

              return (
                <div
                  key={plan.key}
                  className="plan-card-item"
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    border: isCurrent ? '2px solid #167A55' : (isScheduledTarget ? '2px solid #2563EB' : '1px solid #E6E8EB'),
                    padding: '20px',
                    boxShadow: isCurrent ? '0 4px 14px rgba(6, 78, 59, 0.1)' : '0 1px 3px rgba(0,0,0,0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '16px',
                    position: 'relative'
                  }}
                >
                  <div>
                    {/* Badge */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <span style={{
                        fontSize: '0.68rem',
                        fontWeight: 900,
                        color: isEnterpriseTier ? '#7E22CE' : (isBasicTier ? '#0284C7' : '#B45309'),
                        background: isEnterpriseTier ? '#FAF5FF' : (isBasicTier ? '#F0F9FF' : '#FEF3C7'),
                        border: `1px solid ${isEnterpriseTier ? '#E9D5FF' : (isBasicTier ? '#BAE6FD' : '#FDE68A')}`,
                        padding: '2px 8px',
                        borderRadius: '6px'
                      }}>
                        {plan.badge || plan.name.toUpperCase()}
                      </span>
                      {isCurrent && (
                        <span style={{ fontSize: '0.66rem', fontWeight: 900, color: '#059669', background: '#EAF4EE', padding: '2px 6px', borderRadius: '4px' }}>
                          Current Plan
                        </span>
                      )}
                      {!isCurrent && isScheduledTarget && (
                        <span style={{ fontSize: '0.66rem', fontWeight: 900, color: '#1D4ED8', background: '#EFF6FF', padding: '2px 6px', borderRadius: '4px' }}>
                          Scheduled
                        </span>
                      )}
                    </div>

                    <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: '#0F172A', margin: '0 0 6px 0' }}>
                      {plan.name}
                    </h3>
                    <p style={{ fontSize: '0.74rem', color: '#64748B', margin: '0 0 14px 0', lineHeight: 1.4 }}>
                      {plan.description}
                    </p>

                    {/* Price */}
                    <div style={{ marginBottom: '16px', paddingBottom: '14px', borderBottom: '1px solid #F1F5F9' }}>
                      {plansBillingCycle === 'yearly' && cardYearlySave > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.78rem', color: '#94A3B8', textDecoration: 'line-through', fontWeight: 700 }}>
                            {sym}{formatPriceNumber(cardMonthlyBase)}/mo
                          </span>
                          <span style={{ fontSize: '0.64rem', fontWeight: 900, color: '#059669', background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '1px 6px', borderRadius: '999px' }}>
                            SAVE {sym}{formatPriceNumber(cardYearlySave)}/yr
                          </span>
                        </div>
                      )}
                      <span style={{ fontSize: '1.65rem', fontWeight: 900, color: '#167A55' }}>
                        {sym}{formatPriceNumber(cardCyclePrice)}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 600 }}> / month</span>
                      {plansBillingCycle === 'yearly' && (
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', marginTop: '4px' }}>
                          Billed {sym}{formatPriceNumber(cardYearlyTotal)} once for 12 months
                        </div>
                      )}
                      {isCurrent && hasCustomDeal && (
                        <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', marginTop: '4px' }}>
                          🎛️ Your Custom Deal Price
                        </div>
                      )}
                    </div>

                    {/* Features checklist (Vertical-Tailored) */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {isHotel ? (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span><strong>{plan.max_rooms === 9999 ? 'Unlimited' : plan.max_rooms}</strong> Guest Rooms & Suites</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span>In-Room QR Directory & Amenities</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.counter_ordering_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.counter_ordering_enabled ? '#334155' : '#94A3B8' }}>Front Desk / Counter Quick POS</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.direct_ordering_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.direct_ordering_enabled ? '#334155' : '#94A3B8' }}>In-Room Guest Food Ordering</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.amenities_booking_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.amenities_booking_enabled ? '#334155' : '#94A3B8' }}>Room Service & Butler Calls</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.kds_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.kds_enabled ? '#334155' : '#94A3B8' }}>Kitchen & Pantry KDS Display</span>
                          </div>
                        </>
                      ) : isCinema ? (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span><strong>{plan.max_screens === 9999 ? 'Unlimited' : plan.max_screens}</strong> Audi Screen{plan.max_screens > 1 ? 's' : ''} · <strong>{plan.max_seats === 9999 ? 'Unlimited' : plan.max_seats}</strong> Seats</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span>Concessions & Canteen QR Menu</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.counter_ordering_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.counter_ordering_enabled ? '#334155' : '#94A3B8' }}>Concessions Quick POS & Token Billing</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {(plan.direct_ordering_enabled && plan.seat_runner_dispatch_enabled) ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: (plan.direct_ordering_enabled && plan.seat_runner_dispatch_enabled) ? '#334155' : '#94A3B8' }}>In-Seat Direct Delivery (Row + Seat QR)</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {(plan.direct_ordering_enabled && plan.interval_rush_mode_enabled) ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: (plan.direct_ordering_enabled && plan.interval_rush_mode_enabled) ? '#334155' : '#94A3B8' }}>Interval Rush Fast Checkout</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.kds_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.kds_enabled ? '#334155' : '#94A3B8' }}>Concessions Live KDS Display</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span><strong>{plan.max_tables === 9999 ? 'Unlimited' : plan.max_tables}</strong> Dining Tables</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            <Check size={14} color="#059669" strokeWidth={2.5} />
                            <span><strong>{plan.max_combos === 9999 ? 'Unlimited' : plan.max_combos}</strong> Combo Deals</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.counter_ordering_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.counter_ordering_enabled ? '#334155' : '#94A3B8' }}>Counter Quick POS & Token Billing</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.direct_ordering_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.direct_ordering_enabled ? '#334155' : '#94A3B8' }}>Direct Table QR Ordering</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.kds_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.kds_enabled ? '#334155' : '#94A3B8' }}>Kitchen Display Screen (KDS)</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.waiter_app_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.waiter_app_enabled ? '#334155' : '#94A3B8' }}>Waiter Web App (PIN-Locked)</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.bluetooth_kot_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.bluetooth_kot_enabled ? '#334155' : '#94A3B8' }}>Bluetooth KOT Printing</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.dual_printer_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.dual_printer_enabled ? '#334155' : '#94A3B8' }}>Dual Printer Routing</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: '#334155' }}>
                            {plan.watermark_removal_enabled ? <Check size={14} color="#059669" strokeWidth={2.5} /> : <Lock size={13} color="#94A3B8" />}
                            <span style={{ color: plan.watermark_removal_enabled ? '#334155' : '#94A3B8' }}>White-Label (Remove Watermark)</span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Action CTA */}
                  <div style={{ marginTop: '16px' }}>
                    {isCurrent && !isComplimentary && plansBillingCycle === 'yearly' && !isYearlyPlan && typeof onOpenBillingModal === 'function' ? (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem('selected_billing_cycle', 'yearly');
                            sessionStorage.setItem('billing_intent', 'switch_to_yearly');
                          } catch {}
                          onOpenBillingModal(plan.key);
                        }}
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#167A55',
                          color: '#FFFFFF',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <Sparkles size={15} />
                        <span>Switch to Yearly (Save {sym}{formatPriceNumber(cardYearlySave)})</span>
                      </button>
                    ) : isCurrent && !isComplimentary && plansBillingCycle === 'monthly' && isYearlyPlan && typeof onOpenBillingModal === 'function' ? (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            sessionStorage.setItem('selected_billing_cycle', 'monthly');
                            sessionStorage.setItem('billing_intent', 'switch_to_autopay');
                          } catch {}
                          onOpenBillingModal(plan.key);
                        }}
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: '1.5px solid #0284C7',
                          background: '#F0F9FF',
                          color: '#0369A1',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <CreditCard size={15} />
                        <span>Switch to Monthly AutoPay</span>
                      </button>
                    ) : isCurrent && !isMandateActive && !isOneTimePaid && !isComplimentary && typeof onOpenBillingModal === 'function' ? (
                      <button
                        type="button"
                        onClick={() => onOpenBillingModal(plan.key)}
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: '1.5px solid #0284C7',
                          background: '#F0F9FF',
                          color: '#0369A1',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <CreditCard size={15} />
                        <span>Authorize AutoPay for Current Plan</span>
                      </button>
                    ) : isCurrent ? (
                      <button
                        type="button"
                        disabled
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: '1.5px solid #167A55',
                          background: '#EAF4EE',
                          color: '#167A55',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          cursor: 'default',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <CheckCircle2 size={16} />
                        <span>Current Active Plan</span>
                      </button>
                    ) : isScheduledTarget ? (
                      <button
                        type="button"
                        disabled
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: '1.5px solid #2563EB',
                          background: '#EFF6FF',
                          color: '#1D4ED8',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          cursor: 'default',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <Clock size={16} />
                        <span>Scheduled for Next Cycle</span>
                      </button>
                    ) : isComplimentary ? (
                      <button
                        type="button"
                        disabled
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          border: '1px solid #CBD5E1',
                          background: '#F8FAFC',
                          color: '#64748B',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          cursor: 'not-allowed',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <Crown size={15} />
                        <span>Managed by Super Admin</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleInitiatePlanChange(plan)}
                        disabled={changingPlanKey === plan.key}
                        style={{
                          width: '100%',
                          minHeight: '44px',
                          borderRadius: '10px',
                          background: isUpgrade ? '#167A55' : '#F6F7F8',
                          color: isUpgrade ? '#FFFFFF' : '#0F172A',
                          border: isUpgrade ? 'none' : '1px solid #E2E8F0',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: changingPlanKey === plan.key ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          boxShadow: isUpgrade ? '0 2px 6px rgba(6, 78, 59, 0.25)' : 'none'
                        }}
                      >
                        <span>{changingPlanKey === plan.key ? 'Processing...' : isUpgrade ? `Upgrade to ${plan.name}` : `Switch to ${plan.name}`}</span>
                        <ArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Custom Plan Request Box */}
          <div style={{
            background: '#F0FDF4',
            border: '1px solid #A7F3D0',
            borderRadius: '14px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
            <div>
              <div style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0F172A' }}>
                Need a Custom Plan or Specific Features?
              </div>
              <div style={{ fontSize: '0.75rem', color: '#475569', marginTop: '2px' }}>
                Request only the features you need (KDS, Waiter App, Dual Printer, Custom Domain, White-Label) with tailored pricing.
              </div>
            </div>
            <a
              href={sanitizedSupportPhone.length >= 10 ? `https://wa.me/${sanitizedSupportPhone}?text=${encodeURIComponent(`Hi TouchQR Team, I want to request a custom plan for ${restaurantInfo?.name || 'my business'} (${targetIndustry}).`)}` : '/contact'}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                background: '#167A55',
                color: '#FFFFFF',
                fontSize: '0.78rem',
                fontWeight: 800,
                textDecoration: 'none',
                whiteSpace: 'nowrap'
              }}
            >
              Contact on WhatsApp →
            </a>
          </div>

          {/* Plan Change History */}
          {planHistoryList.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E6E8EB', padding: '18px 20px', marginTop: '6px' }}>
              <h3 style={{ fontSize: '0.92rem', fontWeight: 900, color: '#0F172A', margin: '0 0 10px 0' }}>Plan Change History</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {planHistoryList.map((ph) => (
                  <div key={ph.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', background: '#F6F7F8', borderRadius: '10px', border: '1px solid #E6E8EB', fontSize: '0.78rem' }}>
                    <div>
                      <strong style={{ color: '#167A55', textTransform: 'uppercase' }}>{ph.from_plan_key || 'NEW'} → {ph.to_plan_key}</strong>
                      <span style={{ color: '#64748B', marginLeft: '8px' }}>({ph.change_type} • {ph.effective_mode})</span>
                    </div>
                    <div style={{ color: '#475569', fontWeight: 700 }}>
                      {sym}{formatPriceNumber(ph.amount || 0)} • {parseSafeDate(ph.created_at)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) || '-'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          4D. TAB CONTENT: BILLING DETAILS
         ========================================================================= */}
      {activeTab === 'details' && (
        <BillingDetailsSection
          initialDetails={billingDetails}
          onSave={handleSaveBillingDetails}
        />
      )}

      {/* =========================================================================
          5. TAB CONTENT: PAYMENTS, INVOICES & REPORTS (UNIFIED)
         ========================================================================= */}
      {activeTab === 'invoices' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 'invoices', label: 'Invoices & Receipts' },
              { id: 'transactions', label: 'All Transactions' }
            ].map((sub) => {
              const isSubActive = paymentsSubView === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setPaymentsSubView(sub.id)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '999px',
                    fontSize: '0.75rem',
                    fontWeight: isSubActive ? 800 : 600,
                    border: isSubActive ? '1.5px solid #167A55' : '1px solid #CBD5E1',
                    background: isSubActive ? '#EAF4EE' : '#FFFFFF',
                    color: isSubActive ? '#167A55' : '#475569',
                    cursor: 'pointer'
                  }}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>

          {paymentsSubView === 'transactions' && (
            <PaymentHistorySection
              payments={paymentsList}
              pagination={paymentPagination}
              filters={historyFilters}
              onFilterChange={(f) => handleHistoryFilterChange(f, 1)}
              onPageChange={(p) => handleHistoryFilterChange(historyFilters, p)}
              onDownloadReceipt={(pay) => {
                const linkedInv = invoicesList.find((inv) => Number(inv.payment_id) === Number(pay.id));
                openDocumentPreview(linkedInv || pay, 'PAYMENT_RECEIPT');
              }}
              onExportCsv={() => handleExportCsvReport('payments')}
              exporting={exportingReport}
              sym={sym}
              parseSafeDate={parseSafeDate}
            />
          )}

          {paymentsSubView === 'invoices' && (
        <div style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E6E8EB',
          boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
          padding: '20px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
            <div>
              <h2 style={{ fontSize: '1rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                Payment Receipts &amp; Billing History
              </h2>
              <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                Official subscription payment receipts for business accounting
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {(invoicesList.length > 0 || paymentsList.length > 0) && (
                <>
                  <button
                    type="button"
                    disabled={exportingReport}
                    onClick={() => handleExportCsvReport('invoices')}
                    style={{
                      background: '#EAF4EE',
                      border: '1px solid #10B981',
                      color: '#065F46',
                      borderRadius: '8px',
                      padding: '6px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      cursor: exportingReport ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <Download size={13} />
                    <span>{exportingReport ? 'Exporting...' : 'Export CSV'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingReport}
                    onClick={handleDownloadMonthlyPdfReport}
                    style={{
                      background: '#167A55',
                      border: 'none',
                      color: '#FFFFFF',
                      borderRadius: '8px',
                      padding: '6px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      cursor: exportingReport ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px'
                    }}
                  >
                    <Printer size={13} />
                    <span>Statement PDF</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {supplierGstConfig?.gst_registered && (
            <div style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '10px', background: '#EAF4EE', border: '1px solid #A7F3D0', fontSize: '0.76rem', color: '#065F46', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span>
                <strong>GST Billing Active:</strong>{' '}
                {`GSTIN ${supplierGstConfig.gstin || 'Configured'} • SAC ${supplierGstConfig.sac_code || '998314'} @ ${supplierGstConfig.gst_rate}%`}
              </span>
              <span style={{ color: '#047857' }}>Applies to invoices on/after effective date</span>
            </div>
          )}

          {(invoicesList.length === 0 && paymentsList.length === 0) ? (
            <div style={{ padding: '48px 20px', textAlign: 'center', background: '#F6F7F8', borderRadius: '12px', border: '1px solid #E6E8EB' }}>
              <FileText size={28} color="#94A3B8" style={{ margin: '0 auto 8px auto' }} />
              <h3 style={{ fontSize: '0.92rem', fontWeight: 800, color: '#0F172A', margin: '0 0 2px 0' }}>
                No invoices yet
              </h3>
              <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
                Your invoices and payment receipts will appear here after your first successful payment.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {(invoicesList.length > 0 ? invoicesList : paymentsList.filter(p => String(p.status || '').toUpperCase() === 'SUCCESS')).map(item => {
                const isStructuredInv = Boolean(item.invoice_number);
                const payDate = parseSafeDate(item.issued_at || item.paid_at || item.created_at);
                const isGstInv = Boolean(item.is_gst_applied);
                const amtDisplay = formatPriceNumber(item.total_amount ?? item.amount ?? 0);
                return (
                  <div
                    key={item.id}
                    style={{
                      background: '#F6F7F8',
                      borderRadius: '12px',
                      border: '1px solid #E6E8EB',
                      padding: '14px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '10px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FileText size={18} />
                      </div>
                      <div>
                        <strong style={{ fontSize: '0.84rem', color: '#0F172A' }}>
                          {isStructuredInv
                            ? `${isGstInv ? 'GST Tax Invoice' : 'Invoice'} ${item.invoice_number}`
                            : `Payment Receipt ${formatReceiptCode(item)}`}
                        </strong>
                        <div style={{ fontSize: '0.70rem', color: '#64748B', marginTop: '1px' }}>
                          {payDate ? payDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'}
                          {' • '}{(item.plan_name || item.plan_key || currentPlanTier).toUpperCase()}
                          {isStructuredInv && item.receipt_number ? ` • Receipt: ${item.receipt_number}` : ''}
                          {isStructuredInv && isGstInv ? ` • GST: ${sym}${formatPriceNumber(item.gst_amount || 0)}` : ''}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <span style={{ fontSize: '0.90rem', fontWeight: 900, color: '#167A55', marginRight: '4px' }}>
                        {sym}{amtDisplay}
                      </span>
                      {isStructuredInv ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadDirectPdf(item, 'invoice')}
                            style={{ padding: '6px 11px', borderRadius: '8px', border: '1px solid #167A55', background: '#EAF4EE', color: '#167A55', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Download size={13} />
                            <span>{isGstInv ? 'Tax Invoice' : 'Invoice'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openDocumentPreview(item, 'PAYMENT_RECEIPT')}
                            style={{ padding: '6px 11px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                          >
                            <Printer size={13} />
                            <span>Receipt</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openDocumentPreview(item, 'PAYMENT_RECEIPT')}
                          style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid #167A55', background: '#FFFFFF', color: '#167A55', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Printer size={13} />
                          <span>Print / View</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
          )}
        </div>
      )}
      </div>

      {/* =========================================================================
          7. MODAL: AUTO-RENEW TURN OFF CONFIRMATION
         ========================================================================= */}
      {showAutoRenewModal && (
        <div
          className="billing-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="autorenew-modal-title"
          onClick={() => { if (!cancellingAutoRenew) setShowAutoRenewModal(false); }}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(9, 12, 10, 0.6)',
            backdropFilter: 'blur(2px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div className="billing-modal-card" onClick={(e) => e.stopPropagation()} style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            maxWidth: '440px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            maxHeight: '90dvh',
            overflowY: 'auto',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#FEF3C7', color: '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <AlertTriangle size={22} />
              </div>
              <h3 id="autorenew-modal-title" style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', margin: 0 }}>
                Turn off auto-renew?
              </h3>
            </div>

            <p style={{ fontSize: '0.78rem', color: '#475569', margin: 0, lineHeight: 1.5 }}>
              Your current {currentPlanTier.toUpperCase()} plan will remain <strong>fully active until {formattedRenewalDate}</strong>. After this date, your subscription will not renew automatically.
            </p>

            {autoRenewError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: '10px', padding: '10px 12px', fontSize: '0.76rem', fontWeight: 700 }}>
                {autoRenewError}
              </div>
            )}

            <div className="billing-modal-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '10px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowAutoRenewModal(false)}
                disabled={cancellingAutoRenew}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Keep Auto-Renew
              </button>

              <button
                type="button"
                onClick={handleConfirmCancelAutoRenew}
                disabled={cancellingAutoRenew}
                style={{
                  padding: '9px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: cancellingAutoRenew ? 'not-allowed' : 'pointer'
                }}
              >
                {cancellingAutoRenew ? 'Updating...' : 'Turn Off Auto-Renew'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          8. MODAL: INVOICE VIEWER & PRINT DIALOG
         ========================================================================= */}
      {selectedInvoice && (
        <div
          className="billing-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-modal-title"
          onClick={() => setSelectedInvoice(null)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(9, 12, 10, 0.6)',
            backdropFilter: 'blur(2px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div className="billing-modal-card" onClick={(e) => e.stopPropagation()} style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            maxWidth: '540px',
            width: '100%',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            maxHeight: '90dvh',
            overflowY: 'auto',
            boxSizing: 'border-box'
          }}>
            {/* Document Preview Header */}
            {(() => {
              const isStruct = Boolean(selectedInvoice.invoice_number);
              const isReceipt = selectedDocKind === 'PAYMENT_RECEIPT';
              const isGstDoc = !isReceipt && Boolean(selectedInvoice.is_gst_applied);
              const docHeading = isReceipt
                ? 'PAYMENT RECEIPT'
                : (isGstDoc ? 'TAX INVOICE' : 'INVOICE');
              const docCode = isStruct
                ? (isReceipt ? (selectedInvoice.receipt_number || selectedInvoice.invoice_number) : selectedInvoice.invoice_number)
                : formatReceiptCode(selectedInvoice);
              const totalVal = selectedInvoice.total_amount ?? selectedInvoice.amount ?? 0;
              const taxableVal = selectedInvoice.taxable_amount ?? totalVal;
              const cgstVal = Number(selectedInvoice.cgst_amount || 0);
              const sgstVal = Number(selectedInvoice.sgst_amount || 0);
              const igstVal = Number(selectedInvoice.igst_amount || 0);

              return (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', borderBottom: '1px solid #E6E8EB', paddingBottom: '12px' }}>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase' }}>
                        TouchQR {docHeading}
                      </span>
                      <h3 id="invoice-modal-title" style={{ fontSize: '1.1rem', fontWeight: 900, color: '#0F172A', margin: '2px 0 0 0' }}>
                        {docCode}
                      </h3>
                    </div>
                    <button
                      type="button"
                      aria-label="Close invoice dialog"
                      onClick={() => setSelectedInvoice(null)}
                      style={{ background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', flexShrink: 0, minWidth: '36px', minHeight: '36px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px' }}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Bill Details */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', fontSize: '0.74rem', color: '#475569' }}>
                    <div style={{ minWidth: 0 }}>
                      <strong>Billed To:</strong>
                      <div>{selectedInvoice.customer_legal_name || selectedInvoice.customer_name || restaurantInfo?.name || 'Business Partner'}</div>
                      <div>Ph: {selectedInvoice.customer_phone || restaurantInfo?.phone || 'N/A'}</div>
                      {(selectedInvoice.customer_gstin || restaurantInfo?.gstin_number) && (
                        <div>GSTIN: {selectedInvoice.customer_gstin || restaurantInfo?.gstin_number}</div>
                      )}
                      {isGstDoc && selectedInvoice.supplier_gstin && (
                        <div style={{ marginTop: '4px' }}><strong>Supplier GSTIN:</strong> {selectedInvoice.supplier_gstin}</div>
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <strong>{isReceipt ? 'Receipt Details:' : 'Invoice Details:'}</strong>
                      <div>Date: {parseSafeDate(selectedInvoice.issued_at || selectedInvoice.paid_at || selectedInvoice.created_at)?.toLocaleDateString('en-IN') || 'Recent'}</div>
                      {isReceipt && selectedInvoice.invoice_number && <div>Related Invoice: {selectedInvoice.invoice_number}</div>}
                      {selectedInvoice.gateway_payment_id && <div>Txn ID: {selectedInvoice.gateway_payment_id}</div>}
                      {isGstDoc && <div>Place of Supply: {selectedInvoice.place_of_supply || 'India'}</div>}
                      <div>Status: <span style={{ color: '#059669', fontWeight: 800 }}>{String(selectedInvoice.refund_status || '').toUpperCase() === 'REFUNDED' ? 'REFUNDED' : 'PAID'}</span></div>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <div style={{ background: '#F6F7F8', borderRadius: '10px', border: '1px solid #E6E8EB', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.76rem', fontWeight: 800, color: '#0F172A', borderBottom: '1px solid #E2E8F0', paddingBottom: '6px' }}>
                      <span>Description</span>
                      <span>Amount</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '0.74rem', color: '#334155' }}>
                      <span style={{ minWidth: 0 }}>
                        TouchQR {(selectedInvoice.plan_name || selectedInvoice.plan_key || currentPlanTier).toUpperCase()} ({String(selectedInvoice.payment_type || '').toLowerCase().includes('yearly') ? 'yearly' : String(selectedInvoice.payment_type || '').toLowerCase().includes('monthly') ? 'monthly' : (selectedInvoice.billing_cycle || 'monthly')})
                        {isGstDoc ? ` • SAC ${selectedInvoice.sac_code || '998314'}` : ''}
                      </span>
                      <strong style={{ color: '#0F172A', flexShrink: 0 }}>{sym}{formatPriceNumber(isGstDoc ? taxableVal : totalVal)}</strong>
                    </div>
                    {isGstDoc && cgstVal > 0 && (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#475569' }}>
                          <span>CGST ({selectedInvoice.cgst_rate}%)</span>
                          <span>{sym}{formatPriceNumber(cgstVal)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#475569' }}>
                          <span>SGST ({selectedInvoice.sgst_rate}%)</span>
                          <span>{sym}{formatPriceNumber(sgstVal)}</span>
                        </div>
                      </>
                    )}
                    {isGstDoc && igstVal > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#475569' }}>
                        <span>IGST ({selectedInvoice.igst_rate}%)</span>
                        <span>{sym}{formatPriceNumber(igstVal)}</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 900, color: '#167A55', borderTop: '1px solid #E2E8F0', paddingTop: '6px', marginTop: '2px' }}>
                      <span>{isReceipt ? 'Amount Paid' : 'Total Amount'}</span>
                      <span>{sym}{formatPriceNumber(totalVal)}</span>
                    </div>
                  </div>

                  {errorMsg && (
                    <div role="alert" style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '10px 12px', borderRadius: '10px', fontSize: '0.74rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <AlertCircle size={15} style={{ flexShrink: 0 }} />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  {/* Print & Close Buttons */}
                  <div className="billing-modal-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '10px', marginTop: '10px' }}>
                    <button
                      type="button"
                      onClick={() => isStruct
                        ? printBillingDocument(selectedInvoice, selectedDocKind, { sym, onPopupBlocked: () => setErrorMsg('Popup blocked by browser. Please allow popups for this site to print.') })
                        : handlePrintInvoice(selectedInvoice)}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '8px',
                        border: '1px solid #167A55',
                        background: '#EAF4EE',
                        color: '#167A55',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <Printer size={14} />
                      <span>Print / Save PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedInvoice(null)}
                      style={{
                        padding: '8px 18px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#167A55',
                        color: '#FFFFFF',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      Close
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
