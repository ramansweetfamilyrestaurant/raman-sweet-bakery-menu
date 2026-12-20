// Lightweight zero-dependency Email Service via Resend HTTP API (Node 20 native fetch)
// Configure in .env:
//   RESEND_API_KEY=re_xxxxxxxxx
//   EMAIL_FROM=TouchQR <billing@touchqr.in>   (optional; defaults below)
//   APP_BASE_URL=https://touchqr.in           (optional; defaults below)

const DEFAULT_FROM = 'TouchQR <billing@touchqr.in>';
const DEFAULT_APP_URL = 'https://touchqr.in';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSubject(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

export function isEmailConfigured() {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

export async function sendEmail({ to, subject, html, fromOverride, replyTo }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const recipient = String(to || '').trim();
  if (!apiKey) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY_NOT_CONFIGURED' };
  }
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, skipped: true, reason: 'INVALID_RECIPIENT' };
  }

  const from = String(fromOverride || process.env.EMAIL_FROM || DEFAULT_FROM).trim();
  const resolvedReplyTo = String(replyTo || process.env.EMAIL_REPLY_TO || '').trim();
  const cleanSubject = sanitizeSubject(subject);
  try {
    const payload = { from, to: [recipient], subject: cleanSubject, html };
    if (resolvedReplyTo && resolvedReplyTo.includes('@')) payload.reply_to = resolvedReplyTo;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn('[EMAIL] Resend rejected email:', res.status, data?.message || data);
      return { sent: false, status: res.status, error: data?.message || 'EMAIL_SEND_FAILED' };
    }
    return { sent: true, id: data?.id || null };
  } catch (err) {
    console.warn('[EMAIL] Send failed:', err?.message || err);
    return { sent: false, error: err?.message || 'EMAIL_NETWORK_ERROR' };
  }
}

export async function sendPaymentSuccessEmail({
  to,
  businessName,
  planName,
  amount,
  paymentId,
  nextBillingDate,
  invoiceNumber = '',
  receiptNumber = '',
  gstAmount = 0
}) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const numAmount = Number(amount || 0);
  const safeAmount = escapeHtml(numAmount.toFixed(2));
  const safePayId = escapeHtml(paymentId || '-');
  const safeInv = invoiceNumber ? escapeHtml(invoiceNumber) : '';
  const safeRcp = receiptNumber ? escapeHtml(receiptNumber) : '';
  const gstNum = Number(gstAmount || 0);
  const safeNextDate = nextBillingDate
    ? escapeHtml(new Date(nextBillingDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))
    : '';
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = `${escapeHtml(appUrl)}/admin?tab=billing`;

  return sendEmail({
    to,
    subject: `Payment Receipt: ₹${numAmount.toFixed(2)} — TouchQR ${planName || 'TouchQR'}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #A7F3D0; margin-top: 2px;">Subscription Payment Receipt &amp; Invoice</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>We received your subscription payment of <strong>₹${safeAmount}</strong> for <strong>${safePlan}</strong>. Your invoice and payment receipt have been generated.</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 14px; font-size: 13px; margin: 16px 0;">
            <div><strong>Plan:</strong> ${safePlan}</div>
            ${safeInv ? `<div><strong>Invoice No:</strong> ${safeInv}</div>` : ''}
            ${safeRcp ? `<div><strong>Receipt No:</strong> ${safeRcp}</div>` : ''}
            ${gstNum > 0 ? `<div><strong>GST Included:</strong> ₹${escapeHtml(gstNum.toFixed(2))}</div>` : ''}
            <div><strong>Total Amount Paid:</strong> ₹${safeAmount}</div>
            <div><strong>Payment Ref:</strong> ${safePayId}</div>
            ${safeNextDate ? `<div><strong>Valid Until / Next Renewal:</strong> ${safeNextDate}</div>` : ''}
          </div>
          <p>You can view and print your invoice &amp; payment receipt anytime from your Admin Dashboard:</p>
          <a href="${billingUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">View Invoice &amp; Receipt →</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">TouchQR • Need help? Reply to this email or contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendPaymentFailedEmail({ to, businessName, planName, amount }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const safeAmount = escapeHtml(Number(amount || 0).toFixed(2));
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = `${escapeHtml(appUrl)}/admin?tab=billing`;

  return sendEmail({
    to,
    subject: `Action Needed: TouchQR ${planName || 'TouchQR'} Payment Failed`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #7F1D1D; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #FECACA; margin-top: 2px;">Subscription Payment Alert</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>Your automatic payment of <strong>₹${safeAmount}</strong> for <strong>${safePlan}</strong> could not be completed.</p>
          <p>Please update your AutoPay mandate or renew manually to keep your QR menus, orders, KDS, and staff apps active without interruption.</p>
          <a href="${billingUrl}" style="display: inline-block; background: #DC2626; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">Update Payment Method →</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Need help? Contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendWelcomeEmail({ to, businessName, slug, trialDays }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safeSlug = encodeURIComponent(String(slug || '').trim());
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const menuUrl = safeSlug ? `${appUrl}/${safeSlug}` : appUrl;
  const adminUrl = safeSlug ? `${appUrl}/${safeSlug}/admin/login` : `${appUrl}/admin`;
  const daysNum = Number(trialDays) > 0 ? Math.trunc(Number(trialDays)) : 0;

  return sendEmail({
    to,
    fromOverride: process.env.EMAIL_FROM_WELCOME || 'TouchQR <welcome@touchqr.in>',
    subject: `Welcome to TouchQR, ${businessName || 'Partner'}! 🎉`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #A7F3D0; margin-top: 2px;">Welcome Aboard — 0% Commission QR Platform</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>Your TouchQR account is live${daysNum ? ` with your <strong>${daysNum}-day free trial</strong>` : ''}!</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 14px; font-size: 13px; margin: 16px 0;">
            <div style="margin-bottom: 6px;"><strong>Digital Menu URL:</strong> <a href="${escapeHtml(menuUrl)}" style="color: #059669;">${escapeHtml(menuUrl)}</a></div>
            <div><strong>Admin Dashboard:</strong> <a href="${escapeHtml(adminUrl)}" style="color: #059669;">${escapeHtml(adminUrl)}</a></div>
          </div>
          <p style="margin-bottom: 6px;"><strong>Quick 3-Step Start:</strong></p>
          <ol style="margin: 0 0 16px 18px; padding: 0; font-size: 13px; color: #334155;">
            <li>Add your categories, items, and prices (use <strong>Auto Hindi</strong> for free bilingual menus).</li>
            <li>Download &amp; print your Table / Room / Seat QR standees.</li>
            <li>Open Orders &amp; KDS (and Waiter/Staff App if included in your plan).</li>
          </ol>
          <a href="${escapeHtml(adminUrl)}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">Open Admin Dashboard →</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Questions? Contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendTrialReminderEmail({ to, businessName, slug, daysRemaining, planName }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const isExpired = Number(daysRemaining) <= 0;
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = escapeHtml(slug ? `${appUrl}/${encodeURIComponent(slug)}/admin?tab=billing` : `${appUrl}/billing`);

  const subject = isExpired
    ? `Trial Ended: Renew ${planName || 'TouchQR'} to Unlock Your TouchQR Menu`
    : `Reminder: Your TouchQR Free Trial Ends Tomorrow`;

  const headerBg = isExpired ? '#7F1D1D' : '#92400E';
  const headerSub = isExpired ? 'Free Trial Expired' : 'Trial Ending Soon';
  const leadText = isExpired
    ? `Your free trial for <strong>${safeBiz}</strong> has ended. Your menu dishes, tables, QR codes, and past orders are completely safe — renew below to unlock your dashboard and live orders.`
    : `Your free trial for <strong>${safeBiz}</strong> ends tomorrow. Authorize UPI AutoPay now to keep your QR menus, live orders, and KDS running without interruption.`;

  return sendEmail({
    to,
    subject,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: ${headerBg}; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #FEF3C7; margin-top: 2px;">${headerSub}</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>${leadText}</p>
          <a href="${billingUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 11px 20px; border-radius: 8px; margin-top: 8px;">${isExpired ? 'Renew Plan & Unlock →' : 'Authorize AutoPay & Continue →'}</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Need help? Reply to this email or contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendUpcomingRenewalReminderEmail({ to, businessName, slug, daysRemaining, planName, renewalAmount, renewalDate, isOneTime = false, billingCycle = 'monthly' }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const isYearly = String(billingCycle || '').toLowerCase() === 'yearly';
  const safeAmt = Number(renewalAmount || 0) > 0
    ? `₹${escapeHtml(Number(renewalAmount).toFixed(2))}${isYearly ? '/year' : '/month'}`
    : '';
  const safeDate = renewalDate
    ? escapeHtml(new Date(renewalDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))
    : 'soon';
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = escapeHtml(slug ? `${appUrl}/${encodeURIComponent(slug)}/admin?tab=billing` : `${appUrl}/billing`);
  const daysNum = Math.max(1, Number(daysRemaining || 1));

  return sendEmail({
    to,
    subject: isOneTime
      ? `Plan Expiry Reminder: ${planName || 'TouchQR'} expires in ${daysNum} day(s)`
      : `Upcoming Renewal: ${planName || 'TouchQR'} renews in ${daysNum} day(s)`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #A7F3D0; margin-top: 2px;">${isOneTime ? 'One-Time Plan Expiry Reminder' : 'Upcoming Subscription Renewal'}</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>${isOneTime
            ? `Your one-time <strong>${safePlan}</strong> plan expires on <strong>${safeDate}</strong> (no auto-debit will happen). Renew manually anytime${safeAmt ? ` for <strong>${safeAmt}</strong>` : ''} to keep your QR menus and orders running.`
            : `Your <strong>${safePlan}</strong> subscription is scheduled to renew on <strong>${safeDate}</strong>${safeAmt ? ` for <strong>${safeAmt}</strong>` : ''}.`}</p>
          <a href="${billingUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 11px 20px; border-radius: 8px; margin-top: 8px;">${isOneTime ? 'Renew Plan Now →' : 'Manage Billing &amp; Plan →'}</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Need help? Contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendSubscriptionCancelledEmail({ to, businessName, planName, accessUntil }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const safeDate = accessUntil
    ? escapeHtml(new Date(accessUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))
    : '';
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = `${escapeHtml(appUrl)}/admin?tab=billing`;

  return sendEmail({
    to,
    subject: `Subscription Cancelled — TouchQR ${planName || 'TouchQR'}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #1E293B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #CBD5E1; margin-top: 2px;">Subscription Cancellation Confirmation</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>Your automatic renewal for <strong>${safePlan}</strong> has been cancelled as requested.</p>
          ${safeDate ? `<p>Your access remains active until <strong>${safeDate}</strong>. No further automatic charges will be made.</p>` : '<p>No further automatic charges will be made.</p>'}
          <p>You can reactivate your plan anytime from your Billing dashboard:</p>
          <a href="${billingUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">Reactivate Plan →</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Need help? Contact support@touchqr.in</p>
        </div>
      </div>
    `
  });
}

export async function sendSupportReplyEmail({ to, businessName, ticketRef, ticketSubject, replyText }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safeRef = escapeHtml(ticketRef || 'Support');
  const safeSubj = escapeHtml(ticketSubject || 'Your Support Ticket');
  const safeReply = escapeHtml(String(replyText || '').slice(0, 2000)).replace(/\n/g, '<br/>');
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const supportUrl = `${escapeHtml(appUrl)}/admin?tab=support`;

  return sendEmail({
    to,
    fromOverride: process.env.EMAIL_FROM_SUPPORT || 'TouchQR Support <support@touchqr.in>',
    subject: `Reply on [${ticketRef || 'Support'}] ${ticketSubject || 'Your Support Ticket'}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #0F172A; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span> Support</strong>
          <div style="font-size: 12px; color: #94A3B8; margin-top: 2px;">Ticket ${safeRef}</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>Our team replied to your ticket <strong>${safeSubj}</strong>:</p>
          <div style="background: #F8FAFC; border-left: 4px solid #059669; border-radius: 6px; padding: 12px 14px; font-size: 13px; margin: 14px 0; color: #1E293B;">
            ${safeReply}
          </div>
          <a href="${supportUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">View Ticket &amp; Reply →</a>
        </div>
      </div>
    `
  });
}

export async function sendTestEmail({ to }) {
  return sendEmail({
    to,
    subject: 'TouchQR Email Test — Setup Verified ✅',
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #0F172A;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 16px 20px; border-radius: 10px 10px 0 0;">
          <strong>Touch<span style="color: #FBBF24;">QR</span></strong> — Email Test
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 20px; border-radius: 0 0 10px 10px;">
          <p style="margin-top: 0;">✅ Your Resend email configuration is working properly!</p>
          <p style="font-size: 12px; color: #64748B;">Sent at: ${escapeHtml(new Date().toISOString())}</p>
        </div>
      </div>
    `
  });
}

function getSuperAdminAlertRecipient() {
  return String(process.env.SUPERADMIN_ALERT_EMAIL || process.env.EMAIL_REPLY_TO || '').trim();
}

export async function sendNewSignupAlertEmail({ businessName, slug, ownerEmail, phone, planTier }) {
  const to = getSuperAdminAlertRecipient();
  if (!to) return { sent: false, skipped: true, reason: 'SUPERADMIN_ALERT_EMAIL_NOT_CONFIGURED' };
  const safeBiz = escapeHtml(businessName || slug || 'New Business');
  const safeSlug = escapeHtml(slug || '-');
  const safeEmail = escapeHtml(ownerEmail || '-');
  const safePhone = escapeHtml(phone || '-');
  const safePlan = escapeHtml(String(planTier || 'pro').toUpperCase());
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');

  return sendEmail({
    to,
    subject: `New Signup: ${businessName || slug} (${String(planTier || 'pro').toUpperCase()})`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 540px; margin: 0 auto; color: #0F172A;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 16px 20px; border-radius: 10px 10px 0 0;">
          <strong>Touch<span style="color: #FBBF24;">QR</span></strong> — New Business Signup
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 20px; border-radius: 0 0 10px 10px; font-size: 13px;">
          <div><strong>Business:</strong> ${safeBiz}</div>
          <div><strong>Slug:</strong> ${safeSlug}</div>
          <div><strong>Plan:</strong> ${safePlan}</div>
          <div><strong>Owner Email:</strong> ${safeEmail}</div>
          <div><strong>Phone:</strong> ${safePhone}</div>
          <div style="margin-top: 14px;">
            <a href="${escapeHtml(appUrl)}/super-admin" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 8px 14px; border-radius: 8px;">Open Super Admin →</a>
          </div>
        </div>
      </div>
    `
  });
}

export async function sendNewTicketAlertEmail({ businessName, ticketRef, subject, message, priority }) {
  const to = getSuperAdminAlertRecipient();
  if (!to) return { sent: false, skipped: true, reason: 'SUPERADMIN_ALERT_EMAIL_NOT_CONFIGURED' };
  const safeBiz = escapeHtml(businessName || 'Tenant');
  const safeRef = escapeHtml(ticketRef || '-');
  const safeSubj = escapeHtml(subject || 'Support Ticket');
  const safeMsg = escapeHtml(String(message || '').slice(0, 1500)).replace(/\n/g, '<br/>');
  const safePriority = escapeHtml(String(priority || 'normal').toUpperCase());
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');

  return sendEmail({
    to,
    fromOverride: process.env.EMAIL_FROM_SUPPORT || 'TouchQR Support <support@touchqr.in>',
    subject: `[${ticketRef || 'TICKET'}] ${subject || 'New Support Request'} — ${businessName || 'Tenant'}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 540px; margin: 0 auto; color: #0F172A;">
        <div style="background: #0F172A; color: #FFFFFF; padding: 16px 20px; border-radius: 10px 10px 0 0;">
          <strong>Touch<span style="color: #FBBF24;">QR</span></strong> — New Support Ticket
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 20px; border-radius: 0 0 10px 10px; font-size: 13px;">
          <div><strong>From:</strong> ${safeBiz}</div>
          <div><strong>Ticket:</strong> ${safeRef} (${safePriority})</div>
          <div><strong>Subject:</strong> ${safeSubj}</div>
          <div style="background: #F8FAFC; border-left: 4px solid #F59E0B; border-radius: 6px; padding: 10px 12px; margin: 12px 0;">${safeMsg}</div>
          <a href="${escapeHtml(appUrl)}/super-admin?tab=support" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 8px 14px; border-radius: 8px;">Reply in Super Admin →</a>
        </div>
      </div>
    `
  });
}

export async function sendPasswordResetEmail({ to, businessName, resetUrl }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safeUrl = escapeHtml(resetUrl || DEFAULT_APP_URL);

  return sendEmail({
    to,
    fromOverride: process.env.EMAIL_FROM_SUPPORT || 'TouchQR Support <support@touchqr.in>',
    subject: 'Reset Your TouchQR Admin Password',
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 540px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #A7F3D0; margin-top: 2px;">Password Reset Request</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>We received a request to reset the Admin password for your TouchQR account. Click the button below to set a new password:</p>
          <div style="margin: 18px 0;">
            <a href="${safeUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 11px 20px; border-radius: 8px;">Reset Password →</a>
          </div>
          <p style="font-size: 12px; color: #64748B;">This link expires in <strong>15 minutes</strong> and can only be used once. If you didn't request this, you can safely ignore this email.</p>
        </div>
      </div>
    `
  });
}
