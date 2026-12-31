import { shrink } from './lib/image';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { money, parseMoney } from './lib/format';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ComponentChildren }) {
  return <label class="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function MoneyInput({ value, onChange, zero, ...rest }: { value: number | null; onChange: (n: number | null) => void; zero?: boolean; 'aria-label'?: string; disabled?: boolean }) {
  const show = (n: number | null) => (n === null ? '' : new Intl.NumberFormat('vi-VN').format(n));
  const [text, setText] = useState(show(value));
  const parse = (t: string) => (zero && t.trim() === '0' ? 0 : parseMoney(t));
  useEffect(() => { if (parse(text) !== value && !(value === null && text)) setText(show(value)); }, [value]);
  return <input {...rest} class="money-input" inputMode="numeric" placeholder="0" value={text}
    onInput={(e) => {
      const digits = e.currentTarget.value.replace(/[.,\s]/g, '');
      const t = /^\d+$/.test(digits) ? show(Number(digits)) : e.currentTarget.value;
      setText(t); onChange(parse(t));
    }} />;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} aria-label={title}>
    <div class="dialog-head"><h2>{title}</h2><button type="button" class="plain" onClick={onClose}>Đóng</button></div>
    {children}
  </dialog>;
}

export function PhotoPicker({ label = 'Ảnh hóa đơn, đồ đã mua', files, onChange, max }: { label?: string; files: File[]; onChange: (f: File[]) => void; max: number }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { const u = files.map((f) => URL.createObjectURL(f)); setUrls(u); return () => u.forEach(URL.revokeObjectURL); }, [files]);
  return <div class="field">
    <span id="photo-label">{label} (tối đa {max})</span>
    <div class="photos">
      {urls.map((u, i) => <button type="button" class="photo" key={u} aria-label={`Bỏ ảnh ${i + 1}`} onClick={() => onChange(files.filter((_, j) => j !== i))}><img src={u} alt="" /><i>Bỏ</i></button>)}
      {files.length < max && <label class="photo add">Thêm ảnh
        <input type="file" accept="image/*" multiple aria-labelledby="photo-label" onChange={(e) => {
          const next = [...files, ...Array.from(e.currentTarget.files ?? [])].slice(0, max);
          next.forEach((f) => shrink(f).catch(() => {})); // lỗi sẽ báo khi gửi
          onChange(next); e.currentTarget.value = '';
        }} /></label>}
    </div>
  </div>;
}

export function Photos({ urls, title }: { urls: string[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!urls.length) return null;
  return <>
    <div class="photos">{urls.map((u, i) => <button type="button" class="photo" key={u} onClick={() => setOpen(i)}><img src={u} loading="lazy" alt={`${title}, ảnh ${i + 1}`} /></button>)}</div>
    {open !== null && <Dialog title={`Ảnh ${open + 1}/${urls.length}`} onClose={() => setOpen(null)}>
      <img class="full" src={urls[open]} alt={`${title}, ảnh ${open + 1}`} />
      {urls.length > 1 && <div class="actions"><button type="button" onClick={() => setOpen((open + urls.length - 1) % urls.length)}>Ảnh trước</button><button type="button" onClick={() => setOpen((open + 1) % urls.length)}>Ảnh sau</button></div>}
    </Dialog>}
  </>;
}

/** Nhãn vở: phần đầu của cả trang phụ huynh lẫn trang quản lý. */
export function Label({ name, s }: { name: string; s: { balance: number; income: number; expense: number; opening: number; opening_date: string } }) {
  const [, m] = s.opening_date.split('-');
  return <header class="cover"><div class="label">
    <h1>Đóng góp hoạt động<br />{name.replace(/^Lớp/, 'lớp')}</h1>
    <dl>
      <div class="big"><dt>Còn lại</dt><dd>{money(s.balance)}</dd></div>
      {s.opening !== 0 && <div><dt>Có sẵn đến {`${s.opening_date.slice(8, 10)}/${m}`}</dt><dd>{money(s.opening)}</dd></div>}
      <div><dt>Đã thu</dt><dd>{money(s.income)}</dd></div>
      <div><dt>Đã chi</dt><dd>{money(s.expense)}</dd></div>
    </dl>
  </div></header>;
}

/** Chạy một thao tác, khóa nút khi đang chạy và giữ lỗi để hiện ra. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String((e as { message?: string }).message ?? e)); }
    finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}
export const ErrorText = ({ text }: { text: string }) => (text ? <p class="error" role="alert">{text}</p> : null);
