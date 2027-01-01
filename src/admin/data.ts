import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import { shrink } from '../lib/image';
import type { Summary } from '../lib/parentApi';

/** Mạng treo thì dừng và báo, thay vì chờ mãi. */
const withTimeout: typeof fetch = async (url, init) => {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), String(url).includes('/storage/') ? 120_000 : 30_000);
  init?.signal?.addEventListener('abort', () => stop.abort());
  try { return await fetch(url, { ...init, signal: stop.signal }); } finally { clearTimeout(t); }
};
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: withTimeout } });

export interface Student { id: string; full_name: string; aliases: string[]; is_active: boolean }
export interface Campaign { id: string; name: string; amount: number; start_date: string | null; due_date: string | null; is_open: boolean }
export interface Override { campaign_id: string; student_id: string; amount: number }
export interface Allocation { id: string; income_id: string; student_id: string | null; campaign_id: string | null; amount: number; label: string }
export interface Income { id: string; occurred_on: string; amount: number; description: string; source: 'email' | 'list' | 'manual'; status: 'pending' | 'confirmed' | 'ignored'; is_auto: boolean; suggested_student_ids: string[]; duplicate_of: string | null }
export interface Expense { id: string; spent_on: string; title: string; amount: number; note: string; status: 'pending' | 'approved' | 'rejected'; submitted_by: string | null; campaign_id: string | null; revision: number }
export interface Photo { id: string; path: string; position: number }
export interface ExpensePhoto extends Photo { expense_id: string }
export interface IncomePhoto extends Photo { income_id: string }
export interface Settings { class_name: string; opening_balance: number; opening_date: string; view_token: string }
export interface SyncRun { ran_at: string; ok: boolean; found: number; inserted: number; unread: number; note: string }

export interface Data {
  students: Student[]; campaigns: Campaign[]; overrides: Override[]; allocations: Allocation[]; incomes: Income[];
  expenses: Expense[]; photos: ExpensePhoto[]; incomePhotos: IncomePhoto[]; settings: Settings; summary: Summary; runs: SyncRun[];
}

/** Lỗi của Supabase thành Error có câu tiếng Việt khi biết nguyên nhân. */
export function check<T>(r: { data: T; error: { message: string; code?: string } | null }): T {
  if (!r.error) return r.data;
  throw new Error(explain(r.error.message, r.error.code));
}
export function explain(m: string, code = ''): string {
  if (code === '23001' || (code === '23503' && /^update or delete/.test(m))) return 'Không xóa được vì đã có khoản đóng tiền gắn với mục này';
  if (code === '23503') return 'Mục bạn chọn vừa bị xóa ở nơi khác. Đóng cửa sổ này để tải lại sổ.';
  if (/fetch|network|load failed|abort|connection/i.test(m)) return 'Mất kết nối nên chưa rõ đã lưu hay chưa. Kiểm tra mạng rồi bấm lại, không sợ bị ghi trùng.';
  if (code === '42501' || /jwt|token|session/i.test(m)) return 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.';
  return code === 'P0001' || /[à-ỹđ]/i.test(m) ? m : `Hệ thống đang lỗi, thử lại sau ít phút (${m})`;
}

const PAGE = 1000;
async function all<T>(table: string, order: string, ascending = true): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    let q = sb.from(table).select('*').order(order, { ascending });
    if (table !== 'campaign_overrides') q = q.order('id');
    else q = q.order('student_id');
    const rows = check(await q.range(out.length, out.length + PAGE - 1)) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export async function loadAll(): Promise<Data> {
  const [students, campaigns, overrides, allocations, incomes, expenses, photos, incomePhotos, settings, summary, runs] = await Promise.all([
    all<Student>('students', 'full_name'), all<Campaign>('campaigns', 'created_at', false), all<Override>('campaign_overrides', 'campaign_id'),
    all<Allocation>('allocations', 'income_id'), all<Income>('incomes', 'occurred_on', false), all<Expense>('expenses', 'spent_on', false),
    all<ExpensePhoto>('expense_photos', 'position'), all<IncomePhoto>('income_photos', 'position'),
    sb.from('settings').select('*').maybeSingle().then(check), sb.rpc('fund_summary').then(check),
    sb.from('sync_runs').select('*').order('ran_at', { ascending: false }).limit(20).then(check),
  ]);
  const last = (s: string) => s.trim().split(/\s+/).at(-1) ?? '';
  students.sort((a, b) => last(a.full_name).localeCompare(last(b.full_name), 'vi') || a.full_name.localeCompare(b.full_name, 'vi'));
  return { students, campaigns, overrides, allocations, incomes, expenses, photos, incomePhotos, settings: settings as Settings, summary: summary as Summary, runs: runs as SyncRun[] };
}

export const dueOf = (d: Data, c: string, s: string) =>
  d.overrides.find((o) => o.campaign_id === c && o.student_id === s)?.amount ?? d.campaigns.find((x) => x.id === c)?.amount ?? 0;

/** Đã thu và đã chi của một đợt. */
export function totalsOf(d: Data, c: string): [number, number] {
  const ok = new Set(d.incomes.filter((i) => i.status === 'confirmed').map((i) => i.id));
  return [d.allocations.filter((a) => a.campaign_id === c && ok.has(a.income_id)).reduce((n, a) => n + a.amount, 0),
    d.expenses.filter((e) => e.campaign_id === c && e.status === 'approved').reduce((n, e) => n + e.amount, 0)];
}

export function paidOf(d: Data, c: string, s: string, exceptIncome?: string) {
  const ok = new Set(d.incomes.filter((i) => i.status === 'confirmed' && i.id !== exceptIncome).map((i) => i.id));
  return d.allocations.reduce((n, a) => n + (a.campaign_id === c && a.student_id === s && ok.has(a.income_id) ? a.amount : 0), 0);
}

/** Link xem ảnh, đúng thứ tự; null nếu tệp không còn. */
export async function signPhotos(paths: string[]): Promise<(string | null)[]> {
  if (!paths.length) return [];
  const got = check(await sb.storage.from('receipts').createSignedUrls(paths, 6 * 3600)) ?? [];
  return paths.map((p) => got.find((x) => x.path === p)?.signedUrl || null);
}

/** Đọc và tải hết ảnh lên trước khi ghi sổ, để ảnh lỗi không làm khoản chi bị lưu dở. */
export async function uploadPhotos(files: File[]): Promise<string[]> {
  const blobs = await Promise.all(files.map(shrink));
  const done = await Promise.allSettled(files.map(async (f, i) => {
    const old = uploaded.get(f);
    if (old) return old;
    const path = `owner/${crypto.randomUUID()}.jpg`;
    check(await sb.storage.from('receipts').upload(path, blobs[i], { contentType: 'image/jpeg' }));
    uploaded.set(f, path);
    return path;
  }));
  return done.map((x) => { if (x.status === 'rejected') throw x.reason; return x.value; });
}
const uploaded = new WeakMap<File, string>(); // bấm lưu lại thì không tải lên lần nữa

/** Dọn ảnh đã tải lên mà cuối cùng không dùng. Chỉ gọi khi chắc chắn chưa ghi vào sổ. */
export function discardUploads(files: File[]) {
  const paths = files.flatMap((f) => uploaded.get(f) ?? []);
  files.forEach((f) => uploaded.delete(f));
  dropFiles(paths);
}
/** Xóa tệp ảnh đã rời sổ. Lỗi thì chỉ còn tệp thừa không ai thấy, nên không chặn người dùng. */
export function dropFiles(paths: string[]) {
  if (paths.length) sb.storage.from('receipts').remove(paths).catch(() => {});
}

/** Ảnh mới xếp sau các ảnh đang có. */
export const nextPosition = (photos: Photo[]) => Math.max(-1, ...photos.map((p) => p.position)) + 1;
