import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';
import { offerFor } from '../lib/billing/pilot-offer';

async function check() {
  const { db, actor, scalar, owner, shopper, staff, other, a, b, c, manage, service } =
    await fixture(true);
  try {
    for (const f of ['access-review', 'manual-grants'])
      await db.exec(readFileSync('supabase/staging/' + f + '.sql', 'utf8'));
    const change = (args: object = {}) =>
      manage('complimentary', {
        shop: c,
        confirm: c.slice(0, 8),
        version: null,
        action: 'grant',
        capacity: 250,
        days: 30,
        reason: 'Client pilot',
        ...args,
      });
    const status = async () => (await manage('details', { shop: c })).complimentary;
    const capacity = (n = 1) =>
      scalar('select to_jsonb(t) from public.check_customer_capacity($1,$2) t', c, n);
    const lookup = () => scalar('select plan_id from public.check_customer_capacity($1,null)', c);
    const forbidden = { code: '42501' };
    for (const user of [shopper, staff, other]) {
      await actor(user);
      await assert.rejects(change(), forbidden);
    }
    await actor(owner, 'aal1');
    await assert.rejects(change(), forbidden);
    await actor(owner, 'aal2', 1000);
    await assert.rejects(change(), forbidden);
    await actor(owner);
    await assert.rejects(scalar('select * from rd_ops.access_decisions'), forbidden);
    await assert.rejects(scalar("select rd_ops.rd_console('dashboard')"), forbidden);
    assert.match((await status()).blocked, /verified/);
    await assert.rejects(change());
    for (const shop of [a, b]) await assert.rejects(change({ shop, confirm: shop.slice(0, 8) }));
    await db.exec(
      `reset role;insert into public.business_members(business_id,user_id,role) values('${c}','${shopper}','owner'),('${c}','${owner}','staff');`,
    );
    await actor(owner);
    await assert.rejects(change(), /Ineligible/);
    await db.exec(`reset role;delete from public.business_members where business_id='${c}' and user_id='${owner}';
 insert into public.business_checkouts(business_id,user_id,plan_id,provider_plan,subscription_id) values('${c}','${shopper}','business_v2_monthly','provider','sub_test');`);
    await actor(owner);
    await assert.rejects(change(), /Ineligible/);
    await db.exec(`reset role;delete from public.business_checkouts where business_id='${c}'`);
    const before = await scalar(
      'select to_jsonb(s) from public.business_subscriptions s where business_id=$1',
      c,
    );
    await actor(owner);
    for (const bad of [
      { confirm: 'wrong' },
      { days: 365 },
      { reason: '' },
      { reason: 'other' },
      { action: 'paid' },
      { capacity: 9999 },
      { action: 'replace' },
    ])
      await assert.rejects(change(bad));
    assert.equal((await status()).blocked, null);
    await change();
    const first = await status();
    assert.equal(first.effective, true);
    assert.equal(first.capacity, 250);
    await assert.rejects(change());
    await actor(other);
    await assert.rejects(capacity(), forbidden);
    await actor(shopper);
    assert.equal(await lookup(), 'complimentary_250');
    assert.equal((await capacity(250)).allowed, true);
    assert.equal((await capacity(251)).allowed, false);
    assert.match(offerFor((await capacity()).plan_id)!.name, /Complimentary/);
    const add = () =>
      db.exec(
        `insert into public.customers(business_id,name,phone) values ('${c}','Over limit','0000')`,
      );
    await db.exec(`insert into public.customers(business_id,name,phone)
      select '${c}','Sample '||i,i::text from generate_series(1,250) i`);
    await assert.rejects(add(), { code: '23514' });
    await service();
    assert.equal(await scalar('select public.rd_tag_paid($1)', c), false);
    await actor(owner);
    await change({ action: 'replace', version: first.version, capacity: 1000, days: 90 });
    const next = await status();
    assert.equal(next.capacity, 1000);
    await actor(shopper);
    await add();
    await actor(owner);
    await assert.rejects(
      change({ action: 'replace', version: next.version, capacity: 250 }),
      /Capacity too small/,
    );
    await assert.rejects(change({ action: 'revoke', version: first.version }));
    await change({ action: 'revoke', version: next.version, reason: 'Access correction' });
    const revoked = await status();
    assert.equal(revoked.current, false);
    await actor(shopper);
    assert.equal(await scalar('select count(*) from public.check_customer_capacity($1,null)', c), 0);
    assert.equal((await capacity()).max_capacity, 25);
    await assert.rejects(add(), { code: '23514' });
    await db.exec(
      `update public.customers set archived_at=now() where business_id='${c}' and name='Over limit'`,
    );
    await assert.rejects(
      db.exec(
        `update public.customers set archived_at=null where business_id='${c}' and name='Over limit'`,
      ),
      { code: '23514' },
    );
    await actor(owner);
    await change({ version: revoked.version, days: 7 });
    await db.exec(
      `reset role;update rd_ops.access_decisions set started=started-interval '8 days',ends=ends-interval '8 days' where seq=(select max(seq) from rd_ops.access_decisions)`,
    );
    await actor(shopper);
    assert.equal(await scalar('select count(*) from public.check_customer_capacity($1,null)', c), 0);
    assert.equal((await capacity()).max_capacity, 25);
    await db.exec('reset role');
    assert.deepEqual(
      await scalar('select to_jsonb(s) from public.business_subscriptions s where business_id=$1', c),
      before,
    );
    assert.equal(
      await scalar(
        "select count(*) from rd_ops.audit where operation like 'Complimentary %' and actor=$1",
        owner,
      ),
      4,
    );
    assert.equal(await scalar('select count(*) from public.payment_transactions'), 0);
    await actor(owner);
    await change({ version: (await status()).version });
    await service();
    await db.exec(
      `insert into public.business_checkouts(business_id,user_id,plan_id,provider_plan,subscription_id) values('${c}','${shopper}','business_v2_monthly','provider','sub_test');`,
    );
    await scalar(
      "select public.rd_apply_business_charge($1,'business_v2_monthly','provider','sub_test','pay_test',29900,now(),now()+interval '30 days')",
      c,
    );
    await actor(shopper);
    assert.equal((await capacity()).plan_id, 'business_v2_monthly');
    await actor(owner);
    assert.equal((await status()).effective, false);
    await assert.rejects(change({ action: 'replace', version: (await status()).version }));
    await manage('lock');
    await assert.rejects(change(), forbidden);
    console.log(
      'Owner verification, eligibility, stale edits, replacement, revocation, expiry, audit and paid conversion passed.',
    );
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 500), e.where);
  process.exitCode = 1;
});
