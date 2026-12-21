import { createHash } from 'node:crypto';
// Run from a separate, trusted scheduler. No HTTP handler or browser uses this credential.
import { createClient } from '@supabase/supabase-js';
import {
  readMetrics,
  drain,
  syncPayment,
  recheckPayment,
  type Recheck,
  type Job,
  type Run,
} from '../lib/ops-jobs';
import { ownerNotice, noticeDelivery, requireAccepted } from '../lib/owner-notices';
import { pathToFileURL } from 'node:url';
export async function runWorker(env: NodeJS.ProcessEnv, fetcher: typeof fetch) {
  const site = env.NEXT_PUBLIC_SITE_URL || '',
    dbUrl = env.NEXT_PUBLIC_SUPABASE_URL || '',
    key = env.SUPABASE_SERVICE_ROLE_KEY || '';
  const bearer = (user: string, secret: string) =>
    'Basic ' + Buffer.from(user + ':' + secret).toString('base64');
  const request = async (url: string, init: RequestInit = {}) => {
    const response = await fetcher(url, {
      ...init,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw Error('Provider unavailable');
    return response;
  };

  // Never let a test capture settle a real pack or send an operator email from a rehearsal.
  // Pin the disposable database separately so a copied database URL cannot switch the target.
  const rehearsal =
    env.RD_PACK_PAYMENTS === 'test' || !!env.RD_TEST_WORKSPACE || !!env.RD_TEST_PROJECT_REF;
  if (
    env.RD_OPS_WORKER !== 'enabled' ||
    env.VERCEL ||
    env.RD_STAGE_PROJECT_REF ||
    (rehearsal &&
      (env.RD_TEST_WORKSPACE !== 'disposable' ||
        !/^[a-z0-9]{20}$/.test(env.RD_TEST_PROJECT_REF || '') ||
        dbUrl !== 'https://' + env.RD_TEST_PROJECT_REF + '.supabase.co' ||
        (!!env.RD_PACK_PAYMENTS && env.RD_PACK_PAYMENTS !== 'test') ||
        (!!env.RD_ALERT_TO && env.RD_ALERT_TO !== 'delivered@resend.dev'))) ||
    createHash('sha256').update(dbUrl).digest('hex') === 'c883c59a5871abeb0f585591cc868cab2def5e41b47d73cb0a0ed9f750c9fa6e' ||
    dbUrl === 'https://stagefixture00000000.supabase.co' ||
    !/^https:\/\/[a-z0-9.-]+$/.test(site) ||
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(dbUrl) ||
    !key
  )
    throw Error('Worker disabled');
  const client = createClient(dbUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetcher },
  });
  const run: Run = async (op, args = {}) => {
    const req =
      op === 'claim' ? client.rpc('rd_claim_owner_notice') : client.rpc('rd_ops_worker', { op, args });
    const { data, error } = await req.abortSignal(AbortSignal.timeout(12000));
    if (error) throw Error('Worker store unavailable');
    return data;
  };
  const recheck: Run = async (op, args = {}) => {
    const { data, error } = await client
      .rpc('rd_recheck_refill', { op, args })
      .abortSignal(AbortSignal.timeout(12000));
    if (error) throw Error('Recheck unavailable');
    return data;
  };
  let failures = 0;
  const check = async () => {
    const start = Date.now();
    try {
      await request(site + '/', { method: 'HEAD' });
      return Date.now() - start;
    } catch {
      return -1;
    }
  };
  const ms = await check();
  async function email(id: string, value: ReturnType<typeof ownerNotice>) {
    if (!env.RESEND_API_KEY || !env.RD_ALERT_FROM || !env.RD_ALERT_TO) throw Error('Email off');
    const delivery = noticeDelivery(
      {
        project: new URL(dbUrl).hostname.split('.')[0],
        site,
        from: env.RD_ALERT_FROM,
        to: env.RD_ALERT_TO,
      },
      id,
      value,
    );
    const receipt = await request('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': delivery.key,
      },
      body: JSON.stringify(delivery.body),
    });
    requireAccepted(await receipt.json());
  }
  const confirmedMs = ms < 0 ? await check() : ms;
  if (confirmedMs < 0) {
    // Send even if the database itself is unavailable. One notification per clock hour.
    await email(
      'offline-' + Math.floor(Date.now() / 3600000),
      ownerNotice('Site check failed', '00000000'),
    ).catch(() => {
      failures++;
    });
  }
  const scrape = async () =>
    (
      await request(dbUrl + '/customer/v1/privileged/metrics', {
        headers: { Authorization: bearer('service_role', key) },
      })
    ).text();
  let metrics = {};
  if (env.RD_OPS_METRICS === 'enabled') {
    try {
      const first = await scrape();
      await new Promise((r) => setTimeout(r, 3000));
      metrics = readMetrics(first, await scrape());
    } catch {
      failures++;
    }
  }
  await run('sample', { ms: confirmedMs, ...metrics });
  if (env.RD_PACK_PAYMENTS === 'test' || env.RD_PACK_PAYMENTS === 'live') {
    const id = env.RAZORPAY_KEY_ID || '',
      secret = env.RAZORPAY_KEY_SECRET || '';
    if (!id.startsWith('rzp_' + env.RD_PACK_PAYMENTS + '_') || !secret) failures++;
    else {
      const api = async (path: string, payload?: Record<string, unknown>) =>
        (
          await request('https://api.razorpay.com/v1' + path, {
            headers: { Authorization: bearer(id, secret), 'Content-Type': 'application/json' },
            method: payload ? 'POST' : 'GET',
            body: payload ? JSON.stringify(payload) : undefined,
          })
        ).json();
      const outstanding: Recheck[] = await recheck('list');
      for (const order of outstanding) {
        try {
          await recheckPayment(order, api, recheck);
        } catch {
          failures++;
        }
      }
      const jobs: Job[] = await run('payments');
      const paymentStore: Run = (op, args) => (op === 'may_create' ? recheck(op, args) : run(op, args));
      for (const job of jobs) {
        try {
          await syncPayment(job, api, paymentStore);
        } catch {
          failures++;
        }
      }
    }
  }
  if (env.RESEND_API_KEY && env.RD_ALERT_FROM && env.RD_ALERT_TO) {
    failures += await drain(run, async (id, event, ref, counts) => {
      await email('notice-' + id, ownerNotice(event, ref, counts));
    });
  } else console.warn('Email is disabled. Check the owner inbox directly.');
  if (failures) throw Error('Some checks failed');
  console.log('Operations sweep finished.');
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  runWorker(process.env, fetch).catch(() => {
    console.error('Operations sweep incomplete. Check provider configuration and monitoring.');
    process.exitCode = 1;
  });
