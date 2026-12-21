import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Minus, HelpCircle } from 'lucide-react';
import { Reveal, LUXURY_EASE } from './motionPrimitives';

export default function FAQ({ trialDays = 16 }) {
  const [openIndex, setOpenIndex] = useState(0);

  const faqItems = [
    {
      q: `What is included in the ${trialDays}-Day Free Trial & Yearly Plan?`,
      a: `Monthly plans include a ${trialDays}-day free trial with full access to your selected plan's SaaS features — just authorize a quick UPI/Card AutoPay mandate (₹0 subscription fee during trial, cancel anytime). Prefer no auto-debit? Choose a Yearly plan as a one-time payment and get 2 months free (12 months access for the price of 10).`
    },
    {
      q: 'Do customers need to download an app to scan the QR Code?',
      a: 'No app download is required! Customers simply scan the QR code on a dining table, hotel room standee, cinema seat, or counter using their smartphone camera, and your digital menu opens directly in their browser.'
    },
    {
      q: 'Does TouchQR work for Hotels, Cinemas, and Bakeries too?',
      a: 'Yes! TouchQR is natively engineered for multi-business operations. You can configure Dine-in Tables, Hotel Guest Rooms (24x7 in-room dining), Cinema Audi Seats (concession delivery), or Express Counters with portion or weight-based pricing (250g, 500g, 1kg).'
    },
    {
      q: 'How does Live Ordering & Kitchen/Dispatch KOT work?',
      a: 'When an order is placed, it immediately triggers an audio siren alert on your kitchen, room service, or concession dispatch screen and auto-prints a thermal receipt with complete itemization.'
    },
    {
      q: 'Can I connect Bluetooth or USB Thermal Receipt Printers?',
      a: 'Yes! TouchQR supports 2-inch and 3-inch Bluetooth and USB thermal printers directly from mobile phones or desktop PCs for fast order chits & GST billing.'
    },
    {
      q: 'Can I change or upgrade my plan anytime?',
      a: 'Absolutely. You can upgrade, downgrade, or switch between Monthly AutoPay and Yearly one-time plans across Restaurant, Hotel, or Cinema tiers anytime from your billing dashboard. Need a custom mix of features? Contact our team for a custom plan.'
    }
  ];

  return (
    <section id="faq" className="tq-section tq-section-alt" style={{ paddingTop: '72px' }}>
      <div className="tq-container">
        <Reveal>
          <div className="tq-section-head">
            <span className="tq-eyebrow">
              <HelpCircle size={13} /> Frequently Asked Questions
            </span>
            <h2 className="tq-h2">
              Everything you need to{' '}
              <span className="tq-serif-italic" style={{ color: 'var(--tq-emerald-deep)' }}>know.</span>
            </h2>
            <p className="tq-lead">
              Clear answers on billing, hardware, and multi-venue rollout.
            </p>
          </div>
        </Reveal>

        <div className="tq-faq-list">
          {faqItems.map((item, index) => {
            const isOpen = openIndex === index;
            return (
              <div
                key={index}
                className={`tq-faq-item ${isOpen ? 'open' : ''}`}
              >
                <button
                  type="button"
                  className="tq-faq-q"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                >
                  <span>{item.q}</span>
                  <span style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    background: isOpen ? 'rgba(200, 164, 93, 0.16)' : 'var(--tq-ivory-soft)',
                    color: isOpen ? 'var(--tq-champagne-deep)' : 'var(--tq-muted)'
                  }}>
                    {isOpen ? <Minus size={15} /> : <Plus size={15} />}
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      key={`faq-${index}`}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.26, ease: LUXURY_EASE }}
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
      </div>
    </section>
  );
}
