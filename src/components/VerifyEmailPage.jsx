import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, MailCheck, ArrowRight, Loader2 } from 'lucide-react';
import { TqSquareBadge } from './Common/TouchQrBrandLogo';

export default function VerifyEmailPage() {
  const [status, setStatus] = useState('verifying'); // 'verifying' | 'success' | 'error'
  const [message, setMessage] = useState('Verifying your business email address...');
  const [details, setDetails] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const token = (params.get('token') || '').trim();

    if (!token) {
      setStatus('error');
      setMessage('Verification link is missing a token.');
      return undefined;
    }

    fetch('/api/admin/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.success) {
          setStatus('success');
          setDetails(data);
          setMessage(data.message || 'Your business email has been verified!');
        } else {
          setStatus('error');
          setMessage(data.message || 'This verification link is invalid or has expired.');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('error');
        setMessage('Network error while verifying email. Please try again.');
      });

    return () => { cancelled = true; };
  }, []);

  const goTo = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(160deg, #FBF9F5 0%, #EAF5F0 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
      fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
    }}>
      <div style={{
        width: '100%',
        maxWidth: '440px',
        background: '#FFFFFF',
        borderRadius: '22px',
        border: '1px solid #E2DDD3',
        boxShadow: '0 24px 60px -24px rgba(7, 26, 18, 0.18)',
        padding: '32px 28px',
        textAlign: 'center'
      }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '20px' }}>
          <TqSquareBadge size={44} />
        </div>

        <div style={{
          width: '60px',
          height: '60px',
          borderRadius: '18px',
          margin: '0 auto 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: status === 'success' ? '#EAF5F0' : (status === 'error' ? '#FEF2F2' : '#F4F1EA'),
          color: status === 'success' ? '#0E6B4B' : (status === 'error' ? '#DC2626' : '#0E6B4B')
        }}>
          {status === 'verifying' && <Loader2 size={28} style={{ animation: 'spin 1s linear infinite' }} />}
          {status === 'success' && <CheckCircle2 size={30} />}
          {status === 'error' && <AlertCircle size={30} />}
        </div>

        <h1 style={{ margin: '0 0 8px', fontSize: '1.35rem', fontWeight: 700, color: '#111C17' }}>
          {status === 'verifying' ? 'Verifying Email...' : (status === 'success' ? 'Email Verified!' : 'Verification Failed')}
        </h1>

        <p style={{ margin: '0 0 18px', fontSize: '0.9rem', lineHeight: 1.55, color: '#5A6560' }}>
          {message}
        </p>

        {status === 'success' && details?.email && (
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 12px',
            borderRadius: '999px',
            background: '#EAF5F0',
            color: '#0E6B4B',
            fontSize: '0.78rem',
            fontWeight: 700,
            marginBottom: '20px'
          }}>
            <MailCheck size={14} />
            <span>{details.email}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <button
            type="button"
            onClick={() => goTo(details?.slug ? `/${details.slug}/admin` : '/admin')}
            style={{
              width: '100%',
              padding: '12px 18px',
              borderRadius: '999px',
              border: 'none',
              background: '#071A12',
              color: '#FAF8F3',
              fontSize: '0.9rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontFamily: 'inherit'
            }}
          >
            <span>Open Owner Dashboard</span>
            <ArrowRight size={15} />
          </button>

          <button
            type="button"
            onClick={() => goTo('/')}
            style={{
              width: '100%',
              padding: '9px 14px',
              borderRadius: '999px',
              border: '1px solid #E2DDD3',
              background: 'transparent',
              color: '#3E4A44',
              fontSize: '0.84rem',
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit'
            }}
          >
            Back to Home
          </button>
        </div>
      </div>
    </div>
  );
}
