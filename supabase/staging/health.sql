-- Optional private staging installation. Apply only to the isolated Supabase project.
-- No credentials, network calls or delivery jobs are scheduled here.
create extension if not exists pg_cron with schema pg_catalog;

create or replace function rd_ops.collect_staging_health()
  returns boolean
  language plpgsql security invoker
  set search_path = ''
as $collect$
begin
  -- Only one collection at a time. Never hide a recent, more complete provider sample.
  if not pg_try_advisory_xact_lock(hashtextextended('rd_ops.staging_health', 0))
     or exists (
       select 1 from rd_ops.samples
       where at > now() - interval '4 minutes'
          or (at > now() - interval '15 minutes' and
              (site_ms is not null or cpu is not null or memory is not null or disk is not null))
     ) then
    return false;
  end if;
  -- The existing worker caches only a byte total and retains 30 days of samples.
  -- No provider values are guessed. Its daily reminder stays in the private inbox.
  perform public.rd_ops_worker('sample', '{}'::jsonb);
  return true;
end
$collect$;

revoke all on function rd_ops.collect_staging_health() from public, anon, authenticated, service_role;

do $schedule$
declare
  task constant text := 'rd-staging-local-health';
  command_text constant text := 'set local statement_timeout = ''12s''; set local lock_timeout = ''2s''; select rd_ops.collect_staging_health();';
begin
  if exists (select 1 from rd_ops.release_gate where welcome or refills)
     or has_schema_privilege('authenticated','rd_ops','USAGE')
     or has_function_privilege('authenticated','public.rd_ops_worker(text,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.rd_ops_worker(text,jsonb)','EXECUTE') then
    raise exception 'Expected a private staging installation with sales disabled';
  end if;
  if exists (select 1 from cron.job where jobname=task and
            (command<>command_text or username<>current_user or database<>current_database())) then
    raise exception 'A different task already uses this name';
  end if;
  perform cron.schedule(task, '*/5 * * * *', command_text);
end
$schedule$;
