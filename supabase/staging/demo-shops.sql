-- Manually apply only to an empty private staging workspace with one verified operator.
-- No auth writes, payment events, notifications, release switches or external integrations.
do $fixtures$
declare
  marker constant text := 'rd-staging-practice-01';
  operator_id uuid;
  b uuid;
  c uuid;
  a uuid;
  t uuid;
  service uuid;
  sched uuid;
  pk uuid;
  opener uuid;
  i int;
  j int;
  kind text;
  item text;
  shop text;
  task text;
  months int;
  fee int;
  due date;
  visited date;
begin
  perform pg_advisory_xact_lock(hashtextextended(marker, 0));
  if to_regprocedure('rd_ops.collect_staging_health()') is null
    or exists (select 1 from rd_ops.release_gate where refills or welcome)
    or exists (select 1 from public.payment_transactions)
    or exists (select 1 from rd_ops.outbox where sent is not null) then
    raise exception 'Expected the private staging configuration';
  end if;
  if exists (select 1 from public.businesses where slug=marker||'-1') then
    if (select count(*) from public.businesses where slug like marker||'-%')<>3 then
      raise exception 'Inspect the existing demonstration data';
    end if;
    return;
  end if;
  if exists (select from public.businesses) or exists (select from public.customers) then
    raise exception 'Expected empty business tables';
  end if;
  select v.user_id into strict operator_id
  from rd_ops.owners o join rd_supervisor.verified_google v using(user_id,identity_id)
  join auth.mfa_factors f on f.id=o.factor_id and f.user_id=o.user_id
  where o.revoked_at is null and f.factor_type='totp' and f.status='verified';
  for i in 1..3 loop
    shop := (array['Demo · Kochi CoolCare','Demo · Palakkad Pure Water','Demo · Edappally Pest Care'])[i];
    kind := (array['Air Conditioning Maintenance','RO Water Purifier Service','Pest Control Services'])[i];
    item := (array['Split AC','Water purifier','Residential property'])[i];
    task := (array['AC cleaning','Filter replacement','Routine pest treatment'])[i];
    months := (array[6,6,3])[i];
    fee := (array[550,950,1200])[i];
    insert into public.businesses(name,slug,business_type,default_interval_months,created_at)
      values (shop,marker||'-'||i,kind,months,now()-make_interval(days=>(array[24,11,6])[i])) returning id into b;
    insert into public.business_subscriptions(business_id,plan_id,billing_type,status,max_active_customers,
      current_period_start,current_period_end,trial_status,trial_started_at,trial_expires_at)
    values(b,(array['business_v2_annual','business_v2_monthly','free_trial'])[i],
       (array['annual_subscription','monthly_subscription','free_trial'])[i],
       case when i=3 then 'trialing' else 'active' end,case when i=3 then 50 else 1000 end,
       now()-(array[interval '24 days',interval '11 days',interval '6 days'])[i],
       now()+(array[interval '341 days',interval '19 days',interval '8 days'])[i],
       case when i=3 then 'active' else 'converted' end,
       case when i=3 then now()-interval '6 days' end,case when i=3 then now()+interval '8 days' end);
    insert into public.service_types(business_id,name,interval_value,typical_fee) values (b,task,months,fee) returning id into service;
    for j in 1..(array[6,4,2])[i] loop
      due := (now() at time zone 'Asia/Kolkata')::date + (array[-3,0,2,6,14,32])[j];
      visited := (due-make_interval(months=>months))::date;
      insert into public.customers(business_id,name,phone,locality,notes,created_at)
        values (b,'Demo · '||(array['Asha','Farhan','Deepa','Jithin','Riya','Nikhil','Akhil','Fathima','Sana','Arun','Joseph','Neha'])[(array[0,6,10])[i]+j],
          '0000000'||i||lpad(j::text,2,'0'),(array['Kakkanad','Palakkad','Edappally'])[i],
          'SYNTHETIC. Do not contact.',visited) returning id into c;
      insert into public.assets(business_id,customer_id,asset_type,model,serial_number)
        values (b,c,item,'Demo model '||j,'DEMO-'||i||'-'||j) returning id into a;
      insert into public.service_records(business_id,customer_id,asset_id,service_type_id,service_name,service_date,fee_charged)
        values (b,c,a,service,task,visited,fee);
      insert into public.service_schedules(business_id,customer_id,asset_id,service_type_id,service_name,last_service_date,next_due_date,interval_value)
        values(b,c,a,service,task,visited,due,months) returning id into sched;
      insert into public.reminders(business_id,customer_id,schedule_id,due_date,status)
        values(b,c,sched,due,case when j=3 then 'BOOKED' else 'NOT_CONTACTED' end);
    end loop;
    if i=1 then
      -- Allow the existing operator to try the shop side of this fictional order only.
      insert into public.business_members(business_id,user_id,role) values (b,operator_id,'owner');
      insert into rd_ops.pilot(business_id,expires_at,refills) values (b,now()+interval '30 days',false);
      insert into public.tag_packs(business_id,included,price_paise) values(b,true,0) returning id into pk;
      insert into rd_ops.shipments(pack,shop,request_key,destination)
        values(pk,b,gen_random_uuid(),'DEMO ONLY - do not ship. Training counter, Kochi.');
    end if;
    if i<=2 then
      opener := gen_random_uuid();
      insert into rd_ops.tickets(shop,opener,category) values(b,opener,case when i=1 then 'Delivery' else 'SmartTag' end) returning id into t;
      insert into rd_ops.messages(ticket,actor,sender,body) values(t,opener,'Shop',
        case when i=1 then 'Demo request: How can I track my first pack of 50 stickers?'
        else 'Demo request: Can I use the next blank sticker for a new purifier?' end);
    end if;
  end loop;
  if (select count(*) from rd_ops.shops)<>3 or (select count(*) from public.customers)<>12
    or (select count(*) from rd_ops.orders where status='requested' and amount=0)<>1
    or exists(select 1 from public.payment_transactions)
    then raise exception 'Unexpected staging totals'; end if;
end
$fixtures$;
