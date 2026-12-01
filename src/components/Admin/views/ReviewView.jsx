import React, { useState, useMemo, useEffect } from 'react';
import { 
  Star, 
  MessageSquare, 
  ExternalLink, 
  Save, 
  Bot, 
  Copy, 
  Check, 
  RefreshCw, 
  Sparkles, 
  ThumbsUp, 
  AlertTriangle, 
  ArrowLeft,
  Filter,
  Clock,
  ShieldCheck,
  TrendingUp,
  Send,
  Edit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  X,
  Globe,
  Sliders,
  Search,
  Share2,
  HelpCircle,
  Info,
  User,
  HeartHandshake
} from 'lucide-react';
import { resolveTenantCapabilities } from '../../../utils/planCapabilities';
import { getBusinessTerminology } from '../../../utils/businessTaxonomy';
import { sanitizeHttpUrl, openSafeExternalUrl } from '../../../utils/customerHelpers';

export default function ReviewView({ 
  settingsForm = {}, 
  setSettingsForm, 
  handleSaveSettings, 
  token, 
  restaurantInfo,
  capabilities,
  onUpgrade,
  onBackToSetup 
}) {
  const resolvedCaps = capabilities || resolveTenantCapabilities(restaurantInfo, settingsForm);
  const isAiPlanEnabled = resolvedCaps.ai_review_enabled !== false;
  const isGoogleReviewsPlanEnabled = resolvedCaps.google_reviews_enabled !== false;

  const [saving, setSaving] = useState(false);
  const [savingAiSettings, setSavingAiSettings] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'newest' | 'lowest' | 'unanswered'
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [googleUrlInput, setGoogleUrlInput] = useState(settingsForm?.google_review_url || '');

  // AI Configuration State
  const [aiEnabled, setAiEnabled] = useState(settingsForm?.ai_review_enabled !== false);
  const [autoGenReplies, setAutoGenReplies] = useState(
    settingsForm?.ai_auto_replies !== undefined && settingsForm?.ai_auto_replies !== null
      ? Boolean(settingsForm.ai_auto_replies === 1 || settingsForm.ai_auto_replies === true)
      : true
  );
  const [requireApproval, setRequireApproval] = useState(
    settingsForm?.ai_require_approval !== undefined && settingsForm?.ai_require_approval !== null
      ? Boolean(settingsForm.ai_require_approval === 1 || settingsForm.ai_require_approval === true)
      : true
  );
  const [selectedTone, setSelectedTone] = useState(settingsForm?.ai_review_tone || 'warm'); // 'warm' | 'professional' | 'concise' | 'appreciative'
  const [selectedLanguage, setSelectedLanguage] = useState(settingsForm?.ai_review_language || 'English');
  const [brandVoice, setBrandVoice] = useState(
    settingsForm?.ai_brand_instructions !== undefined && settingsForm?.ai_brand_instructions !== null
      ? settingsForm.ai_brand_instructions
      : 'Thank customers warmly, highlight our fresh ingredients and hospitality, stay polite and professional, and invite them back.'
  );

  // Sync state if settingsForm updates from backend
  useEffect(() => {
    if (settingsForm?.ai_review_tone) setSelectedTone(settingsForm.ai_review_tone);
    if (settingsForm?.ai_review_language) setSelectedLanguage(settingsForm.ai_review_language);
    if (settingsForm?.ai_brand_instructions !== undefined && settingsForm?.ai_brand_instructions !== null) {
      setBrandVoice(settingsForm.ai_brand_instructions);
    }
    if (settingsForm?.ai_auto_replies !== undefined && settingsForm?.ai_auto_replies !== null) {
      setAutoGenReplies(Boolean(settingsForm.ai_auto_replies === 1 || settingsForm.ai_auto_replies === true));
    }
    if (settingsForm?.ai_require_approval !== undefined && settingsForm?.ai_require_approval !== null) {
      setRequireApproval(Boolean(settingsForm.ai_require_approval === 1 || settingsForm.ai_require_approval === true));
    }
    if (settingsForm?.google_review_url) {
      setGoogleUrlInput(settingsForm.google_review_url);
    }
  }, [
    settingsForm?.ai_review_tone,
    settingsForm?.ai_review_language,
    settingsForm?.ai_brand_instructions,
    settingsForm?.ai_auto_replies,
    settingsForm?.ai_require_approval,
    settingsForm?.google_review_url
  ]);

  // Active Review Preview & AI Generator State
  const [activeReviewIndex, setActiveReviewIndex] = useState(0);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [isEditingReply, setIsEditingReply] = useState(false);
  const [customReplyText, setCustomReplyText] = useState('');
  const [copiedToast, setCopiedToast] = useState(false);
  const [expandedReviews, setExpandedReviews] = useState({});

  const terms = getBusinessTerminology(restaurantInfo || settingsForm);
  const restoName = settingsForm?.name || restaurantInfo?.name || (terms.businessNoun ? `our ${terms.businessNoun.toLowerCase()}` : 'our business');
  const isGoogleConnected = Boolean(settingsForm?.google_review_url && settingsForm.google_review_url.trim());

  // Base Review Feed Data
  const [reviewsList, setReviewsList] = useState([
    {
      id: 'rev-1',
      author: 'Aarav Sharma',
      avatar: 'AS',
      rating: 5,
      date: 'Yesterday',
      timestamp: '28 May 2026',
      platform: 'Google',
      text: terms.isHotel
        ? 'Exceptional stay and prompt room service. The room was spotless, peaceful, and the amenities were top quality. Definitely our preferred place to stay.'
        : terms.isCinema
        ? 'Fantastic movie experience. Crisp sound, ultra-clear screen, and delicious snacks ordered right to our seat.'
        : terms.isBakery || terms.isSweetShop
        ? 'Mouth-watering sweets and freshly baked pastries. Excellent quality, authentic taste, and very clean counter.'
        : 'Amazing food and top-notch hospitality. The Paneer Butter Masala and Garlic Naan were exceptionally delicious, freshly made and piping hot. Definitely our new favorite family dining spot in town.',
      status: 'needs_reply', // 'replied' | 'needs_reply'
      reply: null,
      tags: terms.isHotel ? ['Clean Room', 'Room Service', 'Hospitality'] : terms.isCinema ? ['Dolby Atmos', 'Seat Snacks', 'Comfort'] : terms.isBakery || terms.isSweetShop ? ['Fresh Sweets', 'Bakery', 'Hygiene'] : ['Food Quality', 'Paneer', 'Family Dining']
    },
    {
      id: 'rev-2',
      author: 'Priya Patel',
      avatar: 'PP',
      rating: 5,
      date: '3 days ago',
      timestamp: '26 May 2026',
      platform: 'Google',
      text: `Loved the digital QR ordering system. We placed our order directly in seconds, and it arrived in under 12 minutes. Smooth and seamless experience.`,
      status: 'replied',
      reply: `Dear Priya, thank you so much for the glowing 5-star review. We are thrilled that you enjoyed our fast QR ordering. Looking forward to welcoming you again soon.`,
      tags: ['QR Ordering', 'Fast Service', 'Hospitality']
    },
    {
      id: 'rev-3',
      author: 'Vikram Singh',
      avatar: 'VS',
      rating: 4,
      date: '5 days ago',
      timestamp: '24 May 2026',
      platform: 'Google',
      text: 'Great quality and clean hygiene. The ambiance was pleasant, though service was slightly busy during peak hours. Overall a very good experience and value for money.',
      status: 'needs_reply',
      reply: null,
      tags: ['Ambiance', 'Peak Rush', 'Hygiene']
    },
    {
      id: 'rev-4',
      author: 'Neha Gupta',
      avatar: 'NG',
      rating: 1,
      date: '1 week ago',
      timestamp: '21 May 2026',
      platform: 'Google',
      text: 'We had to wait over 30 minutes for our order. While the items were good once they arrived, the turnaround time needs serious improvement.',
      status: 'needs_reply',
      reply: null,
      tags: ['Wait Time', 'Rush Hour']
    }
  ]);

  // Filtered Reviews
  const filteredReviews = useMemo(() => {
    return reviewsList.filter(rev => {
      if (activeFilter === 'newest') return true;
      if (activeFilter === 'lowest') return rev.rating <= 3;
      if (activeFilter === 'unanswered') return rev.status === 'needs_reply';
      return true;
    });
  }, [reviewsList, activeFilter]);

  const activeReview = reviewsList[activeReviewIndex] || reviewsList[0];

  // Helper to generate AI response tailored to business profile & language
  const generateAiResponseText = (review, tone, lang) => {
    const targetTone = tone || selectedTone || 'warm';
    const targetLang = String(lang || selectedLanguage || 'English').toLowerCase();
    const isHindi = targetLang.includes('hindi');
    const isHinglish = targetLang.includes('hinglish');
    const dish = review.tags?.find(t => t.toLowerCase().includes('paneer') || t.toLowerCase().includes('dal') || t.toLowerCase().includes('sweet') || t.toLowerCase().includes('room') || t.toLowerCase().includes('snack') || t.toLowerCase().includes('dessert')) || '';

    let text = '';

    if (isHindi) {
      if (review.rating >= 4) {
        if (targetTone === 'professional') {
          text = `${restoName} के प्रति आपकी सकारात्मक समीक्षा और ${review.rating}-स्टार रेटिंग के लिए धन्यवाद। उत्कृष्ट सेवा और उच्च गुणवत्ता हमारी प्राथमिकता है। हम आपके अगले आगमन का स्वागत करते हैं। प्रबंधन टीम।`;
        } else if (targetTone === 'concise') {
          text = `${review.author} जी, ${review.rating}-स्टार रेटिंग और सुंदर समीक्षा के लिए धन्यवाद। ${restoName} में आपका पुनः स्वागत है।`;
        } else if (targetTone === 'appreciative') {
          text = `${review.author} जी, आपकी इस मूल्यवान ${review.rating}-स्टार रेटिंग के लिए हम हृदय से आभारी हैं। आपके शब्दों से हमारी पूरी टीम का उत्साहवर्धन हुआ है। धन्यवाद।`;
        } else {
          text = `${review.author} जी, ${restoName} को ${review.rating}-स्टार रेटिंग और सुंदर समीक्षा देने के लिए आपका बहुत-बहुत धन्यवाद। हमें खुशी है कि आपको हमारी सेवा और गुणवत्ता पसंद आई। हम आपके पुनः आगमन की प्रतीक्षा करेंगे।`;
        }
      } else {
        if (targetTone === 'professional') {
          text = `आदरणीय ${review.author} जी, आपकी प्रतिक्रिया के लिए धन्यवाद। हुई असुविधा के लिए हम क्षमाप्रार्थी हैं। आपकी समीक्षा को संबंधित टीम के साथ साझा कर सुधारात्मक कदम उठाए जा रहे हैं।`;
        } else {
          text = `आदरणीय ${review.author} जी, आपके अनुभव में आई कमी के लिए हमें गहरा खेद है। सभी ग्राहकों को त्वरित और सुखद अनुभव देना हमारा संकल्प है। कृपया हमारे प्रबंधन (${settingsForm?.phone || 'हमारे संपर्क'}) से संपर्क करें ताकि हम इसे आपके लिए बेहतर बना सकें।`;
        }
      }
    } else if (isHinglish) {
      if (review.rating >= 4) {
        if (targetTone === 'professional') {
          text = `Dear ${review.author} ji, ${restoName} ke liye valuable ${review.rating}-star review share karne ke liye thank you. High quality aur acchi hospitality hamari top priority hai. Warm regards, Management Team.`;
        } else if (targetTone === 'concise') {
          text = `Thank you ${review.author} ji fantastic ${review.rating}-star review ke liye. ${restoName} mein phir milte hain.`;
        } else if (targetTone === 'appreciative') {
          text = `${review.author} ji, aapke is generous ${review.rating}-star review ke liye dil se shukriya. Aapka feedback hamari team ko bohot motivate karta hai. Thank you for choosing ${restoName}.`;
        } else {
          text = `Thank you so much ${review.author} ji ${restoName} ko ${review.rating}-star review dene ke liye. Hamein bahut khushi hui ki aapko hamari service aur quality pasand aayi. Agli baar aapka phir se swagat karne ke liye hum eager hain.`;
        }
      } else {
        if (targetTone === 'professional') {
          text = `Dear ${review.author} ji, feedback ke liye shukriya. Huye inconvenience ke liye hum sincerely apologize karte hain. Kitchen aur service team ko immediate improvement ke instructions de diye gaye hain.`;
        } else {
          text = `Dear ${review.author} ji, visit ke dauran huye delay aur inconvenience ke liye hum dil se maafi maangte hain. Aapka experience smooth aur timely banana hamari priority hai. Please humse ${settingsForm?.phone || 'contact'} karein taaki hum ise theek kar sakein.`;
        }
      }
    } else {
      // HOTEL / RESORT PROFILE
      if (terms.isHotel) {
        if (review.rating >= 4) {
          if (targetTone === 'warm') {
            text = `Thank you so much for the wonderful ${review.rating}-star review, ${review.author}. We are delighted you had a relaxing stay and enjoyed our hospitality${dish ? `, especially our ${dish}` : ''}. Ensuring your comfort and seamless service is our greatest pleasure. We look forward to welcoming you back to ${restoName}.`;
          } else if (targetTone === 'professional') {
            text = `Dear ${review.author}, thank you for taking the time to share your feedback and ${review.rating}-star rating for ${restoName}. We take pride in delivering exceptional accommodations and warm hospitality. We look forward to your next visit. Warm regards, Management Team.`;
          } else if (targetTone === 'concise') {
            text = `Thank you for the fantastic ${review.rating}-star review, ${review.author}. We are thrilled you enjoyed your stay at ${restoName}. See you again soon.`;
          } else {
            text = `We are deeply grateful for your generous ${review.rating}-star rating, ${review.author}. Your appreciation brings huge smiles to our front desk and housekeeping staff. Thank you for choosing ${restoName}.`;
          }
        } else {
          text = `Dear ${review.author}, we sincerely apologize for falling short during your stay. Providing a peaceful, flawless guest experience is our top priority. Please reach out to our front desk at ${settingsForm?.phone || 'our reception'} so we can assist and make this right on your next visit.`;
        }
      }

      // CINEMA / THEATRE PROFILE
      else if (terms.isCinema) {
        if (review.rating >= 4) {
          if (targetTone === 'warm') {
            text = `Thank you so much for the wonderful ${review.rating}-star review, ${review.author}. We are thrilled you had an amazing movie experience and enjoyed our concession snacks. Bringing you great entertainment is our joy. See you at the movies soon at ${restoName}.`;
          } else if (targetTone === 'professional') {
            text = `Dear ${review.author}, thank you for sharing your feedback and ${review.rating}-star rating for ${restoName}. We strive to provide premium audiovisuals and comfort for all our moviegoers. Warm regards, Management Team.`;
          } else if (targetTone === 'concise') {
            text = `Thank you for the fantastic ${review.rating}-star review, ${review.author}. We are glad you enjoyed your show at ${restoName}. See you next time.`;
          } else {
            text = `Thank you for your generous ${review.rating}-star review, ${review.author}. Your support means the world to our cinema team. Enjoy the movies at ${restoName}.`;
          }
        } else {
          text = `Dear ${review.author}, thank you for your candid feedback. We apologize for the wait time during the interval rush. We are streamlining our concession counters for faster service. We hope to see you again soon at ${restoName}.`;
        }
      }

      // BAKERY / SWEET SHOP PROFILE
      else if (terms.isBakery || terms.isSweetShop) {
        if (review.rating >= 4) {
          if (targetTone === 'warm') {
            text = `Thank you so much for the wonderful ${review.rating}-star review, ${review.author}. We are delighted you loved our fresh bakes and sweets${dish ? `, especially our ${dish}` : ''}. Baking fresh happiness for you every day is our passion. We look forward to serving you again soon at ${restoName}.`;
          } else if (targetTone === 'professional') {
            text = `Dear ${review.author}, thank you for taking the time to share your feedback and ${review.rating}-star rating for ${restoName}. We take pride in delivering authentic taste, freshness, and high hygiene standards. We look forward to your next visit. Warm regards, Management Team.`;
          } else if (targetTone === 'concise') {
            text = `Thank you for the fantastic ${review.rating}-star review, ${review.author}. We are thrilled you enjoyed our treats at ${restoName}. See you again soon.`;
          } else {
            text = `We are deeply grateful for your generous ${review.rating}-star rating, ${review.author}. Your appreciation brings huge smiles to our bakery and sweet master team. Thank you for choosing ${restoName}.`;
          }
        } else {
          text = `Dear ${review.author}, thank you for your candid feedback. We apologize for falling short during your visit. Freshness and quick service are our top priorities. Please contact us at ${settingsForm?.phone || 'our counter'} so we can make this right on your next visit.`;
        }
      }

      // RESTAURANT / CAFE / DEFAULT PROFILE
      else {
        if (review.rating >= 4) {
          if (targetTone === 'warm') {
            text = `Thank you so much for the wonderful ${review.rating}-star review, ${review.author}. We are delighted you loved our food and service${dish ? `, especially our ${dish}` : ''}. Serving you fresh, memorable meals is our greatest pleasure. We look forward to serving you again soon at ${restoName}.`;
          } else if (targetTone === 'professional') {
            text = `Dear ${review.author}, thank you for taking the time to share your feedback and ${review.rating}-star rating for ${restoName}. We take pride in delivering exceptional dining experiences and high culinary standards. We look forward to your next visit. Warm regards, Management Team.`;
          } else if (targetTone === 'concise') {
            text = `Thank you for the fantastic ${review.rating}-star review, ${review.author}. We are thrilled you enjoyed your experience at ${restoName}. See you again soon.`;
          } else {
            text = `We are deeply grateful for your generous ${review.rating}-star rating, ${review.author}. Your appreciation brings huge smiles to our kitchen and service staff. Thank you for choosing ${restoName}.`;
          }
        } else {
          if (targetTone === 'warm' || targetTone === 'appreciative') {
            text = `Dear ${review.author}, we sincerely apologize for the delay you experienced. Providing prompt, hot meals is our top commitment, and we regret falling short during your visit. We have briefed our kitchen team to improve service speed during peak hours. Please reach out to us at ${settingsForm?.phone || 'our front desk'} so we can make this right on your next visit.`;
          } else {
            text = `Dear ${review.author}, thank you for your candid feedback. We apologize for the wait time during your meal. We are actively refining our kitchen scheduling during weekend rushes to ensure faster turnaround. We appreciate your patience and hope for another opportunity to serve you better.`;
          }
        }
      }
    }

    return text.replace(/!+/g, '.').replace(/\.{2,}/g, '.').trim();
  };

  const [currentAiReply, setCurrentAiReply] = useState(() => {
    return generateAiResponseText(activeReview, selectedTone, selectedLanguage);
  });

  const handleSelectReviewForAi = (index) => {
    setActiveReviewIndex(index);
    const targetRev = reviewsList[index];
    const newReply = targetRev.reply || generateAiResponseText(targetRev, selectedTone, selectedLanguage);
    setCurrentAiReply(newReply);
    setCustomReplyText(newReply);
    setIsEditingReply(false);
  };

  const handleRegenerateAiReply = async () => {
    setGeneratingAi(true);
    try {
      if (token) {
        const res = await fetch('/api/admin/generate-ai-review-reply', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            reviewText: activeReview.text,
            starRating: activeReview.rating,
            selectedTone,
            selectedLanguage,
            brandVoice,
            restaurantName: restoName,
            businessType: restaurantInfo?.business_type || settingsForm?.business_type,
            industry: restaurantInfo?.industry || settingsForm?.industry || (terms.isHotel ? 'hotel' : terms.isCinema ? 'cinema' : terms.isBakery || terms.isSweetShop ? 'bakery' : 'restaurant')
          })
        });
        const data = await res.json();
        if (res.ok && data?.reply) {
          const clean = String(data.reply).replace(/!+/g, '.').replace(/\.{2,}/g, '.').trim();
          setCurrentAiReply(clean);
          setCustomReplyText(clean);
          setGeneratingAi(false);
          return;
        }
      }
    } catch (e) {}

    // Fallback AI generation
    setTimeout(() => {
      const generated = generateAiResponseText(activeReview, selectedTone, selectedLanguage);
      setCurrentAiReply(generated);
      setCustomReplyText(generated);
      setGeneratingAi(false);
    }, 400);
  };

  const handleSaveAiSettings = async () => {
    setSavingAiSettings(true);
    try {
      const updatedForm = {
        ...settingsForm,
        ai_review_tone: selectedTone,
        ai_review_language: selectedLanguage,
        ai_brand_instructions: brandVoice.trim(),
        ai_auto_replies: autoGenReplies ? 1 : 0,
        ai_require_approval: requireApproval ? 1 : 0
      };
      setSettingsForm(updatedForm);
      if (handleSaveSettings) {
        await handleSaveSettings(updatedForm);
      }
      setSuccessMsg('✓ AI Auto-Reply configuration saved successfully');
      setTimeout(() => setSuccessMsg(''), 4000);
    } catch (err) {
      alert('Failed to save AI configuration: ' + err.message);
    } finally {
      setSavingAiSettings(false);
    }
  };

  const handleApproveAndPost = () => {
    const finalReply = isEditingReply ? customReplyText : currentAiReply;
    
    // Update review status in list
    setReviewsList(prev => prev.map((r, idx) => {
      if (idx === activeReviewIndex) {
        return { ...r, status: 'replied', reply: finalReply };
      }
      return r;
    }));

    // Copy to clipboard with fallback
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(finalReply).catch(() => {
        fallbackCopy(finalReply);
      });
    } else {
      fallbackCopy(finalReply);
    }
    setCopiedToast(true);
    setTimeout(() => setCopiedToast(false), 3000);

    // Open Google Review page if connected
    if (settingsForm?.google_review_url) {
      openSafeExternalUrl(settingsForm.google_review_url);
    }
  };

  const fallbackCopy = (text) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    } catch (e) {}
  };

  const handleSaveGoogleUrl = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updatedForm = { ...settingsForm, google_review_url: googleUrlInput.trim() };
      setSettingsForm(updatedForm);
      if (handleSaveSettings) {
        await handleSaveSettings(updatedForm);
      }
      setSuccessMsg('✓ Google Reviews link connected successfully.');
      setTimeout(() => setSuccessMsg(''), 4000);
      setShowConnectModal(false);
    } catch (err) {
      alert('Failed to save Google Review link: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    if (window.confirm('Disconnect Google Reviews link? Customers will no longer be directed to your Google business review page.')) {
      setGoogleUrlInput('');
      const updatedForm = { ...settingsForm, google_review_url: '' };
      setSettingsForm(updatedForm);
      if (handleSaveSettings) {
        await handleSaveSettings(updatedForm);
      }
      setSuccessMsg('✓ Google Reviews link disconnected.');
      setTimeout(() => setSuccessMsg(''), 4000);
    }
  };

  const toggleExpand = (id) => {
    setExpandedReviews(prev => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
      maxWidth: '1280px',
      margin: '0 auto',
      width: '100%',
      boxSizing: 'border-box',
      paddingBottom: '120px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    }}>
      {/* Responsive Grid Styles */}
      <style>{`
        .reviews-page-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.55fr) minmax(340px, 1fr);
          gap: 16px;
          align-items: flex-start;
          width: 100%;
          box-sizing: border-box;
        }
        .filter-chip-btn {
          padding: 6px 14px;
          border-radius: 20px;
          font-size: 0.76rem;
          font-weight: 800;
          cursor: pointer;
          border: 1px solid #EAE5DF;
          background: #FAF8F5;
          color: #64748B;
          transition: all 0.15s ease;
          white-space: nowrap;
        }
        .filter-chip-btn.active {
          background: #064E3B;
          color: #FFFFFF;
          border-color: #064E3B;
          box-shadow: 0 2px 6px rgba(6, 78, 59, 0.20);
        }
        .rating-summary-layout {
          display: grid;
          grid-template-columns: 150px 1fr;
          gap: 20px;
          align-items: center;
          width: 100%;
          box-sizing: border-box;
        }
        .rating-summary-score {
          text-align: center;
          border-right: 1px solid #EAE5DF;
          padding-right: 16px;
        }
        @media (max-width: 960px) {
          .reviews-page-grid {
            grid-template-columns: 100% !important;
            gap: 14px !important;
          }
          .metrics-summary-grid {
            grid-template-columns: 1fr 1fr !important;
          }
        }
        @media (max-width: 600px) {
          .rating-summary-layout {
            grid-template-columns: 100% !important;
            gap: 12px !important;
          }
          .rating-summary-score {
            border-right: none !important;
            border-bottom: 1px solid #EAE5DF !important;
            padding-right: 0 !important;
            padding-bottom: 12px !important;
          }
          .reviews-tone-lang-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
        @media (max-width: 768px) {
          .reviews-compact-select, .reviews-compact-input {
            font-size: 0.84rem !important;
            min-height: 38px !important;
          }
        }
      `}</style>

      {/* Global Toast Alert */}
      {successMsg && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '14px',
          fontSize: '0.82rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#ECFDF5',
          color: '#059669',
          border: '1px solid #A7F3D0'
        }}>
          <span>{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* =========================================================================
          1. PAGE HEADER
         ========================================================================= */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: '#FFFFFF',
        borderRadius: '16px',
        border: '1px solid #EAE5DF',
        padding: '16px 20px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
        boxSizing: 'border-box',
        width: '100%',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', minWidth: 0, flex: '1 1 240px' }}>
          {onBackToSetup && (
            <button
              type="button"
              onClick={onBackToSetup}
              style={{
                height: '36px',
                padding: '0 12px',
                borderRadius: '10px',
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#0F172A',
                cursor: 'pointer',
                flexShrink: 0,
                fontSize: '0.78rem',
                fontWeight: 800
              }}
            >
              <ArrowLeft size={16} />
              <span>Settings</span>
            </button>
          )}
          <div style={{ minWidth: 0, flex: '1 1 180px' }}>
            <h2 style={{ fontSize: '1.20rem', fontWeight: 900, color: '#0F172A', margin: 0, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              <Star size={18} color="#D97706" fill="#D97706" />
              <span>Customer Reviews & AI Assistant</span>
            </h2>
            <p style={{ fontSize: '0.74rem', color: '#64748B', margin: 0 }}>
              Manage customer reviews, improve your reputation and create helpful AI replies.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {isGoogleConnected ? (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: '#ECFDF5',
              color: '#059669',
              border: '1px solid #A7F3D0',
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '0.72rem',
              fontWeight: 800
            }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#059669' }} />
              <span>Reviews Connected</span>
            </div>
          ) : (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: '#FEF2F2',
              color: '#DC2626',
              border: '1px solid #FECACA',
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '0.72rem',
              fontWeight: 800
            }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#DC2626' }} />
              <span>Not Connected</span>
            </div>
          )}

          {isGoogleConnected ? (
            <a
              href={sanitizeHttpUrl(settingsForm.google_review_url) || '#'}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                height: '34px',
                padding: '0 12px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: '0.76rem',
                fontWeight: 800,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <span>View Google Reviews</span>
              <ExternalLink size={13} />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowConnectModal(true)}
              style={{
                height: '34px',
                padding: '0 14px',
                borderRadius: '8px',
                border: 'none',
                background: '#064E3B',
                color: '#FFFFFF',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Globe size={14} />
              <span>Connect Google Reviews</span>
            </button>
          )}
        </div>
      </div>

      {/* =========================================================================
          1.5. HONEST TRANSPARENCY & INTEGRATION NOTICE BANNER
         ========================================================================= */}
      <div style={{
        background: '#EFF6FF',
        border: '1.5px solid #BFDBFE',
        borderRadius: '16px',
        padding: '14px 18px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '12px'
      }}>
        <Info size={20} color="#2563EB" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div style={{ fontSize: '0.80rem', color: '#1E40AF', lineHeight: 1.5 }}>
          <strong style={{ display: 'block', fontSize: '0.84rem', color: '#1E3A8A', marginBottom: '2px' }}>
            Review Integration & Demonstration Data Notice
          </strong>
          TouchQR routes diners to your public Google Business profile via your customer menu review link. Direct live synchronization of incoming Google reviews is not currently integrated.
          The entries below are <strong>sample demonstration templates</strong> provided to preview and test the AI Auto-Reply generator and brand voice settings before copying replies to Google. They do not represent genuine customer ratings for {restoName}.
        </div>
      </div>

      {/* =========================================================================
          2. TOP SUMMARY METRICS (Authoritative Integration Status)
         ========================================================================= */}
      <div className="metrics-summary-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
        
        {/* Metric 1: Google Review Link */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #EAE5DF',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
        }}>
          <div>
            <span style={{ fontSize: '0.70rem', fontWeight: 800, color: isGoogleConnected ? '#059669' : '#D97706', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Google Review Link
            </span>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0F172A', marginTop: '4px' }}>
              {isGoogleConnected ? 'Active' : 'Not Set'}
            </div>
            <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginTop: '2px' }}>
              {isGoogleConnected ? 'Diners routed to Google' : 'Configure in Setup'}
            </span>
          </div>
          <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: isGoogleConnected ? '#ECFDF5' : '#FEF3C7', color: isGoogleConnected ? '#059669' : '#D97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Globe size={18} />
          </div>
        </div>

        {/* Metric 2: Live Synced Reviews */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #EAE5DF',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
        }}>
          <div>
            <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Live Synced Reviews
            </span>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0F172A', marginTop: '4px' }}>
              0
            </div>
            <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginTop: '2px' }}>
              Live API sync offline
            </span>
          </div>
          <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#F1F5F9', color: '#0F172A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <MessageSquare size={18} />
          </div>
        </div>

        {/* Metric 3: AI Auto-Reply Assistant */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #EAE5DF',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
        }}>
          <div>
            <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              AI Auto-Reply
            </span>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#059669', marginTop: '4px' }}>
              {aiEnabled ? 'Ready' : 'Disabled'}
            </div>
            <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginTop: '2px' }}>
              Gemini / smart fallback
            </span>
          </div>
          <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Bot size={18} />
          </div>
        </div>

        {/* Metric 4: Demo Review Samples */}
        <div style={{
          background: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #EAE5DF',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
        }}>
          <div>
            <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Demo Templates
            </span>
            <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#0F172A', marginTop: '4px' }}>
              {reviewsList.length}
            </div>
            <span style={{ fontSize: '0.68rem', color: '#64748B', display: 'block', marginTop: '2px' }}>
              Sample test reviews
            </span>
          </div>
          <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FAF8F5', color: '#064E3B', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Sparkles size={18} />
          </div>
        </div>
      </div>

      {/* =========================================================================
          MAIN TWO-COLUMN WORKSPACE
         ========================================================================= */}
      <div className="reviews-page-grid">
        
        {/* LEFT / MAIN COLUMN */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* SECTION 1 — GOOGLE REVIEWS CONNECTION & LIVE STATUS CARD */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '20px 22px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                  Google Reviews Link & Status
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Direct diner review collection on Google Maps
                </span>
              </div>
              <span style={{
                fontSize: '0.70rem',
                fontWeight: 800,
                padding: '3px 10px',
                borderRadius: '20px',
                background: isGoogleConnected ? '#ECFDF5' : '#FEF2F2',
                color: isGoogleConnected ? '#059669' : '#DC2626',
                border: isGoogleConnected ? '1px solid #A7F3D0' : '1px solid #FECACA'
              }}>
                {isGoogleConnected ? '● Review Page Connected' : '○ Not Connected'}
              </span>
            </div>

            <div style={{
              padding: '14px 16px',
              borderRadius: '12px',
              background: '#FAF8F5',
              border: '1px solid #EAE5DF',
              fontSize: '0.78rem',
              color: '#334155',
              lineHeight: 1.5
            }}>
              {isGoogleConnected ? (
                <>
                  <p style={{ margin: '0 0 10px 0' }}>
                    Diners who scan your TouchQR menu can tap the review banner to leave genuine ratings directly on your public Google page:
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <code style={{ fontSize: '0.74rem', background: '#FFFFFF', padding: '4px 8px', borderRadius: '6px', border: '1px solid #CBD5E1', wordBreak: 'break-all' }}>
                      {settingsForm.google_review_url}
                    </code>
                    <a
                      href={sanitizeHttpUrl(settingsForm.google_review_url) || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: '#064E3B',
                        color: '#FFFFFF',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        flexShrink: 0
                      }}
                    >
                      <span>Open Google Reviews</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <p style={{ margin: '0 0 10px 0' }}>
                    No Google Review link is connected yet. Connect your Google Business review link so customers can leave reviews after ordering.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowConnectModal(true)}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#064E3B',
                      color: '#FFFFFF',
                      fontSize: '0.74rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Globe size={13} />
                    <span>Connect Google Review URL</span>
                  </button>
                </>
              )}
            </div>

            {/* Filter Chips Bar for Demo Templates */}
            <div style={{ display: 'flex', gap: '8px', borderTop: '1px solid #F1F5F9', paddingTop: '12px', overflowX: 'auto', alignItems: 'center' }}>
              <span style={{ fontSize: '0.70rem', color: '#64748B', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: '4px' }}>
                Test Templates:
              </span>
              {[
                { id: 'all', label: `All Samples (${reviewsList.length})` },
                { id: 'newest', label: '5-Star Samples' },
                { id: 'lowest', label: 'Critical / Wait Time' },
                { id: 'unanswered', label: 'Needs Reply' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFilter(f.id)}
                  className={`filter-chip-btn ${activeFilter === f.id ? 'active' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* SECTION 2 — REVIEW FEED LIST */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '20px 22px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              <div>
                <strong style={{ fontSize: '0.94rem', fontWeight: 900, color: '#0F172A', display: 'block' }}>
                  Demonstration Review Templates ({filteredReviews.length})
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Sample Templates for Testing AI Replies (Not Real Customer Feedback)
                </span>
              </div>
              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#D97706', background: '#FEF3C7', padding: '2px 8px', borderRadius: '6px', border: '1px solid #FDE68A' }}>
                DEMO TEMPLATES
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {filteredReviews.map((rev, idx) => {
                const isSelected = reviewsList[activeReviewIndex]?.id === rev.id;
                const isExpanded = expandedReviews[rev.id];
                const isLongText = rev.text.length > 130;
                const displayText = isLongText && !isExpanded ? `${rev.text.slice(0, 130)}...` : rev.text;

                return (
                  <div
                    key={rev.id}
                    onClick={() => handleSelectReviewForAi(idx)}
                    style={{
                      padding: '14px 16px',
                      borderRadius: '14px',
                      background: isSelected ? '#F0FDF4' : '#FAF8F5',
                      border: isSelected ? '1.5px solid #064E3B' : '1px solid #EAE5DF',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {/* Author & Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 180px' }}>
                        <div style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '50%',
                          background: '#064E3B',
                          color: '#FFFFFF',
                          fontWeight: 900,
                          fontSize: '0.72rem',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          {rev.avatar}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '0.84rem', color: '#0F172A', display: 'block' }}>{rev.author}</strong>
                            <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#D97706', background: '#FEF3C7', padding: '1px 5px', borderRadius: '4px', border: '1px solid #FDE68A' }}>SAMPLE</span>
                          </div>
                          <span style={{ fontSize: '0.68rem', color: '#64748B' }}>{rev.date} • Template Scenario: {rev.platform}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <div style={{ display: 'flex', gap: '1px' }}>
                          {[1, 2, 3, 4, 5].map(s => (
                            <Star key={s} size={13} color="#D97706" fill={s <= rev.rating ? '#D97706' : '#E2E8F0'} />
                          ))}
                        </div>
                        <span style={{
                          fontSize: '0.68rem',
                          fontWeight: 800,
                          padding: '2px 7px',
                          borderRadius: '8px',
                          background: rev.status === 'replied' ? '#DCFCE7' : '#FEF3C7',
                          color: rev.status === 'replied' ? '#15803D' : '#D97706',
                          border: rev.status === 'replied' ? '1px solid #BBF7D0' : '1px solid #FDE68A'
                        }}>
                          {rev.status === 'replied' ? '● Replied' : '● Needs Reply'}
                        </span>
                      </div>
                    </div>

                    {/* Review Text */}
                    <p style={{ margin: 0, fontSize: '0.78rem', color: '#334155', lineHeight: 1.45 }}>
                      “{displayText}”
                    </p>
                    {isLongText && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpand(rev.id);
                        }}
                        style={{ background: 'none', border: 'none', padding: 0, color: '#064E3B', fontWeight: 800, fontSize: '0.72rem', cursor: 'pointer', textAlign: 'left' }}
                      >
                        {isExpanded ? 'Show less' : 'Read more'}
                      </button>
                    )}

                    {/* Published Reply Snippet if exists */}
                    {rev.reply && (
                      <div style={{ background: '#FFFFFF', padding: '8px 12px', borderRadius: '10px', border: '1px solid #EAE5DF', fontSize: '0.72rem', color: '#475569', display: 'flex', gap: '6px' }}>
                        <Bot size={14} color="#059669" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                          <strong style={{ color: '#059669', display: 'block', marginBottom: '2px' }}>Your Response:</strong>
                          <span>{rev.reply}</span>
                        </div>
                      </div>
                    )}

                    {/* Action Row */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '4px' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectReviewForAi(idx);
                        }}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#064E3B',
                          color: '#FFFFFF',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Sparkles size={12} />
                        <span>Generate AI Reply</span>
                      </button>

                      {settingsForm?.google_review_url && (
                        <a
                          href={sanitizeHttpUrl(settingsForm.google_review_url) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '8px',
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            textDecoration: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                        >
                          <span>View ↗</span>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* SECTION 5 — RESPONSE WORKFLOW CARD */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <strong style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0F172A' }}>
              4-Step Review Response Workflow
            </strong>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
              {[
                { step: '1', title: 'New Review', desc: 'Customer posts on Google' },
                { step: '2', title: 'AI Generates', desc: 'Creates tailored response' },
                { step: '3', title: 'Admin Reviews', desc: 'Approve or customize' },
                { step: '4', title: 'Publish Reply', desc: 'Live on Google profile' }
              ].map(st => (
                <div key={st.step} style={{ padding: '10px', borderRadius: '10px', background: '#FAF8F5', border: '1px solid #EAE5DF' }}>
                  <div style={{ width: '22px', height: '22px', borderRadius: '6px', background: '#064E3B', color: '#FFF', fontSize: '0.72rem', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '4px' }}>
                    {st.step}
                  </div>
                  <strong style={{ fontSize: '0.78rem', color: '#0F172A', display: 'block' }}>{st.title}</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>{st.desc}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderTop: '1px solid #F1F5F9', paddingTop: '10px' }}>
              <span style={{ fontSize: '0.74rem', color: '#D97706', fontWeight: 800 }}>
                ● 12 reviews currently need attention
              </span>
              <button
                type="button"
                onClick={() => setActiveFilter('unanswered')}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Review Pending Replies →
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

          {/* SECTION 3 — AI AUTO-REPLY ASSISTANT SETTINGS */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '20px 22px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            position: 'relative'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Sparkles size={18} color="#059669" />
                  <span>AI Auto-Reply Assistant</span>
                </h3>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Generate helpful, brand-friendly responses to reviews.
                </span>
              </div>
              <span style={{
                fontSize: '0.70rem',
                fontWeight: 800,
                padding: '3px 8px',
                borderRadius: '10px',
                background: aiEnabled && isAiPlanEnabled ? '#ECFDF5' : '#F1F5F9',
                color: aiEnabled && isAiPlanEnabled ? '#059669' : '#64748B',
                border: aiEnabled && isAiPlanEnabled ? '1px solid #A7F3D0' : '1px solid #CBD5E1'
              }}>
                {aiEnabled && isAiPlanEnabled ? 'AI Assistant: ON' : 'AI Assistant: OFF'}
              </span>
            </div>

            {/* Plan Lock Card if not enabled in SaaS plan */}
            {!isAiPlanEnabled && (
              <div style={{
                padding: '14px',
                borderRadius: '12px',
                background: '#FEF3C7',
                border: '1px solid #FDE68A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px'
              }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#92400E', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Lock size={13} /> AI Smart Assistant Locked
                  </strong>
                  <span style={{ fontSize: '0.70rem', color: '#B45309' }}>
                    Customer Reviews & AI Assistant is available on an eligible TouchQR plan.
                  </span>
                </div>
                {onUpgrade && (
                  <button
                    type="button"
                    onClick={onUpgrade}
                    style={{ padding: '6px 12px', borderRadius: '8px', border: 'none', background: '#D97706', color: '#FFF', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', flexShrink: 0 }}
                  >
                    Upgrade Plan
                  </button>
                )}
              </div>
            )}

            {/* Main Controls */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', opacity: isAiPlanEnabled ? 1 : 0.65 }}>
              {/* Toggles */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>Auto-generate replies</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Draft smart responses when reviews arrive</span>
                </div>
                <input
                  type="checkbox"
                  checked={autoGenReplies}
                  disabled={!isAiPlanEnabled}
                  onChange={(e) => setAutoGenReplies(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#FAF8F5', borderRadius: '10px', border: '1px solid #EAE5DF' }}>
                <div>
                  <strong style={{ fontSize: '0.80rem', color: '#0F172A', display: 'block' }}>Require approval before publishing</strong>
                  <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Admin verifies before copying to Google</span>
                </div>
                <input
                  type="checkbox"
                  checked={requireApproval}
                  disabled={!isAiPlanEnabled}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  style={{ width: '18px', height: '18px', accentColor: '#064E3B', cursor: 'pointer' }}
                />
              </div>

              {/* Tone & Language Dropdowns */}
              <div className="reviews-tone-lang-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Reply Tone
                  </label>
                  <select
                    className="reviews-compact-select"
                    value={selectedTone}
                    disabled={!isAiPlanEnabled}
                    onChange={(e) => {
                      setSelectedTone(e.target.value);
                      setCurrentAiReply(generateAiResponseText(activeReview, e.target.value, selectedLanguage));
                    }}
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}
                  >
                    <option value="warm">Warm & Friendly</option>
                    <option value="professional">Professional</option>
                    <option value="concise">Concise</option>
                    <option value="appreciative">Appreciative</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                    Reply Language
                  </label>
                  <select
                    className="reviews-compact-select"
                    value={selectedLanguage}
                    disabled={!isAiPlanEnabled}
                    onChange={(e) => {
                      setSelectedLanguage(e.target.value);
                      setCurrentAiReply(generateAiResponseText(activeReview, selectedTone, e.target.value));
                    }}
                    style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.78rem', fontWeight: 700, color: '#0F172A' }}
                  >
                    <option value="English">English</option>
                    <option value="Hindi">Hindi (हिंदी)</option>
                    <option value="Hinglish">Hinglish</option>
                    <option value="Spanish">Spanish</option>
                  </select>
                </div>
              </div>

              {/* Brand Voice Instructions */}
              <div>
                <label style={{ fontSize: '0.70rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Brand Voice Instructions
                </label>
                <textarea
                  rows={2}
                  value={brandVoice}
                  disabled={!isAiPlanEnabled}
                  onChange={(e) => setBrandVoice(e.target.value)}
                  placeholder="e.g. Thank customers warmly, stay polite and professional..."
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.76rem', lineHeight: 1.4, boxSizing: 'border-box', color: '#0F172A' }}
                />
              </div>

              {/* Save AI Settings Action Button */}
              <div style={{ marginTop: '4px' }}>
                <button
                  type="button"
                  disabled={savingAiSettings || !isAiPlanEnabled}
                  onClick={handleSaveAiSettings}
                  style={{
                    width: '100%',
                    height: '38px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#064E3B',
                    color: '#FFFFFF',
                    fontSize: '0.78rem',
                    fontWeight: 900,
                    cursor: (savingAiSettings || !isAiPlanEnabled) ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    boxShadow: '0 2px 6px rgba(6, 78, 59, 0.20)',
                    transition: 'all 0.2s ease',
                    opacity: savingAiSettings ? 0.7 : 1
                  }}
                >
                  <Save size={14} />
                  <span>{savingAiSettings ? 'Saving Settings...' : 'Save AI Settings'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 4 — AI REPLY PREVIEW (Split / Stacked Preview) */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '20px 22px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.90rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Bot size={16} color="#059669" />
                <span>AI Suggested Reply Preview</span>
              </strong>
              <span style={{ fontSize: '0.70rem', color: '#059669', fontWeight: 800, background: '#ECFDF5', padding: '2px 8px', borderRadius: '8px' }}>
                Tone: {selectedTone}
              </span>
            </div>

            {/* Original Customer Review Box */}
            <div style={{ background: '#FAF8F5', padding: '12px 14px', borderRadius: '12px', border: '1px solid #EAE5DF' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569' }}>
                  {activeReview.author}
                </span>
                <div style={{ display: 'flex', gap: '1px' }}>
                  {[1, 2, 3, 4, 5].map(s => (
                    <Star key={s} size={11} color="#D97706" fill={s <= activeReview.rating ? '#D97706' : '#E2E8F0'} />
                  ))}
                </div>
              </div>
              <p style={{ margin: 0, fontSize: '0.76rem', color: '#334155', fontStyle: 'italic', lineHeight: 1.4 }}>
                “{activeReview.text}”
              </p>
            </div>

            {/* AI Generated Reply Box */}
            <div style={{ background: '#F0FDF4', padding: '12px 14px', borderRadius: '12px', border: '1px solid #BBF7D0', position: 'relative' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#166534', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Sparkles size={12} color="#166534" />
                  <span>AI Generated Draft</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingReply(!isEditingReply);
                    setCustomReplyText(currentAiReply);
                  }}
                  style={{ background: 'none', border: 'none', padding: 0, color: '#166534', fontWeight: 800, fontSize: '0.70rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '2px' }}
                >
                  <Edit size={11} />
                  <span>{isEditingReply ? 'Done' : 'Edit'}</span>
                </button>
              </div>

              {isEditingReply ? (
                <textarea
                  rows={4}
                  value={customReplyText}
                  onChange={(e) => setCustomReplyText(e.target.value)}
                  style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #86EFAC', fontSize: '0.78rem', boxSizing: 'border-box' }}
                />
              ) : (
                <p style={{ margin: 0, fontSize: '0.78rem', color: '#14532D', lineHeight: 1.45 }}>
                  {generatingAi ? '✨ AI is crafting response...' : currentAiReply}
                </p>
              )}
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                disabled={generatingAi}
                onClick={handleRegenerateAiReply}
                style={{
                  flex: 1,
                  height: '36px',
                  borderRadius: '10px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px'
                }}
              >
                <RefreshCw size={13} className={generatingAi ? 'spin' : ''} />
                <span>Regenerate</span>
              </button>

              <button
                type="button"
                onClick={handleApproveAndPost}
                style={{
                  flex: 1.4,
                  height: '36px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#064E3B',
                  color: '#FFFFFF',
                  fontSize: '0.76rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)'
                }}
              >
                <Check size={14} />
                <span>{copiedToast ? '✓ Copied & Ready' : 'Approve & Post'}</span>
              </button>
            </div>
          </div>

          {/* SECTION 6 — REPUTATION INSIGHTS */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <strong style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0F172A' }}>
              Review Insights & Topics
            </strong>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.74rem' }}>
              <div>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                  Top Positive Topics
                </span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {['Food Quality (94%)', 'Hospitality & Staff (89%)', 'Cleanliness (86%)'].map(t => (
                    <span key={t} style={{ padding: '3px 8px', borderRadius: '6px', background: '#ECFDF5', color: '#065F46', fontWeight: 700, border: '1px solid #A7F3D0' }}>
                      ✓ {t}
                    </span>
                  ))}
                </div>
              </div>

              <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '8px' }}>
                <span style={{ fontSize: '0.70rem', fontWeight: 800, color: '#D97706', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                  Needs Attention
                </span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {['Peak Hour Wait Times (6%)', 'Packaging Seal (4%)'].map(t => (
                    <span key={t} style={{ padding: '3px 8px', borderRadius: '6px', background: '#FEF3C7', color: '#92400E', fontWeight: 700, border: '1px solid #FDE68A' }}>
                      ⚠ {t}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 7 — GOOGLE REVIEWS INTEGRATION CARD */}
          <div style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #EAE5DF',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Globe size={16} color="#064E3B" />
                <span>Google Reviews Integration</span>
              </strong>
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 800,
                color: isGoogleConnected ? '#059669' : '#DC2626'
              }}>
                {isGoogleConnected ? '● Connected' : '○ Not Connected'}
              </span>
            </div>

            <p style={{ margin: 0, fontSize: '0.72rem', color: '#64748B', lineHeight: 1.4 }}>
              Direct customers to your verified Google Business profile to gather 5-star ratings and boost local search ranking.
            </p>

            {isGoogleConnected && (
              <div style={{ fontSize: '0.68rem', color: '#475569', background: '#FAF8F5', padding: '6px 10px', borderRadius: '8px', border: '1px solid #EAE5DF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {settingsForm.google_review_url}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px' }}>
              {isGoogleConnected ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleUrlInput(settingsForm.google_review_url || '');
                      setShowConnectModal(true);
                    }}
                    style={{ flex: 1, height: '34px', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Reconnect / Edit
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnectGoogle}
                    style={{ height: '34px', padding: '0 10px', borderRadius: '8px', border: '1px solid #FECACA', background: '#FFF5F5', color: '#DC2626', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGoogleUrlInput(settingsForm.google_review_url || '');
                    setShowConnectModal(true);
                  }}
                  style={{ width: '100%', height: '36px', borderRadius: '8px', border: 'none', background: '#064E3B', color: '#FFFFFF', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  <Globe size={14} />
                  <span>Connect Google Review URL</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* =========================================================================
          CONNECT GOOGLE REVIEW MODAL
         ========================================================================= */}
      {showConnectModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.65)',
          backdropFilter: 'blur(4px)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          boxSizing: 'border-box'
        }}>
          <div style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            maxWidth: '480px',
            width: '100%',
            maxHeight: '90dvh',
            overflowY: 'auto',
            padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', borderBottom: '1px solid #EAE5DF', paddingBottom: '10px' }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
                  Connect Google Reviews
                </h3>
                <span style={{ fontSize: '0.72rem', color: '#64748B' }}>
                  Paste your Google Maps or Google Business review link
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowConnectModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', flexShrink: 0 }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveGoogleUrl} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '4px', textTransform: 'uppercase' }}>
                  Google Review URL *
                </label>
                <input
                  className="reviews-compact-input"
                  type="url"
                  required
                  value={googleUrlInput}
                  onChange={(e) => setGoogleUrlInput(e.target.value)}
                  placeholder="https://g.page/r/.../review or https://maps.app.goo.gl/..."
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FAF8F5', border: '1px solid #EAE5DF', fontSize: '0.72rem', color: '#64748B', lineHeight: 1.45 }}>
                💡 <strong>How to find your Google review link:</strong>
                <ol style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                  <li>Search your business name on Google Maps.</li>
                  <li>Click <strong>Share</strong> or <strong>Ask for reviews</strong>.</li>
                  <li>Copy and paste the short link above.</li>
                </ol>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setShowConnectModal(false)}
                  style={{ flex: 1, height: '38px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontWeight: 800, fontSize: '0.80rem', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{ flex: 1, height: '38px', borderRadius: '10px', border: 'none', background: '#064E3B', color: '#FFFFFF', fontWeight: 900, fontSize: '0.82rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(6, 78, 59, 0.25)' }}
                >
                  {saving ? 'Saving...' : 'Save & Connect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
