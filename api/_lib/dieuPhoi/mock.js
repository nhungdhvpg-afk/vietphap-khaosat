// Dữ liệu giả lập để thử app trên máy tính (DP_MOCK=1, KHÔNG chạy trên Vercel).
const { memoryBackend } = require('./store');
const { MAIN_TAB_DEFAULT } = require('./defaults');

let backend = null;

function mockBackend() {
  if (backend) return backend;
  const header = ['Mã', 'Mảng/Dự án', 'Trụ cột', 'Hiện trạng', 'Việc cần làm tiếp theo', 'Cần chị cung cấp/quyết định', 'Ưu tiên', 'Hạn', 'Trạng thái', 'Người phụ trách', 'Nguồn/link', 'Ngày cập nhật', 'Ghi chú'];
  backend = memoryBackend({
    [MAIN_TAB_DEFAULT]: [
      ['BẢNG ĐIỀU PHỐI CEO — BẢN SAO THỬ'],
      [],
      header,
      ['CV01', 'Hồ sơ BHYT', '2. Uy tín – Pháp lý', 'BHXH báo 12 hồ sơ lỗi', 'Rà soát hồ sơ lỗi quý 3 với KHTH', '', 'Cao', '10/12/2026', 'Đang làm', 'BS Mỹ Lệ', '', '', ''],
      ['CV02', 'KSK doanh nghiệp KCN', '3. Tăng trưởng', 'Đã gửi hồ sơ năng lực', 'Gửi báo giá gói KSK cho công ty ở KCN Quang Châu', 'Duyệt mức giá', 'Cao', '18/12/2026', 'Chờ chị', 'Chị', '', '', ''],
      ['CV03', 'Website', '3. Tăng trưởng', '', 'Viết 3 bài cẩm nang Sản', '', 'Thấp', '', 'Chưa làm', 'Chị', '', '', ''],
      ['CV04', 'Lương', 'Tài chính', '', 'Duyệt bảng lương tháng 12', '', 'Cao', '05/01/2027', 'Chưa làm', 'Hoàng', '', '', ''],
      ['CV05', 'Công nợ NCC', 'Tài chính', '', 'Đối chiếu công nợ TMB Lab', '', 'TB', '', 'Xong', 'Đồng', '', '', ''],
      ['CV06', 'Thiết bị', '1. Vận hành', 'Máy in phiếu tầng 1 hay kẹt', 'Gọi anh Tiến kiểm tra kết nối máy in HIS', '', 'TB', '', 'Chờ bên ngoài', 'Lễ tân tầng 1', '', '', '[Làm nhanh]'],
    ],
  });
  return backend;
}

module.exports = { mockBackend };
