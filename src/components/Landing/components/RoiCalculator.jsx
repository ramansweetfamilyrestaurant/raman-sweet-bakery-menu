import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function RoiCalculator({ trialDays = 16, onStartTrial }) {
  const [monthlyOrders, setMonthlyOrders] = useState(300);
  const [avgOrderValue, setAvgOrderValue] = useState(400);

  const monthlyRevenue = monthlyOrders * avgOrderValue;
  const aggregatorFee = Math.round(monthlyRevenue * 0.25);
  const yearlySavings = aggregatorFee * 12;

  return (
    <section style={{ paddingBottom: '64px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-roi-card">
            <div>
              <span className="tq-pill-badge">Direct Order Savings</span>
              <h3 style={{ margin: '12px 0 8px', fontSize: 'clamp(1.35rem, 2.4vw, 1.75rem)', fontWeight: 700, color: 'var(--tq-ink)' }}>
                How much do direct takeaway &amp; repeat orders save?
              </h3>
              <p style={{ margin: '0 0 22px', fontSize: '0.88rem', color: 'var(--tq-muted)', lineHeight: 1.55, maxWidth: '480px' }}>
                Delivery apps charge ~25% commission per order. Shift repeat takeaway &amp; direct guests to your own QR menu and keep 100%.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--tq-muted)' }}>Monthly takeaway / repeat orders</span>
                    <strong className="tq-tabular">{monthlyOrders.toLocaleString('en-IN')} orders</strong>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={2000}
                    step={50}
                    value={monthlyOrders}
                    onChange={(e) => setMonthlyOrders(Number(e.target.value))}
                    className="tq-range"
                    aria-label="Monthly direct orders"
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '6px' }}>
                    <span style={{ color: 'var(--tq-muted)' }}>Average order value</span>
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
                    aria-label="Average order value"
                  />
                </div>
              </div>
            </div>

            <div className="tq-roi-panel">
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--tq-muted)' }}>
                Est. Monthly Commission Saved (25%)
              </div>
              <div className="tq-tabular" style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--tq-ink)', marginTop: '4px', marginBottom: '12px' }}>
                ₹{aggregatorFee.toLocaleString('en-IN')}/mo
              </div>

              <div style={{ height: '1px', background: 'var(--tq-line)', marginBottom: '12px' }} />

              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--tq-emerald)' }}>
                Annual Savings
              </div>
              <div className="tq-tabular" style={{ fontSize: '2.1rem', fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--tq-ink)', lineHeight: 1.15, margin: '4px 0 14px' }}>
                ₹{yearlySavings.toLocaleString('en-IN')}
              </div>

              <button type="button" className="tq-btn tq-btn-forest" onClick={onStartTrial} style={{ width: '100%' }}>
                <span>Start {trialDays}-day free trial</span>
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
