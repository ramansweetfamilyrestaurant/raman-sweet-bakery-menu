import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ShieldCheck, Sparkles, ArrowRight, CheckCircle2, AlertCircle, LogOut, Check, Zap, Crown, Rocket } from 'lucide-react';
import { createCashfreeSubscription, verifyCashfreeSubscription, createCashfreeRenewalOrder, verifyCashfreeRenewalOrder, fetchPublicPlans } from '../api/client';
import { SAAS_PLANS } from '../config/plans';
import { resolveImageUrl } from '../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from './Common/TouchQrBrandLogo';

const resolveFeatureStrings = (plan) => {
  if (Array.isArray(plan?.features)) return plan.features;
  const list = [];
  const planInd = (plan?.industry || (plan?.key?.startsWith('hotel') ? 'hotel' : plan?.key?.startsWith('cinema') ? 'cinema' : 'restaurant')).toLowerCase();
  if (planInd === 'hotel') {
    if (plan?.max_rooms && Number(plan.max_rooms) < 9999) list.push(`Capacity: Up to ${plan.max_rooms} Guest Rooms`);
    else list.push('Capacity: Unlimited Guest Rooms');
  } else if (planInd === 'cinema') {
    if (plan?.max_screens && Number(plan.max_screens) < 9999) list.push(`Capacity: Up to ${plan.max_screens} Audi Screens & ${plan.max_seats || 800} Seats`);
    else list.push('Capacity: Unlimited Screens & Multiplex Auditoriums');
  } else {
    if (plan?.max_tables && Number(plan.max_tables) < 9999) list.push(`Capacity: Up to ${plan.max_tables} Dining Tables`);
    else list.push('Capacity: Unlimited Dining Tables');
  }

  list.push('Digital QR Menu & Mobile Ordering Interface');
  if (plan?.features?.direct_ordering_enabled || plan?.direct_ordering_enabled) list.push('⚡ Multi-Space QR Ordering (Tables/Rooms/Seats)');
  if (plan?.features?.kds_enabled || plan?.kds_enabled) list.push('📺 Live Kitchen Operations Display (KDS)');
  if (plan?.features?.dual_printer_enabled || plan?.dual_printer_enabled) list.push('🖨️ Dual Thermal Printer Routing (KOT + Bill)');
  if (plan?.features?.gst_invoice_enabled || plan?.gst_invoice_enabled) list.push('🧾 5% GST Invoicing & Tax Calculations');
  list.push('Priority 24/7 Phone & WhatsApp Support');
  return list;
};

const isSubscriptionAllowedByPayload = (d) => {
  if (!d) return false;
  const st = String(d.status || '').toLowerCase();
  if (d.billing_required || d.is_expired || st === 'expired' || st === 'suspended' || d.is_allowed === false || d.active === false) {
    return false;
  }
  const trialExpired = d.trial_ends_at && new Date(d.trial_ends_at).getTime() <= Date.now() && String(d.subscription_type || '').toUpperCase() !== 'PAID';
  if (trialExpired) return false;
  return d.mandate_status === 'active' || (String(d.subscription_type || '').toUpperCase() === 'PAID' && st === 'active' && d.is_allowed !== false);
};

export default function SubscriptionBillingPage({ restoInfo, token, onProceedToDashboard }) {
  const [currentResto, setCurrentResto] = useState(restoInfo || null);
  const [planKey, setPlanKey] = useState('pro');
  const [trialSettingDays, setTrialSettingDays] = useState(16);
  const [livePlans, setLivePlans] = useState([]);
  const verifiedSubRef = useRef(new Set());
  const redirectTimerRef = useRef(null);
  const hasUserPickedPlanRef = useRef(false);
  const hasRedirectedRef = useRef(false);

  const [logoUrl, setLogoUrl] = useState(() => {
    let cached = '';
    try { cached = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
    return cached;
  });
  const [logoErr, setLogoErr] = useState(false);

  const [loading, setLoading] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [pendingMsg, setPendingMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [mandateActive, setMandateActive] = useState(false);
  const [paidOneTime, setPaidOneTime] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponErr, setCouponErr] = useState('');
  const [billingCycle, setBillingCycle] = useState(() => {
    try { return sessionStorage.getItem('selected_billing_cycle') === 'yearly' ? 'yearly' : 'monthly'; } catch { return 'monthly'; }
  });
  const billingIntentRef = useRef('');
  if (!billingIntentRef.current) {
    try { billingIntentRef.current = sessionStorage.getItem('billing_intent') || ''; } catch {}
  }
  const isSwitchToAutopayRef = useRef(billingIntentRef.current === 'switch_to_autopay');
  const isReadyToLeaveBilling = (d) => {
    if (!isSubscriptionAllowedByPayload(d)) return false;
    // When switching from active one_time yearly -> Monthly AutoPay, wait until mandate actually becomes 'active'
    if (billingIntentRef.current === 'switch_to_autopay' && String(d?.mandate_status || '').toLowerCase() !== 'active') {
      return false;
    }
    // When switching to / upgrading on Yearly one-time, keep user on checkout until payment completes
    if (billingIntentRef.current === 'switch_to_yearly' && !paidOneTime) {
      return false;
    }
    return true;
  };
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponErr('');
  }, [planKey, billingCycle]);

  // Fetch live DB plans catalog alongside settings
  useEffect(() => {
    let mounted = true;
    fetchPublicPlans()
      .then(list => {
        if (mounted && Array.isArray(list)) setLivePlans(list);
      })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  // Fetch dynamic system_settings default_trial_days & platform_logo_url on mount
  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data) {
          if (data.default_trial_days) {
            const days = parseInt(data.default_trial_days, 10);
            if (!isNaN(days) && days > 0) setTrialSettingDays(days);
          }
          if (typeof data.platform_logo_url === 'string') {
            if (data.platform_logo_url.trim() !== '') {
              setLogoUrl(data.platform_logo_url);
              setLogoErr(false);
              try { localStorage.setItem('touchqr_platform_logo_url', data.platform_logo_url); } catch {}
            } else {
              setLogoUrl('');
              setLogoErr(false);
              try { localStorage.removeItem('touchqr_platform_logo_url'); } catch {}
            }
          }
        }
      })
      .catch(() => {});
  }, []);

  // 1. Fetch current restaurant details & subscription status server-side if restoInfo is empty
  useEffect(() => {
    const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
    if (!restoInfo && authToken) {
      fetch('/api/admin/subscription-status', {
        headers: { Authorization: `Bearer ${authToken}` }
      })
        .then(res => {
          if (res.status === 401 || res.status === 403) {
            console.warn('[Billing] Stale/expired token detected. Clearing storage...');
            localStorage.removeItem('touchqr_admin_token');
            localStorage.removeItem('adminToken');
            localStorage.removeItem('touchqr_admin_user');
            localStorage.removeItem('touchqr_admin_slug');
            window.location.href = '/register';
            return null;
          }
          return res.json();
        })
        .then(data => {
          if (data && !data.error) {
            setCurrentResto({
              name: data.restaurant_name || localStorage.getItem('touchqr_admin_user') || 'Your Restaurant',
              plan_tier: data.plan_tier || 'pro',
              plan_name: data.plan_name || 'Enterprise VIP Access',
              plan_price: data.plan_price !== undefined ? data.plan_price : 0,
              custom_plan_price: data.custom_plan_price !== undefined ? data.custom_plan_price : null,
              subscription_type: data.subscription_type,
              mandate_status: data.mandate_status || 'pending',
              status: data.status,
              billing_required: data.billing_required,
              is_expired: data.is_expired,
              is_allowed: data.is_allowed,
              active: data.active,
              is_complimentary: data.is_complimentary,
              is_vip: data.is_vip,
              auto_debit_enabled: data.auto_debit_enabled,
              trial_started_at: data.trial_started_at,
              trial_ends_at: data.trial_ends_at || data.plan_expires_at,
              plan_expires_at: data.plan_expires_at
            });
            if (data.default_trial_days) {
              setTrialSettingDays(Math.max(1, parseInt(data.default_trial_days, 10) || 16));
            }
            if (isReadyToLeaveBilling(data)) {
              try { sessionStorage.removeItem('billing_intent'); } catch {}
              setMandateActive(true);
            }
          } else if (data && data.error && (data.error.includes('token') || data.error.includes('expired'))) {
            localStorage.removeItem('touchqr_admin_token');
            localStorage.removeItem('adminToken');
            window.location.href = '/register';
          }
        })
        .catch(console.error);
    } else if (restoInfo) {
      setCurrentResto(restoInfo);
    }
  }, [restoInfo, token]);

  // 2. Read stored plan and restaurant info
  useEffect(() => {
    const activeResto = currentResto || restoInfo;
    const urlParams = new URLSearchParams(window.location.search);
    const urlPlan = urlParams.get('plan');
    const savedPlan = localStorage.getItem('selected_plan_tier') || sessionStorage.getItem('selected_plan_tier');
    
    // Authoritative Tier Resolution: URL ?plan -> DB activeResto.plan_tier -> localStorage -> fallback 'pro'
    if (!hasUserPickedPlanRef.current) {
      const targetTier = (urlPlan || activeResto?.plan_tier || savedPlan || 'pro').toLowerCase().trim();
      if (SAAS_PLANS[targetTier] || livePlans.some(p => String(p.key || '').toLowerCase() === targetTier)) {
        setPlanKey(targetTier);
      }
    }

    // Check if subscription & mandate are genuinely active (never auto-redirect while waiting for switch_to_autopay)
    if (isReadyToLeaveBilling(activeResto)) {
      try { sessionStorage.removeItem('billing_intent'); } catch {}
      setMandateActive(true);
    }
  }, [currentResto, restoInfo, livePlans]);

  // 3. Active 3-second Subscription Status Polling: ONLY redirects when Cashfree AutoPay mandate actually activates!
  useEffect(() => {
    if (mandateActive) {
      if (!hasRedirectedRef.current) {
        hasRedirectedRef.current = true;
        redirectTimerRef.current = setTimeout(() => {
          if (onProceedToDashboard) onProceedToDashboard();
        }, 1000);
      }
      return () => {
        if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      };
    }

    const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
    if (!authToken) return;

    const pollInterval = setInterval(async () => {
      try {
        const res = await fetch('/api/admin/subscription-status', {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (res.ok) {
          const data = await res.json();
          const isRealPaidMandateActive = isReadyToLeaveBilling(data);
          if (isRealPaidMandateActive) {
            try { sessionStorage.removeItem('billing_intent'); } catch {}
            setMandateActive(true);
            setErrorMsg('');
            setPendingMsg('');
            setStatusMsg('✅ Cashfree Mandate Authorized Successfully! AutoPay Active. Redirecting...');
            try {
              window.history.replaceState({}, document.title, window.location.pathname);
            } catch (e) {}
            clearInterval(pollInterval);
          }
        }
      } catch (e) {
        console.warn('Subscription status poll notice:', e);
      }
    }, 3000);

    return () => clearInterval(pollInterval);
  }, [mandateActive, token, onProceedToDashboard]);

  // Dynamic Trial Duration Calculation
  const activeResto = currentResto || restoInfo;
  const isTrialEnded = Boolean(
    activeResto?.billing_required ||
    String(activeResto?.status || '').toLowerCase() === 'expired' ||
    (activeResto?.trial_ends_at && new Date(activeResto.trial_ends_at).getTime() <= Date.now())
  );
  const isVipEnded = Boolean(
    activeResto?.subscription_type === 'ADMIN_GRANTED' ||
    activeResto?.mandate_status === 'revoked'
  );
  const isRenewalRequired = Boolean(
    isTrialEnded ||
    activeResto?.mandate_status === 'cancelled' ||
    (!activeResto?.active && activeResto?.subscription_type === 'PAID')
  );
  const now = new Date();
  
  // Calculate dynamic trial days: from DB trial dates if present, else dynamic trialSettingDays
  const calcDays = (activeResto?.trial_started_at && activeResto?.trial_ends_at) 
    ? Math.max(1, Math.round((new Date(activeResto.trial_ends_at) - new Date(activeResto.trial_started_at)) / (86400 * 1000)))
    : (trialSettingDays || 16);

  const trialStart = activeResto?.trial_started_at ? new Date(activeResto.trial_started_at) : now;
  const trialEnd = activeResto?.trial_ends_at 
    ? new Date(activeResto.trial_ends_at) 
    : new Date(trialStart.getTime() + calcDays * 86400 * 1000);
  
  const formatDate = (d) => {
    try {
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) {
      return d.toISOString().substring(0, 10);
    }
  };

  // 1. Eagerly load Cashfree SDK v3 on component mount
  useEffect(() => {
    if (!window.Cashfree) {
      const script = document.createElement('script');
      script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
      script.async = true;
      script.onload = () => console.log('⚡ Cashfree JS SDK loaded eagerly');
      script.onerror = () => console.warn('⚠️ Cashfree JS SDK load error');
      document.body.appendChild(script);
    }
  }, []);

  // 2. Check return URL parameters (from backend subscription-return redirect) on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifiedParam = params.get('verified');
    const rawStatus = params.get('status') || '';
    const statusParam = rawStatus.toUpperCase().trim();
    const subIdParam = params.get('subscription_id') || params.get('sub_id');
    const renewalOrderId = params.get('renewal_order_id');

    if (renewalOrderId && !verifiedSubRef.current.has(renewalOrderId)) {
      verifiedSubRef.current.add(renewalOrderId);
      const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      if (authToken) {
        setVerifying(true);
        verifyCashfreeRenewalOrder(renewalOrderId, authToken)
          .then(res => {
            if (res?.paid) {
              try { sessionStorage.removeItem('billing_intent'); } catch {}
              billingIntentRef.current = '';
              isSwitchToAutopayRef.current = false;
              setPaidOneTime(true);
              setMandateActive(true);
              setErrorMsg('');
              setPendingMsg('');
              setStatusMsg('✅ Payment Received! Subscription Active. Redirecting...');
              try { window.history.replaceState({}, document.title, window.location.pathname); } catch {}
              setTimeout(() => { if (onProceedToDashboard) onProceedToDashboard(); }, 1000);
            } else {
              setPendingMsg('🟡 Payment is still being confirmed. If amount was debited, it will activate shortly.');
            }
          })
          .catch(err => setErrorMsg(err?.message || 'Could not verify renewal payment.'))
          .finally(() => setVerifying(false));
      }
      return;
    }

    if (verifiedParam === 'true') {
      const wasAutopaySwitch = isSwitchToAutopayRef.current || activeResto?.mandate_status === 'one_time';
      try { sessionStorage.removeItem('billing_intent'); } catch {}
      isSwitchToAutopayRef.current = false;
      setMandateActive(true);
      setErrorMsg('');
      setPendingMsg('');
      setStatusMsg(isRenewalRequired || wasAutopaySwitch
        ? '✅ Cashfree Mandate Authorized Successfully! Subscription Active. Redirecting...'
        : `✅ Cashfree Mandate Authorized Successfully! ${calcDays}-Day Free Trial Active. Redirecting...`);
      localStorage.removeItem('pending_subscription_id');
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch (e) {}
      const timer = setTimeout(() => {
        if (onProceedToDashboard) onProceedToDashboard();
      }, 1500);
      return () => clearTimeout(timer);
    } else if (verifiedParam === 'false') {
      // Differentiate between PENDING/INITIALIZED (asynchronous in-progress) and actual FAILURE (CANCELLED/FAILED/REJECTED)
      if (statusParam === 'PENDING' || statusParam === 'INITIALIZED' || statusParam === 'BANK_APPROVAL_PENDING' || !statusParam) {
        setErrorMsg('');
        setPendingMsg("🟡 Subscription authorization is being confirmed. Your UPI AutoPay authorization is still being processed. We'll update this page automatically.");
      } else {
        setPendingMsg('');
        setErrorMsg(`⚠️ Subscription authorization failed or cancelled. Status: ${statusParam}`);
      }
    } else if (subIdParam && !verifiedSubRef.current.has(subIdParam)) {
      verifiedSubRef.current.add(subIdParam);
      handleVerifySubscription(subIdParam);
    }
  }, [calcDays]);

  // Initiate Cashfree Subscription Mandate Checkout
  const handleStartFreeTrialMandate = async () => {
    setAuthorizing(true);
    setErrorMsg('');
    setPendingMsg('');
    setStatusMsg('');
    localStorage.removeItem('pending_subscription_id');

    try {
      const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      if (!authToken) {
        throw new Error('Admin session token missing. Please register or log in again.');
      }

      // Hybrid Billing Flow:
      // - Yearly: Direct Cashfree One-Time Payment Order (no RBI ₹15k mandate limit)
      // - Monthly: ALWAYS Cashfree UPI AutoPay Mandate (automatic renewal ON)
      const useOneTimeOrder = billingCycle === 'yearly';
      console.log('[Cashfree Checkout] Initiating checkout for plan_tier:', planKey, billingCycle, useOneTimeOrder ? 'INSTANT_ONE_TIME_ORDER' : 'AUTOPAY_TRIAL', appliedCoupon ? `coupon: ${appliedCoupon.code}` : '');

      if (useOneTimeOrder) {
        const orderRes = await createCashfreeRenewalOrder(
          planKey,
          authToken,
          billingCycle,
          appliedCoupon ? appliedCoupon.code : undefined
        );
        if (!orderRes || orderRes.success === false || !orderRes.payment_session_id) {
          throw new Error(orderRes?.message || orderRes?.error || 'Failed to create Cashfree renewal payment order');
        }

        if (!window.Cashfree) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
            script.onload = resolve;
            script.onerror = () => reject(new Error('Failed to load Cashfree checkout SDK'));
            document.body.appendChild(script);
          });
        }

        const sdkMode = orderRes.environment || (orderRes.is_sandbox === false ? 'production' : 'sandbox');
        const cashfree = window.Cashfree({ mode: sdkMode });
        setStatusMsg(`🚀 Opening Cashfree Checkout for ₹${orderRes.amount}...`);
        const checkoutResult = await cashfree.checkout({
          paymentSessionId: orderRes.payment_session_id,
          redirectTarget: '_modal'
        });
        if (checkoutResult?.error) {
          throw new Error(checkoutResult.error.message || 'Cashfree payment was cancelled or failed.');
        }

        setVerifying(true);
        let verifyRes = await verifyCashfreeRenewalOrder(orderRes.order_id, authToken);
        for (let r = 0; r < 3 && !verifyRes?.paid; r++) {
          setStatusMsg('⏳ Confirming payment with Cashfree...');
          await new Promise(res => setTimeout(res, 2000));
          verifyRes = await verifyCashfreeRenewalOrder(orderRes.order_id, authToken);
        }
        setVerifying(false);

        if (verifyRes?.paid) {
          try { sessionStorage.removeItem('billing_intent'); } catch {}
          billingIntentRef.current = '';
          isSwitchToAutopayRef.current = false;
          setPaidOneTime(true);
          setMandateActive(true);
          setErrorMsg('');
          setPendingMsg('');
          setStatusMsg(`✅ ₹${verifyRes.amount || orderRes.amount} Payment Successful! Unlocking Dashboard...`);
          return;
        }
        setPendingMsg('🟡 Checkout closed — payment confirmation is pending. Click Refresh or wait a few seconds.');
        return;
      }

      const subRes = await createCashfreeSubscription(planKey, authToken, undefined, appliedCoupon ? appliedCoupon.code : undefined, billingCycle);

      if (!subRes || subRes.success === false || (!subRes.subscription_id && !subRes.payment_session_id)) {
        throw new Error(subRes?.error || subRes?.message || 'Failed to generate Cashfree subscription session');
      }

      const subscriptionId = subRes.subscription_id;
      if (subscriptionId) {
        localStorage.setItem('pending_subscription_id', subscriptionId);
      }

      setStatusMsg('🚀 Session generated! Opening Cashfree UPI AutoPay Checkout...');

      // Mode A: Direct redirect if Cashfree returned an auth_link
      const checkoutUrl = subRes.auth_link || subRes.auth_url || subRes.payment_link;
      if (checkoutUrl) {
        setStatusMsg('🚀 Redirecting to Cashfree Official UPI AutoPay Checkout...');
        window.location.href = checkoutUrl;
        return;
      }

      // Mode B: Launch Cashfree JS SDK v3 Subscriptions Checkout (ensure SDK script is loaded)
      const sessionId = subRes.subscription_session_id || subRes.payment_session_id;
      if (!window.Cashfree) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
          script.onload = resolve;
          script.onerror = () => reject(new Error('Failed to load Cashfree checkout SDK'));
          document.body.appendChild(script);
        });
      }

      const isSandboxMode = subRes.is_sandbox !== false && subRes.environment !== 'production';
      const sdkMode = subRes.environment || (isSandboxMode ? 'sandbox' : 'production');
      if (sessionId && typeof window.Cashfree === 'function') {
        const cashfree = window.Cashfree({ mode: sdkMode });
        const checkoutPayload = {
          subsSessionId: sessionId,
          subscriptionSessionId: sessionId,
          redirectTarget: '_modal'
        };
        let checkoutResult = null;
        if (typeof cashfree.subscriptionsCheckout === 'function') {
          checkoutResult = await cashfree.subscriptionsCheckout(checkoutPayload);
        } else if (typeof cashfree.checkout === 'function') {
          checkoutResult = await cashfree.checkout(checkoutPayload);
        } else {
          throw new Error('Cashfree JS checkout method unavailable.');
        }

        if (checkoutResult?.error) {
          throw new Error(checkoutResult.error.message || 'Cashfree authorization was cancelled or failed.');
        }

        if (subscriptionId) {
          await handleVerifySubscription(subscriptionId);
        }
        setAuthorizing(false);
        return;
      }

      throw new Error(subRes.message || 'Failed to initialize Cashfree Payment Checkout. Please try again.');
    } catch (err) {
      console.error('[Cashfree Subscription Error]', err);
      setStatusMsg('');
      setErrorMsg(err.message || 'Failed to start Cashfree checkout. Please try again.');
      setAuthorizing(false);
    }
  };

  const handleVerifySubscription = async (subId) => {
    if (!subId) return;
    setVerifying(true);
    setErrorMsg('');
    try {
      const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      const res = await verifyCashfreeSubscription(subId, authToken);

      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('subscription_id');
        cleanUrl.searchParams.delete('sub_id');
        window.history.replaceState({}, document.title, `${cleanUrl.pathname}${cleanUrl.search}`);
      } catch (_) {}

      const st = String(res?.subscription_status || res?.mandate_status || '').toUpperCase();
      if (res?.authorized === true || st === 'ACTIVE' || st === 'COMPLETED') {
        setPendingMsg('');
        setMandateActive(res.mandate_status === 'active' || st === 'ACTIVE' || st === 'COMPLETED');
        setStatusMsg(res.mandate_status === 'bank_approval_pending'
          ? '🟡 Mandate authorized and pending bank approval.'
          : (isRenewalRequired
            ? '✅ Cashfree Mandate Authorized Successfully! Subscription is Active.'
            : `✅ Cashfree Mandate Authorized Successfully! ${calcDays}-Day Free Trial is Active.`));
      } else if (res?.mandate_status === 'failed' || ['FAILED', 'REJECTED', 'CANCELLED'].includes(st)) {
        setMandateActive(false);
        setStatusMsg('');
        setErrorMsg(`⚠️ Subscription authorization failed or cancelled (${st || 'FAILED'}). Please try again.`);
      } else {
        setMandateActive(false);
        setPendingMsg('⏳ Subscription mandate created. Please complete UPI AutoPay authorization to activate.');
      }
    } catch (err) {
      console.warn('Verification error:', err);
      setErrorMsg(err.message || 'Could not verify subscription status with gateway.');
    } finally {
      setVerifying(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('touchqr_admin_token');
    localStorage.removeItem('adminToken');
    localStorage.removeItem('touchqr_admin_user');
    localStorage.removeItem('touchqr_admin_slug');
    window.location.href = '/register';
  };

  const restoService = (activeResto?.service_model || '').toLowerCase();
  const restoBiz = (activeResto?.business_type || '').toLowerCase();
  const isHotel = restoService === 'hotel' || restoService === 'in_room_dining' || restoBiz === 'hotel_resort' || planKey.startsWith('hotel');
  const isCinema = restoService === 'cinema' || restoService === 'seat_service' || restoBiz === 'cinema_theatre' || planKey.startsWith('cinema');
  const targetIndustry = isHotel ? 'hotel' : (isCinema ? 'cinema' : 'restaurant');

  const visiblePlans = useMemo(() => {
    const source = livePlans.length > 0 ? livePlans : Object.values(SAAS_PLANS);
    const list = source.filter(p => (p.industry || 'restaurant').toLowerCase() === targetIndustry || String(p.key || '').toLowerCase().startsWith(targetIndustry));
    return list.length > 0 ? list : source.filter(p => ['basic', 'pro', 'enterprise'].includes(String(p.key || '').toLowerCase()));
  }, [livePlans, targetIndustry]);

  const currentPlan = visiblePlans.find(p => String(p.key || '').toLowerCase() === planKey)
    || livePlans.find(p => String(p.key || '').toLowerCase() === planKey)
    || SAAS_PLANS[planKey]
    || visiblePlans[0]
    || SAAS_PLANS.pro;
  const hasActiveCustomDeal = Number(activeResto?.custom_plan_price) > 0 &&
    String(planKey || '').toLowerCase() === String(activeResto?.plan_tier || '').toLowerCase();
  const monthlyPrice = hasActiveCustomDeal
    ? Number(activeResto.custom_plan_price)
    : Number(currentPlan.price ?? 999);
  const customYearlyPlan = Number(currentPlan?.yearly_price);
  const yearlyBasePrice = (!hasActiveCustomDeal && Number.isFinite(customYearlyPlan) && customYearlyPlan > 0)
    ? customYearlyPlan
    : monthlyPrice * 10;
  const cycleBasePrice = billingCycle === 'yearly' ? yearlyBasePrice : monthlyPrice;
  const effectiveMonthlyPrice = appliedCoupon ? Number(appliedCoupon.final_price) : cycleBasePrice;
  const cycleSuffix = billingCycle === 'yearly' ? '/12 mo' : '/month';
  const planFeatureStrings = useMemo(() => resolveFeatureStrings(currentPlan), [currentPlan]);

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponChecking(true);
    setCouponErr('');
    try {
      const authToken = token || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      const res = await fetch('/api/payment/validate-coupon', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({ code, plan_tier: planKey, billing_cycle: billingCycle })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.valid) {
        setAppliedCoupon(data);
        setCouponInput(data.code);
      } else {
        setAppliedCoupon(null);
        setCouponErr(data.error || 'Invalid coupon code.');
      }
    } catch {
      setCouponErr('Network error checking coupon.');
    } finally {
      setCouponChecking(false);
    }
  };
  const hasVipFlags = Boolean(
    activeResto?.subscription_type === 'ADMIN_GRANTED' ||
    activeResto?.mandate_status === 'admin_granted' ||
    activeResto?.is_complimentary ||
    activeResto?.is_vip
  );
  const rawVipExp = activeResto?.plan_expires_at ? String(activeResto.plan_expires_at).trim() : '';
  const vipExp = rawVipExp
    ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawVipExp) ? `${rawVipExp}T23:59:59Z` : rawVipExp)
    : null;
  const isVipStillValid = hasVipFlags && (!vipExp || isNaN(vipExp.getTime()) || vipExp.getTime() >= Date.now());
  const isVipLifetime = Boolean(vipExp && !isNaN(vipExp.getTime()) && vipExp.getFullYear() > 2030);

  return (
    <div style={{
      minHeight: '100dvh',
      boxSizing: 'border-box',
      overflowX: 'hidden',
      background: '#0B1120',
      color: '#FFFFFF',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px 14px calc(28px + env(safe-area-inset-bottom, 0px))',
      fontFamily: "'Inter', system-ui, sans-serif"
    }}>
      {/* Top Header Bar */}
      <div style={{
        width: '100%',
        maxWidth: '520px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '8px',
        marginBottom: '16px',
        padding: '0 4px',
        boxSizing: 'border-box'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {(logoUrl || activeResto?.logo) && !logoErr ? (
            <img
              key={resolveImageUrl(logoUrl || activeResto?.logo)}
              src={resolveImageUrl(logoUrl || activeResto?.logo)}
              alt="TouchQR Logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ width: '32px', height: '32px', borderRadius: '8px', objectFit: 'contain', background: '#FFF', padding: '2px', flexShrink: 0 }}
            />
          ) : (
            <TqSquareBadge size={34} />
          )}
          <span style={{ fontSize: '1.05rem', fontWeight: 900, letterSpacing: '-0.2px' }}>
            <TouchQrWordmark darkBg={true} />
          </span>
        </div>
        <button
          onClick={handleLogout}
          style={{
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: '#94A3B8',
            padding: '6px 12px',
            minHeight: '36px',
            borderRadius: '20px',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '5px'
          }}
        >
          <LogOut size={13} />
          <span>Exit / Logout</span>
        </button>
      </div>

      <div style={{
        maxWidth: '520px',
        width: '100%',
        boxSizing: 'border-box',
        background: 'rgba(13, 31, 21, 0.92)',
        backdropFilter: 'blur(24px)',
        borderRadius: '24px',
        border: '1.5px solid #DFBA67',
        boxShadow: '0 25px 70px rgba(0,0,0,0.85)',
        padding: '26px 20px',
        textAlign: 'center',
        position: 'relative'
      }}>
        {/* Header Icon / Logo */}
        <div style={{
          width: '64px',
          height: '64px',
          borderRadius: '50%',
          background: 'rgba(223,186,103,0.15)',
          color: '#DFBA67',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 14px',
          border: '2px solid #DFBA67',
          boxShadow: '0 0 24px rgba(223,186,103,0.3)',
          overflow: 'hidden'
        }}>
          {(logoUrl || activeResto?.logo) && !logoErr ? (
            <img
              src={logoUrl || activeResto?.logo}
              alt="Logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#FFF', padding: '4px' }}
            />
          ) : (
            <Sparkles size={28} />
          )}
        </div>

        {isRenewalRequired ? (
          <>
            <h1 style={{ fontSize: '1.45rem', fontWeight: 900, color: '#FFFFFF', margin: '0 0 4px 0', letterSpacing: '-0.3px' }}>
              {isVipEnded ? '🎁 Complimentary VIP Access Has Ended' : '⏳ Your Free Trial Has Ended'}
            </h1>
            <p style={{ fontSize: '0.84rem', color: '#A7F3D0', margin: '0 0 14px 0', lineHeight: 1.4 }}>
              {isVipEnded
                ? 'Your complimentary access has been removed. Your restaurant data is safe. Choose a plan below to continue.'
                : 'Your trial period is complete. Renew your subscription below to unlock your dashboard and live orders.'}
            </p>
            <div style={{
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid #10B981',
              borderRadius: '12px',
              padding: '10px 14px',
              marginBottom: '16px',
              fontSize: '0.8rem',
              color: '#D1FAE5',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              textAlign: 'left'
            }}>
              <span style={{ fontSize: '1.1rem' }}>🔒</span>
              <span><strong>Data Safe:</strong> Your menu dishes, tables, QR codes, past orders, settings, and history are completely preserved.</span>
            </div>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: '1.45rem', fontWeight: 900, color: '#FFFFFF', margin: '0 0 4px 0', letterSpacing: '-0.3px' }}>
              {billingCycle === 'yearly'
                ? 'Activate Yearly Plan (12 Months)'
                : (activeResto?.mandate_status === 'one_time'
                  ? 'Switch to Monthly UPI AutoPay'
                  : `Activate ${calcDays}-Day Free Trial 🚀`)}
            </h1>
            <p style={{ fontSize: '0.84rem', color: '#A7F3D0', margin: '0 0 16px 0', lineHeight: 1.4 }}>
              Account <strong>{activeResto?.name || localStorage.getItem('touchqr_admin_user') || 'Business'}</strong> ready!{' '}
              {billingCycle === 'yearly'
                ? 'One-time annual payment (no auto-debit).'
                : (activeResto?.mandate_status === 'one_time'
                  ? 'Current paid period stays intact — AutoPay begins after.'
                  : 'Authorize UPI AutoPay to start.')}
            </p>
          </>
        )}

        {/* Monthly vs Yearly Billing Cycle Toggle */}
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          background: 'rgba(0,0,0,0.45)',
          padding: '4px',
          borderRadius: '999px',
          border: '1px solid rgba(223,186,103,0.3)',
          marginBottom: '14px'
        }}>
          <button
            type="button"
            onClick={() => {
              setBillingCycle('monthly');
              try { sessionStorage.setItem('selected_billing_cycle', 'monthly'); } catch {}
            }}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              border: 'none',
              background: billingCycle === 'monthly' ? '#DFBA67' : 'transparent',
              color: billingCycle === 'monthly' ? '#0A2315' : '#CBD5E1',
              fontSize: '0.75rem',
              fontWeight: 900,
              cursor: 'pointer'
            }}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => {
              setBillingCycle('yearly');
              try { sessionStorage.setItem('selected_billing_cycle', 'yearly'); } catch {}
            }}
            style={{
              padding: '6px 14px',
              borderRadius: '999px',
              border: 'none',
              background: billingCycle === 'yearly' ? '#DFBA67' : 'transparent',
              color: billingCycle === 'yearly' ? '#0A2315' : '#CBD5E1',
              fontSize: '0.75rem',
              fontWeight: 900,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <span>Yearly</span>
            <span style={{
              background: billingCycle === 'yearly' ? '#0A2315' : 'rgba(34,197,94,0.2)',
              color: billingCycle === 'yearly' ? '#86EFAC' : '#86EFAC',
              fontSize: '0.64rem',
              padding: '2px 6px',
              borderRadius: '999px',
              fontWeight: 900
            }}>
              12 MO · SAVE
            </span>
          </button>
        </div>

        {/* Interactive SaaS Plan Selector Tabs */}
        <div style={{
          marginBottom: '16px',
          textAlign: 'left'
        }}>
          <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', letterSpacing: '0.5px', display: 'block', marginBottom: '8px' }}>
            CHOOSE SAAS SUBSCRIPTION PLAN:
          </label>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(95px, 100%), 1fr))',
            gap: '8px',
            background: 'rgba(0,0,0,0.4)',
            padding: '4px',
            borderRadius: '14px',
            border: '1px solid rgba(255,255,255,0.1)'
          }}>
            {visiblePlans.map((p) => {
              const isSelected = planKey === p.key;
              const planColor = p.color || (p.key.endsWith('_enterprise') || p.key === 'enterprise' ? '#A855F7' : (p.key.endsWith('_pro') || p.key === 'pro' ? '#DFBA67' : '#38BDF8'));
              return (
                <button
                  key={p.key}
                  onClick={() => {
                    hasUserPickedPlanRef.current = true;
                    setPlanKey(p.key);
                    localStorage.setItem('selected_plan_tier', p.key);
                  }}
                  style={{
                    padding: '8px 4px',
                    borderRadius: '10px',
                    border: isSelected ? `1.5px solid ${planColor}` : '1px solid transparent',
                    background: isSelected ? 'rgba(223,186,103,0.18)' : 'transparent',
                    color: isSelected ? '#FFFFFF' : '#94A3B8',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '2px',
                    transition: 'all 0.2s ease'
                  }}
                >
                  <span style={{ fontSize: '0.72rem', fontWeight: 900, color: isSelected ? planColor : '#CBD5E1', textAlign: 'center' }}>
                    {p.name?.replace(/\s*\(.*\)/, '') || p.key.toUpperCase()}
                  </span>
                  <span style={{ fontSize: '0.86rem', fontWeight: 900 }}>
                    {(() => {
                      const pYearly = Number(p.yearly_price) > 0 ? Number(p.yearly_price) : Number(p.price || 0) * 10;
                      const pEffMo = Math.max(1, Math.round(pYearly / 12));
                      return billingCycle === 'yearly'
                        ? `₹${pEffMo.toLocaleString('en-IN')}/mo`
                        : `₹${p.price}/mo`;
                    })()}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Plan Details Box */}
        <div style={{
          background: '#0F172A',
          borderRadius: '16px',
          padding: '16px 14px',
          border: `1.5px solid ${currentPlan.color}`,
          marginBottom: '16px',
          textAlign: 'left'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
            <div>
              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#86EFAC', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                SELECTED PLAN
              </span>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FFFFFF', margin: '2px 0 0 0' }}>
                {currentPlan.name}
              </h2>
            </div>
            <span style={{
              background: currentPlan.color,
              color: '#0A2315',
              fontWeight: 900,
              fontSize: '0.74rem',
              padding: '4px 10px',
              borderRadius: '50px',
              boxShadow: '0 4px 10px rgba(0,0,0,0.3)'
            }}>
              {currentPlan.badge}
            </span>
          </div>

          <p style={{ fontSize: '0.78rem', color: '#A7F3D0', margin: '0 0 12px 0', lineHeight: 1.35 }}>
            {currentPlan.description}
          </p>

          {/* Included Features Checklist */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(1, 1fr)',
            gap: '6px',
            marginBottom: '14px',
            background: 'rgba(0,0,0,0.3)',
            padding: '10px 12px',
            borderRadius: '12px',
            border: '1px solid rgba(255,255,255,0.08)'
          }}>
            {planFeatureStrings.map((feat, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: '#E2E8F0' }}>
                <CheckCircle2 size={14} color="#22C55E" style={{ flexShrink: 0 }} />
                <span>{feat}</span>
              </div>
            ))}
          </div>

          {/* Promo Coupon Box */}
          {!isVipStillValid && !mandateActive && (
            <div style={{
              background: 'rgba(0,0,0,0.35)',
              borderRadius: '12px',
              padding: '10px 12px',
              border: '1px solid rgba(223,186,103,0.25)',
              marginBottom: '12px'
            }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  type="text"
                  value={couponInput}
                  onChange={e => { setCouponInput(e.target.value.toUpperCase()); if (couponErr) setCouponErr(''); }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleApplyCoupon(); } }}
                  placeholder="Enter promo coupon code"
                  disabled={Boolean(appliedCoupon) || couponChecking}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    color: '#FFFFFF',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
                {appliedCoupon ? (
                  <button
                    type="button"
                    onClick={() => { setAppliedCoupon(null); setCouponInput(''); setCouponErr(''); }}
                    style={{
                      background: 'rgba(239,68,68,0.2)',
                      border: '1px solid #EF4444',
                      color: '#FCA5A5',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    disabled={couponChecking || !couponInput.trim()}
                    style={{
                      background: couponInput.trim() ? '#DFBA67' : 'rgba(255,255,255,0.1)',
                      border: 'none',
                      color: couponInput.trim() ? '#0A2315' : '#64748B',
                      borderRadius: '8px',
                      padding: '8px 14px',
                      fontSize: '0.75rem',
                      fontWeight: 900,
                      cursor: couponChecking || !couponInput.trim() ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {couponChecking ? '...' : 'Apply'}
                  </button>
                )}
              </div>
              {couponErr && (
                <div style={{ color: '#FCA5A5', fontSize: '0.72rem', fontWeight: 700, marginTop: '6px' }}>
                  ⚠️ {couponErr}
                </div>
              )}
              {appliedCoupon && (
                <div style={{ color: '#86EFAC', fontSize: '0.72rem', fontWeight: 800, marginTop: '6px' }}>
                  ✅ Coupon <strong>{appliedCoupon.code}</strong> applied — You save ₹{appliedCoupon.discount_amount}{cycleSuffix}!
                </div>
              )}
            </div>
          )}

          {/* Consolidated Billing Breakdown Table */}
          <div style={{
            background: 'rgba(0,0,0,0.5)',
            borderRadius: '12px',
            padding: '12px 14px',
            border: '1px solid rgba(255,255,255,0.1)',
            marginBottom: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '0.82rem'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', color: '#94A3B8' }}>
              <span>{billingCycle === 'yearly' ? 'Annual Subscription Rate (12 Months):' : 'Monthly Subscription Rate:'}</span>
              <span style={{ color: '#E2E8F0', fontWeight: 700, textDecoration: appliedCoupon ? 'line-through' : 'none' }}>₹{cycleBasePrice}{cycleSuffix}</span>
            </div>

            {appliedCoupon && (
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', color: '#86EFAC', fontWeight: 800 }}>
                <span>Promo Discount ({appliedCoupon.code}):</span>
                <span>-₹{appliedCoupon.discount_amount}{cycleSuffix}</span>
              </div>
            )}

            {!(isRenewalRequired || billingCycle === 'yearly') ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', color: '#86EFAC', fontWeight: 800 }}>
                  <span>Charge Today:</span>
                  <span>₹0 (FREE TODAY)</span>
                </div>

                {activeResto?.mandate_status === 'one_time' && activeResto?.plan_expires_at && new Date(activeResto.plan_expires_at).getTime() > Date.now() ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', color: '#94A3B8' }}>
                      <span>Current Paid Period:</span>
                      <span style={{ color: '#86EFAC', fontWeight: 800 }}>Until {formatDate(new Date(activeResto.plan_expires_at))}</span>
                    </div>

                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center' }}>
                      <span style={{ color: '#F1F5F9', fontWeight: 800 }}>Monthly Charge After Period Ends:</span>
                      <span style={{ fontSize: '1.12rem', fontWeight: 900, color: '#FFD700' }}>
                        ₹{effectiveMonthlyPrice}{cycleSuffix}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', color: '#94A3B8' }}>
                      <span>Free Trial Period:</span>
                      <span style={{ color: '#86EFAC', fontWeight: 800 }}>{calcDays} Days (Until {formatDate(trialEnd)})</span>
                    </div>

                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center' }}>
                      <span style={{ color: '#F1F5F9', fontWeight: 800 }}>Monthly Charge After Trial:</span>
                      <span style={{ fontSize: '1.12rem', fontWeight: 900, color: '#FFD700' }}>
                        ₹{effectiveMonthlyPrice}{cycleSuffix}
                      </span>
                    </div>
                  </>
                )}
              </>
            ) : (
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center' }}>
                <span style={{ color: '#F1F5F9', fontWeight: 800 }}>{billingCycle === 'yearly' ? 'Annual One-Time Total:' : 'Plan Renewal Rate:'}</span>
                <span style={{ fontSize: '1.12rem', fontWeight: 900, color: '#FFD700' }}>
                  ₹{effectiveMonthlyPrice}{cycleSuffix}
                </span>
              </div>
            )}
          </div>

          {/* Clear Visual Payment Timeline */}
          <div style={{
            background: 'rgba(0,0,0,0.35)',
            borderRadius: '10px',
            padding: '10px 12px',
            border: '1px solid rgba(255,255,255,0.08)',
            fontSize: '0.74rem',
            color: '#94A3B8',
            lineHeight: 1.6
          }}>
            {billingCycle === 'yearly' ? (
              <>
                <div style={{ fontWeight: 800, color: '#DFBA67', marginBottom: '4px', fontSize: '0.72rem' }}>📋 ONE-TIME ANNUAL PAYMENT:</div>
                <div>⚡ <strong style={{ color: '#86EFAC' }}>Today</strong> — Pay ₹{effectiveMonthlyPrice} once (Instant Activation + GST Invoice)</div>
                <div>📅 <strong style={{ color: '#E2E8F0' }}>Validity</strong> — Active for 365 days (no auto-debit)</div>
              </>
            ) : isRenewalRequired ? (
              <>
                <div style={{ fontWeight: 800, color: '#DFBA67', marginBottom: '4px', fontSize: '0.72rem' }}>📋 MONTHLY AUTOPAY RENEWAL:</div>
                <div>⚡ <strong style={{ color: '#86EFAC' }}>Today</strong> — Authorize UPI AutoPay (Instant Activation)</div>
                <div>💳 <strong style={{ color: '#E2E8F0' }}>Auto-Renew ON</strong> — First debit ₹{effectiveMonthlyPrice}/month in ~24h, then monthly</div>
              </>
            ) : (activeResto?.mandate_status === 'one_time' && activeResto?.plan_expires_at && new Date(activeResto.plan_expires_at).getTime() > Date.now()) ? (
              <>
                <div style={{ fontWeight: 800, color: '#DFBA67', marginBottom: '4px', fontSize: '0.72rem' }}>📋 SWITCH TO MONTHLY AUTOPAY:</div>
                <div>🎁 <strong style={{ color: '#86EFAC' }}>Today → {formatDate(new Date(activeResto.plan_expires_at))}</strong> — Current paid period continues (₹0 today)</div>
                <div>💳 <strong style={{ color: '#E2E8F0' }}>{formatDate(new Date(activeResto.plan_expires_at))} onwards</strong> — ₹{effectiveMonthlyPrice}/month via UPI AutoPay</div>
              </>
            ) : (
              <>
                <div style={{ fontWeight: 800, color: '#DFBA67', marginBottom: '4px', fontSize: '0.72rem' }}>📋 PAYMENT TIMELINE:</div>
                <div>🎁 <strong style={{ color: '#86EFAC' }}>Today → {formatDate(trialEnd)}</strong> — {calcDays}-Day Free Trial (₹0)</div>
                <div>💳 <strong style={{ color: '#E2E8F0' }}>{formatDate(trialEnd)} onwards</strong> — ₹{effectiveMonthlyPrice}{cycleSuffix} via UPI AutoPay</div>
              </>
            )}
          </div>
        </div>

        {/* Messages */}
        {pendingMsg && (
          <div style={{
            background: 'rgba(234, 179, 8, 0.15)',
            border: '1px solid #EAB308',
            color: '#FDE047',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '0.8rem',
            fontWeight: 700,
            marginBottom: '14px',
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <Sparkles size={18} color="#EAB308" style={{ flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 800, color: '#FACC15' }}>🟡 Subscription authorization is being confirmed</div>
              <div style={{ fontSize: '0.75rem', color: '#FEF08A', marginTop: '2px', fontWeight: 500 }}>
                Your UPI AutoPay authorization is still being processed. We'll update this page automatically.
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid #EF4444',
            color: '#FCA5A5',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '0.8rem',
            fontWeight: 700,
            marginBottom: '14px',
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <AlertCircle size={18} color="#EF4444" style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div style={{
            background: 'rgba(34, 197, 94, 0.15)',
            border: '1px solid #22C55E',
            color: '#86EFAC',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '0.8rem',
            fontWeight: 800,
            marginBottom: '14px',
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}>
            <CheckCircle2 size={18} color="#22C55E" style={{ flexShrink: 0 }} />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Action Buttons */}
        {isVipStillValid ? (
          <div>
            <div style={{
              background: 'rgba(59, 130, 246, 0.2)',
              border: '1.5px solid #3B82F6',
              color: '#93C5FD',
              padding: '14px',
              borderRadius: '16px',
              fontWeight: 800,
              fontSize: '0.88rem',
              marginBottom: '16px',
              textAlign: 'left'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', color: '#60A5FA', fontSize: '0.98rem', fontWeight: 900 }}>
                <Sparkles size={20} />
                <span>🎁 Complimentary Access Active</span>
              </div>
              <div>Plan: <strong>{activeResto?.plan_name ? activeResto.plan_name.toUpperCase() : 'ENTERPRISE VIP ACCESS'}</strong></div>
              <div>Current Charge: <strong>₹0 / month (Free Access)</strong></div>
              <div>Valid Until: <strong>{(!vipExp || isNaN(vipExp.getTime()) || isVipLifetime) ? '♾️ Lifetime Access' : vipExp.toLocaleDateString('en-IN')}</strong></div>
              <div style={{ fontSize: '0.75rem', marginTop: '6px', color: '#CBD5E1' }}>
                🛡️ Your account has been provided free of charge by TouchQR Super Admin. No Cashfree payment required.
              </div>
            </div>

            <button
              onClick={onProceedToDashboard}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                border: 'none',
                background: '#167A55',
                color: '#FFFFFF',
                fontSize: '0.95rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <span>Go to Admin Dashboard</span>
              <ArrowRight size={18} />
            </button>
          </div>
        ) : mandateActive ? (
          <div>
            <div style={{
              background: 'rgba(22,122,85,0.2)',
              border: '1.5px solid #167A55',
              color: '#86EFAC',
              padding: '12px',
              borderRadius: '12px',
              fontWeight: 700,
              fontSize: '0.86rem',
              marginBottom: '14px'
            }}>
              {paidOneTime || (billingCycle === 'yearly' && activeResto?.mandate_status === 'one_time')
                ? `✅ Payment Successful • ${billingCycle === 'yearly' ? '1 Year Access Active (No Auto-Debit)' : 'Subscription Active'}`
                : `✅ Mandate Authorized • ${isRenewalRequired ? 'Subscription Active' : `${calcDays}-Day Free Trial Active`}`}
            </div>

            <button
              onClick={onProceedToDashboard}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                border: 'none',
                background: '#167A55',
                color: '#FFFFFF',
                fontSize: '0.95rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px'
              }}
            >
              <span>Go to Admin Dashboard</span>
              <ArrowRight size={18} />
            </button>
          </div>
        ) : (
          <div>
            <button
              onClick={handleStartFreeTrialMandate}
              disabled={authorizing}
              style={{
                width: '100%',
                padding: '15px',
                borderRadius: '12px',
                border: 'none',
                background: '#167A55',
                color: '#FFFFFF',
                fontSize: '0.95rem',
                fontWeight: 800,
                cursor: authorizing ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                marginBottom: '10px'
              }}
            >
              <ShieldCheck size={20} />
              <span>{authorizing ? 'Opening Cashfree...' : billingCycle === 'yearly' ? `💳 Pay ₹${Number(effectiveMonthlyPrice || 0).toLocaleString('en-IN')} One-Time (1 Year Access)` : isRenewalRequired ? '🚀 Authorize UPI AutoPay & Renew' : (activeResto?.mandate_status === 'one_time' ? '🚀 Enable Monthly UPI AutoPay' : `🚀 Authorize UPI AutoPay & Activate ${calcDays}-Day Trial`)}</span>
            </button>

            {isRenewalRequired && (
              <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const slug = activeResto?.slug || localStorage.getItem('touchqr_admin_slug') || '';
                    const renewUrl = `${window.location.origin}${slug ? `/${slug}/billing` : '/billing'}?plan=${encodeURIComponent(planKey)}`;
                    const msg = `Hi Owner, our TouchQR subscription for *${activeResto?.name || 'our restaurant'}* needs renewal (${currentPlan.name} - ₹${effectiveMonthlyPrice}${cycleSuffix}). Please authorize here: ${renewUrl}`;
                    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
                  }}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid rgba(34,197,94,0.4)',
                    background: 'rgba(34,197,94,0.12)',
                    color: '#86EFAC',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  📲 Share Renewal Link (WhatsApp)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const slug = activeResto?.slug || localStorage.getItem('touchqr_admin_slug') || '';
                    const renewUrl = `${window.location.origin}${slug ? `/${slug}/billing` : '/billing'}?plan=${encodeURIComponent(planKey)}`;
                    navigator.clipboard?.writeText(renewUrl).then(() => {
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2500);
                    }).catch(() => {});
                  }}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.18)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#E2E8F0',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  {linkCopied ? '✓ Copied!' : '📋 Copy Link'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Security & Trust Badges */}
        <div style={{
          marginTop: '18px',
          paddingTop: '14px',
          borderTop: '1px solid rgba(255,255,255,0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          fontSize: '0.7rem',
          color: '#94A3B8',
          flexWrap: 'wrap'
        }}>
          <span>🔒 256-Bit SSL Encrypted</span>
          <span>•</span>
          <span>⚡ Cashfree UPI AutoPay</span>
          <span>•</span>
          <span>🛡️ Cancel Anytime</span>
        </div>
      </div>
    </div>
  );
}


