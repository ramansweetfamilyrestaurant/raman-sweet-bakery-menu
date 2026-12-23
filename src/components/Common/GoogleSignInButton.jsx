import React, { useEffect, useRef } from 'react';

const GOOGLE_CLIENT_ID = typeof import.meta !== 'undefined' && import.meta.env
  ? String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
  : '';

export const isGoogleAuthEnabled = Boolean(GOOGLE_CLIENT_ID);

export default function GoogleSignInButton({ onCredential, text = 'signin_with', disabled = false }) {
  const wrapperRef = useRef(null);
  const containerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || typeof window === 'undefined' || !containerRef.current || !wrapperRef.current) return undefined;

    let cancelled = false;
    let rendered = false;

    const renderBtn = () => {
      if (cancelled || rendered || !containerRef.current || !window.google?.accounts?.id) return;
      rendered = true;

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
        shape: 'pill',
        logo_alignment: 'center'
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
      return () => { cancelled = true; };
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
    const onLoad = () => renderBtn();
    script.addEventListener('load', onLoad);
    return () => {
      cancelled = true;
      script.removeEventListener('load', onLoad);
    };
  }, [text]);

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <div
      ref={wrapperRef}
      style={{
        width: '100%',
        textAlign: 'center',
        opacity: disabled ? 0.6 : 1,
        pointerEvents: disabled ? 'none' : 'auto'
      }}
    >
      <div
        ref={containerRef}
        style={{
          display: 'inline-block',
          minHeight: '44px',
          margin: '0 auto'
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: '220px',
            height: '40px',
            borderRadius: '999px',
            border: '1px solid #DCD6CA',
            background: '#FFFFFF',
            opacity: 0.7
          }}
        />
      </div>
    </div>
  );
}
