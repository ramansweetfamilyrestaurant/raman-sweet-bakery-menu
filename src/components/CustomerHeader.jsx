import React from 'react';
import { ShieldCheck, Globe } from 'lucide-react';
import { getRestaurantLogoUrl } from '../utils/imageHelper';
import { getBusinessTerminology } from '../utils/businessTaxonomy';
import { isFlagEnabled } from '../utils/customerHelpers';

export default function CustomerHeader({ info, lang, tableNum, spaceType, spaceLabel, onToggleLang, onOpenInfoModal, onCallStaff, onOpenReviewModal }) {
  const terminology = getBusinessTerminology(info || {});
  const isHi = lang === 'hi';
  const normalizedSpace = String(spaceType || info?.table_prefix || '').trim().toLowerCase();
  const isCounterSpace = normalizedSpace === 'counter' || String(tableNum || '').trim().toLowerCase() === 'counter';
  const isExplicitDiningOrHotelSpace = ['table', 'cabin', 'vip', 'room'].includes(normalizedSpace);

  const getDisplayBadge = () => {
    if (!tableNum) return '';
    if (spaceLabel) {
      const compactCinema = String(spaceLabel).match(/Screen\s*(\d+)\s*[•\-|,]\s*Row\s*([A-Za-z0-9]+)\s*[•\-|,]\s*Seat\s*(\d+)/i);
      if (compactCinema) {
        return `Scr ${compactCinema[1]} • ${compactCinema[2].toUpperCase()}-${compactCinema[3]}`;
      }
      return String(spaceLabel).replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\s]+/u, '').trim();
    }
    const str = String(tableNum).trim();
    if (isCounterSpace) {
      return isHi ? 'टेकअवे काउंटर' : 'Counter';
    }
    const cMatch = str.match(/^S?(\d+)[- •,_:]+(?:Row[- ]*)?([A-Za-z0-9]+)[- •,_:]+(?:Seat[- ]*)?(\d+)$/i) ||
                   str.match(/Screen\s*(\d+)\s*[-•,|]\s*Row\s*([A-Za-z0-9]+)\s*[-•,|]\s*Seat\s*(\d+)/i);
    if (cMatch) {
      return `Scr ${cMatch[1]} • ${cMatch[2].toUpperCase()}-${cMatch[3]}`;
    }
    const prefix = String(info?.table_prefix || '').toLowerCase();
    const bizType = String(info?.business_type || '').toLowerCase();
    const serviceModel = String(info?.service_model || '').toLowerCase();

    // 2. Cinema Seats
    if (!isExplicitDiningOrHotelSpace && (bizType === 'cinema_theatre' || serviceModel === 'cinema' || serviceModel === 'seat_service' || prefix === 'cinema_seat' || prefix === 'cinema' || prefix === 'seat' || normalizedSpace === 'cinema_seat' || normalizedSpace === 'cinema')) {
      return str.toLowerCase().startsWith('screen') ? str : `Seat ${str.replace(/^seat\s*#?/i, '')}`;
    }

    // 3. Hotel Rooms
    if (normalizedSpace !== 'table' && normalizedSpace !== 'cabin' && normalizedSpace !== 'vip' && (bizType === 'hotel_resort' || serviceModel === 'hotel' || serviceModel === 'in_room_dining' || prefix === 'room' || normalizedSpace === 'room' || /^room\s*#?\d+/i.test(str))) {
      return `Room ${str.replace(/^room\s*#?/i, '')}`;
    }

    // 4. Cabins & VIP Lounges
    if (normalizedSpace === 'cabin' || prefix === 'cabin' || /^cabin\s*#?\d+/i.test(str)) {
      return str.toLowerCase().startsWith('cabin') ? str : `Cabin ${str}`;
    }
    if (normalizedSpace === 'vip' || prefix === 'vip' || /^vip\s*#?\d+/i.test(str)) {
      return /^vip/i.test(str) ? str.toUpperCase() : `VIP ${str.toUpperCase()}`;
    }

    // 5. Default Dining Table
    return `Table ${str.replace(/^table\s*#?/i, '')}`;
  };
  const showCallStaff = Boolean(
    tableNum &&
    onCallStaff &&
    !isCounterSpace &&
    isFlagEnabled(info?.permissions?.seat_assistance_enabled, true) &&
    isFlagEnabled(info?.seat_assistance_enabled, true) &&
    isFlagEnabled(info?.show_waiter_call, true)
  );
  const showLangToggle = isFlagEnabled(info?.multi_language_enabled, true);
  const badgeText = getDisplayBadge();
  const hasTopBarContent = Boolean(showLangToggle || (tableNum && badgeText) || showCallStaff || !tableNum);

  const subtleGlassPillStyle = {
    fontSize: '0.66rem',
    fontWeight: 700,
    color: '#FFFFFF',
    background: 'rgba(255, 255, 255, 0.12)',
    border: '1px solid rgba(255, 255, 255, 0.24)',
    padding: '3px 10px',
    borderRadius: 'var(--radius-pill)',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    cursor: 'pointer',
    flexShrink: 0,
    whiteSpace: 'nowrap',
    height: '24px',
    boxSizing: 'border-box'
  };

  return (
    <header style={{
      background: 'var(--header-gradient, linear-gradient(180deg, rgba(10, 35, 21, 0.94) 0%, rgba(18, 55, 34, 0.94) 100%))',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      color: '#FFFFFF',
      padding: 'max(8px, env(safe-area-inset-top, 0px)) 14px 10px',
      borderBottom: '1px solid var(--border-light, rgba(212, 175, 55, 0.35))',
      position: 'relative',
      zIndex: 100,
      boxShadow: '0 4px 16px rgba(0,0,0,0.14)'
    }}>
      <div style={{ maxWidth: '800px', margin: '0 auto' }}>
      {/* Top Responsive Utility Bar (Max 3 clean items: Seat Pill Left, Lang + Help Right) */}
      {hasTopBarContent && (
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '8px',
        flexWrap: 'wrap',
        gap: '6px'
      }}>
        {/* Left Group: Active Seat/Table/Room/Counter Pill or View-Only */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', minWidth: 0, maxWidth: '100%' }}>
          {tableNum && badgeText ? (
            <span
              style={{
                fontSize: '0.66rem',
                fontWeight: 800,
                color: '#FFFFFF',
                background: 'rgba(0, 0, 0, 0.28)',
                border: '1px solid rgba(255, 255, 255, 0.28)',
                padding: '3px 9px',
                borderRadius: 'var(--radius-pill)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                minWidth: 0,
                maxWidth: '100%',
                height: '24px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                boxSizing: 'border-box'
              }}
            >
              <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#4ADE80', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{badgeText}</span>
            </span>
          ) : (
            <span style={{
              ...subtleGlassPillStyle,
              cursor: 'default',
              background: 'rgba(0, 0, 0, 0.24)'
            }}>
              {isHi ? 'केवल देखने के लिए मेनू' : 'View Only Menu'}
            </span>
          )}
        </div>

        {/* Right Utility Group: Language + Help (uniform subtle glass pills) */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '6px', flexShrink: 0, marginLeft: 'auto' }}>
          {showLangToggle && (
            <button
              type="button"
              onClick={onToggleLang}
              aria-label={isHi ? 'भाषा बदलें (English / हिंदी)' : 'Switch language (EN / हिंदी)'}
              style={subtleGlassPillStyle}
            >
              <Globe size={11} color="rgba(255, 255, 255, 0.85)" />
              {isHi ? 'हिंदी' : 'EN / हिंदी'}
            </button>
          )}

          {showCallStaff && (
            <button
              type="button"
              onClick={onCallStaff}
              style={subtleGlassPillStyle}
            >
              {isHi ? 'मदद' : (terminology.callStaffLabel || 'Help')}
            </button>
          )}
        </div>
      </div>
      )}

      {/* Main Restaurant Brand Row */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        textAlign: 'left'
      }}>
        {/* Logo Avatar */}
        <div style={{
          width: '40px',
          height: '40px',
          borderRadius: '50%',
          border: '2px solid var(--gold-bright, #D4AF37)',
          padding: '1px',
          background: 'rgba(0, 0, 0, 0.22)',
          overflow: 'hidden',
          flexShrink: 0
        }}>
          <img 
            src={getRestaurantLogoUrl(info?.logo)} 
            alt={info?.name || 'Brand Logo'}
            style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
            onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
          />
        </div>

        {/* Titles */}
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <h1 style={{
            margin: 0,
            fontSize: '1rem',
            fontWeight: 800,
            color: '#FFFFFF',
            lineHeight: 1.2,
            textTransform: 'capitalize',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical'
          }}>
            {info?.name || 'Digital Menu'}
          </h1>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 6px', marginTop: '3px' }}>
            <span style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              color: 'var(--gold-bright, #FDE68A)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <ShieldCheck size={13} color="var(--gold-bright, #FDE68A)" style={{ flexShrink: 0 }} />
              {info?.badge || (lang === 'hi' ? 'डिजिटल मेन्यू' : 'Digital Menu')}
            </span>

            <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.7rem' }}>•</span>

            <button
              type="button"
              onClick={onOpenInfoModal}
              style={{
                background: 'transparent',
                border: 'none',
                fontSize: '0.72rem',
                fontWeight: 600,
                color: 'rgba(255, 255, 255, 0.88)',
                padding: '2px 0',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              {isHi ? 'जानकारी ›' : 'Info & Timings ›'}
            </button>
          </div>
        </div>
      </div>
      </div>
    </header>
  );
}
