import React from 'react';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';

export default function LegalFooter({ onOpenLogin, onStartTrial, merchantInfo }) {
  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    if (!path.includes('#')) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleStartTrial = () => {
    if (onStartTrial) {
      onStartTrial();
    } else {
      navigateRoute('/register');
    }
  };

  const merchantSlug = merchantInfo?.slug ? encodeURIComponent(String(merchantInfo.slug).trim()) : '';
  const slugQuery = merchantSlug ? `?slug=${merchantSlug}` : '';
  const merchantHomePath = merchantSlug ? `/${merchantSlug}` : '/';

  if (merchantInfo) {
    return (
      <footer className="km-legal-footer">
        <div className="km-legal-footer-container">
          <div className="km-legal-footer-grid">
            <div>
              <strong style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FFFFFF', display: 'block', marginBottom: '8px' }}>
                {merchantInfo.name}
              </strong>
              {merchantInfo.address && (
                <p style={{ fontSize: '0.82rem', color: '#94A3B8', lineHeight: 1.5, margin: '0 0 6px 0' }}>
                  {merchantInfo.address}
                </p>
              )}
              {merchantInfo.phone && (
                <p style={{ fontSize: '0.82rem', color: '#CBD5E1', margin: 0 }}>
                  Support: {merchantInfo.phone}
                </p>
              )}
            </div>

            <div>
              <h4 className="km-legal-footer-title">Customer Portal</h4>
              <ul className="km-legal-footer-links">
                <li><a href={merchantHomePath} onClick={(e) => { e.preventDefault(); navigateRoute(merchantHomePath); }}>Digital Menu</a></li>
                <li><a href={`/contact${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/contact${slugQuery}`); }}>Contact Us</a></li>
              </ul>
            </div>

            <div>
              <h4 className="km-legal-footer-title">Legal Policies</h4>
              <ul className="km-legal-footer-links">
                <li><a href={`/privacy-policy${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/privacy-policy${slugQuery}`); }}>Privacy Policy</a></li>
                <li><a href={`/terms-of-service${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/terms-of-service${slugQuery}`); }}>Terms of Service</a></li>
                <li><a href={`/refund-policy${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/refund-policy${slugQuery}`); }}>Refund &amp; Cancellation</a></li>
                <li><a href={`/contact${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/contact${slugQuery}`); }}>Contact Support</a></li>
              </ul>
            </div>
          </div>

          <div className="km-legal-footer-bottom">
            <div>
              © {new Date().getFullYear()} {merchantInfo.name}. All rights reserved.
            </div>
            <div style={{ display: 'flex', gap: '14px' }}>
              <a href={`/privacy-policy${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/privacy-policy${slugQuery}`); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Privacy</a>
              <span>•</span>
              <a href={`/terms-of-service${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/terms-of-service${slugQuery}`); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Terms</a>
              <span>•</span>
              <a href={`/refund-policy${slugQuery}`} onClick={(e) => { e.preventDefault(); navigateRoute(`/refund-policy${slugQuery}`); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Refunds</a>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="km-legal-footer">
      <div className="km-legal-footer-container">
        <div className="km-legal-footer-grid">
          {/* Brand Col */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', cursor: 'pointer' }} onClick={() => navigateRoute('/')}>
              <TqSquareBadge size={30} />
              <strong style={{ fontSize: '1.1rem', fontWeight: 900 }}><TouchQrWordmark darkBg={true} /></strong>
            </div>
            <p style={{ fontSize: '0.82rem', color: '#94A3B8', lineHeight: 1.5, margin: 0 }}>
              India’s Premier Smart Digital Menu, Live Kitchen KOT, and Restaurant Management SaaS Platform.
            </p>
            <p style={{ fontSize: '0.78rem', color: '#CBD5E1', fontWeight: 700, margin: '8px 0 0 0' }}>
              Owned &amp; Operated by <span style={{ color: '#DFBA67' }}>Raman Kumar</span>
            </p>
          </div>

          {/* Product Links */}
          <div>
            <h4 className="km-legal-footer-title">Product</h4>
            <ul className="km-legal-footer-links">
              <li><a href="/" onClick={(e) => { e.preventDefault(); navigateRoute('/'); }}>Home Page</a></li>
              <li><a href="/#pricing" onClick={(e) => { e.preventDefault(); navigateRoute('/#pricing'); }}>Pricing Plans</a></li>
              <li><a href="/#faq" onClick={(e) => { e.preventDefault(); navigateRoute('/#faq'); }}>FAQ</a></li>
              <li><a href="/security" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }}>Security & Data Protection</a></li>
            </ul>
          </div>

          {/* Legal Links */}
          <div>
            <h4 className="km-legal-footer-title">Legal Policies</h4>
            <ul className="km-legal-footer-links">
              <li><a href="/privacy-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/privacy-policy'); }}>Privacy Policy</a></li>
              <li><a href="/terms" onClick={(e) => { e.preventDefault(); navigateRoute('/terms'); }}>Terms of Service</a></li>
              <li><a href="/refund-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/refund-policy'); }}>Refund & Cancellation</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); navigateRoute('/contact'); }}>Contact Support</a></li>
            </ul>
          </div>

          {/* Owner Actions */}
          <div>
            <h4 className="km-legal-footer-title">Business Owners</h4>
            <ul className="km-legal-footer-links">
              <li><a href="/admin" onClick={(e) => { e.preventDefault(); (onOpenLogin || (() => navigateRoute('/admin')))(); }}>🔑 Owner Login</a></li>
              <li><a href="/register" onClick={(e) => { e.preventDefault(); handleStartTrial(); }}>🚀 Start Free Trial</a></li>
              <li><a href="/register" onClick={(e) => { e.preventDefault(); navigateRoute('/register'); }}>Create Account</a></li>
            </ul>
          </div>
        </div>

        <div className="km-legal-footer-bottom">
          <div>
            © {new Date().getFullYear()} TouchQR SaaS. Owned &amp; Operated by Raman Kumar. All rights reserved.
          </div>
          <div style={{ display: 'flex', gap: '14px' }}>
            <a href="/privacy-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/privacy-policy'); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Privacy</a>
            <span>•</span>
            <a href="/terms" onClick={(e) => { e.preventDefault(); navigateRoute('/terms'); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Terms</a>
            <span>•</span>
            <a href="/security" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }} style={{ color: '#94A3B8', textDecoration: 'none' }}>Security</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
