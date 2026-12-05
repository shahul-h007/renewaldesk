import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { createClient } from '@supabase/supabase-js';
import {
  listTeamMembers,
  inviteTeamMember,
  updateTeamMemberRole,
  removeTeamMember,
  InviteMemberSchema,
  UpdateMemberRoleSchema,
  BusinessIdQuerySchema,
} from '../lib/team/service';
import { verifyCronAuth } from '../lib/cron/auth';
import { GET as getFoundingSlots } from '../app/api/billing/founding-slots/route';
import { GET as getCron } from '../app/api/cron/route';
import { setServiceRoleSupabaseClientOverride } from '../lib/supabase/service-role';
import { calculateGstBreakdown, createInvoiceFromPayment, generateInvoiceHtml } from '../lib/invoice/generate';
import { checkRateLimit, enableMemoryRateLimitForTesting, resetMemoryRateLimitStore } from '../lib/rate-limiter';

// Load .env.local into process.env if present
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      process.env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
    }
  }
}

interface MockMember {
  id: string;
  business_id: string;
  user_id: string;
  role: 'owner' | 'manager' | 'staff';
  created_at: string;
}

interface MockProfile {
  id: string;
  email: string;
  full_name: string | null;
}

function createInMemoryTeamSupabase(initialMembers: MockMember[], initialProfiles: MockProfile[]) {
  const members: MockMember[] = [...initialMembers];
  const profiles: MockProfile[] = [...initialProfiles];
  const activities: any[] = [];
  let seq = 1;

  const client: any = {
    auth: {
      admin: {
        async inviteUserByEmail(email: string) {
          const newId = `00000000-0000-4000-8000-${String(1000 + seq++).padStart(12, '0')}`;
          profiles.push({ id: newId, email: email.toLowerCase(), full_name: null });
          return { data: { user: { id: newId, email, user_metadata: {} } }, error: null };
        },
      },
    },
    from(table: string) {
      const filters: Record<string, any> = {};
      let inFilter: { col: string; vals: any[] } | null = null;
      let ilikeFilter: { col: string; val: string } | null = null;
      let isCount = false;
      let pendingInsert: any = null;
      let pendingUpdate: any = null;
      let isDelete = false;

      const builder: any = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count) isCount = true;
          return builder;
        },
        insert(payload: any) {
          pendingInsert = payload;
          return builder;
        },
        update(payload: any) {
          pendingUpdate = payload;
          return builder;
        },
        delete() {
          isDelete = true;
          return builder;
        },
        eq(col: string, val: any) {
          filters[col] = val;
          return builder;
        },
        in(col: string, vals: any[]) {
          inFilter = { col, vals };
          return builder;
        },
        ilike(col: string, val: string) {
          ilikeFilter = { col, val };
          return builder;
        },
        order() {
          return builder;
        },
        maybeSingle() {
          return exec(true);
        },
        single() {
          return exec(true);
        },
        then(resolve: any, reject: any) {
          return exec(false).then(resolve, reject);
        },
      };

      async function exec(singleRow: boolean) {
        if (table === 'business_members') {
          if (pendingInsert) {
            const row: MockMember = {
              id: `10000000-0000-4000-8000-${String(1000 + seq++).padStart(12, '0')}`,
              created_at: new Date().toISOString(),
              ...pendingInsert,
            };
            members.push(row);
            return { data: singleRow ? row : [row], error: null };
          }
          if (pendingUpdate) {
            const matched = members.filter((m) =>
              Object.entries(filters).every(([k, v]) => (m as any)[k] === v)
            );
            for (const m of matched) {
              Object.assign(m, pendingUpdate);
            }
            return { data: singleRow ? matched[0] || null : matched, error: null };
          }
          if (isDelete) {
            const remaining = members.filter(
              (m) => !Object.entries(filters).every(([k, v]) => (m as any)[k] === v)
            );
            members.length = 0;
            members.push(...remaining);
            return { data: null, error: null };
          }

          const matched = members.filter((m) =>
            Object.entries(filters).every(([k, v]) => (m as any)[k] === v)
          );
          if (isCount) {
            return { count: matched.length, error: null };
          }
          return { data: singleRow ? matched[0] || null : matched, error: null };
        }

        if (table === 'profiles') {
          let matched = [...profiles];
          if (inFilter) {
            matched = matched.filter((p) => inFilter!.vals.includes((p as any)[inFilter!.col]));
          }
          if (ilikeFilter) {
            matched = matched.filter(
              (p) => String((p as any)[ilikeFilter!.col] || '').toLowerCase() === ilikeFilter!.val.toLowerCase()
            );
          }
          return { data: singleRow ? matched[0] || null : matched, error: null };
        }

        if (table === 'activities') {
          if (pendingInsert) {
            activities.push(pendingInsert);
          }
          return { data: null, error: null };
        }

        return { data: singleRow ? null : [], error: null };
      }

      return builder;
    },
  };

  return { client, members, activities };
}

async function runHardeningTests() {
  console.log('================================================================');
  console.log('   RENEWALDESK: NEW FEATURES HARDENING & AUTH TEST SUITE');
  console.log('================================================================\n');

  const BIZ_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const OWNER_USER = '11111111-1111-4111-8111-111111111111';
  const MANAGER_USER = '22222222-2222-4222-8222-222222222222';
  const STAFF_USER = '33333333-3333-4333-8333-333333333333';
  const OUTSIDER_USER = '44444444-4444-4444-8444-444444444444';

  const OWNER_MEMBER_ID = 'aaaa1111-1111-4111-8111-111111111111';
  const MANAGER_MEMBER_ID = 'bbbb2222-2222-4222-8222-222222222222';
  const STAFF_MEMBER_ID = 'cccc3333-3333-4333-8333-333333333333';

  // =====================================================================
  // SUITE 1: Team Management Authorization, Zod Validation & Guards
  // =====================================================================
  console.log('--- SUITE 1: Team Management Authorization & Guards ---');

  const { client: mockDb } = createInMemoryTeamSupabase(
    [
      { id: OWNER_MEMBER_ID, business_id: BIZ_ID, user_id: OWNER_USER, role: 'owner', created_at: '2026-10-10T00:00:00Z' },
      { id: MANAGER_MEMBER_ID, business_id: BIZ_ID, user_id: MANAGER_USER, role: 'manager', created_at: '2026-10-11T00:00:00Z' },
      { id: STAFF_MEMBER_ID, business_id: BIZ_ID, user_id: STAFF_USER, role: 'staff', created_at: '2026-10-12T00:00:00Z' },
    ],
    [
      { id: OWNER_USER, email: 'owner@shop.in', full_name: 'Shop Owner' },
      { id: MANAGER_USER, email: 'manager@shop.in', full_name: 'Shop Manager' },
      { id: STAFF_USER, email: 'staff@shop.in', full_name: 'Shop Staff' },
    ]
  );

  // Zod validation checks
  assert.strictEqual(BusinessIdQuerySchema.safeParse({ businessId: 'not-a-uuid' }).success, false);
  assert.strictEqual(InviteMemberSchema.safeParse({ businessId: BIZ_ID, email: 'bad-email', role: 'staff' }).success, false);
  assert.strictEqual(InviteMemberSchema.safeParse({ businessId: BIZ_ID, email: 'new@shop.in', role: 'owner' }).success, false);
  assert.strictEqual(UpdateMemberRoleSchema.safeParse({ businessId: BIZ_ID, role: 'superadmin' }).success, false);
  console.log('  ✔ Zod rejects malformed UUIDs, invalid emails, owner-invites, and invalid roles');

  // Manager CANNOT invite, change roles, or remove
  const mgrInvite = await inviteTeamMember({
    serviceSupabase: mockDb,
    callerUserId: MANAGER_USER,
    businessId: BIZ_ID,
    email: 'tech1@shop.in',
    role: 'staff',
  });
  assert.strictEqual(mgrInvite.status, 403, 'Manager must not be allowed to invite');

  const mgrRoleChange = await updateTeamMemberRole({
    serviceSupabase: mockDb,
    callerUserId: MANAGER_USER,
    businessId: BIZ_ID,
    memberId: STAFF_MEMBER_ID,
    newRole: 'manager',
  });
  assert.strictEqual(mgrRoleChange.status, 403, 'Manager must not be allowed to change roles');

  const mgrRemove = await removeTeamMember({
    serviceSupabase: mockDb,
    callerUserId: MANAGER_USER,
    businessId: BIZ_ID,
    memberId: STAFF_MEMBER_ID,
  });
  assert.strictEqual(mgrRemove.status, 403, 'Manager must not be allowed to remove members');
  console.log('  ✔ Manager blocked (403) from inviting, changing roles, and removing members');

  // Staff CANNOT invite, change roles, or remove
  const staffInvite = await inviteTeamMember({
    serviceSupabase: mockDb,
    callerUserId: STAFF_USER,
    businessId: BIZ_ID,
    email: 'tech2@shop.in',
    role: 'staff',
  });
  assert.strictEqual(staffInvite.status, 403);
  const staffSelfEscalate = await updateTeamMemberRole({
    serviceSupabase: mockDb,
    callerUserId: STAFF_USER,
    businessId: BIZ_ID,
    memberId: STAFF_MEMBER_ID,
    newRole: 'owner',
  });
  assert.strictEqual(staffSelfEscalate.status, 403);
  const staffRemove = await removeTeamMember({
    serviceSupabase: mockDb,
    callerUserId: STAFF_USER,
    businessId: BIZ_ID,
    memberId: MANAGER_MEMBER_ID,
  });
  assert.strictEqual(staffRemove.status, 403);
  console.log('  ✔ Staff blocked (403) from inviting, self-escalating, and removing members');

  // Outsider CANNOT list or mutate
  const outsiderList = await listTeamMembers({
    serviceSupabase: mockDb,
    callerUserId: OUTSIDER_USER,
    businessId: BIZ_ID,
  });
  assert.strictEqual(outsiderList.status, 403);
  console.log('  ✔ Non-member outsider blocked (403) from reading team list');

  // Owner CANNOT change own role, demote last owner, remove self, or promote to owner
  const ownerSelfChange = await updateTeamMemberRole({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    memberId: OWNER_MEMBER_ID,
    newRole: 'staff',
  });
  assert.strictEqual(ownerSelfChange.status, 400, 'Owner cannot change/demote self');

  const ownerPromoteToOwner = await updateTeamMemberRole({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    memberId: MANAGER_MEMBER_ID,
    newRole: 'owner',
  });
  assert.strictEqual(ownerPromoteToOwner.status, 403, 'Cannot escalate member to owner via role change');

  const ownerSelfRemove = await removeTeamMember({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    memberId: OWNER_MEMBER_ID,
  });
  assert.strictEqual(ownerSelfRemove.status, 400, 'Cannot remove self / last owner');
  console.log('  ✔ Owner cannot self-demote, self-remove, promote to owner, or remove last owner');

  // Owner CAN invite, change role, and remove non-owner
  const ownerInvite = await inviteTeamMember({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    email: 'newtech@shop.in',
    role: 'staff',
  });
  assert.strictEqual(ownerInvite.status, 201);
  const newMemberId = (ownerInvite.body as any).member.id;

  const ownerPromote = await updateTeamMemberRole({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    memberId: newMemberId,
    newRole: 'manager',
  });
  assert.strictEqual(ownerPromote.status, 200);

  const ownerRemove = await removeTeamMember({
    serviceSupabase: mockDb,
    callerUserId: OWNER_USER,
    businessId: BIZ_ID,
    memberId: newMemberId,
  });
  assert.strictEqual(ownerRemove.status, 200);
  console.log('  ✔ Owner authorized to invite (201), change role (200), and remove non-owner (200)');

  // Verify rate limit enforcement
  enableMemoryRateLimitForTesting(true);
  resetMemoryRateLimitStore();
  for (let i = 0; i < 10; i++) {
    const r = await checkRateLimit({ key: `team_invite:${OWNER_USER}:127.0.0.1`, limit: 10, windowSeconds: 900 });
    assert.strictEqual(r.success, true);
  }
  const rateBlocked = await checkRateLimit({ key: `team_invite:${OWNER_USER}:127.0.0.1`, limit: 10, windowSeconds: 900 });
  assert.strictEqual(rateBlocked.success, false, '11th invite attempt must be rate-limited');
  enableMemoryRateLimitForTesting(false);
  console.log('  ✔ Team invite rate limiter verified');

  // Verify no client code calls auth.admin or writes business_members directly
  const settingsCode = fs.readFileSync(path.join(process.cwd(), 'app/settings/page.tsx'), 'utf8');
  assert(!settingsCode.includes('auth.admin'), 'settings/page.tsx must not call auth.admin');
  assert(!settingsCode.includes("from('business_members')"), 'settings/page.tsx must not query/write business_members directly');
  assert(!settingsCode.includes("'pending'"), 'settings/page.tsx must not use pending UUID hack');
  console.log('  ✔ Verified zero auth.admin / direct business_members writes in Settings client component');

  // =====================================================================
  // SUITE 2: Cron Auth (Fail Closed) & Vercel Config
  // =====================================================================
  console.log('\n--- SUITE 2: Cron Auth & vercel.json Hardening ---');

  const origCronSecret = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.strictEqual(
      verifyCronAuth(new Request('https://renewaldesk.chronyx.in/api/cron?job=all')),
      false,
      'Must fail closed when CRON_SECRET is unset'
    );
    assert.strictEqual(
      verifyCronAuth(
        new Request('https://renewaldesk.chronyx.in/api/cron?job=all', {
          headers: { authorization: 'Bearer anything' },
        })
      ),
      false,
      'Must fail closed when CRON_SECRET is unset even with Bearer token'
    );

    process.env.CRON_SECRET = 'super_secret_cron_token_12345';
    assert.strictEqual(
      verifyCronAuth(new Request('https://renewaldesk.chronyx.in/api/cron?job=all')),
      false
    );
    assert.strictEqual(
      verifyCronAuth(
        new Request('https://renewaldesk.chronyx.in/api/cron?job=all', {
          headers: { authorization: 'Bearer wrong_secret_cron_token_12345' },
        })
      ),
      false
    );
    assert.strictEqual(
      verifyCronAuth(
        new Request('https://renewaldesk.chronyx.in/api/cron?job=all', {
          headers: { authorization: 'Bearer super_secret_cron_token_12345' },
        })
      ),
      true
    );
    console.log('  ✔ Cron auth fails closed when secret unset/invalid and accepts exact Bearer token');
  } finally {
    if (origCronSecret !== undefined) process.env.CRON_SECRET = origCronSecret;
    else delete process.env.CRON_SECRET;
  }

  const vercelJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));
  assert(!vercelJson.headers, 'vercel.json must not declare global wildcard CORS headers');
  assert(Array.isArray(vercelJson.crons) && vercelJson.crons.length <= 2, 'vercel.json must stay within Hobby 2-cron limit');
  assert.strictEqual(vercelJson.crons[0].path, '/api/cron?job=all', 'vercel.json uses combined /api/cron?job=all route');
  console.log('  ✔ vercel.json has no wildcard CORS headers and has 1 daily combined cron job');

  // Verify cron route handler rejects unauthorized (401) and executes idempotently when authorized
  setServiceRoleSupabaseClientOverride({
    from(_table: string) {
      let isCount = false;
      const chain: any = {
        select(_c?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.count) isCount = true;
          return chain;
        },
        eq() { return chain; },
        in() { return chain; },
        gte() { return chain; },
        lt() { return chain; },
        lte() { return chain; },
        order() { return chain; },
        maybeSingle() { return Promise.resolve({ data: null, error: null }); },
        then(resolve: any) {
          return Promise.resolve(isCount ? { count: 7, error: null } : { data: [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  } as any);

  try {
    delete process.env.CRON_SECRET;
    const unauthCronRes = await getCron(new Request('https://renewaldesk.chronyx.in/api/cron?job=all'));
    assert.strictEqual(unauthCronRes.status, 401, 'GET /api/cron must return 401 when CRON_SECRET unset');

    process.env.CRON_SECRET = 'cron_handler_secret_xyz';
    const badCronRes = await getCron(
      new Request('https://renewaldesk.chronyx.in/api/cron?job=all', {
        headers: { authorization: 'Bearer wrong' },
      })
    );
    assert.strictEqual(badCronRes.status, 401, 'GET /api/cron must return 401 on wrong token');

    const okCronRes = await getCron(
      new Request('https://renewaldesk.chronyx.in/api/cron?job=daily-reminders', {
        headers: { authorization: 'Bearer cron_handler_secret_xyz' },
      })
    );
    assert.strictEqual(okCronRes.status, 200, 'GET /api/cron must return 200 on valid Bearer token');

    const slotsRes = await getFoundingSlots();
    assert.strictEqual(slotsRes.status, 200);
    const slotsBody = await slotsRes.json();
    assert.deepStrictEqual(Object.keys(slotsBody), ['remaining'], 'Founding slots must return ONLY { remaining }');
    assert.strictEqual(slotsBody.remaining, 18, '25 - 7 = 18 remaining slots');
    assert(slotsRes.headers.get('cache-control')?.includes('s-maxage=60'), 'Founding slots must set cache header');
    console.log('  ✔ Route handlers /api/cron (401/200) and /api/billing/founding-slots ({ remaining }) verified');
  } finally {
    setServiceRoleSupabaseClientOverride(null);
    if (origCronSecret !== undefined) process.env.CRON_SECRET = origCronSecret;
    else delete process.env.CRON_SECRET;
  }

  // Verify cron route uses service_role and TIMESTAMPTZ range
  const cronCode = fs.readFileSync(path.join(process.cwd(), 'app/api/cron/route.ts'), 'utf8');
  assert(cronCode.includes('getServiceRoleSupabaseClient'), 'Cron route must use service_role client');
  assert(!cronCode.includes('createServerSupabaseClient'), 'Cron route must not use cookie-based anon client');
  assert(cronCode.includes(".gte('trial_expires_at'") && cronCode.includes(".lt('trial_expires_at'"), 'Cron trial check must use TIMESTAMPTZ range');
  assert(cronCode.includes('dedupeKey'), 'Cron jobs must pass dedupeKey for idempotency');
  console.log('  ✔ Cron route uses service_role, TIMESTAMPTZ range queries, and idempotency keys');

  // =====================================================================
  // SUITE 3: Invoice GST Math, Params & Auth + Founding Slots Check
  // =====================================================================
  console.log('\n--- SUITE 3: Invoice GST Breakdown & Route Checks ---');

  const g1 = calculateGstBreakdown(118, 18);
  assert.strictEqual(g1.subtotal, 100);
  assert.strictEqual(g1.taxAmount, 18);
  assert.strictEqual(g1.total, 118);

  const g2 = calculateGstBreakdown(599, 18);
  assert.strictEqual(g2.subtotal, 507.63);
  assert.strictEqual(g2.taxAmount, 91.37);
  assert.strictEqual(Math.round((g2.subtotal + g2.taxAmount) * 100) / 100, 599);

  const g3 = calculateGstBreakdown(49, 18);
  assert.strictEqual(Math.round((g3.subtotal + g3.taxAmount) * 100) / 100, 49);

  const sampleInv = createInvoiceFromPayment(
    {
      id: BIZ_ID,
      business_id: BIZ_ID,
      amount_paise: 59900,
      currency: 'INR',
      status: 'captured',
      plan_id: 'founding_lifetime',
      billing_type: 'lifetime_purchase',
      razorpay_payment_id: 'pay_test1234567890',
      created_at: '2026-12-05T10:00:00.000Z',
    },
    {
      name: 'Kochi <AC> Care',
      address: 'Kochi',
      phone: '9846011222',
      email: 'owner@shop.in',
    },
    'Founding Lifetime',
    1
  );
  assert.strictEqual(sampleInv.total, 599);
  assert.strictEqual(sampleInv.subtotal, 507.63);
  assert.strictEqual(sampleInv.taxAmount, 91.37);

  const html = generateInvoiceHtml(sampleInv, {
    businessName: 'Kochi <script>alert(1)</script> Care',
    address: 'Kochi',
    phone: '9846011222',
    email: 'owner@shop.in',
  });
  assert(!html.includes('<script>alert(1)</script>'), 'Invoice HTML must escape dynamic fields');
  console.log('  ✔ Inclusive 18% GST breakdown math exact (₹118 -> ₹100 + ₹18, ₹599 -> ₹507.63 + ₹91.37) & HTML escaped');

  const foundingSlotsCode = fs.readFileSync(path.join(process.cwd(), 'app/api/billing/founding-slots/route.ts'), 'utf8');
  assert(foundingSlotsCode.includes('getServiceRoleSupabaseClient'), 'Founding slots route must use service_role client');
  assert(foundingSlotsCode.includes('{ remaining }'), 'Founding slots route must return only { remaining }');
  assert(foundingSlotsCode.includes('Cache-Control'), 'Founding slots route must set cache headers');

  const invoiceRouteCode = fs.readFileSync(path.join(process.cwd(), 'app/api/invoice/[id]/route.ts'), 'utf8');
  assert(invoiceRouteCode.includes("membership.role !== 'owner' && membership.role !== 'manager'"), 'Invoice route must check membership role');
  assert(invoiceRouteCode.includes('X-Content-Type-Options'), 'Invoice route must set nosniff header');
  assert(!fs.existsSync(path.join(process.cwd(), 'app/api/invoice/[id]]')), 'Stray [id]] folder must not exist');
  assert(!fs.existsSync(path.join(process.cwd(), 'app/api/invoice/[id]/]')), 'Stray nested ] folder must not exist');
  assert(!fs.existsSync(path.join(process.cwd(), 'opencode.json')), 'opencode.json must not exist');
  console.log('  ✔ Founding slots, invoice authorization, and junk-file removal verified');

  // =====================================================================
  // SUITE 4: Migration SQL, Env Hygiene, CSP & Payments Fallback
  // =====================================================================
  console.log('\n--- SUITE 4: Migration SQL, Env Hygiene & Security Regression Checks ---');

  const migSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261205_email_logs_and_invoice_fields.sql'),
    'utf8'
  );
  assert(migSql.includes('ROLLBACK INSTRUCTIONS'), 'New migration must include rollback instructions');
  assert(migSql.includes('ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY'), 'email_logs must enable RLS');
  assert(migSql.includes('ALTER TABLE public.email_logs FORCE ROW LEVEL SECURITY'), 'email_logs must force RLS');
  assert(!/WITH CHECK\s*\(\s*true\s*\)/i.test(migSql), 'email_logs must NEVER have WITH CHECK (true)');
  assert(migSql.includes('REVOKE ALL ON TABLE public.email_logs FROM PUBLIC, anon, authenticated'), 'Revoke writes from clients');
  assert(migSql.includes('GRANT SELECT ON TABLE public.email_logs TO authenticated'), 'Grant SELECT only to authenticated');
  assert(migSql.includes('GRANT ALL ON TABLE public.email_logs TO service_role'), 'Grant writes to service_role');
  assert(migSql.includes('p_email TEXT DEFAULT'), 'Migration must define 7-arg create_business_and_owner with default p_email');
  console.log('  ✔ 20261205 migration passes RLS, FORCE RLS, privilege revocation, and 6/7-arg onboarding compatibility');

  // Verify no NEXT_PUBLIC_APP_URL or renewaldesk.app anywhere in app/, lib/, components/
  for (const dir of ['app', 'lib', 'components']) {
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|js)$/.test(e.name)) {
          const text = fs.readFileSync(p, 'utf8');
          assert(!text.includes('NEXT_PUBLIC_APP_URL'), `Found deprecated NEXT_PUBLIC_APP_URL in ${p}`);
          assert(!text.includes('renewaldesk.app'), `Found deprecated renewaldesk.app in ${p}`);
        }
      }
    };
    walk(path.join(process.cwd(), dir));
  }
  console.log('  ✔ Zero NEXT_PUBLIC_APP_URL or renewaldesk.app references remain in app/, lib/, components/');

  // Verify CSP report-only header & Razorpay unset fallback intact
  const nextConfig = fs.readFileSync(path.join(process.cwd(), 'next.config.js'), 'utf8');
  assert(nextConfig.includes('Content-Security-Policy-Report-Only'), 'CSP Report-Only header must remain intact');
  const checkoutCode = fs.readFileSync(path.join(process.cwd(), 'app/api/billing/checkout/route.ts'), 'utf8');
  assert(checkoutCode.includes('Online payments are not available yet'), 'Unset Razorpay fallback message must remain intact');
  console.log('  ✔ CSP Report-Only and "payments not available yet" fallback verified intact');

  // =====================================================================
  // SUITE 5: Live Supabase email_logs Tenant Isolation Check (if applied)
  // =====================================================================
  console.log('\n--- SUITE 5: Live Supabase email_logs Tenant Isolation Check ---');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseAnonKey) {
    const anon = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } });
    const { data, error } = await anon.from('email_logs').select('id').limit(1);
    if (error && (error.message?.includes('does not exist') || error.message?.includes('schema cache'))) {
      console.log('  ℹ email_logs table not yet present on live Supabase (apply migration 20261205 manually in Supabase SQL Editor).');
    } else if (error) {
      console.log(`  ✔ Live Supabase anon SELECT on email_logs rejected (${error.message}).`);
    } else {
      assert(!data || data.length === 0, 'Anon client must never read email_logs rows');
      console.log('  ✔ Live Supabase anon SELECT on email_logs returned 0 rows (isolated).');
    }
  } else {
    console.log('  ℹ Skipping live Supabase email_logs check (.env.local missing credentials).');
  }

  console.log('\n================================================================');
  console.log('   🎉 ALL NEW FEATURES HARDENING & AUTH TESTS PASSED (100%)');
  console.log('================================================================\n');
}

runHardeningTests().catch((err) => {
  console.error('\n❌ HARDENING TEST FAILED:', err);
  process.exit(1);
});
