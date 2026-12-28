-- Quy tắc tiền của quỹ lớp.

create function private.norm(t text) returns text
language sql immutable set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(replace(normalize(lower(coalesce(t, '')), NFD), 'đ', 'd'), '[\u0300-\u036f]', '', 'g'),
    '[^a-z0-9]+', ' ', 'g'))
$$;

create function private.require_owner() returns void
language plpgsql stable security definer set search_path = ''
as $$ begin
  if not private.is_owner() then raise exception 'Không có quyền' using errcode = '42501'; end if;
end $$;

-- strong: khớp họ tên hoặc tên gọi khác từ hai từ trở lên. Còn lại chỉ để gợi ý.
create function private.match_students(p_text text)
returns table (student_id uuid, strong boolean)
language sql stable set search_path = ''
as $$
  with names as (
    select s.id, private.norm(n) as n from public.students s,
      unnest(array[s.full_name] || s.aliases) n where s.is_active
    union
    select s.id, split_part(private.norm(s.full_name), ' ', -1) from public.students s where s.is_active
  )
  select id, bool_or(position(' ' in n) > 0) from names
  where n <> '' and position(' ' || n || ' ' in ' ' || private.norm(p_text) || ' ') > 0
  group by id
$$;

create function private.due(p_campaign uuid, p_student uuid) returns bigint
language sql stable set search_path = ''
as $$
  select coalesce(o.amount, c.amount) from public.campaigns c
  left join public.campaign_overrides o on o.campaign_id = c.id and o.student_id = p_student
  where c.id = p_campaign
$$;

create function private.paid(p_campaign uuid, p_student uuid) returns bigint
language sql stable set search_path = ''
as $$
  select coalesce(sum(a.amount), 0)::bigint from public.allocations a
  join public.incomes i on i.id = a.income_id and i.status = 'confirmed'
  where a.campaign_id = p_campaign and a.student_id = p_student
$$;

-- Khoản từ nguồn khác có thể chính là khoản này.
create function private.find_similar(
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
      or ((i.source = 'manual' or p_source = 'manual')
          and not exists (select 1 from public.income_refs r
            where r.kind = 'bank' and r.income_id = i.id and i.source = 'manual'))
    )
  order by exists (select 1 from public.allocations a where a.income_id = i.id and a.student_id = any(p_students)) desc,
    abs(i.occurred_on - p_occurred_on), i.created_at
  limit 1
$$;

-- Nhập một giao dịch từ email hoặc danh sách. Chỉ Claude (quyền quản trị) gọi.
create function public.ingest_income(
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
  values (p_occurred_on, p_amount, coalesce(p_description, ''), p_source,
    case when cardinality(v_strong) > 0 then v_strong else v_all end, v_dup)
  returning id into v_id;
  insert into public.income_refs values (p_source, p_external_id, v_id);
  if coalesce(p_bank_ref, '') <> '' then
    insert into public.income_refs values ('bank', p_bank_ref, v_id);
  end if;

  if v_dup is null and cardinality(v_strong) = 1 then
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

-- Chủ quỹ thêm khoản thu tay, hoặc xác nhận/sửa cách chia một khoản đã có.
create function public.save_income(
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

create function public.set_income_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  if p_status not in ('pending', 'ignored') then raise exception 'Trạng thái không hợp lệ'; end if;
  delete from public.allocations where income_id = p_id;
  update public.incomes set status = p_status, is_auto = false where id = p_id;
end $$;

-- Gộp khoản nghi trùng vào khoản đã có: giữ cách chia cũ, chuyển mã sang.
create function public.merge_income(p_duplicate uuid, p_into uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  if p_duplicate = p_into then raise exception 'Không thể gộp một khoản với chính nó'; end if;
  if (select count(distinct amount) <> 1 or count(*) <> 2 from public.incomes where id in (p_duplicate, p_into)) then
    raise exception 'Hai khoản phải có cùng số tiền';
  end if;
  update public.income_refs set income_id = p_into where income_id = p_duplicate;
  update public.incomes set duplicate_of = p_into where duplicate_of = p_duplicate and id <> p_into;
  delete from public.incomes where id = p_duplicate;
end $$;

create function public.delete_income(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_owner();
  delete from public.incomes where id = p_id;
end $$;

create function public.rotate_view_token() returns text
language plpgsql security definer set search_path = ''
as $$ declare v text; begin
  perform private.require_owner();
  update public.settings set view_token = replace(gen_random_uuid()::text, '-', '') where id = 1 returning view_token into v;
  return v;
end $$;

create function private.summary() returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('opening', s.opening_balance, 'opening_date', s.opening_date,
    'income', i.v, 'expense', e.v, 'balance', s.opening_balance + i.v - e.v)
  from public.settings s,
    lateral (select coalesce(sum(amount), 0)::bigint v from public.incomes
      where status = 'confirmed' and occurred_on >= s.opening_date) i,
    lateral (select coalesce(sum(amount), 0)::bigint v from public.expenses
      where status = 'approved' and spent_on >= s.opening_date) e
$$;

create function public.fund_summary() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$ begin perform private.require_owner(); return private.summary(); end $$;

create function private.require_token(p_token text) returns void
language plpgsql stable set search_path = ''
as $$ begin
  if not exists (select 1 from public.settings where view_token = p_token) then
    raise exception 'Link không đúng' using errcode = '28000';
  end if;
end $$;

-- Đúng những gì phụ huynh được xem, không hơn.
create function public.parent_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$ begin
  perform private.require_token(p_token);
  return (select jsonb_build_object(
    'class_name', s.class_name,
    'summary', private.summary(),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'amount', c.amount, 'due_date', c.due_date, 'is_open', c.is_open,
        'students', (select coalesce(jsonb_agg(jsonb_build_object('name', x.full_name, 'due', x.due, 'paid', x.paid)
            order by split_part(private.norm(x.full_name), ' ', -1), private.norm(x.full_name)), '[]')
          from (select st.full_name, st.is_active, private.due(c.id, st.id) due, private.paid(c.id, st.id) paid
                from public.students st) x
          where x.is_active or x.paid > 0)
      ) order by c.is_open desc, coalesce(c.start_date, c.created_at::date) desc, c.created_at desc), '[]')
      from public.campaigns c),
    'other_incomes', (select coalesce(jsonb_agg(jsonb_build_object('date', i.occurred_on, 'amount', a.amount,
        'label', coalesce(nullif(a.label, ''), 'Thu khác'), 'before_opening', i.occurred_on < s.opening_date)
        order by i.occurred_on desc), '[]')
      from public.allocations a join public.incomes i on i.id = a.income_id
      where i.status = 'confirmed' and a.student_id is null),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'date', e.spent_on, 'title', e.title,
        'amount', e.amount, 'note', e.note, 'submitted_by', e.submitted_by,
        'before_opening', e.spent_on < s.opening_date,
        'photos', (select coalesce(jsonb_agg(p.path order by p.position), '[]')
                   from public.expense_photos p where p.expense_id = e.id))
        order by e.spent_on desc, e.created_at desc), '[]')
      from public.expenses e where e.status = 'approved')
  ) from public.settings s);
end $$;

-- Gọi trước khi nhận ảnh: kiểm link và giới hạn 10 lần mỗi giờ một địa chỉ mạng.
create function public.check_submission(p_token text, p_ip_hash text) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform private.require_token(p_token);
  perform pg_advisory_xact_lock(20261229);
  delete from private.submission_log where at < now() - interval '1 day';
  if (select count(*) from private.submission_log where ip_hash = p_ip_hash and at > now() - interval '1 hour') >= 10
     or (select count(*) from public.expenses where status = 'pending') >= 100 then
    raise exception 'Gửi quá nhiều lần, thử lại sau' using errcode = '54000';
  end if;
  insert into private.submission_log (ip_hash) values (p_ip_hash);
end $$;

create function public.submit_expense(p_token text, p_client_key uuid, p_submitted_by text, p_spent_on date,
  p_title text, p_amount bigint, p_note text, p_paths text[]) returns uuid
language plpgsql security definer set search_path = ''
as $$ declare v_id uuid; begin
  perform private.require_token(p_token);
  if coalesce(cardinality(p_paths), 0) not between 1 and 10 then raise exception 'Cần từ 1 đến 10 ảnh'; end if;
  if btrim(coalesce(p_submitted_by, '')) = '' then raise exception 'Thiếu tên người gửi'; end if;
  insert into public.expenses (client_key, submitted_by, spent_on, title, amount, note, status)
  values (p_client_key, btrim(p_submitted_by), p_spent_on, btrim(p_title), p_amount, coalesce(p_note, ''), 'pending')
  on conflict (client_key) do nothing returning id into v_id;
  if v_id is null then return (select id from public.expenses where client_key = p_client_key); end if;
  insert into public.expense_photos (expense_id, path, position)
  select v_id, p, n from unnest(p_paths) with ordinality t(p, n);
  return v_id;
end $$;

-- Thiết lập tài khoản chủ quỹ bằng mã dùng một lần.
create function public.check_setup(p_code text) returns uuid
language plpgsql stable security definer set search_path = ''
as $$ begin
  if not exists (select 1 from private.setup_codes
    where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') and used_at is null and expires_at > now()) then
    raise exception 'Link thiết lập không đúng hoặc đã hết hạn' using errcode = '28000';
  end if;
  return (select user_id from private.owners limit 1);
end $$;

create function public.complete_setup(p_code text, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$ begin
  perform public.check_setup(p_code);
  update private.setup_codes set used_at = now() where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
  insert into private.owners values (p_user) on conflict do nothing;
end $$;

-- Quyền gọi hàm
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proowner = (select oid from pg_roles where rolname = current_user)
      and p.proname in ('norm','require_owner','match_students','due','paid','find_similar','ingest_income','save_income',
        'set_income_status','merge_income','delete_income','rotate_view_token','summary','fund_summary','require_token',
        'parent_view','check_submission','submit_expense','check_setup','complete_setup') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.save_income(uuid, date, bigint, text, jsonb, boolean),
  public.set_income_status(uuid, text), public.merge_income(uuid, uuid), public.delete_income(uuid),
  public.rotate_view_token(), public.fund_summary() to authenticated;
grant execute on function public.ingest_income(text, text, text, date, bigint, text), public.parent_view(text),
  public.check_submission(text, text), public.submit_expense(text, uuid, text, date, text, bigint, text, text[]),
  public.check_setup(text), public.complete_setup(text, uuid) to service_role;
