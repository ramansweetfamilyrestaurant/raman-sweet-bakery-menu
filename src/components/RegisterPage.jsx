import React, { useState, useEffect } from 'react';
import { Store, User, Lock, Phone, ArrowRight, CheckCircle2, ShieldCheck, Sparkles, AlertCircle, Mail, Eye, EyeOff } from 'lucide-react';
import { resolveImageUrl } from '../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from './Common/TouchQrBrandLogo';
import TurnstileWidget, { isTurnstileEnabled } from './Common/TurnstileWidget';
import GoogleSignInButton, { isGoogleAuthEnabled } from './Common/GoogleSignInButton';

const isStrongPassword = (pwd) => /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(String(pwd || ''));

const BLOCKED_FAKE_PHONES = new Set([
  '9876543210', '9876543211', '9123456789', '9988776655',
  '9898989898', '9090909090', '8080808080', '7070707070', '6060606060'
]);

const isFakeIndianMobile = (d) =>
  /^(\d)\1{9}$/.test(d) || /^[6-9]0{9}$/.test(d) || BLOCKED_FAKE_PHONES.has(d);

const decodeJwtPayload = (jwtStr) => {
  try {
    const part = String(jwtStr || '').split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
};

const normalizeIndianMobile = (raw) => {
  let d = String(raw || '').replace(/[^0-9]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
};

export default function RegisterPage({ onRegisterSuccess }) {
  const [formData, setFormData] = useState({
    name: '',
    owner_name: '',
    phone: '',
    owner_email: '',
    owner_username: '',
    owner_password: '',
    business_type: 'restaurant',
    plan_tier: 'pro',
    total_tables: '',
    total_rooms: '',
    total_screens: '',
    total_seats: '',
    agree_terms: false
  });

  const [trialDays, setTrialDays] = useState(() => {
    try {
      const cached = parseInt(localStorage.getItem('touchqr_trial_days') || '', 10);
      return (!isNaN(cached) && cached > 0) ? cached : 7;
    } catch {
      return 7;
    }
  });
  const [plans, setPlans] = useState([]);
  const [billingCycle, setBillingCycle] = useState(() => {
    try { return sessionStorage.getItem('selected_billing_cycle') === 'yearly' ? 'yearly' : 'monthly'; } catch { return 'monthly'; }
  });
  const [couponInput, setCouponInput] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponErr, setCouponErr] = useState('');
  const [showCouponBox, setShowCouponBox] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [regStep, setRegStep] = useState(1);
  const [checkingStep1, setCheckingStep1] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [googleIdToken, setGoogleIdToken] = useState('');
  const [googleVerifiedEmail, setGoogleVerifiedEmail] = useState('');

  const handleGoogleSignupCredential = (credential) => {
    setError('');
    const payload = decodeJwtPayload(credential);
    if (!payload?.email) {
      setError('Unable to read Google account details. Please try again.');
      return;
    }
    const email = String(payload.email).trim().toLowerCase();
    const gName = String(payload.name || '').trim();
    const suggestedUser = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20);
    setGoogleIdToken(credential);
    setGoogleVerifiedEmail(email);
    setFormData((prev) => ({
      ...prev,
      owner_email: email,
      owner_name: prev.owner_name || gName,
      owner_username: prev.owner_username || suggestedUser,
      owner_password: ''
    }));
  };

  const handleNextStep = async () => {
    setError('');
    if (!formData.name.trim()) return setError('Please enter your Business / Outlet Name.');
    if (!formData.owner_name.trim()) return setError('Please enter Owner Full Name.');
    const cleanPhone = normalizeIndianMobile(formData.phone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) return setError('Please enter a valid 10-digit Mobile Number.');
    if (isFakeIndianMobile(cleanPhone)) return setError('Please enter your real active mobile number — dummy or repeated numbers are not allowed.');
    const cleanEmail = (googleVerifiedEmail || formData.owner_email || '').trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return setError('Please enter a valid Email Address.');
    if (!googleIdToken || formData.owner_password) {
      if (!isStrongPassword(formData.owner_password)) return setError('Password must be at least 8 characters and include at least 1 letter and 1 number.');
    }

    setCheckingStep1(true);
    try {
      const res = await fetch('/api/register/pre-validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name.trim(),
          phone: cleanPhone,
          ...(formData.owner_username.trim() ? { owner_username: formData.owner_username.trim() } : {}),
          owner_password: formData.owner_password,
          ...(cleanEmail ? { owner_email: cleanEmail } : {}),
          ...(googleIdToken ? { google_id_token: googleIdToken } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return setError(data.message || data.error || 'Please check your registration details.');
      }
      if (data?.owner_username && !formData.owner_username.trim()) {
        setFormData((prev) => ({ ...prev, owner_username: data.owner_username }));
      }
      setRegStep(2);
    } catch {
      setRegStep(2);
    } finally {
      setCheckingStep1(false);
    }
  };

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponErr('');
  }, [formData.plan_tier, billingCycle]);

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponChecking(true);
    setCouponErr('');
    try {
      const res = await fetch('/api/payment/checkout-pre-register/validate-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, plan_tier: formData.plan_tier, billing_cycle: billingCycle })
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
  const [logoUrl, setLogoUrl] = useState(() => {
    let cached = '';
    try { cached = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
    return cached;
  });
  const [logoErr, setLogoErr] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramPlan = params.get('plan');
    const cleanParamPlan = paramPlan ? paramPlan.toLowerCase().trim() : '';
    const p = cleanParamPlan || sessionStorage.getItem('selected_plan_tier') || localStorage.getItem('selected_plan_tier');
    if (p) {
      const cleanP = p.toLowerCase().trim();
      let derivedBiz = 'restaurant';
      if (cleanP.startsWith('hotel')) derivedBiz = 'hotel_resort';
      else if (cleanP.startsWith('cinema')) derivedBiz = 'cinema_theatre';
      setFormData(prev => ({ ...prev, plan_tier: cleanP, business_type: derivedBiz }));
    }
    const err = params.get('error');
    if (err) {
      try {
        setError(decodeURIComponent(err));
      } catch {
        setError(err);
      }
    }
  }, []);

  useEffect(() => {
    setLogoErr(false);
  }, [logoUrl]);

  const cashfreePromiseRef = React.useRef(null);
  const ensureCashfreeLoaded = () => {
    if (typeof window === 'undefined') return Promise.resolve(null);
    if (typeof window.Cashfree === 'function') return Promise.resolve(window.Cashfree);
    if (cashfreePromiseRef.current) return cashfreePromiseRef.current;

    cashfreePromiseRef.current = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]');
      if (existing && !existing.dataset.loading) {
        existing.remove();
      }

      const targetScript = existing && existing.dataset.loading ? existing : document.createElement('script');
      const handleLoad = () => {
        delete targetScript.dataset.loading;
        resolve(window.Cashfree || null);
      };
      const handleError = () => {
        delete targetScript.dataset.loading;
        targetScript.remove();
        cashfreePromiseRef.current = null;
        resolve(null);
      };

      if (targetScript === existing) {
        existing.addEventListener('load', handleLoad, { once: true });
        existing.addEventListener('error', handleError, { once: true });
        return;
      }

      targetScript.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
      targetScript.async = true;
      targetScript.dataset.loading = '1';
      targetScript.addEventListener('load', handleLoad, { once: true });
      targetScript.addEventListener('error', handleError, { once: true });
      document.body.appendChild(targetScript);
    });
    return cashfreePromiseRef.current;
  };

  useEffect(() => {
    ensureCashfreeLoaded();
  }, []);

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data) {
          if (data.default_trial_days) {
            const days = parseInt(data.default_trial_days, 10);
            if (!isNaN(days) && days > 0) {
              setTrialDays(days);
              try { localStorage.setItem('touchqr_trial_days', String(days)); } catch {}
            }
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

    fetch('/api/plans')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data) && data.length > 0) {
          setPlans(data);
        }
      })
      .catch(() => {});
  }, []);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingApprovalData, setPendingApprovalData] = useState(null);

  const getBasePlanPrice = (tier) => {
    const found = plans.find(p => p.key === tier);
    if (found && found.price) return Number(found.price);
    if (tier === 'basic') return 499;
    if (tier === 'enterprise') return 1999;
    return 999;
  };

  // Compute live URL slug preview
  const liveSlug = formData.name
    ? formData.name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/[\s_]+/g, '-')
        .replace(/-+/g, '-')
    : 'your-business-slug';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (regStep === 1) {
      handleNextStep();
      return;
    }
    setError('');

    if (!formData.name.trim()) {
      setError('Please enter your Business / Outlet Name');
      return;
    }
    if (!formData.owner_name.trim()) {
      setError('Please enter the Owner Full Name');
      return;
    }
    const cleanPhone = normalizeIndianMobile(formData.phone);
    if (!cleanPhone || cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Please enter a valid 10-digit Mobile Number (e.g. 9876543210)');
      return;
    }
    if (isFakeIndianMobile(cleanPhone)) {
      setError('Please enter your real active mobile number — dummy or repeated numbers are not allowed.');
      return;
    }

    let cleanOwnerEmail = googleVerifiedEmail || null;
    if (!cleanOwnerEmail && formData.owner_email && formData.owner_email.trim()) {
      const trimmed = formData.owner_email.trim().toLowerCase();
      if (trimmed.length > 255) {
        setError('Email address cannot exceed 255 characters.');
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmed)) {
        setError('Please enter a valid email address (e.g. owner@example.com) or leave it empty.');
        return;
      }
      cleanOwnerEmail = trimmed;
    }

    if (!googleIdToken || formData.owner_password) {
      if (!formData.owner_password) {
        setError('Please enter a Password');
        return;
      }
      if (!isStrongPassword(formData.owner_password)) {
        setError('Password must be at least 8 characters and include at least 1 letter and 1 number.');
        return;
      }
    }
    if (!formData.agree_terms) {
      setError('Please agree to the Terms of Service and Privacy Policy to continue.');
      return;
    }
    if (isTurnstileEnabled && !turnstileToken) {
      setError('Please complete the security check before continuing.');
      return;
    }

    setLoading(true);

    try {
      // Step 1: Call checkout-pre-register endpoint (validates inputs & generates Cashfree payment session WITHOUT touching database)
      const res = await fetch('/api/payment/checkout-pre-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          owner_name: formData.owner_name,
          phone: formData.phone,
          owner_email: cleanOwnerEmail,
          owner_username: formData.owner_username,
          owner_password: formData.owner_password,
          plan_tier: formData.plan_tier,
          billing_cycle: billingCycle,
          ...(appliedCoupon?.code ? { coupon_code: appliedCoupon.code } : {}),
          business_type: formData.business_type || 'restaurant',
          ...(formData.total_tables ? { total_tables: parseInt(formData.total_tables, 10) } : {}),
          ...(formData.total_rooms ? { total_rooms: parseInt(formData.total_rooms, 10) } : {}),
          ...(formData.total_screens ? { total_screens: parseInt(formData.total_screens, 10) } : {}),
          ...(formData.total_seats ? { total_seats: parseInt(formData.total_seats, 10) } : {}),
          ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
          ...(googleIdToken ? { google_id_token: googleIdToken } : {})
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || data.error || 'Pre-registration payment setup failed. Please check details and try again.');
      }

      // Mode A: Direct redirect if auth_url is returned
      if (data.auth_url) {
        window.location.href = data.auth_url;
        return;
      }

      const isOneTimeOrder = data.mode === 'one_time_order';
      const sessionId = isOneTimeOrder ? data.payment_session_id : data.subscription_session_id;

      // Ensure Cashfree SDK is loaded (reusing in-flight loader promise)
      const cfInstance = await ensureCashfreeLoaded();

      // Mode B: Official Cashfree JS SDK v3 Checkout (One-Time Order for Yearly, Subscriptions Mandate for Monthly)
      if (sessionId && typeof cfInstance === 'function') {
        const cashfree = cfInstance({ mode: data.environment || 'sandbox' });
        console.log(`[Cashfree SDK] Opening ${isOneTimeOrder ? 'one-time order' : 'subscription'} checkout for session:`, sessionId);

        let checkoutResult = null;
        if (isOneTimeOrder) {
          if (typeof cashfree.checkout !== 'function') {
            throw new Error('Cashfree payment SDK method unavailable. Please refresh and try again.');
          }
          checkoutResult = await cashfree.checkout({
            paymentSessionId: sessionId,
            redirectTarget: '_self'
          });
        } else {
          const checkoutPayload = {
            subsSessionId: sessionId,
            subscriptionSessionId: sessionId,
            redirectTarget: '_self'
          };
          if (typeof cashfree.subscriptionsCheckout === 'function') {
            checkoutResult = await cashfree.subscriptionsCheckout(checkoutPayload);
          } else if (typeof cashfree.checkout === 'function') {
            checkoutResult = await cashfree.checkout(checkoutPayload);
          } else {
            throw new Error('Cashfree payment SDK method unavailable. Please refresh and try again.');
          }
        }

        if (checkoutResult?.error) {
          throw new Error(checkoutResult.error.message || (isOneTimeOrder ? 'Payment was cancelled or failed.' : 'Cashfree authorization was cancelled or failed.'));
        }
        throw new Error(isOneTimeOrder ? 'Checkout window did not complete redirect. Please retry payment.' : 'Checkout window did not complete redirect. Please retry mandate authorization.');
      }

      throw new Error('Cashfree payment SDK unavailable. Please refresh the page and try again.');
    } catch (err) {
      console.error('Registration error:', err);
      setError(err.message);
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  if (pendingApprovalData) {
    return (
      <div style={{
        minHeight: '100dvh',
        boxSizing: 'border-box',
        background: 'linear-gradient(135deg, #0A0A0A 0%, #0D1B2A 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px 16px calc(24px + env(safe-area-inset-bottom, 0px))'
      }}>
        <div style={{
          background: '#111827', border: '2px solid #DFBA67', borderRadius: '24px',
          padding: '32px 20px', maxWidth: '440px', width: '100%', boxSizing: 'border-box', textAlign: 'center', color: '#FFFFFF',
          boxShadow: '0 20px 50px rgba(0,0,0,0.6)'
        }}>
          <div style={{ fontSize: '3rem', marginBottom: '12px' }}>⏳</div>
          <h2 style={{ fontSize: '1.3rem', fontWeight: 900, color: '#DFBA67', marginBottom: '8px' }}>
            Registration Submitted!
          </h2>
          <p style={{ color: '#E2E8F0', fontSize: '0.88rem', lineHeight: 1.5, marginBottom: '20px' }}>
            Your business <strong>'{pendingApprovalData.restaurant?.name}'</strong> has been submitted for Super Admin verification.
          </p>

          <div style={{
            background: 'rgba(223,186,103,0.1)', border: '1px solid rgba(223,186,103,0.3)',
            borderRadius: '16px', padding: '14px', marginBottom: '24px', textAlign: 'left', fontSize: '0.82rem'
          }}>
            <div style={{ color: '#DFBA67', fontWeight: 800, marginBottom: '6px' }}>📋 Registration Details:</div>
            <div style={{ marginBottom: '4px' }}>• <strong>Admin Username:</strong> {pendingApprovalData.username}</div>
            <div style={{ marginBottom: '4px' }}>• <strong>Mobile Number:</strong> {formData.phone}</div>
            <div>• <strong>Status:</strong> <span style={{ color: '#F59E0B', fontWeight: 800 }}>Pending Approval</span></div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              onClick={() => {
                const msg = `Hello Super Admin, I registered my business '${pendingApprovalData.restaurant?.name}' (Username: ${pendingApprovalData.username}). Please approve my account.`;
                window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
              }}
              style={{
                width: '100%', padding: '14px', borderRadius: '12px', border: 'none',
                background: 'linear-gradient(135deg, #15803D, #22C55E)', color: '#FFFFFF',
                fontWeight: 900, fontSize: '0.88rem', cursor: 'pointer', boxShadow: '0 4px 14px rgba(34,197,94,0.4)'
              }}
            >
              💬 Request Quick WhatsApp Approval
            </button>

            <button
              onClick={() => {
                window.history.pushState({}, '', '/');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
              style={{
                width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.05)', color: '#9CA3AF', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer'
              }}
            >
              ← Return to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100dvh',
      boxSizing: 'border-box',
      background: 'linear-gradient(160deg, #FBF9F5 0%, #EAF5F0 100%)',
      color: '#111C17',
      fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      padding: '16px 14px calc(32px + env(safe-area-inset-bottom, 0px)) 14px',
      position: 'relative',
      overflowX: 'hidden'
    }}>
      {/* Top Header Bar */}
      <header style={{
        width: '100%', maxWidth: '960px', display: 'flex', justifyContent: 'space-between',
        alignItems: 'center', marginBottom: '24px', zIndex: 10
      }}>
        <button
          type="button"
          onClick={() => { window.location.href = '/'; }}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', background: 'transparent', border: 'none', padding: 0 }}
        >
          {logoUrl && !logoErr ? (
            <img
              key={resolveImageUrl(logoUrl)}
              src={resolveImageUrl(logoUrl)}
              alt="TouchQR Logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ width: '32px', height: '32px', borderRadius: '8px', objectFit: 'contain', background: '#FFF', padding: '2px', flexShrink: 0 }}
            />
          ) : (
            <TqSquareBadge size={34} />
          )}
          <span style={{ fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.3px' }}>
            <TouchQrWordmark darkBg={false} />
          </span>
        </button>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => { window.location.href = '/'; }}
            style={{
              background: '#FCFBF7', border: '1px solid #DCD6CA',
              borderRadius: '999px', padding: '8px 16px', color: '#111C17', fontSize: '0.82rem',
              fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit'
            }}
          >
            Home
          </button>
        </div>
      </header>

      <div style={{
        maxWidth: '960px',
        width: '100%',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
        gap: '24px',
        alignItems: 'center',
        zIndex: 2
      }}>
        {/* Left Side: SaaS Value Offer (hidden on mobile so form appears immediately) */}
        <div className="tq-reg-hero" style={{ padding: '8px', minWidth: 0 }}>
          <style>{`
            .tq-reg-2col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
            .tq-reg-plans { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
            .tq-reg-card input { background: #FFFFFF !important; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
            .tq-reg-card input::placeholder { color: #98A2B3; font-weight: 400; opacity: 1; }
            .tq-reg-card input:focus { border-color: #0E6B4B !important; box-shadow: 0 0 0 3px rgba(14, 107, 75, 0.14); }
            @media (max-width: 767px) {
              .tq-reg-hero { display: none !important; }
            }
            @media (max-width: 480px) {
              .tq-reg-2col { grid-template-columns: 1fr; }
              .tq-reg-card { padding: 22px 18px !important; border-radius: 18px !important; }
            }
          `}</style>
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: '8px',
            background: '#EAF5F0', border: '1px solid rgba(14, 107, 75, 0.18)',
            borderRadius: '999px', padding: '5px 13px', fontSize: '0.74rem', fontWeight: 700,
            color: '#0E6B4B', marginBottom: '16px'
          }}>
            <Sparkles size={14} /> {billingCycle === 'yearly' ? 'Yearly Plan • 12 Months Validity (No Auto-Debit)' : `${trialDays ? `${trialDays}-Day ` : ''}Free Trial • ₹0 Due Today`}
          </div>

          <h1 style={{ fontSize: 'clamp(1.65rem, 6vw, 2.25rem)', fontWeight: 700, lineHeight: 1.18, marginBottom: '14px', letterSpacing: '-0.025em', color: '#111C17' }}>
            Launch Your Digital QR Menu in <em style={{ fontFamily: "'Playfair Display', Georgia, serif", fontStyle: 'italic', fontWeight: 600, color: '#0E6B4B' }}>60 Seconds</em>
          </h1>

          <p style={{ color: '#5A6560', fontSize: '0.92rem', lineHeight: 1.55, marginBottom: '22px' }}>
            Built for modern restaurants, cafes, hotels, cinemas &amp; bakeries automating digital QR ordering with TouchQR.
          </p>

          {/* Feature Highlights */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {[
              'Instant Digital QR Menus & Space Standees (Tables/Rooms/Seats)',
              'Live Kitchen Display & Audio Order Alerts',
              'Dynamic Thali, Combo & Weight Deals Builder',
              'Direct UPI Payments & Smart Google Reviews Booster'
            ].map((feature, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CheckCircle2 color="#0E6B4B" size={18} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '0.875rem', color: '#111C17', fontWeight: 500 }}>{feature}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Side: 2-Step Registration Card */}
        <div className="tq-reg-card" style={{
          minWidth: 0,
          boxSizing: 'border-box',
          background: '#FCFBF7',
          color: '#111C17',
          border: '1px solid #DCD6CA',
          borderRadius: '22px',
          padding: '28px 26px',
          boxShadow: '0 24px 60px -24px rgba(7, 26, 18, 0.18)'
        }}>
          {/* Step Progress Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0E6B4B', letterSpacing: '0.06em' }}>
              STEP {regStep} OF 2 · {regStep === 1 ? 'BUSINESS DETAILS' : 'CHOOSE PLAN'}
            </span>
            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0E6B4B', background: '#EAF5F0', padding: '3px 10px', borderRadius: '999px', border: '1px solid rgba(14, 107, 75, 0.18)' }}>
              {billingCycle === 'yearly' ? 'Yearly · 12 Months' : (trialDays ? `${trialDays}-Day Free Trial` : 'Free Trial')}
            </span>
          </div>
          <div style={{ height: '4px', background: '#E6E2DA', borderRadius: '999px', overflow: 'hidden', marginBottom: '16px' }}>
            <div style={{ width: regStep === 1 ? '50%' : '100%', height: '100%', background: '#0E6B4B', transition: 'width 0.25s ease' }} />
          </div>

          <h2 style={{ fontSize: '1.35rem', fontWeight: 700, color: '#111C17', margin: '0 0 4px 0', letterSpacing: '-0.025em' }}>
            {regStep === 1 ? <>Create your <span style={{ color: '#0E6B4B', fontWeight: 800 }}>Touch</span><span style={{ color: '#C8A45D', fontWeight: 800 }}>QR</span> account</> : <>Select your <em style={{ fontFamily: "'Playfair Display', Georgia, serif", fontStyle: 'italic', fontWeight: 600, color: '#0E6B4B' }}>plan</em></>}
          </h2>
          <p style={{ fontSize: '0.78rem', color: '#64748B', margin: '0 0 16px 0' }}>
            {regStep === 1
              ? (billingCycle === 'yearly' ? 'Quick 30-second setup · One-time annual billing' : 'Quick 30-second setup · ₹0 due today')
              : `For ${formData.name || 'your business'} · ${billingCycle === 'yearly' ? 'No auto-debit' : 'Cancel anytime'}`}
          </p>

          {error && (
            <div style={{
              background: '#FEF2F2', border: '1px solid #FCA5A5',
              color: '#991B1B', padding: '10px 12px', borderRadius: '10px',
              fontSize: '0.78rem', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px'
            }}>
              <AlertCircle size={16} color="#991B1B" style={{ flexShrink: 0 }} /> {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {regStep === 1 ? (
              <>
            {isGoogleAuthEnabled && (
              <div style={{ marginBottom: '4px' }}>
                {googleVerifiedEmail ? (
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
                    padding: '9px 12px', borderRadius: '10px', background: '#EAF5F0', border: '1px solid #C6E3D5',
                    fontSize: '0.78rem', fontWeight: 700, color: '#0E6B4B'
                  }}>
                    <span>✅ Google Verified: {googleVerifiedEmail}</span>
                    <button
                      type="button"
                      onClick={() => { setGoogleIdToken(''); setGoogleVerifiedEmail(''); }}
                      style={{ background: 'none', border: 'none', color: '#475569', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <GoogleSignInButton onCredential={handleGoogleSignupCredential} text="signup_with" />
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#94A3B8', fontSize: '0.7rem', fontWeight: 700 }}>
                      <span style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
                      <span>OR FILL MANUALLY</span>
                      <span style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* Business / Outlet Name */}
            <div>
              <label htmlFor="reg-name" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                BUSINESS / OUTLET NAME *
              </label>
              <div style={{ position: 'relative' }}>
                <Store size={16} color="#64748B" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  id="reg-name"
                  name="business_name"
                  autoComplete="organization"
                  type="text"
                  required
                  placeholder="Enter your business or outlet name"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 12px 10px 38px', borderRadius: '10px',
                    border: '1.5px solid #CBD5E1', background: '#F8FAFC',
                    color: '#0F172A', fontSize: '0.94rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box'
                  }}
                />
              </div>
              <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: '4px' }}>
                Live Menu URL: <span style={{ color: '#059669', fontWeight: 700, overflowWrap: 'anywhere' }}>touchqr.in/{liveSlug}</span>
              </div>
            </div>

            {/* Owner Full Name + Mobile/WhatsApp Grid */}
            <div className="tq-reg-2col">
              <div style={{ minWidth: 0 }}>
                <label htmlFor="reg-owner-name" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  OWNER FULL NAME *
                </label>
                <div style={{ position: 'relative' }}>
                  <User size={15} color="#64748B" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    id="reg-owner-name"
                    name="owner_name"
                    autoComplete="name"
                    type="text"
                    required
                    placeholder="Your full name"
                    value={formData.owner_name}
                    onChange={e => setFormData({ ...formData, owner_name: e.target.value })}
                    style={{
                      width: '100%', padding: '10px 10px 10px 34px', borderRadius: '10px',
                      border: '1.5px solid #CBD5E1', background: '#F8FAFC',
                      color: '#0F172A', fontSize: '0.9rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>

              <div style={{ minWidth: 0 }}>
                <label htmlFor="reg-phone" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  MOBILE / WHATSAPP *
                </label>
                <div style={{ position: 'relative' }}>
                  <Phone size={15} color="#64748B" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    id="reg-phone"
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    required
                    maxLength={16}
                    placeholder="10-digit mobile number"
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: normalizeIndianMobile(e.target.value) })}
                    style={{
                      width: '100%', padding: '10px 10px 10px 34px', borderRadius: '10px',
                      border: '1.5px solid #CBD5E1', background: '#F8FAFC',
                      color: '#0F172A', fontSize: '0.9rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Email (Optional, full-width — username auto-generated on backend) */}
            <div style={{ minWidth: 0 }}>
              <label htmlFor="reg-email" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                EMAIL <span style={{ color: '#64748B', fontWeight: 600, fontSize: '0.66rem' }}>(FOR LOGIN &amp; RESET • OPT.)</span>
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={15} color="#64748B" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  id="reg-email"
                  name="owner_email"
                  autoComplete="email"
                  type="email"
                  placeholder="you@business.com"
                  value={formData.owner_email || ''}
                  readOnly={Boolean(googleVerifiedEmail)}
                  onChange={e => setFormData({ ...formData, owner_email: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 10px 10px 34px', borderRadius: '10px',
                    border: '1.5px solid #CBD5E1', background: googleVerifiedEmail ? '#EAF5F0' : '#F8FAFC',
                    color: '#0F172A', fontSize: '0.9rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box'
                  }}
                />
              </div>
            </div>

            {/* Password Field (single field with eye toggle; optional when signed in via Google) */}
            {!googleIdToken && (
              <div style={{ minWidth: 0 }}>
                <label htmlFor="reg-password" style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  PASSWORD *
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock size={15} color="#64748B" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    id="reg-password"
                    name="owner_password"
                    autoComplete="new-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="8+ chars (A-z, 0-9)"
                    value={formData.owner_password}
                    onChange={e => setFormData({ ...formData, owner_password: e.target.value })}
                    style={{
                      width: '100%', boxSizing: 'border-box', padding: '10px 38px 10px 36px', borderRadius: '10px',
                      border: '1.5px solid #CBD5E1', background: '#F8FAFC',
                      color: '#0F172A', fontSize: '0.9rem', fontWeight: 600, outline: 'none'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(p => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', padding: '2px', display: 'flex' }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleNextStep}
              disabled={checkingStep1}
              style={{
                marginTop: '6px',
                padding: '13px 20px',
                borderRadius: '999px',
                border: 'none',
                background: '#071A12',
                color: '#FAF8F3',
                fontSize: '0.94rem',
                fontWeight: 600,
                fontFamily: 'inherit',
                cursor: checkingStep1 ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 10px 26px -12px rgba(7, 26, 18, 0.58)'
              }}
            >
              <span>{checkingStep1 ? 'Checking availability...' : 'Next: Choose Plan'}</span>
              {!checkingStep1 && <ArrowRight size={18} />}
            </button>
              </>
            ) : (
              <>
            {/* Select Business Industry & Plan */}
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                BUSINESS INDUSTRY & CATEGORY *
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(90px, 100%), 1fr))', gap: '6px', marginBottom: '12px' }}>
                {[
                  { id: 'restaurant', biz: 'restaurant', label: '🍽️ Restaurant', defaultPlan: 'pro' },
                  { id: 'hotel', biz: 'hotel_resort', label: '🏨 Hotel', defaultPlan: 'hotel_pro' },
                  { id: 'cinema', biz: 'cinema_theatre', label: '🎬 Cinema', defaultPlan: 'cinema_pro' }
                ].map(cat => {
                  const isSelected = (formData.business_type === cat.biz) ||
                    (cat.id === 'restaurant' && (!formData.business_type || formData.business_type === 'restaurant' || formData.business_type === 'cafe'));
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({
                          ...prev,
                          business_type: cat.biz,
                          plan_tier: cat.defaultPlan
                        }));
                      }}
                      style={{
                        padding: '9px 4px',
                        borderRadius: '10px',
                        border: isSelected ? '1.5px solid #0E6B4B' : '1px solid #E6E8EB',
                        background: isSelected ? '#EAF5F0' : '#F6F7F8',
                        color: isSelected ? '#0E6B4B' : '#667085',
                        cursor: 'pointer',
                        textAlign: 'center',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#334155', margin: 0 }}>
                  SELECT PLAN TIER *
                </label>
                <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '999px', border: '1px solid #CBD5E1' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setBillingCycle('monthly');
                      try { sessionStorage.setItem('selected_billing_cycle', 'monthly'); } catch {}
                    }}
                    style={{
                      padding: '4px 10px', borderRadius: '999px', border: 'none', cursor: 'pointer', fontSize: '0.68rem', fontWeight: 800,
                      background: billingCycle === 'monthly' ? '#0E6B4B' : 'transparent',
                      color: billingCycle === 'monthly' ? '#FFFFFF' : '#667085'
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
                      padding: '4px 10px', borderRadius: '999px', border: 'none', cursor: 'pointer', fontSize: '0.68rem', fontWeight: 700,
                      background: billingCycle === 'yearly' ? '#0E6B4B' : 'transparent',
                      color: billingCycle === 'yearly' ? '#FFFFFF' : '#0E6B4B'
                    }}
                  >
                    Yearly · 12 MO · SAVE
                  </button>
                </div>
              </div>
              {(() => {
                const isHotel = formData.business_type === 'hotel_resort';
                const isCinema = formData.business_type === 'cinema_theatre';
                const currentIndustry = isHotel ? 'hotel' : (isCinema ? 'cinema' : 'restaurant');

                const availablePlans = plans.length > 0 
                  ? plans.filter(p => (p.industry || 'restaurant').toLowerCase() === currentIndustry || p.key.startsWith(currentIndustry))
                  : [];

                const fmtCyclePrice = (mPrice, yPrice) => {
                  if (billingCycle !== 'yearly') return `₹${Number(mPrice).toLocaleString('en-IN')}/mo`;
                  const yTotal = Number(yPrice) > 0 ? Number(yPrice) : Number(mPrice) * 10;
                  const effMo = Math.max(1, Math.round(yTotal / 12));
                  return `₹${effMo.toLocaleString('en-IN')}/mo (₹${yTotal.toLocaleString('en-IN')}/12 mo)`;
                };
                const defaultFallbackPlans = isHotel ? [
                  { key: 'hotel_basic', name: 'Basic (Rooms)', price: fmtCyclePrice(999), quota: '20 Rooms' },
                  { key: 'hotel_pro', name: 'Pro Dining', price: fmtCyclePrice(1999), quota: '60 Rooms', popular: true },
                  { key: 'hotel_enterprise', name: 'Enterprise', price: fmtCyclePrice(3499), quota: 'Unlimited' }
                ] : isCinema ? [
                  { key: 'cinema_basic', name: 'Basic Canteen', price: fmtCyclePrice(1499), quota: '1 Screen · 200 Seats' },
                  { key: 'cinema_pro', name: 'Pro In-Seat', price: fmtCyclePrice(2999), quota: '3 Screens · 800 Seats', popular: true },
                  { key: 'cinema_enterprise', name: 'Enterprise', price: fmtCyclePrice(4999), quota: 'Multiplex Suite' }
                ] : [
                  { key: 'basic', name: 'Basic', price: fmtCyclePrice(499), quota: '20 Tables' },
                  { key: 'pro', name: 'Pro', price: fmtCyclePrice(999), quota: '100 Tables', popular: true },
                  { key: 'enterprise', name: 'Enterprise', price: fmtCyclePrice(1999), quota: 'Unlimited' }
                ];

                const plansToDisplay = availablePlans.length > 0 ? availablePlans.map(p => ({
                  key: p.key,
                  name: p.name?.replace(/\s*\(.*\)/, '') || p.key,
                  price: fmtCyclePrice(p.price),
                  quota: (() => {
                    const ind = (p.industry || (p.key.startsWith('hotel') ? 'hotel' : p.key.startsWith('cinema') ? 'cinema' : 'restaurant')).toLowerCase();
                    if (ind === 'hotel') return p.max_rooms && Number(p.max_rooms) < 9999 ? `${p.max_rooms} Rooms` : 'Unlimited';
                    if (ind === 'cinema') {
                      const hasFiniteScreens = p.max_screens && Number(p.max_screens) < 9999;
                      const hasFiniteSeats = p.max_seats && Number(p.max_seats) < 9999;
                      if (hasFiniteScreens && hasFiniteSeats) return `${p.max_screens} Scrn · ${p.max_seats} Seats`;
                      if (hasFiniteScreens) return `${p.max_screens} Scrn`;
                      return 'Multiplex';
                    }
                    return p.max_tables && Number(p.max_tables) < 9999 ? `${p.max_tables} Tbl` : 'Unlimited';
                  })(),
                  popular: p.key.endsWith('_pro') || p.key === 'pro'
                })) : defaultFallbackPlans;

                return (
                  <div className="tq-reg-plans">
                    {plansToDisplay.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => {
                          setFormData({ ...formData, plan_tier: p.key });
                        }}
                        style={{
                          border: formData.plan_tier === p.key ? '1.5px solid #0E6B4B' : '1px solid #E6E8EB',
                          background: formData.plan_tier === p.key ? '#EAF5F0' : '#F6F7F8',
                          borderRadius: '10px', padding: '12px 10px', cursor: 'pointer', textAlign: 'left',
                          position: 'relative', width: '100%'
                        }}
                      >
                        {p.popular && <span style={{ position: 'absolute', top: '-8px', right: '8px', background: '#0E6B4B', color: '#FFFFFF', fontSize: '0.58rem', fontWeight: 700, padding: '2px 7px', borderRadius: '6px' }}>POPULAR</span>}
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: formData.plan_tier === p.key ? '#0E6B4B' : '#171A1F', marginBottom: '2px' }}>{p.name}</div>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0E6B4B' }}>{p.price}</div>
                        {p.quota && <div style={{ fontSize: '0.68rem', color: '#64748B', marginTop: '2px' }}>{p.quota}</div>}
                      </button>
                    ))}
                  </div>
                );
              })()}

            </div>

            {/* Collapsible Promo Coupon Code */}
            {!showCouponBox && !appliedCoupon ? (
              <div style={{ textAlign: 'left' }}>
                <button
                  type="button"
                  onClick={() => setShowCouponBox(true)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#059669',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    textUnderlineOffset: '3px'
                  }}
                >
                  🎟️ Have a promo coupon code?
                </button>
              </div>
            ) : (
              <div style={{
                background: '#F8FAFC',
                borderRadius: '10px',
                padding: '9px 10px',
                border: '1.5px solid #CBD5E1'
              }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={couponInput}
                    onChange={e => { setCouponInput(e.target.value.toUpperCase()); if (couponErr) setCouponErr(''); }}
                    placeholder="Enter coupon code"
                    disabled={Boolean(appliedCoupon) || couponChecking}
                    style={{
                      flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: '8px',
                      background: '#FFFFFF', border: '1px solid #CBD5E1',
                      color: '#0F172A', fontSize: '0.8rem', fontWeight: 700, outline: 'none'
                    }}
                  />
                  {appliedCoupon ? (
                    <button
                      type="button"
                      onClick={() => { setAppliedCoupon(null); setCouponInput(''); setCouponErr(''); }}
                      style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#DC2626', borderRadius: '8px', padding: '8px 12px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={couponChecking || !couponInput.trim()}
                      style={{
                        background: couponInput.trim() ? '#0E6B4B' : '#E6E8EB',
                        border: 'none', color: couponInput.trim() ? '#FFFFFF' : '#667085',
                        borderRadius: '8px', padding: '8px 14px', fontSize: '0.74rem', fontWeight: 700,
                        cursor: couponChecking || !couponInput.trim() ? 'not-allowed' : 'pointer'
                      }}
                    >
                      {couponChecking ? '...' : 'Apply'}
                    </button>
                  )}
                </div>
                {couponErr && <div style={{ color: '#DC2626', fontSize: '0.72rem', fontWeight: 700, marginTop: '5px' }}>⚠️ {couponErr}</div>}
                {appliedCoupon && (
                  <div style={{ color: '#059669', fontSize: '0.72rem', fontWeight: 800, marginTop: '5px' }}>
                    ✅ Coupon <strong>{appliedCoupon.code}</strong> applied — {billingCycle === 'yearly' ? 'Pay today' : 'After trial'}: ₹{appliedCoupon.final_price}/{billingCycle === 'yearly' ? 'yr' : 'mo'} (Saved ₹{appliedCoupon.discount_amount}!)
                  </div>
                )}
              </div>
            )}

            {/* Terms and Conditions Checkbox */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '2px' }}>
              <input
                type="checkbox"
                id="agree_terms"
                required
                checked={formData.agree_terms}
                onChange={e => setFormData({ ...formData, agree_terms: e.target.checked })}
                style={{ marginTop: '2px', cursor: 'pointer', accentColor: '#0E6B4B' }}
              />
              <label htmlFor="agree_terms" style={{ fontSize: '0.74rem', color: '#667085', cursor: 'pointer', lineHeight: 1.4 }}>
                I agree to the <a href="/terms" target="_blank" rel="noreferrer" style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'underline' }}>Terms of Service</a> and <a href="/privacy-policy" target="_blank" rel="noreferrer" style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'underline' }}>Privacy Policy</a>.
              </label>
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileResetKey} />

            {/* Back + Submit Buttons */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => { setError(''); setTurnstileToken(''); setRegStep(1); }}
                disabled={loading}
                style={{
                  padding: '12px 18px',
                  borderRadius: '999px',
                  border: '1px solid #DCD6CA',
                  background: '#FFFFFF',
                  color: '#3E4A44',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  fontFamily: 'inherit',
                  cursor: 'pointer'
                }}
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={loading}
                style={{
                  flex: 1,
                  padding: '13px 20px',
                  borderRadius: '999px',
                  border: 'none',
                  background: '#071A12',
                  color: '#FAF8F3',
                  fontSize: '0.92rem',
                  fontWeight: 600,
                  fontFamily: 'inherit',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 10px 26px -12px rgba(7, 26, 18, 0.58)'
                }}
              >
                {loading ? (
                  <span>{billingCycle === 'yearly' ? 'Opening Payment... ⏳' : 'Starting Trial... ⏳'}</span>
                ) : billingCycle === 'yearly' ? (
                  <>
                    <span>Pay & Activate 1-Year Plan</span>
                    <ArrowRight size={18} />
                  </>
                ) : (
                  <>
                    <span>Start {trialDays || 16}-Day Free Trial</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '0.7rem', color: '#64748B', textAlign: 'center', lineHeight: 1.4 }}>
              {billingCycle === 'yearly'
                ? 'One-time annual payment (full 12 months validity). No auto-debit mandate required.'
                : `₹0 plan charge during your ${trialDays || 16}-day trial. Cancel anytime before renewal.`}
            </p>
              </>
            )}
            <div style={{ textAlign: 'center', paddingTop: '10px', borderTop: '1px solid #E2E8F0', fontSize: '0.78rem', color: '#64748B' }}>
              Already have an account?{' '}
              <a href="/admin" style={{ color: '#059669', fontWeight: 800, textDecoration: 'none' }}>
                Sign in →
              </a>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

