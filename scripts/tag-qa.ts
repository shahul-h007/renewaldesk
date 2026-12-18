// Local-only public scan integration: browser -> production Next routes -> HTTP
// fixture -> the real tag RPCs in disposable PostgreSQL. Never connects to a shop.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { tagDatabase } from '../test/tag-db';
import { tokenHash } from '../lib/tag-server';

async function run() {
  const rest = 'http://127.0.0.1:54489',
    baseURL = 'http://127.0.0.1:3014',
    key = 'local-fixture-service';
  assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, rest);
  assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'local-fixture-anon');
  const db = await tagDatabase();
  const [b, c, a, pack, tag] = Array.from({ length: 5 }, () => randomUUID());
  const pending = randomUUID(),
    inviteToken = randomUUID().replaceAll('-', '');
  const token = randomUUID().replaceAll('-', ''),
    code = '1234567890AB';
  await db.exec(`insert into businesses(id,name) values ('${b}','Private workshop');
 insert into business_subscriptions(business_id,status,billing_type,is_lifetime) values ('${b}','active','lifetime_purchase',true);
 insert into customers(id,name,phone,address,business_id) values ('${c}','Private owner','9123456789','Private address','${b}');
 insert into assets(id,business_id,customer_id) values('${a}','${b}','${c}');
 insert into tag_contacts(business_id,label,phone) values ('${b}','Test Water Care','9000000000');
 insert into tag_packs(id,business_id,included,price_paise,status) values ('${pack}','${b}',false,49900,'received');
 insert into smart_tags(id,business_id,pack_id,code,digest,asset_id,activated_at)
 values ('${tag}','${b}','${pack}','RD-ABCD0123','${tokenHash(token)}','${a}',now());
 insert into smart_tags(id,business_id,pack_id,code,digest)
 values ('${pending}','${b}','${pack}','RD-ABCD0124','${tokenHash(inviteToken)}');
 insert into tag_invites(tag_id,code_hash) values('${pending}','${tokenHash(code)}');
 insert into tag_access(tag_id,code_hash) values('${tag}','${tokenHash(code)}');
 insert into service_records(business_id,customer_id,asset_id,service_date,service_name,notes)
 values ('${b}','${c}','${a}','2026-11-03','Private service','Private notes');
 set role service_role;`);
  const fixture = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== 'Bearer ' + key) {
      res.writeHead(401);
      res.end('{}');
      return;
    }
    if (req.url?.startsWith('/rest/v1/rate_limit_entries')) {
      res.end(req.method === 'GET' ? '[]' : '{}');
      return;
    }
    const name = req.url?.split('?')[0].split('/').pop();
    if (name !== 'rd_tag_portal' && name !== 'rd_tag_dates' && name !== 'rd_tag_enrol') {
      res.writeHead(404);
      res.end('{}');
      return;
    }
    try {
      let buf = '';
      for await (const part of req) buf += part;
      const body = JSON.parse(buf);
      const data =
        name === 'rd_tag_enrol'
          ? await db.query<{ out: boolean }>('select rd_tag_enrol($1,$2,$3) as out', [
              body.hash,
              body.challenge,
              JSON.stringify(body.details),
            ])
          : await db.query<{ out: unknown }>('select ' + name + '($1,$2) as out', [
              body.hash,
              name === 'rd_tag_dates'
                ? body.challenge
                : body.submission
                  ? JSON.stringify(body.submission)
                  : null,
            ]);
      res.end(JSON.stringify(data.rows[0].out));
    } catch {
      res.writeHead(500);
      res.end('{}');
    }
  });
  await new Promise<void>((resolve, reject) =>
    fixture.on('error', reject).listen(54489, '127.0.0.1', resolve),
  );
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3014'],
    {
      env: {
        ...process.env,
        SUPABASE_SERVICE_ROLE_KEY: key,
        UPSTASH_REDIS_REST_URL: '',
        UPSTASH_REDIS_REST_TOKEN: '',
      },
      stdio: 'inherit',
    },
  );
  try {
    for (let i = 0; i < 60; i++) {
      if (child.exitCode !== null) throw Error('Local app exited');
      try {
        if ((await fetch(baseURL + '/demo')).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    const browser = await chromium.launch({ executablePath: process.env.RD_BROWSER });
    try {
      const page = await browser.newPage({ baseURL, viewport: { width: 360, height: 800 } });
      page.setDefaultTimeout(9000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === baseURL ? r.continue() : r.abort(),
      );
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const path = '/t/' + token;
      const response = await page.goto(path);
      assert.match(response?.headers()['cache-control'] || '', /no-store/);
      assert.match(response?.headers()['x-robots-tag'] || '', /noindex/);
      assert.doesNotMatch(
        await response!.text(),
        /Private owner|Private address|Private notes|9123456789|2026-11-03/,
      );
      await page.getByText('Test Water Care').waitFor();
      await button('View service dates').click();
      await page.getByLabel('One-time code').fill(code);
      await button('Check code').click();
      await page.getByText('3 Nov 2026', { exact: true }).waitFor();
      await button('Close private view').click();
      await button('View service dates').click();
      await page.getByLabel('One-time code').fill(code);
      await button('Check code').click();
      await page.getByText(/Code unavailable/).waitFor();
      await button('Close private view').click();
      await button('Request service').click();
      await page.getByLabel('Callback number').fill('9000000001');
      await page.getByRole('checkbox').check();
      await button('Send request').click();
      await page.getByText('Request received').waitFor();
      assert.equal(
        (await db.query<{ n: number }>('select count(*)::int as n from tag_requests')).rows[0].n,
        1,
      );
      await db.query('update smart_tags set retired_at=now() where id=$1', [tag]);
      await page.reload();

      await page.getByText('This sticker isn’t active').waitFor();
      await page.goto('/t/' + inviteToken);
      await page.getByLabel('Setup code from the shop').fill(code);
      await page.getByLabel('Your name').fill('Sample owner');
      await page.getByLabel('Mobile number').fill('9123456789');
      await page.getByLabel('Appliance', { exact: true }).fill('Kitchen purifier');
      await page.getByRole('checkbox').check();
      await button('Submit for shop approval').click();
      await page.getByText('Sent for review').waitFor();
      await page.reload();
      await page.getByText('This sticker isn’t active').waitFor();
      console.log('Passed customer registration with separate code and pending approval.');
      assert.deepEqual(errors, []);
      console.log(
        'Passed anonymous scan, private dates, code replay, real request insert and tag retirement.',
      );
    } finally {
      await browser.close();
    }
  } finally {
    child.kill();
    fixture.close();
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 700));
  process.exitCode = 1;
});
