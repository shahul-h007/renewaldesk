import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { offeredPlan } from '@/lib/billing/plans';
import { getRazorpayInstance, getRazorpayCredentials, businessCheckoutEnabled } from '@/lib/billing/razorpay';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required. Please sign in.' }, { status: 401 });
    }

    // Rate Limiting: 10 checkout orders per 15 minutes per user/IP
    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `checkout:${user.id}:${ip}`,
      limit: 10,
      windowSeconds: 900,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many checkout requests. Please wait a few minutes before trying again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const body = await request.json();
    const { businessId, planId } = body;

    if (!businessId || !planId) {
      return NextResponse.json({ error: 'Missing businessId or planId.' }, { status: 400 });
    }

    // 1. Verify that user is owner or manager of this business workspace
    const { data: membership, error: memberErr } = await supabase
      .from('business_members')
      .select('role')
      .eq('business_id', businessId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memberErr || !membership) {
      return NextResponse.json(
        { error: 'You are not an authorized member of this business workspace.' },
        { status: 403 },
      );
    }

    if (membership.role !== 'owner' && membership.role !== 'manager') {
      return NextResponse.json(
        { error: 'Only business owners or managers can modify billing and upgrade plans.' },
        { status: 403 },
      );
    }

    // 2. Validate plan from trusted server configuration
    const plan = offeredPlan(planId);
    if (!plan) return NextResponse.json({ error: 'This plan is no longer for sale.' }, { status: 400 });
    if (!businessCheckoutEnabled())
      return NextResponse.json({ error: 'Online checkout is paused.' }, { status: 503 });

    const { keyId } = getRazorpayCredentials();
    const razorpay = getRazorpayInstance();
    const admin = getServiceRoleSupabaseClient();
    const provider = process.env[plan.planIdEnvKey!]!;
    const [sub, customers, providerPlan] = await Promise.all([
      admin
        .from('business_subscriptions')
        .select('billing_type,is_lifetime,status')
        .eq('business_id', businessId)
        .maybeSingle(),
      admin
        .from('customers')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .is('archived_at', null),
      razorpay.plans.fetch(provider),
    ]);
    if (sub.error || customers.error || customers.count == null)
      throw new Error('Billing data unavailable');
    if (
      (sub.data && (sub.data.is_lifetime || sub.data.billing_type !== 'free_trial')) ||
      customers.count > plan.maxActiveCustomers
    )
      return NextResponse.json(
        { error: 'Contact support to review your current plan and limits before switching.' },
        { status: 409 },
      );
    if (
      providerPlan.id !== provider ||
      providerPlan.period !== plan.interval ||
      Number(providerPlan.interval) !== 1 ||
      Number(providerPlan.item.amount) !== plan.pricePaise ||
      providerPlan.item.currency !== 'INR'
    )
      throw new Error('Plan configuration mismatch');

    // Reserve before contacting the gateway so double taps cannot start two mandates.
    const reservation = await admin.from('business_checkouts').insert({
      business_id: businessId,
      user_id: user.id,
      plan_id: plan.id,
      provider_plan: provider,
    });
    let subscriptionId: string;
    if (reservation.error) {
      if (reservation.error.code !== '23505') throw reservation.error;
      const { data: existing, error } = await admin
        .from('business_checkouts')
        .select('subscription_id')
        .eq('business_id', businessId)
        .eq('user_id', user.id)
        .eq('plan_id', plan.id)
        .eq('provider_plan', provider)
        .maybeSingle();
      if (
        error ||
        !existing?.subscription_id ||
        (await razorpay.subscriptions.fetch(existing.subscription_id)).status !== 'created'
      )
        return NextResponse.json(
          { error: 'Another checkout is pending. Refresh Billing or contact support. Do not pay twice.' },
          { status: 409 },
        );
      subscriptionId = existing.subscription_id;
    } else {
      const subscription = await razorpay.subscriptions.create({
        plan_id: provider,
        total_count: plan.interval === 'yearly' ? 10 : 120,
        quantity: 1,
        customer_notify: 1,
        notes: { businessId, userId: user.id, planId: plan.id, billingType: plan.billingType },
      });
      subscriptionId = subscription.id;
      const saved = await admin
        .from('business_checkouts')
        .update({ subscription_id: subscriptionId })
        .eq('business_id', businessId)
        .is('subscription_id', null)
        .select('business_id')
        .single();
      if (saved.error || !saved.data) throw new Error('Reconcile pending checkout');
    }
    return NextResponse.json({
      type: 'subscription',
      subscriptionId,
      keyId,
      planId: plan.id,
      planName: plan.name,
      priceINR: plan.priceINR,
      maxActiveCustomers: plan.maxActiveCustomers,
    });
  } catch {
    return NextResponse.json(
      { error: 'Checkout could not be confirmed. Refresh Billing or contact support before retrying.' },
      { status: 503 },
    );
  }
}
