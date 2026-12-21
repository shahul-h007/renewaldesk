import { randomUUID } from 'node:crypto';
import { tagDatabase } from './tag-db';
export async function fixture(staging = false) {
  const db = await tagDatabase(false, staging);
  const [owner, shopper, other, staff, a, b, c, session, factor, person, privatePerson] = Array.from(
    { length: 11 },
    () => randomUUID(),
  );
  await db.exec(`
 insert into auth.users(id,email,email_confirmed_at,last_sign_in_at) values
 ('${owner}','owner@example.invalid',now(),now()),('${shopper}','shop@example.invalid',now(),now()),
 ('${other}','other@example.invalid',now(),now()),('${staff}','staff@example.invalid',now(),null);
 insert into auth.identities(user_id,provider,identity_data) values ('${owner}','google','{"email":"owner@example.invalid","email_verified":true}');
 insert into auth.sessions(id,user_id,factor_id,aal) values ('${session}','${owner}','${factor}','aal2');
 insert into auth.mfa_factors(id,user_id,factor_type,status) values ('${factor}','${owner}','totp','verified');
 insert into rd_ops.owners(user_id,identity_id,factor_id) select user_id,identity_id,'${factor}' from rd_supervisor.verified_google where user_id='${owner}';
 insert into public.businesses(id,name) values('${a}','Aqua Care Kochi'),('${b}','Evergreen Cooling'),('${c}','Blue Coast Services');
 insert into public.business_members(business_id,user_id,role) values ('${a}','${shopper}','owner'),('${b}','${other}','owner'),('${a}','${staff}','staff');
 insert into public.business_subscriptions(business_id,plan_id,billing_type,status,max_active_customers,current_period_end)
 values ('${a}','business_v2_annual','annual_subscription','active',1000,now()+interval '1 year'),
 ('${b}','business_v2_monthly','monthly_subscription','active',1000,now()+interval '30 days');
 insert into public.business_subscriptions(business_id,plan_id,billing_type,status,trial_status,trial_expires_at)
 values ('${c}','free_trial','free_trial','trialing','active',now()+interval '6 days');
 update rd_ops.release_gate set welcome=true,refills=true;
 insert into rd_ops.pilot values('${a}',now()+interval '30 days',true);
 insert into public.customers(id,business_id,name,phone) values ('${person}','${a}','Example Person','9876500123'),('${privatePerson}','${b}','Out of scope','9898900987');`);
  async function scalar(s: string, ...params: unknown[]) {
    const out = await db.query(s, params);
    return Object.values(out.rows[0] as any)[0] as any;
  }
  // Switching simulated database roles never re-verifies a second factor.
  const verifiedAt = Math.floor(Date.now() / 1000) - 5;
  const actor = async (id: string, aal = 'aal2', age = 0) => {
    const jwt = JSON.stringify({
      aal,
      session_id: session,
      amr: [{ method: 'totp', timestamp: verifiedAt - age }],
    });
    await db.exec(`reset role;set role authenticated;set app.actor='${id}';set app.jwt='${jwt}';`);
  };
  const service = () => db.exec('reset role;set role service_role;');
  const manage = (op: string, args: object = {}) =>
    scalar('select public.rd_console($1,$2)', op, JSON.stringify(args));
  const shop = (id: string, op = 'list', args: object = {}) =>
    scalar('select public.rd_shop_support($1,$2,$3)', id, op, JSON.stringify(args));
  const tags = (id: string, op = 'list', args: object = {}) =>
    scalar('select public.rd_tag_desk($1,$2,$3)', id, op, JSON.stringify(args));
  const worker = (op: string, args: object = {}) =>
    scalar('select public.rd_ops_worker($1,$2)', op, JSON.stringify(args));
  return {
    db,
    actor,
    scalar,
    service,
    manage,
    shop,
    tags,
    worker,
    owner,
    shopper,
    other,
    staff,
    a,
    b,
    c,
    person,
    privatePerson,
    session,
    factor,
  };
}
