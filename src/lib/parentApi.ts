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

export async function callFunction<T>(name: string, body: FormData | object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}?forceFunctionRegion=${REGION}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch { throw new Error('Không kết nối được. Kiểm tra mạng rồi thử lại.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Hệ thống đang lỗi, thử lại sau ít phút');
  return data;
}
