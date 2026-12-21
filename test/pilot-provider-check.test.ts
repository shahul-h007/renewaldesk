import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { pilotProviderCheck } from '../scripts/pilot-provider-check';

async function offline() {
  const config: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    RD_PROVIDER_PROBE: 'test-only',
    RD_TEST_RAZORPAY_ID: 'rzp_test_Practice',
    RD_TEST_RAZORPAY_SECRET: 'fixture',
    RD_TEST_RESEND_KEY: 're_local',
  };
  const paths: string[] = [];
  const pause = async () => {};
  const receipt = randomUUID();
  let scenario = 'success';
  let link: Record<string, unknown> = {};
  let eventIndex = 0;
  const mock: typeof fetch = async (input, options) => {
    const u = new URL(String(input));
    paths.push(options?.method + ' ' + u.pathname);
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.cache, 'no-store');
    const body = JSON.parse(String(options?.body || '{}'));
    const h = new Headers(options?.headers);
    if (u.origin === 'https://api.resend.com') {
      assert.equal(h.get('authorization'), 'Bearer re_local');
      if (u.pathname === '/emails') {
        assert.equal(options?.method, 'POST');
        assert.deepEqual(body.to, ['delivered@resend.dev']);
        assert.equal(body.from, 'onboarding@resend.dev');
        assert.ok(!body.cc && !body.bcc);
        assert.match(h.get('idempotency-key')!, /^rdtest-[0-9a-f]{32}$/);
        return Response.json({ id: scenario === 'bad-receipt' ? '../invalid' : receipt });
      }
      assert.equal(u.pathname, '/emails/' + receipt);
      assert.equal(options?.method, 'GET');
      if (scenario === 'restricted') return new Response(null, { status: 403 });
      if (scenario === 'mail-timeout') throw Error('No answer');
      eventIndex++;
      return Response.json({
        id: scenario === 'other-id' ? randomUUID() : receipt,
        to: scenario === 'other-to' ? ['wrong@example.invalid'] : ['delivered@resend.dev'],
        cc: scenario === 'unexpected-cc' ? ['wrong@example.invalid'] : [],
        subject: 'RenewalDesk delivery check',
        last_event:
          scenario === 'failure'
            ? 'bounced'
            : scenario === 'pending' || (scenario === 'lag' && eventIndex < 2)
              ? 'sent'
              : 'delivered',
      });
    }
    assert.equal(u.origin, 'https://api.razorpay.com');
    assert.ok(h.get('authorization')?.startsWith('Basic '));
    if (u.pathname === '/v1/payment_links' && options?.method === 'POST') {
      assert.equal(body.amount, 49900);
      assert.equal(body.currency, 'INR');
      assert.ok(!body.customer && !body.reminder_enable);
      assert.deepEqual(body.notify, { email: false, sms: false });
      assert.ok(body.reference_id.length <= 40);
      link = { ...body, id: 'plink_Example', status: 'created', amount_paid: 0 };
      if (['lost-create', 'ambiguous', 'foreign'].includes(scenario)) throw Error('Lost response');
      return Response.json(link);
    }
    if (u.pathname === '/v1/payment_links') {
      assert.equal(options?.method, 'GET');
      assert.equal(u.searchParams.get('reference_id'), link.reference_id);
      return Response.json({
        payment_links:
          scenario === 'ambiguous'
            ? [link, link]
            : scenario === 'foreign'
              ? [{ ...link, reference_id: 'other' }]
              : [link],
      });
    }
    if (u.pathname.endsWith('/cancel')) {
      assert.equal(u.pathname, '/v1/payment_links/plink_Example/cancel');
      assert.equal(options?.method, 'POST');
      if (scenario === 'lost-cancel') throw Error('Lost cancellation');
      return Response.json({ ...link, status: 'cancelled' });
    }
    assert.equal(u.pathname, '/v1/payment_links/plink_Example');
    assert.equal(options?.method, 'GET');
    return Response.json({
      ...link,
      status: scenario === 'open' ? 'created' : 'cancelled',
      amount_paid: scenario === 'charged' ? 49900 : 0,
      reference_id: scenario === 'wrong-order' ? 'different' : link.reference_id,
    });
  };
  for (const invalid of [
    { RD_PROVIDER_PROBE: '' },
    { VERCEL: '1' },
    { RD_TEST_RAZORPAY_ID: 'rzp_live_Example' },
    { RD_TEST_RESEND_KEY: '' },
    { SUPABASE_SERVICE_ROLE_KEY: 'fixture' },
    { NODE_ENV: 'production' as const },
    { RESEND_API_KEY: 'fixture' },
    { DATABASE_URL: 'fixture' },
    { RD_OPS_WORKER: 'enabled' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { NODE_DEBUG: 'http' },
    { RD_PACK_PAYMENTS: 'live' },
    { RAZORPAY_KEY_ID: 'rzp_live_bad' },
  ])
    await assert.rejects(pilotProviderCheck({ ...config, ...invalid }, mock));
  assert.equal(paths.length, 0);
  for (scenario of ['success', 'lost-create', 'lost-cancel']) {
    paths.length = 0;
    assert.deepEqual(await pilotProviderCheck(config, mock, 'both', pause), {
      linkCancelled: true,
      emailState: 'delivered',
    });
    assert.deepEqual(paths, [
      'POST /v1/payment_links',
      ...(scenario === 'lost-create' ? ['GET /v1/payment_links'] : []),
      'POST /v1/payment_links/plink_Example/cancel',
      'GET /v1/payment_links/plink_Example',
      'POST /emails',
      'GET /emails/' + receipt,
    ]);
  }
  for (scenario of ['ambiguous', 'foreign', 'charged', 'wrong-order', 'open']) {
    paths.length = 0;
    await assert.rejects(pilotProviderCheck(config, mock, 'both', pause));
    assert.ok(paths.every((x) => !x.includes('emails')));
    if (['ambiguous', 'foreign'].includes(scenario)) assert.equal(paths.length, 2);
  }
  scenario = 'success';
  paths.length = 0;
  assert.deepEqual(
    await pilotProviderCheck({ ...config, RD_TEST_RESEND_KEY: '' }, mock, 'payment', pause),
    { linkCancelled: true, emailState: 'skipped' },
  );
  assert.equal(paths.length, 3);
  for (const [item, state, count] of [
    ['lag', 'delivered', 2],
    ['pending', 'accepted', 3],
    ['failure', 'failed', 1],
    ['other-id', 'unverified', 1],
    ['other-to', 'unverified', 1],
    ['unexpected-cc', 'unverified', 1],
    ['restricted', 'accepted', 1],
    ['mail-timeout', 'accepted', 1],
  ] as const) {
    scenario = item;
    paths.length = 0;
    eventIndex = 0;
    const result = await pilotProviderCheck(
      { ...config, RD_TEST_RAZORPAY_ID: '', RD_TEST_RAZORPAY_SECRET: '' },
      mock,
      'email',
      pause,
    );
    assert.deepEqual(result, { linkCancelled: false, emailState: state });
    assert.deepEqual(paths, ['POST /emails', ...Array(count).fill('GET /emails/' + receipt)]);
  }
  scenario = 'bad-receipt';
  paths.length = 0;
  await assert.rejects(pilotProviderCheck(config, mock, 'email', pause), /acceptance unconfirmed/);
  assert.deepEqual(paths, ['POST /emails']);
  console.log(
    'Passed isolated payment recovery, confirmed cancellation, restricted mail access and delivery checks.',
  );
}
offline().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
