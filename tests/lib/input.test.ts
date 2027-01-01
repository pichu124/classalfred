import { describe, expect, it } from 'vitest';
import { parseMoney } from '../../src/lib/format';
import { fit } from '../../src/lib/image';
import { typeMoney } from '../../src/lib/moneyInput';
import { ledgerCsv } from '../../src/admin/backup';

/** Gõ từng phím như người dùng; < là xóa lùi, ký hiệu | trong chữ ban đầu là con trỏ. */
function keys(start: string, press: string) {
  let at = start.indexOf('|'), text = start.replace('|', '');
  if (at < 0) at = text.length;
  for (const k of press) {
    const raw = k === '<' ? text.slice(0, Math.max(0, at - 1)) + text.slice(at) : text.slice(0, at) + k + text.slice(at);
    const r = typeMoney(text, raw, k === '<' ? Math.max(0, at - 1) : at + 1);
    text = r.text; at = r.caret;
  }
  return text;
}
const paste = (raw: string, prev = '') => typeMoney(prev, raw, raw.length).text;

describe('ô số tiền', () => {
  it.each([['', '150000', '150.000'], ['', '150.000', '150.000'], ['', '1,500,000', '1.500.000'], ['1.5|00.000', '<7', '1.700.000'], ['1.25|0.000', '<<30', '1.300.000'],
    ['1|50.000', '29', '12.950.000'], ['1.|500.000', '<<', '500.000'], ['150.000', '<<<<<<', '']])('"%s" gõ %s', (a, k, b) => expect(keys(a, k)).toBe(b));
  it.each(['1,5', '1.5', '150.50', '150k', '1,5tr', '150000.00'])('"%s" không bị đoán thành số khác', (s) => {
    expect(parseMoney(keys('', s))).toBeNull(); expect(parseMoney(paste(s))).toBeNull();
  });
  it.each([['150000', '150.000'], ['150.000đ', '150.000'], ['1,500,000', '1.500.000']])('dán %s', (a, b) => expect(parseMoney(paste(a))).toBe(parseMoney(b)));
  it('sửa được sau khi gõ nhầm dấu', () => expect(keys('', '1,5<<50000')).toBe('150.000'));
});

it('ảnh dài giữ chiều ngang để đọc được chữ, ảnh thường thu nhỏ', () => {
  expect(fit(4000, 3000)).toEqual([1600, 1200]);
  expect(fit(1080, 9000)).toEqual([1080, 9000]);
  expect(fit(1080, 2400)).toEqual([1080, 2400]);
  expect(fit(800, 600)).toEqual([800, 600]);
  const [w, h] = fit(1440, 40000); expect(h).toBeLessThanOrEqual(16000); expect(w * h).toBeLessThan(10_100_000);
});

it('bảng Excel: tách theo bạn, chi là số âm, nội dung lạ không thành công thức', () => {
  const d: any = {
    students: [{ id: 's', full_name: 'Phạm Gia Khôi' }], campaigns: [{ id: 'c', name: 'HK2' }],
    incomes: [{ id: 'i', occurred_on: '2027-01-05', amount: 70, description: '=HYPERLINK("x")', status: 'confirmed' }],
    allocations: [{ income_id: 'i', student_id: 's', campaign_id: 'c', amount: 60, label: '' }, { income_id: 'i', student_id: null, campaign_id: null, amount: 10, label: '' }],
    expenses: [{ spent_on: '2027-01-02', submitted_by: null, campaign_id: null, title: 'Bút', note: '', amount: 5, status: 'approved' }],
  };
  const lines = ledgerCsv(d).split('\r\n');
  expect(lines).toHaveLength(4);
  expect(lines[1]).toBe('"02/01/2027","Chi","","","Bút",-5,"Đã duyệt"');
  expect(lines[2]).toBe(`"05/01/2027","Thu","Phạm Gia Khôi","HK2","'=HYPERLINK(""x"")",60,"Đã xác nhận"`);
});

it('nhận số tiền có ghi đơn vị', () => {
  for (const s of ['150.000 VND', '150.000đ', '150000 đồng', '150.000 vnđ']) expect(parseMoney(s)).toBe(150000);
  expect(parseMoney('150 nghìn')).toBeNull();
});
