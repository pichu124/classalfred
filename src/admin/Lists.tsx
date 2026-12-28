import { useState } from 'preact/hooks';
import { day, money } from '../lib/format';
import { payStatus, STATUS_TEXT } from '../lib/status';
import { Dialog, ErrorText, Field, MoneyInput, useAction } from '../ui';
import type { Props } from './Admin';
import { check, dueOf, paidOf, sb, type Campaign, type Student } from './data';

const lines = (s: string, sep: RegExp) => s.split(sep).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);

export function Students({ d, reload }: Props) {
  const [edit, setEdit] = useState<Student | null>(null);
  const [bulk, setBulk] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return <section>
    <button class="primary wide" onClick={() => setBulk('')}>Thêm học sinh</button>
    {!d.students.length && <p class="empty">Chưa có học sinh nào. Bạn có thể dán cả danh sách một lần.</p>}
    <ul class="ledger plainrows">{d.students.map((s) => <li key={s.id}><div><b>{s.full_name}</b>{!s.is_active && <> <span class="tag">Đã ẩn</span></>}{s.aliases.length > 0 && <p class="note" style="margin:0">{s.aliases.join(', ')}</p>}</div><button class="plain" onClick={() => setEdit(s)}>Sửa</button></li>)}</ul>
    {bulk !== null && <Dialog title="Thêm học sinh" onClose={() => setBulk(null)}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => {
        const have = new Set(d.students.map((s) => s.full_name.toLowerCase()));
        const names = lines(bulk, /\n/);
        const dup = names.find((n, i) => have.has(n.toLowerCase()) || names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) !== i);
        if (!names.length) throw new Error('Nhập ít nhất một tên');
        if (dup) throw new Error(`Tên "${dup}" bị lặp. Nếu lớp có hai bạn trùng tên, thêm dấu phân biệt, ví dụ "${dup} (A)".`);
        check(await sb.from('students').insert(names.map((full_name) => ({ full_name }))));
        setBulk(null); await reload();
      }); }}>
        <Field label="Họ và tên, mỗi dòng một bạn"><textarea rows={8} value={bulk} onInput={(e) => setBulk(e.currentTarget.value)} /></Field>
        <ErrorText text={error} />
        <div class="actions"><button class="primary" disabled={busy}>Thêm học sinh</button></div>
      </form></Dialog>}
    {edit && <Dialog title="Sửa học sinh" onClose={() => setEdit(null)}>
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
  const active = d.students.filter((s) => s.is_active);
  return <section>
    <button class="primary wide" onClick={() => setEdit('new')}>Tạo đợt thu</button>
    {!d.campaigns.length && <p class="empty">Chưa có đợt thu nào.</p>}
    {d.campaigns.map((c) => {
      const rows = active.map((s) => ({ s, st: payStatus(dueOf(d, c.id, s.id), paidOf(d, c.id, s.id)) }));
      const owing = rows.filter((r) => r.st === 'unpaid' || r.st === 'partial');
      return <article class="expense" key={c.id}>
        <div class="row"><h3>{c.name}</h3><strong>{money(c.amount)}</strong></div>
        <p>{c.is_open ? 'Đang thu' : 'Đã kết thúc'}{c.due_date && `, hạn ${day(c.due_date)}`}. {rows.length - owing.length}/{rows.length} bạn đã đóng.</p>
        {owing.length > 0 && <details><summary>Còn {owing.length} bạn</summary>{owing.map((r) => <p key={r.s.id}>{r.s.full_name}: {STATUS_TEXT[r.st].toLowerCase()}</p>)}</details>}
        <div class="actions"><button onClick={() => setEdit(c)}>Sửa đợt thu</button></div>
      </article>;
    })}
    {edit && <CampaignEditor d={d} c={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); await reload(); }} />}
  </section>;
}

function CampaignEditor({ d, c, onClose, onDone }: { d: Props['d']; c: Campaign | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState<number | null>(c?.amount ?? null);
  const [own, setOwn] = useState<{ student: string; amount: number | null }[]>(d.overrides.filter((o) => o.campaign_id === c?.id).map((o) => ({ student: o.student_id, amount: o.amount })));
  const { busy, error, run } = useAction();
  const set = (k: number, p: Partial<(typeof own)[0]>) => setOwn(own.map((x, i) => (i === k ? { ...x, ...p } : x)));
  return <Dialog title={c ? 'Sửa đợt thu' : 'Tạo đợt thu'} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => {
      if (!amount) throw new Error('Nhập số tiền mỗi bạn');
      if (own.some((o) => !o.student || o.amount === null)) throw new Error('Chọn học sinh và nhập mức riêng (0 là được miễn)');
      if (new Set(own.map((o) => o.student)).size !== own.length) throw new Error('Một học sinh đang có hai mức riêng');
      const row = { name: String(f.get('n')).trim(), amount, start_date: f.get('s') || null, due_date: f.get('d') || null, is_open: f.get('on') === 'on' };
      let id = c?.id;
      if (id) check(await sb.from('campaigns').update(row).eq('id', id));
      else id = (check(await sb.from('campaigns').insert(row).select('id').single()) as { id: string }).id;
      if (own.length) check(await sb.from('campaign_overrides').upsert(own.map((o) => ({ campaign_id: id, student_id: o.student, amount: o.amount }))));
      const gone = d.overrides.filter((o) => o.campaign_id === id && !own.some((x) => x.student === o.student_id)).map((o) => o.student_id);
      if (gone.length) check(await sb.from('campaign_overrides').delete().eq('campaign_id', id).in('student_id', gone));
      await onDone();
    }); }}>
      <Field label="Tên đợt thu"><input name="n" required defaultValue={c?.name} placeholder="Ví dụ: Quỹ học kỳ 2" /></Field>
      <Field label="Số tiền mỗi bạn"><MoneyInput value={amount} onChange={setAmount} /></Field>
      <div class="two"><Field label="Ngày bắt đầu"><input type="date" name="s" defaultValue={c?.start_date ?? ''} /></Field><Field label="Hạn đóng"><input type="date" name="d" defaultValue={c?.due_date ?? ''} /></Field></div>
      <label class="check"><input type="checkbox" name="on" defaultChecked={c?.is_open ?? true} />Đang thu</label>
      {own.map((o, k) => <div class="alloc" key={k}>
        <select aria-label="Học sinh có mức riêng" value={o.student} onChange={(e) => set(k, { student: e.currentTarget.value })}><option value="">Chọn học sinh</option>{d.students.map((s) => <option value={s.id}>{s.full_name}</option>)}</select>
        <div class="two"><MoneyInput zero aria-label="Mức riêng" value={o.amount} onChange={(n) => set(k, { amount: n })} /><button type="button" onClick={() => setOwn(own.filter((_, i) => i !== k))}>Bỏ mức riêng</button></div>
      </div>)}
      <button type="button" class="plain" onClick={() => setOwn([...own, { student: '', amount: 0 }])}>Miễn hoặc đổi mức cho một bạn</button>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>Lưu đợt thu</button>
        {c && <button type="button" class="danger" disabled={busy} onClick={() => confirm('Xóa đợt thu này?') && run(async () => { check(await sb.from('campaigns').delete().eq('id', c.id)); await onDone(); })}>Xóa đợt thu</button>}</div>
    </form>
  </Dialog>;
}

export function SettingsPage({ d, reload }: Props) {
  const s = d.settings;
  const link = `${location.origin}${location.pathname}#xem=${s.view_token}`;
  const [neg, setNeg] = useState(s.opening_balance < 0);
  const [opening, setOpening] = useState<number | null>(Math.abs(s.opening_balance));
  const [msg, setMsg] = useState('');
  const { busy, error, run } = useAction();
  return <section>
    <h2>Link cho phụ huynh</h2>
    <p class="lead">Ai có link này đều xem được sổ quỹ và gửi được khoản chi.</p>
    <input readOnly aria-label="Link cho phụ huynh" value={link} onFocus={(e) => e.currentTarget.select()} />
    <div class="actions">
      <button class="primary" onClick={() => run(async () => { await navigator.clipboard.writeText(link); setMsg('Đã chép link'); })}>Chép link</button>
      <button disabled={busy} onClick={() => confirm('Đổi link? Link cũ sẽ không mở được nữa, bạn cần gửi link mới vào nhóm lớp.') && run(async () => { check(await sb.rpc('rotate_view_token')); await reload(); setMsg('Đã đổi link'); })}>Đổi link</button>
    </div>
    <h2>Thông tin quỹ</h2>
    <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => {
      if (opening === null) throw new Error('Nhập số tiền có sẵn, có thể là 0');
      check(await sb.from('settings').update({ class_name: String(f.get('n')).trim(), opening_balance: neg ? -opening : opening, opening_date: f.get('d') }).eq('id', 1));
      await reload(); setMsg('Đã lưu');
    }); }}>
      <Field label="Tên lớp"><input name="n" required defaultValue={s.class_name} /></Field>
      <Field label="Tiền có sẵn trong quỹ" hint="Số tiền quỹ có vào đầu ngày bắt đầu."><MoneyInput zero value={opening} onChange={setOpening} /></Field>
      <label class="check"><input type="checkbox" checked={neg} onChange={(e) => setNeg(e.currentTarget.checked)} />Quỹ đang âm (đã chi quá số thu)</label>
      <Field label="Ngày bắt đầu tính" hint="Khoản thu, chi trước ngày này chỉ để tra cứu, không cộng trừ vào số dư."><input type="date" name="d" required defaultValue={s.opening_date} /></Field>
      <div class="actions"><button class="primary" disabled={busy}>Lưu thông tin quỹ</button></div>
    </form>
    <ErrorText text={error} />{msg && <p role="status">{msg}</p>}
  </section>;
}
