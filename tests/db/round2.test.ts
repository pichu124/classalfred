// Các lỗi tìm được ở lần soát 31/12/2026, mỗi lỗi một kiểm thử để không tái phát.
import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb, STRANGER, type Db } from './setup';

let db: Db;
beforeEach(async () => { db = await freshDb(); });
const ID = '7b0c2c9e-2f7e-4f0e-9d0a-1c2d3e4f5a6b';
const token = () => db.one<string>('select view_token from settings');
const saveNew = (id: string, date: string, amount: number, allocs: object[], force = false, desc = '') =>
  db.owner(() => db.one<{ status: string; id: string }>('select save_income(null,$1,$2,$3,$4,$5,$6)', [date, amount, desc, JSON.stringify(allocs), force, id]));
const count = async (t: string) => Number(await db.one(`select count(*) from ${t}`));

describe('không ghi trùng khoản thu', () => {
  it('mất phản hồi rồi lưu lại vẫn là một khoản', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('A', 500000);
    const al = [{ student_id: s, campaign_id: c, amount: 500000 }];
    for (let i = 0; i < 2; i++) expect(await saveNew(ID, '2027-01-05', 500000, al)).toEqual({ status: 'confirmed', id: ID });
    expect(await db.balance()).toBe(500000);
  });
  it('nhập tay hai lần cùng bạn cùng số tiền thì hỏi; bạn khác thì không', async () => {
    const s = await db.student('Phạm Gia Khôi'); const k = await db.student('Lý Hoài An'); const c = await db.campaign('A', 500000);
    await db.owner(() => db.save(null, '2027-01-05', 60000, 'tiền mặt', [{ student_id: s, campaign_id: c, amount: 60000 }]));
    expect((await db.owner(() => db.save(null, '2027-01-07', 60000, 'tiền mặt', [{ student_id: s, campaign_id: c, amount: 60000 }]))).status).toBe('possible_duplicate');
    expect((await db.owner(() => db.save(null, '2027-01-05', 60000, 'tiền mặt', [{ student_id: k, campaign_id: c, amount: 60000 }]))).status).toBe('confirmed');
    expect(await db.balance()).toBe(120000);
  });
  it('lệch vài ngày không bị tính sang đợt khác; quá 7 ngày thì là khoản mới', async () => {
    const s = await db.student('Phạm Gia Khôi'); const a = await db.campaign('A', 60000);
    await db.owner(() => db.save(null, '2027-01-08', 60000, '', [{ student_id: s, campaign_id: a, amount: 60000 }]));
    await db.campaign('B', 60000);
    expect((await db.ingest('m1', 60000, 'pham gia khoi', { date: '2027-01-05' })).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(60000);
    expect((await db.ingest('m2', 60000, 'pham gia khoi', { date: '2027-01-20' })).status).toBe('confirmed');
  });
  it('khoản đã bỏ khỏi sổ quay lại từ nguồn khác, hoặc được mở lại sau khi nhập tay: đều hỏi', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('A', 60000);
    const e = await db.ingest('m1', 60000, 'pham gia khoi');
    await db.owner(() => db.one(`select set_income_status($1,'ignored')`, [e.id]));
    expect((await db.ingest('l1', 60000, 'PHAM GIA KHOI', { source: 'list' })).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(0);
    const al = [{ student_id: s, campaign_id: c, amount: 60000 }];
    await saveNew(ID, '2027-01-05', 60000, al, true);
    expect((await db.owner(() => db.save(e.id, '2027-01-05', 60000, '', al))).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(60000);
  });
  it('bạn còn nợ đợt đã kết thúc, hoặc đợt chưa bắt đầu: không tự ghép', async () => {
    const s = await db.student('Phạm Gia Khôi'); const old = await db.campaign('Cũ', 60000); await db.campaign('Mới', 60000);
    await db.pg.query('update campaigns set is_open=false where id=$1', [old]);
    expect((await db.ingest('m1', 60000, 'pham gia khoi dong dot cu')).status).toBe('pending');
    await db.pg.query('insert into campaign_overrides values ($1,$2,0)', [old, s]);
    expect((await db.ingest('m2', 50000, 'pham gia khoi')).status).toBe('confirmed');
    await db.pg.exec(`update campaigns set start_date='2027-02-01'`);
    expect((await db.ingest('m3', 10000, 'pham gia khoi')).status).toBe('pending');
  });
});

describe('gộp không làm mất tiền', () => {
  it('không gộp vào khoản đã bỏ, khoản khác số tiền, hay từ đã xác nhận vào đang chờ', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('A', 60000);
    const a = await db.ingest('l1', 60000, 'abc', { source: 'list' }); const b = await db.ingest('m1', 60000, 'abc');
    const other = await db.ingest('m2', 70000, 'abc');
    const merge = (x: string, y: string) => db.owner(() => db.one('select merge_income($1,$2)', [x, y]));
    await expect(merge(b.id, other.id)).rejects.toThrow(/cùng số tiền/);
    await db.owner(() => db.save(b.id, '2027-01-05', 60000, '', [{ student_id: s, campaign_id: c, amount: 60000 }], true));
    await expect(merge(b.id, a.id)).rejects.toThrow(/đang chờ/);
    await db.owner(() => db.one(`select set_income_status($1,'ignored')`, [a.id]));
    await expect(merge(b.id, a.id)).rejects.toThrow(/bỏ khỏi sổ/);
    expect(await db.balance()).toBe(60000);
    expect(await count('incomes')).toBe(3);
  });
});

describe('khoản chi', () => {
  const submit = async (amount: number, path: string) => db.one<any>('select submit_expense($1,$2,$3,$4,$5,$6,$7,$8)', [await token(), ID, 'Cô Hoa', '2027-01-06', 'Bút', amount, '', [path]]);
  const row = () => db.one<any>(`select to_jsonb(e) || jsonb_build_object('photos', (select coalesce(jsonb_agg(path order by position),'[]') from expense_photos where expense_id=e.id)) from expenses e`);
  const save = (id: string, isNew: boolean, rev: number, amount: number, add: string[] = [], drop: string[] = []) =>
    db.owner(() => db.pg.query('select save_expense($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, isNew, rev, '2027-01-06', 'Bút', amount, '', null, add, drop]));
  it('duyệt chỉ có hiệu lực với bản đang nhìn thấy', async () => {
    const { id } = await submit(80000, 'a'); const seen = (await row()).revision;
    await submit(8000000, 'b');
    const approve = (rev: number) => db.owner(async () => (await db.pg.query(`update expenses set status='approved' where id=$1 and revision=$2 returning id`, [id, rev])).rows.length);
    expect(await approve(seen)).toBe(0);
    await expect(save(id, false, seen, 80000)).rejects.toThrow(/vừa sửa/);
    expect(await db.balance()).toBe(0);
    expect(await approve((await row()).revision)).toBe(1);
  });
  it('người phụ trách đã sửa thì bản gửi lại không ghi đè', async () => {
    const { id } = await submit(80000, 'a');
    await save(id, false, 0, 75000, ['owner/x']);
    expect((await submit(999000, 'b')).remove).toEqual(['b']);
    expect(await row()).toMatchObject({ amount: 75000, status: 'pending', photos: ['a', 'owner/x'] });
  });
  it('lưu lại nhiều lần không trùng ảnh; bỏ ảnh và thêm ảnh cùng lúc', async () => {
    for (let i = 0; i < 3; i++) await save(ID, true, 0, 50000, ['owner/1', 'owner/2']);
    expect(await row()).toMatchObject({ amount: 50000, status: 'approved', photos: ['owner/1', 'owner/2'] });
    const first = await db.one<string>(`select id from expense_photos where path='owner/1'`);
    for (let i = 0; i < 2; i++) await save(ID, false, 0, 50000, ['owner/3'], [first]);
    expect((await row()).photos).toEqual(['owner/2', 'owner/3']);
    expect(await db.balance()).toBe(-50000);
  });
  it('khoản đã xóa ở nơi khác không tự sống lại; ảnh lỗi thì không ghi gì', async () => {
    await expect(save(ID, false, 0, 50000)).rejects.toThrow(/đã bị xóa/);
    await expect(save(ID, true, 0, 50000, [null as any])).rejects.toThrow();
    expect(await count('expenses')).toBe(0);
  });
});

it('đợt thu và mức riêng lưu cùng lúc, lưu lại không tạo đợt thứ hai', async () => {
  const s = await db.student('Phạm Gia Khôi'); const k = await db.student('Lý Hoài An');
  const save = (own: object[]) => db.owner(() => db.pg.query('select save_campaign($1,$2,$3,null,null,true,$4)', [ID, 'Hội xuân', 60000, JSON.stringify(own)]));
  await expect(save([{ student_id: s, amount: -1 }])).rejects.toThrow();
  expect(await count('campaigns')).toBe(0);
  await save([{ student_id: s, amount: 0 }]); await save([{ student_id: k, amount: 30000 }]);
  expect(await count('campaigns')).toBe(1);
  expect(await db.one('select json_agg(json_build_array(student_id, amount)) from campaign_overrides')).toEqual([[k, 30000]]);
});

describe('quyền', () => {
  it('người lạ có tài khoản không gọi được hàm nào của người phụ trách; người không đăng nhập cũng vậy', async () => {
    const fns = [`save_income(null,'2027-01-01',1,'','[]')`, `merge_income('${ID}','${STRANGER}')`, `delete_income('${ID}')`, `set_income_status('${ID}','ignored')`,
      `save_expense('${ID}',true,0,'2027-01-01','a',1,'',null,'{}','{}')`, `save_campaign('${ID}','a',1,null,null,true,'[]')`];
    for (const f of fns) {
      await expect(db.as('authenticated', STRANGER, () => db.pg.query(`select ${f}`))).rejects.toThrow(/Không có quyền/);
      await expect(db.as('anon', '', () => db.pg.query(`select ${f}`))).rejects.toThrow(/permission denied/);
    }
  });
  it('kho ảnh kín và chỉ người phụ trách đọc được', async () => {
    expect(await db.one(`select public from storage.buckets where id='receipts'`)).toBe(false);
    await db.pg.exec(`insert into storage.objects(bucket_id,name) values ('receipts','x'); grant usage on schema storage to authenticated, anon; grant select on storage.objects to authenticated, anon`);
    const seen = (role: string, uid?: string) => db.as(role, uid ?? '', async () => (await db.pg.query('select * from storage.objects')).rows.length);
    expect(await db.owner(async () => (await db.pg.query('select * from storage.objects')).rows.length)).toBe(1);
    expect(await seen('authenticated', STRANGER)).toBe(0);
    expect(await seen('anon')).toBe(0);
  });
  it('cả lớp gửi tối đa 60 lần mỗi giờ, và dừng nhận khi đã có 100 khoản chờ', async () => {
    const t = await token();
    await db.pg.exec(`insert into private.submission_log(ip_hash) select 'ip'||g from generate_series(1,60) g`);
    await expect(db.one(`select check_submission($1,'moi')`, [t])).rejects.toThrow(/quá nhiều/);
    await db.pg.exec(`delete from private.submission_log; insert into expenses(spent_on,title,amount,status) select '2027-01-01','x',1,'pending' from generate_series(1,100)`);
    await expect(db.one(`select check_submission($1,'moi')`, [t])).rejects.toThrow(/quá nhiều/);
  });
});
