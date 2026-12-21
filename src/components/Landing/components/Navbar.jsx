import React, { useState, useEffect } from 'react';
import { Menu, X, ArrowRight, UserCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from '../../Common/TouchQrBrandLogo';
import { LUXURY_EASE } from './motionPrimitives';

export default function Navbar({ onOpenLogin, onStartTrial, logoUrl }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [logoErr, setLogoErr] = useState(false);

  let cachedLogo = '';
  try { cachedLogo = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
  const effectiveLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : cachedLogo;
  const resolvedUrl = effectiveLogoUrl ? resolveImageUrl(effectiveLogoUrl) : '';

  useEffect(() => { setLogoErr(false); }, [effectiveLogoUrl]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    <div className="tq-nav-wrap">
      <nav className={`tq-nav ${scrolled ? 'scrolled' : ''}`} aria-label="Primary Navigation">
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
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ maxHeight: '34px', maxWidth: '132px', width: 'auto', height: 'auto', borderRadius: '8px', objectFit: 'contain', background: '#FFF', padding: '2px' }}
            />
          ) : (
            <TqSquareBadge size={32} />
          )}
          <TouchQrWordmark darkBg={false} className="tq-brand-text" />
        </button>

        <ul className="tq-nav-links">
          <li><a href="#features" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Product</a></li>
          <li><a href="#hardware" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>Hardware</a></li>
          <li><a href="#pricing" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>Pricing</a></li>
          <li><a href="#faq" className="tq-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>FAQ</a></li>
          <li><a href="/contact" className="tq-nav-link" onClick={goContact}>Contact</a></li>
        </ul>

        <div className="tq-nav-actions">
          <button type="button" className="tq-btn tq-btn-ghost tq-nav-login" onClick={onOpenLogin}>
            <UserCheck size={15} /> Login
          </button>
          <button type="button" className="tq-btn tq-btn-obsidian tq-nav-cta" onClick={onStartTrial}>
            Start Free Trial <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="tq-mobile-toggle"
            onClick={() => setMobileMenuOpen(prev => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            className="tq-mobile-drawer"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: LUXURY_EASE }}
          >
            <a href="#features" className="tq-nav-link" style={{ padding: '6px 4px' }} onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Product</a>
            <a href="#hardware" className="tq-nav-link" style={{ padding: '6px 4px' }} onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>Hardware</a>
            <a href="#pricing" className="tq-nav-link" style={{ padding: '6px 4px' }} onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>Pricing</a>
            <a href="#faq" className="tq-nav-link" style={{ padding: '6px 4px' }} onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>FAQ</a>
            <a href="/contact" className="tq-nav-link" style={{ padding: '6px 4px' }} onClick={goContact}>Contact</a>
            <div style={{ height: '1px', background: 'rgba(17,22,20,0.08)', margin: '4px 0' }} />
            <button type="button" className="tq-btn tq-btn-ghost" onClick={() => { setMobileMenuOpen(false); onOpenLogin(); }}>
              <UserCheck size={15} /> Owner Login
            </button>
            <button type="button" className="tq-btn tq-btn-obsidian" onClick={() => { setMobileMenuOpen(false); onStartTrial(); }}>
              Start Free Trial <ArrowRight size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
