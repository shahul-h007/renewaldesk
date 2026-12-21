import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';
import { drain, syncPayment, recheckPayment, type Run } from '../lib/ops-jobs';
import { ownerNotice, noticeDelivery, requireAccepted } from '../lib/owner-notices';

const recipients = {
  project: 'aaaaaaaaaaaaaaaaaaaa',
  site: 'https://desk.example.invalid',
  from: 'ops@example.invalid',
  to: 'owner@example.invalid',
};
const noNetwork = async () => {
  throw Error('No network permitted in this test');
};
async function run() {
  const savedFetch = global.fetch;
  global.fetch = noNetwork;
  const { db, actor, service, worker, owner, shopper, other, manage, scalar, tags, shop, a, b } =
    await fixture();
  try {
    const migration = readFileSync('supabase/staging/notification-claims.sql', 'utf8');
    await db.exec(
      'begin;' + migration + readFileSync('supabase/staging/refill-checks.sql', 'utf8') + 'commit;',
    );
    const recheck: Run = (op, args = {}) =>
      scalar('select public.rd_recheck_refill($1,$2)', op, JSON.stringify(args));
    await db.exec(
      "insert into rd_ops.pilot(business_id,expires_at,refills) values('" +
        b +
        "',now()+interval '10 days',true)",
    );
    const queue: Run = (op, args) =>
      op === 'claim' ? scalar('select public.rd_claim_owner_notice()') : worker(op, args);
    await db.exec('set role anon');
    await assert.rejects(queue('claim'), { code: '42501' });
    await assert.rejects(recheck('list'), { code: '42501' });
    await actor(owner);
    await assert.rejects(queue('claim'), { code: '42501' });
    await assert.rejects(recheck('list'), { code: '42501' });
    await actor(shopper);
    const secretBody = 'Private service details for the customer';
    const secretAddress = 'Private demo delivery address';
    await shop(a, 'open', { category: 'Delivery', body: secretBody });
    const ticketKey = randomUUID();
    const order = { included: true, destination: secretAddress, key: ticketKey };
    const pack = (await tags(a, 'order', order)).pack.id;
    await tags(a, 'order', order);
    await db.exec("reset role;select rd_ops.enqueue('Daily review',gen_random_uuid())");
    await service();
    const attempts: ReturnType<typeof noticeDelivery>[] = [];
    const accepted = new Set<string>();
    let lost = true;
    const fakeSend = async (
      id: number,
      event: string,
      ref: string,
      counts?: { orders: number; tickets: number },
    ) => {
      const message = noticeDelivery(recipients, 'notice-' + id, ownerNotice(event, ref, counts));
      attempts.push(message);
      const plain = JSON.stringify(message);
      for (const value of [secretBody, secretAddress, '9876500123', '9898900987', String(pack)])
        assert.equal(plain.includes(value), false);
      accepted.add(message.key);
      if (event === 'Daily review' && lost) {
        lost = false;
        throw Error('Response lost after acceptance');
      }
      requireAccepted({ id: randomUUID() });
    };
    assert.equal(await drain(queue, fakeSend), 1);
    assert.equal(accepted.size, 3);
    assert.equal(attempts.filter((a) => a.body.subject.includes('New order')).length, 1);
    const daily = attempts.find((x) => x.body.subject.endsWith('Daily review'))!;
    assert.ok(daily.body.text.includes('1 pack to dispatch · 1 open ticket'));
    await actor(owner);
    await manage('address', { id: pack, shop: a });
    await actor(shopper);
    await shop(a, 'open', { category: 'Other', body: 'A separate request' });
    await db.exec("reset role;update rd_ops.outbox set due=now()-interval '1 minute' where sent is null");
    await service();
    assert.equal(await drain(queue, fakeSend), 0);
    assert.equal(accepted.size, 4);
    assert.deepEqual(
      attempts.filter((x) => x.key === daily.key),
      [daily, daily],
    );
    assert.equal(attempts.filter((x) => x.body.subject.includes('awaiting review')).length, 0);
    await db.exec('reset role');
    assert.equal(
      await scalar('select count(*) from rd_ops.outbox where dismissed_at is not null and sent is null'),
      1,
    );
    await db.exec(
      "insert into rd_ops.outbox(kind,ref,first_claim_at,attempts) values('New support request',gen_random_uuid(),now()-interval '25 hours',1)",
    );
    await service();
    assert.equal(await queue('claim'), null);
    await db.exec('reset role');
    assert.equal(await scalar('select count(*) from rd_ops.outbox where sent is null and attempts=6'), 1);
    assert.throws(() => ownerNotice('Raw user message', 'abcdef12'));
    assert.throws(() => ownerNotice('Daily review', '01234567', { orders: -1, tickets: 0 }));
    assert.throws(() =>
      noticeDelivery(
        { ...recipients, to: 'first@example.invalid,second@example.invalid' },
        'notice-1',
        ownerNotice('New support request', '01234567'),
      ),
    );
    assert.throws(() => requireAccepted({ id: null }));
    assert.throws(() => requireAccepted({ error: 'refused' }));
    console.log(
      'PASS: 4 unique mock alerts, stable retry after lost receipt, dismissed reminder, stale queue, recipient and privacy checks.',
    );

    await actor(other);
    const refill = (
      await tags(b, 'order', { included: false, destination: secretAddress, key: randomUUID() })
    ).pack.id;
    const input = { shop: b, id: refill };
    await actor(owner);
    await manage('address', input);
    await assert.rejects(manage('print', input));
    await service();
    const [job] = await worker('payments');
    assert.equal(job.pack, refill);
    const paymentStore: Run = (op, args) => (op === 'may_create' ? recheck(op, args) : worker(op, args));
    assert.equal(await recheck('may_create', { pack: refill }), true);
    for (const change of [
      "update rd_ops.pilot set expires_at=now()-interval '1 minute'",
      'update rd_ops.pilot set refills=false',
      "update rd_ops.shipments set last_checked=now()-interval '2 minutes'",
      'update rd_ops.shipments set blocked=true',
    ]) {
      await db.exec('begin;reset role;' + change + ';set local role service_role');
      assert.equal(await recheck('may_create', { pack: refill }), false);
      await db.exec('rollback');
    }
    const reference = {
      id: 'plink_Fixture',
      reference_id: refill,
      amount: 49900,
      currency: 'INR',
      accept_partial: false,
      status: 'created',
      amount_paid: 0,
      payments: [],
      short_url: 'https://rzp.io/i/Fixture',
    };
    let creates = 0;
    const interrupted = async (path: string, body?: Record<string, unknown>) => {
      if (path.includes('?')) return { payment_links: creates ? [reference] : [] };
      if (path === '/payment_links/' + reference.id) {
        assert.equal(body, undefined);
        return reference;
      }
      assert.equal(path, '/payment_links');
      assert.deepEqual(body?.notify, { email: false, sms: false });
      assert.equal(body?.reference_id, refill);
      assert.equal(body?.amount, 49900);
      assert.equal(body?.currency, 'INR');
      creates++;
      throw Error('Provider created link but the response timed out');
    };
    await assert.rejects(syncPayment(job, interrupted, paymentStore), /timed out/);
    await db.exec('reset role;update rd_ops.release_gate set refills=false');
    await service();
    assert.equal(await recheck('may_create', { pack: refill }), false);
    await syncPayment(job, interrupted, paymentStore);
    assert.equal(creates, 1);
    await actor(owner);
    await assert.rejects(manage('print', input));
    await service();
    const paid = {
      ...reference,
      order_id: 'order_Fixture',
      status: 'paid',
      amount_paid: 49900,
      payments: [{ status: 'captured', amount: 49900, payment_id: 'pay_Fixture' }],
    };
    const settlement = {
      id: 'pay_Fixture',
      order_id: 'order_Fixture',
      status: 'captured',
      captured: true,
      currency: 'INR',
      amount: 49900,
      amount_refunded: 0,
    };
    const settle = async (path: string) => (path === '/payments/pay_Fixture' ? settlement : paid);
    const bound = { ...job, payment_link: reference.id };
    await syncPayment(bound, settle, worker);
    await syncPayment(bound, settle, worker);
    await actor(owner);
    assert.equal((await manage('billing')).packs, 49900);
    assert.equal((await manage('print', input)).labels.length, 50);
    await db.exec('reset role');
    assert.equal(
      await scalar("select count(*) from rd_ops.outbox where kind='Sticker payment confirmed'"),
      1,
    );
    assert.equal(await scalar('select count(*) from public.smart_tags where pack_id=$1', refill), 50);
    console.log(
      'PASS: offline ₹499 link recovery, verified settlement, replay safety, exactly one printable batch.',
    );
    await db.exec("update rd_ops.shipments set paid=now()-interval '20 minutes' where paid is not null");
    await actor(owner);
    await assert.rejects(manage('print', input), /fresh verification/);
    await service();
    const [audit] = await recheck('list');
    assert.equal(audit.pack, refill);
    assert.deepEqual(await recheck('list'), []);
    await assert.rejects(recheck('confirmed', { ...audit, lease: randomUUID() }));
    await recheckPayment(audit, settle, recheck);
    await assert.rejects(recheck('confirmed', audit));
    await actor(owner);
    await manage('printed', input);
    await db.exec(
      "reset role;update rd_ops.shipments set check_started=now()-interval '6 minutes',checked_paid_at=now()-interval '6 minutes' where paid is not null",
    );
    await service();
    const [next] = await recheck('list');
    const ship = { ...input, courier: 'Test only', tracking: 'DEMO-001' };
    await assert.rejects(recheckPayment(next, noNetwork, recheck));
    await actor(owner);
    await assert.rejects(manage('dispatch', ship), /fresh verification/);
    await service();
    await recheckPayment(
      next,
      async (path) => (path.startsWith('/payments/') ? { ...settlement, amount_refunded: 49900 } : paid),
      recheck,
    );
    await actor(owner);
    await assert.rejects(manage('dispatch', ship));
    const [held] = (await manage('orders', { shop: b })).rows;
    assert.ok(held.blocked);
    assert.equal(held.status, 'printed');
    await db.exec('reset role');
    assert.equal(await scalar("select count(*) from rd_ops.outbox where kind='Payment requires review'"), 1);
    console.log(
      'PASS: stale and interrupted checks held fulfilment. Refund after printing blocked dispatch and queued one review.',
    );
  } finally {
    global.fetch = savedFetch;
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message, e.stack?.split('\n').slice(0, 4).join('\n'));
  process.exitCode = 1;
});
