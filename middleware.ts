import { type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  const privatePage = /^\/(admin|support)(?:\/|$)/.test(request.nextUrl.pathname);
  let policy = '';
  if (privatePage && request.nextUrl.pathname.startsWith('/admin')) {
    const nonce = btoa(crypto.randomUUID());
    const backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co')
      .origin;
    const development = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';
    policy = [
      "default-src 'none'",
      "script-src 'self' 'nonce-" + nonce + "'" + development,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self' " + backend,
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
    request.headers.set('Content-Security-Policy', policy);
    request.headers.set('x-nonce', nonce);
  }
  const result = await updateSession(request);
  if (privatePage) {
    result.headers.set('Cache-Control', 'private, no-store, max-age=0');
    result.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    result.headers.set('Referrer-Policy', 'no-referrer');
    if (policy) result.headers.set('Content-Security-Policy', policy);
  }
  return result;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public assets
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
