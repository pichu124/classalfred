import { describe, expect, it } from 'vitest';
import { checkPhotos, imageType, readFields } from '../../supabase/functions/parent-api/validate';

const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const good = { client_key: '7b0c2c9e-2f7e-4f0e-9d0a-1c2d3e4f5a6b', submitted_by: ' Cô Hoa ', spent_on: '2027-01-06', title: 'Mua bút', amount: '80000', note: '' };
const read = (o: Partial<typeof good> = {}) => readFields((k) => ({ ...good, ...o } as Record<string, string>)[k] ?? '');

describe('ảnh', () => {
  it('nhận theo nội dung, không theo tên', () => {
    expect(imageType(jpg)?.ext).toBe('jpg');
    expect(imageType(new TextEncoder().encode('RIFFxxxxWEBPVP8 '))?.ext).toBe('webp');
    expect(imageType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(imageType(new Uint8Array())).toBeNull();
  });
  it('chặn số ảnh, dung lượng, tệp lạ', () => {
    expect(checkPhotos([jpg])).toHaveLength(1);
    expect(() => checkPhotos([])).toThrow(/1 đến 10/);
    expect(() => checkPhotos(Array(11).fill(jpg))).toThrow(/1 đến 10/);
    expect(() => checkPhotos([new TextEncoder().encode('%PDF-1.7')])).toThrow(/không phải ảnh/);
    const big = new Uint8Array(3 * 1024 * 1024 + 1); big.set(jpg);
    expect(() => checkPhotos([big])).toThrow(/quá lớn/);
  });
});
describe('trường nhập', () => {
  it('nhận dữ liệu đúng', () => expect(read()).toMatchObject({ submittedBy: 'Cô Hoa', amount: 80000 }));
  it('đợt thu không bắt buộc, sai mã thì chặn', () => {
    expect(read().campaignId).toBeNull();
    expect(read({ campaign_id: good.client_key } as object).campaignId).toBe(good.client_key);
    expect(() => read({ campaign_id: 'x' } as object)).toThrow(/Đợt thu/);
  });
  it.each([[{ amount: '-5' }], [{ amount: '1.5' }], [{ amount: '0' }], [{ amount: '1e5' }], [{ spent_on: '2027-02-30' }], [{ title: '  ' }], [{ submitted_by: '' }], [{ client_key: 'x' }], [{ note: 'a'.repeat(1001) }]])('từ chối %o', (o) => expect(() => read(o)).toThrow());
});
