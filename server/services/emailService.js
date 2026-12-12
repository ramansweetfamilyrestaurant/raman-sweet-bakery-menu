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

export function isEmailConfigured() {
  return Boolean(String(process.env.RESEND_API_KEY || '').trim());
}

export async function sendEmail({ to, subject, html }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const recipient = String(to || '').trim();
  if (!apiKey) {
    return { sent: false, skipped: true, reason: 'RESEND_API_KEY_NOT_CONFIGURED' };
  }
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, skipped: true, reason: 'INVALID_RECIPIENT' };
  }

  const from = String(process.env.EMAIL_FROM || DEFAULT_FROM).trim();
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from, to: [recipient], subject, html })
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

export async function sendPaymentSuccessEmail({ to, businessName, planName, amount, paymentId, nextBillingDate }) {
  const safeBiz = escapeHtml(businessName || 'Partner');
  const safePlan = escapeHtml(planName || 'TouchQR');
  const safeAmount = escapeHtml(Number(amount || 0).toFixed(2));
  const safePayId = escapeHtml(paymentId || '-');
  const safeNextDate = nextBillingDate
    ? escapeHtml(new Date(nextBillingDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))
    : '';
  const appUrl = String(process.env.APP_BASE_URL || DEFAULT_APP_URL).replace(/\/+$/, '');
  const billingUrl = `${escapeHtml(appUrl)}/admin?tab=billing`;

  return sendEmail({
    to,
    subject: `Payment Received: ₹${safeAmount} — TouchQR ${safePlan}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; line-height: 1.5;">
        <div style="background: #064E3B; color: #FFFFFF; padding: 18px 22px; border-radius: 12px 12px 0 0;">
          <strong style="font-size: 20px;">Touch<span style="color: #FBBF24;">QR</span></strong>
          <div style="font-size: 12px; color: #A7F3D0; margin-top: 2px;">Subscription Payment Confirmation</div>
        </div>
        <div style="border: 1px solid #E2E8F0; border-top: none; padding: 22px; border-radius: 0 0 12px 12px;">
          <p style="margin-top: 0;">Hi <strong>${safeBiz}</strong>,</p>
          <p>We received your subscription payment of <strong>₹${safeAmount}</strong> for <strong>${safePlan}</strong>.</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 14px; font-size: 13px; margin: 16px 0;">
            <div><strong>Amount Paid:</strong> ₹${safeAmount}</div>
            <div><strong>Payment Ref:</strong> ${safePayId}</div>
            <div><strong>SAC Code:</strong> 998314</div>
            ${safeNextDate ? `<div><strong>Next Renewal:</strong> ${safeNextDate}</div>` : ''}
          </div>
          <p>You can view and print your invoice anytime from your Admin Dashboard:</p>
          <a href="${billingUrl}" style="display: inline-block; background: #059669; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 10px 18px; border-radius: 8px;">View Invoice →</a>
          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">Need help? Reply to this email or contact support@touchqr.in</p>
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
    subject: `Action Needed: TouchQR ${safePlan} Payment Failed`,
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
