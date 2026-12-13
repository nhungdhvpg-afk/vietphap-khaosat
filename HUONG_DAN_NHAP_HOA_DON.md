# Hướng dẫn: Nhập hóa đơn đầu vào HIS (kho dược)

Trang: `https://<địa-chỉ-app>/nhap-hoa-don/` — hoặc bấm **🧾 Nhập hóa đơn HIS** ở trang chính / trang Bảng chấm công.

Trang này đọc hóa đơn PDF bằng AI (Claude), quy đổi mọi mặt hàng về **đơn vị nhỏ nhất**, xuất Excel / copy để dán vào
HIS BVST 6.0 (màn "Nhập hoá đơn (Dược)"), rồi **chấm điểm** ảnh chụp màn hình HIS sau khi nhập.

## A. Cài đặt một lần (CEO)

1. **Khóa Claude API trên Vercel** — vào platform.claude.com tạo khóa mới (nên tạo trong một Workspace).
   Vào Vercel > dự án `vietphap-khaosat` > **Settings > Environment Variables**, thêm:
   - `ANTHROPIC_API_KEY` = khóa vừa tạo (dán thẳng trong Vercel, **không gửi qua chat/Zalo**)
   - `ANTHROPIC_WORKSPACE_ID` = mã `wrkspc_…` (chỉ cần nếu khóa yêu cầu)

   Lưu xong bấm **Redeploy** để áp dụng.
2. **Tài khoản cho nhân viên Dược** — dùng chung kiểu tài khoản với Bảng chấm công: CEO, tài khoản `cham_cong_staff`
   hoặc tài khoản được đánh dấu quản lý chấm công đều vào được.
3. **Nạp danh mục trên máy Dược**: mở trang, bấm **📥 Cập nhật danh mục**, chọn cùng lúc 3 file Excel:
   - Bảng kê nhập (xuất từ HIS, tên file có chữ "Bảng kê")
   - Báo cáo nhập xuất tồn (xuất từ HIS, tên file có chữ "Nhập xuất tồn")
   - Sổ chi tiết mua hàng (xuất từ MISA, tên file có chữ "mua hàng")

   Danh mục, thư viện quy đổi đã học và lịch sử chấm điểm **chỉ lưu trong trình duyệt của máy đó** — không lên mạng,
   không lên GitHub. Đổi máy / xóa dữ liệu trình duyệt thì nạp lại danh mục; thư viện quy đổi có thể lưu ra file
   (⚙ Cài đặt > Lưu thư viện ra file) rồi nạp lại.

## B. Quy trình hằng ngày (nhân viên Dược) — 3 bước

1. **① Hóa đơn**: thả file PDF vào ô lớn (hoặc Ctrl + V ảnh chụp) — app tự đọc, 20–60 giây.
2. **② Kiểm tra & nhập HIS**: 
   - Hàng trên cùng: Đơn vị giao, Số HĐ, Ngày HĐ, Thuế, Tổng tiền. Bên dưới chỉ hiện các lỗi cần xử lý.
   - **Bấm vào ô nào là copy ô đó**, sang HIS bấm Ctrl + V. Ô đã copy hiện dấu ✓ để biết đã dán tới đâu.
   - Dòng **vàng**: bấm vào tên hàng để xem chi tiết (mã HIS, quy đổi, giá lần trước), đúng thì tick ✓.
     Dòng **đỏ**: chưa có trong HIS / ĐVT chưa nhỏ nhất — tạo mã trên HIS trước.
   - Hóa đơn nhiều mức thuế: chọn Phiếu 1 / Phiếu 2 ở trên cùng, nhập từng phiếu.
3. **③ Chấm điểm**: chụp màn hình phiếu trên HIS (Windows + Shift + S), Ctrl + V vào ô — app tự chấm và báo
   "✔ Đúng 100%" hoặc từng chỗ sai.

Nút ⚙: cập nhật danh mục, lịch sử chấm điểm, tải Excel (dự phòng), cài đặt.

## C. Quy tắc tính giá đã đối chiếu với HIS thật

- Đơn giá HIS = Thành tiền ÷ Số lượng nhỏ nhất, HIS lưu **giá đã gồm VAT** (VD: 34.200 × 1,05 = 35.910).
- Thuế % đặt ở đầu phiếu → mỗi phiếu chỉ 1 mức thuế; hóa đơn nhiều mức thuế phải tách phiếu.
- Hàng khuyến mại **gộp vào số lượng** cùng dòng (giữ nguyên thành tiền).

## D. Kỹ thuật

- Trang: `public/nhap-hoa-don/` (`app.js` tính toán, `danh-muc.js` đăng nhập + đọc Excel bằng SheetJS).
- Server: `api/_lib/nhapHoaDon.js`, gọi qua `api/cham-cong-whoami.js?module=nhap-hoa-don` (gói Vercel giới hạn 12 function).
  Model `claude-opus-5-5`, structured outputs, có `fallbacks: "default"`. Khuôn JSON và lời dặn AI cố định ở server.
- Vercel nhận tối đa ~4,5MB mỗi lần gửi: PDF lớn hơn khoảng 3MB sẽ bị báo lỗi, cần in lại nhỏ hơn.
