import { describe, expect, it } from 'vitest';
import { campaignLine, campaignNote, day, money, parseMoney, today } from '../../src/lib/format';
import { countPaid, payStatus } from '../../src/lib/status';

describe('tiền', () => {
  it.each([['1.250.000', 1250000], ['1250000', 1250000], ['500,000 đ', 500000], [' 85 000 ', 85000]])('đọc %s', (s, n) => expect(parseMoney(s)).toBe(n));
  it.each(['', '0', '-5', '1tr2', '500k', '1.25', '1.250,000', '12.34.567'])('từ chối "%s"', (s) => expect(parseMoney(s)).toBeNull());
  it('viết kiểu Việt Nam', () => { expect(money(4250000)).toBe('4.250.000\u00a0đ'); expect(money(-50000)).toBe('−50.000\u00a0đ'); });
});
it('ngày theo giờ Việt Nam', () => {
  expect(today(new Date('2026-12-31T18:00:00Z'))).toBe('2027-01-01');
  expect(day('2027-01-05')).toBe('05/01/2027');
});
it('trạng thái đóng', () => {
  expect([payStatus(5, 0), payStatus(5, 3), payStatus(5, 5), payStatus(5, 9), payStatus(0, 0), payStatus(0, 2)])
    .toEqual(['unpaid', 'partial', 'paid', 'paid', 'exempt', 'paid']);
});
it('bạn được miễn không tính vào số đã đóng', () => {
  expect(countPaid(['paid', 'exempt', 'partial', 'unpaid'])).toBe('1/3 bạn đã đóng, 1 bạn được miễn');
  expect(countPaid(['paid', 'unpaid'])).toBe('1/2 bạn đã đóng');
});

describe('thu chi của đợt', () => {
  it.each([
    [1500000, 0, /chưa chi/, /Nếu còn dư/], [1500000, 1300000, /còn 200\.000/, /Phần dư/],
    [2500000, 2700000, /chi vượt 200\.000/, /Phần thiếu/], [100, 100, /còn 0/, /^$/],
  ])('thu %d chi %d', (a, b, line, note) => { expect(campaignLine(a, b)).toMatch(line); expect(campaignNote(a, b)).toMatch(note); });
});
