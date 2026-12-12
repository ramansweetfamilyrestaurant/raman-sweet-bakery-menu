import React, { useEffect, useRef, useState } from 'react';
import { Bell, Droplets, Receipt, Sparkles, UserCheck } from 'lucide-react';
import { createServiceRequest } from '../api/client';
import { isValidQrTokenFormat } from '../utils/qrSecurity';
import { safeStorageGet, safeStorageSet } from '../utils/chunkRecovery';

const SERVICE_CALL_COOLDOWN_MS = 15000;

export default function ServiceRequestModal({ tableNum, slug, onClose, onSuccess, spaceType = '', tableToken = '', lang = 'en', info = null }) {
  const [selectedType, setSelectedType] = useState('water');
  const [customNote, setCustomNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const closeBtnRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isHi = lang === 'hi';
  const normalizedSpaceType = String(spaceType || '').toLowerCase();
  const bizType = String(info?.business_type || '').toLowerCase();
  const bizService = String(info?.service_model || '').toLowerCase();
  const isCounter = normalizedSpaceType === 'counter' || String(tableNum || '').trim().toLowerCase() === 'counter';
  const isCinema = !isCounter && (
    normalizedSpaceType === 'cinema' ||
    normalizedSpaceType === 'cinema_seat' ||
    bizType === 'cinema_theatre' ||
    bizService === 'cinema' ||
    bizService === 'seat_service' ||
    Boolean(tableNum && (tableNum.includes('Screen') || tableNum.includes('Seat') || tableNum.includes('🎬')))
  );
  const isVip = normalizedSpaceType === 'vip';
  const isCabin = normalizedSpaceType === 'cabin';
  const isExplicitDining = ['table', 'cabin', 'vip'].includes(normalizedSpaceType);
  const isHotel = !isCounter && !isCinema && !isVip && !isCabin && (
    normalizedSpaceType === 'room' ||
    (!isExplicitDining && (
      bizType === 'hotel_resort' ||
      bizService === 'hotel' ||
      bizService === 'in_room_dining'
    )) ||
    Boolean(tableNum && (tableNum.includes('Room') || tableNum.includes('🏨')))
  );
  const resolvedSpaceType = normalizedSpaceType || (isCounter ? 'counter' : isCinema ? 'cinema_seat' : isHotel ? 'room' : 'table');

  useEffect(() => {
    if (isCinema && selectedType === 'water') {
      setSelectedType('usher');
    }
  }, [isCinema]);

  const cleanNum = String(tableNum || '1').trim();
  const seatMatch = isCinema
    ? cleanNum.match(/^(?:screen\s*(\d+)[\s\-_•|,]+row\s*([a-zA-Z0-9]+)[\s\-_•|,]+seat\s*(\d+)|s?(\d+)[\-_:,]([a-zA-Z0-9]+)[\-_:,](\d+))/i)
    : null;
  const cleanSpaceLabel = isCinema
    ? (seatMatch
      ? `Screen ${seatMatch[1] || seatMatch[4]} • Row ${(seatMatch[2] || seatMatch[5]).toUpperCase()} • Seat ${seatMatch[3] || seatMatch[6]}`
      : (/screen|seat/i.test(cleanNum) ? cleanNum : `${isHi ? 'सीट' : 'Seat'} ${cleanNum}`))
    : isHotel
      ? (/room/i.test(cleanNum) ? cleanNum : `${isHi ? 'रूम' : 'Room'} ${cleanNum}`)
      : isVip
        ? (/vip/i.test(cleanNum) ? cleanNum : `VIP ${cleanNum}`)
        : isCabin
          ? (/cabin/i.test(cleanNum) ? cleanNum : `${isHi ? 'केबिन' : 'Cabin'} ${cleanNum}`)
          : (/table/i.test(cleanNum) ? cleanNum : `${isHi ? 'टेबल' : 'Table'} ${cleanNum}`);

  useEffect(() => {
    isMountedRef.current = true;
    const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
    if (isCounter) {
      if (onCloseRef.current) onCloseRef.current();
      return () => { isMountedRef.current = false; };
    }
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    if (closeBtnRef.current && typeof closeBtnRef.current.focus === 'function') {
      try { closeBtnRef.current.focus(); } catch {}
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !submittingRef.current && onCloseRef.current) onCloseRef.current();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleEsc);
    }
    return () => {
      isMountedRef.current = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleEsc);
      }
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch {}
      }
    };
  }, [isCounter]);

  // Pure Counter takeaway is self-service only with no seat/table call modal
  if (isCounter) {
    return null;
  }

  const requestOptions = isCinema
    ? [
        {
          id: 'usher',
          label: isHi ? 'सीट अशर / स्टाफ बुलाएं 🛎️' : 'Call Seat Usher / Attendant 🛎️',
          icon: <UserCheck size={20} color="#7C3AED" />,
          desc: isHi ? 'आपकी सीट पर तुरंत सहायता के लिए स्टाफ भेजें' : 'Send theatre attendant to assist at your seat'
        },
        {
          id: 'water',
          label: isHi ? 'पीने का पानी / बोतल 💧' : 'Drinking Water / Bottle 💧',
          icon: <Droplets size={20} color="#0284C7" />,
          desc: isHi ? 'आपकी सीट पर पानी की आवश्यकता है' : 'Request drinking water at your seat'
        },
        {
          id: 'clean',
          label: isHi ? 'टिश्यू / सीट सफ़ाई 🧹' : 'Napkins / Seat Cleanup 🧹',
          icon: <Sparkles size={20} color="#059669" />,
          desc: isHi ? 'अतिरिक्त नैपकिन या सफ़ाई के लिए अनुरोध' : 'Extra tissues, napkins, or spill cleanup'
        },
        {
          id: 'support',
          label: isHi ? 'AC / साउंड / सीट सहायता 🎬' : 'AC / Sound / Seat Help 🎬',
          icon: <Bell size={20} color="#D97706" />,
          desc: isHi ? 'ऑडिटोरियम तापमान, सीट या स्क्रीन सहायता' : 'Report auditorium AC, audio, or seat issue'
        }
      ]
    : [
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
      label: isHotel
        ? (isHi ? 'हाउसकीपिंग सफाई 🧹' : 'Housekeeping Clean Up 🧹')
        : (isHi ? `${isCabin ? 'केबिन' : isVip ? 'VIP लाउंज' : 'टेबल'} साफ करवाएं 🧹` : 'Clean Surface / Area 🧹'),
      icon: <Sparkles size={20} color="#059669" />,
      desc: isHotel ? (isHi ? 'रूम की सफाई का अनुरोध करें' : 'Request room housekeeping') : (isHi ? 'जगह / टेबल साफ करें' : 'Wipe or clean space surface')
    },
    ...(isHotel ? [{
      id: 'amenities',
      label: isHi ? 'तौलिया और टॉयलेटरीज़ 🪥' : 'Extra Towels & Toiletries 🪥',
      icon: <Sparkles size={20} color="#0D9488" />,
      desc: isHi ? 'ताज़ा तौलिया, तकिया, डेंटल किट, साबुन' : 'Fresh towels, pillows, dental kit, soap'
    }, {
      id: 'laundry',
      label: isHi ? 'लॉन्ड्री पिकअप 👔' : 'Laundry Pickup 👔',
      icon: <Sparkles size={20} color="#2563EB" />,
      desc: isHi ? 'कपड़े धुलवाने / प्रेस के लिए पिकअप' : 'Send clothes for washing or pressing'
    }, {
      id: 'maintenance',
      label: isHi ? 'रूम मेंटेनेंस / AC-TV 🔧' : 'Room Maintenance / AC-TV 🔧',
      icon: <BellRing size={20} color="#EA580C" />,
      desc: isHi ? 'AC, लाइट, गीज़र या TV की समस्या' : 'Report AC, light, geyser, or TV issue'
    }, {
      id: 'cab',
      label: isHi ? 'कैब / ट्रैवल डेस्क 🚕' : 'Cab / Travel Desk 🚕',
      icon: <UserCheck size={20} color="#0F766E" />,
      desc: isHi ? 'एयरपोर्ट / स्टेशन टैक्सी या ट्रैवल मदद' : 'Book airport / station taxi or travel help'
    }] : []),
    {
      id: 'waiter',
      label: isHotel ? (isHi ? 'रूम सर्विस स्टाफ बुलाएं 🛎️' : 'Room Service Attendant 🛎️') : (isHi ? 'स्टाफ / वेटर बुलाएं ❓' : 'Call Staff / Attendant ❓'),
      icon: <UserCheck size={20} color="#7C3AED" />,
      desc: isHotel ? (isHi ? 'रूम में स्टाफ सहायता चाहिए' : 'Staff attendant needed at room') : (isHi ? 'स्टाफ सहायता के लिए बुलाएं' : 'Staff needed at location')
    }
  ];

  const cooldownKey = `touchqr_sr_cd_${String(slug || 'default').toLowerCase()}_${resolvedSpaceType}_${cleanNum}`;

  const handleSubmit = async (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (submittingRef.current) return;
    setErrorMsg('');

    const cleanTok = String(tableToken || '').trim();
    if (!cleanTok || !isValidQrTokenFormat(cleanTok)) {
      setErrorMsg(isHi ? 'कृपया स्टाफ बुलाने के लिए पहले वैध QR कोड स्कैन करें।' : 'Please scan a valid QR code at your location to request staff.');
      return;
    }

    const lastSentMs = parseInt(safeStorageGet(cooldownKey, '0', 'session') || '0', 10);
    if (Number.isFinite(lastSentMs) && lastSentMs > 0 && Date.now() - lastSentMs < SERVICE_CALL_COOLDOWN_MS) {
      const waitSecs = Math.max(1, Math.ceil((SERVICE_CALL_COOLDOWN_MS - (Date.now() - lastSentMs)) / 1000));
      setErrorMsg(isHi ? `स्टाफ को अभी-अभी सूचित किया गया है। कृपया ${waitSecs} सेकंड प्रतीक्षा करें।` : `Staff was just notified. Please wait ${waitSecs}s before sending another request.`);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const selectedObj = requestOptions.find(o => o.id === selectedType);
      const reqLabel = selectedObj ? selectedObj.label : (isHotel ? 'Room Service' : 'Call Staff');
      const res = await createServiceRequest({
        slug: slug || '',
        table_number: tableNum || '1',
        space_type: resolvedSpaceType,
        table_token: cleanTok,
        request_type: reqLabel,
        note: String(customNote || '').slice(0, 255)
      });
      safeStorageSet(cooldownKey, String(Date.now()), 'session');

      if (!isMountedRef.current) return;
      if (onSuccess) {
        onSuccess(res?.message || (isHi ? `🛎️ ${cleanSpaceLabel} के लिए स्टाफ को सूचित कर दिया गया है!` : `🛎️ Staff notified for ${cleanSpaceLabel}!`));
      }
      if (onClose) onClose();
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMsg(err.message || (isHi ? 'स्टाफ को अनुरोध नहीं भेजा जा सका। कृपया दोबारा प्रयास करें।' : 'Failed to send request to staff'));
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleRadioKeyDown = (idx, e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      const next = requestOptions[(idx + 1) % requestOptions.length];
      setSelectedType(next.id);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = requestOptions[(idx - 1 + requestOptions.length) % requestOptions.length];
      setSelectedType(prev.id);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-modal-title"
      onClick={(e) => { if (e.target === e.currentTarget && !submittingRef.current && onClose) onClose(); }}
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
                {isHotel ? (isHi ? 'रूम सर्विस एवं सहायता' : 'Room Service & Assistance') : isCinema ? (isHi ? 'सीट अशर / सहायता' : 'Help & Seat Usher') : (isHi ? 'स्टाफ / सहायता बुलाएं' : 'Call Staff / Attendant')}
              </strong>
              <span style={{ fontSize: '0.74rem', color: 'var(--theme-price-color, var(--primary-emerald, #059669))', fontWeight: 800 }}>
                {cleanSpaceLabel}
              </span>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            disabled={submitting}
            onClick={() => { if (!submitting && onClose) onClose(); }}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            style={{ background: 'var(--bg-secondary, #F1F5F9)', color: 'var(--text-dark, #374151)', border: '1px solid var(--theme-card-border, transparent)', width: '40px', height: '40px', borderRadius: '50%', cursor: submitting ? 'not-allowed' : 'pointer', fontWeight: 900, flexShrink: 0, opacity: submitting ? 0.5 : 1 }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Options List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }} role="radiogroup" aria-labelledby="service-modal-title">
            {requestOptions.map((opt, idx) => (
              <button
                type="button"
                key={opt.id}
                role="radio"
                tabIndex={selectedType === opt.id ? 0 : -1}
                aria-checked={selectedType === opt.id}
                onKeyDown={(e) => handleRadioKeyDown(idx, e)}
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
              maxLength={255}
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
                fontSize: '0.85rem'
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
            type="submit"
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
              : isCinema
                ? (isHi ? '🛎️ अभी अशर बुलाएं' : '🛎️ Call Seat Usher')
                : (isHi ? '🛎️ अभी स्टाफ बुलाएं' : '🛎️ Call Staff Now')}
          </button>
        </form>
      </div>
    </div>
  );
}
