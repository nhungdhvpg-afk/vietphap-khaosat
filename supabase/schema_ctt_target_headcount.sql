-- ============================================================================
-- VIỆT PHÁP · MỤC TIÊU SỐ NGƯỜI CẦN CHIA TRONG NGÀY
-- Chạy 1 lần trong Supabase SQL Editor.
--
-- Theo yêu cầu CEO: thêm nguyên tắc "không đủ giờ làm trọn 4 thủ thuật thì
-- chia 3 hoặc 2 cũng được", áp dụng khi cần đạt đủ MỤC TIÊU số người chia
-- trong ngày (nhập ở tab "Chia thủ thuật" cùng lúc với số suất dành riêng).
-- 0/để trống = không đặt mục tiêu, giữ nguyên hành vi cũ (chỉ xếp đủ 4 bước,
-- ai không đủ giờ thì báo thiếu như trước).
-- ============================================================================

alter table ctt_reserved_slots add column if not exists target_headcount int not null default 0;
