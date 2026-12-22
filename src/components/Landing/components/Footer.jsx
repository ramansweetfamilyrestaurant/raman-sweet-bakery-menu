import React from 'react';
import { resolveImageUrl } from '../../../utils/imageHelper';
import { TqSquareBadge } from '../../Common/TouchQrBrandLogo';

export default function Footer({ logoUrl, onOpenLogin, onStartTrial, lang = 'en' }) {
  const isHi = lang === 'hi';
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
                    width: '30px',
                    height: '30px',
                    borderRadius: '8px',
                    objectFit: 'contain',
                    background: '#FFF',
                    padding: '2px',
                    flexShrink: 0
                  }}
                />
              ) : (
                <TqSquareBadge size={30} />
              )}
              <span className="tq-brand-wordmark tq-brand-wordmark-dark">
                Touch<span>QR</span>
              </span>
            </button>
            <p style={{ margin: '0 0 10px', fontSize: '0.86rem', lineHeight: 1.6, color: '#9EB0A8', maxWidth: '290px' }}>
              {isHi
                ? 'रेस्टोरेंट, होटल, सिनेमा, बेकरी और रिटेल के लिए स्मार्ट QR ऑर्डरिंग और ऑपरेशंस प्लेटफॉर्म।'
                : <>Smart QR Ordering &amp; Operations Platform for Restaurants, Hotels, Cinemas, Bakeries &amp; Retail.</>}
            </p>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#D2DCD7', fontWeight: 600 }}>
              {isHi ? 'संचालन: ' : 'Built & Operated by '}<span style={{ color: '#E8CF96' }}>TouchQR India</span>
            </p>
          </div>

          <div>
            <h4 className="tq-footer-title">{isHi ? 'प्रोडक्ट' : 'Product'}</h4>
            <ul className="tq-footer-links">
              <li><a href="#businesses" onClick={(e) => { e.preventDefault(); scrollToSection('businesses'); }}>{isHi ? 'समर्थित बिज़नेस' : 'Businesses We Serve'}</a></li>
              <li><a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection('features'); }}>{isHi ? 'QR ऑर्डरिंग और स्टाफ ऐप' : <>QR Ordering &amp; Staff Apps</>}</a></li>
              <li><a href="#hardware" onClick={(e) => { e.preventDefault(); scrollToSection('hardware'); }}>{isHi ? 'स्टैंडी और KOT प्रिंटर' : <>Standees &amp; KOT Printers</>}</a></li>
              <li><a href="#pricing" onClick={(e) => { e.preventDefault(); scrollToSection('pricing'); }}>{isHi ? 'प्राइसिंग' : 'Pricing'}</a></li>
              <li><a href="#faq" onClick={(e) => { e.preventDefault(); scrollToSection('faq'); }}>{isHi ? 'सामान्य सवाल' : 'FAQ'}</a></li>
            </ul>
          </div>

          <div>
            <h4 className="tq-footer-title">{isHi ? 'बिज़नेस ओनर्स' : 'Business Owners'}</h4>
            <ul className="tq-footer-links">
              <li><button type="button" onClick={onOpenLogin}>{isHi ? 'ओनर लॉगिन' : 'Owner Login'}</button></li>
              <li><a href="/register" onClick={(e) => { e.preventDefault(); onStartTrial(); }}>{isHi ? 'फ्री ट्रायल शुरू करें' : 'Start Free Trial'}</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); navigateRoute('/contact'); }}>{isHi ? 'संपर्क और सहायता' : <>Contact &amp; Support</>}</a></li>
            </ul>
          </div>

          <div>
            <h4 className="tq-footer-title">{isHi ? 'कानूनी और सुरक्षा' : <>Legal &amp; Security</>}</h4>
            <ul className="tq-footer-links">
              <li><a href="/privacy-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/privacy-policy'); }}>{isHi ? 'गोपनीयता नीति' : 'Privacy Policy'}</a></li>
              <li><a href="/terms" onClick={(e) => { e.preventDefault(); navigateRoute('/terms'); }}>{isHi ? 'सेवा की शर्तें' : 'Terms of Service'}</a></li>
              <li><a href="/refund-policy" onClick={(e) => { e.preventDefault(); navigateRoute('/refund-policy'); }}>{isHi ? 'रिफंड और रद्दीकरण' : <>Refund &amp; Cancellation</>}</a></li>
              <li><a href="/security" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }}>{isHi ? 'सुरक्षा और डेटा संरक्षण' : <>Security &amp; Data Protection</>}</a></li>
            </ul>
          </div>
        </div>

        <div className="tq-footer-bottom">
          <div>
            © {new Date().getFullYear()} TouchQR. {isHi ? 'सर्वाधिकार सुरक्षित।' : 'All rights reserved.'}
          </div>

          <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={onOpenLogin}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 2px',
                cursor: 'pointer',
                color: '#E8CF96',
                fontWeight: 600,
                fontFamily: 'inherit',
                fontSize: 'inherit'
              }}
            >
              {isHi ? 'ओनर लॉगिन' : 'Owner Login'}
            </button>
            <span aria-hidden="true">•</span>
            <a
              href="/register"
              onClick={(e) => { e.preventDefault(); onStartTrial(); }}
              style={{ cursor: 'pointer', color: '#6EE7B7', fontWeight: 600, textDecoration: 'none', padding: '4px 2px' }}
            >
              {isHi ? 'फ्री ट्रायल शुरू करें' : 'Start Free Trial'}
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
