import React from 'react';
import { MotionConfig } from 'framer-motion';
import AnnouncementBar from './components/AnnouncementBar';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import TrustStats from './components/TrustStats';
import Features from './components/Features';
import StandeePreview from './components/StandeePreview';
import RoiCalculator from './components/RoiCalculator';
import Pricing from './components/Pricing';
import Comparison from './components/Comparison';
import TrustSection from './components/TrustSection';
import FAQ from './components/FAQ';
import Footer from './components/Footer';
import OwnerLoginModal from './components/OwnerLoginModal';
import StickyMobileBar from './components/StickyMobileBar';
import WhatsAppFloat from './components/WhatsAppFloat';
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
  const [billingCycle, setBillingCycle] = React.useState('monthly'); // 'monthly' | 'yearly'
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
      <div className="tq-landing">
        {/* Top Announcement Bar */}
        <AnnouncementBar
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
        />

        {/* Floating Frosted Glass Navbar */}
        <Navbar
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
          logoUrl={platformLogoUrl}
        />

        {/* Editorial Split Hero + Interactive Mini-Demo */}
        <Hero
          trialDays={trialDays}
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          onStartTrial={() => handleStartTrial('')}
          onLiveDemo={handleLiveDemo}
        />

        {/* Trust & Proof Strip */}
        <TrustStats trialDays={trialDays} />

        {/* Asymmetric Interactive Bento + 4-Step Launch Timeline */}
        <Features />

        {/* Hardware & Standee Spotlight (Obsidian) */}
        <StandeePreview
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
        />

        {/* Commission Savings Calculator */}
        <RoiCalculator
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
        />

        {/* Live Database Pricing */}
        <Pricing
          publicPlans={publicPlans}
          trialDays={trialDays}
          selectedIndustry={selectedIndustry}
          setSelectedIndustry={setSelectedIndustry}
          billingCycle={billingCycle}
          setBillingCycle={setBillingCycle}
          onSelectPlan={(key) => handleStartTrial(key)}
        />

        {/* Expandable Live Comparison Matrix */}
        <Comparison
          publicPlans={publicPlans}
          selectedIndustry={selectedIndustry}
          onSelectIndustry={setSelectedIndustry}
          billingCycle={billingCycle}
          setBillingCycle={setBillingCycle}
        />

        {/* Trust Pillars + Final Conversion Banner */}
        <TrustSection
          trialDays={trialDays}
          onStartTrial={() => handleStartTrial('')}
          onLiveDemo={handleLiveDemo}
        />

        {/* Smooth Accordion FAQ */}
        <FAQ trialDays={trialDays} />

        {/* Deep Obsidian Footer */}
        <Footer
          logoUrl={platformLogoUrl}
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
        />

        {/* Sticky Mobile Action Bar (< 768px) */}
        <StickyMobileBar
          trialDays={trialDays}
          onOpenLogin={() => setShowLoginModal(true)}
          onStartTrial={() => handleStartTrial('')}
        />

        {/* Floating WhatsApp Quick-Chat (hidden when unconfigured) */}
        <WhatsAppFloat />

        {/* Owner Login & Password Reset Dialog Modal */}
        <OwnerLoginModal
          show={showLoginModal}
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
