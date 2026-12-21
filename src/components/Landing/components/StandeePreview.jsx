import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Utensils, Building2, Film, Check, Printer } from 'lucide-react';
import { Reveal, LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HARDWARE_DATA = {
  restaurant: {
    id: 'restaurant',
    label: 'Restaurant Table',
    icon: Utensils,
    photo: '/images/landing/dining-standee.webp',
    eyebrow: 'Dine-In Standees',
    title: 'Acrylic table standees matched to your dining room.',
    desc: 'Download print-ready standees per table, paired with instant kitchen tickets on any Bluetooth or USB thermal printer.',
    points: [
      'Print-ready PDF standees for every table',
      'Instant kitchen KOT slips on Bluetooth or USB printers',
      'One-tap waiter call, water & bill requests'
    ],
    receiptTitle: 'KOT #104 · TABLE 05',
    receiptTime: '10:42 AM',
    receiptItems: ['1× Paneer Butter Masala', '3× Butter Garlic Naan', '1× Sweet Lassi'],
    receiptFoot: 'Kitchen Printer · Printed'
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel Suite',
    icon: Building2,
    photo: '/images/landing/hotel-tent.webp',
    eyebrow: 'Bedside Tent Cards',
    title: 'Calm bedside QR cards for 24×7 in-room dining.',
    desc: 'Replace paper room folders with room-mapped QR cards for dining, housekeeping, and one-click stay bill checkout.',
    points: [
      'Unique room QR code for every suite & villa',
      'Charge orders directly to the guest stay bill',
      'Instant pantry & housekeeping staff alerts'
    ],
    receiptTitle: 'ROOM SERVICE · SUITE 302',
    receiptTime: '11:15 PM',
    receiptItems: ['2× Club Sandwich', '2× Fresh Orange Juice', 'Req: Extra Towels'],
    receiptFoot: 'Floor 3 Pantry · Stay Bill'
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema Seat',
    icon: Film,
    photo: '/images/landing/cinema-armrest.webp',
    eyebrow: 'Seat Armrest Badges',
    title: 'Handle the 15-minute intermission rush smoothly.',
    desc: 'Moviegoers scan armrest QR badges and get popcorn, nachos, and drinks delivered straight to their Audi, Row & Seat.',
    points: [
      'Compact Audi, Row & Seat QR armrest badges',
      'Smart interval rush prep for snack counters',
      'Runner delivery confirmation with 4-digit code'
    ],
    receiptTitle: 'SEAT #3054 · AUDI 2 / E-14',
    receiptTime: '08:35 PM',
    receiptItems: ['1× Caramel Popcorn Tub', '2× Cold Coffee Bottle', '1× Nachos & Salsa'],
    receiptFoot: 'Runner #04 · Intermission Rush'
  }
};

export default function StandeePreview({ selectedIndustry = 'restaurant', onSelectIndustry }) {
  const activeKey = HARDWARE_DATA[selectedIndustry] ? selectedIndustry : 'restaurant';
  const current = HARDWARE_DATA[activeKey];

  return (
    <section id="hardware" className="tq-section tq-section-dark">
      <div className="tq-container">
        <div className="tq-hardware-grid">
          <Reveal>
            <span className="tq-pill-badge tq-pill-badge-gold">
              {current.eyebrow}
            </span>

            <div style={{ marginTop: '16px' }}>
              <div className="tq-segmented tq-segmented-dark" role="tablist" aria-label="Hardware venue">
                {Object.values(HARDWARE_DATA).map(item => {
                  const Icon = item.icon;
                  const isActive = activeKey === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`tq-seg-btn ${isActive ? 'active' : ''}`}
                      onClick={() => onSelectIndustry?.(item.id)}
                    >
                      {isActive && (
                        <motion.span layoutId="hw-seg-pill" className="tq-seg-pill" transition={LUXURY_SPRING} />
                      )}
                      <Icon size={13} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={current.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: LUXURY_EASE }}
              >
                <h2 className="tq-h2 tq-h2-dark" style={{ marginTop: '20px' }}>
                  {current.title}
                </h2>
                <p className="tq-lead tq-lead-dark" style={{ maxWidth: '480px', marginBottom: '22px' }}>
                  {current.desc}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
                  {current.points.map(pt => (
                    <div key={pt} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#E2EBE6', fontSize: '0.9rem', fontWeight: 500 }}>
                      <span style={{
                        width: '21px', height: '21px', borderRadius: '50%',
                        background: 'rgba(200,164,93,0.18)', border: '1px solid rgba(200,164,93,0.45)',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Check size={12} color="#E7CE94" strokeWidth={2.8} />
                      </span>
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="tq-hardware-visual">
              <AnimatePresence mode="wait">
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.3, ease: LUXURY_EASE }}
                >
                  <div className="tq-hardware-photo">
                    <img src={current.photo} alt={current.title} />
                  </div>

                  <motion.div
                    className="tq-floating-receipt"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.12, ...LUXURY_SPRING }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px dashed rgba(17,22,20,0.2)', paddingBottom: '6px', marginBottom: '8px', fontWeight: 700 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        <Printer size={12} color="#0E6B4B" /> {current.receiptTitle}
                      </span>
                      <span style={{ color: '#64748B' }}>{current.receiptTime}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px', color: '#1F2937' }}>
                      {current.receiptItems.map(line => (
                        <div key={line}>{line}</div>
                      ))}
                    </div>
                    <div style={{ borderTop: '1px dashed rgba(17,22,20,0.2)', paddingTop: '6px', fontSize: '0.68rem', color: '#0E6B4B', fontWeight: 700 }}>
                      {current.receiptFoot}
                    </div>
                  </motion.div>
                </motion.div>
              </AnimatePresence>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
