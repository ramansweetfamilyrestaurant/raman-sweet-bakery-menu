import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Flame, Smartphone, Star, Printer, BarChart3, Languages, Check, Shield } from 'lucide-react';
import { Reveal, StaggerGrid, StaggerItem, LUXURY_SPRING } from './motionPrimitives';

export default function Features() {
  const [lang, setLang] = useState('en');
  const [rating, setRating] = useState(5);

  const steps = [
    { num: '01', title: 'Register venue', desc: 'Pick Restaurant, Hotel, or Cinema in under a minute.' },
    { num: '02', title: 'Add menu & spaces', desc: 'Upload dishes, portions, combos, rooms, or seats.' },
    { num: '03', title: 'Print signed QR', desc: 'Export print-ready standees with HMAC security.' },
    { num: '04', title: 'Serve live', desc: 'Instant alerts, KDS dispatch, thermal KOT & direct UPI.' }
  ];

  const menuSample = lang === 'en'
    ? [
        { name: 'Paneer Tikka Masala', meta: 'Half / Full', price: '₹280' },
        { name: 'Butter Garlic Naan', meta: 'Fresh Tandoor', price: '₹75' }
      ]
    : [
        { name: 'पनीर टिक्का मसाला', meta: 'हाफ / फुल', price: '₹280' },
        { name: 'बटर गार्लिक नान', meta: 'ताज़ा तंदूर', price: '₹75' }
      ];

  return (
    <section id="features" className="tq-section">
      <div className="tq-container">
        <Reveal className="tq-section-head">
          <span className="tq-eyebrow">Built for Real Floors</span>
          <h2 className="tq-h2">
            Every operation,{' '}
            <span className="tq-serif-italic" style={{ color: '#0E6B4B' }}>orchestrated</span>{' '}
            in one calm workspace.
          </h2>
          <p className="tq-lead">
            From first QR scan to kitchen dispatch, waiter pickup, GST settlement, and Google Maps reviews — without juggling five disconnected tools.
          </p>
        </Reveal>

        <StaggerGrid className="tq-bento">
          {/* Card 1: Dark Feature Flagship (7 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-dark tq-bento-7">
            <div>
              <span className="tq-icon-badge tq-icon-badge-gold"><Flame size={19} /></span>
              <h3 className="tq-bento-title" style={{ color: '#FAF8F3' }}>
                Waiter, KDS, Hotel &amp; Runner Apps
              </h3>
              <p className="tq-bento-desc">
                Dedicated browser-based apps with audio sirens, PIN sign-in, single-device lock, and real-time status handoffs — zero app-store installs.
              </p>
            </div>
            <div className="tq-mini-queue">
              <div className="tq-mini-ticket">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#FAF8F3', fontWeight: 700 }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#F59E0B' }} />
                  Table 04 · Paneer Masala ×1
                </span>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#FDE68A' }}>PREPARING</span>
              </div>
              <div className="tq-mini-ticket">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#FAF8F3', fontWeight: 700 }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#60A5FA' }} />
                  Room 302 · Club Sandwich ×2
                </span>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#93C5FD' }}>DISPATCHED</span>
              </div>
              <div className="tq-mini-ticket">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#FAF8F3', fontWeight: 700 }}>
                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10B981' }} />
                  Audi 2 / E-14 · Popcorn Tub ×1
                </span>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6EE7B7' }}>READY</span>
              </div>
            </div>
          </StaggerItem>

          {/* Card 2: Bilingual Smart Menu (5 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-5">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <span className="tq-icon-badge"><Languages size={19} /></span>
                <div className="tq-segmented tq-segmented-light" style={{ padding: '3px' }}>
                  {['en', 'hi'].map(code => (
                    <button
                      key={code}
                      type="button"
                      className={`tq-seg-btn ${lang === code ? 'active' : ''}`}
                      onClick={() => setLang(code)}
                      style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                    >
                      {lang === code && (
                        <motion.span layoutId="bento-lang-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                      )}
                      {code === 'en' ? 'EN' : 'हिंदी'}
                    </button>
                  ))}
                </div>
              </div>
              <h3 className="tq-bento-title">Bilingual Smart Menus</h3>
              <p className="tq-bento-desc">
                Half/full portions, bakery weights (250g/500g/1kg), and instant English ↔ Hindi switching.
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {menuSample.map(item => (
                <div
                  key={item.name}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '10px 12px', borderRadius: '12px',
                    background: '#F6F5F0', border: '1px solid rgba(17,22,20,0.06)'
                  }}
                >
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#111614' }}>{item.name}</div>
                    <div style={{ fontSize: '0.72rem', color: '#58635E' }}>{item.meta}</div>
                  </div>
                  <strong className="tq-tabular" style={{ fontSize: '0.86rem', color: '#0E6B4B' }}>{item.price}</strong>
                </div>
              ))}
            </div>
          </StaggerItem>

          {/* Card 3: Interactive Star Review Booster (4 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-4">
            <div>
              <span className="tq-icon-badge"><Star size={19} /></span>
              <h3 className="tq-bento-title">Smart Review Routing</h3>
              <p className="tq-bento-desc">
                Happy guests go straight to Google Maps with AI-assisted drafts. Low ratings route privately to your inbox.
              </p>
            </div>
            <div style={{ borderRadius: '14px', padding: '14px', background: '#F6F5F0', border: '1px solid rgba(17,22,20,0.07)' }}>
              <div style={{ display: 'flex', gap: '4px', marginBottom: '8px' }}>
                {[1, 2, 3, 4, 5].map(s => (
                  <button
                    key={s}
                    type="button"
                    aria-label={`Rate ${s} stars`}
                    onClick={() => setRating(s)}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: s <= rating ? '#C8A45D' : '#CBD5CE' }}
                  >
                    <Star size={18} fill={s <= rating ? '#C8A45D' : 'none'} />
                  </button>
                ))}
              </div>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: rating >= 4 ? '#0E6B4B' : '#8F6D2E' }}>
                {rating >= 4
                  ? `${rating}-star guest → Google Maps prompt`
                  : `${rating}-star feedback → Private owner alert`}
              </div>
            </div>
          </StaggerItem>

          {/* Card 4: Thermal KOT & GST (4 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-4">
            <div>
              <span className="tq-icon-badge"><Printer size={19} /></span>
              <h3 className="tq-bento-title">Thermal KOT &amp; GST Bills</h3>
              <p className="tq-bento-desc">
                USB &amp; Bluetooth ESC/POS printing, dual kitchen + counter routing, Charge-to-Room folios, and day-closing slips.
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8rem', color: '#37423C', fontWeight: 600 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={14} color="#0E6B4B" /> 58mm &amp; 80mm thermal rolls</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={14} color="#0E6B4B" /> Dual Kitchen + Billing routing</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Check size={14} color="#0E6B4B" /> GST invoices &amp; hotel stay bills</span>
            </div>
          </StaggerItem>

          {/* Card 5: Analytics & Direct UPI (4 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-4">
            <div>
              <span className="tq-icon-badge"><BarChart3 size={19} /></span>
              <h3 className="tq-bento-title">Live Revenue Analytics</h3>
              <p className="tq-bento-desc">
                Daily revenue, peak hours, top dishes, and one-click CSV / Excel exports straight from your dashboard.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '48px', paddingTop: '6px' }} aria-hidden="true">
              {[34, 52, 46, 68, 60, 84, 96].map((h, i) => (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: `${h}%`,
                    borderRadius: '6px 6px 2px 2px',
                    background: i === 6
                      ? 'linear-gradient(180deg, #C8A45D, #8F6D2E)'
                      : 'rgba(14, 107, 75, 0.22)'
                  }}
                />
              ))}
            </div>
          </StaggerItem>

          {/* Card 6: Wide Architecture Strip (12 cols) */}
          <StaggerItem className="tq-bento-card tq-bento-12" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: '20px', padding: '22px 26px', background: '#F6F5F0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 320px' }}>
              <span className="tq-icon-badge"><Shield size={19} /></span>
              <div>
                <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#111614' }}>
                  Zero commission · Direct PhonePe &amp; UPI settlements
                </div>
                <div style={{ fontSize: '0.84rem', color: '#58635E' }}>
                  Every outlet runs isolated with GPS presence checks, HMAC-signed QR tokens, and server-side RBAC.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '0.76rem', fontWeight: 700, color: '#071A12' }}>
              <span style={{ padding: '6px 12px', borderRadius: '999px', background: '#FFF', border: '1px solid rgba(17,22,20,0.09)' }}>
                <Smartphone size={12} style={{ verticalAlign: '-2px', marginRight: '4px' }} /> Zero App Download
              </span>
              <span style={{ padding: '6px 12px', borderRadius: '999px', background: '#FFF', border: '1px solid rgba(17,22,20,0.09)' }}>
                <Check size={12} style={{ verticalAlign: '-2px', marginRight: '4px', color: '#0E6B4B' }} /> Multi-Space Ready
              </span>
            </div>
          </StaggerItem>
        </StaggerGrid>

        {/* Compact 4-Step Launch Timeline */}
        <Reveal delay={0.08}>
          <div className="tq-steps-strip">
            {steps.map(s => (
              <div key={s.num} className="tq-step-card">
                <div className="tq-step-num">{s.num}</div>
                <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#111614', margin: '6px 0 4px' }}>{s.title}</div>
                <div style={{ fontSize: '0.82rem', color: '#58635E', lineHeight: 1.5 }}>{s.desc}</div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
