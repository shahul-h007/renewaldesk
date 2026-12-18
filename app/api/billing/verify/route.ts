import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { getPlanById, offeredPlan } from '@/lib/billing/plans';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';
import { verifySubscriptionPaymentSignature, getRazorpayCredentials } from '@/lib/billing/razorpay';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    // Rate Limiting: 10 verification requests per 15 minutes per user/IP
    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `verify:${user.id}:${ip}`,
      limit: 10,
      windowSeconds: 900,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many verification attempts. Please wait a few minutes before trying again.' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const body = await request.json();
    const { businessId, planId, subscriptionId, paymentId, signature } = body;

    if (!businessId || !planId || !paymentId) {
      return NextResponse.json(
        { error: 'Missing required payment verification parameters.' },
        { status: 400 },
      );
    }

    // 1. Verify user's business authorization
    const { data: membership, error: memberErr } = await supabase
      .from('business_members')
      .select('role')
      .eq('business_id', businessId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memberErr || !membership || (membership.role !== 'owner' && membership.role !== 'manager')) {
      return NextResponse.json(
        { error: 'Unauthorized to modify billing for this business.' },
        { status: 403 },
      );
    }

    const plan = getPlanById(planId);
    if (!plan) {
      return NextResponse.json({ error: 'Invalid plan.' }, { status: 400 });
    }

    // 2. Security Check: Block verification if payment gateway credentials are not configured
    const { isConfigured } = getRazorpayCredentials();
    if (!isConfigured) {
      return NextResponse.json(
        {
          error: 'Online payments are not available yet. Paid plans cannot be activated at this time.',
          paymentsAvailable: false,
        },
        { status: 503 },
      );
    }

    // 3. Cryptographic Signature is strictly required
    if (!signature) {
      return NextResponse.json(
        { error: 'Missing payment signature. This transaction cannot be verified.' },
        { status: 400 },
      );
    }

    // Entitlements come only from verified webhooks. A checkout response
    // must never upsert a subscription, even after a valid payment signature.
    if (
      !offeredPlan(planId) ||
      typeof subscriptionId !== 'string' ||
      !subscriptionId ||
      !verifySubscriptionPaymentSignature({ subscriptionId, paymentId, signature })
    ) {
      return NextResponse.json(
        { error: 'Payment confirmation unavailable. Check Billing.' },
        { status: 400 },
      );
    }
    const { data, error } = await getServiceRoleSupabaseClient()
      .from('payment_transactions')
      .select('status')
      .eq('business_id', businessId)
      .eq('plan_id', plan.id)
      .eq('razorpay_payment_id', paymentId)
      .eq('razorpay_subscription_id', subscriptionId)
      .eq('amount_paise', plan.pricePaise)
      .eq('currency', 'INR')
      .maybeSingle();
    if (error) throw error;
    if (data?.status !== 'captured')
      return NextResponse.json({ success: false, pending: true }, { status: 202 });
    return NextResponse.json({ success: true, planId: plan.id });
  } catch {
    return NextResponse.json({ error: 'Could not confirm your payment yet.' }, { status: 503 });
  }
}
