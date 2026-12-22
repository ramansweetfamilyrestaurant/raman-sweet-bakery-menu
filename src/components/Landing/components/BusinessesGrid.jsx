import React from 'react';
import { Utensils, CakeSlice, Building2, Film, Coffee, Store, ArrowRight } from 'lucide-react';
import { Reveal } from './motionPrimitives';

const BUSINESSES = [
  {
    id: 'restaurants',
    industry: 'restaurant',
    icon: Utensils,
    title: 'Restaurants, Cafes & Bars',
    desc: 'Table QR ordering, waiter app, live floor map, kitchen screen & GST bills.'
  },
  {
    id: 'bakeries',
    industry: 'restaurant',
    icon: CakeSlice,
    title: 'Bakeries & Sweet Shops',
    desc: 'Weight pricing (250g, 500g, 1kg), gift box combos & instant counter slips.'
  },
  {
    id: 'hotels',
    industry: 'hotel',
    icon: Building2,
    title: 'Hotels & Resorts',
    desc: '24×7 in-room QR dining, housekeeping alerts & Charge-to-Room stay bills.'
  },
  {
    id: 'cinemas',
    industry: 'cinema',
    icon: Film,
    title: 'Cinemas & Multiplex',
    desc: 'Audi, Row & Seat QR snacks, 4-digit delivery code & intermission rush queue.'
  },
  {
    id: 'counters',
    industry: 'restaurant',
    icon: Coffee,
    title: 'Food Courts & Express QSR',
    desc: 'Scan-and-pay counter tokens, display board alerts & fast thermal KOTs.'
  },
  {
    id: 'chains',
    industry: 'restaurant',
    icon: Store,
    title: 'Cloud Kitchens & Chains',
    desc: 'Direct repeat takeaway QR menus, instant KOTs & 0% order commission.'
  }
];

const DEFAULT_CARD_FOR_INDUSTRY = {
  restaurant: 'restaurants',
  hotel: 'hotels',
  cinema: 'cinemas'
};

export default function BusinessesGrid({ selectedIndustry = 'restaurant', onSelectIndustry, onSelectPreviewVenue, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [selectedCardId, setSelectedCardId] = React.useState(DEFAULT_CARD_FOR_INDUSTRY[selectedIndustry] || 'restaurants');

  React.useEffect(() => {
    const activeBiz = BUSINESSES.find(b => b.id === selectedCardId);
    if (!activeBiz || activeBiz.industry !== selectedIndustry) {
      setSelectedCardId(DEFAULT_CARD_FOR_INDUSTRY[selectedIndustry] || 'restaurants');
    }
  }, [selectedIndustry, selectedCardId]);

  const handleSelect = (biz) => {
    setSelectedCardId(biz.id);
    onSelectIndustry?.(biz.industry);
    onSelectPreviewVenue?.(biz.id === 'bakeries' ? 'bakery' : biz.industry);
    const el = document.getElementById('features');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section id="businesses" className="tq-section tq-section-soft" style={{ paddingTop: '56px', paddingBottom: '56px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head" style={{ marginBottom: '32px' }}>
            <span className="tq-pill-badge">{isHi ? 'TouchQR किसके लिए है' : 'Who TouchQR Is Built For'}</span>
            <h2 className="tq-h2">{isHi ? <>हर फ़ूड व हॉस्पिटैलिटी बिज़नेस के लिए <em>एक QR प्लेटफॉर्म।</em></> : <>One QR platform for <em>every hospitality venue.</em></>}</h2>
            <p className="tq-lead">
              {isHi ? 'अपने बिज़नेस पर क्लिक करें और नीचे उसका लाइव सिम्युलेटर, स्टैंडी और प्राइसिंग देखें।' : 'Click your business type to preview its workflow, standees, and pricing below.'}
            </p>
          </div>
        </Reveal>

        <div className="tq-venues-grid">
          {BUSINESSES.map((biz, idx) => {
            const Icon = biz.icon;
            const isSelected = biz.id === selectedCardId;
            return (
              <Reveal key={biz.id} delay={idx * 0.03} style={{ height: '100%' }}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  className={`tq-venue-card ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelect(biz)}
                  style={{ width: '100%', height: '100%' }}
                >
                  <span className="tq-soft-icon">
                    <Icon size={18} />
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                      <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                        {biz.title}
                      </h3>
                      <ArrowRight className="tq-venue-arrow" size={14} color="#0E6B4B" style={{ flexShrink: 0 }} />
                    </div>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--tq-muted)', lineHeight: 1.5 }}>
                      {biz.desc}
                    </p>
                  </div>
                </button>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
