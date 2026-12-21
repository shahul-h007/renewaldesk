import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runWorker } from '../scripts/ops-worker';
import { fixture } from './ops-fixture';

// Exercise the scheduler, Supabase client, migrated PostgreSQL and both provider
// adapters together. Every request terminates in memory, including service RPCs.
async function check() {
  const { db, actor, service, owner, other, b, manage, tags, scalar, worker, shop } =
    await fixture(true);
  const original = global.fetch;
  global.fetch = async () => {
    throw Error('Unexpected network call');
  };
  try {
    const config: NodeJS.ProcessEnv = {
      NODE_ENV: 'test',
      RD_OPS_WORKER: 'enabled',
      NEXT_PUBLIC_SUPABASE_URL: 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',
      NEXT_PUBLIC_SITE_URL: 'https://practice.example.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'local-worker',
      RD_ALERT_FROM: 'alert@example.invalid',
      RD_ALERT_TO: 'delivered@resend.dev',
      RD_TEST_WORKSPACE: 'disposable',
      RD_TEST_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
      RESEND_API_KEY: 'local-mail',
      RD_PACK_PAYMENTS: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_example',
      RAZORPAY_KEY_SECRET: 'fixture',
    };
    const patch = (name: string) => readFileSync('supabase/staging/' + name + '.sql', 'utf8');
    await db.exec(patch('access-review'));
    await db.exec('begin;' + patch('notification-claims') + patch('refill-checks') + 'commit;');
    await db.query(
      "insert into rd_ops.pilot(business_id,expires_at,refills) values($1,now()+interval '7 days',true)",
      [b],
    );
    const destination = 'Practice address for this test only',
      ticket = 'Private details for this test only';
    await actor(other);
    await shop(b, 'open', { category: 'Delivery', body: ticket });
    const order = { key: randomUUID(), included: false, destination };
    const pack = (await tags(b, 'order', order)).pack.id;
    assert.equal((await tags(b, 'order', order)).pack.id, pack);
    const request = { id: pack, shop: b };
    const link = {
      id: 'plink_Practice',
      reference_id: pack,
      amount: 49900,
      currency: 'INR',
      accept_partial: false,
      short_url: 'https://rzp.io/i/Practice',
      status: 'created',
      amount_paid: 0,
      payments: null,
    };
    const payment = {
      id: 'pay_Practice',
      order_id: 'order_Practice',
      captured: true,
      amount: 49900,
      amount_refunded: 0,
      currency: 'INR',
      status: 'captured',
    };
    const paid = {
      ...link,
      order_id: payment.order_id,
      status: 'paid',
      amount_paid: 49900,
      payments: [{ payment_id: payment.id, amount: 49900, status: 'captured' }],
    };
    const seen = new Map<string, { payload: string; id: string }>();
    let lookups = 0,
      created = 0,
      settled = false,
      settlementChecks = 0,
      mailAttempts = 0,
      firstReceipt = true;
    const transport: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      const payload = String(init?.body || '{}');
      const body = JSON.parse(payload);
      if (url.origin === config.NEXT_PUBLIC_SUPABASE_URL) {
        assert.equal(headers.get('authorization'), 'Bearer local-worker');
        assert.equal(init?.method, 'POST');
        let value;
        switch (url.pathname) {
          case '/rest/v1/rpc/rd_ops_worker':
            value = await worker(body.op, body.args);
            break;
          case '/rest/v1/rpc/rd_claim_owner_notice':
            value = await scalar('select public.rd_claim_owner_notice()');
            break;
          case '/rest/v1/rpc/rd_recheck_refill':
            value = await scalar(
              'select public.rd_recheck_refill($1,$2)',
              body.op,
              JSON.stringify(body.args),
            );
            break;
          default:
            throw Error('Unexpected database operation');
        }
        return Response.json(value);
      }
      assert.equal(init?.redirect, 'error');
      for (const privateValue of [destination, ticket, '9898900987', 'local-worker'])
        assert.ok(!payload.includes(privateValue));
      if (url.origin === config.NEXT_PUBLIC_SITE_URL) {
        assert.equal(init?.method, 'HEAD');
        assert.ok(!headers.has('authorization'));
        return new Response(null, { status: 200 });
      }
      if (url.href === 'https://api.resend.com/emails') {
        assert.equal(headers.get('authorization'), 'Bearer local-mail');
        assert.deepEqual(body.to, [config.RD_ALERT_TO]);
        assert.ok(!payload.includes(pack));
        const key = headers.get('idempotency-key')!;
        assert.match(key, /^rd-a{20}-notice-\d+$/);
        mailAttempts++;
        if (!seen.has(key)) seen.set(key, { payload, id: randomUUID() });
        const receipt = seen.get(key)!;
        assert.equal(receipt.payload, payload);
        if (firstReceipt) {
          firstReceipt = false;
          throw Error('Lost receipt after acceptance');
        }
        return Response.json({ id: receipt.id });
      }
      assert.equal(url.origin, 'https://api.razorpay.com');
      assert.equal(
        headers.get('authorization'),
        'Basic ' + Buffer.from('rzp_test_example:fixture').toString('base64'),
      );
      if (url.pathname === '/v1/payment_links' && init?.method === 'GET') {
        assert.equal(url.searchParams.get('reference_id'), pack);
        // Close the pilot after the job was claimed and while the provider lookup is in flight.
        if (++lookups === 1) {
          await db.exec('reset role;update rd_ops.release_gate set refills=false');
          await service();
        }
        return Response.json({ payment_links: created ? [link] : [] });
      }
      if (url.pathname === '/v1/payment_links' && init?.method === 'POST') {
        assert.equal(body.amount, 49900);
        assert.equal(body.currency, 'INR');
        assert.deepEqual(body.notify, { email: false, sms: false });
        assert.equal(body.reference_id, pack);
        assert.equal(body.accept_partial, false);
        assert.equal(++created, 1);
        return Response.json(link);
      }
      assert.equal(init?.method, 'GET');
      if (url.pathname === '/v1/payment_links/' + link.id) return Response.json(settled ? paid : link);
      assert.equal(url.pathname, '/v1/payments/' + payment.id);
      settlementChecks++;
      return Response.json(payment);
    };
    const sweep = async () => {
      await service();
      await runWorker(config, transport);
    };
    await assert.rejects(sweep(), /Some checks failed/);
    assert.equal(lookups, 1);
    assert.equal(created, 0, 'A paused refill must not get a new link');
    assert.equal(firstReceipt, false);
    await actor(other);
    assert.equal((await tags(b)).shipping.pay, null);
    await db.exec(
      "reset role;update rd_ops.release_gate set refills=true;update rd_ops.shipments set last_checked=now()-interval '3 minutes'",
    );
    await sweep();
    assert.equal(created, 1);
    await actor(other);
    assert.equal((await tags(b)).shipping.pay, link.short_url);
    await actor(owner);
    await manage('address', request);
    await assert.rejects(manage('print', request), /fresh verification/);
    await db.exec(
      "reset role;update rd_ops.release_gate set refills=false;update rd_ops.outbox set due=now() where sent is null and attempts=1;update rd_ops.shipments set last_checked=now()-interval '3 minutes'",
    );
    settled = true;
    await sweep();
    await sweep();
    assert.equal(created, 1);
    assert.equal(settlementChecks, 1);
    assert.equal(mailAttempts, seen.size + 1);
    for (const title of [
      'New support request',
      'New order for 50 stickers',
      'Sticker payment confirmed',
    ]) {
      assert.equal(
        [...seen.values()].filter((x) => JSON.parse(x.payload).subject.endsWith(title)).length,
        1,
      );
    }
    await actor(owner);
    assert.equal((await manage('billing')).packs, 49900);
    assert.equal((await manage('print', request)).labels.length, 50);
    await manage('printed', request);
    await db.exec("reset role;update rd_ops.shipments set paid=now()-interval '30 minutes'");
    const shipping = { ...request, courier: 'Test only', tracking: 'DEMO-499' };
    await actor(owner);
    await assert.rejects(manage('dispatch', shipping), /fresh verification/);
    await sweep();
    assert.equal(settlementChecks, 2);
    await actor(owner);
    await manage('dispatch', shipping);
    await actor(other);
    assert.equal((await tags(b, 'receive', { pack })).tags.length, 50);
    await sweep();
    assert.equal(settlementChecks, 2);
    assert.equal(created, 1);
    await db.exec('reset role');
    assert.equal(await scalar('select count(*) from rd_ops.outbox where sent is not null'), seen.size);
    assert.equal(
      await scalar(
        'select count(*) from rd_ops.shipments where seed is not null or destination is not null or payment_url is not null',
      ),
      0,
    );
    console.log(
      'Passed isolated worker, one lost email receipt, one payment, 50 labels, fresh dispatch verification and delivery.',
    );
  } finally {
    global.fetch = original;
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 1;
});
