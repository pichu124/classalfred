import { useEffect, useState } from 'preact/hooks';
import { day, money, today } from '../lib/format';
import { Dialog, ErrorText, Field, MoneyInput, PhotoPicker, Photos, useAction } from '../ui';
import type { Props } from './Admin';
import { check, removePhotos, sb, signPhotos, uploadPhotos, type Data, type Expense } from './data';

function SignedPhotos({ d, e }: { d: Data; e: Expense }) {
  const paths = d.photos.filter((p) => p.expense_id === e.id).map((p) => p.path);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { signPhotos(paths).then(setUrls, () => setUrls([])); }, [paths.join()]);
  return <Photos urls={urls} title={e.title} />;
}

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
      {e.note && <p class="wrap">{e.note}</p>}
      <SignedPhotos d={d} e={e} />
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
  const [note, setNote] = useState(expense?.note ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const [drop, setDrop] = useState<string[]>([]);
  const [id] = useState(expense?.id ?? crypto.randomUUID()); // lưu lại lần nữa vẫn là cùng một khoản
  const [touched, setTouched] = useState(false);
  const [urls, setUrls] = useState<string[]>([]);
  const photos = d.photos.filter((p) => p.expense_id === expense?.id);
  useEffect(() => { signPhotos(photos.map((p) => p.path)).then(setUrls, () => {}); }, []);
  const { busy, error, run } = useAction();
  return <Dialog title={expense ? 'Sửa khoản chi' : 'Thêm khoản chi'} onClose={() => (touched ? onDone() : onClose())}>
    <form onSubmit={(ev) => { ev.preventDefault(); run(async () => {
      if (!amount) throw new Error('Nhập số tiền, ví dụ 250.000');
      const row = { spent_on: date, title: title.trim(), amount, note };
      const paths = await uploadPhotos(files);
      setTouched(true);
      check(await sb.from('expenses').upsert({ id, ...row }));
      const from = Math.max(-1, ...photos.map((p) => p.position)) + 1;
      if (paths.length) check(await sb.from('expense_photos').insert(paths.map((path, i) => ({ expense_id: id, path, position: from + i }))));
      await removePhotos(photos.filter((p) => drop.includes(p.id)));
      await onDone();
    }); }}>
      <Field label="Đã mua gì"><input required maxLength={200} value={title} onInput={(e) => setTitle(e.currentTarget.value)} /></Field>
      <div class="two">
        <Field label="Số tiền"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày mua"><input type="date" required value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
      </div>
      <Field label="Ghi chú (phụ huynh sẽ thấy)"><textarea maxLength={1000} rows={2} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
      {photos.length > 0 && urls.length === photos.length && <div class="photos">{photos.map((p, i) => !drop.includes(p.id) && <button type="button" class="photo" key={p.id} aria-label={`Bỏ ảnh đã có ${i + 1}`} onClick={() => setDrop([...drop, p.id])}><img src={urls[i]} alt="" /><i>Bỏ</i></button>)}</div>}
      <PhotoPicker files={files} onChange={setFiles} max={Math.max(0, 10 - photos.length + drop.length)} />
      <ErrorText text={error} />
      <div class="actions">
        <button class="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu khoản chi'}</button>
        {expense && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa khoản chi này và ảnh kèm theo?') && run(async () => {
          await removePhotos(photos);
          check(await sb.from('expenses').delete().eq('id', expense.id));
          await onDone();
        })}>Xóa khoản chi</button>}
      </div>
    </form>
  </Dialog>;
}
