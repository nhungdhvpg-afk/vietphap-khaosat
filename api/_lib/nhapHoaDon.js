// Module "Nhập hóa đơn đầu vào HIS" (kho dược) — phần SERVER.
//
// Trang public/nhap-hoa-don/ chạy toàn bộ việc tính toán, quy đổi đơn vị,
// xuất Excel, chấm điểm ngay trong trình duyệt. Server chỉ làm 1 việc: nhận
// file hóa đơn PDF / ảnh chụp màn hình HIS, gửi sang Claude API để đọc chữ, rồi
// trả kết quả JSON về. Khóa Claude (ANTHROPIC_API_KEY) chỉ nằm trong biến môi
// trường của Vercel, KHÔNG BAO GIỜ gửi xuống trình duyệt.
//
// Được gọi từ api/cham-cong-whoami.js khi ?module=nhap-hoa-don (KHÔNG tách
// thành file api/*.js riêng vì gói Vercel đang dùng giới hạn 12 Serverless
// Functions — xem ghi chú trong api/_lib/cttAddPatient.js).
//
// Body (JSON): { loai: 'hoa_don' | 'man_hinh_his', noi_dung: [khối document/image/text], muc: 'medium'|'high' }
// Khuôn JSON (schema) và lời dặn hệ thống nằm cố định ở đây — trình duyệt
// không tự gửi lời dặn tùy ý, để endpoint không bị dùng làm "Claude miễn phí".
const { Anthropic } = require('@anthropic-ai/sdk');
const { getStaffFromRequest, canAccessChamCong } = require('./auth');
const { getSupabaseAdmin } = require('./supabaseAdmin');

// Kho dữ liệu đối chiếu dùng chung (danh mục HIS, NCC, giá đã nhập, quy đổi đã học):
// 1 file JSON trong Supabase Storage, bucket RIÊNG TƯ — không để trong repo vì repo công khai.
const BUCKET = 'nhap-hoa-don';
const FILE_KHO = 'kho-du-lieu.json';
async function docKho() {
  const db = getSupabaseAdmin();
  const { data, error } = await db.storage.from(BUCKET).download(FILE_KHO);
  if (error) return null; // chưa có bucket / chưa có file
  return JSON.parse(await data.text());
}
async function ghiKho(kho) {
  const db = getSupabaseAdmin();
  const body = Buffer.from(JSON.stringify(kho), 'utf8');
  let { error } = await db.storage.from(BUCKET).upload(FILE_KHO, body, { contentType: 'application/json', upsert: true });
  if (error) {
    await db.storage.createBucket(BUCKET, { public: false }).catch(() => {});
    ({ error } = await db.storage.from(BUCKET).upload(FILE_KHO, body, { contentType: 'application/json', upsert: true }));
  }
  if (error) throw error;
}

const MODEL = 'claude-opus-5-5';

const SO_HOAC_NULL = { type: ['number', 'null'] };
const KHUON_HD = {
  type: 'object', additionalProperties: false,
  required: ['nguoi_ban_ten', 'nguoi_ban_mst', 'nguoi_mua_ten', 'nguoi_mua_mst', 'ky_hieu', 'so_hoa_don', 'ngay_hoa_don', 'dong', 'tong_tien_hang', 'chiet_khau_tong', 'tien_thue', 'tong_thanh_toan', 'thue_suat_chung', 'ghi_chu'],
  properties: {
    nguoi_ban_ten: { type: 'string' }, nguoi_ban_mst: { type: 'string' },
    nguoi_mua_ten: { type: 'string' }, nguoi_mua_mst: { type: 'string' },
    ky_hieu: { type: 'string' },
    so_hoa_don: { type: 'string', description: "Đúng như in trên hóa đơn, giữ số 0 ở đầu. Nếu ghi 'Chưa cấp số' thì để chuỗi rỗng." },
    ngay_hoa_don: { type: 'string', description: 'dd/mm/yyyy' },
    dong: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['stt', 'ten_hang', 'dvt', 'so_luong', 'don_gia', 'chiet_khau', 'thanh_tien', 'thue_suat', 'tien_thue', 'thanh_tien_sau_thue', 'so_lo', 'han_dung', 'nuoc_sx', 'so_dk', 'khuyen_mai', 'quy_cach', 'dvt_nho_nhat_goi_y', 'he_so_goi_y'],
        properties: {
          stt: { type: 'string' },
          ten_hang: { type: 'string', description: 'Tên đầy đủ như trên hóa đơn, gộp các dòng xuống hàng' },
          dvt: { type: 'string' },
          so_luong: { type: 'number' },
          don_gia: SO_HOAC_NULL, chiet_khau: SO_HOAC_NULL,
          thanh_tien: { type: ['number', 'null'], description: 'Thành tiền TRƯỚC thuế GTGT của dòng' },
          thue_suat: { type: ['number', 'null'], description: 'Phần trăm, ví dụ 5, 8, 10; 0 nếu KCT/0%' },
          tien_thue: SO_HOAC_NULL, thanh_tien_sau_thue: SO_HOAC_NULL,
          so_lo: { type: 'string' }, han_dung: { type: 'string', description: 'dd/mm/yyyy nếu có' },
          nuoc_sx: { type: 'string' }, so_dk: { type: 'string', description: 'Số đăng ký / số lưu hành nếu có' },
          khuyen_mai: { type: 'boolean', description: 'true nếu là hàng khuyến mại / tặng không thu tiền' },
          quy_cach: { type: 'string', description: "Quy cách đóng gói đọc được trong tên hàng, ví dụ 'Hộp 10 vỉ x 10 viên', '100 cái/hộp'; rỗng nếu không có" },
          dvt_nho_nhat_goi_y: { type: 'string', description: 'Đơn vị nhỏ nhất dùng khi cấp phát: Viên, Ống, Lọ, Gói, Cái, Sợi, Test, ml, Gam…' },
          he_so_goi_y: { type: ['number', 'null'], description: '1 đơn vị trên hóa đơn = bao nhiêu đơn vị nhỏ nhất, chỉ khi suy ra chắc chắn từ quy cách; null nếu không rõ' },
        },
      },
    },
    tong_tien_hang: SO_HOAC_NULL, chiet_khau_tong: SO_HOAC_NULL, tien_thue: SO_HOAC_NULL, tong_thanh_toan: SO_HOAC_NULL,
    thue_suat_chung: SO_HOAC_NULL,
    ghi_chu: { type: 'string', description: 'Điều bất thường: chữ mờ, chưa cấp số, sửa chữa, nhiều mức thuế…' },
  },
};
const HE_THONG_HD = `Bạn là kế toán kho dược của phòng khám, đọc hóa đơn GTGT đầu vào của Việt Nam (PDF hoặc ảnh) và chép lại CHÍNH XÁC từng con số.
Quy tắc:
- Số trên hóa đơn Việt Nam: dấu chấm phân cách hàng nghìn, dấu phẩy là thập phân (33.333,334 = 33333.334). Trả về số dạng JSON chuẩn.
- Chép đủ mọi dòng hàng, kể cả hàng khuyến mại (thành tiền 0 hoặc trống). Không bỏ dòng, không gộp dòng, không tự làm tròn.
- Tên hàng ghi trên nhiều dòng thì nối lại thành một.
- Không đoán số liệu không có trên hóa đơn: trường không có thì để rỗng hoặc null.
- he_so_goi_y chỉ điền khi quy cách ghi rõ, ví dụ "Hộp 10 vỉ x 10 viên" mà ĐVT là Hộp thì 100; nếu ĐVT đã là đơn vị nhỏ nhất thì 1.`;

const KHUON_HIS = {
  type: 'object', additionalProperties: false,
  required: ['so_phieu', 'don_vi_giao', 'so_hd', 'ngay_hd', 'thue_suat', 'tong_tien', 'kho_nhap', 'cot_trong_bang', 'dong', 'ghi_chu'],
  properties: {
    so_phieu: { type: 'string' }, don_vi_giao: { type: 'string' }, so_hd: { type: 'string' },
    ngay_hd: { type: 'string', description: 'dd/mm/yyyy' },
    thue_suat: SO_HOAC_NULL, tong_tien: SO_HOAC_NULL, kho_nhap: { type: 'string' },
    cot_trong_bang: { type: 'array', items: { type: 'string' }, description: 'Tên các cột nhìn thấy trong bảng CHI TIẾT PHIẾU' },
    dong: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['ma_so', 'ten', 'dvt', 'so_luong', 'don_gia', 'thanh_tien', 'so_lo', 'han_dung', 'so_dk'],
        properties: {
          ma_so: { type: 'string' }, ten: { type: 'string' }, dvt: { type: 'string' },
          so_luong: SO_HOAC_NULL, don_gia: SO_HOAC_NULL, thanh_tien: SO_HOAC_NULL,
          so_lo: { type: 'string' }, han_dung: { type: 'string' }, so_dk: { type: 'string' },
        },
      },
    },
    ghi_chu: { type: 'string', description: 'Cột bị che, ảnh mờ, không đọc được…' },
  },
};
const HE_THONG_HIS = `Bạn đọc ảnh chụp màn hình "Nhập hoá đơn (Dược)" của phần mềm HIS BVST 6.0 và chép lại CHÍNH XÁC những gì nhìn thấy, không sửa, không đoán.
- Phần đầu phiếu: Số phiếu, Đơn vị giao, Số HĐ, Ngày HĐ, Thuế (%), Tổng tiền, Kho nhập.
- Bảng CHI TIẾT PHIẾU: mỗi dòng một mặt hàng. Có nhiều ảnh (cuộn dọc hoặc kéo ngang) thì ghép thành một danh sách, không lặp dòng.
- Ô nào không nhìn thấy (bị che, nằm ngoài ảnh) thì để rỗng/null và ghi vào ghi_chu. Ô nhìn thấy nhưng trống thì để rỗng.
- Đọc số theo đúng cách hiển thị trên màn hình (chú ý dấu phân cách hàng nghìn và thập phân), trả về số JSON chuẩn.`;

const LOAI = {
  hoa_don: { khuon: KHUON_HD, heThong: HE_THONG_HD },
  man_hinh_his: { khuon: KHUON_HIS, heThong: HE_THONG_HIS },
};

// Chỉ nhận đúng các khối file (PDF/ảnh) và chữ ngắn — không nhận gì khác.
function kiemTraNoiDung(noiDung) {
  if (!Array.isArray(noiDung) || !noiDung.length || noiDung.length > 12) return false;
  return noiDung.every((k) => {
    if (!k || typeof k !== 'object') return false;
    if (k.type === 'text') return typeof k.text === 'string' && k.text.length <= 500;
    const s = k.source;
    if (!s || s.type !== 'base64' || typeof s.data !== 'string') return false;
    if (k.type === 'document') return s.media_type === 'application/pdf';
    if (k.type === 'image') return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(s.media_type);
    return false;
  });
}

let client;
function getClient() {
  if (!client) {
    const workspace = (process.env.ANTHROPIC_WORKSPACE_ID || '').trim();
    client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      defaultHeaders: workspace ? { 'anthropic-workspace-id': workspace } : undefined,
    });
  }
  return client;
}

module.exports = async function nhapHoaDon(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const staffAcct = await getStaffFromRequest(req);
  if (!staffAcct) {
    res.status(401).json({ error: 'Chưa đăng nhập.' });
    return;
  }
  if (!canAccessChamCong(staffAcct)) {
    res.status(403).json({ error: 'Tài khoản này không có quyền dùng module Nhập hóa đơn.' });
    return;
  }
  const { loai, noi_dung: noiDung, muc, kho } = req.body || {};
  if (loai === 'lay_kho' || loai === 'luu_kho') {
    try {
      if (loai === 'lay_kho') { res.status(200).json({ kho: await docKho() }); return; }
      if (!kho || typeof kho !== 'object' || !kho.dm || !Array.isArray(kho.dm.his)) { res.status(400).json({ error: 'Dữ liệu không hợp lệ.' }); return; }
      kho.luu_luc = new Date().toISOString(); kho.luu_boi = staffAcct.email || '';
      await ghiKho(kho);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('[nhap-hoa-don] kho loi', String((e && e.message) || e).slice(0, 200));
      res.status(500).json({ error: 'Không lưu/đọc được dữ liệu chung trên máy chủ, thử lại sau.' });
    }
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(500).json({ error: 'Chưa cài khóa Claude API trên Vercel (biến ANTHROPIC_API_KEY). Báo CEO thêm khóa trong Vercel > Settings > Environment Variables.' });
    return;
  }
  const cauHinh = LOAI[loai];
  if (!cauHinh || !kiemTraNoiDung(noiDung)) {
    res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ.' });
    return;
  }

  let msg;
  try {
    // Dùng stream + finalMessage: max_tokens lớn, gọi không-stream dễ quá thời gian chờ.
    const stream = getClient().beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: cauHinh.heThong,
      messages: [{ role: 'user', content: noiDung }],
      output_config: {
        effort: muc === 'high' ? 'high' : 'medium',
        format: { type: 'json_schema', schema: cauHinh.khuon },
      },
    });
    msg = await stream.finalMessage();
  } catch (e) {
    const status = e && e.status;
    const thongBao = String((e && e.error && e.error.error && e.error.error.message) || (e && e.message) || '');
    console.error('[nhap-hoa-don] Claude API loi', status, thongBao.slice(0, 300));
    let loi = 'Claude báo lỗi, thử lại sau ít phút.';
    if (status === 401) loi = 'Khóa Claude API trên Vercel không đúng hoặc đã bị thu hồi. Báo CEO tạo khóa mới.';
    else if (/workspace/i.test(thongBao)) loi = 'Khóa Claude cần mã workspace: thêm biến ANTHROPIC_WORKSPACE_ID trên Vercel.';
    else if (/credit balance/i.test(thongBao)) loi = 'Tài khoản Claude API đã hết tiền. Vào platform.claude.com > Billing để nạp thêm.';
    else if (status === 429) loi = 'Gọi AI quá nhiều trong thời gian ngắn. Chờ 1 phút rồi thử lại.';
    else if (status === 413) loi = 'File quá lớn. Hãy dùng file nhỏ hơn.';
    res.status(502).json({ error: loi });
    return;
  }

  if (msg.stop_reason === 'refusal') {
    res.status(422).json({ error: 'Claude từ chối đọc file này. Thử lại hoặc nhập tay.' });
    return;
  }
  if (msg.stop_reason === 'max_tokens') {
    res.status(422).json({ error: 'Hóa đơn quá dài, AI chưa đọc hết. Hãy tách hóa đơn thành từng phần.' });
    return;
  }
  const txt = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  let ketQua;
  try { ketQua = JSON.parse(txt); } catch {
    res.status(502).json({ error: 'Không đọc được kết quả AI. Bấm thử lại.' });
    return;
  }
  res.status(200).json({ ket_qua: ketQua });
};
