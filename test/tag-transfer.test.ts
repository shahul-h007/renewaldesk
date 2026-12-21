import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tokenHash } from '../lib/tag-server';
import { fixture } from './ops-fixture';

async function transfer() {
  const { db, scalar, actor, service, tags, a, person, shopper } = await fixture(true);
  try {
    await db.exec(readFileSync('supabase/staging/access-review.sql', 'utf8'));
    const asset = randomUUID(),
      pack = randomUUID(),
      digest = tokenHash(randomUUID()),
      code = 'RD-ABCD0123';
    await db.exec(`
      insert into public.tag_contacts(business_id,label,phone) values('${a}','Practice shop','9000000000');
      insert into public.assets(id,business_id,customer_id) values('${asset}','${a}','${person}');
      insert into public.tag_packs(id,business_id,included,price_paise,status) values('${pack}','${a}',true,0,'received');
      insert into public.smart_tags(business_id,pack_id,code,digest,asset_id,activated_at)
        values('${a}','${pack}','${code}','${digest}','${asset}',now());`);
    await actor(shopper);
    const nextCustomer = await scalar(
      "insert into public.customers(business_id,name,phone) values($1,'Next Person','9123400000') returning id",
      a,
    );
    const changeOwner = () =>
      db.query('update public.assets set customer_id=$1 where id=$2 returning id', [nextCustomer, asset]);
    await tags(a, 'history_code', {
      code,
      customer: person,
      registered: '9876500123',
      hash: tokenHash(randomUUID()),
    });
    await service();
    const request = await scalar(
      'select public.rd_tag_portal($1,$2)',
      digest,
      JSON.stringify({
        phone: '9876500123',
        key: randomUUID(),
        issue: 'Other',
        time: 'Evening',
        consent: true,
      }),
    );
    assert.ok(request.reference);
    await actor(shopper);
    const { id } = (await tags(a)).requests[0];
    await assert.rejects(changeOwner(), { code: '23514' });
    await tags(a, 'status', { id, from: 'new', to: 'contacted' });
    await assert.rejects(changeOwner(), { code: '23514' });
    const slot = await scalar(
      `select to_char((now() at time zone 'Asia/Kolkata')+interval '1 day','YYYY-MM-DD"T"HH24:MI')`,
    );
    await tags(a, 'status', { id, from: 'contacted', to: 'booked', slot });
    await assert.rejects(changeOwner(), { code: '23514' });
    assert.equal(await scalar('select customer_id from public.assets where id=$1', asset), person);
    await tags(a, 'status', { id, from: 'booked', to: 'closed' });
    assert.deepEqual((await changeOwner()).rows, [{ id: asset }]);
    assert.equal((await tags(a)).tags[0].state, 'retired');
    await service();
    assert.equal(await scalar('select public.rd_tag_portal($1)', digest), null);
    await db.exec('reset role');
    assert.equal(await scalar('select count(*) from public.tag_access'), 0);
    assert.equal(
      await scalar('select count(*) from public.service_records where customer_id=$1', nextCustomer),
      0,
    );
    console.log(
      'Passed transfer hold for open visits, previous sticker retirement and private code invalidation.',
    );
  } finally {
    await db.close();
  }
}
transfer().catch((e) => {
  console.error(e.message, e.where, e.stack?.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 1;
});
