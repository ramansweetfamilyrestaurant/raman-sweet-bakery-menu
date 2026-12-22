import React, { useEffect } from 'react';
import LegalPageLayout, { useMerchantLegalInfo } from './LegalPageLayout';

export default function PrivacyPolicy({ onOpenLogin, onStartTrial }) {
  const { merchantInfo, loadingMerchant, merchantError, hasSlug } = useMerchantLegalInfo('Privacy Policy');

  useEffect(() => {
    if (!hasSlug && !merchantInfo) {
      document.title = 'TouchQR - Privacy Policy';
    }
    window.scrollTo(0, 0);
  }, [hasSlug, merchantInfo]);

  if (hasSlug && (loadingMerchant || merchantError)) {
    return (
      <LegalPageLayout
        title="Privacy Policy"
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
      { id: 'intro', title: 'Introduction' },
      { id: 'info-collected', title: 'Information Collected' },
      { id: 'payments', title: 'Online Payment Security' },
      { id: 'data-use', title: 'How We Use Your Data' },
      { id: 'merchant-contact', title: 'Grievance & Contact' }
    ];
    return (
      <LegalPageLayout
        title="Privacy Policy"
        categoryBadge="CUSTOMER PRIVACY POLICY"
        lastUpdated="December 2026"
        tocItems={merchantToc}
        onOpenLogin={onOpenLogin}
        onStartTrial={onStartTrial}
        merchantInfo={merchantInfo}
      >
        <section id="intro" className="km-legal-section">
          <h2 className="km-legal-h2">1. Introduction</h2>
          <p className="km-legal-p">
            This Privacy Policy explains how <strong>{bizName}</strong> collects, uses, and protects your personal information when you browse our digital menu and place orders via our ordering portal.
          </p>
        </section>
        <section id="info-collected" className="km-legal-section">
          <h2 className="km-legal-h2">2. Information Collected</h2>
          <ul className="km-legal-ul">
            <li><strong>Order &amp; Contact Details:</strong> Name, optional mobile number, and seat/table/room identifier needed to deliver your order accurately.</li>
            <li><strong>Order History:</strong> Items ordered, special preparation notes, and 4-digit delivery verification PIN.</li>
          </ul>
        </section>
        <section id="payments" className="km-legal-section">
          <h2 className="km-legal-h2">3. Online Payment Security</h2>
          <p className="km-legal-p">
            Online payments are processed securely through RBI-authorized payment gateways (such as PhonePe Payment Gateway). <strong>{bizName}</strong> does not store your UPI PIN, card CVV, or banking passwords.
          </p>
        </section>
        <section id="data-use" className="km-legal-section">
          <h2 className="km-legal-h2">4. How We Use Your Data</h2>
          <p className="km-legal-p">
            Your details are used strictly to prepare and deliver your order, provide live order status updates, process refunds when applicable, and comply with applicable Indian tax and DPDP Act, 2023 requirements.
          </p>
        </section>
        <section id="merchant-contact" className="km-legal-section">
          <h2 className="km-legal-h2">5. Grievance &amp; Contact</h2>
          <p className="km-legal-p">
            For any privacy or data requests, please contact <strong>{bizName}</strong>
            {merchantInfo.phone ? ` at ${merchantInfo.phone}` : ''}
            {merchantInfo.address ? ` (${merchantInfo.address})` : ''}.
          </p>
        </section>
      </LegalPageLayout>
    );
  }

  const tocItems = [
    { id: 'intro', title: 'Introduction' },
    { id: 'info-collected', title: 'Information We Collect' },
    { id: 'owner-account', title: 'Restaurant / Owner Account Information' },
    { id: 'customer-data', title: 'Customer & Restaurant Order Data' },
    { id: 'technical-info', title: 'Device and Technical Information' },
    { id: 'how-we-use', title: 'How We Use Information' },
    { id: 'payment-info', title: 'Payment & Subscription Billing' },
    { id: 'cookies', title: 'Cookies & Local Storage' },
    { id: 'data-sharing', title: 'Data Sharing & Third Parties' },
    { id: 'security', title: 'Data Security' },
    { id: 'retention', title: 'Data Retention' },
    { id: 'dpdp-compliance', title: 'DPDP Act, 2023 Compliance (India)' },
    { id: 'rights', title: 'User Rights & Account Deletion' },
    { id: 'children', title: "Children's Privacy" },
    { id: 'changes', title: 'Changes to This Policy' },
    { id: 'contact', title: 'Contact Us & Grievance Redressal' }
  ];

  return (
    <LegalPageLayout
      title="Privacy Policy"
      categoryBadge="LEGAL DOCUMENT"
      lastUpdated="August 10, 2026"
      tocItems={tocItems}
      onOpenLogin={onOpenLogin}
      onStartTrial={onStartTrial}
    >
      <section id="intro" className="km-legal-section">
        <h2 className="km-legal-h2">1. Introduction</h2>
        <p className="km-legal-p">
          Welcome to <strong>TouchQR</strong> ("we", "us", "our", or "TouchQR SaaS"). TouchQR provides digital QR menus, direct table ordering systems, live Kitchen Order Ticket (KOT) management, and restaurant growth software tailored for Indian restaurant owners, cafes, food courts, and sweet shops.
        </p>
        <p className="km-legal-p">
          This Privacy Policy explains how we collect, use, store, process, and protect your information when you access or use the TouchQR platform, website, owner admin dashboard, or digital QR menu customer interface.
        </p>
      </section>

      <section id="info-collected" className="km-legal-section">
        <h2 className="km-legal-h2">2. Information We Collect</h2>
        <p className="km-legal-p">
          We collect information directly provided by business owners during account setup, as well as data generated when customers browse digital menus or place orders.
        </p>
      </section>

      <section id="owner-account" className="km-legal-section">
        <h2 className="km-legal-h2">3. Business & Owner Account Information</h2>
        <p className="km-legal-p">
          When a business owner registers for a TouchQR account or starts a free trial, we collect:
        </p>
        <ul className="km-legal-list">
          <li>Business profile name, owner username, and contact phone number.</li>
          <li>Account authentication credentials (passwords stored via secure salted hashing).</li>
          <li>Menu and catalog data including categories, item names, pricing, portions, and photographs.</li>
          <li>UPI payment details or Cashfree subscription identifiers for automated billing.</li>
        </ul>
      </section>

      <section id="customer-data" className="km-legal-section">
        <h2 className="km-legal-h2">4. Customer & Business Order Data</h2>
        <p className="km-legal-p">
          When customers scan a QR code to browse menus or place direct orders:
        </p>
        <ul className="km-legal-list">
          <li>Order details such as items selected, portion choices, room, seat, or table numbers, and fulfillment instructions.</li>
          <li>Customer phone numbers or WhatsApp contact details if optionally entered for order notifications.</li>
          <li>Customer star ratings submitted via the Smart Review Prompter tool.</li>
        </ul>
        <div className="km-legal-callout">
          <strong>Notice for Customers:</strong> TouchQR acts as a data processor on behalf of the respective business owner. Individual businesses manage their own customer interactions.
        </div>
      </section>

      <section id="technical-info" className="km-legal-section">
        <h2 className="km-legal-h2">5. Device and Technical Information</h2>
        <p className="km-legal-p">
          We automatically collect technical telemetry required to maintain high menu load speed (sub-0.3 second target):
        </p>
        <ul className="km-legal-list">
          <li>Browser type, device operating system, IP address, and network request timestamps.</li>
          <li>Thermal printer connection protocols (Bluetooth / USB printer statuses).</li>
        </ul>
      </section>

      <section id="how-we-use" className="km-legal-section">
        <h2 className="km-legal-h2">6. How We Use Information</h2>
        <p className="km-legal-p">We use collected data strictly to:</p>
        <ul className="km-legal-list">
          <li>Render high-speed digital menus and route order tickets to fulfillment displays in real time.</li>
          <li>Process monthly or annual SaaS subscription plan renewals.</li>
          <li>Generate sales analytics, item popularity insights, and revenue reports for business owners.</li>
          <li>Provide customer support, real-time order status notifications, and technical troubleshooting.</li>
        </ul>
      </section>

      <section id="payment-info" className="km-legal-section">
        <h2 className="km-legal-h2">7. Payment & Subscription Billing</h2>
        <p className="km-legal-p">
          Subscription billing is processed via PCI-DSS compliant third-party payment gateways (such as Cashfree Payments). TouchQR does not store raw credit card numbers or banking PINs on its primary database servers.
        </p>
      </section>

      <section id="cookies" className="km-legal-section">
        <h2 className="km-legal-h2">8. Cookies & Local Storage</h2>
        <p className="km-legal-p">
          We use browser LocalStorage and essential session storage to maintain fast 0ms admin dashboard state hydration and customer cart states across page refreshes.
        </p>
      </section>

      <section id="data-sharing" className="km-legal-section">
        <h2 className="km-legal-h2">9. Data Sharing & Third Parties</h2>
        <p className="km-legal-p">
          We do not sell, rent, or trade restaurant owner data or customer records to third-party ad networks. Data is shared only with verified service providers strictly necessary to operate the service (e.g., payment gateways, SMS/WhatsApp gateways, Cloudflare R2 image storage).
        </p>
      </section>

      <section id="security" className="km-legal-section">
        <h2 className="km-legal-h2">10. Data Security</h2>
        <p className="km-legal-p">
          TouchQR implements technical and organizational safeguards including HTTPS encrypted transmission, database password hashing, and tenant-level access isolation to protect data against unauthorized access.
        </p>
      </section>

      <section id="retention" className="km-legal-section">
        <h2 className="km-legal-h2">11. Data Retention</h2>
        <p className="km-legal-p">
          Restaurant menu data, order history, and account records are retained while the restaurant's subscription remains active or as required by applicable tax and commercial laws in India.
        </p>
      </section>

      <section id="dpdp-compliance" className="km-legal-section">
        <h2 className="km-legal-h2">12. Compliance with Digital Personal Data Protection Act, 2023 (DPDP Act, India)</h2>
        <p className="km-legal-p">
          TouchQR strictly complies with India's <strong>Digital Personal Data Protection Act, 2023 (DPDPA 2023)</strong> and statutory rules promulgated by the Ministry of Electronics and Information Technology (MeitY). Under the provisions of the Act:
        </p>
        <ul className="km-legal-list">
          <li>
            <strong>Data Fiduciary vs. Data Processor Roles:</strong> The onboarded business entity (restaurant, hotel, cinema, or cafe) acts as the primary <em>Data Fiduciary</em> determining the purpose of collecting customer orders. TouchQR operates strictly as a compliant <em>Data Processor</em> providing cloud hosting, QR table/room routing, and Kitchen Display Systems (KDS) on behalf of the business.
          </li>
          <li>
            <strong>Principle of Data Minimization:</strong> We only collect the minimal personal information essential for lawful order fulfillment (such as physical space identifier, item selection, and optional customer contact for order receipt status).
          </li>
          <li>
            <strong>Purpose Limitation & Zero Data Selling:</strong> Customer data is processed solely to fulfill orders and is NEVER sold, rented, leased, or monetized for third-party targeted advertisements, cross-site tracking, or behavioral profiling.
          </li>
          <li>
            <strong>Statutory Data Principal Rights:</strong> Customers and business owners have statutory rights under the DPDP Act, including the right to access summary data, request correction of inaccurate records, and seek erasure/deletion of their personal identifiers upon completion of commercial fulfillment, subject to statutory tax and financial compliance requirements.
          </li>
          <li>
            <strong>Automated Data Storage Limitation:</strong> TouchQR enforces configurable data retention lifecycles (such as 30, 90, or 365 days) with automated background compaction and purging of obsolete raw transactional records.
          </li>
        </ul>
      </section>

      <section id="rights" className="km-legal-section">
        <h2 className="km-legal-h2">13. User Rights & Account Deletion</h2>
        <p className="km-legal-p">
          Restaurant owners may access, update, or export their menu data directly from the owner admin panel. To request complete account or data deletion, owners can contact our support team.
        </p>
      </section>

      <section id="children" className="km-legal-section">
        <h2 className="km-legal-h2">14. Children's Privacy</h2>
        <p className="km-legal-p">
          TouchQR is a commercial B2B SaaS software platform intended for commercial use by business entities and adult individuals. We do not knowingly collect personal data from minors under the age of 18.
        </p>
      </section>

      <section id="changes" className="km-legal-section">
        <h2 className="km-legal-h2">15. Changes to This Policy</h2>
        <p className="km-legal-p">
          We may update this Privacy Policy periodically. Significant updates will be communicated via notice on our website or within the owner dashboard prior to taking effect.
        </p>
      </section>

      <section id="contact" className="km-legal-section">
        <h2 className="km-legal-h2">16. Contact Us & Grievance Redressal</h2>
        <p className="km-legal-p">
          In accordance with the Digital Personal Data Protection Act, 2023 (DPDPA), TouchQR has established a dedicated Grievance Redressal mechanism for all data privacy inquiries, complaints, and statutory data principal requests.
        </p>
        <p className="km-legal-p">
          <strong>Grievance Redressal Officer:</strong> TouchQR Compliance Desk<br />
          Email: <a href="mailto:grievance@touchqr.in" style={{ color: 'var(--km-green)', fontWeight: 700 }}>grievance@touchqr.in</a> or <a href="mailto:support@touchqr.in" style={{ color: 'var(--km-green)', fontWeight: 700 }}>support@touchqr.in</a><br />
          Direct Helpdesk: <a href="/contact" style={{ color: 'var(--km-green)', fontWeight: 700 }}>Support Contact Page</a>
        </p>
      </section>
    </LegalPageLayout>
  );
}
