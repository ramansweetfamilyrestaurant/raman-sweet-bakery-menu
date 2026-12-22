import React from 'react';
import { TqSquareBadge, TouchQrWordmark } from './TouchQrBrandLogo';

/**
 * Signature TouchQR Loader — 4 animated QR viewfinder corner brackets +
 * emerald-gold laser scan sweep across the 3D TQ monogram.
 * Pure SVG + CSS transform keyframes for 0ms Suspense fallback rendering.
 */
export default function TouchQrLoader({
  label = 'Loading TouchQR...',
  fullScreen = true,
  dark = false,
  size = 54
}) {
  const frameSize = size + 30;
  const cornerLen = 14;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      style={{
        minHeight: fullScreen ? '100dvh' : '220px',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        padding: '24px',
        boxSizing: 'border-box',
        background: fullScreen
          ? (dark
            ? 'radial-gradient(circle at 50% 42%, #0D291D 0%, #05120C 75%)'
            : 'radial-gradient(circle at 50% 42%, #FFFFFF 0%, #F5F3EE 100%)')
          : 'transparent',
        fontFamily: "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
      }}
    >
      <style>{`
        @keyframes tqQrScanSweep {
          0%, 100% { transform: translateY(calc(var(--tq-scan-dist, 22px) * -1)); opacity: 0.45; }
          50% { transform: translateY(var(--tq-scan-dist, 22px)); opacity: 1; }
        }
        @keyframes tqBracketLock {
          0%, 100% { transform: scale(1); opacity: 0.92; }
          50% { transform: scale(1.07); opacity: 1; }
        }
        @keyframes tqBadgePulse {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 8px 16px rgba(14, 107, 75, 0.16)); }
          50% { transform: scale(1.03); filter: drop-shadow(0 12px 24px rgba(200, 164, 93, 0.30)); }
        }
        @keyframes tqDotPulse {
          0%, 80%, 100% { opacity: 0.28; transform: scale(0.8); }
          40% { opacity: 1; transform: scale(1.1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .tq-loader-anim { animation: none !important; }
        }
      `}</style>

      {/* Signature QR Viewfinder Frame + Laser Scan Sweep */}
      <div
        style={{
          position: 'relative',
          width: `${frameSize}px`,
          height: `${frameSize}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        {/* Subtle Glass Backing Halo */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: '6px',
            borderRadius: '20px',
            background: dark
              ? 'radial-gradient(circle, rgba(16, 185, 129, 0.18) 0%, rgba(200, 164, 93, 0.08) 60%, transparent 78%)'
              : 'radial-gradient(circle, rgba(14, 107, 75, 0.09) 0%, rgba(200, 164, 93, 0.08) 60%, transparent 78%)'
          }}
        />

        {/* 4 Animated QR Viewfinder Corner Brackets */}
        <svg
          aria-hidden="true"
          className="tq-loader-anim"
          viewBox="0 0 100 100"
          width={frameSize}
          height={frameSize}
          style={{
            position: 'absolute',
            inset: 0,
            willChange: 'transform',
            animation: 'tqBracketLock 1.9s cubic-bezier(0.22, 1, 0.36, 1) infinite'
          }}
        >
          {/* Top-Left (Emerald) */}
          <path d={`M 4 ${4 + cornerLen} L 4 8 Q 4 4 8 4 L ${4 + cornerLen} 4`} fill="none" stroke="#0E6B4B" strokeWidth="3.2" strokeLinecap="round" />
          {/* Top-Right (Champagne Gold) */}
          <path d={`M ${96 - cornerLen} 4 L 92 4 Q 96 4 96 8 L 96 ${4 + cornerLen}`} fill="none" stroke="#C8A45D" strokeWidth="3.2" strokeLinecap="round" />
          {/* Bottom-Left (Champagne Gold) */}
          <path d={`M 4 ${96 - cornerLen} L 4 92 Q 4 96 8 96 L ${4 + cornerLen} 96`} fill="none" stroke="#C8A45D" strokeWidth="3.2" strokeLinecap="round" />
          {/* Bottom-Right (Emerald) */}
          <path d={`M ${96 - cornerLen} 96 L 92 96 Q 96 96 96 92 L 96 ${96 - cornerLen}`} fill="none" stroke="#0E6B4B" strokeWidth="3.2" strokeLinecap="round" />
        </svg>

        {/* 3D TQ Monogram */}
        <div
          className="tq-loader-anim"
          style={{
            position: 'relative',
            zIndex: 1,
            willChange: 'transform',
            animation: 'tqBadgePulse 2.1s ease-in-out infinite'
          }}
        >
          <TqSquareBadge size={size} />
        </div>

        {/* Glowing Emerald-Gold Laser Scan Beam */}
        <span
          aria-hidden="true"
          className="tq-loader-anim"
          style={{
            position: 'absolute',
            left: '10px',
            right: '10px',
            height: '2.5px',
            borderRadius: '999px',
            zIndex: 2,
            '--tq-scan-dist': `${Math.round(size * 0.42)}px`,
            background: 'linear-gradient(90deg, transparent 0%, #10B981 30%, #E8CF96 50%, #10B981 70%, transparent 100%)',
            boxShadow: '0 0 12px rgba(16, 185, 129, 0.78), 0 0 6px rgba(232, 207, 150, 0.75)',
            willChange: 'transform, opacity',
            animation: 'tqQrScanSweep 1.65s ease-in-out infinite'
          }}
        />
      </div>

      {/* Wordmark + Status Label */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', textAlign: 'center' }}>
        <TouchQrWordmark darkBg={dark} style={{ fontSize: '1.08rem' }} />
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.8rem',
            fontWeight: 600,
            color: dark ? 'rgba(226, 235, 230, 0.78)' : '#5A6560'
          }}
        >
          <span>{label}</span>
          <span aria-hidden="true" style={{ display: 'inline-flex', gap: '3px', alignItems: 'center' }}>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                style={{
                  width: '4px',
                  height: '4px',
                  borderRadius: '50%',
                  background: i === 1 ? '#C8A45D' : '#0E6B4B',
                  animation: `tqDotPulse 1.2s ease-in-out ${i * 0.16}s infinite`
                }}
              />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
