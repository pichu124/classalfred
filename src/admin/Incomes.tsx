import { useRef, useState } from 'preact/hooks';
import { day, money, today } from '../lib/format';
import { BAD_AMOUNT, Dialog, EAGER, ErrorText, Field, MoneyInput, sureAmount, useAction } from '../ui';
import { incomeLine, type Props } from './Admin';
import { PhotoEdit, SignedPhotos } from './photos';
import { check, discardUploads, dropFiles, dueOf, nextPosition, paidOf, sb, uploadPhotos, type Data, type Income } from './data';

const SOURCE = { email: 'Email BIDV', list: 'Danh sách', manual: 'Nhập tay' };

function owners(d: Data, i: Income) {
  return d.allocations.filter((a) => a.income_id === i.id).map((a) => (a.student_id
    ? `${d.students.find((s) => s.id === a.student_id)?.full_name} (${d.campaigns.find((c) => c.id === a.campaign_id)?.name})`
    : a.label || 'Thu khác')).join(', ');
}
/** Khoản đã có, kèm tên bạn để người phụ trách biết có trùng thật không. */
const existing = (d: Data, i: Income) => [owners(d, i), incomeLine(i), SOURCE[i.source].toLowerCase(), i.status === 'ignored' && 'bạn đã bỏ khỏi sổ'].filter(Boolean).join(', ');

export function IncomeList({ d, reload, rows, canAdd }: Props & { rows: Income[]; canAdd?: boolean }) {
  const [edit, setEdit] = useState<Income | 'new' | null>(null);
  return <>
    {canAdd && <button class="primary wide" onClick={() => setEdit('new')}>Thêm khoản thu</button>}
    {canAdd && !rows.length && <p class="empty">Chưa có khoản thu nào.</p>}
    {rows.map((i, n) => <article class="expense" key={i.id}>
      <div class="row"><h3>{i.status === 'confirmed'
        ? owners(d, i)
        : i.status === 'pending' ? 'Chưa rõ của ai' : 'Không phải tiền đóng góp'}</h3><strong>{money(i.amount)}</strong></div>
      <p>{day(i.occurred_on)}{i.description && `, “${i.description}”`}</p>
      <p><span class="tag">{SOURCE[i.source]}</span>{i.is_auto && <span class="tag">Tự ghép</span>}{i.duplicate_of && <span class="tag">Có thể trùng</span>}{i.occurred_on < d.settings.opening_date && <span class="tag">Trước ngày bắt đầu</span>}</p>
      <SignedPhotos photos={d.incomePhotos.filter((p) => p.income_id === i.id)} title="Ảnh giao dịch" now={n < EAGER} />
      <div class="actions"><button onClick={() => setEdit(i)}>{i.status === 'pending' ? 'Xem và xác nhận' : 'Sửa'}</button></div>
    </article>)}
    {edit && <IncomeEditor d={d} income={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await reload(); }} />}
  </>;
}

interface Part { id: string; student: string; campaign: string; amount: number | null; label: string }

function firstOwed(d: Data, student: string, income?: string) {
  const open = d.campaigns.filter((c) => c.is_open);
  return (open.filter((c) => dueOf(d, c.id, student) > paidOf(d, c.id, student, income)).at(-1) ?? open[0] ?? d.campaigns[0])?.id ?? '';
}

function IncomeEditor({ d, income, onClose, onDone }: { d: Data; income: Income | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [date, setDate] = useState(income?.occurred_on ?? today());
  const [amount, setAmount] = useState<number | null>(income?.amount ?? null);
  const [desc, setDesc] = useState(income?.description ?? '');
  const [parts, setParts] = useState<Part[]>(() => {
    const old = d.allocations.filter((a) => a.income_id === income?.id);
    if (old.length) return old.map((a) => ({ id: a.id, student: a.student_id ?? 'other', campaign: a.campaign_id ?? '', amount: a.amount, label: a.label }));
    const s = income?.suggested_student_ids.length === 1 ? income.suggested_student_ids[0] : '';
    return [{ id: 'dau', student: s, campaign: s ? firstOwed(d, s) : '', amount: income?.amount ?? null, label: '' }];
  });
  const photos = d.incomePhotos.filter((p) => p.income_id === income?.id);
  const [files, setFiles] = useState<File[]>([]);
  const [drop, setDrop] = useState<string[]>([]);
  const [newId] = useState(() => crypto.randomUUID()); // lưu lại lần nữa vẫn là cùng một khoản
  const touched = useRef(false); // đã gọi ghi sổ, có thể đã ghi dù chưa nhận được trả lời
  const [similar, setSimilar] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  const locked = income?.source === 'email';
  const dup = d.incomes.find((i) => i.id === income?.duplicate_of);
  const sum = parts.reduce((n, p) => n + (p.amount ?? 0), 0);
  const set = (k: number, p: Partial<Part>) => { setSimilar(null); setParts(parts.map((x, i) => (i === k ? { ...x, ...p } : x))); };
  const setTotal = (n: number | null) => { setSimilar(null); setAmount(n); if (parts.length === 1) setParts([{ ...parts[0], amount: n }]); };
  const rpc = (fn: string, args: object) => run(async () => { discardUploads(files); touched.current = true; check(await sb.rpc(fn, args)); await onDone(); });
  const close = () => { if (touched.current) { onDone(); return; } discardUploads(files); onClose(); };

  const save = (force: boolean) => run(async () => {
    if (!amount) throw new Error(BAD_AMOUNT);
    for (const p of parts) {
      if (!p.student) throw new Error('Chọn học sinh cho từng phần');
      if (p.student !== 'other' && !p.campaign) throw new Error('Chọn đợt thu. Nếu chưa có, hãy tạo ở mục Đợt thu.');
      if (!p.amount) throw new Error('Nhập số tiền cho từng phần');
    }
    if (sum !== amount) throw new Error(`Các phần cộng lại là ${money(sum)}, cần bằng ${money(amount)}`);
    if (!force && !sureAmount(amount)) return;
    const paths = await uploadPhotos(files);
    touched.current = true;
    const r = check(await sb.rpc('save_income', {
      p_id: income?.id ?? null, p_new_id: newId, p_occurred_on: date, p_amount: amount, p_description: desc, p_force: force,
      p_allocs: parts.map((p) => (p.student === 'other' ? { amount: p.amount, label: p.label } : { student_id: p.student, campaign_id: p.campaign, amount: p.amount })),
    }));
    if (r.status === 'possible_duplicate') { touched.current = false; setSimilar(r.id); return; }
    const from = nextPosition(photos);
    if (files.length) check(await sb.from('income_photos').upsert(paths.map((path, i) => ({ income_id: r.id, path, position: from + i })), { onConflict: 'path', ignoreDuplicates: true }));
    if (drop.length) check(await sb.from('income_photos').delete().in('id', drop));
    dropFiles(photos.filter((p) => drop.includes(p.id)).map((p) => p.path));
    await onDone();
  });
  const sim = d.incomes.find((i) => i.id === similar);

  return <Dialog title={income ? 'Khoản thu' : 'Thêm khoản thu'} busy={busy} guard onClose={close}>
    {dup && <div class="warn"><p>Có thể trùng với khoản đã có: {existing(d, dup)}.</p>{dup.status === 'ignored' ? <p>Nếu đúng là khoản đã bỏ, chọn “Không phải tiền đóng góp” bên dưới.</p> : income!.status === 'pending' && <div class="actions"><button disabled={busy} onClick={() => rpc('merge_income', { p_duplicate: income!.id, p_into: dup.id })}>Đúng là một khoản, gộp lại</button></div>}<p>Nếu là hai khoản khác nhau, chọn học sinh rồi xác nhận bên dưới.</p></div>}
    <form onSubmit={(e) => { e.preventDefault(); save(false); }}>
      <div class="two">
        <Field label="Số tiền"><MoneyInput value={amount} onChange={setTotal} disabled={locked} /></Field>
        <Field label="Ngày"><input type="date" required min="2020-01-01" disabled={locked} value={date} onInput={(e) => { setSimilar(null); setDate(e.currentTarget.value); }} /></Field>
      </div>
      <Field label="Nội dung"><input value={desc} disabled={locked} onInput={(e) => setDesc(e.currentTarget.value)} /></Field>
      {parts.map((p, k) => <div class="alloc" key={p.id}>
        <select aria-label="Học sinh" value={p.student} onChange={(e) => { const s = e.currentTarget.value; set(k, { student: s, campaign: s && s !== 'other' ? firstOwed(d, s, income?.id) : '' }); }}>
          <option value="">Chọn học sinh</option>
          {d.students.filter((s) => s.is_active || s.id === p.student).map((s) => <option value={s.id}>{income?.suggested_student_ids.includes(s.id) ? `${s.full_name} (gợi ý)` : s.full_name}</option>)}
          <option value="other">Thu khác (ủng hộ, lãi…)</option>
        </select>
        {p.student === 'other'
          ? <input aria-label="Tên khoản thu khác" placeholder="Ví dụ: Ủng hộ Trung thu (phụ huynh sẽ thấy)" value={p.label} onInput={(e) => set(k, { label: e.currentTarget.value })} />
          : p.student && <select aria-label="Đợt thu" value={p.campaign} onChange={(e) => set(k, { campaign: e.currentTarget.value })}><option value="">Chọn đợt thu</option>{d.campaigns.map((c) => <option value={c.id}>{c.name}, còn thiếu {money(Math.max(0, dueOf(d, c.id, p.student) - paidOf(d, c.id, p.student, income?.id)))}</option>)}</select>}
        {parts.length > 1 && <div class="two"><MoneyInput aria-label="Số tiền phần này" value={p.amount} onChange={(n) => set(k, { amount: n })} /><button type="button" onClick={() => { const rest = parts.filter((_, i) => i !== k); setParts(rest.length === 1 ? [{ ...rest[0], amount }] : rest); }}>Bỏ phần này</button></div>}
      </div>)}
      <button type="button" class="plain" onClick={() => setParts([...parts, { id: crypto.randomUUID(), student: '', campaign: '', amount: amount && amount > sum ? amount - sum : null, label: '' }])}>Chia cho nhiều bạn hoặc nhiều đợt</button>
      <PhotoEdit label="Ảnh giao dịch, chỉ bạn xem được" photos={photos} drop={drop} setDrop={setDrop} files={files} setFiles={(f) => { setFiles(f); setError(''); }} />
      <ErrorText text={error} />
      {similar ? <div class="warn"><p>Đã có khoản giống vậy{sim ? `: ${existing(d, sim)}` : ' vừa được nhập'}.</p><div class="actions">{income && income.status !== 'confirmed' && sim?.status !== 'ignored' && <button type="button" disabled={busy} onClick={() => rpc('merge_income', { p_duplicate: income.id, p_into: similar })}>Đúng là một khoản, gộp lại</button>}<button type="button" disabled={busy} onClick={() => save(true)}>{income ? 'Là hai khoản, vẫn xác nhận' : 'Vẫn thêm khoản mới'}</button>{!income && <button type="button" onClick={close}>Không thêm</button>}</div></div>
        : <div class="actions">
          <button class="primary" disabled={busy}>{busy ? 'Đang lưu…' : income?.status === 'pending' ? 'Xác nhận khoản thu' : 'Lưu khoản thu'}</button>
          {income && income.status !== 'ignored' && income.source !== 'manual' && <button type="button" disabled={busy} onClick={() => confirm('Bỏ khoản này khỏi sổ? Phần đã chia cho học sinh sẽ bị xóa.') && rpc('set_income_status', { p_id: income.id, p_status: 'ignored' })}>Không phải tiền đóng góp</button>}
          {income?.source === 'manual' && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa khoản thu này và ảnh kèm theo?') && run(async () => {
            touched.current = true;
            check(await sb.rpc('delete_income', { p_id: income.id }));
            dropFiles(photos.map((p) => p.path));
            await onDone();
          })}>Xóa khoản thu</button>}
        </div>}
    </form>
  </Dialog>;
}
