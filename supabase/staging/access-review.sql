-- Review on isolated staging only. This file is not part of automatic deployment.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';

create or replace function public.check_customer_capacity(p_business_id uuid, p_incoming_count integer default 1)
returns table(allowed boolean,current_active_count integer,max_capacity integer,remaining_capacity integer,
              plan_id text,is_lifetime boolean,trial_status text,trial_expires_at timestamptz,is_trial_expired boolean)
language plpgsql security definer set search_path='' as $$
declare expiry timestamptz;
begin
  -- Check membership before processing either a paid or a private test workspace.
  if current_setting('role',true) is distinct from 'service_role'
    and not public.is_business_member(p_business_id) then
    raise exception 'Workspace access required' using errcode='42501';
  end if;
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

-- The profile is display data. Only Auth can establish ownership of an email address.
revoke update on public.profiles from public,anon,authenticated;
revoke update (id,email,created_at,updated_at) on public.profiles from public,anon,authenticated;
grant update(full_name,avatar_url) on public.profiles to authenticated;

create or replace function public.add_business_member(p_business_id uuid,p_user_email text,p_role text default 'staff')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caller_role text;
  target uuid;
  member public.business_members%rowtype;
begin
  select role into caller_role from public.business_members
    where business_id=p_business_id and user_id=auth.uid() for share;
  if caller_role is null or p_role is null or p_role not in ('owner','manager','staff')
    or not (caller_role='owner' or (caller_role='manager' and p_role='staff'))
    or exists(select 1 from public.business_subscriptions where business_id=p_business_id and is_supervisor_test)
  then raise exception 'Invitation not permitted' using errcode='42501'; end if;

  begin
    select id into strict target from auth.users
      where lower(email)=nullif(lower(btrim(p_user_email)),'')
        and email_confirmed_at is not null and deleted_at is null
        and (banned_until is null or banned_until<=now()) for share;
  exception when no_data_found or too_many_rows then
    raise exception 'No unique verified recipient';
  end;

  insert into public.business_members(business_id,user_id,role)
    values(p_business_id,target,p_role) on conflict(business_id,user_id) do nothing returning * into member;
  if not found then raise exception 'Already a member'; end if;
  return to_jsonb(member);
end $$;
revoke all on function public.add_business_member(uuid,text,text) from public,anon;
grant execute on function public.add_business_member(uuid,text,text) to authenticated;

alter policy "Users can read own profile" on public.profiles to authenticated using (id=(select auth.uid()));
alter policy "Users can update own profile" on public.profiles to authenticated
  using (id=(select auth.uid())) with check (id=(select auth.uid()));
alter policy "Users can view own business memberships" on public.business_members to authenticated
  using (user_id=(select auth.uid()));

-- Keep the existing member read policy, with distinct manager-only write policies.
drop policy "Owners and Managers can manage message templates" on public.message_templates;
create policy "Managers create templates" on public.message_templates for insert to authenticated
  with check (public.is_business_owner_or_manager(business_id));
create policy "Managers edit templates" on public.message_templates for update to authenticated
  using (public.is_business_owner_or_manager(business_id)) with check (public.is_business_owner_or_manager(business_id));
create policy "Managers remove templates" on public.message_templates for delete to authenticated
  using (public.is_business_owner_or_manager(business_id));

-- A request belongs to the customer who opened it. Do not move an unfinished
-- visit to the next owner, even if the shop already retired the old sticker.
create index rd_open_requests_by_asset on public.tag_requests(asset_id)
  where status in ('new','contacted','booked');
create or replace function public.rd_detach_transferred_asset() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.business_id is distinct from new.business_id or old.customer_id is distinct from new.customer_id then
    if exists(select 1 from public.tag_requests where asset_id=old.id and status in ('new','contacted','booked')) then
      raise exception 'Close or complete open requests before transferring this appliance' using errcode='23514';
    end if;
    delete from public.tag_access a using public.smart_tags t where t.asset_id=old.id and a.tag_id=t.id;
    with retired as (
      update public.smart_tags set retired_at=now() where asset_id=old.id and retired_at is null returning id
    ) insert into public.tag_events(tag_id,actor,asset_id,action)
        select id,auth.uid(),old.id,'retire' from retired;
  end if;
  return new;
end $$;
revoke all on function public.rd_detach_transferred_asset() from public,anon,authenticated;
commit;
