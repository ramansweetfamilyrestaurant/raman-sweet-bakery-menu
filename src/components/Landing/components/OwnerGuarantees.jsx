import React from 'react';
import { Headphones, ShieldCheck, Smartphone, ArrowRight } from 'lucide-react';
import { Reveal } from './motionPrimitives';

export default function OwnerGuarantees() {
  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const items = [
    {
      icon: Headphones,
      title: 'Guided setup support',
      desc: 'Need help uploading your menu, printing QR standees, or pairing a thermal printer? Our team helps you go live directly.',
      cta: 'Talk to support',
      onClick: () => navigateRoute('/contact')
    },
    {
      icon: ShieldCheck,
      title: 'Your money stays yours',
      desc: 'TouchQR plans are billed transparently via Cashfree. Customer food payments settle straight to your own PhonePe or UPI with 0% commission.',
      cta: 'See how security works',
      onClick: () => navigateRoute('/security')
    },
    {
      icon: Smartphone,
      title: 'Zero hardware lock-in',
      desc: 'Run everything on your existing phone, tablet, or laptop with any standard 58mm/80mm Bluetooth or USB printer. Cancel anytime.',
      cta: 'View refund policy',
      onClick: () => navigateRoute('/refund-policy')
    }
  ];

  return (
    <section className="tq-section" style={{ paddingTop: '0', paddingBottom: '56px' }}>
      <div className="tq-container">
        <div className="tq-guarantee-grid">
          {items.map((item, i) => {
            const Icon = item.icon;
            return (
              <Reveal key={item.title} delay={i * 0.05} style={{ height: '100%' }}>
                <div className="tq-guarantee-card" style={{ height: '100%' }}>
                  <div>
                    <span className="tq-soft-icon" style={{ marginBottom: '12px' }}>
                      <Icon size={18} />
                    </span>
                    <h3 style={{ margin: '0 0 6px', fontSize: '0.98rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                      {item.title}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--tq-muted)', lineHeight: 1.55 }}>
                      {item.desc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={item.onClick}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--tq-emerald)',
                      fontFamily: 'inherit',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      alignSelf: 'flex-start'
                    }}
                  >
                    <span>{item.cta}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
