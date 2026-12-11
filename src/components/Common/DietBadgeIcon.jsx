import React from 'react';
import { normalizeDishDietType } from '../../utils/dietHelper';

/**
 * Unified FSSAI Veg / Non-Veg / Egg dietary badge icon used across
 * Dish List, Dish Grid, Special Offers, and Combo cards.
 */
export default function DietBadgeIcon({ dietType, lang = 'en', size = 14 }) {
  const normalized = normalizeDishDietType(dietType);
  const isNonVeg = normalized === 'nonveg';
  const isEgg = normalized === 'egg';
  const color = isNonVeg ? '#DC2626' : isEgg ? '#D97706' : 'var(--veg-green, #16A34A)';
  const title = isNonVeg
    ? (lang === 'hi' ? 'नॉन-वेज' : 'Non-Vegetarian')
    : isEgg
      ? (lang === 'hi' ? 'अंडा युक्त' : 'Contains Egg')
      : (lang === 'hi' ? '100% शुद्ध शाकाहारी' : '100% Pure Vegetarian');

  const dotSize = Math.max(4, Math.round(size * 0.43));
  const triSize = Math.max(6, Math.round(size * 0.57));

  return (
    <span
      title={title}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        border: `1.5px solid ${color}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '3px',
        flexShrink: 0,
        background: 'var(--theme-card-bg, #FFFFFF)',
        boxSizing: 'border-box'
      }}
    >
      {isNonVeg ? (
        <svg width={triSize} height={triSize} viewBox="0 0 10 10" aria-hidden="true">
          <polygon points="5,1.5 9,8.5 1,8.5" fill="#DC2626" />
        </svg>
      ) : (
        <span
          style={{
            width: `${dotSize}px`,
            height: `${dotSize}px`,
            borderRadius: '50%',
            backgroundColor: color
          }}
        />
      )}
    </span>
  );
}
