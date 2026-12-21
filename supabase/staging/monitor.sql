-- Isolated staging only. Install pg_net, the local sampler and the edge handler first.
-- No database URL, password or server key in cron text or the outgoing HTTP queue.
do $guards$
begin
  if to_regprocedure('rd_ops.collect_staging_health()') is null or
     to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null or
     exists (select from rd_ops.release_gate where refills or welcome)
     or has_schema_privilege('authenticated','rd_ops','USAGE')
     or has_schema_privilege('anon','rd_ops','USAGE')
  then raise exception 'Requires the isolated staging installation'; end if;
end $guards$;

create table rd_ops.staging_monitor (
  singleton boolean primary key default true check(singleton),
  gateway text, enabled boolean not null default false,
  ticket bytea, tick timestamptz, claimed boolean not null default false, request_id bigint,
  cpu_total double precision, cpu_idle double precision, cpu_at timestamptz, cores int
);
alter table rd_ops.staging_monitor enable row level security;
alter table rd_ops.staging_monitor force row level security;
revoke all on rd_ops.staging_monitor from public,anon,authenticated,service_role;
insert into rd_ops.staging_monitor(singleton) values(true);

-- Owner-only execution. The public web key admits a request to the gateway.
-- A fresh capability permits one sample and nothing else. Never log it.
create function rd_ops.queue_staging_monitor(sample_time timestamptz) returns void
language plpgsql security invoker set search_path='' as $$
declare k text; proof text; req bigint;
begin
  select gateway into k from rd_ops.staging_monitor where enabled for update;
  if not found or k is null then return; end if;
  if not exists (select from rd_ops.samples where at=sample_time and at>now()-interval '90 seconds') then
    raise exception 'No new local reading'; end if;
  proof:=encode(extensions.gen_random_bytes(32),'hex');
  select net.http_post(
    url:='https://stagefixture00000000.supabase.co/functions/v1/staging-health',
    headers:=jsonb_build_object('Authorization','Bearer '||k,'Content-Type','application/json','x-rd-tick',proof),
    body:='{}'::jsonb, timeout_milliseconds:=18000
  ) into req;
  update rd_ops.staging_monitor set ticket=sha256(convert_to(proof,'UTF8')),tick=sample_time,
    request_id=req,claimed=false where singleton;
end $$;
revoke all on function rd_ops.queue_staging_monitor(timestamptz) from public,anon,authenticated,service_role;

-- Neither call is available to browser roles. The edge sends a hash and bounded counters only.
create function public.rd_claim_staging_tick(proof_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if proof_hash is null or proof_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  update rd_ops.staging_monitor set claimed=true
    where singleton and enabled and not claimed and ticket=decode(proof_hash,'hex')
    and tick between now()-interval '90 seconds' and now();
  return found;
end $$;

create function public.rd_record_staging_tick(proof_hash text, counters jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare m rd_ops.staging_monitor; busy numeric; dt double precision; di double precision;
  total double precision:=(counters->>'total')::double precision;
  idle double precision:=(counters->>'idle')::double precision;
  cpus integer:=(counters->>'cores')::integer;
  mem numeric:=(counters->>'memory')::numeric;
  used numeric:=(counters->>'disk')::numeric;
begin
  if proof_hash is null or proof_hash !~ '^[a-f0-9]{64}$' or octet_length(counters::text)>384
    or mem not between 0 and 100 or used not between 0 and 100 then return false; end if;
  select * into m from rd_ops.staging_monitor where singleton and claimed and enabled
    and ticket=decode(proof_hash,'hex') and tick between now()-interval '120 seconds' and now() for update;
  if not found then return false; end if;
  if total is null or idle is null or cpus is null or total<=0 or idle<0 or idle>total or cpus not between 1 and 1024 then
    total:=null; idle:=null; cpus:=null;
  end if;
  dt:=total-m.cpu_total; di:=idle-m.cpu_idle;
  if m.cores=cpus and dt>0 and di between 0 and dt
    and m.tick-m.cpu_at between interval '10 seconds' and interval '15 minutes'
    and abs(dt/(extract(epoch from m.tick-m.cpu_at)*cpus)-1)<0.35 then
    busy:=round((100*(1-di/dt))::numeric,1);
  end if;
  update rd_ops.samples set cpu=busy,memory=mem,disk=used where at=m.tick;
  if not found then return false; end if;
  update rd_ops.staging_monitor set ticket=null,claimed=false,cpu_at=m.tick,
    cpu_total=total,cpu_idle=idle,cores=cpus where singleton;
  return true;
end $$;
revoke all on function public.rd_claim_staging_tick(text),public.rd_record_staging_tick(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.rd_claim_staging_tick(text),public.rd_record_staging_tick(text,jsonb) to service_role;

create or replace function rd_ops.collect_staging_health() returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  if not pg_try_advisory_xact_lock(hashtextextended('rd_ops.staging_health',0))
    or exists (select 1 from rd_ops.samples where at>now()-interval '4 minutes'
      or (site_ms is not null and at>now()-interval '15 minutes')) then return false; end if;
  perform public.rd_ops_worker('sample','{}'::jsonb);
  begin
    perform rd_ops.queue_staging_monitor(now());
  exception when others then
    raise warning 'Provider monitor unavailable. Local sample saved.';
  end;
  return true;
end $$;
revoke all on function rd_ops.collect_staging_health() from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
