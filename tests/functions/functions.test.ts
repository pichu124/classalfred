import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from './fake-supabase';

const serve: Record<string, (r: Request) => Promise<Response>> = {};
beforeAll(async () => {
  for (const name of ['parent-api', 'owner-setup']) {
    vi.stubGlobal('Deno', { env: { get: () => 'x' }, serve: (f: any) => { serve[name] = f; } });
    await import(`../../supabase/functions/${name}/index.ts`);
  }
});
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const ID = '7b0c2c9e-2f7e-4f0e-9d0a-1c2d3e4f5a6b';
let files: Set<string>, calls: [string, any][];
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  files = new Set(); calls = [];
  Object.assign(fake, {
    rpc: (n: string, a: any) => { calls.push([n, a]); return { data: n === 'submit_expense' ? { id: 'e', remove: [] } : null, error: null }; },
    used: () => ({ data: [], error: null }),
    upload: async (p: string) => { files.add(p); return { error: null }; },
    remove: (p: string[]) => { p.forEach((x) => files.delete(x)); return { error: null }; },
  });
});
const form = (n = 2, o: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ token: 't', client_key: ID, submitted_by: 'Cô Hoa', spent_on: '2027-01-06', title: 'Bút', amount: '80000', note: '', campaign_id: ID, ...o })) f.set(k, v);
  for (let i = 0; i < n; i++) f.append('photos', new Blob([jpg]), `${i}.jpg`);
  return f;
};
const post = (body: BodyInit, headers: Record<string, string> = {}) => serve['parent-api'](new Request('http://x', { method: 'POST', body, headers }));

describe('phụ huynh gửi khoản chi', () => {
  it('lưu ảnh rồi ghi sổ, kèm đợt thu', async () => {
    expect((await post(form(), { 'x-view-token': 't' })).status).toBe(200);
    expect(calls.map((c) => c[0])).toEqual(['check_submission', 'submit_expense']);
    expect(calls[1][1]).toMatchObject({ p_token: 't', p_campaign_id: ID, p_amount: 80000 });
    expect(calls[1][1].p_paths).toEqual([...files]);
  });
  it('trang bản cũ không gửi mã ở đầu yêu cầu vẫn gửi được', async () => {
    expect((await post(form())).status).toBe(200);
    expect(calls[0]).toMatchObject(['check_submission', { p_token: 't' }]);
  });
  it('link sai bị từ chối trước khi đọc ảnh', async () => {
    fake.rpc = () => ({ data: null, error: { code: '28000', message: 'Link không đúng' } });
    let read = 0;
    const body = new ReadableStream({ pull(c) { if (++read > 50) c.close(); else c.enqueue(new Uint8Array(1000)); } }, { highWaterMark: 0 });
    const r = await serve['parent-api'](new Request('http://x', { method: 'POST', body, duplex: 'half', headers: { 'x-view-token': 'sai', 'content-type': 'multipart/form-data; boundary=a' } } as RequestInit));
    expect([r.status, read, files.size]).toEqual([403, 0, 0]);
  });
  it('gửi quá dung lượng thì dừng đọc giữa chừng', async () => {
    let sent = 0;
    const body = new ReadableStream({ pull(c) { if (sent > 200e6) c.close(); else { sent += 1e6; c.enqueue(new Uint8Array(1e6)); } } });
    const r = await serve['parent-api'](new Request('http://x', { method: 'POST', body, duplex: 'half', headers: { 'content-type': 'multipart/form-data; boundary=a' } } as RequestInit));
    expect(r.status).toBe(400); expect(sent).toBeLessThan(40e6);
  });
  it('giới hạn theo địa chỉ thật, không theo địa chỉ người gửi tự khai', async () => {
    for (const fakeIp of ['1.1.1.1', '2.2.2.2']) await post(form(), { 'x-view-token': 't', 'x-forwarded-for': `${fakeIp}, 9.9.9.9`, 'cf-connecting-ip': '9.9.9.9' });
    const h = calls.filter((c) => c[0] === 'check_submission').map((c) => c[1].p_ip_hash);
    expect(h[0]).toBe(h[1]);
  });
  it('một ảnh lỗi thì dọn hết các ảnh còn lại, kể cả ảnh tải xong sau', async () => {
    let n = 0;
    fake.upload = async (p: string) => { if (n++ === 0) return { error: new Error('hỏng') }; await new Promise((r) => setTimeout(r, 20)); files.add(p); return { error: null }; };
    expect((await post(form(5))).status).toBe(500);
    await new Promise((r) => setTimeout(r, 40));
    expect(files.size).toBe(0);
    expect(calls.some((c) => c[0] === 'submit_expense')).toBe(false);
  });
  it('ghi sổ xong mà mất phản hồi thì giữ ảnh', async () => {
    fake.rpc = (n: string) => ({ data: null, error: n === 'submit_expense' ? { code: 'XX', message: 'rớt' } : null });
    fake.used = (p: string[]) => ({ data: p.map((path) => ({ path })), error: null });
    expect((await post(form())).status).toBe(500);
    expect(files.size).toBe(2);
  });
  it('ghi chú nhiều dòng đúng 1000 ký tự được nhận; năm vô lý bị chặn', async () => {
    const note = `${'a'.repeat(8)}\r\n`.repeat(111);
    expect((await post(form(1, { note }))).status).toBe(200);
    expect(calls.at(-1)![1].p_note).not.toContain('\r');
    expect((await post(form(1, { spent_on: '0026-01-06' }))).status).toBe(400);
  });
});

describe('thiết lập người phụ trách', () => {
  const setup = () => serve['owner-setup'](new Request('http://x', { method: 'POST', body: JSON.stringify({ code: 'a', email: 'a@example.com', password: 'matkhau12345' }) }));
  it('lỗi cơ sở dữ liệu vẫn trả lời tử tế; mã hết hạn báo rõ', async () => {
    fake.rpc = () => ({ data: null, error: { code: 'XX000', message: 'db' } });
    const r = await setup();
    expect([r.status, r.headers.get('access-control-allow-origin')]).toEqual([500, '*']);
    fake.rpc = () => ({ data: null, error: { code: '28000', message: 'hết hạn' } });
    expect((await setup()).status).toBe(403);
  });
});
