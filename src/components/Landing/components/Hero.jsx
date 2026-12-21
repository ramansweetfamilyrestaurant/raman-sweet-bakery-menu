import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Play, Utensils, Building2, Film, Check, Bell, Sparkles, ShieldCheck, Printer } from 'lucide-react';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HERO_VERTICALS = {
  restaurant: {
    id: 'restaurant',
    label: 'Dining Table',
    icon: Utensils,
    photo: '/images/landing/dining-standee.webp',
    venue: 'Royal Spice Fine Dining',
    space: 'Table 04 · Dine-In',
    station: 'Kitchen KOT Station',
    items: [
      { id: 'r1', name: 'Paneer Butter Masala', price: 320, qty: 1 },
      { id: 'r2', name: 'Garlic Butter Naan', price: 75, qty: 2 }
    ]
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel Room',
    icon: Building2,
    photo: '/images/landing/hotel-tent.webp',
    venue: 'Grand Palace Suites',
    space: 'Room 302 · In-Room Dining',
    station: 'Pantry & Butler Desk',
    items: [
      { id: 'h1', name: 'Artisan Club Sandwich', price: 380, qty: 1 },
      { id: 'h2', name: 'Fresh Valencia Juice', price: 180, qty: 1 }
    ]
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema Seat',
    icon: Film,
    photo: '/images/landing/cinema-armrest.webp',
    venue: 'Starview Multiplex',
    space: 'Audi 2 · Row E · Seat 14',
    station: 'Concessions Runner #04',
    items: [
      { id: 'c1', name: 'Caramel Popcorn Tub', price: 290, qty: 1 },
      { id: 'c2', name: 'Cold Coffee Bottle', price: 150, qty: 1 }
    ]
  }
};

export default function Hero({ trialDays = 16, selectedIndustry = 'restaurant', onSelectIndustry, onStartTrial, onLiveDemo }) {
  const activeKey = HERO_VERTICALS[selectedIndustry] ? selectedIndustry : 'restaurant';
  const active = HERO_VERTICALS[activeKey];

  const [qtys, setQtys] = useState({ r1: 1, r2: 2, h1: 1, h2: 1, c1: 1, c2: 1 });
  const [firedOrder, setFiredOrder] = useState(null);

  const adjustQty = (id, delta) => {
    setFiredOrder(null);
    setQtys(prev => ({ ...prev, [id]: Math.max(0, Math.min(9, (prev[id] ?? 0) + delta)) }));
  };

  const totalItems = active.items.reduce((acc, it) => acc + (qtys[it.id] || 0), 0);
  const totalAmount = active.items.reduce((acc, it) => acc + (qtys[it.id] || 0) * it.price, 0);

  const handleFire = () => {
    if (totalItems === 0) return;
    setFiredOrder({
      token: `#${1040 + (totalItems * 3) + (activeKey === 'hotel' ? 1000 : activeKey === 'cinema' ? 2000 : 0)}`,
      space: active.space,
      station: active.station,
      amount: totalAmount
    });
  };

  return (
    <section className="tq-hero">
      <div className="tq-container">
        <div className="tq-hero-grid">
          {/* Left Editorial Column */}
          <div>
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: LUXURY_EASE }}
            >
              <span className="tq-eyebrow">
                <Sparkles size={13} /> Hospitality Operating System
              </span>
            </motion.div>

            <motion.h1
              className="tq-hero-h1"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.62, delay: 0.06, ease: LUXURY_EASE }}
            >
              Effortless QR ordering for{' '}
              <span className="tq-serif-italic tq-hero-accent">refined</span>{' '}
              hospitality.
            </motion.h1>

            <motion.p
              className="tq-hero-sub"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.62, delay: 0.14, ease: LUXURY_EASE }}
            >
              One calm, unified platform for dining tables, luxury hotel rooms, cinema seats, and express counters — digital menus, live KOT/KDS, waiter apps, and direct UPI payouts with zero commissions.
            </motion.p>

            <motion.div
              className="tq-hero-ctas"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.22, ease: LUXURY_EASE }}
            >
              <button type="button" className="tq-btn tq-btn-obsidian" onClick={onStartTrial}>
                Start {trialDays}-Day Free Trial <ArrowRight size={16} />
              </button>
              <button type="button" className="tq-btn tq-btn-ghost" onClick={onLiveDemo}>
                <Play size={14} /> Open Live Demo
              </button>
            </motion.div>

            <motion.div
              className="tq-hero-meta"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.3 }}
            >
              <span><Check size={14} color="#0E6B4B" /> 0% Order Commission</span>
              <span><ShieldCheck size={14} color="#0E6B4B" /> Signed HMAC QR Security</span>
              <span><Printer size={14} color="#0E6B4B" /> Instant Thermal KOT</span>
            </motion.div>
          </div>

          {/* Right Interactive Obsidian Demo Console */}
          <motion.div
            className="tq-hero-stage"
            initial={{ opacity: 0, y: 26, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.72, delay: 0.12, ease: LUXURY_EASE }}
          >
            <div className="tq-stage-topbar">
              <div className="tq-live-pill">
                <span className="tq-live-dot" /> Try Live Order Flow
              </div>
              <span style={{ fontSize: '0.72rem', color: '#8CA097', fontWeight: 600 }}>
                Interactive Preview
              </span>
            </div>

            {/* Segmented Vertical Switcher with Framer Motion shared layoutId */}
            <div className="tq-stage-tabs" role="tablist" aria-label="Venue type">
              {Object.values(HERO_VERTICALS).map(v => {
                const Icon = v.icon;
                const isActive = activeKey === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`tq-stage-tab ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setFiredOrder(null);
                      onSelectIndustry?.(v.id);
                    }}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="hero-stage-pill"
                        className="tq-stage-tab-pill"
                        transition={LUXURY_SPRING}
                      />
                    )}
                    <Icon size={13} />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={active.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.28, ease: LUXURY_EASE }}
              >
                <div className="tq-stage-photo">
                  <img src={active.photo} alt={`${active.venue} QR Standee`} />
                  <div className="tq-stage-photo-scrim">
                    <div style={{ fontSize: '0.68rem', letterSpacing: '0.1em', textTransform: 'uppercase', color: '#E8CF96', fontWeight: 700 }}>
                      {active.space}
                    </div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#FAF8F3' }}>
                      {active.venue}
                    </div>
                  </div>
                </div>

                <div className="tq-stage-demo-card">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
                    {active.items.map(it => (
                      <div key={it.id} className="tq-demo-item">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#F6F3EC', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {it.name}
                          </div>
                          <div className="tq-tabular" style={{ fontSize: '0.73rem', color: '#D6B875', fontWeight: 700 }}>
                            ₹{it.price}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <button type="button" className="tq-qty-btn" aria-label={`Decrease ${it.name}`} onClick={() => adjustQty(it.id, -1)}>−</button>
                          <span className="tq-tabular" style={{ fontSize: '0.82rem', fontWeight: 800, minWidth: '16px', textAlign: 'center' }}>{qtys[it.id] || 0}</span>
                          <button type="button" className="tq-qty-btn" aria-label={`Increase ${it.name}`} onClick={() => adjustQty(it.id, 1)}>+</button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ fontSize: '0.68rem', color: '#9EB0A8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Order Total</div>
                      <div className="tq-tabular" style={{ fontSize: '1.2rem', fontWeight: 800, color: '#FAF8F3' }}>
                        ₹{totalAmount.toLocaleString('en-IN')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="tq-btn tq-btn-champagne"
                      disabled={totalItems === 0}
                      onClick={handleFire}
                      style={{ padding: '10px 18px', minHeight: '42px', fontSize: '0.83rem', opacity: totalItems === 0 ? 0.5 : 1 }}
                    >
                      {firedOrder ? 'Send Again' : 'Send Live KOT'} <ArrowRight size={14} />
                    </button>
                  </div>

                  <AnimatePresence>
                    {firedOrder && (
                      <motion.div
                        className="tq-kds-toast"
                        initial={{ opacity: 0, y: 8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={LUXURY_SPRING}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <Bell size={15} style={{ flexShrink: 0 }} />
                          <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Order {firedOrder.token} dispatched to {firedOrder.station}
                          </span>
                        </div>
                        <span className="tq-tabular" style={{ fontWeight: 800, color: '#6EE7B7', flexShrink: 0 }}>
                          0.4s
                        </span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
