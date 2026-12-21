import React from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, Play, Sparkles } from 'lucide-react';
import { Reveal, StaggerGrid, StaggerItem } from './motionPrimitives';

export default function TrustSection({ onStartTrial, onLiveDemo, trialDays = 16 }) {
  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDemo = () => {
    if (onLiveDemo) {
      onLiveDemo();
    } else {
      window.open('/touchqr-demo', '_blank', 'noopener,noreferrer');
    }
  };

  const cards = [
    {
      icon: ShieldCheck,
      title: 'Tenant Isolation & QR Security',
      body: 'Every outlet operates in an isolated tenant workspace with server-side role verification, bcrypt-hashed credentials, and HMAC-SHA256 signed QR tokens to prevent cross-table spoofing.',
      cta: 'Read Security Architecture',
      onClick: () => navigateRoute('/security')
    },
    {
      icon: Lock,
      title: 'Separated Billing & Food Payments',
      body: 'TouchQR SaaS subscriptions are billed transparently via Cashfree. Customer food order payments go directly to your own PhonePe Merchant account or UPI ID with zero TouchQR order commission.',
      cta: `Start ${trialDays}-Day Free Trial`,
      onClick: onStartTrial
    },
    {
      icon: Mail,
      title: 'Direct Support & Onboarding',
      body: 'Need help configuring your menu, thermal printer routing, or table QR standees? Reach our team directly through the support desk.',
      cta: 'Contact Support',
      onClick: () => navigateRoute('/contact')
    }
  ];

  return (
    <section id="trust" className="tq-section">
      <div className="tq-container">
        <StaggerGrid className="tq-trust-grid">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <StaggerItem key={card.title}>
                <div className="tq-trust-card" style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div className="tq-icon-badge" style={{ marginBottom: '16px' }}>
                      <Icon size={18} />
                    </div>
                    <h3 style={{ margin: '0 0 10px', fontSize: '1.08rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--tq-ink)' }}>
                      {card.title}
                    </h3>
                    <p style={{ margin: '0 0 18px', fontSize: '0.88rem', color: 'var(--tq-muted)', lineHeight: 1.6 }}>
                      {card.body}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={card.onClick}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--tq-emerald-deep)',
                      fontFamily: 'inherit',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      alignSelf: 'flex-start'
                    }}
                  >
                    <span>{card.cta}</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </StaggerItem>
            );
          })}
        </StaggerGrid>

        <Reveal delay={0.1}>
          <div className="tq-final-cta" style={{ marginTop: '56px' }}>
            <span className="tq-eyebrow tq-eyebrow-gold" style={{ marginBottom: '18px' }}>
              <Sparkles size={13} /> Zero Hardware Lock-In
            </span>
            <h2 className="tq-h2 tq-h2-dark" style={{ maxWidth: '640px', margin: '0 auto 14px', fontSize: 'clamp(2rem, 3.8vw, 3.1rem)' }}>
              Go live in under{' '}
              <span className="tq-serif-italic" style={{ color: '#E8CF96' }}>5 minutes.</span>
            </h2>
            <p className="tq-lead tq-lead-dark" style={{ maxWidth: '520px', margin: '0 auto 30px' }}>
              Launch your branded QR menu, kitchen display, and thermal printing today — with a {trialDays}-day free trial on monthly plans or 2 months free on yearly.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '12px' }}>
              <button type="button" className="tq-btn tq-btn-champagne" onClick={onStartTrial}>
                <span>Start {trialDays}-Day Free Trial</span>
                <ArrowRight size={16} />
              </button>
              <button type="button" className="tq-btn tq-btn-ghost-dark" onClick={handleDemo}>
                <Play size={15} />
                <span>Open Live Demo</span>
              </button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
