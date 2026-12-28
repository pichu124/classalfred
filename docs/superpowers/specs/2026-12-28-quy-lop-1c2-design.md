# Quỹ lớp 1C2: bản thiết kế

Ngày: 28/12/2026. Trạng thái: chờ duyệt.

Ký hiệu: **[Đã chốt]** là điều chủ quỹ đã nói hoặc đã đồng ý. **[Đề xuất]** là lựa chọn của người thiết kế, có thể sửa.

## 1. Mục đích

Một phụ huynh giữ quỹ lớp 1C2 ("chủ quỹ") nhận tiền quỹ qua một tài khoản BIDV. App tự tổng hợp ai đã đóng từ email BIDV gửi về Gmail của chủ quỹ, ghi các khoản chi kèm ảnh, và cho phụ huynh tự vào xem.

Lý do (người thiết kế hiểu, chủ quỹ chưa sửa lại): quỹ minh bạch mà không phải ghi sổ tay.

## 2. Mục tiêu và giới hạn

**Mục tiêu**
- Khoản đóng quỹ tự vào danh sách, gắn đúng học sinh và đợt thu.
- Phụ huynh mở link trên điện thoại là thấy thu, chi, số dư, ảnh chi tiêu.
- Số dư luôn giải thích được bằng danh sách khoản thu và khoản chi.

**Không làm:** nhiều lớp; tài khoản riêng cho từng phụ huynh; thanh toán trong app; nhắn tin nhắc đóng tiền; nhiều người quản lý.

**Phải tránh**
- Tự gán sai tiền cho học sinh. Không chắc thì để chờ xác nhận.
- Tính một khoản hai lần.
- Lộ giao dịch cá nhân, số tài khoản hoặc số dư ngân hàng của chủ quỹ.
- Đồng bộ hỏng mà không ai biết.

## 3. Ràng buộc và điều chưa biết

- Chủ quỹ mới bật email giao dịch BIDV ngày 28/12/2026. **Chưa có email mẫu nào.** Chưa biết BIDV có gửi email khi tiền vào hay không, và email có nội dung chuyển khoản hay không.
- Vì vậy bộ đọc email làm **sau cùng**, khi có email thật. Mọi phần khác phải dùng được mà không cần nó.
- Hộp thư có rất nhiều email BIDV về thẻ tín dụng. Các email này phải bị loại.
- Khoản đóng trước ngày bật email phải nhập tay hoặc lấy từ sao kê.
- Tài khoản có thể nhận cả tiền không thuộc quỹ.

## 4. Các hướng đã cân nhắc

**Nơi chạy app**

| Hướng | Được | Mất |
|---|---|---|
| **Web trên Vercel + Supabase [Đã chốt]** | Giao diện điện thoại tốt, kiểm soát được phụ huynh xem gì | Phải thiết lập nhiều hơn |
| Google Sheets + Apps Script | Nhanh, gần như không tốn phí | Giao diện kém, khó giới hạn dữ liệu hiển thị |

**Cách đọc Gmail**

| Hướng | Được | Mất |
|---|---|---|
| **Đoạn mã Apps Script trong Gmail của chủ quỹ [Đã chốt]** | App không có quyền vào hộp thư, chỉ nhận email được lọc | Chủ quỹ phải dán mã và cấp quyền một lần |
| App kết nối thẳng Gmail (OAuth) | Bấm nút là xong | App giữ quyền đọc cả hộp thư; phải qua xác minh của Google hoặc cấp quyền lại định kỳ |

## 5. Trang phụ huynh

**[Đã chốt]** Chỉ có một lớp, không nhập mã.
**[Đề xuất]** Link chứa một chuỗi ngẫu nhiên dài (`/xem/<chuỗi>`). Phụ huynh bấm link trong nhóm lớp là xem được ngay. Người không có link không đoán ra được, và trang không cho công cụ tìm kiếm lập chỉ mục. Trang chủ `/` không hiện dữ liệu lớp. Chủ quỹ đổi được link nếu bị lộ; link cũ hết tác dụng ngay.

```
┌─────────────────────────────┐
│ Quỹ lớp 1C2                 │
│ Còn lại         4.250.000 đ │
│ Đã thu 6.500.000  Đã chi 2.250.000
├─────────────────────────────┤
│ [Đóng quỹ]   [Chi tiêu]     │
│ Đợt: Quỹ HK2 · 500.000đ ▾   │
│ Đã đóng 13/35               │
│ Nguyễn Văn An   ✓ 500.000   │
│ Trần Thị Bình   ◐ 300.000   │
│ Lê Minh Châu    Chưa đóng   │
├─────────────────────────────┤
│ 20/12 Mua bánh Noel  850.000│
│ [ảnh] [ảnh]                 │
└─────────────────────────────┘
```

- Số dư đầu kỳ và khoản thu khác (ví dụ ủng hộ) cũng hiện, để các con số cộng lại khớp nhau.
- Chỉ xem. Không hiện tên hoặc số tài khoản người chuyển, nội dung chuyển khoản gốc, khoản chờ xác nhận.
- Bấm ảnh để xem lớn.

## 6. Trang chủ quỹ

Đăng nhập **[Đề xuất]**: nhập email, nhận link hoặc mã đăng nhập. Chỉ một địa chỉ email được phép, đặt trong cấu hình máy chủ, không ghi trong mã nguồn.

1. **Tổng quan:** số dư, số khoản chờ xác nhận, lần đồng bộ Gmail gần nhất, số email chưa nhận ra.
2. **Học sinh:** thêm, sửa, ẩn; dán cả danh sách, mỗi dòng một tên. Có thể thêm "tên gọi khác" để ghép nội dung chuyển khoản, như tên phụ huynh hay chuyển.
3. **Đợt thu:** tên, số tiền mỗi học sinh, ngày bắt đầu, hạn đóng, đang mở hoặc đã đóng. Có thể miễn hoặc đổi mức cho từng học sinh.
4. **Khoản thu:** danh sách, thêm tay, tải sao kê, mục "Chờ xác nhận".
5. **Khoản chi:** ngày, nội dung, số tiền, ghi chú, tối đa 10 ảnh. Nhập từng khoản hoặc tải Excel/CSV theo mẫu có sẵn; ảnh được thêm vào từng khoản sau khi tải.
6. **Cài đặt:** số dư đầu kỳ và ngày bắt đầu, link phụ huynh, khóa đồng bộ Gmail.

## 7. Quy tắc tiền

- Tiền là số nguyên VND. Giờ theo Việt Nam.
- **Số dư = số dư đầu kỳ + khoản thu đã xác nhận − khoản chi, chỉ tính các khoản từ ngày bắt đầu trở đi.** Khoản chờ xác nhận không tính.
- **[Đề xuất]** Số dư đầu kỳ đi kèm một *ngày bắt đầu*, là số tiền quỹ có vào đầu ngày đó. Khoản thu, chi trước ngày này vẫn nhập được để biết ai đã đóng và đã mua gì, nhưng mang nhãn "đã nằm trong số dư đầu kỳ" và không cộng trừ lần nữa. Tổng thu và tổng chi trên trang phụ huynh theo cùng quy tắc. Muốn nhập toàn bộ lịch sử thì đặt số dư đầu kỳ bằng 0 và ngày bắt đầu là ngày lập quỹ.
- Mỗi khoản thu có trạng thái: *chờ xác nhận*, *đã xác nhận*, *không phải quỹ*.
- Khoản đã xác nhận được chia thành một hoặc nhiều phần. Mỗi phần gắn với một học sinh và một đợt thu, hoặc là "thu khác". Tổng các phần bằng đúng số tiền khoản thu.
- Trạng thái học sinh trong đợt: chưa đóng, đóng một phần, đã đóng, được miễn. Đóng dư được nhận và hiện đúng số đã đóng.
- Sửa hoặc xóa khoản chi, khoản thu cần bấm xác nhận.

**Tự ghép.** Bỏ dấu, viết thường, bỏ ký tự thừa rồi tìm họ tên đầy đủ hoặc tên gọi khác theo từng từ trọn vẹn. Chỉ tự xác nhận khi đủ cả ba điều kiện:
1. đúng một học sinh khớp;
2. học sinh đó còn nợ ở đúng một đợt đang mở;
3. số tiền không vượt quá phần còn thiếu.

Còn lại vào "Chờ xác nhận", kèm gợi ý nếu có. Chỉ khớp tên gọi ngắn (như "An") thì chỉ gợi ý, không tự xác nhận. Khoản tự ghép có nhãn "tự động" và sửa được.

**Chống trùng**
- Cùng một email không bao giờ được ghi hai lần.
- Cùng mã giao dịch ngân hàng là cùng một khoản.
- **[Đề xuất]** Hai khoản khác nguồn (email, sao kê, nhập tay), cùng số tiền, lệch nhau không quá 1 ngày, sẽ bị nghi trùng nếu cùng nội dung hoặc cùng học sinh, hoặc nếu một bên nhập tay chưa gắn với giao dịch ngân hàng nào. Quy tắc này áp dụng cả khi hai bên có mã khác nhau, vì chưa biết email và sao kê có dùng chung mã không.
- Khoản nghi trùng không được tự xác nhận. Nó vào "Chờ xác nhận" với cảnh báo "có thể trùng", đặt cạnh khoản đã có. Chủ quỹ chọn *Gộp* (giữ khoản cũ và phần đã chia, bổ sung mã ngân hàng) hoặc *Là hai khoản khác nhau*.
- Khi có email và sao kê thật, xem lại quy tắc này theo mã giao dịch thực tế.

## 8. Nhập sao kê và Excel

Nhận `.xlsx`, `.xls`, `.csv`. Chủ quỹ chọn cột nào là ngày, số tiền vào, nội dung, mã giao dịch; app nhớ lựa chọn cho lần sau. Luôn có bước xem trước: dòng mới, dòng trùng, dòng lỗi. Chỉ lấy dòng tiền vào. Không lưu file gốc.

## 9. Đồng bộ Gmail

1. Apps Script chạy mỗi 5 phút, tìm email mới từ địa chỉ thông báo của BIDV.
2. Script chỉ gửi đi email có đúng số tài khoản quỹ và là giao dịch tiền vào. Số tài khoản lưu trong cấu hình của script.
3. Gửi tới app qua HTTPS, kèm chữ ký tạo từ khóa bí mật và mốc thời gian. App từ chối yêu cầu sai chữ ký hoặc quá cũ.
4. Email chỉ được đánh dấu xong sau khi app báo đã nhận. Lỗi thì lần chạy sau gửi lại.
5. App tách số tiền, thời gian, nội dung, mã giao dịch. Không lưu số dư ngân hàng. Email không đọc được hiện ở "Chờ xác nhận" để nhập tay, không bị bỏ qua âm thầm.
6. **[Đề xuất]** Email từ địa chỉ thông báo giao dịch của BIDV mà script không phân loại được thì **không gửi nội dung đi**. Script gắn nhãn "Quỹ lớp - cần xem" trong Gmail và chỉ báo *số lượng* cho app; trang Tổng quan hiện cảnh báo. Email thẻ tín dụng đến từ địa chỉ khác nên không bị đếm.
7. Mỗi ngày script báo "còn chạy" một lần. Quá 48 giờ không có tín hiệu thì trang Tổng quan cảnh báo.

Địa chỉ gửi, dấu hiệu tiền vào và mẫu tách dữ liệu được chốt theo email thật đầu tiên. Email mẫu dùng trong kiểm thử phải xóa hết thông tin cá nhân.

**Nếu BIDV không gửi email tiền vào hoặc không kèm nội dung:** dừng phần này và hỏi chủ quỹ. App vẫn dùng bằng sao kê và nhập tay.

## 10. Kỹ thuật và dữ liệu [Đề xuất]

- Next.js + TypeScript trên Vercel. Postgres, đăng nhập và kho ảnh của Supabase, trong **project mới**, không đụng "o-co". Tạo project chỉ sau khi báo chi phí và chủ quỹ đồng ý.
- Trình duyệt không đọc trực tiếp cơ sở dữ liệu. Mọi truy vấn qua máy chủ; bật RLS và không cấp quyền cho khóa công khai. Trang phụ huynh chỉ nhận đúng các trường ở mục 5.
- Ảnh ở kho riêng tư, mở bằng link tạm. Ảnh được thu nhỏ và xóa thông tin vị trí trước khi lưu.
- Bảng chính: `students`, `campaigns`, `campaign_overrides`, `incomes`, `allocations`, `expenses`, `expense_photos`, `settings`.
- Repo không chứa tên học sinh, email, số tài khoản hoặc khóa bí mật.

## 11. Kiểm thử

- Kiểm thử tự động: tính số dư, chia khoản thu, ghép tên (có dấu, trùng tên, tên nằm trong từ khác), chống trùng, đọc file, chữ ký đồng bộ.
- Kiểm tra trang phụ huynh không trả về dữ liệu riêng tư, và người chưa đăng nhập không gọi được chức năng quản lý.
- Chạy thử trên trình duyệt cỡ điện thoại: tạo đợt thu, nhập khoản thu, thêm khoản chi kèm ảnh, xem bằng link phụ huynh.

## 12. Thứ tự làm

1. Học sinh, đợt thu, khoản thu nhập tay, khoản chi kèm ảnh, số dư, trang phụ huynh.
2. Nhập sao kê và Excel, tự ghép, chờ xác nhận.
3. Đồng bộ Gmail, khi có email mẫu.

Người làm tự quyết: màu sắc, bố cục chi tiết, tên cột, thư viện đọc Excel, chi tiết mã Apps Script.
