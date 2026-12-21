import React from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function TrustSection({ onStartTrial, onLiveDemo, trialDays = 16 }) {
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
            <span className="tq-pill-badge tq-pill-badge-gold" style={{ marginBottom: '14px' }}>
              Ready when you are
            </span>
            <h2 className="tq-h2 tq-h2-dark" style={{ maxWidth: '580px', margin: '0 auto 12px' }}>
              Set up your venue today in under 5 minutes.
            </h2>
            <p className="tq-lead tq-lead-dark" style={{ maxWidth: '480px', margin: '0 auto 26px' }}>
              Start your {trialDays}-day free trial on monthly plans, or save 2 months with a one-time yearly plan.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '12px' }}>
              <button type="button" className="tq-btn tq-btn-champagne" onClick={onStartTrial}>
                <span>Start {trialDays}-day free trial</span>
                <ArrowRight size={15} />
              </button>
              <button type="button" className="tq-btn tq-btn-ghost-dark" onClick={handleDemo}>
                <Play size={14} />
                <span>See live demo</span>
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
