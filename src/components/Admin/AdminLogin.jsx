import React, { useState, useEffect } from 'react';
import { Lock, User, KeyRound, ArrowLeft, ArrowRight, AlertCircle, Eye, EyeOff, Crown, RefreshCw, ShieldCheck } from 'lucide-react';
import { adminLogin } from '../../api/client';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';
import TurnstileWidget, { isTurnstileEnabled } from '../Common/TurnstileWidget';
import GoogleSignInButton, { isGoogleAuthEnabled } from '../Common/GoogleSignInButton';
import { isCustomDomainHost } from '../../utils/customerHelpers';

export default function AdminLogin({ onLoginSuccess, onCancel, restaurantName, targetSlug }) {
  const [mode, setMode] = useState('login'); // 'login' | 'forgot' | 'reset'
  const [resetToken, setResetToken] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [trialDays, setTrialDays] = useState(16);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  useEffect(() => {
    try {
      const rt = new URLSearchParams(window.location.search).get('reset_token');
      if (rt && rt.trim().length >= 32) {
        setResetToken(rt.trim());
        setMode('reset');
      }
    } catch { }
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) setSupportPhone(data.support_whatsapp);
        const td = parseInt(data?.default_trial_days, 10);
        if (Number.isFinite(td) && td > 0) setTrialDays(td);
      })
      .catch(console.error);
  }, []);

  const handleGoogleCredential = async (idToken) => {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: idToken, ...(targetSlug ? { slug: targetSlug } : {}) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message || data?.error || 'Google sign-in failed.');
        return;
      }
      onLoginSuccess(data);
    } catch {
      setError('Network error during Google sign-in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (mode === 'forgot') {
      const emailOrUser = username.trim();
      if (!emailOrUser || emailOrUser.length < 2) {
        setError('Please enter your registered email address or admin username.');
        return;
      }
      if (isTurnstileEnabled && !turnstileToken) {
        setError('Please complete the security check before continuing.');
        return;
      }
      setLoading(true);
      try {
        const res = await fetch('/api/admin/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailOrUser, ...(targetSlug ? { slug: targetSlug } : {}), ...(turnstileToken ? { turnstile_token: turnstileToken } : {}) })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.message || 'Unable to send reset link. You can use WhatsApp support below.');
          setTurnstileResetKey((k) => k + 1);
          return;
        }
        setSuccessMsg(data?.message || 'If an account matches that email or username, a reset link has been sent (valid for 15 minutes).');
        setTurnstileResetKey((k) => k + 1);
      } catch {
        setError('Network error. Please try again or contact WhatsApp support.');
        setTurnstileResetKey((k) => k + 1);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/.test(String(newPassword || ''))) {
        setError('Password must be at least 8 characters and include at least 1 letter and 1 number.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        const res = await fetch('/api/admin/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, new_password: newPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.message || 'Reset link is invalid or expired.');
          return;
        }
        setSuccessMsg(data?.message || 'Password updated! Please sign in with your new password.');
        setNewPassword('');
        setConfirmPassword('');
        setResetToken('');
        setMode('login');
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('reset_token');
          window.history.replaceState({}, '', url.toString());
        } catch { }
      } catch {
        setError('Network error resetting password.');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const searchSlug = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('slug') || '').trim() : '';
      const rawCandidate = targetSlug || searchSlug || (typeof window !== 'undefined' ? window.location.pathname.split('/')[1] : '');
      const slugToPass = ['touchqr-demo', 'menu', 'admin', 'login', 'register', 'default', 'null', 'undefined'].includes((rawCandidate || '').toLowerCase()) ? '' : rawCandidate;
      const data = await adminLogin(username.trim(), password, slugToPass);
      onLoginSuccess(data.token, data.username, data.slug, data.restaurant);
    } catch (err) {
      setError(err.message || 'Invalid admin credentials');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100dvh',
      boxSizing: 'border-box',
      background: 'linear-gradient(160deg, #FBF9F5 0%, #EAF5F0 100%)',
      fontFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px calc(24px + env(safe-area-inset-bottom, 0px))',
      position: 'relative',
      overflowX: 'hidden',
      overflowY: 'auto'
    }}>
      <div style={{
        background: '#FCFBF7',
        borderRadius: '22px',
        width: '100%',
        maxWidth: '430px',
        boxShadow: '0 24px 60px -24px rgba(7, 26, 18, 0.18)',
        border: '1px solid #DCD6CA',
        padding: 'clamp(24px, 5vw, 32px) clamp(18px, 5vw, 28px)',
        position: 'relative',
        zIndex: 2,
        boxSizing: 'border-box'
      }}>
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'center', margin: '0 auto 14px' }}>
            <TqSquareBadge size={52} />
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 12px', borderRadius: '999px', background: '#EAF5F0', color: '#0E6B4B', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.07em', border: '1px solid rgba(14, 107, 75, 0.18)', marginBottom: '10px' }}>
            BUSINESS ADMIN
          </div>

          <h1 style={{
            fontSize: 'clamp(1.22rem, 3.8vw, 1.45rem)',
            fontWeight: 800,
            color: '#171A1F',
            margin: '0 0 4px 0',
            letterSpacing: '-0.02em',
            overflowWrap: 'anywhere'
          }}>
            {mode === 'reset' ? 'Set New Password' : mode === 'forgot' ? 'Reset Password' : (restaurantName ? `${restaurantName}` : <>Sign in to <TouchQrWordmark darkBg={false} /></>)}
          </h1>
          <p style={{ fontSize: 'clamp(0.8rem, 2.2vw, 0.88rem)', color: '#667085', margin: 0, fontWeight: 500, lineHeight: 1.45 }}>
            {mode === 'reset'
              ? 'Choose a strong password for your Admin account'
              : mode === 'forgot'
                ? 'Account Recovery & Password Assistance'
                : (restaurantName ? 'Business Admin Control Panel' : 'Business Operations, Ordering & Growth Platform')}
          </p>
        </div>

        {/* Form Alerts */}
        {successMsg && (
          <div style={{
            background: '#ECFDF5', border: '1px solid #6EE7B7',
            borderRadius: '12px', padding: '10px 14px', marginBottom: '16px',
            color: '#065F46', fontSize: '0.82rem', textAlign: 'center', fontWeight: 700
          }}>
            {successMsg}
          </div>
        )}

        {error && (
          <div style={{
            background: '#FEF2F2',
            border: '1px solid #FCA5A5',
            borderRadius: '12px',
            padding: '10px 14px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#991B1B',
            fontSize: '0.82rem',
            fontWeight: 700
          }}>
            <AlertCircle size={16} color="#991B1B" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {mode !== 'reset' && (
          <div>
            <label
              htmlFor="admin-username-input"
              style={{
                display: 'block',
                fontSize: 'clamp(0.7rem, 2vw, 0.76rem)',
                fontWeight: 800,
                color: '#334155',
                marginBottom: '6px',
                letterSpacing: '0.02em',
                textTransform: 'uppercase'
              }}
            >
              {mode === 'forgot' ? 'Registered Email, Mobile or Username' : 'MOBILE, EMAIL OR USERNAME'}
            </label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <User size={18} color="#94A3B8" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
              <input
                id="admin-username-input"
                type="text"
                required
                autoComplete={mode === 'forgot' ? 'email' : 'username'}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'forgot' ? 'you@business.com or 9876543210' : '9876543210 or you@business.com'}
                style={{
                  width: '100%',
                  height: '46px',
                  paddingTop: '10px',
                  paddingBottom: '10px',
                  paddingLeft: '44px',
                  paddingRight: '14px',
                  fontSize: '1rem',
                  fontWeight: 600,
                  borderRadius: '12px',
                  border: '1.5px solid #CBD5E1',
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = '#0E6B4B';
                  e.target.style.boxShadow = '0 0 0 3px rgba(22, 122, 85, 0.14)';
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = '#CBD5E1';
                  e.target.style.boxShadow = 'none';
                }}
              />
            </div>
          </div>
          )}

          {mode === 'reset' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '6px', letterSpacing: '0.02em', textTransform: 'uppercase' }}>NEW PASSWORD</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars (letter + number)"
                    required
                    style={{ width: '100%', height: '46px', padding: '10px 42px 10px 14px', borderRadius: '12px', border: '1.5px solid #CBD5E1', fontSize: '1rem', fontWeight: 600, boxSizing: 'border-box', outline: 'none', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' }}
                    onFocus={(e) => { e.target.style.borderColor = '#0E6B4B'; e.target.style.boxShadow = '0 0 0 3px rgba(22, 122, 85, 0.14)'; }}
                    onBlur={(e) => { e.target.style.borderColor = '#CBD5E1'; e.target.style.boxShadow = 'none'; }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(p => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{ position: 'absolute', right: '10px', background: 'none', border: 'none', color: '#64748B', cursor: 'pointer', display: 'flex', padding: '4px' }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '6px', letterSpacing: '0.02em', textTransform: 'uppercase' }}>CONFIRM PASSWORD</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                  style={{ width: '100%', height: '46px', padding: '10px 14px', borderRadius: '12px', border: '1.5px solid #CBD5E1', fontSize: '1rem', fontWeight: 600, boxSizing: 'border-box', outline: 'none', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' }}
                  onFocus={(e) => { e.target.style.borderColor = '#D4AF37'; e.target.style.boxShadow = '0 0 0 3px rgba(212, 175, 55, 0.2)'; }}
                  onBlur={(e) => { e.target.style.borderColor = '#CBD5E1'; e.target.style.boxShadow = 'none'; }}
                />
              </div>
              {confirmPassword && (
                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: newPassword === confirmPassword ? '#0E6B4B' : '#DC2626' }}>
                  {newPassword === confirmPassword ? '✓ Passwords match' : '⚠️ Passwords do not match'}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '46px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0E6B4B',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.75 : 1
                }}
              >
                {loading ? 'Updating...' : 'Save New Password'}
              </button>
              <button
                type="button"
                onClick={() => { setMode('forgot'); setError(''); setSuccessMsg(''); }}
                style={{ background: 'none', border: 'none', color: '#0E6B4B', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', padding: '4px' }}
              >
                Link expired? Request a new reset link →
              </button>
            </div>
          ) : mode === 'forgot' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileResetKey} />
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '46px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0E6B4B',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.75 : 1
                }}
              >
                {loading ? 'Sending Reset Link...' : 'Send Reset Link'}
              </button>
              <div style={{ textAlign: 'center', fontSize: '0.76rem', color: '#667085' }}>
                No email linked?{' '}
                {(() => {
                  const cleanSp = String(supportPhone || '').replace(/[^0-9]/g, '');
                  return cleanSp.length >= 10 ? (
                    <a
                      href={`https://wa.me/${cleanSp}?text=${encodeURIComponent('Hello Super Admin, I am requesting password recovery assistance for my business: ' + (restaurantName || targetSlug || ''))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'none' }}
                    >
                      WhatsApp Support →
                    </a>
                  ) : (
                    <a href="/contact" style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'none' }}>
                      Contact Support →
                    </a>
                  );
                })()}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label
                  htmlFor="admin-password-input"
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: '#171A1F',
                    letterSpacing: '0.02em',
                    textTransform: 'uppercase'
                  }}
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setError(''); setSuccessMsg(''); }}
                  style={{
                    background: 'none', border: 'none', color: '#0E6B4B',
                    fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', padding: '2px 4px', lineHeight: 1.2
                  }}
                >
                  Forgot Password?
                </button>
              </div>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <KeyRound size={18} color="#94A3B8" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                <input
                  id="admin-password-input"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  style={{
                    width: '100%',
                    height: '46px',
                    paddingTop: '10px',
                    paddingBottom: '10px',
                    paddingLeft: '44px',
                    paddingRight: '42px',
                    fontSize: '1rem',
                    fontWeight: 600,
                    borderRadius: '12px',
                    border: '1.5px solid #CBD5E1',
                    outline: 'none',
                    boxSizing: 'border-box',
                    transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = '#0E6B4B';
                    e.target.style.boxShadow = '0 0 0 3px rgba(22, 122, 85, 0.14)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = '#CBD5E1';
                    e.target.style.boxShadow = 'none';
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{
                    position: 'absolute',
                    right: '6px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#94A3B8',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '36px',
                    minHeight: '36px',
                    padding: '4px'
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
          )}

          {mode === 'login' && (
            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                height: '46px',
                marginTop: '4px',
                borderRadius: '999px',
                background: '#071A12',
                color: '#FAF8F3',
                border: 'none',
                fontSize: '0.94rem',
                fontWeight: 600,
                fontFamily: 'inherit',
                boxShadow: '0 10px 26px -12px rgba(7, 26, 18, 0.58)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.75 : 1,
                transition: 'all 0.15s ease'
              }}
            >
              {loading ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Sign In</span>
              )}
            </button>
          )}

          {mode === 'login' && isGoogleAuthEnabled && !(typeof window !== 'undefined' && isCustomDomainHost(window.location.hostname)) && (
            <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#94A3B8', fontSize: '0.72rem', fontWeight: 700 }}>
                <span style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
                <span>OR</span>
                <span style={{ flex: 1, height: '1px', background: '#E2E8F0' }} />
              </div>
              <GoogleSignInButton onCredential={handleGoogleCredential} text="signin_with" disabled={loading} />
            </div>
          )}

          {mode === 'forgot' ? (
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); setSuccessMsg(''); }}
              style={{
                width: '100%', padding: '10px', color: '#0E6B4B',
                fontSize: '0.84rem', fontWeight: 700, border: 'none', background: 'none', cursor: 'pointer'
              }}
            >
              ← Back to Business Sign In
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onCancel}
                style={{
                  width: '100%',
                  padding: '8px',
                  color: '#64748B',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer'
                }}
              >
                <ArrowLeft size={15} /> {restaurantName || targetSlug ? 'Return to Menu' : 'Back to Home'}
              </button>
              {!restaurantName && !targetSlug && mode === 'login' && (
                <div style={{ textAlign: 'center', paddingTop: '10px', borderTop: '1px solid #E6E8EB', fontSize: '0.8rem', color: '#667085', fontWeight: 600 }}>
                  New to TouchQR?{' '}
                  <a href="/register" style={{ color: '#0E6B4B', fontWeight: 700, textDecoration: 'none' }}>
                    Start {trialDays}-day free trial →
                  </a>
                </div>
              )}
            </>
          )}
        </form>
      </div>
    </div>
  );
}

