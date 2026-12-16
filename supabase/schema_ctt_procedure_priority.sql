-- ============================================================================
-- VIỆT PHÁP · ƯU TIÊN THỦ THUẬT KHI CÓ THỂ CHỌN NHIỀU PHƯƠNG ÁN
-- Chạy 1 lần trong Supabase SQL Editor.
--
-- Theo yêu cầu CEO (12/2026): đổi toàn bộ trường hợp trước đây hệ thống tự
-- ưu tiên Xông hơi (khi không ép combo cụ thể) sang ưu tiên Cứu ngải. Đồng
-- thời bổ sung 2 cài đặt mới để chọn ưu tiên thủ thuật ở màn hình "Cài đặt"
-- > "Mục tiêu tối ưu" (chỉ có tác dụng khi đang chọn "Ưu tiên theo thủ thuật
-- đã chọn" — không ảnh hưởng chế độ "Tối đa hoá số bệnh nhân đáp ứng"):
--   - step2_priority: 'DC' (Điện châm, giữ nguyên mặc định cũ) hoặc 'HC'
--     (Hào châm).
--   - step4_priority: 'CN' (Cứu ngải, MẶC ĐỊNH MỚI) hoặc 'XH' (Xông hơi,
--     mặc định cũ).
-- ============================================================================

insert into ctt_settings (key, value, label, description)
values
  ('step2_priority', 'DC', 'Bước Điện châm/Hào châm: ưu tiên', 'DC = ưu tiên Điện châm (mặc định); HC = ưu tiên Hào châm. Chỉ áp dụng khi "Mục tiêu tối ưu" đang chọn "Ưu tiên theo thủ thuật đã chọn".'),
  ('step4_priority', 'CN', 'Bước Xông hơi/Cứu ngải: ưu tiên', 'CN = ưu tiên Cứu ngải (mặc định mới, 12/2026); XH = ưu tiên Xông hơi (mặc định cũ). Chỉ áp dụng khi "Mục tiêu tối ưu" đang chọn "Ưu tiên theo thủ thuật đã chọn".')
on conflict (key) do nothing;
