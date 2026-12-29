import { useEffect, useState } from 'preact/hooks';
import { campaignLine, campaignNote, day, money, receivedAt } from '../lib/format';
import { callFunction, type ParentView } from '../lib/parentApi';
import { countPaid, payStatus, STATUS_TEXT } from '../lib/status';
import { Label, Photos } from '../ui';
import { SubmitExpense } from './SubmitExpense';

export function ParentPage({ token }: { token: string }) {
  const [data, setData] = useState<ParentView | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const [cid, setCid] = useState('');
  const [sending, setSending] = useState(false);
  const load = () => { setError(''); callFunction<ParentView>('parent-api', { token }).then((d) => { setData(d); document.title = `Đóng góp hoạt động ${d.class_name.replace(/^Lớp/, 'lớp')}`; }, (e) => setError(e.message)); };
  useEffect(load, [token]);

  if (error) return <main class="message"><h1>Chưa mở được trang</h1><p>{error}.</p><p>Nếu link không đúng, hãy lấy link mới nhất trong nhóm lớp.</p><button onClick={load}>Thử lại</button></main>;
  if (!data) return <main class="message" aria-busy="true"><p>Đang mở sổ…</p></main>;

  const c = data.campaigns.find((x) => x.id === cid) ?? data.campaigns[0];
  const old = data.summary.before_opening && <p class="note">Sổ tính từ ngày {day(data.summary.opening_date)}. Khoản trước ngày này {data.summary.opening !== 0 ? 'đã nằm trong số tiền có sẵn, nên' : ''} không cộng trừ vào số còn lại.</p>;
  return <>
    <Label name={data.class_name} s={data.summary} />
    <main class="page">
      <nav class="tabs" aria-label="Mục">
        <button aria-pressed={tab === 'in'} onClick={() => setTab('in')}>Đóng góp</button>
        <button aria-pressed={tab === 'out'} onClick={() => setTab('out')}>Chi tiêu</button>
      </nav>
      {tab === 'in' && <section>
        {!c ? <p class="empty">Chưa có đợt thu nào.</p> : <>
          {data.campaigns.length > 1
            ? <label class="field"><span>Đợt thu</span><select value={c.id} onChange={(e) => setCid(e.currentTarget.value)}>{data.campaigns.map((x) => <option value={x.id}>{x.name}{x.is_open ? '' : ' (đã kết thúc)'}</option>)}</select></label>
            : <h2>{c.name}</h2>}
          <p class="lead">{countPaid(c.students.map((s) => payStatus(s.due, s.paid)))}. Mỗi bạn {money(c.amount)}{c.due_date && `, hạn ${day(c.due_date)}`}.</p>
          <p class="lead">{campaignLine(c.collected, c.spent)} {campaignNote(c.collected, c.spent)}</p>
          <ul class="ledger">{c.students.map((s, i) => { const st = payStatus(s.due, s.paid); return <li key={i} class={st}><b>{s.name}{s.received.map((r, k) => <small key={k}>{receivedAt(r)}</small>)}</b><span>{STATUS_TEXT[st]}{s.paid > 0 && <em>{money(s.paid)}</em>}</span></li>; })}</ul>
        </>}
        {data.other_incomes.length > 0 && <><h2>Khoản thu khác</h2><ul class="ledger plainrows">{data.other_incomes.map((o, i) => <li key={i}><b>{o.label}{o.before_opening && <> <span class="tag">Trước ngày tính sổ</span></>}</b><span>{day(o.date)}<em>{money(o.amount)}</em></span></li>)}</ul></>}
        {old}
      </section>}
      {tab === 'out' && <section>
        <button class="primary wide" onClick={() => setSending(true)}>Gửi khoản chi</button>
        {data.expenses.length === 0 && <p class="empty">Chưa có khoản chi nào được duyệt.</p>}
        {data.expenses.map((e) => <article class="expense" key={e.id}>
          <div class="row"><h3>{e.title}</h3><strong>{money(e.amount)}</strong></div>
          <p>{day(e.date)}{e.submitted_by && `, ${e.submitted_by} gửi`}{e.before_opening && <> <span class="tag">Trước ngày tính sổ</span></>}</p>
          {e.campaign_id && <p>Chi cho đợt: {data.campaigns.find((x) => x.id === e.campaign_id)?.name}</p>}
          {e.note && <p class="wrap">{e.note}</p>}
          <Photos urls={e.photos} title={e.title} />
        </article>)}
        {old}
      </section>}
    </main>
    {sending && <SubmitExpense token={token} campaigns={data.campaigns} onClose={() => setSending(false)} />}
  </>;
}
