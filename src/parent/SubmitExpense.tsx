import { useEffect, useRef, useState } from 'preact/hooks';
import { today } from '../lib/format';
import { shrink } from '../lib/image';
import { callFunction } from '../lib/parentApi';
import { BAD_AMOUNT, Dialog, ErrorText, Field, MoneyInput, PhotoPicker, sureAmount, useAction } from '../ui';

export function SubmitExpense({ token, campaigns, open, onClose }: { token: string; campaigns: { id: string; name: string }[]; open: boolean; onClose: (sent: boolean) => void }) {
  const [key] = useState(() => crypto.randomUUID()); // gửi lại vẫn là cùng một khoản
  const [who, setWho] = useState('');
  const [date, setDate] = useState(today());
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [campaign, setCampaign] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sent, setSent] = useState(false);
  const { busy, error, setError, run } = useAction();
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (sent) ok.current?.focus(); }, [sent]);
  if (!open) return null;

  if (sent) return <Dialog title="Đã gửi, chờ duyệt" onClose={() => onClose(true)}><p>Khoản chi sẽ hiện trên trang sau khi người phụ trách duyệt.</p><div class="actions"><button ref={ok} class="primary" onClick={() => onClose(true)}>Xong</button></div></Dialog>;
  return <Dialog title="Gửi khoản chi" busy={busy} onClose={() => onClose(false)}>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => {
      if (!who.trim() || !title.trim()) throw new Error('Nhập người gửi và đã mua gì');
      if (!amount) throw new Error(BAD_AMOUNT);
      if (!files.length) throw new Error('Thêm ít nhất một ảnh hóa đơn hoặc đồ đã mua');
      if (!sureAmount(amount)) return;
      const f = new FormData();
      for (const [k, v] of Object.entries({ token, client_key: key, submitted_by: who, spent_on: date, title, amount: String(amount), note, campaign_id: campaign })) f.set(k, v);
      for (const [i, x] of files.entries()) f.append('photos', await shrink(x), `${i}.jpg`);
      await callFunction('parent-api', f, token);
      setSent(true);
    }); }}>
      <Field label="Người gửi"><input required maxLength={100} value={who} placeholder="Ví dụ: mẹ bạn Khôi" onInput={(e) => setWho(e.currentTarget.value)} /></Field>
      <Field label="Đã mua gì"><input required maxLength={200} value={title} placeholder="Ví dụ: bánh liên hoan" onInput={(e) => setTitle(e.currentTarget.value)} /></Field>
      <div class="two">
        <Field label="Số tiền"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày mua"><input type="date" required min="2020-01-01" max={today()} value={date} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
      </div>
      {campaigns.length > 0 && <Field label="Chi cho đợt thu nào"><select value={campaign} onChange={(e) => setCampaign(e.currentTarget.value)}><option value="">Không rõ hoặc dùng chung</option>{campaigns.map((c) => <option value={c.id}>{c.name}</option>)}</select></Field>}
      <PhotoPicker files={files} onChange={(f) => { setFiles(f); setError(''); }} max={10} />
      <Field label="Ghi chú (nếu có)"><textarea maxLength={1000} rows={2} value={note} onInput={(e) => setNote(e.currentTarget.value)} /></Field>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi khoản chi'}</button></div>
    </form>
  </Dialog>;
}
