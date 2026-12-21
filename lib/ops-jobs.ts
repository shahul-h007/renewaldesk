// Only imported from the offline scheduler and its local tests.
export type Job = { pack: string; payment_link: string | null };
export type Run = (op: string, args?: Record<string, unknown>) => Promise<any>;
type RequestApi = (path: string, body?: Record<string, unknown>) => Promise<any>;
const price = 49900;
export async function syncPayment(job: Job, api: RequestApi, run: Run) {
  const { pack, payment_link } = job;
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(pack)) throw Error('Bad job');
  const reject = () => run('blocked', { pack });
  const validLink = (id: unknown): id is string => typeof id === 'string' && /^plink_[A-Za-z0-9]+$/.test(id);
  let expectedLink = payment_link;
  let result;
  if (payment_link === null) {
    // Recover a hosted link if a worker stopped after creation but before recording its ID.
    const list = await api('/payment_links?reference_id=' + pack);
    if (
      !Array.isArray(list?.payment_links) ||
      list.payment_links.length > 1 ||
      (list.payment_links.length === 1 && !list.payment_links[0])
    )
      throw Error('Check link binding');
    // List entries can omit the captured transactions even on a paid link.
    // Recover the identity here, then verify the full link before accepting any funds.
    const existing = list.payment_links[0];
    if (existing) {
      if (existing.reference_id !== pack || !validLink(existing.id)) return reject();
      expectedLink = existing.id;
    } else {
      // Pausing stops new links. Keep reconciling previously issued ones above.
      const allowed = await run('may_create', { pack });
      if (allowed === false) return;
      if (allowed !== true) throw Error('Refill approval unavailable');
      result = await api('/payment_links', {
        reference_id: pack,
        amount: price,
        currency: 'INR',
        description: 'RenewalDesk · 50 SmartTags',
        accept_partial: false,
        reminder_enable: false,
        notify: { sms: false, email: false },
      });
    }
  }
  if (expectedLink !== null) {
    if (!validLink(expectedLink)) throw Error('Bad reference');
    result = await api('/payment_links/' + expectedLink);
  }
  if (
    !result ||
    !validLink(result.id) ||
    result.reference_id !== pack ||
    result.currency !== 'INR' ||
    result.amount !== price ||
    (expectedLink !== null && result.id !== expectedLink) ||
    !['created', 'paid'].includes(result.status) ||
    result.accept_partial !== false ||
    (result.status === 'created' &&
      (result.amount_paid !== 0 ||
        (result.payments != null && (!Array.isArray(result.payments) || result.payments.length !== 0))))
  )
    return reject();
  if (!payment_link) {
    if (
      typeof result.short_url !== 'string' ||
      !/^https:\/\/(rzp\.io|razorpay\.com)\/[a-zA-Z0-9/_-]+$/.test(result.short_url)
    )
      return reject();
    await run('bind', { pack, link: result.id, url: result.short_url });
  }
  if (result.status !== 'paid') return;
  const id = result.payments?.[0]?.payment_id;
  if (
    typeof result.order_id !== 'string' ||
    !/^order_[a-zA-Z0-9]+$/.test(result.order_id) ||
    result.amount_paid !== price ||
    !Array.isArray(result.payments) ||
    result.payments.length !== 1 ||
    result.payments[0]?.status !== 'captured' ||
    result.payments[0]?.amount !== price ||
    typeof id !== 'string' ||
    !/^pay_[a-zA-Z0-9]+$/.test(id)
  )
    return reject();
  // Do not accept browser callbacks, screenshots, or a checkout status as settlement.
  const pay = await api('/payments/' + id);
  if (
    pay?.id !== id ||
    pay.order_id !== result.order_id ||
    pay.amount !== price ||
    pay.currency !== 'INR' ||
    pay.captured !== true ||
    pay.status !== 'captured' ||
    pay.amount_refunded !== 0 ||
    pay.refund_status != null
  )
    return reject();
  await run('paid', { pack, link: result.id, payment: id, amount: price, currency: 'INR' });
}
function series(raw: string) {
  const out = new Map<string, number>();
  for (const line of raw.split('\n')) {
    const parts = /^(node_[A-Za-z0-9_]+(?:\{.*?\})?)\s+(\S+)/.exec(line);
    if (parts && Number.isFinite(Number(parts[2]))) out.set(parts[1], Number(parts[2]));
  }
  return out;
}
export function readMetrics(start: string, end: string) {
  const prev = series(start),
    now = series(end);
  let total = 0,
    idle = 0,
    foundIdle = false;
  let disk: number | undefined;
  for (const [key, value] of now) {
    if (key.startsWith('node_cpu_seconds_total{') && prev.has(key) && !key.includes('mode="guest')) {
      const delta = value - prev.get(key)!;
      if (delta < 0) continue;
      total += delta;
      if (key.includes('mode="idle"')) {
        foundIdle = true;
        idle += delta;
      }
    }
    if (
      key.startsWith('node_filesystem_size_bytes{') &&
      /mountpoint="(\/data|\/var\/lib\/postgresql)"/.test(key)
    ) {
      const available = now.get(key.replace('size_bytes', 'avail_bytes'));
      if (available !== undefined && available >= 0 && available <= value && value > 0)
        disk = Math.round(100 * (1 - available / value));
    }
  }
  const ram = now.get('node_memory_MemTotal_bytes'),
    avail = now.get('node_memory_MemAvailable_bytes');
  return {
    cpu: total > 0 && foundIdle ? Math.round(100 * (1 - idle / total)) : undefined,
    memory:
      ram && avail !== undefined && avail >= 0 && avail <= ram
        ? Math.round(100 * (1 - avail / ram))
        : undefined,
    disk,
  };
}
export async function drain(
  run: Run,
  send: (
    id: number,
    event: string,
    ref: string,
    counts?: { orders: number; tickets: number },
  ) => Promise<void>,
) {
  let errors = 0;
  for (let n = 0; n < 20; n++) {
    const task = await run('claim');
    if (!task) break;
    try {
      await send(task.id, task.event, task.ref, task.counts);
      await run('sent', { id: task.id, lease: task.lease });
    } catch {
      errors++;
    } // Lease expires with exponential backoff. Never expose provider payloads.
  }
  return errors;
}

// Never issue another payment link while rechecking a captured, unshipped order.
export type Recheck = { pack: string; payment_link: string; payment_id: string; lease: string };
export async function recheckPayment(job: Recheck, api: RequestApi, finish: Run) {
  if (!/^plink_[a-zA-Z0-9]+$/.test(job.payment_link) || !/^pay_[a-zA-Z0-9]+$/.test(job.payment_id))
    throw Error('Invalid existing payment binding');
  let confirmed = false;
  await syncPayment(job, api, async (op, args) => {
    confirmed = op === 'paid' && args?.payment === job.payment_id && args?.link === job.payment_link;
  });
  // Provider/network errors throw before this call. The lease then forces a fresh check.
  await finish(confirmed ? 'confirmed' : 'review', job);
}
