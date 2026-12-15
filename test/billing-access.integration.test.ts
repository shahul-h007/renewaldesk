import fs from 'node:fs';
import { parseEnv } from 'node:util';
import assert from 'node:assert';
import { createClient } from '@supabase/supabase-js';

assert(process.env.RD_TEST_WORKSPACE === 'disposable', 'Use a disposable test project.');
assert(fs.existsSync('.env.local'), 'Configure the disposable test project in .env.local.');
const {
  NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseAnonKey,
} = parseEnv(fs.readFileSync('.env.local', 'utf8'));

async function checkBillingAccess() {
  assert(supabaseUrl && supabaseAnonKey, 'Supply test credentials for Supabase.');
  const anonClient = createClient(supabaseUrl, supabaseAnonKey);

  // 1. Direct write to business_subscriptions by anon/client should fail
  const { error: writeSubErr } = await anonClient
    .from('business_subscriptions')
    .insert({
      business_id: '00000000-0000-0000-0000-000000000000',
      plan_id: 'starter',
      status: 'active',
    });
  assert(
    writeSubErr?.code === '42501',
    'Direct client insert into business_subscriptions must be rejected by PostgreSQL RLS/permissions.'
  );
  console.log(`  ✔ Direct client insert into business_subscriptions rejected (${writeSubErr?.message || 'RLS denied'})`);

  // 2. Direct write to payment_transactions by anon/client should fail
  const { error: writeTxErr } = await anonClient
    .from('payment_transactions')
    .insert({
      business_id: '00000000-0000-0000-0000-000000000000',
      plan_id: 'starter',
      billing_type: 'monthly_subscription',
      amount_paise: 4900,
      status: 'captured',
    });
  assert(
    writeTxErr?.code === '42501',
    'Direct client insert into payment_transactions must be rejected by PostgreSQL RLS/permissions.'
  );
  console.log(`  ✔ Direct client insert into payment_transactions rejected (${writeTxErr?.message || 'RLS denied'})`);

  // 3. Calling claim_founding_lifetime_slot directly as client should fail
  const { error: rpcErr } = await anonClient.rpc('claim_founding_lifetime_slot', {
    p_business_id: '00000000-0000-0000-0000-000000000000',
    p_user_id: '00000000-0000-0000-0000-000000000000',
    p_order_id: 'order_local_permission_test',
    p_payment_id: 'pay_local_permission_test',
  });
  assert(
    rpcErr?.code === '42501',
    'Direct client call to claim_founding_lifetime_slot must be rejected.'
  );
  console.log(`  ✔ Direct client call to claim_founding_lifetime_slot rejected (${rpcErr?.message || 'Permission denied'})`);
}

checkBillingAccess().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
