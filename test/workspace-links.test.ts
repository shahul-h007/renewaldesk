import { fixture } from './ops-fixture';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

async function main() {
  const { db, actor, shopper, other, owner, manage, scalar, a, b, person, privatePerson } = await fixture();
  try {
    await db.exec(
      'grant select,insert,update,delete on public.customers,public.assets,public.service_records to authenticated',
    );
    const cid = randomUUID(),
      asset = randomUUID();
    await actor(shopper);
    await db.query(
      "insert into customers(id,business_id,name,phone) values ($1,$2,'Example','9111111111')",
      [cid, a],
    );
    await db.query('insert into assets(id,business_id,customer_id) values ($1,$2,$3)', [asset, a, cid]);
    await assert.rejects(
      db.query("insert into customers(business_id,name,phone) values ($1,'Wrong','9111111111')", [b]),
      { code: '42501' },
    );
    await assert.rejects(
      db.query('insert into assets(business_id,customer_id) values ($1,$2)', [a, privatePerson]),
      { code: '23503' },
    );
    await assert.rejects(db.query('update assets set customer_id=$1 where id=$2', [privatePerson, asset]), {
      code: '23503',
    });
    const record =
      "insert into service_records(business_id,customer_id,asset_id,service_name,service_date) values($1,$2,$3,'Inspection',current_date)";
    await assert.rejects(db.query(record, [a, person, asset]), { code: '23503' });
    await db.query(record, [a, cid, asset]);
    await actor(other);
    assert.equal(await scalar('select count(*)::int from customers where id=$1', cid), 0);
    assert.equal(
      (await db.query("update customers set name='Wrong' where id=$1 returning id", [cid])).rows.length,
      0,
    );
    assert.equal((await db.query('delete from customers where id=$1 returning id', [cid])).rows.length, 0);
    await actor(shopper);
    await db.query('delete from assets where id=$1', [asset]);
    assert.equal(
      await scalar(
        'select count(*)::int from service_records where customer_id=$1 and asset_id is null',
        cid,
      ),
      1,
    );
    await db.query('delete from customers where id=$1', [cid]);
    assert.equal(await scalar('select count(*)::int from service_records where customer_id=$1', cid), 0);
    await actor(owner);
    await manage('lock');
    await assert.rejects(manage('dashboard'), { code: '42501' });
    console.log(
      'Passed customer add, isolation, asset ownership, deletion, cascade and server lock checks.',
    );
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e.message, e.code, e.where || e.stack?.slice(0, 350));
  process.exitCode = 1;
});
