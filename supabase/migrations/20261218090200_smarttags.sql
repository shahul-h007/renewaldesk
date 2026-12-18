-- Pilot tags. Public scans go through the server only. The QR secret never enters the DB.
begin;
create table public.tag_packs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  included boolean not null,
  price_paise integer not null check (price_paise = case when included then 0 else 49900 end),
  status text not null default 'requested' check(status in ('requested','printed','dispatched','received','cancelled')),
  created_at timestamptz not null default now(),
  unique (id,business_id)
);
create unique index tag_one_welcome_pack on public.tag_packs(business_id) where included and status <> 'cancelled';
create unique index tag_one_open_pack on public.tag_packs(business_id) where status in ('requested','printed','dispatched');

create table public.smart_tags (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null, pack_id uuid not null,
  code text not null unique check(code ~ '^RD-[0-9A-F]{8}$'),
  digest text not null unique check(digest ~ '^[0-9a-f]{64}$'),
  asset_id uuid references public.assets(id) on delete set null,
  activated_at timestamptz,
  retired_at timestamptz,
  foreign key(pack_id,business_id) references public.tag_packs(id,business_id) on delete cascade,
  check(asset_id is null or activated_at is not null)
);
create unique index tag_one_per_machine on public.smart_tags(asset_id) where retired_at is null;
create index tag_by_workspace on public.smart_tags(business_id,code);
create table public.tag_events (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.smart_tags(id) on delete cascade,
  actor uuid references auth.users(id) on delete set null, asset_id uuid,
  action text not null check(action in ('attach','retire')), created_at timestamptz not null default now()
);
create table public.tag_contacts (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  label text not null check(length(label) between 2 and 60),
  phone text not null check(phone ~ '^[6-9][0-9]{9}$')
);
create table public.tag_requests (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.smart_tags(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  request_key uuid not null,
  booked_for timestamptz, completed_record uuid references public.service_records(id) on delete set null,
  issue text not null check(issue in ('Maintenance','Water leak','Not working','Other')),
  phone text not null check(phone ~ '^[6-9][0-9]{9}$'),
  contact_time text not null check(contact_time in ('Any time','Morning','Afternoon','Evening')),
  status text not null default 'new' check(status in ('new','contacted','booked','completed','closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(tag_id,request_key)
);
create index tag_request_time on public.tag_requests(tag_id,created_at desc);
create table public.tag_access (
  tag_id uuid primary key references public.smart_tags(id) on delete cascade,
  code_hash text not null check(code_hash ~ '^[0-9a-f]{64}$'),
  attempts smallint not null default 0,
  expires_at timestamptz not null default (now()+interval '10 minutes')
);
create table public.tag_invites (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid unique not null references public.smart_tags(id) on delete cascade,
  code_hash text not null check(code_hash ~ '^[0-9a-f]{64}$'),
  attempts smallint not null default 0,
  expires_at timestamptz not null default (now()+interval '24 hours'),
  submitted_at timestamptz,
  customer_name text check(length(customer_name) between 2 and 60),
  appliance text check(length(appliance) between 2 and 80),
  phone text check(phone ~ '^[6-9][0-9]{9}$')
);
-- No direct tenant writes, no anonymous reads, including on projects with broad default grants.
do $$
declare t text;
begin
  foreach t in array array['tag_invites','tag_access','tag_packs','smart_tags','tag_events','tag_contacts','tag_requests'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;

create function public.rd_tag_paid(b uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.business_subscriptions s where s.business_id=b and s.status='active'
    and (s.is_lifetime or (s.billing_type <> 'free_trial' and s.current_period_end>now())))
$$;

-- Session-scoped workspace API. The business is always checked against the live session.
create function public.rd_tag_desk(b uuid, op text default 'list', args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  member_role text;
  tag public.smart_tags%rowtype;
  prior public.smart_tags%rowtype;
  asset uuid;
  paid boolean;
  welcome boolean;
  manager boolean;
  req public.tag_requests%rowtype;
  schedule public.service_schedules%rowtype;
  visit_date date;
  fee numeric;
  next_visit date;
  person uuid;
  record_id uuid;
  slot timestamptz;
  invite public.tag_invites%rowtype;
begin
  select role into member_role from public.business_members where business_id=b and user_id=actor_id;
  if not found then raise exception 'No workspace access' using errcode='42501'; end if;
  manager := member_role in ('owner','manager');
  if op <> 'list' then perform 1 from public.businesses where id=b for update; end if;
  paid := public.rd_tag_paid(b);
  welcome := paid and exists(select 1 from public.business_subscriptions where business_id=b and plan_id='business_v2_annual')
    and not exists(select 1 from public.tag_packs where business_id=b and included and status <> 'cancelled');
  if op in ('order','receive','publish','unpublish','retire','replace','invite','withdraw') and not manager then raise exception 'Manager required' using errcode='42501'; end if;
  if op not in ('list','unpublish','retire','receive','withdraw') and not paid then raise exception 'Paid plan required' using errcode='42501'; end if;

  case op
  when 'list' then null;
  when 'publish' then
    insert into public.tag_contacts(business_id,label,phone) values (b,btrim(args->>'label'),args->>'phone')
    on conflict(business_id) do update set label=excluded.label, phone=excluded.phone;
  when 'unpublish' then
    delete from public.tag_contacts where business_id=b;
    delete from public.tag_access where tag_id in (select id from public.smart_tags where business_id=b);
    delete from public.tag_invites where tag_id in (select id from public.smart_tags where business_id=b) and submitted_at is null;
  when 'invite','withdraw' then
    select t.* into tag from public.smart_tags t join public.tag_packs p on p.id=t.pack_id
      where t.business_id=b and t.code=args->>'code' and p.status='received' and t.retired_at is null
        and t.activated_at is null for update of t;
    if not found then raise exception 'Tag unavailable'; end if;
    if op='invite' then
      delete from public.tag_invites where tag_id=tag.id and submitted_at is null and expires_at<=now();
      insert into public.tag_invites(tag_id,code_hash) values(tag.id,args->>'hash');
    else
      delete from public.tag_invites where tag_id=tag.id and id=(args->>'id')::uuid;
      if not found then raise exception 'Invitation changed'; end if;
    end if;
  when 'history_code' then
    if not manager then raise exception 'Manager required' using errcode='42501'; end if;
    select t.* into tag from public.smart_tags t
      join public.assets a on a.id=t.asset_id and a.business_id=b
      join public.customers c on c.id=a.customer_id and c.business_id=b
      where t.business_id=b and t.code=args->>'code' and t.retired_at is null
      and c.archived_at is null and c.phone=args->>'registered' and c.id=(args->>'customer')::uuid for update of t;
    if not found then raise exception 'Check the registered customer'; end if;
    insert into public.tag_access(tag_id,code_hash) values(tag.id,args->>'hash')
      on conflict(tag_id) do update set code_hash=excluded.code_hash,attempts=0,expires_at=excluded.expires_at;
  when 'order' then
    if (args->>'included')::boolean is distinct from welcome then raise exception 'Refresh the pack price'; end if;
    insert into public.tag_packs(business_id,requested_by,included,price_paise)
      values (b,actor_id,welcome,case when welcome then 0 else 49900 end);
  when 'receive' then
    update public.tag_packs set status='received' where business_id=b and id=(args->>'pack')::uuid and status='dispatched'
      and (select count(*) from public.smart_tags where pack_id=(args->>'pack')::uuid)=50;
    if not found then raise exception 'Pack unavailable'; end if;
  when 'attach','replace','retire' then
    select t.* into tag from public.smart_tags t join public.tag_packs p on p.id=t.pack_id
      where t.business_id=b and p.status='received' and t.retired_at is null
      and (case when args ? 'digest' then t.digest=args->>'digest' else t.code=args->>'code' end)
      for update of t;
    if not found then raise exception 'Tag unavailable'; end if;
    if op='retire' then
      if tag.asset_id is distinct from (args->>'asset')::uuid then raise exception 'Tag changed'; end if;
      delete from public.tag_invites where tag_id=tag.id;
      update public.smart_tags set retired_at=now() where id=tag.id;
      insert into public.tag_events(tag_id,actor,asset_id,action) values(tag.id,actor_id,tag.asset_id,'retire');
    else
      if tag.activated_at is not null then raise exception 'Already assigned'; end if;
      asset := (args->>'asset')::uuid;
      perform 1 from public.assets a join public.customers c on c.id=a.customer_id and c.business_id=a.business_id
        where a.business_id=b and a.id=asset and c.archived_at is null and c.id=(args->>'customer')::uuid for update of a,c;
      if not found then raise exception 'Machine unavailable'; end if;
      select * into invite from public.tag_invites where tag_id=tag.id for update;
      if found then
        if invite.submitted_at is not null then
          if not manager or invite.id is distinct from (args->>'approval')::uuid
            or not exists(select 1 from public.customers where id=(args->>'customer')::uuid
              and right(regexp_replace(phone,'[^0-9]','','g'),10)=invite.phone)
            then raise exception 'Owner verification required'; end if;
        elsif invite.expires_at>now() or args ? 'approval' then raise exception 'Invitation pending';
        end if;
        delete from public.tag_invites where tag_id=tag.id;
      elsif args ? 'approval' then raise exception 'Invitation expired';
      end if;
      if op='replace' then
        update public.smart_tags set retired_at=now() where business_id=b and asset_id=asset and code=args->>'oldCode'
          and retired_at is null returning * into prior;
        if not found then raise exception 'Tag changed'; end if;
        insert into public.tag_events(tag_id,actor,asset_id,action) values(prior.id,actor_id,asset,'retire');
      end if;
      update public.smart_tags set activated_at=now(),asset_id=asset where id=tag.id;
      insert into public.tag_events(tag_id,actor,asset_id,action) values(tag.id,actor_id,asset,'attach');
    end if;
  when 'status' then
    select r.* into req from public.tag_requests r join public.smart_tags t on r.tag_id=t.id
      where t.business_id=b and r.id=(args->>'id')::uuid and r.status=args->>'from' for update of r;
    if not found or not manager or (args->>'to') is null or not (
      (req.status='new' and args->>'to' in ('contacted','closed')) or
      (req.status='contacted' and args->>'to' in ('booked','closed')) or
      (req.status='booked' and args->>'to' in ('completed','closed'))
    ) then raise exception 'Request changed or not allowed'; end if;
    if args->>'to'='booked' then
      slot := (args->>'slot')::timestamp at time zone 'Asia/Kolkata';
      if slot is null or not isfinite(slot) or slot<now()-interval '1 minute' then raise exception 'Invalid visit time'; end if;
    elsif args->>'to'='completed' then
      visit_date:=(args->>'date')::date;
      fee:=(args->>'fee')::numeric;
      if visit_date is null or not isfinite(visit_date) or visit_date>(now() at time zone 'Asia/Kolkata')::date
        or visit_date < (req.created_at at time zone 'Asia/Kolkata')::date
        or fee is null or fee<0 or fee>9999999.99 or fee<>round(fee,2) then raise exception 'Invalid visit'; end if;
      select a.customer_id into person from public.assets a join public.customers c on c.id=a.customer_id and c.business_id=b
        where a.id=req.asset_id and a.business_id=b and c.archived_at is null for update of a,c;
      if not found then raise exception 'Appliance no longer active'; end if;
      if nullif(args->>'schedule','') is not null then
        select * into schedule from public.service_schedules where business_id=b and id=(args->>'schedule')::uuid
          and asset_id=req.asset_id and customer_id=person and status='ACTIVE' for update;
        if not found or schedule.last_service_date>visit_date or schedule.interval_value<=0 then raise exception 'Review schedule'; end if;
        next_visit:=(visit_date+case schedule.interval_unit
          when 'DAYS' then make_interval(days=>schedule.interval_value)
          when 'MONTHS' then make_interval(months=>schedule.interval_value)
          else make_interval(years=>schedule.interval_value) end)::date;
        update public.service_schedules set last_service_date=visit_date,next_due_date=next_visit,updated_at=now() where id=schedule.id;
        update public.reminders set due_date=next_visit,status='NOT_CONTACTED',booked_at=null,contacted_at=null,
          next_follow_up_at=null,completed_at=now(),updated_at=now() where business_id=b and schedule_id=schedule.id and customer_id=person;
        if not found then
          insert into public.reminders(business_id,customer_id,schedule_id,due_date,status) values(b,person,schedule.id,next_visit,'NOT_CONTACTED');
        end if;
      end if;
      insert into public.service_records(business_id,asset_id,customer_id,service_type_id,service_name,service_date,fee_charged,created_by,status)
      values(b,req.asset_id,person,schedule.service_type_id,coalesce(schedule.service_name,req.issue),visit_date,fee,actor_id,'COMPLETED')
      returning id into record_id;
    end if;
    update public.tag_requests set status=args->>'to', booked_for=coalesce(slot,booked_for),completed_record=record_id,updated_at=now() where id=req.id;
  else raise exception 'Unknown action';
  end case;

  return jsonb_build_object('paid',paid,'manager',manager,'welcome',welcome and op <> 'order',
    'contact',(select jsonb_build_object('label',label,'phone',phone) from public.tag_contacts where business_id=b),
    'pack',(select jsonb_build_object('id',id,'status',status,'included',included) from public.tag_packs
      where business_id=b and status in ('requested','printed','dispatched') limit 1),
    'tags',coalesce((select jsonb_agg(jsonb_build_object('code',t.code,'asset',t.asset_id,
      'state', case when t.retired_at is not null or (t.activated_at is not null and t.asset_id is null) then 'retired'
      when t.activated_at is null then 'unused' else 'active' end) order by t.code)
      from public.smart_tags t join public.tag_packs p on p.id=t.pack_id where t.business_id=b and p.status='received'),'[]'::jsonb),
    'invites',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'code',t.code,'name',i.customer_name,
      'phone',i.phone,'appliance',i.appliance,'expires',i.expires_at) order by i.submitted_at desc nulls last)
      from public.tag_invites i join public.smart_tags t on t.id=i.tag_id where t.business_id=b and manager
      and (i.submitted_at is not null or i.expires_at>now())),'[]'::jsonb),
    'requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'asset',r.asset_id,'code',t.code,'issue',r.issue,
      'phone',r.phone,'time',r.contact_time,'slot',r.booked_for,'status',r.status,'created',r.created_at) order by r.created_at desc)
      from public.tag_requests r join public.smart_tags t on t.id=r.tag_id where t.business_id=b and manager
      and (r.status not in ('completed','closed') or r.updated_at>now()-interval '30 days')),'[]'::jsonb));
end $$;

-- Public access is a strict allowlist. Never expose stored customer data, even to a valid sticker.
create function public.rd_tag_portal(hash text, submission jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare
  row_data record;
  ref uuid;
  paid boolean;
begin
  select t.id,t.code,t.asset_id,t.business_id,d.label,d.phone into row_data
    from public.smart_tags t
    join public.tag_contacts d on d.business_id=t.business_id
    join public.assets a on a.id=t.asset_id and a.business_id=t.business_id
    join public.customers c on c.id=a.customer_id and c.business_id=t.business_id and c.archived_at is null
    where t.digest=hash and t.retired_at is null and t.activated_at is not null for share of t,d,a,c;
  if not found then
    if submission is not null then return null; end if;
    return (select jsonb_build_object('setup',true,'shop',d.label,'code',t.code)
      from public.smart_tags t join public.tag_contacts d on d.business_id=t.business_id
      join public.tag_invites i on i.tag_id=t.id
      where t.digest=hash and t.retired_at is null and t.activated_at is null and public.rd_tag_paid(t.business_id)
       and i.submitted_at is null and i.expires_at>now() and i.attempts<5);
  end if;
  paid := public.rd_tag_paid(row_data.business_id);
  if submission is null then
    return jsonb_build_object('shop',row_data.label,'phone',row_data.phone,'code',row_data.code,'canRequest',paid);
  end if;
  if not paid or submission->'consent' is distinct from 'true'::jsonb then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(row_data.id::text,0));
  select id into ref from public.tag_requests where tag_id=row_data.id and request_key=(submission->>'key')::uuid;
  if not found then
    if (select count(*) from public.tag_requests where tag_id=row_data.id and created_at>now()-interval '1 hour')>=5
      then return jsonb_build_object('limited',true); end if;
    insert into public.tag_requests(tag_id,asset_id,issue,phone,contact_time,request_key)
      values (row_data.id,row_data.asset_id,submission->>'issue',submission->>'phone',submission->>'time',(submission->>'key')::uuid)
      returning id into ref;
  end if;
  return jsonb_build_object('reference',upper(left(ref::text,8)));
end $$;
revoke all on function public.rd_tag_paid(uuid),public.rd_tag_portal(text,jsonb),public.rd_tag_desk(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rd_tag_desk(uuid,text,jsonb) to authenticated;
grant execute on function public.rd_tag_portal(text,jsonb),public.rd_tag_paid(uuid) to service_role;

-- Provision after the operator has confirmed payment/delivery. No partially minted packs.
create function public.rd_print_pack(pack uuid, labels jsonb) returns void language plpgsql set search_path='' as $$
declare shop uuid;
begin
 if jsonb_array_length(labels) is distinct from 50 then raise exception 'Expected 50 labels'; end if;
 update public.tag_packs set status='printed' where id=pack and status='requested' returning business_id into shop;
 if not found then raise exception 'Pack is not pending'; end if;
 insert into public.smart_tags(business_id,pack_id,code,digest)
   select shop,pack,e->>'code',e->>'digest' from jsonb_array_elements(labels) e;
end $$;
revoke all on function public.rd_print_pack(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.rd_print_pack(uuid,jsonb) to service_role;

-- A tag cannot follow a machine to a different customer or shop.
create function public.rd_detach_transferred_asset() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.business_id is distinct from new.business_id or old.customer_id is distinct from new.customer_id then
   with retired as (
     update public.smart_tags set retired_at=now() where asset_id=old.id and retired_at is null returning id
   ) insert into public.tag_events(tag_id,actor,asset_id,action) select id,auth.uid(),old.id,'retire' from retired;
 end if;
 return new;
end $$;
revoke all on function public.rd_detach_transferred_asset() from public,anon,authenticated;
create trigger rd_tag_transfer after update of customer_id,business_id on public.assets
  for each row execute function public.rd_detach_transferred_asset();
-- Anonymous callers cannot query these rows. Access codes are sent manually
-- by the shop to its existing customer contact, never to a submitted callback.
create function public.rd_tag_dates(hash text, challenge text) returns jsonb language plpgsql set search_path='' as $$
declare source record; expected text; tries smallint;
begin
 select t.id,t.asset_id,t.business_id,a.customer_id into source from public.smart_tags t
 join public.tag_contacts d on d.business_id=t.business_id
 join public.assets a on a.id=t.asset_id and a.business_id=t.business_id
 join public.customers c on c.id=a.customer_id and c.business_id=t.business_id
 where t.digest=hash and t.retired_at is null and c.archived_at is null and public.rd_tag_paid(t.business_id)
 for share of t,d,a,c;
 if not found then return null; end if;
 update public.tag_access set attempts=attempts+1
   where tag_id=source.id and attempts<5 and expires_at>clock_timestamp()
   returning code_hash,attempts into expected,tries;
 if not found or challenge is distinct from expected then return null; end if;
 delete from public.tag_access where tag_id=source.id;
 return jsonb_build_object(
   'visits',array(select service_date from public.service_records where asset_id=source.asset_id and customer_id=source.customer_id
     and business_id=source.business_id and status='COMPLETED' order by service_date desc limit 10),
   'next',(select min(next_due_date) from public.service_schedules where asset_id=source.asset_id and customer_id=source.customer_id
     and business_id=source.business_id and status='ACTIVE'));
end $$;
revoke all on function public.rd_tag_dates(text,text) from public,anon,authenticated;
grant execute on function public.rd_tag_dates(text,text) to service_role;
-- The customer submits a proposal only. A manager must independently verify
-- the person and pick an appliance on a matching record before assignment.
create function public.rd_tag_enrol(hash text,challenge text,details jsonb) returns boolean
language plpgsql set search_path='' as $$
declare target uuid; expected text;
begin
 select t.id into target from public.smart_tags t join public.tag_contacts d on d.business_id=t.business_id
   where t.digest=hash and t.retired_at is null and t.activated_at is null and public.rd_tag_paid(t.business_id)
   for update of t;
 if not found or details->'consent' is distinct from 'true'::jsonb then return false; end if;
 update public.tag_invites set attempts=attempts+1 where tag_id=target and submitted_at is null
   and attempts<5 and expires_at>clock_timestamp() returning code_hash into expected;
 if not found or challenge is distinct from expected then return false; end if;
 if details->>'name' is null or details->>'phone' is null or details->>'appliance' is null then return false; end if;
 update public.tag_invites set submitted_at=now(),customer_name=btrim(details->>'name'),appliance=btrim(details->>'appliance'),
   phone=details->>'phone' where tag_id=target;
 return true;
end $$;
revoke all on function public.rd_tag_enrol(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.rd_tag_enrol(text,text,jsonb) to service_role;
commit;
