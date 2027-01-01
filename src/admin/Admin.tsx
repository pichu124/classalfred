import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { day, dayTime, money } from '../lib/format';
import { Dialog, ErrorText, Field, Label, useAction } from '../ui';
import { explain, loadAll, sb, type Data } from './data';
import { ExpenseList } from './Expenses';
import { IncomeList } from './Incomes';
import { Campaigns, SettingsPage, Students } from './Lists';

export interface Props { d: Data; reload: (patch?: Partial<Data>) => Promise<void> }
const TABS = { home: 'Tổng quan', in: 'Khoản thu', out: 'Khoản chi', students: 'Học sinh', campaigns: 'Đợt thu', settings: 'Cài đặt' };
type Tab = keyof typeof TABS;

export default function Admin() {
  const [session, setSession] = useState<Session | null | undefined>();
  const [lost, setLost] = useState(false); // phiên tự hết: giữ nguyên màn hình đang làm dở, chỉ hỏi đăng nhập lại
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((_e, s) => {
      const keep = !s && !leaving;
      setSession((old) => { setLost(!!old && keep); return old && (keep || old.user.id === s?.user.id) ? old : s; });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <main class="message"><p>Đang mở…</p></main>;
  return session ? <><Desk key={session.user.id} />{lost && <Dialog title="Phiên đăng nhập đã hết" busy onClose={() => {}}><p>Đăng nhập lại để làm tiếp. Những gì đang nhập vẫn còn.</p><LoginForm /></Dialog>}</> : <main class="message"><h1>Người phụ trách</h1><LoginForm /></main>;
}
let leaving = false;

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  return <form onSubmit={(e) => { e.preventDefault(); run(async () => {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message.includes('Invalid login') ? 'Email hoặc mật khẩu không đúng' : /fetch|network|load failed|abort/i.test(error.message) ? 'Không kết nối được. Kiểm tra mạng rồi thử lại.' : explain(error.message));
    }); }}>
      <Field label="Email"><input type="email" autocomplete="username" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></Field>
      <Field label="Mật khẩu"><input type="password" autocomplete="current-password" required value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></Field>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button></div>
    </form>;
}

function Desk() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const at = useRef(0);
  const reload = useCallback(async (patch?: Partial<Data>) => {
    if (patch) setD((d) => d && { ...d, ...patch });
    try { const d = await loadAll(); at.current = Date.now(); setD(d); setError(''); }
    catch (e) { setError(at.current ? 'Chưa tải lại được sổ, số liệu bên dưới có thể cũ. Thay đổi vừa rồi có thể đã lưu, đừng nhập lại.' : explain((e as Error).message)); }
  }, []);
  useEffect(() => {
    reload();
    // Quay lại trang sau một lúc: phụ huynh có thể vừa gửi khoản mới. Không tải lại khi đang mở cửa sổ nhập.
    const f = () => { if (!document.hidden && at.current && Date.now() - at.current > 60_000 && !document.querySelector('dialog[open]')) reload(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  const bye = useAction();
  const out = <><button class="plain" disabled={bye.busy} onClick={() => bye.run(async () => {
    leaving = true;
    try { if ((await sb.auth.signOut()).error) throw new Error('Chưa đăng xuất được. Kiểm tra mạng rồi bấm lại.'); } finally { leaving = false; }
  })}>Đăng xuất</button><ErrorText text={bye.error} /></>;
  if (!d) return <main class="message">{error ? <><ErrorText text={error} /><button onClick={() => reload()}>Thử lại</button>{out}</> : <p>Đang mở sổ…</p>}</main>;
  if (!d.settings) return <main class="message"><p>Tài khoản này không phải người phụ trách.</p>{out}</main>;

  const props = { d, reload };
  const inWait = d.incomes.filter((i) => i.status === 'pending');
  const outWait = d.expenses.filter((e) => e.status === 'pending');
  return <>
    <Label name={d.settings.class_name} s={d.summary} />
    <main class="page">
      <nav class="tabs" aria-label="Mục quản lý">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{TABS[t]}{t === 'in' && inWait.length > 0 && ` (${inWait.length})`}{t === 'out' && outWait.length > 0 && ` (${outWait.length})`}</button>)}</nav>
      {error && <div class="warn stale" role="alert"><p>{error}</p><div class="actions"><button onClick={() => reload()}>Tải lại sổ</button></div></div>}
      {tab === 'home' && <section>
        <SyncStatus d={d} />
        <h2>Khoản thu chờ xác nhận</h2>
        {inWait.length ? <IncomeList {...props} rows={inWait} /> : <p class="empty">Không có khoản nào.</p>}
        <h2>Khoản chi chờ duyệt</h2>
        {outWait.length ? <ExpenseList {...props} rows={outWait} /> : <p class="empty">Không có khoản nào.</p>}
      </section>}
      {tab === 'in' && <section><IncomeList {...props} rows={d.incomes} canAdd /></section>}
      {tab === 'out' && <section><ExpenseList {...props} rows={d.expenses} canAdd /></section>}
      {tab === 'students' && <Students {...props} />}
      {tab === 'campaigns' && <Campaigns {...props} />}
      {tab === 'settings' && <SettingsPage {...props} />}
      <div class="note">{out}</div>
    </main>
  </>;
}

function SyncStatus({ d }: { d: Data }) {
  const last = d.runs[0];
  if (!last) return <p class="note">Chưa bật đọc email BIDV. Tạm thời nhập khoản thu bằng tay.</p>;
  const ok = d.runs.find((r) => r.ok);
  const stale = !ok || Date.now() - +new Date(ok.ran_at) > 48 * 3600_000;
  return <>
    {stale && <p class="warn" role="alert">Đã hơn 48 giờ chưa đọc được email BIDV. Khoản thu mới có thể còn thiếu. {last.note}</p>}
    {last.unread > 0 && <p class="warn">{last.unread} email BIDV không đọc được. Hãy mở Gmail kiểm tra rồi nhập tay nếu là tiền đóng góp.</p>}
    {ok && <p class="note">Đọc email lần gần nhất: {dayTime(ok.ran_at)}, có {ok.inserted} khoản mới.</p>}
  </>;
}
export const incomeLine = (i: { occurred_on: string; amount: number; description: string }) =>
  `${day(i.occurred_on)}, ${money(i.amount)}${i.description ? `, “${i.description}”` : ''}`;
