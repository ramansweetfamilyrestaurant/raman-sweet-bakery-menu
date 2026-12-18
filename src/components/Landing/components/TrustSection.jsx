import React from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight } from 'lucide-react';

export default function TrustSection({ onStartTrial, trialDays = 16 }) {
  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <section id="trust" style={{ padding: '64px 0', background: '#F6F7F8', borderTop: '1px solid #E6E8EB', borderBottom: '1px solid #E6E8EB' }}>
      <div className="km-container">
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '20px',
          alignItems: 'stretch'
        }}>
          {/* Security Card */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '12px',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ShieldCheck size={18} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#171A1F' }}>
                Tenant Isolation &amp; QR Security
              </h3>
            </div>
            <p style={{ margin: '0 0 14px 0', fontSize: '0.875rem', color: '#667085', lineHeight: 1.55 }}>
              Every outlet operates in an isolated tenant workspace with server-side role verification, bcrypt-hashed credentials, and HMAC-SHA256 signed QR tokens to prevent cross-table spoofing.
            </p>
            <button
              type="button"
              onClick={() => navigateRoute('/security')}
              style={{ background: 'none', border: 'none', padding: 0, color: '#167A55', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              Read Security Architecture <ArrowRight size={14} />
            </button>
          </div>

          {/* Payment Separation Card */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '12px',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Lock size={18} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#171A1F' }}>
                Separated Billing &amp; Food Payments
              </h3>
            </div>
            <p style={{ margin: '0 0 14px 0', fontSize: '0.875rem', color: '#667085', lineHeight: 1.55 }}>
              TouchQR SaaS subscriptions are billed transparently via Cashfree. Customer food order payments go directly to your own PhonePe Merchant account or UPI ID with zero TouchQR order commission.
            </p>
            <button
              type="button"
              onClick={onStartTrial}
              style={{ background: 'none', border: 'none', padding: 0, color: '#167A55', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              Start {trialDays}-Day Free Trial <ArrowRight size={14} />
            </button>
          </div>

          {/* Direct Support & Contact Card */}
          <div style={{
            background: '#FFFFFF',
            border: '1px solid #E6E8EB',
            borderRadius: '12px',
            padding: '24px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#EAF4EE', color: '#167A55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Mail size={18} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#171A1F' }}>
                Direct Support &amp; Onboarding
              </h3>
            </div>
            <p style={{ margin: '0 0 14px 0', fontSize: '0.875rem', color: '#667085', lineHeight: 1.55 }}>
              Need help configuring your menu, thermal printer routing, or table QR standees? Reach our team directly through the support desk.
            </p>
            <button
              type="button"
              onClick={() => navigateRoute('/contact')}
              style={{ background: 'none', border: 'none', padding: 0, color: '#167A55', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
            >
              Contact Support <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
