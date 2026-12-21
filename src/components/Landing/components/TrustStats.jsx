import React from 'react';
import { Percent, Printer, Languages, Smartphone } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function TrustStats() {
  const items = [
    { icon: Percent, title: '0% Commission', desc: 'Keep 100% of every table, room, and counter order.' },
    { icon: Printer, title: 'Instant Kitchen KOT', desc: 'Orders alert your kitchen screen and print in seconds.' },
    { icon: Languages, title: 'English & Hindi', desc: 'Guests switch languages with one tap — no app download.' },
    { icon: Smartphone, title: 'Direct UPI Payouts', desc: 'Money settles straight to your PhonePe or UPI account.' }
  ];

  return (
    <section className="tq-highlights" aria-label="Platform highlights">
      <div className="tq-container">
        <Reveal y={12}>
          <div className="tq-highlights-box">
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <div key={it.title} className="tq-highlight-item">
                  <div className="tq-highlight-title">
                    <Icon size={16} color="#0E6B4B" strokeWidth={2.2} />
                    <span>{it.title}</span>
                  </div>
                  <p className="tq-highlight-desc">{it.desc}</p>
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
