import React, { useState } from 'react';
import { Smartphone, MessageSquare, Flame, Star, Printer, BarChart3, ChevronDown, ChevronUp } from 'lucide-react';

export default function Features() {
  const [showAllMobile, setShowAllMobile] = useState(false);

  const featureList = [
    {
      icon: <Flame size={24} />,
      title: 'Waiter, KDS, Runner & Hotel Staff Apps',
      desc: 'Real-time kitchen display, Dine-In Waiter App (Ready alerts & table calls), Cinema Runner App, and Hotel Staff App (Room Service & Housekeeping) with sound alerts, PIN login, and single-device lock.',
      featured: true,
      tags: ['Waiter App', 'PIN Auth', 'Single-Device Lock', 'Audio Alerts']
    },
    {
      icon: <Smartphone size={24} />,
      title: 'Smart QR Catalogs & Menus',
      desc: 'Fast mobile-first loading with rich images, half/full or weight pricing (250g/500g/1kg), luxury themes, and instant EN + हिंदी language switch.'
    },
    {
      icon: <MessageSquare size={24} />,
      title: 'Tables, Rooms, Seats & Counters',
      desc: 'Purpose-built ordering flows including Charge to Room (Stay Bill), Interval Rush Auto-Fire, Counter Quick POS, and Live Token Display Board.'
    },
    {
      icon: <Star size={24} />,
      title: 'Smart Google Reviews & Feedback',
      desc: 'Collect direct guest feedback for management and make it easy for customers to share their experience on Google Maps with AI-assisted drafts.'
    },
    {
      icon: <Printer size={24} />,
      title: 'Thermal KOT & Check-Out Receipts',
      desc: 'Connect Bluetooth or USB thermal printers for kitchen KOTs, 5% GST tax invoices, and 1-click printable Hotel Stay Folio receipts.'
    },
    {
      icon: <BarChart3 size={24} />,
      title: 'Business Sales Analytics',
      desc: 'Track daily revenue, top-selling items, peak hours, runner dispatch breakdowns, and export CSV/Excel reports anytime.',
      wide: true
    }
  ];

  return (
    <section id="features" className="km-features-section">
      <div className="km-container">
        <div className="km-section-header">
          <div className="km-badge">
            <span>⚡ POWERFUL FEATURES</span>
          </div>
          <h2 className="km-title-lg">Everything Your Business Needs to Go 100% Digital</h2>
          <p className="km-subtitle">
            From dining tables and hotel room service to cinema seats and takeaway counters — one unified operations platform.
          </p>
        </div>

        <div className={`km-bento-grid ${showAllMobile ? 'expanded-mobile' : 'collapsed-mobile'}`}>
          {featureList.map((item, index) => (
            <div key={index} className={`km-bento-card ${item.featured ? 'km-bento-featured' : ''} ${item.wide ? 'km-bento-wide' : ''} ${index >= 4 ? 'mobile-hidden-card' : ''}`}>
              <div className="km-bento-icon">
                {item.icon}
              </div>
              <div style={{ flex: 1 }}>
                <h3 className="km-bento-title">{item.title}</h3>
                <p className="km-bento-desc">{item.desc}</p>
                {Array.isArray(item.tags) && (
                  <div className="km-bento-tags">
                    {item.tags.map((t) => (
                      <span key={t} className="km-bento-tag">{t}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="km-features-toggle-wrap">
          <button 
            className="km-btn-secondary km-features-toggle-btn"
            onClick={() => setShowAllMobile(!showAllMobile)}
          >
            {showAllMobile ? (
              <>Show Less Features <ChevronUp size={16} /></>
            ) : (
              <>View All Features ({featureList.length}) <ChevronDown size={16} /></>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
