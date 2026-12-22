import { query, runAutoDataSummarization, purgeCancelledOrdersOlderThan3Mins } from './db.js';
import { clearSubStatusCache } from './middleware/auth.js';
import { parseFlexibleDate, hasCustomPlanPrice } from './services/subscriptionState.js';
import { sendTrialReminderEmail, sendUpcomingRenewalReminderEmail, isEmailConfigured } from './services/emailService.js';

let isSubscriptionCronRunning = false;

export async function checkExpiredSubscriptions() {
  if (isSubscriptionCronRunning) {
    return;
  }
  isSubscriptionCronRunning = true;
  try {
    const now = new Date();
    const nowISO = now.toISOString();
    // Resolve dynamic grace period days from system_settings DB (default: 7 days)
    const graceSettingRows = await query("SELECT value FROM system_settings WHERE key = 'grace_period_days'");
    const graceDays = Math.max(0, parseInt(graceSettingRows[0]?.value || '7', 10));
    const graceThresholdMs = Date.now() - graceDays * 86400 * 1000;
    const graceThresholdISO = new Date(graceThresholdMs).toISOString();

    // === 1. Handle cancel-requested subscriptions whose period has ended ===
    try {
      const cancelledSubs = await query(`
        SELECT s.id, s.restaurant_id, s.current_period_end, s.trial_end, s.status,
               r.trial_ends_at, r.plan_expires_at, r.name,
               r.mandate_status, r.subscription_type
        FROM subscriptions s
        JOIN restaurants r ON r.id = s.restaurant_id
        WHERE s.cancel_requested_at IS NOT NULL
          AND s.auto_renew = 0
          AND s.status NOT IN ('cancelled', 'expired')
      `);

      for (const sub of (cancelledSubs || [])) {
        const periodEnd = sub.current_period_end || sub.trial_end || sub.trial_ends_at || sub.plan_expires_at;
        const parsedEnd = parseFlexibleDate(periodEnd);
        if (parsedEnd && parsedEnd < now) {
          await query("UPDATE subscriptions SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, CURRENT_TIMESTAMP) WHERE id = $1", [sub.id]);
          const isComplimentaryVip = String(sub.subscription_type || '').toUpperCase() === 'ADMIN_GRANTED' ||
            String(sub.mandate_status || '').toLowerCase() === 'admin_granted';
          const otherActiveSubs = await query(
            "SELECT 1 FROM subscriptions WHERE restaurant_id = $1 AND id != $2 AND status IN ('active', 'trialing') LIMIT 1",
            [sub.restaurant_id, sub.id]
          );
          if (!isComplimentaryVip && (!otherActiveSubs || otherActiveSubs.length === 0)) {
            await query('UPDATE restaurants SET active = $1 WHERE id = $2', [false, sub.restaurant_id]);
          }
          clearSubStatusCache(sub.restaurant_id);
          console.log(`🔒 Cancel-requested subscription expired for: ${sub.name} (ID: ${sub.restaurant_id})`);
        }
      }
    } catch (e) { console.warn('Cron cancel-requested check error:', e.message); }

    // === 2. Handle scheduled plan changes whose effective date has passed ===
    try {
      const scheduledChanges = await query(`
        SELECT s.id, s.restaurant_id, s.plan_id, s.amount, s.billing_cycle, s.scheduled_plan_id, s.scheduled_plan_key, s.plan_change_effective_at, r.name, r.plan_tier
        FROM subscriptions s
        JOIN restaurants r ON r.id = s.restaurant_id
        WHERE s.scheduled_plan_key IS NOT NULL
          AND s.plan_change_effective_at IS NOT NULL
          AND s.status IN ('active', 'trialing')
      `);

      for (const sub of (scheduledChanges || [])) {
        const effectiveDate = parseFlexibleDate(sub.plan_change_effective_at);
        if (!effectiveDate || effectiveDate > now) continue;

        const planRows = await query('SELECT * FROM saas_plans WHERE LOWER(key) = $1', [sub.scheduled_plan_key.toLowerCase()]);
        const newPlan = planRows[0];
        if (newPlan) {
          const currentPlanRows = await query('SELECT * FROM saas_plans WHERE id = $1', [sub.plan_id]);
          const currentPlan = currentPlanRows[0];
          const currentPrice = Number(currentPlan?.price || sub.amount || 0);
          const newPrice = Number(newPlan.price || 0);

          // P0-03 FIX: Upgrades (newPrice > currentPrice) MUST NOT be activated by cron!
          // Paid upgrades require verified Cashfree payment confirmation before entitlement is granted.
          if (newPrice > currentPrice) {
            console.log(`⏳ Scheduled upgrade for ${sub.name} (ID: ${sub.restaurant_id}) to ${newPlan.key} (₹${newPrice}) remains pending payment confirmation.`);
            continue;
          }

          // Scheduled DOWNGRADE or lateral move (newPrice <= currentPrice):
          // The tenant has already completed their higher-tier paid cycle. At period boundary, apply the downgrade.
          const isSchedYearly = String(sub.billing_cycle || '').toLowerCase() === 'yearly';
          const customYearly = Number(newPlan.yearly_price);
          const nextSubAmount = isSchedYearly
            ? (Number.isFinite(customYearly) && customYearly > 0 ? Math.round(customYearly * 100) / 100 : Math.round(newPrice * 1000) / 100)
            : newPrice;
          await query(
            `UPDATE subscriptions SET plan_id = $1, amount = $2, scheduled_plan_key = NULL, scheduled_plan_id = NULL, plan_change_effective_at = NULL, updated_at = $3 WHERE id = $4`,
            [newPlan.id, nextSubAmount, nowISO, sub.id]
          );
          await query(
            `UPDATE restaurants SET plan_tier = $1, plan_price = $2, custom_plan_price = NULL, feature_overrides = NULL WHERE id = $3`,
            [newPlan.key, Number(newPlan.price), sub.restaurant_id]
          );
          clearSubStatusCache(sub.restaurant_id);
          console.log(`📋 Scheduled plan change (downgrade/lateral) activated: ${sub.name} (ID: ${sub.restaurant_id}) → ${newPlan.key} (₹${newPlan.price})`);
        }
      }
    } catch (e) { console.warn('Cron scheduled plan change error:', e.message); }

    // === 3. Expire subscriptions beyond grace period ===
    const candidateRestos = await query(`
      SELECT r.id, r.name, r.slug, r.plan_expires_at, r.trial_ends_at, r.grace_period_expires_at
      FROM restaurants r
      WHERE LOWER(CAST(r.active AS TEXT)) IN ('1', 'true', 't')
        AND (r.mandate_status IS NULL OR r.mandate_status != 'admin_granted')
        AND (r.subscription_type IS NULL OR r.subscription_type != 'ADMIN_GRANTED')
    `);

    const expiredRestos = [];
    for (const resto of (candidateRestos || [])) {
      const trialExp = parseFlexibleDate(resto.trial_ends_at);
      const planExp = parseFlexibleDate(resto.plan_expires_at);
      const graceExp = parseFlexibleDate(resto.grace_period_expires_at);
      if (trialExp && trialExp.getTime() >= graceThresholdMs) continue;
      if (planExp && planExp.getTime() >= graceThresholdMs) continue;
      if (graceExp && graceExp.getTime() >= now.getTime()) continue;

      const activeSubs = await query(
        `SELECT status, current_period_end, trial_end, cancel_requested_at
         FROM subscriptions WHERE restaurant_id = $1`,
        [resto.id]
      );
      const hasValidSub = (activeSubs || []).some(s => {
        const periodEnd = parseFlexibleDate(s.current_period_end);
        const trialEnd = parseFlexibleDate(s.trial_end);
        if (s.status === 'active' && periodEnd && periodEnd >= now) return true;
        if (s.cancel_requested_at && periodEnd && periodEnd >= now) return true;
        if (s.status === 'trialing' && trialEnd && trialEnd >= now) return true;
        return false;
      });
      if (hasValidSub) continue;

      const hasExpiredTimestamp = Boolean(
        (trialExp && trialExp.getTime() < graceThresholdMs) ||
        (planExp && planExp.getTime() < graceThresholdMs) ||
        (graceExp && graceExp.getTime() < now.getTime()) ||
        (activeSubs || []).some(s => {
          const periodEnd = parseFlexibleDate(s.current_period_end);
          const trialEnd = parseFlexibleDate(s.trial_end);
          return Boolean((periodEnd && periodEnd < now) || (trialEnd && trialEnd < now));
        })
      );
      if (hasExpiredTimestamp) {
        expiredRestos.push(resto);
      }
    }

    if (expiredRestos.length > 0) {
      console.log(`⏰ Found ${expiredRestos.length} expired restaurant subscription(s) beyond grace period. Updating status to expired...`);

      for (const resto of expiredRestos) {
        await query('UPDATE restaurants SET active = $1 WHERE id = $2', [false, resto.id]);
        await query("UPDATE subscriptions SET status = 'expired' WHERE restaurant_id = $1 AND status IN ('trialing', 'active', 'payment_failed', 'awaiting_charge', 'grace_period')", [resto.id]);
        clearSubStatusCache(resto.id);
        console.log(`🔒 Subscription expired & status updated to expired for restaurant: ${resto.name} (ID: ${resto.id})`);
      }
    }

    // Mark expired finite VIP admin_granted subscription rows accurately without locking out preserved paid subs
    try {
      const vipSubs = await query(`
        SELECT s.id, s.restaurant_id, s.current_period_end, r.plan_expires_at
        FROM subscriptions s
        JOIN restaurants r ON r.id = s.restaurant_id
        WHERE (s.subscription_type = 'ADMIN_GRANTED' OR s.gateway = 'admin_granted')
          AND s.status = 'active'
      `);
      for (const vs of (vipSubs || [])) {
        const exp = parseFlexibleDate(vs.plan_expires_at || vs.current_period_end);
        if (exp && exp < now) {
          await query("UPDATE subscriptions SET status = 'expired' WHERE id = $1", [vs.id]);
          clearSubStatusCache(vs.restaurant_id);
        }
      }
    } catch (e) { console.warn('Cron finite VIP cleanup error:', e.message); }

    // === 4. Status-based cleanup for abandoned pending registrations > 24 hours old ===
    try {
      const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
      const pendingRows = await query(`
        SELECT id, created_at FROM pending_registrations
        WHERE status IN ('pending', 'checkout_started', 'authorization_pending')
      `);
      for (const pr of (pendingRows || [])) {
        const createdDt = parseFlexibleDate(pr.created_at);
        if (createdDt && createdDt < dayAgo) {
          await query(
            "UPDATE pending_registrations SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
            [pr.id]
          );
        }
      }
    } catch (e) { console.warn('Cron pending registrations cleanup notice:', e.message); }

    // === 5. Automated Free Trial Reminder Emails (Day -1 & Expired +1, duplicate-guarded via audit_logs) ===
    if (isEmailConfigured()) {
      try {
        const trialCandidates = await query(`
          SELECT id, name, slug, owner_email, plan_tier, trial_ends_at, plan_expires_at, subscription_type, mandate_status
          FROM restaurants
          WHERE LOWER(CAST(active AS TEXT)) IN ('1', 'true', 't')
            AND owner_email IS NOT NULL AND TRIM(owner_email) != ''
            AND trial_ends_at IS NOT NULL
            AND (mandate_status IS NULL OR mandate_status NOT IN ('active', 'admin_granted', 'revoked', 'one_time'))
            AND (subscription_type IS NULL OR subscription_type != 'ADMIN_GRANTED')
        `);

        for (const r of (trialCandidates || [])) {
          const planExp = parseFlexibleDate(r.plan_expires_at);
          if (String(r.subscription_type || '').toUpperCase() === 'PAID' && planExp && planExp.getTime() > now.getTime()) {
            continue;
          }
          const tEnd = parseFlexibleDate(r.trial_ends_at);
          if (!tEnd) continue;
          const msLeft = tEnd.getTime() - now.getTime();
          let actionTag = null;
          let daysRemaining = 0;

          if (msLeft > 0 && msLeft <= 36 * 3600 * 1000) {
            actionTag = 'TRIAL_REMINDER_DAY1';
            daysRemaining = 1;
          } else if (msLeft <= 0 && msLeft >= -48 * 3600 * 1000) {
            actionTag = 'TRIAL_EXPIRED_REMINDER_1';
            daysRemaining = 0;
          }
          if (!actionTag) continue;

          const recentLogs = await query(
            `SELECT created_at FROM audit_logs WHERE restaurant_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`,
            [r.id, actionTag]
          );
          const lastSentAt = recentLogs?.[0]?.created_at ? parseFlexibleDate(recentLogs[0].created_at) : null;
          if (lastSentAt && lastSentAt.getTime() >= Date.now() - 7 * 86400 * 1000) continue;

          const sendRes = await sendTrialReminderEmail({
            to: r.owner_email,
            businessName: r.name,
            slug: r.slug,
            daysRemaining,
            planName: String(r.plan_tier || 'TouchQR').toUpperCase()
          });
          if (sendRes?.sent) {
            await query(
              `INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, 'system_cron', $2, $3)`,
              [r.id, actionTag, JSON.stringify({ to: r.owner_email, trial_ends_at: r.trial_ends_at })]
            );
          }
        }
      } catch (remErr) {
        console.warn('Cron trial reminder notice:', remErr.message);
      }

      // === 6. Upcoming Paid Subscription Renewal Reminders (1-3 days before expiry, duplicate-guarded via audit_logs) ===
      try {
        const paidRestos = await query(`
          SELECT id, name, slug, owner_email, plan_tier, plan_price, custom_plan_price, mandate_status, plan_expires_at, subscription_type
          FROM restaurants
          WHERE LOWER(CAST(active AS TEXT)) IN ('1', 'true', 't')
            AND owner_email IS NOT NULL AND TRIM(owner_email) != ''
            AND plan_expires_at IS NOT NULL
            AND UPPER(COALESCE(subscription_type, 'PAID')) != 'ADMIN_GRANTED'
        `);
        for (const r of (paidRestos || [])) {
          const expDate = parseFlexibleDate(r.plan_expires_at);
          if (!expDate) continue;
          const hoursLeft = (expDate.getTime() - Date.now()) / 3600000;
          if (hoursLeft <= 0 || hoursLeft > 72) continue;
          const daysLeft = Math.max(1, Math.ceil(hoursLeft / 24));
          const recentLogs = await query(
            `SELECT created_at FROM audit_logs WHERE restaurant_id = $1 AND action = 'RENEWAL_REMINDER_3D' ORDER BY id DESC LIMIT 1`,
            [r.id]
          );
          const lastSentAt = recentLogs?.[0]?.created_at ? parseFlexibleDate(recentLogs[0].created_at) : null;
          if (lastSentAt && lastSentAt.getTime() >= Date.now() - 14 * 86400 * 1000) continue;

          const subRows = await query(
            `SELECT billing_cycle, auto_renew, cancel_requested_at FROM subscriptions WHERE restaurant_id = $1 AND status IN ('active', 'trialing') ORDER BY id DESC LIMIT 1`,
            [r.id]
          );
          const mandateLow = String(r.mandate_status || '').toLowerCase();
          const isOneTime = mandateLow === 'one_time';
          const isAutoRenewDisabled = isOneTime || mandateLow === 'cancelled' || Boolean(subRows?.[0]?.cancel_requested_at) || Number(subRows?.[0]?.auto_renew) === 0;
          const isYearly = String(subRows?.[0]?.billing_cycle || '').toLowerCase() === 'yearly' || isOneTime;
          const baseMonthly = hasCustomPlanPrice(r) ? Number(r.custom_plan_price) : Number(r.plan_price || 0);
          const renewalAmount = isYearly ? Math.round(baseMonthly * 1000) / 100 : baseMonthly;

          const sendRes = await sendUpcomingRenewalReminderEmail({
            to: r.owner_email,
            businessName: r.name,
            slug: r.slug,
            daysRemaining: daysLeft,
            planName: String(r.plan_tier || 'TouchQR').toUpperCase(),
            renewalAmount,
            renewalDate: r.plan_expires_at,
            isOneTime: isAutoRenewDisabled,
            billingCycle: isYearly ? 'yearly' : 'monthly'
          });
          if (sendRes?.sent) {
            await query(
              `INSERT INTO audit_logs (restaurant_id, actor_role, action, details) VALUES ($1, 'system_cron', 'RENEWAL_REMINDER_3D', $2)`,
              [r.id, JSON.stringify({ to: r.owner_email, plan_expires_at: r.plan_expires_at })]
            );
          }
        }
      } catch (renErr) {
        console.warn('Cron renewal reminder notice:', renErr.message);
      }
    }

    // === 7. Lightweight Ephemeral Table Retention Cleanup ===
    try {
      const nowMs = Date.now();
      const scanCutoffIso = new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString();
      const webhookCutoffIso = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
      const printJobCutoffIso = new Date(nowMs - 15 * 24 * 60 * 60 * 1000).toISOString();
      const gpsVerifyCutoffIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
      const serviceReqCutoffIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString();
      const tokenCutoffIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();

      await query('DELETE FROM qr_scan_events WHERE created_at < $1', [scanCutoffIso]);
      await query('DELETE FROM webhook_events WHERE created_at < $1', [webhookCutoffIso]);
      await query('DELETE FROM print_jobs WHERE created_at < $1', [printJobCutoffIso]);
      await query('DELETE FROM table_location_verifications WHERE expires_at < $1 OR created_at < $1', [gpsVerifyCutoffIso]);
      await query('DELETE FROM service_requests WHERE created_at < $1', [serviceReqCutoffIso]);
      await query('DELETE FROM password_reset_tokens WHERE expires_at < $1 OR created_at < $1', [tokenCutoffIso]);
      await query('DELETE FROM auth_codes WHERE expires_at < $1 OR created_at < $1', [tokenCutoffIso]);
    } catch (retErr) {
      console.warn('Cron ephemeral retention cleanup notice:', retErr.message);
    }

    // === 8. Automated Orders Retention & Daily Sales Summarization (Per-Plan) ===
    try {
      await purgeCancelledOrdersOlderThan3Mins().catch(() => {});

      const minOrderCutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const candidateRestos = await query(
        `SELECT r.id, r.plan_tier, r.subscription_type, r.mandate_status,
                r.order_retention_days AS resto_retention_days,
                sp.order_retention_days AS plan_retention_days
         FROM restaurants r
         LEFT JOIN saas_plans sp ON LOWER(sp.key) = LOWER(r.plan_tier)
         WHERE EXISTS (
           SELECT 1 FROM orders o
           WHERE o.restaurant_id = r.id AND o.created_at < $1
         )
         ORDER BY r.id ASC
         LIMIT 25`,
        [minOrderCutoffIso]
      );

      const cronBudgetStartMs = Date.now();
      for (const r of (candidateRestos || [])) {
        if (Date.now() - cronBudgetStartMs > 15000) break;
        const tierKey = String(r.plan_tier || 'pro').toLowerCase();
        const isComplimentary =
          String(r.subscription_type || '').toUpperCase() === 'ADMIN_GRANTED' ||
          String(r.mandate_status || '').toLowerCase() === 'admin_granted';
        const isUnlimited =
          isComplimentary ||
          tierKey.includes('enterprise') ||
          tierKey === 'vip' ||
          tierKey === 'vip_ultra' ||
          tierKey === 'vip_ultra_plan';
        const rawDays = isUnlimited
          ? 365
          : (Number(r.plan_retention_days) > 0
              ? Number(r.plan_retention_days)
              : (Number(r.resto_retention_days) > 0
                  ? Number(r.resto_retention_days)
                  : (tierKey.includes('basic') ? 30 : 90)));
        const retentionDays = Math.min(3650, Math.max(30, Math.round(rawDays)));
        await runAutoDataSummarization(retentionDays, r.id).catch((sumErr) => {
          console.warn(`Cron order summarization notice (resto ${r.id}):`, sumErr?.message || sumErr);
        });
      }
    } catch (ordRetErr) {
      console.warn('Cron orders retention notice:', ordRetErr.message);
    }
  } catch (err) {
    console.error('Subscription cron error:', err.message);
  } finally {
    isSubscriptionCronRunning = false;
  }
}

// Run check immediately on start and repeat every 1 hour
export function startSubscriptionCron() {
  checkExpiredSubscriptions();
  setInterval(checkExpiredSubscriptions, 60 * 60 * 1000);
}
