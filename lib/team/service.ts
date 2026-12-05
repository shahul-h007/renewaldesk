import { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

export type TeamRole = 'owner' | 'manager' | 'staff';

export const BusinessIdQuerySchema = z.object({
  businessId: z.string().uuid('Invalid businessId format.'),
});

export const MemberIdSchema = z.string().uuid('Invalid memberId format.');

export const InviteMemberSchema = z.object({
  businessId: z.string().uuid('Invalid businessId format.'),
  email: z.string().trim().email('Please provide a valid email address.').max(254),
  role: z.enum(['manager', 'staff'], {
    message: 'Invited role must be either manager or staff.',
  }),
});

export const UpdateMemberRoleSchema = z.object({
  businessId: z.string().uuid('Invalid businessId format.'),
  role: z.enum(['owner', 'manager', 'staff'], {
    message: 'Role must be owner, manager, or staff.',
  }),
});

export const RemoveMemberSchema = z.object({
  businessId: z.string().uuid('Invalid businessId format.'),
});

export const ActivitiesQuerySchema = z.object({
  businessId: z.string().uuid('Invalid businessId format.'),
  actionType: z.string().trim().max(64).optional().default('all'),
  search: z.string().trim().max(100).optional().default(''),
  page: z.coerce.number().int().min(1).max(100).optional().default(1),
});

export interface ServiceResult<T = unknown> {
  status: number;
  body: T | { error: string };
}

export interface TeamMemberDto {
  id: string;
  user_id: string;
  email: string;
  full_name: string | null;
  role: TeamRole;
  created_at: string;
}

export function getCanonicalSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://renewaldesk.chronyx.in').replace(/\/$/, '');
}

async function getCallerMembership(
  serviceSupabase: SupabaseClient,
  businessId: string,
  userId: string
): Promise<{ id: string; role: TeamRole } | null> {
  const { data, error } = await serviceSupabase
    .from('business_members')
    .select('id, role')
    .eq('business_id', businessId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return { id: data.id, role: data.role as TeamRole };
}

async function countBusinessOwners(
  serviceSupabase: SupabaseClient,
  businessId: string
): Promise<number> {
  const { count, error } = await serviceSupabase
    .from('business_members')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', businessId)
    .eq('role', 'owner');

  if (error) {
    throw new Error(`Failed to count workspace owners: ${error.message}`);
  }
  return count ?? 0;
}

export async function listTeamMembers(params: {
  serviceSupabase: SupabaseClient;
  callerUserId: string;
  businessId: string;
}): Promise<ServiceResult<{ members: TeamMemberDto[]; callerRole: TeamRole }>> {
  const { serviceSupabase, callerUserId, businessId } = params;

  const membership = await getCallerMembership(serviceSupabase, businessId, callerUserId);
  if (!membership) {
    return { status: 403, body: { error: 'You are not a member of this business workspace.' } };
  }

  const { data: rows, error } = await serviceSupabase
    .from('business_members')
    .select('id, user_id, role, created_at')
    .eq('business_id', businessId)
    .order('created_at', { ascending: true });

  if (error) {
    return { status: 500, body: { error: 'Failed to fetch team members.' } };
  }

  const userIds = Array.from(new Set((rows || []).map((r: any) => r.user_id).filter(Boolean)));
  const profileMap = new Map<string, { email: string; full_name: string | null }>();

  if (userIds.length > 0) {
    const { data: profiles } = await serviceSupabase
      .from('profiles')
      .select('id, email, full_name')
      .in('id', userIds);

    for (const p of profiles || []) {
      profileMap.set(p.id, { email: p.email || '', full_name: p.full_name || null });
    }
  }

  const members: TeamMemberDto[] = (rows || []).map((r: any) => {
    const prof = profileMap.get(r.user_id);
    return {
      id: r.id,
      user_id: r.user_id,
      email: prof?.email || '',
      full_name: prof?.full_name || null,
      role: r.role as TeamRole,
      created_at: r.created_at,
    };
  });

  return { status: 200, body: { members, callerRole: membership.role } };
}

export async function inviteTeamMember(params: {
  serviceSupabase: SupabaseClient;
  callerUserId: string;
  businessId: string;
  email: string;
  role: 'manager' | 'staff';
}): Promise<ServiceResult<{ success: boolean; member: TeamMemberDto }>> {
  const { serviceSupabase, callerUserId, businessId, email, role } = params;

  // Strictly require OWNER role
  const membership = await getCallerMembership(serviceSupabase, businessId, callerUserId);
  if (!membership) {
    return { status: 403, body: { error: 'You are not a member of this business workspace.' } };
  }
  if (membership.role !== 'owner') {
    return { status: 403, body: { error: 'Only workspace owners can invite team members.' } };
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Check if user already exists in profiles
  const { data: existingProfile } = await serviceSupabase
    .from('profiles')
    .select('id, email, full_name')
    .ilike('email', normalizedEmail)
    .maybeSingle();

  let targetUserId: string | null = existingProfile?.id ?? null;
  let targetFullName: string | null = existingProfile?.full_name ?? null;

  if (!targetUserId) {
    const siteUrl = getCanonicalSiteUrl();
    const { data: inviteData, error: inviteError } =
      await serviceSupabase.auth.admin.inviteUserByEmail(normalizedEmail, {
        redirectTo: `${siteUrl}/login`,
        data: { business_id: businessId, role },
      });

    if (inviteError || !inviteData?.user?.id) {
      return {
        status: 400,
        body: { error: inviteError?.message || 'Unable to send invitation to this email address.' },
      };
    }

    targetUserId = inviteData.user.id;
    targetFullName = (inviteData.user.user_metadata?.full_name as string | undefined) || null;
  }

  // Prevent duplicate membership or silent role overwrite
  const { data: duplicate } = await serviceSupabase
    .from('business_members')
    .select('id')
    .eq('business_id', businessId)
    .eq('user_id', targetUserId)
    .maybeSingle();

  if (duplicate) {
    return { status: 409, body: { error: 'This user is already a member of this workspace.' } };
  }

  const { data: inserted, error: insertError } = await serviceSupabase
    .from('business_members')
    .insert({
      business_id: businessId,
      user_id: targetUserId,
      role,
    })
    .select('id, user_id, role, created_at')
    .single();

  if (insertError || !inserted) {
    return { status: 500, body: { error: 'Failed to create team membership record.' } };
  }

  await serviceSupabase.from('activities').insert({
    business_id: businessId,
    actor_user_id: callerUserId,
    action_type: 'MEMBER_INVITED',
    description: `Invited ${normalizedEmail} as ${role}`,
  });

  return {
    status: 201,
    body: {
      success: true,
      member: {
        id: inserted.id,
        user_id: inserted.user_id,
        email: normalizedEmail,
        full_name: targetFullName,
        role: inserted.role as TeamRole,
        created_at: inserted.created_at,
      },
    },
  };
}

export async function updateTeamMemberRole(params: {
  serviceSupabase: SupabaseClient;
  callerUserId: string;
  businessId: string;
  memberId: string;
  newRole: TeamRole;
}): Promise<ServiceResult<{ success: boolean; member: { id: string; role: TeamRole } }>> {
  const { serviceSupabase, callerUserId, businessId, memberId, newRole } = params;

  const membership = await getCallerMembership(serviceSupabase, businessId, callerUserId);
  if (!membership) {
    return { status: 403, body: { error: 'You are not a member of this business workspace.' } };
  }
  if (membership.role !== 'owner') {
    return { status: 403, body: { error: 'Only workspace owners can change member roles.' } };
  }

  const { data: target, error: targetErr } = await serviceSupabase
    .from('business_members')
    .select('id, user_id, role, business_id')
    .eq('id', memberId)
    .eq('business_id', businessId)
    .maybeSingle();

  if (targetErr || !target) {
    return { status: 404, body: { error: 'Team member not found in this workspace.' } };
  }

  if (target.user_id === callerUserId) {
    return { status: 400, body: { error: 'You cannot change your own role.' } };
  }

  if (newRole === 'owner') {
    return { status: 403, body: { error: 'Cannot promote a member to owner via role change.' } };
  }

  if (target.role === 'owner') {
    const ownerCount = await countBusinessOwners(serviceSupabase, businessId);
    if (ownerCount <= 1) {
      return { status: 400, body: { error: 'Cannot demote the last owner of the workspace.' } };
    }
  }

  const { data: updated, error: updateErr } = await serviceSupabase
    .from('business_members')
    .update({ role: newRole })
    .eq('id', memberId)
    .eq('business_id', businessId)
    .select('id, role')
    .single();

  if (updateErr || !updated) {
    return { status: 500, body: { error: 'Failed to update team member role.' } };
  }

  await serviceSupabase.from('activities').insert({
    business_id: businessId,
    actor_user_id: callerUserId,
    action_type: 'MEMBER_ROLE_CHANGED',
    description: `Changed team member role from ${target.role} to ${newRole}`,
  });

  return {
    status: 200,
    body: {
      success: true,
      member: { id: updated.id, role: updated.role as TeamRole },
    },
  };
}

export async function removeTeamMember(params: {
  serviceSupabase: SupabaseClient;
  callerUserId: string;
  businessId: string;
  memberId: string;
}): Promise<ServiceResult<{ success: boolean }>> {
  const { serviceSupabase, callerUserId, businessId, memberId } = params;

  const membership = await getCallerMembership(serviceSupabase, businessId, callerUserId);
  if (!membership) {
    return { status: 403, body: { error: 'You are not a member of this business workspace.' } };
  }
  if (membership.role !== 'owner') {
    return { status: 403, body: { error: 'Only workspace owners can remove team members.' } };
  }

  const { data: target, error: targetErr } = await serviceSupabase
    .from('business_members')
    .select('id, user_id, role, business_id')
    .eq('id', memberId)
    .eq('business_id', businessId)
    .maybeSingle();

  if (targetErr || !target) {
    return { status: 404, body: { error: 'Team member not found in this workspace.' } };
  }

  if (target.user_id === callerUserId) {
    return { status: 400, body: { error: 'You cannot remove yourself from the workspace.' } };
  }

  if (target.role === 'owner') {
    const ownerCount = await countBusinessOwners(serviceSupabase, businessId);
    if (ownerCount <= 1) {
      return { status: 400, body: { error: 'Cannot remove the last owner of the workspace.' } };
    }
  }

  const { error: deleteErr } = await serviceSupabase
    .from('business_members')
    .delete()
    .eq('id', memberId)
    .eq('business_id', businessId);

  if (deleteErr) {
    return { status: 500, body: { error: 'Failed to remove team member.' } };
  }

  await serviceSupabase.from('activities').insert({
    business_id: businessId,
    actor_user_id: callerUserId,
    action_type: 'MEMBER_REMOVED',
    description: `Removed ${target.role} member from workspace`,
  });

  return { status: 200, body: { success: true } };
}
