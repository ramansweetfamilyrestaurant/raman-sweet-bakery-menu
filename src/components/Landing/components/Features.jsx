import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QrCode, Flame, Receipt, Smartphone, Languages, Users, Utensils, Building2, Film, ArrowRight } from 'lucide-react';
import { Reveal, LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const VENUE_PREVIEWS = {
  restaurant: {
    id: 'restaurant',
    label: 'Restaurants & Cafes',
    icon: Utensils,
    ticketHeader: 'Table 04 · Dine-In',
    ticketStatus: 'Preparing',
    items: ['1× Paneer Tikka Masala', '2× Butter Garlic Naan', '1× Sweet Lassi'],
    total: '₹690',
    phoneTitle: 'Royal Spice Bistro',
    phoneSub: 'Scan, pick portions & order'
  },
  hotel: {
    id: 'hotel',
    label: 'Hotels & Resorts',
    icon: Building2,
    ticketHeader: 'Suite 302 · Room Service',
    ticketStatus: 'Dispatched',
    items: ['1× Club Sandwich', '2× Fresh Juice', 'Req: Extra Towels'],
    total: '₹740',
    phoneTitle: 'Grand Palace Suites',
    phoneSub: 'Order to room or charge stay bill'
  },
  cinema: {
    id: 'cinema',
    label: 'Cinemas & Multiplex',
    icon: Film,
    ticketHeader: 'Audi 2 · Row E · Seat 14',
    ticketStatus: 'Runner Assigned',
    items: ['1× Caramel Popcorn Tub', '2× Cold Coffee'],
    total: '₹590',
    phoneTitle: 'Starview Multiplex',
    phoneSub: 'Interval rush delivered to your seat'
  }
};

export default function Features({ selectedIndustry = 'restaurant', onSelectIndustry }) {
  const activeKey = VENUE_PREVIEWS[selectedIndustry] ? selectedIndustry : 'restaurant';
  const current = VENUE_PREVIEWS[activeKey];

  const pillars = [
    { icon: QrCode, title: 'Instant QR ordering', desc: 'Guests scan from their table, room, or seat — no app download.' },
    { icon: Flame, title: 'Kitchen screen or paper KOT', desc: 'Sound alerts and live order tickets keep staff moving smoothly.' },
    { icon: Receipt, title: 'GST bills & room folios', desc: 'Print clean thermal bills or add hotel orders to the guest stay bill.' },
    { icon: Smartphone, title: 'Direct UPI payments', desc: 'Accept PhonePe & UPI directly into your account with zero fees.' },
    { icon: Languages, title: 'Bilingual smart menus', desc: 'Switch between English & Hindi, plus 250g/500g/1kg bakery weights.' },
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
            {/* Left: Clean Multi-Device Product Preview */}
            <Reveal>
              <div className="tq-device-stage">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#5A6560' }}>
                    Live Workspace View
                  </span>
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
                          onClick={() => onSelectIndustry?.(v.id)}
                          style={{ padding: '5px 10px', fontSize: '0.74rem' }}
                        >
                          {active && (
                            <motion.span layoutId="showcase-venue-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                          )}
                          <Icon size={12} />
                          <span>{v.id === 'restaurant' ? 'Dining' : v.id === 'hotel' ? 'Hotel' : 'Cinema'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={current.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.24, ease: LUXURY_EASE }}
                  >
                    <div className="tq-device-tablet">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#111C17' }}>{current.ticketHeader}</span>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '3px 9px', borderRadius: '999px', background: '#EAF5F0', color: '#0E6B4B' }}>
                          {current.ticketStatus}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '0.8rem', color: '#5A6560', paddingBottom: '10px', borderBottom: '1px solid var(--tq-line)' }}>
                        {current.items.map(item => (
                          <div key={item}>{item}</div>
                        ))}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', fontSize: '0.82rem' }}>
                        <span style={{ color: '#5A6560' }}>Kitchen Display + Thermal KOT</span>
                        <strong className="tq-tabular" style={{ color: '#111C17', fontSize: '0.95rem' }}>{current.total}</strong>
                      </div>
                    </div>

                    <div className="tq-device-phone">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                        <div>
                          <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.07em', color: '#E8CF96', fontWeight: 700 }}>
                            Guest Browser Menu
                          </div>
                          <div style={{ fontSize: '0.96rem', fontWeight: 700, marginTop: '2px' }}>{current.phoneTitle}</div>
                          <div style={{ fontSize: '0.78rem', color: '#A5B5AE', marginTop: '2px' }}>{current.phoneSub}</div>
                        </div>
                        <span style={{ fontSize: '0.74rem', fontWeight: 700, padding: '6px 11px', borderRadius: '999px', background: 'rgba(200, 164, 93, 0.2)', color: '#E8CF96', whiteSpace: 'nowrap' }}>
                          0% Fee
                        </span>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </Reveal>

            {/* Right: Calm 2x3 Borderless Feature Grid */}
            <Reveal delay={0.08}>
              <span className="tq-pill-badge">Built for Real Hospitality</span>
              <h2 className="tq-h2">
                Everything your floor needs, without the clutter.
              </h2>
              <p className="tq-lead">
                Whether you run a 10-table cafe, a 60-room hotel, or a multiplex canteen — one simple system keeps guests happy and orders accurate.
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
              <h2 className="tq-h2">Go live in three simple steps.</h2>
            </div>
          </Reveal>

          <div className="tq-steps-grid">
            {steps.map((step, i) => (
              <Reveal key={step.num} delay={i * 0.06}>
                <div className="tq-step-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="tq-step-num tq-tabular">{step.num}</span>
                    {i < steps.length - 1 && (
                      <ArrowRight size={15} color="#9CA8A2" aria-hidden="true" />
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
