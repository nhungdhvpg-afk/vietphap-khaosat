# Hướng dẫn dùng module "Bảng giao việc" — Việt Pháp

Trang `/giao-viec` trong cùng app khảo sát, chung Supabase/Vercel, không cần
thêm biến môi trường. Nhân viên vào bằng **mã cá nhân**, không cần email.

## Bước 1 — Chạy SQL (làm TRƯỚC khi đưa code lên)

1. Supabase (project `vietphap-khaosat2`) > **SQL Editor > New query**.
2. Dán toàn bộ `supabase/schema_giao_viec.sql`, bấm **Run**.
   Đã chạy bản trước (mã 8 ký tự) thì chạy lại bản này: mọi người được cấp
   mã mới, việc đã nhập không mất.
   Khi file có bản mới cũng chạy lại như vậy; ai đã có mã thì mã giữ nguyên
   (kết quả trống là đúng).
3. Kết quả hiện ra là **mã đăng nhập của từng người. Chép lại ngay**: mã chỉ
   hiện 1 lần. Gửi riêng cho từng người, không gửi vào nhóm chung.

## Bước 2 — Đưa code lên

Merge vào nhánh chính, Vercel tự build. Mở `<link-app>/giao-viec`.

## Quyền

| | Nhân viên | Quản lý |
|---|---|---|
| Xem việc | Của mình | Tất cả |
| Thêm việc | Cho chính mình | Cho mọi nhân viên |
| Sửa trạng thái, tiến độ, ghi chú, cần hỗ trợ; xóa | Việc của mình | Mọi việc |
| Báo cáo tuần, Hiệu quả, quản lý nhân viên | Không | Có |

- Đăng nhập giữ 7 ngày trên máy đó. Máy dùng chung: bấm **Thoát**.
- Mã gồm **tên không dấu + 2 số**, ví dụ HOA88. Gõ thường, gõ có dấu đều được.
- Sai 10 lần trong 24 giờ với cùng một tên thì tên đó bị khóa; cấp lại mã là mở.
  Sai 20 lần trong 15 phút từ cùng một mạng thì mạng đó chờ 15 phút.
- Mã 2 số tiện nhưng dễ đoán: không ghi thông tin bệnh nhân vào nội dung việc.
- Màn hình tự cập nhật mỗi 30 giây.

## Đọc màn hình

- Mỗi việc một dòng: trạng thái, hạn, tiến độ. **Bấm vào dòng** để mở yêu cầu
  chi tiết, ghi chú, hạn chót, gắn nhân sự, xóa.
- Việc của mình xếp theo độ gấp: cần xử lý gấp, quá hạn, hôm nay, 7 ngày tới,
  sau đó. Việc đã xong gập lại cuối danh sách.
- Bấm một ngày trên dải 7 ngày để xem tên các việc đến hạn (chỉ máy tính).
- Chỉ quản lý sửa được hạn chót.

## Việc của quản lý và gắn nhân sự

Trang quản lý có 2 thẻ: **Việc của tôi** và **Việc nhân viên**.

- **Việc của tôi:** quản lý lập kế hoạch và ghi tiến độ của mình. Nhân viên
  không thấy.
- **+ Gắn nhân sự:** giao một phần việc cho nhân viên, có hạn và yêu cầu riêng.
  Phần đó vào danh sách của họ như việc được giao. Họ chỉ biết thêm tên và
  tiến độ chung của việc chính.
- **Tiến độ việc chính** là trung bình các phần. Mọi phần xong thì hiện "chờ
  chốt", quản lý tự chuyển việc chính sang "Xong".
- **Gỡ:** phần việc biến khỏi danh sách của nhân viên, nhật ký vẫn giữ. Còn
  người đang gắn thì chưa xóa được việc chính.

## Yêu cầu chi tiết và nhắc gấp

- **Yêu cầu chi tiết:** nhập khi giao việc, hoặc sửa sau ngay trong thẻ việc.
  Nhân viên chỉ đọc.
- **Nhắc gấp (nút đỏ):** việc chuyển đỏ và lên đầu danh sách; đầu trang của
  nhân viên hiện khung đỏ cho tới khi bấm "Đã nhận, xử lý ngay". Quản lý thấy
  giờ nhắc và giờ nhận. "Nhắc lại" thì nhân viên phải xác nhận lại. Việc xong
  thì tự hết gấp.
- Báo đỏ hiện trong khoảng 30 giây nếu nhân viên **đang mở trang** (tab chạy
  nền có thể chậm hơn). Ai không mở trang thì dùng "Chép tin nhắn Zalo" để
  gửi cho họ.

## Việc quản trị hay gặp

Trên trang quản lý, bấm **Báo cáo · Hiệu quả · Nhân viên** ở thẻ Việc nhân viên:

- **Thêm nhân viên:** nhập tên và bộ phận, bấm "Thêm nhân viên". Mã hiện ra
  một lần, lấy theo tên gọi: "Nguyễn Thị Hoa" có mã dạng HOA88.
- **Quên mã:** bấm "Cấp mã mới". Mã cũ và mọi máy đang đăng nhập hết hiệu lực.
- **Sửa tên, bộ phận:** sửa ngay trong bảng, rời ô là lưu. Mã không đổi.
- **Nghỉ việc:** bấm "Cho nghỉ". Người đó không đăng nhập được, lịch sử việc
  vẫn giữ. "Mở lại" thì dùng lại mã cũ.

Hai việc sau chạy trong SQL Editor:

```sql
-- Quản lý quên mã
select staff_issue_code(id) from staff where name = 'Chị Rose';

-- Nhật ký: ai đổi gì, lúc nào
select e.at at time zone 'Asia/Ho_Chi_Minh' as luc, s.name, t.title, e.field, e.old_value, e.new_value
from task_events e join staff s on s.id = e.actor join tasks t on t.id = e.task_id
order by e.id desc limit 100;
```

## Cách tính màn hình "Hiệu quả"

- **Đúng hạn:** việc xong không muộn hơn ngày hạn, trên tổng việc có hạn đã
  xong trong kỳ cộng việc đang quá hạn.
- **Thời gian bắt đầu:** trung vị từ lúc tạo việc đến lần đầu rời "Chưa làm"
  hoặc có tiến độ.
- **Báo vướng sớm:** bật "Cần hỗ trợ" trước ngày hạn, trên tổng việc có hạn đã
  bật. "Trễ mà không báo" là việc trễ chưa từng bật.
- **Cập nhật đều:** số ngày trong kỳ có tự cập nhật; "Im trên 3 ngày" là việc
  còn mở mà người đó không động đến quá 3 ngày.
- **Việc tự lập:** việc tự thêm trên tổng việc tạo trong kỳ. "Đã xóa" để biết
  có việc bị xóa khỏi các chỉ số trên.

## Cho người bảo trì

- API: `api/giao-viec.js`, là function thứ 12, **chạm trần gói Vercel Hobby**.
  Module sau phải gộp vào file có sẵn.
- Trình duyệt không đọc được bảng nào: RLS bật, không có policy, đã thu hồi
  quyền của `anon`/`authenticated`. Lọc theo `owner` nằm trong API.
