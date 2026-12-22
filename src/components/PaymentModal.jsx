import React, { useState, useEffect } from 'react';
import { X, CreditCard, Sparkles, CheckCircle2, ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react';
import { createCashfreeSubscription, verifyCashfreeSubscription, createCashfreeRenewalOrder, verifyCashfreeRenewalOrder, fetchPublicPlans } from '../api/client';
import { getPlanDetails } from '../config/plans';
import { getCurrencySymbol } from '../utils/currencyHelper';

export default function PaymentModal({ restoInfo, token: propToken, planTier = 'pro', planPrice, currencySymbol = '₹', onClose, onSuccess }) {
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [couponChecking, setCouponChecking] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponErr, setCouponErr] = useState('');
  const [livePlans, setLivePlans] = useState([]);
  const [billingCycle, setBillingCycle] = useState(() => {
    try { return sessionStorage.getItem('selected_billing_cycle') === 'yearly' ? 'yearly' : 'monthly'; } catch { return 'monthly'; }
  });

  useEffect(() => {
    let active = true;
    fetchPublicPlans()
      .then(list => {
        if (active && Array.isArray(list)) setLivePlans(list);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key === 'Escape' && !loading && onClose) onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [loading, onClose]);

  const sym = getCurrencySymbol(currencySymbol || restoInfo?.currency_symbol || '₹');
  const normTier = String(planTier || 'pro').toLowerCase().trim();
  const liveDbPlan = livePlans.find(p => String(p.key || '').toLowerCase() === normTier) || null;
  const planDetails = getPlanDetails(planTier);
  const resolvedPlanName = liveDbPlan?.name || planDetails?.name || String(planTier || 'pro').toUpperCase();
  useEffect(() => {
    setAppliedCoupon(null);
    setCouponErr('');
  }, [planTier, billingCycle]);

  const isSameCurrentPlan = normTier === String(restoInfo?.plan_tier || '').toLowerCase().trim();
  const monthlyBasePrice = (isSameCurrentPlan && Number(restoInfo?.custom_plan_price) > 0)
    ? Number(restoInfo.custom_plan_price)
    : ((planPrice !== undefined && planPrice !== null && !Number.isNaN(Number(planPrice)))
      ? Number(planPrice)
      : (liveDbPlan?.price !== undefined && liveDbPlan?.price !== null
        ? Number(liveDbPlan.price)
        : (planDetails?.price ?? Number(restoInfo?.plan_price) ?? 999)));
  const customYearlyPlanPrice = Number(liveDbPlan?.yearly_price);
  const yearlyPlanTotal = (!(isSameCurrentPlan && Number(restoInfo?.custom_plan_price) > 0) && Number.isFinite(customYearlyPlanPrice) && customYearlyPlanPrice > 0)
    ? customYearlyPlanPrice
    : monthlyBasePrice * 10;
  const resolvedPlanPrice = billingCycle === 'yearly' ? yearlyPlanTotal : monthlyBasePrice;
  const cycleSuffix = billingCycle === 'yearly' ? '/ 12 mo' : '/ month';
  const yearlyStrikePrice = monthlyBasePrice * 12;
  const yearlySaveAmount = Math.max(0, yearlyStrikePrice - yearlyPlanTotal);
  const effectiveCheckoutPrice = appliedCoupon ? Number(appliedCoupon.final_price) : resolvedPlanPrice;
  const isExpiredRenewal = Boolean(
    restoInfo?.active === false ||
    restoInfo?.billing_required ||
    restoInfo?.is_expired ||
    (restoInfo?.trial_ends_at && new Date(restoInfo.trial_ends_at).getTime() <= Date.now() && String(restoInfo?.subscription_type || '').toUpperCase() !== 'PAID')
  );
  const isOneTimeSwitchToMonthly = billingCycle === 'monthly' &&
    String(restoInfo?.mandate_status || '').toLowerCase() === 'one_time' &&
    Boolean(restoInfo?.plan_expires_at && new Date(restoInfo.plan_expires_at).getTime() > Date.now());

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponChecking(true);
    setCouponErr('');
    try {
      const authToken = propToken || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      const res = await fetch('/api/payment/validate-coupon', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({ code, plan_tier: planTier, billing_cycle: billingCycle })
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

  const handleSetupSubscription = async () => {
    setLoading(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const authToken = propToken || localStorage.getItem('touchqr_admin_token') || localStorage.getItem('adminToken');
      if (!authToken) {
        throw new Error('Admin session token missing. Please log in again.');
      }

      // Hybrid Billing Flow:
      // - Yearly: Direct Cashfree One-Time Payment Order (no RBI ₹15k e-mandate limit)
      // - Monthly: ALWAYS Cashfree UPI AutoPay Mandate (automatic renewal ON)
      const useOneTimeOrder = billingCycle === 'yearly';

      if (useOneTimeOrder) {
        const orderRes = await createCashfreeRenewalOrder(
          planTier,
          authToken,
          'yearly',
          appliedCoupon?.code
        );
        if (!orderRes?.success || !orderRes?.payment_session_id) {
          setErrorMsg(orderRes?.message || 'Failed to create Cashfree renewal order.');
          setLoading(false);
          return;
        }
        if (!window.Cashfree) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
            script.onload = resolve;
            script.onerror = () => reject(new Error('Failed to load Cashfree JS SDK'));
            document.body.appendChild(script);
          });
        }
        const envMode = orderRes.environment || (orderRes.is_sandbox ? 'sandbox' : 'production');
        const cashfree = window.Cashfree({ mode: envMode });
        const checkoutResult = await cashfree.checkout({
          paymentSessionId: orderRes.payment_session_id,
          redirectTarget: '_modal'
        });
        if (checkoutResult?.error) {
          setErrorMsg(checkoutResult.error.message || 'Cashfree payment was cancelled or failed.');
          setLoading(false);
          return;
        }
        let verifyRes = await verifyCashfreeRenewalOrder(orderRes.order_id, authToken);
        for (let r = 0; r < 3 && !verifyRes?.paid; r++) {
          setStatusMsg('⏳ Confirming payment with Cashfree...');
          await new Promise(res => setTimeout(res, 2000));
          verifyRes = await verifyCashfreeRenewalOrder(orderRes.order_id, authToken);
        }
        if (verifyRes?.paid) {
          try { sessionStorage.removeItem('billing_intent'); } catch {}
          setStatusMsg(`✅ ₹${verifyRes.amount || orderRes.amount} Yearly Payment Successful! 1 Year Access Active.`);
          if (onSuccess) onSuccess({ ...verifyRes, mode: 'one_time_order', billing_cycle: 'yearly' });
          setLoading(false);
          return;
        }
        setStatusMsg('⏳ Checkout closed — payment confirmation is pending.');
        setLoading(false);
        return;
      }

      const data = await createCashfreeSubscription(planTier, authToken, undefined, appliedCoupon?.code, 'monthly');

      if (!data.configured) {
        setErrorMsg('⚠️ Cashfree payment gateway is not configured on the server. Please configure gateway credentials in Super Admin Settings.');
        setLoading(false);
        return;
      }

      if (!data.success) {
        setErrorMsg(data.message || 'Failed to initiate Cashfree subscription.');
        setLoading(false);
        return;
      }

      // 1. Primary Authorization Method: Launch Cashfree Web JS SDK or Redirect to auth_link
      if (data.subscription_session_id) {
        if (!window.Cashfree) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
            script.onload = resolve;
            script.onerror = () => reject(new Error('Failed to load Cashfree JS SDK'));
            document.body.appendChild(script);
          });
        }

        if (window.Cashfree) {
          const envMode = data.environment || (data.is_sandbox ? 'sandbox' : 'production');
          const cashfree = window.Cashfree({ mode: envMode });
          const checkoutPayload = {
            subsSessionId: data.subscription_session_id,
            subscriptionSessionId: data.subscription_session_id,
            redirectTarget: '_modal'
          };

          let checkoutResult = null;
          if (typeof cashfree.subscriptionsCheckout === 'function') {
            checkoutResult = await cashfree.subscriptionsCheckout(checkoutPayload);
          } else if (typeof cashfree.checkout === 'function') {
            checkoutResult = await cashfree.checkout(checkoutPayload);
          }

          if (checkoutResult?.error) {
            setErrorMsg(checkoutResult.error.message || 'Cashfree subscription authorization was cancelled or failed.');
            setLoading(false);
            return;
          }

          if (data.subscription_id) {
            let verifyRes = await verifyCashfreeSubscription(data.subscription_id, authToken);
            for (let retry = 0; retry < 3 && !verifyRes?.authorized && verifyRes?.mandate_status !== 'failed'; retry++) {
              setStatusMsg('⏳ Verifying Cashfree authorization...');
              await new Promise(r => setTimeout(r, 2000));
              verifyRes = await verifyCashfreeSubscription(data.subscription_id, authToken);
            }
            if (verifyRes?.authorized) {
              try { sessionStorage.removeItem('billing_intent'); } catch {}
              setStatusMsg(
                verifyRes.mandate_status === 'bank_approval_pending'
                  ? '🟡 Bank approval is pending for your AutoPay mandate.'
                  : '✅ Monthly UPI AutoPay authorized successfully!'
              );
              if (onSuccess) onSuccess({ ...verifyRes, billing_cycle: 'monthly' });
              setLoading(false);
              return;
            }
            if (verifyRes?.mandate_status === 'failed') {
              setErrorMsg('⚠️ Mandate authorization failed or was cancelled. Please try again.');
              setLoading(false);
              return;
            }
            setStatusMsg('⏳ Checkout closed — authorization is still pending confirmation.');
            setLoading(false);
            return;
          }

          setStatusMsg(`🚀 Cashfree ${data.is_sandbox ? 'Sandbox ' : ''}Mandate Checkout launched! Please complete subscription authorization.`);
          setLoading(false);
          return;
        }
      }

      if (data.auth_link) {
        setStatusMsg(`🔗 Cashfree ${data.is_sandbox ? 'Sandbox ' : ''}Subscription Session Created! Redirecting to Mandate Authorization page...`);
        setTimeout(() => {
          window.location.href = data.auth_link;
        }, 1200);
        return;
      }

      if (data.subscription_id) {
        setStatusMsg(`📌 Cashfree Subscription Session Created (ID: ${data.subscription_id}). Mandate Authorization required.`);
        setLoading(false);
        return;
      }

      setStatusMsg('⏳ Subscription session initialized. Authorization pending on Cashfree gateway.');
    } catch (err) {
      console.error('Subscription setup error:', err);
      setErrorMsg(err.message || 'Failed to initiate Cashfree subscription.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
      onClick={() => { if (!loading && onClose) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#FFFFFF', borderRadius: '24px', maxWidth: '480px', width: '100%',
          maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box', boxShadow: '0 25px 60px rgba(0,0,0,0.5)',
          position: 'relative', animation: 'fadeIn 0.25s ease-out'
        }}
      >
        {/* Header */}
        <div style={{
          background: 'linear-gradient(135deg, #0A2315 0%, #164E2A 100%)',
          color: '#FFFFFF', padding: '20px 44px', borderTopLeftRadius: '24px', borderTopRightRadius: '24px',
          borderBottom: '3px solid #DFBA67', textAlign: 'center', position: 'relative'
        }}>
          <button
            type="button"
            disabled={loading}
            onClick={() => !loading && onClose()}
            aria-label="Close modal"
            style={{
              position: 'absolute', top: '12px', right: '12px',
              background: 'rgba(255,255,255,0.15)', border: 'none', color: '#FFF',
              borderRadius: '50%', width: '38px', height: '38px', cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}
          >
            <X size={16} />
          </button>

          <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: '#FFFFFF', color: '#0A2315', margin: '0 auto 8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CreditCard size={24} />
          </div>
          <h3 id="payment-modal-title" style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#DFBA67' }}>
            Subscription &amp; Billing
          </h3>
          <span style={{ fontSize: '0.78rem', color: '#E2E8F0', overflowWrap: 'break-word' }}>
            {restoInfo?.name || 'Your Business'} — {resolvedPlanName}
          </span>
        </div>

        {/* Content Body */}
        <div style={{ padding: '20px' }}>

          {/* Mode Badge + Monthly/Yearly Toggle */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              background: billingCycle === 'yearly' ? '#ECFDF5' : '#FEF3C7',
              border: `1px solid ${billingCycle === 'yearly' ? '#10B981' : '#F59E0B'}`,
              color: billingCycle === 'yearly' ? '#047857' : '#B45309',
              padding: '4px 10px', borderRadius: '20px', fontSize: '0.72rem', fontWeight: 800
            }}>
              <span>{billingCycle === 'yearly' ? '💳 One-Time Annual (No Auto-Debit)' : '🔒 Monthly UPI AutoPay'}</span>
            </div>
            <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: '3px', borderRadius: '999px', border: '1px solid #CBD5E1' }}>
              <button
                type="button"
                disabled={loading}
                onClick={() => setBillingCycle('monthly')}
                style={{
                  padding: '4px 10px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                  fontSize: '0.7rem', fontWeight: 800,
                  background: billingCycle === 'monthly' ? '#167A55' : 'transparent',
                  color: billingCycle === 'monthly' ? '#FFFFFF' : '#475569'
                }}
              >
                Monthly
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => setBillingCycle('yearly')}
                style={{
                  padding: '4px 10px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                  fontSize: '0.7rem', fontWeight: 800,
                  background: billingCycle === 'yearly' ? '#167A55' : 'transparent',
                  color: billingCycle === 'yearly' ? '#FFFFFF' : '#167A55'
                }}
              >
                Yearly · 12 MO · SAVE
              </button>
            </div>
          </div>

          {statusMsg && (
            <div style={{
              background: '#ECFDF5', border: '1.5px solid #10B981', color: '#047857',
              padding: '12px 16px', borderRadius: '12px', fontSize: '0.84rem', fontWeight: 800,
              display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px'
            }}>
              <CheckCircle2 size={18} color="#10B981" style={{ flexShrink: 0 }} />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div style={{
              background: '#FEF2F2', border: '1.5px solid #EF4444', color: '#991B1B',
              padding: '12px 16px', borderRadius: '12px', fontSize: '0.84rem', fontWeight: 800,
              display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px'
            }}>
              <AlertTriangle size={18} color="#EF4444" style={{ flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Pricing & Trial Box */}
          <div style={{ background: '#F8FAFC', borderRadius: '16px', padding: '16px', border: '1px solid #E2E8F0', marginBottom: '16px' }}>
            {billingCycle === 'yearly' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <span style={{ textDecoration: 'line-through', color: '#94A3B8', fontSize: '0.78rem', fontWeight: 700 }}>
                  {sym}{yearlyStrikePrice.toLocaleString('en-IN')}/yr
                </span>
                <span style={{ fontSize: '0.64rem', fontWeight: 900, color: '#059669', background: '#ECFDF5', border: '1px solid #A7F3D0', padding: '1px 6px', borderRadius: '999px' }}>
                  SAVE {sym}{yearlySaveAmount.toLocaleString('en-IN')}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#334155' }}>
                {billingCycle === 'yearly' ? 'Annual One-Time Rate:' : 'Selected Plan Rate:'}
              </span>
              <span style={{ fontSize: '1.1rem', fontWeight: 900, color: '#0F172A' }}>
                {appliedCoupon && (
                  <span style={{ textDecoration: 'line-through', color: '#94A3B8', fontSize: '0.88rem', marginRight: '6px' }}>
                    {sym}{resolvedPlanPrice.toLocaleString('en-IN')}
                  </span>
                )}
                {sym}{effectiveCheckoutPrice.toLocaleString('en-IN')} {cycleSuffix}
              </span>
            </div>

            {/* Promo Coupon Input */}
            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed #CBD5E1' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder="Promo code (e.g. LAUNCH50)"
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponErr) setCouponErr('');
                  }}
                  style={{
                    flex: 1,
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    textTransform: 'uppercase'
                  }}
                />
                {appliedCoupon ? (
                  <button
                    type="button"
                    onClick={() => { setAppliedCoupon(null); setCouponInput(''); setCouponErr(''); }}
                    style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#B91C1C', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={couponChecking || !couponInput.trim()}
                    onClick={handleApplyCoupon}
                    style={{ padding: '7px 12px', borderRadius: '8px', border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 800, cursor: couponChecking ? 'wait' : 'pointer' }}
                  >
                    {couponChecking ? '...' : 'Apply'}
                  </button>
                )}
              </div>
              {appliedCoupon && (
                <div style={{ marginTop: '6px', fontSize: '0.74rem', fontWeight: 800, color: '#15803D' }}>
                  🎟️ {appliedCoupon.code} applied — you save {sym}{appliedCoupon.discount_amount}!
                </div>
              )}
              {couponErr && (
                <div style={{ marginTop: '6px', fontSize: '0.74rem', fontWeight: 700, color: '#DC2626' }}>
                  {couponErr}
                </div>
              )}
            </div>

            <div style={{
              background: '#F0FDF4', border: '1px dashed #22C55E', borderRadius: '10px',
              padding: '10px 12px', marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px',
              fontSize: '0.78rem', fontWeight: 800, color: '#15803D'
            }}>
              <Sparkles size={16} style={{ flexShrink: 0 }} />
              <span>
                {billingCycle === 'yearly'
                  ? `💳 Pay ${sym}${effectiveCheckoutPrice.toLocaleString('en-IN')} once for 365 days access (no auto-debit). Any remaining days stack on top & existing monthly AutoPay auto-cancels.`
                  : isExpiredRenewal
                    ? `⚡ Authorize Monthly UPI AutoPay — instant activation. First debit of ${sym}${effectiveCheckoutPrice} in ~24h, then monthly auto-renew.`
                    : isOneTimeSwitchToMonthly
                      ? `✅ Your current paid period stays active until ${new Date(restoInfo.plan_expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. Monthly AutoPay (${sym}${effectiveCheckoutPrice}/mo) starts after that.`
                      : '🎁 Free trial period applies — no charges until your trial concludes. Auto-renew can be managed anytime from settings.'}
              </span>
            </div>
          </div>

          {/* Setup Action Button */}
          <button
            onClick={handleSetupSubscription}
            disabled={loading}
            aria-label="Continue to Payment Authorization"
            style={{
              width: '100%',
              background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
              color: '#FFFFFF',
              border: 'none',
              padding: '13px 18px',
              borderRadius: '14px',
              fontWeight: 900,
              fontSize: '0.95rem',
              cursor: loading ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              boxShadow: '0 8px 20px rgba(16, 185, 129, 0.35)'
            }}
          >
            <CreditCard size={18} />
            <span>
              {loading
                ? 'Processing...'
                : billingCycle === 'yearly'
                  ? `Pay ${sym}${effectiveCheckoutPrice.toLocaleString('en-IN')} (1 Year)`
                  : isOneTimeSwitchToMonthly
                    ? 'Enable Monthly UPI AutoPay'
                    : 'Authorize Monthly AutoPay'}
            </span>
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

