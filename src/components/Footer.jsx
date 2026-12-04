import React from 'react';
import { Phone, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { TqSquareBadge, TouchQrWordmark } from './Common/TouchQrBrandLogo';

export default function Footer({ info, lang = 'en', onOpenAdmin, onOpenReviewModal }) {
  const isHi = lang === 'hi';
  const openingHoursText = String(info?.openingHours || info?.opening_hours || '').trim();
  return (
    <footer style={{
      background: 'var(--footer-gradient, linear-gradient(180deg, #05140B 0%, #0A2315 100%))',
      color: '#FFFFFF',
      marginTop: '40px',
      padding: '40px 20px calc(136px + env(safe-area-inset-bottom, 0px))',
      borderTop: '3px solid var(--gold-bright)'
    }}>
      <div style={{
        maxWidth: '800px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: '16px'
      }}>
        <div>
          <h3 style={{
            fontSize: '1.4rem',
            fontWeight: 800,
            color: '#FFFFFF',
            marginBottom: '4px'
          }}>
            {info?.name || 'Digital Menu'}
          </h3>
          {info?.tagline && (
            <p style={{
              fontSize: '0.84rem',
              color: '#A7F3D0',
              fontWeight: 600
            }}>
              {info.tagline}
            </p>
          )}
        </div>

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '20px',
          fontSize: '0.85rem',
          color: 'rgba(255,255,255,0.9)'
        }}>
          {openingHoursText && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={16} color="var(--gold-bright, #A7F3D0)" />
              <span>{openingHoursText}</span>
            </div>
          )}

          {info?.phone && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Phone size={16} color="var(--gold-bright, #A7F3D0)" />
              <a href={`tel:${info.phone}`} style={{ color: 'inherit', textDecoration: 'none', fontWeight: 700 }}>
                {info.phone}
              </a>
            </div>
          )}
        </div>

        {info?.address && (
          <div style={{
            fontSize: '0.82rem',
            color: 'rgba(255, 255, 255, 0.75)',
            maxWidth: '450px',
            lineHeight: 1.4
          }}>
            <MapPin size={14} color="var(--gold-bright, #A7F3D0)" style={{ verticalAlign: 'middle', marginRight: '4px' }} />
            {info.address}
          </div>
        )}

        {Boolean(info?.google_reviews_enabled) && onOpenReviewModal && (
          <button
            type="button"
            onClick={onOpenReviewModal}
            style={{
              background: 'var(--gold-gradient, linear-gradient(135deg, #FFD700 0%, #FFA500 100%))',
              color: 'var(--dock-btn-text, #0A2315)',
              border: 'none',
              padding: '8px 18px',
              borderRadius: 'var(--radius-pill)',
              fontSize: '0.82rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)',
              marginTop: '4px'
            }}
          >
            ⭐ {isHi ? 'गूगल पर हमें रेट और रिव्यू दें' : 'Rate & Review Us on Google'}
          </button>
        )}

        <div style={{
          width: '60px',
          height: '1px',
          background: 'rgba(255, 255, 255, 0.3)',
          margin: '4px 0'
        }} />

        <div style={{
          width: '100%',
          textAlign: 'center',
          fontSize: '0.78rem',
          color: 'rgba(255, 255, 255, 0.6)'
        }}>
          <div>© {new Date().getFullYear()} {info?.name || (isHi ? 'डिजिटल मेनू' : 'Digital Menu')}. {isHi ? 'सर्वाधिकार सुरक्षित।' : 'All rights reserved.'}</div>
          {!info?.watermark_removal_enabled && (
            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.12)', fontSize: '0.75rem', color: 'rgba(255,255,255,0.75)' }}>
              <a href="/" target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', color: 'rgba(255,255,255,0.88)', fontWeight: 700, textDecoration: 'none' }}>
                <span style={{ fontStyle: 'italic' }}>{isHi ? 'संचालित:' : 'Powered by'}</span>
                <TqSquareBadge size={18} />
                <TouchQrWordmark darkBg={true} style={{ fontSize: '0.82rem' }} />
                <span style={{ color: '#94A3B8', fontWeight: 600 }}>— Smart Digital Menu & QR Platform</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
