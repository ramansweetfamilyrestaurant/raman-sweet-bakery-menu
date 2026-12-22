import React, { useState } from 'react';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { Reveal, AnimatedNumber } from './motionPrimitives';

export default function RoiCalculator({ trialDays = 16, onStartTrial, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [monthlyOrders, setMonthlyOrders] = useState(300);
  const [avgOrderValue, setAvgOrderValue] = useState(400);

  const monthlyRevenue = monthlyOrders * avgOrderValue;
  const aggregatorFee = Math.round(monthlyRevenue * 0.25);
  const yearlySavings = aggregatorFee * 12;

  const ordersPct = Math.round(((monthlyOrders - 50) / (2000 - 50)) * 100);
  const aovPct = Math.round(((avgOrderValue - 150) / (1500 - 150)) * 100);

  const handleShareWhatsApp = () => {
    const msg = [
      'TouchQR Direct Order Savings Estimate:',
      `• ${monthlyOrders.toLocaleString('en-IN')} monthly direct/takeaway orders`,
      `• ₹${avgOrderValue.toLocaleString('en-IN')} average order value`,
      `• Est. ₹${aggregatorFee.toLocaleString('en-IN')}/month saved (0% vs 25% app cut)`,
      `• Est. ₹${yearlySavings.toLocaleString('en-IN')}/year saved`,
      'Live demo: https://touchqr.in/touchqr-demo'
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <section style={{ paddingBottom: '64px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-roi-card">
            <div>
              <span className="tq-pill-badge">{isHi ? 'डायरेक्ट ऑर्डर बचत' : 'Direct Order Savings'}</span>
              <h3 style={{ margin: '12px 0 8px', fontSize: 'clamp(1.35rem, 2.4vw, 1.75rem)', fontWeight: 700, color: 'var(--tq-ink)' }}>
                {isHi ? 'डायरेक्ट और रिपीट ऑर्डर से आप कितना बचा सकते हैं?' : 'How much do direct takeaway & repeat orders save?'}
              </h3>
              <p style={{ margin: '0 0 22px', fontSize: '0.88rem', color: 'var(--tq-muted)', lineHeight: 1.55, maxWidth: '480px' }}>
                {isHi ? 'डिलीवरी ऐप्स हर ऑर्डर पर ~25% कमीशन काटते हैं। अपने रेगुलर ग्राहकों को अपने QR मेन्यू से ऑर्डर करने दें और 100% कमाई रखें।' : 'Delivery apps charge ~25% commission per order. Shift repeat takeaway & direct guests to your own QR menu and keep 100%.'}
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--tq-muted)' }}>{isHi ? 'महीने के टेकअवे / रिपीट ऑर्डर' : 'Monthly takeaway / repeat orders'}</span>
                    <strong className="tq-tabular">{monthlyOrders.toLocaleString('en-IN')} {isHi ? 'ऑर्डर' : 'orders'}</strong>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={2000}
                    step={50}
                    value={monthlyOrders}
                    onChange={(e) => setMonthlyOrders(Number(e.target.value))}
                    className="tq-range"
                    style={{ background: `linear-gradient(to right, #0E6B4B ${ordersPct}%, #DCD6CA ${ordersPct}%)` }}
                    aria-label="Monthly direct orders"
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--tq-muted)' }}>{isHi ? 'औसत ऑर्डर कीमत' : 'Average order value'}</span>
                    <strong className="tq-tabular">₹{avgOrderValue.toLocaleString('en-IN')}</strong>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={1500}
                    step={50}
                    value={avgOrderValue}
                    onChange={(e) => setAvgOrderValue(Number(e.target.value))}
                    className="tq-range"
                    style={{ background: `linear-gradient(to right, #0E6B4B ${aovPct}%, #DCD6CA ${aovPct}%)` }}
                    aria-label="Average order value"
                  />
                </div>
              </div>
            </div>

            <div className="tq-roi-panel">
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--tq-muted)' }}>
                {isHi ? 'अनुमानित मासिक बचत (25%)' : 'Est. Monthly Commission Saved (25%)'}
              </div>
              <div className="tq-tabular" style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--tq-ink)', marginTop: '4px', marginBottom: '12px' }}>
                <AnimatedNumber value={aggregatorFee} prefix="₹" suffix={isHi ? '/माह' : '/mo'} duration={0.18} />
              </div>

              <div style={{ height: '1px', background: 'var(--tq-line)', marginBottom: '12px' }} />

              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--tq-emerald)' }}>
                {isHi ? 'सालाना बचत' : 'Annual Savings'}
              </div>
              <div className="tq-tabular" style={{ fontSize: '2.1rem', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--tq-ink)', lineHeight: 1.15, margin: '4px 0 14px' }}>
                <AnimatedNumber value={yearlySavings} prefix="₹" duration={0.2} />
              </div>

              <button type="button" className="tq-btn tq-btn-forest" onClick={onStartTrial} style={{ width: '100%' }}>
                <span>{isHi ? `${trialDays}-दिन फ्री ट्रायल शुरू करें` : `Start ${trialDays}-day free trial`}</span>
                <ArrowRight size={15} />
              </button>
              <button
                type="button"
                className="tq-btn tq-btn-ghost"
                onClick={handleShareWhatsApp}
                style={{ width: '100%', marginTop: '9px', minHeight: '40px', fontSize: '0.82rem' }}
              >
                <MessageCircle size={14} color="#0E6B4B" />
                <span>{isHi ? 'WhatsApp पर बचत शेयर करें' : 'Share savings on WhatsApp'}</span>
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
