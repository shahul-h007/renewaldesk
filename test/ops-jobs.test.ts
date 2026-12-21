import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { drain, readMetrics, syncPayment } from '../lib/ops-jobs';
import { scheduleCancellation } from '../lib/billing/cancellation';
async function run() {
  let saved = 0;
  const persist = async () => {
    saved++;
    return true;
  };
  assert.equal(
    await scheduleCancellation(
      'sub_1',
      async () => {
        throw Error('declined');
      },
      persist,
    ),
    'unconfirmed',
  );
  assert.equal(
    await scheduleCancellation('sub_1', async () => ({ id: 'sub_2', status: 'active' }), persist),
    'unconfirmed',
  );
  assert.equal(saved, 0);
  const cancel = async (id: string, end: true) => {
    assert.equal(end, true);
    return { id, status: 'active' };
  };
  assert.equal(await scheduleCancellation('sub_1', cancel, async () => false), 'reconcile');
  assert.equal(await scheduleCancellation('sub_1', cancel, persist), 'scheduled');
  assert.equal(saved, 1);
  const pack = randomUUID(),
    payment_link = 'plink_123';
  const link = {
    id: payment_link,
    order_id: 'order_Refill',
    reference_id: pack,
    status: 'paid',
    accept_partial: false,
    amount_paid: 49900,
    amount: 49900,
    currency: 'INR',
    payments: [{ payment_id: 'pay_123', status: 'captured', amount: 49900 }],
    short_url: 'https://rzp.io/i/test',
  };
  const captured = {
    status: 'captured',
    order_id: 'order_Refill',
    refund_status: null,
    captured: true,
    id: 'pay_123',
    amount_refunded: 0,
    amount: 49900,
    currency: 'INR',
  };
  const calls: string[] = [];
  const record = async (op: string) => {
    calls.push(op);
  };
  const job = { pack, payment_link };
  for (const change of [
    { order_id: undefined },
    { order_id: 'bad-ref' },
    { reference_id: randomUUID() },
    { id: 'plink_wrong' },
    { amount: 499 },
    { amount_paid: 0 },
    { currency: 'USD' },
    { accept_partial: true },
    { status: 'cancelled' },
    { payments: [] },
    { payments: [{ payment_id: 'pay_123', status: 'authorized', amount: 49900 }] },
    { payments: [{ payment_id: 'pay_123', status: 'captured', amount: 499 }] },
    { status: 'created' },
  ]) {
    calls.length = 0;
    await syncPayment(job, async () => ({ ...link, ...change }), record);
    assert.deepEqual(calls, ['blocked']);
  }
  for (const change of [
    { order_id: 'order_Other' },
    { order_id: undefined },
    { refund_status: 'partial' },
    { refund_status: 'full' },
    { captured: false },
    { status: 'failed' },
    { amount: 1 },
    { amount_refunded: 1 },
    { currency: 'USD' },
    { id: 'pay_other' },
  ]) {
    calls.length = 0;
    await syncPayment(
      job,
      async (path) => (path.startsWith('/payments/') ? { ...captured, ...change } : link),
      record,
    );
    assert.deepEqual(calls, ['blocked']);
  }
  calls.length = 0;
  const recover = { pack, payment_link: null };
  const summary = { payment_links: [{ ...link, payments: [] }] };
  const lookups: string[] = [];
  await syncPayment(
    recover,
    async (path, body) => {
      assert.equal(body, undefined);
      lookups.push(path);
      if (path.includes('?')) return summary;
      return path.startsWith('/payments/') ? captured : link;
    },
    record,
  );
  assert.deepEqual(lookups, [
    '/payment_links?reference_id=' + pack,
    '/payment_links/' + payment_link,
    '/payments/pay_123',
  ]);
  assert.deepEqual(calls, ['bind', 'paid']);
  for (const change of [{ id: 'plink_different' }, { reference_id: randomUUID() }]) {
    calls.length = 0;
    await syncPayment(
      recover,
      async (path) => (path.includes('?') ? summary : { ...link, ...change }),
      record,
    );
    assert.deepEqual(calls, ['blocked']);
  }
  calls.length = 0;
  await assert.rejects(
    syncPayment(
      recover,
      async (path) => {
        if (path.includes('?')) return summary;
        throw Error('Lookup timed out');
      },
      record,
    ),
    /timed out/,
  );
  await assert.rejects(
    syncPayment(recover, async () => ({ payment_links: [link, link] }), record),
    /Check link binding/,
  );
  assert.deepEqual(calls, []);
  await syncPayment(
    recover,
    async (path) => {
      assert.ok(path.includes('?'));
      return { payment_links: [{ ...link, reference_id: randomUUID() }] };
    },
    record,
  );
  assert.deepEqual(calls, ['blocked']);
  calls.length = 0;
  let posts = 0;
  const noExisting = async (_path: string, body?: Record<string, unknown>) => {
    if (body) posts++;
    return { payment_links: [] };
  };
  await syncPayment(recover, noExisting, async () => false);
  for (const bad of [null, undefined, 'true', { allowed: true }]) {
    await assert.rejects(
      syncPayment(recover, noExisting, async () => bad),
      /approval unavailable/,
    );
  }
  assert.equal(posts, 0);
  await syncPayment(
    { pack, payment_link: null },
    async (path) =>
      path.includes('?')
        ? { payment_links: [] }
        : { ...link, status: 'created', amount_paid: 0, payments: [] },
    async (op, args) => {
      if (op === 'may_create') {
        assert.deepEqual(args, { pack });
        return true;
      }
      return record(op);
    },
  );
  assert.deepEqual(calls, ['bind']);
  const jobs = [
    { id: 1, lease: 'a' },
    { id: 2, lease: 'b' },
  ];
  const sent: number[] = [];
  const failures = await drain(
    async (op, args) => (op === 'claim' ? jobs.shift() : sent.push(Number(args?.id))),
    async (id) => {
      if (id === 1) throw Error('email unavailable');
    },
  );
  assert.equal(failures, 1);
  assert.deepEqual(sent, [2]);
  const sample = (n: number) => `node_cpu_seconds_total{cpu="0",mode="idle"} ${n * 3}
node_cpu_seconds_total{cpu="0",mode="user"} ${n}
node_memory_MemAvailable_bytes 25
node_memory_MemTotal_bytes 100
node_filesystem_size_bytes{mountpoint="/data"} 200
node_filesystem_avail_bytes{mountpoint="/data"} 100`;
  assert.deepEqual(readMetrics(sample(10), sample(11)), { cpu: 25, memory: 75, disk: 50 });
  assert.equal(readMetrics('', '').cpu, undefined);
  console.log('Passed cancellation, settlement, link recovery, email failure and missing-metric tests.');
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
