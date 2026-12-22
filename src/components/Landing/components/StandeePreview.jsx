import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Utensils, Building2, Film, Check, Printer, Download, CheckCircle2 } from 'lucide-react';
import { Reveal, TiltSurface, LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const HARDWARE_DATA = {
  restaurant: {
    id: 'restaurant',
    label: 'Restaurant Table',
    icon: Utensils,
    defaultBrand: 'Royal Spice Bistro',
    spotOptions: ['Table 04', 'Table 08', 'Table 12'],
    eyebrow: 'Live Standee Preview',
    titlePre: 'Type your name — watch your',
    titleEm: 'standee & bill print live.',
    desc: 'Download a real print-ready standee PNG with your name, paired with instant KOT slips and GST tax bills on any 58mm/80mm Bluetooth or USB thermal printer.',
    points: [
      'Print-ready standees auto-numbered for every table',
      'Instant kitchen KOT & GST tax bills on thermal printers',
      'One-tap waiter call, water & bill requests'
    ],
    kotItems: [
      { qty: 1, name: 'Paneer Butter Masala', price: 340 },
      { qty: 3, name: 'Butter Garlic Naan', price: 210 },
      { qty: 1, name: 'Sweet Lassi', price: 140 }
    ],
    receiptFoot: 'Kitchen Printer · Printed',
    gstLabel: 'CGST 2.5% + SGST 2.5%',
    taxRate: 0.05
  },
  hotel: {
    id: 'hotel',
    label: 'Hotel Suite',
    icon: Building2,
    defaultBrand: 'Grand Palace Suites',
    spotOptions: ['Suite 302', 'Villa 08', 'Room 514'],
    eyebrow: 'Live Tent Card Preview',
    titlePre: 'Calm bedside QR cards for',
    titleEm: '24×7 in-room dining.',
    desc: 'Replace paper room folders with room-mapped QR cards for dining, housekeeping, and one-click Charge-to-Room checkout folios.',
    points: [
      'Unique room QR code for every suite & villa',
      'Charge orders directly to the guest stay bill',
      'Instant pantry & housekeeping staff alerts'
    ],
    kotItems: [
      { qty: 2, name: 'Club Sandwich', price: 500 },
      { qty: 2, name: 'Fresh Orange Juice', price: 240 },
      { qty: 1, name: 'Req: Extra Towels', price: 0 }
    ],
    receiptFoot: 'Floor 3 Pantry · Stay Bill',
    gstLabel: 'CGST 2.5% + SGST 2.5%',
    taxRate: 0.05
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema Seat',
    icon: Film,
    defaultBrand: 'Starview Multiplex',
    spotOptions: ['Audi 2 · E-14', 'Audi 1 · B-03', 'VIP · A-07'],
    eyebrow: 'Live Seat Badge Preview',
    titlePre: 'Handle the 15-minute',
    titleEm: 'intermission rush smoothly.',
    desc: 'Moviegoers scan armrest QR badges and get popcorn, nachos, and drinks delivered straight to their Audi, Row & Seat.',
    points: [
      'Compact Audi, Row & Seat QR armrest badges',
      'Smart interval rush prep for snack counters',
      'Runner delivery confirmation with 4-digit code'
    ],
    kotItems: [
      { qty: 1, name: 'Caramel Popcorn Tub', price: 260 },
      { qty: 2, name: 'Cold Coffee Bottle', price: 180 },
      { qty: 1, name: 'Nachos & Salsa', price: 150 }
    ],
    receiptFoot: 'Runner #04 · Intermission',
    gstLabel: 'CGST 2.5% + SGST 2.5%',
    taxRate: 0.05
  }
};

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}

function downloadStandeePng(brand, spot) {
  return new Promise((resolve) => {
    try {
      const W = 900;
      const H = 1220;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(false);

      // Rich Forest Gradient Background
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#0F3022');
      bg.addColorStop(0.6, '#071A12');
      bg.addColorStop(1, '#04100B');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Inner Champagne Hairline Border
      ctx.strokeStyle = 'rgba(226, 198, 134, 0.72)';
      ctx.lineWidth = 6;
      drawRoundRect(ctx, 36, 36, W - 72, H - 72, 34);
      ctx.stroke();

      // Top Eyebrow
      ctx.fillStyle = '#EBD4A2';
      ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SCAN TO VIEW MENU & ORDER', W / 2, 138);

      // Venue Name
      ctx.fillStyle = '#FAF8F3';
      ctx.font = 'italic 700 58px Georgia, serif';
      const safeBrand = String(brand || 'TouchQR Demo').slice(0, 26);
      ctx.fillText(safeBrand, W / 2, 224, W - 140);

      // Gold Divider
      ctx.fillStyle = '#C8A45D';
      ctx.fillRect(W / 2 - 58, 258, 116, 4);

      // White QR Card
      ctx.fillStyle = '#FFFFFF';
      drawRoundRect(ctx, W / 2 - 225, 316, 450, 450, 32);
      ctx.fill();

      const finishAndDownload = () => {
        // Spot Pill
        ctx.fillStyle = '#EBD4A2';
        drawRoundRect(ctx, W / 2 - 145, 822, 290, 68, 34);
        ctx.fill();

        ctx.fillStyle = '#071A12';
        ctx.font = '800 30px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.fillText(String(spot).toUpperCase(), W / 2, 867);

        // Steps Footer
        ctx.fillStyle = 'rgba(235, 240, 237, 0.85)';
        ctx.font = '600 23px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.fillText('1. Open Camera   ·   2. Scan QR   ·   3. Order & Pay UPI', W / 2, 976);

        ctx.fillStyle = 'rgba(200, 164, 93, 0.82)';
        ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.fillText('SAMPLE STANDEE  ·  POWERED BY TOUCHQR.IN', W / 2, 1110);

        const slug = safeBrand.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'venue';
        const spotSlug = String(spot).toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const link = document.createElement('a');
        link.download = `${slug}-${spotSlug}-standee.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        resolve(true);
      };

      const qrImg = new Image();
      qrImg.onload = () => {
        ctx.drawImage(qrImg, W / 2 - 190, 351, 380, 380);
        finishAndDownload();
      };
      qrImg.onerror = () => finishAndDownload();
      qrImg.src = '/images/landing/demo-qr.svg';
    } catch {
      resolve(false);
    }
  });
}

export default function StandeePreview({ selectedIndustry = 'restaurant', onSelectIndustry }) {
  const activeKey = HARDWARE_DATA[selectedIndustry] ? selectedIndustry : 'restaurant';
  const current = HARDWARE_DATA[activeKey];
  const [customBrand, setCustomBrand] = useState(current.defaultBrand);
  const [spotIdx, setSpotIdx] = useState(0);
  const [printCount, setPrintCount] = useState(1);
  const [slipMode, setSlipMode] = useState('kot'); // 'kot' | 'gst'
  const [printerCheck, setPrinterCheck] = useState('bt58');
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    setCustomBrand(current.defaultBrand);
    setSpotIdx(0);
    setPrintCount((c) => c + 1);
  }, [activeKey, current.defaultBrand]);

  const activeSpot = current.spotOptions[spotIdx] || current.spotOptions[0];
  const displayBrand = customBrand.trim() || current.defaultBrand;

  const subtotal = current.kotItems.reduce((sum, item) => sum + item.price, 0);
  const halfTax = Math.round(subtotal * (current.taxRate / 2));
  const grandTotal = subtotal + halfTax * 2;

  const handleDownloadSample = async () => {
    if (downloading) return;
    setDownloading(true);
    const ok = await downloadStandeePng(displayBrand, activeSpot);
    setDownloading(false);
    if (ok) {
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2600);
    }
  };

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

            <motion.div
              key={current.id}
              initial={{ opacity: 0.75, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: LUXURY_EASE }}
            >
                <h2 className="tq-h2 tq-h2-dark" style={{ marginTop: '20px' }}>
                  {current.titlePre} <em>{current.titleEm}</em>
                </h2>
                <p className="tq-lead tq-lead-dark" style={{ maxWidth: '480px', marginBottom: '20px' }}>
                  {current.desc}
                </p>

                {/* Live Standee Customizer Controls */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '22px' }}>
                  <label htmlFor="tq-standee-name" style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#E8CF96' }}>
                    Preview your venue name on the standee
                  </label>
                  <input
                    id="tq-standee-name"
                    type="text"
                    maxLength={28}
                    value={customBrand}
                    onChange={(e) => setCustomBrand(e.target.value)}
                    placeholder="e.g. Sharma Cafe & Kitchen"
                    className="tq-hw-input"
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                    {current.spotOptions.map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => { setSpotIdx(idx); setPrintCount((c) => c + 1); }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '999px',
                          border: idx === spotIdx ? '1px solid #E8CF96' : '1px solid rgba(255,255,255,0.18)',
                          background: idx === spotIdx ? 'rgba(200,164,93,0.22)' : 'rgba(255,255,255,0.06)',
                          color: idx === spotIdx ? '#FAF8F3' : '#A8B8B0',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>

                  {/* Action Row: Print KOT / GST Toggle + Download Real Sample PNG */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '9px', alignItems: 'center', marginTop: '4px' }}>
                    <button
                      type="button"
                      className="tq-btn tq-btn-champagne"
                      onClick={() => setPrintCount((c) => c + 1)}
                      style={{ minHeight: '38px', padding: '7px 15px', fontSize: '0.78rem' }}
                    >
                      <Printer size={13} /> Test Print {slipMode === 'gst' ? 'GST Bill' : 'KOT'}
                    </button>

                    <button
                      type="button"
                      className="tq-btn tq-btn-ghost-dark"
                      onClick={handleDownloadSample}
                      disabled={downloading}
                      style={{ minHeight: '38px', padding: '7px 15px', fontSize: '0.78rem' }}
                    >
                      {downloaded ? (
                        <><CheckCircle2 size={13} color="#6EE7B7" /> Downloaded PNG!</>
                      ) : (
                        <><Download size={13} /> Download Standee PNG</>
                      )}
                    </button>
                  </div>
                </div>

                <div className="tq-hw-checklist" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {current.points.map(pt => (
                    <div key={pt} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#E2EBE6', fontSize: '0.88rem', fontWeight: 500 }}>
                      <span style={{
                        width: '20px', height: '20px', borderRadius: '50%',
                        background: 'rgba(200,164,93,0.18)', border: '1px solid rgba(200,164,93,0.45)',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                      }}>
                        <Check size={11} color="#E7CE94" strokeWidth={2.8} />
                      </span>
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>

                {/* Quick "Will my printer work?" compatibility check */}
                <div className="tq-hw-printer-box" style={{ marginTop: '20px', padding: '12px 14px', borderRadius: '14px', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(200,164,93,0.22)' }}>
                  <div style={{ fontSize: '0.67rem', fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#E8CF96', marginBottom: '8px' }}>
                    Will my printer work?
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {[
                      { id: 'bt58', label: 'Bluetooth 58mm' },
                      { id: 'usb80', label: 'USB 80mm / PC' },
                      { id: 'none', label: 'No printer yet' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPrinterCheck(opt.id)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          border: printerCheck === opt.id ? '1px solid #E8CF96' : '1px solid rgba(255,255,255,0.16)',
                          background: printerCheck === opt.id ? 'rgba(200,164,93,0.22)' : 'transparent',
                          color: printerCheck === opt.id ? '#FAF8F3' : '#A8B8B0',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          fontFamily: 'inherit'
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#D2DCD7', lineHeight: 1.45 }}>
                    {printerCheck === 'bt58' && 'Works directly from Android Chrome or tablet — pair once over Bluetooth and print KOT slips in under a second.'}
                    {printerCheck === 'usb80' && 'Works with standard 80mm USB thermal printers via Windows/Mac Chrome or our local print bridge.'}
                    {printerCheck === 'none' && 'Start with ₹0 hardware: use any spare Android phone or tablet as your live Kitchen Display Screen with sound alerts.'}
                  </div>
                </div>
              </motion.div>
          </Reveal>

          <Reveal delay={0.08}>
            <div className="tq-standee-stage">
              {/* Live Branded Acrylic Tabletop Standee with 3D Tilt & QR Scan Sweep */}
              <TiltSurface maxTilt={4.5} glareOpacity={0.16} style={{ width: 'min(100%, 300px)', borderRadius: '20px 20px 6px 6px' }}>
                <motion.div
                  className="tq-acrylic-standee"
                  key={`${activeKey}-${spotIdx}`}
                  initial={{ opacity: 0.7, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={LUXURY_SPRING}
                  style={{ width: '100%' }}
                >
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: '#E8CF96', marginBottom: '4px' }}>
                    Scan to Order
                  </div>
                  <div style={{ fontSize: '1.05rem', fontFamily: 'var(--tq-font-serif)', fontStyle: 'italic', fontWeight: 600, color: '#FAF8F3', marginBottom: '12px', lineHeight: 1.2, overflowWrap: 'anywhere' }}>
                    {displayBrand}
                  </div>
                  <div style={{ position: 'relative', overflow: 'hidden', background: '#FFFFFF', padding: '10px', borderRadius: '14px', display: 'inline-block', boxShadow: '0 8px 20px rgba(0,0,0,0.35)' }}>
                    <img className="tq-standee-qr" src="/images/landing/demo-qr.svg" alt="Live QR standee preview" loading="lazy" decoding="async" style={{ width: '112px', height: '112px', display: 'block' }} />
                    <span className="tq-scan-laser" aria-hidden="true" />
                  </div>
                  <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'center' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#071A12', background: 'linear-gradient(135deg, #EBD4A2, #C8A45D)', padding: '4px 12px', borderRadius: '999px' }}>
                      {activeSpot}
                    </span>
                  </div>
                  <div style={{ marginTop: '9px', fontSize: '0.58rem', color: 'rgba(226,235,230,0.58)', letterSpacing: '0.06em' }}>
                    Powered by TouchQR · 0% Fee
                  </div>
                </motion.div>
              </TiltSurface>
              <div className="tq-acrylic-base" aria-hidden="true" />

              {/* KOT Slip vs GST Tax Bill Switch */}
              <div className="tq-slip-mode-toggle" role="group" aria-label="Receipt preview format">
                <button
                  type="button"
                  className={`tq-slip-mode-btn ${slipMode === 'kot' ? 'active' : ''}`}
                  onClick={() => { setSlipMode('kot'); setPrintCount((c) => c + 1); }}
                >
                  KOT Slip
                </button>
                <button
                  type="button"
                  className={`tq-slip-mode-btn ${slipMode === 'gst' ? 'active' : ''}`}
                  onClick={() => { setSlipMode('gst'); setPrintCount((c) => c + 1); }}
                >
                  GST Tax Bill
                </button>
              </div>

              {/* Animated Thermal Printer Slot + Feeding Receipt */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                <div className="tq-printer-slot" aria-hidden="true" />
                <div style={{ overflow: 'hidden', display: 'flex', justifyContent: 'center', width: '100%', paddingBottom: '10px' }}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={`${slipMode}-${printCount}`}
                      className="tq-printed-slip"
                      initial={{ y: -88, opacity: 0.35 }}
                      animate={{ y: 0, opacity: 1, transition: { duration: 0.5, ease: LUXURY_EASE } }}
                      exit={{ y: 16, opacity: 0, transition: { duration: 0.16, ease: LUXURY_EASE } }}
                    >
                      <div style={{ textAlign: 'center', fontWeight: 800, fontSize: '0.72rem', marginBottom: '2px', overflowWrap: 'anywhere' }}>
                        {displayBrand.toUpperCase()}
                      </div>
                      {slipMode === 'gst' && (
                        <div style={{ textAlign: 'center', fontSize: '0.58rem', color: '#64748B', marginBottom: '4px' }}>
                          TAX INVOICE · SAMPLE GST BILL
                        </div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px dashed rgba(17,22,20,0.28)', paddingBottom: '5px', marginBottom: '7px', fontWeight: 700, fontSize: '0.64rem' }}>
                        <span>{activeSpot.toUpperCase()}</span>
                        <span style={{ color: '#64748B' }}>{slipMode === 'gst' ? `INV #${2000 + printCount}` : `KOT #${100 + printCount}`}</span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginBottom: '7px', color: '#1F2937' }}>
                        {current.kotItems.map(item => (
                          <div key={item.name} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                            <span>{item.qty}× {item.name}</span>
                            {slipMode === 'gst' && (
                              <span className="tq-tabular">{item.price === 0 ? 'FREE' : `₹${item.price}`}</span>
                            )}
                          </div>
                        ))}
                      </div>

                      {slipMode === 'gst' ? (
                        <div style={{ borderTop: '1px dashed rgba(17,22,20,0.28)', paddingTop: '5px', display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.64rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                            <span>Subtotal</span>
                            <span className="tq-tabular">₹{subtotal}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                            <span>CGST 2.5%</span>
                            <span className="tq-tabular">₹{halfTax}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                            <span>SGST 2.5%</span>
                            <span className="tq-tabular">₹{halfTax}</span>
                          </div>
                          <div style={{ borderTop: '1px dashed rgba(17,22,20,0.28)', marginTop: '3px', paddingTop: '4px', display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '0.7rem', color: '#111C17' }}>
                            <span>GRAND TOTAL</span>
                            <span className="tq-tabular">₹{grandTotal}</span>
                          </div>
                          <div style={{ textAlign: 'center', fontSize: '0.58rem', color: '#0E6B4B', fontWeight: 700, marginTop: '2px' }}>
                            PAID VIA UPI · 0% COMMISSION
                          </div>
                        </div>
                      ) : (
                        <div style={{ borderTop: '1px dashed rgba(17,22,20,0.28)', paddingTop: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: '0.66rem' }}>
                          <span style={{ color: '#0E6B4B' }}>{current.receiptFoot}</span>
                          <span className="tq-tabular">₹{subtotal}</span>
                        </div>
                      )}
                      <div className="tq-receipt-barcode" aria-hidden="true" />
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
