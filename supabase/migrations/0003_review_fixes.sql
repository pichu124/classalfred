-- strong: khớp họ tên (bỏ phần phân biệt trong ngoặc) hoặc tên gọi khác từ hai từ trở lên.
-- Tên ngắn chỉ tính khi nằm ngoài họ tên đã khớp và ngoài các cụm như "đóng quỹ", "chuyển tiền".
create or replace function private.match_students(p_text text)
returns table (student_id uuid, strong boolean)
language plpgsql stable set search_path = ''
as $$
#variable_conflict use_column
declare v_text text := ' ' || private.norm(p_text) || ' '; v_rest text; v_strong uuid[]; r record;
begin
  v_rest := regexp_replace(v_text,
    '\m((dong|nop|chuyen) (tien|quy|hoc|khoan)|tien (quy|hoc)|hoc ky)\M', ' ', 'g');
  v_strong := '{}';
  for r in
    select s.id, private.norm(n) as n from public.students s,
      unnest(array[regexp_replace(s.full_name, '\s*\([^)]*\)\s*$', '')] || s.aliases) n
    where s.is_active and position(' ' in private.norm(n)) > 0
      and position(' ' || private.norm(n) || ' ' in v_text) > 0
    order by length(private.norm(n)) desc
  loop
    v_strong := v_strong || r.id;
    v_rest := replace(v_rest, ' ' || r.n || ' ', ' | ');
  end loop;
  return query
    select s.id, s.id = any(v_strong) from public.students s
    where s.is_active and (s.id = any(v_strong) or exists (
      select 1 from unnest(array[split_part(
        private.norm(regexp_replace(s.full_name, '\s*\([^)]*\)\s*$', '')), ' ', -1)] || s.aliases) n
      where private.norm(n) <> '' and position(' ' || private.norm(n) || ' ' in v_rest) > 0));
end $$;

create or replace function private.find_similar(
  p_source text, p_occurred_on date, p_amount bigint, p_description text, p_students uuid[], p_exclude uuid)
returns uuid
language sql stable set search_path = ''
as $$
  select i.id from public.incomes i
  where i.source <> p_source and i.status <> 'ignored' and i.amount = p_amount
    and i.id is distinct from p_exclude
    and abs(i.occurred_on - p_occurred_on) <= 1
    and (
      (private.norm(p_description) <> '' and private.norm(i.description) = private.norm(p_description))
      or exists (select 1 from public.allocations a where a.income_id = i.id and a.student_id = any(p_students))
      or (i.status = 'pending' and i.suggested_student_ids && p_students)
      or ((i.source = 'manual' or p_source = 'manual')
          and not exists (select 1 from public.income_refs r
            where r.kind = 'bank' and r.income_id = i.id and i.source = 'manual'))
    )
  order by exists (select 1 from public.allocations a where a.income_id = i.id and a.student_id = any(p_students)) desc,
    abs(i.occurred_on - p_occurred_on), i.created_at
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

  -- Chỉ tự ghép khi cả nội dung không nhắc tới bạn nào khác.
  if v_dup is null and cardinality(v_strong) = 1 and cardinality(v_all) = 1 then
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

create or replace function public.save_income(
  p_id uuid, p_occurred_on date, p_amount bigint, p_description text, p_allocs jsonb, p_force boolean default false)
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

  if p_id is null then
    if not p_force then
      v_dup := private.find_similar('manual', p_occurred_on, p_amount, p_description, v_students, null);
      if v_dup is not null then return jsonb_build_object('status', 'possible_duplicate', 'id', v_dup); end if;
    end if;
    insert into public.incomes (occurred_on, amount, description, source)
    values (p_occurred_on, p_amount, coalesce(p_description, ''), 'manual') returning * into v_row;
  else
    select * into v_row from public.incomes where id = p_id for update;
    if not found then raise exception 'Không tìm thấy khoản thu'; end if;
    -- Khoản đang chờ có thể đã được ghi từ nguồn khác trong lúc chờ. duplicate_of có sẵn nghĩa là đã cảnh báo rồi.
    if v_row.status = 'pending' and v_row.duplicate_of is null and not p_force then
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

-- before_opening: có khoản hiện trong sổ nhưng không cộng trừ vào số dư.
create or replace function private.summary() returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('opening', s.opening_balance, 'opening_date', s.opening_date,
    'income', i.v, 'expense', e.v, 'balance', s.opening_balance + i.v - e.v,
    'before_opening', exists (select 1 from public.incomes where status = 'confirmed' and occurred_on < s.opening_date)
      or exists (select 1 from public.expenses where status = 'approved' and spent_on < s.opening_date))
  from public.settings s,
    lateral (select coalesce(sum(amount), 0)::bigint v from public.incomes
      where status = 'confirmed' and occurred_on >= s.opening_date) i,
    lateral (select coalesce(sum(amount), 0)::bigint v from public.expenses
      where status = 'approved' and spent_on >= s.opening_date) e
$$;

create or replace function public.check_submission(p_token text, p_ip_hash text) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_token(p_token);
  perform pg_advisory_xact_lock(20261229);
  delete from private.submission_log where at < now() - interval '1 day';
  if (select count(*) from private.submission_log where ip_hash = p_ip_hash and at > now() - interval '1 hour') >= 10
     or (select count(*) from private.submission_log where at > now() - interval '1 hour') >= 60
     or (select count(*) from public.expenses where status = 'pending') >= 100 then
    raise exception 'Gửi quá nhiều lần, thử lại sau' using errcode = '54000';
  end if;
  insert into private.submission_log (ip_hash) values (p_ip_hash);
end $$;

-- Gửi lại cùng một mã: còn chờ duyệt thì thay bằng bản mới; đã xử lý thì giữ nguyên.
-- remove là các ảnh không còn dùng, để nơi gọi xóa khỏi kho.
drop function public.submit_expense(text, uuid, text, date, text, bigint, text, text[]);
create function public.submit_expense(p_token text, p_client_key uuid, p_submitted_by text, p_spent_on date,
  p_title text, p_amount bigint, p_note text, p_paths text[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$ declare v_id uuid; v_status text; v_old text[] := '{}'; begin
  perform private.require_token(p_token);
  if coalesce(cardinality(p_paths), 0) not between 1 and 10 then raise exception 'Cần từ 1 đến 10 ảnh'; end if;
  if btrim(coalesce(p_submitted_by, '')) = '' then raise exception 'Thiếu tên người gửi'; end if;
  insert into public.expenses (client_key, submitted_by, spent_on, title, amount, note, status)
  values (p_client_key, btrim(p_submitted_by), p_spent_on, btrim(p_title), p_amount, coalesce(p_note, ''), 'pending')
  on conflict (client_key) do nothing returning id into v_id;
  if v_id is null then
    select id, status into v_id, v_status from public.expenses where client_key = p_client_key for update;
    if v_status <> 'pending' then return jsonb_build_object('id', v_id, 'remove', to_jsonb(p_paths)); end if;
    update public.expenses set submitted_by = btrim(p_submitted_by), spent_on = p_spent_on, title = btrim(p_title),
      amount = p_amount, note = coalesce(p_note, '') where id = v_id;
    select coalesce(array_agg(path), '{}') into v_old from public.expense_photos where expense_id = v_id;
    delete from public.expense_photos where expense_id = v_id;
  end if;
  insert into public.expense_photos (expense_id, path, position)
  select v_id, p, n from unnest(p_paths) with ordinality t(p, n);
  return jsonb_build_object('id', v_id, 'remove', to_jsonb(v_old));
end $$;

-- Để thiết lập lại được khi lần trước tạo xong tài khoản nhưng chưa kịp ghi chủ quỹ.
create function public.user_by_email(p_email text) returns uuid
language plpgsql stable security definer set search_path = ''
as $$ begin return (select id from auth.users where lower(email) = lower(p_email) limit 1); end $$;

revoke all on function public.submit_expense(text, uuid, text, date, text, bigint, text, text[]),
  public.user_by_email(text) from public, anon, authenticated;
grant execute on function public.submit_expense(text, uuid, text, date, text, bigint, text, text[]),
  public.user_by_email(text) to service_role;
