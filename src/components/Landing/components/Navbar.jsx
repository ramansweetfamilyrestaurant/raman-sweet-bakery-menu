import React, { useState, useEffect } from 'react';
import { Menu, X, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { TqSquareBadge } from '../../Common/TouchQrBrandLogo';
import { LUXURY_EASE, ScrollProgressBar } from './motionPrimitives';

export default function Navbar({ onOpenLogin, onStartTrial, logoUrl, onMobileMenuChange, lang = 'en', onChangeLang }) {
  const isHi = lang === 'hi';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [logoErr, setLogoErr] = useState(false);

  useEffect(() => {
    onMobileMenuChange?.(mobileMenuOpen);
  }, [mobileMenuOpen, onMobileMenuChange]);

  let cachedLogo = '';
  try { cachedLogo = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
  const effectiveLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : cachedLogo;
  const resolvedUrl = effectiveLogoUrl ? resolveImageUrl(effectiveLogoUrl) : '';

  useEffect(() => { setLogoErr(false); }, [effectiveLogoUrl]);

  useEffect(() => {
    const onScroll = () => {
      const hero = document.querySelector('.tq-hero');
      const threshold = hero ? Math.max(220, hero.offsetHeight - 84) : 480;
      setScrolled(window.scrollY > threshold);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const scrollToSection = (id) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const goContact = (e) => {
    if (e) e.preventDefault();
    setMobileMenuOpen(false);
    window.history.pushState({}, '', '/contact');
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className={`tq-nav-wrap ${scrolled ? 'scrolled' : ''}`}>
      <nav className="tq-nav" aria-label="Primary Navigation">
        <button
          type="button"
          className="tq-brand"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          {resolvedUrl && !logoErr ? (
            <img
              key={resolvedUrl}
              src={resolvedUrl}
              alt="TouchQR Logo"
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ maxHeight: '32px', maxWidth: '128px', width: 'auto', height: 'auto', borderRadius: '8px', objectFit: 'contain' }}
            />
          ) : (
            <TqSquareBadge size={30} />
          )}
          <span className="tq-brand-wordmark">
            Touch<span>QR</span>
          </span>
        </button>

        <ul className="tq-nav-links">
          <li><a href="#businesses" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('businesses'); }}>{isHi ? 'बिज़नेस' : 'Businesses'}</a></li>
          <li><a href="#features" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>{isHi ? 'प्रोडक्ट' : 'Product'}</a></li>
          <li><a href="#hardware" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>{isHi ? 'हार्डवेयर' : 'Hardware'}</a></li>
          <li><a href="#pricing" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>{isHi ? 'प्राइसिंग' : 'Pricing'}</a></li>
          <li><a href="#faq" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>{isHi ? 'सवाल' : 'FAQ'}</a></li>
          <li><a href="/contact" className="tq-nav-link" onClick={goContact}>{isHi ? 'संपर्क' : 'Contact'}</a></li>
        </ul>

        <div className="tq-nav-actions">
          <button type="button" className="tq-btn tq-nav-btn tq-nav-signin" onClick={onOpenLogin}>
            {isHi ? 'लॉगिन' : 'Sign in'}
          </button>
          <button type="button" className="tq-btn tq-nav-btn tq-nav-cta" onClick={onStartTrial}>
            {isHi ? 'फ्री ट्रायल शुरू करें' : 'Start free trial'} <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="tq-mobile-toggle"
            onClick={() => setMobileMenuOpen(prev => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            className="tq-mobile-drawer"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: LUXURY_EASE }}
            style={{ overflow: 'hidden' }}
          >
            <a href="#businesses" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={(e) => { e.preventDefault(); scrollToSection('businesses'); }}>{isHi ? 'बिज़नेस' : 'Businesses'}</a>
            <a href="#features" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>{isHi ? 'प्रोडक्ट' : 'Product'}</a>
            <a href="#hardware" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>{isHi ? 'हार्डवेयर' : 'Hardware'}</a>
            <a href="#pricing" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>{isHi ? 'प्राइसिंग' : 'Pricing'}</a>
            <a href="#faq" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>{isHi ? 'सवाल' : 'FAQ'}</a>
            <a href="/contact" className="tq-nav-link" style={{ padding: '6px 0' }} onClick={goContact}>{isHi ? 'संपर्क' : 'Contact'}</a>
            <div style={{ height: '1px', background: 'var(--tq-line)', margin: '4px 0' }} />
            <button type="button" className="tq-btn tq-btn-ghost" onClick={() => { setMobileMenuOpen(false); onOpenLogin(); }}>
              {isHi ? 'ओनर लॉगिन' : 'Sign in'}
            </button>
            <button type="button" className="tq-btn tq-btn-forest" onClick={() => { setMobileMenuOpen(false); onStartTrial(); }}>
              {isHi ? 'फ्री ट्रायल शुरू करें' : 'Start free trial'} <ArrowRight size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <ScrollProgressBar />
    </header>
  );
}
