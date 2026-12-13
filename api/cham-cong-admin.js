// Gộp 4 endpoint quản trị của module Bảng chấm công (accounts, reviews,
// roster, holidays) vào ĐÚNG 1 file — Vercel gói Hobby giới hạn tối đa 12
// "serverless functions" (mỗi file trong api/ tính là 1 function, trừ thư
// mục _lib). Sau khi thêm roster+holidays, dự án có 14 file api/*.js, VƯỢT
// quá 12 khiến MỌI deploy lên production bị lỗi "No more than 12 Serverless
// Functions can be added..." — chặn đứng cả module Khảo sát/Chia thủ thuật,
// không riêng module này. Gộp 4 file cũ (cham-cong-accounts.js,
// cham-cong-reviews.js, cham-cong-roster.js, cham-cong-holidays.js, nay đã
// xoá) vào đây để giảm số file mà KHÔNG đổi hành vi/quyền hạn của bất kỳ
// chức năng nào — chỉ đổi cách gọi: GET thêm `?resource=`, POST thêm
// `resource` trong body, cùng với `action`/`payload` như cũ.
const { getSupabaseAdmin } = require('./_lib/supabaseAdmin');
const { getStaffFromRequest, canAccessChamCong, isChamCongManager } = require('./_lib/auth');

function randomTempPassword() {
  // Mật khẩu tạm 12 ký tự, bỏ các ký tự dễ nhầm lẫn (0/O, 1/l/I) để đọc/gõ lại dễ hơn.
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

// ---------------------------------------------------------------------------
// accounts — quản lý tài khoản đăng nhập riêng cho module này (role
// 'cham_cong_staff' trong bảng staff_accounts). CHỈ CEO xem/sửa được.
// ---------------------------------------------------------------------------
async function handleAccounts(req, res, staffAcct, db) {
  if (req.method === 'GET') {
    if (staffAcct.role !== 'ceo') {
      res.status(403).json({ error: 'Chỉ CEO mới xem được danh sách tài khoản.' });
      return;
    }
    const { data, error } = await db
      .from('staff_accounts')
      .select('id, email, role, cham_cong_manager, created_at')
      .eq('role', 'cham_cong_staff')
      .order('created_at');
    if (error) {
      console.error('cham-cong-admin[accounts] GET error', error);
      res.status(500).json({ error: 'Không tải được danh sách tài khoản.' });
      return;
    }
    res.status(200).json({ accounts: data });
    return;
  }

  if (req.method === 'POST') {
    if (staffAcct.role !== 'ceo') {
      res.status(403).json({ error: 'Chỉ CEO mới được tạo tài khoản hoặc thay đổi quyền — tránh trường hợp người khác tự nâng quyền.' });
      return;
    }
    try {
      const { action, payload } = req.body || {};

      if (action === 'create_account') {
        const { email, cham_cong_manager } = payload || {};
        const cleanEmail = String(email || '').trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          res.status(400).json({ error: 'Email không hợp lệ.' });
          return;
        }

        const tempPassword = randomTempPassword();
        const { data: created, error: createErr } = await db.auth.admin.createUser({
          email: cleanEmail,
          password: tempPassword,
          email_confirm: true,
        });
        if (createErr) throw createErr;

        const { error: insertErr } = await db.from('staff_accounts').insert({
          id: created.user.id,
          email: cleanEmail,
          role: 'cham_cong_staff',
          department: null,
          cham_cong_manager: !!cham_cong_manager,
        });
        if (insertErr) {
          await db.auth.admin.deleteUser(created.user.id).catch(() => {});
          throw insertErr;
        }

        res.status(200).json({ email: cleanEmail, tempPassword });
        return;
      }

      if (action === 'update_permission') {
        const { id, cham_cong_manager } = payload || {};
        if (!id) {
          res.status(400).json({ error: 'Thiếu id tài khoản.' });
          return;
        }
        const { error } = await db
          .from('staff_accounts')
          .update({ cham_cong_manager: !!cham_cong_manager })
          .eq('id', id)
          .eq('role', 'cham_cong_staff');
        if (error) throw error;
        res.status(200).json({ ok: true });
        return;
      }

      if (action === 'delete_account') {
        const { id } = payload || {};
        if (!id) {
          res.status(400).json({ error: 'Thiếu id tài khoản.' });
          return;
        }
        if (id === staffAcct.id) {
          res.status(400).json({ error: 'Không thể tự xoá tài khoản đang đăng nhập của chính mình.' });
          return;
        }
        await db.from('staff_accounts').delete().eq('id', id).eq('role', 'cham_cong_staff');
        await db.auth.admin.deleteUser(id).catch(() => {});
        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: 'Hành động không hợp lệ.' });
    } catch (e) {
      console.error('cham-cong-admin[accounts] POST error', e);
      const msg = /already.*registered|duplicate/i.test(e.message || '') ? 'Email này đã có tài khoản.' : 'Không thực hiện được: ' + (e.message || '');
      res.status(500).json({ error: msg });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}

// ---------------------------------------------------------------------------
// reviews — ghi nhớ quyết định xem xét cảnh báo theo cặp (người, loại cảnh
// báo). Bất kỳ ai vào được module đều set/delete được (việc hàng tháng).
// ---------------------------------------------------------------------------
async function handleReviews(req, res, staffAcct, db) {
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('cham_cong_warning_reviews')
      .select('id, person_key, person_display, category, decision, note, reviewed_by, reviewed_at')
      .order('reviewed_at', { ascending: false });
    if (error) {
      console.error('cham-cong-admin[reviews] GET error', error);
      res.status(500).json({ error: 'Không tải được danh sách quyết định đã xem xét.' });
      return;
    }
    res.status(200).json({ reviews: data });
    return;
  }

  if (req.method === 'POST') {
    try {
      const { action, payload } = req.body || {};

      if (action === 'set') {
        const { person_key, person_display, category, decision, note } = payload || {};
        if (!person_key || !category || !['error', 'dismissed'].includes(decision)) {
          res.status(400).json({ error: 'Thiếu person_key/category hoặc decision không hợp lệ.' });
          return;
        }
        if (decision === 'dismissed' && !String(note || '').trim()) {
          res.status(400).json({ error: 'Bắt buộc nhập lý do khi bỏ qua cảnh báo.' });
          return;
        }
        const { error } = await db.from('cham_cong_warning_reviews').upsert({
          person_key,
          person_display: person_display || person_key,
          category,
          decision,
          note: note ? String(note).trim() : null,
          reviewed_by: staffAcct.email,
          reviewed_at: new Date().toISOString(),
        }, { onConflict: 'person_key,category' });
        if (error) throw error;
        res.status(200).json({ ok: true });
        return;
      }

      if (action === 'delete') {
        const { person_key, category } = payload || {};
        if (!person_key || !category) {
          res.status(400).json({ error: 'Thiếu person_key/category.' });
          return;
        }
        const { error } = await db.from('cham_cong_warning_reviews').delete().eq('person_key', person_key).eq('category', category);
        if (error) throw error;
        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: 'Hành động không hợp lệ.' });
    } catch (e) {
      console.error('cham-cong-admin[reviews] POST error', e);
      res.status(500).json({ error: 'Không thực hiện được: ' + (e.message || '') });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}

// ---------------------------------------------------------------------------
// roster — danh sách nhân sự không có trong HIS. GET: ai vào được module
// cũng xem được. POST: chỉ CEO/cham_cong_manager.
// ---------------------------------------------------------------------------
async function handleRoster(req, res, staffAcct, db) {
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('cham_cong_roster')
      .select('id, stt, ho_ten, ngach_bac, khoi, active, note')
      .order('khoi')
      .order('stt');
    if (error) {
      console.error('cham-cong-admin[roster] GET error', error);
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
      console.error('cham-cong-admin[roster] POST error', e);
      res.status(500).json({ error: 'Không thực hiện được: ' + (e.message || '') });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}

// ---------------------------------------------------------------------------
// holidays — danh mục ngày nghỉ lễ chính thức. GET: ai vào được module cũng
// xem được. POST: chỉ CEO/cham_cong_manager.
// ---------------------------------------------------------------------------
async function handleHolidays(req, res, staffAcct, db) {
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('cham_cong_holidays')
      .select('id, ngay, ten_le')
      .order('ngay');
    if (error) {
      console.error('cham-cong-admin[holidays] GET error', error);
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
      console.error('cham-cong-admin[holidays] POST error', e);
      res.status(500).json({ error: 'Không thực hiện được: ' + (e.message || '') });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}

// ---------------------------------------------------------------------------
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
  const resource = req.method === 'GET' ? req.query.resource : (req.body || {}).resource;

  if (resource === 'accounts') return handleAccounts(req, res, staffAcct, db);
  if (resource === 'reviews') return handleReviews(req, res, staffAcct, db);
  if (resource === 'roster') return handleRoster(req, res, staffAcct, db);
  if (resource === 'holidays') return handleHolidays(req, res, staffAcct, db);

  res.status(400).json({ error: 'Thiếu hoặc sai "resource" (accounts/reviews/roster/holidays).' });
};
