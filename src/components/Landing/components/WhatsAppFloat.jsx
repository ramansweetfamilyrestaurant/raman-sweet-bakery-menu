import React, { useState, useEffect } from 'react';
import { MessageCircle } from 'lucide-react';

export default function WhatsAppFloat() {
  const [supportPhone, setSupportPhone] = useState('');

  useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && data.support_whatsapp) {
          setSupportPhone(String(data.support_whatsapp));
        }
      })
      .catch(() => {});
  }, []);

  const cleanPhone = supportPhone.replace(/[^0-9]/g, '');
  if (cleanPhone.length < 10) return null;

  const handleOpenWhatsApp = () => {
    const waText = encodeURIComponent('Hi TouchQR Team 👋 I want to know more about TouchQR digital menu for my business.');
    window.open(`https://wa.me/${cleanPhone}?text=${waText}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="km-whatsapp-float"
      role="button"
      tabIndex={0}
      aria-label="Chat with TouchQR Support on WhatsApp"
      onClick={handleOpenWhatsApp}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleOpenWhatsApp(); } }}
      title="Chat with TouchQR Support"
    >
      <div className="km-whatsapp-pulse" />
      <div className="km-whatsapp-icon">
        <MessageCircle size={24} color="#FFFFFF" />
      </div>
      <span className="km-whatsapp-tooltip">Chat with Us 👋</span>
    </div>
  );
}
