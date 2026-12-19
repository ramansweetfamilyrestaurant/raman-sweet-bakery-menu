import React, { useEffect, useRef } from 'react';

const SITE_KEY = typeof import.meta !== 'undefined' && import.meta.env
  ? String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim()
  : '';

export const isTurnstileEnabled = Boolean(SITE_KEY);

export default function TurnstileWidget({ onToken, resetSignal = 0 }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  useEffect(() => {
    if (!SITE_KEY || typeof window === 'undefined' || !containerRef.current) return undefined;

    let cancelled = false;
    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current !== null) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        callback: (tok) => { if (onTokenRef.current) onTokenRef.current(tok || ''); },
        'expired-callback': () => { if (onTokenRef.current) onTokenRef.current(''); },
        'error-callback': () => { if (onTokenRef.current) onTokenRef.current(''); }
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      let script = document.querySelector('script[data-tq-turnstile="1"]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-tq-turnstile', '1');
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderWidget);
      return () => {
        cancelled = true;
        script.removeEventListener('load', renderWidget);
        if (widgetIdRef.current !== null && window.turnstile) {
          try { window.turnstile.remove(widgetIdRef.current); } catch {}
          widgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current !== null && window.turnstile) {
        try { window.turnstile.remove(widgetIdRef.current); } catch {}
        widgetIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!resetSignal) return;
    if (onTokenRef.current) onTokenRef.current('');
    if (widgetIdRef.current !== null && typeof window !== 'undefined' && window.turnstile) {
      try { window.turnstile.reset(widgetIdRef.current); } catch {}
    }
  }, [resetSignal]);

  if (!SITE_KEY) return null;
  return (
    <div style={{ display: 'flex', justifyContent: 'center', margin: '6px 0' }}>
      <div ref={containerRef} />
    </div>
  );
}
