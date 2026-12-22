import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Minus, ArrowRight } from 'lucide-react';
import { Reveal, LUXURY_EASE } from './motionPrimitives';

export default function FAQ({ trialDays = 16, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [openIndex, setOpenIndex] = useState(0);

  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const faqItems = [
    {
      q: `How does the ${trialDays}-day free trial & yearly plan work?`,
      a: `Monthly plans include a ${trialDays}-day free trial with full access — authorize a quick UPI AutoPay mandate (₹0 charged during trial, cancel anytime). Prefer no auto-debit? Choose a Yearly plan as a one-time payment and get 2 months free.`
    },
    {
      q: 'Do guests need to download an app to scan and order?',
      a: 'No app download is required. Guests scan the QR code on their table, hotel room, or cinema seat with their phone camera and your menu opens straight in their browser.'
    },
    {
      q: 'Does TouchQR work for Hotels, Cinemas, and Bakeries too?',
      a: 'Yes. You can manage Dine-in Tables, Hotel Guest Rooms (24×7 room service + stay bill), Cinema Seats (interval snack delivery), and Bakery Counters with weight options like 250g, 500g, and 1kg.'
    },
    {
      q: 'Can I connect Bluetooth or USB thermal receipt printers?',
      a: 'Yes. TouchQR supports standard 2-inch (58mm) and 3-inch (80mm) Bluetooth and USB thermal printers from mobile phones or desktop PCs for kitchen KOT slips and GST bills.'
    },
    {
      q: 'Where do customer food payments go?',
      a: 'Directly to your own PhonePe Merchant account or UPI ID — TouchQR charges 0% commission on customer orders.'
    },
    {
      q: 'Can I upgrade, switch plans, or get a custom setup?',
      a: 'Yes, you can upgrade, downgrade, or switch between Monthly and Yearly plans anytime from your billing dashboard, or contact our team for custom multi-outlet setups.'
    }
  ];

  return (
    <section id="faq" className="tq-section tq-section-soft">
      <div className="tq-container">
        <div className="tq-faq-split">
          <Reveal>
            <span className="tq-pill-badge">{isHi ? 'सामान्य सवाल' : 'FAQ'}</span>
            <h2 className="tq-h2" style={{ marginBottom: '12px' }}>
              {isHi ? <>ओनर्स के <em>ज़रूरी सवाल</em></> : <>Questions <em>owners ask</em></>}
            </h2>
            <div style={{ width: '54px', height: '3px', borderRadius: '999px', background: 'var(--tq-emerald)', marginBottom: '14px' }} />
            <p className="tq-lead" style={{ marginBottom: '20px' }}>
              {isHi ? 'सेटअप, प्रिंटर, पेमेंट और डेटा सुरक्षा से जुड़े साफ जवाब।' : 'Clear answers on setup, printers, payments, and security.'}
            </p>
            <button
              type="button"
              onClick={() => navigateRoute('/security')}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--tq-emerald)',
                fontFamily: 'inherit',
                fontSize: '0.86rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <span>{isHi ? 'सुरक्षा और डेटा संरक्षण पढ़ें' : 'Read security & data protection'}</span>
              <ArrowRight size={14} />
            </button>
          </Reveal>

          <Reveal delay={0.06}>
            <div className="tq-faq-card">
              {faqItems.map((item, index) => {
                const isOpen = openIndex === index;
                return (
                  <div key={index} className="tq-faq-row">
                    <button
                      type="button"
                      className="tq-faq-q"
                      aria-expanded={isOpen}
                      onClick={() => setOpenIndex(isOpen ? null : index)}
                    >
                      <span>{item.q}</span>
                      <span style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        background: isOpen ? 'var(--tq-emerald-soft)' : 'var(--tq-ivory-soft)',
                        color: isOpen ? 'var(--tq-emerald)' : 'var(--tq-muted)'
                      }}>
                        {isOpen ? <Minus size={14} /> : <Plus size={14} />}
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          key={`faq-${index}`}
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.24, ease: LUXURY_EASE }}
                          style={{ overflow: 'hidden' }}
                        >
                          <div className="tq-faq-a">{item.a}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
