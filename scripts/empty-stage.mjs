// Staging only. Assemble an atomic, fresh-install script without accessing any remote service.
// The schema and the test-fixture auth tables must always remain separate.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
const migrations = readdirSync(dir)
  .filter((n) => n.endsWith('.sql'))
  .sort();
const first = migrations.find((name) => name.endsWith('_initial_schema.sql'));
if (!first || migrations.length !== 15) throw Error('Check the migration list before bootstrapping');
const ordered = [first, ...migrations.filter((n) => n !== first)];
export const statement = [
  `begin;
set local lock_timeout='3s';
do $guard$ begin
 if to_regclass('auth.users') is null or to_regclass('auth.sessions') is null or to_regclass('auth.mfa_factors') is null then
    raise exception 'Expected Supabase Auth'; end if;
 if exists(select from pg_catalog.pg_tables where schemaname='public') or exists(select from auth.users)
    or to_regnamespace('rd_ops') is not null or to_regnamespace('rd_supervisor') is not null then
    raise exception 'Expected an empty staging database'; end if;
end $guard$;`,
  ...ordered.map(
    (name) =>
      '-- ' +
      name +
      '\n' +
      readFileSync(dir + name, 'utf8')
        .replace(/^(?:begin|commit);[ \t]*$/gim, '')
        .replace(/^-- Target Database.*$/gim, ''),
  ),
  `-- Protect new projects regardless of the provider's default table grants.
do $privileges$ declare rel text; begin
 foreach rel in array array['profiles','businesses','business_members','customers','assets','service_types','service_records',
    'service_schedules','reminders','message_templates','activities','business_subscriptions','payment_transactions',
    'webhook_events','rate_limit_entries','tag_packs','smart_tags','tag_events','tag_contacts','tag_requests','tag_access','tag_invites','business_checkouts'] loop
   if not exists(select from pg_class where relnamespace='public'::regnamespace and relname=rel and relrowsecurity)
     then raise exception 'Missing row policies on %',rel; end if;
   execute format('revoke all on public.%I from public,anon,authenticated',rel);
   execute format('grant select, insert, update, delete on public.%I to service_role',rel);
 end loop;
end $privileges$;
grant usage on schema public to authenticated,service_role;
grant select on public.business_members,public.payment_transactions,public.business_subscriptions to authenticated;
grant select,update on public.profiles,public.businesses to authenticated;
grant select,insert on public.activities to authenticated;
grant select,insert,update on public.service_records to authenticated;
grant select,insert,update,delete on public.customers,public.assets,public.service_types,
    public.service_schedules,public.reminders,public.message_templates to authenticated;
-- Only newly provisioned, empty staging. Keep the trigger running under the database role.
do $$ begin
 if exists(select from auth.users) or exists(select from public.businesses) or
    exists(select from rd_ops.owners) then raise exception 'Review populated installation';end if;
end $$;
revoke execute on function public.handle_new_user() from public,anon,authenticated;
revoke execute on function public.is_business_member(uuid), public.is_business_owner_or_manager(uuid) from public,anon;
grant execute on function public.is_business_member(uuid), public.is_business_owner_or_manager(uuid) to authenticated;
alter table public.activities validate constraint rd_activity_customer;
alter table public.assets validate constraint rd_asset_customer;
alter table public.service_records validate constraint rd_record_asset, validate constraint rd_record_customer, validate constraint rd_record_type;
alter table public.reminders validate constraint rd_reminder_customer, validate constraint rd_reminder_schedule;
alter table public.service_schedules validate constraint rd_schedule_asset, validate constraint rd_schedule_customer,validate constraint rd_schedule_type;
do $post$ begin
 if exists(select from rd_ops.owners) or exists(select from public.customers)
    or exists(select from pg_proc where pronamespace='public'::regnamespace and prosecdef and has_function_privilege('anon',oid,'EXECUTE'))
    or exists(select from pg_constraint where connamespace='public'::regnamespace and conname like 'rd_%' and not convalidated)
    or exists(select from rd_ops.release_gate where refills or welcome)
    or has_function_privilege('anon','public.rd_console(text,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.rd_ops_worker(text,jsonb)','EXECUTE')
    or has_table_privilege('anon','public.customers','SELECT')
    or has_table_privilege('authenticated','public.smart_tags','SELECT')
    or has_table_privilege('authenticated','public.business_subscriptions','UPDATE')
 then raise exception 'Unexpected permissions or initial data'; end if;
end $post$;
commit;`,
].join('\n');
if (statement.match(/^(?:begin|commit);/gim)?.length !== 2) throw Error('Unexpected transaction boundary');
if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(statement);
