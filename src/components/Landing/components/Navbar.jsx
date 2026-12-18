import React, { useState } from 'react';
import { Menu, X, ArrowRight, UserCheck } from 'lucide-react';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from '../../Common/TouchQrBrandLogo';

export default function Navbar({ onOpenLogin, onStartTrial, logoUrl }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoErr, setLogoErr] = useState(false);

  let cachedLogo = '';
  try { cachedLogo = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
  const effectiveLogoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : cachedLogo;
  const resolvedUrl = effectiveLogoUrl ? resolveImageUrl(effectiveLogoUrl) : '';

  React.useEffect(() => {
    setLogoErr(false);
  }, [effectiveLogoUrl]);

  const scrollToSection = (id) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <nav className="km-navbar">
      <div className="km-container km-navbar-container">
        <button
          type="button"
          className="km-logo"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left' }}
        >
          {resolvedUrl && !logoErr ? (
            <img key={resolvedUrl} src={resolvedUrl} alt="TouchQR Logo" referrerPolicy="no-referrer" onError={() => setLogoErr(true)} style={{ maxHeight: '36px', maxWidth: '140px', width: 'auto', height: 'auto', borderRadius: '8px', objectFit: 'contain', background: '#FFF', padding: '2px', flexShrink: 0 }} />
          ) : (
            <TqSquareBadge size={36} />
          )}
          <TouchQrWordmark darkBg={false} className="km-logo-text" />
        </button>

        {/* Desktop Links */}
        <ul className="km-nav-links">
          <li><a href="#features" className="km-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Product</a></li>
          <li><a href="#solutions" className="km-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('solutions'); }}>Solutions</a></li>
          <li><a href="#pricing" className="km-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>Pricing</a></li>
          <li><a href="#how-it-works" className="km-nav-link" onClick={(e) => { e.preventDefault(); scrollToSection('how-it-works'); }}>How It Works</a></li>
          <li><a href="/contact" className="km-nav-link" onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); window.history.pushState({}, '', '/contact'); window.dispatchEvent(new PopStateEvent('popstate')); }}>Contact</a></li>
        </ul>

        {/* Desktop Actions */}
        <div className="km-nav-actions">
          <button 
            className="km-btn-secondary"
            onClick={onOpenLogin}
            style={{ padding: '8px 16px', fontSize: '0.86rem', minHeight: '40px' }}
          >
            <UserCheck size={16} /> Login
          </button>

          <button 
            className="km-btn-primary km-nav-btn-trial"
            onClick={onStartTrial}
          >
            Start Free Trial <ArrowRight size={14} />
          </button>

          <button 
            className="km-mobile-toggle"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <div className={`km-mobile-menu ${mobileMenuOpen ? 'open' : ''}`}>
        <span className="km-nav-link" onClick={() => scrollToSection('features')}>Product</span>
        <span className="km-nav-link" onClick={() => scrollToSection('solutions')}>Solutions</span>
        <span className="km-nav-link" onClick={() => scrollToSection('pricing')}>Pricing</span>
        <span className="km-nav-link" onClick={() => scrollToSection('how-it-works')}>How It Works</span>
        <span className="km-nav-link" onClick={() => { setMobileMenuOpen(false); window.history.pushState({}, '', '/contact'); window.dispatchEvent(new PopStateEvent('popstate')); }}>Contact</span>
        <hr style={{ border: 'none', borderTop: '1px solid var(--km-border)', margin: '8px 0' }} />
        <button className="km-btn-secondary" onClick={() => { setMobileMenuOpen(false); onOpenLogin(); }}>
          <UserCheck size={16} /> Login
        </button>
        <button className="km-btn-primary" onClick={() => { setMobileMenuOpen(false); onStartTrial(); }}>
          Start Free Trial <ArrowRight size={16} />
        </button>
      </div>
    </nav>
  );
}

