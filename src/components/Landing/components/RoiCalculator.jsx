import React, { useState } from 'react';
import { ArrowRight, TrendingUp } from 'lucide-react';

export default function RoiCalculator({ trialDays = 16, onStartTrial }) {
  const [monthlyOrders, setMonthlyOrders] = useState(400);
  const [avgOrderValue, setAvgOrderValue] = useState(450);

  const monthlyRevenue = monthlyOrders * avgOrderValue;
  const aggregatorFee = Math.round(monthlyRevenue * 0.25);
  const yearlySavings = aggregatorFee * 12;

  return (
    <section className="km-roi-section">
      <div className="km-container">
        <div className="km-roi-card">
          <div className="km-roi-left">
            <div className="km-badge km-badge-dark">
              <TrendingUp size={14} color="#34D399" />
              <span>COMMISSION SAVINGS CALCULATOR</span>
            </div>
            <h2 className="km-title-lg" style={{ color: '#F8FAFC', marginBottom: '12px' }}>
              Keep 100% of Your Order Value
            </h2>
            <p className="km-subtitle" style={{ color: '#CBD5E1', marginBottom: '22px' }}>
              Aggregator platforms charge 20–30% commission per order. Move repeat dine-in, hotel room, cinema seat &amp; takeaway guests directly to your own QR menu.
            </p>

            <div className="km-roi-slider-group">
              <div className="km-roi-slider-label">
                <span>Monthly Direct Orders</span>
                <strong>{monthlyOrders.toLocaleString('en-IN')} orders</strong>
              </div>
              <input
                type="range"
                min={50}
                max={2000}
                step={50}
                value={monthlyOrders}
                onChange={(e) => setMonthlyOrders(Number(e.target.value))}
                className="km-roi-range"
              />
            </div>

            <div className="km-roi-slider-group">
              <div className="km-roi-slider-label">
                <span>Average Order Value</span>
                <strong>₹{avgOrderValue.toLocaleString('en-IN')}</strong>
              </div>
              <input
                type="range"
                min={150}
                max={1500}
                step={50}
                value={avgOrderValue}
                onChange={(e) => setAvgOrderValue(Number(e.target.value))}
                className="km-roi-range"
              />
            </div>
          </div>

          <div className="km-roi-right">
            <div className="km-roi-stat-box">
              <span className="km-roi-stat-label">Estimated Monthly Commission (25%)</span>
              <span className="km-roi-stat-value km-roi-strike">₹{aggregatorFee.toLocaleString('en-IN')}</span>
            </div>
            <div className="km-roi-stat-box km-roi-highlight">
              <span className="km-roi-stat-label">You Save Every Year With TouchQR</span>
              <span className="km-roi-big">₹{yearlySavings.toLocaleString('en-IN')}</span>
              <span className="km-roi-note">Based on ₹0 per-order commission from TouchQR</span>
            </div>
            <button className="km-btn-primary km-btn-gold" onClick={onStartTrial} style={{ width: '100%', justifyContent: 'center' }}>
              Start {trialDays}-Day Free Trial <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
