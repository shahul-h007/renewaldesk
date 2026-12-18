-- A complimentary test workspace belongs to a single, verified Google identity.
-- This migration grants nobody access. Operators use the private grant function separately.
begin;
create schema rd_supervisor;
revoke all on schema rd_supervisor from public, anon, authenticated, service_role;
alter default privileges in schema rd_supervisor revoke execute on functions from public;

create table rd_supervisor.grants (
  user_id uuid primary key references auth.users(id) on delete cascade,
  identity_id text not null unique,
  business_id uuid unique references public.businesses(id) on delete set null,
  granted_at timestamptz not null default now(),
  started_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  -- Used exclusively to redisplay this workspace's virtual test labels.
  label_seed text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  check ((started_at is null) = (expires_at is null)),
  check (expires_at > started_at)
);
alter table rd_supervisor.grants enable row level security;
alter table rd_supervisor.grants force row level security;
revoke all on rd_supervisor.grants from public, anon, authenticated, service_role;

alter table public.business_subscriptions
  add column is_supervisor_test boolean not null default false,
  add constraint rd_test_subscription_shape check (not is_supervisor_test or (
    plan_id='business_v2_annual' and billing_type='annual_subscription' and not is_lifetime
    and max_active_customers=1000 and cancel_at_period_end
    and current_period_start is not null and current_period_end is not null
    and current_period_end > current_period_start
    and razorpay_subscription_id is null and razorpay_customer_id is null
    and razorpay_order_id is null and razorpay_payment_id is null and lifetime_slot_number is null
  ));

-- No client-supplied profile fields or JWT text are used as proof of identity.
create view rd_supervisor.verified_google as
select u.id as user_id, i.id::text as identity_id, lower(u.email) as email
from auth.users u join auth.identities i on i.user_id=u.id
where u.email_confirmed_at is not null and u.email is not null
  and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
  and i.provider='google' and lower(i.identity_data->>'email')=lower(u.email)
  and i.identity_data->>'email_verified'='true';
revoke all on rd_supervisor.verified_google from public, anon, authenticated, service_role;

-- Operator only. Fail closed for absent, ambiguous, relinked or previously revoked identities.
create function rd_supervisor.authorize_google(address text) returns uuid
language plpgsql set search_path='' as $$
declare verified record; granted uuid;
begin
  select * into strict verified from rd_supervisor.verified_google
    where email=lower(btrim(address));
  insert into rd_supervisor.grants(user_id,identity_id)
    values (verified.user_id,verified.identity_id)
    on conflict(user_id) do nothing;
  select user_id into granted from rd_supervisor.grants
    where user_id=verified.user_id and identity_id=verified.identity_id and revoked_at is null;
  if granted is null then raise exception 'Review this grant manually'; end if;
  return granted;
end $$;

create function rd_supervisor.live(b uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from rd_supervisor.grants g
    join rd_supervisor.verified_google v using(user_id,identity_id)
    join public.business_members m on m.business_id=g.business_id and m.user_id=g.user_id and m.role='owner'
    where g.business_id=b and g.revoked_at is null and g.expires_at>now());
$$;

create function public.rd_supervisor_status() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('businessId',g.business_id,'started',g.started_at is not null,
    'expires',g.expires_at,'active',rd_supervisor.live(g.business_id) and exists(
      select 1 from public.business_subscriptions s where s.business_id=g.business_id
      and s.is_supervisor_test and s.status='active' and s.current_period_end>now()))
  from rd_supervisor.grants g join rd_supervisor.verified_google v using(user_id,identity_id)
  where g.user_id=auth.uid() and g.revoked_at is null;
$$;

create function rd_supervisor.token(seed text, label text) returns text
language sql immutable strict set search_path='' as $$
 select left(encode(sha256(convert_to('rd-test-v1/'||seed||'/'||label,'UTF8')),'hex'),32)
$$;

-- No user, business, price or duration parameters. An existing shop can never be targeted.
create function public.rd_start_supervisor_test() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  g rd_supervisor.grants%rowtype;
  b uuid;
  pack uuid;
  start_time timestamptz := now();
  end_time timestamptz := now()+interval '1 year';
begin
  select x.* into g from rd_supervisor.grants x
    join rd_supervisor.verified_google v using(user_id,identity_id)
    where x.user_id=auth.uid() and x.revoked_at is null for update of x;
  if not found then raise exception 'Supervisor access required' using errcode='42501'; end if;
  if g.started_at is not null then
    if not rd_supervisor.live(g.business_id) then raise exception 'Test ended'; end if;
    return public.rd_supervisor_status();
  end if;
  b:=(public.create_business_and_owner('SmartTag test shop','RO Water Purifier Service','','Kochi',
      'Asia/Kolkata','₹')->>'id')::uuid;
  if b is null or not exists(select 1 from public.business_members where user_id=g.user_id
      and business_id=b and role='owner') then raise exception 'Could not initialize test shop'; end if;
  update rd_supervisor.grants set business_id=b,started_at=start_time,expires_at=end_time where user_id=g.user_id;
  insert into public.business_subscriptions(business_id,plan_id,billing_type,status,max_active_customers,
    current_period_start,current_period_end,trial_status,cancel_at_period_end,is_supervisor_test)
    values(b,'business_v2_annual','annual_subscription','active',1000,start_time,end_time,'converted',true,true);
  insert into public.tag_packs(business_id,requested_by,included,price_paise,status)
    values(b,g.user_id,true,0,'received') returning id into pack;
  with codes as materialized (
    select 'RD-'||upper(left(gen_random_uuid()::text,8)) as code from generate_series(1,50)
  )
  insert into public.smart_tags(business_id,pack_id,code,digest)
    select b,pack,code,encode(sha256(convert_to(rd_supervisor.token(g.label_seed,code),'UTF8')),'hex') from codes;
  insert into public.activities(business_id,actor_user_id,action_type,description)
    values(b,g.user_id,'SUPERVISOR_TEST_STARTED','Complimentary annual workspace with 50 digital test stickers. No payment or delivery.');
  return public.rd_supervisor_status();
end $$;

-- Keep the normal membership checks and service transaction in one place.
alter function public.rd_tag_desk(uuid,text,jsonb) set schema rd_supervisor;
create function public.rd_tag_desk(b uuid, op text default 'list', args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare seed text; result jsonb;
begin
  if not exists(select 1 from public.business_subscriptions where business_id=b and is_supervisor_test
      and status='active' and current_period_end>now()) then
    raise exception 'Test workspace required' using errcode='42501';
  else
    select label_seed into seed from rd_supervisor.grants g
      where g.business_id=b and g.user_id=auth.uid() and rd_supervisor.live(b);
    if seed is null or op in ('order','receive') then
      raise exception 'Test workspace unavailable for this action' using errcode='42501';
    end if;
  end if;
  result:=rd_supervisor.rd_tag_desk(b,op,args);
  if seed is not null then
    result := result || jsonb_build_object('testLabels',coalesce((
      select jsonb_object_agg(code,rd_supervisor.token(seed,code))
        from public.smart_tags where business_id=b and retired_at is null
        and digest=encode(sha256(convert_to(rd_supervisor.token(seed,code),'UTF8')),'hex')
    ),'{}'::jsonb));
  end if;
  return result;
end $$;

create or replace function public.rd_tag_paid(b uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.business_subscriptions s where s.business_id=b and s.status='active'
   and (s.is_lifetime or (s.billing_type <> 'free_trial' and s.current_period_end>now()))
   and (not s.is_supervisor_test or rd_supervisor.live(b)))
$$;

-- Normal published shops retain contact-only scans on expiry. Private tests go completely offline.
alter function public.rd_tag_portal(text,jsonb) set schema rd_supervisor;
create function public.rd_tag_portal(hash text, submission jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.smart_tags t join public.business_subscriptions s using(business_id)
    where t.digest=hash and s.is_supervisor_test and not public.rd_tag_paid(t.business_id))
    then return null; end if;
  return rd_supervisor.rd_tag_portal(hash,submission);
end $$;

-- Report the same expiry and capacity that the write guard enforces.
alter function public.check_customer_capacity(uuid,integer) set schema rd_supervisor;
create function public.check_customer_capacity(p_business_id uuid, p_incoming_count integer default 1)
returns table(allowed boolean,current_active_count integer,max_capacity integer,remaining_capacity integer,
              plan_id text,is_lifetime boolean,trial_status text,trial_expires_at timestamptz,is_trial_expired boolean)
language plpgsql security definer set search_path='' as $$
declare expiry timestamptz;
begin
  if exists(select 1 from public.business_subscriptions s where s.business_id=p_business_id and s.is_supervisor_test) then
    select g.expires_at into expiry from rd_supervisor.grants g
      where g.business_id=p_business_id and g.user_id=auth.uid();
    if not found then raise exception 'Outside test workspace' using errcode='42501'; end if;
    if not public.rd_tag_paid(p_business_id) then
      return query select false,count(*)::integer,1000,0,'business_v2_annual'::text,false,'expired'::text,expiry,true
        from public.customers c where c.business_id=p_business_id and c.archived_at is null;
      return;
    end if;
  end if;
  return query select * from rd_supervisor.check_customer_capacity(p_business_id,p_incoming_count);
end $$;
revoke all on function public.check_customer_capacity(uuid,integer) from public,anon;
grant execute on function public.check_customer_capacity(uuid,integer) to authenticated,service_role;

-- Subscription status alone cannot extend a test. Enforce expiry for direct inserts as well as the UI.
create function rd_supervisor.limit_test_customers() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.archived_at is not null then return new; end if;
  if tg_op='UPDATE' and old.business_id=new.business_id and old.archived_at is null then return new; end if;
  if exists(select 1 from public.business_subscriptions s where s.business_id=new.business_id and s.is_supervisor_test) then
    perform 1 from rd_supervisor.grants g where g.business_id=new.business_id and g.user_id=auth.uid() for update;
    if not found or not public.rd_tag_paid(new.business_id) then raise exception 'Inactive test workspace' using errcode='42501'; end if;
    if (select count(*) from public.customers where business_id=new.business_id and archived_at is null)>=1000
      then raise exception 'Test workspace capacity reached'; end if;
  end if;
  return new;
end $$;
create trigger rd_check_test_capacity before insert or update of business_id,archived_at on public.customers
  for each row execute function rd_supervisor.limit_test_customers();

create function rd_supervisor.revoke_access(owner_id uuid) returns void
language plpgsql set search_path='' as $$
declare b uuid;
begin
  update rd_supervisor.grants set revoked_at=now() where user_id=owner_id and revoked_at is null returning business_id into b;
  if not found then raise exception 'No current grant'; end if;
  if b is not null then
    update public.business_subscriptions set status='cancelled',cancelled_at=now(),updated_at=now()
       where business_id=b and is_supervisor_test;
    -- Detach only this test membership so the next sign-in opens a regular workspace.
    delete from public.business_members where business_id=b and user_id=owner_id;
    delete from public.tag_contacts where business_id=b;
    delete from public.tag_access where tag_id in (select id from public.smart_tags where business_id=b);
    delete from public.tag_invites where tag_id in (select id from public.smart_tags where business_id=b);
  end if;
end $$;

revoke all on all functions in schema rd_supervisor from public,anon,authenticated,service_role;
revoke all on function public.rd_supervisor_status(), public.rd_start_supervisor_test(),
  public.rd_tag_desk(uuid,text,jsonb), public.rd_tag_portal(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rd_supervisor_status(), public.rd_start_supervisor_test(),
  public.rd_tag_desk(uuid,text,jsonb) to authenticated;
grant execute on function public.rd_tag_portal(text,jsonb) to service_role;
commit;
