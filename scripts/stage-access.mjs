// Produce one transaction for the isolated practice database. No network activity.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const patch = readFileSync(new URL('../supabase/staging/access-review.sql', import.meta.url), 'utf8');
const start = "set local statement_timeout='15s';";
if (!patch.includes(start) || !patch.endsWith('commit;\n')) throw Error('Check transaction boundaries');

// The source checks detect an unexpected migration baseline. This update never
// reads an account email, changes membership, or enables an outbound service.
const before = `
do $stage$
begin
  if to_regprocedure('rd_ops.collect_staging_health()') is null
     or not exists(select from rd_ops.staging_monitor where enabled)
     or not exists(select from rd_ops.release_gate where not refills and not welcome)
     or exists(select from rd_ops.release_gate where refills or welcome)
     or exists(select from rd_ops.outbox where sent is not null)
     or exists(select from public.payment_transactions)
     or (select count(*) from public.businesses)<>3
     or (select count(*) from public.businesses where slug like 'rd-staging-practice-01-%')<>3
     or exists(select from public.customers where notes is distinct from 'SYNTHETIC. Do not contact.')
     or has_schema_privilege('authenticated','rd_ops','USAGE')
     or has_schema_privilege('anon','rd_ops','USAGE')
     or exists(select from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity)
  then raise exception 'Expected the isolated practice environment'; end if;
  if (select count(*) from pg_proc where pronamespace='public'::regnamespace
      and prosecdef and proowner=(select oid from pg_roles where rolname=current_user)
      and (proname,md5(btrim(prosrc))) in (
        ('add_business_member','d540be4958b6c1c977e4c6509af11df2'),
        ('check_customer_capacity','d4bf60b68bcad8bde855d206995ba3f4'),
        ('rd_detach_transferred_asset','c46a540e66571f542f527e7f0d6fd780')))<>3
     or not has_table_privilege(current_user,'auth.users','SELECT')
     or not has_table_privilege(current_user,'auth.users','UPDATE')
     or to_regclass('public.rd_open_requests_by_asset') is not null
  then raise exception 'Review installed permission definitions'; end if;
end $stage$;`;
const after = `
do $verify$
begin
  if has_column_privilege('authenticated','public.profiles','email','UPDATE')
     or has_column_privilege('authenticated','public.profiles','id','UPDATE')
     or not has_column_privilege('authenticated','public.profiles','full_name','UPDATE')
     or not has_column_privilege('authenticated','public.profiles','avatar_url','UPDATE')
     or has_function_privilege('authenticated','public.rd_ops_worker(text,jsonb)','EXECUTE')
     or exists(select from pg_proc where pronamespace='public'::regnamespace and prosecdef
               and has_function_privilege('anon',oid,'EXECUTE'))
     or not exists(select from pg_trigger where tgrelid='public.assets'::regclass and tgname='rd_tag_transfer'
                   and tgfoid='public.rd_detach_transferred_asset()'::regprocedure and tgenabled='O')
     or (select count(*) from pg_policies where schemaname='public' and tablename='message_templates')<>4
     or exists(select from pg_policies where schemaname='public' and tablename='message_templates' and cmd='ALL')
     or to_regclass('public.rd_open_requests_by_asset') is null
  then raise exception 'Permission verification failed'; end if;
end $verify$;`;

export const statement = patch
  .replace(start, start + '\n' + before)
  .replace(/commit;\n$/, after + '\ncommit;\n');
if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(statement);
