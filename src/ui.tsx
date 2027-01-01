import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { money, parseMoney } from './lib/format';
import { forget, shrink } from './lib/image';
import { typeMoney } from './lib/moneyInput';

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
      const el = e.currentTarget;
      const t = typeMoney(text, el.value, el.selectionStart ?? el.value.length);
      el.value = t.text; el.setSelectionRange(t.caret, t.caret);
      setText(t.text); onChange(parse(t.text));
    }} />;
}

/** Số dưới 1.000 đ thường là gõ thiếu số 0 (150 thay vì 150.000). */
export const sureAmount = (n: number) => n >= 1000 || confirm(`Số tiền là ${money(n)}, đúng không?`);
export const BAD_AMOUNT = 'Số tiền chưa đúng. Nhập đủ các chữ số, ví dụ 250.000';

/** busy: đang lưu thì không đóng được, để không lỡ mất báo lỗi. guard: đã nhập dở thì hỏi trước khi đóng. */
export function Dialog({ title, onClose, busy, guard, children }: { title: string; onClose: () => void; busy?: boolean; guard?: boolean; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const may = () => !busy && (!guard || !dirty.current || confirm('Đóng và bỏ những gì vừa nhập?'));
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onInput={() => { dirty.current = true; }}
    onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); if (may()) onClose(); }}
    onClose={(e) => { if (e.target !== ref.current) return; if (may()) onClose(); else ref.current?.showModal(); }}>
    <div class="dialog-head"><h2>{title}</h2><button type="button" class="plain" disabled={busy} onClick={() => may() && onClose()}>Đóng</button></div>
    {children}
  </dialog>;
}

export function PhotoPicker({ label = 'Ảnh hóa đơn, đồ đã mua', files, onChange, max }: { label?: string; files: File[]; onChange: (f: File[]) => void; max: number }) {
  const [urls, setUrls] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState<File[]>([]);
  const [over, setOver] = useState(0);
  useEffect(() => { const u = files.map((f) => URL.createObjectURL(f)); setUrls(u); return () => u.forEach(URL.revokeObjectURL); }, [files]);
  return <div class="field">
    <span id="photo-label">{label} (tối đa {max})</span>
    <div class="photos" ref={box}>
      {urls.map((u, i) => <button type="button" class="photo" key={u} aria-label={`Bỏ ảnh ${i + 1}${bad.includes(files[i]) ? ', ảnh không đọc được' : ''}`} onClick={() => {
        forget(files[i]); setOver(0); onChange(files.filter((_, j) => j !== i));
        box.current?.querySelector('input')?.focus();
      }}>{bad.includes(files[i]) ? <b class="bad">Không đọc được</b> : <img src={u} alt="" />}<i>Bỏ</i></button>)}
      {files.length < max && <label class="photo add">Thêm ảnh
        <input type="file" accept="image/*" multiple aria-labelledby="photo-label" onChange={(e) => {
          const all = [...files, ...Array.from(e.currentTarget.files ?? [])];
          const next = all.slice(0, max);
          setOver(all.length - next.length);
          next.forEach((f) => shrink(f).catch(() => setBad((b) => [...b, f])));
          onChange(next); e.currentTarget.value = '';
        }} /></label>}
    </div>
    {over > 0 && <small role="status">Chỉ nhận tối đa {max} ảnh, đã bỏ bớt {over} ảnh chọn sau.</small>}
    {files.some((f) => bad.includes(f)) && <p class="error" role="alert">Có ảnh không đọc được. Bấm vào ảnh đó để bỏ, rồi chọn ảnh JPG hoặc PNG.</p>}
  </div>;
}

/** Khoản cũ chỉ tải ảnh khi bấm xem, để trang mở nhanh và đỡ tốn dung lượng. */
export const EAGER = 5;
export function Later({ count, now, children }: { count: number; now: boolean; children: ComponentChildren }) {
  const [show, setShow] = useState(now);
  if (!count) return null;
  return show ? <>{children}</> : <button type="button" class="plain left" onClick={() => setShow(true)}>Xem {count} ảnh</button>;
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
  const running = useRef(false); // chạm hai lần liền nhau trước khi nút kịp mờ đi
  const run = async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String((e as { message?: string }).message ?? e)); }
    finally { running.current = false; setBusy(false); }
  };
  return { busy, error, setError, run };
}
export const ErrorText = ({ text }: { text: string }) => (text ? <p class="error" role="alert">{text}</p> : null);
