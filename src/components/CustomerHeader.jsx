import React from 'react';
import { ShieldCheck, Globe, Star, Info, Clock, Phone, MapPin } from 'lucide-react';
import { getRestaurantLogoUrl } from '../utils/imageHelper';
import { getBusinessTerminology } from '../utils/businessTaxonomy';

export default function CustomerHeader({ info, lang, tableNum, spaceType, spaceLabel, onToggleLang, onOpenInfoModal, onOpenAdmin, onCallStaff, onOpenReviewModal, locationVerified, onOpenLocationModal }) {
  const terminology = getBusinessTerminology(info || {});
  const isHi = lang === 'hi';
  const normalizedSpace = String(spaceType || info?.table_prefix || '').trim().toLowerCase();
  const isCounterSpace = normalizedSpace === 'counter' || String(tableNum || '').trim().toLowerCase() === 'counter';
  const isCinemaSpace = !isCounterSpace && (
    info?.business_type === 'cinema_theatre' ||
    info?.service_model === 'cinema' ||
    info?.service_model === 'seat_service' ||
    normalizedSpace === 'cinema_seat' ||
    normalizedSpace === 'cinema' ||
    String(tableNum || '').toLowerCase().includes('screen') ||
    String(tableNum || '').toLowerCase().includes('seat')
  );

  const getDisplayBadge = () => {
    if (!tableNum) return '';
    if (spaceLabel) return spaceLabel;
    const str = String(tableNum).trim();
    if (isCounterSpace) {
      return isHi ? '⚡ टेकअवे काउंटर' : '⚡ Counter';
    }
    const cMatch = str.match(/^S?(\d+)[- •,_:]+(?:Row[- ]*)?([A-Za-z0-9]+)[- •,_:]+(?:Seat[- ]*)?(\d+)$/i) ||
                   str.match(/Screen\s*(\d+)\s*[-•,|]\s*Row\s*([A-Za-z0-9]+)\s*[-•,|]\s*Seat\s*(\d+)/i);
    if (cMatch) {
      return `🎬 Screen ${cMatch[1]} • Row ${cMatch[2].toUpperCase()} • Seat ${cMatch[3]}`;
    }
    const prefix = String(info?.table_prefix || '').toLowerCase();
    const bizType = String(info?.business_type || '').toLowerCase();
    const serviceModel = String(info?.service_model || '').toLowerCase();

    // 2. Cinema Seats
    if (bizType === 'cinema_theatre' || serviceModel === 'cinema' || serviceModel === 'seat_service' || prefix === 'cinema_seat' || prefix === 'cinema' || prefix === 'seat' || normalizedSpace === 'cinema_seat' || normalizedSpace === 'cinema') {
      return str.toLowerCase().startsWith('screen') ? `🎬 ${str}` : `🎬 Seat ${str.replace(/^seat\s*#?/i, '')}`;
    }

    // 3. Hotel Rooms
    if (normalizedSpace !== 'table' && normalizedSpace !== 'cabin' && normalizedSpace !== 'vip' && (bizType === 'hotel_resort' || serviceModel === 'hotel' || serviceModel === 'in_room_dining' || prefix === 'room' || normalizedSpace === 'room' || /^room\s*#?\d+/i.test(str))) {
      return `🏨 Room ${str.replace(/^room\s*#?/i, '')}`;
    }

    // 4. Cabins & VIP Lounges
    if (prefix === 'cabin' || /^cabin\s*#?\d+/i.test(str)) {
      return `🛋️ ${str.toLowerCase().startsWith('cabin') ? str : `Cabin ${str}`}`;
    }
    if (prefix === 'vip' || /^vip\s*#?\d+/i.test(str)) {
      return `👑 ${str.toUpperCase()}`;
    }

    // 5. Default Dining Table
    return `🍽️ Table ${str.replace(/^table\s*#?/i, '')}`;
  };
  return (
    <header style={{
      background: 'var(--header-gradient, linear-gradient(180deg, rgba(10, 35, 21, 0.94) 0%, rgba(18, 55, 34, 0.94) 100%))',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      color: '#FFFFFF',
      padding: 'max(9px, env(safe-area-inset-top, 0px)) 14px 10px',
      borderBottom: '1px solid var(--border-light, rgba(212, 175, 55, 0.35))',
      position: 'relative',
      zIndex: 100,
      boxShadow: '0 4px 16px rgba(0,0,0,0.14)'
    }}>
      {/* Top Mobile Bar: Language Pill + Table Indicator + Call Staff + Google Review Button */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '7px',
        flexWrap: 'wrap',
        gap: '5px'
      }}>
        {/* Language Switcher (Gated by Plan matrix: multi_language_enabled) */}
        {(info?.multi_language_enabled !== false && info?.multi_language_enabled !== 0) ? (
          <button
            type="button"
            onClick={onToggleLang}
            aria-label={isHi ? 'भाषा बदलें (English / हिंदी)' : 'Switch language (EN / हिंदी)'}
            style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              color: '#FFFFFF',
              background: 'rgba(255, 255, 255, 0.14)',
              border: '1px solid var(--border-light, rgba(212, 175, 55, 0.5))',
              padding: '4px 10px',
              borderRadius: 'var(--radius-pill)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
              flexShrink: 0
            }}
          >
            <Globe size={12} color="var(--gold-bright, #D4AF37)" />
            {isHi ? 'हिंदी' : 'EN / हिंदी'}
          </button>
        ) : <div />}

        {/* Right Action Group: Rate Us + Table Indicator + Call Staff */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '6px', maxWidth: '100%', minWidth: 0 }}>
          {onOpenReviewModal && Boolean(info?.google_reviews_enabled) && (
            <button
              type="button"
              onClick={onOpenReviewModal}
              style={{
                fontSize: '0.68rem',
                fontWeight: 800,
                color: 'var(--dock-btn-text, #0A2315)',
                background: 'var(--gold-gradient, linear-gradient(135deg, var(--gold-bright, #FFD700) 0%, var(--gold-primary, #DFBA67) 100%))',
                border: '1px solid var(--border-light, rgba(255, 255, 255, 0.5))',
                padding: '4px 10px',
                borderRadius: 'var(--radius-pill)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                boxShadow: 'var(--theme-shadow, 0 2px 6px rgba(0, 0, 0, 0.2))',
                cursor: 'pointer',
                flexShrink: 0
              }}
              title={isHi ? 'गूगल पर रेट और रिव्यू दें' : 'Rate & Review on Google'}
            >
              <Star size={11} fill="currentColor" color="currentColor" /> {isHi ? 'रेट करें' : 'Rate Us'}
            </button>
          )}

          {/* Table Indicator / View-Only Badge */}
          {tableNum ? (
            <>
              <span
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  color: '#86EFAC',
                  background: 'rgba(5, 20, 12, 0.55)',
                  border: '1px solid rgba(74, 222, 128, 0.45)',
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-pill)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  boxSizing: 'border-box'
                }}
              >
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#4ADE80', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{getDisplayBadge()}</span>
              </span>

              {onCallStaff && !isCounterSpace && !isCinemaSpace && (info?.show_waiter_call !== false && info?.show_waiter_call !== 0 && info?.show_waiter_call !== '0') && (
                <button
                  type="button"
                  onClick={onCallStaff}
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    color: '#FFFFFF',
                    background: 'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)',
                    border: '1px solid #C4B5FD',
                    padding: '4px 10px',
                    borderRadius: 'var(--radius-pill)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    boxShadow: '0 2px 8px rgba(124, 58, 237, 0.3)',
                    cursor: 'pointer',
                    flexShrink: 0
                  }}
                >
                  <span style={{ fontSize: '0.74rem' }}>🛎️</span> {isHi ? 'स्टाफ बुलाएं' : (terminology.callStaffLabel || 'Call Staff')}
                </button>
              )}
            </>
          ) : (
            <span style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              color: '#F1F5F9',
              background: 'rgba(15, 23, 42, 0.42)',
              border: '1px solid rgba(255, 255, 255, 0.28)',
              padding: '4px 10px',
              borderRadius: 'var(--radius-pill)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              boxSizing: 'border-box'
            }}>
              📖 {isHi ? 'केवल देखने के लिए मेनू' : 'View Only Menu'}
            </span>
          )}
        </div>
      </div>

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
          background: 'rgba(10, 25, 18, 0.45)',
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
            fontSize: '1rem',
            fontWeight: 800,
            color: '#FFFFFF',
            lineHeight: 1.2,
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
              color: '#4ADE80',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}>
              <ShieldCheck size={13} color="#4ADE80" style={{ flexShrink: 0 }} />
              {info?.badge || (lang === 'hi' ? 'डिजिटल मेन्यू' : 'Digital Menu')}
            </span>

            <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.7rem' }}>•</span>

            <button
              type="button"
              onClick={onOpenInfoModal}
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                color: '#FEFCE8',
                textDecoration: 'underline',
                padding: '2px 0',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              {isHi ? 'जानकारी' : 'Info & Timings'}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
