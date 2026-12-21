import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getSupabaseUrl, getSupabaseAnonKey } from './config';

/**
 * Returns a Supabase client configured for Server Components,
 * Server Actions, and Route Handlers.
 */
export async function createServerSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(values) {
        // Server components read cookies. Middleware persists refreshed sessions.
        try {
          for (const { name, value, options } of values) cookieStore.set(name, value, options);
        } catch {
          // No mutation API during a server component render.
        }
      },
    },
  });
}
