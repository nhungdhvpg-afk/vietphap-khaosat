-- ============================================================================
-- VIỆT PHÁP · BỎ GIỚI HẠN SỐ NGƯỜI 1 ĐIỀU DƯỠNG ĐƯỢC THEO DÕI CÙNG LÚC
-- Chạy 1 lần trong Supabase SQL Editor.
--
-- Theo yêu cầu CEO: "không giới hạn người trông giám sát, theo dõi" — vai
-- trò "theo dõi" (Điện châm/Hào châm/Thủy châm) không còn giới hạn số bệnh
-- nhân cùng lúc nữa (trước đây mặc định 4/8/4). Đặt về 1 số rất lớn
-- (999999) thay vì sửa thuật toán, để vẫn giữ nguyên cơ chế "sức chứa" sẵn
-- có (có thể chỉnh lại qua Cài đặt > Sức chứa theo dõi nếu sau này cần giới
-- hạn lại) — không ảnh hưởng vai trò "thực hiện" (vẫn luôn độc chiếm, không
-- bao giờ gán 2 việc chồng giờ).
-- ============================================================================

update ctt_procedure_types set monitor_max_patients = 999999 where code in ('DC', 'HC', 'TC');
