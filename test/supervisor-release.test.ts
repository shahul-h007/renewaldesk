import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { tagDatabase } from './tag-db';

async function runChecks() {
  const { install, connectionOptions } = await import('../scripts/install-supervisor.mjs');
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://testref.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    POSTGRES_URL:
      'postgres://postgres.testref:local@aws-0-example.pooler.supabase.com:6543/postgres?sslmode=disable',
  };
  assert.equal(new URL(connectionOptions(env)[0]).search, '');
  assert.throws(() =>
    connectionOptions({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'https://wrongref.supabase.co' }),
  );
  const db = await tagDatabase(true);
  const email = 'supervisor@example.invalid',
    id = randomUUID();
  const selector = createHash('sha256').update(email).digest('hex');
  const apply = (injectFailure = false) =>
    db.transaction(async (tx) =>
      install(async (sql: string, values: unknown[] = []) => {
        if (injectFailure && sql.includes('rd_supervisor.authorize_google(email)'))
          throw new Error('Forced rollback');
        if (values.length) return (await tx.query(sql, values)).rows;
        return (await tx.exec(sql)).at(-1)?.rows || [];
      }, selector),
    );
  try {
    await assert.rejects(apply(), /Verified Google/);
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [id, email]);
    await db.query("insert into auth.identities(user_id,provider,identity_data) values ($1,'google',$2)", [
      id,
      JSON.stringify({ email, email_verified: true }),
    ]);
    await assert.rejects(apply(true), /Forced rollback/);
    const result = await db.query<{ present: boolean }>(
      "select to_regclass('public.smart_tags') is not null as present",
    );
    assert.equal(result.rows[0].present, false);
    assert.equal(await apply(), 'installed');
    assert.equal(await apply(), 'verified');
    assert.equal((await db.query('select * from rd_supervisor.grants')).rows.length, 1);
    assert.equal((await db.query('select * from business_subscriptions')).rows.length, 0);
    await db.query('select rd_supervisor.revoke_access($1)', [id]);
    await assert.rejects(apply(), /Incorrect release/);
    console.log('Passed release preflight, rollback, idempotent verification and revocation checks.');
  } finally {
    await db.close();
  }
}
runChecks().catch((e) => {
  console.error(e.message, e.where || e.stack?.slice(0, 350));
  process.exitCode = 1;
});
