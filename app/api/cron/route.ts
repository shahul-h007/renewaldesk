/**
 * Cron job endpoints for RenewalDesk
 *
 * Secured strictly via CRON_SECRET (fail-closed, constant-time compare).
 * All queries run via service_role client to bypass RLS safely for batch jobs,
 * and every notification uses email_logs.dedupe_key for retry idempotency.
 */

import { NextResponse } from 'next/server';
import { SupabaseClient } from '@supabase/supabase-js';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { sendEmail, hasEmailBeenSent, logEmailAttempt, sendEmailWithLogging } from '@/lib/email';
import { formatReadableDate } from '@/lib/due-date-engine';
import { verifyCronAuth } from '@/lib/cron/auth';

export const dynamic = 'force-dynamic';

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://renewaldesk.chronyx.in').replace(/\/$/, '');
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getUtcDayRange(offsetDays: number): { dateStr: string; startIso: string; endIso: string } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays + 1, 0, 0, 0, 0));
  return {
    dateStr: start.toISOString().split('T')[0],
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

function getIsoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function resolveOwnerEmailsByBusiness(
  supabase: SupabaseClient,
  businessIds: string[]
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (businessIds.length === 0) return result;

  const { data: bizRows } = await supabase
    .from('businesses')
    .select('id, email')
    .in('id', businessIds);

  const fallbackBizEmail = new Map<string, string>();
  for (const b of bizRows || []) {
    if (b.email) fallbackBizEmail.set(b.id, b.email);
  }

  const { data: ownerMembers } = await supabase
    .from('business_members')
    .select('business_id, user_id')
    .in('business_id', businessIds)
    .eq('role', 'owner');

  const userIds = Array.from(new Set((ownerMembers || []).map((m: any) => m.user_id).filter(Boolean)));
  const profileEmails = new Map<string, string>();

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, email')
      .in('id', userIds);

    for (const p of profiles || []) {
      if (p.email) profileEmails.set(p.id, p.email);
    }
  }

  for (const m of ownerMembers || []) {
    if (!result.has(m.business_id)) {
      const email = profileEmails.get(m.user_id) || fallbackBizEmail.get(m.business_id);
      if (email) result.set(m.business_id, email);
    }
  }

  return result;
}

export async function GET(request: Request) {
  if (!verifyCronAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const job = searchParams.get('job');

  try {
    switch (job) {
      case 'daily-reminders':
        return NextResponse.json(await runDailyReminders());
      case 'weekly-digest':
        return NextResponse.json(await runWeeklyDigest());
      case 'trial-expiry':
        return NextResponse.json(await runTrialExpiryChecks());
      case 'payment-retry':
        return NextResponse.json(await runPaymentRetryChecks());
      case 'all': {
        const isMondayUtc = new Date().getUTCDay() === 1;
        const tasks: Array<Promise<{ job: string; [k: string]: unknown }>> = [
          runDailyReminders(),
          runTrialExpiryChecks(),
          runPaymentRetryChecks(),
        ];
        const jobNames = ['daily-reminders', 'trial-expiry', 'payment-retry'];
        if (isMondayUtc) {
          tasks.push(runWeeklyDigest());
          jobNames.push('weekly-digest');
        }

        const settled = await Promise.allSettled(tasks);
        return NextResponse.json({
          success: true,
          results: settled.map((r, i) => ({
            job: jobNames[i],
            status: r.status,
            ...(r.status === 'fulfilled'
              ? { data: r.value }
              : { error: r.reason?.message || 'Job failed' }),
          })),
        });
      }
      default:
        return NextResponse.json(
          { error: 'Invalid job. Use: daily-reminders, weekly-digest, trial-expiry, payment-retry, or all' },
          { status: 400 }
        );
    }
  } catch (err: any) {
    console.error(`Cron job "${job}" failed:`, err?.message || err);
    return NextResponse.json({ error: 'Cron execution failed' }, { status: 500 });
  }
}

/**
 * Daily Reminders: Send email digest for overdue and due-today services
 */
async function runDailyReminders() {
  const supabase = getServiceRoleSupabaseClient();
  const { dateStr: today } = getUtcDayRange(0);
  const siteUrl = getSiteUrl();

  const { data: businesses, error: bizError } = await supabase
    .from('businesses')
    .select('id, name');

  if (bizError) throw bizError;

  const ownerEmails = await resolveOwnerEmailsByBusiness(
    supabase,
    (businesses || []).map((b: any) => b.id)
  );

  let totalEmails = 0;
  let totalReminders = 0;
  let skippedDuplicate = 0;

  for (const biz of businesses || []) {
    const ownerEmail = ownerEmails.get(biz.id);
    if (!ownerEmail) continue;

    const dedupeKey = `daily-reminders:${biz.id}:${today}`;
    if (await hasEmailBeenSent(dedupeKey)) {
      skippedDuplicate++;
      continue;
    }

    const { data: schedules, error: schedError } = await supabase
      .from('service_schedules')
      .select(`
        id,
        service_name,
        next_due_date,
        customer:customers!inner (
          id,
          name,
          phone
        ),
        asset:assets (
          id,
          asset_type,
          brand,
          model
        )
      `)
      .eq('business_id', biz.id)
      .eq('status', 'ACTIVE')
      .lte('next_due_date', today)
      .order('next_due_date', { ascending: true });

    if (schedError) throw schedError;

    const overdue = (schedules || []).filter((s: any) => s.next_due_date < today);
    const dueToday = (schedules || []).filter((s: any) => s.next_due_date === today);

    if (overdue.length === 0 && dueToday.length === 0) continue;

    const html = generateDailyDigestHtml(biz.name, overdue, dueToday, today, siteUrl);
    const text = generateDailyDigestText(biz.name, overdue, dueToday, today, siteUrl);

    const result = await sendEmail({
      to: ownerEmail,
      subject: `📋 Daily Renewal Summary — ${biz.name} (${overdue.length} overdue, ${dueToday.length} due today)`,
      html,
      text,
    });

    await logEmailAttempt(biz.id, ownerEmail, 'dailyDigest', result, dedupeKey);
    if (result.success) totalEmails++;
    totalReminders += overdue.length + dueToday.length;
  }

  return {
    success: true,
    job: 'daily-reminders',
    businessesNotified: totalEmails,
    skippedDuplicate,
    totalReminders,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Weekly Digest: Send weekly summary email every Monday
 */
async function runWeeklyDigest() {
  const supabase = getServiceRoleSupabaseClient();
  const { dateStr: today } = getUtcDayRange(0);
  const { dateStr: weekAgo } = getUtcDayRange(-7);
  const weekKey = getIsoWeekKey();
  const siteUrl = getSiteUrl();

  const { data: businesses, error: bizError } = await supabase
    .from('businesses')
    .select('id, name');

  if (bizError) throw bizError;

  const ownerEmails = await resolveOwnerEmailsByBusiness(
    supabase,
    (businesses || []).map((b: any) => b.id)
  );

  let totalEmails = 0;
  let skippedDuplicate = 0;

  for (const biz of businesses || []) {
    const ownerEmail = ownerEmails.get(biz.id);
    if (!ownerEmail) continue;

    const dedupeKey = `weekly-digest:${biz.id}:${weekKey}`;
    if (await hasEmailBeenSent(dedupeKey)) {
      skippedDuplicate++;
      continue;
    }

    const [
      { count: overdueCount },
      { count: dueTodayCount },
      { count: dueThisWeekCount },
      { data: completed },
      { data: revenue },
    ] = await Promise.all([
      supabase
        .from('service_schedules')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', biz.id)
        .eq('status', 'ACTIVE')
        .lt('next_due_date', today),
      supabase
        .from('service_schedules')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', biz.id)
        .eq('status', 'ACTIVE')
        .eq('next_due_date', today),
      supabase
        .from('service_schedules')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', biz.id)
        .eq('status', 'ACTIVE')
        .gt('next_due_date', today)
        .lte('next_due_date', getWeekEnd(today)),
      supabase
        .from('service_records')
        .select('id')
        .eq('business_id', biz.id)
        .gte('service_date', weekAgo)
        .lte('service_date', today)
        .eq('status', 'COMPLETED'),
      supabase
        .from('service_records')
        .select('fee_charged')
        .eq('business_id', biz.id)
        .gte('service_date', weekAgo)
        .lte('service_date', today)
        .eq('status', 'COMPLETED'),
    ]);

    const revenueCollected =
      (revenue || []).reduce((sum: number, r: any) => sum + (Number(r.fee_charged) || 0), 0) || 0;

    const result = await sendEmailWithLogging(
      biz.id,
      'weeklyDigest',
      ownerEmail,
      {
        businessName: biz.name,
        overdueCount: overdueCount || 0,
        dueTodayCount: dueTodayCount || 0,
        dueThisWeekCount: dueThisWeekCount || 0,
        completedCount: completed?.length || 0,
        revenueCollected,
        loginUrl: `${siteUrl}/dashboard`,
      },
      { dedupeKey }
    );

    if (result.skipped) {
      skippedDuplicate++;
    } else if (result.success) {
      totalEmails++;
    }
  }

  return {
    success: true,
    job: 'weekly-digest',
    businessesNotified: totalEmails,
    skippedDuplicate,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Trial Expiry Checks: Notify businesses using proper TIMESTAMPTZ ranges
 */
async function runTrialExpiryChecks() {
  const supabase = getServiceRoleSupabaseClient();
  const siteUrl = getSiteUrl();
  const todayRange = getUtcDayRange(0);
  const in1DayRange = getUtcDayRange(1);
  const in3DaysRange = getUtcDayRange(3);

  const windows = [
    { milestone: '3d', daysLeft: 3, range: in3DaysRange },
    { milestone: '1d', daysLeft: 1, range: in1DayRange },
    { milestone: '0d', daysLeft: 0, range: todayRange },
  ];

  let expiringSoon = 0;
  let expired = 0;
  let skippedDuplicate = 0;

  for (const win of windows) {
    const { data: subscriptions, error } = await supabase
      .from('business_subscriptions')
      .select('business_id, trial_status, trial_expires_at, businesses(id, name)')
      .eq('trial_status', 'active')
      .gte('trial_expires_at', win.range.startIso)
      .lt('trial_expires_at', win.range.endIso);

    if (error) throw error;
    if (!subscriptions || subscriptions.length === 0) continue;

    const ownerEmails = await resolveOwnerEmailsByBusiness(
      supabase,
      subscriptions.map((s: any) => s.business_id)
    );

    for (const sub of subscriptions) {
      const business = Array.isArray(sub.businesses) ? sub.businesses[0] : sub.businesses;
      const ownerEmail = ownerEmails.get(sub.business_id);
      if (!ownerEmail || !business) continue;

      const dedupeKey = `trial-expiry:${sub.business_id}:${win.milestone}:${win.range.dateStr}`;
      if (win.daysLeft > 0) {
        const result = await sendEmailWithLogging(
          sub.business_id,
          'trialExpiringSoon',
          ownerEmail,
          {
            businessName: business.name,
            trialDaysLeft: win.daysLeft,
            trialExpiresAt: formatReadableDate(win.range.dateStr),
            loginUrl: `${siteUrl}/pricing`,
          },
          { dedupeKey }
        );
        if (result.skipped) skippedDuplicate++;
        else if (result.success) expiringSoon++;
      } else {
        const result = await sendEmailWithLogging(
          sub.business_id,
          'trialExpired',
          ownerEmail,
          {
            businessName: business.name,
            loginUrl: `${siteUrl}/pricing`,
          },
          { dedupeKey }
        );
        if (result.skipped) skippedDuplicate++;
        else if (result.success) expired++;
      }
    }
  }

  return {
    success: true,
    job: 'trial-expiry',
    expiringSoon,
    expired,
    skippedDuplicate,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Payment Retry Checks: Notify once per failed payment transaction
 */
async function runPaymentRetryChecks() {
  const supabase = getServiceRoleSupabaseClient();
  const siteUrl = getSiteUrl();
  const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { data: failedPayments, error } = await supabase
    .from('payment_transactions')
    .select('id, business_id, amount_paise, plan_id, businesses(id, name)')
    .eq('status', 'failed')
    .gte('created_at', yesterdayIso);

  if (error) throw error;

  const ownerEmails = await resolveOwnerEmailsByBusiness(
    supabase,
    (failedPayments || []).map((p: any) => p.business_id)
  );

  let notified = 0;
  let skippedDuplicate = 0;

  for (const payment of failedPayments || []) {
    const business = Array.isArray(payment.businesses) ? payment.businesses[0] : payment.businesses;
    const ownerEmail = ownerEmails.get(payment.business_id);
    if (!ownerEmail || !business) continue;

    const dedupeKey = `payment-retry:${payment.id}`;
    const result = await sendEmailWithLogging(
      payment.business_id,
      'paymentFailed',
      ownerEmail,
      {
        businessName: business.name,
        planId: payment.plan_id,
        planName: payment.plan_id,
        amount: Number(payment.amount_paise) / 100,
        loginUrl: `${siteUrl}/billing`,
      },
      { dedupeKey }
    );

    if (result.skipped) {
      skippedDuplicate++;
    } else if (result.success) {
      notified++;
    }
  }

  return {
    success: true,
    job: 'payment-retry',
    failedPaymentsFound: failedPayments?.length || 0,
    ownersNotified: notified,
    skippedDuplicate,
    timestamp: new Date().toISOString(),
  };
}

// Helper functions
function getWeekEnd(dateStr: string): string {
  const date = new Date(dateStr);
  const day = date.getDay();
  const daysUntilSaturday = day === 0 ? 6 : 6 - day;
  const saturday = new Date(date);
  saturday.setDate(date.getDate() + daysUntilSaturday);
  return saturday.toISOString().split('T')[0];
}

function generateDailyDigestHtml(
  businessName: string,
  overdue: any[],
  dueToday: any[],
  date: string,
  siteUrl: string
): string {
  const all = [...overdue, ...dueToday];
  if (all.length === 0) return '';

  const rows = all
    .map(
      (s) => `
    <tr style="border-bottom: 1px solid #e2e8f0;">
      <td style="padding: 12px 8px; font-weight: 600; color: #1f2937;">${escapeHtml(s.customer?.name || 'Unknown')}</td>
      <td style="padding: 12px 8px; color: #374151;">${escapeHtml(s.service_name)}</td>
      <td style="padding: 12px 8px; color: ${s.next_due_date < date ? '#ef4444' : '#f59e0b'}; font-weight: 600;">${escapeHtml(formatReadableDate(s.next_due_date))}</td>
      <td style="padding: 12px 8px; color: #6b7280;">${escapeHtml(s.customer?.phone || '-')}</td>
      <td style="padding: 12px 8px; color: #6b7280;">${escapeHtml(s.asset?.brand ? `${s.asset.brand} ${s.asset.asset_type}` : s.asset?.asset_type || '-')}</td>
    </tr>
  `
    )
    .join('');

  return `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 20px;">
      <div style="background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 24px;">Daily Renewal Summary</h1>
        <p style="color: #bfdbfe; margin: 8px 0 0;">${escapeHtml(businessName)} • ${escapeHtml(formatReadableDate(date))}</p>
      </div>
      <div style="background: #f8fafc; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; border-top: none;">
        <p>You have <strong>${overdue.length} overdue</strong> and <strong>${dueToday.length} due today</strong>:</p>
        
        <div style="overflow-x: auto; margin: 20px 0;">
          <table style="width: 100%; border-collapse: collapse; background: white; border-radius: 8px; overflow: hidden; border: 1px solid #e2e8f0;">
            <thead>
              <tr style="background: #f1f5f9;">
                <th style="padding: 12px 8px; text-align: left; color: #6b7280; font-size: 12px; font-weight: 600; text-transform: uppercase;">Customer</th>
                <th style="padding: 12px 8px; text-align: left; color: #6b7280; font-size: 12px; font-weight: 600; text-transform: uppercase;">Service</th>
                <th style="padding: 12px 8px; text-align: left; color: #6b7280; font-size: 12px; font-weight: 600; text-transform: uppercase;">Due</th>
                <th style="padding: 12px 8px; text-align: left; color: #6b7280; font-size: 12px; font-weight: 600; text-transform: uppercase;">Phone</th>
                <th style="padding: 12px 8px; text-align: left; color: #6b7280; font-size: 12px; font-weight: 600; text-transform: uppercase;">Asset</th>
              </tr>
            </thead>
            <tbody>
              ${rows}
            </tbody>
          </table>
        </div>

        <div style="text-align: center; margin: 30px 0;">
          <a href="${escapeHtml(siteUrl)}/dashboard" 
             style="background: #2563eb; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; display: inline-block;">
            Open Dashboard &rarr; Send WhatsApp
          </a>
        </div>

        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;">
        <p style="color: #9ca3af; font-size: 12px; text-align: center;">
          RenewalDesk — Built for Indian recurring service businesses
        </p>
      </div>
    </body>
    </html>
  `;
}

function generateDailyDigestText(
  businessName: string,
  overdue: any[],
  dueToday: any[],
  date: string,
  siteUrl: string
): string {
  const lines = [
    `Daily Renewal Summary — ${businessName} (${formatReadableDate(date)})`,
    `Overdue: ${overdue.length} | Due Today: ${dueToday.length}`,
    '',
  ];

  [...overdue, ...dueToday].forEach((s) => {
    lines.push(`${s.customer?.name} — ${s.service_name} — Due: ${formatReadableDate(s.next_due_date)}`);
  });

  lines.push('', `Dashboard: ${siteUrl}/dashboard`);

  return lines.join('\n');
}
