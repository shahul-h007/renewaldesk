import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseUrl, getSupabaseAnonKey, isSupabaseConfigured } from './config';

import { getSafeInternalRedirect } from '../auth-utils';

/**
 * Refreshes auth sessions and protects operational routes.
 * Ensures unauthenticated visitors cannot access protected business workspaces.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const pathname = request.nextUrl.pathname;

  if (
    pathname.startsWith('/t/') ||
    pathname === '/api/tags/request' ||
    pathname === '/api/tags/history' ||
    pathname === '/api/tags/register'
  )
    return response;

  // This GET handler refreshes its own session and checks membership before
  // reading workspace data. Avoid a second Auth round trip for the same request.
  if (pathname === '/api/billing/usage' && request.method === 'GET') return response;

  // Protected operational routes requiring authentication
  const isProtectedPath = [
    '/dashboard',
    '/admin',
    '/support',
    '/customers',
    '/services',
    '/smarttags',
    '/supervisor',
    '/results',
    '/templates',
    '/import',
    '/settings',
    '/billing',
    '/onboarding',
  ].some((path) => pathname === path || pathname.startsWith(`${path}/`));

  // Auth pages (login, signup, forgot-password)
  const isAuthPath = ['/login', '/signup', '/forgot-password'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  // If Supabase is not configured, fail-closed for protected operational paths
  if (!isSupabaseConfigured()) {
    if (isProtectedPath) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = '/login';
      redirectUrl.searchParams.set('setup', 'required');
      const redirected = NextResponse.redirect(redirectUrl);
      for (const cookie of response.cookies.getAll()) redirected.cookies.set(cookie);
      return redirected;
    }
    return response;
  }

  const supabase = createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        for (const { name, value } of values) request.cookies.set(name, value);
        const previous = response.cookies.getAll();
        response = NextResponse.next({ request: { headers: request.headers } });
        for (const cookie of previous) response.cookies.set(cookie);
        for (const { name, value, options } of values) response.cookies.set(name, value, options);
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Redirect unauthenticated user trying to access protected paths
  if (!user && isProtectedPath) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    const destination = request.nextUrl.clone();
    destination.searchParams.delete('_rsc');
    redirectUrl.search = '';
    redirectUrl.searchParams.set('redirectTo', pathname + destination.search);
    const redirected = NextResponse.redirect(redirectUrl);
    for (const cookie of response.cookies.getAll()) redirected.cookies.set(cookie);
    return redirected;
  }

  // Redirect authenticated user trying to access login/signup pages
  if (user && isAuthPath) {
    const rawRedirect = request.nextUrl.searchParams.get('redirectTo');
    const safeTarget = getSafeInternalRedirect(rawRedirect);
    const redirectUrl = new URL(safeTarget, request.url);
    const redirected = NextResponse.redirect(redirectUrl);
    for (const cookie of response.cookies.getAll()) redirected.cookies.set(cookie);
    return redirected;
  }

  return response;
}
