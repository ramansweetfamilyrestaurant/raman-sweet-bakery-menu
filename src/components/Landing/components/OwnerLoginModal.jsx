import React from 'react';
import { X, KeyRound, Lock, ArrowLeft, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { TqSquareBadge, TouchQrWordmark } from '../../Common/TouchQrBrandLogo';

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
  onSubmitResetPassword
}) {
  const [supportPhone, setSupportPhone] = React.useState('919876543210');
  const [dynamicTrialDays, setDynamicTrialDays] = React.useState(16);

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
          background: 'linear-gradient(145deg, #0A2315 0%, #0F321E 100%)',
          border: '1.5px solid rgba(212, 175, 55, 0.5)',
          borderRadius: '24px',
          padding: '28px 20px', maxWidth: '420px', width: '100%', maxHeight: '90dvh', overflowY: 'auto', boxSizing: 'border-box',
          color: '#FFFFFF', boxShadow: '0 25px 60px rgba(0,0,0,0.85), 0 0 30px rgba(212, 175, 55, 0.15)',
          position: 'relative'
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            position: 'absolute', top: '14px', right: '14px',
            background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: '50%',
            width: '38px', height: '38px', color: '#FFF', cursor: 'pointer',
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
              width: '54px', height: '54px', borderRadius: '16px',
              background: 'rgba(212, 175, 55, 0.15)', border: '1px solid #D4AF37',
              color: '#FFD700', marginBottom: '12px'
            }}>
              <Lock size={26} />
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
              <TqSquareBadge size={54} />
            </div>
          )}

          <h2 id="owner-login-modal-title" style={{ fontSize: '1.35rem', fontWeight: 900, color: '#FFD700', margin: '0 0 6px 0', letterSpacing: '-0.3px' }}>
            {mode === 'forgot' ? 'Reset Admin Password' : <><TouchQrWordmark darkBg={true} /> <span style={{ color: '#FFF' }}>Business Login</span></>}
          </h2>

          <p style={{ fontSize: '0.84rem', color: '#94A3B8', margin: 0, lineHeight: 1.4 }}>
            {mode === 'forgot'
              ? 'Enter your business slug or username to verify account recovery via Super Admin WhatsApp support.'
              : 'Access your TouchQR digital ordering, operations & growth hub.'}
          </p>
        </div>

        {/* Mode Toggle Switcher */}
        <div style={{
          display: 'flex', background: 'rgba(0,0,0,0.3)', borderRadius: '12px',
          padding: '4px', marginBottom: '20px', border: '1px solid rgba(255,255,255,0.08)'
        }}>
          <button
            type="button"
            onClick={() => { setMode('login'); setErrMessage(''); setSuccessMessage(''); }}
            style={{
              flex: 1, padding: '8px 12px', border: 'none', borderRadius: '8px',
              fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer',
              background: mode === 'login' ? '#D4AF37' : 'transparent',
              color: mode === 'login' ? '#0A0A0A' : '#94A3B8',
              transition: 'all 0.2s ease'
            }}
          >
            🔑 Business Login
          </button>
          <button
            type="button"
            onClick={() => { setMode('forgot'); setErrMessage(''); setSuccessMessage(''); }}
            style={{
              flex: 1, padding: '8px 12px', border: 'none', borderRadius: '8px',
              fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer',
              background: mode === 'forgot' ? '#D4AF37' : 'transparent',
              color: mode === 'forgot' ? '#0A0A0A' : '#94A3B8',
              transition: 'all 0.2s ease'
            }}
          >
            🔒 Reset Password
          </button>
        </div>

        {/* Alert Notifications */}
        {successMessage && (
          <div style={{
            background: 'rgba(16, 185, 129, 0.18)', border: '1px solid #10B981', color: '#34D399',
            padding: '12px 14px', borderRadius: '12px', fontSize: '0.82rem', marginBottom: '18px', fontWeight: 700
          }}>
            {successMessage}
          </div>
        )}

        {errMessage && (
          <div style={{
            background: 'rgba(239, 68, 68, 0.18)', border: '1px solid #EF4444', color: '#F87171',
            padding: '12px 14px', borderRadius: '12px', fontSize: '0.82rem', marginBottom: '18px', fontWeight: 700
          }}>
            {errMessage}
          </div>
        )}

        {/* Login / Reset Password Form */}
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="owner-login-username" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 900, color: '#D4AF37', marginBottom: '6px', letterSpacing: '0.5px' }}>
              {mode === 'forgot' ? 'BUSINESS SLUG OR USERNAME *' : 'BUSINESS ADMIN USERNAME / EMAIL *'}
            </label>
            <input
              id="owner-login-username"
              type="text"
              required
              value={usernameInput}
              onChange={e => setUsernameInput(e.target.value)}
              placeholder={mode === 'forgot' ? 'e.g. business-slug or admin' : 'e.g. admin'}
              style={{
                width: '100%', padding: '12px 14px', borderRadius: '10px',
                border: '1px solid rgba(212, 175, 55, 0.4)', background: 'rgba(0,0,0,0.4)',
                color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
              }}
            />
          </div>

          {mode === 'forgot' ? (
            <div style={{
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1.5px solid rgba(16, 185, 129, 0.4)',
              borderRadius: '16px',
              padding: '18px 16px',
              textAlign: 'center',
              marginBottom: '20px'
            }}>
              <div style={{ fontWeight: 800, color: '#34D399', fontSize: '0.94rem', marginBottom: '8px' }}>
                🔒 Account Recovery Support
              </div>
              <p style={{ fontSize: '0.80rem', color: '#94A3B8', lineHeight: 1.5, margin: '0 0 16px 0' }}>
                For account protection and security, password recovery is verified directly via Super Admin support on WhatsApp. Click below to request credential assistance for your business.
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
                  padding: '12px 16px',
                  borderRadius: '12px',
                  background: '#059669',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  fontSize: '0.86rem',
                  textDecoration: 'none',
                  boxShadow: '0 4px 14px rgba(5, 150, 105, 0.35)',
                  boxSizing: 'border-box'
                }}
              >
                💬 Contact Support on WhatsApp
              </a>
            </div>
          ) : (
            <div style={{ marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label htmlFor="owner-login-password" style={{ fontSize: '0.75rem', fontWeight: 900, color: '#D4AF37', letterSpacing: '0.5px' }}>
                  PASSWORD *
                </label>
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setErrMessage(''); setSuccessMessage(''); }}
                  style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: '0.74rem', cursor: 'pointer', textDecoration: 'underline', minHeight: '36px', padding: '6px 8px' }}
                >
                  Forgot Password?
                </button>
              </div>
              <input
                id="owner-login-password"
                type="password"
                required
                value={passwordInput}
                onChange={e => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                style={{
                  width: '100%', padding: '12px 14px', borderRadius: '10px',
                  border: '1px solid rgba(212, 175, 55, 0.4)', background: 'rgba(0,0,0,0.4)',
                  color: '#FFFFFF', fontSize: '1rem', outline: 'none', boxSizing: 'border-box'
                }}
              />
            </div>
          )}

          {/* Action Button */}
          {mode === 'login' ? (
            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%', padding: '14px', borderRadius: '12px', border: 'none',
                background: 'linear-gradient(135deg, #FFD700 0%, #D4AF37 100%)',
                color: '#0A0A0A', fontSize: '0.95rem', fontWeight: 900, cursor: loading ? 'wait' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                boxShadow: '0 4px 18px rgba(212, 175, 55, 0.35)', transition: 'all 0.2s ease'
              }}
            >
              {loading ? (
                <span>Signing in...</span>
              ) : (
                <span>Sign In</span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => { setMode('login'); setErrMessage(''); setSuccessMessage(''); }}
              style={{
                width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid rgba(212, 175, 55, 0.3)',
                background: 'rgba(0,0,0,0.3)', color: '#FFD700', fontSize: '0.88rem', fontWeight: 800,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
              }}
            >
              ← Back to Business Sign In
            </button>
          )}
        </form>

        {/* Registration Link */}
        <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid rgba(255,255,255,0.08)', textAlign: 'center' }}>
          <span style={{ fontSize: '0.82rem', color: '#94A3B8' }}>Don't have a TouchQR account yet? </span>
          <a
            href="/register"
            onClick={(e) => {
              e.preventDefault();
              onClose();
              window.history.pushState({}, '', '/register');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            style={{ fontSize: '0.82rem', color: '#FFD700', fontWeight: 900, cursor: 'pointer', textDecoration: 'underline' }}
          >
            Start {dynamicTrialDays}-Day Free Trial →
          </a>
        </div>
      </div>
    </div>
  );
}
