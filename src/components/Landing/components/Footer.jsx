import React from 'react';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from '../../Common/TouchQrBrandLogo';

export default function Footer({ logoUrl, onOpenLogin, onStartTrial }) {
  const [logoErr, setLogoErr] = React.useState(false);

  React.useEffect(() => {
    setLogoErr(false);
  }, [logoUrl]);

  const scrollToSection = (id) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="km-footer">
      <div className="km-container">
        <div className="km-footer-grid">
          {/* Brand Column */}
          <div className="km-footer-brand">
            <button
              type="button"
              className="km-logo"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left' }}
            >
              {logoUrl && !logoErr ? (
                <img
                  key={resolveImageUrl(logoUrl)}
                  src={resolveImageUrl(logoUrl)}
                  alt="TouchQR Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoErr(true)}
                  style={{ width: '30px', height: '30px', borderRadius: '8px', objectFit: 'contain', background: '#FFF', padding: '2px', flexShrink: 0 }}
                />
              ) : (
                <TqSquareBadge size={32} />
              )}
              <TouchQrWordmark darkBg={true} className="km-logo-text" />
            </button>
            <p>
              India’s Premier Smart QR Ordering & Operations Platform for Restaurants, Hotels, Cinemas, Bakeries & Retail.
            </p>
            <p style={{ marginTop: '10px', fontSize: '0.8rem', color: '#CBD5E1', fontWeight: 700 }}>
              Owned &amp; Operated by <span style={{ color: '#DFBA67' }}>Raman Kumar</span>
            </p>
          </div>

          {/* Product Links */}
          <div>
            <h4 className="km-footer-title">Product</h4>
            <ul className="km-footer-links">
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Smart QR Catalogs</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Multi-Space Ordering</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Live Dispatch & KOT</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Smart Google Reviews</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Thermal Invoicing</a></li>
            </ul>
          </div>

          {/* Business Owners */}
          <div>
            <h4 className="km-footer-title">Business Owners</h4>
            <ul className="km-footer-links">
              <li><button type="button" onClick={onOpenLogin} style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>Owner Login</button></li>
              <li><a href="/register" onClick={(e) => { e.preventDefault(); onStartTrial(); }}>Start Free Trial</a></li>
              <li><a href="#pricing" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>View Plans</a></li>
              <li><a href="#faq" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>FAQ</a></li>
            </ul>
          </div>

          {/* Legal & Security */}
          <div>
            <h4 className="km-footer-title">Legal & Security</h4>
            <ul className="km-footer-links">
              <li><a href="/privacy-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/privacy-policy'); }}>Privacy Policy</a></li>
              <li><a href="/terms" onClick={(e) => { e.preventDefault(); navigateRoute('/terms'); }}>Terms of Service</a></li>
              <li><a href="/refund-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/refund-policy'); }}>Refund & Cancellation</a></li>
              <li><a href="/security" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }}>Security & Data Protection</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); navigateRoute('/contact'); }}>Contact & Support</a></li>
            </ul>
          </div>
        </div>

        <div className="km-footer-bottom">
          <div>
            © {new Date().getFullYear()} TouchQR. Owned &amp; Operated by Raman Kumar. All rights reserved.
          </div>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            <button type="button" onClick={onOpenLogin} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#D4AF37', fontWeight: 700, fontFamily: 'inherit', fontSize: 'inherit' }}>
              🔑 Owner Login
            </button>
            <span>•</span>
            <a href="/register" onClick={(e) => { e.preventDefault(); onStartTrial(); }} style={{ cursor: 'pointer', color: '#D4AF37', fontWeight: 700, textDecoration: 'none' }}>
              🚀 Start Free Trial
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
