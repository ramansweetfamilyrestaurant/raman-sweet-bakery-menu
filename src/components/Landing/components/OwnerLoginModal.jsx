import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowLeft, ArrowRight, Eye, EyeOff, User, MessageCircle } from 'lucide-react';
import { TqSquareBadge } from '../../Common/TouchQrBrandLogo';
import GoogleSignInButton, { isGoogleAuthEnabled } from '../../Common/GoogleSignInButton';
import TurnstileWidget, { isTurnstileEnabled } from '../../Common/TurnstileWidget';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

export default function OwnerLoginModal({
  show,
  onClose,
  mode,
  setMode,
  usernameInput,
  setUsernameInput,
  passwordInput,
  setPasswordInput,
  newPasswordInput,
  setNewPasswordInput,
  errMessage,
  setErrMessage,
  successMessage,
  setSuccessMessage,
  loading,
  onSubmitLogin,
  onSubmitResetPassword,
  onGoogleLogin,
  trialDays = 16
}) {
  const [supportPhone, setSupportPhone] = React.useState('');
  const [dynamicTrialDays, setDynamicTrialDays] = React.useState(trialDays);
  const [showPassword, setShowPassword] = React.useState(false);
  const [turnstileToken, setTurnstileToken] = React.useState('');
  const [turnstileResetKey, setTurnstileResetKey] = React.useState(0);

  React.useEffect(() => {
    if (!show) {
      setShowPassword(false);
      setTurnstileToken('');
    }
  }, [show]);

  React.useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) {
          setSupportPhone(String(data.support_whatsapp));
        }
        const td = parseInt(data?.default_trial_days, 10);
        if (Number.isFinite(td) && td > 0) setDynamicTrialDays(td);
      })
      .catch(() => { });
  }, []);

  React.useEffect(() => {
    if (!show) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => {
      if (typeof document !== 'undefined') {
        const el = document.getElementById('owner-login-username');
        if (el) el.focus();
      }
    }, 60);
    const handleEsc = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleEsc);
      if (typeof document !== 'undefined') document.body.style.overflow = prevOverflow;
    };
  }, [show, onClose]);

  const cleanSupportPhone = supportPhone.replace(/[^0-9]/g, '');

  const handleSupportFallback = (e) => {
    if (cleanSupportPhone.length >= 10) return;
    e.preventDefault();
    onClose?.();
    window.history.pushState({}, '', '/contact');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === 'login') {
      onSubmitLogin(e);
      return;
    }
    if (isTurnstileEnabled && !turnstileToken) {
      if (setErrMessage) setErrMessage('Please complete the security check before continuing.');
      return;
    }
    if (typeof onSubmitResetPassword === 'function') {
      await onSubmitResetPassword(e, turnstileToken);
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
    }
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="owner-login-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: LUXURY_EASE }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10050,
            background: 'rgba(7, 26, 18, 0.78)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="owner-login-modal-title"
            className="tq-auth-card"
            onClick={e => e.stopPropagation()}
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={LUXURY_SPRING}
            style={{
              background: '#FAFAF8',
              border: '1px solid rgba(200, 164, 93, 0.38)',
              borderRadius: '24px',
              padding: '30px 26px 26px',
              maxWidth: '428px',
              width: '100%',
              maxHeight: '90dvh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              color: '#111C17',
              fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
              boxShadow: '0 32px 72px -20px rgba(4, 16, 11, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
              position: 'relative',
              backgroundImage: 'radial-gradient(ellipse 85% 45% at 50% 0%, rgba(200, 164, 93, 0.10), transparent 72%)'
            }}
          >
            <style>{`
              .tq-auth-card .tq-auth-input:focus {
                border-color: #0E6B4B !important;
                box-shadow: 0 0 0 3px rgba(14, 107, 75, 0.14), inset 0 1px 2px rgba(7, 26, 18, 0.03) !important;
              }
              .tq-auth-card .tq-auth-close:hover {
                background: #F3F1EB !important;
                color: #111C17 !important;
                border-color: #C8A45D !important;
              }
              .tq-auth-card .tq-auth-primary:hover:not(:disabled) {
                background: #0D291D !important;
                transform: translateY(-1px);
              }
              .tq-auth-card .tq-auth-primary:active:not(:disabled) {
                transform: scale(0.985);
              }
              .tq-auth-card button:focus-visible,
              .tq-auth-card a:focus-visible {
                outline: 2px solid #0E6B4B;
                outline-offset: 2px;
              }
            `}</style>
            {/* Close Button */}
            <button
              type="button"
              className="tq-auth-close"
              onClick={onClose}
              style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                background: '#FFFFFF',
                border: '1px solid #E6E2DA',
                borderRadius: '50%',
                width: '36px',
                height: '36px',
                color: '#5A6560',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.18s ease'
              }}
              aria-label="Close modal"
            >
              <X size={17} />
            </button>

            {/* Brand Icon & Header */}
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
                <TqSquareBadge size={48} />
              </div>

              <div style={{ marginBottom: '8px' }}>
                <span style={{
                  display: 'inline-block',
                  padding: '3px 11px',
                  borderRadius: '999px',
                  background: '#EAF5F0',
                  border: '1px solid rgba(14, 107, 75, 0.18)',
                  color: '#0E6B4B',
                  fontSize: '0.67rem',
                  fontWeight: 700,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase'
                }}>
                  {mode === 'forgot' ? 'Account Recovery' : 'Owner Workspace'}
                </span>
              </div>

              <h2
                id="owner-login-modal-title"
                style={{
                  fontSize: '1.42rem',
                  fontWeight: 700,
                  color: '#111C17',
                  margin: '0 0 6px 0',
                  letterSpacing: '-0.025em',
                  lineHeight: 1.2
                }}
              >
                {mode === 'forgot' ? (
                  <>Reset your <em style={{ fontFamily: "'Playfair Display', Georgia, serif", fontStyle: 'italic', fontWeight: 600, color: '#0E6B4B' }}>password</em></>
                ) : (
                  <>Welcome back to <span style={{ color: '#0E6B4B', fontWeight: 800 }}>Touch</span><span style={{ color: '#C8A45D', fontWeight: 800 }}>QR</span></>
                )}
              </h2>

              <p style={{ fontSize: '0.84rem', color: '#5A6560', margin: 0, lineHeight: 1.48 }}>
                {mode === 'forgot'
                  ? 'Enter your registered mobile, email, or username to recover access.'
                  : 'Sign in to manage orders, menus, staff & live kitchen screens.'}
              </p>
            </div>

            {/* Alert Notifications */}
            <AnimatePresence initial={false}>
              {successMessage && (
                <motion.div
                  key="auth-success"
                  role="status"
                  aria-live="polite"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  style={{
                    background: '#EAF5F0',
                    border: '1px solid rgba(14, 107, 75, 0.28)',
                    color: '#0E6B4B',
                    padding: '11px 14px',
                    borderRadius: '12px',
                    fontSize: '0.82rem',
                    marginBottom: '16px',
                    fontWeight: 600
                  }}
                >
                  {successMessage}
                </motion.div>
              )}

              {errMessage && (
                <motion.div
                  key="auth-error"
                  role="alert"
                  aria-live="polite"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  style={{
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#B91C1C',
                    padding: '11px 14px',
                    borderRadius: '12px',
                    fontSize: '0.82rem',
                    marginBottom: '16px',
                    fontWeight: 600
                  }}
                >
                  {errMessage}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Login / Reset Password Form */}
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: '15px' }}>
                <label
                  htmlFor="owner-login-username"
                  style={{
                    display: 'block',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: '#3E4A44',
                    marginBottom: '6px',
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase'
                  }}
                >
                  {mode === 'forgot' ? 'Registered Email, Mobile or Username' : 'Mobile, Email or Username *'}
                </label>
                <div style={{ position: 'relative' }}>
                  {mode === 'forgot' && (
                    <User size={16} color="#8D9892" style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                  )}
                  <input
                    id="owner-login-username"
                    name="username"
                    autoComplete="username"
                    className="tq-auth-input"
                    type="text"
                    required
                    value={usernameInput}
                    onChange={e => setUsernameInput(e.target.value)}
                    placeholder={mode === 'forgot' ? 'you@business.com or 9876543210' : '9876543210 or you@business.com'}
                    style={{
                      width: '100%',
                      padding: mode === 'forgot' ? '12px 14px 12px 40px' : '12px 14px',
                      borderRadius: '12px',
                      border: '1px solid #DCD6CA',
                      background: '#FFFFFF',
                      color: '#111C17',
                      fontSize: '0.96rem',
                      fontFamily: 'inherit',
                      outline: 'none',
                      boxSizing: 'border-box',
                      boxShadow: 'inset 0 1px 2px rgba(7, 26, 18, 0.03)'
                    }}
                  />
                </div>
              </div>

              {mode === 'forgot' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '10px' }}>
                  {isTurnstileEnabled && (
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      <TurnstileWidget resetKey={turnstileResetKey} onToken={setTurnstileToken} />
                    </div>
                  )}
                  <button
                    type="submit"
                    className="tq-auth-primary"
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '13px 20px',
                      borderRadius: '999px',
                      border: 'none',
                      background: '#071A12',
                      color: '#FAF8F3',
                      fontSize: '0.92rem',
                      fontWeight: 600,
                      fontFamily: 'inherit',
                      cursor: loading ? 'wait' : 'pointer',
                      boxShadow: '0 10px 24px -12px rgba(7, 26, 18, 0.55)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '7px'
                    }}
                  >
                    {loading ? 'Sending Reset Link...' : <><span>Send Reset Link</span><ArrowRight size={15} /></>}
                  </button>
                  <div style={{ textAlign: 'center', fontSize: '0.78rem', color: '#5A6560', paddingTop: '2px' }}>
                    No email linked?{' '}
                    <a
                      href={cleanSupportPhone.length >= 10
                        ? `https://wa.me/${cleanSupportPhone}?text=${encodeURIComponent('Hello TouchQR Support, I need password recovery assistance for my business: ' + (usernameInput || ''))}`
                        : '/contact'}
                      target={cleanSupportPhone.length >= 10 ? '_blank' : undefined}
                      rel={cleanSupportPhone.length >= 10 ? 'noopener noreferrer' : undefined}
                      onClick={handleSupportFallback}
                      style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      <MessageCircle size={12} /> {cleanSupportPhone.length >= 10 ? 'WhatsApp Support →' : 'Contact Support →'}
                    </a>
                  </div>
                </div>
              ) : (
                <div style={{ marginBottom: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label
                      htmlFor="owner-login-password"
                      style={{ fontSize: '0.7rem', fontWeight: 700, color: '#3E4A44', letterSpacing: '0.06em', textTransform: 'uppercase' }}
                    >
                      Password *
                    </label>
                    <button
                      type="button"
                      onClick={() => { setMode('forgot'); setErrMessage(''); setSuccessMessage(''); }}
                      style={{ background: 'none', border: 'none', color: '#0E6B4B', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', padding: '2px 0', fontFamily: 'inherit' }}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <input
                      id="owner-login-password"
                      name="password"
                      autoComplete="current-password"
                      className="tq-auth-input"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={passwordInput}
                      onChange={e => setPasswordInput(e.target.value)}
                      placeholder="Enter your password"
                      style={{
                        width: '100%',
                        padding: '12px 44px 12px 14px',
                        borderRadius: '12px',
                        border: '1px solid #DCD6CA',
                        background: '#FFFFFF',
                        color: '#111C17',
                        fontSize: '0.96rem',
                        fontFamily: 'inherit',
                        outline: 'none',
                        boxSizing: 'border-box',
                        boxShadow: 'inset 0 1px 2px rgba(7, 26, 18, 0.03)'
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(p => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        color: '#6B7771',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '6px'
                      }}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>
              )}

              {/* Action Button */}
              {mode === 'login' ? (
                <>
                  <button
                    type="submit"
                    className="tq-auth-primary"
                    disabled={loading}
                    style={{
                      width: '100%',
                      padding: '13px 20px',
                      borderRadius: '999px',
                      border: 'none',
                      background: '#071A12',
                      color: '#FAF8F3',
                      fontSize: '0.94rem',
                      fontWeight: 600,
                      fontFamily: 'inherit',
                      cursor: loading ? 'wait' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 10px 26px -12px rgba(7, 26, 18, 0.58)',
                      transition: 'transform 0.18s ease, background-color 0.18s ease'
                    }}
                  >
                    {loading ? (
                      <span>Signing in...</span>
                    ) : (
                      <><span>Sign in to dashboard</span><ArrowRight size={15} /></>
                    )}
                  </button>
                  {isGoogleAuthEnabled && onGoogleLogin && (
                    <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '11px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#8D9892', fontSize: '0.69rem', fontWeight: 700, letterSpacing: '0.06em' }}>
                        <span style={{ flex: 1, height: '1px', background: '#E6E2DA' }} />
                        <span>OR</span>
                        <span style={{ flex: 1, height: '1px', background: '#E6E2DA' }} />
                      </div>
                      <GoogleSignInButton onCredential={onGoogleLogin} text="signin_with" disabled={loading} />
                    </div>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => { setMode('login'); setErrMessage(''); setSuccessMessage(''); }}
                  style={{
                    width: '100%',
                    padding: '9px',
                    borderRadius: '999px',
                    border: 'none',
                    background: 'none',
                    color: '#0E6B4B',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    fontFamily: 'inherit',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  <ArrowLeft size={14} /> Back to Business Sign In
                </button>
              )}
            </form>

            {/* Registration Link */}
            <div style={{ marginTop: '22px', paddingTop: '16px', borderTop: '1px solid #E6E2DA', textAlign: 'center' }}>
              <span style={{ fontSize: '0.82rem', color: '#5A6560' }}>New to TouchQR? </span>
              <a
                href="/register"
                onClick={(e) => {
                  e.preventDefault();
                  onClose();
                  window.history.pushState({}, '', '/register');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }}
                style={{ fontSize: '0.82rem', color: '#0E6B4B', fontWeight: 700, cursor: 'pointer', textDecoration: 'none', whiteSpace: 'nowrap' }}
              >
                Start {dynamicTrialDays}-day free trial →
              </a>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
