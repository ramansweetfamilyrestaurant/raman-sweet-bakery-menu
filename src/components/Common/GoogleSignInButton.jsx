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
    let lastRenderedWidth = 0;
    let rafId = 0;
    let resizeTimer = 0;

    const renderBtn = (force = false) => {
      if (cancelled || !containerRef.current || !wrapperRef.current || !window.google?.accounts?.id) return;
      const rawWidth = wrapperRef.current.getBoundingClientRect().width || wrapperRef.current.clientWidth || 260;
      const isCompact = rawWidth < 340;
      const targetWidth = isCompact
        ? Math.max(200, Math.min(250, Math.floor(rawWidth) - 24))
        : Math.max(220, Math.min(320, Math.floor(rawWidth) - 16));
      if (!force && lastRenderedWidth > 0 && Math.abs(targetWidth - lastRenderedWidth) < 20) return;
      lastRenderedWidth = targetWidth;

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
        logo_alignment: 'center',
        width: targetWidth
      });
    };

    const scheduleRender = (force = false) => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => renderBtn(force));
    };

    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => scheduleRender(false), 180);
    };
    window.addEventListener('resize', onResize);

    if (window.google?.accounts?.id) {
      scheduleRender(true);
    } else {
      let script = document.querySelector('script[data-tq-gsi="1"]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-tq-gsi', '1');
        document.head.appendChild(script);
      }
      const onLoad = () => scheduleRender(true);
      script.addEventListener('load', onLoad);
      return () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (resizeTimer) clearTimeout(resizeTimer);
        window.removeEventListener('resize', onResize);
        script.removeEventListener('load', onLoad);
      };
    }

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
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
      />
    </div>
  );
}
