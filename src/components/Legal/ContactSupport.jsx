import React, { useState, useEffect } from 'react';
import LegalPageLayout, { useMerchantLegalInfo } from './LegalPageLayout';
import { Mail, Phone, MessageSquare, Clock, CheckCircle, Send, MapPin } from 'lucide-react';

export default function ContactSupport({ onOpenLogin, onStartTrial }) {
  const { merchantInfo, loadingMerchant, merchantError, hasSlug } = useMerchantLegalInfo('Contact Us');
  const [supportWhatsapp, setSupportWhatsapp] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportEmail, setSupportEmail] = useState('support@touchqr.in');
  const [trialDays, setTrialDays] = useState(16);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!hasSlug && !merchantInfo) {
      document.title = 'TouchQR - Contact & Support';
    }
    window.scrollTo(0, 0);
    if (hasSlug) return;

    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) {
          setSupportWhatsapp(data.support_whatsapp);
        }
        if (data && data.support_phone) {
          setSupportPhone(String(data.support_phone).trim());
        }
        if (data && data.support_email && String(data.support_email).includes('@')) {
          setSupportEmail(String(data.support_email).trim());
        }
        const td = parseInt(data?.default_trial_days, 10);
        if (Number.isFinite(td) && td > 0) setTrialDays(td);
      })
      .catch(() => { });
  }, [hasSlug, merchantInfo]);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    restaurantName: '',
    subject: 'General Support',
    message: ''
  });

  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [waFallbackUrl, setWaFallbackUrl] = useState('');
  const [networkFallbackUsed, setNetworkFallbackUsed] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.phone.trim() || !formData.message.trim() || loading) return;

    setLoading(true);
    setSubmitError('');
    setNetworkFallbackUsed(false);

    let savedOnServer = false;
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(data.message || data.error || 'Could not submit your request. Please check your details and try again.');
        setLoading(false);
        return;
      }
      savedOnServer = true;
    } catch (err) {
      setNetworkFallbackUsed(true);
    }

    // 2. Build WhatsApp support inquiry URL only when a real support number is configured
    const targetPhone = (supportWhatsapp || supportPhone || '').replace(/[^0-9]/g, '');
    const waText = `*New TouchQR Support Request*\n\n` +
      `👤 *Name:* ${formData.name}\n` +
      `📞 *Phone:* ${formData.phone}\n` +
      `🏪 *Restaurant:* ${formData.restaurantName || 'N/A'}\n` +
      `📌 *Topic:* ${formData.subject}\n\n` +
      `💬 *Message:* ${formData.message}`;

    const waUrl = targetPhone.length >= 10 ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(waText)}` : '';
    setWaFallbackUrl(waUrl);
    setSubmitted(true);
    setLoading(false);

    if (!savedOnServer) {
      setSubmitError(waUrl
        ? 'Could not reach support server directly — please continue via WhatsApp below so our team receives your message.'
        : 'Could not reach support server directly — please email us below so our team receives your message.');
    }

    // Auto-open WhatsApp chat with support team only when a valid WhatsApp URL exists
    if (waUrl) {
      setTimeout(() => {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }, 400);
    }
  };

  if (hasSlug && (loadingMerchant || merchantError)) {
    return (
      <LegalPageLayout
        title="Contact & Support"
        onOpenLogin={onOpenLogin}
        onStartTrial={onStartTrial}
        merchantInfo={merchantInfo}
        loadingMerchant={loadingMerchant}
        merchantError={merchantError}
        hasSlug={hasSlug}
      />
    );
  }

  return (
    <LegalPageLayout
      title={merchantInfo ? 'Contact & Support' : 'Contact TouchQR Support'}
      categoryBadge={merchantInfo ? 'MERCHANT SUPPORT' : 'HELP CENTER'}
      lastUpdated={merchantInfo ? 'December 2026' : 'August 10, 2026'}
      onOpenLogin={onOpenLogin}
      onStartTrial={onStartTrial}
      merchantInfo={merchantInfo}
    >
      {merchantInfo && (
        <section className="km-legal-section">
          <h2 className="km-legal-h2">Contact {merchantInfo.name}</h2>
          <p className="km-legal-p">
            For order assistance, delivery updates, or refund support at <strong>{merchantInfo.name}</strong>, please reach us directly using the details below:
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '16px', margin: '18px 0' }}>
            {merchantInfo.phone && (
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                <div style={{ color: '#059669', marginBottom: '6px' }}><Phone size={20} /></div>
                <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem' }}>Venue Phone</strong>
                <a href={`tel:${merchantInfo.phone}`} style={{ fontSize: '0.88rem', color: '#059669', fontWeight: 700, textDecoration: 'none' }}>{merchantInfo.phone}</a>
              </div>
            )}
            {(merchantInfo.openingHours || merchantInfo.opening_hours) && (
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                <div style={{ color: '#D97706', marginBottom: '6px' }}><Clock size={20} /></div>
                <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem' }}>Opening Hours</strong>
                <span style={{ fontSize: '0.84rem', color: 'var(--km-muted)' }}>{merchantInfo.openingHours || merchantInfo.opening_hours}</span>
              </div>
            )}
            {merchantInfo.address && (
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px' }}>
                <div style={{ color: '#6366F1', marginBottom: '6px' }}><MapPin size={20} /></div>
                <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem' }}>Address</strong>
                <span style={{ fontSize: '0.84rem', color: 'var(--km-muted)' }}>{merchantInfo.address}</span>
              </div>
            )}
          </div>
        </section>
      )}
      {!merchantInfo && (
      <section className="km-legal-section">
        <h2 className="km-legal-h2">How Can We Help You Today?</h2>
        <p className="km-legal-p">
          Whether you need assistance setting up your digital QR menu, configuring Bluetooth thermal printers, managing live KOT orders, or updating your subscription plan, our dedicated support team is here to assist your restaurant.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '16px', margin: '24px 0' }}>
          <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ color: '#059669', marginBottom: '8px' }}><Mail size={20} /></div>
            <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem', marginBottom: '4px' }}>Official Support Email</strong>
            <a href={`mailto:${supportEmail}`} style={{ fontSize: '0.88rem', color: '#059669', fontWeight: 700, textDecoration: 'none', wordBreak: 'break-all' }}>
              {supportEmail}
            </a>
            <div style={{ fontSize: '0.78rem', color: 'var(--km-muted)', marginTop: '4px' }}>
              TouchQR Official Support Desk
            </div>
          </div>

          <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ color: '#D4AF37', marginBottom: '8px' }}><Phone size={20} /></div>
            <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem', marginBottom: '4px' }}>Phone &amp; WhatsApp Support</strong>
            {(supportPhone || (supportWhatsapp && supportWhatsapp.replace(/[^0-9]/g, '') !== '919876543210')) && (
              <a
                href={`https://wa.me/${(supportWhatsapp || supportPhone).replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: '0.86rem', color: '#059669', fontWeight: 700, textDecoration: 'none', display: 'inline-block', marginBottom: '4px' }}
              >
                {supportPhone || `+${supportWhatsapp.replace(/[^0-9]/g, '')}`}
              </a>
            )}
            <span style={{ display: 'block', fontSize: '0.82rem', color: 'var(--km-muted)' }}>Priority assistance for active subscribers.</span>
          </div>

          <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ color: '#10B981', marginBottom: '8px' }}><Clock size={20} /></div>
            <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem', marginBottom: '4px' }}>Support Hours</strong>
            <span style={{ fontSize: '0.84rem', color: 'var(--km-muted)' }}>Monday to Saturday: 9:00 AM – 9:00 PM IST.</span>
          </div>

          <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '16px', boxSizing: 'border-box' }}>
            <div style={{ color: '#6366F1', marginBottom: '8px' }}><MessageSquare size={20} /></div>
            <strong style={{ display: 'block', color: 'var(--km-text)', fontSize: '0.95rem', marginBottom: '4px' }}>Instant Menu Setup</strong>
            <span style={{ fontSize: '0.84rem', color: 'var(--km-muted)' }}>Start your {trialDays}-day free trial instantly without waiting.</span>
          </div>
        </div>

        {/* Contact Form Container */}
        <div style={{ background: 'var(--km-white)', border: '1.5px solid var(--km-border)', borderRadius: '16px', padding: '20px 16px', marginTop: '28px', boxShadow: '0 4px 14px rgba(15, 23, 42, 0.03)', boxSizing: 'border-box' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 900, color: 'var(--km-green)', margin: '0 0 16px 0' }}>
            Send Us a Support Message
          </h3>

          {submitted ? (
            <div style={{
              background: networkFallbackUsed ? '#FFFBEB' : '#ECFDF5',
              border: networkFallbackUsed ? '1px solid #FDE68A' : '1px solid #A7F3D0',
              borderRadius: '10px',
              padding: '20px',
              textAlign: 'center',
              color: networkFallbackUsed ? '#92400E' : '#065F46'
            }}>
              <CheckCircle size={32} style={{ margin: '0 auto 8px auto', display: 'block', color: networkFallbackUsed ? '#D97706' : '#10B981' }} />
              <strong style={{ fontSize: '1.05rem', display: 'block', marginBottom: '4px' }}>
                {networkFallbackUsed ? 'Complete Request on WhatsApp' : 'Support Request Received!'}
              </strong>
              <p style={{ fontSize: '0.88rem', margin: '0 0 12px 0' }}>
                {submitError || 'Thank you for contacting TouchQR. A customer support representative will review your message and reach out to your registered phone number shortly.'}
              </p>
              {waFallbackUrl && (
                <a
                  href={waFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '8px',
                    background: '#16A34A', color: '#FFFFFF', textDecoration: 'none',
                    padding: '10px 18px', borderRadius: '8px', fontSize: '0.86rem', fontWeight: 800
                  }}
                >
                  Open WhatsApp Support
                </a>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {submitError && (
                <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px', padding: '10px 12px', color: '#991B1B', fontSize: '0.84rem', fontWeight: 700 }}>
                  {submitError}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '14px' }}>
                <div>
                  <label htmlFor="contact-name" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Your Name *</label>
                  <input
                    id="contact-name"
                    type="text"
                    required
                    placeholder="e.g. Ramesh Sharma"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="contact-phone" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Phone / WhatsApp Number *</label>
                  <input
                    id="contact-phone"
                    type="tel"
                    required
                    placeholder="e.g. 9876543210"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label htmlFor="contact-email" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Email Address (Optional)</label>
                  <input
                    id="contact-email"
                    type="email"
                    placeholder="e.g. owner@restaurant.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="contact-business" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Business / Outlet Name (Optional)</label>
                <input
                  id="contact-business"
                  type="text"
                  placeholder="e.g. Royal Sweets, Grand Hotel, Star Cinema"
                  value={formData.restaurantName}
                  onChange={(e) => setFormData({ ...formData, restaurantName: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label htmlFor="contact-subject" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Topic / Category</label>
                <select
                  id="contact-subject"
                  value={formData.subject}
                  onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', background: '#FFF', boxSizing: 'border-box' }}
                >
                  <option value="General Support">General Support</option>
                  <option value="Account & Login">Account & Owner Login</option>
                  <option value="Billing & Subscription">Billing & Subscription</option>
                  <option value="Menu Setup & QR Codes">Menu Setup & QR Codes</option>
                  <option value="Live Kitchen KOT & Printers">Live Kitchen KOT & Thermal Printers</option>
                </select>
              </div>

              <div>
                <label htmlFor="contact-message" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: 'var(--km-text)', marginBottom: '4px' }}>Message Details *</label>
                <textarea
                  id="contact-message"
                  required
                  rows={4}
                  placeholder="How can our support team assist your business?"
                  value={formData.message}
                  onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                  style={{ width: '100%', padding: '10px 12px', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '1rem', resize: 'vertical', boxSizing: 'border-box' }}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  background: 'var(--km-green)',
                  color: '#FFFFFF',
                  border: 'none',
                  padding: '12px 24px',
                  minHeight: '46px',
                  borderRadius: '8px',
                  fontSize: '0.92rem',
                  fontWeight: 900,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.7 : 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                <Send size={16} /> {loading ? 'Sending Request...' : 'Submit Support Request'}
              </button>
            </form>
          )}
        </div>
      </section>
      )}
    </LegalPageLayout>
  );
}
