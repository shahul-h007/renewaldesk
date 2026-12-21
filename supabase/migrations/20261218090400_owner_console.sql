-- Apply after the supervisor migration. No owner grants, shipments or emails on install.
begin;
create schema rd_ops;
revoke all on schema rd_ops from public,anon,authenticated,service_role;

create table rd_ops.owners(
 user_id uuid primary key references auth.users on delete cascade,
 identity_id text not null unique,
 factor_id uuid unique, -- pinned by the database operator after independent confirmation
 locked_at timestamptz, revoked_at timestamptz,
 created_at timestamptz not null default now()
);
-- A single operator switch, closed at installation, keeps physical orders separate from access.
create table rd_ops.release_gate(
 singleton boolean primary key default true check(singleton),
 welcome boolean not null default false,
 refills boolean not null default false
);
insert into rd_ops.release_gate default values;
create table rd_ops.pilot(
 business_id uuid primary key references public.businesses on delete cascade,
 expires_at timestamptz not null,
 refills boolean not null default false
);
create table rd_ops.audit(
 seq bigint generated always as identity primary key, actor uuid not null, operation text not null,
 shop uuid, record_id uuid, reason text, happened timestamptz not null default now()
);
create index on rd_ops.audit(happened desc);
create index on rd_ops.audit(actor,happened);
create table rd_ops.tickets(
 id uuid primary key default gen_random_uuid(), shop uuid not null references public.businesses on delete cascade,
 opener uuid not null, category text not null check(category in ('Billing','Delivery','SmartTag','Account','Other')),
 state text not null default 'Open' check(state in ('Open','Waiting','Resolved')),
 created timestamptz not null default now(), updated timestamptz not null default now()
);
create index on rd_ops.tickets(shop,updated desc);
create index on rd_ops.tickets(updated desc);
create table rd_ops.messages(
 id bigint generated always as identity primary key, ticket uuid not null references rd_ops.tickets on delete cascade,
 sender text not null check(sender in ('Shop','Support','Private note')), actor uuid not null,
 body text not null check(char_length(body) between 1 and 1600), created timestamptz not null default now()
);
create index on rd_ops.messages(ticket,id);
create index on rd_ops.messages(actor,created);
create table rd_ops.shipments(
 pack uuid primary key, shop uuid not null, request_key uuid not null,
 foreign key (pack,shop) references public.tag_packs(id,business_id) on delete cascade,
 unique(shop,request_key),
 destination text check(length(destination) between 12 and 320),
 acknowledged timestamptz, shipped timestamptz, courier text check(length(courier) between 2 and 60),
 tracking text check(tracking ~ '^[a-zA-Z0-9./_-]{3,64}$'),
 seed text, prepared timestamptz, payment_link text unique, payment_url text,
 payment_id text unique, paid timestamptz, last_checked timestamptz, blocked boolean not null default false
);
create table rd_ops.outbox(
 id bigint generated always as identity primary key, kind text not null, ref uuid not null,
 due timestamptz not null default now(), attempts integer not null default 0, lease uuid,
 sent timestamptz, unique(kind,ref)
);
create index on rd_ops.outbox(due) where sent is null;
create table rd_ops.samples(
 at timestamptz primary key default now(), db_bytes bigint not null,
 connected integer not null, site_ms integer, cpu numeric check(cpu between 0 and 100),
 memory numeric check(memory between 0 and 100), files bigint check(files>=0), disk numeric check(disk between 0 and 100)
);
-- No implicit PostgREST access, even on projects with permissive default grants.
do $$ declare r record; begin
 for r in select tablename from pg_tables where schemaname='rd_ops' loop
   execute format('alter table rd_ops.%I enable row level security',r.tablename);
   execute format('alter table rd_ops.%I force row level security',r.tablename);
 end loop;
end $$;
revoke all on all tables in schema rd_ops from public,anon,authenticated,service_role;
revoke all on all sequences in schema rd_ops from public,anon,authenticated,service_role;

-- No decisions use email from client data, user_metadata, or a workspace membership.
create function public.rd_admin_access() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pinned uuid; locked timestamptz; claims jsonb:=auth.jwt(); logged timestamptz;
begin
 select o.factor_id,o.locked_at into pinned,locked from rd_ops.owners o
 join rd_supervisor.verified_google v using(user_id,identity_id)
 join auth.sessions s on s.user_id=o.user_id and s.id::text=claims->>'session_id'
 where o.user_id=actor and o.revoked_at is null and (s.not_after is null or s.not_after>now());
 if not found then return null; end if;
 if pinned is null then return jsonb_build_object('state','enrol'); end if;
 if not exists(select 1 from auth.mfa_factors f where f.user_id=actor and f.id=pinned
      and f.factor_type='totp' and f.status='verified') then return null; end if;
 select max(to_timestamp((a->>'timestamp')::double precision)) into logged
   from jsonb_array_elements(claims->'amr') a where a->>'method'='totp';
 if claims->>'aal'='aal2' and (locked is null or logged>locked) and logged between now()-interval '15 minutes' and now()
    and exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=claims->>'session_id'
      and s.factor_id=pinned and s.aal='aal2')
 then return jsonb_build_object('state','ready','seconds',floor(extract(epoch from logged+interval '15 minutes'-now())));
 end if;
 return jsonb_build_object('state','challenge','factor',pinned);
end $$;

create function rd_ops.clean(value text,lo integer,hi integer) returns text language plpgsql immutable set search_path='' as $$
begin
 if value is null or length(btrim(value)) not between lo and hi or value !~ '[^[:space:]]'
    or value ~ '[[:cntrl:]]' then raise exception 'Invalid text' using errcode='22023'; end if;
 return btrim(value);
end $$;
create function rd_ops.enqueue(event text, rec uuid, delay_by interval default '0') returns void
 language sql set search_path='' as $$
 insert into rd_ops.outbox(kind,ref,due) values(event,rec,now()+delay_by) on conflict do nothing
$$;
create function rd_ops.history(t uuid, internal boolean) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(x order by x.id),'[]'::jsonb) from
  (select id,sender,body,created from rd_ops.messages where ticket=t
    and (internal or sender<>'Private note') order by id desc limit 80) x
$$;
-- Shared by the help page and shop navigation. No reading messages through a caller-supplied shop alone.
create function public.rd_shop_support(b uuid, op text default 'list', args jsonb default '{}')
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t uuid; body text;
begin
 if not exists(select 1 from public.business_members where user_id=actor and business_id=b and role in ('owner','manager'))
 then raise exception 'Access denied' using errcode='42501'; end if;
 if op='list' then
   return jsonb_build_object('tickets',coalesce((select jsonb_agg(x) from (
     select id,category,state,updated from rd_ops.tickets where shop=b order by updated desc limit 50)x),'[]'::jsonb));
 end if;
 if op in ('open','reply') then
   perform pg_advisory_xact_lock(hashtextextended(b::text,8));
   perform pg_advisory_xact_lock(hashtextextended(actor::text,7));
   if (select count(*) from rd_ops.messages msg where msg.actor=auth.uid() and created>now()-interval '1 hour')>=20
     then raise exception 'Slow down' using errcode='54000'; end if;
   body:=rd_ops.clean(replace(replace(args->>'body',chr(13),' '),chr(10),' '),2,1600);
 end if;
 if op='open' then
   if (select count(*) from rd_ops.tickets where shop=b and state<>'Resolved')>=10
     then raise exception 'Use an existing ticket' using errcode='54000'; end if;
   insert into rd_ops.tickets(shop,opener,category) values(b,actor,args->>'category') returning id into t;
   perform rd_ops.enqueue('New support request',t);
 elsif op in ('thread','reply') then
   select id into t from rd_ops.tickets where id=(args->>'id')::uuid and shop=b for update;
   if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 else raise exception 'Unsupported operation'; end if;
 if body is not null then
   insert into rd_ops.messages(ticket,sender,actor,body) values(t,'Shop',actor,body);
   update rd_ops.tickets set updated=clock_timestamp(),state='Open' where id=t;
 end if;
 return jsonb_build_object('id',t,'messages',rd_ops.history(t,false));
end $$;

create function public.rd_pack_access(b uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from rd_ops.pilot p join public.business_members m using(business_id)
 join public.business_subscriptions s using(business_id)
 where p.business_id=b and m.user_id=auth.uid() and not s.is_supervisor_test and
   (p.expires_at>now() or exists(select 1 from public.tag_packs where business_id=b and status='dispatched')))
$$;
-- Keep the existing private test guard intact. Paid shops require a separate, expiring invitation.
alter function public.rd_tag_desk(uuid,text,jsonb) set schema rd_ops;
create function public.rd_tag_desk(b uuid, op text default 'list', args jsonb default '{}')
 returns jsonb language plpgsql security definer set search_path='' as $$
declare response jsonb; pending uuid; manager boolean; old_id uuid;
begin
 if not public.rd_pack_access(b) then return rd_ops.rd_tag_desk(b,op,args); end if;
 select role in ('owner','manager') into manager from public.business_members where business_id=b and user_id=auth.uid();
 if op not in ('list','receive') and not exists(select 1 from rd_ops.pilot where business_id=b and expires_at>now()) then
   raise exception 'Renew this pilot first' using errcode='42501'; end if;
 if op='order' then
   if manager is not true or not exists(select 1 from rd_ops.pilot where business_id=b and expires_at>now()) or not public.rd_tag_paid(b) or args->>'key' is null then raise exception 'Unavailable' using errcode='42501'; end if;
   perform 1 from public.businesses where id=b for update;
   select pack into old_id from rd_ops.shipments where shop=b and request_key=(args->>'key')::uuid;
   if old_id is not null then op:='list';
   elsif args->'included'='true'::jsonb and not exists(select 1 from rd_ops.release_gate where welcome) then
     raise exception 'Welcome packs closed' using errcode='42501';
   elsif args->'included'='false'::jsonb and not exists(select 1 from rd_ops.pilot p cross join rd_ops.release_gate g where p.business_id=b and p.refills and g.refills and p.expires_at>now()) then
     raise exception 'Refills disabled' using errcode='42501';
   elsif jsonb_typeof(args->'included') is distinct from 'boolean' then raise exception 'Missing selection';
   end if;
 end if;
 response:=rd_supervisor.rd_tag_desk(b,op,args);
 pending:=(response#>>'{pack,id}')::uuid;
 if op='order' then
   insert into rd_ops.shipments(pack,shop,request_key,destination)
     values(pending,b,(args->>'key')::uuid,rd_ops.clean(args->>'destination',12,320));
   perform rd_ops.enqueue('New order for 50 stickers',pending);
   perform rd_ops.enqueue('Order still awaiting review',pending,interval '2 hours');
 elsif op='receive' then
   update rd_ops.shipments set destination=null, payment_url=null where shop=b and pack=(args->>'pack')::uuid;
 end if;
 if manager and pending is not null then
   response:=response||jsonb_build_object('shipping',(select jsonb_build_object(
     'courier',courier,'tracking',tracking,'paid',paid is not null,'pay',case when not blocked and paid is null then payment_url end)
     from rd_ops.shipments where pack=pending and shop=b));
 end if;
 return response||jsonb_build_object('welcomeOpen',exists(select 1 from rd_ops.release_gate where welcome),
   'refills',exists(select 1 from rd_ops.pilot p cross join rd_ops.release_gate g where p.business_id=b and p.refills and g.refills));
end $$;

-- Views are private and have explicit field lists. Test businesses never enter the commercial totals.
create view rd_ops.shops as
 select b.id,b.name,b.created_at,s.plan_id plan,s.status,s.max_active_customers capacity,
   s.trial_expires_at trial,s.current_period_end ends,s.cancel_at_period_end cancelling,
   exists(select 1 from rd_ops.pilot where business_id=b.id and expires_at>now()) pilot
 from public.businesses b left join public.business_subscriptions s on s.business_id=b.id
 where not coalesce(s.is_supervisor_test,false);
create view rd_ops.orders as
 select p.id,p.business_id shop,b.name,p.status,p.price_paise amount,p.created_at created,
   f.acknowledged,f.paid,f.prepared,f.courier,f.tracking,f.blocked
 from public.tag_packs p join rd_ops.shipments f on p.id=f.pack join rd_ops.shops b on p.business_id=b.id;
revoke all on rd_ops.shops,rd_ops.orders from public,anon,authenticated,service_role;

create function rd_ops.pack_action(op text, args jsonb, pk uuid, biz uuid) returns jsonb
 language plpgsql set search_path='' as $$
declare rowp public.tag_packs; detail rd_ops.shipments; labels jsonb; n int; key text; secret text;
begin
 select * into strict rowp from public.tag_packs where id=pk and business_id=biz for update;
 select * into strict detail from rd_ops.shipments where pack=pk and shop=biz for update;
 if not exists(select 1 from rd_ops.shops where id=biz) then raise exception 'Outside scope'; end if;
 if op='address' and rowp.status in ('requested','printed','dispatched') then
   update rd_ops.shipments set acknowledged=coalesce(acknowledged,now()) where pack=pk;
   return jsonb_build_object('address',detail.destination);
 end if;
 if detail.acknowledged is null or detail.blocked or (not rowp.included and detail.paid is null)
   or not public.rd_tag_paid(biz) or not exists(select 1 from rd_ops.pilot where business_id=biz and expires_at>now()) then raise exception 'Order requires review'; end if;
 if op='print' and rowp.status='requested' then
   if detail.seed is null then
     detail.seed:=gen_random_uuid()::text||gen_random_uuid()::text;
     update rd_ops.shipments set seed=detail.seed, prepared=now() where pack=pk;
     for n in 1..50 loop
       loop
         key:='RD-'||upper(left(gen_random_uuid()::text,8));
         secret:=rd_supervisor.token(detail.seed,key);
         insert into public.smart_tags(pack_id,business_id,code,digest)
           values(pk,biz,key,encode(sha256(convert_to(secret,'UTF8')),'hex')) on conflict(code) do nothing;
         exit when found;
       end loop;
     end loop;
   end if;
   select jsonb_agg(jsonb_build_object('code',code,'token',rd_supervisor.token(detail.seed,code)) order by code)
     into labels from public.smart_tags where pack_id=pk and business_id=biz and retired_at is null
       and digest=encode(sha256(convert_to(rd_supervisor.token(detail.seed,code),'UTF8')),'hex');
   if jsonb_array_length(labels) is distinct from 50 then raise exception 'Incomplete batch'; end if;
   return jsonb_build_object('labels',labels);
 elsif op='printed' and rowp.status='requested' and detail.prepared is not null
     and (select count(*) from public.smart_tags where pack_id=pk and business_id=biz and retired_at is null)=50 then
   update rd_ops.shipments set seed=null where pack=pk;
   update public.tag_packs set status='printed' where id=pk;
 elsif op='dispatch' and rowp.status='printed' then
   update rd_ops.shipments set courier=rd_ops.clean(args->>'courier',2,60),
     tracking=rd_ops.clean(args->>'tracking',3,64),shipped=now() where pack=pk;
   update public.tag_packs set status='dispatched' where id=pk;
 else raise exception 'Invalid order transition'; end if;
 return jsonb_build_object('ok',true);
end $$;

-- All owner reads and writes pass through this function. Identity is never a client parameter.
create function public.rd_console(op text,args jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); biz uuid; rec uuid; off integer; query_text text; note text;
  data jsonb; result jsonb; thread rd_ops.tickets; reason text; viewed uuid;
begin
 if public.rd_admin_access()->>'state' is distinct from 'ready' then
    raise exception 'Owner verification required' using errcode='42501'; end if;
 if op is null or op not in ('dashboard','shops','details','orders','tickets','thread','reply','note','resolve',
      'billing','health','audit','address','print','printed','dispatch','reveal','trial','retry','lock','invite','pause')
   or args is null or jsonb_typeof(args)<>'object' or octet_length(args::text)>6000
   then raise exception 'Invalid request' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,9));
 if (select count(*) from rd_ops.audit where actor=who and happened>now()-interval '1 minute')>=100
   then raise exception 'Slow down' using errcode='54000'; end if;
 biz:=(args->>'shop')::uuid; rec:=(args->>'id')::uuid;
 off:=least(100000,greatest(0,coalesce((args->>'page')::int,0)))*20;
 query_text:=lower(btrim(left(coalesce(args->>'q',''),180)));
 if op in ('reveal','trial') then
   reason:=args->>'reason';
   if reason is null or reason not in ('Verified support request','Trial onboarding delay','Service interruption')
    then raise exception 'Reason required'; end if;
 end if;
 -- Only canonical operation names, identifiers, and enumerated reasons enter the audit log.
 insert into rd_ops.audit(actor,operation,shop,record_id,reason) values(who,op,biz,rec,reason);
 case op
 when 'lock' then
   update rd_ops.owners set locked_at=clock_timestamp() where user_id=who;
   return jsonb_build_object('ok',true);
 when 'dashboard' then
   return jsonb_build_object(
     'users',(select count(*) from auth.users where deleted_at is null),
     'active',(select count(*) from auth.users where deleted_at is null and last_sign_in_at>now()-interval '30 days'),
     'shops',(select count(*) from rd_ops.shops),
     'customers',(select count(*) from public.customers c join rd_ops.shops s on s.id=c.business_id where c.archived_at is null),
     'trials',(select count(*) from rd_ops.shops where status='trialing' and trial>now()),
     'paying',(select count(*) from rd_ops.shops where status='active' and (ends>now() or plan='founding_lifetime')),
     'orders',(select count(*) from rd_ops.orders where status in ('requested','printed')),
     'open',(select count(*) from rd_ops.tickets where state='Open'),
     'failures',(select count(*) from public.payment_transactions p join rd_ops.shops s on s.id=p.business_id
       where p.status='failed' and p.created_at>now()-interval '7 days'),
     'inbox',coalesce((select jsonb_agg(x) from (
       select * from (
        select id,shop,name,'orders' section,case when blocked then 'Payment review' when status='printed' then 'Ready to send'
           when amount>0 and paid is null then 'Awaiting payment' else 'Pack of 50' end label,created moment
           from rd_ops.orders where status in ('requested','printed')
        union all select t.id,shop,b.name,'tickets',category,t.updated from rd_ops.tickets t
           join public.businesses b on b.id=t.shop where state='Open'
       ) q order by moment limit 8) x),'[]'::jsonb),
     'now',now());
 when 'shops' then
   select jsonb_agg(x) into data from (
     select s.*,(select count(*) from public.customers c where c.business_id=s.id and archived_at is null) customers,
       (select count(*) from public.business_members m where m.business_id=s.id) people
     from rd_ops.shops s where query_text='' or strpos(lower(s.name),query_text)>0 or s.id::text=query_text
       or exists(select 1 from public.business_members m join auth.users u on u.id=m.user_id
          where m.business_id=s.id and m.role='owner' and lower(u.email)=query_text)
       or exists(select 1 from public.smart_tags where business_id=s.id and code=upper(query_text))
     order by created_at desc,id limit 21 offset off) x;
 when 'details' then
   select to_jsonb(s) into strict result from rd_ops.shops s where id=biz;
   return result||jsonb_build_object(
     'pilotUntil',(select expires_at from rd_ops.pilot where business_id=biz),
     'mayInvite',exists(select 1 from rd_ops.release_gate g join public.business_subscriptions s on s.business_id=biz
       where s.plan_id in ('business_v2_monthly','business_v2_annual') and not s.is_supervisor_test and public.rd_tag_paid(biz)
         and (g.refills or (s.plan_id='business_v2_annual' and g.welcome))),
     'people',coalesce((select jsonb_agg(jsonb_build_object('role',m.role,'name',left(u.email,1)||'•••','last',u.last_sign_in_at))
        from public.business_members m join auth.users u on m.user_id=u.id where m.business_id=biz),'[]'::jsonb),
     'customers',(select count(*) from public.customers where business_id=biz and archived_at is null),
     'archived',(select count(*) from public.customers where business_id=biz and archived_at is not null),
     'assets',(select count(*) from public.assets where business_id=biz),
     'unused',(select count(*) from public.smart_tags t join public.tag_packs p on t.pack_id=p.id
           where t.business_id=biz and t.retired_at is null and t.activated_at is null and p.status='received'),
     'assigned',(select count(*) from public.smart_tags where business_id=biz and asset_id is not null and retired_at is null),
     'rows',coalesce((select jsonb_agg(x) from (
       select c.id,left(c.name,1)||'•••' as name,'•••• '||right(c.phone,3) as phone,c.archived_at is not null archived,
         (select count(*) from public.assets a where a.business_id=biz and a.customer_id=c.id) appliances
       from public.customers c where business_id=biz and (query_text='' or right(c.phone,3)=query_text or c.id::text=query_text)
       order by c.created_at desc,c.id limit 21 offset off)x),'[]'::jsonb));
 when 'orders' then
   select jsonb_agg(x) into data from (select * from rd_ops.orders o where (biz is null or o.shop=biz)
    and (query_text='' or strpos(lower(name),query_text)>0 or left(id::text,8)=query_text or id::text=query_text or status=query_text)
    order by status in ('requested','printed') desc,created desc,id limit 21 offset off)x;
 when 'address','print','printed','dispatch' then
   return rd_ops.pack_action(op,args,rec,biz);
 when 'tickets' then
   select jsonb_agg(x) into data from (
    select t.id,t.shop,b.name,t.category,t.state,t.updated from rd_ops.tickets t join public.businesses b on b.id=t.shop
    where (biz is null or t.shop=biz) and (query_text='' or strpos(lower(b.name),query_text)>0 or
      left(t.id::text,8)=query_text or lower(t.category)=query_text or lower(t.state)=query_text)
    order by t.state='Open' desc,t.updated desc,t.id limit 21 offset off)x;
 when 'thread','reply','note','resolve','reveal' then
   select * into strict thread from rd_ops.tickets where id=rec and shop=biz for update;
   if op='reveal' then
     viewed:=(args->>'customer')::uuid;
     if reason<>'Verified support request' or thread.state='Resolved'
        or (select count(*) from rd_ops.audit where operation='reveal' and actor=who and happened>now()-interval '1 hour')>10
       then raise exception 'Unavailable' using errcode='42501'; end if;
     select jsonb_build_object('name',c.name,'phone',c.phone,'archived',c.archived_at is not null)
       into strict result from public.customers c where c.business_id=biz and c.id=viewed;
     insert into rd_ops.audit(actor,operation,shop,record_id,reason) values(who,'customer viewed',biz,viewed,reason);
     return result;
   end if;
   if op in ('reply','note') then
     note:=rd_ops.clean(replace(replace(args->>'body',chr(13),' '),chr(10),' '),2,1600);
     insert into rd_ops.messages(ticket,sender,actor,body)
       values(rec,case when op='note' then 'Private note' else 'Support' end,who,note);
     if op='reply' then update rd_ops.tickets set state='Waiting',updated=clock_timestamp() where id=rec; end if;
   elsif op='resolve' then
     if thread.state='Resolved' or not exists(select 1 from rd_ops.messages where ticket=rec and sender='Support'
         and id>(select max(id) from rd_ops.messages where ticket=rec and sender='Shop')) then raise exception 'Reply first'; end if;
     update rd_ops.tickets set state='Resolved',updated=clock_timestamp() where id=rec;
   end if;
   return jsonb_build_object('messages',rd_ops.history(rec,true),'state',(select state from rd_ops.tickets where id=rec));
 when 'billing' then
   select jsonb_agg(x) into data from (
     select * from (
       select p.id,s.id shop,s.name,p.plan_id plan,p.created_at created,p.status,p.amount_paise amount,p.currency, right(p.razorpay_payment_id,8) reference
        from public.payment_transactions p join rd_ops.shops s on s.id=p.business_id
       union all select id,shop,name,'pack_50',paid,'captured',amount,'INR',left(id::text,8) from rd_ops.orders where paid is not null and amount>0
     ) p where (biz is null or p.shop=biz) and (query_text='' or strpos(lower(p.name),query_text)>0 or status=query_text or lower(reference)=query_text)
       order by created desc,id limit 21 offset off)x;
   return jsonb_build_object('rows',coalesce(data,'[]'::jsonb),
     'software',(select coalesce(sum(p.amount_paise),0) from public.payment_transactions p join rd_ops.shops s on s.id=p.business_id
          where p.status='captured' and p.currency='INR' and p.created_at>=now()-interval '30 days' and (biz is null or s.id=biz)),
     'packs',(select coalesce(sum(amount),0) from rd_ops.orders where paid>now()-interval '30 days' and (biz is null or shop=biz)),
     'refunds',(select count(*) from public.payment_transactions p join rd_ops.shops s on s.id=p.business_id
          where p.status='refunded' and p.updated_at>=now()-interval '30 days' and (biz is null or s.id=biz)));
 when 'invite' then
   -- No subscription, price or payment can be changed through this control.
   perform 1 from public.businesses where id=biz for update;
   insert into rd_ops.pilot(business_id,expires_at,refills)
     select s.business_id,least(s.current_period_end,now()+interval '30 days'),g.refills
     from public.business_subscriptions s cross join rd_ops.release_gate g
     where s.business_id=biz and s.plan_id in ('business_v2_monthly','business_v2_annual')
       and not s.is_supervisor_test and public.rd_tag_paid(biz) and s.current_period_end>now()
       and (g.refills or (s.plan_id='business_v2_annual' and g.welcome))
     on conflict(business_id) do update set expires_at=excluded.expires_at,refills=excluded.refills;
   if not found then raise exception 'Pilot closed'; end if;
   return jsonb_build_object('ok',true);
 when 'pause' then
   perform 1 from public.businesses where id=biz for update;
   if exists(select 1 from rd_ops.orders where shop=biz and status in ('requested','printed','dispatched'))
     then raise exception 'Finish delivery first'; end if;
   update rd_ops.pilot set expires_at=now(),refills=false where business_id=biz;
   if not found then raise exception 'Pilot closed'; end if;
   return jsonb_build_object('ok',true);
 when 'trial' then
   if reason='Verified support request' or exists(select 1 from rd_ops.audit where shop=biz and operation='trial' offset 1) then raise exception 'Already used'; end if;
   update public.business_subscriptions set trial_expires_at=trial_expires_at+interval '7 days',
       current_period_end=coalesce(current_period_end,trial_expires_at)+interval '7 days',updated_at=now()
     where business_id=biz and not is_supervisor_test and billing_type='free_trial' and status='trialing' and
       trial_status='active' and trial_expires_at>now() and trial_expires_at<now()+interval '15 days';
   if not found then raise exception 'Not eligible'; end if;
   return jsonb_build_object('ok',true);
 when 'health' then
   return jsonb_build_object('now',now(),'db',pg_database_size(current_database()),
    'connections',(select count(*) from pg_stat_activity where datname=current_database() and backend_type='client backend'),
    'max',current_setting('max_connections')::int,
    'active',(select count(*) from pg_stat_activity where datname=current_database() and state='active'),
    'alerts',(select count(*) from rd_ops.outbox where sent is null and due<=now()),
    'failed',(select count(*) from rd_ops.outbox where sent is null and attempts>=6),
    'payments',(select count(*) from public.webhook_events where status='failed'),
    'samples',coalesce((select jsonb_agg(x) from (select * from rd_ops.samples order by at desc limit 48)x),'[]'::jsonb));
 when 'retry' then
   update rd_ops.outbox set attempts=0,lease=null,due=now() where sent is null and attempts>=6 and due<=now();
   return jsonb_build_object('ok',true);
 when 'audit' then
   select jsonb_agg(x) into data from (select a.seq,a.actor,a.operation,a.shop,a.record_id,a.reason,a.happened
      from rd_ops.audit a order by seq desc limit 21 offset off)x;
 end case;
 return jsonb_build_object('rows',coalesce(data,'[]'::jsonb));
end $$;
-- Exclusive to a scheduled server process. Never used from the browser or exposed as an HTTP job endpoint.
create function public.rd_ops_worker(op text,args jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare task rd_ops.outbox; data jsonb; pk uuid; ref text; pay text; job rd_ops.shipments; file_total bigint; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if op='claim' then
   update rd_ops.outbox o set sent=now() where sent is null and kind='Order still awaiting review'
    and not exists(select 1 from rd_ops.shipments f where f.pack=o.ref and f.acknowledged is null);
   select * into task from rd_ops.outbox where due<=now() and sent is null and attempts<6 order by due
     limit 1 for update skip locked;
   if not found then return null; end if;
   update rd_ops.outbox set lease=gen_random_uuid(),attempts=attempts+1,
     due=now()+interval '2 min'*power(2,attempts) where id=task.id returning * into task;
   return jsonb_build_object('id',task.id,'lease',task.lease,'event',task.kind,'ref',left(task.ref::text,8),
    'counts',case when task.kind='Daily review' then jsonb_build_object(
       'orders',(select count(*) from rd_ops.orders where status in ('requested','printed')),
       'tickets',(select count(*) from rd_ops.tickets where state='Open')) end);
 elsif op='sent' then
   update rd_ops.outbox set sent=now(),lease=null where id=(args->>'id')::bigint and lease=(args->>'lease')::uuid and sent is null;
   if not found then raise exception 'Expired lease'; end if;
 elsif op='payments' then
   with batch as (select f.pack from rd_ops.shipments f join public.tag_packs p on f.pack=p.id
     join rd_ops.pilot i on f.shop=i.business_id
     where not p.included and not f.blocked and f.paid is null and p.status='requested' and i.refills and i.expires_at>now()
       and (f.last_checked is null or f.last_checked<now()-interval '90 seconds')
     order by f.last_checked nulls first,p.created_at limit 12 for update of f skip locked),
   locked as (update rd_ops.shipments f set last_checked=now() from batch where f.pack=batch.pack returning f.pack,f.payment_link)
   select jsonb_agg(x) into data from locked x;
   return coalesce(data,'[]'::jsonb);
 elsif op in ('bind','paid','blocked') then
   pk:=(args->>'pack')::uuid; ref:=args->>'link'; pay:=args->>'payment';
   select f.* into strict job from rd_ops.shipments f join public.tag_packs p on f.pack=p.id
     where f.pack=pk and not p.included and p.price_paise=49900 and p.status='requested' for update of f;
   if op='blocked' and job.paid is null then
     update rd_ops.shipments set blocked=true,payment_url=null where pack=pk;
     perform rd_ops.enqueue('Payment requires review',pk);
   elsif job.blocked or ref is null or ref !~ '^plink_[A-Za-z0-9]+$' or job.payment_link is not null and job.payment_link<>ref then
     raise exception 'Wrong reference';
   elsif op='bind' and job.payment_link is null and coalesce(args->>'url','') ~ '^https://(rzp[.]io|razorpay[.]com)/[a-zA-Z0-9/_-]+$' then
     update rd_ops.shipments set payment_link=ref,payment_url=args->>'url' where pack=pk;
   elsif op='paid' and job.payment_link=ref and pay ~ '^pay_[A-Za-z0-9]+$'
     and args->>'currency'='INR' and (args->>'amount')::int=49900 and (job.payment_id is null or job.payment_id=pay)
     and not exists(select 1 from public.payment_transactions where razorpay_payment_id=pay) then
     update rd_ops.shipments set payment_id=pay,paid=coalesce(paid,now()),payment_url=null where pack=pk;
     perform rd_ops.enqueue('Sticker payment confirmed',pk);
   else raise exception 'Invalid payment transition'; end if;
 elsif op='sample' then
   -- File metadata is project-wide. Cache the aggregate for an hour and never read object bodies.
   select files into file_total from rd_ops.samples where at>now()-interval '1 hour' and files is not null
     and at >= date_trunc('hour',now()) order by at desc limit 1;
   if file_total is null and to_regclass('storage.objects') is not null then
     begin
       execute 'select coalesce(sum((metadata->>''size'')::bigint),0) from storage.objects where metadata->>''size'' ~ ''^[0-9]+$''' into file_total;
     exception when insufficient_privilege or undefined_column or numeric_value_out_of_range then file_total:=null;
     end;
   end if;
   insert into rd_ops.samples(db_bytes,connected,site_ms,cpu,memory,files,disk)
     values(pg_database_size(current_database()),(select count(*) from pg_stat_activity where datname=current_database() and backend_type='client backend'),
      (args->>'ms')::int,(args->>'cpu')::numeric,(args->>'memory')::numeric,file_total,(args->>'disk')::numeric);
   delete from rd_ops.samples where at<now()-interval '30 days';
   if extract(hour from now() at time zone 'Asia/Kolkata')=9 then
     perform rd_ops.enqueue('Daily review',md5(today::text)::uuid);
   end if;
   if (args->>'ms')::int<0 or (args->>'disk')::numeric>=85 or (args->>'cpu')::numeric>90 then
     perform rd_ops.enqueue('System health warning',md5(floor(extract(epoch from now())/3600)::text)::uuid);
   end if;
 else raise exception 'Unsupported operation'; end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on all functions in schema rd_ops from public,anon,authenticated,service_role;
revoke all on function public.rd_admin_access(),public.rd_console(text,jsonb),
 public.rd_pack_access(uuid),public.rd_shop_support(uuid,text,jsonb),public.rd_tag_desk(uuid,text,jsonb),
 public.rd_ops_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rd_admin_access(),public.rd_console(text,jsonb),
 public.rd_pack_access(uuid),public.rd_shop_support(uuid,text,jsonb),public.rd_tag_desk(uuid,text,jsonb) to authenticated;
grant execute on function public.rd_ops_worker(text,jsonb) to service_role;
commit;
