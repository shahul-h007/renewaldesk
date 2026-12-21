import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { readdirSync, readFileSync } from 'node:fs';

export async function tagDatabase(beforePilot = false, staging = false) {
  const db = new PGlite({ extensions: { uuid_ossp } });
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth; create table auth.users (id uuid primary key,email text,raw_user_meta_data jsonb,
 last_sign_in_at timestamptz,email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);
 create table auth.identities(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id),
 provider text,identity_data jsonb);
 create table auth.sessions (id uuid primary key,user_id uuid not null,factor_id uuid,aal text,not_after timestamptz);
 create table auth.mfa_factors(id uuid primary key,user_id uuid not null,factor_type text,status text);
 create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('app.jwt',true),'')::jsonb $$;
 create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.actor',true)::uuid $$;
 grant usage on schema auth to authenticated;
 alter default privileges in schema public grant all on tables to service_role;`);
  if (staging) {
    if (beforePilot) throw Error('Staging requires the complete schema');
    const { statement } = await import('../scripts/empty-stage.mjs');
    await db.exec(statement);
    return db;
  }
  const dir = 'supabase/migrations/';
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && (!beforePilot || f < '20261218'))
    .sort();
  // Initial tables must precede the same-day membership policy fix.
  for (const name of [
    ...files.filter((f) => f.includes('initial_schema')),
    ...files.filter((f) => !f.includes('initial_schema')),
  ]) {
    try {
      await db.exec(readFileSync(dir + name, 'utf8'));
    } catch (err) {
      console.error(name);
      throw err;
    }
  }
  return db;
}
