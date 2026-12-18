-- Additive. Historical plan IDs, customer limits and lifetime rights are unchanged.
begin;
alter table public.business_subscriptions drop constraint if exists business_subscriptions_billing_type_check;
alter table public.business_subscriptions add constraint business_subscriptions_billing_type_check
  check (billing_type in ('annual_subscription','monthly_subscription','free_trial','lifetime_purchase'));

-- One open mandate per workspace. Keep the binding after a charge for subsequent renewals.
create table public.business_checkouts (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  plan_id text not null check(plan_id in ('business_v2_monthly','business_v2_annual')),
  provider_plan text not null, subscription_id text unique,
  created_at timestamptz not null default now()
);
alter table public.business_checkouts enable row level security;
alter table public.business_checkouts force row level security;
revoke all on public.business_checkouts from public,anon,authenticated;
grant all on public.business_checkouts to service_role;

-- Called only for signature-verified subscription.charged events. Use provider dates.
create function public.rd_apply_business_charge(b uuid, plan text, provider text, sub text,
  payment text, amount integer, starts timestamptz, ends timestamptz)
returns void language plpgsql set search_path='' as $$
declare
 binding public.business_checkouts%rowtype;
 current_sub public.business_subscriptions%rowtype;
 kind text;
begin
 select * into binding from public.business_checkouts where business_id=b and plan_id=plan
   and subscription_id=sub and provider_plan=provider for update;
 if not found or payment is null or length(payment)<5 or starts is null or ends is null or ends<=starts
   or amount is distinct from (case when plan='business_v2_monthly' then 29900 else 299000 end)
   then raise exception 'Invalid checkout details'; end if;
 if exists(select 1 from public.payment_transactions where razorpay_payment_id=payment
    and business_id=b and plan_id=plan and razorpay_subscription_id=sub and status='captured')
    then return; end if;
 kind:=case when plan='business_v2_monthly' then 'monthly_subscription' else 'annual_subscription' end;
 perform 1 from public.businesses where id=b for update;
 select * into current_sub from public.business_subscriptions where business_id=b for update;
 if found and (current_sub.is_lifetime or (current_sub.billing_type<>'free_trial' and
   (current_sub.razorpay_subscription_id is distinct from sub or current_sub.status='cancelled')))
 then raise exception 'Existing subscription requires reconciliation'; end if;
 insert into public.payment_transactions(business_id,user_id,plan_id,billing_type,amount_paise,currency,status,razorpay_subscription_id,razorpay_payment_id)
 values (b,binding.user_id,plan,kind,amount,'INR','captured',sub,payment);
 -- Record delayed payments, but never move an active period backwards.
 if current_sub.razorpay_subscription_id=sub and current_sub.current_period_end>=ends then return; end if;
 insert into public.business_subscriptions(business_id,plan_id,billing_type,status,max_active_customers,
  razorpay_subscription_id,razorpay_payment_id,current_period_start,current_period_end,trial_status)
 values(b,plan,kind,'active',1000,sub,payment,starts,ends,'converted')
 on conflict (business_id) do update set plan_id=excluded.plan_id,billing_type=excluded.billing_type,
  status='active',max_active_customers=1000,razorpay_subscription_id=sub,razorpay_payment_id=payment,
  current_period_start=starts,current_period_end=ends,trial_status='converted',updated_at=now();
end $$;
revoke all on function public.rd_apply_business_charge(uuid,text,text,text,text,integer,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.rd_apply_business_charge(uuid,text,text,text,text,integer,timestamptz,timestamptz) to service_role;

-- Preserve the existing capacity function and its grants. Extend the paid-plan
-- predicate for annual subscriptions. Refuse incompatible local schema drift.
do $$
declare
 old_rule text := '''monthly_subscription'', ''lifetime_purchase''';
 new_rule text := '''monthly_subscription'', ''annual_subscription'', ''lifetime_purchase''';
 fn regprocedure;
 body text;
begin
 foreach fn in array array['public.check_customer_capacity(uuid,integer)'::regprocedure,
    'public.start_free_trial(uuid)'::regprocedure] loop
  body:=pg_get_functiondef(fn);
  if position(old_rule in body)=0 then raise exception 'Review legacy billing function % before migration',fn; end if;
  execute replace(body,old_rule,new_rule);
 end loop;
end $$;
commit;
