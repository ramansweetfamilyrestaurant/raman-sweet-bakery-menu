import React, { useEffect, useState } from 'react';
import LegalPageLayout, { useMerchantLegalInfo } from './LegalPageLayout';

export default function RefundPolicy({ onOpenLogin, onStartTrial }) {
  const { merchantInfo, loadingMerchant, merchantError, hasSlug } = useMerchantLegalInfo('Refund & Cancellation Policy');
  const [trialDays, setTrialDays] = useState(16);
  const [supportEmail, setSupportEmail] = useState('support@touchqr.in');

  useEffect(() => {
    if (!hasSlug && !merchantInfo) {
      document.title = 'TouchQR - Refund & Cancellation Policy';
    }
    window.scrollTo(0, 0);
    if (hasSlug) return;
    fetch('/api/settings')
      .then(res => res.json())
      .then(data => {
        const td = parseInt(data?.default_trial_days, 10);
        if (Number.isFinite(td) && td > 0) setTrialDays(td);
        if (data?.support_email && String(data.support_email).includes('@')) {
          setSupportEmail(String(data.support_email).trim());
        }
      })
      .catch(() => { });
  }, [hasSlug, merchantInfo]);

  if (hasSlug && (loadingMerchant || merchantError)) {
    return (
      <LegalPageLayout
        title="Refund & Cancellation Policy"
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
      { id: 'order-cancellation', title: 'Order Cancellation Policy' },
      { id: 'refund-eligibility', title: 'Refund Eligibility' },
      { id: 'refund-timeline', title: 'Refund Timeline & Mode' },
      { id: 'non-refundable', title: 'Non-Refundable Cases' },
      { id: 'merchant-contact', title: 'Merchant Support Contact' }
    ];
    return (
      <LegalPageLayout
        title="Refund & Cancellation Policy"
        categoryBadge="ORDER REFUND POLICY"
        lastUpdated="December 2026"
        tocItems={merchantToc}
        onOpenLogin={onOpenLogin}
        onStartTrial={onStartTrial}
        merchantInfo={merchantInfo}
      >
        <section id="order-cancellation" className="km-legal-section">
          <h2 className="km-legal-h2">1. Order Cancellation Policy</h2>
          <p className="km-legal-p">
            Orders placed with <strong>{bizName}</strong> can only be cancelled before kitchen preparation begins. Once items are accepted and marked for preparation, cancellation is subject to kitchen discretion.
          </p>
        </section>
        <section id="refund-eligibility" className="km-legal-section">
          <h2 className="km-legal-h2">2. Refund Eligibility</h2>
          <p className="km-legal-p">
            Full or partial refunds are issued by <strong>{bizName}</strong> in the following cases:
          </p>
          <ul className="km-legal-ul">
            <li>Ordered item is out of stock or unavailable after online payment.</li>
            <li>Order is cancelled by the merchant or show/service is cancelled.</li>
            <li>Duplicate payment was debited due to a payment gateway or network issue.</li>
            <li>Wrong or missing items reported immediately upon delivery at your seat, table, or room.</li>
          </ul>
        </section>
        <section id="refund-timeline" className="km-legal-section">
          <h2 className="km-legal-h2">3. Refund Timeline &amp; Mode</h2>
          <p className="km-legal-p">
            Approved refunds for prepaid online payments (PhonePe / UPI / Card) are processed back to the <strong>original payment method</strong> within <strong>5–7 business days</strong>, subject to your bank or UPI provider’s settlement timeline.
          </p>
        </section>
        <section id="non-refundable" className="km-legal-section">
          <h2 className="km-legal-h2">4. Non-Refundable Cases</h2>
          <p className="km-legal-p">
            Orders already prepared and delivered to the verified seat/table/room, or where the customer is unavailable at the delivery location during service, are generally non-refundable.
          </p>
        </section>
        <section id="merchant-contact" className="km-legal-section">
          <h2 className="km-legal-h2">5. Merchant Support Contact</h2>
          <p className="km-legal-p">
            For any order cancellation or refund queries, please contact <strong>{bizName}</strong> directly
            {merchantInfo.phone ? ` at ${merchantInfo.phone}` : ''}
            {merchantInfo.address ? ` (${merchantInfo.address})` : ''}.
          </p>
        </section>
      </LegalPageLayout>
    );
  }

  const tocItems = [
    { id: 'free-trial', title: `${trialDays}-Day Free Trial Policy` },
    { id: 'subscription-billing', title: 'Subscription Billing Cycle' },
    { id: 'cancellation', title: 'Account Cancellation Requests' },
    { id: 'refund-eligibility', title: 'Refund Eligibility' },
    { id: 'non-refundable', title: 'Non-Refundable Circumstances' },
    { id: 'duplicate-charges', title: 'Duplicate Charges & Billing Errors' },
    { id: 'gateway-issues', title: 'Payment Gateway Failures' },
    { id: 'request-process', title: 'How to Submit a Refund Request' },
    { id: 'contact', title: 'Support Contact' }
  ];

  return (
    <LegalPageLayout
      title="Refund & Cancellation Policy"
      categoryBadge="BILLING POLICY"
      lastUpdated="August 10, 2026"
      tocItems={tocItems}
      onOpenLogin={onOpenLogin}
      onStartTrial={onStartTrial}
    >
      <section id="free-trial" className="km-legal-section">
        <h2 className="km-legal-h2">1. {trialDays}-Day Free Trial Policy</h2>
        <p className="km-legal-p">
          TouchQR provides a <strong>{trialDays}-Day Free Trial</strong> for monthly plan accounts with ₹0 subscription plan charges during the trial window. Monthly signup authorizes a recurring UPI/Card AutoPay mandate for post-trial billing (a standard refundable verification micro-charge may apply per payment gateway rules). You can cancel anytime from your dashboard before the trial expires with zero subscription fee billed. Direct annual (yearly) plans are prepaid one-time purchases (2 months free, no free trial and no auto-debit).
        </p>
      </section>

      <section id="subscription-billing" className="km-legal-section">
        <h2 className="km-legal-h2">2. Subscription Billing Cycle</h2>
        <p className="km-legal-p">
          TouchQR monthly subscriptions (Basic, Pro, Enterprise) operate on a recurring monthly AutoPay cycle via Cashfree Payments / UPI mandates. Annual (yearly) plans are billed as a one-time upfront payment for 365 days with no automatic renewal debit.
        </p>
      </section>

      <section id="cancellation" className="km-legal-section">
        <h2 className="km-legal-h2">3. Account Cancellation Requests</h2>
        <p className="km-legal-p">
          Restaurant owners may cancel their recurring SaaS subscription at any time from the owner billing dashboard or by submitting a cancellation request to customer support. Upon cancellation, your account will remain accessible until the conclusion of the current paid billing period.
        </p>
      </section>

      <section id="refund-eligibility" className="km-legal-section">
        <h2 className="km-legal-h2">4. Refund Eligibility</h2>
        <p className="km-legal-p">
          Because TouchQR offers an unrestricted {trialDays}-day free trial, subscription payments are generally non-refundable once a billing cycle commences. However, refund requests are evaluated fairly on a case-by-case basis under the following eligible circumstances:
        </p>
        <ul className="km-legal-list">
          <li>Duplicate billing or technical system overcharges resulting from payment gateway errors.</li>
          <li>Inability to access core software services caused by verified server downtime exceeding 72 consecutive hours.</li>
          <li>Unauthorized payment transactions reported within 7 days of the billing statement date.</li>
        </ul>
      </section>

      <section id="non-refundable" className="km-legal-section">
        <h2 className="km-legal-h2">5. Non-Refundable Circumstances</h2>
        <p className="km-legal-p">Refunds will not be issued for:</p>
        <ul className="km-legal-list">
          <li>Partial month usage following voluntary account cancellation.</li>
          <li>Lack of merchant hardware compatibility (e.g., non-standard printer models).</li>
          <li>Accounts suspended due to violations of our Acceptable Use Policy.</li>
        </ul>
      </section>

      <section id="duplicate-charges" className="km-legal-section">
        <h2 className="km-legal-h2">6. Duplicate Charges & Billing Errors</h2>
        <p className="km-legal-p">
          If you believe your bank account or UPI handle was charged multiple times for a single subscription period, notify support immediately with payment transaction reference numbers. Verified duplicate charges are refunded in full back to the original payment source within 5 to 7 business days.
        </p>
      </section>

      <section id="gateway-issues" className="km-legal-section">
        <h2 className="km-legal-h2">7. Payment Gateway Failures</h2>
        <p className="km-legal-p">
          Payments that fail or remain pending at the banking gateway level will auto-reverse according to your bank's standard processing timeframe (typically 24 to 48 hours).
        </p>
      </section>

      <section id="request-process" className="km-legal-section">
        <h2 className="km-legal-h2">8. How to Submit a Refund Request</h2>
        <p className="km-legal-p">To request a billing review or refund:</p>
        <ol className="km-legal-list">
          <li>Gather your registered business username, registered phone number, and payment ID.</li>
          <li>Submit a request through our official <a href="/contact" style={{ color: 'var(--km-green)', fontWeight: 700 }}>Contact Page</a>.</li>
          <li>Our billing team will inspect transaction logs and respond within 24 to 48 business hours.</li>
        </ol>
      </section>

      <section id="contact" className="km-legal-section">
        <h2 className="km-legal-h2">9. Support Contact</h2>
        <p className="km-legal-p">
          For any billing, cancellation, or refund assistance regarding TouchQR (owned and operated by <strong>Raman Kumar</strong>), please email us at{' '}
          <a href={`mailto:${supportEmail}`} style={{ color: 'var(--km-green)', fontWeight: 700 }}>{supportEmail}</a>{' '}
          or reach out via the <a href="/contact" style={{ color: 'var(--km-green)', fontWeight: 700 }}>TouchQR Support Center</a>.
        </p>
      </section>
    </LegalPageLayout>
  );
}
