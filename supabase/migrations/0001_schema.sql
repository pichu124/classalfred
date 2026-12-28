-- Quỹ lớp: bảng và quyền truy cập.
-- Người chưa đăng nhập không có quyền trên bảng nào; phụ huynh đi qua Edge Function.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table private.setup_codes (
  code_hash text primary key,
  expires_at timestamptz not null,
  used_at timestamptz
);
create table private.submission_log (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  class_name text not null default 'Lớp 1C2',
  opening_balance bigint not null default 0,
  opening_date date not null default '2000-01-01',
  view_token text not null default replace(gen_random_uuid()::text, '-', '')
);
insert into public.settings default values;

create table public.students (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (btrim(full_name) <> ''),
  aliases text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  amount bigint not null check (amount > 0),
  start_date date,
  due_date date,
  is_open boolean not null default true,
  created_at timestamptz not null default now()
);

-- amount = 0 nghĩa là được miễn
create table public.campaign_overrides (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  amount bigint not null check (amount >= 0),
  primary key (campaign_id, student_id)
);

create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null,
  amount bigint not null check (amount > 0),
  description text not null default '',
  source text not null check (source in ('email', 'list', 'manual')),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'ignored')),
  is_auto boolean not null default false,
  suggested_student_ids uuid[] not null default '{}',
  duplicate_of uuid references public.incomes(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Mã email và mã ngân hàng đã gặp. Giữ lại cả khi khoản thu bị xóa để không nhập lại.
create table public.income_refs (
  kind text not null check (kind in ('email', 'bank', 'list')),
  value text not null,
  income_id uuid references public.incomes(id) on delete set null,
  primary key (kind, value)
);

create table public.allocations (
  id uuid primary key default gen_random_uuid(),
  income_id uuid not null references public.incomes(id) on delete cascade,
  student_id uuid references public.students(id) on delete restrict,
  campaign_id uuid references public.campaigns(id) on delete restrict,
  amount bigint not null check (amount > 0),
  label text not null default '',
  check ((student_id is null) = (campaign_id is null))
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  title text not null check (btrim(title) <> '' and length(title) <= 200),
  amount bigint not null check (amount > 0),
  note text not null default '' check (length(note) <= 1000),
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  submitted_by text check (length(submitted_by) <= 100),
  client_key uuid unique,
  created_at timestamptz not null default now()
);

create table public.expense_photos (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  path text not null unique,
  position int not null default 0
);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  found int not null default 0,
  inserted int not null default 0,
  unread int not null default 0,
  note text not null default ''
);

create index on public.allocations (income_id);
create index on public.allocations (student_id, campaign_id);
create index on public.allocations (campaign_id);
create index on public.campaign_overrides (student_id);
create index on public.incomes (amount, occurred_on);
create index on public.incomes (duplicate_of);
create index on public.income_refs (income_id);
create index on public.expense_photos (expense_id);

create function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.owners where user_id = auth.uid()) $$;
grant usage on schema private to authenticated;
revoke all on function private.is_owner() from public;
grant execute on function private.is_owner() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['settings','students','campaigns','campaign_overrides','incomes',
    'income_refs','allocations','expenses','expense_photos','sync_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy owner_all on public.%I for all to authenticated
      using ((select private.is_owner())) with check ((select private.is_owner()))', t);
  end loop;
end $$;
-- Khoản thu và phần chia chỉ được ghi qua hàm, để tổng luôn khớp.
grant insert, update, delete on public.students, public.campaigns, public.campaign_overrides,
  public.expenses, public.expense_photos to authenticated;
grant update (class_name, opening_balance, opening_date) on public.settings to authenticated;

alter table private.owners enable row level security;
alter table private.setup_codes enable row level security;
alter table private.submission_log enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg','image/png','image/webp']);
create policy owner_receipts on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and (select private.is_owner()))
  with check (bucket_id = 'receipts' and (select private.is_owner()));
