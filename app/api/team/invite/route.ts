import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';
import { InviteMemberSchema, inviteTeamMember } from '@/lib/team/service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `team_invite:${user.id}:${ip}`,
      limit: 10,
      windowSeconds: 900,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many team invitation requests. Please wait a few minutes before trying again.' },
        { status: 429, headers: { 'Retry-After': '60' } }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = InviteMemberSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid invitation payload.' },
        { status: 400 }
      );
    }

    const serviceSupabase = getServiceRoleSupabaseClient();
    const result = await inviteTeamMember({
      serviceSupabase,
      callerUserId: user.id,
      businessId: parsed.data.businessId,
      email: parsed.data.email,
      role: parsed.data.role,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('POST /api/team/invite error:', err);
    return NextResponse.json({ error: 'Failed to invite team member.' }, { status: 500 });
  }
}
