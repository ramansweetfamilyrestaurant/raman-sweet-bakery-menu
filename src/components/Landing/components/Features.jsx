import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QrCode, Flame, Receipt, Smartphone, Users, Utensils, CakeSlice, Building2, Film, ArrowRight, BellRing, Check, Clock, Printer, CheckCircle2, Wifi, Signal, Search, Star } from 'lucide-react';
import { Reveal, TiltSurface, LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

function BilingualIcon({ size = 18, color = '#0E6B4B' }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'baseline',
        justifyContent: 'center',
        gap: '1px',
        fontSize: `${Math.round(size * 0.68)}px`,
        fontWeight: 800,
        lineHeight: 1,
        color,
        letterSpacing: '-0.02em'
      }}
    >
      A<span style={{ fontSize: `${Math.round(size * 0.76)}px` }}>अ</span>
    </span>
  );
}

const VENUE_PREVIEWS = {
  restaurant: {
    id: 'restaurant',
    label: 'Dining',
    icon: Utensils,
    ticketHeader: 'Table 04 · Dine-In',
    ticketHeaderHi: 'टेबल 04 · डाइन-इन',
    kdsNote: 'Kitchen Display · USB KOT',
    kdsNoteHi: 'किचन स्क्रीन · प्रिंटर KOT',
    phoneTitle: 'Royal Spice Bistro',
    phoneTitleHi: 'रॉयल स्पाइस बिस्ट्रो',
    phoneSub: 'Table 04 · No app download',
    phoneSubHi: 'टेबल 04 · बिना ऐप डाउनलोड',
    thumb: '/images/landing/dish-paneer.webp',
    thumbAlt: 'Paneer Tikka Masala',
    catTabs: [
      { id: 'all', en: 'All', hi: 'सभी' },
      { id: 'food', en: 'Mains', hi: 'मुख्य' },
      { id: 'side', en: 'Drinks', hi: 'ड्रिंक्स' }
    ],
    dishes: [
      { id: 'r1', cat: 'food', name: 'Paneer Tikka Masala', nameHi: 'पनीर टिक्का मसाला', price: 340, hasThumb: true, veg: true },
      { id: 'r2', cat: 'food', name: 'Butter Garlic Naan (2)', nameHi: 'बटर गार्लिक नान (2)', price: 180, veg: true },
      { id: 'r3', cat: 'side', name: 'Sweet Punjabi Lassi', nameHi: 'मीठी पंजाबी लस्सी', price: 170, veg: true }
    ],
    defaultQty: { r1: 1, r2: 1, r3: 0 }
  },
  bakery: {
    id: 'bakery',
    label: 'Bakery',
    icon: CakeSlice,
    ticketHeader: 'Counter · Token #24',
    ticketHeaderHi: 'काउंटर · टोकन #24',
    kdsNote: 'Bakery Slip · Weight Pricing',
    kdsNoteHi: 'बेकरी स्लिप · वजन के अनुसार',
    phoneTitle: 'Kesar Sweets & Bakery',
    phoneTitleHi: 'रमन स्वीट्स एंड बेकरी',
    phoneSub: 'Counter QR · 250g / 500g / 1kg',
    phoneSubHi: 'काउंटर QR · 250g / 500g / 1kg',
    thumb: '/images/landing/dish-bakery.webp',
    thumbAlt: 'Chocolate Truffle Cake & Saffron Mithai',
    catTabs: [
      { id: 'all', en: 'All', hi: 'सभी' },
      { id: 'food', en: 'Sweets & Cake', hi: 'केक/मिठाई' },
      { id: 'side', en: 'Snacks', hi: 'स्नैक्स' }
    ],
    dishes: [
      { id: 'b1', cat: 'food', name: 'Truffle Cake (500g)', nameHi: 'ट्रफल केक (500 ग्राम)', price: 540, hasThumb: true, veg: true },
      { id: 'b2', cat: 'food', name: 'Kaju Katli Box (500g)', nameHi: 'काजू कतली बॉक्स (500g)', price: 480, veg: true },
      { id: 'b3', cat: 'side', name: 'Masala Puff (2 pcs)', nameHi: 'मसाला पफ (2 पीस)', price: 90, veg: true }
    ],
    defaultQty: { b1: 1, b2: 1, b3: 0 }
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel',
    icon: Building2,
    ticketHeader: 'Suite 302 · In-Room',
    ticketHeaderHi: 'सुइट 302 · रूम सर्विस',
    kdsNote: 'Floor 3 Pantry · Stay Bill',
    kdsNoteHi: 'पैंट्री · रूम बिल में जुड़ा',
    phoneTitle: 'Grand Palace Suites',
    phoneTitleHi: 'ग्रैंड पैलेस सुइट्स',
    phoneSub: 'Suite 302 · Charge to room',
    phoneSubHi: 'सुइट 302 · स्टे बिल में जोड़ें',
    thumb: '/images/landing/dish-sandwich.webp',
    thumbAlt: 'Classic Club Sandwich',
    catTabs: [
      { id: 'all', en: 'All', hi: 'सभी' },
      { id: 'food', en: 'Dining', hi: 'डाइनिंग' },
      { id: 'side', en: 'Room', hi: 'रूम सेवा' }
    ],
    dishes: [
      { id: 'h1', cat: 'food', name: 'Classic Club Sandwich', nameHi: 'क्लासिक क्लब सैंडविच', price: 390, hasThumb: true, veg: false },
      { id: 'h2', cat: 'food', name: 'Fresh Valencia Juice', nameHi: 'फ्रेश ऑरेंज जूस', price: 240, veg: true },
      { id: 'h3', cat: 'side', name: 'Extra Bath Towels (2)', nameHi: 'एक्स्ट्रा तौलिया (2)', price: 0, veg: null }
    ],
    defaultQty: { h1: 1, h2: 1, h3: 0 }
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema',
    icon: Film,
    ticketHeader: 'Audi 2 · Seat E-14',
    ticketHeaderHi: 'ऑडी 2 · सीट E-14',
    kdsNote: 'Interval Rush · Code 4821',
    kdsNoteHi: 'इंटरवल बैच · कोड 4821',
    phoneTitle: 'Starview Multiplex',
    phoneTitleHi: 'स्टारव्यू मल्टीप्लेक्स',
    phoneSub: 'Seat E-14 · Interval delivery',
    phoneSubHi: 'सीट E-14 · सीट पर डिलीवरी',
    thumb: '/images/landing/dish-popcorn.webp',
    thumbAlt: 'Caramel Popcorn Tub & Cold Coffee',
    catTabs: [
      { id: 'all', en: 'All', hi: 'सभी' },
      { id: 'food', en: 'Snacks', hi: 'स्नैक्स' },
      { id: 'side', en: 'Drinks', hi: 'ड्रिंक्स' }
    ],
    dishes: [
      { id: 'c1', cat: 'food', name: 'Caramel Popcorn Tub', nameHi: 'कैरामेल पॉपकॉर्न टब', price: 320, hasThumb: true, veg: true },
      { id: 'c2', cat: 'side', name: 'Iced Cold Coffee (2)', nameHi: 'कोल्ड कॉफी (2)', price: 270, veg: true },
      { id: 'c3', cat: 'food', name: 'Cheese Nachos & Salsa', nameHi: 'चीज़ नाचोज़ व सालसा', price: 210, veg: true }
    ],
    defaultQty: { c1: 1, c2: 1, c3: 0 }
  }
};

const ORDER_STAGES = [
  { key: 'new', en: 'New Order', hi: 'नया ऑर्डर', btnEn: 'Accept & start cooking', btnHi: 'स्वीकार करें और बनाएं', bg: '#FEF3C7', color: '#92400E' },
  { key: 'preparing', en: 'Preparing', hi: 'बन रहा है', btnEn: 'Mark ready to serve', btnHi: 'तैयार चिह्नित करें', bg: '#EAF5F0', color: '#0E6B4B' },
  { key: 'ready', en: 'Ready!', hi: 'तैयार है!', btnEn: 'Complete & mark paid', btnHi: 'पूरा और भुगतान हुआ', bg: '#DCFCE7', color: '#166534' },
  { key: 'paid', en: 'Paid · 0% Fee', hi: 'भुगतान · 0% शुल्क', btnEn: 'Reset live ticket', btnHi: 'नया ऑर्डर टेस्ट करें', bg: '#071A12', color: '#EBD4A2' }
];

let sharedAudioCtx = null;

function playKitchenDing() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.08);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  } catch {
    // Ignore audio restrictions silently
  }
}

function formatTimer(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function Features({ selectedIndustry = 'restaurant', previewVenue, onSelectPreviewVenue, globalLang = 'en' }) {
  const activeKey = VENUE_PREVIEWS[previewVenue]
    ? previewVenue
    : (VENUE_PREVIEWS[selectedIndustry] ? selectedIndustry : 'restaurant');
  const current = VENUE_PREVIEWS[activeKey];

  const [menuLang, setMenuLang] = useState(globalLang === 'hi' ? 'hi' : 'en');
  useEffect(() => {
    setMenuLang(globalLang === 'hi' ? 'hi' : 'en');
  }, [globalLang]);
  const [quantities, setQuantities] = useState({
    r1: 1, r2: 1, r3: 0,
    b1: 1, b2: 1, b3: 0,
    h1: 1, h2: 1, h3: 0,
    c1: 1, c2: 1, c3: 0
  });
  const [orderNum, setOrderNum] = useState(104);
  const [stageIdx, setStageIdx] = useState(1); // start on Preparing so screen feels alive
  const [elapsedSec, setElapsedSec] = useState(42);
  const [kotPrinted, setKotPrinted] = useState(false);
  const [justFired, setJustFired] = useState(false);
  const [mobileSimView, setMobileSimView] = useState('phone'); // 'phone' | 'kds'
  const [activeCat, setActiveCat] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const flashTimerRef = useRef(null);
  const mobileFlipTimerRef = useRef(null);

  const isHi = menuLang === 'hi';

  // Live ticking KDS clock
  useEffect(() => {
    const t = setInterval(() => {
      setElapsedSec((prev) => (prev >= 599 ? 0 : prev + 1));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    setStageIdx(1);
    setElapsedSec(18);
    setKotPrinted(false);
    setJustFired(false);
    setMobileSimView('phone');
    clearTimeout(flashTimerRef.current);
    clearTimeout(mobileFlipTimerRef.current);
    setActiveCat('all');
    setSearchQuery('');
  }, [activeKey]);

  useEffect(() => () => {
    clearTimeout(flashTimerRef.current);
    clearTimeout(mobileFlipTimerRef.current);
  }, []);

  const cartDishes = current.dishes
    .map(d => ({ ...d, qty: Number(quantities[d.id] || 0) }))
    .filter(d => d.qty > 0);
  const activeDishes = cartDishes.length > 0 ? cartDishes : [{ ...current.dishes[0], qty: 1 }];
  const totalCount = activeDishes.reduce((sum, d) => sum + d.qty, 0);
  const cartTotal = activeDishes.reduce((sum, d) => sum + d.price * d.qty, 0);
  const stage = ORDER_STAGES[stageIdx] || ORDER_STAGES[0];
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visiblePhoneDishes = current.dishes.filter((d) => {
    const matchesCat = activeCat === 'all' || d.cat === activeCat;
    const matchesSearch = !normalizedQuery ||
      d.name.toLowerCase().includes(normalizedQuery) ||
      d.nameHi.toLowerCase().includes(normalizedQuery);
    return matchesCat && matchesSearch;
  });

  const updateQty = (id, delta) => {
    setQuantities(prev => {
      const nextVal = Math.max(0, Math.min(9, (prev[id] || 0) + delta));
      const next = { ...prev, [id]: nextVal };
      const sumAny = current.dishes.reduce((acc, d) => acc + (next[d.id] || 0), 0);
      return sumAny > 0 ? next : prev;
    });
  };

  const handlePlaceOrder = () => {
    playKitchenDing();
    setOrderNum((n) => n + 1);
    setStageIdx(0);
    setElapsedSec(0);
    setJustFired(true);
    clearTimeout(flashTimerRef.current);
    clearTimeout(mobileFlipTimerRef.current);
    flashTimerRef.current = setTimeout(() => setJustFired(false), 2200);
    if (typeof window !== 'undefined' && window.innerWidth <= 768) {
      mobileFlipTimerRef.current = setTimeout(() => setMobileSimView('kds'), 480);
    }
  };

  const handleAdvanceStage = () => {
    if (stageIdx < ORDER_STAGES.length - 1) {
      setStageIdx((s) => s + 1);
      if (stageIdx === 0) playKitchenDing();
    } else {
      setOrderNum((n) => n + 1);
      setStageIdx(0);
      setElapsedSec(0);
      setKotPrinted(false);
    }
  };

  const pillars = [
    { icon: QrCode, title: 'Instant QR ordering', desc: 'Guests scan from their table, room, or seat — no app download.' },
    { icon: Flame, title: 'Kitchen screen or paper KOT', desc: 'Sound alerts and live order tickets keep staff moving smoothly.' },
    { icon: Receipt, title: 'GST bills & room folios', desc: 'Print clean thermal bills or add hotel orders to the guest stay bill.' },
    { icon: Smartphone, title: 'Direct UPI payments', desc: 'Accept PhonePe & UPI directly into your account with zero fees.' },
    { icon: BilingualIcon, title: 'Bilingual smart menus', desc: 'Switch between English & Hindi, plus 250g/500g/1kg bakery weights.' },
    { icon: Users, title: 'Dedicated staff apps', desc: 'Separate PIN logins for Waiters, Kitchen, Hotel Staff, and Cinema Runners.' }
  ];

  const steps = [
    { num: '1', title: 'Sign up in 2 minutes', desc: 'Choose Restaurant, Hotel, or Cinema and create your outlet workspace.' },
    { num: '2', title: 'Add menu & print QR', desc: 'Upload items, set prices or portions, and download print-ready QR standees.' },
    { num: '3', title: 'Start taking orders', desc: 'Guests scan & order while your kitchen and staff receive live alerts.' }
  ];

  return (
    <>
      <section id="features" className="tq-section">
        <div className="tq-container">
          <div className="tq-showcase-grid">
            {/* Left: WORKING Interactive Phone → KDS → Thermal Print Simulator */}
            <Reveal>
              <div className="tq-device-stage">
                <div className="tq-stage-topbar">
                  <div className="tq-segmented" role="tablist" aria-label="Preview venue type" style={{ background: '#FFFFFF', padding: '3px' }}>
                    {Object.values(VENUE_PREVIEWS).map(v => {
                      const Icon = v.icon;
                      const active = activeKey === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`tq-seg-btn ${active ? 'active' : ''}`}
                          onClick={() => onSelectPreviewVenue?.(v.id)}
                          style={{ padding: '5px 9px', fontSize: '0.72rem' }}
                        >
                          {active && (
                            <motion.span layoutId="showcase-venue-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                          )}
                          <Icon size={12} />
                          <span>{v.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Bilingual Toggle */}
                  <div className="tq-lang-toggle" role="group" aria-label="Preview menu language">
                    <button
                      type="button"
                      className={`tq-lang-btn ${!isHi ? 'active' : ''}`}
                      onClick={() => setMenuLang('en')}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      className={`tq-lang-btn ${isHi ? 'active' : ''}`}
                      onClick={() => setMenuLang('hi')}
                    >
                      हिंदी
                    </button>
                  </div>
                </div>

                {/* Mobile-only compact device tab switcher (saves ~450px vertical scroll) */}
                <div className="tq-mobile-sim-tabs" role="tablist" aria-label="Simulator device view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileSimView === 'phone'}
                    className={`tq-mobile-sim-tab ${mobileSimView === 'phone' ? 'active' : ''}`}
                    onClick={() => { clearTimeout(mobileFlipTimerRef.current); setMobileSimView('phone'); }}
                  >
                    <Smartphone size={13} />
                    <span>{isHi ? 'गेस्ट फोन' : 'Guest Phone'}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mobileSimView === 'kds'}
                    className={`tq-mobile-sim-tab ${mobileSimView === 'kds' ? 'active' : ''}`}
                    onClick={() => { clearTimeout(mobileFlipTimerRef.current); setMobileSimView('kds'); }}
                  >
                    <Flame size={13} />
                    <span>{isHi ? `किचन KDS (#${orderNum})` : `Kitchen KDS (#${orderNum})`}</span>
                  </button>
                </div>

                <motion.div
                  key={`${current.id}-${menuLang}`}
                  className={`tq-stage-devices tq-mob-view-${mobileSimView}`}
                  initial={{ opacity: 0.72 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.22, ease: LUXURY_EASE }}
                >
                    {/* Photorealistic Flagship iPhone 16 Pro Guest Menu with 3D Tilt */}
                    <TiltSurface
                      maxTilt={3.5}
                      glareOpacity={0.1}
                      style={{ justifySelf: 'center', width: '100%', maxWidth: '274px', borderRadius: '44px', zIndex: 2 }}
                    >
                      <div className="tq-guest-phone">
                      <span className="tq-phone-btn-l1" aria-hidden="true" />
                      <span className="tq-phone-btn-l2" aria-hidden="true" />
                      <span className="tq-phone-btn-l3" aria-hidden="true" />
                      <span className="tq-phone-btn-r1" aria-hidden="true" />

                      <div className="tq-phone-bezel">
                        <div className="tq-phone-screen">
                          <div>
                            {/* Authentic iOS Status Bar + Live Activity Dynamic Island */}
                            <div className="tq-phone-statusbar" aria-hidden="true">
                              <span className="tq-tabular" style={{ opacity: justFired ? 0 : 1, transition: 'opacity 0.2s ease' }}>9:41</span>
                              <span className={`tq-dynamic-island ${justFired ? 'live' : ''}`}>
                                {justFired && (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.56rem', fontWeight: 700, color: '#6EE7B7' }}>
                                    <span className="tq-pulse-dot" style={{ width: '5.5px', height: '5.5px' }} />
                                    {isHi ? `ऑर्डर #${orderNum} · गया` : `#${orderNum} · Sent to KDS`}
                                  </span>
                                )}
                                <span className="tq-island-lens" />
                              </span>
                              <span className="tq-status-icons" style={{ opacity: justFired ? 0 : 1, transition: 'opacity 0.2s ease' }}>
                                <Signal size={9} strokeWidth={2.5} />
                                <Wifi size={9} strokeWidth={2.5} />
                                <span className="tq-battery"><span className="tq-battery-fill" /></span>
                              </span>
                            </div>

                            <div className="tq-phone-header">
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px' }}>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '0.78rem', fontWeight: 700, lineHeight: 1.22 }}>
                                    {isHi ? current.phoneTitleHi : current.phoneTitle}
                                  </div>
                                  <div style={{ fontSize: '0.58rem', color: '#A5B5AE', marginTop: '2px' }}>
                                    {isHi ? current.phoneSubHi : current.phoneSub}
                                  </div>
                                </div>
                                <span style={{ fontSize: '0.55rem', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: 'rgba(200,164,93,0.2)', color: '#EBD4A2', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                  #{orderNum}
                                </span>
                              </div>
                              <label className="tq-phone-search">
                                <Search size={10} style={{ flexShrink: 0 }} />
                                <input
                                  type="text"
                                  value={searchQuery}
                                  onChange={(e) => setSearchQuery(e.target.value)}
                                  placeholder={isHi ? 'मेन्यू खोजें...' : 'Search dishes & drinks...'}
                                  aria-label="Search preview menu"
                                  className="tq-phone-search-input"
                                />
                              </label>
                            </div>

                            <div className="tq-phone-cats" role="tablist" aria-label="Menu category preview">
                              {current.catTabs.map(cat => {
                                const isCatActive = activeCat === cat.id;
                                return (
                                  <button
                                    key={cat.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={isCatActive}
                                    className={`tq-phone-cat-pill ${isCatActive ? 'active' : ''}`}
                                    onClick={() => setActiveCat(cat.id)}
                                  >
                                    {isCatActive && (
                                      <motion.span layoutId="phone-cat-pill" className="tq-phone-cat-bg" transition={LUXURY_SPRING} />
                                    )}
                                    {isHi ? cat.hi : cat.en}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Featured Full-Width Dish Card + Compact Rows */}
                            <div>
                              {visiblePhoneDishes.length === 0 ? (
                                <div style={{ padding: '20px 14px', textAlign: 'center', fontSize: '0.64rem', color: '#5A6560' }}>
                                  <div>{isHi ? 'कोई आइटम नहीं मिला।' : 'No matching item.'}</div>
                                  <button
                                    type="button"
                                    onClick={() => { setSearchQuery(''); setActiveCat('all'); }}
                                    style={{ marginTop: '6px', background: 'none', border: 'none', color: '#0E6B4B', fontWeight: 700, cursor: 'pointer', fontSize: '0.62rem', fontFamily: 'inherit', textDecoration: 'underline' }}
                                  >
                                    {isHi ? 'सभी आइटम दिखाएं' : 'Show all items'}
                                  </button>
                                </div>
                              ) : visiblePhoneDishes.map(dish => {
                                const qty = Number(quantities[dish.id] || 0);
                                if (dish.hasThumb) {
                                  return (
                                    <div key={dish.id} className="tq-phone-hero-dish">
                                      <div className="tq-hero-dish-media">
                                        <img src={current.thumb} alt={current.thumbAlt} loading="lazy" decoding="async" />
                                        <span className="tq-dish-badge-float">
                                          {isHi ? 'बेस्टसेलर' : "Chef's Pick"}
                                        </span>
                                        <span className="tq-dish-rating-float tq-tabular">
                                          <Star size={8} fill="#D97706" color="#D97706" /> 4.9
                                        </span>
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 9px' }}>
                                        <div style={{ minWidth: 0 }}>
                                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
                                            {dish.veg !== null && (
                                              <span className={dish.veg ? 'tq-veg-dot' : 'tq-nonveg-dot'} style={{ transform: 'scale(0.88)', marginTop: '2.5px' }} aria-hidden="true" />
                                            )}
                                            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#111C17', lineHeight: 1.25 }}>
                                              {isHi ? dish.nameHi : dish.name}
                                            </span>
                                          </div>
                                          <div className="tq-tabular" style={{ fontSize: '0.64rem', fontWeight: 700, color: '#0E6B4B', marginTop: '2px' }}>
                                            ₹{dish.price}
                                          </div>
                                        </div>

                                        {qty > 0 ? (
                                          <div className="tq-qty-stepper" aria-label={`Quantity for ${dish.name}`}>
                                            <button type="button" onClick={() => updateQty(dish.id, -1)} aria-label={`Remove one ${dish.name}`}>−</button>
                                            <span className="tq-tabular">{qty}</span>
                                            <button type="button" onClick={() => updateQty(dish.id, 1)} aria-label={`Add one ${dish.name}`}>+</button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            className="tq-add-btn"
                                            onClick={() => updateQty(dish.id, 1)}
                                            aria-label={`Add ${dish.name}`}
                                          >
                                            + ADD
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <div key={dish.id} className="tq-phone-dish">
                                    {dish.veg !== null ? (
                                      <div style={{ width: '10px', alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                        <span className={dish.veg ? 'tq-veg-dot' : 'tq-nonveg-dot'} style={{ transform: 'scale(0.88)' }} aria-hidden="true" />
                                      </div>
                                    ) : (
                                      <div style={{ width: '10px', alignSelf: 'stretch' }} aria-hidden="true" />
                                    )}
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                      <div style={{ fontSize: '0.66rem', fontWeight: 700, color: '#111C17', lineHeight: 1.24, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                                        {isHi ? dish.nameHi : dish.name}
                                      </div>
                                      <div className="tq-tabular" style={{ fontSize: '0.62rem', color: '#5A6560', marginTop: '1px' }}>
                                        {dish.price === 0 ? (isHi ? 'निःशुल्क' : 'Complimentary') : `₹${dish.price}`}
                                      </div>
                                    </div>

                                    {qty > 0 ? (
                                      <div className="tq-qty-stepper" aria-label={`Quantity for ${dish.name}`}>
                                        <button type="button" onClick={() => updateQty(dish.id, -1)} aria-label={`Remove one ${dish.name}`}>−</button>
                                        <span className="tq-tabular">{qty}</span>
                                        <button type="button" onClick={() => updateQty(dish.id, 1)} aria-label={`Add one ${dish.name}`}>+</button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        className="tq-add-btn"
                                        onClick={() => updateQty(dish.id, 1)}
                                        aria-label={`Add ${dish.name}`}
                                      >
                                        + ADD
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          <div>
                            {/* Live Synced Order Status Tracker inside Guest Phone */}
                            <div className="tq-phone-tracker" aria-live="polite">
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.62rem', fontWeight: 700 }}>
                                <span style={{ color: '#5A6560' }}>{isHi ? 'लाइव स्थिति' : 'Live Status'}</span>
                                <span style={{ color: stageIdx === 3 ? '#071A12' : '#0E6B4B' }}>
                                  {isHi ? stage.hi : stage.en}
                                </span>
                              </div>
                              <div className="tq-tracker-bars" aria-hidden="true">
                                {ORDER_STAGES.map((st, idx) => (
                                  <span key={st.key} className={`tq-tracker-seg ${idx <= stageIdx ? 'on' : ''}`} />
                                ))}
                              </div>
                            </div>

                            <button
                              type="button"
                              className="tq-phone-cart-btn tq-tabular"
                              onClick={handlePlaceOrder}
                            >
                              {justFired ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', width: '100%', justifyContent: 'center' }}>
                                  <CheckCircle2 size={13} /> {isHi ? `ऑर्डर #${orderNum} किचन में गया!` : `Sent Order #${orderNum} to Kitchen!`}
                                </span>
                              ) : (
                                <>
                                  <span>{totalCount} {isHi ? 'आइटम' : (totalCount === 1 ? 'item' : 'items')} · ₹{cartTotal}</span>
                                  <span>{stageIdx === 3 ? (isHi ? 'नया ऑर्डर →' : 'New Order →') : (isHi ? 'ऑर्डर भेजें →' : 'Place Order →')}</span>
                                </>
                              )}
                            </button>
                            <div className="tq-phone-home-indicator" aria-hidden="true" />
                          </div>
                        </div>
                      </div>
                      </div>
                    </TiltSurface>

                    {/* Order Flight Micro-Trajectory Packet (Phone -> Kitchen KDS) */}
                    <AnimatePresence>
                      {justFired && (
                        <motion.div
                          key={`flight-${orderNum}`}
                          aria-hidden="true"
                          className="tq-order-flight"
                          initial={{ opacity: 0, x: -72, y: 26, scale: 0.65 }}
                          animate={{
                            opacity: [0, 1, 1, 0],
                            x: [-72, -10, 48, 86],
                            y: [26, -24, -18, -4],
                            scale: [0.65, 1.08, 0.96, 0.55]
                          }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.72, ease: LUXURY_EASE }}
                        >
                          <span className="tq-pulse-dot" style={{ width: '6px', height: '6px' }} />
                          <span>#{orderNum} → KDS</span>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Sleek Metallic KDS Tablet */}
                    <div className="tq-kds-tablet">
                      <div className="tq-tablet-inner">
                        <span className="tq-tablet-cam" aria-hidden="true" />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#E8CF96' }}>
                          <span className="tq-pulse-dot" aria-hidden="true" />
                          {isHi ? `लाइव KDS · #${orderNum}` : `Live KDS · #${orderNum}`}
                        </span>
                        <span className="tq-tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.66rem', color: '#A5B5AE', fontWeight: 600 }}>
                          <Clock size={11} /> {formatTimer(elapsedSec)}
                        </span>
                      </div>

                      <motion.div
                        className="tq-kds-ticket"
                        animate={justFired
                          ? { scale: [0.985, 1], boxShadow: ['0 0 0 4px rgba(16, 185, 129, 0.45)', '0 0 0 0px rgba(16, 185, 129, 0)'] }
                          : { scale: 1, boxShadow: '0 0 0 0px rgba(16, 185, 129, 0)' }
                        }
                        transition={{ duration: 0.65, ease: LUXURY_EASE }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px', marginBottom: '8px' }}>
                          <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#111C17', lineHeight: 1.28 }}>
                            {isHi ? current.ticketHeaderHi : current.ticketHeader}
                          </span>
                          <span style={{ fontSize: '0.6rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: stage.bg, color: stage.color, whiteSpace: 'nowrap', flexShrink: 0 }}>
                            {isHi ? stage.hi : stage.en}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.7rem', color: '#3E4A44', paddingBottom: '9px', borderBottom: '1px dashed var(--tq-line-strong)' }}>
                          {activeDishes.map(d => (
                            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6px' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '5px', minWidth: 0, lineHeight: 1.3 }}>
                                {d.veg !== null && (
                                  <span className={d.veg ? 'tq-veg-dot' : 'tq-nonveg-dot'} style={{ marginTop: '3px' }} aria-hidden="true" />
                                )}
                                <span>
                                  <strong>{d.qty}×</strong> {isHi ? d.nameHi : d.name}
                                </span>
                              </span>
                              <span className="tq-tabular" style={{ fontWeight: 600, color: '#111C17', flexShrink: 0 }}>
                                {d.price === 0 ? '—' : `₹${d.price * d.qty}`}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '8px', fontSize: '0.69rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#5A6560' }}>
                            <BellRing size={11} color="#0E6B4B" />
                            {isHi ? current.kdsNoteHi : current.kdsNote}
                          </span>
                          <strong className="tq-tabular" style={{ color: '#0E6B4B', fontSize: '0.84rem' }}>₹{cartTotal}</strong>
                        </div>

                        <button type="button" className="tq-kds-action" onClick={handleAdvanceStage}>
                          <Check size={12} strokeWidth={2.8} />
                          <span>{isHi ? stage.btnHi : stage.btnEn}</span>
                        </button>
                      </motion.div>

                      <button
                        type="button"
                        className="tq-kds-action ghost"
                        onClick={() => setKotPrinted(p => !p)}
                        style={{ marginTop: '8px' }}
                      >
                        <Printer size={12} />
                        <span>{kotPrinted ? (isHi ? 'KOT स्लिप छिपाएं' : 'Hide Printed KOT') : (isHi ? 'KOT स्लिप प्रिंट करें' : 'Print Thermal KOT')}</span>
                      </button>

                      <AnimatePresence initial={false}>
                        {kotPrinted && (
                          <motion.div
                            key={`kot-wrap-${orderNum}`}
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.34, ease: LUXURY_EASE }}
                            style={{ overflow: 'hidden', paddingTop: '8px' }}
                          >
                            <div className="tq-printer-slot tq-kds-printer-slot" aria-hidden="true" />
                            <div style={{ overflow: 'hidden', paddingBottom: '4px' }}>
                              <motion.div
                                className="tq-printed-slip"
                                initial={{ y: -84, opacity: 0.35 }}
                                animate={{ y: 0, opacity: 1 }}
                                exit={{ y: -12, opacity: 0 }}
                                transition={{ duration: 0.48, ease: LUXURY_EASE }}
                                style={{ width: '100%' }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderBottom: '1px dashed rgba(26,31,28,0.28)', paddingBottom: '4px', marginBottom: '5px' }}>
                                  <span>{isHi ? `KOT #${orderNum}` : `KOT #${orderNum}`}</span>
                                  <span>{formatTimer(elapsedSec)}</span>
                                </div>
                                {activeDishes.map(d => (
                                  <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                                    <span>{d.qty}× {isHi ? d.nameHi : d.name}</span>
                                    <span>{d.price === 0 ? (isHi ? 'निःशुल्क' : 'FREE') : `₹${d.price * d.qty}`}</span>
                                  </div>
                                ))}
                                <div style={{ borderTop: '1px dashed rgba(26,31,28,0.28)', marginTop: '5px', paddingTop: '4px', display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                                  <span>{isHi ? 'कुल' : 'TOTAL'}</span>
                                  <span>₹{cartTotal}</span>
                                </div>
                                <div className="tq-receipt-barcode" aria-hidden="true" style={{ height: '16px', marginTop: '6px' }} />
                              </motion.div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                      </div>
                    </div>
                  </motion.div>
              </div>
            </Reveal>

            {/* Right: Calm 2x3 Borderless Feature Grid */}
            <Reveal delay={0.08}>
              <span className="tq-pill-badge">Interactive Live Simulator</span>
              <h2 className="tq-h2">
                Try placing a real order — <em>right here.</em>
              </h2>
              <p className="tq-lead">
                Add items, switch to हिंदी, tap <strong>Place Order</strong> to hear the kitchen ping, advance ticket stages, and print a live thermal KOT slip.
              </p>

              <div className="tq-feature-rows">
                {pillars.map(item => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="tq-feature-row">
                      <span className="tq-soft-icon"><Icon size={18} /></span>
                      <div>
                        <h3 style={{ margin: '0 0 3px', fontSize: '0.94rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                          {item.title}
                        </h3>
                        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--tq-muted)', lineHeight: 1.48 }}>
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* 3 Simple Steps */}
      <section className="tq-section tq-section-soft" style={{ paddingTop: '56px', paddingBottom: '56px' }}>
        <div className="tq-container">
          <Reveal>
            <div className="tq-section-head" style={{ marginBottom: '34px' }}>
              <span className="tq-pill-badge">How It Works</span>
              <h2 className="tq-h2">Go live in <em>three simple steps.</em></h2>
            </div>
          </Reveal>

          <div className="tq-steps-grid">
            {steps.map((step, i) => (
              <Reveal key={step.num} delay={i * 0.06}>
                <div className="tq-step-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="tq-step-num tq-tabular">0{step.num}</span>
                    {i < steps.length - 1 && (
                      <ArrowRight size={15} color="#B8B2A5" aria-hidden="true" />
                    )}
                  </div>
                  <h3 style={{ margin: '0 0 6px', fontSize: '1rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                    {step.title}
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--tq-muted)', lineHeight: 1.55 }}>
                    {step.desc}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
