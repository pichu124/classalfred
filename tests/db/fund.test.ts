import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb, STRANGER, type Db } from './setup';

let db: Db;
beforeEach(async () => { db = await freshDb(); });
const token = () => db.one<string>('select view_token from settings');
const key = (n: number) => `00000000-0000-0000-0000-0000000000${n}`;

describe('tự ghép khoản thu', () => {
  it('bỏ dấu và ký tự thừa', async () => {
    expect(await db.one(`select private.norm('  Đỗ  Thị-Ánh.Nguyệt 1C2 ')`)).toBe('do thi anh nguyet 1c2');
  });
  it('xác nhận khi đúng một em, một đợt, đủ tiền', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'PHAM GIA KHOI dong quy lop')).status).toBe('confirmed');
    expect(Number(await db.one('select private.paid($1,$2)', [c, s]))).toBe(500000);
    expect(await db.balance()).toBe(500000);
  });
  it('khớp theo tên phụ huynh', async () => {
    await db.student('Phạm Gia Khôi', ['Vũ Thu Trang']); await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'VU THU TRANG chuyen tien')).status).toBe('confirmed');
  });
  it('đóng một phần vẫn xác nhận, phần sau vượt mức thì chờ', async () => {
    await db.student('Phạm Gia Khôi'); await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 300000, 'pham gia khoi')).status).toBe('confirmed');
    expect((await db.ingest('m2', 300000, 'pham gia khoi')).status).toBe('possible_duplicate');
    expect((await db.ingest('m4', 250000, 'pham gia khoi')).status).toBe('pending');
    expect((await db.ingest('m3', 200000, 'pham gia khoi')).status).toBe('confirmed');
  });
  it('tên ngắn chỉ gợi ý; tên nằm trong từ khác không khớp', async () => {
    const s = await db.student('Lý Hoài An'); await db.campaign('HK2', 500000);
    const r = await db.ingest('m1', 500000, 'me be An dong quy');
    expect(r.status).toBe('pending');
    expect(await db.one('select suggested_student_ids from incomes where id=$1', [r.id])).toEqual([s]);
    const r2 = await db.ingest('m2', 500000, 'Ly Hoai Anh dong quy');
    expect(r2.status).toBe('pending');
    expect(await db.one('select suggested_student_ids from incomes where id=$1', [r2.id])).toEqual([]);
  });
  it('trùng tên, hai đợt cùng nợ, hoặc được miễn thì chờ', async () => {
    const a = await db.student('Lý Hoài An'); await db.student('Lý Hoài An');
    const k = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'ly hoai an')).status).toBe('pending');
    await db.pg.query('insert into campaign_overrides values ($1,$2,0)', [c, k]);
    expect((await db.ingest('m2', 500000, 'pham gia khoi')).status).toBe('pending');
    await db.pg.query('update students set is_active=false where id=$1', [a]);
    await db.campaign('Dã ngoại', 500000);
    expect((await db.ingest('m3', 500000, 'ly hoai an')).status).toBe('pending');
    expect(await db.balance()).toBe(0);
  });
});

describe('ghép thận trọng', () => {
  it('hai bạn trùng tên có dấu phân biệt thì chờ và gợi ý cả hai', async () => {
    const a = await db.student('Lý Hoài An'); const b = await db.student('Lý Hoài An (B)'); await db.campaign('HK2', 500000);
    const r = await db.ingest('m1', 500000, 'LY HOAI AN dong quy');
    expect(r.status).toBe('pending');
    expect((await db.one<string[]>('select suggested_student_ids from incomes where id=$1', [r.id])).sort()).toEqual([a, b].sort());
    expect((await db.ingest('m2', 500000, 'khoan a b')).status).toBe('pending');
    expect(await db.one(`select suggested_student_ids from incomes where description='khoan a b'`)).toEqual([]);
  });
  it('nội dung nhắc tới bạn khác thì chờ', async () => {
    await db.student('Nguyễn Văn An'); await db.student('Trần Bình'); await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'NGUYEN VAN AN dong quy cho be Binh')).status).toBe('pending');
  });
  it('tên mẹ đã rõ thì tên gọi trùng không chặn; nhắc bạn khác thì vẫn chờ; song sinh thì chờ', async () => {
    const a = await db.student('Phạm Hạ Oanh', ['Vu Thu Trang']); await db.student('Tạ Hồng Oanh'); await db.student('Cao Bình');
    const t1 = await db.student('Tạ Yên Đan', ['Le Thi Mai']); const t2 = await db.student('Tạ Yên Đới', ['Le Thi Mai']); const c = await db.campaign('HK2', 60000);
    expect((await db.ingest('m0', 60000, 'Ha Oanh 1c2')).status).toBe('pending');
    expect((await db.ingest('m1', 60000, 'VU THU TRANG chuyen cho Binh')).status).toBe('pending');
    expect((await db.ingest('m4', 60000, 'Kim Oanh 1c2 VU THU TRANG')).status).toBe('pending');
    expect((await db.ingest('m2', 60000, 'Ha Oanh 1c2 VU THU TRANG')).status).toBe('confirmed');
    expect(Number(await db.one('select private.paid($1,$2)', [c, a]))).toBe(60000);
    const r = await db.ingest('m3', 120000, 'Dan Doi LE THI MAI');
    expect(r.status).toBe('pending');
    expect((await db.one<string[]>('select suggested_student_ids from incomes where id=$1', [r.id])).sort()).toEqual([t1, t2].sort());
  });
  it('bạn tên Đông, Tiến, Hoài không chặn việc ghép bạn khác', async () => {
    await db.student('Lý Hoài An'); await db.student('Lê Văn Đông'); await db.student('Vũ Tiến'); await db.student('Bùi Hoài'); await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 200000, 'LY HOAI AN dong quy')).status).toBe('confirmed');
    expect((await db.ingest('m2', 210000, 'LY HOAI AN chuyen tien')).status).toBe('confirmed');
  });
});

describe('chống trùng', () => {
  it('khoản đang chờ từ nguồn khác cũng bị nghi trùng', async () => {
    await db.student('Phạm Gia Khôi');
    expect((await db.ingest('l1', 500000, 'Phạm Gia Khôi đóng HK2', { source: 'list' })).status).toBe('pending');
    await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'PHAM GIA KHOI dong quy')).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(0);
  });
  it('xác nhận khoản chờ mà bạn đó vừa có khoản giống hệt: cảnh báo, ép thì ghi', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 500000);
    const l = await db.ingest('l1', 500000, 'khong ro ten', { source: 'list' });
    expect((await db.ingest('m1', 500000, 'PHAM GIA KHOI dong quy')).status).toBe('confirmed');
    const save = (force: boolean) => db.owner(() => db.save(l.id, '2027-01-05', 500000, 'khong ro ten', [{ student_id: s, campaign_id: c, amount: 500000 }], force));
    expect((await save(false)).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(500000);
    expect((await save(true)).status).toBe('confirmed');
  });
  it('cùng email hoặc cùng mã ngân hàng chỉ ghi một lần, kể cả khi đã xóa', async () => {
    const r = await db.ingest('m1', 10000, 'abc', { bank: 'FT1' });
    expect((await db.ingest('m1', 10000, 'abc')).status).toBe('already_known');
    expect((await db.ingest('m2', 10000, 'abc', { bank: 'FT1' })).status).toBe('already_known');
    await db.owner(() => db.one('select delete_income($1)', [r.id]));
    expect((await db.ingest('m1', 10000, 'abc')).status).toBe('already_known');
    expect((await db.ingest('m2', 10000, 'abc')).status).toBe('already_known');
    expect(Number(await db.one('select count(*) from incomes'))).toBe(0);
  });
  it('nhập tay trước, email về sau: chờ, rồi gộp giữ cách chia', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 500000);
    const m = await db.owner(() => db.save(null, '2027-01-04', 300000, 'tiền mặt', [{ student_id: s, campaign_id: c, amount: 300000 }]));
    const e = await db.ingest('m1', 300000, 'chuyen khoan 1c2');
    expect(e.status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(300000);
    await db.owner(() => db.one('select merge_income($1,$2)', [e.id, m.id]));
    expect(await db.balance()).toBe(300000);
    expect((await db.ingest('m1', 300000, 'chuyen khoan 1c2')).status).toBe('already_known');
  });
  it('email trước, nhập tay sau: cảnh báo, ép thì ghi', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 500000);
    await db.ingest('m1', 200000, 'pham gia khoi');
    const al = [{ student_id: s, campaign_id: c, amount: 200000 }];
    expect((await db.owner(() => db.save(null, '2027-01-05', 200000, '', al))).status).toBe('possible_duplicate');
    expect(await db.balance()).toBe(200000);
    expect((await db.owner(() => db.save(null, '2027-01-05', 200000, '', al, true))).status).toBe('confirmed');
    expect(await db.balance()).toBe(400000);
  });
  it('nhiều em cùng số tiền cùng ngày qua email không bị nghi trùng', async () => {
    await db.student('Phạm Gia Khôi'); await db.student('Lý Hoài An'); await db.campaign('HK2', 500000);
    expect((await db.ingest('m1', 500000, 'pham gia khoi')).status).toBe('confirmed');
    expect((await db.ingest('m2', 500000, 'ly hoai an')).status).toBe('confirmed');
  });
});

describe('số dư và khoản thu', () => {
  it('khoản trước ngày bắt đầu không cộng trừ lần nữa', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK1', 500000);
    await db.pg.exec(`update settings set opening_balance=1000000, opening_date='2026-12-28'`);
    await db.owner(async () => {
      await db.save(null, '2026-12-27', 500000, '', [{ student_id: s, campaign_id: c, amount: 500000 }]);
      await db.save(null, '2026-12-28', 200000, '', [{ student_id: null, campaign_id: null, amount: 200000, label: 'Ủng hộ' }]);
      await db.pg.exec(`insert into expenses(spent_on,title,amount) values ('2026-12-01','Bánh',90000),('2026-12-29','Hoa',50000)`);
    });
    expect(await db.balance()).toBe(1150000);
    const v = await db.one<any>('select parent_view($1)', [await token()]);
    expect(v.campaigns[0].students[0].paid).toBe(500000);
    expect(v.expenses.map((e: any) => e.before_opening)).toEqual([false, true]);
  });
  it('tổng chia phải khớp; không hợp lệ thì không ghi gì', async () => {
    await expect(db.owner(() => db.save(null, '2027-01-01', 100, '', [{ amount: 90 }]))).rejects.toThrow(/phải bằng/);
    expect(Number(await db.one('select count(*) from incomes'))).toBe(0);
  });
  it('không phải quỹ thì rời số dư; sửa không đổi số tiền của email', async () => {
    const r = await db.ingest('m1', 70000, 'x');
    await db.owner(() => db.save(r.id, '2020-01-01', 70000, 'y', [{ amount: 70000 }]));
    expect(await db.balance()).toBe(70000);
    expect(await db.one('select description from incomes')).toBe('x');
    await db.owner(() => db.one(`select set_income_status($1,'ignored')`, [r.id]));
    expect(await db.balance()).toBe(0);
  });
});

describe('phụ huynh gửi khoản chi', () => {
  const submit = async (k: number, paths = ['parent/a.jpg'], t?: string, amount = 80000) =>
    db.one<{ id: string; remove: string[] }>('select submit_expense($1,$2,$3,$4,$5,$6,$7,$8)', [t ?? await token(), key(k), 'Cô Hoa', '2027-01-06', 'Mua bút', amount, '', paths]);
  it('chờ duyệt thì không trừ và không ai thấy; duyệt xong mới tính', async () => {
    const { id } = await submit(11);
    const view = async () => db.one<any>('select parent_view($1)', [await token()]);
    expect(await db.balance()).toBe(0);
    expect((await view()).expenses).toEqual([]);
    await db.owner(() => db.pg.query(`update expenses set status='approved' where id=$1`, [id]));
    expect(await db.balance()).toBe(-80000);
    expect((await view()).expenses[0]).toMatchObject({ title: 'Mua bút', submitted_by: 'Cô Hoa', photos: ['parent/a.jpg'] });
  });
  it('gửi lại cùng mã: đang chờ thì thay bản cũ, đã duyệt thì giữ nguyên', async () => {
    const a = await submit(11);
    const b = await submit(11, ['parent/b.jpg'], undefined, 8000);
    expect(b).toEqual({ id: a.id, remove: ['parent/a.jpg'] });
    const row = () => db.one('select json_build_array(amount, (select json_agg(path) from expense_photos)) from expenses');
    expect(await row()).toEqual([8000, ['parent/b.jpg']]);
    await db.owner(() => db.pg.query(`update expenses set status='approved'`));
    expect((await submit(11, ['parent/c.jpg'], undefined, 999)).remove).toEqual(['parent/c.jpg']);
    expect(await row()).toEqual([8000, ['parent/b.jpg']]);
  });
  it('sai link, thiếu ảnh, gửi dồn dập đều bị chặn', async () => {
    await expect(submit(11, ['a'], 'sai')).rejects.toThrow(/Link không đúng/);
    await expect(submit(11, [])).rejects.toThrow(/ảnh/);
    const t = await token();
    for (let i = 0; i < 10; i++) await db.one(`select check_submission($1,'ip')`, [t]);
    await expect(db.one(`select check_submission($1,'ip')`, [t])).rejects.toThrow(/quá nhiều/);
    await db.one(`select check_submission($1,'ip2')`, [t]);
  });
  it('đổi link thì link cũ hết tác dụng', async () => {
    const old = await token();
    await db.owner(() => db.one('select rotate_view_token()'));
    await expect(db.one('select parent_view($1)', [old])).rejects.toThrow(/Link không đúng/);
  });
});

describe('quyền truy cập', () => {
  const tables = ['settings', 'students', 'campaigns', 'campaign_overrides', 'incomes', 'income_refs', 'allocations', 'expenses', 'expense_photos', 'income_photos', 'sync_runs'];
  const fns = [`ingest_income('email','x',null,'2027-01-01',1,'')`, `parent_view('x')`, `check_submission('x','x')`, `check_setup('x')`,
    `complete_setup('x','${STRANGER}')`, `submit_expense('x','${STRANGER}','a','2027-01-01','a',1,'',array['a'])`];
  it('anon không đọc bảng, không gọi hàm nào', async () => {
    for (const t of tables) await expect(db.as('anon', '', () => db.pg.query(`select * from ${t}`))).rejects.toThrow(/permission denied/);
    for (const f of [...fns, 'fund_summary()', 'rotate_view_token()']) await expect(db.as('anon', '', () => db.pg.query(`select ${f}`))).rejects.toThrow(/permission denied/);
  });
  it('người lạ có tài khoản không thấy và không sửa được gì', async () => {
    await db.student('Phạm Gia Khôi');
    const st = <T>(f: () => Promise<T>) => db.as('authenticated', STRANGER, f);
    for (const t of tables) expect((await st(() => db.pg.query(`select * from ${t}`))).rows).toEqual([]);
    for (const f of [...fns, `private.norm('a')`]) await expect(st(() => db.pg.query(`select ${f}`))).rejects.toThrow(/permission denied/);
    for (const f of ['fund_summary()', 'rotate_view_token()']) await expect(st(() => db.pg.query(`select ${f}`))).rejects.toThrow(/Không có quyền/);
    await expect(st(() => db.pg.exec(`insert into students(full_name) values ('x')`))).rejects.toThrow(/row-level security/);
    await expect(st(() => db.pg.exec(`insert into private.owners values ('${STRANGER}')`))).rejects.toThrow(/permission denied/);
  });
  it('ảnh giao dịch: chủ quỹ thêm được, gộp thì đi theo, phụ huynh không thấy', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 60000);
    const a = await db.owner(() => db.save(null, '2027-01-05', 60000, '', [{ student_id: s, campaign_id: c, amount: 60000 }]));
    const b = await db.ingest('m1', 60000, 'PHAM GIA KHOI');
    await db.owner(() => db.pg.query(`insert into income_photos(income_id, path) values ($1, 'owner/anhgd.jpg')`, [b.id]));
    await db.owner(() => db.pg.query('select merge_income($1,$2)', [b.id, a.id]));
    expect(await db.one('select income_id from income_photos')).toBe(a.id);
    expect(JSON.stringify(await db.one('select parent_view($1)', [await token()]))).not.toContain('anhgd');
  });
  it('chủ quỹ không ghi tắt vào khoản thu', async () => {
    await expect(db.owner(() => db.pg.exec(`insert into incomes(occurred_on,amount,source) values ('2027-01-01',1,'manual')`))).rejects.toThrow(/permission denied/);
    expect((await db.owner(() => db.one<any>('select fund_summary()'))).balance).toBe(0);
  });
  it('trang phụ huynh không lộ nội dung chuyển khoản, tên gọi khác, khoản chờ', async () => {
    await db.student('Phạm Gia Khôi', ['Vũ Thu Trang']); await db.campaign('HK2', 500000);
    await db.ingest('m1', 500000, 'VU THU TRANG bimat', { bank: 'FT999' }); await db.ingest('m2', 123, 'khoancho');
    const s = JSON.stringify(await db.one('select parent_view($1)', [await token()]));
    for (const x of ['bimat', 'Trang', 'FT999', 'khoancho', '123']) expect(s).not.toContain(x === '123' ? ':123,' : x);
  });
  it('phụ huynh thấy ngày giờ nhận tiền của khoản đã xác nhận; gộp không mất giờ', async () => {
    const s = await db.student('Phạm Gia Khôi'); await db.student('Tạ Tú Châu'); const c = await db.campaign('HK2', 60000);
    const a = await db.owner(() => db.save(null, '2027-01-05', 60000, '', [{ student_id: s, campaign_id: c, amount: 60000 }]));
    const b = await db.ingest('m1', 60000, 'PHAM GIA KHOI');
    await db.pg.query(`update incomes set occurred_time='17:58' where id=$1`, [b.id]);
    const got = async () => Object.fromEntries((await db.one<any>('select parent_view($1)', [await token()])).campaigns[0].students.map((x: any) => [x.name, x.received]));
    expect(await got()).toEqual({ 'Phạm Gia Khôi': [{ date: '2027-01-05', time: null }], 'Tạ Tú Châu': [] });
    await db.owner(() => db.pg.query('select merge_income($1,$2)', [b.id, a.id]));
    expect((await got())['Phạm Gia Khôi']).toEqual([{ date: '2027-01-05', time: '17:58' }]);
  });
  it('thu chi theo từng đợt: chỉ tính khoản đã duyệt; đợt lạ hoặc bị xóa thì thành dùng chung', async () => {
    const s = await db.student('Phạm Gia Khôi'); const c = await db.campaign('HK2', 60000);
    await db.owner(() => db.save(null, '2027-01-05', 60000, '', [{ student_id: s, campaign_id: c, amount: 60000 }]));
    const send = async (n: number, camp: string) => (await db.one<any>('select submit_expense($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [await token(), `7b0c2c9e-2f7e-4f0e-9d0a-1c2d3e4f5a0${n}`, 'Cô Hoa', '2027-01-06', 'Bánh', 70000, '', [`parent/${n}.jpg`], camp])).id;
    const id = await send(1, c); const lost = await send(2, STRANGER);
    const view = async () => db.one<any>('select parent_view($1)', [await token()]);
    expect((await view()).campaigns[0]).toMatchObject({ collected: 60000, spent: 0 });
    expect(await db.one('select campaign_id from expenses where id=$1', [lost])).toBeNull();
    await db.owner(() => db.pg.query(`update expenses set status='approved' where id=$1`, [id]));
    expect((await view()).campaigns[0]).toMatchObject({ collected: 60000, spent: 70000 });
    expect((await view()).expenses[0].campaign_id).toBe(c);
    const other = await db.campaign('Hoa', 1);
    await db.owner(() => db.pg.query('update expenses set campaign_id=$1 where id=$2', [other, id]));
    await db.owner(() => db.pg.query('delete from campaigns where id=$1', [other]));
    expect(await db.one('select campaign_id from expenses where id=$1', [id])).toBeNull();
    expect(await db.balance()).toBe(-10000);
  });
  it('mã thiết lập dùng một lần', async () => {
    await db.pg.exec(`insert into private.setup_codes values (encode(sha256('ma'::bytea),'hex'), now()+interval '1 day')`);
    await expect(db.one(`select complete_setup('ma',$1)`, [STRANGER])).rejects.toThrow(/one_owner/); // đã có người phụ trách khác
    await db.pg.exec('delete from private.owners');
    await db.one(`select complete_setup('ma',$1)`, [STRANGER]);
    expect(await db.one('select user_id from private.owners')).toBe(STRANGER);
    await expect(db.one(`select check_setup('ma')`)).rejects.toThrow(/hết hạn/);
    await expect(db.one(`select complete_setup('ma',$1)`, [STRANGER])).rejects.toThrow(/hết hạn/);
    await db.pg.exec(`insert into private.setup_codes values (encode(sha256('cu'::bytea),'hex'), now()-interval '1 minute')`);
    await expect(db.one(`select complete_setup('cu',$1)`, [STRANGER])).rejects.toThrow(/hết hạn/);
  });
});
