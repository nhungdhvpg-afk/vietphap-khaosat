// API duy nhất của module Giao việc (/giao-viec). Gộp mọi thao tác vào 1 file
// vì Vercel gói Hobby giới hạn 12 function — file này là function thứ 12.
//
// Đăng nhập bằng mã cá nhân, KHÔNG dùng Supabase Auth: mã được so với bản băm
// trong CSDL (hàm staff_login), rồi phiên nằm trong cookie HttpOnly. Quyền:
// nhân viên chỉ đọc/ghi việc có owner là mình; quản lý đọc/ghi tất cả.
const crypto = require('crypto');
const { getSupabaseAdmin } = require('./_lib/supabaseAdmin');
const { tinhHieuQua, periodStart } = require('./_lib/giaoViecHieuQua');

const COOKIE = 'gv_session';
const SESSION_DAYS = 7;
const STATUSES = ['todo', 'doing', 'wait', 'done'];
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TASK_COLS = 'id, title, owner, deadline, priority, status, progress, note, help, self_assigned, started, completed, created, updated';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function readToken(req) {
  const m = /(?:^|;\s*)gv_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
function setCookie(res, value, maxAge) {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/api/giao-viec; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`);
}
function must({ data, error }) {
  if (error) throw error;
  return data;
}

/** Data API trả tối đa 1000 dòng mỗi lần — đọc theo trang để không bị cụt. */
async function fetchAll(makeQuery) {
  const out = [];
  for (;;) {
    const rows = must(await makeQuery().range(out.length, out.length + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function getMe(db, req) {
  const token = readToken(req);
  if (!token) return null;
  const s = must(await db.from('staff_sessions')
    .select('staff(id, name, dept, role, active)')
    .eq('token_hash', sha256(token)).gt('expires_at', new Date().toISOString()).maybeSingle());
  if (!s || !s.staff || !s.staff.active) return null;
  const { active, ...me } = s.staff;
  return me;
}

async function login(db, req, res, payload) {
  const code = String(payload.code || '').normalize('NFD').toUpperCase().replace(/Đ/g, 'D').replace(/[^A-Z0-9]/g, '').slice(0, 32);
  if (!code) throw new HttpError(400, 'Nhập mã truy cập.');
  const ip = String(req.headers['x-real-ip'] || 'unknown');
  const token = crypto.randomBytes(32).toString('base64url');
  const result = must(await db.rpc('staff_login', {
    p_code: code, p_ip_hash: sha256(ip), p_token_hash: sha256(token), p_days: SESSION_DAYS,
  }));
  if (result === 'locked') throw new HttpError(429, 'Nhập sai quá nhiều lần nên tạm khóa. Nhờ quản lý cấp lại mã.');
  if (result !== 'ok') throw new HttpError(401, 'Mã không đúng.');
  setCookie(res, token, SESSION_DAYS * 86400);
  return { ok: true };
}

async function listData(db, me) {
  const isM = me.role === 'manager';
  let staffQ = db.from('staff').select('id, name, dept, role, active').order('sort').order('name');
  if (!isM) staffQ = staffQ.eq('id', me.id);
  const [staff, tasks] = await Promise.all([
    staffQ.then(must),
    fetchAll(() => {
      const q = db.from('tasks').select(TASK_COLS).eq('deleted', false).order('created').order('id');
      return isM ? q : q.eq('owner', me.id);
    }),
  ]);
  return { me, staff, tasks };
}

async function createTask(db, me, p) {
  const title = String(p.title || '').trim();
  if (!title || title.length > 500) throw new HttpError(400, 'Nhập nội dung việc (tối đa 500 ký tự).');
  const deadline = p.deadline || null;
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(deadline)))) throw new HttpError(400, 'Hạn chót không hợp lệ.');
  let owner = me.id; // nhân viên luôn chỉ thêm được việc cho chính mình
  if (me.role === 'manager') {
    owner = p.owner;
    const target = UUID_RE.test(owner || '')
      && must(await db.from('staff').select('id').eq('id', owner).eq('role', 'staff').eq('active', true).maybeSingle());
    if (!target) throw new HttpError(400, 'Chọn người được giao việc.');
  }
  return must(await db.from('tasks').insert({
    title, owner, deadline,
    priority: p.priority === 'high' ? 'high' : 'normal',
    self_assigned: owner === me.id,
    updated_by: me.id,
  }).select(TASK_COLS).single());
}

function validPatch(field, value) {
  if (field === 'status' && STATUSES.includes(value)) return { status: value };
  if (field === 'progress' && Number.isInteger(value) && value >= 0 && value <= 100) return { progress: value };
  if (field === 'note' && typeof value === 'string' && value.length <= 2000) return { note: value };
  if (field === 'help' && typeof value === 'boolean') return { help: value };
  throw new HttpError(400, 'Dữ liệu cập nhật không hợp lệ.');
}

async function writeTask(db, me, id, patch) {
  if (!UUID_RE.test(id || '')) throw new HttpError(400, 'Thiếu mã việc.');
  let q = db.from('tasks').update({ ...patch, updated_by: me.id }).eq('id', id).eq('deleted', false);
  if (me.role !== 'manager') q = q.eq('owner', me.id);
  const row = must(await q.select(TASK_COLS).maybeSingle());
  if (!row) throw new HttpError(404, 'Không tìm thấy việc này, có thể đã bị xóa.');
  return row;
}

async function efficiency(db, me, rawDays) {
  if (me.role !== 'manager') throw new HttpError(403, 'Chỉ quản lý xem được màn hình này.');
  const days = [7, 30, 90].includes(Number(rawDays)) ? Number(rawDays) : 30;
  const from = periodStart(days).toISOString();
  const [staff, tasks, helpEvents, events] = await Promise.all([
    db.from('staff').select('id, role').eq('active', true).then(must),
    fetchAll(() => db.from('tasks').select(`${TASK_COLS}, deleted, deleted_at`).order('id')),
    fetchAll(() => db.from('task_events').select('task_id, at').eq('field', 'help').eq('new_value', 'true').order('id')),
    fetchAll(() => db.from('task_events').select('task_id, actor, at').gte('at', from).order('id')),
  ]);
  return { days, rows: tinhHieuQua({ staff, tasks, helpEvents, events, days }) };
}

async function issueCode(db, me, id) {
  if (me.role !== 'manager') throw new HttpError(403, 'Chỉ quản lý được cấp mã.');
  // Mã của chính quản lý chỉ đổi trong SQL Editor, tránh lỡ tay tự khóa mình.
  const target = UUID_RE.test(id || '')
    && must(await db.from('staff').select('id').eq('id', id).eq('role', 'staff').eq('active', true).maybeSingle());
  if (!target) throw new HttpError(400, 'Chọn nhân viên cần cấp mã.');
  return { code: must(await db.rpc('staff_issue_code', { p_staff: id })) };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'GET' && req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const db = getSupabaseAdmin();
    const { action, payload = {} } = (req.method === 'POST' && req.body) || {};

    if (action === 'login') { res.status(200).json(await login(db, req, res, payload || {})); return; }

    const me = await getMe(db, req);
    if (!me) throw new HttpError(401, 'Chưa đăng nhập hoặc phiên đã hết hạn.');

    if (req.method === 'GET') {
      const view = req.query && req.query.view;
      res.status(200).json(view === 'efficiency' ? await efficiency(db, me, req.query.days) : await listData(db, me));
      return;
    }

    const p = payload || {};
    let out;
    if (action === 'logout') {
      must(await db.from('staff_sessions').delete().eq('token_hash', sha256(readToken(req))));
      setCookie(res, '', 0);
      out = { ok: true };
    } else if (action === 'create') out = { task: await createTask(db, me, p) };
    else if (action === 'update') out = { task: await writeTask(db, me, p.id, validPatch(p.field, p.value)) };
    else if (action === 'delete') { await writeTask(db, me, p.id, { deleted: true }); out = { ok: true }; }
    else if (action === 'issue_code') out = await issueCode(db, me, p.id);
    else throw new HttpError(400, 'Hành động không hợp lệ.');
    res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) { res.status(e.status).json({ error: e.message }); return; }
    console.error('giao-viec error', e);
    res.status(500).json({ error: 'Máy chủ gặp lỗi, chưa thực hiện được. Thử lại sau ít phút.' });
  }
};
