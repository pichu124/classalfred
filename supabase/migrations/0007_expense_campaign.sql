-- Khoản chi gắn với đợt thu (hoặc không, nếu dùng chung) để biết mỗi đợt còn lại bao nhiêu.
alter table public.expenses add column campaign_id uuid references public.campaigns(id) on delete set null;
create index on public.expenses (campaign_id);

drop function public.submit_expense(text, uuid, text, date, text, bigint, text, text[]);
create function public.submit_expense(p_token text, p_client_key uuid, p_submitted_by text, p_spent_on date,
  p_title text, p_amount bigint, p_note text, p_paths text[], p_campaign_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$ declare v_campaign uuid := (select id from public.campaigns where id = p_campaign_id); v_id uuid; v_status text; v_old text[] := '{}'; begin
  perform private.require_token(p_token);
  if coalesce(cardinality(p_paths), 0) not between 1 and 10 then raise exception 'Cần từ 1 đến 10 ảnh'; end if;
  if btrim(coalesce(p_submitted_by, '')) = '' then raise exception 'Thiếu tên người gửi'; end if;
  insert into public.expenses (client_key, submitted_by, spent_on, title, amount, note, status, campaign_id)
  values (p_client_key, btrim(p_submitted_by), p_spent_on, btrim(p_title), p_amount, coalesce(p_note, ''), 'pending', v_campaign)
  on conflict (client_key) do nothing returning id into v_id;
  if v_id is null then
    select id, status into v_id, v_status from public.expenses where client_key = p_client_key for update;
    if v_status <> 'pending' then return jsonb_build_object('id', v_id, 'remove', to_jsonb(p_paths)); end if;
    update public.expenses set submitted_by = btrim(p_submitted_by), spent_on = p_spent_on, title = btrim(p_title),
      amount = p_amount, note = coalesce(p_note, ''), campaign_id = v_campaign where id = v_id;
    select coalesce(array_agg(path), '{}') into v_old from public.expense_photos where expense_id = v_id;
    delete from public.expense_photos where expense_id = v_id;
  end if;
  insert into public.expense_photos (expense_id, path, position)
  select v_id, p, n from unnest(p_paths) with ordinality t(p, n);
  return jsonb_build_object('id', v_id, 'remove', to_jsonb(v_old));
end $$;
revoke all on function public.submit_expense(text, uuid, text, date, text, bigint, text, text[], uuid) from public, anon, authenticated;
grant execute on function public.submit_expense(text, uuid, text, date, text, bigint, text, text[], uuid) to service_role;

create or replace function public.parent_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$ begin
  perform private.require_token(p_token);
  return (select jsonb_build_object(
    'class_name', s.class_name,
    'summary', private.summary(),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'amount', c.amount, 'due_date', c.due_date, 'is_open', c.is_open,
        'collected', (select coalesce(sum(a.amount), 0) from public.allocations a join public.incomes i on i.id = a.income_id
          where a.campaign_id = c.id and i.status = 'confirmed'),
        'spent', (select coalesce(sum(e.amount), 0) from public.expenses e where e.campaign_id = c.id and e.status = 'approved'),
        'students', (select coalesce(jsonb_agg(jsonb_build_object('name', x.full_name, 'due', x.due, 'paid', x.paid,
            'received', (select coalesce(jsonb_agg(jsonb_build_object('date', i.occurred_on, 'time', to_char(i.occurred_time, 'HH24:MI'))
                order by i.occurred_on, i.occurred_time), '[]')
              from public.incomes i where i.status = 'confirmed' and exists (
                select 1 from public.allocations a where a.income_id = i.id and a.student_id = x.id and a.campaign_id = c.id)))
            order by split_part(private.norm(x.full_name), ' ', -1), private.norm(x.full_name)), '[]')
          from (select st.id, st.full_name, st.is_active, private.due(c.id, st.id) due, private.paid(c.id, st.id) paid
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
        'amount', e.amount, 'note', e.note, 'submitted_by', e.submitted_by, 'campaign_id', e.campaign_id,
        'before_opening', e.spent_on < s.opening_date,
        'photos', (select coalesce(jsonb_agg(p.path order by p.position), '[]')
                   from public.expense_photos p where p.expense_id = e.id))
        order by e.spent_on desc, e.created_at desc), '[]')
      from public.expenses e where e.status = 'approved')
  ) from public.settings s);
end $$;
