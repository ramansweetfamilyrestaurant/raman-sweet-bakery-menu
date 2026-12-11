import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  Sparkles,
  Check,
  ExternalLink,
  RefreshCw,
  Loader2,
  ArrowRight,
  Send
} from 'lucide-react';
import { getCustomerReviewProfile, getHighlightChipLabel } from '../utils/aiReviewGenerator';
import { getBusinessTerminology } from '../utils/businessTaxonomy';
import { getRestaurantLogoUrl } from '../utils/imageHelper';
import { sanitizeHttpUrl, openSafeExternalUrl } from '../utils/customerHelpers';

export default function CustomerReviewModal({ info, lang = 'en', orderedItems = [], spaceLabel = '', onClose }) {
  const isHi = lang === 'hi';
  const terms = getBusinessTerminology(info || {});
  const formatDisplayName = (name) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return '';
    return trimmed === trimmed.toLowerCase()
      ? trimmed.replace(/\b\w/g, (ch) => ch.toUpperCase())
      : trimmed;
  };
  const restoName = formatDisplayName(info?.name) || terms.businessNoun || 'Business';
  const profile = getCustomerReviewProfile(info?.business_type, info?.resto_type);
  const cleanOrderedItems = useMemo(() => {
    if (!Array.isArray(orderedItems)) return [];
    return [...new Set(orderedItems.map((i) => String(i || '').trim()).filter(Boolean))].slice(0, 5);
  }, [orderedItems]);

  const availableChips = useMemo(() => {
    const base = profile.highlights || [];
    const existingLabels = new Set(base.map((c) => String(c.label || '').toLowerCase()));
    const dishChips = cleanOrderedItems
      .filter((name) => !existingLabels.has(name.toLowerCase()))
      .map((name, idx) => ({ id: `ordered_${idx}`, label: name, rawName: name }));
    return [...dishChips, ...base];
  }, [profile.highlights, cleanOrderedItems]);

  const [rating, setRating] = useState(0);
  const [selectedChips, setSelectedChips] = useState(profile.defaultChips || []);
  const [reviewLang, setReviewLang] = useState(() => (lang === 'hi' ? 'hi' : 'en'));
  const [generatedReview, setGeneratedReview] = useState('');
  const [isEdited, setIsEdited] = useState(false);
  const [manualWriteMode, setManualWriteMode] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiErrorMsg, setAiErrorMsg] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackIssues, setFeedbackIssues] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [rewriteSeed, setRewriteSeed] = useState(0);
  const [copiedToast, setCopiedToast] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const actionTimerRef = useRef(null);
  const aiAbortRef = useRef(null);

  // Lock body scrolling, listen for Escape, and clear pending timers/requests on unmount
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
      if (aiAbortRef.current) aiAbortRef.current.abort();
    };
  }, [onClose]);

  // Reset chip selection & edited state when outlet/business vertical changes
  useEffect(() => {
    const initialDishChips = cleanOrderedItems.slice(0, 2);
    setSelectedChips([...initialDishChips, ...(profile.defaultChips || [])]);
    setIsEdited(false);
  }, [profile.typeKey, restoName, cleanOrderedItems]);

  // Sync default review language if menu language prop changes
  useEffect(() => {
    setReviewLang(lang === 'hi' ? 'hi' : 'en');
  }, [lang]);

  const fetchAiReviewDraft = useCallback(async ({ targetRating, chips, targetLang, seed }) => {
    if (aiAbortRef.current) aiAbortRef.current.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setIsGeneratingAi(true);
    setAiErrorMsg('');

    try {
      const res = await fetch('/api/ai-review-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          slug: info?.slug,
          restaurantId: info?.id,
          rating: targetRating,
          selectedChips: chips,
          orderedItems: cleanOrderedItems,
          lang: targetLang,
          variationSeed: seed
        })
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;

      if (res.ok && data?.review) {
        setGeneratedReview(String(data.review).trim());
        setAiErrorMsg('');
      } else {
        setAiErrorMsg(
          isHi
            ? 'AI ड्राफ़्ट अभी उपलब्ध नहीं है — आप नीचे अपना रिव्यू लिख सकते हैं।'
            : (data?.message || 'AI draft unavailable right now — you can type your review below.')
        );
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setAiErrorMsg(
        isHi
          ? 'AI से कनेक्ट नहीं हो पाया — आप नीचे अपना रिव्यू लिख सकते हैं।'
          : 'Unable to reach AI right now — you can write your review below.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsGeneratingAi(false);
      }
    }
  }, [info?.slug, info?.id, cleanOrderedItems, lang, isHi]);

  // Clear AI draft when switching to 1-3 star private feedback; do NOT auto-call AI on every tap so 5/hr quota is never wasted
  useEffect(() => {
    if (rating > 0 && rating <= 3) {
      if (aiAbortRef.current) aiAbortRef.current.abort();
      setIsGeneratingAi(false);
      setAiErrorMsg('');
      if (!isEdited) setGeneratedReview('');
    }
  }, [rating, isEdited]);

  const toggleChip = (chipLabel) => {
    if (selectedChips.includes(chipLabel)) {
      setSelectedChips(selectedChips.filter(c => c !== chipLabel));
    } else {
      setSelectedChips([...selectedChips, chipLabel]);
    }
  };

  const handleGenerateOrRewriteWithAi = () => {
    if (rating <= 3 || isGeneratingAi) return;
    const nextSeed = rewriteSeed + 1;
    setIsEdited(false);
    setManualWriteMode(false);
    setRewriteSeed(nextSeed);
    fetchAiReviewDraft({ targetRating: rating, chips: selectedChips, targetLang: reviewLang, seed: nextSeed });
  };

  const handleCopyAndPost = () => {
    // Open destination synchronously in the user gesture (prevents iOS Safari popup blocking)
    const googleUrl = sanitizeHttpUrl(info?.google_review_url)
      || sanitizeHttpUrl(info?.google_maps_url)
      || `https://www.google.com/search?q=${encodeURIComponent(restoName + ' ' + (info?.address || ''))}`;

    const hasTextToCopy = Boolean(String(generatedReview || '').trim());
    if (hasTextToCopy) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(generatedReview).catch(() => { });
        } else {
          const textArea = document.createElement('textarea');
          textArea.value = generatedReview;
          textArea.setAttribute('readonly', '');
          textArea.style.position = 'fixed';
          textArea.style.left = '-999999px';
          textArea.style.top = '-999999px';
          document.body.appendChild(textArea);
          textArea.focus();
          textArea.select();
          textArea.setSelectionRange(0, textArea.value.length);
          document.execCommand('copy');
          document.body.removeChild(textArea);
        }
      } catch (err) {
        console.warn('Clipboard copy error, proceeding to open URL:', err);
      }
    }

    openSafeExternalUrl(googleUrl);
    setCopiedToast(true);

    if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    actionTimerRef.current = setTimeout(() => {
      setCopiedToast(false);
      if (onClose) onClose();
    }, 2500);
  };

  const getFeedbackIssuesByType = (typeKey) => {
    if (typeKey === 'hotel_resort') {
      return [
        { id: 'room_clean', en: 'Room Cleanliness', hi: 'कमरे की सफाई' },
        { id: 'room_service', en: 'Room Service', hi: 'रूम सर्विस' },
        { id: 'checkin', en: 'Check-in / Staff', hi: 'चेक-इन / स्टाफ' },
        { id: 'amenities', en: 'Wi-Fi / Amenities', hi: 'वाई-फाई / सुविधाएं' },
        { id: 'value', en: 'Value for Money', hi: 'कीमत / वैल्यू' }
      ];
    }
    if (typeKey === 'cinema_theatre') {
      return [
        { id: 'sound_screen', en: 'Sound / Screen', hi: 'साउंड / स्क्रीन' },
        { id: 'seats', en: 'Seat Comfort', hi: 'सीट की सुविधा' },
        { id: 'snacks', en: 'Snacks & Counter', hi: 'स्नैक्स और काउंटर' },
        { id: 'clean_hall', en: 'Theatre Cleanliness', hi: 'थिएटर की सफाई' },
        { id: 'queue', en: 'Queue / Interval Rush', hi: 'लाइन / इंटरवल भीड़' }
      ];
    }
    if (typeKey === 'sweet_bakery' || typeKey === 'sweet_shop') {
      return [
        { id: 'freshness', en: 'Freshness', hi: 'ताज़गी' },
        { id: 'taste', en: 'Taste / Quality', hi: 'स्वाद / क्वालिटी' },
        { id: 'hygiene', en: 'Packing & Hygiene', hi: 'पैकिंग और सफाई' },
        { id: 'staff', en: 'Counter Staff', hi: 'काउंटर स्टाफ' },
        { id: 'pricing', en: 'Pricing', hi: 'कीमत' }
      ];
    }
    if (typeKey === 'cafe') {
      return [
        { id: 'drinks', en: 'Coffee / Drinks', hi: 'कॉफी / ड्रिंक्स' },
        { id: 'food', en: 'Food Taste', hi: 'खाने का स्वाद' },
        { id: 'speed', en: 'Service Speed', hi: 'सर्विस की गति' },
        { id: 'vibe', en: 'Seating / Ambience', hi: 'बैठक / माहौल' },
        { id: 'cleanliness', en: 'Cleanliness', hi: 'साफ-सफाई' }
      ];
    }
    if (typeKey === 'cloud_kitchen') {
      return [
        { id: 'packaging', en: 'Packaging', hi: 'पैकिंग' },
        { id: 'temp', en: 'Food Temperature', hi: 'खाने का तापमान' },
        { id: 'taste', en: 'Taste / Portion', hi: 'स्वाद / मात्रा' },
        { id: 'delay', en: 'Delivery Time', hi: 'डिलीवरी समय' },
        { id: 'missing', en: 'Missing Item', hi: 'आइटम कम होना' }
      ];
    }
    return [
      { id: 'service', en: 'Service Speed', hi: 'सर्विस की गति' },
      { id: 'quality', en: 'Food Quality / Taste', hi: 'खाने की क्वालिटी / स्वाद' },
      { id: 'cleanliness', en: 'Cleanliness', hi: 'साफ-सफाई' },
      { id: 'staff', en: 'Staff Behaviour', hi: 'स्टाफ का व्यवहार' },
      { id: 'pricing', en: 'Value / Pricing', hi: 'कीमत / वैल्यू' }
    ];
  };

  const FEEDBACK_ISSUE_OPTIONS = getFeedbackIssuesByType(profile.typeKey);

  const toggleFeedbackIssue = (label) => {
    if (feedbackError) setFeedbackError('');
    setFeedbackIssues((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const handleSubmitPrivateFeedback = async () => {
    const rawNote = String(generatedReview || '').trim();
    const issuePrefix = feedbackIssues.length > 0 ? `[${feedbackIssues.join(', ')}] ` : '';
    const combinedText = `${issuePrefix}${rawNote}`.trim();
    if (combinedText.length < 3) {
      setFeedbackError(
        isHi ? 'कृपया कोई समस्या चुनें या कुछ शब्द लिखें।' : 'Please select an issue or write a few words of feedback.'
      );
      return;
    }
    setSubmittingFeedback(true);
    setFeedbackError('');
    try {
      const res = await fetch('/api/private-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: info?.slug,
          restaurantId: info?.id,
          rating,
          feedbackText: combinedText,
          customerName,
          customerPhone,
          spaceLabel,
          orderedItems: cleanOrderedItems
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedbackError(
          data?.message || (isHi ? 'फीडबैक भेजने में समस्या हुई, कृपया पुनः प्रयास करें।' : 'Could not send feedback. Please try again.')
        );
        return;
      }
      setFeedbackSubmitted(true);
    } catch {
      setFeedbackError(
        isHi ? 'नेटवर्क समस्या — कृपया पुनः प्रयास करें।' : 'Network error — please try again.'
      );
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const resolvedLogo = getRestaurantLogoUrl(info?.logo);

  const getRatingFeedback = (val) => {
    switch (val) {
      case 5:
        return {
          label: isHi ? 'उत्कृष्ट अनुभव' : 'Excellent experience',
          color: '#16A34A',
          bg: '#DCFCE7'
        };
      case 4:
        return {
          label: isHi ? 'बहुत अच्छा अनुभव' : 'Great experience',
          color: '#16A34A',
          bg: '#DCFCE7'
        };
      case 3:
        return {
          label: isHi ? 'ठीक-ठाक अनुभव' : 'Good / Decent',
          color: '#D97706',
          bg: '#FEF3C7'
        };
      case 2:
        return {
          label: isHi ? 'उम्मीद से कम' : 'Below expectations',
          color: '#EA580C',
          bg: '#FFEDD5'
        };
      case 1:
        return {
          label: isHi ? 'सुधार की आवश्यकता' : 'Needs improvement',
          color: '#DC2626',
          bg: '#FEE2E2'
        };
      default:
        return {
          label: isHi ? 'अपना अनुभव बताएं' : 'Rate your experience',
          color: '#64748B',
          bg: '#F1F5F9'
        };
    }
  };

  const ratingInfo = getRatingFeedback(rating);
  const hasSelectedRating = rating >= 1;
  const isNegativeRating = hasSelectedRating && rating <= 3;
  const isPositiveRating = rating >= 4;

  return (
    <div
      className="customer-review-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 12000,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        boxSizing: 'border-box'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <style>{`
        @keyframes reviewSheetEnter {
          from {
            opacity: 0;
            transform: translateY(24px) scale(0.97);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        .customer-review-sheet {
          animation: reviewSheetEnter 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .review-star-btn {
          transition: transform 0.12s ease;
        }
        .review-star-btn:active {
          transform: scale(0.88);
        }
        .review-star-btn:hover {
          transform: scale(1.14);
        }
        .review-chip-btn {
          transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease, transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .review-chip-btn:active {
          transform: scale(0.94);
        }
        @keyframes reviewStarPop {
          0% { transform: scale(0.86); }
          55% { transform: scale(1.22); }
          100% { transform: scale(1); }
        }
        .review-star-active {
          animation: reviewStarPop 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        @keyframes reviewStepReveal {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .review-step-reveal {
          animation: reviewStepReveal 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        }
        @keyframes reviewTextFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .review-text-fade {
          animation: reviewTextFade 0.22s ease-out;
        }
        @keyframes reviewSuccessPop {
          from { opacity: 0; transform: scale(0.96); }
          to { opacity: 1; transform: scale(1); }
        }
        .review-success-card {
          animation: reviewSuccessPop 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .review-cta-btn {
          transition: transform 0.14s ease, background-color 0.2s ease, box-shadow 0.2s ease;
        }
        .review-cta-btn:active {
          transform: scale(0.98);
        }
        @media (prefers-reduced-motion: reduce) {
          .customer-review-sheet, .review-star-active, .review-step-reveal, .review-text-fade, .review-success-card, .review-shimmer-line {
            animation: none !important;
          }
          .review-star-btn, .review-chip-btn, .review-cta-btn {
            transition: none !important;
          }
        }
        @keyframes reviewShimmer {
          0% { opacity: 0.45; }
          50% { opacity: 0.9; }
          100% { opacity: 0.45; }
        }
        .review-shimmer-line {
          height: 12px;
          border-radius: 6px;
          background: var(--theme-card-border, #E2E8F0);
          animation: reviewShimmer 1.2s ease-in-out infinite;
        }
        @media (max-width: 480px) {
          .customer-review-backdrop {
            align-items: flex-end !important;
            padding: 0 !important;
          }
          .customer-review-sheet {
            max-width: 100% !important;
            width: 100% !important;
            border-bottom-left-radius: 0 !important;
            border-bottom-right-radius: 0 !important;
            border-top-left-radius: 22px !important;
            border-top-right-radius: 22px !important;
            max-height: 90dvh !important;
            border-bottom: none !important;
            margin-top: auto !important;
          }
        }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-review-title"
        className="customer-review-sheet"
        style={{
          background: 'var(--theme-modal-bg, #FFFFFF)',
          color: 'var(--text-dark, #0F172A)',
          borderRadius: '20px',
          maxWidth: '410px',
          width: '100%',
          maxHeight: '90dvh',
          boxSizing: 'border-box',
          overflowY: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25), 0 0 0 1px var(--theme-card-border, rgba(0, 0, 0, 0.06))',
          border: '1px solid var(--theme-card-border, transparent)',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'var(--font-body, "Plus Jakarta Sans"), "Noto Sans Devanagari", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        }}
      >
        {/* Mobile Drag Indicator Bar */}
        <div style={{
          display: 'flex',
          justifyContent: 'center',
          paddingTop: '8px',
          paddingBottom: '2px'
        }}>
          <div style={{
            width: '36px',
            height: '4px',
            borderRadius: '2px',
            background: 'var(--theme-card-border, #E2E8F0)'
          }} />
        </div>

        {/* Sleek, Clean Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '12px 18px 14px 18px',
          borderBottom: '1px solid var(--theme-card-border, #F1F5F9)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1.5px solid var(--gold-bright, #D4AF37)',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}>
              {!logoFailed && resolvedLogo ? (
                <img
                  src={resolvedLogo}
                  alt={restoName}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <span style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--text-dark, #0F172A)' }}>
                  {(restoName || 'R').charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 id="customer-review-title" style={{
                margin: 0,
                fontSize: '0.94rem',
                fontWeight: 800,
                color: 'var(--text-dark, #0F172A)',
                lineHeight: 1.25,
                overflowWrap: 'break-word'
              }}>
                {restoName}
              </h3>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                marginTop: '2px',
                fontSize: '0.70rem',
                color: 'var(--text-muted, #64748B)',
                fontWeight: 600
              }}>
                {/* Official Google G Logo SVG */}
                <svg width="13" height="13" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>{isHi ? 'गूगल रिव्यू और रेटिंग' : 'Google Review & Rating'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              background: 'var(--bg-secondary, #F1F5F9)',
              border: '1px solid var(--theme-card-border, transparent)',
              color: 'var(--text-muted, #475569)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'background 0.15s ease'
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '16px 18px calc(20px + env(safe-area-inset-bottom, 0px)) 18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>

          {/* Interactive Star Rating */}
          <div style={{
            textAlign: 'center',
            padding: '12px 14px',
            background: 'var(--bg-secondary, #F8FAFC)',
            borderRadius: '16px',
            border: '1px solid var(--theme-card-border, #E2E8F0)'
          }}>
            <div style={{
              fontSize: '0.80rem',
              fontWeight: 700,
              color: 'var(--text-muted, #475569)',
              marginBottom: '8px'
            }}>
              {isHi ? 'आपकी आज की सेवा / अनुभव कैसा रहा?' : (profile.question || 'How was your experience today?')}
            </div>

            {/* Stars with large 44px tap zone */}
            <div style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '4px',
              marginBottom: '6px'
            }}>
              {[1, 2, 3, 4, 5].map((star) => {
                const isActive = star <= rating;
                return (
                  <button
                    key={star}
                    type="button"
                    className="review-star-btn"
                    aria-label={isHi ? `5 में से ${star} स्टार रेटिंग दें` : `Rate ${star} out of 5 stars`}
                    aria-pressed={star <= rating}
                    onClick={() => {
                      if ((star <= 3) !== (rating <= 3)) {
                        setIsEdited(false);
                        setFeedbackIssues([]);
                      }
                      setFeedbackSubmitted(false);
                      setFeedbackError('');
                      setRating(star);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <svg
                      width="34"
                      height="34"
                      viewBox="0 0 24 24"
                      className={isActive ? 'review-star-active' : ''}
                      fill={isActive ? '#FBBC04' : 'transparent'}
                      stroke={isActive ? '#E3A008' : '#CBD5E1'}
                      strokeWidth={isActive ? '1.2' : '1.6'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{
                        animationDelay: isActive ? `${(star - 1) * 28}ms` : '0ms',
                        filter: isActive ? 'drop-shadow(0 2px 6px rgba(251, 188, 4, 0.35))' : 'none',
                        transition: 'fill 0.16s ease, stroke 0.16s ease'
                      }}
                    >
                      <path d="M12 2.4c.42 0 .8.24.98.62l2.44 4.95 5.46.79c.42.06.77.36.9.76.13.4.02.84-.28 1.14l-3.95 3.85.93 5.44c.07.42-.1.84-.44 1.09-.34.25-.8.28-1.17.08L12 18.55l-4.88 2.57c-.38.2-.83.17-1.17-.08-.34-.25-.51-.67-.44-1.09l.93-5.44-3.95-3.85c-.3-.3-.41-.74-.28-1.14.13-.4.48-.7.9-.76l5.46-.79 2.44-4.95c.18-.38.56-.62.99-.62z" />
                    </svg>
                  </button>
                );
              })}
            </div>

            {/* Subtle Rating Pill */}
            <span style={{
              display: 'inline-block',
              fontSize: '0.72rem',
              fontWeight: 800,
              color: ratingInfo.color,
              background: ratingInfo.bg,
              padding: '3px 10px',
              borderRadius: '20px'
            }}>
              {ratingInfo.label}
            </span>
          </div>

          {/* Highlight Tags (Optional - shown for 3-5 stars) */}
          {isPositiveRating && availableChips.length > 0 && (
            <div className="review-step-reveal">
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '6px'
              }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted, #64748B)' }}>
                  {isHi ? 'क्या खास पसंद आया? (वैकल्पिक)' : 'Tap highlights to include (Optional):'}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {availableChips.map((chip) => {
                  const isSelected = selectedChips.includes(chip.label);
                  const displayLabel = getHighlightChipLabel(chip, lang)
                    .replace(/^[\p{Emoji}\p{Extended_Pictographic}\s]+/u, '')
                    .trim();
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className="review-chip-btn"
                      aria-pressed={isSelected}
                      onClick={() => toggleChip(chip.label)}
                      style={{
                        background: isSelected ? 'var(--theme-btn-gradient, #0F172A)' : 'var(--bg-secondary, #F8FAFC)',
                        color: isSelected ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-dark, #334155)',
                        border: isSelected ? '1px solid transparent' : '1px solid var(--theme-card-border, #E2E8F0)',
                        padding: '5px 10px',
                        borderRadius: '20px',
                        fontSize: '0.69rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      {isSelected && <Check size={11} />}
                      <span>{displayLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Language Switcher Row (shown for 3-5 stars, outside card for clean hierarchy) */}
          {isPositiveRating && (
            <div className="review-step-reveal" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted, #64748B)' }}>
                {isHi ? 'रिव्यू की भाषा:' : 'Review language:'}
              </span>
              <div style={{
                display: 'inline-flex',
                background: 'var(--bg-secondary, #F8FAFC)',
                border: '1px solid var(--theme-card-border, #E2E8F0)',
                borderRadius: '999px',
                padding: '2px',
                gap: '2px'
              }}>
                {[
                  { id: 'en', label: 'English' },
                  { id: 'hinglish', label: 'Hinglish' },
                  { id: 'hi', label: 'हिंदी' }
                ].map((opt) => {
                  const active = reviewLang === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (reviewLang === opt.id) return;
                        setReviewLang(opt.id);
                      }}
                      style={{
                        border: 'none',
                        borderRadius: '999px',
                        padding: '4px 10px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: active ? 'var(--theme-btn-gradient, #0F172A)' : 'transparent',
                        color: active ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-muted, #64748B)',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* AI Review Draft Card / Private Feedback Card (shown after star selection) */}
          {!hasSelectedRating ? (
            <div style={{
              textAlign: 'center',
              padding: '14px 12px',
              borderRadius: '14px',
              background: 'var(--bg-secondary, #F8FAFC)',
              border: '1px dashed var(--theme-card-border, #CBD5E1)',
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--text-muted, #64748B)'
            }}>
              {isHi ? 'आगे बढ़ने के लिए ऊपर स्टार रेटिंग चुनें' : 'Tap a star above to continue'}
            </div>
          ) : (
            <>
              {!(isNegativeRating && feedbackSubmitted) && (
                <div className="review-step-reveal" style={{
                  background: 'var(--bg-secondary, #F8FAFC)',
                  border: '1px solid var(--theme-card-border, #E2E8F0)',
                  borderRadius: '14px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  {(isNegativeRating || isGeneratingAi || generatedReview.trim() || manualWriteMode) && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: (isNegativeRating || isGeneratingAi) ? 'space-between' : 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                      {isNegativeRating ? (
                        <span style={{
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          color: 'var(--text-dark, #0F172A)'
                        }}>
                          {isHi ? 'निजी फीडबैक (सिर्फ मैनेजमेंट के लिए)' : 'Private Feedback (For Management)'}
                        </span>
                      ) : isGeneratingAi && (
                        <span style={{
                          background: '#EEF2FF',
                          color: '#4338CA',
                          fontSize: '0.66rem',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}>
                          <Loader2 size={11} className="animate-spin" />
                          {isHi ? 'आपका रिव्यू तैयार हो रहा है...' : 'Writing your review...'}
                        </span>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {!isNegativeRating && !isGeneratingAi && generatedReview.trim() && (
                          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted, #94A3B8)', fontWeight: 600 }}>
                            {isHi ? 'टैप करके बदलें' : 'Tap to edit'}
                          </span>
                        )}
                        {!isNegativeRating && (
                          <button
                            type="button"
                            disabled={isGeneratingAi}
                            onClick={handleGenerateOrRewriteWithAi}
                            style={{
                              background: 'var(--theme-modal-bg, #FFFFFF)',
                              border: '1px solid var(--theme-card-border, #CBD5E1)',
                              borderRadius: '999px',
                              padding: '3px 9px',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              color: isGeneratingAi ? '#94A3B8' : 'var(--text-dark, #1E293B)',
                              cursor: isGeneratingAi ? 'not-allowed' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            {generatedReview.trim() ? (
                              <>
                                <RefreshCw size={11} className={isGeneratingAi ? 'animate-spin' : ''} />
                                <span>{isHi ? 'नया लिखें' : 'Rewrite'}</span>
                              </>
                            ) : (
                              <>
                                <Sparkles size={11} />
                                <span>{isHi ? 'ऑटो-लिखें' : 'Auto-Write'}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {isNegativeRating && !feedbackSubmitted && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span style={{ fontSize: '0.70rem', fontWeight: 700, color: 'var(--text-muted, #64748B)' }}>
                        {isHi ? 'क्या बेहतर हो सकता था? (वैकल्पिक)' : 'What could be improved? (Optional)'}
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {FEEDBACK_ISSUE_OPTIONS.map((opt) => {
                          const label = isHi ? opt.hi : opt.en;
                          const active = feedbackIssues.includes(label);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              className="review-chip-btn"
                              aria-pressed={active}
                              onClick={() => toggleFeedbackIssue(label)}
                              style={{
                                background: active ? 'var(--theme-btn-gradient, #0F172A)' : 'var(--theme-modal-bg, #FFFFFF)',
                                color: active ? 'var(--theme-btn-text, #FFFFFF)' : 'var(--text-dark, #334155)',
                                border: active ? '1px solid transparent' : '1px solid var(--theme-card-border, #CBD5E1)',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                fontSize: '0.69rem',
                                fontWeight: 700,
                                cursor: 'pointer'
                              }}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {aiErrorMsg && !isNegativeRating && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      fontSize: '0.70rem',
                      color: '#92400E',
                      background: '#FEF3C7',
                      borderRadius: '8px',
                      padding: '6px 9px',
                      fontWeight: 600
                    }}>
                      <span>{aiErrorMsg}</span>
                      <button
                        type="button"
                        onClick={handleGenerateOrRewriteWithAi}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          color: '#B45309',
                          fontWeight: 800,
                          fontSize: '0.70rem',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                          flexShrink: 0
                        }}
                      >
                        {isHi ? 'फिर से कोशिश करें' : 'Retry'}
                      </button>
                    </div>
                  )}

                  {isGeneratingAi && !generatedReview.trim() ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '6px 0' }} aria-busy="true">
                      <div className="review-shimmer-line" style={{ width: '92%' }} />
                      <div className="review-shimmer-line" style={{ width: '84%' }} />
                      <div className="review-shimmer-line" style={{ width: '62%' }} />
                    </div>
                  ) : !isNegativeRating && !generatedReview.trim() && !manualWriteMode ? (
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      padding: '10px 6px'
                    }}>
                      <button
                        type="button"
                        onClick={handleGenerateOrRewriteWithAi}
                        style={{
                          background: 'var(--theme-btn-gradient, #0F172A)',
                          color: 'var(--theme-btn-text, #FFFFFF)',
                          border: 'none',
                          borderRadius: '999px',
                          padding: '9px 18px',
                          fontSize: '0.80rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.16)'
                        }}
                      >
                        <Sparkles size={14} />
                        <span>{isHi ? 'रिव्यू ऑटो-लिखें' : 'Auto-Write Review'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualWriteMode(true)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: '2px 6px',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          color: 'var(--text-muted, #64748B)',
                          cursor: 'pointer',
                          textDecoration: 'underline'
                        }}
                      >
                        {isHi ? 'या खुद लिखें' : 'or write manually'}
                      </button>
                    </div>
                  ) : (
                    <textarea
                      key={isGeneratingAi ? 'writing' : 'ready'}
                      className="review-text-fade"
                      aria-label={isHi ? 'सुझाया गया गूगल रिव्यू टेक्स्ट' : 'Suggested Google review text'}
                      value={generatedReview}
                      autoFocus={manualWriteMode && !generatedReview}
                      placeholder={
                        isNegativeRating
                          ? (isHi ? 'कृपया बताएं कि हम क्या बेहतर कर सकते हैं...' : 'Please share what we could have done better...')
                          : (isHi ? 'यहाँ अपना रिव्यू लिखें...' : 'Write your review here...')
                      }
                      onChange={(e) => {
                        setIsEdited(true);
                        if (feedbackError) setFeedbackError('');
                        setGeneratedReview(e.target.value);
                      }}
                      rows={isNegativeRating ? 4 : 5}
                      style={{
                        width: '100%',
                        border: isNegativeRating ? '1px solid var(--theme-card-border, #CBD5E1)' : 'none',
                        background: isNegativeRating ? 'var(--theme-modal-bg, #FFFFFF)' : 'transparent',
                        borderRadius: isNegativeRating ? '10px' : 0,
                        padding: isNegativeRating ? '10px 12px' : 0,
                        resize: 'none',
                        fontFamily: 'inherit',
                        fontSize: isNegativeRating ? '14.5px' : '14px',
                        lineHeight: 1.55,
                        color: 'var(--text-dark, #1E293B)',
                        fontWeight: 500,
                        outline: 'none',
                        boxSizing: 'border-box',
                        opacity: isGeneratingAi ? 0.6 : 1,
                        transition: 'opacity 0.15s ease'
                      }}
                    />
                  )}

                  {isNegativeRating && !feedbackSubmitted && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        maxLength={80}
                        placeholder={isHi ? 'नाम (वैकल्पिक)' : 'Name (Optional)'}
                        aria-label={isHi ? 'नाम (वैकल्पिक)' : 'Name (Optional)'}
                        style={{
                          width: '100%',
                          border: '1px solid var(--theme-card-border, #CBD5E1)',
                          background: 'var(--theme-modal-bg, #FFFFFF)',
                          borderRadius: '10px',
                          padding: '9px 12px',
                          fontFamily: 'inherit',
                          fontSize: '14px',
                          color: 'var(--text-dark, #1E293B)',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                      <input
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        maxLength={20}
                        placeholder={isHi ? 'मोबाइल नंबर (वैकल्पिक)' : 'Mobile No. (Optional)'}
                        aria-label={isHi ? 'मोबाइल नंबर (वैकल्पिक)' : 'Mobile No. (Optional)'}
                        style={{
                          width: '100%',
                          border: '1px solid var(--theme-card-border, #CBD5E1)',
                          background: 'var(--theme-modal-bg, #FFFFFF)',
                          borderRadius: '10px',
                          padding: '9px 12px',
                          fontFamily: 'inherit',
                          fontSize: '14px',
                          color: 'var(--text-dark, #1E293B)',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* 🌟 Anonymous Private Feedback (1-3 Stars) */}
              {isNegativeRating ? (
                feedbackSubmitted ? (
                  <div className="review-success-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px', textAlign: 'center' }}>
                    <div style={{
                      background: '#ECFDF5',
                      border: '1px solid #A7F3D0',
                      borderRadius: '14px',
                      padding: '14px 12px',
                      color: '#065F46'
                    }}>
                      <div style={{ fontSize: '0.90rem', fontWeight: 800, marginBottom: '4px' }}>
                        {isHi ? 'धन्यवाद! आपका फीडबैक मिल गया है' : 'Thank you! Feedback sent privately'}
                      </div>
                      <div style={{ fontSize: '0.74rem', fontWeight: 500, color: '#047857' }}>
                        {isHi
                          ? 'आपकी पहचान पूरी तरह गोपनीय है। मैनेजमेंट इस पर ध्यान देगा।'
                          : 'Your identity stays completely private. Management will review this.'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={onClose}
                      style={{
                        width: '100%',
                        minHeight: '44px',
                        padding: '10px 14px',
                        background: 'var(--theme-btn-gradient, #0F172A)',
                        color: 'var(--theme-btn-text, #FFFFFF)',
                        border: 'none',
                        borderRadius: '12px',
                        fontWeight: 800,
                        fontSize: '0.84rem',
                        cursor: 'pointer'
                      }}
                    >
                      {isHi ? 'ठीक है' : 'Done'}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyAndPost}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted, #64748B)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: '4px 0',
                        textDecoration: 'underline',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px'
                      }}
                    >
                      <span>{isHi ? 'या गूगल पर रिव्यू जारी रखें' : 'or Continue to Google Reviews'}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {feedbackError && (
                      <div style={{
                        fontSize: '0.72rem',
                        color: '#B91C1C',
                        background: '#FEE2E2',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontWeight: 600,
                        textAlign: 'center'
                      }}>
                        {feedbackError}
                      </div>
                    )}

                    <button
                      type="button"
                      className="review-cta-btn"
                      disabled={submittingFeedback}
                      onClick={handleSubmitPrivateFeedback}
                      style={{
                        width: '100%',
                        minHeight: '46px',
                        padding: '10px 14px',
                        background: submittingFeedback ? '#94A3B8' : 'var(--theme-btn-gradient, #0F172A)',
                        color: 'var(--theme-btn-text, #FFFFFF)',
                        border: 'none',
                        borderRadius: '12px',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: submittingFeedback ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        whiteSpace: 'normal',
                        textAlign: 'center',
                        lineHeight: 1.25,
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)'
                      }}
                    >
                      {submittingFeedback ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} style={{ flexShrink: 0 }} />}
                      <span>{submittingFeedback ? (isHi ? 'भेजा जा रहा है...' : 'Sending...') : (isHi ? 'फीडबैक सबमिट करें' : 'Submit Feedback')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyAndPost}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--text-muted, #64748B)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: '6px 0',
                        textDecoration: 'underline',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px'
                      }}
                    >
                      <span>{isHi ? 'या गूगल पर रिव्यू जारी रखें' : 'or Continue to Google Reviews'}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                )
              ) : (
                /* High-Converting Primary Google CTA Button */
                <button
                  type="button"
                  className="review-cta-btn"
                  onClick={handleCopyAndPost}
                  style={{
                    width: '100%',
                    minHeight: '46px',
                    padding: '10px 14px',
                    background: copiedToast ? '#16A34A' : '#1A73E8',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    whiteSpace: 'normal',
                    textAlign: 'center',
                    lineHeight: 1.25,
                    boxShadow: copiedToast
                      ? '0 4px 12px rgba(22, 163, 74, 0.3)'
                      : '0 4px 12px rgba(26, 115, 232, 0.25)',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {copiedToast ? (
                    <>
                      <Check size={18} />
                      <span>
                        {generatedReview.trim()
                          ? (isHi ? 'कॉपी हो गया! गूगल खुल रहा है...' : 'Copied! Opening Google...')
                          : (isHi ? 'गूगल खुल रहा है...' : 'Opening Google Reviews...')}
                      </span>
                    </>
                  ) : (
                    <>
                      {/* Clean White Google G Icon */}
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                      </svg>
                      <span>
                        {generatedReview.trim()
                          ? (isHi ? 'रिव्यू कॉपी करें और गूगल पर पोस्ट करें' : 'Copy Review & Post on Google')
                          : (isHi ? 'गूगल रिव्यू खोलें' : 'Open Google Reviews')}
                      </span>
                      <ExternalLink size={14} />
                    </>
                  )}
                </button>
              )}

              {/* Micro Caption */}
              <div style={{
                textAlign: 'center',
                fontSize: '0.68rem',
                color: '#94A3B8',
                marginTop: '-4px'
              }}>
                {isHi
                  ? '10 सेकंड से भी कम समय लगता है • आपका रिव्यू हमें आगे बढ़ने में मदद करता है'
                  : 'Takes less than 10 seconds • Reviews help local businesses grow'
                }
              </div>
            </>
          )}

        </div>
      </div>
    </div>
  );
}
