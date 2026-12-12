import React from 'react';
import { getDishImageUrl } from '../utils/imageHelper';
import { getCurrencySymbol, formatPriceNumber } from '../utils/currencyHelper';
import { getValidDishModifiers } from '../utils/billingHelper';
import { triggerHaptic } from '../utils/haptics';
import { isFlagEnabled, stripBadgeEmojis } from '../utils/customerHelpers';
import { normalizeDishDietType } from '../utils/dietHelper';
import DietBadgeIcon from './Common/DietBadgeIcon';

const DishCard = React.memo(function DishCard({ dish, onClick, onAddToCart, onUpdateCartQuantity, cartItems = [], dishCartItems = null, currencySymbol = '₹', lang = 'en', filtersVisibility, modifiersEnabled = true }) {
  const symbol = getCurrencySymbol(currencySymbol);
  const isAvailable = isFlagEnabled(dish.available, true);
  const hasHalfPrice = dish.price_half !== null && dish.price_half !== undefined && Number(dish.price_half) > 0;
  const imageSrc = getDishImageUrl(dish.image);
  const displayName = (lang === 'hi' && dish.name_hi) ? dish.name_hi : dish.name;
  const displayDesc = (lang === 'hi' && dish.description_hi) ? dish.description_hi : dish.description;
  const normalizedDiet = normalizeDishDietType(dish.type);
  const isNonVeg = normalizedDiet === 'nonveg';
  const isEgg = normalizedDiet === 'egg';
  const hasValidFullOffer = dish.offer_price !== undefined && dish.offer_price !== null && dish.offer_price !== '' && Number(dish.offer_price) >= 0 && Number(dish.offer_price) < Number(dish.price);
  const hasModifiers = modifiersEnabled !== false && getValidDishModifiers(dish?.modifiers).length > 0;
  const effectiveCartItems = dishCartItems ?? cartItems;

  const handleAddAction = (e, portion) => {
    e.stopPropagation();
    triggerHaptic('medium');
    if (hasModifiers && onClick) {
      onClick(dish, portion, 'addon');
    } else {
      onAddToCart(dish, portion, [], 1, e.currentTarget);
    }
  };

  const renderCartAction = (portion, label, isSecondary = false) => {
    const matchedItem = (!hasModifiers && Array.isArray(effectiveCartItems))
      ? effectiveCartItems.find(i => !i.isCombo && String(i.dish?.id) === String(dish.id) && (!i.modifiers || i.modifiers.length === 0) && String(i.portion_type || 'full') === portion)
      : null;
    const qty = matchedItem ? matchedItem.quantity : 0;

    if (qty > 0 && onUpdateCartQuantity) {
      return (
        <div
          key={`stepper-${portion}`}
          onClick={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            background: 'var(--theme-card-bg, #FFFFFF)',
            border: isSecondary ? '1.5px solid #F59E0B' : '1.5px solid var(--primary-emerald, #10B981)',
            borderRadius: 'var(--radius-pill)',
            padding: '2px 3px',
            boxShadow: 'var(--theme-shadow, 0 2px 6px rgba(0, 0, 0, 0.12))',
            animation: 'tqPopIn 0.22s cubic-bezier(0.34, 1.56, 0.64, 1)'
          }}
        >
          <button
            type="button"
            className="tq-tap"
            onClick={() => {
              triggerHaptic('light');
              onUpdateCartQuantity(matchedItem.key || matchedItem.dish?.id, -1);
            }}
            aria-label="Decrease quantity"
            style={{
              background: 'var(--bg-secondary, #F1F5F9)',
              color: 'var(--text-dark, #0F172A)',
              border: 'none',
              width: '20px',
              height: '20px',
              padding: 0,
              borderRadius: '50%',
              fontWeight: 900,
              cursor: 'pointer',
              fontSize: '0.78rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1
            }}
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
          <span
            className="tq-qty-pop"
            style={{
              minWidth: '14px',
              textAlign: 'center',
              fontSize: '0.72rem',
              fontWeight: 900,
              color: isSecondary ? 'var(--accent-round-title, #B45309)' : 'var(--theme-price-color, var(--primary-emerald, #10B981))'
            }}
          >
            {qty}
          </span>
          <button
            type="button"
            className="tq-tap"
            onClick={() => {
              triggerHaptic('medium');
              onUpdateCartQuantity(matchedItem.key || matchedItem.dish?.id, 1);
            }}
            aria-label="Increase quantity"
            style={{
              background: isSecondary
                ? 'var(--theme-btn-secondary-bg, linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%))'
                : 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
              color: isSecondary ? 'var(--theme-text-primary, #92400E)' : 'var(--theme-btn-text, #FFFFFF)',
              border: isSecondary ? '1px solid var(--theme-card-border, #F59E0B)' : 'none',
              width: '20px',
              height: '20px',
              padding: 0,
              borderRadius: '50%',
              fontWeight: 900,
              cursor: 'pointer',
              fontSize: '0.78rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1
            }}
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M6 2.5V9.5M2.5 6H9.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        key={`add-${portion}`}
        className="tq-tap"
        onClick={(e) => handleAddAction(e, portion)}
        style={{
          background: isSecondary
            ? 'var(--theme-btn-secondary-bg, linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%))'
            : 'var(--theme-btn-gradient, linear-gradient(135deg, var(--primary-emerald) 0%, var(--gold-primary) 100%))',
          color: isSecondary ? 'var(--theme-text-primary, #92400E)' : 'var(--theme-btn-text, #FFFFFF)',
          border: isSecondary ? '1px solid var(--theme-card-border, #F59E0B)' : 'none',
          padding: hasHalfPrice ? '3px 8px' : '4px 11px',
          minHeight: '26px',
          whiteSpace: 'nowrap',
          borderRadius: 'var(--radius-pill)',
          fontSize: hasHalfPrice ? '0.65rem' : '0.70rem',
          fontWeight: 900,
          cursor: 'pointer',
          boxShadow: isSecondary ? 'var(--theme-shadow, 0 2px 8px rgba(0, 0, 0, 0.15))' : 'var(--theme-shadow, 0 3px 10px rgba(0, 0, 0, 0.25))',
          transition: 'transform 0.08s ease',
          touchAction: 'manipulation',
          WebkitTapHighlightColor: 'transparent'
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <article
      tabIndex={0}
      onClick={() => {
        triggerHaptic('light');
        onClick(dish);
      }}
      onKeyDown={(e) => {
        if (e.target.closest('button')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerHaptic('light');
          onClick(dish);
        }
      }}
      style={{
        background: 'var(--theme-card-bg, var(--bg-card, #FFFFFF))',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        boxShadow: 'var(--theme-shadow, var(--shadow-sm))',
        border: '1.5px solid var(--theme-card-border, var(--border-light))',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        transition: 'transform 0.1s ease',
        cursor: 'pointer',
        opacity: isAvailable ? 1 : 0.6,
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent'
      }}
    >
      {/* Image Wrap */}
      <div style={{
        position: 'relative',
        width: '100%',
        paddingTop: '72%',
        backgroundColor: 'var(--bg-secondary)',
        overflow: 'hidden'
      }}>
        <img
          src={imageSrc}
          alt={displayName}
          loading="lazy"
          decoding="async"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = '/images/default-dish.webp';
          }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover'
          }}
        />

        {/* Clean Top-Left Offer / Bestseller Badge Only */}
        {((dish.offer_badge || dish.offer?.offer_badge) && hasValidFullOffer || dish.badge) && (
          <div style={{
            position: 'absolute',
            top: '6px',
            left: '6px',
            right: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            zIndex: 5,
            pointerEvents: 'none'
          }}>
            {(dish.offer_badge || dish.offer?.offer_badge) && hasValidFullOffer && (
              <div style={{
                background: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
                color: '#B45309',
                border: '1px solid #F59E0B',
                borderRadius: 'var(--radius-pill)',
                padding: '1.5px 6px',
                fontSize: '0.58rem',
                fontWeight: 900,
                boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}>
                {stripBadgeEmojis(dish.offer_badge || dish.offer?.offer_badge)}
              </div>
            )}

            {!((dish.offer_badge || dish.offer?.offer_badge) && hasValidFullOffer) && dish.badge && (() => {
              const lower = dish.badge.toLowerCase();
              let bg = 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)';
              let color = '#92400E';
              let border = '1px solid #D97706';

              if (lower.includes('bestseller')) {
                bg = 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)';
                color = '#B45309';
                border = '1px solid #F59E0B';
              } else if (lower.includes('must try') || lower.includes('musttry')) {
                if (filtersVisibility?.must_try === false) return null;
                bg = 'linear-gradient(135deg, #FEF2F2 0%, #FEE2E2 100%)';
                color = '#B91C1C';
                border = '1px solid #EF4444';
              } else if (lower.includes('special') || lower.includes('chef')) {
                if (filtersVisibility?.special === false) return null;
                bg = 'linear-gradient(135deg, #EEF2FF 0%, #E0E7FF 100%)';
                color = '#4338CA';
                border = '1px solid #6366F1';
              } else if (lower.includes('combo')) {
                if (filtersVisibility?.combo === false) return null;
                bg = 'linear-gradient(135deg, #F3E8FF 0%, #E9D5FF 100%)';
                color = '#6B21A8';
                border = '1px solid #A855F7';
              } else if (lower.includes('100') || lower.includes('under')) {
                if (filtersVisibility?.under100 === false) return null;
                bg = 'linear-gradient(135deg, #F0FDF4 0%, #DCFCE7 100%)';
                color = '#15803D';
                border = '1px solid #22C55E';
              }

              return (
                <div style={{
                  background: bg,
                  color: color,
                  border: border,
                  borderRadius: 'var(--radius-pill)',
                  padding: '1.5px 6px',
                  fontSize: '0.58rem',
                  fontWeight: 900,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.12)',
                  whiteSpace: 'nowrap',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {stripBadgeEmojis(dish.badge)}
                </div>
              );
            })()}
          </div>
        )}

        {!isAvailable && (
          <div style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(33, 37, 41, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <span style={{
              background: '#DC2626',
              color: '#FFFFFF',
              padding: '4px 12px',
              borderRadius: 'var(--radius-pill)',
              fontSize: '0.75rem',
              fontWeight: 800
            }}>
              {lang === 'hi' ? 'फ़िलहाल उपलब्ध नहीं' : 'Currently Unavailable'}
            </span>
          </div>
        )}
      </div>

      {/* Card Details */}
      <div style={{
        padding: '10px',
        display: 'flex',
        flexDirection: 'column',
        flexGrow: 1,
        justifyContent: 'space-between'
      }}>
        <div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            marginBottom: '4px'
          }}>
            <DietBadgeIcon dietType={dish.type} lang={lang} size={14} />
          </div>
          <h3 style={{
            fontSize: '0.88rem',
            fontWeight: 800,
            color: 'var(--text-dark)',
            lineHeight: 1.25,
            textTransform: 'capitalize',
            overflowWrap: 'break-word',
            margin: '0 0 4px 0'
          }}>
            {displayName}
          </h3>

          {displayDesc && (
            <p style={{
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
              lineHeight: 1.35,
              margin: '0 0 4px 0',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden'
            }}>
              {displayDesc}
            </p>
          )}
        </div>

        <div style={{
          marginTop: '8px',
          paddingTop: '8px',
          borderTop: '1px solid var(--theme-divider, var(--border-light))',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '6px'
        }}>
          {hasValidFullOffer ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', flexShrink: 0 }}>
              <span style={{
                fontSize: '0.84rem',
                fontWeight: 700,
                color: 'var(--theme-price-color, var(--primary-emerald, #059669))',
                whiteSpace: 'nowrap',
                lineHeight: 1.15
              }}>
                {symbol}{formatPriceNumber(dish.offer_price)}
              </span>
              <span style={{
                fontSize: '0.68rem',
                color: '#94A3B8',
                textDecoration: 'line-through',
                fontWeight: 500,
                lineHeight: 1.1
              }}>
                {symbol}{formatPriceNumber(dish.price)}
              </span>
            </div>
          ) : (
            <span style={{
              fontSize: '0.84rem',
              fontWeight: 700,
              color: 'var(--theme-price-color, var(--text-dark))',
              whiteSpace: 'nowrap',
              lineHeight: 1.2,
              flexShrink: 0
            }}>
              {symbol}{formatPriceNumber(hasHalfPrice ? dish.price_half : dish.price)}
            </span>
          )}

          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '4px',
            marginLeft: 'auto'
          }}>
            {onAddToCart && isAvailable && (
              hasHalfPrice ? (
                <>
                  {renderCartAction('half', lang === 'hi' ? '+ हाफ' : '+ Half', true)}
                  {renderCartAction('full', lang === 'hi' ? '+ फुल' : '+ Full', false)}
                </>
              ) : (
                renderCartAction('full', lang === 'hi' ? '+ जोड़ें' : '+ Add', false)
              )
            )}
          </span>
        </div>
      </div>
    </article>
  );
});

export default DishCard;
