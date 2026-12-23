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
const TASK_COLS = 'id, title, owner, deadline, priority, status, progress, note, help, self_assigned, started, completed, created, updated, detail, urged_at, urge_ack_at, parent_id';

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

/** Tiến độ việc chính: trung bình các phần đã giao; đã chốt xong thì 100. */
function parentProgress(parent, parts) {
  if (parent.status === 'done') return 100;
  return Math.round(parts.reduce((sum, p) => sum + p.progress, 0) / parts.length);
}

/** Cho nhân viên biết phần của mình thuộc việc nào và tiến độ chung — chỉ 2 thông
 * tin đó, không kèm ghi chú của quản lý hay phần việc của người khác. */
async function addParentInfo(db, tasks) {
  const ids = [...new Set(tasks.map((t) => t.parent_id).filter(Boolean))];
  const info = new Map();
  for (let i = 0; i < ids.length; i += 100) { // chia nhỏ để URL không quá dài
    const chunk = ids.slice(i, i + 100);
    const [parents, parts] = await Promise.all([
      db.from('tasks').select('id, title, status').in('id', chunk).then(must),
      fetchAll(() => db.from('tasks').select('parent_id, progress').in('parent_id', chunk).eq('deleted', false).order('id')),
    ]);
    for (const p of parents) {
      info.set(p.id, { title: p.title, progress: parentProgress(p, parts.filter((x) => x.parent_id === p.id)) });
    }
  }
  return tasks.map((t) => (t.parent_id ? { ...t, parent: info.get(t.parent_id) } : t));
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
  return { me, staff, tasks: isM ? tasks : await addParentInfo(db, tasks) };
}

/** YYYY-MM-DD, hoặc rỗng = chưa có hạn. */
function validDeadline(v) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))
    || new Date(v).toISOString().slice(0, 10) !== v) throw new HttpError(400, 'Hạn chót không hợp lệ.');
  return v;
}

async function createTask(db, me, p) {
  const title = String(p.title || '').trim();
  if (!title || title.length > 500) throw new HttpError(400, 'Nhập nội dung việc (tối đa 500 ký tự).');
  const deadline = validDeadline(p.deadline);
  const detail = String(p.detail || '').trim();
  if (detail.length > 4000) throw new HttpError(400, 'Yêu cầu chi tiết tối đa 4000 ký tự.');
  let owner = me.id; // nhân viên luôn chỉ thêm được việc cho chính mình
  let parent_id = null;
  if (me.role === 'manager' && p.parent_id) {
    const parent = UUID_RE.test(p.parent_id)
      && must(await db.from('tasks').select('id').eq('id', p.parent_id).eq('owner', me.id).eq('deleted', false).neq('status', 'done').maybeSingle());
    if (!parent) throw new HttpError(400, 'Việc chính không còn, hoặc đã xong nên không gắn thêm người được.');
    parent_id = parent.id;
  }
  // Quản lý: giao cho nhân viên, hoặc tự lập việc của mình (không gắn vào việc khác).
  if (me.role === 'manager' && (parent_id || p.owner !== me.id)) {
    owner = p.owner;
    const target = UUID_RE.test(owner || '')
      && must(await db.from('staff').select('id').eq('id', owner).eq('role', 'staff').eq('active', true).maybeSingle());
    if (!target) throw new HttpError(400, 'Chọn người được giao việc.');
  }
  return must(await db.from('tasks').insert({
    title, detail, owner, deadline, parent_id,
    priority: p.priority === 'high' ? 'high' : 'normal',
    self_assigned: owner === me.id,
    updated_by: me.id,
  }).select(TASK_COLS).single());
}

function validPatch(me, field, value) {
  // Yêu cầu chi tiết và hạn chót do quản lý quyết định: nhân viên chỉ đọc.
  if (field === 'deadline' && me.role === 'manager') return { deadline: validDeadline(value) };
  if (field === 'detail' && me.role === 'manager' && typeof value === 'string' && value.length <= 4000) return { detail: value.trim() };
  if (field === 'status' && STATUSES.includes(value)) return { status: value };
  if (field === 'progress' && Number.isInteger(value) && value >= 0 && value <= 100) return { progress: value };
  if (field === 'note' && typeof value === 'string' && value.length <= 2000) return { note: value };
  if (field === 'help' && typeof value === 'boolean') return { help: value };
  throw new HttpError(400, 'Dữ liệu cập nhật không hợp lệ.');
}

async function writeTask(db, me, id, patch, filter = (q) => q) {
  if (!UUID_RE.test(id || '')) throw new HttpError(400, 'Thiếu mã việc.');
  let q = db.from('tasks').update({ ...patch, updated_by: me.id }).eq('id', id).eq('deleted', false);
  if (me.role !== 'manager') q = q.eq('owner', me.id);
  const row = must(await filter(q).select(TASK_COLS).maybeSingle());
  if (!row) throw new HttpError(404, 'Không tìm thấy việc này, có thể đã xong hoặc bị xóa.');
  return row;
}

async function deleteTask(db, me, id) {
  if (UUID_RE.test(id || '') && me.role === 'manager') {
    const parts = must(await db.from('tasks').select('id').eq('parent_id', id).eq('deleted', false).limit(1));
    if (parts.length) throw new HttpError(400, 'Việc này còn người đang gắn. Gỡ hết người rồi mới xóa.');
  }
  await writeTask(db, me, id, { deleted: true });
  return { ok: true };
}

/** Quản lý nhắc gấp / bỏ nhắc. Nhắc lại thì nhân viên phải xác nhận lại. */
function urgeTask(db, me, p) {
  if (me.role !== 'manager') throw new HttpError(403, 'Chỉ quản lý được nhắc gấp.');
  const urged_at = p.on === false ? null : new Date().toISOString();
  return writeTask(db, me, p.id, { urged_at, urge_ack_at: null }, (q) => q.neq('status', 'done').neq('owner', me.id));
}

/** Nhân viên xác nhận đã nhận nhắc gấp (chỉ chính người được giao). */
function ackUrge(db, me, p) {
  return writeTask(db, me, p.id, { urge_ack_at: new Date().toISOString() },
    (q) => q.eq('owner', me.id).not('urged_at', 'is', null).is('urge_ack_at', null));
}

async function efficiency(db, me, rawDays) {
  if (me.role !== 'manager') throw new HttpError(403, 'Chỉ quản lý xem được màn hình này.');
  const days = [7, 30, 90].includes(Number(rawDays)) ? Number(rawDays) : 30;
  const from = periodStart(days).toISOString();
  const [staff, tasks, helpEvents, events] = await Promise.all([
    db.from('staff').select('id, role').eq('active', true).then(must),
    fetchAll(() => db.from('tasks').select(`${TASK_COLS}, deleted, deleted_at`).order('id')),
    fetchAll(() => db.from('task_events').select('task_id, at').eq('field', 'help').eq('new_value', 'true').order('id')),
    fetchAll(() => db.from('task_events').select('task_id, actor, at').neq('field', 'urge_ack_at').gte('at', from).order('id')),
  ]);
  return { days, rows: tinhHieuQua({ staff, tasks, helpEvents, events, days }) };
}

// ---- Quản lý nhân viên (chỉ quản lý) ----
const STAFF_COLS = 'id, name, dept, role, active';

function cleanText(v, max, label) {
  const t = String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!t || t.length > max) throw new HttpError(400, `Nhập ${label} (tối đa ${max} ký tự).`);
  return t;
}

/** Phần chữ của mã: tên gọi (từ cuối có chữ cái), bỏ dấu. "Nguyễn Văn Hoà" -> HOA. */
function codeNameOf(name) {
  const words = name.replace(/\(.*?\)/g, ' ').normalize('NFD').toUpperCase().replace(/Đ/g, 'D').split(/[^A-Z\u0300-\u036f]+/)
    .map((w) => w.replace(/[^A-Z]/g, '')).filter(Boolean);
  if (!words.length) throw new HttpError(400, 'Tên nhân viên cần có chữ cái.');
  return words[words.length - 1].slice(0, 20);
}

function staffRow({ data, error }) {
  if (error && error.code === '23505') throw new HttpError(400, 'Tên này đã có. Ghi thêm họ hoặc bộ phận để phân biệt.');
  return must({ data, error });
}

async function issueCode(db, id) {
  // Mã của chính quản lý chỉ đổi trong SQL Editor, tránh lỡ tay tự khóa mình.
  const target = UUID_RE.test(id || '')
    && must(await db.from('staff').select('id').eq('id', id).eq('role', 'staff').eq('active', true).maybeSingle());
  if (!target) throw new HttpError(400, 'Chọn nhân viên cần cấp mã.');
  return { code: must(await db.rpc('staff_issue_code', { p_staff: id })) };
}

async function addStaff(db, p) {
  const name = cleanText(p.name, 60, 'tên nhân viên');
  const dept = cleanText(p.dept, 60, 'bộ phận');
  // Luôn tạo vai trò nhân viên: không tạo thêm quản lý từ trình duyệt.
  const staff = staffRow(await db.from('staff')
    .insert({ name, dept, code_name: codeNameOf(name), role: 'staff' }).select(STAFF_COLS).single());
  return { staff, ...(await issueCode(db, staff.id)) };
}

async function updateStaff(db, p) {
  let patch;
  if (p.field === 'name') patch = { name: cleanText(p.value, 60, 'tên nhân viên') };
  else if (p.field === 'dept') patch = { dept: cleanText(p.value, 60, 'bộ phận') };
  else if (p.field === 'active' && typeof p.value === 'boolean') patch = { active: p.value };
  else throw new HttpError(400, 'Dữ liệu cập nhật không hợp lệ.');
  if (!UUID_RE.test(p.id || '')) throw new HttpError(400, 'Thiếu mã nhân viên.');
  const staff = staffRow(await db.from('staff').update(patch).eq('id', p.id).eq('role', 'staff').select(STAFF_COLS).maybeSingle());
  if (!staff) throw new HttpError(404, 'Không tìm thấy nhân viên này.');
  if (patch.active === false) must(await db.from('staff_sessions').delete().eq('staff_id', p.id));
  return { staff };
}

const STAFF_ACTIONS = {
  issue_code: (db, p) => issueCode(db, p.id),
  add_staff: addStaff,
  update_staff: updateStaff,
};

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
    else if (action === 'update') out = { task: await writeTask(db, me, p.id, validPatch(me, p.field, p.value)) };
    else if (action === 'urge') out = { task: await urgeTask(db, me, p) };
    else if (action === 'ack') out = { task: await ackUrge(db, me, p) };
    else if (action === 'delete') out = await deleteTask(db, me, p.id);
    else if (Object.hasOwn(STAFF_ACTIONS, action)) {
      if (me.role !== 'manager') throw new HttpError(403, 'Chỉ quản lý được dùng chức năng này.');
      out = await STAFF_ACTIONS[action](db, p);
    } else throw new HttpError(400, 'Hành động không hợp lệ.');
    res.status(200).json(out);
  } catch (e) {
    if (e instanceof HttpError) { res.status(e.status).json({ error: e.message }); return; }
    console.error('giao-viec error', e);
    res.status(500).json({ error: 'Máy chủ gặp lỗi, chưa thực hiện được. Thử lại sau ít phút.' });
  }
};
