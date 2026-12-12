import React from 'react';

export default function TrustStats({ trialDays = 16 }) {
  return (
    <section className="km-trust-section">
      <div className="km-container">
        <div className="km-trust-grid">
          <div className="km-trust-item">
            <div className="km-trust-val" style={{ color: '#059669' }}>0%</div>
            <div className="km-trust-lbl">Order Commission</div>
          </div>
          <div className="km-trust-item">
            <div className="km-trust-val" style={{ color: '#D97706' }}>4 APPS</div>
            <div className="km-trust-lbl">Waiter • KDS • Hotel • Runner</div>
          </div>
          <div className="km-trust-item">
            <div className="km-trust-val" style={{ color: '#0F172A' }}>EN + हिंदी</div>
            <div className="km-trust-lbl">Bilingual QR Menu</div>
          </div>
          <div className="km-trust-item">
            <div className="km-trust-val" style={{ color: '#6366F1' }}>{trialDays} DAYS</div>
            <div className="km-trust-lbl">Zero-Risk Free Trial</div>
          </div>
        </div>
      </div>
    </section>
  );
}
