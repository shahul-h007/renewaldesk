import { parseMetrics } from './metrics.mjs';
const origin = 'https://stagefixture00000000.supabase.co';
const response = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export async function run(req, env, send) {
  const proof = req.headers.get('x-rd-tick');
  if (req.method !== 'POST' || !proof || !/^[0-9a-f]{64}$/.test(proof)) return response(403);
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || env('SUPABASE_URL') !== origin) return response(503);
  const rpc = async (name, args) => {
    const result = await send(origin + '/rest/v1/rpc/' + name, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!result.ok) throw new Error('RPC failed');
    return (await result.json()) === true;
  };
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(proof));
    const proof_hash = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
    if (!(await rpc('rd_claim_staging_tick', { proof_hash }))) return response(403);
    const metrics = await send(origin + '/customer/v1/privileged/metrics', {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
      cache: 'no-store',
      headers: { Authorization: 'Basic ' + btoa('service_role:' + key) },
    });
    if (!metrics.ok) return response(502);
    const { counters } = parseMetrics(await metrics.text());
    if (counters.memory == null && counters.disk == null && counters.total == null) return response(424);
    return response((await rpc('rd_record_staging_tick', { proof_hash, counters })) ? 204 : 409);
  } catch {
    return response(503);
  }
}
if (typeof Deno !== 'undefined') Deno.serve((req) => run(req, (k) => Deno.env.get(k), fetch));
