// Danh mục ngày nghỉ lễ chính thức (hưởng nguyên lương) cho module Bảng chấm
// công — dùng để tính cột "Số công làm ngày lễ (300% lương)" khi xuất "Bảng
// chấm công bảo hiểm" theo mẫu công ty. Xem lưu ý quan trọng về Tết Âm lịch
// trong supabase/schema_cham_cong_holidays.sql — danh mục này CẦN người
// quản lý tự xác nhận/cập nhật mỗi dịp lễ, không tự động 100%.
//
// GET: ai vào được module này cũng xem được. POST: chỉ người quản lý Cài đặt.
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
      .from('cham_cong_holidays')
      .select('id, ngay, ten_le')
      .order('ngay');
    if (error) {
      console.error('cham-cong-holidays GET error', error);
      res.status(500).json({ error: 'Không tải được danh mục ngày nghỉ lễ.' });
      return;
    }
    res.status(200).json({ holidays: data });
    return;
  }

  if (req.method === 'POST') {
    if (!isChamCongManager(staffAcct)) {
      res.status(403).json({ error: 'Chỉ CEO hoặc người được cấp quyền quản lý Cài đặt mới sửa được danh mục này.' });
      return;
    }
    try {
      const { action, payload } = req.body || {};

      if (action === 'upsert') {
        const { id, ngay, ten_le } = payload || {};
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ngay || ''))) {
          res.status(400).json({ error: 'Ngày không hợp lệ (cần dạng YYYY-MM-DD).' });
          return;
        }
        if (!String(ten_le || '').trim()) {
          res.status(400).json({ error: 'Thiếu tên ngày lễ.' });
          return;
        }
        const row = { ngay, ten_le: String(ten_le).trim() };
        if (id) {
          const { error } = await db.from('cham_cong_holidays').update(row).eq('id', id);
          if (error) throw error;
        } else {
          const { error } = await db.from('cham_cong_holidays').upsert(row, { onConflict: 'ngay' });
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
        const { error } = await db.from('cham_cong_holidays').delete().eq('id', id);
        if (error) throw error;
        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: 'Hành động không hợp lệ.' });
    } catch (e) {
      console.error('cham-cong-holidays POST error', e);
      res.status(500).json({ error: 'Không thực hiện được: ' + (e.message || '') });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
};
