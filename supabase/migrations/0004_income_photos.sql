-- Ảnh chụp giao dịch của khoản thu. Có tên và số tài khoản người chuyển nên chỉ người phụ trách xem được.
create table public.income_photos (
  id uuid primary key default gen_random_uuid(),
  income_id uuid not null references public.incomes(id) on delete cascade,
  path text not null unique,
  position int not null default 0
);
create index on public.income_photos (income_id);
alter table public.income_photos enable row level security;
revoke all on public.income_photos from anon, authenticated;
grant select, insert, delete on public.income_photos to authenticated;
create policy owner_all on public.income_photos for all to authenticated
  using ((select private.is_owner())) with check ((select private.is_owner()));

create or replace function public.merge_income(p_duplicate uuid, p_into uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  if p_duplicate = p_into then raise exception 'Không thể gộp một khoản với chính nó'; end if;
  if (select count(distinct amount) <> 1 or count(*) <> 2 from public.incomes where id in (p_duplicate, p_into)) then
    raise exception 'Hai khoản phải có cùng số tiền';
  end if;
  update public.income_refs set income_id = p_into where income_id = p_duplicate;
  update public.income_photos set income_id = p_into where income_id = p_duplicate;
  update public.incomes set duplicate_of = p_into where duplicate_of = p_duplicate and id <> p_into;
  delete from public.incomes where id = p_duplicate;
end $$;
