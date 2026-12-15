// App "Điều phối CEO" — MỘT function duy nhất (gói Vercel giới hạn 12 function).
// Gọi theo dạng /api/dieu-phoi?action=<tên việc>.
//
// Bảo mật:
// - Đăng nhập bằng tài khoản Supabase sẵn có (email + mật khẩu như trang Nhập hóa đơn);
//   chỉ tài khoản vai trò CEO được vào. Người kết nối Google Sheet đầu tiên thành
//   "chủ app"; từ đó chỉ đúng email đó dùng được (hoặc email trong DP_ALLOWED_EMAIL nếu có).
// - Mọi action (trừ cau-hinh, dang-nhap) đều cần vé đăng nhập hợp lệ của chủ app.
// - API key (Claude) và file khóa Google chỉ nằm ở máy chủ (file khóa được mã hóa
//   trong kho riêng tư — xem _lib/dieuPhoi/ketNoi.js).
// - App KHÔNG tự gửi tin nhắn, KHÔNG tự thanh toán, KHÔNG xóa dòng trên Sheet.
const D = require('./_lib/dieuPhoi/defaults');
const R = require('./_lib/dieuPhoi/rules');
const session = require('./_lib/dieuPhoi/session');
const google = require('./_lib/dieuPhoi/google');
const ketNoi = require('./_lib/dieuPhoi/ketNoi');
const { createStore, sheetsBackend } = require('./_lib/dieuPhoi/store');
const { todayVN, nowVN, fmtVN } = require('./_lib/dieuPhoi/dates');
const { heuristicItems, postProcess, sourceLabel, buildDict } = require('./_lib/dieuPhoi/extract');
const { extractWithClaude } = require('./_lib/dieuPhoi/claude');
const { redact } = require('./_lib/dieuPhoi/privacy');
const { nfc } = require('./_lib/dieuPhoi/text');

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_TEXT = 20000;

function isMock() {
  return process.env.DP_MOCK === '1' && !process.env.VERCEL;
}

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra || null; }
}

const MAIN_TAB = () => (process.env.DP_SHEET_TAB || D.MAIN_TAB_DEFAULT).trim();

async function getStore() {
  if (isMock()) {
    const { mockBackend } = require('./_lib/dieuPhoi/mock');
    return createStore(mockBackend(), D.MAIN_TAB_DEFAULT);
  }
  const cfg = await ketNoi.load();
  if (!cfg.sa) throw new HttpError(409, 'App chưa được kết nối với Google Sheet.', { chua_ket_noi: true });
  return createStore(sheetsBackend(cfg.sheet_id, () => google.accessToken(cfg.sa)), MAIN_TAB());
}

async function readRaw(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const raw = await readRaw(req);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); } catch (e) { throw new HttpError(400, 'Dữ liệu gửi lên không đúng định dạng.'); }
}

function requirePost(req) {
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_KEYS = ['viec', 'mang', 'hien_trang', 'can_chi', 'ghi_chu', 'nguoi', 'nguon'];

/** Làm sạch một việc chị gửi lên: kiểm tra giá trị hợp lệ + che dữ liệu nhạy cảm. */
function sanitizeTask(t, warnings) {
  const out = {};
  TEXT_KEYS.forEach((k) => {
    const v = nfc(t[k] == null ? '' : String(t[k])).trim().slice(0, 1000);
    const r = redact(v);
    if (r.found.length) warnings.add(r.found.join(', '));
    out[k] = r.text;
  });
  out.tru_cot = D.TRU_COT.includes(t.tru_cot) ? t.tru_cot : 'Khác';
  out.trang_thai = D.TRANG_THAI.includes(t.trang_thai) ? t.trang_thai : 'Chưa làm';
  out.uu_tien = D.UU_TIEN.includes(t.uu_tien) ? t.uu_tien : 'TB';
  out.han = ISO_RE.test(t.han || '') ? t.han : '';
  out.gio = /^\d{2}:\d{2}$/.test(t.gio || '') ? t.gio : '';
  const tags = t.tags || {};
  out.tags = { han_de_xuat: Boolean(tags.han_de_xuat && out.han), can_xac_nhan_cv: Boolean(tags.can_xac_nhan_cv), lam_nhanh: Boolean(tags.lam_nhanh) };
  return out;
}

function publicTask(t) {
  const { _co, ...rest } = t;
  return rest;
}

async function loadContext(store) {
  await store.ensureTabs();
  const [settings, dictRows, taskData] = await Promise.all([store.readSettings(), store.readDict(), store.readTasks()]);
  return { settings, dictRows, tasks: taskData.tasks };
}

// ------------------------- Các action -------------------------

async function actConfig(req, res) {
  const missing = [];
  if (!isMock()) {
    ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ANTHROPIC_API_KEY']
      .forEach((k) => { if (!process.env[k]) missing.push(k); });
  }
  res.status(200).json({ mock: isMock(), thieu_cau_hinh: missing });
}

const MOCK_EMAIL = 'thu@local';

/** Xác minh tài khoản Supabase (email + mật khẩu đã đăng nhập ở trình duyệt). */
async function verifySupabaseUser(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') throw new HttpError(401, 'Thiếu mã đăng nhập.');
  const { getSupabaseAdmin } = require('./_lib/supabaseAdmin');
  const db = getSupabaseAdmin();
  const { data, error } = await db.auth.getUser(accessToken);
  if (error || !data || !data.user) throw new HttpError(401, 'Đăng nhập không hợp lệ hoặc đã hết hạn, chị đăng nhập lại.');
  const { data: staff } = await db.from('staff_accounts').select('email, role').eq('id', data.user.id).maybeSingle();
  return { email: String((data.user.email || (staff && staff.email) || '')).trim().toLowerCase(), role: staff ? staff.role : '' };
}

async function actLogin(req, res) {
  requirePost(req);
  const body = await readJson(req);
  if (isMock()) {
    if (body.credential !== 'mock') throw new HttpError(401, 'Sai mã thử.');
    res.status(200).json({ token: session.sign(MOCK_EMAIL), email: MOCK_EMAIL });
    return;
  }
  const user = await verifySupabaseUser(body.access_token);
  const cfg = await ketNoi.load();
  if (cfg.chu_app) {
    if (user.email !== cfg.chu_app) throw new HttpError(403, `Tài khoản ${user.email} không được phép dùng app này.`);
  } else if (user.role !== 'ceo') {
    throw new HttpError(403, 'Chỉ tài khoản CEO được dùng app Điều phối.');
  }
  res.status(200).json({ token: session.sign(user.email), email: user.email, da_ket_noi: Boolean(cfg.sa) });
}

/** Xem / đổi kết nối Google Sheet (file khóa .json + link Sheet). */
async function actKetNoi(req, res, email) {
  if (isMock()) {
    if (req.method === 'POST') throw new HttpError(400, 'Bản thử dùng dữ liệu giả, không cần kết nối.');
    res.status(200).json({ da_ket_noi: true, mock: true, client_email: 'ban-thu@local', sheet_id: '', nguon: 'mock' });
    return;
  }
  const cfg = await ketNoi.load();
  if (req.method !== 'POST') {
    res.status(200).json({
      da_ket_noi: Boolean(cfg.sa), client_email: cfg.sa ? cfg.sa.client_email : '', sheet_id: cfg.sheet_id,
      nguon: cfg.nguon, chu_app: cfg.chu_app, cap_nhat: cfg.cap_nhat,
    });
    return;
  }
  if (cfg.nguon === 'vercel') throw new HttpError(400, 'File khóa đang đặt trong biến GOOGLE_SERVICE_ACCOUNT_JSON trên Vercel — sửa ở đó.');
  const body = await readJson(req);
  let sa = cfg.sa;
  if (body.file_khoa) {
    try { sa = ketNoi.parseServiceAccount(body.file_khoa); } catch (e) { throw new HttpError(400, e.message); }
  }
  if (!sa) throw new HttpError(400, 'Chị chọn file khóa .json trước.');
  let sheetId = cfg.sheet_id;
  if (body.sheet) {
    sheetId = ketNoi.parseSheetId(body.sheet);
    if (!sheetId) throw new HttpError(400, 'Link Google Sheet không đúng. Chị copy link trên thanh địa chỉ khi đang mở Sheet.');
  }
  // Thử kết nối trước khi lưu.
  const backend = sheetsBackend(sheetId, () => google.accessToken(sa));
  let titles;
  try { titles = await backend.titles(); } catch (e) {
    throw new HttpError(400, `Chưa đọc được Sheet: ${e.message} — kiểm tra Sheet đã chia sẻ (quyền Người chỉnh sửa) cho ${sa.client_email}.`);
  }
  if (!titles.includes(MAIN_TAB())) throw new HttpError(400, `Sheet này không có tab "${MAIN_TAB()}".`);
  await ketNoi.save({ chu_app: cfg.chu_app || email, sheet_id: sheetId, sa, cap_nhat: nowVN().stamp });
  res.status(200).json({ ok: true, client_email: sa.client_email, sheet_id: sheetId });
}

async function actLoad(req, res, email) {
  const store = await getStore();
  const { settings, dictRows, tasks } = await loadContext(store);
  const today = todayVN();
  const sorted = R.sortTasks(tasks, today, settings);
  const open = sorted.filter(R.isOpen);
  const t3 = R.top3(open, today, settings.top3_hom_nay);
  const dict = buildDict(dictRows);
  res.status(200).json({
    email,
    hom_nay: today,
    hom_nay_vn: fmtVN(today),
    bay_gio: nowVN().hhmm,
    settings,
    settings_meta: D.SETTINGS,
    dict: dictRows,
    dict_types: D.DICT_TYPES,
    nguoi: dict.people.filter((p) => !p.ngoai).map((p) => p.ten),
    tasks: sorted.map(publicTask),
    top3: { ma: t3.list.map((t) => t.ma), tu_chon: t3.tu_chon },
    enums: { tru_cot: D.TRU_COT, trang_thai: D.TRANG_THAI, uu_tien: D.UU_TIEN },
    nhom: R.GROUP_NAMES,
    sheet_tab: store.MAIN,
    mock: isMock(),
  });
}

async function actExtract(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const text = nfc(String(body.text || '')).trim();
  if (!text) throw new HttpError(400, 'Chị chưa nhập nội dung.');
  if (text.length > MAX_TEXT) throw new HttpError(413, 'Nội dung quá dài, chị chia nhỏ ra giúp em.');
  const red = redact(text); // che dữ liệu nhạy cảm TRƯỚC khi gửi cho AI

  const store = await getStore();
  const { settings, dictRows, tasks } = await loadContext(store);
  const today = todayVN();
  const ctx = {
    todayIso: today,
    settings,
    dictRows,
    dict: buildDict(dictRows),
    openTasks: tasks.filter(R.isOpen),
    mangList: Array.from(new Set(tasks.map((t) => t.mang).filter(Boolean))),
  };

  const notices = [];
  if (red.found.length) notices.push(`Đã che dữ liệu nhạy cảm trước khi gửi AI: ${red.found.join(', ')}.`);
  let items = null;
  let mode = 'claude';
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const ai = await extractWithClaude(ctx, { text: red.text });
      items = Array.isArray(ai.viec) ? ai.viec : [];
    } catch (e) {
      notices.push(`AI tạm lỗi (${e.message}) Em đã tách bằng quy tắc đơn giản — chị kiểm tra kỹ hơn.`);
    }
  } else {
    notices.push('Chưa có ANTHROPIC_API_KEY: em tách bằng quy tắc đơn giản.');
  }
  if (!items) {
    mode = 'don_gian';
    items = heuristicItems(red.text, ctx, ctx.dict);
  }
  const drafts = postProcess(items, ctx, sourceLabel());
  if (!drafts.length) notices.push('Em không tìm thấy việc nào trong nội dung này.');
  res.status(200).json({ che_do: mode, thong_bao: notices, drafts });
}

const LOG_FIELDS = ['viec', 'mang', 'tru_cot', 'nguoi', 'han', 'uu_tien', 'trang_thai', 'can_chi', 'hien_trang'];

async function actSave(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const drafts = Array.isArray(body.drafts) ? body.drafts.slice(0, 50) : [];
  const discarded = Array.isArray(body.bo) ? body.bo.slice(0, 50) : [];
  if (!drafts.length && !discarded.length) throw new HttpError(400, 'Không có việc nào để lưu.');
  const stamp = nowVN().stamp;
  const warnings = new Set();
  const toAdd = [];
  const toUpdate = [];
  const logs = [];

  drafts.forEach((d, i) => {
    const n = i + 1;
    if (d.mo_ho && !d.mo_ho_da_chon) throw new HttpError(400, `Việc ${n}: chị chưa chọn "${d.mo_ho.ten}" là ai.`);
    if (d.trung && !['them', 'cap_nhat'].includes(d.quyet_dinh)) throw new HttpError(400, `Việc ${n}: chị chưa chọn thêm mới hay cập nhật ${d.trung.ma}.`);
    const t = sanitizeTask(d, warnings);
    if (!t.viec) throw new HttpError(400, `Việc ${n}: chưa có nội dung "Việc cần làm".`);
    if (!t.nguon) t.nguon = 'App điều phối';
    const goc = d.goc || {};
    const trich = redact(String(d.trich_doan || '')).text;
    LOG_FIELDS.forEach((k) => {
      if (goc[k] !== undefined && String(goc[k] || '') !== String(t[k] || '')) {
        logs.push({ thoi_gian: stamp, loai: 'Sửa nháp', truong: k, ai: goc[k], chi: t[k], trich });
      }
    });
    if (d.mo_ho && d.mo_ho_da_chon) logs.push({ thoi_gian: stamp, loai: 'Chọn người', truong: d.mo_ho.ten, ai: d.mo_ho.lua_chon.map((o) => o.ten).join(' / '), chi: d.mo_ho_da_chon, trich });
    if (d.trung && d.quyet_dinh === 'cap_nhat') toUpdate.push({ ma: d.trung.ma, t, trich });
    else toAdd.push({ t, trich });
  });
  discarded.forEach((d) => logs.push({ thoi_gian: stamp, loai: 'Bỏ nháp', truong: '', ai: String(d.viec || '').slice(0, 300), chi: '', trich: redact(String(d.trich_doan || '')).text }));

  const store = await getStore();
  await store.ensureTabs();
  const codes = await store.appendTasks(toAdd.map((x) => x.t), stamp);
  codes.forEach((ma, i) => {
    logs.forEach((l) => { if (!l.ma && l.trich === toAdd[i].trich) l.ma = ma; });
    logs.push({ thoi_gian: stamp, loai: 'Thêm việc', ma, truong: '', ai: '', chi: toAdd[i].t.viec, trich: toAdd[i].trich });
  });
  const updated = [];
  for (const u of toUpdate) {
    const { tasks } = await store.readTasks();
    const old = tasks.find((x) => x.ma === u.ma);
    if (!old) throw new HttpError(409, `Không còn thấy ${u.ma} trên Sheet.`);
    const fields = {
      viec: u.t.viec,
      uu_tien: u.t.uu_tien,
      han: u.t.han || old.han,
      nguoi: u.t.nguoi || old.nguoi,
      tags: { ...u.t.tags, han_de_xuat: u.t.tags.han_de_xuat && !old.han },
      gio: u.t.gio || old.gio,
      ghi_chu: [old.ghi_chu, `${fmtVN(todayVN())}: cập nhật từ ${u.t.nguon}`, u.t.ghi_chu].filter(Boolean).join(' | '),
    };
    if (u.t.hien_trang) fields.hien_trang = u.t.hien_trang;
    if (u.t.can_chi) fields.can_chi = u.t.can_chi;
    if (old.trang_thai === 'Xong') fields.trang_thai = 'Chưa làm';
    await store.updateTask({ ma: u.ma }, fields, stamp);
    updated.push(u.ma);
    logs.forEach((l) => { if (!l.ma && l.trich === u.trich) l.ma = u.ma; });
    logs.push({ thoi_gian: stamp, loai: 'Cập nhật việc', ma: u.ma, truong: 'viec', ai: old.viec, chi: u.t.viec, trich: u.trich });
  }
  await store.appendLog(logs);
  res.status(200).json({
    them: codes,
    cap_nhat: updated,
    canh_bao: warnings.size ? [`Đã che dữ liệu nhạy cảm (${Array.from(warnings).join('; ')}).`] : [],
  });
}

const EDITABLE = ['trang_thai', 'uu_tien', 'han', 'nguoi', 'viec', 'can_chi', 'hien_trang', 'ghi_chu', 'tru_cot', 'mang'];

async function actUpdate(req, res) {
  requirePost(req);
  const body = await readJson(req);
  if (!body.ma && !body.row) throw new HttpError(400, 'Thiếu mã việc.');
  const input = body.fields || {};
  const warnings = new Set();
  const clean = sanitizeTask({ ...input, tags: input.tags || {} }, warnings);
  const fields = {};
  EDITABLE.forEach((k) => { if (input[k] !== undefined) fields[k] = clean[k]; });
  if (input.han !== undefined && input.han) fields.tags = { han_de_xuat: false, can_xac_nhan_cv: false };
  if (!Object.keys(fields).length) throw new HttpError(400, 'Không có gì để cập nhật.');
  const store = await getStore();
  const stamp = nowVN().stamp;
  const { before } = await store.updateTask({ ma: body.ma, row: Number(body.row) || 0, viec: body.viec }, fields, stamp);
  const logs = Object.keys(fields).filter((k) => k !== 'tags').map((k) => ({
    thoi_gian: stamp, loai: k === 'trang_thai' ? 'Đổi trạng thái' : 'Sửa việc', ma: before.ma, truong: k, ai: before[k], chi: fields[k], trich: '',
  }));
  await store.appendLog(logs);
  res.status(200).json({ ok: true, canh_bao: warnings.size ? [`Đã che dữ liệu nhạy cảm (${Array.from(warnings).join('; ')}).`] : [] });
}

async function actTop3(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const codes = (Array.isArray(body.ma) ? body.ma : []).map((x) => String(x).trim()).filter((x) => /^[\w-]{1,20}$/.test(x)).slice(0, 3);
  const store = await getStore();
  await store.ensureTabs();
  const value = codes.length ? `${fmtVN(todayVN())}|${codes.join(',')}` : '';
  await store.writeSettings({ top3_hom_nay: value });
  await store.appendLog([{ thoi_gian: nowVN().stamp, loai: 'Đổi Top 3', truong: 'top3', ai: String(body.goi_y || ''), chi: codes.join(','), trich: '' }]);
  res.status(200).json({ ok: true });
}

async function actSettings(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const values = {};
  const meta = new Map(D.SETTINGS.map((s) => [s.key, s]));
  Object.entries(body.settings || {}).forEach(([k, v]) => {
    const m = meta.get(k);
    if (!m || m.type === 'hidden') return;
    let s = nfc(String(v == null ? '' : v)).trim().slice(0, 300);
    if (m.type === 'number') {
      const n = parseInt(s, 10);
      if (!Number.isFinite(n) || n < 0 || n > 365) throw new HttpError(400, `"${m.label}" phải là số từ 0 đến 365.`);
      s = String(n);
    }
    if (m.type === 'select' && m.options && !m.options.includes(s)) throw new HttpError(400, `"${m.label}" không hợp lệ.`);
    if (/^khung_\d$/.test(k) && s && !/^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(s)) throw new HttpError(400, `"${m.label}" cần dạng 07:00-09:30 | mô tả.`);
    values[k] = s;
  });
  const store = await getStore();
  await store.ensureTabs();
  await store.writeSettings(values);
  await store.appendLog([{ thoi_gian: nowVN().stamp, loai: 'Đổi cài đặt', truong: Object.keys(values).join(', '), ai: '', chi: '', trich: '' }]);
  res.status(200).json({ ok: true });
}

async function actDict(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 2000).map((r) => ({
    loai: D.DICT_TYPES.includes(r.loai) ? r.loai : '',
    ten: nfc(String(r.ten || '')).trim().slice(0, 100),
    y_nghia: nfc(String(r.y_nghia || '')).trim().slice(0, 200),
    tu_khoa: nfc(String(r.tu_khoa || '')).trim().slice(0, 300),
    ghi_chu: nfc(String(r.ghi_chu || '')).trim().slice(0, 200),
  })).filter((r) => r.loai && r.ten);
  if (!rows.length) throw new HttpError(400, 'Từ điển trống — em không lưu để tránh mất dữ liệu.');
  const store = await getStore();
  await store.ensureTabs();
  const n = await store.writeDict(rows);
  await store.appendLog([{ thoi_gian: nowVN().stamp, loai: 'Sửa từ điển', truong: `${n} dòng`, ai: '', chi: '', trich: '' }]);
  res.status(200).json({ ok: true, so_dong: n });
}

const PUBLIC = { 'cau-hinh': actConfig, 'dang-nhap': actLogin };
const PRIVATE = {
  'tai-du-lieu': actLoad, tach: actExtract, luu: actSave, 'cap-nhat': actUpdate, top3: actTop3, 'cai-dat': actSettings, 'tu-dien': actDict, 'ket-noi': actKetNoi,
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (isMock()) {
    process.env.DP_SESSION_SECRET = process.env.DP_SESSION_SECRET || 'chi-dung-de-thu-tren-may-local-0123456789';
  }
  const action = String((req.query && req.query.action) || '');
  try {
    if (PUBLIC[action]) { await PUBLIC[action](req, res); return; }
    const fn = PRIVATE[action];
    if (!fn) throw new HttpError(404, 'Không có chức năng này.');
    const owner = isMock() ? MOCK_EMAIL : (await ketNoi.load()).chu_app;
    const email = session.fromRequest(req, owner || null);
    if (!email) throw new HttpError(401, 'Chưa đăng nhập hoặc phiên đã hết hạn.');
    await fn(req, res, email);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[dieu-phoi]', action, e);
    if (!res.headersSent) res.status(status).json(Object.assign({ error: e.message || 'Lỗi không xác định.' }, e.extra || {}));
  }
};
