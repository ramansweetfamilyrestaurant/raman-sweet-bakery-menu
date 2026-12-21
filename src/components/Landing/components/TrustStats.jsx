import React from 'react';
import { ShieldCheck, Percent, Smartphone, Languages, Clock } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function TrustStats({ trialDays = 16 }) {
  const items = [
    { icon: Percent, val: '0%', lbl: 'Order Commission' },
    { icon: ShieldCheck, val: 'HMAC-SHA256', lbl: 'Signed QR Security' },
    { icon: Smartphone, val: '4 Staff Apps', lbl: 'Waiter · KDS · Hotel · Runner' },
    { icon: Languages, val: 'EN + हिंदी', lbl: 'Instant Bilingual Menu' },
    { icon: Clock, val: `${trialDays} Days`, lbl: 'Zero-Risk Free Trial' }
  ];

  return (
    <section className="tq-trustbar" aria-label="Platform highlights">
      <div className="tq-container">
        <Reveal y={14}>
          <div className="tq-trustbar-grid">
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <div key={it.lbl} className="tq-trustbar-item">
                  <div className="tq-trustbar-val tq-tabular">
                    <Icon size={16} color="#8F6D2E" strokeWidth={2.2} />
                    <span>{it.val}</span>
                  </div>
                  <div className="tq-trustbar-lbl">{it.lbl}</div>
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
