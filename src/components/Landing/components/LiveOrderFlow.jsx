import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QrCode, BellRing, IndianRupee, Star, Play, Pause } from 'lucide-react';
import { Reveal, LUXURY_EASE } from './motionPrimitives';

const FLOW_BY_INDUSTRY = {
  restaurant: [
    {
      num: '1',
      icon: QrCode,
      title: 'Guest scans QR',
      short: 'Table 04 menu opens in 1 second',
      previewTag: 'Table 04 · Dine-In',
      previewTitle: 'Guest taps Paneer Tikka & 2 Garlic Naan — zero app download.',
      previewPill: 'EN + हिंदी Menu'
    },
    {
      num: '2',
      icon: BellRing,
      title: 'Kitchen pings & prints',
      short: 'Soft alert + KOT #104 thermal slip',
      previewTag: 'Kitchen Alert · Live',
      previewTitle: 'Kitchen display rings instantly and prints KOT #104 for Table 04.',
      previewPill: 'Printed in <1s'
    },
    {
      num: '3',
      icon: IndianRupee,
      title: 'Direct UPI paid',
      short: '₹882 goes straight to your bank',
      previewTag: 'GST Bill · Paid',
      previewTitle: 'Guest pays directly to your PhonePe or UPI account with zero cut.',
      previewPill: '0% Commission'
    },
    {
      num: '4',
      icon: Star,
      title: '5★ Google review',
      short: 'Happy guests rate you on Maps',
      previewTag: 'Smart Review Routing',
      previewTitle: '4–5★ guests go straight to Google Maps. 1–3★ alerts stay private.',
      previewPill: 'Auto-Boosted'
    }
  ],
  hotel: [
    {
      num: '1',
      icon: QrCode,
      title: 'Guest scans bedside QR',
      short: 'Suite 302 menu opens in browser',
      previewTag: 'Suite 302 · In-Room',
      previewTitle: 'Guest orders Club Sandwich & requests extra towels without calling.',
      previewPill: '24×7 Service'
    },
    {
      num: '2',
      icon: BellRing,
      title: 'Pantry & staff alert',
      short: 'Order hits room service screen',
      previewTag: 'Floor 3 Pantry · Live',
      previewTitle: 'Kitchen and housekeeping receive exact suite number & request note.',
      previewPill: 'No Phone Chaos'
    },
    {
      num: '3',
      icon: IndianRupee,
      title: 'Added to stay bill',
      short: '₹740 posted to guest room folio',
      previewTag: 'Charge to Room',
      previewTitle: 'One-click check-out receipt combines room dining with stay billing.',
      previewPill: 'GST Folio Ready'
    },
    {
      num: '4',
      icon: Star,
      title: '5★ guest feedback',
      short: 'Boost Google & hotel ratings',
      previewTag: 'Smart Review Routing',
      previewTitle: 'Happy guests post public 5★ reviews; issues route privately to manager.',
      previewPill: 'Protected Rating'
    }
  ],
  cinema: [
    {
      num: '1',
      icon: QrCode,
      title: 'Guest scans seat QR',
      short: 'Audi 2 · Row E · Seat 14',
      previewTag: 'In-Seat Ordering',
      previewTitle: 'Moviegoer orders caramel popcorn & cold coffee right from their seat.',
      previewPill: 'No Queue'
    },
    {
      num: '2',
      icon: BellRing,
      title: 'Runner gets ticket',
      short: 'Interval rush batching + alert',
      previewTag: 'Runner #04 · Claimed',
      previewTitle: 'Concessions screen prepares snacks on time for the 15-min intermission.',
      previewPill: 'Row-Wise Route'
    },
    {
      num: '3',
      icon: IndianRupee,
      title: 'Paid · Code 4821',
      short: '₹590 verified at seat delivery',
      previewTag: 'UPI Prepaid',
      previewTitle: '4-digit delivery code ensures the right popcorn reaches the right seat.',
      previewPill: '0% Commission'
    },
    {
      num: '4',
      icon: Star,
      title: 'Repeat snack sales',
      short: 'Faster turns every single show',
      previewTag: 'Instant Feedback',
      previewTitle: 'Higher concession orders without crowded lobby lines at interval.',
      previewPill: 'Every Show'
    }
  ]
};

const STEP_DURATION_MS = 2200;

export default function LiveOrderFlow({ selectedIndustry = 'restaurant', lang = 'en' }) {
  const isHi = lang === 'hi';
  const activeKey = FLOW_BY_INDUSTRY[selectedIndustry] ? selectedIndustry : 'restaurant';
  const steps = FLOW_BY_INDUSTRY[activeKey];
  const [stepIdx, setStepIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [selectedStar, setSelectedStar] = useState(5);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    setStepIdx(0);
  }, [activeKey]);

  useEffect(() => {
    if (paused || reducedMotion) return;
    const timer = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % steps.length);
    }, STEP_DURATION_MS);
    return () => clearInterval(timer);
  }, [paused, reducedMotion, steps.length]);

  const current = steps[stepIdx] || steps[0];

  return (
    <section id="order-flow" className="tq-section" style={{ paddingTop: '24px', paddingBottom: '48px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-flow-card">
            <div className="tq-flow-header">
              <div>
                <span className="tq-pill-badge" style={{ marginBottom: '8px' }}>
                  {isHi ? '5-सेकंड लाइव झलक' : '5-Second Live Preview'}
                </span>
                <h2 style={{ margin: '6px 0 0', fontSize: 'clamp(1.25rem, 2.2vw, 1.55rem)', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--tq-ink)' }}>
                  {isHi ? 'देखें कैसे एक पूरा ऑर्डर 4 आसान स्टेप्स में पूरा होता है।' : 'Watch one complete order happen in 4 simple steps.'}
                </h2>
              </div>

              <button
                type="button"
                className="tq-btn tq-btn-ghost"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Play order preview' : 'Pause order preview'}
                style={{ minHeight: '36px', padding: '6px 14px', fontSize: '0.78rem' }}
              >
                {paused ? <Play size={13} /> : <Pause size={13} />}
                <span>{paused ? (isHi ? 'चलाएं' : 'Play') : (isHi ? 'रोकें' : 'Pause')}</span>
              </button>
            </div>

            <div className="tq-flow-track" role="tablist" aria-label="Order lifecycle steps">
              {steps.map((s, idx) => {
                const Icon = s.icon;
                const isActive = idx === stepIdx;
                const isDone = idx < stepIdx;
                return (
                  <button
                    key={s.num}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`tq-flow-step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                    onClick={() => {
                      setStepIdx(idx);
                      setPaused(true);
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                      <span
                        className="tq-soft-icon"
                        style={{
                          width: '34px',
                          height: '34px',
                          background: isActive ? 'var(--tq-emerald)' : 'var(--tq-emerald-soft)',
                          color: isActive ? '#FFFFFF' : 'var(--tq-emerald)'
                        }}
                      >
                        <motion.span
                          animate={isActive && idx === 1 && !reducedMotion ? { rotate: [0, -14, 14, -8, 8, 0] } : { rotate: 0 }}
                          transition={{ duration: 0.6 }}
                          style={{ display: 'inline-flex' }}
                        >
                          <Icon size={16} />
                        </motion.span>
                      </span>
                      <span className="tq-tabular" style={{ fontSize: '0.72rem', fontWeight: 700, color: isActive ? 'var(--tq-emerald)' : 'var(--tq-muted)' }}>
                        STEP 0{s.num}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--tq-ink)', marginBottom: '3px' }}>
                      {s.title}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--tq-muted)', lineHeight: 1.4 }}>
                      {s.short}
                    </div>

                    {isActive && !paused && !reducedMotion && (
                      <motion.span
                        key={`${activeKey}-${stepIdx}`}
                        className="tq-flow-progress"
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: STEP_DURATION_MS / 1000, ease: 'linear' }}
                      />
                    )}
                    {isActive && (paused || reducedMotion) && (
                      <span className="tq-flow-progress" style={{ transform: 'scaleX(1)' }} />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="tq-flow-preview">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${activeKey}-${stepIdx}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: LUXURY_EASE }}
                  style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '14px', width: '100%' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 280px' }}>
                    {stepIdx === 0 && (
                      <div className="tq-scan-frame" aria-hidden="true">
                        <img src="/images/landing/demo-qr.svg" alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', display: 'block' }} />
                        <span className="tq-scan-laser" />
                      </div>
                    )}
                    <div>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#E8CF96', marginBottom: '2px' }}>
                        {current.previewTag}
                      </div>
                      <div style={{ fontSize: '0.92rem', fontWeight: 600, color: '#FAF8F3' }}>
                        {stepIdx === 3
                          ? (selectedStar >= 4
                            ? `${selectedStar}★ rating — guest routed straight to Google Maps!`
                            : `${selectedStar}★ rating — private alert sent to owner. Public rating protected!`)
                          : current.previewTitle}
                      </div>
                    </div>
                  </div>

                  {stepIdx === 3 ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }} role="group" aria-label="Try smart review routing">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => { setSelectedStar(star); setPaused(true); }}
                          aria-label={`Test ${star} star rating`}
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            border: star <= selectedStar ? '1px solid #EBD4A2' : '1px solid rgba(255,255,255,0.2)',
                            background: star <= selectedStar ? 'rgba(200,164,93,0.26)' : 'rgba(255,255,255,0.06)',
                            color: star <= selectedStar ? '#F5D68A' : 'rgba(255,255,255,0.45)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer'
                          }}
                        >
                          <Star size={14} fill={star <= selectedStar ? 'currentColor' : 'none'} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span style={{
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      padding: '6px 12px',
                      borderRadius: '999px',
                      background: 'rgba(200, 164, 93, 0.2)',
                      color: '#E8CF96',
                      whiteSpace: 'nowrap'
                    }}>
                      {current.previewPill}
                    </span>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
