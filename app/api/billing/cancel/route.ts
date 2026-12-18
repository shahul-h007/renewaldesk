import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { getRazorpayInstance } from '@/lib/billing/razorpay';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    // Rate Limiting: 5 cancellation requests per hour per user/IP
    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `cancel_sub:${user.id}:${ip}`,
      limit: 5,
      windowSeconds: 3600,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many cancellation requests. Please wait before trying again.' },
        { status: 429, headers: { 'Retry-After': '300' } }
      );
    }

    const { businessId } = await request.json();
    if (!businessId) {
      return NextResponse.json({ error: 'Missing businessId.' }, { status: 400 });
    }

    // Verify owner role
    const { data: membership } = await supabase
      .from('business_members')
      .select('role')
      .eq('business_id', businessId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!membership || membership.role !== 'owner') {
      return NextResponse.json({ error: 'Only the business owner can cancel a subscription.' }, { status: 403 });
    }

    const { data: sub } = await supabase
      .from('business_subscriptions')
      .select('*')
      .eq('business_id', businessId)
      .maybeSingle();

    if (!sub || !sub.razorpay_subscription_id) {
      return NextResponse.json({ error: 'No active recurring subscription found to cancel.' }, { status: 404 });
    }

    if (sub.is_lifetime) {
      return NextResponse.json({ error: 'Founding Lifetime plans do not have recurring billing and cannot be cancelled.' }, { status: 400 });
    }

    if(sub.cancel_at_period_end)return NextResponse.json({success:true});
    const adminClient=getServiceRoleSupabaseClient();
    try {
      await getRazorpayInstance().subscriptions.cancel(sub.razorpay_subscription_id, true);
    } catch {
      return NextResponse.json({error:'Cancellation could not be confirmed with Razorpay. Please contact support.'},{status:502});
    }
    const saved=await adminClient.from('business_subscriptions')
      .update({cancel_at_period_end:true,updated_at:new Date().toISOString()})
      .eq('business_id',businessId).eq('razorpay_subscription_id',sub.razorpay_subscription_id).select('id').single();
    if(saved.error || !saved.data)return NextResponse.json({error:'Cancellation sent to Razorpay. Contact support to reconcile your account.'},{status:503});

    // Record activity
    await supabase.from('activities').insert({
      business_id: businessId,
      actor_user_id: user.id,
      action_type: 'SUBSCRIPTION_CANCEL_REQUESTED',
      description: 'Requested subscription cancellation at the end of the current billing cycle.',
    });

    return NextResponse.json({
      success: true,
      message: 'Subscription has been set to cancel at the end of the current billing cycle. Your access remains active until then.',
    });
  } catch (err: any) {
    console.error('Cancellation error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to cancel subscription.' }, { status: 500 });
  }
}
