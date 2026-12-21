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
    <footer className="tq-footer">
      <div className="tq-container">
        <div className="tq-footer-grid">
          <div>
            <button
              type="button"
              className="tq-brand"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              style={{ marginBottom: '14px' }}
            >
              {logoUrl && !logoErr ? (
                <img
                  key={resolveImageUrl(logoUrl)}
                  src={resolveImageUrl(logoUrl)}
                  alt="TouchQR Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoErr(true)}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    objectFit: 'contain',
                    background: '#FFF',
                    padding: '2px',
                    flexShrink: 0
                  }}
                />
              ) : (
                <TqSquareBadge size={32} />
              )}
              <TouchQrWordmark darkBg={true} className="tq-brand-text" />
            </button>
            <p style={{ margin: '0 0 12px', fontSize: '0.88rem', lineHeight: 1.6, color: '#9EB0A8', maxWidth: '300px' }}>
              India’s Premier Smart QR Ordering &amp; Operations Platform for Restaurants, Hotels, Cinemas, Bakeries &amp; Retail.
            </p>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#D2DCD7', fontWeight: 600 }}>
              Owned &amp; Operated by <span style={{ color: '#E8CF96' }}>Raman Kumar</span>
            </p>
          </div>

          <div>
            <h4 className="tq-footer-title">Product</h4>
            <ul className="tq-footer-links">
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Smart QR Catalogs</a></li>
              <li><a href="#hardware" onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>Standees &amp; KOT Printing</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Live Dispatch &amp; KDS</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>Smart Google Reviews</a></li>
              <li><a href="#compare" onClick={(e) => { e.preventDefault(); scrollToSection('compare'); }}>Compare Plans</a></li>
            </ul>
          </div>

          <div>
            <h4 className="tq-footer-title">Business Owners</h4>
            <ul className="tq-footer-links">
              <li><button type="button" onClick={onOpenLogin}>Owner Login</button></li>
              <li><a href="/register" onClick={(e) => { e.preventDefault(); onStartTrial(); }}>Start Free Trial</a></li>
              <li><a href="#pricing" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>View Plans</a></li>
              <li><a href="#faq" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>FAQ</a></li>
            </ul>
          </div>

          <div>
            <h4 className="tq-footer-title">Legal &amp; Security</h4>
            <ul className="tq-footer-links">
              <li><a href="/privacy-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/privacy-policy'); }}>Privacy Policy</a></li>
              <li><a href="/terms" onClick={(e) => { e.preventDefault(); navigateRoute('/terms'); }}>Terms of Service</a></li>
              <li><a href="/refund-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/refund-policy'); }}>Refund &amp; Cancellation</a></li>
              <li><a href="/security" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }}>Security &amp; Data Protection</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); navigateRoute('/contact'); }}>Contact &amp; Support</a></li>
            </ul>
          </div>
        </div>

        <div className="tq-footer-bottom">
          <div>
            © {new Date().getFullYear()} TouchQR. Owned &amp; Operated by Raman Kumar. All rights reserved.
          </div>

          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={onOpenLogin}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                color: '#E8CF96',
                fontWeight: 600,
                fontFamily: 'inherit',
                fontSize: 'inherit'
              }}
            >
              Owner Login
            </button>
            <span aria-hidden="true">•</span>
            <a
              href="/register"
              onClick={(e) => { e.preventDefault(); onStartTrial(); }}
              style={{ cursor: 'pointer', color: '#6EE7B7', fontWeight: 600, textDecoration: 'none' }}
            >
              Start Free Trial
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
