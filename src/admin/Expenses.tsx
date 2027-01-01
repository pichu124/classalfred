import { useRef, useState } from 'preact/hooks';
import { day, money, today } from '../lib/format';
import { BAD_AMOUNT, Dialog, EAGER, ErrorText, Field, MoneyInput, sureAmount, useAction } from '../ui';
import type { Props } from './Admin';
import { PhotoEdit, SignedPhotos } from './photos';
import { check, discardUploads, dropFiles, sb, uploadPhotos, type Data, type Expense } from './data';

export function ExpenseList({ d, reload, rows, canAdd }: Props & { rows: Expense[]; canAdd?: boolean }) {
  const [edit, setEdit] = useState<Expense | 'new' | null>(null);
  const { busy, error, run } = useAction();
  const status = (e: Expense, s: Expense['status']) => run(async () => {
    // Chỉ duyệt đúng bản đang nhìn thấy: người gửi có thể vừa sửa.
    const hit = check(await sb.from('expenses').update({ status: s }).eq('id', e.id).eq('revision', e.revision).select('id'));
    await reload();
    if (!hit?.length) throw new Error(`Khoản "${e.title}" vừa được thay đổi nên chưa ghi lựa chọn của bạn. Xem lại số mới rồi bấm lại.`);
  });
  const waiting = rows.filter((e) => e.status === 'pending');
  const rejectAll = () => confirm(`Từ chối cả ${waiting.length} khoản đang chờ duyệt?`) && run(async () => {
    check(await sb.from('expenses').update({ status: 'rejected' }).in('id', waiting.map((e) => e.id)).eq('status', 'pending'));
    await reload();
  });
  return <>
    {canAdd && <button class="primary wide" onClick={() => setEdit('new')}>Thêm khoản chi</button>}
    {canAdd && !rows.length && <p class="empty">Chưa có khoản chi nào.</p>}
    <ErrorText text={error} />
    {waiting.length >= 5 && <button class="danger wide" disabled={busy} onClick={rejectAll}>Từ chối cả {waiting.length} khoản đang chờ</button>}
    {rows.map((e, i) => <article class="expense" key={e.id}>
      <div class="row"><h3>{e.title}</h3><strong>{money(e.amount)}</strong></div>
      <p>{day(e.spent_on)}{e.submitted_by && `, ${e.submitted_by} gửi`}</p>
      {(e.status !== 'approved' || e.spent_on < d.settings.opening_date) && <p>{e.status === 'pending' && <span class="tag">Chờ duyệt</span>}{e.status === 'rejected' && <span class="tag">Đã từ chối</span>}{e.spent_on < d.settings.opening_date && <span class="tag">Trước ngày bắt đầu</span>}</p>}
      <p>{e.campaign_id ? `Chi cho đợt: ${d.campaigns.find((c) => c.id === e.campaign_id)?.name}` : 'Dùng chung, không thuộc đợt nào'}</p>
      {e.note && <p class="wrap">{e.note}</p>}
      <SignedPhotos photos={d.photos.filter((p) => p.expense_id === e.id)} title={e.title} now={i < EAGER} />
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
  const touched = useRef(false); // đã gọi ghi sổ, có thể đã ghi dù chưa nhận được trả lời
  const photos = d.photos.filter((p) => p.expense_id === expense?.id);
  const { busy, error, setError, run } = useAction();
  const close = () => { if (touched.current) { onDone(); return; } discardUploads(files); onClose(); };
  return <Dialog title={expense ? 'Sửa khoản chi' : 'Thêm khoản chi'} busy={busy} guard onClose={close}>
    <form onSubmit={(ev) => { ev.preventDefault(); run(async () => {
      if (!amount) throw new Error(BAD_AMOUNT);
      if (!sureAmount(amount)) return;
      const paths = await uploadPhotos(files);
      touched.current = true;
      check(await sb.rpc('save_expense', {
        p_id: id, p_new: !expense, p_revision: expense?.revision ?? 0, p_spent_on: date, p_title: title, p_amount: amount, p_note: note,
        p_campaign_id: campaign === 'none' ? null : campaign, p_add: paths, p_drop: drop,
      }));
      dropFiles(photos.filter((p) => drop.includes(p.id)).map((p) => p.path));
      await onDone();
    }); }}>
      <Field label="Đã mua gì"><input required maxLength={200} value={title} onInput={(e) => setTitle(e.currentTarget.value)} /></Field>
      <div class="two">
        <Field label="Số tiền"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày mua"><input type="date" required min="2020-01-01" value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
      </div>
      <Field label="Chi cho đợt thu nào"><select required value={campaign} onChange={(e) => setCampaign(e.currentTarget.value)}><option value="">Chọn đợt thu</option>{d.campaigns.map((c) => <option value={c.id}>{c.name}</option>)}<option value="none">Dùng chung, không thuộc đợt nào</option></select></Field>
      <Field label="Ghi chú (phụ huynh sẽ thấy)"><textarea maxLength={1000} rows={2} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
      <PhotoEdit label="Ảnh hóa đơn, đồ đã mua" photos={photos} drop={drop} setDrop={setDrop} files={files} setFiles={(f) => { setFiles(f); setError(''); }} />
      <ErrorText text={error} />
      <div class="actions">
        <button class="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu khoản chi'}</button>
        {expense && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa khoản chi này và ảnh kèm theo?') && run(async () => {
          touched.current = true;
          check(await sb.from('expenses').delete().eq('id', expense.id));
          dropFiles(photos.map((p) => p.path));
          await onDone();
        })}>Xóa khoản chi</button>}
      </div>
    </form>
  </Dialog>;
}
