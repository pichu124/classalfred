-- Nhận ra học sinh qua tên phụ huynh, kể cả khi lớp có nhiều bạn trùng tên gọi.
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
  -- Đã nhận ra đúng một bạn (ví dụ qua tên mẹ): tên gọi hai chữ của bạn đó ("Hạ Oanh") không còn là gợi ý cho bạn khác tên Oanh.
  if (select count(distinct x) from unnest(v_strong) x) = 1 then
    select replace(v_rest, ' ' || substring(private.norm(regexp_replace(s.full_name, '\s*\([^)]*\)\s*$', '')) from '\S+ \S+$') || ' ', ' | ')
      into v_rest from public.students s where s.id = v_strong[1];
  end if;
  return query
    select s.id, s.id = any(v_strong) from public.students s
    where s.is_active and (s.id = any(v_strong) or exists (
      select 1 from unnest(array[split_part(
        private.norm(regexp_replace(s.full_name, '\s*\([^)]*\)\s*$', '')), ' ', -1)] || s.aliases) n
      where private.norm(n) <> '' and position(' ' || private.norm(n) || ' ' in v_rest) > 0));
end $$;
