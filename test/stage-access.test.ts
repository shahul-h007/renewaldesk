import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statement } from '../scripts/stage-access.mjs';
import { fixture } from './ops-fixture';

async function check() {
  const { db, scalar, owner, actor, manage, shopper, tags } = await fixture(true);
  try {
    // All changes, including the reset below, are confined to the in-memory fixture.
    await db.exec(`
      truncate public.businesses cascade;
      create function rd_ops.collect_staging_health() returns boolean language sql as $$select true$$;
      create table rd_ops.staging_monitor(enabled boolean);
      insert into rd_ops.staging_monitor values(true);
      update rd_ops.release_gate set welcome=false,refills=false;`);
    await db.exec(readFileSync('supabase/staging/demo-shops.sql', 'utf8'));
    const emailWrite = () =>
      scalar("select has_column_privilege('authenticated','public.profiles','email','UPDATE')");
    await db.exec('update rd_ops.release_gate set welcome=true');
    await assert.rejects(db.exec(statement), /isolated practice/);
    await db.exec('rollback; update rd_ops.release_gate set welcome=false');
    // Force a failed postcondition after all DDL to verify rollback of the whole batch.
    await assert.rejects(
      db.exec(statement.replace('if has_column_privilege', 'if true or has_column_privilege')),
      /verification failed/,
    );
    await db.exec('rollback');
    assert.equal(await emailWrite(), true);
    assert.equal(await scalar("select to_regclass('public.rd_open_requests_by_asset') is null"), true);
    await db.exec(statement);
    assert.equal(await emailWrite(), false);
    await assert.rejects(db.exec(statement), /Review installed/);
    await db.exec('rollback');
    await actor(owner);
    const home = await manage('dashboard');
    assert.deepEqual([home.shops, home.customers, home.orders, home.open], [3, 12, 1, 2]);
    const [order] = (await manage('orders')).rows;
    assert.equal(
      await scalar('select current_active_count from public.check_customer_capacity($1)', order.shop),
      6,
    );
    assert.equal((await tags(order.shop)).pack.id, order.id);
    await actor(shopper);
    await assert.rejects(
      scalar('select current_active_count from public.check_customer_capacity($1)', order.shop),
      { code: '42501' },
    );
    await assert.rejects(manage('dashboard'), { code: '42501' });
    console.log('Passed isolated rollout, failed postcondition rollback, replay refusal and shop checks.');
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message, e.where || e.stack?.slice(0, 330));
  process.exitCode = 1;
});
