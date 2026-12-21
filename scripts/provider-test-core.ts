// Isolated provider verification. No database client, workspace, live payment or customer recipient.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { requireAccepted } from '../lib/owner-notices';

export type Choice = 'both' | 'payment' | 'email';
const links = 'https://api.razorpay.com/v1/payment_links';
const emails = 'https://api.resend.com/emails';
const recipient = 'delivered@resend.dev';
const title = 'RenewalDesk delivery check';
type EmailState = 'skipped' | 'accepted' | 'delivered' | 'failed' | 'unverified';
type Transport = typeof fetch;

export function isolated(env: NodeJS.ProcessEnv) {
  return !(
    env.VERCEL ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.RAZORPAY_KEY_SECRET ||
    env.RAZORPAY_KEY_ID ||
    env.RESEND_API_KEY ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.DATABASE_URL ||
    env.NODE_ENV === 'production' ||
    env.RD_PACK_PAYMENTS ||
    env.RD_OPS_WORKER ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === '0' ||
    env.NODE_DEBUG ||
    env.NODE_USE_ENV_PROXY === '1'
  );
}

async function request(send: Transport, url: string, auth: string, data?: object, key?: string) {
  const result = await send(url, {
    method: data ? 'POST' : 'GET',
    headers: {
      Authorization: auth,
      ...(data ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!result.ok) throw Error('Provider request incomplete');
  return result.json();
}

async function paymentCheck(send: Transport, auth: string, ref: string) {
  const payload = {
    reference_id: ref,
    amount: 49900,
    currency: 'INR',
    description: 'RenewalDesk test only',
    expire_by: Math.floor(Date.now() / 1000) + 3600,
    accept_partial: false,
    notify: { email: false, sms: false },
    reminder_enable: false,
  };
  // Create at most once. A timed-out POST may have succeeded at Razorpay.
  let link;
  try {
    link = await request(send, links, auth, payload);
  } catch {
    const recovered = await request(send, links + '?reference_id=' + ref, auth);
    const rows = recovered?.payment_links;
    if (!Array.isArray(rows) || rows.length !== 1) throw Error('Test link creation unconfirmed');
    link = rows[0];
  }
  const matches = (row: any) =>
    typeof row?.id === 'string' &&
    /^plink_[a-zA-Z0-9]+$/.test(row.id) &&
    row.reference_id === ref &&
    row.amount === payload.amount &&
    row.currency === 'INR' &&
    row.amount_paid === 0 &&
    row.accept_partial === false &&
    (row.payments == null || (Array.isArray(row.payments) && row.payments.length === 0));
  if (!matches(link) || link.status !== 'created') throw Error('Unexpected test link');
  const path = links + '/' + link.id;
  // A cancellation response can also get lost. The final provider read is authoritative.
  try {
    await request(send, path + '/cancel', auth, {});
  } catch {
    /* Only read this link again. Never retry the create. */
  }
  const saved = await request(send, path, auth);
  if (!matches(saved) || saved.id !== link.id || saved.status !== 'cancelled')
    throw Error('Test link cancellation unconfirmed');
}

async function emailCheck(
  send: Transport,
  auth: string,
  ref: string,
  pause: (ms: number) => Promise<void>,
): Promise<EmailState> {
  const receipt = await request(
    send,
    emails,
    auth,
    {
      from: 'onboarding@resend.dev',
      to: [recipient],
      subject: title,
      text: 'Synthetic test only. No action required.',
    },
    ref,
  );
  requireAccepted(receipt);
  // Never request a broader key just to read delivery. A send-only key can stop at acceptance.
  for (const delay of [1500, 2500, 4000]) {
    await pause(delay);
    let event;
    try {
      event = await request(send, emails + '/' + receipt.id, auth);
    } catch {
      return 'accepted';
    }
    if (
      event?.id !== receipt.id ||
      event.subject !== title ||
      !Array.isArray(event.to) ||
      event.to.length !== 1 ||
      event.to[0] !== recipient ||
      (event.cc != null && (!Array.isArray(event.cc) || event.cc.length > 0)) ||
      (event.bcc != null && (!Array.isArray(event.bcc) || event.bcc.length > 0))
    )
      return 'unverified';
    if (event.last_event === 'delivered') return 'delivered';
    if (['bounced', 'failed', 'suppressed', 'canceled', 'complained'].includes(event.last_event))
      return 'failed';
    if (!['queued', 'sent', 'scheduled', 'delivery_delayed'].includes(event.last_event))
      return 'unverified';
  }
  return 'accepted';
}

export async function pilotProviderCheck(
  env: NodeJS.ProcessEnv,
  send: Transport,
  selection: Choice = 'both',
  pause: (ms: number) => Promise<void> = (ms) => wait(ms),
) {
  const id = env.RD_TEST_RAZORPAY_ID || '';
  const secret = env.RD_TEST_RAZORPAY_SECRET || '';
  const mailKey = env.RD_TEST_RESEND_KEY || '';
  if (
    env.RD_PROVIDER_PROBE !== 'test-only' ||
    !isolated(env) ||
    !['both', 'payment', 'email'].includes(selection)
  )
    throw Error('Use an isolated test environment');
  const payment = selection !== 'email';
  const email = selection !== 'payment';
  if (
    (payment && (!/^rzp_test_[a-zA-Z0-9]+$/.test(id) || !/^[!-~]+$/.test(secret))) ||
    (email && !/^re_[a-zA-Z0-9_-]+$/.test(mailKey))
  )
    throw Error('Test keys missing or invalid');
  const reference = () => 'rdtest-' + randomUUID().replaceAll('-', '');
  if (payment)
    await paymentCheck(send, 'Basic ' + Buffer.from(id + ':' + secret).toString('base64'), reference());
  const emailState: EmailState = email
    ? await emailCheck(send, 'Bearer ' + mailKey, reference(), pause)
    : 'skipped';
  return { linkCancelled: payment, emailState };
}

export function report(result: Awaited<ReturnType<typeof pilotProviderCheck>>) {
  if (result.linkCancelled)
    console.log('Razorpay: test link cancelled and verified unpaid. No checkout performed.');
  switch (result.emailState) {
    case 'skipped':
      break;
    case 'delivered':
      console.log('Resend: delivery confirmed at the test address.');
      break;
    case 'accepted':
      console.log('Resend: accepted. Check the test event in your dashboard. Delivery is unconfirmed.');
      process.exitCode = 2;
      break;
    default:
      console.log(
        'Resend: delivery failed or the receipt could not be verified. Check the test dashboard.',
      );
      process.exitCode = 1;
  }
}
export function incomplete() {
  console.error(
    'Incomplete. Check the selected test dashboard before retrying. Review any pending rdtest- link.',
  );
  process.exitCode = 1;
}
