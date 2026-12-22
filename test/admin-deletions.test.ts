import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';

async function check() {
  const { db, scalar, actor, owner, shopper, other, staff, a, b, c, person, privatePerson } =
    await fixture(true);
  try {
    for (const f of ['access-review', 'manual-grants', 'admin-deletions'])
      await db.exec(readFileSync('supabase/staging/' + f + '.sql', 'utf8'));
    const customer = { kind: 'customer', shop: a, target: person };
    const business = { kind: 'business', shop: c, target: c };
    const manage = (op: string, args: object) =>
      scalar('select public.rd_admin_deletion($1,$2)', op, JSON.stringify(args));
    const review = (args: object) => manage('review_deletion', args);
    const confirm = (args: typeof customer, token: string, extra: object = {}) =>
      manage('confirm_deletion', {
        ...args,
        review: token,
        reason: 'Test data',
        confirm: 'DELETE ' + args.target.slice(0, 8).toUpperCase(),
        ...extra,
      });
    const ownerSetup = async (sql: string) => {
      await db.exec('reset role;' + sql);
      await actor(owner);
    };
    const forbidden = { code: '42501' };
    for (const user of [staff, shopper, other]) {
      await actor(user);
      await assert.rejects(review(customer), forbidden);
      await assert.rejects(confirm(business, randomUUID()), forbidden);
    }
    await actor(owner, 'aal1');
    await assert.rejects(review(business), forbidden);
    await actor(owner);
    await assert.rejects(scalar('select * from rd_ops.deletion_reviews'), forbidden);
    await assert.rejects(scalar("select rd_ops.admin_deletion('review_deletion','{}')"), forbidden);
    await assert.rejects(manage('unsupported', business), /Invalid operation/);
    for (const role of ['anon', 'service_role']) {
      await db.exec('reset role; set role ' + role);
      await assert.rejects(review(business), forbidden);
    }
    await actor(owner);
    await assert.rejects(review({ ...customer, shop: b }), /Customer unavailable/);
    await assert.rejects(review({ ...business, target: a }), /scope/);
    assert.match((await review({ ...business, shop: a, target: a })).blocked, /Billing/);
    const asset = randomUUID(),
      pack = randomUUID(),
      tag = randomUUID();
    await ownerSetup(`
 insert into public.assets(id,business_id,customer_id) values('${asset}','${a}','${person}');
 insert into public.service_records(business_id,customer_id,asset_id,service_name,service_date) values('${a}','${person}','${asset}','Repair',current_date);
 insert into public.tag_packs(id,business_id,included,price_paise,status) values('${pack}','${a}',true,0,'received');
 insert into public.smart_tags(id,business_id,pack_id,code,digest,asset_id,activated_at)
 values('${tag}','${a}','${pack}','RD-ABCD0123',repeat('a',64),'${asset}',now());
 insert into public.tag_access(tag_id,code_hash) values('${tag}',repeat('b',64));
 insert into public.tag_requests(tag_id,asset_id,request_key,issue,phone,contact_time) values('${tag}','${asset}',gen_random_uuid(),'Other','9876500123','Morning');
 insert into public.customers(business_id,name,phone) values ('${a}','Unaffected','9123400000');
 `);
    assert.match((await review(customer)).blocked, /service requests/);
    await ownerSetup("update public.tag_requests set status='closed'");
    const first = await review(customer);
    assert.equal(first.impact.assets, 1);
    assert.equal(first.impact.records, 1);
    assert.equal(first.impact.tags, 1);
    assert.doesNotMatch(JSON.stringify(first), /9876500123|Example Person/);
    await actor(owner, 'aal2', 1000);
    await assert.rejects(confirm(customer, first.review), forbidden);
    await actor(owner);
    assert.ok((await confirm(customer, randomUUID())).blocked);
    assert.ok((await confirm(customer, first.review, { confirm: 'DELETE' })).blocked);
    assert.ok((await confirm(customer, first.review, { reason: 'other' })).blocked);
    assert.ok((await confirm({ ...customer, shop: b, target: privatePerson }, first.review)).blocked);
    await ownerSetup('update rd_ops.deletion_reviews set expires=now()');
    assert.match((await confirm(customer, first.review)).blocked, /expired/);
    const next = await review(customer);
    await ownerSetup(`update public.customers set name='Corrected' where id='${person}'`);
    assert.match((await confirm(customer, next.review)).blocked, /changed/);
    const last = await review(customer);
    assert.equal((await confirm(customer, last.review)).deleted, person);
    assert.ok((await confirm(customer, last.review)).blocked);
    await db.exec('reset role');
    for (const table of ['assets', 'service_records', 'tag_access', 'tag_requests'])
      assert.equal(await scalar('select count(*) from public.' + table), 0);
    assert.equal(
      await scalar(
        'select retired_at is not null and asset_id is null from public.smart_tags where id=$1',
        tag,
      ),
      true,
    );
    assert.equal(await scalar('select count(*) from public.customers where business_id=$1', a), 1);
    assert.equal(await scalar('select count(*) from public.customers where id=$1', privatePerson), 1);
    const logins = await scalar('select count(*) from auth.users');
    await actor(owner);
    const draft = await review(business);
    await ownerSetup(`insert into public.business_members(business_id,user_id,role) values('${c}','${shopper}','owner');
 insert into public.customers(business_id,name,phone) values('${c}','Disposable','9234567890');`);
    assert.match((await confirm(business, draft.review)).blocked, /changed/);
    const ready = await review(business);
    await ownerSetup(
      `insert into public.tag_packs(business_id,included,price_paise) values('${c}',true,0)`,
    );
    assert.match((await confirm(business, ready.review)).blocked, /sticker/);
    await ownerSetup(`update public.tag_packs set status='cancelled' where business_id='${c}'`);
    const swapped = await review(business);
    await ownerSetup(`update public.business_members set user_id='${other}' where business_id='${c}'`);
    assert.match((await confirm(business, swapped.review)).blocked, /changed/);
    const final = await review(business);
    assert.equal(final.impact.customers, 1);
    assert.ok((await confirm(business, ready.review)).blocked);
    assert.equal((await confirm(business, final.review)).deleted, c);
    assert.ok((await confirm(business, final.review)).blocked);
    await db.exec('reset role');
    assert.equal(await scalar('select count(*) from auth.users'), logins);
    assert.equal(await scalar('select count(*) from public.businesses'), 2);
    assert.equal(await scalar('select count(*) from public.business_subscriptions'), 2);
    assert.equal(await scalar('select count(*) from public.customers where business_id=$1', c), 0);
    assert.equal(
      await scalar(
        "select count(*) from rd_ops.audit where operation in ('Business deleted','Customer deleted') and reason='Test data'",
      ),
      2,
    );
    console.log('Admin deletion checks passed');
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.where, e.stack?.slice(0, 500));
  process.exitCode = 1;
});
