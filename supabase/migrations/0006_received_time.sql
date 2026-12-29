-- Phụ huynh thấy ngày giờ nhận tiền để tự đối chiếu, không thấy nội dung hay ảnh giao dịch.
alter table public.incomes add column occurred_time time;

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
  update public.incomes set occurred_time = (select occurred_time from public.incomes where id = p_duplicate)
    where id = p_into and occurred_time is null;
  delete from public.incomes where id = p_duplicate;
end $$;

create or replace function public.parent_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$ begin
  perform private.require_token(p_token);
  return (select jsonb_build_object(
    'class_name', s.class_name,
    'summary', private.summary(),
    'campaigns', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'amount', c.amount, 'due_date', c.due_date, 'is_open', c.is_open,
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
        'amount', e.amount, 'note', e.note, 'submitted_by', e.submitted_by,
        'before_opening', e.spent_on < s.opening_date,
        'photos', (select coalesce(jsonb_agg(p.path order by p.position), '[]')
                   from public.expense_photos p where p.expense_id = e.id))
        order by e.spent_on desc, e.created_at desc), '[]')
      from public.expenses e where e.status = 'approved')
  ) from public.settings s);
end $$;
