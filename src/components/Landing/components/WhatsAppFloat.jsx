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
    <button
      type="button"
      className="tq-wa-float"
      aria-label="Chat with TouchQR Support on WhatsApp"
      onClick={handleOpenWhatsApp}
      title="Chat with TouchQR Support"
    >
      <MessageCircle size={19} style={{ color: '#E8CF96' }} />
      <span className="tq-wa-float-label">Chat with us</span>
    </button>
  );
}
