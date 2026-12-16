import React, { useState, useEffect } from 'react';
import { Lock, User, KeyRound, ArrowLeft, ArrowRight, AlertCircle, Eye, EyeOff, Crown, RefreshCw, ShieldCheck } from 'lucide-react';
import { adminLogin } from '../../api/client';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';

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
  const [supportPhone, setSupportPhone] = useState('919876543210');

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
      })
      .catch(console.error);
  }, []);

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
      setLoading(true);
      try {
        const res = await fetch('/api/admin/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailOrUser, ...(targetSlug ? { slug: targetSlug } : {}) })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.message || 'Unable to send reset link. You can use WhatsApp support below.');
          return;
        }
        setSuccessMsg(data?.message || 'If an account matches that email or username, a reset link has been sent (valid for 15 minutes).');
      } catch {
        setError('Network error. Please try again or contact WhatsApp support.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (newPassword.length < 6) {
        setError('Password must be at least 6 characters.');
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
      background: 'linear-gradient(135deg, #05140B 0%, #0A2315 50%, #164E2A 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px calc(24px + env(safe-area-inset-bottom, 0px))',
      position: 'relative',
      overflowX: 'hidden',
      overflowY: 'auto'
    }}>
      {/* Background Ambient Glow */}
      <div style={{
        position: 'absolute', width: 'min(380px, 90vw)', height: 'min(380px, 90vw)',
        borderRadius: '50%', background: 'radial-gradient(circle, rgba(212,175,55,0.15) 0%, rgba(0,0,0,0) 70%)',
        top: '10%', left: '20%', pointerEvents: 'none'
      }} />

      <div style={{
        background: '#FFFFFF',
        borderRadius: '24px',
        width: '100%',
        maxWidth: '430px',
        boxShadow: '0 25px 60px -10px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(212, 175, 55, 0.35)',
        border: '1.5px solid rgba(212, 175, 55, 0.4)',
        padding: 'clamp(24px, 5vw, 36px) clamp(18px, 5vw, 28px) clamp(20px, 4vw, 28px)',
        position: 'relative',
        zIndex: 2,
        boxSizing: 'border-box'
      }}>
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          {mode === 'forgot' ? (
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)',
              border: '1.5px solid #D4AF37',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 14px',
              boxShadow: '0 6px 18px rgba(10, 35, 21, 0.25)'
            }}>
              <Lock size={26} color="#DFBA67" />
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'center', margin: '0 auto 14px', filter: 'drop-shadow(0 6px 18px rgba(10, 35, 21, 0.22))' }}>
              <TqSquareBadge size={56} />
            </div>
          )}

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '6px', background: 'rgba(10, 35, 21, 0.08)', color: '#0A2315', fontSize: '0.70rem', fontWeight: 900, letterSpacing: '0.08em', border: '1px solid rgba(212, 175, 55, 0.4)', marginBottom: '8px' }}>
            BUSINESS ADMIN
          </div>

          <h1 style={{
            fontSize: 'clamp(1.22rem, 3.8vw, 1.45rem)',
            fontWeight: 900,
            color: '#0A2315',
            margin: '0 0 4px 0',
            letterSpacing: '-0.02em',
            overflowWrap: 'anywhere'
          }}>
            {mode === 'reset' ? 'Set New Password' : mode === 'forgot' ? 'Reset Password' : (restaurantName ? `${restaurantName}` : <>Sign in to <TouchQrWordmark darkBg={false} /></>)}
          </h1>
          <p style={{ fontSize: 'clamp(0.8rem, 2.2vw, 0.88rem)', color: '#64748B', margin: 0, fontWeight: 600, lineHeight: 1.45 }}>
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
              {mode === 'forgot' ? 'Registered Email or Admin Username' : 'BUSINESS ADMIN USERNAME / EMAIL'}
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
                placeholder={mode === 'forgot' ? 'you@yourbusiness.com or username' : 'Enter admin username or email'}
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
                  e.target.style.borderColor = '#D4AF37';
                  e.target.style.boxShadow = '0 0 0 3px rgba(212, 175, 55, 0.2)';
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
                    placeholder="Minimum 6 characters"
                    required
                    style={{ width: '100%', height: '46px', padding: '10px 42px 10px 14px', borderRadius: '12px', border: '1.5px solid #CBD5E1', fontSize: '1rem', fontWeight: 600, boxSizing: 'border-box', outline: 'none', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' }}
                    onFocus={(e) => { e.target.style.borderColor = '#D4AF37'; e.target.style.boxShadow = '0 0 0 3px rgba(212, 175, 55, 0.2)'; }}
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
                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: newPassword === confirmPassword ? '#065F46' : '#DC2626' }}>
                  {newPassword === confirmPassword ? '✓ Passwords match' : '⚠️ Passwords do not match'}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '48px',
                  borderRadius: '12px',
                  border: '1.5px solid #D4AF37',
                  background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)',
                  color: '#DFBA67',
                  fontWeight: 900,
                  fontSize: '0.94rem',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.75 : 1,
                  boxShadow: '0 4px 16px rgba(10, 35, 21, 0.25)'
                }}
              >
                {loading ? 'Updating...' : 'Save New Password'}
              </button>
              <button
                type="button"
                onClick={() => { setMode('forgot'); setError(''); setSuccessMsg(''); }}
                style={{ background: 'none', border: 'none', color: '#065F46', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', padding: '4px' }}
              >
                Link expired? Request a new reset link →
              </button>
            </div>
          ) : mode === 'forgot' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  height: '48px',
                  borderRadius: '12px',
                  border: '1.5px solid #D4AF37',
                  background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)',
                  color: '#DFBA67',
                  fontWeight: 900,
                  fontSize: '0.94rem',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.75 : 1,
                  boxShadow: '0 4px 16px rgba(10, 35, 21, 0.25)'
                }}
              >
                {loading ? 'Sending Reset Link...' : 'Send Reset Link'}
              </button>
              <div style={{ textAlign: 'center', fontSize: '0.76rem', color: '#64748B' }}>
                No email linked?{' '}
                <a
                  href={`https://wa.me/${(supportPhone || '919876543210').replace(/[^0-9]/g, '')}?text=${encodeURIComponent('Hello Super Admin, I am requesting password recovery assistance for my business: ' + (restaurantName || targetSlug || ''))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: '#065F46', fontWeight: 800, textDecoration: 'none' }}
                >
                  WhatsApp Support →
                </a>
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label
                  htmlFor="admin-password-input"
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    color: '#334155',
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
                    background: 'none', border: 'none', color: '#065F46',
                    fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', padding: '2px 4px', lineHeight: 1.2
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
                    e.target.style.borderColor = '#D4AF37';
                    e.target.style.boxShadow = '0 0 0 3px rgba(212, 175, 55, 0.2)';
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
                height: '48px',
                marginTop: '4px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #0A2315 0%, #153B25 100%)',
                color: '#DFBA67',
                border: '1.5px solid #D4AF37',
                fontSize: '0.94rem',
                fontWeight: 900,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 16px rgba(10, 35, 21, 0.25)',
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

          {mode === 'forgot' ? (
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); setSuccessMsg(''); }}
              style={{
                width: '100%', padding: '10px', color: '#065F46',
                fontSize: '0.84rem', fontWeight: 800, border: 'none', background: 'none', cursor: 'pointer'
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
                <div style={{ textAlign: 'center', paddingTop: '10px', borderTop: '1px solid #E2E8F0', fontSize: '0.8rem', color: '#64748B', fontWeight: 600 }}>
                  New to TouchQR?{' '}
                  <a href="/register" style={{ color: '#065F46', fontWeight: 800, textDecoration: 'none' }}>
                    Start 7-day free trial →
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

