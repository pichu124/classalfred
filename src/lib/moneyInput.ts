import { parseMoney } from './format';

const digitsOf = (s: string) => s.replace(/[.,\s]/g, '');
const seps = (s: string) => s.replace(/[^.,]/g, '').length;
export const group = (digits: string) => new Intl.NumberFormat('vi-VN').format(Number(digits));

/**
 * Chữ và vị trí con trỏ sau một lần gõ.
 * Gõ hoặc xóa từng chữ số thì tự chấm lại hàng nghìn. Dán, hoặc tự gõ dấu chấm phẩy, thì chỉ nhận khi chắc chắn:
 * "1,5" hay "150000.00" giữ nguyên để người dùng thấy và sửa, không đoán thành số khác.
 */
export function typeMoney(prev: string, raw: string, caret: number): { text: string; caret: number } {
  const was = digitsOf(prev), now = digitsOf(raw);
  const tidy = prev === '' || (/^\d+$/.test(was) && prev === group(was));
  const typed = now.length - was.length <= 1;
  const oneStep = tidy && typed && seps(raw) <= seps(prev);
  const strict = typed ? raw.replace(/,/g, '.') : raw; // tự gõ 1,500,000 thì phần đầu đã được đổi thành 1.500
  const ok = /^\d+$/.test(now) && now.length <= 13 && (oneStep || /^\d+$/.test(raw.trim()) || parseMoney(strict) !== null);
  if (!ok) return { text: raw, caret };
  const text = group(now);
  let right = digitsOf(raw.slice(caret)).length, at = text.length;
  while (at > 0 && right > 0) if (/\d/.test(text[--at])) right--;
  if (at > 0 && at < text.length && !/\d/.test(text[at - 1])) at--;
  return { text, caret: at };
}
