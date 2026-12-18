// Operator-only installer. Run explicitly after build, never in a request handler.
// The selector identifies one verified Google address and is not an authentication token.
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash, X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';

// Supabase public database CA from https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
// Add this issuer only for verified database endpoints on this connection.
const root = readFileSync(new URL('./supabase-prod-ca-2021.crt', import.meta.url), 'utf8');
const ca = new X509Certificate(root);
if (
  !ca.ca ||
  ca.fingerprint256.replaceAll(':', '') !==
    '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'
)
  throw new Error('Unexpected database CA');

const migrations = [
  '20261218090100_business_billing.sql',
  '20261218090200_smarttags.sql',
  '20261218090300_supervisor_access.sql',
].map((name) => {
  const raw = readFileSync(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
  if (raw.match(/^begin;/gim)?.length !== 1 || raw.match(/^commit;/gim)?.length !== 1)
    throw new Error('Migration boundaries changed');
  return { name, body: raw.replace(/^(begin|commit);/gim, '').trim() };
});
const version = createHash('sha256')
  .update(migrations.map((m) => m.body).join('\n'))
  .digest('hex');

export function connectionOptions(env) {
  const auth = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
  if (
    auth.protocol !== 'https:' ||
    !/^[a-z0-9]+\.supabase\.co$/.test(auth.hostname) ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  )
    throw new Error('Project configuration missing');
  const ref = auth.hostname.split('.')[0];
  const options = new Set();
  for (const source of [env.POSTGRES_URL_NON_POOLING, env.POSTGRES_URL, env.POSTGRES_PRISMA_URL]) {
    if (!source) continue;
    const url = new URL(source);
    const server = url.hostname === 'db.' + ref + '.supabase.co';
    const pool =
      url.hostname.endsWith('.pooler.supabase.com') &&
      decodeURIComponent(url.username) === 'postgres.' + ref;
    if (!/^postgres(ql)?:$/.test(url.protocol) || !(pool || server) || !url.password) continue;
    url.search = '';
    url.hash = '';
    options.add(url.href);
  }
  if (!options.size) throw new Error('No matched project database');
  return [...options].sort(
    (a, b) =>
      Number(!a.includes('.pooler.supabase.com:5432/')) - Number(!b.includes('.pooler.supabase.com:5432/')),
  );
}

const verified = `select u.id from auth.users u join auth.identities i on i.user_id=u.id
 where u.email_confirmed_at is not null and u.deleted_at is null
   and (u.banned_until is null or u.banned_until<=now())
   and i.provider='google' and lower(i.identity_data->>'email')=lower(u.email)
   and i.identity_data->>'email_verified'='true'
   and encode(sha256(convert_to(lower(u.email),'UTF8')),'hex')=$1`;

// run() executes only within a single operator transaction. Every variable is bound.
export async function install(run, selector, mark = () => {}) {
  if (!/^[a-f0-9]{64}$/.test(selector)) throw new Error('Invalid operator selector');
  mark('preflight');
  await run(
    "set local lock_timeout='4s';set local statement_timeout='30s';set local search_path=pg_catalog,public,pg_temp;",
  );
  await run("select pg_advisory_xact_lock(hashtext('renewaldesk-supervisor-20261218'))");
  const [state] = await run(`select
    to_regnamespace('rd_supervisor') is not null as pilot,
    to_regclass('public.smart_tags') is not null as tags,
    to_regclass('public.business_checkouts') is not null as sales,
    to_regclass('rd_supervisor.installs') is not null as installed,
    to_regprocedure('public.create_business_and_owner(text,text,text,text,text,text)') is not null as onboarding,
    to_regprocedure('public.start_free_trial(uuid)') is not null as trial,
    to_regprocedure('public.check_customer_capacity(uuid,integer)') is not null as capacity`);
  if (!state.onboarding || !state.trial || !state.capacity) {
    mark('base-schema-missing');
    throw new Error('Existing schema required');
  }
  mark('identity');
  const matches = await run(verified, [selector]);
  if (matches.length !== 1) {
    mark('verified-identity-not-unique');
    throw new Error('Verified Google identity required');
  }
  const { id } = matches[0];
  if (state.installed) {
    mark('check-existing');
    const check = await run('select 1 from rd_supervisor.installs where hash=$1', [version]);
    if (check.length !== 1) throw new Error('Release differs');
  } else {
    if (state.pilot || state.sales || state.tags) {
      mark('existing-schemas');
      throw new Error('Existing setup requires review');
    }
    for (const migration of migrations) {
      mark(migration.name.slice(0, 14));
      await run(migration.body);
    }
    await run(
      'create table rd_supervisor.installs (hash text primary key, applied_at timestamptz not null default now()); revoke all on rd_supervisor.installs from public,anon,authenticated,service_role;',
    );
    await run('insert into rd_supervisor.installs(hash) values($1)', [version]);
  }
  mark('approval');
  if (!state.installed) {
    await run('select rd_supervisor.authorize_google(email) from auth.users where id=$1', [id]);
  }
  mark('verify');
  const [ok] = await run(
    `select
    (select count(*)=1 from rd_supervisor.grants where revoked_at is null)
    and exists(select 1 from rd_supervisor.grants g join rd_supervisor.verified_google v using(user_id,identity_id)
      where g.user_id=$1 and g.revoked_at is null)
    and not has_function_privilege('anon','public.rd_start_supervisor_test()','EXECUTE')
    and not has_function_privilege('authenticated','rd_supervisor.authorize_google(text)','EXECUTE')
    and not has_function_privilege('authenticated','rd_supervisor.rd_tag_desk(uuid,text,jsonb)','EXECUTE')
    and has_function_privilege('authenticated','public.rd_supervisor_status()','EXECUTE')
    and has_function_privilege('authenticated','public.rd_start_supervisor_test()','EXECUTE')
    and not has_function_privilege('authenticated','public.rd_tag_portal(text,jsonb)','EXECUTE')
    and has_function_privilege('service_role','public.rd_tag_portal(text,jsonb)','EXECUTE')
    as valid`,
    [id],
  );
  if (!ok?.valid) throw new Error('Incorrect release permissions');
  await run("notify pgrst, 'reload schema'");
  return state.installed ? 'verified' : 'installed';
}

async function main() {
  const [mode, selector] = process.argv.slice(2);
  if (mode !== '--apply' || !/^[a-f0-9]{64}$/.test(selector || ''))
    throw new Error('Supply --apply and one SHA-256 address selector');
  let db,
    stage = 'project';
  try {
    const urls = connectionOptions(process.env);
    stage = 'connect';
    for (const uri of urls) {
      const client = postgres(uri, {
        max: 1,
        ssl: {
          ca: [...rootCertificates, root],
          servername: new URL(uri).hostname,
          rejectUnauthorized: true,
        },
        prepare: false,
        connect_timeout: 8,
        onnotice: () => {},
        connection: { application_name: 'renewaldesk-supervisor-release' },
      });
      try {
        await client`select 1`;
        db = client;
        break;
      } catch (e) {
        await client.end({ timeout: 1 });
        const endpoint = new URL(uri).hostname.endsWith('.pooler.supabase.com') ? 'pooler' : 'direct';
        const reason =
          typeof e?.code === 'string' && /^[A-Z0-9_]{4,48}$/.test(e.code) ? e.code : 'unavailable';
        console.error('Database connection rejected (' + endpoint + ', ' + reason + ').');
        if (e?.code === '28P01') throw e;
      }
    }
    if (!db) throw new Error('No verified TLS connection');
    const result = await db.begin((tx) =>
      install(
        (query, params = []) => (params.length ? tx.unsafe(query, params) : tx.unsafe(query).simple()),
        selector,
        (step) => {
          stage = step;
        },
      ),
    );
    console.log(
      'Supervisor release ' + result + '. One verified Google identity authorized. Billing unchanged.',
    );
  } catch (e) {
    // Never log a connection URL, a query, parameters, email or identity ID.
    const code = typeof e?.code === 'string' && /^[0-9A-Z_]{4,32}$/.test(e.code) ? e.code : 'unavailable';
    console.error(
      'Supervisor release failed at ' + stage + ' (' + code + '). Review the target before retrying.',
    );
    process.exitCode = 1;
  } finally {
    if (db) await db.end({ timeout: 2 });
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
