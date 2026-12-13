-- ============================================================================
-- CẬP NHẬT DANH SÁCH NHÂN SỰ KHỐI HÀNH CHÍNH — theo yêu cầu chị ngày 13/12/2026
-- Chạy 1 lần trong Supabase SQL Editor (project vietphap-khaosat2).
-- ============================================================================

-- 1. Hoàng Thị Thu đã nghỉ/thôi vai trò này -> ẩn khỏi bảng mới, vẫn giữ
--    lịch sử (không xoá hẳn).
update cham_cong_roster
set active = false, updated_at = now()
where ho_ten = 'Hoàng Thị Thu' and khoi = 'Khối hành chính';

-- 2. Sửa đúng tên đầy đủ: "Triệu Khánh Hạ" -> "Triệu Thị Khánh Hạ".
update cham_cong_roster
set ho_ten = 'Triệu Thị Khánh Hạ', updated_at = now()
where ho_ten = 'Triệu Khánh Hạ' and khoi = 'Khối hành chính';

-- 3. Thêm bộ phận Kế toán (2 người) vào Khối hành chính.
insert into cham_cong_roster (stt, ho_ten, ngach_bac, khoi, active) values
  (4, 'Dương Văn Hoàng', 'Kế toán', 'Khối hành chính', true),
  (5, 'Lê Văn Đồng', 'Kế toán', 'Khối hành chính', true);

-- Kiểm tra lại sau khi chạy — phải thấy đúng Đặng Hồng Nhung + Triệu Thị
-- Khánh Hạ + Dương Văn Hoàng + Lê Văn Đồng còn "active" = true, Hoàng Thị
-- Thu "active" = false.
select ho_ten, ngach_bac, khoi, active from cham_cong_roster where khoi = 'Khối hành chính' order by active desc, stt;
