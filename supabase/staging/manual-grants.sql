-- Optional, after access-review.sql. No grants or paid subscriptions are created at install.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';

-- Only the newest decision counts, even after a short replacement expires.
create table rd_ops.access_decisions (
  seq bigint generated always as identity primary key,
  id uuid unique not null default gen_random_uuid(),
  shop uuid not null references public.businesses(id) on delete cascade,
  actor uuid not null,
  action text not null check(action in ('grant','replace','revoke')),
  reason text not null check(reason in ('Client pilot','Service recovery','Partner promotion','Access correction')),
  capacity integer check(capacity in (250,1000)),
  started timestamptz not null default now(),
  ends timestamptz,
  check ((action='revoke' and ends is null and capacity is null) or
         (action<>'revoke' and capacity is not null and ends is not null and ends>started and ends<=started+interval '2160 hours'))
);
create index on rd_ops.access_decisions(shop,seq desc);
alter table rd_ops.access_decisions enable row level security;
alter table rd_ops.access_decisions force row level security;
revoke all on rd_ops.access_decisions,rd_ops.access_decisions_seq_seq from public,anon,authenticated,service_role;

create function rd_ops.grant_block(b uuid, issuing boolean) returns text
language sql stable set search_path='' as $$
 select case
 when exists(select from public.business_subscriptions s where s.business_id=b and
    (s.billing_type<>'free_trial' or s.status not in ('trialing','expired','incomplete')
    or s.is_supervisor_test or s.is_lifetime or s.razorpay_subscription_id is not null
    or s.razorpay_payment_id is not null or s.razorpay_order_id is not null))
 then 'Only unassigned or trial businesses qualify.'
 when exists(select from public.payment_transactions where business_id=b and status='captured')
 then 'A payment has already been recorded.'
 when issuing and (exists(select from public.business_checkouts where business_id=b)
   or exists(select from public.payment_transactions where business_id=b and status in ('created','authorized')))
 then 'Review the pending checkout first.'
 when not exists(select from public.business_members m join auth.users u on u.id=m.user_id
    where m.business_id=b and m.role='owner' and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
 then 'A verified business owner is required.'
 when exists(select from public.business_members m join rd_ops.owners o on m.user_id=o.user_id
   where m.business_id=b and o.revoked_at is null)
 then 'Administrators cannot grant access to their own businesses.'
 end
$$;
revoke all on function rd_ops.grant_block(uuid,boolean) from public,anon,authenticated,service_role;

-- Retain the original console and all of its MFA, rate limit, and audit checks.
alter function public.rd_console(text,jsonb) set schema rd_ops;
revoke all on function rd_ops.rd_console(text,jsonb) from public,anon,authenticated,service_role;
create function public.rd_console(op text,args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  result jsonb; biz uuid; who uuid:=auth.uid(); previous rd_ops.access_decisions;
  blocked text; current_grant boolean; decision uuid; seats integer; duration integer;
  why text:=args->>'reason'; action_name text:=args->>'action';
begin
  if op is distinct from 'complimentary' then
    result:=rd_ops.rd_console(op,args);
    if op is distinct from 'details' then return result; end if;
    biz:=(result->>'id')::uuid;
  else
    if public.rd_admin_access()->>'state' is distinct from 'ready'
      then raise exception 'Owner verification required' using errcode='42501'; end if;
    if args is null or jsonb_typeof(args)<>'object' or octet_length(args::text)>800
      then raise exception 'Invalid decision'; end if;
    biz:=(args->>'shop')::uuid;
    perform pg_advisory_xact_lock(hashtextextended(who::text,9));
    if (select count(*) from rd_ops.audit where actor=who and happened>now()-interval '1 minute')>=100
      then raise exception 'Slow down' using errcode='54000'; end if;
    perform 1 from public.businesses where id=biz for update;
    if not found or upper(args->>'confirm') is distinct from upper(left(biz::text,8))
      then raise exception 'Confirm the business'; end if;
    perform 1 from public.business_subscriptions where business_id=biz for update;
    if not exists(select from rd_ops.shops where id=biz) then raise exception 'Outside scope'; end if;
  end if;

  select * into previous from rd_ops.access_decisions where shop=biz order by seq desc limit 1;
  current_grant:=coalesce(previous.ends>now(),false);
  blocked:=rd_ops.grant_block(biz,true);
  if op='details' then
    return result||jsonb_build_object('complimentary',jsonb_build_object(
      'version',previous.id,'blocked',blocked,'current',current_grant,
      'effective',current_grant and rd_ops.grant_block(biz,false) is null,
      'capacity',previous.capacity,'ends',previous.ends,'reason',previous.reason,'action',previous.action));
  end if;
  if not (args ? 'version') or args->>'version' is distinct from previous.id::text
    or coalesce(action_name,'') not in ('grant','replace','revoke')
    or current_grant<>(action_name in ('replace','revoke'))
    then raise exception 'Refresh the current decision'; end if;
  if action_name<>'revoke' then
    if blocked is not null or coalesce(args->>'capacity','') not in ('250','1000')
      or coalesce(args->>'days','') not in ('7','30','90')
      then raise exception 'Ineligible business or terms'; end if;
    seats:=(args->>'capacity')::integer;
    duration:=(args->>'days')::integer;
    if (select count(*) from public.customers where business_id=biz and archived_at is null)>seats
      then raise exception 'Capacity too small'; end if;
  end if;
  insert into rd_ops.access_decisions(shop,actor,action,reason,capacity,ends)
    values(biz,who,action_name,why,seats,now()+duration*interval '24 hours') returning id into decision;
  insert into rd_ops.audit(actor,operation,shop,record_id,reason)
    values(who,'Complimentary '||action_name||coalesce(' · '||seats||' customers · '||duration||' days',''),biz,decision,why);
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.rd_console(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rd_console(text,jsonb) to authenticated;

-- Use the existing membership-checked capacity endpoint. No payment, mandate, tag
-- eligibility, trial dates, or underlying subscription rows are written by a grant.
alter function public.check_customer_capacity(uuid,integer) set schema rd_ops;
revoke all on function rd_ops.check_customer_capacity(uuid,integer) from public,anon,authenticated,service_role;
create function public.check_customer_capacity(p_business_id uuid,p_incoming_count integer default 1)
returns table(allowed boolean,current_active_count integer,max_capacity integer,remaining_capacity integer,
              plan_id text,is_lifetime boolean,trial_status text,trial_expires_at timestamptz,is_trial_expired boolean)
language plpgsql security definer set search_path='' as $$
declare d rd_ops.access_decisions; used integer;
begin
  if current_setting('role',true) is distinct from 'service_role'
    and public.is_business_member(p_business_id) is not true then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
  select * into d from rd_ops.access_decisions where shop=p_business_id order by seq desc limit 1;
  if d.ends>now() and rd_ops.grant_block(p_business_id,false) is null then
    select count(*) into used from public.customers where business_id=p_business_id and archived_at is null;
    return query select coalesce(p_incoming_count between 0 and d.capacity-used,false),used,d.capacity,
      greatest(0,d.capacity-used),'complimentary_'||d.capacity,false,'active'::text,d.ends,false;
    return;
  end if;
  -- An explicit NULL is a read-only grant lookup. Ordinary calls default to
  -- one incoming customer and retain the existing lazy trial expiry behavior.
  if p_incoming_count is null then return; end if;
  return query select * from rd_ops.check_customer_capacity(p_business_id,p_incoming_count);
end $$;
revoke all on function public.check_customer_capacity(uuid,integer) from public,anon;
grant execute on function public.check_customer_capacity(uuid,integer) to authenticated,service_role;
-- Scope the write check to grant recipients. Serialize additions and restores
-- with the operator's decision. Paid shops keep their usual billing rules.
create function rd_ops.check_granted_addition() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and old.business_id=new.business_id and old.archived_at is null then return new; end if;
  if not exists(select from rd_ops.access_decisions where shop=new.business_id) then return new; end if;
  if current_setting('role',true)='authenticated' and public.is_business_member(new.business_id) is not true
    then raise exception 'Workspace access required' using errcode='42501'; end if;
  perform 1 from public.businesses where id=new.business_id for update;
  if exists(select from public.business_subscriptions where business_id=new.business_id and billing_type<>'free_trial')
    then return new; end if;
  if (select allowed from public.check_customer_capacity(new.business_id,1)) is not true
    then raise exception 'Customer capacity reached' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function rd_ops.check_granted_addition() from public,anon,authenticated,service_role;
create trigger rd_granted_addition before insert or update of business_id,archived_at on public.customers
  for each row when (new.archived_at is null) execute function rd_ops.check_granted_addition();
commit;
