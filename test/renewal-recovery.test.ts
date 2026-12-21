import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { tokenHash } from '../lib/tag-server';
import { fixture } from './ops-fixture';

// Use only in-memory PostgreSQL instances. Never read operator secrets or hosted data.
async function run() {
  const { db, actor, service, manage, shop, tags, scalar, shopper, staff, other, owner, a, person } =
    await fixture(true);
  let restored: PGlite | undefined;
  try {
    const patch = (name: string) => readFileSync('supabase/staging/' + name + '.sql', 'utf8');
    await db.exec(patch('access-review'));
    await db.exec('begin;' + patch('notification-claims') + patch('refill-checks') + 'commit;');
    await actor(shopper);
    const date = await scalar(`select (now() at time zone 'Asia/Kolkata')::date::text`);
    const next = await scalar("select ($1::date+interval '3 months')::date::text", date);
    const asset = await scalar(
      "insert into public.assets(business_id,customer_id,asset_type) values($1,$2,'Purifier') returning id",
      a,
      person,
    );
    const schedule = await scalar(
      `insert into public.service_schedules(business_id,customer_id,asset_id,service_name,next_due_date,interval_value)
    values($1,$2,$3,'Filter replacement',$4,3) returning id`,
      a,
      person,
      asset,
      date,
    );
    const order = { included: true, key: randomUUID(), destination: 'Example fulfilment location' };
    const pack = { shop: a, id: (await tags(a, 'order', order)).pack.id };
    assert.equal((await tags(a, 'order', order)).pack.id, pack.id);
    await actor(owner);
    assert.equal((await manage('address', pack)).address, order.destination);
    const { labels } = await manage('print', pack);
    assert.equal(new Set(labels.map((l: { token: string }) => l.token)).size, 50);
    await manage('printed', pack);
    await manage('dispatch', { ...pack, courier: 'Practice', tracking: 'TEST123' });
    await actor(shopper);
    const received = await tags(a, 'receive', { pack: pack.id });
    assert.equal(received.tags.filter((t: { state: string }) => t.state === 'unused').length, 50);
    const brand = { label: 'Example Service', phone: '9000000000' };
    await tags(a, 'publish', brand);
    const { code, token } = labels[0];
    const digest = tokenHash(token),
      challenge = tokenHash(randomUUID()),
      history = tokenHash(randomUUID());
    const portal = (data?: object) =>
      scalar('select public.rd_tag_portal($1,$2::jsonb)', digest, data ? JSON.stringify(data) : null);
    await service();
    assert.equal(await portal(), null);
    await actor(shopper);
    const invite = (await tags(a, 'invite', { code, hash: challenge })).invites[0];
    await service();
    assert.deepEqual(await portal(), { code, shop: brand.label, setup: true });
    const phone = '9876500123';
    const enrol = (consent: boolean, hash = challenge) =>
      scalar(
        'select public.rd_tag_enrol($1,$2,$3::jsonb)',
        digest,
        hash,
        JSON.stringify({ name: 'Example Person', phone, appliance: 'Purifier', consent }),
      );
    assert.equal(await enrol(false), false);
    assert.equal(await enrol(true, history), false);
    assert.equal(await enrol(true), true);
    assert.equal(await enrol(true), false);
    assert.equal(await portal(), null);
    const attach = { code, asset, customer: person, approval: invite.id };
    await actor(staff);
    await assert.rejects(tags(a, 'attach', attach), /Owner verification/);
    await actor(shopper);
    await assert.rejects(tags(a, 'attach', { ...attach, approval: randomUUID() }), /Owner verification/);
    await tags(a, 'attach', attach);
    await service();
    const face = { code, shop: brand.label, phone: brand.phone, canRequest: true };
    assert.deepEqual(await portal(), face);
    const request = { key: randomUUID(), phone, time: 'Morning', issue: 'Maintenance', consent: true };
    assert.equal(await portal({ ...request, consent: false }), null);
    const receipt = await portal(request);
    assert.match(receipt.reference, /^[A-F0-9]{8}$/);
    assert.deepEqual(await portal(request), receipt);
    await actor(shopper);
    const { requests } = await tags(a);
    assert.equal(requests.length, 1);
    const { id } = requests[0];
    const advance = (from: string, to: string, extra: object = {}) =>
      tags(a, 'status', { id, from, to, ...extra });
    await assert.rejects(advance('new', 'completed', { date, fee: 350, schedule }));
    await advance('new', 'contacted');
    const slot = await scalar(
      `select to_char((now() at time zone 'Asia/Kolkata')+interval '1 minute','YYYY-MM-DD"T"HH24:MI')`,
    );
    await advance('contacted', 'booked', { slot });
    await advance('booked', 'completed', { date, fee: 350, schedule });
    await assert.rejects(advance('booked', 'completed', { date, fee: 350, schedule }));
    assert.equal(await scalar('select count(*) from public.service_records where asset_id=$1', asset), 1);
    const reminder = 'select due_date::text,status from public.reminders where schedule_id=$1';
    const expected = [{ due_date: next, status: 'NOT_CONTACTED' }];
    assert.deepEqual((await db.query(reminder, [schedule])).rows, expected);
    await tags(a, 'history_code', { code, customer: person, registered: phone, hash: history });
    await service();
    const dates = (secret: string) => scalar('select public.rd_tag_dates($1,$2)', digest, secret);
    assert.deepEqual(await portal(), face);
    assert.equal(await dates(challenge), null);
    assert.deepEqual(await dates(history), { visits: [date], next });
    assert.equal(await dates(history), null);
    console.log(
      'Passed welcome pack, public setup, consent, approval, visit, renewal and single-use private dates.',
    );

    await actor(shopper);
    const ticket = {
      shop: a,
      id: (await shop(a, 'open', { category: 'SmartTag', body: 'Please verify this visit.' })).id,
    };
    await actor(owner);
    const note = 'Operator only note';
    await manage('note', { ...ticket, body: note });
    await manage('reply', { ...ticket, body: 'The renewal was scheduled.' });
    await manage('resolve', ticket);
    await actor(shopper);
    const thread = await shop(a, 'thread', ticket);
    assert.ok(!JSON.stringify(thread).includes(note));
    assert.equal((await shop(a)).tickets[0].state, 'Resolved');
    await db.exec('reset role');
    assert.equal(await scalar('select destination from rd_ops.shipments where pack=$1', pack.id), null);
    assert.equal(
      await scalar("select count(*) from rd_ops.outbox where kind='New order for 50 stickers'"),
      1,
    );
    const snapshot = await db.dumpDataDir('gzip');
    assert.ok(snapshot.size > 0);
    await db.close();
    restored = new PGlite({ loadDataDir: snapshot, extensions: { uuid_ossp } });
    await restored.waitReady;
    assert.deepEqual(
      (
        await restored.query('select count(distinct digest) as n from public.smart_tags where pack_id=$1', [
          pack.id,
        ])
      ).rows,
      [{ n: 50 }],
    );
    assert.deepEqual((await restored.query('select body from rd_ops.messages where body=$1', [note])).rows, [
      { body: note },
    ]);
    await restored.exec('set role anon');
    await assert.rejects(restored.query('select * from public.customers'), { code: '42501' });
    await restored.exec(`reset role;set role authenticated;set app.actor='${other}'`);
    assert.equal((await restored.query(reminder, [schedule])).rows.length, 0);
    await assert.rejects(restored.query('select * from public.check_customer_capacity($1)', [a]), {
      code: '42501',
    });
    await assert.rejects(restored.query('select public.rd_console($1)', ['dashboard']), { code: '42501' });
    await restored.exec(`set app.actor='${shopper}'`);
    assert.deepEqual((await restored.query(reminder, [schedule])).rows, expected);
    assert.deepEqual(
      (
        await restored.query("select public.rd_shop_support($1,'thread',$2::jsonb) as t", [
          a,
          JSON.stringify(ticket),
        ])
      ).rows,
      [{ t: thread }],
    );
    assert.deepEqual(
      (
        await restored.query(
          'select service_date::text,fee_charged::int from public.service_records where asset_id=$1',
          [asset],
        )
      ).rows,
      [{ service_date: date, fee_charged: 350 }],
    );
    await restored.exec('reset role;set role service_role');
    assert.deepEqual((await restored.query('select public.rd_tag_portal($1) as view', [digest])).rows, [
      { view: face },
    ]);
    assert.deepEqual(
      (await restored.query('select public.rd_tag_dates($1,$2) as dates', [digest, history])).rows,
      [{ dates: null }],
    );
    console.log(
      'Passed in-memory restore of 50 stickers, service, reminder, support privacy, consumed codes and permissions.',
    );
  } finally {
    if (!db.closed) await db.close();
    if (restored && !restored.closed) await restored.close();
  }
}
run().catch((e) => {
  console.error(e.message, e.where, e.stack?.split('\n').slice(0, 7).join('\n'));
  process.exitCode = 1;
});
