import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { readdirSync, readFileSync } from 'node:fs';

export async function tagDatabase() {
  const db = new PGlite({ extensions: { uuid_ossp } });
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth; create table auth.users (id uuid primary key,email text,raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.actor',true)::uuid $$;
 grant usage on schema auth to authenticated;
 alter default privileges in schema public grant all on tables to service_role;`);
  const dir = 'supabase/migrations/';
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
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
