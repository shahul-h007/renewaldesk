import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tagDatabase } from './tag-db';
import { parseMetrics } from '../supabase/functions/staging-health/metrics.mjs';
import { run } from '../supabase/functions/staging-health/index.mjs';

const data = (scale: number) => `node_cpu_seconds_total{cpu="0",mode="user"} ${scale * 50}
node_cpu_seconds_total{cpu="0",mode="system"} ${scale * 10}
node_cpu_seconds_total{cpu="0",mode="idle"} ${scale * 240}
node_cpu_seconds_total{cpu="0",mode="guest"} 3000000
node_memory_MemTotal_bytes{project="test"} 100
node_memory_MemAvailable_bytes 35
node_filesystem_size_bytes{device="a",mountpoint="/data"} 1000
node_filesystem_avail_bytes{device="a",mountpoint="/data"} 600
node_filesystem_size_bytes{mountpoint="/"} 2000
node_filesystem_avail_bytes{mountpoint="/"} 1`;
async function check() {
  assert.equal(parseMetrics('').counters.disk, null);
  assert.deepEqual(parseMetrics(data(1)).counters, { total: 300, idle: 240, cores: 1, disk: 40, memory: 65 });
  const db = await tagDatabase();
  try {
    await db.exec(`
   create schema net;
   create function net.http_post(url text,body jsonb,params jsonb default null,headers jsonb default null,timeout_milliseconds integer default 18000) returns bigint language sql as $$select 5::bigint$$;
   create function rd_ops.collect_staging_health() returns boolean language sql as $$select true$$;
 `);
    await db.exec(readFileSync('supabase/staging/monitor.sql', 'utf8'));
    await db.exec(readFileSync('supabase/staging/monitor-guard.sql', 'utf8'));
    const stub = (role: string, ref = 'stagefixture00000000') =>
      'eyJ9.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.fixture';
    for (const key of ['private', stub('service_role'), stub('anon', 'wrong')]) {
      await assert.rejects(db.query('update rd_ops.staging_monitor set gateway=$1', [key]), {
        code: '23514',
      });
    }
    await db.query('update rd_ops.staging_monitor set gateway=$1', [stub('anon')]);
    const endpoint = 'https://stagefixture00000000.supabase.co';
    const env = (n: string) => (n === 'SUPABASE_URL' ? endpoint : 'test-only');
    const proof = 'a'.repeat(64);
    const request = (tick: string) =>
      new Request('https://example.invalid', { method: 'POST', headers: { 'x-rd-tick': tick } });
    const hash = createHash('sha256').update(proof).digest('hex');
    for (const role of ['anon', 'authenticated']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query('select public.rd_claim_staging_tick($1)', [hash]), { code: '42501' });
      await assert.rejects(db.query("select public.rd_record_staging_tick($1,'{}')", [hash]), {
        code: '42501',
      });
      await db.exec('reset role');
    }
    let reads = 0;
    const send = async (url: string, init: RequestInit) => {
      assert.equal(init.redirect, 'error');
      assert.equal(new URL(url).origin, endpoint);
      if (url.endsWith('/metrics')) {
        reads++;
        return new Response(data(2));
      }
      const args = JSON.parse(String(init.body));
      const result = url.endsWith('/rd_claim_staging_tick')
        ? await db.query<{ ok: boolean }>('select public.rd_claim_staging_tick($1) as ok', [args.proof_hash])
        : await db.query<{ ok: boolean }>('select public.rd_record_staging_tick($1,$2::jsonb) as ok', [
            args.proof_hash,
            JSON.stringify(args.counters),
          ]);
      return Response.json(result.rows[0].ok);
    };
    await db.exec(
      "select rd_ops.collect_staging_health();update rd_ops.staging_monitor set ticket=decode('" +
        hash +
        "','hex'),tick=(select max(at) from rd_ops.samples),enabled=true,cpu_total=300,cpu_idle=240,cores=1,cpu_at=(select max(at) from rd_ops.samples)-interval '5 minutes';set role service_role",
    );
    assert.equal((await run(request(''), env, send)).status, 403);
    assert.equal((await run(request('b'.repeat(64)), env, send)).status, 403);
    assert.equal((await run(request(proof), () => '', send)).status, 503);
    assert.equal(reads, 0);
    const success = await run(request(proof), env, send);
    assert.equal(success.status, 204);
    assert.equal(await success.text(), '');
    assert.equal((await run(request(proof), env, send)).status, 403);
    assert.equal(reads, 1);
    await db.exec('reset role');
    assert.deepEqual(
      (await db.query('select cpu::float8,memory::float8,disk::float8 from rd_ops.samples')).rows,
      [{ cpu: 20, memory: 65, disk: 40 }],
    );
    await db.query(
      "update rd_ops.staging_monitor set ticket=decode($1,'hex'),tick=now()-interval '4 minutes'",
      [hash],
    );
    assert.equal((await run(request(proof), env, send)).status, 403);
    console.log(
      'PASS: staging-only endpoint, private RPC permissions, expired and replayed requests, CPU deltas and disk selection.',
    );
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.where?.slice(0, 120));
  process.exitCode = 1;
});
