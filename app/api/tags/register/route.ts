import { NextResponse } from 'next/server';
import { mobile, tagToken } from '@/lib/smarttags';
import { tokenHash } from '@/lib/tag-server';
import { getServiceRoleSupabaseClient } from '@/lib/supabase/service-role';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';

export async function POST(req: Request) {
  const reply = (status: number) =>
    NextResponse.json({ success: status === 200 }, { status, headers: { 'Cache-Control': 'no-store' } });
  if (
    req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    Number(req.headers.get('content-length')) > 2048
  )
    return reply(400);
  try {
    const data = await req.json().catch(() => null);
    if (
      typeof data?.token !== 'string' ||
      !tagToken.test(data.token) ||
      typeof data.code !== 'string' ||
      !/^[0-9A-F]{12}$/.test(data.code) ||
      data.consent !== true ||
      !mobile(data.phone) ||
      typeof data.name !== 'string' ||
      typeof data.appliance !== 'string' ||
      data.name.trim().length < 2 ||
      data.name.length > 60 ||
      data.appliance.trim().length < 2 ||
      data.appliance.length > 80
    )
      return reply(400);
    const limit = await checkRateLimit({
      key: 'tag-setup:' + getClientIp(req),
      limit: 12,
      windowSeconds: 900,
    });
    if (!limit.success) return reply(429);
    const result = await getServiceRoleSupabaseClient().rpc('rd_tag_enrol', {
      hash: tokenHash(data.token),
      challenge: tokenHash(data.code),
      details: {
        name: data.name.trim(),
        phone: mobile(data.phone),
        appliance: data.appliance.trim(),
        consent: true,
      },
    });
    if (result.error) return reply(503);
    return reply(result.data === true ? 200 : 403);
  } catch {
    return reply(503);
  }
}
