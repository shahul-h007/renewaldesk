import { notFound, redirect } from 'next/navigation';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { OwnerGate } from './OwnerGate';
import './console.css';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata = { title: 'Operations · RenewalDesk', robots: { index: false, follow: false } };
export default async function AdminPage() {
  if (!isSupabaseConfigured()) notFound();
  const db = await createServerSupabaseClient();
  // Both checks use this request's authenticated client. The RPC independently
  // validates the live session, owner grant and pinned authenticator.
  const [identity, access] = await Promise.all([
    db.auth.getUser(),
    db.rpc('rd_admin_access').abortSignal(AbortSignal.timeout(9000)),
  ]);
  const user = identity.data.user;
  if (identity.error || !user) redirect('/login?redirectTo=%2Fadmin');
  const { data: gate, error: denied } = access;
  if (denied || !gate || !['challenge', 'enrol', 'ready'].includes(gate.state)) notFound();
  return <OwnerGate initial={gate} user={user.id} />;
}
