import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { ActivitiesQuerySchema } from '@/lib/team/service';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

export async function GET(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const parsed = ActivitiesQuerySchema.safeParse({
      businessId: searchParams.get('businessId'),
      actionType: searchParams.get('actionType') ?? 'all',
      search: searchParams.get('search') ?? '',
      page: searchParams.get('page') ?? 1,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid query parameters.' },
        { status: 400 }
      );
    }

    const { businessId, actionType, search, page } = parsed.data;
    const serviceSupabase = getServiceRoleSupabaseClient();

    // Verify caller belongs to this business
    const { data: membership, error: memberErr } = await serviceSupabase
      .from('business_members')
      .select('role')
      .eq('business_id', businessId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (memberErr || !membership) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    let query = serviceSupabase
      .from('activities')
      .select('id, action_type, description, created_at, actor_user_id, customer_id')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });

    if (actionType && actionType !== 'all') {
      query = query.eq('action_type', actionType);
    }

    if (search) {
      // Escape LIKE wildcards and query safely without string-built .or() filters
      const safeLike = search.replace(/[%_\\]/g, '\\$&');
      query = query.ilike('description', `%${safeLike}%`);
    }

    const from = (page - 1) * PAGE_SIZE;
    const to = page * PAGE_SIZE - 1;
    const { data: rows, error } = await query.range(from, to);

    if (error) {
      return NextResponse.json({ error: 'Failed to load activity log.' }, { status: 500 });
    }

    const actorIds = Array.from(new Set((rows || []).map((r: any) => r.actor_user_id).filter(Boolean)));
    const customerIds = Array.from(new Set((rows || []).map((r: any) => r.customer_id).filter(Boolean)));

    const emailByActor = new Map<string, string>();
    if (actorIds.length > 0) {
      const { data: profiles } = await serviceSupabase
        .from('profiles')
        .select('id, email')
        .in('id', actorIds);

      for (const p of profiles || []) {
        if (p.email) emailByActor.set(p.id, p.email);
      }
    }

    const nameByCustomer = new Map<string, string>();
    if (customerIds.length > 0) {
      const { data: custs } = await serviceSupabase
        .from('customers')
        .select('id, name')
        .eq('business_id', businessId)
        .in('id', customerIds);

      for (const c of custs || []) {
        if (c.name) nameByCustomer.set(c.id, c.name);
      }
    }

    const activities = (rows || []).map((a: any) => ({
      id: a.id,
      action_type: a.action_type,
      description: a.description,
      created_at: a.created_at,
      user_email: a.actor_user_id ? emailByActor.get(a.actor_user_id) || null : null,
      customer_name: a.customer_id ? nameByCustomer.get(a.customer_id) || null : null,
    }));

    return NextResponse.json({ activities });
  } catch (err) {
    console.error('GET /api/activities error:', err);
    return NextResponse.json({ error: 'Failed to load activity log.' }, { status: 500 });
  }
}
