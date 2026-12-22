import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, MessageCircle, ArrowRight, Smartphone } from 'lucide-react';
import { LUXURY_EASE, LUXURY_SPRING } from './motionPrimitives';

const SESSION_KEY = 'tq_exit_nudge_seen';

export default function ExitDemoNudge({ trialDays = 16, onStartTrial, disabled = false, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [open, setOpen] = useState(false);
  const [supportPhone, setSupportPhone] = useState('');

  useEffect(() => {
    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data?.support_whatsapp) setSupportPhone(String(data.support_whatsapp));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (disabled) return undefined;
    try {
      if (sessionStorage.getItem(SESSION_KEY) === '1') return undefined;
    } catch {}

    const mountedAt = Date.now();
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarse) return undefined;

    const handleMouseLeave = (e) => {
      if (e.clientY > 8) return;
      if (Date.now() - mountedAt < 12000) return;
      try {
        if (sessionStorage.getItem(SESSION_KEY) === '1') return;
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {}
      setOpen(true);
    };

    document.addEventListener('mouseleave', handleMouseLeave);
    return () => document.removeEventListener('mouseleave', handleMouseLeave);
  }, [disabled]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const cleanPhone = supportPhone.replace(/[^0-9]/g, '');

  const handleWhatsAppDemo = () => {
    setOpen(false);
    if (cleanPhone.length >= 10) {
      const text = encodeURIComponent(
        'Hi TouchQR Team 👋 Please send a live QR menu demo link for my venue.'
      );
      window.open(`https://wa.me/${cleanPhone}?text=${text}`, '_blank', 'noopener,noreferrer');
      return;
    }
    window.history.pushState({}, '', '/contact');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="tq-exit-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: LUXURY_EASE }}
          onClick={() => setOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="tq-exit-title"
        >
          <motion.div
            className="tq-exit-card"
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={LUXURY_SPRING}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="tq-exit-close"
              onClick={() => setOpen(false)}
              aria-label="Close demo prompt"
            >
              <X size={16} />
            </button>

            <span className="tq-hero-eyebrow" style={{ marginBottom: '12px' }}>
              <Smartphone size={12} /> {isHi ? 'फ्री लाइव डेमो' : 'Quick Phone Demo'}
            </span>

            <h3 id="tq-exit-title" style={{
              margin: '0 0 8px',
              fontFamily: 'var(--tq-font-serif)',
              fontSize: '1.55rem',
              lineHeight: 1.15,
              color: '#FAF8F3'
            }}>
              {isHi
                ? <>पहले अपने फोन पर <em>लाइव मेनू</em> टेस्ट करें?</>
                : <>Want to test TouchQR on <em>your own phone</em> first?</>}
            </h3>

            <p style={{ margin: '0 0 20px', fontSize: '0.88rem', lineHeight: 1.55, color: 'rgba(226, 235, 230, 0.78)' }}>
              {isHi
                ? `WhatsApp पर 1 मिनट में लाइव सैंपल मेनू पाएं या ${trialDays}-दिन का फ्री ट्रायल शुरू करें — कोई सेटअप शुल्क नहीं।`
                : `Get a sample menu link on WhatsApp in 1 minute, or start your ${trialDays}-day free trial with 0% order commission.`}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                className="tq-btn tq-btn-champagne"
                onClick={handleWhatsAppDemo}
                style={{ flex: '1 1 180px' }}
              >
                <MessageCircle size={15} />
                <span>{isHi ? 'WhatsApp पर डेमो पाएं' : 'Get Demo on WhatsApp'}</span>
              </button>

              <button
                type="button"
                className="tq-btn tq-btn-ghost-dark"
                onClick={() => { setOpen(false); onStartTrial?.(); }}
                style={{ flex: '1 1 160px' }}
              >
                <span>{isHi ? `${trialDays}-दिन फ्री ट्रायल` : `Start ${trialDays}-day trial`}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
