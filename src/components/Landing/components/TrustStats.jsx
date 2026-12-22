import React from 'react';
import { Percent, Printer, Smartphone, ShieldCheck, MessageCircle, Receipt, Bluetooth } from 'lucide-react';
import { Reveal, StaggerGrid, StaggerItem } from './motionPrimitives';

function BilingualIcon({ size = 16, color = '#0E6B4B' }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'baseline',
        justifyContent: 'center',
        gap: '1px',
        minWidth: `${size}px`,
        height: `${size}px`,
        fontSize: `${Math.round(size * 0.72)}px`,
        fontWeight: 800,
        lineHeight: 1,
        color,
        letterSpacing: '-0.02em',
        flexShrink: 0
      }}
    >
      A<span style={{ fontSize: `${Math.round(size * 0.8)}px` }}>अ</span>
    </span>
  );
}

export default function TrustStats({ lang = 'en' }) {
  const isHi = lang === 'hi';
  const items = [
    {
      icon: Percent,
      title: isHi ? '0% कमीशन' : '0% Commission',
      desc: isHi ? 'हर टेबल, रूम और काउंटर ऑर्डर की 100% कमाई आपकी।' : 'Keep 100% of every table, room, and counter order.'
    },
    {
      icon: Printer,
      title: isHi ? 'तुरंत किचन KOT' : 'Instant Kitchen KOT',
      desc: isHi ? 'किचन स्क्रीन पर अलर्ट और सेकंडों में प्रिंट स्लिप।' : 'Orders alert your kitchen screen and print in seconds.'
    },
    {
      icon: BilingualIcon,
      title: isHi ? 'English और हिंदी' : 'English & Hindi',
      desc: isHi ? 'ग्राहक बिना किसी ऐप डाउनलोड के भाषा बदल सकते हैं।' : 'Guests switch languages with one tap — no app download.'
    },
    {
      icon: Smartphone,
      title: isHi ? 'सीधा UPI पेमेंट' : 'Direct UPI Payouts',
      desc: isHi ? 'पैसा सीधे आपके PhonePe या UPI बैंक खाते में आता है।' : 'Money settles straight to your PhonePe or UPI account.'
    }
  ];

  const ecosystem = [
    { icon: Smartphone, label: 'PhonePe · GPay · Paytm · UPI' },
    { icon: ShieldCheck, label: 'Cashfree Billing' },
    { icon: ShieldCheck, label: '0% Commission' },
    { icon: Bluetooth, label: '58mm / 80mm KOT' },
    { icon: Receipt, label: 'GST Tax Ready' }
  ];

  return (
    <section className="tq-highlights" aria-label="Platform highlights">
      <div className="tq-container">
        <StaggerGrid className="tq-highlights-box">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <StaggerItem key={it.title} className="tq-highlight-item">
                <div className="tq-highlight-title">
                  <Icon size={16} color="#0E6B4B" strokeWidth={2.2} />
                  <span>{it.title}</span>
                </div>
                <p className="tq-highlight-desc">{it.desc}</p>
              </StaggerItem>
            );
          })}
        </StaggerGrid>

        <Reveal y={10} delay={0.08}>
          <div className="tq-ecosystem-strip" aria-label="Supported payments and hardware">
            <span className="tq-eco-label">Works natively with</span>
            <div className="tq-eco-items">
              {ecosystem.map(({ icon: Icon, label }) => (
                <span key={label} className="tq-eco-chip">
                  <Icon size={13} color="#0E6B4B" strokeWidth={2.2} />
                  <span>{label}</span>
                </span>
              ))}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
