import React, { useEffect, useState } from 'react';
import LegalPageLayout, { useMerchantLegalInfo } from './LegalPageLayout';

export default function TermsOfService({ onOpenLogin, onStartTrial }) {
  const { merchantInfo, loadingMerchant, merchantError, hasSlug } = useMerchantLegalInfo('Terms of Service');
  const [trialDays, setTrialDays] = useState(16);

  useEffect(() => {
    if (!hasSlug && !merchantInfo) {
      document.title = 'TouchQR - Terms of Service';
    }
    window.scrollTo(0, 0);
    if (hasSlug) return;
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        const td = parseInt(data?.default_trial_days, 10);
        if (Number.isFinite(td) && td > 0) setTrialDays(td);
      })
      .catch(() => { });
  }, [hasSlug, merchantInfo]);

  if (hasSlug && (loadingMerchant || merchantError)) {
    return (
      <LegalPageLayout
        title="Terms of Service"
        onOpenLogin={onOpenLogin}
        onStartTrial={onStartTrial}
        merchantInfo={merchantInfo}
        loadingMerchant={loadingMerchant}
        merchantError={merchantError}
        hasSlug={hasSlug}
      />
    );
  }

  if (merchantInfo) {
    const bizName = merchantInfo.name;
    const merchantToc = [
      { id: 'acceptance', title: 'Acceptance of Terms' },
      { id: 'ordering', title: 'Ordering & Pricing' },
      { id: 'payments', title: 'Payments & Verification' },
      { id: 'delivery', title: 'Seat / Table / Room Delivery' },
      { id: 'merchant-contact', title: 'Merchant Contact' }
    ];
    return (
      <LegalPageLayout
        title="Terms of Service"
        categoryBadge="CUSTOMER ORDERING TERMS"
        lastUpdated="December 2026"
        tocItems={merchantToc}
        onOpenLogin={onOpenLogin}
        onStartTrial={onStartTrial}
        merchantInfo={merchantInfo}
      >
        <section id="acceptance" className="km-legal-section">
          <h2 className="km-legal-h2">1. Acceptance of Terms</h2>
          <p className="km-legal-p">
            By browsing the menu or placing an order with <strong>{bizName}</strong>, you agree to these Terms of Service governing food, beverage, and hospitality orders at this venue.
          </p>
        </section>
        <section id="ordering" className="km-legal-section">
          <h2 className="km-legal-h2">2. Ordering &amp; Pricing</h2>
          <p className="km-legal-p">
            All menu prices displayed by <strong>{bizName}</strong> are in INR and applicable GST/taxes are shown clearly before checkout. Menu availability may vary by showtime, stock, and service hours.
          </p>
        </section>
        <section id="payments" className="km-legal-section">
          <h2 className="km-legal-h2">3. Payments &amp; Verification</h2>
          <p className="km-legal-p">
            Prepaid online orders are confirmed only after successful payment authorization via the configured payment gateway. Refunds for eligible cancellations are governed by the venue’s Refund &amp; Cancellation Policy.
          </p>
        </section>
        <section id="delivery" className="km-legal-section">
          <h2 className="km-legal-h2">4. Seat / Table / Room Delivery</h2>
          <p className="km-legal-p">
            Customers must remain at the scanned seat, table, or room and present the 4-digit delivery verification code (where applicable) to receive their order.
          </p>
        </section>
        <section id="merchant-contact" className="km-legal-section">
          <h2 className="km-legal-h2">5. Merchant Contact</h2>
          <p className="km-legal-p">
            Service fulfillment is managed directly by <strong>{bizName}</strong>
            {merchantInfo.phone ? ` (${merchantInfo.phone})` : ''}
            {merchantInfo.address ? ` · ${merchantInfo.address}` : ''}.
          </p>
        </section>
      </LegalPageLayout>
    );
  }

  const tocItems = [
    { id: 'acceptance', title: 'Acceptance of Terms' },
    { id: 'about', title: 'About TouchQR SaaS' },
    { id: 'owner-accounts', title: 'Restaurant Owner Accounts' },
    { id: 'services', title: 'Digital Menu & QR Services' },
    { id: 'kot-features', title: 'Kitchen KOT & Thermal Printing' },
    { id: 'subscriptions', title: 'Subscription Plans & Pricing' },
    { id: 'free-trial', title: 'Free Trial Terms' },
    { id: 'billing', title: 'Billing & Automated Payments' },
    { id: 'acceptable-use', title: 'Acceptable Use Policy' },
    { id: 'ip-rights', title: 'Intellectual Property' },
    { id: 'availability', title: 'Service Availability & Uptime' },
    { id: 'liability', title: 'Limitation of Liability' },
    { id: 'changes', title: 'Changes to Terms' },
    { id: 'contact', title: 'Contact Support' }
  ];

  return (
    <LegalPageLayout
      title="Terms of Service"
      categoryBadge="AGREEMENT"
      lastUpdated="August 10, 2026"
      tocItems={tocItems}
      onOpenLogin={onOpenLogin}
      onStartTrial={onStartTrial}
    >
      <section id="acceptance" className="km-legal-section">
        <h2 className="km-legal-h2">1. Acceptance of Terms</h2>
        <p className="km-legal-p">
          By registering for, accessing, or using <strong>TouchQR SaaS</strong> ("Service"), you ("Restaurant Owner", "Subscriber", or "User") agree to be bound by these Terms of Service. If you do not agree to these terms, you may not access or use the Service.
        </p>
      </section>

      <section id="about" className="km-legal-section">
        <h2 className="km-legal-h2">2. About TouchQR SaaS</h2>
        <p className="km-legal-p">
          TouchQR (owned and operated by <strong>Raman Kumar</strong>) is a B2B Software-as-a-Service (SaaS) platform designed for restaurants, sweet shops, cafes, and food outlets. The Service provides digital QR menu management, direct table QR ordering tools, real-time kitchen order tickets (KOT), automated thermal billing, and customer review enhancement features.
        </p>
      </section>

      <section id="owner-accounts" className="km-legal-section">
        <h2 className="km-legal-h2">3. Business Owner & Merchant Accounts</h2>
        <p className="km-legal-p">
          To use TouchQR, you must create a business owner account. You agree to provide accurate, current, and complete information during registration and to keep your account credentials confidential. You are responsible for all activities occurring under your business account.
        </p>
      </section>

      <section id="services" className="km-legal-section">
        <h2 className="km-legal-h2">4. Digital Menu & QR Services</h2>
        <p className="km-legal-p">
          TouchQR grants you a non-exclusive, non-transferable, revocable license to create and host digital menus, generate QR codes, and present your items to customers during the term of your active subscription.
        </p>
      </section>

      <section id="kot-features" className="km-legal-section">
        <h2 className="km-legal-h2">5. Live Order Tickets & Thermal Printing</h2>
        <p className="km-legal-p">
          Hardware integration features (such as USB or Bluetooth 2-inch/3-inch thermal printers) require compatible device hardware. While TouchQR supports standard thermal printing protocols, local device drivers and browser permissions remain the responsibility of the business operator.
        </p>
      </section>

      <section id="subscriptions" className="km-legal-section">
        <h2 className="km-legal-h2">6. Subscription Plans & Pricing</h2>
        <p className="km-legal-p">
          TouchQR offers tiered SaaS subscription plans (such as Basic, Pro, and Enterprise). Current plan details, features, and pricing are displayed on our public website pricing table and inside the owner billing panel. Pricing is subject to change upon advance notification.
        </p>
      </section>

      <section id="free-trial" className="km-legal-section">
        <h2 className="km-legal-h2">7. Free Trial Terms</h2>
        <p className="km-legal-p">
          New monthly plan accounts are eligible for a {trialDays}-Day Free Trial with ₹0 subscription plan fee during the trial period (a UPI/Card AutoPay mandate authorization is required during signup and may involve a refundable ₹1 verification charge per payment gateway rules). You may cancel anytime before the trial period expires to avoid recurring charges. Annual (yearly) plans are direct prepaid one-time purchases (2 months free, no free trial and no auto-debit).
        </p>
      </section>

      <section id="billing" className="km-legal-section">
        <h2 className="km-legal-h2">8. Billing &amp; Automated Payments</h2>
        <p className="km-legal-p">
          Subscription payments are processed via authorized payment gateways (e.g. Cashfree Payments or UPI mandate). Monthly plans operate on automated recurring charges until cancelled; yearly plans are billed once upfront for 365 days with no automatic renewal debit.
        </p>
      </section>

      <section id="acceptable-use" className="km-legal-section">
        <h2 className="km-legal-h2">9. Acceptable Use Policy</h2>
        <p className="km-legal-p">You agree not to:</p>
        <ul className="km-legal-list">
          <li>Upload illegal, defamatory, or fraudulent content or unauthorized catalog offerings.</li>
          <li>Attempt to breach tenant isolation or disrupt service performance for other businesses.</li>
          <li>Reverse-engineer or scrape software code or API endpoints.</li>
        </ul>
      </section>

      <section id="ip-rights" className="km-legal-section">
        <h2 className="km-legal-h2">10. Intellectual Property</h2>
        <p className="km-legal-p">
          TouchQR retains all rights, title, and interest in the software platform, code, logos, and UI designs. Business owners retain ownership of their proprietary menu text, item photographs, and business trade names.
        </p>
      </section>

      <section id="availability" className="km-legal-section">
        <h2 className="km-legal-h2">11. Service Availability & Uptime</h2>
        <p className="km-legal-p">
          We endeavor to maintain high platform availability. However, service may occasionally be impacted by scheduled system maintenance, internet service provider outages, or third-party infrastructure events.
        </p>
      </section>

      <section id="liability" className="km-legal-section">
        <h2 className="km-legal-h2">12. Limitation of Liability</h2>
        <p className="km-legal-p">
          To the maximum extent permitted by applicable law, TouchQR SaaS shall not be liable for indirect, incidental, or consequential damages resulting from lost sales, kitchen delays, device incompatibilities, or service interruptions.
        </p>
      </section>

      <section id="changes" className="km-legal-section">
        <h2 className="km-legal-h2">13. Changes to Terms</h2>
        <p className="km-legal-p">
          We reserve the right to modify these Terms of Service at any time. Continued use of the platform following published modifications constitutes acceptance of the revised Terms.
        </p>
      </section>

      <section id="contact" className="km-legal-section">
        <h2 className="km-legal-h2">14. Contact Support</h2>
        <p className="km-legal-p">
          For legal inquiries or account support, please visit our <a href="/contact" style={{ color: 'var(--km-green)', fontWeight: 700 }}>Contact Page</a>.
        </p>
      </section>
    </LegalPageLayout>
  );
}
