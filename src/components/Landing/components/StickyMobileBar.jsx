import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, KeyRound } from 'lucide-react';
import { LUXURY_EASE } from './motionPrimitives';

export default function StickyMobileBar({ trialDays = 16, onOpenLogin, onStartTrial }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setVisible(window.scrollY > 350);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="tq-sticky-mobile"
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ duration: 0.28, ease: LUXURY_EASE }}
        >
          <button
            type="button"
            onClick={onOpenLogin}
            className="tq-btn tq-btn-ghost-dark"
            aria-label="Owner Login"
            style={{ flex: '0 0 auto', minHeight: '42px', padding: '9px 15px', fontSize: '0.82rem' }}
          >
            <KeyRound size={14} />
            <span>Login</span>
          </button>

          <button
            type="button"
            onClick={() => onStartTrial('')}
            className="tq-btn tq-btn-champagne"
            aria-label={`Start ${trialDays}-Day Free Trial`}
            style={{ flex: 1, minHeight: '42px', padding: '9px 14px', fontSize: '0.82rem' }}
          >
            <span>Start {trialDays}-Day Free Trial</span>
            <ArrowRight size={14} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
