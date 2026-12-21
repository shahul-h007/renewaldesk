import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './ops-fixture';

async function check() {
  const { db, actor, owner, shopper, manage } = await fixture();
  try {
    // Exercise the hosted SQL and job body. Only the pg_cron registration is simulated.
    const sql = readFileSync('supabase/staging/health.sql', 'utf8')
      .replace('create extension if not exists pg_cron with schema pg_catalog;', '');
    await db.exec(`
      update rd_ops.release_gate set welcome=false,refills=false;
      create schema cron;
      create table cron.job(jobname text primary key, schedule text, command text,
        username text default current_user, database text default current_database());
      create function cron.schedule(text,text,text) returns void language sql as $$
        insert into cron.job(jobname,schedule,command) values($1,$2,$3)
        on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;
      $$;
      create schema storage;
      create table storage.objects(metadata jsonb);
      insert into storage.objects values ('{"size":2048}'),('{"size":"128"}'),('{}');
    `);
    await db.exec(sql);
    await db.exec(sql);
    const jobs = await db.query<{ command: string; schedule: string }>('select * from cron.job');
    assert.equal(jobs.rows.length, 1);
    const job = jobs.rows[0];
    assert.equal(job.schedule, '*/5 * * * *');
    await db.exec(job.command);
    const sample = 'select rd_ops.collect_staging_health() as collected';
    assert.equal((await db.query<{ collected: boolean }>(sample)).rows[0].collected, false);
    const result = await db.query('select files, cpu, memory, disk, site_ms from rd_ops.samples');
    assert.deepEqual(result.rows, [{ files: 2176, cpu: null, memory: null, disk: null, site_ms: null }]);
    await actor(shopper);
    await assert.rejects(manage('health'), { code: '42501' });
    await actor(owner, 'aal1');
    await assert.rejects(manage('health'), { code: '42501' });
    await actor(owner);
    const { samples } = await manage('health');
    assert.equal(samples.length, 1);
    assert.equal(samples[0].files, 2176);
    assert.equal(samples[0].site_ms, null);
    await db.exec('reset role');
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await db.exec('set role ' + role);
      await assert.rejects(db.query(sample), { code: '42501' });
      await db.exec('reset role');
    }
    await db.exec("update rd_ops.samples set at=now()-interval '6 minutes',cpu=31");
    assert.equal((await db.query<{ collected: boolean }>(sample)).rows[0].collected, false);
    await db.exec("update rd_ops.samples set at=now()-interval '16 minutes'");
    assert.equal((await db.query<{ collected: boolean }>(sample)).rows[0].collected, true);
    assert.equal((await db.query('select * from rd_ops.samples')).rows.length, 2);
    await db.exec("update cron.job set command='select 1'");
    await assert.rejects(db.exec(sql), /different task/);
    await db.exec('update rd_ops.release_gate set refills=true');
    await assert.rejects(db.exec(sql), /sales disabled/);
    console.log('PASS: local health, storage totals, role isolation, deduplication, fresh provider results and job safety.');
  } finally {
    await db.close();
  }
}
check().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
