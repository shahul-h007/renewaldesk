import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import {
  generateInvoiceHtml,
  createInvoiceFromPayment,
  BusinessInvoiceSettings,
} from '@/lib/invoice/generate';
import { getPlanById } from '@/lib/billing/plans';

export const dynamic = 'force-dynamic';

const UuidOrRazorpayIdSchema = z.union([
  z.string().uuid(),
  z.string().regex(/^pay_[A-Za-z0-9]{10,40}$/),
]);

const FormatQuerySchema = z.enum(['pdf', 'html']).optional();

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const parsedId = UuidOrRazorpayIdSchema.safeParse(params?.id);
    if (!parsedId.success) {
      return NextResponse.json({ error: 'Invalid invoice identifier.' }, { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const rawFormat = searchParams.get('format') ?? undefined;
    const parsedFormat = FormatQuerySchema.safeParse(rawFormat);
    if (!parsedFormat.success) {
      return NextResponse.json({ error: 'Invalid format parameter.' }, { status: 400 });
    }

    // 1. Verify authentication
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const serviceSupabase = getServiceRoleSupabaseClient();

    // 2. Fetch payment transaction by UUID or Razorpay payment ID
    const isUuid = z.string().uuid().safeParse(parsedId.data).success;
    const { data: payment, error: paymentError } = await serviceSupabase
      .from('payment_transactions')
      .select('*')
      .eq(isUuid ? 'id' : 'razorpay_payment_id', parsedId.data)
      .maybeSingle();

    if (paymentError) throw paymentError;
    if (!payment) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    // 3. Verify user belongs to the invoice's business (owner or manager for billing records)
    const { data: membership, error: memberErr } = await serviceSupabase
      .from('business_members')
      .select('role')
      .eq('business_id', payment.business_id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memberErr || !membership) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    if (membership.role !== 'owner' && membership.role !== 'manager') {
      return NextResponse.json(
        { error: 'Only workspace owners or managers can access billing invoices.' },
        { status: 403 }
      );
    }

    // 4. Fetch business details
    const { data: business, error: bizError } = await serviceSupabase
      .from('businesses')
      .select('*')
      .eq('id', payment.business_id)
      .maybeSingle();

    if (bizError) throw bizError;
    if (!business) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404 });
    }

    const plan = getPlanById(payment.plan_id);
    const planName = plan?.name || payment.plan_id;

    // 5. Compute invoice sequence number for this business
    const { count } = await serviceSupabase
      .from('payment_transactions')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', payment.business_id)
      .lte('created_at', payment.created_at);

    const invoiceSequence = count || 1;

    const invoiceData = createInvoiceFromPayment(payment, business, planName, invoiceSequence);

    const settings: BusinessInvoiceSettings = {
      businessName: business.name || 'RenewalDesk Customer',
      address: business.address || '',
      phone: business.phone || '',
      email: business.email || '',
      gstin: business.gstin || undefined,
      bankName: business.bank_name || undefined,
      accountNumber: business.account_number || undefined,
      ifscCode: business.ifsc_code || undefined,
      upiId: business.upi_id || undefined,
    };

    const html = generateInvoiceHtml(invoiceData, settings);
    const headers: Record<string, string> = {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    };

    if (parsedFormat.data === 'pdf') {
      headers['Content-Disposition'] = `attachment; filename="invoice-${invoiceData.invoiceNumber}.html"`;
    }

    return new NextResponse(html, { headers });
  } catch (err) {
    console.error('Invoice generation error:', err);
    return NextResponse.json({ error: 'Failed to generate invoice' }, { status: 500 });
  }
}
