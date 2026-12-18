import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { tagDatabase } from './tag-db';
import { setWebhookSupabaseClientOverride } from '../lib/billing/webhook-client';
import { POST } from '../app/api/billing/webhook/route';

// Run the HTTP handler against real migrated routines using local fixtures only.
async function run() {
  const db = await tagDatabase();
  const key = randomUUID();
  process.env.RAZORPAY_WEBHOOK_SECRET = key;
  const shop = randomUUID(),
    other = randomUUID();
  const start = Math.floor(Date.now() / 1000);
  const call = (id: string, businessId: string, annual: boolean, payment: string) => {
    const payload = JSON.stringify({
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: annual ? 'sub_annual' : 'sub_month',
            plan_id: annual ? 'provider_y' : 'provider_m',
            current_start: start,
            current_end: start + 86400 * (annual ? 365 : 31),
            notes: { businessId, planId: annual ? 'business_v2_annual' : 'business_v2_monthly' },
          },
        },
        payment: {
          entity: { id: payment, amount: annual ? 299000 : 29900, status: 'captured', currency: 'INR' },
        },
      },
    });
    return POST(
      new Request('https://local.invalid/api/billing/webhook', {
        method: 'POST',
        body: payload,
        headers: {
          'x-razorpay-event-id': id,
          'x-razorpay-signature': createHmac('sha256', key).update(payload).digest('hex'),
        },
      }),
    );
  };
  try {
    await db.exec(`insert into businesses(id,name) values ('${shop}','Monthly'),('${other}','Annual');
    insert into business_checkouts(business_id,plan_id,provider_plan,subscription_id)
    values ('${shop}','business_v2_monthly','provider_m','sub_month'),('${other}','business_v2_annual','provider_y','sub_annual');
    set role service_role;`);
    setWebhookSupabaseClientOverride({
      async rpc(name: string, args: Record<string, unknown>) {
        if (name === 'claim_webhook_event') {
          const res = await db.query('select * from claim_webhook_event($1,$2,$3,$4)', [
            args.p_event_id,
            args.p_event_type,
            JSON.stringify(args.p_payload),
            args.p_stale_seconds,
          ]);
          return { data: res.rows, error: null };
        }
        assert.equal(name, 'rd_apply_business_charge');
        await db.query('select rd_apply_business_charge($1,$2,$3,$4,$5,$6,$7,$8)', [
          args.b,
          args.plan,
          args.provider,
          args.sub,
          args.payment,
          args.amount,
          args.starts,
          args.ends,
        ]);
        return { data: null, error: null };
      },
      from(table: string) {
        assert.equal(table, 'webhook_events');
        return {
          update: ({ status }: { status: string }) => ({
            eq: async (_: string, id: string) => {
              await db.query('update webhook_events set status=$1 where event_id=$2', [status, id]);
              return { error: null };
            },
          }),
          upsert: async ({ event_id }: { event_id: string }) => {
            await db.query("update webhook_events set status='failed' where event_id=$1", [event_id]);
            return { error: null };
          },
        };
      },
    });
    assert.equal((await call('evt_a', shop, false, 'pay_month')).status, 200);
    const replay = await call('evt_a', shop, false, 'pay_month');
    assert.equal((await replay.json()).status, 'already_processed');
    assert.equal((await call('evt_b', other, true, 'pay_year')).status, 200);
    assert.equal((await call('evt_c', shop, true, 'pay_wrong_shop')).status, 500);
    assert.equal((await call('evt_d', other, true, 'pay_year')).status, 200);
    const rows = await db.query(`select billing_type, max_active_customers,
      extract(day from (current_period_end-current_period_start))::int as days
      from business_subscriptions order by days`);
    assert.deepEqual(rows.rows, [
      { billing_type: 'monthly_subscription', max_active_customers: 1000, days: 31 },
      { billing_type: 'annual_subscription', max_active_customers: 1000, days: 365 },
    ]);
    assert.equal((await db.query('select id from payment_transactions')).rows.length, 2);
    console.log(
      'Passed signed monthly and annual events, replay, cross-shop refusal and database periods.',
    );
  } finally {
    setWebhookSupabaseClientOverride(null);
    await db.close();
  }
}
run().catch((e) => {
  console.error(e.message, e.stack?.slice(0, 800));
  process.exitCode = 1;
});
