import { SUPABASE_KEY, SUPABASE_URL } from '../config';

export interface Summary { opening: number; opening_date: string; income: number; expense: number; balance: number; before_opening: boolean }
export interface ParentView {
  class_name: string;
  summary: Summary;
  campaigns: { id: string; name: string; amount: number; due_date: string | null; is_open: boolean; collected: number; spent: number; students: { name: string; due: number; paid: number; received: { date: string; time: string | null }[] }[] }[];
  other_incomes: { date: string; amount: number; label: string; before_opening: boolean }[];
  expenses: { id: string; date: string; title: string; amount: number; note: string; submitted_by: string | null; campaign_id: string | null; before_opening: boolean; photos: string[] }[];
}

// Chạy hàm cạnh cơ sở dữ liệu. Để mặc định thì có lúc chạy ở nước khác, gửi ảnh chậm thêm vài giây.
const REGION = 'ap-southeast-1';

export async function callFunction<T>(name: string, body: FormData | object, token?: string): Promise<T> {
  let res: Response, data;
  const sending = body instanceof FormData;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), sending ? 120_000 : 25_000);
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}?forceFunctionRegion=${REGION}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, ...(sending ? { 'x-view-token': token ?? '' } : { 'Content-Type': 'application/json' }) },
      signal: stop.signal,
      body: sending ? body : JSON.stringify(body),
    });
    data = await res.json().catch((e) => { if (stop.signal.aborted) throw e; return null; });
  } catch {
    throw new Error(stop.signal.aborted ? `Mạng chậm quá nên chưa xong. ${sending ? 'Bấm gửi lại, không sợ bị ghi trùng' : 'Thử lại sau ít phút'}` : 'Không kết nối được. Kiểm tra mạng rồi thử lại');
  } finally { clearTimeout(timer); }
  if (!res.ok || !data) throw new Error(data?.error ?? 'Hệ thống đang lỗi, thử lại sau ít phút');
  return data;
}
