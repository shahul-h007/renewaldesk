import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tagDatabase } from './tag-db';
import { tokenHash } from '../lib/tag-server';

async function main() {
  const db = await tagDatabase();
  const [owner, other, shop, bad] = Array.from({ length: 4 }, () => randomUUID());
  const scalar = async (sql: string, params: any[] = []) => {
    const result = await db.query<any>(sql, params);
    return result.rows[0] ? (Object.values(result.rows[0])[0] as any) : null;
  };
  const actor = (id: string) => db.exec(`reset role;set app.actor='${id}';set role authenticated;`);
  const admin = () => db.exec('reset role;');
  const status = () => scalar('select rd_supervisor_status()');
  const activate = () => scalar('select rd_start_supervisor_test()');
  const grant = (email: string) => scalar('select rd_supervisor.authorize_google($1)', [email]);
  const desk = (id: string, op = 'list', args: object = {}) =>
    scalar('select rd_tag_desk($1,$2,$3)', [id, op, JSON.stringify(args)]);
  try {
    await db.exec(`
      grant select,insert on public.customers,public.assets to authenticated;
      insert into auth.users(id,email,email_confirmed_at) values
        ('${owner}','tester@example.test',now()),('${other}','else@example.test',now()),
        ('${bad}','bad@example.test',null);
      insert into auth.identities(user_id,provider,identity_data) values
        ('${owner}','google','{"email":"tester@example.test","email_verified":true}'),
        ('${other}','google','{"email":"else@example.test","email_verified":true}'),
        ('${bad}','google','{"email":"bad@example.test","email_verified":true}');
      insert into businesses(id,name) values('${shop}','Unchanged workshop');
      insert into business_members(business_id,user_id,role) values('${shop}','${owner}','owner');
      insert into business_subscriptions(business_id,plan_id,billing_type,status,max_active_customers,is_lifetime)
        values('${shop}','founding_lifetime','lifetime_purchase','active',100,true);`);
    const original = await scalar('select to_jsonb(s) from business_subscriptions s where business_id=$1', [
      shop,
    ]);
    await assert.rejects(grant('bad@example.test'));
    await assert.rejects(grant('unknown@example.test'));
    await actor(owner);
    assert.equal(await status(), null);
    await assert.rejects(activate());
    await assert.rejects(grant('tester@example.test'));
    await admin();
    await db.exec("update auth.identities set provider='email' where user_id='" + owner + "'");
    await assert.rejects(grant('tester@example.test'));
    await db.exec("update auth.identities set provider='google' where user_id='" + owner + "'");
    assert.equal(await grant('Tester@Example.Test'), owner);
    assert.equal(await grant('tester@example.test'), owner);
    await db.exec('set role anon');
    await assert.rejects(status());
    await assert.rejects(activate());
    await actor(other);
    assert.equal(await status(), null);
    await assert.rejects(activate());
    await actor(owner);
    assert.equal((await status()).started, false);
    const test = await activate();
    assert.equal(test.active, true);
    const b = test.businessId;
    assert.ok(b && b !== shop);
    assert.deepEqual(await activate(), test);
    await assert.rejects(desk(shop), /Test workspace required/);
    await assert.rejects(desk(shop,'order',{included:false}), /Test workspace required/);
    const allowed = () => scalar('select allowed from check_customer_capacity($1,1)', [b]);
    assert.equal(await allowed(), true);
    const data = await desk(b);
    assert.equal(data.tags.length, 50);
    assert.equal(data.paid, true);
    assert.equal(data.manager, true);
    assert.equal(Object.keys(data.testLabels).length, 50);
    assert.equal(new Set(Object.values(data.testLabels)).size, 50);
    await assert.rejects(desk(b, 'order', { included: false }));
    await assert.rejects(scalar('select label_seed from rd_supervisor.grants'));
    await assert.rejects(scalar('select rd_supervisor.revoke_access($1)', [owner]));
    await actor(other);
    await assert.rejects(desk(b));
    await assert.rejects(allowed());
    await admin();
    assert.equal(await scalar('select count(*) from businesses'), 2);
    assert.deepEqual(
      await scalar('select to_jsonb(s) from business_subscriptions s where business_id=$1', [shop]),
      original,
    );
    assert.equal(await scalar('select count(*) from payment_transactions'), 0);
    assert.equal(await scalar('select count(*) from business_checkouts'), 0);
    assert.equal(
      await scalar(
        "select count(*) from tag_packs where business_id=$1 and included and status='received' and price_paise=0",
        [b],
      ),
      1,
    );
    assert.equal(
      await scalar(
        "select count(*) from business_subscriptions where is_supervisor_test and plan_id='business_v2_annual' and max_active_customers=1000 and current_period_end=current_period_start+interval '1 year' and razorpay_subscription_id is null and cancel_at_period_end",
      ),
      1,
    );
    const labels = await db.query<{ code: string; digest: string }>(
      'select code,digest from smart_tags where business_id=$1',
      [b],
    );
    for (const row of labels.rows) assert.equal(tokenHash(data.testLabels[row.code]), row.digest);
    const { code, digest } = labels.rows[0];
    const person = randomUUID(),
      asset = randomUUID();
    await actor(owner);
    await db.exec(`insert into customers(id,name,phone,business_id) values('${person}','Sample','9000000000','${b}');
      insert into assets(id,customer_id,business_id) values('${asset}','${person}','${b}');`);
    await actor(owner);
    await db.exec(`insert into customers(name,phone,business_id)
      select 'Sample '||n,'9000000000','${b}' from generate_series(1,999) n`);
    assert.equal(await allowed(), false);
    const insertOne = () =>
      db.query("insert into customers(name,phone,business_id) values ('Extra','9000000000',$1)", [b]);
    await assert.rejects(insertOne(), /capacity reached/);
    await desk(b, 'publish', { label: 'Test workshop', phone: '9000000000' });
    await desk(b, 'attach', { code, customer: person, asset });
    await db.exec('reset role;set role service_role');
    const scan = () => scalar('select rd_tag_portal($1)', [digest]);
    assert.deepEqual(await scan(), { shop: 'Test workshop', phone: '9000000000', canRequest: true, code });
    await admin();
    await db.exec(
      `update auth.identities set identity_data='{"email":"fake@example.test","email_verified":true}' where user_id='${owner}';`,
    );
    await actor(owner);
    assert.equal(await status(), null);
    await assert.rejects(desk(b));
    await admin();
    assert.equal(await scan(), null);
    await db.exec(`update auth.identities set identity_data='{"email":"tester@example.test","email_verified":true}' where user_id='${owner}';
      update rd_supervisor.grants set started_at=now()-interval '2 years',expires_at=now()-interval '1 day';`);
    assert.equal(await scan(), null);
    await actor(owner);
    await assert.rejects(activate());
    await assert.rejects(desk(b));
    await assert.rejects(insertOne(), /Inactive test workspace/);
    assert.equal(await scalar('select is_trial_expired from check_customer_capacity($1,1)', [b]), true);
    await admin();
    await db.exec("update rd_supervisor.grants set expires_at=now()+interval '1 day'");
    await scalar('select rd_supervisor.revoke_access($1)', [owner]);
    assert.equal(await scan(), null);
    assert.equal(await scalar('select count(*) from business_members where business_id=$1', [b]), 0);
    assert.equal(await scalar('select count(*) from business_members where business_id=$1', [shop]), 1);
    assert.equal(
      await scalar('select status from business_subscriptions where business_id=$1', [b]),
      'cancelled',
    );
    assert.deepEqual(
      await scalar('select to_jsonb(s) from business_subscriptions s where business_id=$1', [shop]),
      original,
    );
    await assert.rejects(grant('tester@example.test'));
    await actor(owner);
    await assert.rejects(activate());
    await assert.rejects(desk(b));
    console.log(
      'Passed verified supervisor grant, isolated annual workspace, all 50 test labels, expiry and revocation.',
    );
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e.message, e.where || e.stack);
  process.exitCode = 1;
});
