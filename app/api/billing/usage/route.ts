import { offerFor } from '@/lib/billing/pilot-offer';
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getRazorpayCredentials } from '@/lib/billing/razorpay';
import {
  getPlanById,
  PLANS,
  FOUNDING_LIFETIME_MAX_SLOTS,
  FREE_TRIAL_MAX_CUSTOMERS,
  getTrialInfo,
} from '@/lib/billing/plans';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const businessId = searchParams.get('businessId');

    const { isConfigured } = getRazorpayCredentials();

    if (!businessId) {
      return NextResponse.json({
        paymentsConfigured: isConfigured,
      });
    }

    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    // Verify membership
    const { data: membership, error: membershipError } = await supabase
      .from('business_members')
      .select('role')
      .eq('business_id', businessId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (membershipError) throw membershipError;
    if (!membership) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 403 });
    }

    // Only fan out after verifying membership. Never mistake a failed read for a free account.
    const customerCount = () => supabase.from('customers')
      .select('*', { count: 'exact', head: true }).eq('business_id', businessId);
    const [subscription, activeRows, archivedRows, lifetime] = await Promise.all([
      supabase.from('business_subscriptions').select('*').eq('business_id', businessId).maybeSingle(),
      customerCount().is('archived_at', null),
      customerCount().not('archived_at', 'is', null),
      supabase.from('business_subscriptions').select('*', { count: 'exact', head: true })
        .eq('is_lifetime', true).eq('status', 'active'),
    ]);
    const readError = subscription.error || activeRows.error || archivedRows.error || lifetime.error;
    if (readError) throw readError;
    const sub = subscription.data;
    const lifetimeCount = lifetime.count;

    const active = activeRows.count ?? 0;
    const archived = archivedRows.count ?? 0;

    // Resolve trial status using the same rules as the other billing routes.

    let planId = 'not_started';
    let planName = 'Trial Not Started';
    let maxCapacity = 0;
    let remainingCapacity = 0;
    let isTrial = true;

    const pilot = offerFor(sub?.plan_id);
    if (pilot && !sub.is_supervisor_test && sub.status === 'active' && !(Date.parse(sub.current_period_end || '') > Date.now())) {
      sub.status = 'expired';
    }
    // Read the same effective limit used on add/import. The provider record is
    // returned unmodified. Suppress trial prompts only while a grant is active.
    const capacity = (!sub || (sub.billing_type === 'free_trial' && !sub.is_supervisor_test))
      ? await supabase.rpc('check_customer_capacity', { p_business_id: businessId, p_incoming_count: null })
      : null;
    if (capacity?.error) throw capacity.error;
    const row = capacity?.data?.[0];
    const grant = row?.plan_id === 'complimentary_250' || row?.plan_id === 'complimentary_1000' ? row : null;
    const trialInfo = grant ? {
      status: 'converted', isNotStarted: false, isExpired: false, isActive: false,
      isConverted: true, canStartTrial: false, countdownLabel: 'Complimentary',
      startedAt: null, expiresAt: null, daysRemaining: 0, hoursRemaining: 0,
    } : getTrialInfo(sub);
    if (grant) {
      planId = grant.plan_id;
      planName = offerFor(planId)!.name;
      maxCapacity = grant.max_capacity;
      remainingCapacity = Math.max(0, maxCapacity - active);
      isTrial = false;
    } else if (sub?.is_supervisor_test) {
      const { data: grant, error: grantError } = await supabase.rpc('rd_supervisor_status');
      if (grantError) throw grantError;
      if (!grant?.active || grant.businessId !== businessId) sub.status='expired';
      planId = sub.plan_id;
      planName = 'Business annual · Supervisor test';
      maxCapacity = sub.max_active_customers;
      remainingCapacity = sub.status === 'active' ? Math.max(0, maxCapacity-active) : 0;
      isTrial = false;
    } else if (sub && pilot) {
      const valid = sub.status === 'active';
      planId = sub.plan_id;
      planName = pilot.name;
      maxCapacity = sub.max_active_customers;
      remainingCapacity = valid ? Math.max(0, maxCapacity - active) : 0;
      isTrial = false;
    } else if (
      sub &&
      sub.status === 'active' &&
      (sub.is_lifetime ||
        sub.billing_type === 'monthly_subscription' ||
        sub.billing_type === 'lifetime_purchase')
    ) {
      // Paid plan or Founding Lifetime
      const paidPlan = getPlanById(sub.plan_id) || PLANS.starter;
      planId = paidPlan.id;
      planName = paidPlan.name;
      maxCapacity = sub.max_active_customers || paidPlan.maxActiveCustomers;
      remainingCapacity = Math.max(0, maxCapacity - active);
      isTrial = false;
    } else if (trialInfo.isNotStarted) {
      planId = 'not_started';
      planName = 'Trial Not Started';
      maxCapacity = 0;
      remainingCapacity = 0;
      isTrial = true;
    } else if (trialInfo.isExpired) {
      planId = 'free_trial';
      planName = 'Free Trial (Expired)';
      maxCapacity = FREE_TRIAL_MAX_CUSTOMERS;
      remainingCapacity = 0; // Expired trial blocks new additions
      isTrial = true;
    } else {
      // Active trial
      planId = 'free_trial';
      planName = '14-Day Free Trial';
      maxCapacity = FREE_TRIAL_MAX_CUSTOMERS;
      remainingCapacity = Math.max(0, maxCapacity - active);
      isTrial = true;
    }

    const isAtCapacity = maxCapacity > 0 ? active >= maxCapacity : true;
    const isOverCapacity = maxCapacity > 0 ? active > maxCapacity : false;

    return NextResponse.json({
      subscription: sub || null,
      trial: trialInfo,
      usage: {
        activeCount: active,
        archivedCount: archived,
        maxCapacity,
        remainingCapacity,
        isAtCapacity,
        isOverCapacity,
        planId,
        planName,
        isLifetime: sub?.is_lifetime || false,
        isTrial,
        isTrialActive: trialInfo.isActive,
        isTrialExpired: trialInfo.isExpired,
        isTrialNotStarted: trialInfo.isNotStarted,
        countdownLabel: trialInfo.countdownLabel,
        daysRemaining: trialInfo.daysRemaining,
        trialExpiresAt: trialInfo.expiresAt,
        status: grant ? 'active' : sub?.status || (trialInfo.isNotStarted ? 'incomplete' : 'trialing'),
        currentPeriodEnd: grant?.trial_expires_at || sub?.current_period_end || null,
        cancelAtPeriodEnd: sub?.cancel_at_period_end || false,
      },
      lifetimeSlotsClaimed: lifetimeCount ?? 0,
      lifetimeSlotsTotal: FOUNDING_LIFETIME_MAX_SLOTS,
      role: membership.role,
      paymentsConfigured: isConfigured && !sub?.is_supervisor_test,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err: any) {
    console.error('Error fetching billing usage:', err);
    return NextResponse.json({ error: 'Failed to fetch usage data.' }, { status: 500 });
  }
}
