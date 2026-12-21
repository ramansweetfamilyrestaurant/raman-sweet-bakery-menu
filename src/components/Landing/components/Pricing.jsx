import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  ArrowRight,
  MessageCircle,
  Utensils,
  Building2,
  Film,
  Crown,
  Zap,
  Rocket,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { Reveal, LUXURY_SPRING } from './motionPrimitives';

const INDUSTRY_TABS = [
  { id: 'restaurant', label: 'Restaurants & Cafes', icon: Utensils },
  { id: 'hotel', label: 'Hotels & Resorts', icon: Building2 },
  { id: 'cinema', label: 'Cinemas & Multiplex', icon: Film }
];

const cleanBadgeText = (rawBadge, fallback) => {
  const stripped = String(rawBadge || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]/gu, '')
    .trim();
  return stripped || fallback;
};

export default function Pricing({
  publicPlans = [],
  trialDays = 16,
  selectedIndustry: propIndustry,
  setSelectedIndustry: propSetIndustry,
  billingCycle: propBillingCycle,
  setBillingCycle: propSetBillingCycle,
  onSelectPlan
}) {
  const [localIndustry, setLocalIndustry] = useState('restaurant');
  const selectedIndustry = propIndustry || localIndustry;
  const setSelectedIndustry = propSetIndustry || setLocalIndustry;
  const [showMoreMap, setShowMoreMap] = useState({});
  const [localBillingCycle, setLocalBillingCycle] = useState('monthly');
  const billingCycle = propBillingCycle || localBillingCycle;
  const setBillingCycle = propSetBillingCycle || setLocalBillingCycle;
  const [supportPhone, setSupportPhone] = useState('');

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data?.support_whatsapp) setSupportPhone(data.support_whatsapp);
      })
      .catch(() => {});
  }, []);

  const toggleShowMore = (key) => {
    setShowMoreMap(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const formatCurrency = (val) => {
    const num = Number(val);
    if (isNaN(num)) return val;
    return num.toLocaleString('en-IN');
  };

  const defaultPlans = [
    {
      key: 'basic',
      industry: 'restaurant',
      name: 'Starter',
      price: 499,
      badge: 'Basic',
      description: 'Ideal for cafes, sweet shops & bakeries starting digital QR menus.',
      features: [
        'Digital QR menu & custom themes',
        'Up to 20 dining tables',
        'Print-ready QR table standees',
        'Google Reviews booster',
        'Up to 3 combo deals',
        'English + Hindi menu switching'
      ],
      popular: false
    },
    {
      key: 'pro',
      industry: 'restaurant',
      name: 'Pro',
      price: 999,
      badge: 'Most Popular',
      description: 'For growing restaurants & diners boosting speed and repeat orders.',
      features: [
        'Everything in Starter',
        'Up to 100 dining tables',
        'Smart AI Google Reviews booster',
        'WhatsApp order confirmations',
        'GST invoicing & tax bills',
        'Thermal KOT printing (USB/Bluetooth)'
      ],
      popular: true
    },
    {
      key: 'enterprise',
      industry: 'restaurant',
      name: 'Enterprise',
      price: 1999,
      badge: 'Full Suite',
      description: 'Full dine-in automation with live kitchen display, floor map & dual printers.',
      features: [
        'Everything in Pro',
        'Unlimited dining tables',
        'Direct customer table ordering',
        'Live Kitchen Display Screen (KDS)',
        'Dual thermal printers (Kitchen + Counter)',
        'Interactive table floor layout'
      ],
      popular: false
    },
    {
      key: 'hotel_basic',
      industry: 'hotel',
      name: 'Hotel Starter',
      price: 999,
      badge: 'Basic',
      description: 'In-room digital menu viewing & hotel amenity showcase.',
      features: [
        'In-room QR menu & stay info (Wi-Fi, Check-in/out)',
        'Up to 20 guest rooms',
        'Laundry & amenity requests',
        'English + Hindi guest support',
        'Google Reviews & guest feedback'
      ],
      popular: false
    },
    {
      key: 'hotel_pro',
      industry: 'hotel',
      name: 'Hotel Pro',
      price: 1999,
      badge: 'Most Popular',
      description: 'Direct in-room guest ordering with stay billing & kitchen dispatch.',
      features: [
        'Everything in Hotel Starter',
        'Up to 60 guest rooms',
        'Direct in-room ordering & scheduled delivery',
        'Hotel Staff web app (Room Service & Housekeeping)',
        'Charge to Room (Stay Bill) & check-out receipt',
        'Kitchen & service thermal printing'
      ],
      popular: true
    },
    {
      key: 'hotel_enterprise',
      industry: 'hotel',
      name: 'Resort Suite',
      price: 3499,
      badge: 'Resort Suite',
      description: 'Unlimited rooms, villas, poolside & multi-restaurant operations.',
      features: [
        'Everything in Hotel Pro',
        'Unlimited guest rooms & villas',
        'PIN staff app with single-device lock',
        'Live Kitchen Display System (KDS)',
        'Dual printer routing (Kitchen + Front Desk)',
        'Priority hospitality manager'
      ],
      popular: false
    },
    {
      key: 'cinema_basic',
      industry: 'cinema',
      name: 'Cinema Starter',
      price: 1499,
      badge: 'Basic',
      description: 'Fast concessions counter QR menu for theatres.',
      features: [
        'Concessions & canteen QR menu',
        '1 Audi screen · Up to 200 seats',
        'Snacks, popcorn & beverage catalog',
        'Fast counter pickup QR code',
        'Daily concessions sales reports'
      ],
      popular: false
    },
    {
      key: 'cinema_pro',
      industry: 'cinema',
      name: 'Cinema Pro',
      price: 2999,
      badge: 'Most Popular',
      description: 'Direct in-seat delivery ordering with audi & row seat mapping.',
      features: [
        'Everything in Cinema Starter',
        'Up to 3 Audi screens · 800 seats',
        'In-seat ordering with 4-digit delivery code',
        'Cinema Runner web app',
        'Live concessions KDS display',
        'Interval rush batching'
      ],
      popular: true
    },
    {
      key: 'cinema_enterprise',
      industry: 'cinema',
      name: 'Multiplex Suite',
      price: 4999,
      badge: 'Multiplex Suite',
      description: 'Unlimited auditoriums, concession stands, and VIP recliner dining.',
      features: [
        'Everything in Cinema Pro',
        'Unlimited screens & seats',
        'PIN runner app with single-device lock',
        'VIP lounge & recliner service',
        'Dual counter dispatch printers',
        'Priority multiplex support'
      ],
      popular: false
    }
  ];

  const rawCatalog = (publicPlans && publicPlans.length > 0) ? publicPlans : defaultPlans;
  const filteredCatalog = rawCatalog.filter(p => {
    const ind = (p.industry || 'restaurant').toLowerCase();
    const key = (p.key || '').toLowerCase();
    return ind === selectedIndustry || key.startsWith(`${selectedIndustry}_`);
  });
  const fallbackVerticalPlans = defaultPlans.filter(p => (p.industry || 'restaurant') === selectedIndustry || p.key.startsWith(`${selectedIndustry}_`));
  const plansForDisplay = filteredCatalog.length > 0 ? filteredCatalog : (fallbackVerticalPlans.length > 0 ? fallbackVerticalPlans : defaultPlans.filter(p => ['basic', 'pro', 'enterprise'].includes(p.key)));

  const plansToRender = plansForDisplay.map((p, idx) => {
    const priceNum = Number(p.price) || 0;
    const ind = (p.industry || selectedIndustry || 'restaurant').toLowerCase();
    const isHotel = ind === 'hotel' || (p.key && p.key.startsWith('hotel_'));
    const isCinema = ind === 'cinema' || (p.key && p.key.startsWith('cinema_'));

    const isPopular = p.popular === true || p.popular === 1 || p.popular === '1' ||
      p.key === 'pro' || p.key === 'hotel_pro' || p.key === 'cinema_pro';

    let featuresList = [];
    if (Array.isArray(p.features) && p.features.length > 0) {
      featuresList = [...p.features];
    } else if (isHotel) {
      featuresList.push(
        p.max_rooms !== undefined && p.max_rooms !== null && Number(p.max_rooms) < 9999
          ? `Up to ${p.max_rooms} guest rooms`
          : 'Unlimited guest rooms & suites'
      );
      featuresList.push('In-room QR menu & room service directory');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} menu & amenity items`
          : 'Unlimited menu & amenity items'
      );
      if (p.direct_ordering_enabled) {
        featuresList.push('Direct in-room ordering & room delivery');
        featuresList.push('Room service & housekeeping alerts');
      }
      if (p.ai_review_enabled || p.google_reviews_enabled) {
        featuresList.push('Google & TripAdvisor reviews booster');
      }
      if (p.kds_enabled) {
        featuresList.push('Live Kitchen & Pantry KDS screen');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual printers (Kitchen + Front Desk)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Thermal printing (USB / Bluetooth KOT)');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp guest order updates');
      }
      if (p.multi_language_enabled) {
        featuresList.push('English + Hindi guest menu');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('Room folio & GST tax invoicing');
      }
    } else if (isCinema) {
      if (p.max_screens !== undefined && p.max_screens !== null && Number(p.max_screens) < 9999) {
        const seatsLabel = (p.max_seats !== undefined && p.max_seats !== null && Number(p.max_seats) < 9999)
          ? `up to ${p.max_seats} seats`
          : 'unlimited seats';
        featuresList.push(`${p.max_screens} audi screen${Number(p.max_screens) > 1 ? 's' : ''} · ${seatsLabel}`);
      } else {
        featuresList.push('Unlimited screens & auditoriums');
      }
      featuresList.push('Concessions & canteen digital QR menu');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} snack & beverage items`
          : 'Unlimited concessions catalog'
      );
      if (p.direct_ordering_enabled) {
        featuresList.push('In-seat delivery (Audi, Row & Seat QR)');
        featuresList.push('Interval rush order batching');
      }
      if (p.kds_enabled) {
        featuresList.push('Live concessions KDS screen');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual printers (Kitchen + Runner)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Thermal KOT receipt printing');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp order & seat updates');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('GST F&B invoicing');
      }
    } else {
      featuresList.push(
        p.max_tables !== undefined && p.max_tables !== null && Number(p.max_tables) < 9999
          ? `Up to ${p.max_tables} dining tables`
          : 'Unlimited dining tables'
      );
      featuresList.push('Digital QR menu & print standees');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} menu items`
          : 'Unlimited items & categories'
      );
      if (p.ai_review_enabled || p.google_reviews_enabled) {
        featuresList.push('Smart Google Reviews booster');
      }
      if (p.direct_ordering_enabled) {
        featuresList.push('Direct customer table QR ordering');
        featuresList.push('Interactive table floor map');
      }
      if (p.kds_enabled) {
        featuresList.push('Live Kitchen Display Screen (KDS)');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual thermal printers (Kitchen + Counter)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Thermal KOT printing (USB / Bluetooth)');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp order confirmations');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('GST invoicing & tax bills');
      }
      if (p.multi_language_enabled) {
        featuresList.push('English + Hindi bilingual menu');
      }
      featuresList.push(
        p.max_combos !== undefined && p.max_combos !== null && Number(p.max_combos) < 9999
          ? `Up to ${p.max_combos} combo deals`
          : 'Unlimited thali & combo deals'
      );
    }

    const fallbackBadge = isPopular ? 'Most Popular' : (p.key?.includes('enterprise') ? 'Full Suite' : 'Starter');
    const badgeLabel = cleanBadgeText(p.badge, fallbackBadge);

    let defaultDesc = 'Full digital QR menu and ordering workspace.';
    if (isHotel) {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Unlimited rooms, villas, and multi-restaurant operations.'
        : (isPopular ? 'Direct in-room ordering with stay billing and kitchen dispatch.' : 'In-room digital menu viewing and hotel service showcase.');
    } else if (isCinema) {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Unlimited auditoriums, concessions, and VIP lounge service.'
        : (isPopular ? 'Direct in-seat ordering with audi & row seat delivery.' : 'Fast concessions counter QR menu for theatres.');
    } else {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Multi-outlet operations with live kitchen display and direct table ordering.'
        : (isPopular ? 'For growing restaurants & cafes boosting table speed.' : 'Ideal for cafes, sweet shops & bakeries starting QR menus.');
    }

    const BadgeIcon = isPopular ? Crown : (idx === 0 ? Zap : Rocket);

    return {
      key: p.key,
      name: p.name,
      price: priceNum,
      badge: badgeLabel,
      BadgeIcon,
      description: p.description || defaultDesc,
      features: featuresList,
      popular: isPopular
    };
  });

  const handleCustomWhatsApp = () => {
    const cleanPhone = String(supportPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 10) {
      window.history.pushState({}, '', '/contact');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const msg = encodeURIComponent(`Hi TouchQR Team, I need a custom plan (${selectedIndustry}) with specific features for my business.`);
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <section id="pricing" className="tq-section">
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head" style={{ marginBottom: '26px' }}>
            <span className="tq-pill-badge">Transparent Pricing</span>
            <h2 className="tq-h2">Flat pricing per venue — not per table or room.</h2>
            <p className="tq-lead">
              {billingCycle === 'yearly'
                ? <>Pay once a year and get <strong>2 months free</strong>. Instant activation with zero auto-debit.</>
                : <>Every monthly plan starts with a <strong>{trialDays}-day free trial</strong>. Cancel anytime before billing.</>}
            </p>
          </div>
        </Reveal>

        <div className="tq-pricing-controls">
          <div className="tq-segmented" role="tablist" aria-label="Select business vertical">
            {INDUSTRY_TABS.map(tab => {
              const Icon = tab.icon;
              const active = selectedIndustry === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedIndustry(tab.id)}
                  className={`tq-seg-btn ${active ? 'active' : ''}`}
                >
                  {active && (
                    <motion.span layoutId="pricing-industry-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                  )}
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="tq-segmented" role="group" aria-label="Select billing cycle">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`tq-seg-btn ${billingCycle === 'monthly' ? 'active' : ''}`}
            >
              {billingCycle === 'monthly' && (
                <motion.span layoutId="pricing-cycle-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
              )}
              <span>Monthly</span>
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`tq-seg-btn ${billingCycle === 'yearly' ? 'active' : ''}`}
            >
              {billingCycle === 'yearly' && (
                <motion.span layoutId="pricing-cycle-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
              )}
              <span>Yearly</span>
              <span style={{
                padding: '2px 7px',
                borderRadius: '999px',
                fontSize: '0.64rem',
                fontWeight: 700,
                background: billingCycle === 'yearly' ? 'rgba(200, 164, 93, 0.25)' : 'var(--tq-emerald-soft)',
                color: billingCycle === 'yearly' ? '#F3DCA5' : 'var(--tq-emerald)'
              }}>
                2 MO FREE
              </span>
            </button>
          </div>
        </div>

        <div className={`tq-pricing-grid${plansToRender.length >= 4 ? ' has-4' : ''}`}>
          {plansToRender.map((plan, index) => {
            const isExpanded = !!showMoreMap[plan.key];
            const visibleFeatures = isExpanded ? plan.features : plan.features.slice(0, 5);
            const hasMore = plan.features.length > 5;
            const BadgeIcon = plan.BadgeIcon;
            const displayPrice = billingCycle === 'yearly' ? Number(plan.price) * 10 : plan.price;

            return (
              <div
                key={plan.key || `plan-${index}`}
                className={`tq-price-card ${plan.popular ? 'featured' : ''}`}
              >
                <div>
                  <div className="tq-price-badge">
                    <BadgeIcon size={12} />
                    <span>{plan.badge}</span>
                  </div>

                  <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                    {plan.name}
                  </h3>
                  <p style={{ margin: '0 0 18px', fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--tq-muted)' }}>
                    {plan.description}
                  </p>

                  <div style={{ marginBottom: '16px' }}>
                    {billingCycle === 'yearly' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span className="tq-tabular" style={{ fontSize: '0.84rem', color: 'var(--tq-muted)', textDecoration: 'line-through' }}>
                          ₹{formatCurrency(Number(plan.price) * 12)}
                        </span>
                        <span style={{
                          background: 'var(--tq-emerald-soft)',
                          color: 'var(--tq-emerald)',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px'
                        }}>
                          Save ₹{formatCurrency(Number(plan.price) * 2)}
                        </span>
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                      <span className="tq-price-amount">₹{formatCurrency(displayPrice)}</span>
                      <span style={{ fontSize: '0.85rem', color: 'var(--tq-muted)', fontWeight: 500 }}>
                        {billingCycle === 'yearly' ? '/year' : '/month'}
                      </span>
                    </div>
                  </div>

                  {/* CTA placed right under price (ZaikaQR scannability) */}
                  <button
                    type="button"
                    className={`tq-btn ${plan.popular ? 'tq-btn-emerald' : 'tq-btn-forest'}`}
                    onClick={() => {
                      try { sessionStorage.setItem('selected_billing_cycle', billingCycle); } catch {}
                      onSelectPlan?.(plan.key);
                    }}
                    style={{ width: '100%' }}
                  >
                    <span>{billingCycle === 'yearly' ? 'Choose yearly plan' : `Start ${trialDays}-day free trial`}</span>
                    <ArrowRight size={15} />
                  </button>

                  <ul className="tq-price-list">
                    {visibleFeatures.map((feat, fIdx) => (
                      <li key={fIdx} className="tq-price-item">
                        <Check size={15} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--tq-emerald)' }} />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {hasMore && (
                  <button
                    type="button"
                    onClick={() => toggleShowMore(plan.key)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'none',
                      border: 'none',
                      color: 'var(--tq-emerald)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: '4px 0 0',
                      fontFamily: 'inherit',
                      alignSelf: 'flex-start'
                    }}
                  >
                    {isExpanded ? (
                      <>Show less <ChevronUp size={14} /></>
                    ) : (
                      <>+ {plan.features.length - 5} more features <ChevronDown size={14} /></>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Custom Plan Strip */}
        <div className="tq-custom-strip">
          <div style={{ maxWidth: '580px' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
              Running a multi-outlet chain or need custom features?
            </h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--tq-muted)' }}>
              Pick only the modules and table/room limits you need — with dedicated onboarding support.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button type="button" onClick={handleCustomWhatsApp} className="tq-btn tq-btn-forest">
              <MessageCircle size={15} />
              <span>Chat on WhatsApp</span>
            </button>
            <a
              href="/contact"
              className="tq-btn tq-btn-ghost"
              onClick={(e) => {
                e.preventDefault();
                window.history.pushState({}, '', '/contact');
                window.dispatchEvent(new PopStateEvent('popstate'));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span>Send enquiry</span>
              <ArrowRight size={15} />
            </a>
          </div>
        </div>

        <p style={{ margin: '14px 4px 0', fontSize: '0.8rem', color: 'var(--tq-muted)', textAlign: 'center' }}>
          {billingCycle === 'yearly'
            ? 'Yearly plans are a one-time Cashfree payment (no auto-debit). Food payments go directly to your PhonePe or UPI with 0% commission.'
            : `Monthly plans include a ${trialDays}-day free trial via Cashfree UPI AutoPay. Food payments go directly to your PhonePe or UPI with 0% commission.`}
        </p>
      </div>
    </section>
  );
}
