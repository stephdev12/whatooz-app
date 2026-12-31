import { PGlite } from '@electric-sql/pglite'
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import fs from 'node:fs'

const dir = new URL('../supabase/migrations/', import.meta.url)

/** A throwaway Postgres holding every migration, with the parts of Supabase they rely on. */
export async function openDatabase() {
  const db = new PGlite({ extensions: { uuid_ossp, pgcrypto } })
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
    create function auth.role() returns text language sql stable as $$select current_user::text$$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
    create publication supabase_realtime;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`)
  for (const file of fs.readdirSync(dir).sort()) {
    await db.exec(fs.readFileSync(new URL(file, dir), 'utf8')).catch((e) => {
      throw new Error(`${file}: ${e.message}`)
    })
  }
  return db
}
