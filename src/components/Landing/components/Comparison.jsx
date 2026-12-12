import React, { useState, useEffect } from 'react';
import { Crown, Zap, Rocket, Utensils, Building, Film } from 'lucide-react';

export default function Comparison({ selectedIndustry: propIndustry, setSelectedIndustry: propSetIndustry, onSelectIndustry: propOnSelectIndustry }) {
  const [internalIndustry, setInternalIndustry] = useState('restaurant');
  const selectedIndustry = propIndustry || internalIndustry;
  const setSelectedIndustry = propOnSelectIndustry || propSetIndustry || setInternalIndustry;

  const [activeMobileTab, setActiveMobileTab] = useState('pro');
  const [livePlanPrices, setLivePlanPrices] = useState({});

  useEffect(() => {
    let active = true;
    fetch('/api/plans')
      .then(res => (res.ok ? res.json() : []))
      .then(list => {
        if (!active || !Array.isArray(list)) return;
        const priceMap = {};
        list.forEach(p => {
          if (p && p.key && p.price !== undefined && p.price !== null) {
            priceMap[String(p.key).toLowerCase()] = Number(p.price);
          }
        });
        setLivePlanPrices(priceMap);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (selectedIndustry === 'hotel') {
      setActiveMobileTab('hotel_pro');
    } else if (selectedIndustry === 'cinema') {
      setActiveMobileTab('cinema_pro');
    } else {
      setActiveMobileTab('pro');
    }
  }, [selectedIndustry]);

  const industryData = {
    restaurant: {
      planTabs: [
        { key: 'basic', label: 'Basic', price: '₹499', icon: <Zap size={14} />, badge: '⚡ BASIC' },
        { key: 'pro', label: 'Pro', price: '₹999', icon: <Crown size={14} />, badge: '👑 PRO CHOICE', popular: true },
        { key: 'enterprise', label: 'Enterprise', price: '₹1,999', icon: <Rocket size={14} />, badge: '🚀 ENTERPRISE' }
      ],
      rows: [
        { feature: 'Dining Tables Capacity', basic: 'Up to 20 Tables', pro: 'Up to 100 Tables', enterprise: 'Unlimited Tables' },
        { feature: 'Digital QR Menus, Catalogs & Luxury Themes', basic: true, pro: true, enterprise: true },
        { feature: 'Menu Items & Categories Limit', basic: 'Up to 50 Items', pro: 'Up to 500 Items', enterprise: 'Unlimited' },
        { feature: 'Smart AI Google Reviews Booster', basic: false, pro: true, enterprise: true },
        { feature: 'WhatsApp Order Confirmations', basic: false, pro: true, enterprise: true },
        { feature: 'Direct Customer Table QR Ordering', basic: false, pro: false, enterprise: true },
        { feature: 'Live Kitchen Siren & KOT Tickets', basic: false, pro: true, enterprise: true },
        { feature: 'Thermal Printer Invoicing', basic: false, pro: 'Single KOT', enterprise: 'Dual KOT (Kitchen+Counter)' },
        { feature: 'Table Floor Map & Occupancy Layout', basic: false, pro: false, enterprise: true },
        { feature: 'Staff Call Bell System', basic: false, pro: false, enterprise: true },
        { feature: '5% GST Invoicing & Tax Management', basic: true, pro: true, enterprise: true },
        { feature: 'Thali & Combo Deals Limit', basic: 'Up to 3', pro: 'Up to 10', enterprise: 'Unlimited' },
        { feature: '1–3★ Private Feedback Shield', basic: true, pro: true, enterprise: true },
        { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
      ]
    },
    hotel: {
      planTabs: [
        { key: 'hotel_basic', label: 'Hotel Basic', price: '₹999', icon: <Zap size={14} />, badge: '🏨 BASIC' },
        { key: 'hotel_pro', label: 'Hotel Pro', price: '₹1,999', icon: <Crown size={14} />, badge: '👑 MOST POPULAR', popular: true },
        { key: 'hotel_enterprise', label: 'Resort Suite', price: '₹3,499', icon: <Rocket size={14} />, badge: '🏰 RESORT VIP' }
      ],
      rows: [
        { feature: 'Guest Rooms Capacity', basic: 'Up to 20 Rooms', pro: 'Up to 60 Rooms', enterprise: 'Unlimited Rooms & Villas' },
        { feature: 'In-Room QR Menu & Stay Info (Wi-Fi, Check-in/out)', basic: true, pro: true, enterprise: true },
        { feature: 'Direct In-Room Ordering & Scheduled Delivery', basic: false, pro: true, enterprise: true },
        { feature: 'Hotel Staff Web App (Room Service & Housekeeping)', basic: false, pro: true, enterprise: true },
        { feature: 'PIN Auth & Single-Device Lock (Staff App)', basic: false, pro: false, enterprise: true },
        { feature: 'Charge to Room (Stay Bill) & Printable Check-Out Receipt', basic: false, pro: true, enterprise: true },
        { feature: 'Laundry & Amenity Concierge Requests', basic: true, pro: true, enterprise: true },
        { feature: 'Google Reviews + 1–3★ Private Feedback Shield', basic: true, pro: true, enterprise: true },
        { feature: 'Multi-Language Support (EN + HI)', basic: true, pro: true, enterprise: true },
        { feature: 'Live Kitchen & Service KDS Screen', basic: false, pro: true, enterprise: true },
        { feature: 'Thermal Printer Routing', basic: false, pro: 'Single KOT', enterprise: 'Dual (Kitchen + Desk)' },
        { feature: 'WhatsApp Guest Order Updates', basic: false, pro: true, enterprise: true },
        { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
      ]
    },
    cinema: {
      planTabs: [
        { key: 'cinema_basic', label: 'Cinema Basic', price: '₹1,499', icon: <Zap size={14} />, badge: '🎬 BASIC' },
        { key: 'cinema_pro', label: 'Cinema Pro', price: '₹2,999', icon: <Crown size={14} />, badge: '👑 MULTIPLEX CHOICE', popular: true },
        { key: 'cinema_enterprise', label: 'Multiplex Suite', price: '₹4,999', icon: <Rocket size={14} />, badge: '🌟 MULTIPLEX VIP' }
      ],
      rows: [
        { feature: 'Audi Screens & Seats Capacity', basic: '1 Screen (200 Seats)', pro: 'Up to 3 Screens (800 Seats)', enterprise: 'Unlimited Screens & Seats' },
        { feature: 'Concessions & Canteen Digital QR Menu', basic: true, pro: true, enterprise: true },
        { feature: 'In-Seat Direct Delivery (4-Digit Delivery Code)', basic: false, pro: true, enterprise: true },
        { feature: 'Cinema Runner Web App (Row-Wise + Double-Claim Lock)', basic: false, pro: true, enterprise: true },
        { feature: 'PIN Auth, Single-Device Lock & Not-at-Seat Alert', basic: false, pro: false, enterprise: true },
        { feature: 'Live Concessions KDS Display Screen', basic: false, pro: true, enterprise: true },
        { feature: 'Auto-Fire Interval Rush Management', basic: false, pro: true, enterprise: true },
        { feature: 'Dual Dispatch Printers (Kitchen + Counter)', basic: false, pro: false, enterprise: true },
        { feature: 'WhatsApp Order Ticket & Seat Updates', basic: false, pro: true, enterprise: true },
        { feature: 'GST F&B Invoicing & Tax Bills', basic: false, pro: true, enterprise: true },
        { feature: 'Popcorn & Beverage Combos', basic: 'Up to 5', pro: 'Up to 20', enterprise: 'Unlimited' },
        { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
      ]
    }
  };

  const currentData = industryData[selectedIndustry] || industryData.restaurant;
  const planTabs = currentData.planTabs.map(tab => {
    const livePrice = livePlanPrices[String(tab.key || '').toLowerCase()];
    return Number.isFinite(livePrice)
      ? { ...tab, price: `₹${livePrice.toLocaleString('en-IN')}` }
      : tab;
  });
  const comparisonRows = currentData.rows;

  const handleSelectPlanCTA = (planKey) => {
    window.history.pushState({}, '', `/register?plan=${planKey}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const getRowValueForTab = (row, tabKey) => {
    if (tabKey === planTabs[0].key) return row.basic;
    if (tabKey === planTabs[1].key) return row.pro;
    return row.enterprise;
  };

  return (
    <section className="km-comparison-section">
      <div className="km-container">
        <div className="km-section-header" style={{ marginBottom: '20px' }}>
          <h2 className="km-title-lg" style={{ fontSize: '1.8rem' }}>Compare Plan Features</h2>
          <p className="km-subtitle" style={{ marginBottom: '16px' }}>
            Choose the perfect tier for your business’s operational scale.
          </p>

          {/* Industry Vertical Tabs */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', margin: '0 auto' }}>
            {[
              { id: 'restaurant', label: '🍽️ Restaurant & Cafe', icon: <Utensils size={14} /> },
              { id: 'hotel', label: '🏨 Hotel & Resort', icon: <Building size={14} /> },
              { id: 'cinema', label: '🎬 Cinema & Multiplex', icon: <Film size={14} /> }
            ].map(tab => {
              const isActive = selectedIndustry === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedIndustry(tab.id)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '24px',
                    border: isActive ? '1px solid #0A2315' : '1px solid #CBD5E1',
                    background: isActive ? '#0A2315' : '#FFFFFF',
                    color: isActive ? '#FDE68A' : '#334155',
                    fontSize: '0.84rem',
                    fontWeight: isActive ? 800 : 600,
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 📱 Mobile Plan Comparison Tab Selector (< 768px) */}
        <div className="km-mobile-comparison-container">
          <div className="km-mobile-plan-tabs">
            {planTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`km-mobile-tab-btn ${activeMobileTab === tab.key ? 'active' : ''} ${tab.popular ? 'popular' : ''}`}
                onClick={() => setActiveMobileTab(tab.key)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {tab.icon}
                  <span>{tab.label}</span>
                </div>
                <div className="km-tab-price">{tab.price}</div>
              </button>
            ))}
          </div>

          {/* Active Mobile Plan Feature Card */}
          {planTabs.filter(t => t.key === activeMobileTab).map((activePlan) => (
            <div key={activePlan.key} className={`km-mobile-comparison-card ${activePlan.popular ? 'featured' : ''}`}>
              <div className="km-mobile-card-header">
                <div>
                  <span className="km-mobile-card-badge">{activePlan.badge}</span>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: 900, color: 'var(--km-text)', margin: '4px 0 0 0' }}>
                    {activePlan.label}
                  </h3>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 900, color: 'var(--km-green)' }}>{activePlan.price}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--km-muted)' }}>/month</div>
                </div>
              </div>

              <div className="km-mobile-feature-list">
                {comparisonRows.map((row, idx) => {
                  const val = getRowValueForTab(row, activePlan.key);
                  const isIncluded = typeof val === 'boolean' ? val : true;
                  return (
                    <div key={idx} className={`km-mobile-feature-row ${isIncluded ? 'included' : 'excluded'}`}>
                      <div className="km-mobile-feat-name">{row.feature}</div>
                      <div className="km-mobile-feat-status">
                        {typeof val === 'boolean' ? (
                          val ? (
                            <span className="km-status-tag check">✓ Included</span>
                          ) : (
                            <span className="km-status-tag dash">— Not in {activePlan.label}</span>
                          )
                        ) : (
                          <span className="km-status-tag val">{val}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                className={activePlan.popular ? 'km-btn-primary km-btn-gold' : 'km-btn-primary'}
                onClick={() => handleSelectPlanCTA(activePlan.key)}
                style={{ width: '100%', marginTop: '16px', height: '48px', fontWeight: 900 }}
              >
                Select {activePlan.label} ({activePlan.price}) →
              </button>
            </div>
          ))}
        </div>

        {/* 💻 Desktop Comparison Table (>= 768px) */}
        <div className="km-desktop-table-wrapper">
          <table className="km-table">
            <thead>
              <tr>
                <th style={{ width: '37%' }}>Feature</th>
                <th style={{ width: '21%', textAlign: 'center' }}>
                  {planTabs[0].label} ({planTabs[0].price})
                </th>
                <th style={{ width: '21%', textAlign: 'center', color: '#D4AF37' }}>
                  {planTabs[1].label} ({planTabs[1].price}) ★
                </th>
                <th style={{ width: '21%', textAlign: 'center' }}>
                  {planTabs[2].label} ({planTabs[2].price})
                </th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row, idx) => (
                <tr key={idx}>
                  <td style={{ fontWeight: 700, color: 'var(--km-text)' }}>{row.feature}</td>
                  
                  <td style={{ textAlign: 'center' }}>
                    {typeof row.basic === 'boolean' ? (
                      row.basic ? <span className="km-table-check">✓</span> : <span style={{ color: '#94A3B8' }}>—</span>
                    ) : (
                      <span style={{ fontWeight: 700, color: 'var(--km-text)' }}>{row.basic}</span>
                    )}
                  </td>

                  <td style={{ textAlign: 'center', background: 'rgba(212,175,55,0.04)' }}>
                    {typeof row.pro === 'boolean' ? (
                      row.pro ? <span className="km-table-check" style={{ color: '#D4AF37' }}>✓</span> : <span style={{ color: '#94A3B8' }}>—</span>
                    ) : (
                      <span style={{ fontWeight: 800, color: 'var(--km-green)' }}>{row.pro}</span>
                    )}
                  </td>

                  <td style={{ textAlign: 'center' }}>
                    {typeof row.enterprise === 'boolean' ? (
                      row.enterprise ? <span className="km-table-check">✓</span> : <span style={{ color: '#94A3B8' }}>—</span>
                    ) : (
                      <span style={{ fontWeight: 800, color: 'var(--km-green)' }}>{row.enterprise}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
