// Giá trị mặc định của app "Điều phối CEO".
// Mọi mục đánh dấu [GIẢ ĐỊNH] đều chỉnh được trong màn hình Cài đặt
// (lưu ở tab App_CaiDat của Google Sheet), không viết cứng ở đây.

const MAIN_TAB_DEFAULT = 'Bảng điều phối CEO';
// Mã Google Sheet mặc định = BẢN SAO để thử ("BẢN THỬ – Việc từ Zalo – Bản tin sáng").
// Mã này không phải mật khẩu: chỉ tài khoản được chị chia sẻ mới mở được Sheet.
// Đổi sang Sheet thật: dán link mới ở Cài đặt > Kết nối Google Sheet.
const SHEET_ID_MAC_DINH = '1wy9Z9_LdQI3deL5mLa8p31MxlFHnwko_DldE-UUUbKE';
const HEADER_ROW = 3; // tiêu đề ở dòng 3
const FIRST_DATA_ROW = 4; // dữ liệu từ dòng 4

const TAB_SETTINGS = 'App_CaiDat';
const TAB_DICT = 'App_TuDien';
const TAB_LOG = 'App_NhatKy';

// Thứ tự cột A–M — KHÔNG đổi.
const COLUMNS = [
  { key: 'ma', title: 'Mã' },
  { key: 'mang', title: 'Mảng/Dự án' },
  { key: 'tru_cot', title: 'Trụ cột' },
  { key: 'hien_trang', title: 'Hiện trạng' },
  { key: 'viec', title: 'Việc cần làm tiếp theo' },
  { key: 'can_chi', title: 'Cần chị cung cấp/quyết định' },
  { key: 'uu_tien', title: 'Ưu tiên' },
  { key: 'han', title: 'Hạn' },
  { key: 'trang_thai', title: 'Trạng thái' },
  { key: 'nguoi', title: 'Người phụ trách' },
  { key: 'nguon', title: 'Nguồn/link' },
  { key: 'ngay_cap_nhat', title: 'Ngày cập nhật' },
  { key: 'ghi_chu', title: 'Ghi chú' },
];

const TRU_COT = [
  '3. Tăng trưởng',
  '1. Vận hành',
  '2. Uy tín – CSR',
  '2. Uy tín – Pháp lý',
  'Tài chính',
  'Khác',
];

const TRANG_THAI = ['Chưa làm', 'Đang làm', 'Chờ chị', 'Chờ bên ngoài', 'Cần xác nhận', 'Định kỳ', 'Xong'];
const UU_TIEN = ['Cao', 'TB', 'Thấp'];
const LOAI_DOI_TUONG = ['CQNN', 'Khách hàng/Đối tác', 'Công nợ', 'Nội bộ'];

// Nhãn gắn vào cột Ghi chú (M) để app nhận lại khi đọc.
const TAGS = {
  han_de_xuat: '[Hạn đề xuất]',
  can_xac_nhan_cv: '[Cần xác nhận hạn trên công văn]',
  lam_nhanh: '[Làm nhanh]',
};

// Cài đặt: key, giá trị mặc định, nhãn, mô tả, kiểu ô nhập.
const SETTINGS = [
  { key: 'khung_1', value: '07:00-09:30 | Giờ cao điểm bệnh nhân – chỉ báo việc khẩn', label: 'Khung giờ 1 [GIẢ ĐỊNH]', type: 'text', mo_ta: 'Dạng "giờ bắt đầu-giờ kết thúc | việc nên làm". Để trống nếu không dùng.' },
  { key: 'khung_2', value: '09:30-11:30 | Việc khó, cần tập trung', label: 'Khung giờ 2 [GIẢ ĐỊNH]', type: 'text', mo_ta: 'Như trên.' },
  { key: 'khung_3', value: '13:30-16:30 | Họp, đối tác, di chuyển, việc vặt', label: 'Khung giờ 3 [GIẢ ĐỊNH]', type: 'text', mo_ta: 'Như trên.' },
  { key: 'khung_4', value: '20:00-21:00 | Rà lại ngày, chốt việc ngày mai', label: 'Khung giờ 4 [GIẢ ĐỊNH]', type: 'text', mo_ta: 'Như trên.' },
  { key: 'khung_chi_viec_khan', value: '1', label: 'Khung chỉ hiện việc khẩn [GIẢ ĐỊNH]', type: 'select', options: ['', '1', '2', '3', '4'], mo_ta: 'Số thứ tự khung giờ mà trong lúc đó danh sách chỉ hiện việc khẩn (vẫn có nút "Xem tất cả"). Để trống = không lọc.' },
  { key: 'nguong_cao_ngay', value: '3', label: 'Mức Cao khi hạn còn ≤ (ngày)', type: 'number', mo_ta: 'Việc có hạn trong số ngày này (hoặc quá hạn) được xếp mức Cao.' },
  { key: 'han_cqnn_gio', value: '24', label: 'Hạn đề xuất việc cơ quan nhà nước (giờ)', type: 'number', mo_ta: 'Hạn để đọc/phản hồi. App luôn kèm cảnh báo "Cần xác nhận hạn trên công văn".' },
  { key: 'han_doi_tac_gio', value: '24', label: 'Hạn đề xuất việc khách hàng/đối tác/công nợ (giờ)', type: 'number', mo_ta: '' },
  { key: 'han_noi_bo_cao_ngay', value: '3', label: 'Hạn đề xuất việc nội bộ mức Cao (ngày)', type: 'number', mo_ta: '' },
  { key: 'han_noi_bo_tb_ngay', value: '7', label: 'Hạn đề xuất việc nội bộ mức TB (ngày)', type: 'number', mo_ta: 'Việc mức Thấp để trống hạn.' },
  { key: 'cuoi_tuan_la', value: 'Thứ Bảy', label: '"Cuối tuần" nghĩa là [GIẢ ĐỊNH]', type: 'select', options: ['Thứ Bảy', 'Chủ nhật'], mo_ta: 'Dùng khi chị nói "cuối tuần", "trong tuần".' },
  { key: 'dau_thang_ngay', value: '5', label: '"Đầu tháng" nghĩa là ngày [GIẢ ĐỊNH]', type: 'number', mo_ta: 'Dùng khi chị nói "đầu tháng sau".' },
  { key: 'tu_dong_tach_viec', value: 'Có', label: 'Tự tách nhiều việc trong một lần nói [GIẢ ĐỊNH]', type: 'select', options: ['Có', 'Không'], mo_ta: '"Không" = mỗi lần nói/dán chỉ tạo 1 việc.' },
  { key: 'nguoi_mac_dinh', value: 'Chị', label: 'Người phụ trách khi chị tự làm', type: 'text', mo_ta: 'Ghi vào cột "Người phụ trách" khi việc không giao cho ai.' },
  { key: 'nhac_cho_sau_gio', value: '48', label: 'Nhắc việc "đang chờ người khác" sau (giờ) — dùng ở Bản 2', type: 'number', mo_ta: '' },
  { key: 'gio_email_top3', value: '07:00', label: 'Giờ gửi email Top 3 [GIẢ ĐỊNH] — dùng ở Bản 2', type: 'text', mo_ta: '' },
  { key: 'top3_hom_nay', value: '', label: 'Top 3 chị tự chọn (app tự ghi)', type: 'hidden', mo_ta: 'Dạng "dd/mm/yyyy|CV01,CV02,CV03". Không cần sửa tay.' },
];

// Từ điển ban đầu. Loại: Viết tắt / Phần mềm / Địa danh – Đơn vị /
// Người nội bộ / Người ngoài / Tên dễ nhầm.
// - Với người: "Tên" là tên chuẩn ghi vào Sheet; "Từ khóa" là các cách gọi khác.
// - Với "Tên dễ nhầm": "Tên" là tên gọi tắt (Hùng), "Ý nghĩa" là một người cụ thể,
//   "Từ khóa" là những chữ giúp phân biệt (nếu câu có chữ đó thì không cần hỏi lại).
const DICT_TYPES = ['Viết tắt', 'Phần mềm', 'Địa danh – Đơn vị', 'Người nội bộ', 'Người ngoài', 'Tên dễ nhầm'];

const ABBR = [
  ['BHYT', 'Bảo hiểm y tế'], ['BHXH', 'Bảo hiểm xã hội'], ['KCB', 'Khám chữa bệnh'],
  ['KSK', 'Khám sức khỏe'], ['SYT', 'Sở Y tế'], ['CQNN', 'Cơ quan nhà nước'], ['CV', 'Công văn'],
  ['HĐTV', 'Hội đồng thành viên'], ['HĐLĐ', 'Hợp đồng lao động'], ['YHCT', 'Y học cổ truyền'],
  ['KHTH', 'Kế hoạch tổng hợp'], ['KSNK', 'Kiểm soát nhiễm khuẩn'], ['BAĐT', 'Bệnh án điện tử'],
  ['ĐKHN', 'Đăng ký hành nghề'], ['DVKT', 'Dịch vụ kỹ thuật'], ['TTV', 'Thủ thuật viên'],
  ['ĐD', 'Điều dưỡng'], ['XN', 'Xét nghiệm'], ['NCC', 'Nhà cung cấp'], ['KT', 'Kế toán'],
  ['VT-VPP', 'Vật tư – văn phòng phẩm'], ['NCT', 'Người cao tuổi'], ['KCN', 'Khu công nghiệp'],
  ['OA', 'Zalo OA'], ['GPP/GSP', 'Thực hành tốt nhà thuốc / bảo quản thuốc'], ['CK', 'Chuyển khoản'],
];
const SOFTWARE = [['HIS BVST', 'Phần mềm quản lý phòng khám'], ['MISA', 'Phần mềm kế toán'], ['Supabase', 'Cơ sở dữ liệu app'], ['Vercel', 'Nơi chạy app']];
const PLACES = [
  ['Nếnh', 'Phường Nếnh, Bắc Ninh'], ['Việt Yên', 'Địa danh'], ['Thân Công Tài', 'Đường 336 Thân Công Tài'],
  ['Tâm Phúc', 'Đơn vị kế toán'], ['Bố Hạ', 'Địa danh'], ['Đông Bắc', 'Kế toán thuế'], ['Metalab', 'Nhà cung cấp/đối tác xét nghiệm'],
  ['TMB Lab', 'Nhà cung cấp/đối tác xét nghiệm'], ['Michi USA', 'Đối tác'], ['Skyline', 'Máy đồ uống'], ['Mắt Ánh Dương', 'Đối tác'],
];
// [Tên chuẩn, vai trò, các cách gọi khác]
const STAFF = [
  ['Hoàng', 'Kế toán', 'anh Hoàng, chị Hoàng, KT Hoàng'],
  ['Đồng', 'Kế toán', 'anh Đồng, chị Đồng, KT Đồng'],
  ['Quỳnh', 'Dược sĩ, hồ sơ nhân sự', 'Diễm Quỳnh, DS Quỳnh'],
  ['Hùng Dược', 'Dược, đơn thuốc', ''],
  ['Nguyễn Trường', 'Xét nghiệm, dự trù vật tư', ''],
  ['Anh Tiến', 'Nhà cung cấp phần mềm HIS', 'Tiến HIS'],
  ['BS Mai Thúy', 'Bác sĩ YHCT', 'Mai Thúy, BS Thúy, bác sĩ Thúy'],
  ['BS Giang', 'Bác sĩ Nội', 'bác sĩ Giang'],
  ['Anh Đạt', 'Ban Giám đốc', 'Đạt'],
  ['Chị Nhung (Ban Giám đốc)', 'Ban Giám đốc', ''],
  ['Lễ tân tầng 1', 'Lễ tân', 'lễ tân'],
  ['BS Giáp Thị Lệ', 'Bác sĩ Nhi', 'Giáp Thị Lệ'],
  ['BS Mỹ Lệ', 'Kế hoạch tổng hợp', 'Mỹ Lệ'],
  ['BS Khánh Linh', 'Bác sĩ YHCT', 'Khánh Linh'],
  ['Thùy Linh', '', ''],
  ['Chủ tịch HĐTV', 'Chủ tịch Hội đồng thành viên (tên Hùng)', ''],
];
const OUTSIDE = [
  ['Trang', 'Kế toán thuế Đông Bắc', 'Trang Đông Bắc, chị Trang'],
  ['Anh Chiến', 'BHXH Việt Yên (cần chị xác nhận)', 'Chiến'],
  ['Anh Trường (BHXH)', 'BHXH Việt Yên', ''],
  ['Chị Thanh', 'BHXH Việt Yên', 'Thanh'],
  ['Huyền Nhung', 'Kế toán Tâm Phúc', ''],
  ['Chủ tịch Hội Doanh nghiệp', 'Hội Doanh nghiệp (tên Hùng)', ''],
];
// [Tên gọi tắt, Người cụ thể, Từ khóa phân biệt]
const AMBIGUOUS = [
  ['Hùng', 'Hùng Dược', 'dược, thuốc, đơn thuốc, nhà thuốc, kho thuốc'],
  ['Hùng', 'Chủ tịch HĐTV', 'HĐTV, hội đồng thành viên, chủ tịch công ty'],
  ['Hùng', 'Chủ tịch Hội Doanh nghiệp', 'hội doanh nghiệp, hiệp hội, hội DN'],
  ['Trường', 'Nguyễn Trường', 'xét nghiệm, XN, vật tư, dự trù, hóa chất'],
  ['Trường', 'Anh Trường (BHXH)', 'BHXH, BHYT, giám định, bảo hiểm'],
  ['Lệ', 'BS Giáp Thị Lệ', 'Giáp Thị Lệ, khoa Nhi, bác sĩ Nhi'],
  ['Lệ', 'BS Mỹ Lệ', 'Mỹ Lệ, KHTH, kế hoạch tổng hợp'],
  ['Nhung', 'Chị Nhung (Ban Giám đốc)', 'ban giám đốc, BGĐ'],
  ['Nhung', 'Huyền Nhung', 'Huyền Nhung, Tâm Phúc'],
  ['Linh', 'BS Khánh Linh', 'Khánh Linh, YHCT, cổ truyền'],
  ['Linh', 'Thùy Linh', 'Thùy Linh'],
];

function defaultDictRows() {
  const rows = [];
  ABBR.forEach(([t, y]) => rows.push({ loai: 'Viết tắt', ten: t, y_nghia: y, tu_khoa: '', ghi_chu: '' }));
  SOFTWARE.forEach(([t, y]) => rows.push({ loai: 'Phần mềm', ten: t, y_nghia: y, tu_khoa: '', ghi_chu: '' }));
  PLACES.forEach(([t, y]) => rows.push({ loai: 'Địa danh – Đơn vị', ten: t, y_nghia: y, tu_khoa: '', ghi_chu: '' }));
  STAFF.forEach(([t, y, k]) => rows.push({ loai: 'Người nội bộ', ten: t, y_nghia: y, tu_khoa: k, ghi_chu: '' }));
  OUTSIDE.forEach(([t, y, k]) => rows.push({ loai: 'Người ngoài', ten: t, y_nghia: y, tu_khoa: k, ghi_chu: '' }));
  AMBIGUOUS.forEach(([t, y, k]) => rows.push({ loai: 'Tên dễ nhầm', ten: t, y_nghia: y, tu_khoa: k, ghi_chu: 'Bắt buộc hỏi lại nếu câu không có từ khóa phân biệt' }));
  return rows;
}

function defaultSettings() {
  const out = {};
  SETTINGS.forEach((s) => { out[s.key] = s.value; });
  return out;
}

module.exports = {
  SHEET_ID_MAC_DINH, MAIN_TAB_DEFAULT, HEADER_ROW, FIRST_DATA_ROW, TAB_SETTINGS, TAB_DICT, TAB_LOG,
  COLUMNS, TRU_COT, TRANG_THAI, UU_TIEN, LOAI_DOI_TUONG, TAGS, SETTINGS, DICT_TYPES,
  defaultDictRows, defaultSettings,
};
