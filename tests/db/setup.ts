import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

export const OWNER = '00000000-0000-0000-0000-000000000001';
export const STRANGER = '00000000-0000-0000-0000-000000000002';

// Phần tối thiểu mà Supabase có sẵn.
const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  insert into auth.users values ('${OWNER}'), ('${STRANGER}');
`;

async function buildTemplate() {
  const pg = new PGlite();
  await pg.exec(SUPABASE);
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await pg.exec(readFileSync(new URL(f, dir), 'utf8'));
  await pg.exec(`insert into private.owners values ('${OWNER}')`);
  return pg;
}
let template: Promise<PGlite> | undefined;

export async function freshDb() {
  const pg = (await (await (template ??= buildTemplate())).clone()) as PGlite;

  const as = async <T>(role: string, uid: string, fn: () => Promise<T>) => {
    await pg.exec(`set request.uid = '${uid}'; set role ${role}`);
    try { return await fn(); } finally { await pg.exec(`reset role; set request.uid = ''`); }
  };
  const one = async <T = any>(sql: string, params: unknown[] = []) =>
    Object.values((await pg.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0] as T;
  return {
    pg, one, as,
    owner: <T>(fn: () => Promise<T>) => as('authenticated', OWNER, fn),
    student: (name: string, aliases: string[] = []) =>
      one<string>('insert into students(full_name, aliases) values ($1,$2) returning id', [name, aliases]),
    campaign: (name: string, amount: number, start: string | null = null) =>
      one<string>('insert into campaigns(name, amount, start_date) values ($1,$2,$3) returning id', [name, amount, start]),
    ingest: (id: string, amount: number, desc: string, o: { date?: string; bank?: string; source?: string } = {}) =>
      one<{ status: string; id: string }>('select ingest_income($1,$2,$3,$4,$5,$6)',
        [o.source ?? 'email', id, o.bank ?? null, o.date ?? '2027-01-05', amount, desc]),
    save: (id: string | null, date: string, amount: number, desc: string, allocs: object[], force = false) =>
      one<{ status: string; id: string }>('select save_income($1,$2,$3,$4,$5,$6)',
        [id, date, amount, desc, JSON.stringify(allocs), force]),
    balance: async () => Number((await one<any>('select private.summary()')).balance),
  };
}
export type Db = Awaited<ReturnType<typeof freshDb>>;
