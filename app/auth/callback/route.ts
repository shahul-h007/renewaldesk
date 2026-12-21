import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { getSafeInternalRedirect } from '@/lib/auth-utils';

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const safeNext = getSafeInternalRedirect(requestUrl.searchParams.get('next'), '/dashboard');

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  if (code) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Check if user has an associated business
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: membership, error: membershipError } = await supabase
          .from('business_members')
          .select('business_id')
          .eq('user_id', user.id)
          .limit(1)
          .maybeSingle();

        // A failed membership query must not be treated as a brand-new account:
        // doing so could encourage creation of duplicate workspaces.
        if (membershipError) {
          return NextResponse.redirect(new URL('/login?error=workspace_lookup_failed', request.url));
        }

        if (!membership && safeNext !== '/supervisor' && safeNext !== '/admin') {
          return NextResponse.redirect(new URL('/onboarding', request.url));
        }
      }
      return NextResponse.redirect(new URL(safeNext, request.url));
    }
  }

  // Return the user to an error page with instructions
  return NextResponse.redirect(new URL('/login?error=auth_callback_failed', request.url));
}
