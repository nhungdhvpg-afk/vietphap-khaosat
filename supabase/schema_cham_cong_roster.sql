-- ============================================================================
-- VIỆT PHÁP · DANH SÁCH NHÂN SỰ "KHÔNG CÓ TRONG DỮ LIỆU HIS" CHO MODULE
-- "BẢNG CHẤM CÔNG Y SĨ - BÁC SĨ" (dùng khi xuất "Bảng chấm công bảo hiểm"
-- theo đúng mẫu công ty đang dùng).
-- Chạy 1 lần trong Supabase SQL Editor (project vietphap-khaosat2).
--
-- Vì sao cần bảng này: 3 file HIS (chi phí chi tiết / kết quả CLS / sổ thủ
-- thuật) chỉ ghi nhận NGƯỜI TRỰC TIẾP KHÁM/THỰC HIỆN dịch vụ — khối hành
-- chính (PGĐ, nhân viên văn phòng...) và bất kỳ ai không đứng tên trong 3
-- file đó sẽ KHÔNG được công cụ tự động phát hiện. Bảng này lưu lại đúng
-- tên + chức vụ + khối của những người đó (trích từ file "Bảng công quý 3 -
-- tháng 9" chị cung cấp) để mỗi tháng xuất "Bảng chấm công bảo hiểm" vẫn giữ
-- đúng vị trí dòng của họ trong bảng (để trống ô ngày công, tô vàng cho chị
-- tự điền tay) — KHÔNG bị rơi mất khỏi bảng chỉ vì không có trong HIS.
--
-- Không chứa dữ liệu bệnh nhân/BHYT nên lưu trên server là hợp lý (khác với
-- báo cáo gốc 3 file HIS, luôn xử lý client-side).
-- ============================================================================

create table if not exists cham_cong_roster (
  id          uuid primary key default gen_random_uuid(),
  stt         integer,                 -- STT hiển thị trong khối (chỉ để tham khảo, không bắt buộc duy nhất)
  ho_ten      text not null,
  ngach_bac   text,                    -- "Ngạch bậc lương hoặc cấp bậc chức vụ" (PGĐ, NV, BS, DD, DS, KTV, YS...)
  khoi        text not null,           -- Tên khối đúng như trong mẫu: "Khối hành chính" / "Bác sỹ" / "Khối điều dưỡng, Y sĩ, KTV, Dược sĩ"
  active      boolean not null default true,  -- false = đã nghỉ việc, ẩn khỏi bảng mới nhưng vẫn giữ lịch sử
  note        text,                    -- ghi chú tự do (VD "nghỉ thai sản từ 10/2026")
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists cham_cong_roster_khoi_idx on cham_cong_roster (khoi);

-- Dữ liệu mặc định ban đầu, trích đúng từ file "Bảng công quý 3 - tháng 9"
-- chị gửi (ngày 13/12/2026). Chị có thể sửa/thêm/xoá sau trong tab Cài đặt
-- của module — bảng này chỉ cần chạy đúng 1 lần.
insert into cham_cong_roster (stt, ho_ten, ngach_bac, khoi) values
  (1, 'Hoàng Thị Thu', 'PGĐ', 'Khối hành chính'),
  (2, 'Triệu Khánh Hạ', 'NV', 'Khối hành chính'),
  (3, 'Đặng Hồng Nhung', 'PGĐ', 'Khối hành chính'),
  (1, 'Đỗ Thị Giang', 'BS', 'Bác sỹ'),
  (2, 'Giáp Thị Ngọc Châm', 'BS', 'Bác sỹ'),
  (3, 'Nguyễn Văn Hiếu', 'BS', 'Bác sỹ'),
  (4, 'Nguyễn Thị Hạ', 'BS', 'Bác sỹ'),
  (5, 'Hà Trọng Nghĩa', 'BS', 'Bác sỹ'),
  (6, 'Lê Ngọc Phú', 'BS', 'Bác sỹ'),
  (7, 'Lê Ngọc Diệp', 'BS', 'Bác sỹ'),
  (9, 'Vũ Văn Thịnh', 'BS', 'Bác sỹ'),
  (10, 'Bùi Đăng Hải', 'BS', 'Bác sỹ'),
  (12, 'Nguyễn Bá Đại', 'BS', 'Bác sỹ'),
  (13, 'Ngô Thị Mỹ Lệ', 'BS', 'Bác sỹ'),
  (14, 'Nguyễn Văn Tú', 'BS', 'Bác sỹ'),
  (15, 'Hà Thị Thanh Nhàn', 'BS', 'Bác sỹ'),
  (16, 'Mai Thị Thúy', 'BS', 'Bác sỹ'),
  (17, 'Giáp Thị Lệ', 'BS', 'Bác sỹ'),
  (18, 'Nguyễn Thị Oanh', 'BS', 'Bác sỹ'),
  (19, 'Chu Bá Linh', 'BS', 'Bác sỹ'),
  (20, 'Trần Thị Thu Lan', 'BS', 'Bác sỹ'),
  (21, 'Hoàng Thị Ngọc Bích', 'BS', 'Bác sỹ'),
  (22, 'Lưu Trí Hòa', 'BS', 'Bác sỹ'),
  (1, 'Đỗ Văn Thắng', 'ĐD', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (2, 'Vi Thị Hoá', 'ĐD', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (3, 'Ngô Văn Thường', 'ĐD', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (4, 'Trần Thị Diễm Quỳnh', 'DS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (6, 'Nguyễn Thị Hạnh', 'DS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (7, 'Nguyễn Văn Trường', 'KTV', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (8, 'Hà Thị Linh', 'KTV', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (9, 'Nguyễn Văn Quân', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (10, 'Nguyễn Thị Mỹ Hồng', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (11, 'Đỗ Thị Hoa', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (12, 'Nguyễn Thanh Tuấn', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (13, 'Lý Hồng Vỹ', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (14, 'Trần Văn Quyết', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (15, 'Nguyễn Hồng Quân', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ'),
  (16, 'Trần Đắc Hùng', 'YS', 'Khối điều dưỡng, Y sĩ, KTV, Dược sĩ')
on conflict do nothing;
