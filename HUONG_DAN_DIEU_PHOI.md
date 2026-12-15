# Hướng dẫn cài app "Điều phối CEO" (Bản 1)

App chạy chung trên Vercel với các app Khảo sát, Chấm công, Chia thủ thuật, Nhập hóa đơn, ở địa chỉ:
**https://vietphap-khaosat.vercel.app/dieu-phoi/**

Bản 1 gồm:
- Nhập việc bằng giọng nói (micro bàn phím) hoặc gõ/dán chữ; Claude tách việc
- Danh sách nháp để chị duyệt rồi mới ghi vào Google Sheet
- Danh sách việc, Top 3 hôm nay, nút Xong

> **Nguyên tắc an toàn**
> - Giai đoạn thử dùng **BẢN SAO** của Google Sheet ("BẢN THỬ – Việc từ Zalo – Bản tin sáng (app Điều phối)"). Chị duyệt xong mới nối bản thật (Phần 4).
> - App không tự gửi tin nhắn, không tự thanh toán, không xóa dòng nào trên Sheet.
> - **Chị không phải nhập gì trên Vercel.** Khóa Claude và Supabase đã có sẵn ở đó.

---

## PHẦN 1. Tạo file khóa Google (làm trên máy tính, 1 lần)

File khóa là "chìa" để app đọc/ghi Sheet. Đã làm sẵn: dự án **My First Project**, bật **Google Sheets API**, tài khoản **dieu-phoi-app@tactical-grid-517816-i6.iam.gserviceaccount.com** và chia sẻ bản sao Sheet cho tài khoản đó.

Chỉ còn tải file khóa:
1. Mở **https://console.cloud.google.com/iam-admin/serviceaccounts?project=tactical-grid-517816-i6**
2. Bấm vào email **dieu-phoi-app@…**
3. Bấm tab **KEYS** → **ADD KEY** → **Create new key** → chọn **JSON** → **CREATE**.
4. Máy tải về 1 file `.json` (thư mục **Downloads / Tải xuống**).

⚠️ Không gửi file này qua Zalo/email/chat cho ai. Ai có file này là sửa được Sheet đã chia sẻ cho tài khoản dịch vụ.

## PHẦN 2. Đăng nhập app và kết nối (làm trên máy tính, 1 lần)

1. Mở **https://vietphap-khaosat.vercel.app/dieu-phoi/**
2. Đăng nhập bằng **email + mật khẩu chị đang dùng cho trang Nhập hóa đơn**. Chỉ tài khoản vai trò **CEO** vào được.
3. Lần đầu, app hiện màn **Kết nối Google Sheet**:
   - Bấm **Chọn tệp / Choose File**, chọn file `.json` vừa tải.
   - Bấm **Kết nối**. App thử đọc Sheet, thành công mới lưu.
4. Từ lúc này, **email của chị là "chủ app"**: chỉ email này đăng nhập được, kể cả tài khoản CEO khác cũng không vào được.
5. File khóa được **mã hóa** và cất trong kho riêng tư của máy chủ (Supabase Storage). Chị có thể xóa file trong Downloads.

**Lần đầu vào, app tự tạo 3 tab mới trong Sheet:**
- `App_CaiDat`: các cài đặt, gồm các mục [GIẢ ĐỊNH]
- `App_TuDien`: từ điển tên người, viết tắt, tên dễ nhầm
- `App_NhatKy`: nhật ký mỗi lần chị sửa nháp, chọn người, lưu, đổi trạng thái (dùng cho "học thói quen" ở Bản 3)

Tab "Bảng điều phối CEO" giữ nguyên thứ tự cột A–M, app chỉ thêm dòng mới hoặc sửa ô.

### Cài ra màn hình chính
- **iPhone:** mở link bằng **Safari**, bấm **Chia sẻ** (ô vuông có mũi tên lên) → **Thêm vào MH chính**.
- **Máy tính Windows:** mở bằng **Chrome** hoặc **Edge**, bấm biểu tượng **Cài đặt app** ở cuối thanh địa chỉ.
- Mở app từ biểu tượng và **đăng nhập lại một lần** (app trên màn hình chính có bộ nhớ riêng). Phiên đăng nhập giữ **60 ngày**.

**Về giọng nói:** chị đọc bằng **micro trên bàn phím**, rồi Claude tách việc từ chữ:
- **iPhone:** chạm vào ô nhập, bấm 🎙 ở góc dưới bàn phím.
- **Windows:** bấm vào ô nhập, nhấn **phím Windows + H**.
- Tên riêng nghe sai, Claude đối chiếu **Từ điển riêng** để hiểu đúng. Tên dễ nhầm vẫn bắt chị chọn.

---

## PHẦN 3. Chạy câu thử

1. Vào **Nhập việc**, đọc hoặc gõ:
   > Mai nhắc Hoàng đối chiếu công nợ Metalab, hỏi lại chị Thanh danh sách hồ sơ sai quý 3, với gọi Hùng chốt lịch.
2. Kết quả đúng:
   - **3 việc**.
   - **Việc 1:** người phụ trách Hoàng, hạn ngày mai.
   - **Việc 2:** trụ cột "2. Uy tín – Pháp lý", nhãn "Hạn đề xuất" và "Cần xác nhận hạn trên công văn".
   - **Việc 3:** khung đỏ hỏi **"Hùng" là ai?**. Nút "Lưu tất cả" bị khóa tới khi chị chọn.
3. Bấm **Lưu tất cả**, mở bản sao Sheet kiểm tra dòng mới (mã CV tiếp theo).

## PHẦN 4. Chuyển sang Sheet thật (khi chị đã hài lòng)
1. Mở Sheet thật → **Chia sẻ** → thêm **dieu-phoi-app@tactical-grid-517816-i6.iam.gserviceaccount.com**, quyền **Người chỉnh sửa**, bỏ tick "Thông báo".
2. Copy link Sheet thật trên thanh địa chỉ.
3. Trong app: **Cài đặt → Kết nối Google Sheet → "Đổi sang Google Sheet khác"**, dán link, bấm **Kết nối**.

---

## Chị tự chỉnh được gì (không cần sửa code)
- **Cài đặt** (bánh răng): khung giờ, ngưỡng mức Cao, cách đặt hạn đề xuất, "cuối tuần" là Thứ Bảy hay Chủ nhật, có tự tách nhiều việc hay không, tên ghi khi chị tự làm việc.
- **Từ điển riêng**: thêm/sửa tên người, cách gọi khác, viết tắt, địa danh, tên dễ nhầm.
- **Đổi Top 3** ở màn Hôm nay. Lựa chọn giữ trong ngày.
- **Kết nối Google Sheet**: đổi file khóa hoặc đổi Sheet.

## Khi gặp lỗi
| Thông báo | Cách xử lý |
|---|---|
| "Sai email hoặc mật khẩu" | Dùng đúng tài khoản trang Nhập hóa đơn |
| "Chỉ tài khoản CEO được dùng…" / "không được phép" | Tài khoản không phải CEO, hoặc không phải email chủ app |
| "File này không phải file khóa…" | Chọn đúng file `.json` tải ở mục KEYS (Phần 1) |
| "Chưa đọc được Sheet…" | Sheet chưa chia sẻ quyền Người chỉnh sửa cho email dieu-phoi-app@… |
| "Sheet này không có tab…" / "không có tiêu đề đúng ở dòng 3" | Tab phải tên "Bảng điều phối CEO"; ô A3 là "Mã", E3 là "Việc cần làm tiếp theo" |
| "Khóa Claude API … không đúng" / "hết tiền" | Kiểm tra `ANTHROPIC_API_KEY` trên Vercel hoặc nạp tiền tại platform.claude.com → Billing |
| AI lỗi khi gõ chữ | App tự tách bằng quy tắc đơn giản và báo màu vàng; chị kiểm tra kỹ hơn trước khi lưu |
| Không thấy micro trên bàn phím iPhone | Cài đặt → Cài đặt chung → Bàn phím → bật "Bật Đọc chính tả" |

## Dành cho người kỹ thuật
- `api/dieu-phoi.js`: chỉ **1 function** (gói Vercel giới hạn 12, đã dùng đủ). `api/_lib/dieuPhoi/*`: xử lý. `public/dieu-phoi/*`: giao diện (PWA).
- Đăng nhập: Supabase Auth (bảng `staff_accounts`, `role = 'ceo'`) → máy chủ cấp vé HMAC 60 ngày.
- Cấu hình kết nối: `api/_lib/dieuPhoi/ketNoi.js`. File khóa mã hóa AES-256-GCM, lưu ở Supabase Storage bucket riêng tư `dieu-phoi/ket-noi.json`. Khóa mã hóa và khóa ký vé suy ra từ `SUPABASE_SERVICE_ROLE_KEY` (đổi khóa đó thì phải kết nối lại và đăng nhập lại).
- Biến tùy chọn trên Vercel (nếu đặt thì được ưu tiên): `DP_ALLOWED_EMAIL`, `DP_SHEET_ID`, `DP_SHEET_TAB`, `DP_SESSION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`.
- Kiểm tra tự động: `npm test`. Thử trên máy với dữ liệu giả: `npm run dieu-phoi:thu` rồi mở `http://localhost:3005/dieu-phoi/`.
