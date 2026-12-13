-- ============================================================================
-- VIỆT PHÁP · DANH MỤC NGÀY NGHỈ LỄ CHÍNH THỨC CHO MODULE "BẢNG CHẤM CÔNG"
-- (dùng để tính đúng cột "Số công làm ngày lễ (300% lương)" khi xuất "Bảng
-- chấm công bảo hiểm" theo mẫu công ty).
-- Chạy 1 lần trong Supabase SQL Editor (project vietphap-khaosat2).
--
-- LƯU Ý QUAN TRỌNG: Điều 112 Bộ luật Lao động 2019 chỉ ấn định NGÀY CỤ THỂ
-- cho 4 dịp: Tết Dương lịch (01/01), Giỗ Tổ Hùng Vương (10/3 âm lịch), Ngày
-- Chiến thắng (30/4), Quốc tế Lao động (01/5), Quốc khánh (02/9 + 1 ngày
-- liền kề). RIÊNG TẾT ÂM LỊCH luật chỉ quy định TỔNG 5 ngày — chọn đúng 5
-- ngày dương lịch nào là do PHÒNG KHÁM TỰ QUYẾT ĐỊNH mỗi năm (không có lịch
-- chung bắt buộc cho doanh nghiệp tư nhân), nên bảng này KHÔNG thể tự động
-- 100% — cần chị xác nhận/cập nhật đúng ngày Tết Âm lịch thực tế phòng khám
-- nghỉ mỗi năm (và ngày liền kề Quốc khánh nếu phòng khám tự chọn khác luật
-- mặc định) ngay trong tab Cài đặt của module, 1 lần mỗi dịp lễ.
-- ============================================================================

create table if not exists cham_cong_holidays (
  id          uuid primary key default gen_random_uuid(),
  ngay        date not null unique,    -- ngày dương lịch nghỉ lễ hưởng nguyên lương
  ten_le      text not null,           -- VD "Tết Dương lịch", "Giỗ Tổ Hùng Vương", "Tết Nguyên đán (mùng 1)"...
  created_at  timestamptz not null default now()
);

-- Seed các ngày đã xác nhận qua tra cứu (13/12/2026) cho các dịp SẮP TỚI gần
-- nhất — Quý 4/2026 (tháng 10-12/2026) đang chấm công hiện KHÔNG có ngày lễ
-- nào theo luật, nên bảng này ban đầu chỉ cần có mốc Tết Dương lịch 2027.
-- Thêm các ngày lễ khác (Giỗ Tổ, 30/4, 1/5, 2/9, Tết Âm lịch) của từng năm
-- ngay khi có lịch chính thức — chị có thể tự thêm trong tab Cài đặt, không
-- cần sửa code.
insert into cham_cong_holidays (ngay, ten_le) values
  ('2027-01-01', 'Tết Dương lịch')
on conflict (ngay) do nothing;
