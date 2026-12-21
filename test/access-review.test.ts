import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';

async function check() {
  const { db, actor, scalar, owner, shopper, other, staff, a, b, manage, tags, shop } = await fixture(true);
  try {
    await db.exec(readFileSync('supabase/staging/access-review.sql', 'utf8'));
    const expected = [
      'add_business_member',
      'check_customer_capacity',
      'create_business_and_owner',
      'is_business_member',
      'is_business_owner_or_manager',
      'rd_admin_access',
      'rd_console',
      'rd_pack_access',
      'rd_shop_support',
      'rd_start_supervisor_test',
      'rd_supervisor_status',
      'rd_tag_desk',
      'start_free_trial',
    ];
    for (const role of ['anon', 'authenticated']) {
      const { rows } = await db.query<{ proname: string }>(
        `select proname from pg_proc where prosecdef and
       pronamespace='public'::regnamespace and has_function_privilege($1,oid,'EXECUTE') order by proname`,
        [role],
      );
      assert.deepEqual(
        rows.map((r) => r.proname),
        role === 'anon' ? [] : expected,
      );
    }
    const manager = randomUUID(),
      recipient = randomUUID();
    await db.exec(`insert into auth.users(id,email,email_confirmed_at,banned_until,deleted_at) values
     ('${manager}','manager@example.invalid',now(),null,null),
     ('${recipient}','recipient@example.invalid',now(),null,null),
     (gen_random_uuid(),'pending@example.invalid',null,null,null),
     (gen_random_uuid(),'deleted@example.invalid',now(),null,now()),
     (gen_random_uuid(),'suspended@example.invalid',now(),now()+interval '1 day',null),
     (gen_random_uuid(),'ambiguous@example.invalid',now(),null,null),
     (gen_random_uuid(),'AMBIGUOUS@example.invalid',now(),null,null);
     update public.profiles set email='outdated@example.invalid' where id='${recipient}';
     update public.profiles set email='recipient@example.invalid' where id='${other}';`);
    const invite = (id: string, email: string, role = 'staff') =>
      scalar('select public.add_business_member($1,$2,$3)', id, email, role);
    const capacity = (id: string) =>
      scalar('select current_active_count from public.check_customer_capacity($1)', id);
    const forbidden = { code: '42501' };
    await actor(other);
    assert.equal(await capacity(b), 1);
    await assert.rejects(capacity(a), forbidden);
    await assert.rejects(capacity(randomUUID()), forbidden);
    assert.equal(await scalar('select public.is_business_member($1)', a), false);
    assert.equal(await scalar('select public.is_business_owner_or_manager($1)', a), false);
    assert.equal(await scalar('select public.rd_pack_access($1)', a), false);
    assert.equal(await scalar('select public.rd_supervisor_status()'), null);
    assert.equal(await scalar('select public.rd_admin_access()'), null);
    await assert.rejects(scalar('select public.rd_start_supervisor_test()'));
    await assert.rejects(scalar('select public.start_free_trial($1)', a), forbidden);
    await assert.rejects(manage('dashboard'), forbidden);
    await assert.rejects(tags(a));
    await assert.rejects(shop(a));
    await assert.rejects(invite(a, 'recipient@example.invalid'), forbidden);
    await assert.rejects(db.exec("update public.profiles set email='new@example.invalid'"), forbidden);
    assert.equal(await scalar('select count(*) from public.profiles'), 1);
    assert.deepEqual((await db.query("update public.profiles set full_name='Allowed' returning id")).rows, [
      { id: other },
    ]);
    await actor(staff);
    assert.equal(await capacity(a), 1);
    await assert.rejects(invite(a, 'recipient@example.invalid'), forbidden);
    await assert.rejects(scalar('select public.start_free_trial($1)', a), forbidden);
    await actor(shopper);
    for (const bad of ['pending', 'deleted', 'suspended', 'ambiguous', 'unknown', 'outdated']) {
      await assert.rejects(invite(a, bad + '@example.invalid'), /No unique verified recipient/);
    }
    assert.equal((await invite(a, 'manager@example.invalid', 'manager')).user_id, manager);
    await actor(manager);
    for (const role of ['owner', 'manager', 'invalid'])
      await assert.rejects(invite(a, 'recipient@example.invalid', role), forbidden);
    assert.equal((await invite(a, '  ReCipient@example.invalid ')).user_id, recipient);
    await assert.rejects(invite(a, 'recipient@example.invalid'), /Already a member/);
    const addTemplate = (business: string) =>
      scalar(
        "insert into public.message_templates(business_id,name,template_type,message_body) values ($1,'renew','DUE_SOON','Reminder') returning id",
        business,
      );
    const template = await addTemplate(a);
    await assert.rejects(addTemplate(b), forbidden);
    await actor(staff);
    assert.equal(
      await scalar('select message_body from public.message_templates where id=$1', template),
      'Reminder',
    );
    await assert.rejects(addTemplate(a), forbidden);
    assert.equal(
      (await db.query("update public.message_templates set name='edit' where id=$1 returning id", [template]))
        .rows.length,
      0,
    );
    assert.equal(
      (await db.query('delete from public.message_templates where id=$1 returning id', [template])).rows
        .length,
      0,
    );
    await actor(shopper);
    assert.equal(
      await scalar("update public.message_templates set name='edit' where id=$1 returning id", template),
      template,
    );
    assert.equal(
      await scalar('delete from public.message_templates where id=$1 returning id', template),
      template,
    );
    await actor(other);
    assert.equal(await scalar('select public.is_business_member($1)', a), false);
    await actor(recipient);
    assert.equal(await scalar('select public.is_business_member($1)', a), true);
    assert.equal(await scalar('select public.is_business_owner_or_manager($1)', a), false);
    await scalar("select public.create_business_and_owner('Isolated test workspace')");
    assert.equal(await scalar("select count(*) from public.business_members where role='owner'"), 1);
    await db.exec('reset role');
    await scalar("select rd_supervisor.authorize_google('owner@example.invalid')");
    await actor(owner);
    const id = (await scalar('select public.rd_start_supervisor_test()')).businessId;
    assert.equal(await capacity(id), 0);
    await assert.rejects(invite(id, 'shop@example.invalid'), forbidden);
    console.log(
      'Passed authenticated function checks, shop boundaries, verified invitations, profile and template access.',
    );
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.where, e.stack?.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 1;
});
