import React, { useEffect, useState } from 'react';
import { Bell, Droplets, Receipt, Sparkles, UserCheck } from 'lucide-react';
import { createServiceRequest } from '../api/client';

export default function ServiceRequestModal({ tableNum, slug, onClose, onSuccess, spaceType = 'table', tableToken = '', lang = 'en' }) {
  const [selectedType, setSelectedType] = useState('water');
  const [customNote, setCustomNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isHi = lang === 'hi';
  const normalizedSpaceType = String(spaceType || '').toLowerCase();
  const isCounter = normalizedSpaceType === 'counter' || String(tableNum || '').trim().toLowerCase() === 'counter';
  const isCinema = !isCounter && (normalizedSpaceType === 'cinema' || normalizedSpaceType === 'cinema_seat' || Boolean(tableNum && (tableNum.includes('Screen') || tableNum.includes('Seat') || tableNum.includes('🎬'))));
  const isHotel = !isCounter && !isCinema && (normalizedSpaceType === 'room' || Boolean(tableNum && (tableNum.includes('Room') || tableNum.includes('🏨'))));
  const isVip = normalizedSpaceType === 'vip';
  const isCabin = normalizedSpaceType === 'cabin';

  const cleanNum = String(tableNum || '1').trim();
  const cleanSpaceLabel = isHotel
    ? (/room/i.test(cleanNum) ? cleanNum : `${isHi ? 'रूम' : 'Room'} ${cleanNum}`)
    : isVip
      ? (/vip/i.test(cleanNum) ? cleanNum : `VIP ${cleanNum}`)
      : isCabin
        ? (/cabin/i.test(cleanNum) ? cleanNum : `${isHi ? 'केबिन' : 'Cabin'} ${cleanNum}`)
        : (/table/i.test(cleanNum) ? cleanNum : `${isHi ? 'टेबल' : 'Table'} ${cleanNum}`);

  useEffect(() => {
    // Cinema & Counter are self-service ordering flows with NO customer staff-call modal
    if (isCinema || isCounter) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleEsc);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleEsc);
      }
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [onClose, isCinema, isCounter]);

  // Cinema & Counter are self-service ordering flows with NO customer staff-call modal
  if (isCinema || isCounter) {
    return null;
  }

  const requestOptions = [
    {
      id: 'water',
      label: isHi ? 'पीने का पानी 💧' : 'Drinking Water 💧',
      icon: <Droplets size={20} color="#0284C7" />,
      desc: isHi ? 'ताज़ा पीने का पानी भेजें' : 'Bring fresh drinking water'
    },
    {
      id: 'bill',
      label: isHotel ? (isHi ? 'रूम बिल मंगाएं 🧾' : 'Room Folio / Bill 🧾') : (isHi ? 'फाइनल बिल मंगाएं 🧾' : 'Request Final Bill 🧾'),
      icon: <Receipt size={20} color="#D97706" />,
      desc: isHotel ? (isHi ? 'रूम में बिल / फ़ोलियो भेजें' : 'Send folio / bill to room') : (isHi ? 'आपकी सीट पर प्रिंटेड बिल भेजें' : 'Send printed bill to your location')
    },
    {
      id: 'clean',
      label: isHotel ? (isHi ? 'हाउसकीपिंग सफाई 🧹' : 'Housekeeping Clean Up 🧹') : (isHi ? 'टेबल साफ करवाएं 🧹' : 'Clean Surface / Area 🧹'),
      icon: <Sparkles size={20} color="#059669" />,
      desc: isHotel ? (isHi ? 'रूम की सफाई का अनुरोध करें' : 'Request room housekeeping') : (isHi ? 'टेबल / जगह साफ करें' : 'Wipe or clean space surface')
    },
    ...(isHotel ? [{
      id: 'amenities',
      label: isHi ? 'होटल सुविधाएं और टॉवल 🪥' : 'Hotel Amenities & Toiletries 🪥',
      icon: <Sparkles size={20} color="#0D9488" />,
      desc: isHi ? 'ताज़ा तौलिया, डेंटल किट, साबुन आदि' : 'Fresh towels, dental kit, slippers, soap'
    }] : []),
    {
      id: 'waiter',
      label: isHotel ? (isHi ? 'रूम सर्विस स्टाफ बुलाएं 🛎️' : 'Room Service Attendant 🛎️') : (isHi ? 'स्टाफ / वेटर बुलाएं ❓' : 'Call Staff / Attendant ❓'),
      icon: <UserCheck size={20} color="#7C3AED" />,
      desc: isHotel ? (isHi ? 'रूम में स्टाफ सहायता चाहिए' : 'Staff attendant needed at room') : (isHi ? 'स्टाफ सहायता के लिए बुलाएं' : 'Staff needed at location')
    }
  ];

  const handleSubmit = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      const selectedObj = requestOptions.find(o => o.id === selectedType);
      const reqLabel = selectedObj ? selectedObj.label : (isHotel ? 'Room Service' : 'Call Staff');
      const res = await createServiceRequest({
        slug: slug || '',
        table_number: tableNum || '1',
        space_type: spaceType,
        table_token: tableToken,
        request_type: reqLabel,
        note: customNote
      });

      if (onSuccess) {
        onSuccess(res?.message || (isHi ? `🛎️ ${cleanSpaceLabel} के लिए स्टाफ को सूचित कर दिया गया है!` : `🛎️ Staff notified for ${cleanSpaceLabel}!`));
      }
      onClose();
    } catch (err) {
      setErrorMsg(err.message || (isHi ? 'स्टाफ को अनुरोध नहीं भेजा जा सका। कृपया दोबारा प्रयास करें।' : 'Failed to send request to staff'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-modal-title"
      onClick={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 10005,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div style={{
        background: 'var(--theme-modal-bg, #FFFFFF)',
        color: 'var(--text-dark, #0F172A)',
        borderRadius: '24px',
        maxWidth: '420px',
        width: '100%',
        maxHeight: '90dvh',
        overflowY: 'auto',
        boxSizing: 'border-box',
        padding: '22px 20px',
        boxShadow: '0 20px 50px rgba(0,0,0,0.4)',
        border: '1.5px solid var(--theme-card-border, var(--theme-modal-border, rgba(0,0,0,0.1)))',
        animation: 'fadeIn 0.25s ease-out'
      }}>
        {/* Modal Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1.5px solid var(--theme-card-border, var(--theme-divider, #F1F5F9))', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
            <div style={{ background: 'var(--theme-badge-bg, #ECFDF5)', color: 'var(--theme-price-color, var(--primary-emerald, #059669))', padding: '8px', borderRadius: '50%', display: 'flex', flexShrink: 0 }}>
              <Bell size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <strong id="service-modal-title" style={{ fontSize: '1.05rem', color: 'var(--text-dark, #0A2315)', display: 'block', overflowWrap: 'break-word' }}>
                {isHotel ? (isHi ? 'रूम सर्विस एवं सहायता' : 'Room Service & Assistance') : (isHi ? 'स्टाफ / सहायता बुलाएं' : 'Call Staff / Attendant')}
              </strong>
              <span style={{ fontSize: '0.74rem', color: 'var(--theme-price-color, var(--primary-emerald, #059669))', fontWeight: 800 }}>
                {cleanSpaceLabel}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            style={{ background: 'var(--bg-secondary, #F1F5F9)', color: 'var(--text-dark, #374151)', border: '1px solid var(--theme-card-border, transparent)', width: '40px', height: '40px', borderRadius: '50%', cursor: 'pointer', fontWeight: 900, flexShrink: 0 }}
          >
            ✕
          </button>
        </div>

        {/* Options List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }} role="radiogroup" aria-labelledby="service-modal-title">
          {requestOptions.map((opt) => (
            <button
              type="button"
              key={opt.id}
              role="radio"
              aria-checked={selectedType === opt.id}
              onClick={() => { setErrorMsg(''); setSelectedType(opt.id); }}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '12px 14px',
                borderRadius: '14px',
                border: selectedType === opt.id ? '2px solid var(--gold-bright, #10B981)' : '1.5px solid var(--theme-card-border, #E2E8F0)',
                background: selectedType === opt.id ? 'var(--theme-badge-bg, #ECFDF5)' : 'var(--theme-card-bg, #FFFFFF)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                transition: 'all 0.2s ease'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                {opt.icon}
                <div style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: '0.88rem', color: 'var(--text-dark, #1F2937)', display: 'block', overflowWrap: 'break-word' }}>{opt.label}</strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted, #6B7280)' }}>{opt.desc}</span>
                </div>
              </div>
              <div style={{
                width: '18px',
                height: '18px',
                borderRadius: '50%',
                border: selectedType === opt.id ? '6px solid var(--gold-bright, #10B981)' : '2px solid var(--border-light, #CBD5E1)',
                background: 'var(--theme-card-bg, #FFFFFF)',
                flexShrink: 0
              }} />
            </button>
          ))}
        </div>

        {/* Optional Custom Note Input */}
        <div style={{ marginBottom: errorMsg ? '12px' : '20px' }}>
          <label htmlFor="service-custom-note" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-dark, #374151)', marginBottom: '4px' }}>
            {isHi ? 'अतिरिक्त निर्देश (वैकल्पिक):' : 'Extra Instruction / Custom Request (Optional):'}
          </label>
          <input
            id="service-custom-note"
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            placeholder={isHi ? 'जैसे: अतिरिक्त चम्मच और नैपकिन लाएं' : 'e.g. Extra spoons & napkins'}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '10px 14px',
              borderRadius: '10px',
              border: '1.5px solid var(--theme-card-border, #CBD5E1)',
              background: 'var(--theme-card-bg, #FFFFFF)',
              color: 'var(--text-dark, #0F172A)',
              fontSize: '0.85rem',
              outline: 'none'
            }}
          />
        </div>

        {errorMsg && (
          <div
            role="alert"
            style={{
              marginBottom: '12px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: '#FEF2F2',
              border: '1px solid #FCA5A5',
              color: '#B91C1C',
              fontSize: '0.78rem',
              fontWeight: 700
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Submit Button */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={submitting}
          style={{
            width: '100%',
            background: 'var(--theme-btn-gradient, linear-gradient(135deg, #10B981 0%, #059669 100%))',
            color: 'var(--theme-btn-text, #FFFFFF)',
            padding: '13px',
            borderRadius: 'var(--radius-pill)',
            fontWeight: 900,
            fontSize: '0.94rem',
            border: 'none',
            cursor: submitting ? 'not-allowed' : 'pointer',
            boxShadow: 'var(--theme-shadow, 0 6px 20px rgba(0, 0, 0, 0.25))',
            opacity: submitting ? 0.7 : 1
          }}
        >
          {submitting
            ? (isHi ? 'स्टाफ को सूचित किया जा रहा है...' : 'Notifying Staff...')
            : (isHi ? '🛎️ अभी स्टाफ बुलाएं' : '🛎️ Call Staff Now')}
        </button>
      </div>
    </div>
  );
}
