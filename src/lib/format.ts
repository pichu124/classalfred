export const money = (n: number) => `${new Intl.NumberFormat('vi-VN').format(n).replace('-', '−')}\u00a0đ`;

/** Đọc số tiền người dùng gõ. Trả null nếu không chắc chắn, thay vì đoán. */
export function parseMoney(s: string): number | null {
  const t = s.replace(/\s*(đồng|vnđ|vnd|đ|₫)\s*$/i, '').replace(/\s/g, '');
  if (!/^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/.test(t)) return null;
  const n = Number(t.replace(/[.,]/g, ''));
  return n > 0 && Number.isSafeInteger(n) ? n : null;
}

export const day = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Thu chi của một đợt thu. */
export const campaignLine = (collected: number, spent: number) => {
  const left = collected - spent;
  return `Đã thu ${money(collected)}, ${spent ? `đã chi ${money(spent)}, ${left < 0 ? `chi vượt ${money(-left)}` : `còn ${money(left)}`}` : 'chưa chi'}.`;
};

/** Phần dư hoặc thiếu của đợt thu đi đâu. */
export const campaignNote = (collected: number, spent: number) => {
  if (!spent) return 'Nếu còn dư sau khi chi, tiền được dùng chung cho hoạt động sau.';
  if (collected > spent) return 'Phần dư được dùng chung cho hoạt động sau.';
  return collected < spent ? 'Phần thiếu được bù từ tiền chung của lớp.' : '';
};

/** Ngày giờ nhận tiền cho phụ huynh đối chiếu. */
export const receivedAt = (r: { date: string; time: string | null }) =>
  (r.time ? `Nhận lúc ${r.time}, ${day(r.date)}` : `Nhận ngày ${day(r.date)}`);

/** Ngày hôm nay theo giờ Việt Nam, dạng YYYY-MM-DD. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);

export const dayTime = (iso: string) =>
  new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
