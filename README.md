# Đóng góp hoạt động lớp 1C2

Trang xem và quản lý khoản đóng góp hoạt động của lớp (trong mã nguồn và tài liệu gọi tắt là "quỹ"; chữ hiện trên trang tránh dùng từ này). Phụ huynh mở bằng link riêng để xem ai đã đóng, quỹ chi gì, còn bao nhiêu, và gửi khoản chi kèm ảnh. Chủ quỹ đăng nhập để duyệt.

**Repo này công khai.** Không đưa tên học sinh, phụ huynh, email, số tài khoản, link phụ huynh hay link thiết lập vào đây. Dữ liệu chỉ nằm trong Supabase.

| Địa chỉ | Dành cho |
|---|---|
| `#xem=<mã>` | Phụ huynh |
| `#quan-ly` | Chủ quỹ |
| `#thiet-lap=<mã dùng một lần>` | Đặt hoặc đặt lại mật khẩu chủ quỹ |

## Phát triển

```
npm ci
npm run dev
npm test        # quy tắc tiền chạy trên Postgres trong bộ nhớ (PGlite)
npm run build
```

- `src/`: giao diện (Preact). `supabase/migrations/`: bảng và quy tắc tiền. `supabase/functions/`: cửa cho phụ huynh và thiết lập chủ quỹ, cả hai deploy với `verify_jwt = false` vì tự kiểm quyền.
- Mỗi lần đẩy lên nhánh chính, GitHub Actions kiểm thử rồi đưa lên Pages (Settings → Pages → Source: GitHub Actions).
- Thiết kế: `docs/superpowers/specs/`.
