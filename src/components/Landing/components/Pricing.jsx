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
  ChevronUp,
  Sparkles
} from 'lucide-react';
import { Reveal, LUXURY_SPRING, AnimatedNumber } from './motionPrimitives';

const getIndustryValueHint = (industry, index, isPopular, perDay, isHi) => {
  const tier = index === 0 ? 0 : index === 1 || (isPopular && index < 2) ? 1 : index === 2 ? 2 : 3;
  const table = {
    restaurant: [
      { en: `Just ₹${perDay}/day · Less than 1 chai`, hi: `सिर्फ ₹${perDay}/दिन · 1 चाय से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 coffee`, hi: `सिर्फ ₹${perDay}/दिन · 1 कॉफ़ी से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 snack plate`, hi: `सिर्फ ₹${perDay}/दिन · 1 स्नैक प्लेट से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 meal`, hi: `सिर्फ ₹${perDay}/दिन · 1 मील से भी कम` }
    ],
    hotel: [
      { en: `Just ₹${perDay}/day · Less than 1 room tea`, hi: `सिर्फ ₹${perDay}/दिन · 1 रूम चाय से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 guest breakfast`, hi: `सिर्फ ₹${perDay}/दिन · 1 गेस्ट ब्रेकफ़ास्ट से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 room order`, hi: `सिर्फ ₹${perDay}/दिन · 1 रूम ऑर्डर से भी कम` },
      { en: `Just ₹${perDay}/day · Fraction of 1 room night`, hi: `सिर्फ ₹${perDay}/दिन · 1 रूम नाइट से कहीं कम` }
    ],
    cinema: [
      { en: `Just ₹${perDay}/day · Less than 1 popcorn tub`, hi: `सिर्फ ₹${perDay}/दिन · 1 पॉपकॉर्न टब से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 movie ticket`, hi: `सिर्फ ₹${perDay}/दिन · 1 मूवी टिकट से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 1 interval combo`, hi: `सिर्फ ₹${perDay}/दिन · 1 इंटरवल कॉम्बो से भी कम` },
      { en: `Just ₹${perDay}/day · Less than 2 recliner seats`, hi: `सिर्फ ₹${perDay}/दिन · 2 रिक्लाइनर सीट से भी कम` }
    ]
  };
  const item = (table[industry] || table.restaurant)[tier];
  return isHi ? item.hi : item.en;
};

const PICKER_CONFIG = {
  restaurant: {
    sizeLabel: 'Tables',
    sizes: [
      { id: 'small', label: 'Under 20' },
      { id: 'medium', label: '20 – 100' },
      { id: 'large', label: '100+' }
    ],
    needs: [
      { id: 'menu', label: 'QR menu only' },
      { id: 'orders', label: 'Orders + Thermal KOT' },
      { id: 'kds', label: 'Live KDS + Dual Printer' }
    ]
  },
  hotel: {
    sizeLabel: 'Rooms',
    sizes: [
      { id: 'small', label: 'Under 20' },
      { id: 'medium', label: '20 – 60' },
      { id: 'large', label: '60+' }
    ],
    needs: [
      { id: 'menu', label: 'In-room QR menu' },
      { id: 'orders', label: 'Room orders + Stay bill' },
      { id: 'kds', label: 'Live KDS + Dual Printer' }
    ]
  },
  cinema: {
    sizeLabel: 'Screens',
    sizes: [
      { id: 'small', label: '1 screen' },
      { id: 'medium', label: '2 – 3 screens' },
      { id: 'large', label: '4+ screens' }
    ],
    needs: [
      { id: 'menu', label: 'Counter QR menu' },
      { id: 'orders', label: 'In-seat orders + Runner' },
      { id: 'kds', label: 'Full KDS + Dual Printer' }
    ]
  }
};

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

const normalizePlanName = (rawName) => {
  const s = String(rawName || '').trim();
  if (!s) return s;
  // Convert shouting ALL-CAPS names (e.g. "VIP ULTRA PLAN") to clean Title Case while keeping acronyms like VIP
  if (s === s.toUpperCase() && /[A-Z]{4,}/.test(s)) {
    return s
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/\bVip\b/g, 'VIP')
      .replace(/\bQr\b/g, 'QR')
      .replace(/\bPos\b/g, 'POS');
  }
  return s;
};

export default function Pricing({
  publicPlans = [],
  trialDays = 16,
  selectedIndustry: propIndustry,
  setSelectedIndustry: propSetIndustry,
  billingCycle: propBillingCycle,
  setBillingCycle: propSetBillingCycle,
  onSelectPlan,
  lang = 'en'
}) {
  const isHi = lang === 'hi';
  const [localIndustry, setLocalIndustry] = useState('restaurant');
  const selectedIndustry = propIndustry || localIndustry;
  const setSelectedIndustry = propSetIndustry || setLocalIndustry;
  const [showMoreMap, setShowMoreMap] = useState({});
  const [localBillingCycle, setLocalBillingCycle] = useState('monthly');
  const billingCycle = propBillingCycle || localBillingCycle;
  const setBillingCycle = propSetBillingCycle || setLocalBillingCycle;
  const [supportPhone, setSupportPhone] = useState('');
  const [fitSize, setFitSize] = useState('');
  const [fitNeed, setFitNeed] = useState('');

  useEffect(() => {
    setFitSize('');
    setFitNeed('');
  }, [selectedIndustry]);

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
        'Direct UPI payments (0% fee)',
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
      name: normalizePlanName(p.name),
      price: priceNum,
      badge: badgeLabel,
      BadgeIcon,
      description: String(p.description || defaultDesc).replace(/WhatsApp Ordering/gi, 'Thermal KOT'),
      features: featuresList,
      popular: isPopular,
      raw: p
    };
  });

  // 2-Tap Smart Plan Recommender (matches real plan limits & feature flags)
  const pickerCfg = PICKER_CONFIG[selectedIndustry] || PICKER_CONFIG.restaurant;
  let recommendedPlan = null;
  if (fitSize && fitNeed && plansToRender.length > 0) {
    const isFlagOn = (v) => v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true';
    const sorted = [...plansToRender].sort((a, b) => a.price - b.price);
    const fitsSize = (item, idx) => {
      const r = item.raw || {};
      const key = String(item.key || '').toLowerCase();
      const parseCap = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
      if (selectedIndustry === 'hotel') {
        const cap = parseCap(r.max_rooms);
        if (cap !== null) {
          if (fitSize === 'large') return cap > 60 || cap >= 9999;
          if (fitSize === 'medium') return cap > 20 || cap >= 9999;
          return true;
        }
      } else if (selectedIndustry === 'cinema') {
        const cap = parseCap(r.max_screens);
        if (cap !== null) {
          if (fitSize === 'large') return cap > 3 || cap >= 9999;
          if (fitSize === 'medium') return cap >= 2 || cap >= 9999;
          return true;
        }
      } else {
        const cap = parseCap(r.max_tables);
        if (cap !== null) {
          if (fitSize === 'large') return cap > 100 || cap >= 9999;
          if (fitSize === 'medium') return cap > 20 || cap >= 9999;
          return true;
        }
      }
      if (fitSize === 'large') return key.includes('enterprise') || key.includes('vip') || idx >= sorted.length - 1;
      if (fitSize === 'medium') return !key.endsWith('basic') && idx >= 1;
      return true;
    };

    const fitsNeed = (item, idx) => {
      const r = item.raw || {};
      const key = String(item.key || '').toLowerCase();
      if (fitNeed === 'menu') return true;
      if (fitNeed === 'orders') {
        if (r.bluetooth_kot_enabled !== undefined || r.direct_ordering_enabled !== undefined) {
          return isFlagOn(r.bluetooth_kot_enabled) || isFlagOn(r.direct_ordering_enabled);
        }
        return !key.endsWith('basic') && idx >= 1;
      }
      if (r.kds_enabled !== undefined || r.dual_printer_enabled !== undefined) {
        return isFlagOn(r.kds_enabled) && isFlagOn(r.dual_printer_enabled);
      }
      return key.includes('enterprise') || key.includes('vip') || idx >= sorted.length - 1;
    };

    recommendedPlan = sorted.find((item, idx) => fitsSize(item, idx) && fitsNeed(item, idx)) || sorted[sorted.length - 1];
  }

  const handleCustomWhatsApp = () => {
    const cleanPhone = String(supportPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone.length < 10) {
      window.history.pushState({}, '', '/contact');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const msg = encodeURIComponent(`Hi TouchQR Team, I'd like free help setting up my ${selectedIndustry} menu (sending photos here) and details on custom plans.`);
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <section id="pricing" className="tq-section">
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head" style={{ marginBottom: '26px' }}>
            <span className="tq-pill-badge">{isHi ? 'साफ प्राइसिंग' : 'Transparent Pricing'}</span>
            <h2 className="tq-h2">
              {isHi ? <>प्रति वेन्यू फिक्स्ड कीमत — <em>प्रति टेबल या कमरा नहीं।</em></> : <>Flat pricing per venue — <em>not per table or room.</em></>}
            </h2>
            <p className="tq-lead">
              {isHi
                ? (billingCycle === 'yearly'
                  ? <>एक बार <strong>12 महीने</strong> का पेमेंट करें और सबसे कम मासिक रेट पाएं। बिना ऑटो-डेबिट के तुरंत एक्टिवेशन।</>
                  : <>हर मासिक प्लान के साथ <strong>{trialDays}-दिन का फ्री ट्रायल</strong>। बिलिंग से पहले कभी भी कैंसल करें।</>)
                : (billingCycle === 'yearly'
                  ? <>Pay once for <strong>12 months</strong> at our lowest monthly rate. Instant activation with zero auto-debit.</>
                  : <>Every monthly plan starts with a <strong>{trialDays}-day free trial</strong>. Cancel anytime before billing.</>)}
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
                12 MO · SAVE
              </span>
            </button>
          </div>
        </div>

        {/* Compact 2-Tap "Which Plan Fits Me?" Smart Picker */}
        <div className="tq-plan-matcher" aria-label="Find the best plan for your venue">
          <div className="tq-matcher-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, color: 'var(--tq-forest)' }}>
              <Sparkles size={13} color="#8F6D2E" /> Not sure which plan? Pick in 2 taps:
            </span>
            {(fitSize || fitNeed) && (
              <button
                type="button"
                className="tq-matcher-reset"
                onClick={() => { setFitSize(''); setFitNeed(''); }}
              >
                Reset
              </button>
            )}
          </div>

          <div className="tq-matcher-rows">
            <div className="tq-matcher-group">
              <span className="tq-matcher-label">1. {pickerCfg.sizeLabel}</span>
              <div className="tq-matcher-pills">
                {pickerCfg.sizes.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={fitSize === opt.id}
                    className={`tq-matcher-pill ${fitSize === opt.id ? 'active' : ''}`}
                    onClick={() => setFitSize(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="tq-matcher-group">
              <span className="tq-matcher-label">2. Needs</span>
              <div className="tq-matcher-pills">
                {pickerCfg.needs.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={fitNeed === opt.id}
                    className={`tq-matcher-pill ${fitNeed === opt.id ? 'active' : ''}`}
                    onClick={() => setFitNeed(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {recommendedPlan && (() => {
            const recYearlyTotal = Number(recommendedPlan.raw?.yearly_price) > 0
              ? Number(recommendedPlan.raw.yearly_price)
              : Number(recommendedPlan.price) * 10;
            const recEffMonthly = Math.max(1, Math.round(recYearlyTotal / 12));
            return (
              <div className="tq-matcher-result">
                <span>
                  Best match for you: <strong>{recommendedPlan.name}</strong> (
                  <AnimatedNumber
                    value={billingCycle === 'yearly' ? recEffMonthly : recommendedPlan.price}
                    prefix="₹"
                    duration={0.38}
                  />
                  /mo{billingCycle === 'yearly' ? ` · ₹${formatCurrency(recYearlyTotal)} for 12 mo` : ''})
                </span>
                <button
                  type="button"
                  className="tq-btn tq-btn-forest"
                  style={{ minHeight: '34px', padding: '6px 14px', fontSize: '0.76rem' }}
                  onClick={() => {
                    try { sessionStorage.setItem('selected_billing_cycle', billingCycle); } catch {}
                    onSelectPlan?.(recommendedPlan.key);
                  }}
                >
                  Start with {recommendedPlan.name} <ArrowRight size={13} />
                </button>
              </div>
            );
          })()}
        </div>

        <div className={`tq-pricing-grid${plansToRender.length >= 4 ? ' has-4' : ''}`}>
          {plansToRender.map((plan, index) => {
            const isExpanded = !!showMoreMap[plan.key];
            const visibleFeatures = isExpanded ? plan.features : plan.features.slice(0, 5);
            const hasMore = plan.features.length > 5;
            const BadgeIcon = plan.BadgeIcon;
            const monthlyBase = Number(plan.price || 0);
            const customYearly = Number(plan.raw?.yearly_price);
            const yearlyTotal = Number.isFinite(customYearly) && customYearly > 0 ? customYearly : monthlyBase * 10;
            const effectiveMonthly = Math.max(1, Math.round(yearlyTotal / 12));
            const annualStrike = monthlyBase * 12;
            const annualSave = Math.max(0, annualStrike - yearlyTotal);
            const displayPrice = billingCycle === 'yearly' ? effectiveMonthly : monthlyBase;
            const perDay = Math.max(1, Math.round((billingCycle === 'yearly' ? yearlyTotal : monthlyBase) / (billingCycle === 'yearly' ? 365 : 30)));
            const isRecommended = recommendedPlan?.key === plan.key;
            const valueHint = getIndustryValueHint(selectedIndustry, index, plan.popular, perDay, isHi);

            return (
              <div
                key={plan.key || `plan-${index}`}
                className={`tq-price-card ${isRecommended ? 'recommended' : (plan.popular ? 'featured' : '')}`}
              >
                <div>
                  <div className="tq-price-badge">
                    {isRecommended ? <Sparkles size={12} /> : <BadgeIcon size={12} />}
                    <span>{isRecommended ? 'Best Match' : plan.badge}</span>
                  </div>

                  <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                    {plan.name}
                  </h3>
                  <p style={{ margin: '0 0 18px', fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--tq-muted)' }}>
                    {plan.description}
                  </p>

                  <div style={{ marginBottom: '16px' }}>
                    {billingCycle === 'yearly' && annualSave > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span className="tq-tabular" style={{ fontSize: '0.84rem', color: 'var(--tq-muted)', textDecoration: 'line-through' }}>
                          ₹{formatCurrency(monthlyBase)}/mo
                        </span>
                        <span style={{
                          background: 'var(--tq-emerald-soft)',
                          color: 'var(--tq-emerald)',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px'
                        }}>
                          Save ₹{formatCurrency(annualSave)}/yr
                        </span>
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>
                      <span className="tq-price-amount">
                        <AnimatedNumber value={displayPrice} prefix="₹" duration={0.38} />
                      </span>
                      <span style={{ fontSize: '0.85rem', color: 'var(--tq-muted)', fontWeight: 500 }}>
                        /month
                      </span>
                    </div>
                    {billingCycle === 'yearly' && (
                      <div className="tq-tabular" style={{ fontSize: '0.76rem', color: 'var(--tq-ink)', fontWeight: 600, marginTop: '3px' }}>
                        {isHi
                          ? `12 महीने के लिए एक बार ₹${formatCurrency(yearlyTotal)} बिल`
                          : `Billed ₹${formatCurrency(yearlyTotal)} once for 12 months`}
                      </div>
                    )}
                    <div className="tq-tabular" style={{ fontSize: '0.74rem', color: 'var(--tq-emerald)', fontWeight: 700, marginTop: '3px' }}>
                      {valueHint}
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
              Busy kitchen? Send your menu photo — free first setup.
            </h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--tq-muted)' }}>
              Share photos of your printed menu on WhatsApp for free onboarding, or ask for a custom multi-outlet plan.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button type="button" onClick={handleCustomWhatsApp} className="tq-btn tq-btn-forest">
              <MessageCircle size={15} />
              <span>Send menu on WhatsApp</span>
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
              <span>Book 5-min demo</span>
              <ArrowRight size={15} />
            </a>
          </div>
        </div>

        {/* Dynamic Trial Timeline (Monthly) or Zero Auto-Debit Note (Yearly) */}
        {billingCycle === 'monthly' ? (
          <div className="tq-trial-timeline" aria-label="Free trial timeline">
            <div className="tq-trial-step">
              <span className="tq-trial-dot tq-tabular">1</span>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>Today · ₹0 charged</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--tq-muted)', lineHeight: 1.45 }}>
                  Authorize quick Cashfree UPI mandate to unlock full access immediately.
                </div>
              </div>
            </div>
            <div className="tq-trial-step">
              <span className="tq-trial-dot tq-tabular">2</span>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                  {Number(trialDays) > 1 ? `Day ${Number(trialDays) - 1} · Pre-billing notice` : 'Before billing · Pre-billing notice'}
                </div>
                <div style={{ fontSize: '0.76rem', color: 'var(--tq-muted)', lineHeight: 1.45 }}>
                  Test with real tables &amp; kitchen slips first — get notified before any debit starts.
                </div>
              </div>
            </div>
            <div className="tq-trial-step">
              <span className="tq-trial-dot tq-tabular">3</span>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>Day {trialDays} · Continue or cancel</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--tq-muted)', lineHeight: 1.45 }}>
                  Love it? Keep flat venue pricing. Otherwise cancel in 1 click from your dashboard.
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p style={{ margin: '14px 4px 0', fontSize: '0.8rem', color: 'var(--tq-muted)', textAlign: 'center' }}>
            {isHi
              ? 'सालाना प्लान में 12 महीने की पूरी वैलिडिटी के साथ एक-मुश्त Cashfree पेमेंट (कोई ऑटो-डेबिट नहीं) मिलता है।'
              : 'Yearly plans are a one-time Cashfree payment (no auto-debit) with full 12 months validity. Customer food payments go straight to your UPI with 0% commission.'}
          </p>
        )}
      </div>
    </section>
  );
}
