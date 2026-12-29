-- Apply once after manual-grants.sql. Installation does not remove any records.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';

-- No names, phone numbers, or contact details are kept in the review table.
create table rd_ops.deletion_reviews (
  actor uuid not null,
  login uuid not null,
  review uuid not null unique default gen_random_uuid(),
  shop uuid not null references public.businesses(id) on delete cascade,
  kind text not null check(kind in ('business','customer')),
  target uuid not null,
  snapshot jsonb not null,
  expires timestamptz not null default clock_timestamp()+interval '3 minutes',
  primary key(actor,login)
);
alter table rd_ops.deletion_reviews enable row level security;
alter table rd_ops.deletion_reviews force row level security;
revoke all on rd_ops.deletion_reviews from public,anon,authenticated,service_role;

-- Preserve the existing console and its permissions. Only the narrowly scoped
-- invoker below is exposed through PostgREST.
create function rd_ops.admin_deletion(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid(); sid uuid; biz uuid; item uuid; scope text; whole boolean;
  why text; shop_name text; target_label text; review_id uuid; impact jsonb; snapshot jsonb;
  blocked text; operation_name text; row_version text; customer_version text;
  pending rd_ops.deletion_reviews;
begin
  if op is null or op not in ('review_deletion','confirm_deletion') then
    raise exception 'Invalid operation';
  end if;
  if who is null or public.rd_admin_access()->>'state' is distinct from 'ready' then
    raise exception 'Owner verification required' using errcode='42501';
  end if;
  if args is null or jsonb_typeof(args)<>'object' or octet_length(args::text)>1000 then
    raise exception 'Invalid deletion request';
  end if;
  sid:=(auth.jwt()->>'session_id')::uuid;
  biz:=(args->>'shop')::uuid;
  item:=(args->>'target')::uuid;
  scope:=args->>'kind';
  whole:=scope='business';
  if sid is null or biz is null or item is null or coalesce(scope,'') not in ('business','customer')
     or (whole and item<>biz) then raise exception 'Invalid deletion scope'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,9));
  operation_name:=case when whole then 'Business deleted' else 'Customer deleted' end;
  if (select count(*) from rd_ops.audit where actor=who and happened>now()-interval '1 minute')>=100
    then raise exception 'Slow down' using errcode='54000'; end if;
  if (select count(*) from rd_ops.audit where actor=who and operation=operation_name and happened>now()-interval '1 hour')
      >=(case when whole then 3 else 20 end) then return jsonb_build_object('blocked','Hourly deletion limit reached. Try again later.'); end if;

  if op='confirm_deletion' then
    why:=args->>'reason';
    if coalesce(why,'') not in ('Verified deletion request','Duplicate record','Test data','Created in error')
      or upper(btrim(args->>'confirm')) is distinct from 'DELETE '||upper(left(item::text,8))
      then return jsonb_build_object('blocked','Choose a reason and type the confirmation exactly as shown.'); end if;
    select * into pending from rd_ops.deletion_reviews where actor=who and login=sid and shop=biz
      and target=item and kind=scope and review=(args->>'review')::uuid for update;
    if not found or pending.expires<=clock_timestamp() then
      return jsonb_build_object('blocked','Review expired or replaced. Close this window and review again.');
    end if;
  end if;

  -- Lock the parent before re-evaluating children. New foreign-key references
  -- cannot slip between the impact check and the cascade.
  select name,xmin::text into shop_name,row_version from public.businesses where id=biz for update;
  if not found or not exists(select from rd_ops.shops where id=biz)
    or exists(select from rd_supervisor.grants where business_id=biz)
    then raise exception 'Business unavailable'; end if;
  if whole then
    target_label:=shop_name;
    perform 1 from public.business_members where business_id=biz for update;
    perform 1 from public.business_subscriptions where business_id=biz for update;
    perform 1 from public.tag_packs where business_id=biz for update;
    perform 1 from rd_ops.shipments where shop=biz for update;
    if exists(select from public.business_subscriptions where business_id=biz and
      (is_lifetime or is_supervisor_test or lifetime_slot_number is not null or razorpay_customer_id is not null or status in ('active','past_due') or razorpay_subscription_id is not null
       or razorpay_payment_id is not null or razorpay_order_id is not null))
      or exists(select from public.business_checkouts where business_id=biz)
      or exists(select from public.payment_transactions where business_id=biz)
    then blocked:='Billing or payment records are linked to this business. Resolve billing and preserve the payment history before deletion.';
    elsif exists(select from public.tag_packs where business_id=biz and status in ('requested','printed','dispatched'))
      or exists(select from rd_ops.shipments f where f.shop=biz and (f.paid is not null or f.payment_link is not null or f.blocked is true))
    then blocked:='This business has an unfinished or payment-linked sticker order. Review Sticker orders first.';
    end if;
  else
    select left(name,1)||'••• · •••• '||right(phone,3),xmin::text into target_label,customer_version
      from public.customers where business_id=biz and id=item for update;
    if not found then raise exception 'Customer unavailable'; end if;
  end if;
  perform 1 from public.customers where business_id=biz and (whole or id=item) order by id for update;
  perform 1 from public.assets where business_id=biz and (whole or customer_id=item) order by id for update;
  perform 1 from public.smart_tags t left join public.assets a on a.id=t.asset_id
    where t.business_id=biz and (whole or a.customer_id=item) order by t.id for update of t;
  perform 1 from public.tag_requests r join public.assets a on a.id=r.asset_id
    where a.business_id=biz and (whole or a.customer_id=item) for update of r;
  if exists(select from public.tag_requests r join public.assets a on a.id=r.asset_id
     where a.business_id=biz and (whole or a.customer_id=item) and r.status in ('new','contacted','booked'))
    then blocked:='Complete or close open SmartTag service requests first.'; end if;
  if exists(select from public.smart_tags t join public.assets a on a.id=t.asset_id
       where a.business_id<>t.business_id and (a.business_id=biz or t.business_id=biz))
    or exists(select from public.tag_requests r join public.assets a on a.id=r.asset_id
       join public.smart_tags t on t.id=r.tag_id where a.business_id<>t.business_id and (a.business_id=biz or t.business_id=biz))
    then blocked:='Check the linked assets before deletion.'; end if;

  select jsonb_build_object(
    'customers',count(*),'archived',count(*) filter(where archived_at is not null),
    'assets',(select count(*) from public.assets where business_id=biz and (whole or customer_id=item)),
    'records',(select count(*) from public.service_records where business_id=biz and (whole or customer_id=item)),
    'schedules',(select count(*) from public.service_schedules where business_id=biz and (whole or customer_id=item)),
    'reminders',(select count(*) from public.reminders where business_id=biz and (whole or customer_id=item)),
    'tags',(select count(*) from public.smart_tags t left join public.assets a on a.id=t.asset_id
            where t.business_id=biz and (whole or a.customer_id=item)),
    'members',(select count(*) from public.business_members where whole and business_id=biz),
    'tickets',(select count(*) from rd_ops.tickets where whole and shop=biz)
  ),jsonb_build_object('business',row_version,'customer',customer_version,
    'membership_versions',(select md5(string_agg(user_id::text||':'||xmin::text,',' order by user_id))
      from public.business_members where whole and business_id=biz),
    'versions',md5(string_agg(id::text||':'||xmin::text,',' order by id)))
  into impact,snapshot from public.customers where business_id=biz and (whole or id=item);
  snapshot:=snapshot||impact;
  if op='review_deletion' then
    delete from rd_ops.deletion_reviews where actor=who and (login=sid or expires<=clock_timestamp());
    insert into rd_ops.audit(actor,shop,record_id,operation) values(who,biz,item,'Reviewed '||scope||' deletion');
    if blocked is null then
      insert into rd_ops.deletion_reviews(actor,login,shop,kind,target,snapshot)
        values(who,sid,biz,scope,item,snapshot) returning review into review_id;
    end if;
    return jsonb_build_object('review',review_id,'label',target_label,'business',shop_name,'blocked',blocked,'impact',impact);
  end if;
  if blocked is not null then return jsonb_build_object('blocked',blocked); end if;
  if pending.snapshot is distinct from snapshot or pending.expires<=clock_timestamp()
    then return jsonb_build_object('blocked','The records changed or the review expired. Close this window and review again.'); end if;
  if public.rd_admin_access()->>'state' is distinct from 'ready' then
    raise exception 'Owner verification required' using errcode='42501';
  end if;
  delete from rd_ops.deletion_reviews where review=pending.review;
  if whole then
    delete from rd_ops.outbox where sent is null and (ref in (select id from rd_ops.tickets where shop=biz)
      or ref in (select id from public.tag_packs where business_id=biz));
    delete from public.businesses where id=biz;
  else
    delete from public.tag_invites where tag_id in (select t.id from public.smart_tags t
      join public.assets a on a.id=t.asset_id where t.business_id=biz and a.business_id=biz and a.customer_id=item);
    delete from public.tag_access where tag_id in (select t.id from public.smart_tags t
      join public.assets a on a.id=t.asset_id where t.business_id=biz and a.business_id=biz and a.customer_id=item);
    with retired as (
      update public.smart_tags t set retired_at=now() from public.assets a
        where a.id=t.asset_id and t.business_id=biz and a.business_id=biz and a.customer_id=item and t.retired_at is null
        returning t.id,t.asset_id
    ) insert into public.tag_events(tag_id,actor,asset_id,action) select id,who,asset_id,'retire' from retired;
    delete from public.activities where business_id=biz and customer_id=item;
    delete from public.customers where business_id=biz and id=item;
  end if;
  if not found then raise exception 'No deletion performed'; end if;
  insert into rd_ops.audit(actor,shop,record_id,operation,reason) values(who,biz,item,operation_name,why);
  return jsonb_build_object('ok',true,'deleted',item,'kind',scope);
end $$;
revoke all on function rd_ops.admin_deletion(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function rd_ops.admin_deletion(text,jsonb) to authenticated;

-- SQL-standard body resolves the private function at definition time, without
-- giving client roles USAGE on the operations schema or access to its tables.
create function public.rd_admin_deletion(op text,args jsonb) returns jsonb
language sql security invoker set search_path=''
return rd_ops.admin_deletion(op,args);
revoke all on function public.rd_admin_deletion(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rd_admin_deletion(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
