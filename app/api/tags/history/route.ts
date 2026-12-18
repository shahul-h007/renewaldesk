import { NextResponse } from 'next/server';
import { tagToken } from '@/lib/smarttags';
import { tokenHash } from '@/lib/tag-server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';

export async function POST(req: Request) {
  const reply = (status: number, data?: unknown) =>
    NextResponse.json(data ?? {}, { status, headers: { 'Cache-Control': 'private, no-store' } });
  if (
    req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    Number(req.headers.get('content-length')) > 2048
  )
    return reply(400);
  try {
    const body = await req.json().catch(() => null);
    if (
      typeof body?.token !== 'string' ||
      !tagToken.test(body.token) ||
      typeof body?.code !== 'string' ||
      !/^[0-9A-F]{12}$/.test(body.code)
    )
      return reply(400);
    const limit = await checkRateLimit({
      key: 'tag-history:' + getClientIp(req),
      limit: 20,
      windowSeconds: 900,
    });
    if (!limit.success) return reply(429);
    const { data, error } = await getServiceRoleSupabaseClient().rpc('rd_tag_dates', {
      hash: tokenHash(body.token),
      challenge: tokenHash(body.code),
    });
    if (error) return reply(503);
    return data ? reply(200, data) : reply(403);
  } catch {
    return reply(503);
  }
}
