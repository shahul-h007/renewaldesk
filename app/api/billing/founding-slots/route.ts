import { NextResponse } from 'next/server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { FOUNDING_LIFETIME_MAX_SLOTS } from '@/lib/billing/plans';

export const dynamic = 'force-dynamic';

/**
 * Returns only the remaining Founding Lifetime slot count across all workspaces.
 * Uses service_role to count globally without exposing any workspace or subscriber data.
 */
export async function GET() {
  try {
    const supabase = getServiceRoleSupabaseClient();

    const { count, error } = await supabase
      .from('business_subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('is_lifetime', true)
      .eq('status', 'active');

    if (error) {
      console.error('Failed to count founding lifetime slots:', error.code);
      return NextResponse.json({ error: 'Failed to fetch slot count.' }, { status: 500 });
    }

    const remaining = Math.max(0, FOUNDING_LIFETIME_MAX_SLOTS - (count ?? 0));

    return NextResponse.json(
      { remaining },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=300',
        },
      }
    );
  } catch (err) {
    console.error('Founding slots API error:', err);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
