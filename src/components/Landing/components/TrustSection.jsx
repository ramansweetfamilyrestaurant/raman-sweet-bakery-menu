import React from 'react';
import { ArrowRight, Play, Smartphone, Check } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function TrustSection({ onStartTrial, onLiveDemo, trialDays = 16, lang = 'en' }) {
  const isHi = lang === 'hi';
  const handleDemo = () => {
    if (onLiveDemo) {
      onLiveDemo();
    } else {
      window.open('/touchqr-demo', '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <section id="trust" className="tq-section" style={{ paddingTop: '56px', paddingBottom: '56px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-final-cta">
            <div className="tq-final-cta-inner">
              <div>
                <span className="tq-pill-badge tq-pill-badge-gold" style={{ marginBottom: '14px' }}>
                  {isHi ? 'तैयार हैं?' : 'Ready when you are'}
                </span>
                <h2 className="tq-h2 tq-h2-dark" style={{ maxWidth: '580px', margin: '0 0 12px' }}>
                  {isHi ? <>आज ही अपना सेटअप शुरू करें <em>5 मिनट से भी कम में।</em></> : <>Set up your venue today <em>in under 5 minutes.</em></>}
                </h2>
                <p className="tq-lead tq-lead-dark" style={{ maxWidth: '500px', margin: '0 0 26px' }}>
                  {isHi
                    ? `मासिक प्लान पर ${trialDays}-दिन का फ्री ट्रायल शुरू करें, या सालाना प्लान पर 2 महीने बचाएं। असली मेन्यू टेस्ट करने के लिए फोन से QR स्कैन करें।`
                    : `Start your ${trialDays}-day free trial on monthly plans, or save 2 months with a one-time yearly plan. Point your phone at the QR to test a real guest menu instantly.`}
                </p>
                <div className="tq-final-cta-btns" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                  <button type="button" className="tq-btn tq-btn-champagne" onClick={onStartTrial}>
                    <span>{isHi ? `${trialDays}-दिन फ्री ट्रायल शुरू करें` : `Start ${trialDays}-day free trial`}</span>
                    <ArrowRight size={15} />
                  </button>
                  <button type="button" className="tq-btn tq-btn-ghost-dark" onClick={handleDemo}>
                    <Play size={14} />
                    <span>{isHi ? 'लाइव डेमो देखें' : 'See live demo'}</span>
                  </button>
                </div>

                <div className="tq-final-trust-chips">
                  <span><Check size={13} color="#6EE7B7" /> {isHi ? 'आज ₹0 चार्ज' : '₹0 due today'}</span>
                  <span><Check size={13} color="#6EE7B7" /> {isHi ? '2 मिनट में UPI सेटअप' : '2-min UPI setup'}</span>
                  <span><Check size={13} color="#6EE7B7" /> {isHi ? 'कभी भी कैंसल करें' : 'Cancel anytime'}</span>
                </div>
              </div>

              <a
                href="/touchqr-demo"
                target="_blank"
                rel="noopener noreferrer"
                className="tq-demo-qr-card"
                aria-label="Scan or click to open live TouchQR demo menu"
              >
                <img src="/images/landing/demo-qr.svg" alt="QR code for TouchQR live demo menu" loading="lazy" decoding="async" />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#071A12' }}>
                  <Smartphone size={12} color="#0E6B4B" /> {isHi ? 'लाइव डेमो स्कैन करें' : 'Scan Live Demo'}
                </span>
              </a>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
