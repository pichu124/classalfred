import { day } from '../lib/format';
import type { Data } from './data';

/** Ô văn bản cho Excel. Nội dung người khác gửi không được chạy như công thức. */
const cell = (v: string | number) => {
  if (typeof v === 'number') return String(v);
  return `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
};
const IN = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', ignored: 'Đã bỏ khỏi sổ' };
const OUT = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Đã từ chối' };

export function ledgerCsv(d: Data): string {
  const camp = (id: string | null) => d.campaigns.find((c) => c.id === id)?.name ?? '';
  const rows: (string | number)[][] = [];
  for (const i of d.incomes) {
    const parts = d.allocations.filter((a) => a.income_id === i.id);
    for (const a of parts.length ? parts : [null]) {
      rows.push([i.occurred_on, 'Thu', a ? d.students.find((s) => s.id === a.student_id)?.full_name ?? (a.label || 'Thu khác') : '', camp(a?.campaign_id ?? null), i.description, a?.amount ?? i.amount, IN[i.status]]);
    }
  }
  for (const e of d.expenses) rows.push([e.spent_on, 'Chi', e.submitted_by ?? '', camp(e.campaign_id), [e.title, e.note].filter(Boolean).join('. '), -e.amount, OUT[e.status]]);
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const head = ['Ngày', 'Loại', 'Học sinh hoặc người gửi', 'Đợt thu', 'Nội dung', 'Số tiền', 'Trạng thái'];
  return '\ufeff' + [head, ...rows.map((r) => [day(String(r[0])), ...r.slice(1)])].map((r) => r.map(cell).join(',')).join('\r\n');
}

export function saveFile(name: string, type: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
