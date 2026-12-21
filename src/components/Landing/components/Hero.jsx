import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Play, Check, Utensils, Building2, Film } from 'lucide-react';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HERO_MEDIA = {
  restaurant: {
    id: 'restaurant',
    label: 'Dining',
    icon: Utensils,
    h1Top: 'Run every table',
    h1Accent: 'from one calm screen.',
    photo: '/images/landing/hero-hospitality.webp',
    alt: 'Hospitality host presenting TouchQR digital menu tablet',
    topTitle: 'Table 04 · Kitchen Order',
    topBadge: 'New',
    topLines: ['1× Paneer Tikka Masala', '2× Butter Garlic Naan'],
    bottomTitle: 'GST Bill · UPI',
    bottomBadge: 'Paid',
    bottomSub: 'Direct to your bank',
    bottomAmount: '₹882'
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel',
    icon: Building2,
    h1Top: 'Run every room',
    h1Accent: 'from one calm screen.',
    photo: '/images/landing/hotel-tent.webp',
    alt: 'Luxury hotel room bedside QR tent card for in-room dining',
    topTitle: 'Suite 302 · Room Service',
    topBadge: 'Live',
    topLines: ['1× Club Sandwich', '2× Fresh Valencia Juice'],
    bottomTitle: 'Charge to Room',
    bottomBadge: 'Stay Bill',
    bottomSub: 'Added to guest folio',
    bottomAmount: '₹740'
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema',
    icon: Film,
    h1Top: 'Run every seat',
    h1Accent: 'from one calm screen.',
    photo: '/images/landing/cinema-armrest.webp',
    alt: 'Multiplex cinema armrest QR sticker for in-seat snack ordering',
    topTitle: 'Audi 2 · Row E · Seat 14',
    topBadge: 'Runner #04',
    topLines: ['1× Caramel Popcorn Tub', '2× Cold Coffee'],
    bottomTitle: 'Delivery Code · 4821',
    bottomBadge: 'Paid',
    bottomSub: 'Interval rush ready',
    bottomAmount: '₹590'
  }
};

export default function Hero({ trialDays = 16, selectedIndustry = 'restaurant', onSelectIndustry, onStartTrial, onLiveDemo }) {
  const activeKey = HERO_MEDIA[selectedIndustry] ? selectedIndustry : 'restaurant';
  const current = HERO_MEDIA[activeKey];

  return (
    <section className="tq-hero">
      <div className="tq-container">
        <div className="tq-hero-grid">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: LUXURY_EASE }}
            >
              <span className="tq-pill-badge">
                For Restaurants · Bakeries · Hotels · Cinemas
              </span>
            </motion.div>

            <motion.h1
              className="tq-hero-h1"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05, ease: LUXURY_EASE }}
            >
              {current.h1Top}
              <br />
              <span>{current.h1Accent}</span>
            </motion.h1>

            <motion.p
              className="tq-hero-sub"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12, ease: LUXURY_EASE }}
            >
              Built for restaurants, bakeries, hotels, cinemas &amp; counters — guests scan, order, and pay by UPI while orders reach your kitchen instantly with 0% commission.
            </motion.p>

            <motion.div
              className="tq-hero-ctas"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.18, ease: LUXURY_EASE }}
            >
              <button type="button" className="tq-btn tq-btn-forest" onClick={onStartTrial}>
                Start {trialDays}-day free trial <ArrowRight size={15} />
              </button>
              <button type="button" className="tq-btn tq-btn-ghost" onClick={onLiveDemo}>
                <Play size={14} /> See live demo
              </button>
            </motion.div>

            <motion.div
              className="tq-hero-checks"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.5, delay: 0.25 }}
            >
              <span><Check size={14} color="#0E6B4B" strokeWidth={2.6} /> {trialDays}-day free trial</span>
              <span><Check size={14} color="#0E6B4B" strokeWidth={2.6} /> 0% order commission</span>
              <span><Check size={14} color="#0E6B4B" strokeWidth={2.6} /> Works on any phone or tablet</span>
            </motion.div>
          </div>

          <motion.div
            className="tq-hero-media"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.1, ease: LUXURY_EASE }}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                className="tq-hero-media-inner"
                initial={{ opacity: 0, scale: 0.99 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                transition={{ duration: 0.22, ease: LUXURY_EASE }}
              >
                <div className="tq-hero-arch">
                  <img
                    src={current.photo}
                    alt={current.alt}
                    loading="eager"
                    fetchpriority="high"
                    decoding="sync"
                  />
                </div>

                <motion.div
                  className="tq-float-card tq-float-top"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1, ...LUXURY_SPRING }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '7px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#111C17' }}>{current.topTitle}</span>
                    <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#0E6B4B', background: '#EAF5F0', padding: '2px 7px', borderRadius: '999px' }}>{current.topBadge}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#5A6560', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    {current.topLines.map(line => (
                      <span key={line}>{line}</span>
                    ))}
                  </div>
                </motion.div>

                <motion.div
                  className="tq-float-card tq-float-bottom"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.16, ...LUXURY_SPRING }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '5px' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#111C17' }}>{current.bottomTitle}</span>
                    <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#0E6B4B', background: '#EAF5F0', padding: '2px 7px', borderRadius: '999px' }}>{current.bottomBadge}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                    <span style={{ color: '#5A6560' }}>{current.bottomSub}</span>
                    <strong className="tq-tabular" style={{ color: '#111C17', fontSize: '0.92rem' }}>{current.bottomAmount}</strong>
                  </div>
                </motion.div>
              </motion.div>
            </AnimatePresence>

            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '14px' }}>
              <div className="tq-segmented" role="tablist" aria-label="Preview TouchQR by business" style={{ padding: '3px', background: '#FFFFFF' }}>
                {Object.values(HERO_MEDIA).map(v => {
                  const Icon = v.icon;
                  const active = activeKey === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`tq-seg-btn ${active ? 'active' : ''}`}
                      onClick={() => onSelectIndustry?.(v.id)}
                      style={{ padding: '5px 12px', fontSize: '0.75rem' }}
                    >
                      {active && (
                        <motion.span layoutId="hero-venue-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                      )}
                      <Icon size={12} />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
