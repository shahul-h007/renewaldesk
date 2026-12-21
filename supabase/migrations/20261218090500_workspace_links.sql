-- Additional relationship checks for new customer, service and follow-up writes.
-- No destructive changes. Do not validate old rows on a busy database during rollout.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';
-- These keys include the existing primary key, so they cannot collapse records.
create unique index rd_customer_workspace on public.customers(business_id,id);
create unique index rd_asset_workspace on public.assets(business_id,customer_id,id);
create unique index rd_schedule_workspace on public.service_schedules(business_id,customer_id,id);
create unique index rd_type_workspace on public.service_types(business_id,id);

-- Keep existing deletion semantics. PostgreSQL checks the composite links after the original
-- cascading and SET NULL actions complete. NOT VALID still checks new and changed links.
alter table public.assets add constraint rd_asset_customer foreign key (business_id,customer_id)
 references public.customers(business_id,id) deferrable initially deferred not valid;
alter table public.activities add constraint rd_activity_customer foreign key (business_id,customer_id)
 references public.customers(business_id,id) deferrable initially deferred not valid;
alter table public.service_records
 add constraint rd_record_customer foreign key (business_id,customer_id) references public.customers(business_id,id) deferrable initially deferred not valid,
 add constraint rd_record_asset foreign key (business_id,customer_id,asset_id) references public.assets(business_id,customer_id,id) deferrable initially deferred not valid,
 add constraint rd_record_type foreign key (business_id,service_type_id) references public.service_types(business_id,id) deferrable initially deferred not valid;
alter table public.service_schedules
 add constraint rd_schedule_customer foreign key (business_id,customer_id) references public.customers(business_id,id) deferrable initially deferred not valid,
 add constraint rd_schedule_asset foreign key (business_id,customer_id,asset_id) references public.assets(business_id,customer_id,id) deferrable initially deferred not valid,
 add constraint rd_schedule_type foreign key (business_id,service_type_id) references public.service_types(business_id,id) deferrable initially deferred not valid;
alter table public.reminders
 add constraint rd_reminder_customer foreign key (business_id,customer_id) references public.customers(business_id,id) deferrable initially deferred not valid,
 add constraint rd_reminder_schedule foreign key (business_id,customer_id,schedule_id) references public.service_schedules(business_id,customer_id,id) deferrable initially deferred not valid;
commit;
