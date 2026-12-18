import React from 'react';
import { Phone, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { TouchQrWordmark } from './Common/TouchQrBrandLogo';
import { isFlagEnabled } from '../utils/customerHelpers';

export default function Footer({ info, lang = 'en', onOpenAdmin, onOpenReviewModal }) {
  const isHi = lang === 'hi';
  const openingHoursText = String(info?.openingHours || info?.opening_hours || '').trim();
  return (
    <footer style={{
      background: 'var(--footer-gradient, linear-gradient(180deg, #05140B 0%, #0A2315 100%))',
      color: '#FFFFFF',
      marginTop: '16px',
      padding: '28px 18px calc(132px + env(safe-area-inset-bottom, 0px))',
      borderTop: '3px solid var(--gold-bright)'
    }}>
      <div style={{
        maxWidth: '800px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: '14px'
      }}>
        <div>
          <h3 style={{
            fontSize: '1.3rem',
            fontWeight: 800,
            color: '#FFFFFF',
            textTransform: 'capitalize',
            marginBottom: '4px'
          }}>
            {info?.name || 'Digital Menu'}
          </h3>
          {info?.tagline && (
            <p style={{
              fontSize: '0.82rem',
              color: 'var(--gold-bright, #FDE68A)',
              fontWeight: 600,
              margin: 0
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

        {isFlagEnabled(info?.google_reviews_enabled, false) && onOpenReviewModal && (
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
            {isHi ? 'गूगल पर हमें रेट और रिव्यू दें' : 'Rate & Review Us on Google'}
          </button>
        )}

        {(() => {
          const safeUrl = (u) => {
            const s = String(u || '').trim();
            return /^https?:\/\//i.test(s) ? s : '';
          };
          const ig = safeUrl(info?.instagram_url);
          const fb = safeUrl(info?.facebook_url);
          const web = safeUrl(info?.website_url);
          if (!ig && !fb && !web) return null;
          return (
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px', marginTop: '2px' }}>
              {ig && (
                <a href={ig} target="_blank" rel="noopener noreferrer" style={{ padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                  Instagram ↗
                </a>
              )}
              {fb && (
                <a href={fb} target="_blank" rel="noopener noreferrer" style={{ padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                  Facebook ↗
                </a>
              )}
              {web && (
                <a href={web} target="_blank" rel="noopener noreferrer" style={{ padding: '6px 12px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                  Website ↗
                </a>
              )}
            </div>
          );
        })()}

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px 10px',
          fontSize: '0.74rem',
          fontWeight: 600,
          color: 'rgba(255, 255, 255, 0.78)',
          marginTop: '2px'
        }}>
          {(() => {
            const slugQuery = info?.slug ? `?slug=${encodeURIComponent(String(info.slug).trim())}` : '';
            const linkStyle = { color: 'inherit', textDecoration: 'none' };
            return (
              <>
                <a href={`/privacy-policy${slugQuery}`} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {isHi ? 'प्राइवेसी पॉलिसी' : 'Privacy Policy'}
                </a>
                <span style={{ opacity: 0.4 }}>•</span>
                <a href={`/terms-of-service${slugQuery}`} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {isHi ? 'नियम व शर्तें' : 'Terms of Service'}
                </a>
                <span style={{ opacity: 0.4 }}>•</span>
                <a href={`/refund-policy${slugQuery}`} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {isHi ? 'रिफंड पॉलिसी' : 'Refund Policy'}
                </a>
                <span style={{ opacity: 0.4 }}>•</span>
                <a href={`/contact${slugQuery}`} target="_blank" rel="noopener noreferrer" style={linkStyle}>
                  {isHi ? 'संपर्क करें' : 'Contact Us'}
                </a>
              </>
            );
          })()}
        </div>

        <div style={{
          width: '100%',
          textAlign: 'center',
          fontSize: '0.76rem',
          color: 'rgba(255, 255, 255, 0.6)'
        }}>
          <div style={{ textTransform: 'capitalize' }}>© {new Date().getFullYear()} {info?.name || (isHi ? 'डिजिटल मेनू' : 'Digital Menu')}. {isHi ? 'सर्वाधिकार सुरक्षित।' : 'All rights reserved.'}</div>
          {!info?.watermark_removal_enabled && (
            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.12)', fontSize: '0.74rem', color: 'rgba(255,255,255,0.72)' }}>
              <a href="/" target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: '5px', color: 'rgba(255,255,255,0.88)', fontWeight: 700, textDecoration: 'none' }}>
                <span style={{ fontWeight: 500, color: 'rgba(255,255,255,0.68)' }}>{isHi ? 'संचालित:' : 'Powered by'}</span>
                <TouchQrWordmark darkBg={true} style={{ fontSize: '0.82rem' }} />
              </a>
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
