// A disposable local Auth/PostgREST adapter for the production Next build. Never load project credentials here.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { fixture } from '../test/ops-fixture';
const api = 'http://127.0.0.1:54489',
  base = 'http://127.0.0.1:3568';
async function main() {
  const out = process.env.RD_RESULTS || '.next/ops-qa';
  mkdirSync(out, { recursive: true });
  const db = await fixture(true);
  for (const file of ['access-review', 'manual-grants', 'admin-deletions']) {
    await db.db.exec(readFileSync('supabase/staging/' + file + '.sql', 'utf8'));
  }
  const sample = randomUUID();
  await db.db.exec(
    `insert into public.customers(id,business_id,name,phone) values ('${sample}','${db.c}','Test Customer','9898922444');
     insert into public.business_members(business_id,user_id,role) values ('${db.c}','${db.shopper}','owner')`,
  );
  const { owner, shopper, other, a, b, actor, shop, tags, manage, scalar } = db;
  await db.db.exec(
    `create schema storage;create table storage.objects(metadata jsonb);insert into storage.objects values('{"size":3000000}');`,
  );
  await actor(shopper);
  await tags(a, 'order', { included: true, key: randomUUID(), destination: 'Demo shop, Kerala 682024' });
  await shop(a, 'open', { category: 'Delivery', body: 'How can I check the delivery status?' });
  await actor(other);
  await shop(b, 'open', { category: 'Account', body: 'Please review the monthly plan.' });
  await db.service();
  await db.worker('sample', {});
  const id = owner;
  const user = (uid: string) => ({
    id: uid,
    email: 'demo@example.invalid',
    app_metadata: { provider: 'google' },
    user_metadata: {},
    aud: 'authenticated',
    role: 'authenticated',
    created_at: new Date().toISOString(),
  });
  const body = new Map<string, string>();
  function mockCookie(uid: string) {
    const token = randomUUID();
    body.set(token, uid);
    const s = {
      access_token: token,
      refresh_token: 'local-fixture',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: user(uid),
    };
    return {
      name: 'sb-127-auth-token',
      value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'),
      url: base,
    };
  }
  // An isolated HEAD request measures overlap using this loopback server, without a real session.
  let probe: { auth: number; gate: number; pending: number; peak: number } | undefined;
  let queue = Promise.resolve();
  const http = createServer(async (req, res) => {
    const url = new URL(req.url || '/', api);
    res.setHeader('Access-Control-Allow-Origin', base);
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST,GET,OPTIONS');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'OPTIONS') return res.end();
    const uid = body.get((req.headers.authorization || '').slice(7));
    if (!uid) {
      res.statusCode = 401;
      res.end('{}');
      return;
    }
    if (probe && (url.pathname === '/auth/v1/user' || url.pathname === '/rest/v1/rpc/rd_admin_access')) {
      const sample = probe;
      if (url.pathname === '/auth/v1/user') sample.auth++;
      else sample.gate++;
      sample.peak = Math.max(sample.peak, ++sample.pending);
      await new Promise((resolve) => setTimeout(resolve, 180));
      sample.pending--;
    }
    if (url.pathname === '/auth/v1/user') {
      res.end(JSON.stringify(user(uid)));
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { op, args, b: shopId } = JSON.parse(raw || '{}');
    const name = url.pathname.split('/').pop();
    queue = queue.then(async () => {
      try {
        await actor(uid);
        const value =
          name === 'rd_admin_deletion'
            ? await scalar('select public.rd_admin_deletion($1,$2)', op, JSON.stringify(args))
            : name === 'rd_admin_access'
              ? await scalar('select rd_admin_access()')
              : name === 'rd_console'
                ? await manage(op, args)
                : name === 'rd_shop_support'
                  ? await shop(shopId, op, args)
                  : name === 'rd_pack_access'
                    ? await scalar('select rd_pack_access($1)', shopId)
                    : name === 'rd_tag_desk'
                      ? await tags(shopId, op, args)
                      : name === 'businesses'
                        ? [
                            {
                              id: a,
                              name: 'Aqua Care Kochi',
                              business_type: 'Water purifier',
                              timezone: 'Asia/Kolkata',
                              currency: 'INR',
                            },
                          ]
                        : name === 'business_members'
                          ? [
                              {
                                role: 'owner',
                                business: {
                                  id: a,
                                  name: 'Aqua Care Kochi',
                                  business_type: 'Water purifier',
                                  timezone: 'Asia/Kolkata',
                                  currency: 'INR',
                                },
                              },
                            ]
                          : name === 'rd_supervisor_status' || name === 'profiles'
                            ? null
                            : [];
        res.end(JSON.stringify(value));
      } catch (e: any) {
        console.error('Fixture', name, e.message);
        res.statusCode = 403;
        res.end(JSON.stringify({ code: e.code }));
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(54489, '127.0.0.1', resolve);
  });
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3568'],
    {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        NEXT_PUBLIC_SUPABASE_URL: api,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-fixture-anon',
        NEXT_PUBLIC_SMARTTAG_ORIGIN: 'https://labels.example.invalid',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: 'inherit',
    },
  );
  try {
    for (let n = 0; n < 50; n++) {
      try {
        const r = await fetch(base + '/admin', { redirect: 'manual' });
        assert.equal(r.status, 307);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
        if (n === 49) throw Error('Login redirect missing');
      }
    }
    const credential = mockCookie(id);
    const timings: number[] = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      probe = { auth: 0, gate: 0, pending: 0, peak: 0 };
      const start = performance.now();
      const result = await fetch(base + '/admin', {
        method: 'HEAD',
        redirect: 'manual',
        headers: { cookie: credential.name + '=' + credential.value },
      });
      assert.equal(result.status, 200);
      assert.match(result.headers.get('cache-control') || '', /no-store/);
      if (attempt) timings.push(Math.round(performance.now() - start));
      assert.equal(probe.auth, 2, 'Both middleware and page must verify identity');
      assert.equal(probe.gate, 1, 'Check the current owner grant once per request');
      assert.equal(probe.peak, 2, 'The page should check identity and owner access concurrently');
      probe = undefined;
    }
    console.log(
      'Warm owner HEAD median (180 ms simulated per call)',
      timings.sort((a, b) => a - b)[1],
      'ms',
    );
    const browser = await chromium.launch({
      executablePath: process.env.RD_BROWSER || '/usr/bin/chromium',
    });
    try {
      const ctx = await browser.newContext({ viewport: { width: 1376, height: 890 } });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.error('Browser', msg.text().slice(0, 160));
      });
      await page.route('**/*', (route) =>
        [api, base].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
      );
      await page.route('**/_vercel/**', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: '/* Offline analytics stub */',
        }),
      );
      page.setDefaultTimeout(6500);
      await ctx.addCookies([mockCookie(other)]);
      const denied = await page.goto(base + '/admin');
      assert.ok([403, 404].includes(denied!.status()));
      assert.doesNotMatch(await page.content(), /Aqua Care Kochi/);
      await ctx.addCookies([mockCookie(id)]);
      const ok = await page.goto(base + '/admin');
      assert.equal(ok?.status(), 200);
      assert.match(ok!.headers()['content-security-policy'], /nonce-/);
      assert.match(ok!.headers()['cache-control'], /no-store/);
      const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
      const text = (str: string) => page.getByText(str, { exact: true }).first().waitFor();
      const fit = async () => {
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        );
      };
      const shot = async (name: string) => {
        await fit();
        await page.mouse.move(0, 0);
        await page.screenshot({ path: out + '/' + name + '.png', fullPage: true });
      };
      await text('Needs attention');
      await shot('Overview');
      await page.setViewportSize({ width: 390, height: 844 });
      await shot('Phone');
      await page.setViewportSize({ width: 320, height: 640 });
      await fit();
      await page.setViewportSize({ width: 390, height: 844 });

      await button('Businesses').click();
      await page.getByText('Blue Coast Services').first().click();
      await button('Grant access').click();
      await page.locator('select[name=capacity]').selectOption('250');
      await page.locator('select[name=days]').selectOption('30');
      await page.locator('select[name=reason]').selectOption('Client pilot');
      await page.locator('input[name=confirm]').fill(db.c.slice(0, 8));
      await shot('Grant');
      await button('Confirm grant').click();
      await button('Change access').click();
      await page.locator('select[name=capacity]').selectOption('1000');
      await page.locator('select[name=days]').selectOption('7');
      await page.locator('select[name=reason]').selectOption('Access correction');
      await page.locator('input[name=confirm]').fill(db.c.slice(0, 8));
      await button('Confirm change').click();
      await page.getByText(/Active · 1,000 customers/).waitFor();
      await button('Revoke access').click();
      await page.locator('select[name=reason]').selectOption('Access correction');
      await page.locator('input[name=confirm]').fill(db.c.slice(0, 8));
      await button('Confirm revocation').click();
      await text('Revoked · Access correction');
      const deleteCustomer = button('Delete customer #' + sample.slice(0, 8).toUpperCase());
      await deleteCustomer.click();
      await text('Delete customer?');
      await button('Cancel').click();
      for (const [kind, target] of [
        ['customer', sample],
        ['business', db.c],
      ]) {
        await (kind === 'customer' ? deleteCustomer : button('Delete business')).click();
        await text('Delete ' + kind + '?');
        await fit();
        const submit = button('Permanently delete ' + kind);
        await page.locator('select[name=reason]').selectOption('Test data');
        await page.locator('input[name=confirm]').fill('DELETE');
        assert.equal(await submit.isDisabled(), true);
        await page.locator('input[name=confirm]').fill('DELETE ' + target.slice(0, 8).toUpperCase());
        await shot('Review-' + kind);
        await submit.click();
        await text(kind === 'customer' ? 'Customer deleted.' : 'Business deleted.');
      }
      await text('Aqua Care Kochi');
      await page.getByText('Aqua Care Kochi').first().click();
      await text('Customer records');
      await shot('Shop');
      const searchButton = button('Search');
      assert.ok((await searchButton.boundingBox())!.height < 56);
      await page.getByLabel('Search records').fill('123');
      await searchButton.click();
      await text('Customer records');
      await fit();

      assert.doesNotMatch(await page.content(), /9876500123|9898900987/);
      await fit();
      await page.locator('nav').getByText('Support', { exact: true }).click();
      await page.getByText('Aqua Care Kochi · Delivery').click();
      await text('How can I check the delivery status?');
      await page.locator('textarea').fill('Your dispatch information will appear in Shop & packs.');
      await button('Send reply').click();
      await text('Your dispatch information will appear in Shop & packs.');
      await shot('Support');
      await button('Resolve ticket').click();
      await text('Resolved');
      await button('Sticker orders').click();
      await button('Review').click();
      await text('Demo shop, Kerala 682024');
      await shot('Order');
      await button('Prepare 50 QR codes').click();
      await button('Print A4').waitFor();
      assert.equal(await page.locator('.sheet svg').count(), 50);
      await page.pdf({
        path: out + '/print-check.pdf',
        format: 'A4',
        margin: { top: '8mm', bottom: '8mm', left: '8mm', right: '8mm' },
      });
      await button('Close').click();
      await button('Review').click();
      page.once('dialog', (d) => void d.accept());
      await button('Confirm printed').click();
      await text('Printed');
      await button('Review').click();
      await page.locator('input[name=courier]').fill('Demo courier');
      await page.locator('input[name=tracking]').fill('RD1234');
      await button('Mark as shipped').click();
      await text('Dispatched');
      await fit();
      await page.setViewportSize({ width: 1376, height: 890 });
      await page.locator('nav').getByText('System health').click();
      await text('Recent samples');
      await text('Admin response');
      await page.getByText(/^\d+ ms$/).waitFor();
      await text('From this device');
      await page.getByText(/Email alerts are off/).waitFor();
      await text('2.9 MB');
      await page.setViewportSize({ width: 320, height: 640 });
      await fit();
      await page.setViewportSize({ width: 1376, height: 890 });
      await shot('System');
      await button('Activity log').click();
      await text('Recent owner activity');
      await button('Payments').click();
      await text('Software');
      const locked = page.waitForResponse(
        (r) =>
          r.url().endsWith('/rpc/rd_console') &&
          r.request().method() === 'POST' &&
          r.request().postDataJSON()?.op === 'lock',
      );
      await button('Lock console').click();
      assert.equal((await locked).status(), 200);
      assert.equal((await scalar('select rd_admin_access()')).state, 'challenge');

      await text('Console locked');
      await page.waitForLoadState('networkidle');
      await page.reload();
      await text('Verify your identity');
      assert.ok(!(await page.locator('body').innerText()).includes('Aqua Care Kochi'));
      await ctx.addCookies([mockCookie(shopper)]);
      await page.goto(base + '/support');
      await text('Your requests');
      await button('New request').click();
      await page.locator('textarea').fill('Second follow up');
      await button('Send request').click();
      await text('Second follow up');
      await page.goto(base + '/smarttags');
      await page.getByText('Shop & packs', { exact: true }).first().click();
      await page
        .getByText(/Demo courier/)
        .first()
        .waitFor();
      await button('Confirm delivery').click();
      await page
        .getByText(/Pack received/)
        .first()
        .waitFor();
      await page.getByLabel(/Business delivery address/).fill('Example shop address, Kochi 682024');
      await button('Request 50 stickers · ₹499').click();
      await page
        .getByText(/Waiting for payment details/)
        .first()
        .waitFor();
      assert.deepEqual(errors, []);
      console.log(
        'Passed anonymous redirect, owner gating, three viewports, masked records, support, QR print, dispatch, delivery, health, billing, audit and lock.',
      );
    } catch (e) {
      const p = browser.contexts()[0]?.pages()[0];
      if (p) console.error((await p.locator('body').innerText()).slice(0, 640));
      throw e;
    } finally {
      await browser.close();
    }
  } finally {
    child.kill();
    http.closeAllConnections();
    http.close();
    await db.db.close();
  }
}
main().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 420));
  process.exitCode = 1;
});
