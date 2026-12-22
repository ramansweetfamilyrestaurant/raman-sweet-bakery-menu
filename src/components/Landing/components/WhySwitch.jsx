import React from 'react';
import { Check, X, ArrowRight, Smartphone, ShieldCheck, Landmark } from 'lucide-react';
import { Reveal } from './motionPrimitives';

const FALLBACK_MIN_PRICE = {
  restaurant: 499,
  hotel: 999,
  cinema: 1499
};

export default function WhySwitch({ publicPlans = [], selectedIndustry = 'restaurant', lang = 'en' }) {
  const isHi = lang === 'hi';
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
            <span className="tq-pill-badge">{isHi ? 'क्यों चुनें TouchQR' : 'Why Owners Switch'}</span>
            <h2 className="tq-h2">{isHi ? <>असली खर्च की तुलना <em>एक नज़र में।</em></> : <>Compare the real cost <em>at a glance.</em></>}</h2>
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
              <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: '#EBD4A2' }}>
                TouchQR · Recommended
              </div>
              <div className="tq-tabular" style={{ fontSize: '1.35rem', fontWeight: 700, color: '#FAF8F3' }}>
                Flat ₹{startingPrice.toLocaleString('en-IN')}/mo · 0% Fee
              </div>
              <ul className="tq-switch-list">
                <li><Check size={15} color="#EBD4A2" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Flat venue pricing — not per table or room</li>
                <li><Check size={15} color="#EBD4A2" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Direct PhonePe &amp; UPI payouts (0% cut)</li>
                <li><Check size={15} color="#EBD4A2" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Built for Restaurants, Hotels &amp; Cinemas</li>
                <li><Check size={15} color="#EBD4A2" strokeWidth={2.6} style={{ flexShrink: 0, marginTop: '2px' }} /> Smart 5★ Google Reviews booster included</li>
              </ul>
            </div>
          </Reveal>
        </div>

        {/* Transparent Money-Flow Strip */}
        <Reveal delay={0.1}>
          <div className="tq-money-flow" aria-label="How customer payments settle">
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginBottom: '14px' }}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--tq-ink)' }}>
                {isHi ? 'ग्राहक के ₹500 का ऑर्डर कहाँ जाता है?' : 'Where does a customer’s ₹500 order go?'}
              </strong>
              <span style={{ fontSize: '0.76rem', color: 'var(--tq-muted)' }}>
                {isHi ? 'TouchQR सब्सक्रिप्शन Cashfree से अलग बिल होता है — हम आपके ऑर्डर पैसे कभी नहीं रोकते।' : 'TouchQR subscription is billed separately via Cashfree — we never hold food payouts.'}
              </span>
            </div>

            <div className="tq-money-steps">
              <div className="tq-money-node">
                <span className="tq-soft-icon"><Smartphone size={17} /></span>
                <div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>{isHi ? 'ग्राहक ने ₹500 दिए' : 'Guest pays ₹500'}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--tq-muted)' }}>PhonePe · GPay · Paytm · BHIM</div>
                </div>
              </div>

              <ArrowRight size={16} color="#9CA8A2" className="tq-money-arrow" aria-hidden="true" />

              <div className="tq-money-node highlight">
                <span className="tq-soft-icon"><ShieldCheck size={17} /></span>
                <div>
                  <div className="tq-tabular" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-emerald)' }}>{isHi ? '₹0 TouchQR कटौती (0%)' : '₹0 TouchQR cut (0%)'}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--tq-muted)' }}>{isHi ? 'कोई कमीशन या होल्ड नहीं' : 'No commission · No holding'}</div>
                </div>
              </div>

              <ArrowRight size={16} color="#9CA8A2" className="tq-money-arrow" aria-hidden="true" />

              <div className="tq-money-node">
                <span className="tq-soft-icon"><Landmark size={17} /></span>
                <div>
                  <div className="tq-tabular" style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>{isHi ? 'पूरे ₹500 आपके बैंक में' : '₹500 hits your bank'}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--tq-muted)' }}>{isHi ? 'सीधे आपके अपने UPI से' : 'Directly via your own UPI'}</div>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
