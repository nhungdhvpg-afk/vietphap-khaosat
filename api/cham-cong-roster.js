// Danh sách nhân sự "không có trong dữ liệu HIS" (khối hành chính, hoặc bất
// kỳ ai không đứng tên trong 3 file HIS) cho module Bảng chấm công — dùng để
// xuất "Bảng chấm công bảo hiểm" theo đúng mẫu công ty mà không bị rơi mất
// dòng của những người này. Xem chi tiết trong supabase/schema_cham_cong_roster.sql.
//
// GET: ai vào được module này cũng xem được (cần để xử lý chấm công hàng
// tháng, không chỉ người quản lý Cài đặt).
// POST (thêm/sửa/xoá/ẩn-hiện): chỉ người có quyền quản lý Cài đặt module này
// (CEO hoặc cham_cong_manager) — đây là dữ liệu cấu hình dùng chung.
const { getSupabaseAdmin } = require('./_lib/supabaseAdmin');
const { getStaffFromRequest, canAccessChamCong, isChamCongManager } = require('./_lib/auth');

module.exports = async (req, res) => {
  const staffAcct = await getStaffFromRequest(req);
  if (!staffAcct) {
    res.status(401).json({ error: 'Chưa đăng nhập.' });
    return;
  }
  if (!canAccessChamCong(staffAcct)) {
    res.status(403).json({ error: 'Tài khoản này không có quyền vào module Bảng chấm công.' });
    return;
  }
  const db = getSupabaseAdmin();

  if (req.method === 'GET') {
    const { data, error } = await db
      .from('cham_cong_roster')
      .select('id, stt, ho_ten, ngach_bac, khoi, active, note')
      .order('khoi')
      .order('stt');
    if (error) {
      console.error('cham-cong-roster GET error', error);
      res.status(500).json({ error: 'Không tải được danh sách nhân sự.' });
      return;
    }
    res.status(200).json({ roster: data });
    return;
  }

  if (req.method === 'POST') {
    if (!isChamCongManager(staffAcct)) {
      res.status(403).json({ error: 'Chỉ CEO hoặc người được cấp quyền quản lý Cài đặt mới sửa được danh sách này.' });
      return;
    }
    try {
      const { action, payload } = req.body || {};

      if (action === 'upsert') {
        const { id, stt, ho_ten, ngach_bac, khoi, active, note } = payload || {};
        const cleanHoTen = String(ho_ten || '').trim();
        const cleanKhoi = String(khoi || '').trim();
        if (!cleanHoTen || !cleanKhoi) {
          res.status(400).json({ error: 'Thiếu họ tên hoặc khối.' });
          return;
        }
        const row = {
          stt: stt === '' || stt == null ? null : Number(stt),
          ho_ten: cleanHoTen,
          ngach_bac: ngach_bac ? String(ngach_bac).trim() : null,
          khoi: cleanKhoi,
          active: active !== false,
          note: note ? String(note).trim() : null,
          updated_at: new Date().toISOString(),
        };
        if (id) {
          const { error } = await db.from('cham_cong_roster').update(row).eq('id', id);
          if (error) throw error;
        } else {
          const { error } = await db.from('cham_cong_roster').insert(row);
          if (error) throw error;
        }
        res.status(200).json({ ok: true });
        return;
      }

      if (action === 'delete') {
        const { id } = payload || {};
        if (!id) {
          res.status(400).json({ error: 'Thiếu id.' });
          return;
        }
        const { error } = await db.from('cham_cong_roster').delete().eq('id', id);
        if (error) throw error;
        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: 'Hành động không hợp lệ.' });
    } catch (e) {
      console.error('cham-cong-roster POST error', e);
      res.status(500).json({ error: 'Không thực hiện được: ' + (e.message || '') });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
};
