-- Sửa các lỗi tìm được ở lần soát ngày 31/12/2026: ghi trùng khi mạng rớt, gộp mất tiền, duyệt số chưa nhìn thấy.

-- Khoản giống hệt từ nguồn khác trong 1 ngày, hoặc cùng bạn cùng số tiền trong 7 ngày từ mọi nguồn,
-- kể cả khoản đã bỏ khỏi sổ. Chỉ để cảnh báo, không bao giờ tự bỏ khoản nào.
create or replace function private.find_similar(
  p_source text, p_occurred_on date, p_amount bigint, p_description text, p_students uuid[], p_exclude uuid)
returns uuid
language sql stable set search_path = ''
as $$
  select i.id from public.incomes i
  cross join lateral (select
    abs(i.occurred_on - p_occurred_on) as days,
    private.norm(p_description) <> '' and private.norm(i.description) = private.norm(p_description) as same_text,
    exists (select 1 from public.allocations a where a.income_id = i.id and a.student_id = any(p_students)) as same_student) x
  where i.amount = p_amount and i.id is distinct from p_exclude and (
    (i.source <> p_source and i.status <> 'ignored' and x.days <= 1 and (
      x.same_text or x.same_student
      or (i.status = 'pending' and i.suggested_student_ids && p_students)
      or ((i.source = 'manual' or p_source = 'manual')
          and not exists (select 1 from public.income_refs r
            where r.kind = 'bank' and r.income_id = i.id and i.source = 'manual'))))
    or (x.days <= 7 and (
      x.same_student
      or (i.source <> p_source and x.same_text)
      or (i.status <> 'confirmed' and cardinality(i.suggested_student_ids) > 0 and i.suggested_student_ids <@ p_students))))
  order by i.status = 'ignored', x.same_student desc, x.days, i.created_at
  limit 1
$$;

create or replace function public.ingest_income(
  p_source text, p_external_id text, p_bank_ref text,
  p_occurred_on date, p_amount bigint, p_description text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid; v_found boolean; v_strong uuid[]; v_all uuid[]; v_dup uuid;
  v_campaigns uuid[]; v_status text := 'pending';
begin
  if p_source not in ('email', 'list') then raise exception 'Nguồn không hợp lệ'; end if;
  if coalesce(p_external_id, '') = '' then raise exception 'Thiếu mã giao dịch nguồn'; end if;
  perform pg_advisory_xact_lock(20261228);

  select r.income_id, true into v_id, v_found from public.income_refs r
  where (r.kind = p_source and r.value = p_external_id)
     or (r.kind = 'bank' and r.value = nullif(p_bank_ref, ''))
  limit 1;
  if v_found then
    insert into public.income_refs values (p_source, p_external_id, v_id) on conflict do nothing;
    return jsonb_build_object('status', 'already_known', 'id', v_id);
  end if;

  select coalesce(array_agg(student_id) filter (where strong), '{}'), coalesce(array_agg(student_id), '{}')
    into v_strong, v_all from private.match_students(p_description);
  v_dup := private.find_similar(p_source, p_occurred_on, p_amount, p_description, v_strong, null);

  insert into public.incomes (occurred_on, amount, description, source, suggested_student_ids, duplicate_of)
  values (p_occurred_on, p_amount, coalesce(p_description, ''), p_source, v_all, v_dup)
  returning id into v_id;
  insert into public.income_refs values (p_source, p_external_id, v_id);
  if coalesce(p_bank_ref, '') <> '' then
    insert into public.income_refs values ('bank', p_bank_ref, v_id);
  end if;

  -- Chỉ tự ghép khi cả nội dung không nhắc tới bạn nào khác, và bạn đó không còn nợ đợt đã kết thúc
  -- (tiền có thể là của đợt cũ).
  if v_dup is null and cardinality(v_strong) = 1 and cardinality(v_all) = 1
     and not exists (select 1 from public.campaigns c where not c.is_open
       and private.due(c.id, v_strong[1]) > private.paid(c.id, v_strong[1])) then
    select coalesce(array_agg(c.id), '{}') into v_campaigns from public.campaigns c
    where c.is_open and (c.start_date is null or c.start_date <= p_occurred_on)
      and private.due(c.id, v_strong[1]) > private.paid(c.id, v_strong[1]);
    if cardinality(v_campaigns) = 1
       and p_amount <= private.due(v_campaigns[1], v_strong[1]) - private.paid(v_campaigns[1], v_strong[1]) then
      insert into public.allocations (income_id, student_id, campaign_id, amount)
      values (v_id, v_strong[1], v_campaigns[1], p_amount);
      update public.incomes set status = 'confirmed', is_auto = true where id = v_id;
      v_status := 'confirmed';
    end if;
  end if;
  return jsonb_build_object('status', case when v_dup is not null then 'possible_duplicate' else v_status end, 'id', v_id);
end $$;

-- p_new_id do trang tạo sẵn: mất phản hồi rồi lưu lại vẫn là cùng một khoản.
drop function public.save_income(uuid, date, bigint, text, jsonb, boolean);
create function public.save_income(
  p_id uuid, p_occurred_on date, p_amount bigint, p_description text, p_allocs jsonb,
  p_force boolean default false, p_new_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_row public.incomes; v_dup uuid; v_students uuid[]; v_total bigint;
begin
  perform private.require_owner();
  perform pg_advisory_xact_lock(20261228);
  select coalesce(array_agg((a->>'student_id')::uuid) filter (where a->>'student_id' is not null), '{}'),
         coalesce(sum((a->>'amount')::bigint), 0)
    into v_students, v_total from jsonb_array_elements(p_allocs) a;
  if p_id is null then select id into p_id from public.incomes where id = p_new_id; end if;

  if p_id is null then
    if not p_force then
      v_dup := private.find_similar('manual', p_occurred_on, p_amount, p_description, v_students, null);
      if v_dup is not null then return jsonb_build_object('status', 'possible_duplicate', 'id', v_dup); end if;
    end if;
    insert into public.incomes (id, occurred_on, amount, description, source)
    values (coalesce(p_new_id, gen_random_uuid()), p_occurred_on, p_amount, coalesce(p_description, ''), 'manual') returning * into v_row;
  else
    select * into v_row from public.incomes where id = p_id for update;
    if not found then raise exception 'Không tìm thấy khoản thu'; end if;
    -- Khoản đang chờ hoặc đã bỏ có thể đã được ghi từ nguồn khác. duplicate_of của khoản chờ nghĩa là đã cảnh báo rồi.
    if not p_force and (v_row.status = 'ignored' or (v_row.status = 'pending' and v_row.duplicate_of is null)) then
      v_dup := private.find_similar(v_row.source, v_row.occurred_on, v_row.amount, v_row.description, v_students, p_id);
      if v_dup is not null then return jsonb_build_object('status', 'possible_duplicate', 'id', v_dup); end if;
    end if;
    if v_row.source <> 'email' then
      update public.incomes set occurred_on = p_occurred_on, amount = p_amount, description = coalesce(p_description, '')
      where id = p_id returning * into v_row;
    end if;
  end if;
  if v_total <> v_row.amount then
    raise exception 'Tổng các phần chia (%) phải bằng số tiền khoản thu (%)', v_total, v_row.amount;
  end if;

  delete from public.allocations where income_id = v_row.id;
  insert into public.allocations (income_id, student_id, campaign_id, amount, label)
  select v_row.id, (a->>'student_id')::uuid, (a->>'campaign_id')::uuid, (a->>'amount')::bigint, coalesce(a->>'label', '')
  from jsonb_array_elements(p_allocs) a;
  update public.incomes set status = 'confirmed', is_auto = false, duplicate_of = null where id = v_row.id;
  return jsonb_build_object('status', 'confirmed', 'id', v_row.id);
end $$;

-- Gộp không bao giờ được làm mất khoản tiền đang tính trong sổ.
create or replace function public.merge_income(p_duplicate uuid, p_into uuid) returns void
language plpgsql security definer set search_path = ''
as $$ declare v_dup public.incomes; v_into public.incomes; begin
  perform private.require_owner();
  perform pg_advisory_xact_lock(20261228);
  if p_duplicate = p_into then raise exception 'Không thể gộp một khoản với chính nó'; end if;
  select * into v_dup from public.incomes where id = p_duplicate for update;
  select * into v_into from public.incomes where id = p_into for update;
  if v_dup.id is null or v_into.id is null or v_dup.amount <> v_into.amount then
    raise exception 'Hai khoản phải có cùng số tiền';
  end if;
  if v_into.status = 'ignored' then
    raise exception 'Khoản kia đã được bỏ khỏi sổ nên không gộp vào được. Hãy xác nhận khoản này, hoặc chọn "Không phải tiền đóng góp".';
  end if;
  if v_dup.status = 'confirmed' and v_into.status <> 'confirmed' then
    raise exception 'Khoản này đã xác nhận, còn khoản kia đang chờ. Hãy mở khoản đang chờ để gộp.';
  end if;
  update public.income_refs set income_id = p_into where income_id = p_duplicate;
  update public.income_photos set income_id = p_into where income_id = p_duplicate;
  update public.incomes set duplicate_of = p_into where duplicate_of = p_duplicate and id <> p_into;
  update public.incomes set occurred_time = v_dup.occurred_time where id = p_into and occurred_time is null;
  delete from public.incomes where id = p_duplicate;
end $$;

create or replace function public.set_income_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  perform pg_advisory_xact_lock(20261228);
  if p_status not in ('pending', 'ignored') then raise exception 'Trạng thái không hợp lệ'; end if;
  delete from public.allocations where income_id = p_id;
  update public.incomes set status = p_status, is_auto = false where id = p_id;
end $$;

create or replace function public.delete_income(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  perform pg_advisory_xact_lock(20261228);
  delete from public.incomes where id = p_id;
end $$;

-- revision tăng mỗi lần khoản chi đổi: duyệt chỉ có hiệu lực với đúng bản đang nhìn thấy.
alter table public.expenses add column revision int not null default 0, add column owner_edited boolean not null default false;
create function private.bump_revision() returns trigger
language plpgsql set search_path = ''
as $$ begin new.revision := old.revision + 1; return new; end $$;
revoke all on function private.bump_revision() from public, anon, authenticated;
create trigger bump_revision before update on public.expenses for each row execute function private.bump_revision();

-- Lưu khoản chi cùng ảnh trong một lần: hoặc xong hết, hoặc chưa ghi gì. Gọi lại với cùng mã và ảnh là an toàn.
create function public.save_expense(p_id uuid, p_new boolean, p_revision int, p_spent_on date, p_title text, p_amount bigint,
  p_note text, p_campaign_id uuid, p_add text[], p_drop uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$ declare v_row public.expenses; begin
  perform private.require_owner();
  select * into v_row from public.expenses where id = p_id for update;
  if not found then
    if not p_new then raise exception 'Khoản chi này đã bị xóa ở nơi khác. Đóng cửa sổ này để tải lại sổ.'; end if;
    insert into public.expenses (id, spent_on, title, amount, note, campaign_id, owner_edited)
    values (p_id, p_spent_on, btrim(p_title), p_amount, coalesce(p_note, ''), p_campaign_id, true);
  else
    if not p_new and not v_row.owner_edited and v_row.revision <> p_revision then
      raise exception 'Người gửi vừa sửa khoản này. Đóng cửa sổ này để xem bản mới.';
    end if;
    update public.expenses set spent_on = p_spent_on, title = btrim(p_title), amount = p_amount, note = coalesce(p_note, ''),
      campaign_id = p_campaign_id, owner_edited = true where id = p_id;
  end if;
  delete from public.expense_photos where expense_id = p_id and id = any(p_drop);
  insert into public.expense_photos (expense_id, path, position)
  select p_id, t.p, t.n + coalesce((select max(position) from public.expense_photos where expense_id = p_id), 0)
  from unnest(p_add) with ordinality t(p, n)
  on conflict (path) do nothing;
end $$;

create function public.save_campaign(p_id uuid, p_name text, p_amount bigint, p_start date, p_due date, p_open boolean, p_overrides jsonb) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  insert into public.campaigns (id, name, amount, start_date, due_date, is_open)
  values (p_id, btrim(p_name), p_amount, p_start, p_due, p_open)
  on conflict (id) do update set name = excluded.name, amount = excluded.amount, start_date = excluded.start_date,
    due_date = excluded.due_date, is_open = excluded.is_open;
  delete from public.campaign_overrides where campaign_id = p_id;
  insert into public.campaign_overrides (campaign_id, student_id, amount)
  select p_id, (o->>'student_id')::uuid, (o->>'amount')::bigint from jsonb_array_elements(p_overrides) o;
end $$;

-- Người phụ trách đã sửa thì bản gửi lại không được ghi đè.
create or replace function public.submit_expense(p_token text, p_client_key uuid, p_submitted_by text, p_spent_on date,
  p_title text, p_amount bigint, p_note text, p_paths text[], p_campaign_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$ declare v_campaign uuid := (select id from public.campaigns where id = p_campaign_id); v_row public.expenses; v_id uuid; v_old text[] := '{}'; begin
  perform private.require_token(p_token);
  if coalesce(cardinality(p_paths), 0) not between 1 and 10 then raise exception 'Cần từ 1 đến 10 ảnh'; end if;
  if btrim(coalesce(p_submitted_by, '')) = '' then raise exception 'Thiếu tên người gửi'; end if;
  insert into public.expenses (client_key, submitted_by, spent_on, title, amount, note, status, campaign_id)
  values (p_client_key, btrim(p_submitted_by), p_spent_on, btrim(p_title), p_amount, coalesce(p_note, ''), 'pending', v_campaign)
  on conflict (client_key) do nothing returning id into v_id;
  if v_id is null then
    select * into v_row from public.expenses where client_key = p_client_key for update;
    v_id := v_row.id;
    if v_row.status <> 'pending' or v_row.owner_edited then return jsonb_build_object('id', v_id, 'remove', to_jsonb(p_paths)); end if;
    update public.expenses set submitted_by = btrim(p_submitted_by), spent_on = p_spent_on, title = btrim(p_title),
      amount = p_amount, note = coalesce(p_note, ''), campaign_id = v_campaign where id = v_id;
    select coalesce(array_agg(path), '{}') into v_old from public.expense_photos where expense_id = v_id;
    delete from public.expense_photos where expense_id = v_id;
  end if;
  insert into public.expense_photos (expense_id, path, position)
  select v_id, p, n from unnest(p_paths) with ordinality t(p, n);
  return jsonb_build_object('id', v_id, 'remove', to_jsonb(v_old));
end $$;

-- Chỉ có một người phụ trách, và mã thiết lập chỉ dùng được đúng một lần kể cả khi bấm hai lần cùng lúc.
create unique index one_owner on private.owners ((true));
create or replace function public.complete_setup(p_code text, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  update private.setup_codes set used_at = now()
  where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') and used_at is null and expires_at > now();
  if not found then raise exception 'Link thiết lập không đúng hoặc đã hết hạn' using errcode = '28000'; end if;
  insert into private.owners values (p_user) on conflict (user_id) do nothing;
end $$;

revoke all on function public.save_income(uuid, date, bigint, text, jsonb, boolean, uuid),
  public.save_expense(uuid, boolean, int, date, text, bigint, text, uuid, text[], uuid[]),
  public.save_campaign(uuid, text, bigint, date, date, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.save_income(uuid, date, bigint, text, jsonb, boolean, uuid),
  public.save_expense(uuid, boolean, int, date, text, bigint, text, uuid, text[], uuid[]),
  public.save_campaign(uuid, text, bigint, date, date, boolean, jsonb) to authenticated;
