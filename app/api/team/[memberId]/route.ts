import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';
import {
  MemberIdSchema,
  UpdateMemberRoleSchema,
  RemoveMemberSchema,
  updateTeamMemberRole,
  removeTeamMember,
} from '@/lib/team/service';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  { params }: { params: { memberId: string } }
) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `team_role:${user.id}:${ip}`,
      limit: 20,
      windowSeconds: 900,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many role update requests. Please wait a few minutes.' },
        { status: 429, headers: { 'Retry-After': '60' } }
      );
    }

    const parsedMemberId = MemberIdSchema.safeParse(params?.memberId);
    if (!parsedMemberId.success) {
      return NextResponse.json({ error: 'Invalid member ID.' }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = UpdateMemberRoleSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: parsedBody.error.issues[0]?.message || 'Invalid role update payload.' },
        { status: 400 }
      );
    }

    const serviceSupabase = getServiceRoleSupabaseClient();
    const result = await updateTeamMemberRole({
      serviceSupabase,
      callerUserId: user.id,
      businessId: parsedBody.data.businessId,
      memberId: parsedMemberId.data,
      newRole: parsedBody.data.role,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('PATCH /api/team/[memberId] error:', err);
    return NextResponse.json({ error: 'Failed to update team member role.' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { memberId: string } }
) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const ip = getClientIp(request);
    const rateLimit = await checkRateLimit({
      key: `team_remove:${user.id}:${ip}`,
      limit: 20,
      windowSeconds: 900,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: 'Too many member removal requests. Please wait a few minutes.' },
        { status: 429, headers: { 'Retry-After': '60' } }
      );
    }

    const parsedMemberId = MemberIdSchema.safeParse(params?.memberId);
    if (!parsedMemberId.success) {
      return NextResponse.json({ error: 'Invalid member ID.' }, { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const rawBody = await request.json().catch(() => null);
    const parsedInput = RemoveMemberSchema.safeParse({
      businessId: rawBody?.businessId ?? searchParams.get('businessId'),
    });

    if (!parsedInput.success) {
      return NextResponse.json(
        { error: parsedInput.error.issues[0]?.message || 'Invalid businessId.' },
        { status: 400 }
      );
    }

    const serviceSupabase = getServiceRoleSupabaseClient();
    const result = await removeTeamMember({
      serviceSupabase,
      callerUserId: user.id,
      businessId: parsedInput.data.businessId,
      memberId: parsedMemberId.data,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('DELETE /api/team/[memberId] error:', err);
    return NextResponse.json({ error: 'Failed to remove team member.' }, { status: 500 });
  }
}
