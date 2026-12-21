import React, { useState } from 'react';
import { ArrowRight, TrendingUp } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function RoiCalculator({ trialDays = 16, onStartTrial }) {
  const [monthlyOrders, setMonthlyOrders] = useState(400);
  const [avgOrderValue, setAvgOrderValue] = useState(450);

  const monthlyRevenue = monthlyOrders * avgOrderValue;
  const aggregatorFee = Math.round(monthlyRevenue * 0.25);
  const yearlySavings = aggregatorFee * 12;

  return (
    <section className="tq-section" style={{ paddingBottom: '48px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-roi-card">
            <div>
              <span className="tq-eyebrow tq-eyebrow-gold">
                <TrendingUp size={13} /> Commission Calculator
              </span>
              <h2 className="tq-h2 tq-h2-dark" style={{ fontSize: 'clamp(1.75rem, 3vw, 2.4rem)' }}>
                Keep{' '}
                <span className="tq-serif-italic" style={{ color: '#E8CF96' }}>100%</span>{' '}
                of every direct order.
              </h2>
              <p className="tq-lead tq-lead-dark" style={{ marginBottom: '28px', maxWidth: '490px' }}>
                Delivery aggregators charge 20–30% per order. Shift repeat dine-in, room service, cinema &amp; takeaway guests to your own QR menu.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '8px', color: '#D7E2DC' }}>
                    <span>Monthly direct orders</span>
                    <strong className="tq-tabular" style={{ color: '#FAF8F3' }}>{monthlyOrders.toLocaleString('en-IN')} orders</strong>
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '8px', color: '#D7E2DC' }}>
                    <span>Average order value</span>
                    <strong className="tq-tabular" style={{ color: '#FAF8F3' }}>₹{avgOrderValue.toLocaleString('en-IN')}</strong>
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
              <div style={{ fontSize: '0.72rem', letterSpacing: '0.09em', textTransform: 'uppercase', color: '#9EB0A8', fontWeight: 700 }}>
                Estimated Monthly Commission (25%)
              </div>
              <div className="tq-tabular" style={{ fontSize: '1.35rem', fontWeight: 700, color: '#FCA5A5', textDecoration: 'line-through', marginTop: '4px', marginBottom: '18px' }}>
                ₹{aggregatorFee.toLocaleString('en-IN')}
              </div>

              <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', marginBottom: '18px' }} />

              <div style={{ fontSize: '0.74rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#E8CF96', fontWeight: 700 }}>
                Annual Savings with TouchQR
              </div>
              <div className="tq-tabular" style={{ fontSize: 'clamp(2.2rem, 4vw, 3.1rem)', fontWeight: 800, letterSpacing: '-0.04em', color: '#FAF8F3', lineHeight: 1.1, margin: '6px 0 8px' }}>
                ₹{yearlySavings.toLocaleString('en-IN')}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#9EB0A8', marginBottom: '22px' }}>
                Based on ₹0 per-order commission from TouchQR.
              </div>

              <button type="button" className="tq-btn tq-btn-champagne" onClick={onStartTrial} style={{ width: '100%' }}>
                Start {trialDays}-Day Free Trial <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
