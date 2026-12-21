import React, { useState, useEffect, useMemo } from 'react';
import { Crown, Zap, Rocket, Utensils, Building, Film } from 'lucide-react';

const INDUSTRY_DATA = {
  restaurant: {
    planTabs: [
      { key: 'basic', label: 'Basic', price: 499, badge: '⚡ BASIC' },
      { key: 'pro', label: 'Pro', price: 999, badge: '👑 PRO CHOICE', popular: true },
      { key: 'enterprise', label: 'Enterprise', price: 1999, badge: '🚀 ENTERPRISE' }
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
      { feature: 'GST Invoicing & Tax Management', basic: true, pro: true, enterprise: true },
      { feature: 'Thali & Combo Deals Limit', basic: 'Up to 3', pro: 'Up to 10', enterprise: 'Unlimited' },
      { feature: 'Direct Guest Feedback Form', basic: true, pro: true, enterprise: true },
      { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
    ]
  },
  hotel: {
    planTabs: [
      { key: 'hotel_basic', label: 'Hotel Basic', price: 999, badge: '🏨 BASIC' },
      { key: 'hotel_pro', label: 'Hotel Pro', price: 1999, badge: '👑 MOST POPULAR', popular: true },
      { key: 'hotel_enterprise', label: 'Resort Suite', price: 3499, badge: '🏰 RESORT VIP' }
    ],
    rows: [
      { feature: 'Guest Rooms Capacity', basic: 'Up to 20 Rooms', pro: 'Up to 60 Rooms', enterprise: 'Unlimited Rooms & Villas' },
      { feature: 'In-Room QR Menu & Stay Info (Wi-Fi, Check-in/out)', basic: true, pro: true, enterprise: true },
      { feature: 'Direct In-Room Ordering & Scheduled Delivery', basic: false, pro: true, enterprise: true },
      { feature: 'Hotel Staff Web App (Room Service & Housekeeping)', basic: false, pro: true, enterprise: true },
      { feature: 'PIN Auth & Single-Device Lock (Staff App)', basic: false, pro: false, enterprise: true },
      { feature: 'Charge to Room (Stay Bill) & Printable Check-Out Receipt', basic: false, pro: true, enterprise: true },
      { feature: 'Laundry & Amenity Concierge Requests', basic: true, pro: true, enterprise: true },
      { feature: 'Google Reviews & Guest Feedback', basic: true, pro: true, enterprise: true },
      { feature: 'Multi-Language Support (EN + HI)', basic: true, pro: true, enterprise: true },
      { feature: 'Live Kitchen & Service KDS Screen', basic: false, pro: true, enterprise: true },
      { feature: 'Thermal Printer Routing', basic: false, pro: 'Single KOT', enterprise: 'Dual (Kitchen + Desk)' },
      { feature: 'WhatsApp Guest Order Updates', basic: true, pro: true, enterprise: true },
      { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
    ]
  },
  cinema: {
    planTabs: [
      { key: 'cinema_basic', label: 'Cinema Basic', price: 1499, badge: '🎬 BASIC' },
      { key: 'cinema_pro', label: 'Cinema Pro', price: 2999, badge: '👑 MULTIPLEX CHOICE', popular: true },
      { key: 'cinema_enterprise', label: 'Multiplex Suite', price: 4999, badge: '🌟 MULTIPLEX VIP' }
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
      { feature: 'WhatsApp Order Ticket & Seat Updates', basic: true, pro: true, enterprise: true },
      { feature: 'GST F&B Invoicing & Tax Bills', basic: false, pro: true, enterprise: true },
      { feature: 'Popcorn & Beverage Combos', basic: 'Up to 5', pro: 'Up to 20', enterprise: 'Unlimited' },
      { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
    ]
  }
};

const getShortPlanLabel = (rawName, fallbackLabel) => {
  const cleaned = String(rawName || '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*Plan$/i, '')
    .trim();
  if (!cleaned) return fallbackLabel;
  return cleaned.length > 18 && fallbackLabel ? fallbackLabel : cleaned;
};

const resolveLiveCell = (feature, p, fallbackVal) => {
  if (!p) return fallbackVal;
  const cap = (n, unit, unl) => (!Number.isFinite(Number(n)) ? fallbackVal : (Number(n) >= 9999 ? unl : `Up to ${Number(n)} ${unit}`));
  switch (feature) {
    case 'Dining Tables Capacity': return cap(p.max_tables, 'Tables', 'Unlimited Tables');
    case 'Menu Items & Categories Limit': return cap(p.max_dishes, 'Items', 'Unlimited');
    case 'Smart AI Google Reviews Booster': return p.ai_review_enabled ?? p.google_reviews_enabled ?? fallbackVal;
    case 'WhatsApp Order Confirmations':
    case 'WhatsApp Guest Order Updates':
    case 'WhatsApp Order Ticket & Seat Updates': return p.whatsapp_ordering_enabled ?? p.whatsapp_enabled ?? fallbackVal;
    case 'Direct Customer Table QR Ordering':
    case 'Direct In-Room Ordering & Scheduled Delivery':
    case 'In-Seat Direct Delivery (4-Digit Delivery Code)':
    case 'Table Floor Map & Occupancy Layout': return p.direct_ordering_enabled ?? fallbackVal;
    case 'Live Kitchen Siren & KOT Tickets':
    case 'Live Kitchen & Service KDS Screen':
    case 'Live Concessions KDS Display Screen': return p.kds_enabled ?? fallbackVal;
    case 'Thermal Printer Invoicing': return p.dual_printer_enabled ? 'Dual KOT (Kitchen+Counter)' : (p.bluetooth_kot_enabled ? 'Single KOT' : false);
    case 'Thermal Printer Routing': return p.dual_printer_enabled ? 'Dual (Kitchen + Desk)' : (p.bluetooth_kot_enabled ? 'Single KOT' : false);
    case 'Dual Dispatch Printers (Kitchen + Counter)': return p.dual_printer_enabled ?? fallbackVal;
    case 'GST Invoicing & Tax Management':
    case 'GST F&B Invoicing & Tax Bills': return p.gst_invoice_enabled ?? fallbackVal;
    case 'Thali & Combo Deals Limit':
    case 'Popcorn & Beverage Combos': return cap(p.max_combos, '', 'Unlimited').trim();
    case 'Guest Rooms Capacity': return cap(p.max_rooms, 'Rooms', 'Unlimited Rooms & Villas');
    case 'Laundry & Amenity Concierge Requests': return p.amenities_booking_enabled ?? fallbackVal;
    case 'Google Reviews & Guest Feedback': return p.google_reviews_enabled ?? fallbackVal;
    case 'Multi-Language Support (EN + HI)': return p.multi_language_enabled ?? fallbackVal;
    case 'Audi Screens & Seats Capacity': {
      const s = Number(p.max_screens);
      const seats = Number(p.max_seats);
      if (!Number.isFinite(s) || !Number.isFinite(seats)) return fallbackVal;
      if (s >= 9999 && seats >= 9999) return 'Unlimited Screens & Seats';
      return `${s === 1 ? '1 Screen' : (s >= 9999 ? 'Unlimited Screens' : `Up to ${s} Screens`)} (${seats >= 9999 ? 'Unlimited' : seats} Seats)`;
    }
    case 'Cinema Runner Web App (Row-Wise + Double-Claim Lock)': return p.seat_runner_dispatch_enabled ?? fallbackVal;
    case 'Auto-Fire Interval Rush Management': return p.interval_rush_mode_enabled ?? fallbackVal;
    default: return fallbackVal;
  }
};

export default function Comparison({
  publicPlans = [],
  selectedIndustry: propIndustry,
  setSelectedIndustry: propSetIndustry,
  onSelectIndustry: propOnSelectIndustry,
  billingCycle: propBillingCycle = 'monthly',
  setBillingCycle: propSetBillingCycle
}) {
  const [internalIndustry, setInternalIndustry] = useState('restaurant');
  const selectedIndustry = propIndustry || internalIndustry;
  const setSelectedIndustry = propOnSelectIndustry || propSetIndustry || setInternalIndustry;

  const [localBillingCycle, setLocalBillingCycle] = useState(propBillingCycle);
  const billingCycle = propSetBillingCycle ? propBillingCycle : localBillingCycle;
  const setBillingCycle = propSetBillingCycle || setLocalBillingCycle;

  const [fetchedPlans, setFetchedPlans] = useState([]);
  const [activeMobileTab, setActiveMobileTab] = useState('pro');

  useEffect(() => {
    if (Array.isArray(publicPlans) && publicPlans.length > 0) return;
    let active = true;
    fetch('/api/plans')
      .then(res => (res.ok ? res.json() : []))
      .then(list => {
        if (active && Array.isArray(list)) setFetchedPlans(list);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [publicPlans]);

  const sourcePlans = (Array.isArray(publicPlans) && publicPlans.length > 0) ? publicPlans : fetchedPlans;
  const isYearly = billingCycle === 'yearly';
  const unitShort = isYearly ? '/yr' : '/mo';
  const unitLong = isYearly ? '/year' : '/month';
  const currentData = INDUSTRY_DATA[selectedIndustry] || INDUSTRY_DATA.restaurant;

  const planTabs = useMemo(() => {
    const fallbackByKey = {};
    currentData.planTabs.forEach((t, idx) => { fallbackByKey[t.key] = { ...t, idx }; });

    const liveForVertical = sourcePlans
      .filter(p => {
        if (!p || !p.key) return false;
        const ind = String(p.industry || 'restaurant').toLowerCase();
        const key = String(p.key).toLowerCase();
        return ind === selectedIndustry || key.startsWith(`${selectedIndustry}_`);
      })
      .sort((a, b) => Number(a.price || 0) - Number(b.price || 0));

    const buildTab = (key, livePlan, fallbackTab, idx) => {
      const monthlyNum = livePlan && Number.isFinite(Number(livePlan.price))
        ? Number(livePlan.price)
        : Number(fallbackTab?.price || 0);
      const cyclePrice = Number.isFinite(monthlyNum) && monthlyNum > 0
        ? (isYearly ? monthlyNum * 10 : monthlyNum)
        : null;
      const popular = Boolean(
        livePlan?.popular === true ||
        livePlan?.popular === 1 ||
        livePlan?.popular === '1' ||
        fallbackTab?.popular ||
        key === 'pro' || key === 'hotel_pro' || key === 'cinema_pro'
      );
      const icon = popular ? <Crown size={14} /> : (idx === 0 ? <Zap size={14} /> : <Rocket size={14} />);
      return {
        key,
        label: getShortPlanLabel(livePlan?.name, fallbackTab?.label || key.toUpperCase()),
        badge: livePlan?.badge || fallbackTab?.badge || 'PLAN',
        price: cyclePrice !== null ? `₹${cyclePrice.toLocaleString('en-IN')}` : 'Custom',
        popular,
        icon,
        livePlan: livePlan || null
      };
    };

    if (liveForVertical.length > 0) {
      return liveForVertical.map((p, idx) => {
        const key = String(p.key).toLowerCase();
        return buildTab(key, p, fallbackByKey[key], idx);
      });
    }
    return currentData.planTabs.map((t, idx) => buildTab(t.key, null, t, idx));
  }, [sourcePlans, selectedIndustry, currentData, isYearly]);

  useEffect(() => {
    if (!planTabs.some(t => t.key === activeMobileTab)) {
      const preferred = planTabs.find(t => t.popular) || planTabs[0];
      if (preferred) setActiveMobileTab(preferred.key);
    }
  }, [planTabs, activeMobileTab]);

  const comparisonRows = useMemo(() => (
    currentData.rows.map(row => ({
      feature: row.feature,
      values: planTabs.map((tab, idx) => {
        const keyLow = tab.key;
        const fallbackVal = keyLow === 'basic' || keyLow.endsWith('_basic')
          ? row.basic
          : (keyLow === 'pro' || keyLow.endsWith('_pro')
            ? row.pro
            : (idx === 0 ? row.basic : (idx === 1 ? row.pro : row.enterprise)));
        return resolveLiveCell(row.feature, tab.livePlan, fallbackVal);
      })
    }))
  ), [currentData, planTabs]);

  const handleSelectPlanCTA = (planKey) => {
    try { sessionStorage.setItem('selected_billing_cycle', billingCycle); } catch {}
    window.history.pushState({}, '', `/register?plan=${encodeURIComponent(planKey)}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const featColWidth = planTabs.length >= 4 ? '28%' : '37%';
  const planColWidth = `${Math.floor((100 - parseInt(featColWidth, 10)) / Math.max(planTabs.length, 1))}%`;
  const currentMobilePlan = planTabs.find(t => t.key === activeMobileTab) || planTabs.find(t => t.popular) || planTabs[0];
  const currentMobilePlanIdx = currentMobilePlan ? planTabs.findIndex(t => t.key === currentMobilePlan.key) : 0;

  return (
    <section id="compare" className="km-comparison-section">
      <div className="km-container">
        <div className="km-section-header" style={{ marginBottom: '20px' }}>
          <h2 className="km-title-lg" style={{ fontSize: '1.8rem' }}>Compare Plan Features</h2>
          <p className="km-subtitle" style={{ marginBottom: '16px' }}>
            Choose the perfect tier for your business’s operational scale.
          </p>

          {/* Industry Vertical Tabs */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', margin: '0 auto 12px' }}>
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

          {/* Inline Monthly / Yearly Toggle (synced with Pricing section) */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#F1F5F9', padding: '4px', borderRadius: '999px', border: '1px solid #CBD5E1' }}>
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              style={{
                padding: '5px 14px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                fontSize: '0.76rem', fontWeight: 800,
                background: !isYearly ? '#0A2315' : 'transparent',
                color: !isYearly ? '#FFFFFF' : '#475569'
              }}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              style={{
                padding: '5px 14px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                fontSize: '0.76rem', fontWeight: 800,
                background: isYearly ? '#167A55' : 'transparent',
                color: isYearly ? '#FFFFFF' : '#167A55'
              }}
            >
              Yearly · 2 Mo Free
            </button>
          </div>
        </div>

        {/* 📱 Mobile Plan Comparison Tab Selector (< 768px) */}
        <div className="km-mobile-comparison-container">
          <div className="km-mobile-plan-tabs" style={{ overflowX: 'auto', flexWrap: 'nowrap' }}>
            {planTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`km-mobile-tab-btn ${currentMobilePlan?.key === tab.key ? 'active' : ''} ${tab.popular ? 'popular' : ''}`}
                onClick={() => setActiveMobileTab(tab.key)}
                style={{ minWidth: planTabs.length >= 4 ? '92px' : undefined, flexShrink: planTabs.length >= 4 ? 0 : 1 }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
                  {tab.icon}
                  <span>{tab.label}</span>
                </div>
                <div className="km-tab-price" style={{ whiteSpace: 'nowrap' }}>{tab.price}{unitShort}</div>
              </button>
            ))}
          </div>

          {/* Active Mobile Plan Feature Card */}
          {currentMobilePlan && (() => {
            const activePlan = currentMobilePlan;
            const tabIdx = currentMobilePlanIdx;
            return (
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
                    <div style={{ fontSize: '0.72rem', color: 'var(--km-muted)' }}>{unitLong}</div>
                  </div>
                </div>

                <div className="km-mobile-feature-list">
                  {comparisonRows.map((row, idx) => {
                    const val = row.values[tabIdx];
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
                  Select {activePlan.label} ({activePlan.price}{unitShort}) →
                </button>
              </div>
            );
          })()}
        </div>

        {/* 💻 Desktop Comparison Table (>= 768px) */}
        <div className="km-desktop-table-wrapper">
          <table className="km-table">
            <thead>
              <tr>
                <th style={{ width: featColWidth }}>Feature</th>
                {planTabs.map((tab) => (
                  <th
                    key={tab.key}
                    style={{
                      width: planColWidth,
                      textAlign: 'center',
                      color: tab.popular ? '#92400E' : undefined,
                      background: tab.popular ? 'rgba(212,175,55,0.10)' : undefined
                    }}
                  >
                    <div>{tab.label}{tab.popular ? ' ★' : ''}</div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: tab.popular ? '#167A55' : '#475569', marginTop: '2px' }}>
                      {tab.price}{unitShort}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row, idx) => (
                <tr key={idx}>
                  <td style={{ fontWeight: 700, color: 'var(--km-text)' }}>{row.feature}</td>
                  {row.values.map((val, cIdx) => {
                    const isPop = planTabs[cIdx]?.popular;
                    return (
                      <td
                        key={planTabs[cIdx]?.key || cIdx}
                        style={{
                          textAlign: 'center',
                          background: isPop ? 'rgba(212,175,55,0.05)' : undefined
                        }}
                      >
                        {typeof val === 'boolean' ? (
                          val ? (
                            <span className="km-table-check" style={{ color: isPop ? '#B45309' : '#167A55' }}>✓</span>
                          ) : (
                            <span style={{ color: '#94A3B8' }}>—</span>
                          )
                        ) : (
                          <span style={{ fontWeight: isPop ? 800 : 700, color: cIdx > 0 ? 'var(--km-green)' : 'var(--km-text)' }}>
                            {val}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
