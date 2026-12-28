import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { day, dayTime, money } from '../lib/format';
import { ErrorText, Field, Label, useAction } from '../ui';
import { loadAll, sb, type Data } from './data';
import { ExpenseList } from './Expenses';
import { IncomeList } from './Incomes';
import { Campaigns, SettingsPage, Students } from './Lists';

export interface Props { d: Data; reload: () => Promise<void> }
const TABS = { home: 'Tổng quan', in: 'Khoản thu', out: 'Khoản chi', students: 'Học sinh', campaigns: 'Đợt thu', settings: 'Cài đặt' };
type Tab = keyof typeof TABS;

export default function Admin() {
  const [session, setSession] = useState<Session | null | undefined>();
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession((old) => (old && s && old.user.id === s.user.id ? old : s)));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <main class="message"><p>Đang mở…</p></main>;
  return session ? <Desk key={session.user.id} /> : <Login />;
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  return <main class="message"><h1>Người phụ trách</h1>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message.includes('Invalid login') ? 'Email hoặc mật khẩu không đúng' : error.message);
    }); }}>
      <Field label="Email"><input type="email" autocomplete="username" required value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></Field>
      <Field label="Mật khẩu"><input type="password" autocomplete="current-password" required value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></Field>
      <ErrorText text={error} />
      <div class="actions"><button class="primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button></div>
    </form>
  </main>;
}

function Desk() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const reload = useCallback(async () => {
    try { setD(await loadAll()); setError(''); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { reload(); }, []);
  const out = <button class="plain" onClick={() => sb.auth.signOut()}>Đăng xuất</button>;
  if (!d) return <main class="message">{error ? <><ErrorText text={error} /><button onClick={reload}>Thử lại</button>{out}</> : <p>Đang mở sổ…</p>}</main>;
  if (!d.settings) return <main class="message"><p>Tài khoản này không phải người phụ trách.</p>{out}</main>;

  const props = { d, reload };
  const inWait = d.incomes.filter((i) => i.status === 'pending');
  const outWait = d.expenses.filter((e) => e.status === 'pending');
  return <>
    <Label name={d.settings.class_name} s={d.summary} />
    <main class="page">
      <nav class="tabs" aria-label="Mục quản lý">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{TABS[t]}{t === 'in' && inWait.length > 0 && ` (${inWait.length})`}{t === 'out' && outWait.length > 0 && ` (${outWait.length})`}</button>)}</nav>
      <ErrorText text={error} />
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
      <p class="note">{out}</p>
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
