import { useRef, useState } from 'preact/hooks';
import { campaignLine, day, money, today } from '../lib/format';
import { countPaid, payStatus, STATUS_TEXT } from '../lib/status';
import { BAD_AMOUNT, Dialog, ErrorText, Field, MoneyInput, sureAmount, useAction } from '../ui';
import type { Props } from './Admin';
import { ledgerCsv, saveFile } from './backup';
import { check, dueOf, loadAll, paidOf, sb, totalsOf, type Campaign, type Student } from './data';

const lines = (s: string, sep: RegExp) => s.split(sep).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);

export function Students({ d, reload }: Props) {
  const [edit, setEdit] = useState<Student | null>(null);
  const [bulk, setBulk] = useState<string | null>(null);
  const ids = useRef(new Map<string, string>()); // mã cho từng tên, để bấm lại không thêm hai lần
  const { busy, error, setError, run } = useAction();
  const close = () => { setBulk(null); setEdit(null); setError(''); if (ids.current.size) { ids.current.clear(); reload(); } };
  return <section>
    <button class="primary wide" onClick={() => setBulk('')}>Thêm học sinh</button>
    {!d.students.length && <p class="empty">Chưa có học sinh nào. Bạn có thể dán cả danh sách một lần.</p>}
    <ul class="ledger plainrows">{d.students.map((s) => <li key={s.id}><div><b>{s.full_name}</b>{!s.is_active && <> <span class="tag">Đã ẩn</span></>}{s.aliases.length > 0 && <p class="note" style="margin:0">{s.aliases.join(', ')}</p>}</div><button class="plain" onClick={() => setEdit(s)}>Sửa</button></li>)}</ul>
    {bulk !== null && <Dialog title="Thêm học sinh" busy={busy} guard onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const have = new Set(d.students.map((s) => s.full_name.toLowerCase()));
        const names = lines(bulk, /\n/).map((n) => n.replace(/^\d+\s*[.)\-:]?\s+|^\d+[.)]/, '').trim()).filter(Boolean); // bỏ số thứ tự khi dán danh sách
        const dup = names.find((n, i) => have.has(n.toLowerCase()) || names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) !== i);
        if (!names.length) throw new Error('Nhập ít nhất một tên');
        if (dup) throw new Error(`Tên "${dup}" bị lặp. Nếu lớp có hai bạn trùng tên, thêm dấu phân biệt, ví dụ "${dup} (A)".`);
        for (const n of names) if (!ids.current.has(n)) ids.current.set(n, crypto.randomUUID());
        check(await sb.from('students').upsert(names.map((full_name) => ({ id: ids.current.get(full_name), full_name })), { onConflict: 'id', ignoreDuplicates: true }));
        ids.current.clear(); setBulk(null); await reload();
      }); }}>
        <Field label="Họ và tên, mỗi dòng một bạn"><textarea rows={8} value={bulk} onInput={(e) => setBulk(e.currentTarget.value)} /></Field>
        <ErrorText text={error} />
        <div class="actions"><button class="primary" disabled={busy}>Thêm học sinh</button></div>
      </form></Dialog>}
    {edit && <Dialog title="Sửa học sinh" busy={busy} guard onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => {
        check(await sb.from('students').update({ full_name: String(f.get('n')).trim(), aliases: lines(String(f.get('a')), /[\n,]/), is_active: f.get('on') === 'on' }).eq('id', edit.id));
        setEdit(null); await reload();
      }); }}>
        <Field label="Họ và tên"><input name="n" required defaultValue={edit.full_name} /></Field>
        <Field label="Tên khác trong nội dung chuyển khoản" hint="Mỗi dòng một tên, ví dụ tên bố mẹ. Chỉ bạn thấy phần này. Tên từ hai chữ trở lên được dùng để tự ghép."><textarea name="a" rows={3} defaultValue={edit.aliases.join('\n')} /></Field>
        <label class="check"><input type="checkbox" name="on" defaultChecked={edit.is_active} />Đang học trong lớp</label>
        <ErrorText text={error} />
        <div class="actions"><button class="primary" disabled={busy}>Lưu học sinh</button></div>
      </form></Dialog>}
  </section>;
}

export function Campaigns({ d, reload }: Props) {
  const [edit, setEdit] = useState<Campaign | 'new' | null>(null);
  return <section>
    <button class="primary wide" onClick={() => setEdit('new')}>Tạo đợt thu</button>
    {!d.campaigns.length && <p class="empty">Chưa có đợt thu nào.</p>}
    {d.campaigns.map((c) => {
      // Cùng cách đếm với trang phụ huynh: bạn đã ẩn mà từng đóng thì vẫn tính.
      const rows = d.students.filter((s) => s.is_active || paidOf(d, c.id, s.id) > 0).map((s) => ({ s, st: payStatus(dueOf(d, c.id, s.id), paidOf(d, c.id, s.id)) }));
      const owing = rows.filter((r) => r.st === 'unpaid' || r.st === 'partial');
      return <article class="expense" key={c.id}>
        <div class="row"><h3>{c.name}</h3><strong>{money(c.amount)}</strong></div>
        <p>{c.is_open ? 'Đang thu' : 'Đã kết thúc'}{c.due_date && `, hạn ${day(c.due_date)}`}. {countPaid(rows.map((r) => r.st))}.</p>
        <p>{campaignLine(...totalsOf(d, c.id))}</p>
        {owing.length > 0 && <details><summary>Còn {owing.length} bạn</summary>{owing.map((r) => <p key={r.s.id}>{r.s.full_name}: {STATUS_TEXT[r.st].toLowerCase()}</p>)}</details>}
        <div class="actions"><button onClick={() => setEdit(c)}>Sửa đợt thu</button></div>
      </article>;
    })}
    {edit && <CampaignEditor d={d} c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await reload(); }} />}
  </section>;
}

function CampaignEditor({ d, c, onClose, onDone }: { d: Props['d']; c: Campaign | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState<number | null>(c?.amount ?? null);
  const [own, setOwn] = useState<{ id: string; student: string; amount: number | null }[]>(d.overrides.filter((o) => o.campaign_id === c?.id).map((o) => ({ id: o.student_id, student: o.student_id, amount: o.amount })));
  const { busy, error, run } = useAction();
  const [id] = useState(c?.id ?? crypto.randomUUID()); // lưu lại lần nữa vẫn là cùng một đợt
  const touched = useRef(false);
  const set = (k: number, p: Partial<(typeof own)[0]>) => setOwn(own.map((x, i) => (i === k ? { ...x, ...p } : x)));
  return <Dialog title={c ? 'Sửa đợt thu' : 'Tạo đợt thu'} busy={busy} guard onClose={() => (touched.current ? onDone() : onClose())}>
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => {
      if (!amount) throw new Error(BAD_AMOUNT);
      if (own.some((o) => !o.student || o.amount === null)) throw new Error('Chọn học sinh và nhập mức riêng (0 là được miễn)');
      if (new Set(own.map((o) => o.student)).size !== own.length) throw new Error('Một học sinh đang có hai mức riêng');
      if (!sureAmount(amount)) return;
      touched.current = true;
      check(await sb.rpc('save_campaign', {
        p_id: id, p_name: f.get('n'), p_amount: amount, p_start: f.get('s') || null, p_due: f.get('d') || null, p_open: f.get('on') === 'on',
        p_overrides: own.map((o) => ({ student_id: o.student, amount: o.amount })),
      }));
      await onDone();
    }); }}>
      <Field label="Tên đợt thu"><input name="n" required defaultValue={c?.name} placeholder="Ví dụ: Hoạt động học kỳ 2" /></Field>
      <Field label="Số tiền mỗi bạn"><MoneyInput value={amount} onChange={setAmount} /></Field>
      <div class="two"><Field label="Ngày bắt đầu"><input type="date" name="s" defaultValue={c?.start_date ?? ''} /></Field><Field label="Hạn đóng"><input type="date" name="d" defaultValue={c?.due_date ?? ''} /></Field></div>
      <label class="check"><input type="checkbox" name="on" defaultChecked={c?.is_open ?? true} />Đang thu</label>
      {own.map((o, k) => <div class="alloc" key={o.id}>
        <select aria-label="Học sinh có mức riêng" value={o.student} onChange={(e) => set(k, { student: e.currentTarget.value })}><option value="">Chọn học sinh</option>{d.students.map((s) => <option value={s.id}>{s.full_name}</option>)}</select>
        <div class="two"><MoneyInput zero aria-label="Mức riêng" value={o.amount} onChange={(n) => set(k, { amount: n })} /><button type="button" onClick={() => setOwn(own.filter((_, i) => i !== k))}>Bỏ mức riêng</button></div>
      </div>)}
      <button type="button" class="plain" onClick={() => setOwn([...own, { id: crypto.randomUUID(), student: '', amount: 0 }])}>Miễn hoặc đổi mức cho một bạn</button>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>Lưu đợt thu</button>
        {c && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa đợt thu này? Khoản chi của đợt này vẫn được giữ.') && run(async () => { check(await sb.from('campaigns').delete().eq('id', c.id)); await onDone(); })}>Xóa đợt thu</button>}</div>
    </form>
  </Dialog>;
}

export function SettingsPage({ d, reload }: Props) {
  const s = d.settings;
  const link = `${location.origin}${location.pathname}#xem=${s.view_token}`;
  const [neg, setNeg] = useState(s.opening_balance < 0);
  const [opening, setOpening] = useState<number | null>(Math.abs(s.opening_balance));
  const [msg, setMsg] = useState<['link' | 'info' | 'copy', string]>(['link', '']);
  const share = useAction(), info = useAction(), copy = useAction();
  const note = (where: typeof msg[0], a: typeof info) => <><ErrorText text={a.error} />{!a.error && msg[0] === where && msg[1] && <p role="status">{msg[1]}</p>}</>;
  return <section>
    <h2>Link cho phụ huynh</h2>
    <p class="lead">Ai có link này đều xem được sổ thu chi và gửi được khoản chi.</p>
    <input readOnly aria-label="Link cho phụ huynh" value={link} onFocus={(e) => e.currentTarget.select()} />
    <div class="actions">
      <button class="primary" onClick={() => share.run(async () => {
        try { await navigator.clipboard.writeText(link); } catch { throw new Error('Máy không cho chép tự động. Bấm giữ vào ô link ở trên rồi chọn Sao chép.'); }
        setMsg(['link', 'Đã chép link']);
      })}>Chép link</button>
      <button disabled={share.busy} onClick={() => confirm('Đổi link? Link cũ sẽ không mở được nữa, bạn cần gửi link mới vào nhóm lớp.') && share.run(async () => {
        setMsg(['link', '']);
        const r = await sb.rpc('rotate_view_token');
        if (r.error) { await reload(); check(r); } // có thể đã đổi rồi mà mất phản hồi
        setMsg(['link', 'Đã đổi link. Ô ở trên là link mới.']);
        await reload({ settings: { ...s, view_token: r.data } });
      })}>Đổi link</button>
    </div>
    {note('link', share)}
    <h2>Thông tin chung</h2>
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); info.run(async () => {
      if (opening === null) throw new Error('Nhập số tiền có sẵn, có thể là 0');
      check(await sb.from('settings').update({ class_name: String(f.get('n')).trim(), opening_balance: neg ? -opening : opening, opening_date: f.get('d') }).eq('id', 1));
      await reload(); setMsg(['info', 'Đã lưu']);
    }); }}>
      <Field label="Tên lớp"><input name="n" required defaultValue={s.class_name} /></Field>
      <Field label="Tiền có sẵn" hint="Số tiền lớp đang có vào đầu ngày bắt đầu."><MoneyInput zero value={opening} onChange={setOpening} /></Field>
      <label class="check"><input type="checkbox" checked={neg} onChange={(e) => setNeg(e.currentTarget.checked)} />Đang âm (đã chi quá số thu)</label>
      <Field label="Ngày bắt đầu tính" hint="Khoản thu, chi trước ngày này chỉ để tra cứu, không cộng trừ vào số dư."><input type="date" name="d" required defaultValue={s.opening_date} /></Field>
      <div class="actions"><button class="primary" disabled={info.busy}>Lưu thông tin chung</button></div>
      {note('info', info)}
    </form>
    <h2>Bản sao sổ</h2>
    <p class="lead">Nên tải mỗi tháng một lần và cất riêng, vì hệ thống không tự sao lưu. Bản sao có tên học sinh và nội dung chuyển khoản, không gửi vào nhóm lớp. Ảnh không nằm trong bản sao.</p>
    <div class="actions">
      <button disabled={copy.busy} onClick={() => copy.run(async () => { saveFile(`so-thu-chi-${today()}.csv`, 'text/csv', ledgerCsv(await loadAll())); setMsg(['copy', 'Đã tải bảng thu chi, mở được bằng Excel.']); })}>Tải bảng Excel</button>
      <button disabled={copy.busy} onClick={() => copy.run(async () => { const all = await loadAll(); saveFile(`ban-sao-so-${today()}.json`, 'application/json', JSON.stringify({ ...all, settings: { ...all.settings, view_token: undefined } }, null, 1)); setMsg(['copy', 'Đã tải bản sao đầy đủ, dùng để khôi phục khi cần.']); })}>Tải bản sao đầy đủ</button>
    </div>
    {note('copy', copy)}
  </section>;
}
