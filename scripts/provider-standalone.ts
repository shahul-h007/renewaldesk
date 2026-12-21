// Portable, local-only terminal entry point. Bundle separately from the web deployment.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { incomplete, isolated, pilotProviderCheck, report } from './provider-test-core';

async function rehearsal() {
  let link: Record<string, unknown> | undefined;
  let cancelled = false;
  const id = randomUUID();
  const local: typeof fetch = async (input, options) => {
    const u = new URL(String(input));
    if (u.href === 'https://api.razorpay.com/v1/payment_links' && options?.method === 'POST') {
      link = {
        ...JSON.parse(String(options.body)),
        id: 'plink_Demo',
        amount_paid: 0,
        status: 'created',
      };
      return Response.json(link);
    }
    if (
      u.href === 'https://api.razorpay.com/v1/payment_links/plink_Demo/cancel' &&
      options?.method === 'POST'
    ) {
      cancelled = true;
      return Response.json({ ...link, status: 'cancelled' });
    }
    if (
      u.href === 'https://api.razorpay.com/v1/payment_links/plink_Demo' &&
      cancelled &&
      options?.method === 'GET'
    )
      return Response.json({ ...link, status: 'cancelled' });
    if (u.href === 'https://api.resend.com/emails' && options?.method === 'POST')
      return Response.json({ id });
    if (u.href === 'https://api.resend.com/emails/' + id && options?.method === 'GET')
      return Response.json({
        id,
        to: ['delivered@resend.dev'],
        subject: 'RenewalDesk delivery check',
        last_event: 'delivered',
      });
    throw Error('Unexpected operation');
  };
  const result = await pilotProviderCheck(
    {
      NODE_ENV: 'test',
      RD_PROVIDER_PROBE: 'test-only',
      RD_TEST_RAZORPAY_ID: 'rzp_test_Demo',
      RD_TEST_RAZORPAY_SECRET: 'example',
      RD_TEST_RESEND_KEY: 're_example',
    },
    local,
    'both',
    async () => {},
  );
  if (result.linkCancelled && result.emailState === 'delivered')
    console.log('Offline rehearsal passed. No credentials, connections or actual deliveries were used.');
  else throw Error('Offline rehearsal failed');
}

async function start() {
  console.log('RenewalDesk  /  50-sticker refill and owner email test');
  if (process.argv.length === 3 && process.argv[2] === '--self-test') return rehearsal();
  if (
    process.argv.length !== 2 ||
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    !isolated(process.env) ||
    process.execArgv.length ||
    process.env.NODE_OPTIONS
  ) {
    console.log('Stopped. Use a fresh local terminal without server credentials or arguments.');
    process.exitCode = 1;
    return;
  }
  console.log(
    [
      'Use a trusted personal computer. Inputs are hidden. No key is saved to disk by this tool.',
      '0   Offline rehearsal (default). No keys or network needed.',
      '1   Razorpay Test Mode. Create one INR 499 test link, cancel it and verify it is unpaid.',
      '2   Resend. Send one synthetic message to delivered@resend.dev and check its status.',
      'Press Ctrl+C to exit. Never enter a live payment key.',
    ].join('\n'),
  );
  const quiet = new Writable({
    write(_chunk, _enc, callback) {
      callback();
    },
  });
  const cli = createInterface({ input: process.stdin, output: quiet, terminal: true, historySize: 0 });
  const abort = new AbortController();
  cli.once('SIGINT', () => abort.abort());
  cli.once('close', () => abort.abort());
  const ask = async (prompt: string) => {
    process.stdout.write(prompt + ' ');
    try {
      return (await cli.question('', { signal: abort.signal })).trim();
    } finally {
      process.stdout.write('\n');
    }
  };
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'test', RD_PROVIDER_PROBE: 'test-only' };
  let mode: 'payment' | 'email';
  try {
    const choice = await ask('Enter 0, 1 or 2 and press Enter.');
    if (!choice || choice === '0') return rehearsal();
    if (choice === '1') {
      mode = 'payment';
      console.log('Use only the test pair from https://dashboard.razorpay.com/ in Test Mode.');
      env.RD_TEST_RAZORPAY_ID = await ask('Test key ID (starts with rzp_test_)');
      if (!/^rzp_test_[a-zA-Z0-9]+$/.test(env.RD_TEST_RAZORPAY_ID)) {
        console.log('Stopped. A Razorpay Test Mode ID is required. No requests were made.');
        process.exitCode = 1;
        return;
      }
      env.RD_TEST_RAZORPAY_SECRET = await ask('Matching test secret');
    } else if (choice === '2') {
      mode = 'email';
      console.log('Use a dedicated sending key from https://resend.com/api-keys for tests only.');
      env.RD_TEST_RESEND_KEY = await ask('Dedicated test key (starts with re_)');
    } else {
      console.log('No test selected.');
      return;
    }
    const plan =
      mode === 'payment'
        ? 'create and cancel one Razorpay Test Mode link'
        : 'send one message to the Resend test inbox';
    const confirm = await ask('Type RUN to ' + plan + '. Enter cancels.');
    if (confirm !== 'RUN') {
      console.log('Cancelled. No requests were made.');
      return;
    }
  } catch {
    console.log('Stopped. No requests were made.');
    return;
  } finally {
    cli.close();
  }
  console.log('Running the selected test. Please keep this window open.');
  await pilotProviderCheck(env, fetch, mode).then(report).catch(incomplete);
}
start().catch(() => {
  console.error('Check stopped. Use Node.js 24 in a local terminal.');
  process.exitCode = 1;
});
