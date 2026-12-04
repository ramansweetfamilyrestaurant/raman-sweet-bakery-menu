import React from 'react';
import { ArrowLeft, UserCheck, ShieldCheck } from 'lucide-react';
import { resolveImageUrl } from '../../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';

export default function LegalHeader({ onOpenLogin }) {
  const [logoUrl, setLogoUrl] = React.useState(() => {
    try { return localStorage.getItem('touchqr_platform_logo_url') || ''; } catch { return ''; }
  });
  const [logoErr, setLogoErr] = React.useState(false);

  React.useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && typeof data.platform_logo_url === 'string') {
          if (data.platform_logo_url.trim()) {
            setLogoUrl(data.platform_logo_url);
            setLogoErr(false);
            try { localStorage.setItem('touchqr_platform_logo_url', data.platform_logo_url); } catch {}
          } else {
            setLogoUrl('');
            try { localStorage.removeItem('touchqr_platform_logo_url'); } catch {}
          }
        }
      })
      .catch(() => {});
  }, []);

  const navigateRoute = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToLanding = () => {
    navigateRoute('/');
  };

  return (
    <header className="km-legal-header">
      <div className="km-legal-header-container">
        <div className="km-legal-brand" onClick={handleBackToLanding}>
          {logoUrl && !logoErr ? (
            <img
              src={resolveImageUrl(logoUrl)}
              alt="TouchQR Logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoErr(true)}
              style={{ width: '28px', height: '28px', borderRadius: '6px', objectFit: 'contain', background: '#FFF', padding: '2px', flexShrink: 0 }}
            />
          ) : (
            <TqSquareBadge size={30} />
          )}
          <TouchQrWordmark darkBg={false} className="km-legal-logo-text" />
          <span className="km-legal-logo-badge">SaaS</span>
        </div>

        <ul className="km-legal-nav-links">
          <li><a href="/" className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute('/'); }}>Home</a></li>
          <li><a href="/security" className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute('/security'); }}>Security</a></li>
          <li><a href="/contact" className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute('/contact'); }}>Support</a></li>
        </ul>

        <div className="km-legal-actions">
          <button type="button" className="km-legal-back-btn" onClick={onOpenLogin || (() => navigateRoute('/admin'))}>
            <UserCheck size={14} /> <span>Owner Login</span>
          </button>
          <button type="button" className="km-legal-back-btn" onClick={handleBackToLanding}>
            <ArrowLeft size={14} /> <span style={{ fontSize: '0.8rem' }}>Back to Home</span>
          </button>
        </div>
      </div>
    </header>
  );
}
