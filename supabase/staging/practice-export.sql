-- Read-only rehearsal of the three seeded practice shops. Never export names, IDs,
-- contact details, auth records, free text, addresses, QR material or credentials.
with shops as (
  select id, right(slug,1)::int as shop from public.businesses
  where slug in ('rd-staging-practice-01-1','rd-staging-practice-01-2','rd-staging-practice-01-3')
), visits as (
  select b.shop, right(c.phone,2)::int as slot, v.service_date as visit, v.fee_charged as fee,
         s.interval_value as months, s.last_service_date as previous, s.next_due_date as due,
         r.due_date as reminder_date, r.status as reminder_state
  from shops b join public.customers c on c.business_id=b.id
    join public.assets a on a.business_id=b.id and a.customer_id=c.id
    join public.service_records v on v.business_id=b.id and v.customer_id=c.id and v.asset_id=a.id
    join public.service_schedules s on s.business_id=b.id and s.customer_id=c.id and s.asset_id=a.id
    join public.reminders r on r.business_id=b.id and r.customer_id=c.id and r.schedule_id=s.id
  where c.notes='SYNTHETIC. Do not contact.' and c.phone ~ '^0000000[1-3]0[1-6]$'
    and c.name like 'Demo · %' and a.serial_number like 'DEMO-%'
    and v.status='COMPLETED' and s.status='ACTIVE' and s.interval_unit='MONTHS'
), tickets as (
  select b.shop, t.state, t.category from shops b join rd_ops.tickets t on t.shop=b.id
), packs as (
  select b.shop,p.status from shops b join public.tag_packs p on p.business_id=b.id
  where p.included and p.price_paise=0
)
select (select jsonb_agg(v order by shop,slot) from visits v) visits,
       (select jsonb_agg(t order by shop,category,state) from tickets t) tickets,
       (select jsonb_agg(p order by shop,status) from packs p) packs
where (select count(*) from shops)=3 and (select count(*) from public.businesses)=3
  and (select count(*) from public.customers)=12
  and not exists(select from public.payment_transactions)
  and not exists(select from rd_ops.release_gate where welcome or refills)
  and exists(select from rd_ops.staging_monitor where enabled);
