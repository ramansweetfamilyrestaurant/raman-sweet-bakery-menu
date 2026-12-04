import React, { useId } from 'react';
import { TQ_BRAND_MARK } from '../../constants/touchQrBrandArt';

/**
 * Official Green & Gold 3D TQ monogram inside a clean square white squircle,
 * matching public/favicon.svg and standee print templates.
 */
export function TqSquareBadge({ size = 34, className = '', style = {} }) {
  const uid = useId().replace(/:/g, '');
  const m = TQ_BRAND_MARK;
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      aria-hidden="true"
      className={className}
      style={{ display: 'block', flexShrink: 0, ...style }}
    >
      <defs>
        <linearGradient id={`${uid}_tGreen`} x1="8%" y1="22%" x2="76%" y2="58%">
          <stop offset="0%" stopColor="#00440F" />
          <stop offset="35%" stopColor="#009022" />
          <stop offset="72%" stopColor="#006616" />
          <stop offset="100%" stopColor="#002607" />
        </linearGradient>
        <linearGradient id={`${uid}_tFold`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#001D05" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#005212" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}_qGreen`} x1="20%" y1="10%" x2="80%" y2="92%">
          <stop offset="0%" stopColor="#003B0C" />
          <stop offset="42%" stopColor="#00821C" />
          <stop offset="80%" stopColor="#005812" />
          <stop offset="100%" stopColor="#003008" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldBack`} x1="20%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor="#FFCA0A" />
          <stop offset="48%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldInner`} x1="10%" y1="35%" x2="92%" y2="65%">
          <stop offset="0%" stopColor="#FFF056" />
          <stop offset="48%" stopColor="#FFBB00" />
          <stop offset="100%" stopColor="#C86A00" />
        </linearGradient>
        <linearGradient id={`${uid}_qGoldFront`} x1="0%" y1="20%" x2="95%" y2="80%">
          <stop offset="0%" stopColor="#E59800" />
          <stop offset="28%" stopColor="#FFE638" />
          <stop offset="64%" stopColor="#FFC400" />
          <stop offset="100%" stopColor="#E28400" />
        </linearGradient>
        <linearGradient id={`${uid}_qTail`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF05A" />
          <stop offset="40%" stopColor="#FFCA08" />
          <stop offset="100%" stopColor="#C86A00" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="117" height="117" rx="22" fill="#FFFFFF" stroke="#D6CFC2" strokeWidth="2.5" />
      <g transform="translate(-1.5, 14.5) scale(1.24, 1.38)">
        <path d={m.qGreen} fill={`url(#${uid}_qGreen)`} />
        <path d={m.qGoldBack} fill={`url(#${uid}_qGoldBack)`} />
        <path d={m.qGoldInner} fill={`url(#${uid}_qGoldInner)`} />
        <path d={m.qGoldFront} fill={`url(#${uid}_qGoldFront)`} />
        <path d={m.qTailShadow} fill="#002206" fillOpacity="0.22" />
        <path d={m.qTail} fill={`url(#${uid}_qTail)`} />
        <path d={m.tMain} fill={`url(#${uid}_tGreen)`} />
        <path d={m.tShadow} fill={`url(#${uid}_tFold)`} />
      </g>
    </svg>
  );
}

/**
 * Matching Two-Tone "TouchQR" Wordmark (Green "Touch" + Metallic Gold "QR").
 */
export function TouchQrWordmark({ darkBg = false, className = '', style = {} }) {
  const touchColor = darkBg ? '#22C55E' : '#0A7A22';
  const qrColor = darkBg ? '#FFCA0A' : '#D97706';
  return (
    <span className={className} style={{ fontWeight: 900, letterSpacing: '-0.02em', ...style }}>
      <span style={{ color: touchColor }}>Touch</span>
      <span style={{ color: qrColor }}>QR</span>
    </span>
  );
}
