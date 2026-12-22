import React from 'react';
import { MotionConfig } from 'framer-motion';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import TrustStats from './components/TrustStats';
import LiveOrderFlow from './components/LiveOrderFlow';
import BusinessesGrid from './components/BusinessesGrid';
import Features from './components/Features';
import StandeePreview from './components/StandeePreview';
import WhySwitch from './components/WhySwitch';
import Pricing from './components/Pricing';
import Comparison from './components/Comparison';
import RoiCalculator from './components/RoiCalculator';
import OwnerGuarantees from './components/OwnerGuarantees';
import OwnerStories from './components/OwnerStories';
import FAQ from './components/FAQ';
import TrustSection from './components/TrustSection';
import Footer from './components/Footer';
import OwnerLoginModal from './components/OwnerLoginModal';
import StickyMobileBar from './components/StickyMobileBar';
import WhatsAppFloat from './components/WhatsAppFloat';
import ExitDemoNudge from './components/ExitDemoNudge';
import './styles/LandingPage.css';

export default function LandingPage({
  publicPlans = [],
  trialDays = 16,
  showLoginModal = false,
  setShowLoginModal = () => {},
  loginMode = 'login',
  setLoginMode = () => {},
  loginSlugInput = '',
  setLoginSlugInput = () => {},
  adminUsernameInput = '',
  setAdminUsernameInput = () => {},
  adminPasswordInput = '',
  setAdminPasswordInput = () => {},
  newPasswordInput = '',
  setNewPasswordInput = () => {},
  loginErrMessage = '',
  setLoginErrMessage = () => {},
  successMessage = '',
  setSuccessMessage = () => {},
  loginLoading = false,
  onSubmitLogin = () => {},
  onSubmitResetPassword = () => {},
  onGoogleLogin
}) {
  const [selectedIndustry, setSelectedIndustry] = React.useState('restaurant'); // 'restaurant' | 'hotel' | 'cinema'
  const [previewVenue, setPreviewVenue] = React.useState('restaurant'); // 'restaurant' | 'bakery' | 'hotel' | 'cinema'
  const [billingCycle, setBillingCycle] = React.useState('monthly'); // 'monthly' | 'yearly'
  const lang = 'en';

  React.useEffect(() => {
    setPreviewVenue((prev) => (selectedIndustry === 'restaurant' && prev === 'bakery' ? 'bakery' : selectedIndustry));
  }, [selectedIndustry]);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [platformLogoUrl, setPlatformLogoUrl] = React.useState(() => {
    let cached = '';
    try { cached = localStorage.getItem('touchqr_platform_logo_url') || ''; } catch {}
    return cached;
  });

  React.useEffect(() => {
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        if (data && typeof data.platform_logo_url === 'string') {
          if (data.platform_logo_url.trim() !== '') {
            setPlatformLogoUrl(data.platform_logo_url);
            try { localStorage.setItem('touchqr_platform_logo_url', data.platform_logo_url); } catch {}
          } else {
            setPlatformLogoUrl('');
            try { localStorage.removeItem('touchqr_platform_logo_url'); } catch {}
          }
        }
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    const scrollToHash = () => {
      const h = window.location.hash;
      if (!h) return;
      const targetId = h.replace(/^#/, '');
      if (!targetId) return;
      setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    };
    scrollToHash();
    window.addEventListener('hashchange', scrollToHash);
    return () => window.removeEventListener('hashchange', scrollToHash);
  }, []);

  const handleStartTrial = (planKey = '') => {
    const url = planKey ? `/register?plan=${planKey}` : '/register';
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLiveDemo = () => {
    window.open('/touchqr-demo', '_blank', 'noopener,noreferrer');
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className={`tq-landing${mobileNavOpen ? ' tq-nav-open' : ''}`}>
        {/* Clean Single-Row Sticky Header */}
        <Navbar
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
          logoUrl={platformLogoUrl}
          onMobileMenuChange={setMobileNavOpen}
        />

        {/* Editorial Split Hero */}
        <Hero
          trialDays={trialDays}
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          onStartTrial={() => handleStartTrial('')}
          onLiveDemo={handleLiveDemo}
          lang={lang}
        />

        {/* Quiet 4-Column Highlights Strip */}
        <TrustStats lang={lang} />

        {/* 5-Second Auto-Playing Live Order Flow */}
        <LiveOrderFlow selectedIndustry={selectedIndustry} lang={lang} />

        {/* Dedicated Supported Businesses Directory */}
        <BusinessesGrid
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          onSelectPreviewVenue={setPreviewVenue}
          lang={lang}
        />

        {/* Interactive End-to-End Simulator + 3 Simple Steps */}
        <Features
          selectedIndustry={selectedIndustry}
          previewVenue={previewVenue}
          globalLang={lang}
          onSelectPreviewVenue={(v) => {
            setPreviewVenue(v);
            setSelectedIndustry(v === 'bakery' ? 'restaurant' : v);
          }}
        />

        {/* Single Dark Mid-Band: Hardware & Standees */}
        <StandeePreview
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
        />

        {/* 3-Column Cost Comparison: Paper vs Commission vs TouchQR */}
        <WhySwitch publicPlans={publicPlans} selectedIndustry={selectedIndustry} lang={lang} />

        {/* Clean Flat Pricing */}
        <Pricing
          publicPlans={publicPlans}
          trialDays={trialDays}
          selectedIndustry={selectedIndustry}
          setSelectedIndustry={setSelectedIndustry}
          billingCycle={billingCycle}
          setBillingCycle={setBillingCycle}
          onSelectPlan={(key) => handleStartTrial(key)}
          lang={lang}
        />

        {/* Collapsible Plan Comparison Matrix */}
        <Comparison
          publicPlans={publicPlans}
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          billingCycle={billingCycle}
          setBillingCycle={setBillingCycle}
        />

        {/* Light Takeaway Commission Calculator */}
        <RoiCalculator
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
          lang={lang}
        />

        {/* 3 Honest Owner Guarantees */}
        <OwnerGuarantees lang={lang} />

        {/* City-Wise Venue Stories */}
        <OwnerStories lang={lang} />

        {/* 2-Column Unified FAQ */}
        <FAQ trialDays={trialDays} lang={lang} />

        {/* Final Rounded Forest CTA Banner */}
        <TrustSection
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
          onLiveDemo={handleLiveDemo}
          lang={lang}
        />

        {/* Deep Forest Footer */}
        <Footer
          logoUrl={platformLogoUrl}
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
          lang={lang}
        />

        {/* Sticky Mobile Action Bar (< 768px) */}
        <StickyMobileBar
          trialDays={trialDays}
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
          lang={lang}
        />

        {/* Floating WhatsApp Quick-Chat */}
        <WhatsAppFloat />

        {/* Smart Desktop Exit-Intent Demo Nudge */}
        <ExitDemoNudge
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
          disabled={showLoginModal}
          lang={lang}
        />

        {/* Owner Login & Password Reset Dialog Modal */}
        <OwnerLoginModal
          show={showLoginModal}
          trialDays={trialDays}
          onClose={() => { setShowLoginModal(false); setLoginMode('login'); setLoginErrMessage(''); setSuccessMessage(''); setAdminPasswordInput(''); }}
          mode={loginMode}
          setMode={setLoginMode}
          usernameInput={loginMode === 'forgot' ? loginSlugInput : adminUsernameInput}
          setUsernameInput={loginMode === 'forgot' ? setLoginSlugInput : setAdminUsernameInput}
          passwordInput={adminPasswordInput}
          setPasswordInput={setAdminPasswordInput}
          newPasswordInput={newPasswordInput}
          setNewPasswordInput={setNewPasswordInput}
          errMessage={loginErrMessage}
          setErrMessage={setLoginErrMessage}
          successMessage={successMessage}
          setSuccessMessage={setSuccessMessage}
          loading={loginLoading}
          onSubmitLogin={onSubmitLogin}
          onSubmitResetPassword={onSubmitResetPassword}
          onGoogleLogin={onGoogleLogin}
        />
      </div>
    </MotionConfig>
  );
}
