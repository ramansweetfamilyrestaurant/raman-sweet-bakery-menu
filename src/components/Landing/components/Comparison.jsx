import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Crown,
  Zap,
  Rocket,
  Utensils,
  Building2,
  Film,
  Check,
  Minus,
  ChevronDown,
  ChevronUp,
  ArrowRight
} from 'lucide-react';
import { LUXURY_SPRING, LUXURY_EASE } from './motionPrimitives';

const INDUSTRY_DATA = {
  restaurant: {
    planTabs: [
      { key: 'basic', label: 'Starter', price: 499, badge: 'Basic' },
      { key: 'pro', label: 'Pro', price: 999, badge: 'Most Popular', popular: true },
      { key: 'enterprise', label: 'Enterprise', price: 1999, badge: 'Full Suite' }
    ],
    rows: [
      { feature: 'Dining Tables Capacity', basic: 'Up to 20 Tables', pro: 'Up to 100 Tables', enterprise: 'Unlimited Tables' },
      { feature: 'Digital QR Menus & Themes', basic: true, pro: true, enterprise: true },
      { feature: 'Menu Items Limit', basic: 'Up to 50 Items', pro: 'Up to 500 Items', enterprise: 'Unlimited' },
      { feature: 'Smart Google Reviews Booster', basic: false, pro: true, enterprise: true },
      { feature: 'WhatsApp Order Confirmations', basic: false, pro: true, enterprise: true },
      { feature: 'Direct Customer Table Ordering', basic: false, pro: false, enterprise: true },
      { feature: 'Live Kitchen Display (KDS)', basic: false, pro: true, enterprise: true },
      { feature: 'Thermal Printer KOT', basic: false, pro: 'Single KOT', enterprise: 'Dual (Kitchen + Counter)' },
      { feature: 'Table Floor Map Layout', basic: false, pro: false, enterprise: true },
      { feature: 'Waiter Call Bell System', basic: false, pro: false, enterprise: true },
      { feature: 'GST Invoicing & Tax Bills', basic: true, pro: true, enterprise: true },
      { feature: 'Thali & Combo Deals', basic: 'Up to 3', pro: 'Up to 10', enterprise: 'Unlimited' },
      { feature: 'Priority WhatsApp & Call Support', basic: false, pro: false, enterprise: true }
    ]
  },
  hotel: {
    planTabs: [
      { key: 'hotel_basic', label: 'Hotel Starter', price: 999, badge: 'Basic' },
      { key: 'hotel_pro', label: 'Hotel Pro', price: 1999, badge: 'Most Popular', popular: true },
      { key: 'hotel_enterprise', label: 'Resort Suite', price: 3499, badge: 'Resort Suite' }
    ],
    rows: [
      { feature: 'Guest Rooms Capacity', basic: 'Up to 20 Rooms', pro: 'Up to 60 Rooms', enterprise: 'Unlimited Rooms & Villas' },
      { feature: 'In-Room QR Menu & Stay Info', basic: true, pro: true, enterprise: true },
      { feature: 'Direct In-Room Ordering', basic: false, pro: true, enterprise: true },
      { feature: 'Hotel Staff Web App', basic: false, pro: true, enterprise: true },
      { feature: 'PIN Auth & Single-Device Lock', basic: false, pro: false, enterprise: true },
      { feature: 'Charge to Room (Stay Bill)', basic: false, pro: true, enterprise: true },
      { feature: 'Laundry & Amenity Requests', basic: true, pro: true, enterprise: true },
      { feature: 'Google Reviews & Feedback', basic: true, pro: true, enterprise: true },
      { feature: 'English + Hindi Guest Menu', basic: true, pro: true, enterprise: true },
      { feature: 'Live Kitchen & Pantry KDS', basic: false, pro: true, enterprise: true },
      { feature: 'Thermal Printer Routing', basic: false, pro: 'Single KOT', enterprise: 'Dual (Kitchen + Desk)' },
      { feature: 'WhatsApp Guest Updates', basic: true, pro: true, enterprise: true }
    ]
  },
  cinema: {
    planTabs: [
      { key: 'cinema_basic', label: 'Cinema Starter', price: 1499, badge: 'Basic' },
      { key: 'cinema_pro', label: 'Cinema Pro', price: 2999, badge: 'Most Popular', popular: true },
      { key: 'cinema_enterprise', label: 'Multiplex Suite', price: 4999, badge: 'Multiplex Suite' }
    ],
    rows: [
      { feature: 'Audi Screens & Seats', basic: '1 Screen (200 Seats)', pro: 'Up to 3 Screens (800 Seats)', enterprise: 'Unlimited Screens & Seats' },
      { feature: 'Concessions QR Menu', basic: true, pro: true, enterprise: true },
      { feature: 'In-Seat Delivery (4-Digit Code)', basic: false, pro: true, enterprise: true },
      { feature: 'Cinema Runner Web App', basic: false, pro: true, enterprise: true },
      { feature: 'PIN Auth & Single-Device Lock', basic: false, pro: false, enterprise: true },
      { feature: 'Live Concessions KDS', basic: false, pro: true, enterprise: true },
      { feature: 'Interval Rush Management', basic: false, pro: true, enterprise: true },
      { feature: 'Dual Dispatch Printers', basic: false, pro: false, enterprise: true },
      { feature: 'WhatsApp Order Updates', basic: true, pro: true, enterprise: true },
      { feature: 'GST F&B Invoicing', basic: false, pro: true, enterprise: true },
      { feature: 'Popcorn & Beverage Combos', basic: 'Up to 5', pro: 'Up to 20', enterprise: 'Unlimited' }
    ]
  }
};

const INDUSTRY_TABS = [
  { id: 'restaurant', label: 'Restaurant & Cafe', icon: Utensils },
  { id: 'hotel', label: 'Hotel & Resort', icon: Building2 },
  { id: 'cinema', label: 'Cinema & Multiplex', icon: Film }
];

const cleanBadgeText = (rawBadge, fallback) => {
  const stripped = String(rawBadge || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]/gu, '')
    .trim();
  return stripped || fallback;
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
    case 'Menu Items Limit': return cap(p.max_dishes, 'Items', 'Unlimited');
    case 'Smart Google Reviews Booster': return p.ai_review_enabled ?? p.google_reviews_enabled ?? fallbackVal;
    case 'WhatsApp Order Confirmations':
    case 'WhatsApp Guest Updates':
    case 'WhatsApp Order Updates': return p.whatsapp_ordering_enabled ?? p.whatsapp_enabled ?? fallbackVal;
    case 'Direct Customer Table Ordering':
    case 'Direct In-Room Ordering':
    case 'In-Seat Delivery (4-Digit Code)':
    case 'Table Floor Map Layout': return p.direct_ordering_enabled ?? fallbackVal;
    case 'Live Kitchen Display (KDS)':
    case 'Live Kitchen & Pantry KDS':
    case 'Live Concessions KDS': return p.kds_enabled ?? fallbackVal;
    case 'Thermal Printer KOT': return p.dual_printer_enabled ? 'Dual (Kitchen + Counter)' : (p.bluetooth_kot_enabled ? 'Single KOT' : false);
    case 'Thermal Printer Routing': return p.dual_printer_enabled ? 'Dual (Kitchen + Desk)' : (p.bluetooth_kot_enabled ? 'Single KOT' : false);
    case 'Dual Dispatch Printers': return p.dual_printer_enabled ?? fallbackVal;
    case 'GST Invoicing & Tax Bills':
    case 'GST F&B Invoicing': return p.gst_invoice_enabled ?? fallbackVal;
    case 'Thali & Combo Deals':
    case 'Popcorn & Beverage Combos': return cap(p.max_combos, '', 'Unlimited').trim();
    case 'Guest Rooms Capacity': return cap(p.max_rooms, 'Rooms', 'Unlimited Rooms & Villas');
    case 'Laundry & Amenity Requests': return p.amenities_booking_enabled ?? fallbackVal;
    case 'Google Reviews & Feedback': return p.google_reviews_enabled ?? fallbackVal;
    case 'English + Hindi Guest Menu': return p.multi_language_enabled ?? fallbackVal;
    case 'Audi Screens & Seats': {
      const s = Number(p.max_screens);
      const seats = Number(p.max_seats);
      if (!Number.isFinite(s) || !Number.isFinite(seats)) return fallbackVal;
      if (s >= 9999 && seats >= 9999) return 'Unlimited Screens & Seats';
      return `${s === 1 ? '1 Screen' : (s >= 9999 ? 'Unlimited Screens' : `Up to ${s} Screens`)} (${seats >= 9999 ? 'Unlimited' : seats} Seats)`;
    }
    case 'Cinema Runner Web App': return p.seat_runner_dispatch_enabled ?? fallbackVal;
    case 'Interval Rush Management': return p.interval_rush_mode_enabled ?? fallbackVal;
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
  const [isOpen, setIsOpen] = useState(false);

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
      const Icon = popular ? Crown : (idx === 0 ? Zap : Rocket);
      return {
        key,
        label: getShortPlanLabel(livePlan?.name, fallbackTab?.label || key.toUpperCase()),
        badge: cleanBadgeText(livePlan?.badge, fallbackTab?.badge || 'Plan'),
        price: cyclePrice !== null ? `₹${cyclePrice.toLocaleString('en-IN')}` : 'Custom',
        popular,
        Icon,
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
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const featColWidth = planTabs.length >= 4 ? '28%' : '37%';
  const planColWidth = `${Math.floor((100 - parseInt(featColWidth, 10)) / Math.max(planTabs.length, 1))}%`;
  const currentMobilePlan = planTabs.find(t => t.key === activeMobileTab) || planTabs.find(t => t.popular) || planTabs[0];
  const currentMobilePlanIdx = currentMobilePlan ? planTabs.findIndex(t => t.key === currentMobilePlan.key) : 0;

  return (
    <section id="compare" style={{ paddingBottom: '20px' }}>
      <div className="tq-container">
        <div className="tq-compare-wrap">
          <div style={{
            padding: '18px 22px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            borderBottom: isOpen ? '1px solid var(--tq-line)' : 'none',
            background: 'var(--tq-surface)'
          }}>
            <div>
              <h3 style={{ margin: '0 0 2px', fontSize: '1.05rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                Compare all plan features
              </h3>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--tq-muted)' }}>
                Side-by-side limits for tables, rooms, seats, kitchen screens &amp; printers.
              </p>
            </div>

            <button
              type="button"
              className="tq-btn tq-btn-ghost"
              onClick={() => setIsOpen(prev => !prev)}
              aria-expanded={isOpen}
              style={{ minHeight: '38px', padding: '7px 15px', fontSize: '0.82rem' }}
            >
              <span>{isOpen ? 'Hide comparison' : 'Compare all features'}</span>
              {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {isOpen && (
              <motion.div
                key="compare-body"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.28, ease: LUXURY_EASE }}
                style={{ overflow: 'hidden' }}
              >
                <div style={{
                  padding: '14px 16px 0',
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div className="tq-segmented" role="tablist" aria-label="Comparison industry">
                    {INDUSTRY_TABS.map(tab => {
                      const Icon = tab.icon;
                      const isActive = selectedIndustry === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setSelectedIndustry(tab.id)}
                          className={`tq-seg-btn ${isActive ? 'active' : ''}`}
                          style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                        >
                          {isActive && (
                            <motion.span layoutId="compare-industry-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                          )}
                          <Icon size={13} />
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="tq-segmented" role="group" aria-label="Comparison billing cycle">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`tq-seg-btn ${!isYearly ? 'active' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                    >
                      {!isYearly && (
                        <motion.span layoutId="compare-cycle-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                      )}
                      <span>Monthly</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('yearly')}
                      className={`tq-seg-btn ${isYearly ? 'active' : ''}`}
                      style={{ padding: '6px 12px', fontSize: '0.76rem' }}
                    >
                      {isYearly && (
                        <motion.span layoutId="compare-cycle-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                      )}
                      <span>Yearly · 2 Mo Free</span>
                    </button>
                  </div>
                </div>

                {/* Mobile comparison (< 768px) */}
                <div className="tq-compare-mobile">
                  <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '12px' }}>
                    {planTabs.map((tab) => {
                      const active = currentMobilePlan?.key === tab.key;
                      const Icon = tab.Icon;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setActiveMobileTab(tab.key)}
                          style={{
                            flex: planTabs.length >= 4 ? '0 0 auto' : '1 1 0',
                            minWidth: planTabs.length >= 4 ? '100px' : undefined,
                            padding: '9px 10px',
                            borderRadius: '12px',
                            border: active ? '1.5px solid var(--tq-emerald)' : '1px solid var(--tq-line)',
                            background: active ? 'var(--tq-forest)' : '#FFFFFF',
                            color: active ? '#FAF8F3' : 'var(--tq-ink)',
                            fontFamily: 'inherit',
                            cursor: 'pointer',
                            textAlign: 'center'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '0.76rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            <Icon size={12} style={{ color: active ? '#E8CF96' : 'var(--tq-emerald)' }} />
                            <span>{tab.label}</span>
                          </div>
                          <div className="tq-tabular" style={{ fontSize: '0.72rem', fontWeight: 600, color: active ? '#A7F3D0' : 'var(--tq-emerald)', marginTop: '2px', whiteSpace: 'nowrap' }}>
                            {tab.price}{unitShort}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {currentMobilePlan && (() => {
                    const activePlan = currentMobilePlan;
                    const tabIdx = currentMobilePlanIdx;
                    return (
                      <div style={{
                        borderRadius: '14px',
                        border: activePlan.popular ? '1.5px solid var(--tq-emerald)' : '1px solid var(--tq-line)',
                        background: 'var(--tq-ivory)',
                        padding: '16px'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '12px', borderBottom: '1px solid var(--tq-line)' }}>
                          <div>
                            <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--tq-emerald)' }}>
                              {activePlan.badge}
                            </div>
                            <h4 style={{ margin: '2px 0 0', fontSize: '1.1rem', fontWeight: 700 }}>
                              {activePlan.label}
                            </h4>
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <div className="tq-tabular" style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                              {activePlan.price}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--tq-muted)' }}>
                              {unitLong}
                            </div>
                          </div>
                        </div>

                        <div>
                          {comparisonRows.map((row, idx) => {
                            const val = row.values[tabIdx];
                            return (
                              <div
                                key={idx}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '12px',
                                  padding: '9px 0',
                                  borderBottom: idx === comparisonRows.length - 1 ? 'none' : '1px solid var(--tq-line)',
                                  fontSize: '0.8rem'
                                }}
                              >
                                <span style={{ color: 'var(--tq-ink)', fontWeight: 500 }}>{row.feature}</span>
                                <span style={{ flexShrink: 0, textAlign: 'right', fontWeight: 600 }}>
                                  {typeof val === 'boolean' ? (
                                    val ? (
                                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: 'var(--tq-emerald)' }}>
                                        <Check size={14} /> Included
                                      </span>
                                    ) : (
                                      <span style={{ color: '#9CA3AF' }}><Minus size={14} /></span>
                                    )
                                  ) : (
                                    <span style={{ color: 'var(--tq-emerald)' }}>{val}</span>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          className={`tq-btn ${activePlan.popular ? 'tq-btn-emerald' : 'tq-btn-forest'}`}
                          onClick={() => handleSelectPlanCTA(activePlan.key)}
                          style={{ width: '100%', marginTop: '14px' }}
                        >
                          <span>Select {activePlan.label} ({activePlan.price}{unitShort})</span>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {/* Desktop table (>= 768px) */}
                <div className="tq-compare-table-scroll" style={{ marginTop: '16px' }}>
                  <table className="tq-compare-table">
                    <thead>
                      <tr>
                        <th style={{ width: featColWidth }}>Feature</th>
                        {planTabs.map((tab) => (
                          <th
                            key={tab.key}
                            style={{
                              width: planColWidth,
                              textAlign: 'center',
                              color: tab.popular ? 'var(--tq-emerald)' : undefined,
                              background: tab.popular ? '#EDF7F3' : undefined
                            }}
                          >
                            <div>{tab.label}</div>
                            <div className="tq-tabular" style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--tq-muted)', marginTop: '2px' }}>
                              {tab.price}{unitShort}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {comparisonRows.map((row, idx) => (
                        <tr key={idx}>
                          <td style={{ fontWeight: 600, color: 'var(--tq-ink)' }}>{row.feature}</td>
                          {row.values.map((val, cIdx) => {
                            const isPop = planTabs[cIdx]?.popular;
                            return (
                              <td
                                key={planTabs[cIdx]?.key || cIdx}
                                style={{
                                  textAlign: 'center',
                                  background: isPop ? 'rgba(14, 107, 75, 0.03)' : undefined
                                }}
                              >
                                {typeof val === 'boolean' ? (
                                  val ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--tq-emerald)' }}>
                                      <Check size={16} strokeWidth={2.5} />
                                    </span>
                                  ) : (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#B5BCB8' }}>
                                      <Minus size={14} />
                                    </span>
                                  )
                                ) : (
                                  <span style={{ fontWeight: 600, color: cIdx > 0 ? 'var(--tq-emerald)' : 'var(--tq-ink)' }}>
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
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
