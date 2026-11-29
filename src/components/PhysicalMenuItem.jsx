import React, { useState } from 'react';
import { getCurrencySymbol, formatPriceNumber } from '../utils/currencyHelper';
import { isFlagEnabled } from '../utils/customerHelpers';
import { getDishImageUrl } from '../utils/imageHelper';

export default function PhysicalMenuItem({ dish, onClick, currencySymbol = '₹', lang = 'en' }) {
  const symbol = getCurrencySymbol(currencySymbol);
  const isAvailable = isFlagEnabled(dish.available, true);
  const hasHalfPrice = dish.price_half !== null && dish.price_half !== undefined && Number(dish.price_half) > 0;
  const [selectedPortion, setSelectedPortion] = useState(hasHalfPrice ? 'half' : 'full');

  const isVeg = dish.type !== 'nonveg' && dish.type !== 'egg';
  const isEgg = dish.type === 'egg';
  const dotColor = isVeg ? 'var(--veg-green, #16A34A)' : (isEgg ? '#D97706' : '#DC2626');
  const dietTitle = isVeg ? 'Vegetarian' : (isEgg ? 'Contains Egg' : 'Non-Vegetarian');
  const halfLabel = dish.portion_half_label || (lang === 'hi' ? 'हाफ' : 'Half');
  const fullLabel = dish.portion_full_label || (lang === 'hi' ? 'फुल' : 'Full');
  const displayName = (lang === 'hi' && dish.name_hi) ? dish.name_hi : dish.name;
  const displayDesc = (lang === 'hi' && dish.description_hi) ? dish.description_hi : dish.description;
  const dishImageUrl = dish.image ? getDishImageUrl(dish.image) : '';
  const ingredientsList = dish.ingredients ? dish.ingredients.split(',').map(i => i.trim()).filter(Boolean) : [];

  return (
    <div 
      style={{
        padding: '16px 0',
        borderBottom: '1px dashed rgba(212, 175, 55, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        opacity: isAvailable ? 1 : 0.6,
        transition: 'var(--transition-fast)'
      }}
    >
      {/* Top Main Row: Veg Dot + Name + Dot Leader + Price */}
      <div style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '8px',
        width: '100%'
      }}>
        {/* Name & Veg Symbol */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', flexGrow: 1, minWidth: 0 }}>
          {/* FSSAI Dietary Symbol */}
          <span style={{
            width: '14px',
            height: '14px',
            border: `1.5px solid ${dotColor}`,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '2px',
            flexShrink: 0,
            background: 'var(--theme-card-bg, #FFFFFF)'
          }} title={dietTitle}>
            <span style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              backgroundColor: dotColor
            }} />
          </span>

          <h3 
            onClick={() => onClick(dish)}
            style={{
              fontFamily: 'var(--font-heading)',
              fontSize: '1.18rem',
              fontWeight: 700,
              color: 'var(--primary-emerald)',
              lineHeight: 1.25,
              minWidth: 0,
              overflowWrap: 'break-word',
              cursor: 'pointer'
            }}
          >
            {displayName}
          </h3>

          {/* Badge Tag */}
          {(dish.badge || (dish.offer_badge || dish.offer?.offer_badge)) && (
            <span style={{
              fontSize: '0.66rem',
              fontWeight: 800,
              color: (dish.offer_badge || dish.offer?.offer_badge) ? '#B45309' : 'var(--primary-emerald)',
              background: (dish.offer_badge || dish.offer?.offer_badge) ? '#FEF3C7' : 'var(--gold-soft)',
              border: (dish.offer_badge || dish.offer?.offer_badge) ? '1px solid #F59E0B' : '1px solid var(--gold-border)',
              padding: '1px 7px',
              borderRadius: 'var(--radius-pill)',
              whiteSpace: 'nowrap'
            }}>
              {(dish.offer_badge || dish.offer?.offer_badge) ? `🔥 ${dish.offer_badge || dish.offer?.offer_badge}` : dish.badge}
            </span>
          )}
        </div>

        {/* Price Box / Switcher */}
        {hasHalfPrice ? (
          <div style={{
            display: 'flex',
            gap: '4px',
            background: 'var(--gold-soft)',
            border: '1px solid var(--gold-border)',
            borderRadius: 'var(--radius-pill)',
            padding: '2px',
            flexShrink: 0
          }}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPortion('half');
              }}
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: 'var(--radius-pill)',
                background: selectedPortion === 'half' ? 'var(--primary-emerald)' : 'transparent',
                color: selectedPortion === 'half' ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--primary-emerald)'
              }}
            >
              Half {halfLabel !== 'Half' ? `(${halfLabel}) ` : ''}{symbol}{formatPriceNumber(dish.price_half)}
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setSelectedPortion('full');
              }}
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: 'var(--radius-pill)',
                background: selectedPortion === 'full' ? 'var(--primary-emerald)' : 'transparent',
                color: selectedPortion === 'full' ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--primary-emerald)'
              }}
            >
              {fullLabel} {symbol}{formatPriceNumber(dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '' && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price) ? dish.offer_price : dish.price)}
            </button>
          </div>
        ) : (
          dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '' && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price) ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', flexShrink: 0 }} onClick={() => onClick(dish)}>
              <span style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: 'var(--theme-price-color, var(--primary-emerald, #064E3B))',
                cursor: 'pointer'
              }}>
                {symbol}{formatPriceNumber(dish.offer_price)}
              </span>
              <span style={{
                fontSize: '0.85rem',
                color: '#94A3B8',
                textDecoration: 'line-through',
                fontWeight: 600
              }}>
                {symbol}{formatPriceNumber(dish.price)}
              </span>
            </div>
          ) : (
            <span 
              onClick={() => onClick(dish)}
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: 'var(--primary-emerald)',
                flexShrink: 0,
                cursor: 'pointer'
              }}
            >
              {symbol}{formatPriceNumber(dish.price)}
            </span>
          )
        )}
      </div>

      {/* Second Row: Description & Image Thumbnail */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '14px',
        paddingLeft: '22px'
      }}>
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          {/* Portion specification label */}
          {dish.portion && (
            <span style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              color: 'var(--text-gold)',
              display: 'block',
              marginBottom: '2px'
            }}>
              Portion: {dish.portion}
            </span>
          )}

          {/* Description */}
          {dish.description && (
            <p 
              onClick={() => onClick(dish)}
              style={{
                fontSize: '0.84rem',
                color: 'var(--text-muted)',
                lineHeight: 1.45,
                fontStyle: 'italic',
                cursor: 'pointer',
                marginBottom: '4px'
              }}
            >
              {displayDesc}
            </p>
          )}

          {/* Ingredients chips */}
          {ingredientsList.length > 0 && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
              {ingredientsList.map((ing, idx) => (
                <span key={idx} style={{
                  fontSize: '0.68rem',
                  color: 'var(--text-muted)',
                  background: 'var(--gold-soft)',
                  border: '1px solid rgba(212, 175, 55, 0.3)',
                  padding: '1px 6px',
                  borderRadius: '3px'
                }}>
                  • {ing}
                </span>
              ))}
            </div>
          )}

          {!isAvailable && (
            <span style={{
              display: 'inline-block',
              marginTop: '6px',
              fontSize: '0.7rem',
              fontWeight: 800,
              color: '#EF4444',
              background: '#FEE2E2',
              padding: '2px 8px',
              borderRadius: 'var(--radius-pill)'
            }}>
              Currently Out of Stock
            </span>
          )}
        </div>

        {/* Thumbnail Photo */}
        {dishImageUrl && (
          <div 
            onClick={() => onClick(dish)}
            style={{
              width: '64px',
              height: '64px',
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
              border: '1px solid var(--gold-border)',
              flexShrink: 0,
              cursor: 'pointer',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            <img
              src={dishImageUrl}
              alt={displayName}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = '/images/default-dish.webp';
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
