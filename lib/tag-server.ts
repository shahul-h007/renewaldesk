import { createHash } from 'node:crypto';
import { getServiceRoleSupabaseClient } from './supabase/service-role';
import { tagToken, type Submission } from './smarttags';

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export async function portal(token: string, submission?: Submission) {
  if (!tagToken.test(token)) return null;
  const { data, error } = await getServiceRoleSupabaseClient().rpc('rd_tag_portal', {
    hash: tokenHash(token),
    submission: submission ?? null,
  });
  if (error) throw new Error('Service unavailable');
  return data;
}
