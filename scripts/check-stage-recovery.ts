// Restore the limited staging practice export in memory. No remote client, account,
// messaging or order worker is instantiated. Read a single projected JSON row from stdin.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tagDatabase } from '../test/tag-db';

async function main() {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  assert.deepEqual(Object.keys(input).sort(), ['packs', 'tickets', 'visits']);
  assert.deepEqual([input.visits.length, input.tickets.length, input.packs.length], [12, 2, 1]);
  const db = await tagDatabase(false, true);
  try {
    await db.exec(readFileSync('supabase/staging/access-review.sql', 'utf8'));
    await db.exec(
      'create table rd_ops.staging_monitor(enabled boolean);insert into rd_ops.staging_monitor values(true)',
    );
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const counters = [0, 0, 0];
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries())
        await tx.query("insert into public.businesses(id,name,slug) values ($1,'Demo shop',$2)", [
          id,
          'rd-staging-practice-01-' + (i + 1),
        ]);
      for (const v of input.visits) {
        const b = ids[v.shop - 1];
        assert.ok(b && Number.isInteger(v.slot) && v.slot === ++counters[v.shop - 1]);
        const c = randomUUID(),
          a = randomUUID(),
          s = randomUUID();
        await tx.query(
          "insert into public.customers(id,business_id,name,phone,notes) values($1,$2,'Demo · Local',$3,'SYNTHETIC. Do not contact.')",
          [c, b, '0000000' + v.shop + '0' + v.slot],
        );
        await tx.query(
          "insert into public.assets(id,business_id,customer_id,serial_number) values($1,$2,$3,'DEMO-LOCAL')",
          [a, b, c],
        );
        await tx.query(
          `insert into public.service_records(business_id,customer_id,asset_id,service_name,service_date,fee_charged)
         values($1,$2,$3,'Practice visit',$4,$5)`,
          [b, c, a, v.visit, v.fee],
        );
        await tx.query(
          `insert into public.service_schedules(id,business_id,customer_id,asset_id,service_name,last_service_date,next_due_date,interval_value)
         values($1,$2,$3,$4,'Practice visit',$5,$6,$7)`,
          [s, b, c, a, v.previous, v.due, v.months],
        );
        await tx.query(
          'insert into public.reminders(business_id,customer_id,schedule_id,due_date,status) values($1,$2,$3,$4,$5)',
          [b, c, s, v.reminder_date, v.reminder_state],
        );
      }
      assert.deepEqual(counters, [6, 4, 2]);
      for (const t of input.tickets)
        await tx.query(
          'insert into rd_ops.tickets(shop,opener,state,category) values($1,gen_random_uuid(),$2,$3)',
          [ids[t.shop - 1], t.state, t.category],
        );
      for (const p of input.packs)
        await tx.query(
          'insert into public.tag_packs(business_id,status,included,price_paise) values($1,$2,true,0)',
          [ids[p.shop - 1], p.status],
        );
    });
    const snapshot = readFileSync('supabase/staging/practice-export.sql', 'utf8');
    assert.deepEqual((await db.query(snapshot)).rows, [input]);
    assert.deepEqual(
      (
        await db.query(
          `select (select count(*) from auth.users) as users,(select count(*) from rd_ops.outbox) as jobs`,
        )
      ).rows,
      [{ users: 0, jobs: 0 }],
    );
    // Create a temporary login only in this in-memory copy and verify the restored scope.
    const user = randomUUID();
    await db.query('insert into auth.users(id) values($1)', [user]);
    await db.query("insert into public.business_members(business_id,user_id,role) values($1,$2,'owner')", [
      ids[0],
      user,
    ]);
    await db.exec(`set role authenticated;set app.actor='${user}'`);
    assert.deepEqual(
      (await db.query('select business_id,count(*) as n from public.reminders group by business_id')).rows,
      [{ business_id: ids[0], n: 6 }],
    );
    await assert.rejects(db.query('select * from rd_ops.tickets'), { code: '42501' });
    console.log(
      'PASS. Restored 12 practice visit and renewal records, two ticket states and one pack status. Scope and privacy checks passed.',
    );
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error('Practice restore failed', e.code || e.name);
  process.exitCode = 1;
});
