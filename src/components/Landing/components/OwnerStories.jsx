import React from 'react';
import { Utensils, CakeSlice, Building2, Star } from 'lucide-react';
import { Reveal, StaggerGrid, StaggerItem } from './motionPrimitives';

const STORIES = [
  {
    id: 'pune-cafe',
    icon: Utensils,
    venue: '18-Table Restro-Café',
    venueHi: '18-टेबल रेस्ट्रो-कैफ़े',
    city: 'Koregaon Park, Pune',
    cityHi: 'पुणे',
    metric: '0% Commission · Direct UPI',
    metricHi: '0% कमीशन · डायरेक्ट UPI',
    quoteHi: 'वीकेंड रश में अब वेटर के टेबल पर आने का इंतज़ार नहीं करना पड़ता। गेस्ट QR स्कैन करके सीधे ऑर्डर देता है और किचन में KOT तुरंत प्रिंट हो जाता है।',
    quoteEn: 'During weekend rush, guests scan the table QR, pay directly by UPI, and our Bluetooth kitchen printer fires the KOT in under a second.',
    role: 'Café Owner',
    roleHi: 'कैफ़े ओनर'
  },
  {
    id: 'jaipur-bakery',
    icon: CakeSlice,
    venue: 'Artisan Bakery & Mithai',
    venueHi: 'बेकरी और मिठाई शॉप',
    city: 'Vaishali Nagar, Jaipur',
    cityHi: 'जयपुर',
    metric: '250g / 500g / 1kg Variants',
    metricHi: '250g / 500g / 1kg विकल्प',
    quoteHi: 'त्योहारों में रेट बदलने पर नया मेन्यू प्रिंट नहीं करवाना पड़ता। फोन से 10 सेकंड में प्राइस अपडेट और सीधे टेकअवे ऑर्डर मिल जाते हैं।',
    quoteEn: 'We stopped reprinting paper menus every festival season. Updating 500g/1kg cake prices takes 10 seconds and repeat takeaway orders stay 100% commission-free.',
    role: 'Bakery Co-Founder',
    roleHi: 'बेकरी को-फाउंडर'
  },
  {
    id: 'udaipur-hotel',
    icon: Building2,
    venue: '26-Room Boutique Hotel',
    venueHi: '26-रूम बुटीक होटल',
    city: 'Fateh Sagar, Udaipur',
    cityHi: 'उदयपुर',
    metric: 'Room Service + Checkout Bill',
    metricHi: 'रूम सर्विस + चेकआउट बिल',
    quoteHi: 'हर रूम के QR स्टैंडी से चाय-नाश्ते से लेकर हाउसकीपिंग रिक्वेस्ट तक सब एक स्क्रीन पर आता है, और चेकआउट पर एक क्लिक में GST बिल तैयार।',
    quoteEn: 'Every guest room standee handles 24×7 room service and housekeeping requests in one dashboard, with unified GST folio billing at checkout.',
    role: 'Hotel General Manager',
    roleHi: 'होटल जनरल मैनेजर'
  }
];

export default function OwnerStories({ lang = 'en' }) {
  const isHi = lang === 'hi';

  return (
    <section className="tq-section" style={{ paddingTop: '12px' }} aria-label={isHi ? 'ओनर अनुभव' : 'How Indian venues use TouchQR'}>
      <div className="tq-container">
        <Reveal>
          <div style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 32px' }}>
            <span className="tq-pill-badge">{isHi ? 'रियल वेन्यू वर्कफ़्लो' : 'Built for Indian Hospitality'}</span>
            <h2 className="tq-h2" style={{ marginBottom: '10px' }}>
              {isHi
                ? <>हर शहर, हर तरह के <em>वेन्यू के लिए तैयार</em></>
                : <>Designed for how <em>real venues</em> actually run</>}
            </h2>
            <p className="tq-lead" style={{ margin: '0 auto' }}>
              {isHi
                ? 'डाइन-इन कैफ़े से लेकर बेकरी और बुटीक होटलों तक — बिना कमीशन तेज़ सर्विस।'
                : 'From busy neighborhood cafés to festival bakeries and boutique hotels — zero app friction, zero commission.'}
            </p>
          </div>
        </Reveal>

        <StaggerGrid className="tq-stories-grid">
          {STORIES.map((item) => {
            const Icon = item.icon;
            return (
              <StaggerItem key={item.id}>
                <article className="tq-story-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
                    <span className="tq-story-chip">
                      <Icon size={12} />
                      <span>{isHi ? item.metricHi : item.metric}</span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', color: '#C8A45D' }} aria-hidden="true">
                      <Star size={11} fill="#C8A45D" />
                      <Star size={11} fill="#C8A45D" />
                      <Star size={11} fill="#C8A45D" />
                      <Star size={11} fill="#C8A45D" />
                      <Star size={11} fill="#C8A45D" />
                    </span>
                  </div>

                  <p className="tq-story-quote">
                    “{isHi ? item.quoteHi : item.quoteEn}”
                  </p>

                  <div className="tq-story-meta">
                    <div>
                      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--tq-ink)' }}>
                        {isHi ? item.venueHi : item.venue}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--tq-muted)' }}>
                        {isHi ? item.roleHi : item.role} · {isHi ? item.cityHi : item.city}
                      </div>
                    </div>
                  </div>
                </article>
              </StaggerItem>
            );
          })}
        </StaggerGrid>
      </div>
    </section>
  );
}
