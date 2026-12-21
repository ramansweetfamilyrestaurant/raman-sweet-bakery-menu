import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Utensils, Building2, Film, Check, Printer, Sparkles } from 'lucide-react';
import { Reveal, LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HARDWARE_DATA = {
  restaurant: {
    id: 'restaurant',
    label: 'Restaurant Table',
    icon: Utensils,
    photo: '/images/landing/dining-standee.webp',
    eyebrow: 'Dine-In Standees',
    title: 'Acrylic table standees built for the room you designed.',
    desc: 'Download print-ready standees matching your brand palette, paired with instant ESC/POS kitchen tickets the moment guests tap order.',
    points: [
      'Print-ready PDF & vector SVG standees per table',
      '0.5-second kitchen KOT auto-cut on Bluetooth or USB',
      'Built-in waiter call, water & bill requests'
    ],
    receiptTitle: 'KOT #104 · TABLE 05',
    receiptTime: '10:42 AM',
    receiptItems: ['1× Paneer Butter Masala', '3× Butter Garlic Naan', '1× Sweet Lassi'],
    receiptFoot: 'Kitchen Station · Auto-Cut'
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel Suite',
    icon: Building2,
    photo: '/images/landing/hotel-tent.webp',
    eyebrow: 'Bedside Tent Cards',
    title: 'Calm bedside QR cards for 24×7 in-room service.',
    desc: 'Replace worn paper binders with room-mapped QR cards for dining, housekeeping, laundry pickup, and one-click stay bill checkout.',
    points: [
      'Unique room-encoded QR for every suite & villa',
      'Charge-to-room stay folio & printable check-out bill',
      'Direct pantry & butler dispatch without phone lines'
    ],
    receiptTitle: 'ROOM SERVICE · SUITE 302',
    receiptTime: '11:15 PM',
    receiptItems: ['2× Club Sandwich', '2× Fresh Orange Juice', 'Req: Extra Towels'],
    receiptFoot: 'Floor 3 Pantry · Room Folio'
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema Seat',
    icon: Film,
    photo: '/images/landing/cinema-armrest.webp',
    eyebrow: 'Armrest Seat Badges',
    title: 'Beat the 15-minute intermission rush effortlessly.',
    desc: 'Moviegoers scan spill-proof armrest QR badges and get popcorn, nachos, and drinks delivered directly to their exact Audi, Row & Seat.',
    points: [
      'Compact Audi, Row & Seat encoded armrest stickers',
      'Auto-fire interval rush batching for concessions KDS',
      'Runner app with double-claim lock & 4-digit code'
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
            <span className="tq-eyebrow tq-eyebrow-gold">
              <Sparkles size={13} /> {current.eyebrow}
            </span>

            <div style={{ marginTop: '18px' }}>
              <div className="tq-segmented" role="tablist" aria-label="Hardware venue">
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
                      <Icon size={14} />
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
                transition={{ duration: 0.3, ease: LUXURY_EASE }}
              >
                <h2 className="tq-h2 tq-h2-dark" style={{ marginTop: '22px' }}>
                  {current.title}
                </h2>
                <p className="tq-lead tq-lead-dark" style={{ maxWidth: '500px', marginBottom: '24px' }}>
                  {current.desc}
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {current.points.map(pt => (
                    <div key={pt} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#E2EBE6', fontSize: '0.92rem', fontWeight: 500 }}>
                      <span style={{
                        width: '22px', height: '22px', borderRadius: '50%',
                        background: 'rgba(200,164,93,0.18)', border: '1px solid rgba(200,164,93,0.45)',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Check size={12} color="#E7CE94" strokeWidth={3} />
                      </span>
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="tq-hardware-visual">
              <AnimatePresence mode="wait">
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.36, ease: LUXURY_EASE }}
                >
                  <div className="tq-hardware-photo">
                    <img src={current.photo} alt={current.title} />
                  </div>

                  <motion.div
                    className="tq-floating-receipt"
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.14, ...LUXURY_SPRING }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px dashed rgba(17,22,20,0.22)', paddingBottom: '6px', marginBottom: '8px', fontWeight: 800 }}>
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
                    <div style={{ borderTop: '1px dashed rgba(17,22,20,0.22)', paddingTop: '6px', fontSize: '0.68rem', color: '#0E6B4B', fontWeight: 700 }}>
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
