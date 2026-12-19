import React, { useState, useEffect, useRef, useCallback } from 'react';

function playReadyChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.44);
    setTimeout(() => { ctx.close().catch(() => {}); }, 600);
  } catch {}
}

export default function StandaloneTokenBoardPage({ slug = '' }) {
  const [venueName, setVenueName] = useState('');
  const [preparing, setPreparing] = useState([]);
  const [ready, setReady] = useState([]);
  const [soundOn, setSoundOn] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [lastUpdated, setLastUpdated] = useState('');
  const prevReadyRef = useRef(null);
  const soundOnRef = useRef(soundOn);
  useEffect(() => { soundOnRef.current = soundOn; }, [soundOn]);

  const loadTokens = useCallback(async () => {
    if (!slug) return;
    try {
      const res = await fetch(`/api/tokens?slug=${encodeURIComponent(slug)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || 'Failed to load tokens');
      const nextPrep = Array.isArray(data.preparing) ? data.preparing : [];
      const nextReady = Array.isArray(data.ready) ? data.ready : [];
      if (prevReadyRef.current !== null && nextReady.some((t) => !prevReadyRef.current.has(t))) {
        if (soundOnRef.current) playReadyChime();
      }
      prevReadyRef.current = new Set(nextReady);
      setVenueName(data.restaurant_name || slug);
      setPreparing(nextPrep);
      setReady(nextReady);
      setIsOnline(true);
      setLastUpdated(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch {
      setIsOnline(false);
    }
  }, [slug]);

  useEffect(() => {
    loadTokens();
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadTokens();
    }, 7000);
    const onVis = () => { if (document.visibilityState === 'visible') loadTokens(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadTokens]);

  return (
    <div style={{ minHeight: '100dvh', background: '#07120C', color: '#F8FAFC', fontFamily: "'Inter', system-ui, sans-serif", padding: '16px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', background: '#0D2116', border: '1px solid #1E3A2B', borderRadius: '16px', padding: '12px 18px' }}>
        <div>
          <div style={{ fontSize: 'clamp(1.1rem, 3vw, 1.6rem)', fontWeight: 900, letterSpacing: '-0.01em' }}>
            {venueName || slug} · Token Display
          </div>
          <div style={{ fontSize: '0.78rem', color: isOnline ? '#6EE7B7' : '#FCA5A5', fontWeight: 700 }}>
            {isOnline ? `● Live${lastUpdated ? ` · Updated ${lastUpdated}` : ''}` : '● Reconnecting...'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            const next = !soundOn;
            setSoundOn(next);
            if (next) playReadyChime();
          }}
          style={{ padding: '8px 14px', borderRadius: '999px', border: soundOn ? '1px solid #10B981' : '1px solid #475569', background: soundOn ? 'rgba(16,185,129,0.18)' : '#1E293B', color: soundOn ? '#6EE7B7' : '#CBD5E1', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
        >
          {soundOn ? '🔔 Chime On' : '🔇 Muted'}
        </button>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', flex: 1 }}>
        <section style={{ background: '#0F172A', border: '1px solid #1E293B', borderRadius: '20px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(1rem, 2.5vw, 1.35rem)', fontWeight: 900, color: '#FBBF24', letterSpacing: '0.04em' }}>
            ⏳ PREPARING ({preparing.length})
          </h2>
          {preparing.length === 0 ? (
            <div style={{ color: '#64748B', fontSize: '0.95rem', fontWeight: 700, padding: '24px 0', textAlign: 'center' }}>
              No orders preparing
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '12px' }}>
              {preparing.map((tok) => (
                <div key={tok} style={{ background: 'rgba(251,191,36,0.12)', border: '1.5px solid rgba(251,191,36,0.45)', borderRadius: '14px', padding: '16px 10px', textAlign: 'center', fontSize: 'clamp(1.2rem, 3vw, 1.7rem)', fontWeight: 900, color: '#FDE68A' }}>
                  {tok}
                </div>
              ))}
            </div>
          )}
        </section>

        <section style={{ background: '#062617', border: '1.5px solid #10B981', borderRadius: '20px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h2 style={{ margin: 0, fontSize: 'clamp(1rem, 2.5vw, 1.35rem)', fontWeight: 900, color: '#34D399', letterSpacing: '0.04em' }}>
            ✅ NOW SERVING ({ready.length})
          </h2>
          {ready.length === 0 ? (
            <div style={{ color: '#6EE7B7', opacity: 0.55, fontSize: '0.95rem', fontWeight: 700, padding: '24px 0', textAlign: 'center' }}>
              Waiting for ready tokens
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '12px' }}>
              {ready.map((tok) => (
                <div key={tok} style={{ background: '#10B981', borderRadius: '14px', padding: '18px 10px', textAlign: 'center', fontSize: 'clamp(1.3rem, 3.2vw, 1.9rem)', fontWeight: 900, color: '#052E16', boxShadow: '0 8px 24px rgba(16,185,129,0.35)' }}>
                  {tok}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
