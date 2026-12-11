import React, { useState, useEffect } from 'react';
import LegalHeader from './LegalHeader';
import LegalFooter from './LegalFooter';
import { ChevronDown, ChevronUp, Clock, ShieldCheck, Store, MapPin, Phone } from 'lucide-react';
import { fetchRestaurantInfo } from '../../api/client';
import './LegalPage.css';

function getMerchantSlugFromSearch() {
  if (typeof window === 'undefined') return '';
  return (new URLSearchParams(window.location.search || '').get('slug') || '').trim();
}

export function useMerchantLegalInfo(pageTitle = '', skip = false) {
  const initialSlug = getMerchantSlugFromSearch();
  const [merchantInfo, setMerchantInfo] = useState(null);
  const [loadingMerchant, setLoadingMerchant] = useState(() => Boolean(initialSlug && !skip));
  const [merchantError, setMerchantError] = useState(false);

  useEffect(() => {
    if (skip || typeof window === 'undefined') return undefined;
    const slug = getMerchantSlugFromSearch();
    if (!slug) {
      setLoadingMerchant(false);
      setMerchantError(false);
      return undefined;
    }
    let active = true;
    setLoadingMerchant(true);
    setMerchantError(false);
    fetchRestaurantInfo(slug)
      .then((data) => {
        if (!active) return;
        if (!data?.name) {
          setMerchantError(true);
          setLoadingMerchant(false);
          return;
        }
        setMerchantInfo(data);
        setLoadingMerchant(false);
        if (typeof document !== 'undefined' && pageTitle) {
          document.title = `${data.name} - ${pageTitle}`;
        }
      })
      .catch(() => {
        if (!active) return;
        setMerchantError(true);
        setLoadingMerchant(false);
      });
    return () => { active = false; };
  }, [pageTitle, skip]);

  return { merchantInfo, loadingMerchant, merchantError, hasSlug: Boolean(initialSlug) };
}

export default function LegalPageLayout({
  title,
  categoryBadge = "OFFICIAL POLICY",
  lastUpdated = "August 10, 2026",
  tocItems = [],
  children,
  onOpenLogin,
  onStartTrial,
  merchantInfo: merchantInfoProp,
  loadingMerchant: loadingMerchantProp,
  merchantError: merchantErrorProp,
  hasSlug: hasSlugProp
}) {
  const [tocExpanded, setTocExpanded] = useState(true);
  const fetched = useMerchantLegalInfo(title, merchantInfoProp !== undefined);
  const merchantInfo = merchantInfoProp !== undefined ? merchantInfoProp : fetched.merchantInfo;
  const hasSlug = hasSlugProp !== undefined ? hasSlugProp : fetched.hasSlug;
  const loadingMerchant = loadingMerchantProp !== undefined ? loadingMerchantProp : fetched.loadingMerchant;
  const merchantError = merchantErrorProp !== undefined ? merchantErrorProp : fetched.merchantError;

  if (hasSlug && loadingMerchant) {
    return (
      <div className="km-legal-wrapper">
        <main className="km-legal-container" style={{ paddingTop: '64px', paddingBottom: '64px' }}>
          <div className="km-legal-title-card" style={{ textAlign: 'center', padding: '40px 24px' }}>
            <div style={{ width: '34px', height: '34px', border: '3px solid #E2E8F0', borderTopColor: '#059669', borderRadius: '50%', margin: '0 auto 14px', animation: 'spin 0.8s linear infinite' }} />
            <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0F172A' }}>Loading {title}...</div>
            <div style={{ fontSize: '0.8rem', color: '#64748B', marginTop: '4px' }}>Fetching business policy details</div>
          </div>
        </main>
      </div>
    );
  }

  if (hasSlug && merchantError) {
    return (
      <div className="km-legal-wrapper">
        <main className="km-legal-container" style={{ paddingTop: '64px', paddingBottom: '64px' }}>
          <div className="km-legal-title-card" style={{ textAlign: 'center', padding: '40px 24px' }}>
            <h1 className="km-legal-h1" style={{ marginBottom: '8px' }}>{title}</h1>
            <p style={{ fontSize: '0.9rem', color: '#64748B', margin: 0 }}>
              Business details could not be loaded for this link. Please open the policy directly from the business menu footer.
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="km-legal-wrapper">
      <LegalHeader onOpenLogin={onOpenLogin} merchantInfo={merchantInfo} />

      <main className="km-legal-container">
        {/* Title Header Card */}
        <div className="km-legal-title-card">
          <div className="km-legal-badge">
            <ShieldCheck size={13} color="#856404" />
            <span>{merchantInfo?.name ? `${categoryBadge} · ${merchantInfo.name.toUpperCase()}` : categoryBadge}</span>
          </div>
          <h1 className="km-legal-h1">{merchantInfo?.name ? `${merchantInfo.name} — ${title}` : title}</h1>
          <div className="km-legal-meta">
            <Clock size={14} />
            <span>Last Updated: {lastUpdated}</span>
          </div>
          {merchantInfo && (
            <div style={{
              marginTop: '14px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              textAlign: 'left',
              fontSize: '0.84rem',
              color: '#334155',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}>
              <div style={{ fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Store size={15} color="#059669" />
                <span>Merchant / Business Entity: {merchantInfo.name}</span>
              </div>
              {merchantInfo.address && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.80rem' }}>
                  <MapPin size={14} color="#64748B" />
                  <span>{merchantInfo.address}</span>
                </div>
              )}
              {merchantInfo.phone && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.80rem' }}>
                  <Phone size={14} color="#64748B" />
                  <span>Customer Support: {merchantInfo.phone}</span>
                </div>
              )}
              <div style={{ fontSize: '0.74rem', color: '#64748B', marginTop: '2px' }}>
                This policy governs customer orders, cancellations, refunds, and online payments placed directly with <strong>{merchantInfo.name}</strong>.
              </div>
            </div>
          )}
        </div>

        {/* Table of Contents (if items provided) */}
        {tocItems && tocItems.length > 0 && (
          <div className="km-legal-toc">
            <button
              type="button"
              className="km-toc-toggle"
              onClick={() => setTocExpanded(!tocExpanded)}
              aria-label="Toggle Table of Contents"
            >
              <span>On this page ({tocItems.length} Sections)</span>
              {tocExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {tocExpanded && (
              <ul className="km-toc-list">
                {tocItems.map((item, idx) => (
                  <li key={idx} className="km-toc-item">
                    <a href={`#${item.id}`}>
                      {idx + 1}. {item.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Main Legal Content Body */}
        <div className="km-legal-content">
          {children}
        </div>
      </main>

      <LegalFooter onOpenLogin={onOpenLogin} onStartTrial={onStartTrial} merchantInfo={merchantInfo} />
    </div>
  );
}
