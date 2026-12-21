import React from 'react';
import { Check, X } from 'lucide-react';
import { Reveal } from './motionPrimitives';

const FALLBACK_MIN_PRICE = {
  restaurant: 499,
  hotel: 999,
  cinema: 1499
};

export default function WhySwitch({ publicPlans = [], selectedIndustry = 'restaurant' }) {
  const vertical = FALLBACK_MIN_PRICE[selectedIndustry] ? selectedIndustry : 'restaurant';
  const verticalPrices = (Array.isArray(publicPlans) ? publicPlans : [])
    .filter(p => {
      const ind = String(p.industry || 'restaurant').toLowerCase();
      const key = String(p.key || '').toLowerCase();
      return (ind === vertical || key.startsWith(`${vertical}_`)) && Number(p.price) > 0;
    })
    .map(p => Number(p.price));
  const startingPrice = verticalPrices.length > 0 ? Math.min(...verticalPrices) : FALLBACK_MIN_PRICE[vertical];

  return (
    <section className="tq-section" style={{ paddingTop: '56px', paddingBottom: '0' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head" style={{ marginBottom: '28px' }}>
            <span className="tq-pill-badge">Why Owners Switch</span>
            <h2 className="tq-h2">Compare the real cost at a glance.</h2>
          </div>
        </Reveal>

        <div className="tq-switch-grid">
          <Reveal delay={0.02}>
            <div className="tq-switch-card" style={{ height: '100%' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--tq-muted)' }}>
                Paper Menus
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                Hidden reprint cost
              </div>
              <ul className="tq-switch-list">
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Reprint every time prices change</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Slow order taking during peak rush</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Manual mistakes &amp; delayed bills</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> No Google review booster</li>
              </ul>
            </div>
          </Reveal>

          <Reveal delay={0.05}>
            <div className="tq-switch-card" style={{ height: '100%' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--tq-muted)' }}>
                Commission &amp; Per-Table Apps
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                20–30% cut or ₹4,000+/mo
              </div>
              <ul className="tq-switch-list">
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Heavy commission on repeat orders</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Per-table/room fees grow fast as you scale</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Often only for restaurants — not hotels/cinemas</li>
                <li><X size={15} color="#9CA3AF" style={{ flexShrink: 0, marginTop: '2px' }} /> Delayed payouts or locked quotes</li>
              </ul>
            </div>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="tq-switch-card best" style={{ height: '100%' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--tq-emerald)' }}>
                TouchQR
              </div>
              <div className="tq-tabular" style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                Flat ₹{startingPrice.toLocaleString('en-IN')}/mo · 0% Fee
              </div>
              <ul className="tq-switch-list" style={{ color: 'var(--tq-ink)' }}>
                <li><Check size={15} color="#0E6B4B" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Flat venue pricing — not per table or room</li>
                <li><Check size={15} color="#0E6B4B" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Direct PhonePe &amp; UPI payouts (0% cut)</li>
                <li><Check size={15} color="#0E6B4B" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Built for Restaurants, Hotels &amp; Cinemas</li>
                <li><Check size={15} color="#0E6B4B" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Smart 5★ Google Reviews booster included</li>
              </ul>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
