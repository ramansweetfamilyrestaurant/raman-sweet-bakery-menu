import React from 'react';
import { ArrowLeft, UserCheck, Store } from 'lucide-react';
import { resolveImageUrl } from '../../utils/imageHelper';
import { TqSquareBadge, TouchQrWordmark } from '../Common/TouchQrBrandLogo';

export default function LegalHeader({ onOpenLogin, merchantInfo }) {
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

  const merchantSlug = merchantInfo?.slug ? encodeURIComponent(String(merchantInfo.slug).trim()) : '';
  const slugQuery = merchantSlug ? `?slug=${merchantSlug}` : '';
  const merchantHomePath = merchantSlug ? `/${merchantSlug}` : '/';

  const handleBackToLanding = () => {
    navigateRoute(merchantHomePath);
  };

  if (merchantInfo) {
    return (
      <header className="km-legal-header">
        <div className="km-legal-header-container">
          <div className="km-legal-brand" onClick={handleBackToLanding}>
            {merchantInfo.logo_url ? (
              <img
                src={resolveImageUrl(merchantInfo.logo_url)}
                alt={merchantInfo.name}
                referrerPolicy="no-referrer"
                style={{ width: '28px', height: '28px', borderRadius: '6px', objectFit: 'cover', background: '#FFF', flexShrink: 0 }}
              />
            ) : (
              <Store size={22} color="#059669" />
            )}
            <span className="km-legal-logo-text" style={{ fontWeight: 800 }}>{merchantInfo.name}</span>
          </div>

          <ul className="km-legal-nav-links">
            <li><a href={merchantHomePath} className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute(merchantHomePath); }}>Menu</a></li>
            <li><a href={`/privacy-policy${slugQuery}`} className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute(`/privacy-policy${slugQuery}`); }}>Privacy</a></li>
            <li><a href={`/terms-of-service${slugQuery}`} className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute(`/terms-of-service${slugQuery}`); }}>Terms</a></li>
            <li><a href={`/refund-policy${slugQuery}`} className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute(`/refund-policy${slugQuery}`); }}>Refund</a></li>
            <li><a href={`/contact${slugQuery}`} className="km-legal-nav-link" onClick={(e) => { e.preventDefault(); navigateRoute(`/contact${slugQuery}`); }}>Contact</a></li>
          </ul>

          <div className="km-legal-actions">
            <button type="button" className="km-legal-back-btn" onClick={handleBackToLanding}>
              <ArrowLeft size={14} /> <span style={{ fontSize: '0.8rem' }}>Back to Menu</span>
            </button>
          </div>
        </div>
      </header>
    );
  }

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
