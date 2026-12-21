import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';

async function run() {
  const { db, actor, manage, tags, owner, shopper } = await fixture();
  try {
    const seed = readFileSync('supabase/staging/demo-shops.sql', 'utf8');
    await assert.rejects(db.exec(seed), /private staging/);
    // The test database has three unrelated fixture shops. Only the disposable db is reset.
    await db.exec(`
      create function rd_ops.collect_staging_health() returns boolean language sql as $$select true$$;
      update rd_ops.release_gate set welcome=false,refills=false;
    `);
    await assert.rejects(db.exec(seed), /empty business/);
    await db.exec('truncate public.businesses cascade');
    await db.exec(seed);
    await db.exec(seed);
    await actor(shopper);
    await assert.rejects(manage('dashboard'), { code: '42501' });
    await actor(owner);
    const home = await manage('dashboard');
    assert.deepEqual(
      [home.shops, home.customers, home.trials, home.paying, home.orders, home.open],
      [3, 12, 1, 2, 1, 2],
    );
    const [order] = (await manage('orders')).rows;
    const pack = { id: order.id, shop: order.shop };
    const details = await manage('details', { shop: order.shop });
    assert.equal(details.rows.length, 6);
    assert.ok(details.rows.every((r: any) => r.phone.startsWith('•••• ')));
    assert.equal((await manage('billing')).rows.length, 0);
    await actor(shopper);
    await assert.rejects(tags(order.shop));
    await actor(owner);
    await assert.rejects(tags(order.shop, 'receive', { pack: pack.id }));
    await manage('address', pack);
    const { labels } = await manage('print', pack);
    assert.equal(new Set(labels.map((r: any) => r.token)).size, 50);
    assert.deepEqual((await manage('print', pack)).labels, labels);
    await manage('printed', pack);
    await manage('dispatch', { ...pack, courier: 'DEMO', tracking: 'TEST-01' });
    assert.equal((await tags(pack.shop, 'receive', { pack: pack.id })).tags.length, 50);
    await db.exec('reset role');
    assert.equal(
      (await db.query('select * from rd_ops.shipments where seed is not null or destination is not null'))
        .rows.length,
      0,
    );
    assert.equal((await db.query('select * from rd_ops.outbox')).rows.length, 0);
    console.log(
      'PASS: safe re-run, scoped shop, masked customers, support and 50-sticker receipt. No outbound messages.',
    );
  } finally {
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
