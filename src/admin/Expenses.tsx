import { useState } from 'preact/hooks';
import { day, money, today } from '../lib/format';
import { Dialog, ErrorText, Field, MoneyInput, useAction } from '../ui';
import type { Props } from './Admin';
import { PhotoEdit, SignedPhotos } from './photos';
import { check, nextPosition, removePhotos, sb, uploadPhotos, type Data, type Expense } from './data';

export function ExpenseList({ d, reload, rows, canAdd }: Props & { rows: Expense[]; canAdd?: boolean }) {
  const [edit, setEdit] = useState<Expense | 'new' | null>(null);
  const { busy, error, run } = useAction();
  const status = (e: Expense, s: Expense['status']) => run(async () => { check(await sb.from('expenses').update({ status: s }).eq('id', e.id)); await reload(); });
  return <>
    {canAdd && <button class="primary wide" onClick={() => setEdit('new')}>Thêm khoản chi</button>}
    {canAdd && !rows.length && <p class="empty">Chưa có khoản chi nào.</p>}
    <ErrorText text={error} />
    {rows.map((e) => <article class="expense" key={e.id}>
      <div class="row"><h3>{e.title}</h3><strong>{money(e.amount)}</strong></div>
      <p>{day(e.spent_on)}{e.submitted_by && `, ${e.submitted_by} gửi`}</p>
      {(e.status !== 'approved' || e.spent_on < d.settings.opening_date) && <p>{e.status === 'pending' && <span class="tag">Chờ duyệt</span>}{e.status === 'rejected' && <span class="tag">Đã từ chối</span>}{e.spent_on < d.settings.opening_date && <span class="tag">Trước ngày bắt đầu</span>}</p>}
      <p>{e.campaign_id ? `Chi cho đợt: ${d.campaigns.find((c) => c.id === e.campaign_id)?.name}` : 'Dùng chung, không thuộc đợt nào'}</p>
      {e.note && <p class="wrap">{e.note}</p>}
      <SignedPhotos photos={d.photos.filter((p) => p.expense_id === e.id)} title={e.title} />
      <div class="actions">
        {e.status !== 'approved' && <button class="primary" disabled={busy} onClick={() => status(e, 'approved')}>Duyệt</button>}
        <button onClick={() => setEdit(e)}>Sửa</button>
        {e.status === 'pending' && <button class="danger" disabled={busy} onClick={() => status(e, 'rejected')}>Từ chối</button>}
      </div>
    </article>)}
    {edit && <ExpenseEditor d={d} expense={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await reload(); }} />}
  </>;
}

function ExpenseEditor({ d, expense, onClose, onDone }: { d: Data; expense: Expense | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [date, setDate] = useState(expense?.spent_on ?? today());
  const [title, setTitle] = useState(expense?.title ?? '');
  const [amount, setAmount] = useState<number | null>(expense?.amount ?? null);
  const [campaign, setCampaign] = useState(expense ? expense.campaign_id ?? 'none' : d.campaigns.length ? '' : 'none');
  const [note, setNote] = useState(expense?.note ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [drop, setDrop] = useState<string[]>([]);
  const [id] = useState(expense?.id ?? crypto.randomUUID()); // lưu lại lần nữa vẫn là cùng một khoản
  const [touched, setTouched] = useState(false);
  const photos = d.photos.filter((p) => p.expense_id === expense?.id);
  const { busy, error, run } = useAction();
  return <Dialog title={expense ? 'Sửa khoản chi' : 'Thêm khoản chi'} onClose={() => (touched ? onDone() : onClose())}>
    <form onSubmit={(ev) => { ev.preventDefault(); run(async () => {
      if (!amount) throw new Error('Nhập số tiền, ví dụ 250.000');
      const row = { spent_on: date, title: title.trim(), amount, note, campaign_id: campaign === 'none' ? null : campaign };
      const paths = await uploadPhotos(files);
      setTouched(true);
      check(await sb.from('expenses').upsert({ id, ...row }));
      const from = nextPosition(photos);
      if (paths.length) check(await sb.from('expense_photos').insert(paths.map((path, i) => ({ expense_id: id, path, position: from + i }))));
      await removePhotos('expense_photos', photos.filter((p) => drop.includes(p.id)));
      await onDone();
    }); }}>
      <Field label="Đã mua gì"><input required maxLength={200} value={title} onInput={(e) => setTitle(e.currentTarget.value)} /></Field>
      <div class="two">
        <Field label="Số tiền"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày mua"><input type="date" required value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
      </div>
      <Field label="Chi cho đợt thu nào"><select required value={campaign} onChange={(e) => setCampaign(e.currentTarget.value)}><option value="">Chọn đợt thu</option>{d.campaigns.map((c) => <option value={c.id}>{c.name}</option>)}<option value="none">Dùng chung, không thuộc đợt nào</option></select></Field>
      <Field label="Ghi chú (phụ huynh sẽ thấy)"><textarea maxLength={1000} rows={2} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
      <PhotoEdit label="Ảnh hóa đơn, đồ đã mua" photos={photos} drop={drop} setDrop={setDrop} files={files} setFiles={setFiles} />
      <ErrorText text={error} />
      <div class="actions">
        <button class="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu khoản chi'}</button>
        {expense && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa khoản chi này và ảnh kèm theo?') && run(async () => {
          await removePhotos('expense_photos', photos);
          check(await sb.from('expenses').delete().eq('id', expense.id));
          await onDone();
        })}>Xóa khoản chi</button>}
      </div>
    </form>
  </Dialog>;
}
