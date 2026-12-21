-- Keep a delivery attempt stable across worker retries, even if the dashboard changes.
-- These added fields never hold addresses, customer details, credentials or message bodies.
set local lock_timeout='3s';
alter table rd_ops.outbox
  add column if not exists first_claim_at timestamptz,
  add column if not exists frozen_counts jsonb,
  add column if not exists dismissed_at timestamptz;

create or replace function public.rd_claim_owner_notice()
returns jsonb language plpgsql security definer set search_path='' as $$
declare task rd_ops.outbox;
begin
  -- An acknowledged shipment needs no follow-up. Do not mark it as delivered email.
  update rd_ops.outbox o set dismissed_at=now(),due='infinity',lease=null,attempts=0
    where sent is null and dismissed_at is null and kind='Order still awaiting review'
      and not exists (select from rd_ops.shipments f where f.pack=o.ref and f.acknowledged is null);
  -- Retrying an ambiguous send beyond the provider's deduplication window risks a duplicate.
  -- Leave it visible for review, even after a bulk retry.
  update rd_ops.outbox set attempts=6,lease=null
   where sent is null and dismissed_at is null and attempts<6 and due<=now()
     and first_claim_at<=now()-interval '23 hours';
  select * into task from rd_ops.outbox
    where due<=now() and sent is null and dismissed_at is null and attempts<6
     and (first_claim_at is null or first_claim_at>now()-interval '23 hours')
    order by due,id limit 1 for update skip locked;
  if not found then return null; end if;
  if task.kind='Daily review' and task.frozen_counts is null then
    task.frozen_counts:=jsonb_build_object(
      'orders',(select count(*) from rd_ops.orders where status in ('requested','printed')),
      'tickets',(select count(*) from rd_ops.tickets where state='Open'));
  end if;
  update rd_ops.outbox set lease=gen_random_uuid(),attempts=attempts+1,
    first_claim_at=coalesce(first_claim_at,now()),frozen_counts=task.frozen_counts,
    due=now()+interval '2 minutes'*power(2,attempts) where id=task.id returning * into task;
  return jsonb_build_object('id',task.id,'lease',task.lease,'event',task.kind,
    'ref',left(task.ref::text,8),'counts',task.frozen_counts);
end $$;
revoke all on function public.rd_claim_owner_notice() from public,anon,authenticated;
grant execute on function public.rd_claim_owner_notice() to service_role;
