import { NextResponse } from 'next/server';
import { requestFields, tagToken } from '@/lib/smarttags';
import { portal } from '@/lib/tag-server';
import { checkRateLimit, getClientIp } from '@/lib/rate-limiter';

export async function POST(req: Request) {
  const reply = (status: number, reference?: string) =>
    NextResponse.json({ reference }, { status, headers: { 'Cache-Control': 'no-store' } });
  if (
    req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    Number(req.headers.get('content-length')) > 2048
  )
    return reply(400);
  try {
    const body = await req.json().catch(() => null);
    const fields = requestFields(body);
    if (!fields || typeof body.token !== 'string' || !tagToken.test(body.token)) return reply(400);
    const limit = await checkRateLimit({
      key: 'tag-request:' + getClientIp(req),
      limit: 12,
      windowSeconds: 900,
    });
    if (!limit.success) return reply(429);
    const result = await portal(body.token, fields);
    if (result?.limited) return reply(429);
    return result?.reference ? reply(200, result.reference) : reply(404);
  } catch {
    return reply(503);
  }
}
