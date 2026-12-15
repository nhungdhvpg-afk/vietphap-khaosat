# Hướng dẫn cài app "Điều phối CEO" (Bản 1)

App chạy chung trên Vercel với các app Khảo sát, Chấm công, Chia thủ thuật hiện có, ở địa chỉ:
**`https://<tên-miền-vercel-của-chị>/dieu-phoi/`**

Bản 1 gồm:
- Nhập việc bằng giọng nói (micro bàn phím) hoặc gõ/dán chữ; Claude tách việc
- Tách thành danh sách nháp để chị duyệt
- Ghi vào Google Sheet
- Danh sách việc, Top 3 hôm nay, nút Xong

Thời gian làm theo hướng dẫn: khoảng 40–60 phút, làm một lần.

> **Nguyên tắc an toàn**
> - Giai đoạn thử dùng **BẢN SAO** của Google Sheet. Chị duyệt xong mới nối bản thật (Phần 6).
> - App không tự gửi tin nhắn, không tự thanh toán, không xóa dòng nào trên Sheet.
> - Các khóa bí mật (API key) chỉ nhập trong Vercel, không gửi qua Zalo/email, không dán vào chat.

---

## PHẦN 1. Tạo bản sao Google Sheet để thử

1. Mở Google Sheet đang có tab **"Bảng điều phối CEO"**.
2. Bấm **Tệp → Tạo bản sao**. Đặt tên, ví dụ `Bảng điều phối CEO — BẢN THỬ APP`, rồi bấm **Tạo bản sao**.
3. Mở bản sao. Nhìn thanh địa chỉ, có dạng:
   `https://docs.google.com/spreadsheets/d/`**`1AbCdEf...XyZ`**`/edit#gid=0`
   Đoạn in đậm (nằm giữa `/d/` và `/edit`) là **mã Sheet**. Chép ra Ghi chú, đặt tên là `DP_SHEET_ID`.
4. Kiểm tra tab "Bảng điều phối CEO" của bản sao:
   - Tiêu đề nằm ở **dòng 3**: ô A3 là "Mã", ô E3 là "Việc cần làm tiếp theo".
   - Dữ liệu bắt đầu từ dòng 4.

---

## PHẦN 2. Tạo "tài khoản dịch vụ" để app đọc/ghi Sheet

Tài khoản dịch vụ là một "nhân viên ảo" của Google. App dùng tài khoản này để ghi vào Sheet, nên chị không phải cấp quyền vào toàn bộ Google Drive.

1. Vào **https://console.cloud.google.com**, đăng nhập bằng email của chị.
2. Ở thanh trên cùng, bấm chọn dự án, rồi bấm **Dự án mới (New Project)**. Đặt tên `dieu-phoi-ceo`, bấm **Tạo (Create)**. Đợi khoảng 30 giây, rồi chọn đúng dự án vừa tạo.
3. Bật Google Sheets API:
   - Ô tìm kiếm trên cùng: gõ **Google Sheets API**, mở kết quả.
   - Bấm **Bật (Enable)**.
4. Tạo tài khoản dịch vụ:
   - Ô tìm kiếm: gõ **Service Accounts**, mở mục đó.
   - Bấm **+ Tạo tài khoản dịch vụ (Create service account)**.
   - Tên: `dieu-phoi-app`. Bấm **Tạo và tiếp tục**.
   - Bỏ qua phần vai trò: bấm **Tiếp tục**, rồi **Xong**.
5. Lấy khóa:
   - Bấm vào tài khoản vừa tạo, chọn tab **Khóa (Keys)**.
   - Bấm **Thêm khóa → Tạo khóa mới → JSON → Tạo**.
   - Máy sẽ tải về một file `.json`. **Đây là chìa khóa bí mật**, cất kỹ, không gửi cho ai.
6. Chép email của tài khoản dịch vụ (dạng `dieu-phoi-app@dieu-phoi-ceo.iam.gserviceaccount.com`).
7. Mở **bản sao Sheet** ở Phần 1:
   - Bấm **Chia sẻ**, dán email tài khoản dịch vụ.
   - Chọn quyền **Người chỉnh sửa**.
   - Bỏ tick "Thông báo", bấm **Chia sẻ**.

---

## PHẦN 3. Tạo nút "Đăng nhập bằng Google" (chỉ email của chị vào được)

Vẫn làm trong Google Cloud, dự án `dieu-phoi-ceo`.

1. Ô tìm kiếm: gõ **OAuth consent screen** (Màn hình xin phép OAuth), mở mục đó.
   - Loại người dùng: **External (Bên ngoài)**, bấm **Tạo**.
   - Tên ứng dụng: `Điều phối CEO Việt Pháp`. Email hỗ trợ và email liên hệ: email của chị. Bấm **Lưu và tiếp tục** đến hết.
   - Ở mục **Test users (Người dùng thử)**: bấm **Add users**, thêm email của chị.
2. Ô tìm kiếm: gõ **Credentials**.
   - Bấm **+ Tạo thông tin xác thực → OAuth client ID**.
   - Loại ứng dụng: **Web application**. Tên: `dieu-phoi-web`.
   - **Authorized JavaScript origins**: bấm **Add URI**, nhập địa chỉ Vercel của chị, ví dụ `https://vietphap-khaosat.vercel.app`. Chỉ phần tên miền, không có dấu `/` ở cuối.
   - **Authorized redirect URIs**: bấm **Add URI**, nhập `https://vietphap-khaosat.vercel.app/api/dieu-phoi?action=dang-nhap-chuyen-trang`. Thay tên miền bằng tên miền của chị. Mục này dùng cho cách đăng nhập dự phòng trên iPhone.
   - Bấm **Tạo**. Chép **Client ID** (dạng `1234...apps.googleusercontent.com`), đặt tên là `DP_GOOGLE_CLIENT_ID`.

---

## PHẦN 4. Khóa Claude (AI tách việc)

App dùng **Claude** (model `claude-opus-5-5`) và **dùng chung khóa** với module Nhập hóa đơn HIS.

- Nếu module Nhập hóa đơn đang chạy được thì trong Vercel đã có biến `ANTHROPIC_API_KEY` (và có thể có `ANTHROPIC_WORKSPACE_ID`). **Chị không cần làm gì thêm.**
- Nếu chưa có khóa:
  1. Vào **https://platform.claude.com**, đăng nhập.
  2. Vào **API Keys → Create Key**, chép khóa.
  3. Vào **Billing**, nạp tiền và đặt giới hạn chi tiêu hằng tháng.
  4. Nhập khóa vào Vercel ở Phần 5.

**Về giọng nói:** Claude không nhận file ghi âm. Chị đọc bằng **micro có sẵn trên bàn phím**, rồi Claude tách việc từ chữ:
- **iPhone:** chạm vào ô nhập, bấm biểu tượng 🎙 ở góc dưới bàn phím. Kiểm tra bàn phím Tiếng Việt đã bật trong Cài đặt → Cài đặt chung → Bàn phím.
- **Windows:** bấm vào ô nhập, nhấn **phím Windows + H**. Lần đầu chọn ngôn ngữ Tiếng Việt.
- Tên riêng nghe sai (ví dụ "bê hát i tê"), Claude đối chiếu với **Từ điển riêng** để hiểu đúng. Tên dễ nhầm vẫn bắt chị chọn.

---

## PHẦN 5. Nhập cấu hình vào Vercel

1. Vào **https://vercel.com**, mở dự án `vietphap-khaosat`.
2. Vào **Settings → Environment Variables**. Thêm lần lượt từng dòng dưới đây:
   - Môi trường: tick cả **Production** và **Preview**.
   - Mỗi dòng bấm **Save**.

| Tên biến (Key) | Giá trị (Value) |
|---|---|
| `DP_ALLOWED_EMAIL` | Email Google của chị. Chỉ email này đăng nhập được. |
| `DP_GOOGLE_CLIENT_ID` | Client ID ở Phần 3 |
| `DP_SESSION_SECRET` | Một chuỗi ngẫu nhiên **dài ít nhất 32 ký tự**. Ví dụ: dùng tính năng "tạo mật khẩu mạnh" của trình duyệt, chép 2 lần nối lại. Không cần nhớ chuỗi này. |
| `DP_SHEET_ID` | Mã Sheet **bản sao** ở Phần 1 |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Mở file `.json` ở Phần 2 bằng Notepad, **chép toàn bộ nội dung** (từ dấu `{` đến dấu `}`) rồi dán vào |
| `ANTHROPIC_API_KEY` | Khóa Claude (Phần 4) — **bỏ qua nếu đã có sẵn** cho module Nhập hóa đơn |

Biến không bắt buộc:
- `DP_SHEET_TAB`: chỉ cần nếu tab không tên đúng là "Bảng điều phối CEO".

3. Đưa code mới lên Vercel:
   - Gộp (merge) nhánh code của app này vào nhánh chính trên GitHub. Vercel sẽ tự build lại.
   - Nếu code đã có sẵn trên nhánh chính: vào **Deployments**, bấm **⋯** ở bản mới nhất, chọn **Redeploy**.
   - Biến môi trường chỉ có hiệu lực sau lần build mới.
4. Mở `https://<tên-miền>/dieu-phoi/`:
   - Nếu máy chủ còn thiếu biến nào, màn hình đăng nhập sẽ ghi tên biến thiếu.
   - Bấm **Đăng nhập bằng Google** và chọn email của chị.

**Lần đầu vào, app tự tạo 3 tab mới trong Sheet:**
- `App_CaiDat`: các cài đặt, gồm các mục [GIẢ ĐỊNH]
- `App_TuDien`: từ điển tên người, viết tắt, tên dễ nhầm
- `App_NhatKy`: nhật ký mỗi lần chị sửa nháp, chọn người, lưu, đổi trạng thái (dùng cho tính năng "học thói quen" ở Bản 3)

Tab "Bảng điều phối CEO" giữ nguyên thứ tự cột A–M, app chỉ thêm dòng mới hoặc sửa ô.

### Cài ra màn hình chính
- **iPhone:** mở link bằng **Safari**, bấm nút **Chia sẻ** (ô vuông có mũi tên lên), chọn **Thêm vào MH chính**.
- **Máy tính Windows:** mở bằng **Chrome** hoặc **Edge**, bấm biểu tượng **Cài đặt app** (màn hình có mũi tên) ở cuối thanh địa chỉ.
- Sau khi cài, mở app từ biểu tượng và **đăng nhập lại một lần**. App trên màn hình chính có bộ nhớ riêng, tách khỏi Safari.
- Nếu nút Google không bật lên trên iPhone, bấm dòng **"Nút trên không chạy (iPhone)?…"** để đăng nhập kiểu chuyển trang.
- Phiên đăng nhập giữ **60 ngày**.

---

## PHẦN 6. Chạy câu thử, rồi chuyển sang Sheet thật

1. Vào **Nhập việc**, đọc (micro bàn phím) hoặc gõ câu sau:
   > Mai nhắc Hoàng đối chiếu công nợ Metalab, hỏi lại chị Thanh danh sách hồ sơ sai quý 3, với gọi Hùng chốt lịch.
2. Kết quả đúng phải là:
   - **3 việc**.
   - **Việc 1:** người phụ trách Hoàng, hạn ngày mai.
   - **Việc 2:** trụ cột "2. Uy tín – Pháp lý", có nhãn "Hạn đề xuất" và "Cần xác nhận hạn trên công văn".
   - **Việc 3:** khung đỏ hỏi **"Hùng" là ai?** với 3 lựa chọn. Nút "Lưu tất cả" bị khóa cho tới khi chị chọn.
3. Bấm **Lưu tất cả**, rồi mở bản sao Sheet kiểm tra các dòng mới (mã CV tiếp theo).
4. Khi chị đã hài lòng, chuyển sang Sheet thật:
   - Chia sẻ **Sheet thật** cho email tài khoản dịch vụ, quyền **Người chỉnh sửa**.
   - Trong Vercel, sửa `DP_SHEET_ID` thành mã của Sheet thật.
   - Redeploy.

---

## Chị tự chỉnh được gì (không cần sửa code)
- **Cài đặt** (bánh răng): khung giờ, ngưỡng mức Cao, cách đặt hạn đề xuất, "cuối tuần" là Thứ Bảy hay Chủ nhật, có tự tách nhiều việc hay không, tên ghi khi chị tự làm việc.
- **Từ điển riêng**: thêm/sửa tên người, cách gọi khác, viết tắt, địa danh, tên dễ nhầm.
  - Ví dụ: với tên dễ nhầm "Hùng", nếu câu có chữ "thuốc" thì app tự hiểu là Hùng Dược.
  - Không có từ khóa phân biệt thì app bắt chị chọn.
- **Đổi Top 3** ở màn Hôm nay. Lựa chọn giữ trong ngày.

## Khi gặp lỗi
| Thông báo | Cách xử lý |
|---|---|
| "Không có quyền với Google Sheet" | Chưa chia sẻ Sheet cho email tài khoản dịch vụ (Phần 2, bước 7) |
| "Không thấy tab …" | Tên tab khác "Bảng điều phối CEO". Đặt biến `DP_SHEET_TAB` đúng tên tab |
| "không có tiêu đề đúng ở dòng 3" | Kiểm tra ô A3 là "Mã", E3 là "Việc cần làm tiếp theo" |
| "Khóa Claude API … không đúng" / "hết tiền" | Kiểm tra `ANTHROPIC_API_KEY` trong Vercel, hoặc nạp tiền tại platform.claude.com → Billing |
| "Khóa Claude cần mã workspace" | Thêm biến `ANTHROPIC_WORKSPACE_ID` (giống module Nhập hóa đơn) |
| "Tài khoản … không được phép" | Kiểm tra `DP_ALLOWED_EMAIL` |
| AI lỗi khi gõ chữ | App tự tách bằng quy tắc đơn giản và báo màu vàng. Chị kiểm tra kỹ hơn trước khi lưu |
| Không thấy micro trên bàn phím iPhone | Cài đặt → Cài đặt chung → Bàn phím → bật "Bật Đọc chính tả" |

## Dành cho người kỹ thuật
- Mã nguồn:
  - `api/dieu-phoi.js`: chỉ **1 function** vì gói Vercel giới hạn 12 function, hiện đã dùng đủ 12.
  - `api/_lib/dieuPhoi/*`: phần xử lý.
  - `public/dieu-phoi/*`: giao diện (PWA).
- Kiểm tra tự động: `npm test`. Gồm câu thử của chị, ngày tháng, che dữ liệu nhạy cảm, ghi Sheet giả lập.
- Thử trên máy với dữ liệu giả, không đụng Sheet thật:
  - Chạy `npm run dieu-phoi:thu`.
  - Mở `http://localhost:3005/dieu-phoi/`.
