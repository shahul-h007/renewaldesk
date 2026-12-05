import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { BusinessIdQuerySchema, listTeamMembers } from '@/lib/team/service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const parsed = BusinessIdQuerySchema.safeParse({
      businessId: searchParams.get('businessId'),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid businessId parameter.' },
        { status: 400 }
      );
    }

    const serviceSupabase = getServiceRoleSupabaseClient();
    const result = await listTeamMembers({
      serviceSupabase,
      callerUserId: user.id,
      businessId: parsed.data.businessId,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('GET /api/team error:', err);
    return NextResponse.json({ error: 'Failed to load team members.' }, { status: 500 });
  }
}
