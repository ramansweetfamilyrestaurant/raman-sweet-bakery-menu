import React from 'react';
import { Headphones, ShieldCheck, Smartphone, ArrowRight } from 'lucide-react';
import { Reveal } from './motionPrimitives';
import { TqSquareBadge } from '../../Common/TouchQrBrandLogo';

export default function OwnerGuarantees({ lang = 'en' }) {
  const isHi = lang === 'hi';
  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const items = [
    {
      icon: Headphones,
      title: isHi ? 'गाइडेड सेटअप सपोर्ट' : 'Guided setup support',
      desc: isHi ? 'मेन्यू अपलोड, QR स्टैंडी प्रिंट या थर्मल प्रिंटर जोड़ने में मदद चाहिए? हमारी टीम सीधे लाइव करवाती है।' : 'Need help uploading your menu, printing QR standees, or pairing a thermal printer? Our team helps you go live directly.',
      cta: isHi ? 'सपोर्ट से बात करें' : 'Talk to support',
      onClick: () => navigateRoute('/contact')
    },
    {
      icon: ShieldCheck,
      title: isHi ? 'आपका पैसा आपके पास' : 'Your money stays yours',
      desc: isHi ? 'TouchQR प्लान Cashfree से साफ-सुथरे बिल होते हैं। खाने का पेमेंट 0% कमीशन के साथ सीधे आपके PhonePe/UPI में आता है।' : 'TouchQR plans are billed transparently via Cashfree. Customer food payments settle straight to your own PhonePe or UPI with 0% commission.',
      cta: isHi ? 'सिक्योरिटी देखें' : 'See how security works',
      onClick: () => navigateRoute('/security')
    },
    {
      icon: Smartphone,
      title: isHi ? 'कोई हार्डवेयर बंधन नहीं' : 'Zero hardware lock-in',
      desc: isHi ? 'अपने मौजूदा फोन, टैबलेट या लैपटॉप और किसी भी 58mm/80mm Bluetooth/USB प्रिंटर पर चलाएं। कभी भी कैंसल करें।' : 'Run everything on your existing phone, tablet, or laptop with any standard 58mm/80mm Bluetooth or USB printer. Cancel anytime.',
      cta: isHi ? 'रिफंड पॉलिसी देखें' : 'View refund policy',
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

        {/* Authentic Founder Note with Photo-Ready Avatar */}
        <Reveal delay={0.08}>
          <div className="tq-founder-note">
            <div style={{ maxWidth: '660px' }}>
              <div style={{
                display: 'inline-block',
                fontSize: '0.66rem',
                fontWeight: 800,
                letterSpacing: '0.09em',
                textTransform: 'uppercase',
                color: 'var(--tq-emerald)',
                marginBottom: '6px'
              }}>
                {isHi ? 'हमारा वादा' : 'OUR PROMISE'}
              </div>
              <p className="tq-founder-quote">
                {isHi
                  ? '“असली भारतीय किचन, बेकरी और होटलों के साथ मिलकर बनाया गया — कोई कमीशन खेल नहीं, कोई कॉल-सेंटर बॉट नहीं, और पीक टाइम में सीधा WhatsApp सपोर्ट।”'
                  : <>“Built directly alongside real Indian kitchens, bakeries &amp; hotels — <span style={{ color: 'var(--tq-emerald)' }}>zero commission games</span>, zero call-center bots, and straight WhatsApp help when peak rush hits.”</>}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0, padding: '8px 14px', borderRadius: '14px', background: 'var(--tq-ivory)', border: '1px solid var(--tq-line)' }}>
              <TqSquareBadge size={40} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--tq-ink)', lineHeight: 1.2 }}>TouchQR Team</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--tq-muted)', fontWeight: 500, marginTop: '2px' }}>Hospitality Engineering · India</div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
