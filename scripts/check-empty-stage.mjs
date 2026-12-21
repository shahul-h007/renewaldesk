import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { statement } from './empty-stage.mjs';
const mock = readFileSync(new URL('../test/tag-db.ts', import.meta.url), 'utf-8')
  .split('await db.exec(' + String.fromCharCode(96))[1]
  .split(String.fromCharCode(96) + ');')[0];
assert.match(mock, /create role anon/);
for (const legacy of [true, false]) {
  const db = new PGlite({ extensions: { uuid_ossp } });
  try {
    await db.exec(mock);
    if (legacy)
      await db.exec('alter default privileges in schema public grant all on tables to anon,authenticated');
    else await db.exec('alter default privileges in schema public revoke all on tables from service_role');
    await db.exec(statement);
    const a = randomUUID(),
      b = randomUUID();
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values ($1,'a@example.invalid',now()),($2,'b@example.invalid',now())",
      [a, b],
    );
    await db.exec('set role anon');
    await assert.rejects(db.exec('select * from public.customers'), { code: '42501' });
    await db.exec("reset role;set role authenticated;set app.actor='" + a + "'");
    await db.query("select public.create_business_and_owner('Sandbox A')");
    const {
      rows: [{ business_id }],
    } = await db.query('select business_id from public.business_members where user_id=auth.uid()');
    await db.query(
      "insert into public.customers(name,phone,business_id) values('Sandbox','0000000000',$1)",
      [business_id],
    );
    assert.equal((await db.query('select * from public.customers')).rows.length, 1);
    await db.exec("set app.actor='" + b + "'");
    assert.equal((await db.query('select * from public.customers')).rows.length, 0);
    await assert.rejects(db.query("select rd_console('dashboard')"), { code: '42501' });
    await db.exec('reset role');
    await assert.rejects(db.exec(statement), /Expected an empty staging database/);
    await db.exec('rollback');
    assert.equal((await db.query('select * from public.customers')).rows.length, 1);
    console.log(
      'PASS. Fresh install, shop isolation, owner denial, nonempty database protection. Legacy grants = ' +
        legacy,
    );
  } catch (e) {
    console.error(e.message, e.where?.slice(0, 140));
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
