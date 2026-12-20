import React from 'react';
import { X, KeyRound, Lock, ArrowLeft, ArrowRight, ShieldCheck, Sparkles, Eye, EyeOff } from 'lucide-react';
import { TqSquareBadge, TouchQrWordmark } from '../../Common/TouchQrBrandLogo';
import GoogleSignInButton, { isGoogleAuthEnabled } from '../../Common/GoogleSignInButton';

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
  onGoogleLogin
}) {
  const [supportPhone, setSupportPhone] = React.useState('919876543210');
  const [dynamicTrialDays, setDynamicTrialDays] = React.useState(16);
  const [showPassword, setShowPassword] = React.useState(false);

  React.useEffect(() => {
    if (!show) setShowPassword(false);
  }, [show]);

  React.useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) {
          setSupportPhone(data.support_whatsapp);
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
    }, 30);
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

  if (!show) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (mode === 'login') {
      onSubmitLogin(e);
    } else {
      const cleanWa = (supportPhone || '919876543210').replace(/[^0-9]/g, '');
      const waUrl = `https://wa.me/${cleanWa}?text=${encodeURIComponent('Hello Super Admin, I am requesting password recovery assistance for my TouchQR business: ' + (usernameInput || ''))}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (setSuccessMessage) setSuccessMessage('Opening WhatsApp support for password recovery...');
    }
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 10050,
        background: 'rgba(5, 19, 10, 0.88)', backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="owner-login-modal-title"
        onClick={e => e.stopPropagation()}
        style={{
          background: '#FFFFFF',
          border: '1px solid #E6E8EB',
          borderRadius: '16px',
          padding: '28px 22px', maxWidth: '420px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
          color: '#171A1F',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.18)',
          position: 'relative'
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            position: 'absolute', top: '14px', right: '14px',
            background: '#F6F7F8', border: '1px solid #E6E8EB', borderRadius: '50%',
            width: '36px', height: '36px', color: '#667085', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'all 0.2s ease'
          }}
          aria-label="Close modal"
        >
          <X size={18} />
        </button>

        {/* Brand Icon & Header */}
        <div style={{ textAlign: 'center', marginBottom: '18px' }}>
          {mode === 'forgot' ? (
            <div style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: '52px', height: '52px', borderRadius: '12px',
              background: '#EAF4EE', border: '1px solid #C6E3D5',
              color: '#167A55', marginBottom: '12px'
            }}>
              <Lock size={24} />
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
              <TqSquareBadge size={52} />
            </div>
          )}

          <h2 id="owner-login-modal-title" style={{ fontSize: '1.3rem', fontWeight: 800, color: '#171A1F', margin: '0 0 6px 0', letterSpacing: '-0.3px' }}>
            {mode === 'forgot' ? 'Reset Admin Password' : <><TouchQrWordmark darkBg={false} /> <span style={{ color: '#171A1F' }}>Business Login</span></>}
          </h2>

          <p style={{ fontSize: '0.84rem', color: '#667085', margin: 0, lineHeight: 1.45 }}>
            {mode === 'forgot'
              ? 'Enter your registered Email, Mobile, or Username to receive a 15-minute password reset link.'
              : 'Access your TouchQR digital ordering, operations & growth hub.'}
          </p>
        </div>

        {/* Mode Toggle Switcher */}
        <div style={{
          display: 'flex', background: '#F6F7F8', borderRadius: '10px',
          padding: '4px', marginBottom: '20px', border: '1px solid #E6E8EB'
        }}>
          <button
            type="button"
            onClick={() => { setMode('login'); setErrMessage(''); setSuccessMessage(''); }}
            style={{
              flex: 1, padding: '8px 12px', border: 'none', borderRadius: '8px',
              fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
              background: mode === 'login' ? '#167A55' : 'transparent',
              color: mode === 'login' ? '#FFFFFF' : '#667085',
              transition: 'all 0.2s ease'
            }}
          >
            Business Login
          </button>
          <button
            type="button"
            onClick={() => { setMode('forgot'); setErrMessage(''); setSuccessMessage(''); }}
            style={{
              flex: 1, padding: '8px 12px', border: 'none', borderRadius: '8px',
              fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
              background: mode === 'forgot' ? '#167A55' : 'transparent',
              color: mode === 'forgot' ? '#FFFFFF' : '#667085',
              transition: 'all 0.2s ease'
            }}
          >
            Reset Password
          </button>
        </div>

        {/* Alert Notifications */}
        {successMessage && (
          <div style={{
            background: '#EAF4EE', border: '1px solid #C6E3D5', color: '#167A55',
            padding: '12px 14px', borderRadius: '10px', fontSize: '0.82rem', marginBottom: '18px', fontWeight: 700
          }}>
            {successMessage}
          </div>
        )}

        {errMessage && (
          <div style={{
            background: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626',
            padding: '12px 14px', borderRadius: '10px', fontSize: '0.82rem', marginBottom: '18px', fontWeight: 700
          }}>
            {errMessage}
          </div>
        )}

        {/* Login / Reset Password Form */}
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="owner-login-username" style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#171A1F', marginBottom: '6px', letterSpacing: '0.03em' }}>
              {mode === 'forgot' ? 'BUSINESS SLUG OR USERNAME *' : 'MOBILE, EMAIL OR USERNAME *'}
            </label>
            <input
              id="owner-login-username"
              type="text"
              required
              value={usernameInput}
              onChange={e => setUsernameInput(e.target.value)}
              placeholder={mode === 'forgot' ? 'e.g. you@business.com or 9876543210' : 'e.g. 9876543210 or you@business.com'}
              style={{
                width: '100%', padding: '11px 14px', borderRadius: '10px',
                border: '1px solid #E6E8EB', background: '#FFFFFF',
                color: '#171A1F', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
              }}
            />
          </div>

          {mode === 'forgot' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '12px' }}>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', padding: '13px', borderRadius: '10px', border: 'none',
                  background: '#167A55',
                  color: '#FFFFFF', fontSize: '0.95rem', fontWeight: 700, cursor: loading ? 'wait' : 'pointer'
                }}
              >
                {loading ? 'Sending Reset Link...' : 'Send Reset Link'}
              </button>
              <div style={{
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                padding: '12px 14px',
                textAlign: 'center'
              }}>
                <p style={{ fontSize: '0.76rem', color: '#64748B', lineHeight: 1.45, margin: '0 0 10px 0' }}>
                  No email linked or need manual recovery?
                </p>
                <a
                  href={`https://wa.me/${(supportPhone || '919876543210').replace(/[^0-9]/g, '')}?text=${encodeURIComponent('Hello Super Admin, I am requesting password recovery assistance for my TouchQR business: ' + (usernameInput || ''))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: '#EAF4EE',
                    border: '1px solid #C6E3D5',
                    color: '#167A55',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    textDecoration: 'none',
                    boxSizing: 'border-box'
                  }}
                >
                  Contact Support on WhatsApp
                </a>
              </div>
            </div>
          ) : (
            <div style={{ marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label htmlFor="owner-login-password" style={{ fontSize: '0.74rem', fontWeight: 700, color: '#171A1F', letterSpacing: '0.03em' }}>
                  PASSWORD *
                </label>
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setErrMessage(''); setSuccessMessage(''); }}
                  style={{ background: 'none', border: 'none', color: '#167A55', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', minHeight: '36px', padding: '6px 8px' }}
                >
                  Forgot Password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  id="owner-login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={passwordInput}
                  onChange={e => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  style={{
                    width: '100%', padding: '11px 42px 11px 14px', borderRadius: '10px',
                    border: '1px solid #E6E8EB', background: '#FFFFFF',
                    color: '#171A1F', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(p => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', color: '#64748B', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px'
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}

          {/* Action Button */}
          {mode === 'login' ? (
            <>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', padding: '13px', borderRadius: '10px', border: 'none',
                  background: '#167A55',
                  color: '#FFFFFF', fontSize: '0.95rem', fontWeight: 700, cursor: loading ? 'wait' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  transition: 'all 0.2s ease'
                }}
              >
                {loading ? (
                  <span>Signing in...</span>
                ) : (
                  <span>Sign In</span>
                )}
              </button>
              {isGoogleAuthEnabled && onGoogleLogin && (
                <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#94A3B8', fontSize: '0.72rem', fontWeight: 700 }}>
                    <span style={{ flex: 1, height: '1px', background: '#E6E8EB' }} />
                    <span>OR</span>
                    <span style={{ flex: 1, height: '1px', background: '#E6E8EB' }} />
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
                width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E6E8EB',
                background: '#F6F7F8', color: '#171A1F', fontSize: '0.88rem', fontWeight: 700,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
              }}
            >
              ← Back to Business Sign In
            </button>
          )}
        </form>

        {/* Registration Link */}
        <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #E6E8EB', textAlign: 'center' }}>
          <span style={{ fontSize: '0.82rem', color: '#667085' }}>Don't have a TouchQR account yet? </span>
          <a
            href="/register"
            onClick={(e) => {
              e.preventDefault();
              onClose();
              window.history.pushState({}, '', '/register');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            style={{ fontSize: '0.82rem', color: '#167A55', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
          >
            Start {dynamicTrialDays}-Day Free Trial →
          </a>
        </div>
      </div>
    </div>
  );
}
