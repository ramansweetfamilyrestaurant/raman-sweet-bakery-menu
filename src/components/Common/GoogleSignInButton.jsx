import React, { useEffect, useRef } from 'react';

const GOOGLE_CLIENT_ID = typeof import.meta !== 'undefined' && import.meta.env
  ? String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  : '';

export const isGoogleAuthEnabled = Boolean(GOOGLE_CLIENT_ID);

export default function GoogleSignInButton({ onCredential, text = 'signin_with', disabled = false }) {
  const containerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || typeof window === 'undefined' || !containerRef.current) return undefined;

    let cancelled = false;
    const renderBtn = () => {
      if (cancelled || !containerRef.current || !window.google?.accounts?.id) return;
      containerRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (resp) => {
          if (resp?.credential && onCredentialRef.current) {
            onCredentialRef.current(resp.credential);
          }
        }
      });
      window.google.accounts.id.renderButton(containerRef.current, {
        theme: 'outline',
        size: 'large',
        text,
        shape: 'rectangular',
        logo_alignment: 'left',
        width: Math.max(220, Math.min(340, containerRef.current.parentElement?.clientWidth || 300))
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return undefined;
    }

    let script = document.querySelector('script[data-tq-gsi="1"]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.setAttribute('data-tq-gsi', '1');
      document.head.appendChild(script);
    }
    script.addEventListener('load', renderBtn);
    return () => {
      cancelled = true;
      script.removeEventListener('load', renderBtn);
    };
  }, [text]);

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', opacity: disabled ? 0.6 : 1, pointerEvents: disabled ? 'none' : 'auto' }}>
      <div ref={containerRef} style={{ minHeight: '42px', display: 'flex', justifyContent: 'center', width: '100%' }} />
    </div>
  );
}
