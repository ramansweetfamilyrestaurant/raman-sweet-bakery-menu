import React, { useEffect, useState } from 'react';
import { X, Clock, Phone, MapPin, ShieldCheck, ExternalLink, Star, Store } from 'lucide-react';
import { getRestaurantLogoUrl } from '../utils/imageHelper';
import { triggerHaptic } from '../utils/haptics';
import { sanitizeHttpUrl, openSafeExternalUrl, isFlagEnabled } from '../utils/customerHelpers';

export default function RestaurantInfoModal({ info, lang = 'en', onClose, onOpenReviewModal }) {
  const [copiedWifi, setCopiedWifi] = useState(false);
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const fssaiText = info?.fssai_lic_no ? String(info.fssai_lic_no).trim() : '';
  const openingHoursText = String(info?.openingHours || info?.opening_hours || '').trim();
  const phoneText = String(info?.phone || '').trim();
  const addressText = String(info?.address || '').trim();
  const mapsUrl = String(info?.google_maps_url || '').trim();
  const safeMapsUrl = sanitizeHttpUrl(mapsUrl);
  const hasReviewsBtn = isFlagEnabled(info?.google_reviews_enabled, false) && Boolean(onOpenReviewModal || sanitizeHttpUrl(info?.google_review_url) || safeMapsUrl);
  const hasSocialLinks = Boolean(
    sanitizeHttpUrl(info?.instagram_url) ||
    sanitizeHttpUrl(info?.facebook_url) ||
    sanitizeHttpUrl(info?.website_url)
  );
  const hasHotelStayInfo = Boolean(
    info?.hotel_wifi_ssid ||
    info?.hotel_reception_phone ||
    info?.hotel_breakfast_hours ||
    info?.hotel_checkin_time ||
    info?.hotel_checkout_time ||
    info?.hotel_facilities_hours ||
    info?.hotel_nearby_places
  );
  const hasAnyInfo = Boolean(fssaiText || openingHoursText || phoneText || addressText || safeMapsUrl || hasReviewsBtn || hasSocialLinks || hasHotelStayInfo);

  const infoRowStyle = {
    background: 'var(--bg-secondary, #F8FAFC)',
    border: '1px solid var(--theme-card-border, var(--border-light, #E2E8F0))',
    borderRadius: '14px',
    padding: '11px 13px',
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px'
  };

  const iconWrapStyle = {
    width: '32px',
    height: '32px',
    borderRadius: '10px',
    background: 'var(--theme-card-bg, #FFFFFF)',
    border: '1px solid var(--theme-card-border, var(--border-light, #E2E8F0))',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    color: 'var(--theme-price-color, var(--primary-emerald))'
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={info?.name || (lang === 'hi' ? 'आउटलेट जानकारी' : 'Outlet Information')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10020,
        background: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
        animation: 'sheetBackdropFade 0.2s ease-out'
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--theme-modal-bg, #FFFFFF)',
          color: 'var(--text-dark)',
          borderRadius: '20px',
          width: '100%',
          maxWidth: '460px',
          maxHeight: '88dvh',
          boxSizing: 'border-box',
          boxShadow: '0 20px 44px rgba(0, 0, 0, 0.3)',
          border: '1px solid var(--theme-card-border, var(--theme-modal-border, rgba(226, 232, 240, 0.9)))',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          animation: 'fadeIn 0.22s cubic-bezier(0.16, 1, 0.3, 1)'
        }}
      >
        {/* Header */}
        <div style={{
          background: 'var(--header-gradient, linear-gradient(135deg, #0A2315 0%, #123722 100%))',
          color: '#FFFFFF',
          padding: '12px 15px',
          flexShrink: 0,
          position: 'relative'
        }}>
          <button
            type="button"
            onClick={() => { triggerHaptic('light'); if (onClose) onClose(); }}
            aria-label={lang === 'hi' ? 'बंद करें' : 'Close modal'}
            style={{
              position: 'absolute',
              top: '10px',
              right: '10px',
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#FFFFFF',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            <X size={15} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingRight: '36px', minWidth: 0 }}>
            <img
              src={getRestaurantLogoUrl(info?.logo)}
              alt={info?.name || 'Logo'}
              onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/images/default-logo.webp'; }}
              style={{ width: '40px', height: '40px', borderRadius: '50%', border: '2px solid var(--gold-bright, #D4AF37)', background: 'rgba(0, 0, 0, 0.22)', objectFit: 'cover', flexShrink: 0 }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3 style={{ fontSize: '1.0rem', fontWeight: 800, color: '#FFFFFF', lineHeight: 1.2, margin: 0, textTransform: 'capitalize', overflowWrap: 'break-word' }}>
                {info?.name || (lang === 'hi' ? 'डिजिटल मेन्यू' : 'Digital Menu')}
              </h3>
              <span style={{ fontSize: '0.70rem', color: '#4ADE80', fontWeight: 700, display: 'block', marginTop: '1px', overflowWrap: 'break-word' }}>
                {info?.badge || info?.tagline || (lang === 'hi' ? 'डिजिटल मेन्यू और ऑर्डरिंग' : 'Digital Menu & Ordering')}
              </span>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div style={{ padding: '11px 13px', overflowY: 'auto', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {/* FSSAI Certified Banner - Only when FSSAI license number is configured */}
          {fssaiText && (
            <div style={{
              background: '#ECFDF5',
              border: '1px solid #A7F3D0',
              borderRadius: '11px',
              padding: '7px 11px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                <ShieldCheck size={17} color="#16A34A" style={{ flexShrink: 0 }} />
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#16A34A', whiteSpace: 'nowrap' }}>
                  {lang === 'hi' ? 'FSSAI प्रमाणित' : 'FSSAI Certified'}
                </span>
              </div>
              <span style={{ fontSize: '0.70rem', color: '#15803D', fontWeight: 700, whiteSpace: 'nowrap' }}>
                {lang === 'hi' ? 'लाइसेंस:' : 'Lic:'} {fssaiText}
              </span>
            </div>
          )}

          {/* Compact Combined Outlet Info Card */}
          {(openingHoursText || phoneText || addressText) && (
            <div style={{
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px solid var(--theme-card-border, var(--border-light, #E2E8F0))',
              borderRadius: '12px',
              padding: '2px 11px',
              display: 'flex',
              flexDirection: 'column'
            }}>
              {openingHoursText && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '5px 0', borderBottom: (phoneText || addressText) ? '1px solid var(--border-light, #E2E8F0)' : 'none' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap' }}>
                    <Clock size={14} style={{ color: 'var(--theme-price-color, var(--primary-emerald))' }} />
                    {lang === 'hi' ? 'समय' : 'Hours'}
                  </span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-dark)', textAlign: 'right' }}>
                    {openingHoursText}
                  </span>
                </div>
              )}

              {phoneText && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '5px 0', borderBottom: addressText ? '1px solid var(--border-light, #E2E8F0)' : 'none' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap' }}>
                    <Phone size={14} style={{ color: 'var(--theme-price-color, var(--primary-emerald))' }} />
                    {lang === 'hi' ? 'संपर्क' : 'Phone'}
                  </span>
                  <a
                    href={`tel:${phoneText}`}
                    style={{ fontSize: '0.80rem', fontWeight: 800, color: 'var(--theme-price-color, var(--primary-emerald))', textDecoration: 'none', textAlign: 'right' }}
                  >
                    {phoneText}
                  </a>
                </div>
              )}

              {addressText && (
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', padding: '5px 0' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted, #64748B)', whiteSpace: 'nowrap', marginTop: '1px' }}>
                    <MapPin size={14} style={{ color: 'var(--theme-price-color, var(--primary-emerald))' }} />
                    {lang === 'hi' ? 'पता' : 'Address'}
                  </span>
                  <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-dark)', textAlign: 'right', lineHeight: 1.35, overflowWrap: 'break-word' }}>
                    {addressText}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Hotel Stay & Wi-Fi Info */}
          {hasHotelStayInfo && (
            <div style={{
              background: 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 100%)',
              border: '1px solid #BFDBFE',
              borderRadius: '13px',
              padding: '9px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
              fontSize: '0.75rem',
              color: '#1E3A8A'
            }}>
              <div style={{ fontSize: '0.70rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#1D4ED8' }}>
                🏨 {lang === 'hi' ? 'होटल ठहरने की जानकारी' : 'Hotel Stay Information'}
              </div>

              {(info?.hotel_wifi_ssid || info?.hotel_wifi_password) && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  background: '#FFFFFF',
                  border: '1px solid #DBEAFE',
                  borderRadius: '12px',
                  padding: '7px 10px'
                }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
                      📶 Guest Wi-Fi
                    </div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', overflowWrap: 'anywhere' }}>
                      {info?.hotel_wifi_ssid || 'Wi-Fi'}
                    </div>
                    {info?.hotel_wifi_password && (
                      <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#1D4ED8', marginTop: '1px', overflowWrap: 'anywhere' }}>
                        Pass: {info.hotel_wifi_password}
                      </div>
                    )}
                  </div>
                  {info?.hotel_wifi_password && (
                    <button
                      type="button"
                      className="tq-tap"
                      onClick={async () => {
                        triggerHaptic('light');
                        const pwd = String(info.hotel_wifi_password || '');
                        let copied = false;
                        try {
                          if (navigator.clipboard && window.isSecureContext) {
                            await navigator.clipboard.writeText(pwd);
                            copied = true;
                          }
                        } catch {}
                        if (!copied) {
                          try {
                            const ta = document.createElement('textarea');
                            ta.value = pwd;
                            ta.style.position = 'fixed';
                            ta.style.opacity = '0';
                            document.body.appendChild(ta);
                            ta.select();
                            copied = document.execCommand('copy');
                            document.body.removeChild(ta);
                          } catch {}
                        }
                        if (copied) {
                          setCopiedWifi(true);
                          setTimeout(() => setCopiedWifi(false), 2000);
                        }
                      }}
                      style={{
                        flexShrink: 0,
                        padding: '6px 11px',
                        borderRadius: '999px',
                        border: copiedWifi ? '1px solid #86EFAC' : '1px solid #93C5FD',
                        background: copiedWifi ? '#DCFCE7' : '#EFF6FF',
                        color: copiedWifi ? '#166534' : '#1D4ED8',
                        fontSize: '0.71rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {copiedWifi ? (lang === 'hi' ? 'कॉपी ✓' : 'Copied ✓') : (lang === 'hi' ? 'कॉपी करें' : 'Copy')}
                    </button>
                  )}
                </div>
              )}

              {(info?.hotel_checkin_time || info?.hotel_checkout_time) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
                  {info?.hotel_checkin_time && (
                    <div style={{ background: '#FFFFFF', border: '1px solid #DBEAFE', borderRadius: '11px', padding: '8px 10px' }}>
                      <div style={{ fontSize: '0.65rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                        🛎️ {lang === 'hi' ? 'चेक-इन' : 'Check-in'}
                      </div>
                      <div style={{ fontSize: '0.80rem', fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
                        {info.hotel_checkin_time}
                      </div>
                    </div>
                  )}
                  {info?.hotel_checkout_time && (
                    <div style={{ background: '#FFFFFF', border: '1px solid #DBEAFE', borderRadius: '11px', padding: '8px 10px' }}>
                      <div style={{ fontSize: '0.65rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                        🏨 {lang === 'hi' ? 'चेक-आउट' : 'Check-out'}
                      </div>
                      <div style={{ fontSize: '0.80rem', fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
                        {info.hotel_checkout_time}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(info?.hotel_reception_phone || info?.hotel_breakfast_hours || info?.hotel_facilities_hours || info?.hotel_nearby_places) && (
                <div style={{
                  background: '#FFFFFF',
                  border: '1px solid #DBEAFE',
                  borderRadius: '12px',
                  padding: '2px 10px',
                  display: 'flex',
                  flexDirection: 'column'
                }}>
                  {info?.hotel_reception_phone && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '5px 0', borderBottom: (info?.hotel_breakfast_hours || info?.hotel_facilities_hours || info?.hotel_nearby_places) ? '1px solid #F1F5F9' : 'none' }}>
                      <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#64748B', whiteSpace: 'nowrap' }}>
                        📞 {lang === 'hi' ? 'रिसेप्शन' : 'Reception'}
                      </span>
                      {(() => {
                        const rawRec = String(info.hotel_reception_phone || '');
                        const m = rawRec.match(/\+?\d[\d\s-]{5,14}\d/);
                        const dialRec = m ? m[0].replace(/[\s-]/g, '') : rawRec.replace(/[^\d+]/g, '');
                        return dialRec ? (
                          <a
                            href={`tel:${dialRec}`}
                            onClick={() => triggerHaptic('light')}
                            style={{ fontSize: '0.78rem', fontWeight: 800, color: '#1D4ED8', textDecoration: 'none', textAlign: 'right', overflowWrap: 'anywhere' }}
                          >
                            {rawRec}
                          </a>
                        ) : (
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', textAlign: 'right', overflowWrap: 'anywhere' }}>
                            {rawRec}
                          </span>
                        );
                      })()}
                    </div>
                  )}
                  {info?.hotel_breakfast_hours && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '5px 0', borderBottom: (info?.hotel_facilities_hours || info?.hotel_nearby_places) ? '1px solid #F1F5F9' : 'none' }}>
                      <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#64748B', whiteSpace: 'nowrap' }}>
                        🍳 {lang === 'hi' ? 'नाश्ता' : 'Breakfast'}
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', textAlign: 'right', overflowWrap: 'anywhere' }}>
                        {info.hotel_breakfast_hours}
                      </span>
                    </div>
                  )}
                  {info?.hotel_facilities_hours && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', padding: '5px 0', borderBottom: info?.hotel_nearby_places ? '1px solid #F1F5F9' : 'none' }}>
                      <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#64748B', whiteSpace: 'nowrap' }}>
                        🏊 {lang === 'hi' ? 'सुविधाएं' : 'Facilities'}
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', textAlign: 'right', overflowWrap: 'anywhere' }}>
                        {info.hotel_facilities_hours}
                      </span>
                    </div>
                  )}
                  {info?.hotel_nearby_places && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', padding: '5px 0' }}>
                      <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#64748B', whiteSpace: 'nowrap' }}>
                        🗺️ {lang === 'hi' ? 'नज़दीक' : 'Nearby'}
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', textAlign: 'right', overflowWrap: 'anywhere' }}>
                        {info.hotel_nearby_places}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Empty Info Fallback */}
          {!hasAnyInfo && (
            <div style={{
              textAlign: 'center',
              padding: '24px 14px',
              color: 'var(--text-muted, #64748B)'
            }}>
              <Store size={28} style={{ opacity: 0.45, marginBottom: '8px' }} />
              <p style={{ fontSize: '0.84rem', fontWeight: 600, margin: 0 }}>
                {lang === 'hi' ? 'आउटलेट की जानकारी जल्द ही अपडेट होगी।' : 'Business details will be updated soon.'}
              </p>
            </div>
          )}

          {(() => {
            const safeUrl = (u) => {
              const s = String(u || '').trim();
              return /^https?:\/\//i.test(s) ? s : '';
            };
            const ig = safeUrl(info?.instagram_url);
            const fb = safeUrl(info?.facebook_url);
            const web = safeUrl(info?.website_url);
            const isYoutube = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(web);
            if (!ig && !fb && !web) return null;
            return (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px', justifyContent: 'center' }}>
                {ig && (
                  <a href={ig} target="_blank" rel="noopener noreferrer" className="tq-tap" style={{ padding: '5px 11px', borderRadius: '999px', border: '1px solid #F5D0FE', background: '#FDF4FF', color: '#C13584', fontSize: '0.72rem', fontWeight: 800, textDecoration: 'none' }}>
                    Instagram ↗
                  </a>
                )}
                {fb && (
                  <a href={fb} target="_blank" rel="noopener noreferrer" className="tq-tap" style={{ padding: '5px 11px', borderRadius: '999px', border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1877F2', fontSize: '0.72rem', fontWeight: 800, textDecoration: 'none' }}>
                    Facebook ↗
                  </a>
                )}
                {web && (
                  <a href={web} target="_blank" rel="noopener noreferrer" className="tq-tap" style={{ padding: '5px 11px', borderRadius: '999px', border: isYoutube ? '1px solid #FECACA' : '1px solid var(--border-light, #E2E8F0)', background: isYoutube ? '#FEF2F2' : 'var(--bg-secondary, #F8FAFC)', color: isYoutube ? '#DC2626' : 'var(--text-dark, #0F172A)', fontSize: '0.72rem', fontWeight: 800, textDecoration: 'none' }}>
                    {isYoutube ? 'YouTube ↗' : 'Website ↗'}
                  </a>
                )}
              </div>
            );
          })()}
        </div>

        {/* Independent Quick Action Footer (Always accessible even if address is blank) */}
        {(() => {
          const waRaw = String(info?.whatsapp_number || phoneText || '').replace(/\D/g, '');
          const waHref = waRaw.length >= 10 ? `https://wa.me/${waRaw.length === 10 ? '91' + waRaw : waRaw}` : '';
          if (!phoneText && !waHref && !safeMapsUrl && !hasReviewsBtn) return null;
          return (
          <div style={{
            padding: '9px 12px calc(11px + env(safe-area-inset-bottom, 0px))',
            borderTop: '1px solid var(--border-light, #E2E8F0)',
            background: 'var(--theme-modal-bg, #FFFFFF)',
            display: 'flex',
            gap: '6px',
            flexWrap: 'wrap',
            flexShrink: 0
          }}>
            {phoneText && (
              <a
                href={`tel:${phoneText}`}
                className="tq-tap"
                onClick={() => triggerHaptic('light')}
                style={{
                  flex: '1 1 auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  background: 'var(--theme-btn-gradient, var(--primary-emerald))',
                  color: 'var(--theme-btn-text, #FFFFFF)',
                  padding: '9px 14px',
                  minHeight: '42px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '0.80rem',
                  fontWeight: 800,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap'
                }}
              >
                <Phone size={14} />
                <span>{lang === 'hi' ? 'कॉल करें' : 'Call Outlet'}</span>
              </a>
            )}

            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="tq-tap"
                onClick={() => triggerHaptic('light')}
                style={{
                  flex: '1 1 auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  background: '#16A34A',
                  color: '#FFFFFF',
                  padding: '9px 14px',
                  minHeight: '42px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '0.80rem',
                  fontWeight: 800,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap'
                }}
              >
                <span>💬 {lang === 'hi' ? 'WhatsApp करें' : 'WhatsApp Us'}</span>
              </a>
            )}

            {safeMapsUrl && (
              <a
                href={safeMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tq-tap"
                onClick={() => triggerHaptic('light')}
                style={{
                  flex: '1 1 auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  background: 'var(--bg-secondary, #F1F5F9)',
                  color: 'var(--text-dark, #0F172A)',
                  border: '1px solid var(--border-light, #CBD5E1)',
                  padding: '9px 14px',
                  minHeight: '42px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '0.80rem',
                  fontWeight: 800,
                  textDecoration: 'none',
                  whiteSpace: 'nowrap'
                }}
              >
                <MapPin size={14} />
                <span>{lang === 'hi' ? 'दिशा देखें' : 'Directions'}</span>
                <ExternalLink size={12} />
              </a>
            )}

            {hasReviewsBtn && (
              <button
                type="button"
                className="tq-tap"
                onClick={() => {
                  triggerHaptic('medium');
                  if (onClose) onClose();
                  if (onOpenReviewModal) onOpenReviewModal();
                  else openSafeExternalUrl(info?.google_review_url, info?.google_maps_url);
                }}
                style={{
                  flex: '1 1 auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  background: 'var(--gold-gradient, linear-gradient(135deg, #FBBF24 0%, #D97706 100%))',
                  color: 'var(--dock-btn-text, #0A2315)',
                  border: 'none',
                  padding: '9px 14px',
                  minHeight: '42px',
                  borderRadius: 'var(--radius-pill)',
                  fontSize: '0.80rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <Star size={14} fill="currentColor" />
                <span>{lang === 'hi' ? 'रेटिंग दें' : 'Rate Us'}</span>
              </button>
            )}
          </div>
          );
        })()}
      </div>
    </div>
  );
}
