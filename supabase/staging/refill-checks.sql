-- Offline rehearsal. Install only in a disposable database until gateway tests pass.
-- Preserve the original payment record. A refund stops fulfilment and opens a review.
set local lock_timeout='3s';
alter table rd_ops.shipments
  add column check_started timestamptz,
  add column check_lease uuid,
  add column checked_paid_at timestamptz;

create function public.rd_recheck_refill(op text,args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rows_json jsonb; job rd_ops.shipments; pack_id_arg uuid;
begin
  -- Re-read the switches after the provider lookup. The shop or operator may
  -- have paused orders since the scheduler selected this batch.
  if op='may_create' then
    return to_jsonb(exists(
      select 1 from rd_ops.shipments f
      join public.tag_packs p on p.id=f.pack and p.business_id=f.shop
      join rd_ops.pilot i on i.business_id=f.shop
      join rd_ops.release_gate g on g.singleton
      where f.pack=(args->>'pack')::uuid and g.refills and i.refills and i.expires_at>now()
        and public.rd_tag_paid(f.shop) and not p.included and p.price_paise=49900 and p.status='requested'
        and f.last_checked between now()-interval '90 seconds' and now()
        and not f.blocked and f.payment_link is null and f.payment_id is null
        and f.paid is null and f.shipped is null
    ));
  end if;
  if op='list' then
    with due as (
      select f.pack from rd_ops.shipments f join public.tag_packs p on p.id=f.pack and p.business_id=f.shop
      where not p.included and p.price_paise=49900 and p.status in ('requested','printed')
        and f.paid is not null and f.shipped is null and not f.blocked
        and (f.check_started is null or f.check_started<now()-interval '90 seconds')
        and coalesce(f.checked_paid_at,f.paid)<=now()-interval '4 minutes'
      order by f.check_started nulls first,f.paid,f.pack
      limit 12 for update of f skip locked
    ), claimed as (
      update rd_ops.shipments f set check_lease=gen_random_uuid(),check_started=now()
        from due where due.pack=f.pack
        returning f.pack,f.payment_link,f.payment_id,f.check_lease as lease
    ) select coalesce(jsonb_agg(c),'[]'::jsonb) into rows_json from claimed c;
    return rows_json;
  end if;
  if op is null or op not in ('confirmed','review') then raise exception 'Unsupported operation'; end if;
  pack_id_arg:=(args->>'pack')::uuid;
  select f.* into job from rd_ops.shipments f
    join public.tag_packs p on p.id=f.pack and p.business_id=f.shop
    where f.pack=pack_id_arg and f.check_lease=(args->>'lease')::uuid
      and f.check_started between now()-interval '90 seconds' and now()
      and f.paid is not null and f.shipped is null and not f.blocked
      and f.payment_link=args->>'payment_link' and f.payment_id=args->>'payment_id'
      and not p.included and p.price_paise=49900 and p.status in ('requested','printed')
    for update of f;
  if not found then raise exception 'Expired or mismatched verification'; end if;
  if op='confirmed' then
    update rd_ops.shipments set check_lease=null,checked_paid_at=now() where pack=pack_id_arg;
  else
    update rd_ops.shipments set check_lease=null,blocked=true,payment_url=null where pack=pack_id_arg;
    perform rd_ops.enqueue('Payment requires review',pack_id_arg);
  end if;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.rd_recheck_refill(text,jsonb) from public,anon,authenticated;
grant execute on function public.rd_recheck_refill(text,jsonb) to service_role;

-- Gate reprints too. Hold the order lock through the original transition.
alter function rd_ops.pack_action(text,jsonb,uuid,uuid) rename to pack_action_before_recheck;
create function rd_ops.pack_action(op text,args jsonb,pk uuid,biz uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item public.tag_packs; shipment rd_ops.shipments;
begin
  if op in ('print','printed','dispatch') then
    select * into strict item from public.tag_packs where id=pk and business_id=biz for update;
    if not item.included then
      select * into strict shipment from rd_ops.shipments where pack=pk and shop=biz for update;
      if shipment.paid is null or shipment.blocked or shipment.check_lease is not null or
         coalesce(shipment.checked_paid_at,shipment.paid) not between clock_timestamp()-interval '15 minutes' and clock_timestamp() then
        raise exception 'Payment needs a fresh verification';
      end if;
    end if;
  end if;
  return rd_ops.pack_action_before_recheck(op,args,pk,biz);
end $$;
revoke all on function rd_ops.pack_action(text,jsonb,uuid,uuid),
 rd_ops.pack_action_before_recheck(text,jsonb,uuid,uuid) from public,anon,authenticated,service_role;
