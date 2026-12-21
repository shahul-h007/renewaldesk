import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runWorker } from '../scripts/ops-worker';

async function check() {
  const config: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    RD_OPS_WORKER: 'enabled',
    NEXT_PUBLIC_SITE_URL: 'https://desk.example.invalid',
    NEXT_PUBLIC_SUPABASE_URL: 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-only',
    RD_ALERT_TO: 'delivered@resend.dev',
    RD_TEST_WORKSPACE: 'disposable',
    RD_TEST_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
    RD_ALERT_FROM: 'monitor@example.invalid',
    RESEND_API_KEY: 'fixture-not-real',
    RD_PACK_PAYMENTS: 'test',
    RAZORPAY_KEY_ID: 'rzp_test_fixture',
    RAZORPAY_KEY_SECRET: 'fake',
  };
  let checks = 0,
    attempts = 0,
    claims = 0,
    acknowledgements = 0,
    lookup = 0;
  let sample: number | undefined;
  let returnReceipt = true;
  const pack = randomUUID();
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === config.NEXT_PUBLIC_SITE_URL) {
      assert.equal(init?.method, 'HEAD');
      assert.equal(init?.redirect, 'error');
      checks++;
      return new Response(null, { status: checks === 1 ? 503 : 200 });
    }
    if (url.hostname === 'api.resend.com') {
      attempts++;
      assert.equal(init?.redirect, 'error');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('Idempotency-Key'), 'rd-aaaaaaaaaaaaaaaaaaaa-notice-28');
      const body = JSON.parse(String(init.body));
      assert.deepEqual(body.to, ['delivered@resend.dev']);
      assert.match(body.text, /ABCDEF12/);
      assert.ok(!body.text.includes(pack));
      return Response.json(returnReceipt ? { id: randomUUID() } : {});
    }
    if (url.hostname === 'api.razorpay.com') {
      lookup++;
      assert.equal(init?.redirect, 'error');
      assert.equal(url.pathname, '/v1/payment_links/plink_Fixture');
      assert.equal(init?.method, 'GET');
      return Response.json({
        id: 'plink_Fixture',
        amount: 49900,
        amount_paid: 0,
        currency: 'INR',
        accept_partial: false,
        reference_id: pack,
        status: 'created',
        payments: null,
      });
    }
    assert.equal(url.origin, config.NEXT_PUBLIC_SUPABASE_URL);
    const rpc = url.pathname.split('/').pop();
    if (rpc === 'rd_claim_owner_notice') {
      return Response.json(
        claims++ === 0
          ? { id: 28, event: 'New order for 50 stickers', lease: 'test-lease', ref: 'abcdef12' }
          : null,
      );
    }
    if (rpc === 'rd_recheck_refill') return Response.json([]);
    assert.equal(rpc, 'rd_ops_worker');
    const { op, args } = JSON.parse(String(init?.body));
    if (op === 'payments') return Response.json([{ pack, payment_link: 'plink_Fixture' }]);
    if (op === 'sample') sample = args.ms;
    else if (op === 'sent') {
      assert.deepEqual(args, { id: 28, lease: 'test-lease' });
      acknowledgements++;
    } else throw Error('Unexpected operation');
    return Response.json({ ok: true });
  };
  for (const patch of [
    { RD_STAGE_PROJECT_REF: 'stage' },
    { RD_TEST_WORKSPACE: undefined },
    { RD_TEST_PROJECT_REF: undefined },
    { RD_TEST_PROJECT_REF: 'bbbbbbbbbbbbbbbbbbbb' },
    { RD_ALERT_TO: 'owner@example.invalid' },
    { RD_PACK_PAYMENTS: 'live', RAZORPAY_KEY_ID: 'rzp_live_fixture' },
    {
      RD_TEST_PROJECT_REF: 'stagefixture00000000',
      NEXT_PUBLIC_SUPABASE_URL: 'https://stagefixture00000000.supabase.co',
    },
    { VERCEL: '1' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://stagefixture00000000.supabase.co' },
    { RD_OPS_WORKER: 'disabled' },
  ]) {
    await assert.rejects(runWorker({ ...config, ...patch }, fake), /disabled/);
  }
  assert.equal(checks, 0);
  await runWorker(config, fake);
  assert.equal(checks, 2);
  assert.ok(typeof sample === 'number' && sample >= 0);
  assert.deepEqual([lookup, attempts, acknowledgements], [1, 1, 1]);
  claims = 0;
  returnReceipt = false;
  await assert.rejects(runWorker(config, fake), /checks failed/);
  assert.deepEqual([attempts, acknowledgements], [2, 1]);
  await assert.rejects(runWorker({ ...config, RAZORPAY_KEY_ID: 'wrong-mode' }, fake), /checks failed/);
  assert.equal(lookup, 2);
  console.log(
    'PASS: protected staging cannot run delivery, first-site-check recovery, no receipt no acknowledgement, wrong payment mode rejected.',
  );
}
check().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(0, 4));
  process.exitCode = 1;
});
