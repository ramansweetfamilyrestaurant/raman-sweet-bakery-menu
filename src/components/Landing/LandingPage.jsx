import React from 'react';
import AnnouncementBar from './components/AnnouncementBar';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import TrustStats from './components/TrustStats';
import ProblemSolution from './components/ProblemSolution';
import CategoryStrip from './components/CategoryStrip';
import Features from './components/Features';
import HowItWorks from './components/HowItWorks';
import StandeePreview from './components/StandeePreview';
import ProductShowcase from './components/ProductShowcase';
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
  onSubmitResetPassword = () => {}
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
  };

  const handleLiveDemo = () => {
    window.open('/touchqr-demo', '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="km-landing-wrapper">
      {/* Top Announcement Bar */}
      <AnnouncementBar 
        trialDays={trialDays} 
        onStartTrial={() => handleStartTrial('')} 
      />

      {/* Sticky Navigation Bar */}
      <Navbar 
        onOpenLogin={() => setShowLoginModal(true)} 
        onStartTrial={() => handleStartTrial('')} 
        logoUrl={platformLogoUrl}
      />

      {/* Conversion Hero Section */}
      <Hero 
        trialDays={trialDays} 
        onStartTrial={() => handleStartTrial('')} 
        onLiveDemo={handleLiveDemo} 
      />

      {/* Trust & Value Strip */}
      <TrustStats trialDays={trialDays} />

      {/* Problem & Solution */}
      <ProblemSolution />

      {/* Hospitality & Retail Solutions */}
      <CategoryStrip 
        selectedIndustry={selectedIndustry}
        onSelectIndustry={setSelectedIndustry}
      />

      {/* "Why TouchQR" Core Features */}
      <Features />

      {/* How It Works (3-Step Workflow) */}
      <HowItWorks />

      {/* Table QR Standee & Thermal KOT Hardware Preview */}
      <StandeePreview 
        selectedIndustry={selectedIndustry}
        onSelectIndustry={setSelectedIndustry}
      />

      {/* Product Showcase Sections (Mobile Tab Switcher Enabled) */}
      <ProductShowcase 
        selectedIndustry={selectedIndustry}
        onSelectIndustry={setSelectedIndustry}
      />

      {/* Interactive Commission Savings Calculator */}
      <RoiCalculator
        trialDays={trialDays}
        onStartTrial={() => handleStartTrial('')}
      />

      {/* Dynamic Database SaaS Pricing */}
      <Pricing 
        publicPlans={publicPlans} 
        trialDays={trialDays} 
        selectedIndustry={selectedIndustry}
        setSelectedIndustry={setSelectedIndustry}
        billingCycle={billingCycle}
        setBillingCycle={setBillingCycle}
        onSelectPlan={(key) => handleStartTrial(key)} 
      />

      {/* Plan Feature Comparison Table */}
      <Comparison 
        publicPlans={publicPlans}
        selectedIndustry={selectedIndustry}
        onSelectIndustry={setSelectedIndustry}
        billingCycle={billingCycle}
        setBillingCycle={setBillingCycle}
      />

      {/* Security, Billing Separation & Direct Contact */}
      <TrustSection 
        trialDays={trialDays}
        onStartTrial={() => handleStartTrial('')}
      />

      {/* Accordion FAQ */}
      <FAQ trialDays={trialDays} />

      {/* SaaS Footer */}
      <Footer 
        logoUrl={platformLogoUrl}
        onOpenLogin={() => setShowLoginModal(true)} 
        onStartTrial={() => handleStartTrial('')} 
      />

      {/* High-Conversion Sticky Mobile Action Bar (< 768px) */}
      <StickyMobileBar 
        trialDays={trialDays}
        onOpenLogin={() => setShowLoginModal(true)} 
        onStartTrial={() => handleStartTrial('')} 
      />

      {/* Floating WhatsApp Quick-Chat Widget */}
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
      />
    </div>
  );
}

