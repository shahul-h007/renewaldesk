import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tagDatabase } from './tag-db';
import { makePack } from '../lib/tag-print';
import { tokenHash } from '../lib/tag-server';
import { type Desk, requestFields, parseSticker, mobile } from '../lib/smarttags';
import { offeredPlan, getPlanById, getTrialInfo } from '../lib/billing/plans';

async function run() {
  const origin = 'https://test.example';
  const secret = 'x'.repeat(32),
    hash = tokenHash(secret);
  const pack = makePack(origin);
  assert.equal(new Set(pack.labels.map((x) => x.digest)).size, 50);
  assert.equal(new Set(pack.labels.map((x) => x.code)).size, 50);
  assert.equal(pack.html.match(/<svg/g)?.length, 50);
  assert.throws(() => makePack('http://test.example'));
  assert.deepEqual(parseSticker(origin + '/t/' + secret, origin), { token: secret });
  assert.equal(parseSticker('https://other.example/t/' + secret, origin), null);
  assert.equal(mobile('+91 90000 00000'), '9000000000');
  const form = {
    issue: 'Water leak',
    phone: '9000000000',
    time: 'Morning',
    key: randomUUID(),
    consent: true,
  };
  assert.deepEqual(requestFields({ ...form, asset: 'wrong' }), form);
  for (const bad of [{ consent: false }, { phone: '123' }, { key: 'bad' }, { issue: 'Unknown' }])
    assert.equal(requestFields({ ...form, ...bad }), null);
  assert.equal(offeredPlan('starter'), undefined);
  assert.equal(getPlanById('constructor'), undefined);
  assert.equal(getTrialInfo({ billing_type: 'annual_subscription', status: 'active' }).isConverted, true);
  const db = await tagDatabase();
  const [b, b2, owner, staff, customer, a, a2] = Array.from({ length: 7 }, () => randomUUID());
  const desk = async (op = 'list', args = {}, shop = b) =>
    (
      await db.query<{ state: Desk }>('select rd_tag_desk($1,$2,$3) as state', [
        shop,
        op,
        JSON.stringify(args),
      ])
    ).rows[0].state;
  const scan = async (digest = hash, data?: unknown) =>
    (
      await db.query<{ result: any }>('select rd_tag_portal($1,$2) as result', [
        digest,
        data ? JSON.stringify(data) : null,
      ])
    ).rows[0].result;
  const schedule = randomUUID();
  const charge = (price: number, pay = 'pay_0001', period = 12) =>
    db.query(
      "select rd_apply_business_charge($1,'business_v2_annual','plan_A','sub_1',$2,$3,now(),now()+make_interval(months=>$4))",
      [b, pay, price, period],
    );
  try {
    await db.exec(`
  insert into auth.users(id,email) values('${owner}','owner@example.test'),('${staff}','staff@example.test');
  insert into businesses(id,name) values ('${b}','Private name'),('${b2}','Second');
  insert into business_members(business_id,user_id,role) values ('${b}','${owner}','owner'),('${b}','${staff}','staff');
  insert into customers(id,business_id,name,phone,address) values ('${customer}','${b}','Private person','Private phone','Private address');
  insert into assets(id,business_id,customer_id,asset_type) values ('${a}','${b}','${customer}','Kitchen purifier'),('${a2}','${b}','${customer}','Second purifier');
  insert into service_schedules(id,business_id,customer_id,asset_id,service_name,interval_unit,interval_value,next_due_date)
   values ('${schedule}','${b}','${customer}','${a}','Filter check','MONTHS',6,current_date);
  insert into business_checkouts(business_id,user_id,plan_id,provider_plan,subscription_id) values ('${b}','${owner}','business_v2_annual','plan_A','sub_1');
  set app.actor='${owner}'; set role authenticated;`);
    await assert.rejects(desk('list', {}, b2), /No workspace/);
    await assert.rejects(desk('order', { included: true }), /Paid plan required/);
    await assert.rejects(scan(), /permission denied/);
    await assert.rejects(db.query('select * from smart_tags'), /permission denied/);
    await db.exec('reset role;set role service_role');
    await assert.rejects(charge(29900), /Invalid checkout/);
    await charge(299000);
    await charge(299000);
    await charge(299000, 'pay_0002', 6);
    assert.equal(
      (await db.query<{ n: number }>('select count(*)::int as n from payment_transactions')).rows[0].n,
      2,
    );
    assert.equal(
      (
        await db.query<{ razorpay_payment_id: string }>(
          'select razorpay_payment_id from business_subscriptions',
        )
      ).rows[0].razorpay_payment_id,
      'pay_0001',
    );
    await db.exec('reset role;set role authenticated');
    await assert.rejects(db.query('select start_free_trial($1)', [b]), /ALREADY_PAID/);
    assert.equal(
      (
        await db.query<{ max_capacity: number }>('select max_capacity from check_customer_capacity($1,1)', [
          b,
        ])
      ).rows[0].max_capacity,
      1000,
    );
    const contacts = { label: 'Aqua Shop', phone: '9876500000' };
    await desk('publish', contacts);
    const order = await desk('order', { included: true });
    assert.ok(order.pack?.included);
    assert.equal(order.welcome, false);
    await assert.rejects(desk('order', { included: true }));
    const id = order.pack.id;
    await db.exec('reset role;set role service_role');
    const print = (labels: unknown) =>
      db.query('select rd_print_pack($1,$2)', [id, JSON.stringify(labels)]);
    pack.labels[0].digest = hash;
    await assert.rejects(print(pack.labels.slice(1)), /Expected 50/);
    await print(pack.labels);
    await assert.rejects(print(pack.labels), /not pending/);
    assert.equal(await scan(), null);
    await db.exec("update tag_packs set status='dispatched';reset role;set role authenticated;");
    const received = await desk('receive', { pack: id });
    assert.equal(received.tags.length, 50);
    assert.ok(!JSON.stringify(received).includes(hash));
    const open = pack.labels[2];
    const setup = tokenHash('0123456789AB');
    const invited = await desk('invite', { code: open.code, hash: setup });
    const invitation = invited.invites[0];
    assert.equal(invitation.phone, null);
    await assert.rejects(desk('attach', { code: open.code, customer, asset: a2 }), /Invitation pending/);
    await db.exec('reset role;set role service_role');
    const setupPage = await scan(open.digest);
    assert.deepEqual(setupPage, { setup: true, shop: contacts.label, code: open.code });
    const registration = {
      name: 'New owner',
      appliance: 'Second purifier',
      phone: '9123456789',
      consent: true,
    };
    const enrol = async (pin: string) =>
      (
        await db.query<{ ok: boolean }>('select rd_tag_enrol($1,$2,$3) as ok', [
          open.digest,
          pin,
          JSON.stringify(registration),
        ])
      ).rows[0].ok;
    assert.equal(await enrol('wrong'), false);
    assert.equal(await enrol(setup), true);
    assert.equal(await enrol(setup), false);
    assert.equal(await scan(open.digest), null);
    await db.exec('reset role;set role authenticated');
    const review = (await desk()).invites[0];
    assert.equal(review.phone, registration.phone);
    const acceptance = { code: open.code, approval: review.id, customer, asset: a2 };
    await assert.rejects(desk('attach', acceptance), /Owner verification/);
    await db.exec("reset role;update customers set phone='9123456789';set role authenticated");
    await assert.rejects(desk('attach', { ...acceptance, approval: randomUUID() }), /Owner verification/);
    const accepted = await desk('attach', acceptance);
    assert.equal(accepted.invites.length, 0);
    assert.equal(accepted.tags.find((t) => t.asset === a2)?.code, open.code);
    await desk('retire', { code: open.code, asset: a2 });
    await db.exec("reset role;update customers set phone='Private phone';set role authenticated");
    const link = { customer, asset: a, digest: hash };
    await assert.rejects(desk('attach', { ...link, customer: randomUUID() }), /Machine unavailable/);
    const assigned = await desk('attach', link);
    assert.equal(assigned.tags.filter((t) => t.state === 'active').length, 1);
    await assert.rejects(desk('attach', { ...link, asset: a2 }), /Already assigned/);
    const replacement = pack.labels[1];
    await assert.rejects(desk('attach', { customer, asset: a, code: replacement.code }), /unique/);
    await db.exec('reset role;set role service_role');
    assert.deepEqual(await scan(), {
      shop: contacts.label,
      phone: contacts.phone,
      code: pack.labels[0].code,
      canRequest: true,
    });
    assert.equal(await scan(hash, { ...form, consent: false }), null);
    const receipt = await scan(hash, form);
    assert.match(receipt.reference, /^[A-F0-9]{8}$/);
    assert.deepEqual(await scan(hash, form), receipt);
    await db.exec(`reset role; set app.actor='${staff}';set role authenticated`);
    assert.equal((await desk()).requests.length, 0);
    await assert.rejects(desk('retire', { code: pack.labels[0].code, asset: a }), /Manager/);
    await db.exec(`reset role; set app.actor='${owner}';set role authenticated`);
    const tickets = (await desk()).requests;
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0].asset, a);
    await assert.rejects(desk('status', { id: tickets[0].id, from: 'new', to: 'completed' }));
    let from = 'new';
    for (const to of ['contacted', 'booked', 'completed']) {
      const details = {
        slot: '2099-01-01T11:00',
        fee: '500.00',
        date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()),
        schedule,
      };
      if (to === 'completed')
        await assert.rejects(desk('status', { id: tickets[0].id, from, to, ...details, fee: '-100' }));
      const updated = await desk('status', { id: tickets[0].id, from, to, ...details });
      await assert.rejects(desk('status', { id: tickets[0].id, from, to, ...details }));
      assert.equal(updated.requests[0].status, to);
      from = to;
    }
    const unlock = (challenge: string) =>
      db
        .query<{ result: unknown }>('select rd_tag_dates($1,$2) as result', [hash, challenge])
        .then((x) => x.rows[0].result);
    await assert.rejects(unlock('wrong'), /permission denied/);
    const grant = {
      code: pack.labels[0].code,
      hash: tokenHash('DEMO'),
      registered: 'Private phone',
      customer,
    };
    await assert.rejects(
      desk('history_code', { ...grant, registered: form.phone }),
      /Check the registered/,
    );
    await desk('history_code', grant);
    await db.exec('reset role;set role service_role');
    for (let i = 0; i < 5; i++) assert.equal(await unlock('wrong'), null);
    assert.equal(await unlock(grant.hash), null);
    await db.exec('reset role;set role authenticated');
    await desk('history_code', grant);
    await db.exec('reset role;set role service_role');
    const history = (await unlock(grant.hash)) as { visits: string[] };
    assert.deepEqual(Object.keys(history).sort(), ['next', 'visits']);
    assert.equal(history.visits.length, 1);
    assert.equal(await unlock(grant.hash), null);
    await db.exec('reset role;set role authenticated');
    const replaced = await desk('replace', {
      customer,
      asset: a,
      code: replacement.code,
      oldCode: pack.labels[0].code,
    });
    assert.equal(replaced.tags.filter((t) => t.state === 'retired').length, 2);
    await db.exec('reset role;set role service_role');
    assert.equal(await scan(), null);
    assert.equal(
      (await db.query<{ n: number }>('select count(*)::int n from service_records')).rows[0].n,
      1,
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from reminders r join service_schedules s on r.schedule_id=s.id where r.due_date=(s.last_service_date+interval '6 months')::date",
        )
      ).rows[0].n,
      1,
    );
    assert.equal((await scan(replacement.digest)).code, replacement.code);
    await db.exec('update customers set archived_at=now()');
    assert.equal(await scan(replacement.digest), null);
    await db.exec(
      "update customers set archived_at=null;update business_subscriptions set status='cancelled'",
    );
    assert.equal((await scan(replacement.digest)).canRequest, false);
    assert.equal(await scan(replacement.digest, form), null);
    await db.exec('reset role;set role authenticated');
    await desk('unpublish');
    await db.exec('reset role;set role service_role');
    assert.equal(await scan(replacement.digest), null);
    console.log(
      'Passed migrations, annual billing, permissions, tag lifecycle and public intake in embedded PostgreSQL.',
    );
  } finally {
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message, e.detail, e.where, e.stack?.slice(0, 800));
  process.exitCode = 1;
});
