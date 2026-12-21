import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Play, Check } from 'lucide-react';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

export default function Hero({ trialDays = 16, onStartTrial, onLiveDemo }) {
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
                QR Ordering for India
              </span>
            </motion.div>

            <motion.h1
              className="tq-hero-h1"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.05, ease: LUXURY_EASE }}
            >
              Run every table
              <br />
              <span>from one calm screen.</span>
            </motion.h1>

            <motion.p
              className="tq-hero-sub"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.12, ease: LUXURY_EASE }}
            >
              Guests scan your QR menu, order in seconds, and pay by UPI. Orders go straight to your kitchen screen and thermal printer — with 0% commission.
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
            <div className="tq-hero-arch">
              <img
                src="/images/landing/hero-hospitality.webp"
                alt="Hospitality host presenting TouchQR digital menu tablet"
                loading="eager"
                fetchpriority="high"
                decoding="sync"
              />
            </div>

            <motion.div
              className="tq-float-card tq-float-top"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.28, ...LUXURY_SPRING }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '7px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#111C17' }}>Table 04 · Kitchen Order</span>
                <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#0E6B4B', background: '#EAF5F0', padding: '2px 7px', borderRadius: '999px' }}>New</span>
              </div>
              <div style={{ fontSize: '0.74rem', color: '#5A6560', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span>1× Paneer Tikka Masala</span>
                <span>2× Butter Garlic Naan</span>
              </div>
            </motion.div>

            <motion.div
              className="tq-float-card tq-float-bottom"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.36, ...LUXURY_SPRING }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '5px' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#111C17' }}>GST Bill · UPI</span>
                <span style={{ fontSize: '0.66rem', fontWeight: 700, color: '#0E6B4B', background: '#EAF5F0', padding: '2px 7px', borderRadius: '999px' }}>Paid</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', fontSize: '0.78rem' }}>
                <span style={{ color: '#5A6560' }}>Direct to your bank</span>
                <strong className="tq-tabular" style={{ color: '#111C17', fontSize: '0.92rem' }}>₹882</strong>
              </div>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
