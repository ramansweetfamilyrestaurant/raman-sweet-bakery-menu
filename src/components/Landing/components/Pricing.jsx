import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  ArrowRight,
  Sparkles,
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
      name: 'Basic Starter Plan',
      price: 499,
      original_price: 999,
      discountTag: '50% OFF',
      badge: 'Basic',
      description: 'Ideal for small cafes, sweet shops & bakeries starting digital QR menus.',
      features: [
        'Digital QR Menu & Luxury Themes',
        'Capacity: Up to 20 Dining Tables',
        'Admin Dashboard & QR Standee Generator',
        'Smart Google Reviews Collector',
        'Up to 3 Combo Deals',
        'Multi-Language (English + Hindi)'
      ],
      popular: false
    },
    {
      key: 'pro',
      industry: 'restaurant',
      name: 'Pro Luxury Plan',
      price: 999,
      original_price: 1999,
      discountTag: '50% OFF',
      badge: 'Pro Choice',
      description: 'Best for growing restaurants, cafes & diners looking to boost orders.',
      features: [
        'Everything in Basic Plan',
        'Capacity: Up to 100 Dining Tables',
        'Smart AI Google Reviews Booster',
        'WhatsApp Order Confirmations',
        'GST Invoicing & Tax Management',
        'Thermal Printing KOT (USB/Bluetooth)'
      ],
      popular: true
    },
    {
      key: 'enterprise',
      industry: 'restaurant',
      name: 'Enterprise VIP Plan',
      price: 1999,
      original_price: 3999,
      discountTag: '50% OFF',
      badge: 'Enterprise',
      description: 'Multi-outlet restaurant operations with live kitchen display, direct table QR ordering & sirens.',
      features: [
        'Everything in Pro Plan',
        'Capacity: Unlimited Dining Tables',
        'Direct Customer Table QR Ordering',
        'Live Kitchen Display Screen (KDS)',
        'Dual Thermal Printers (Kitchen + Counter)',
        'Live Interactive Table Floor Layout'
      ],
      popular: false
    },
    {
      key: 'hotel_basic',
      industry: 'hotel',
      name: 'Hotel Basic (Room Directory)',
      price: 999,
      original_price: 1999,
      discountTag: '50% OFF',
      badge: 'Basic',
      description: 'In-Room digital menu viewing & hotel amenity service showcase.',
      features: [
        'In-Room Digital QR Menu & Stay Info (Wi-Fi, Check-in/out)',
        'Capacity: Up to 20 Guest Rooms',
        'Hotel Amenities, Laundry & Room Service Info',
        'Multi-Language Guest Support (EN + HI)',
        'Google Reviews & Guest Feedback'
      ],
      popular: false
    },
    {
      key: 'hotel_pro',
      industry: 'hotel',
      name: 'Hotel Pro (In-Room QR Dining)',
      price: 1999,
      original_price: 3499,
      discountTag: '43% OFF',
      badge: 'Most Popular',
      description: 'Direct in-room guest ordering with room billing & kitchen dispatch.',
      features: [
        'Everything in Hotel Basic',
        'Capacity: Up to 60 Guest Rooms',
        'Direct In-Room Ordering & Scheduled Delivery',
        'Hotel Staff Web App (Room Service & Housekeeping)',
        'Charge to Room (Stay Bill) & 1-Click Check-Out Receipt',
        'Kitchen & Service Thermal Printing'
      ],
      popular: true
    },
    {
      key: 'hotel_enterprise',
      industry: 'hotel',
      name: 'Hotel Enterprise (Resort & Dining)',
      price: 3499,
      original_price: 5999,
      discountTag: '42% OFF',
      badge: 'Resort Suite',
      description: 'Full luxury hotel, resort, poolside & multi-restaurant suite.',
      features: [
        'Everything in Hotel Pro',
        'Capacity: Unlimited Guest Rooms & Villas',
        'PIN Staff App (Single-Device Lock + 1-Click Logout)',
        'Kitchen Display System (KDS)',
        'Dual / Multi-Department Printer Routing',
        'Priority VIP Hospitality Manager'
      ],
      popular: false
    },
    {
      key: 'cinema_basic',
      industry: 'cinema',
      name: 'Cinema Basic (Digital Canteen)',
      price: 1499,
      original_price: 2499,
      discountTag: '40% OFF',
      badge: 'Basic',
      description: 'Fast digital concessions counter QR menu for theatres.',
      features: [
        'Concessions & Canteen QR Menu',
        'Capacity: 1 Audi Screen · Up to 200 Seats',
        'Snacks, Popcorn & Beverages Showcase',
        'Fast Counter Pickup QR Code',
        'Daily Concessions Sales Reports'
      ],
      popular: false
    },
    {
      key: 'cinema_pro',
      industry: 'cinema',
      name: 'Cinema Pro (In-Seat Ordering)',
      price: 2999,
      original_price: 4999,
      discountTag: '40% OFF',
      badge: 'Multiplex Choice',
      description: 'Direct in-seat delivery ordering with audi & row seat mapping.',
      features: [
        'Everything in Cinema Basic',
        'Capacity: Up to 3 Audi Screens · 800 Seats',
        'In-Seat Ordering (4-Digit Delivery Code)',
        'Cinema Runner Web App (Row-Wise + Double-Claim Lock)',
        'Live Kitchen / Concessions KDS Display',
        'Auto-Fire Interval Rush Management'
      ],
      popular: true
    },
    {
      key: 'cinema_enterprise',
      industry: 'cinema',
      name: 'Cinema Enterprise (Multiplex Chain)',
      price: 4999,
      original_price: 7999,
      discountTag: '38% OFF',
      badge: 'Multiplex Suite',
      description: 'Unlimited auditoriums, concession stands, and VIP recliner dining.',
      features: [
        'Everything in Cinema Pro',
        'Capacity: Unlimited Screens & Seats',
        'PIN Runner App (Single-Device Lock + Not-at-Seat Alert)',
        'VIP Luxury Lounge & Recliner Service',
        'Dual / Multi-Counter Dispatch Printers',
        'Priority Cinema Operations Support'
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
    const origNum = p.original_price ? Number(p.original_price) : (priceNum > 0 ? Math.round(priceNum * 2) - 1 : 0);
    const discountPct = (origNum > priceNum && origNum > 0) ? Math.round(((origNum - priceNum) / origNum) * 100) : 0;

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
          ? `Capacity: Up to ${p.max_rooms} Guest Rooms`
          : 'Capacity: Unlimited Guest Rooms & Suites'
      );
      featuresList.push('In-Room Digital QR Directory & Room Service Menu');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} Menu & Amenity Items`
          : 'Unlimited Menu Items & Amenities Catalog'
      );
      if (p.direct_ordering_enabled) {
        featuresList.push('In-Room Guest QR Ordering & Room Delivery');
        featuresList.push('Room Service Call & Butler Notification');
        featuresList.push('Room, Suite & Floor Layout Manager');
      }
      if (p.ai_review_enabled || p.google_reviews_enabled) {
        featuresList.push('TripAdvisor & Google Reviews AI Booster');
      }
      if (p.kds_enabled) {
        featuresList.push('Kitchen & Room Service Live KDS Screen');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual Routing Printers (Kitchen + Front Desk)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Thermal Printing (USB/Bluetooth Room KOT)');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp Guest Room Order Confirmations');
      }
      if (p.multi_language_enabled) {
        featuresList.push('Multi-Language International Guest Support');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('Hotel Room Bill GST & Tax Folio Invoicing');
      }
      featuresList.push(
        p.key === 'hotel_enterprise' || p.key?.includes('enterprise')
          ? 'Priority VIP Hospitality Account Manager'
          : 'Priority Phone & WhatsApp Support'
      );
    } else if (isCinema) {
      if (p.max_screens !== undefined && p.max_screens !== null && Number(p.max_screens) < 9999) {
        const seatsLabel = (p.max_seats !== undefined && p.max_seats !== null && Number(p.max_seats) < 9999)
          ? `Up to ${p.max_seats} Seats`
          : 'Unlimited Seats';
        featuresList.push(`Capacity: ${p.max_screens} Audi Screen${Number(p.max_screens) > 1 ? 's' : ''} · ${seatsLabel}`);
      } else {
        featuresList.push('Capacity: Unlimited Screens & Multiplex Auditoriums');
      }
      featuresList.push('Concessions, Popcorn & Canteen Digital QR Menu');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} F&B Items Catalog`
          : 'Unlimited Concessions Items Catalog'
      );
      if (p.direct_ordering_enabled) {
        featuresList.push('In-Seat Direct Delivery (Audi, Row & Seat QR)');
        featuresList.push('Interval & Intermission Rush Fast Dispatch');
        featuresList.push('Interactive Audi & Row Seat Layout Matrix');
      }
      if (p.kds_enabled) {
        featuresList.push('Live Concessions KDS Display Screen');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual Fast Dispatch Printers (Kitchen + Runner)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Rapid Thermal KOT Receipt Printing');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp Order Ticket & Seat Updates');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('GST F&B Invoicing & Tax Bills');
      }
      featuresList.push(
        p.max_combos !== undefined && p.max_combos !== null && Number(p.max_combos) < 9999
          ? `Popcorn & Beverage Combos (Up to ${p.max_combos})`
          : 'Popcorn & Beverage Combos (Unlimited)'
      );
      featuresList.push(
        p.key === 'cinema_enterprise' || p.key?.includes('enterprise')
          ? 'Priority VIP Multiplex Operations Support'
          : 'Priority Phone & WhatsApp Support'
      );
    } else {
      featuresList.push(
        p.max_tables !== undefined && p.max_tables !== null && Number(p.max_tables) < 9999
          ? `Capacity: Up to ${p.max_tables} Dine-In Tables`
          : 'Capacity: Unlimited Dining Tables'
      );
      featuresList.push('Digital QR Menus, Catalogs & Luxury Themes');
      featuresList.push(
        p.max_dishes !== undefined && p.max_dishes !== null && Number(p.max_dishes) < 9999
          ? `Up to ${p.max_dishes} Items Catalog`
          : 'Unlimited Items & Categories'
      );
      featuresList.push('Admin Dashboard & QR Standee Generator');
      if (p.ai_review_enabled || p.google_reviews_enabled) {
        featuresList.push('Smart AI Google Reviews Booster');
      }
      if (p.direct_ordering_enabled) {
        featuresList.push('Direct Customer Table QR Ordering');
        featuresList.push('Live Dispatch Siren & Order Tickets');
        featuresList.push('Live Interactive Table Floor Layout');
      }
      if (p.kds_enabled) {
        featuresList.push('Live Kitchen Display Screen (KDS)');
      }
      if (p.dual_printer_enabled) {
        featuresList.push('Dual Thermal Printers (Kitchen + Counter)');
      } else if (p.bluetooth_kot_enabled) {
        featuresList.push('Thermal Printing (USB/Bluetooth KOT)');
      }
      if (p.whatsapp_enabled || p.whatsapp_ordering_enabled) {
        featuresList.push('WhatsApp Order Confirmations');
      }
      if (p.gst_invoice_enabled) {
        featuresList.push('GST Invoice & Tax Management');
      }
      if (p.multi_language_enabled) {
        featuresList.push('Multi-Language (English + Hindi)');
      }
      featuresList.push(
        p.max_combos !== undefined && p.max_combos !== null && Number(p.max_combos) < 9999
          ? `Up to ${p.max_combos} Combo Deals`
          : 'Unlimited Thali & Combo Deals'
      );
      featuresList.push(
        p.key === 'enterprise' || p.key?.includes('enterprise')
          ? 'Priority VIP Account Manager'
          : 'Priority Phone & WhatsApp Support'
      );
    }

    let defaultBadge = 'Basic';
    if (isPopular) {
      defaultBadge = isHotel ? 'Most Popular' : (isCinema ? 'Multiplex Choice' : 'Pro Choice');
    } else if (p.key?.includes('enterprise')) {
      defaultBadge = isHotel ? 'Resort Suite' : (isCinema ? 'Multiplex Suite' : 'Enterprise');
    }

    let defaultDesc = 'Full-featured digital QR menu & instant ordering system.';
    if (isHotel) {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Full luxury hotel, resort, poolside & multi-restaurant suite.'
        : (isPopular ? 'Direct in-room guest ordering with room billing & kitchen dispatch.' : 'In-Room digital menu viewing & hotel amenity service showcase.');
    } else if (isCinema) {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Unlimited auditoriums, concession stands, and VIP recliner dining.'
        : (isPopular ? 'Direct in-seat delivery ordering with audi & row seat mapping.' : 'Fast digital concessions counter QR menu for theatres.');
    } else {
      defaultDesc = p.key?.includes('enterprise')
        ? 'Multi-outlet restaurant operations with live kitchen display, direct table QR ordering & sirens.'
        : (isPopular ? 'Best for growing restaurants, cafes & diners looking to boost orders.' : 'Ideal for small cafes, sweet shops & bakeries starting digital QR menus.');
    }

    const BadgeIcon = isPopular ? Crown : (idx === 0 ? Zap : Rocket);

    return {
      key: p.key,
      name: p.name,
      price: priceNum,
      original_price: origNum > priceNum ? origNum : null,
      discountTag: discountPct > 0 ? `${discountPct}% OFF` : null,
      badge: p.badge || defaultBadge,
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
    <section id="pricing" className="tq-section tq-section-alt">
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head" style={{ marginBottom: '28px' }}>
            <span className="tq-eyebrow">
              <Sparkles size={13} /> Transparent Pricing
            </span>
            <h2 className="tq-h2">
              Honest plans for every{' '}
              <span className="tq-serif-italic" style={{ color: 'var(--tq-emerald-deep)' }}>venue scale.</span>
            </h2>
            <p className="tq-lead">
              {billingCycle === 'yearly'
                ? <>One-time annual payment (<strong>2 Months Free</strong>) · No auto-debit mandate required · Instant activation.</>
                : <>Monthly plans include a <strong>{trialDays}-Day Free Trial</strong>. AutoPay mandate setup required · Cancel anytime before billing.</>}
            </p>
          </div>
        </Reveal>

        <div className="tq-pricing-controls">
          <div className="tq-segmented tq-segmented-light" role="tablist" aria-label="Select business vertical">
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
                    <motion.span
                      layoutId="pricing-industry-pill"
                      className="tq-seg-pill"
                      transition={LUXURY_SPRING}
                    />
                  )}
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="tq-segmented tq-segmented-light" role="group" aria-label="Select billing cycle">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`tq-seg-btn ${billingCycle === 'monthly' ? 'active' : ''}`}
            >
              {billingCycle === 'monthly' && (
                <motion.span
                  layoutId="pricing-cycle-pill"
                  className="tq-seg-pill"
                  transition={LUXURY_SPRING}
                />
              )}
              <span>Monthly</span>
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`tq-seg-btn ${billingCycle === 'yearly' ? 'active' : ''}`}
            >
              {billingCycle === 'yearly' && (
                <motion.span
                  layoutId="pricing-cycle-pill"
                  className="tq-seg-pill"
                  transition={LUXURY_SPRING}
                />
              )}
              <span>Yearly</span>
              <span style={{
                padding: '2px 7px',
                borderRadius: '999px',
                fontSize: '0.64rem',
                fontWeight: 800,
                letterSpacing: '0.04em',
                background: billingCycle === 'yearly' ? 'rgba(200, 164, 93, 0.25)' : 'rgba(14, 107, 75, 0.12)',
                color: billingCycle === 'yearly' ? '#F3DCA5' : 'var(--tq-emerald-deep)'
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
              <motion.div
                key={plan.key || `plan-${index}`}
                layout
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.38, delay: index * 0.04 }}
                className={`tq-price-card ${plan.popular ? 'featured' : ''}`}
              >
                <div>
                  <div className="tq-price-badge">
                    <BadgeIcon size={12} />
                    <span>{plan.badge}</span>
                  </div>

                  <h3 style={{
                    margin: '0 0 6px',
                    fontSize: '1.18rem',
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                    color: plan.popular ? '#FAF8F3' : 'var(--tq-ink)'
                  }}>
                    {plan.name}
                  </h3>
                  <p style={{
                    margin: '0 0 18px',
                    fontSize: '0.86rem',
                    lineHeight: 1.5,
                    color: plan.popular ? 'var(--tq-muted-light)' : 'var(--tq-muted)'
                  }}>
                    {plan.description}
                  </p>

                  <div style={{ paddingBottom: '18px', borderBottom: plan.popular ? '1px solid rgba(255,255,255,0.10)' : '1px solid var(--tq-line)' }}>
                    {billingCycle === 'yearly' ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                        <span className="tq-tabular" style={{
                          fontSize: '0.86rem',
                          color: plan.popular ? '#8BA096' : 'var(--tq-muted)',
                          textDecoration: 'line-through'
                        }}>
                          ₹{formatCurrency(Number(plan.price) * 12)}
                        </span>
                        <span style={{
                          background: plan.popular ? 'rgba(16,185,129,0.18)' : 'rgba(14,107,75,0.10)',
                          color: plan.popular ? '#6EE7B7' : 'var(--tq-emerald-deep)',
                          fontSize: '0.66rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '999px'
                        }}>
                          SAVE ₹{formatCurrency(Number(plan.price) * 2)}
                        </span>
                      </div>
                    ) : plan.original_price ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                        <span className="tq-tabular" style={{
                          fontSize: '0.86rem',
                          color: plan.popular ? '#8BA096' : 'var(--tq-muted)',
                          textDecoration: 'line-through'
                        }}>
                          ₹{formatCurrency(plan.original_price)}
                        </span>
                        {plan.discountTag && (
                          <span style={{
                            background: plan.popular ? 'rgba(200,164,93,0.20)' : 'rgba(143,109,46,0.12)',
                            color: plan.popular ? '#EED69E' : 'var(--tq-champagne-deep)',
                            fontSize: '0.66rem',
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: '999px'
                          }}>
                            {plan.discountTag}
                          </span>
                        )}
                      </div>
                    ) : null}

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                      <span className="tq-price-amount" style={{ color: plan.popular ? '#FAF8F3' : 'var(--tq-obsidian)' }}>
                        ₹{formatCurrency(displayPrice)}
                      </span>
                      <span style={{ fontSize: '0.86rem', color: plan.popular ? '#9EB0A8' : 'var(--tq-muted)', fontWeight: 600 }}>
                        {billingCycle === 'yearly' ? '/year' : '/month'}
                      </span>
                    </div>
                  </div>

                  <ul className="tq-price-list">
                    {visibleFeatures.map((feat, fIdx) => (
                      <li key={fIdx} className="tq-price-item">
                        <Check
                          size={15}
                          style={{
                            flexShrink: 0,
                            marginTop: '2px',
                            color: plan.popular ? '#E8CF96' : 'var(--tq-emerald-deep)'
                          }}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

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
                        color: plan.popular ? '#E8CF96' : 'var(--tq-emerald-deep)',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: '2px 0 18px',
                        fontFamily: 'inherit'
                      }}
                    >
                      {isExpanded ? (
                        <>Hide Extra Features <ChevronUp size={14} /></>
                      ) : (
                        <>+ {plan.features.length - 5} More Features <ChevronDown size={14} /></>
                      )}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`tq-btn ${plan.popular ? 'tq-btn-champagne' : 'tq-btn-obsidian'}`}
                  onClick={() => {
                    try { sessionStorage.setItem('selected_billing_cycle', billingCycle); } catch {}
                    onSelectPlan?.(plan.key);
                  }}
                  style={{ width: '100%' }}
                >
                  <span>{billingCycle === 'yearly' ? 'Get Yearly Plan (2 Mo Free)' : `Start ${trialDays}-Day Free Trial`}</span>
                  <ArrowRight size={15} />
                </button>
              </motion.div>
            );
          })}
        </div>

        <Reveal delay={0.08}>
          <div className="tq-custom-strip">
            <div style={{ maxWidth: '580px' }}>
              <div style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--tq-champagne-deep)',
                marginBottom: '4px'
              }}>
                Custom Hospitality Suite
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 800, color: 'var(--tq-ink)' }}>
                Need a tailored plan for your venue?
              </h3>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--tq-muted)', lineHeight: 1.55 }}>
                Pick only the modules you need (KDS, Waiter App, Dual Printer, Custom Domain, White-Label) with custom limits &amp; dedicated onboarding.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                onClick={handleCustomWhatsApp}
                className="tq-btn tq-btn-obsidian"
              >
                <MessageCircle size={15} />
                <span>Contact on WhatsApp</span>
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
                <span>Send Enquiry</span>
                <ArrowRight size={15} />
              </a>
            </div>
          </div>

          <div style={{
            marginTop: '14px',
            borderRadius: '16px',
            border: '1px solid var(--tq-line)',
            background: 'var(--tq-surface)',
            padding: '15px 22px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            fontSize: '0.83rem',
            color: 'var(--tq-muted)'
          }}>
            <div>
              <strong style={{ color: 'var(--tq-ink)' }}>Transparent Billing:</strong>{' '}
              {billingCycle === 'yearly'
                ? <>Yearly plans are a <strong style={{ color: 'var(--tq-ink)' }}>one-time annual payment via Cashfree</strong> (2 months free, no auto-debit).</>
                : <>Monthly plans include a <strong style={{ color: 'var(--tq-ink)' }}>{trialDays}-day free trial</strong> via <strong style={{ color: 'var(--tq-ink)' }}>Cashfree UPI AutoPay</strong>.</>}
            </div>
            <div>
              <strong style={{ color: 'var(--tq-ink)' }}>Customer Food Orders:</strong> Settled directly to your own <strong style={{ color: 'var(--tq-ink)' }}>PhonePe Merchant</strong> gateway or UPI ID (0% order commission).
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
