import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, ShieldCheck, Smartphone, X } from 'lucide-react';
import {
  createCustomerPgOrder,
  verifyCustomerPgOrder,
  submitCustomerUpiReference
} from '../api/client';
import { getCurrencySymbol } from '../utils/currencyHelper';

/**
 * Customer Prepaid Checkout Sheet for Cinema Seat Orders
 * Supports both Verified Cashfree Online PG Checkout and Direct Merchant UPI QR/Deep-Link.
 */
export default function CinemaPrepaidModal({
  orderData,
  info,
  slug,
  lang = 'en',
  onClose,
  onPaymentUpdated
}) {
  const [upiQrDataUrl, setUpiQrDataUrl] = useState('');
  const [utrInput, setUtrInput] = useState('');
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [utrSubmitted, setUtrSubmitted] = useState(false);
  const [pgLoading, setPgLoading] = useState(false);
  const [pgCheckoutActive, setPgCheckoutActive] = useState(() => Boolean(
    orderData?._autoLaunchPg &&
    ['phonepe_pg', 'cashfree_pg'].includes(String(orderData?.payment_method || '').toLowerCase()) &&
    String(orderData?.payment_status || '').toLowerCase() !== 'paid'
  ));
  const [pgVerified, setPgVerified] = useState(String(orderData?.payment_status || '').toLowerCase() === 'paid');
  const [switchToUpi, setSwitchToUpi] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const didAutoLaunchOrderIdRef = useRef(null);
  const consumedPreSessionRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const rawMode = ['phonepe_pg', 'cashfree_pg'].includes(String(orderData?.payment_method || '').toLowerCase()) ? 'phonepe_pg' : 'upi_direct';
  const amount = Math.round((Number(orderData?.grand_total_amount || orderData?.total_amount || 0)) * 100) / 100;
  const displayAmount = Number.isInteger(amount) ? amount.toFixed(0) : amount.toFixed(2);
  const currencySym = getCurrencySymbol(info?.currency_symbol);
  const upiId = String(orderData?.upi_pay_meta?.upi_id || info?.upi_id || '').trim();
  const mode = (rawMode === 'phonepe_pg' && !pgVerified && switchToUpi && upiId) ? 'upi_direct' : rawMode;
  const payeeName = String(orderData?.upi_pay_meta?.upi_payee_name || info?.upi_payee_name || info?.name || 'Merchant').trim();
  const orderNum = orderData?.order_number || orderData?.order_id;
  const noteStr = `Order #${orderNum} ${orderData?.table_number || ''}`.trim();
  const upiDeepLink = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId).replace(/%40/g, '@')}&pn=${encodeURIComponent(payeeName)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(noteStr)}`
    : '';

  useEffect(() => {
    setUtrInput(orderData?.payment_reference || '');
    setUtrSubmitted(Boolean(orderData?.payment_reference && String(orderData?.payment_method || '').toLowerCase() === 'upi_direct'));
    const alreadyPaid = String(orderData?.payment_status || '').toLowerCase() === 'paid' || orderData?.is_settled === 1 || orderData?.is_settled === true;
    setPgVerified(alreadyPaid);
    setPgCheckoutActive(Boolean(
      !alreadyPaid &&
      orderData?._autoLaunchPg &&
      ['phonepe_pg', 'cashfree_pg'].includes(String(orderData?.payment_method || '').toLowerCase())
    ));
    setSwitchToUpi(false);
    setErrorMsg('');
    consumedPreSessionRef.current = false;
  }, [orderData?.order_id, orderData?.payment_status, orderData?.is_settled, orderData?.payment_reference, orderData?.payment_method, orderData?._autoLaunchPg]);

  useEffect(() => {
    let active = true;
    if (mode !== 'upi_direct' || !upiDeepLink) {
      setUpiQrDataUrl('');
      return undefined;
    }
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(upiDeepLink, { width: 220, margin: 1 }))
      .then((url) => {
        if (active) setUpiQrDataUrl(url);
      })
      .catch(() => {
        if (active) setUpiQrDataUrl('');
      });
    return () => { active = false; };
  }, [mode, upiDeepLink]);

  useEffect(() => {
    if (
      mode === 'phonepe_pg' &&
      !pgVerified &&
      orderData?._autoLaunchPg &&
      orderData?.order_id &&
      didAutoLaunchOrderIdRef.current !== String(orderData.order_id)
    ) {
      didAutoLaunchOrderIdRef.current = String(orderData.order_id);
      void handleLaunchPg();
    }
  }, [mode, pgVerified, orderData?._autoLaunchPg, orderData?.order_id]);

  const loadPhonePeSdk = () => new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && window.PhonePeCheckout && typeof window.PhonePeCheckout.transact === 'function') {
      return resolve(window.PhonePeCheckout);
    }
    const existing = document.querySelector('script[src*="mercury.phonepe.com/web/checkout/v1/checkout.js"]');
    if (existing) {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('PhonePe SDK load timed out.'));
        }
      }, 6000);
      const onDone = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (window.PhonePeCheckout && typeof window.PhonePeCheckout.transact === 'function') resolve(window.PhonePeCheckout);
        else reject(new Error('PhonePe SDK failed to initialize.'));
      };
      existing.addEventListener('load', onDone, { once: true });
      existing.addEventListener('error', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        existing.remove();
        reject(new Error('Failed to load PhonePe SDK'));
      }, { once: true });
      setTimeout(() => {
        if (!settled && window.PhonePeCheckout && typeof window.PhonePeCheckout.transact === 'function') onDone();
      }, 150);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://mercury.phonepe.com/web/checkout/v1/checkout.js';
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => {
      if (window.PhonePeCheckout && typeof window.PhonePeCheckout.transact === 'function') resolve(window.PhonePeCheckout);
      else reject(new Error('PhonePe SDK unavailable'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Failed to load PhonePe SDK'));
    };
    document.body.appendChild(script);
  });

  const handleLaunchPg = async () => {
    if (!orderData?.order_id || pgLoading) return;
    setErrorMsg('');
    setPgLoading(true);
    try {
      let sessionRes = (!consumedPreSessionRef.current && (orderData?.pg_session?.redirect_url || orderData?.pg_session?.token_url))
        ? orderData.pg_session
        : null;
      consumedPreSessionRef.current = true;
      if (!sessionRes) {
        let safeReturnParam = '';
        if (typeof window !== 'undefined' && window.location) {
          const retUrl = new URL(window.location.href);
          retUrl.searchParams.set('pp_cust_verify', '1');
          retUrl.searchParams.set('order_id', String(orderData.order_id));
          safeReturnParam = retUrl.toString();
        }
        sessionRes = await createCustomerPgOrder(
          orderData.order_id,
          slug || info?.slug || '',
          orderData.tracking_token,
          safeReturnParam
        );
      }
      const tokenUrl = sessionRes?.redirect_url || sessionRes?.token_url;
      if (!tokenUrl) {
        throw new Error(sessionRes?.message || 'Unable to start PhonePe payment.');
      }
      let phonePeSdk = null;
      try {
        phonePeSdk = await loadPhonePeSdk();
      } catch (_) {
        phonePeSdk = null;
      }
      if (!isMountedRef.current) return;
      if (!phonePeSdk || typeof phonePeSdk.transact !== 'function') {
        if (typeof window !== 'undefined') {
          window.location.href = tokenUrl;
        }
        return;
      }
      setPgCheckoutActive(true);
      await new Promise((resolve, reject) => {
        phonePeSdk.transact({
          tokenUrl,
          type: 'IFRAME',
          callback: (response) => {
            if (response === 'USER_CANCEL') {
              reject(new Error('Payment window was closed before completion.'));
              return;
            }
            resolve(response);
          }
        });
      });
      if (!isMountedRef.current) return;
      let verifyRes = await verifyCustomerPgOrder(
        orderData.order_id,
        slug || info?.slug || '',
        orderData.tracking_token
      );
      if (!isMountedRef.current) return;
      if (!verifyRes?.verified) {
        await new Promise((r) => setTimeout(r, 1200));
        if (!isMountedRef.current) return;
        verifyRes = await verifyCustomerPgOrder(
          orderData.order_id,
          slug || info?.slug || '',
          orderData.tracking_token
        );
      }
      if (!isMountedRef.current) return;
      if (verifyRes?.verified) {
        setPgVerified(true);
        if (typeof onPaymentUpdated === 'function') {
          onPaymentUpdated({
            payment_status: 'paid',
            payment_method: 'phonepe_pg',
            is_settled: 1,
            payment_reference: verifyRes.payment_reference,
            ...(verifyRes.status ? { status: verifyRes.status } : {}),
            ...(verifyRes.sent_to_kds !== undefined ? { sent_to_kds: verifyRes.sent_to_kds } : {})
          });
        } else {
          setPgCheckoutActive(false);
        }
      } else {
        setPgCheckoutActive(false);
        setErrorMsg(verifyRes?.message || 'Payment verification pending. Please tap Retry Verification below.');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setPgCheckoutActive(false);
      setErrorMsg(err?.message || 'PhonePe payment failed.');
    } finally {
      if (isMountedRef.current) setPgLoading(false);
    }
  };

  const handleRetryVerify = async () => {
    if (!orderData?.order_id || pgLoading) return;
    setErrorMsg('');
    setPgLoading(true);
    try {
      const verifyRes = await verifyCustomerPgOrder(
        orderData.order_id,
        slug || info?.slug || '',
        orderData.tracking_token
      );
      if (!isMountedRef.current) return;
      if (verifyRes?.verified) {
        setPgVerified(true);
        if (typeof onPaymentUpdated === 'function') {
          onPaymentUpdated({
            payment_status: 'paid',
            payment_method: 'phonepe_pg',
            is_settled: 1,
            payment_reference: verifyRes.payment_reference,
            ...(verifyRes.status ? { status: verifyRes.status } : {}),
            ...(verifyRes.sent_to_kds !== undefined ? { sent_to_kds: verifyRes.sent_to_kds } : {})
          });
        } else {
          setPgCheckoutActive(false);
        }
      } else {
        setErrorMsg(verifyRes?.message || (lang === 'hi' ? 'पेमेंट अभी पेंडिंग है। कृपया कुछ सेकंड बाद फिर जाँचें।' : 'Payment is still pending. Please wait a moment and tap Retry Verification again.'));
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message || 'Could not verify PhonePe payment status.');
    } finally {
      if (isMountedRef.current) setPgLoading(false);
    }
  };

  const handleSubmitUtr = async (e) => {
    e.preventDefault();
    if (!orderData?.order_id || submittingUtr) return;
    const cleaned = utrInput.trim();
    if (cleaned.length < 4) {
      setErrorMsg(lang === 'hi' ? 'कृपया कम से कम 4 अंकों का UPI रेफरेंस / UTR दर्ज करें।' : 'Please enter at least 4 characters of your UPI UTR / Reference.');
      return;
    }
    setErrorMsg('');
    setSubmittingUtr(true);
    try {
      const res = await submitCustomerUpiReference(
        orderData.order_id,
        cleaned,
        slug || info?.slug || '',
        orderData.tracking_token
      );
      if (!isMountedRef.current) return;
      setUtrSubmitted(true);
      if (typeof onPaymentUpdated === 'function') {
        onPaymentUpdated({
          payment_status: res?.payment_status || 'awaiting_verification',
          payment_method: 'upi_direct',
          payment_reference: res?.payment_reference || cleaned
        });
      }
    } catch (err) {
      if (isMountedRef.current) setErrorMsg(err?.message || 'Could not save reference');
    } finally {
      if (isMountedRef.current) setSubmittingUtr(false);
    }
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(8px)',
        zIndex: 21000,
        display: pgCheckoutActive ? 'none' : 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '410px',
          background: 'var(--theme-modal-bg, #FFFFFF)',
          color: 'var(--text-dark, #0F172A)',
          borderRadius: '20px',
          border: '1.5px solid var(--callout-border, rgba(245, 158, 11, 0.45))',
          boxShadow: '0 24px 50px rgba(0, 0, 0, 0.45)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={20} color="#D97706" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900 }}>
              {mode === 'phonepe_pg'
                ? (lang === 'hi' ? 'ऑनलाइन भुगतान (PhonePe)' : 'Complete Prepaid Payment')
                : (lang === 'hi' ? 'सीधा UPI भुगतान' : 'Pay via UPI App or QR')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '9999px',
              border: '1px solid var(--border-light, #CBD5E1)',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Amount + Silent Code */}
        <div style={{
          background: 'var(--callout-bg, #FFFBEB)',
          border: '1px solid var(--callout-border, #FDE68A)',
          borderRadius: '14px',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px'
        }}>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #64748B)', fontWeight: 700 }}>
              Order #{orderNum} • {orderData?.table_number}
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 900, color: 'var(--theme-price-color, #B45309)' }}>
              {currencySym}{displayAmount}
            </div>
          </div>
          {orderData?.delivery_code && (
            <div style={{
              background: '#090B10',
              color: '#FBBF24',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              padding: '5px 10px',
              borderRadius: '10px',
              fontSize: '0.78rem',
              fontWeight: 900,
              letterSpacing: '1px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}>
              <KeyRound size={12} />
              <span>{orderData.delivery_code}</span>
            </div>
          )}
        </div>

        {errorMsg && (
          <div style={{
            padding: '8px 12px',
            borderRadius: '10px',
            background: 'var(--alert-error-bg, #FEF2F2)',
            border: '1px solid var(--alert-error-border, #FECACA)',
            color: 'var(--alert-error-text, #B91C1C)',
            fontSize: '0.76rem',
            fontWeight: 700
          }}>
            {errorMsg}
          </div>
        )}

        {mode === 'phonepe_pg' ? (
          pgVerified ? (
            <div style={{ textAlign: 'center', padding: '12px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
              <CheckCircle2 size={44} color="#10B981" />
              <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#10B981' }}>
                {lang === 'hi' ? 'भुगतान सफल रहा!' : 'Payment Verified & Confirmed!'}
              </div>
              <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.8 }}>
                {lang === 'hi' ? 'आपका ऑर्डर किचन में भेज दिया गया है।' : 'Your order is confirmed and sent to the kitchen!'}
              </p>
              <button
                type="button"
                onClick={onClose}
                style={{
                  marginTop: '6px',
                  width: '100%',
                  padding: '11px',
                  borderRadius: '9999px',
                  border: 'none',
                  background: '#10B981',
                  color: '#FFFFFF',
                  fontWeight: 900,
                  cursor: 'pointer'
                }}
              >
                {lang === 'hi' ? 'लाइव स्टेटस देखें' : 'Track Live Order →'}
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                onClick={handleLaunchPg}
                disabled={pgLoading}
                style={{
                  width: '100%',
                  padding: '13px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)',
                  color: '#090B10',
                  fontSize: '0.94rem',
                  fontWeight: 900,
                  cursor: pgLoading ? 'wait' : 'pointer'
                }}
              >
                {pgLoading ? (lang === 'hi' ? 'PhonePe पेमेंट खुल रहा है...' : 'Opening PhonePe Checkout...') : `💳 ${lang === 'hi' ? 'PhonePe से पे करें' : 'Pay via PhonePe'} ${currencySym}${displayAmount}`}
              </button>
              {errorMsg && (
                <button
                  type="button"
                  onClick={handleRetryVerify}
                  disabled={pgLoading}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #10B981',
                    background: '#ECFDF5',
                    color: '#065F46',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: pgLoading ? 'wait' : 'pointer'
                  }}
                >
                  {lang === 'hi' ? '🔄 पेमेंट स्टेटस दोबारा जाँचें (Retry Verification)' : '🔄 Retry Verification'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                style={{
                  width: '100%',
                  padding: '9px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-light, #334155)',
                  background: 'transparent',
                  color: 'inherit',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {lang === 'hi' ? 'बाद में भुगतान करें / स्टेटस देखें' : 'Close & View Order Tracker'}
              </button>
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {upiQrDataUrl && (
              <div style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                padding: '12px',
                textAlign: 'center',
                alignSelf: 'center'
              }}>
                <img src={upiQrDataUrl} alt="Merchant UPI QR" style={{ width: '175px', height: '175px', display: 'block' }} />
                <div style={{ fontSize: '0.68rem', color: '#334155', fontWeight: 700, marginTop: '4px' }}>
                  {upiId}
                </div>
              </div>
            )}

            {upiDeepLink && (
              <a
                href={upiDeepLink}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, #10B981 0%, #059669 100%)',
                  color: '#FFFFFF',
                  fontWeight: 900,
                  fontSize: '0.90rem',
                  textDecoration: 'none'
                }}
              >
                <Smartphone size={17} />
                <span>{lang === 'hi' ? `UPI ऐप से ${currencySym}${displayAmount} भरें` : `Open GPay / PhonePe / Paytm (${currencySym}${displayAmount})`}</span>
                <ExternalLink size={14} />
              </a>
            )}

            <form onSubmit={handleSubmitUtr} style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px dashed rgba(148, 163, 184, 0.3)', paddingTop: '10px' }}>
              <label style={{ fontSize: '0.73rem', fontWeight: 800, opacity: 0.88 }}>
                {lang === 'hi' ? 'भुगतान के बाद UTR / ट्रांज़ैक्शन नंबर डालें (वैकल्पिक):' : 'Paid? Enter 12-digit UTR / Ref No. (helps instant counter verify):'}
              </label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  maxLength={40}
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  placeholder="e.g. 432819048211"
                  style={{
                    flex: 1,
                    padding: '9px 11px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-light, #CBD5E1)',
                    background: 'var(--theme-input-bg, #FFFFFF)',
                    color: 'var(--text-dark, #0F172A)',
                    fontSize: '0.84rem',
                    fontWeight: 700
                  }}
                />
                <button
                  type="submit"
                  disabled={submittingUtr}
                  style={{
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#F59E0B',
                    color: '#090B10',
                    fontWeight: 900,
                    fontSize: '0.78rem',
                    cursor: submittingUtr ? 'wait' : 'pointer'
                  }}
                >
                  {submittingUtr ? '...' : (utrSubmitted ? (lang === 'hi' ? '✓ सेव' : '✓ Saved') : (lang === 'hi' ? 'रेफरेंस भेजें' : 'Submit Ref'))}
                </button>
              </div>
              {utrSubmitted && (
                <div style={{ fontSize: '0.74rem', color: 'var(--alert-success-text, #059669)', fontWeight: 800 }}>
                  {lang === 'hi' ? '✓ UTR सेव हो गया! स्टाफ जल्द ही पेमेंट की पुष्टि करेगा।' : '✓ UTR saved! Staff will confirm receipt shortly.'}
                </div>
              )}
            </form>

            <button
              type="button"
              onClick={onClose}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                border: '1px solid var(--border-light, #334155)',
                background: 'transparent',
                color: 'inherit',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {lang === 'hi' ? 'हो गया — लाइव स्टेटस देखें' : 'Done — Track My Order'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
