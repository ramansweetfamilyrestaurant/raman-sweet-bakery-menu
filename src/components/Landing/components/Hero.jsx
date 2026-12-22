import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Play, Check, Utensils, Building2, Film, BellRing, QrCode, X, Smartphone } from 'lucide-react';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HERO_MEDIA = {
  restaurant: {
    id: 'restaurant',
    label: 'Dining',
    icon: Utensils,
    eyebrow: 'Restaurants · Bakeries · Cafes',
    h1Top: 'Run every table.',
    h1TopHi: 'हर टेबल संभालें।',
    h1Accent: 'Calmly, profitably.',
    h1AccentHi: 'आसानी से, बिना कमीशन।',
    sub: 'Guests scan, order, and pay directly by UPI while orders alert your kitchen screen and print KOT slips in under a second — with 0% commission.',
    subHi: 'ग्राहक टेबल से QR स्कैन करके ऑर्डर और सीधा UPI पेमेंट करते हैं — किचन स्क्रीन और प्रिंटर पर तुरंत KOT निकलता है, 0% कमीशन के साथ।',
    photo: '/images/landing/hero-hospitality.webp',
    alt: 'Hospitality host presenting TouchQR digital menu tablet',
    events: [
      { tag: 'Table 04 · Live KOT', badge: '0.6s', items: '1× Paneer Tikka Masala · 2× Garlic Naan', amount: '₹882 Paid' },
      { tag: 'Bakery Counter · Token #24', badge: '500g', items: '1× Truffle Cake · 1× Kaju Katli Box', amount: '₹1,140 Paid' },
      { tag: 'Table 11 · Google Review', badge: '5.0 ★', items: 'Happy guest routed straight to Maps', amount: 'Auto-Posted' }
    ]
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel',
    icon: Building2,
    eyebrow: 'Hotels · Resorts · Villas',
    h1Top: 'Run every room.',
    h1TopHi: 'हर कमरा संभालें।',
    h1Accent: 'Effortless 24×7 service.',
    h1AccentHi: '24×7 आसान रूम सर्विस।',
    sub: 'Replace dusty room folders with bedside QR ordering for dining, housekeeping, and one-click Charge-to-Room guest folios.',
    subHi: 'कागज़ के रूम फोल्डर हटाएं — मेहमान बेडसाइड QR से खाना, हाउसकीपिंग और स्टे बिल में चार्ज करने का ऑर्डर सीधे दे सकते हैं।',
    photo: '/images/landing/hero-hotel.webp',
    alt: 'Luxury boutique hotel concierge presenting TouchQR digital room service tablet',
    events: [
      { tag: 'Suite 302 · Room Service', badge: 'Folio', items: '1× Club Sandwich · 2× Valencia Juice', amount: '₹740 Added' },
      { tag: 'Villa 08 · Housekeeping', badge: 'Live', items: 'Request: Extra Towels & Late Checkout', amount: 'Staff Pinged' },
      { tag: 'Poolside Cabana 02', badge: 'Paid', items: '2× Cold Coffee · 1× Margherita Pizza', amount: '₹810 UPI' }
    ]
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema',
    icon: Film,
    eyebrow: 'Cinemas · Multiplex · VIP',
    h1Top: 'Run every seat.',
    h1TopHi: 'हर सीट तक डिलीवरी।',
    h1Accent: 'Win the interval rush.',
    h1AccentHi: 'इंटरवल की भीड़ संभालें।',
    sub: 'Moviegoers scan armrest QR badges and get popcorn, nachos, and drinks delivered directly to their Audi, Row & Seat with a 4-digit delivery code.',
    subHi: 'दर्शक सीट से ही पॉपकॉर्न और कोल्ड कॉफी ऑर्डर करते हैं — रनर 4-अंकों के कोड के साथ सीधे Audi, Row और Seat तक पहुंचाते हैं।',
    photo: '/images/landing/hero-cinema.webp',
    alt: 'Guest relaxing in luxury forest-green cinema recliner with caramel popcorn and phone ordering',
    events: [
      { tag: 'Audi 2 · Row E · Seat 14', badge: 'Runner #04', items: '1× Caramel Popcorn · 2× Cold Coffee', amount: '₹590 Paid' },
      { tag: 'Audi 1 · VIP Recliner B-03', badge: 'Code 4821', items: '1× Cheese Nachos · 1× Mint Mojito', amount: '₹490 Paid' },
      { tag: 'Interval Rush Batch', badge: 'Ready', items: '14 orders grouped row-wise for dispatch', amount: '0 Queue' }
    ]
  }
};

const MARQUEE_ITEMS = [
  '0% Order Commission',
  'Direct PhonePe & UPI',
  'Instant Thermal KOT',
  'English + हिंदी Menus',
  'Bakery Weight Pricing',
  'Hotel Charge-to-Room',
  'Cinema Seat Delivery',
  'Smart 5★ Google Reviews',
  'GST Tax Invoicing'
];

export default function Hero({ trialDays = 16, selectedIndustry = 'restaurant', onSelectIndustry, onStartTrial, onLiveDemo, lang = 'en' }) {
  const isHi = lang === 'hi';
  const activeKey = HERO_MEDIA[selectedIndustry] ? selectedIndustry : 'restaurant';
  const current = HERO_MEDIA[activeKey];
  const [eventIdx, setEventIdx] = useState(0);
  const spotlightRef = useRef(null);

  // Warm-cache secondary hero photos after mount unless user has Data Saver on
  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.connection?.saveData) return;
    ['/images/landing/hero-hotel.webp', '/images/landing/hero-cinema.webp'].forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, []);

  useEffect(() => {
    setEventIdx(0);
  }, [activeKey]);

  useEffect(() => {
    const mq = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.matches) return;
    const t = setInterval(() => {
      setEventIdx((prev) => (prev + 1) % current.events.length);
    }, 3200);
    return () => clearInterval(t);
  }, [current.events.length]);

  const activeEvent = current.events[eventIdx] || current.events[0];

  const handleMouseMove = (e) => {
    const spot = spotlightRef.current;
    if (!spot) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    spot.style.background = `radial-gradient(520px circle at ${x}% ${y}%, rgba(200, 164, 93, 0.14), transparent 62%)`;
  };

  const scrollToSimulator = () => {
    const el = document.getElementById('features');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const [showQrModal, setShowQrModal] = useState(false);

  useEffect(() => {
    if (!showQrModal) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowQrModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showQrModal]);

  return (
    <>
      <section className="tq-hero" onMouseMove={handleMouseMove}>
        {/* Full-bleed edge-lit background photography dissolving into obsidian emerald */}
        <div className="tq-hero-backdrop" aria-hidden="true">
          <AnimatePresence initial={false}>
            <motion.img
              key={current.id}
              src={current.photo}
              alt=""
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              initial={{ opacity: 0, scale: 1.03 }}
              animate={{ opacity: 0.74, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.42, ease: LUXURY_EASE }}
            />
          </AnimatePresence>
        </div>

        {/* Subtle interactive radial spotlight (direct DOM update = zero re-renders) */}
        <div
          ref={spotlightRef}
          className="tq-hero-spotlight"
          aria-hidden="true"
          style={{
            background: 'radial-gradient(520px circle at 74% 34%, rgba(200, 164, 93, 0.14), transparent 62%)'
          }}
        />

        <div className="tq-container">
          <div className="tq-hero-grid">
            <div>
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.48, ease: LUXURY_EASE }}
              >
                <span className="tq-hero-eyebrow">
                  <span className="tq-pulse-dot" aria-hidden="true" />
                  {current.eyebrow}
                </span>
              </motion.div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.34, ease: LUXURY_EASE }}
                >
                  <h1 className="tq-hero-h1">
                    {isHi ? current.h1TopHi : current.h1Top}
                    <br />
                    <em>{isHi ? current.h1AccentHi : current.h1Accent}</em>
                  </h1>

                  <p className="tq-hero-sub">
                    {isHi ? current.subHi : current.sub}
                  </p>
                </motion.div>
              </AnimatePresence>

              <motion.div
                className="tq-hero-ctas"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.14, ease: LUXURY_EASE }}
              >
                <motion.button
                  type="button"
                  className="tq-btn tq-btn-champagne"
                  onClick={onStartTrial}
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.975 }}
                >
                  {isHi ? `${trialDays}-दिन का फ्री ट्रायल शुरू करें` : `Start ${trialDays}-day free trial`} <ArrowRight size={15} />
                </motion.button>
                <motion.button
                  type="button"
                  className="tq-btn tq-btn-ghost-dark"
                  onClick={onLiveDemo}
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.975 }}
                >
                  <Play size={14} /> {isHi ? 'लाइव डेमो देखें' : 'Open live demo'}
                </motion.button>
                <motion.button
                  type="button"
                  className="tq-btn tq-btn-ghost-dark tq-hero-qr-btn"
                  onClick={() => setShowQrModal(true)}
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.975 }}
                >
                  <QrCode size={14} color="#EBD4A2" /> <span>Scan on phone</span>
                </motion.button>
              </motion.div>

              <motion.div
                className="tq-hero-checks"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.22 }}
              >
                <span><Check size={14} color="#EBD4A2" strokeWidth={2.6} /> {isHi ? `${trialDays}-दिन फ्री ट्रायल` : `${trialDays}-day free trial`}</span>
                <span><Check size={14} color="#EBD4A2" strokeWidth={2.6} /> {isHi ? '0% ऑर्डर कमीशन' : '0% commission forever'}</span>
                <span><Check size={14} color="#EBD4A2" strokeWidth={2.6} /> {isHi ? 'किसी भी फोन/टैबलेट पर चलता है' : 'Zero hardware lock-in'}</span>
              </motion.div>
            </div>

            {/* Right column: tasteful bottom-right floating proof cards on desktop (leaves host unobstructed) */}
            <div className="tq-hero-proof-stack" aria-hidden="true">
              <motion.div
                className="tq-hero-proof-card"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45, delay: 0.2, ease: LUXURY_EASE }}
              >
                <span className="tq-hero-proof-dot" />
                <div>
                  <div className="tq-hero-proof-val tq-tabular">0% Commission</div>
                  <div className="tq-hero-proof-sub">{isHi ? 'सीधे आपके UPI बैंक खाते में' : 'Instant direct UPI settlement'}</div>
                </div>
              </motion.div>

              <motion.div
                className="tq-hero-proof-card tq-hero-proof-card-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45, delay: 0.32, ease: LUXURY_EASE }}
              >
                <span className="tq-hero-proof-val tq-tabular" style={{ color: '#EBD4A2' }}>&lt; 0.4s</span>
                <div>
                  <div className="tq-hero-proof-val" style={{ fontSize: '0.78rem' }}>{isHi ? 'लाइव KOT प्रिंट' : 'Auto Kitchen KOT'}</div>
                  <div className="tq-hero-proof-sub">{isHi ? '58mm / 80mm प्रिंटर रेडी' : '58mm / 80mm Bluetooth & USB'}</div>
                </div>
              </motion.div>
            </div>
          </div>

          {/* Bottom Bar: Industry Switcher + Live Cycling Activity Pill + Key Facts */}
          <div className="tq-hero-bottom-bar">
            <div className="tq-segmented tq-segmented-dark" role="tablist" aria-label="Preview TouchQR by business">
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
                  >
                    {active && (
                      <motion.span layoutId="hero-venue-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                    )}
                    <Icon size={13} />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="tq-hero-live-ticker"
              onClick={scrollToSimulator}
              aria-label="Try live interactive ordering simulator"
            >
              <span style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'rgba(200,164,93,0.18)', color: '#EBD4A2', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <BellRing size={13} />
              </span>
              <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${activeKey}-${eventIdx}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.24, ease: LUXURY_EASE }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}
                  >
                    <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#FAF8F3', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {activeEvent.tag} · <span style={{ color: 'rgba(226,235,230,0.72)', fontWeight: 500 }}>{activeEvent.badge}</span>
                    </span>
                    <span className="tq-tabular" style={{ fontSize: '0.73rem', fontWeight: 700, color: '#6EE7B7', flexShrink: 0 }}>
                      {activeEvent.amount}
                    </span>
                  </motion.div>
                </AnimatePresence>
              </div>
            </button>

            <div className="tq-tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: '14px 20px', fontSize: '0.76rem', color: 'rgba(235, 240, 237, 0.85)' }}>
              <span><strong style={{ color: '#EBD4A2' }}>0%</strong> commission</span>
              <span><strong style={{ color: '#EBD4A2' }}>&lt;1s</strong> alert</span>
              <span><strong style={{ color: '#EBD4A2' }}>EN / हिंदी</strong></span>
            </div>
          </div>
        </div>
      </section>

      {/* Seamless Infinite Kinetic Value Marquee */}
      <div className="tq-marquee-band" aria-hidden="true">
        <div className="tq-marquee-track">
          {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((text, idx) => (
            <span key={idx} className="tq-marquee-item">
              <span className="tq-marquee-dot" />
              <span>{text}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Quick "Scan on Your Phone" QR Modal */}
      <AnimatePresence>
        {showQrModal && (
          <motion.div
            className="tq-exit-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: LUXURY_EASE }}
            onClick={() => setShowQrModal(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tq-hero-qr-title"
          >
            <motion.div
              className="tq-exit-card"
              style={{ maxWidth: '380px', textAlign: 'center' }}
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={LUXURY_SPRING}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="tq-exit-close"
                onClick={() => setShowQrModal(false)}
                aria-label="Close QR preview"
              >
                <X size={16} />
              </button>

              <span className="tq-hero-eyebrow" style={{ marginBottom: '10px' }}>
                <Smartphone size={12} /> Live Guest Menu
              </span>

              <h3 id="tq-hero-qr-title" style={{
                margin: '0 0 6px',
                fontFamily: 'var(--tq-font-serif)',
                fontSize: '1.42rem',
                lineHeight: 1.15,
                color: '#FAF8F3'
              }}>
                Scan on <em>your own phone</em>
              </h3>

              <p style={{ margin: '0 0 18px', fontSize: '0.84rem', lineHeight: 1.5, color: 'rgba(226, 235, 230, 0.78)' }}>
                Point your phone camera at this QR code to test a real TouchQR menu — zero app download.
              </p>

              <div style={{
                position: 'relative',
                overflow: 'hidden',
                display: 'inline-block',
                padding: '14px',
                borderRadius: '18px',
                background: '#FFFFFF',
                border: '2px solid rgba(200, 164, 93, 0.72)',
                boxShadow: '0 20px 40px -16px rgba(0, 0, 0, 0.65)',
                marginBottom: '18px'
              }}>
                <img src="/images/landing/demo-qr.svg" alt="QR code for TouchQR live demo" style={{ width: '164px', height: '164px', display: 'block' }} />
                <span className="tq-scan-laser" aria-hidden="true" />
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="tq-btn tq-btn-champagne"
                  onClick={() => { setShowQrModal(false); onLiveDemo?.(); }}
                  style={{ width: '100%' }}
                >
                  <span>Or open in this browser</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
