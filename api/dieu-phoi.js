// App "Điều phối CEO" — MỘT function duy nhất (gói Vercel giới hạn 12 function).
// Gọi theo dạng /api/dieu-phoi?action=<tên việc>.
//
// Bảo mật:
// - Mọi action (trừ cau-hinh, dang-nhap) đều cần vé đăng nhập hợp lệ của đúng
//   email trong DP_ALLOWED_EMAIL.
// - API key (Gemini, tài khoản dịch vụ Google) chỉ nằm ở máy chủ.
// - App KHÔNG tự gửi tin nhắn, KHÔNG tự thanh toán, KHÔNG xóa dòng trên Sheet.
const D = require('./_lib/dieuPhoi/defaults');
const R = require('./_lib/dieuPhoi/rules');
const session = require('./_lib/dieuPhoi/session');
const google = require('./_lib/dieuPhoi/google');
const { createStore, sheetsBackend } = require('./_lib/dieuPhoi/store');
const { todayVN, nowVN, fmtVN } = require('./_lib/dieuPhoi/dates');
const { heuristicItems, postProcess, sourceLabel, buildDict } = require('./_lib/dieuPhoi/extract');
const { extractWithGemini } = require('./_lib/dieuPhoi/gemini');
const { redact } = require('./_lib/dieuPhoi/privacy');
const { nfc } = require('./_lib/dieuPhoi/text');

const MAX_AUDIO_BYTES = 4.3 * 1024 * 1024;
const MAX_TEXT = 20000;

function isMock() {
  return process.env.DP_MOCK === '1' && !process.env.VERCEL;
}

function getStore() {
  if (isMock()) {
    const { mockBackend } = require('./_lib/dieuPhoi/mock');
    return createStore(mockBackend(), D.MAIN_TAB_DEFAULT);
  }
  const id = process.env.DP_SHEET_ID;
  if (!id) throw new Error('Chưa cấu hình DP_SHEET_ID (mã Google Sheet).');
  return createStore(sheetsBackend(id.trim(), google.accessToken), (process.env.DP_SHEET_TAB || D.MAIN_TAB_DEFAULT).trim());
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readRaw(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_AUDIO_BYTES + 1024) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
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
    ['DP_ALLOWED_EMAIL', 'DP_GOOGLE_CLIENT_ID', 'DP_SESSION_SECRET', 'DP_SHEET_ID', 'GOOGLE_SERVICE_ACCOUNT_JSON', 'GEMINI_API_KEY']
      .forEach((k) => { if (!process.env[k]) missing.push(k); });
  }
  res.status(200).json({ googleClientId: process.env.DP_GOOGLE_CLIENT_ID || '', mock: isMock(), thieu_cau_hinh: missing });
}

async function loginWithCredential(credential) {
  if (isMock()) {
    if (credential !== 'mock') throw new HttpError(401, 'Sai mã thử.');
    return session.allowedEmail();
  }
  const allowed = session.allowedEmail();
  if (!allowed) throw new HttpError(500, 'Chưa cấu hình DP_ALLOWED_EMAIL.');
  const clientId = process.env.DP_GOOGLE_CLIENT_ID;
  if (!clientId) throw new HttpError(500, 'Chưa cấu hình DP_GOOGLE_CLIENT_ID.');
  let email;
  try { email = await google.verifyGoogleIdToken(credential, clientId); } catch (e) { throw new HttpError(401, e.message); }
  if (email !== allowed) throw new HttpError(403, `Tài khoản ${email} không được phép dùng app này.`);
  return email;
}

async function actLogin(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const email = await loginWithCredential(body.credential);
  res.status(200).json({ token: session.sign(email), email });
}

/** Đăng nhập kiểu "chuyển trang" (dự phòng cho iPhone khi cửa sổ bật lên bị chặn). */
async function actLoginRedirect(req, res) {
  requirePost(req);
  const body = await readJson(req);
  const cookieHeader = req.headers.cookie || '';
  const cookieToken = (cookieHeader.match(/(?:^|;\s*)g_csrf_token=([^;]+)/) || [])[1];
  const page = (inner) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Đăng nhập</title></head><body style="font-family:sans-serif;padding:24px">${inner}</body></html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!cookieToken || cookieToken !== body.g_csrf_token) throw new HttpError(400, 'Phiên đăng nhập không hợp lệ, chị thử lại.');
    const email = await loginWithCredential(body.credential);
    const token = session.sign(email);
    const js = `localStorage.setItem('dp_token',${JSON.stringify(token).replace(/</g, '\\u003c')});location.replace('/dieu-phoi/');`;
    res.status(200).send(page(`Đăng nhập thành công, đang mở app…<script>${js}</script>`));
  } catch (e) {
    const msg = String(e.message || e).replace(/[<>&]/g, '');
    res.status(e.status || 500).send(page(`<p>${msg}</p><p><a href="/dieu-phoi/">Quay lại</a></p>`));
  }
}

async function actLoad(req, res, email) {
  const store = getStore();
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
  const ctype = String(req.headers['content-type'] || '');
  let input;
  let kind;
  if (ctype.startsWith('application/octet-stream')) {
    const buf = await readRaw(req);
    if (!buf.length) throw new HttpError(400, 'Không nhận được ghi âm.');
    if (buf.length > MAX_AUDIO_BYTES) throw new HttpError(413, 'Ghi âm quá dài, chị nói ngắn hơn (tối đa khoảng 2 phút).');
    const mimeType = String(req.headers['x-audio-type'] || 'audio/wav').split(';')[0].trim();
    if (!/^audio\/[a-z0-9.+-]+$/i.test(mimeType)) throw new HttpError(400, 'Định dạng ghi âm không hợp lệ.');
    input = { audio: { buffer: buf, mimeType } };
    kind = 'audio';
  } else {
    const body = await readJson(req);
    const text = nfc(String(body.text || '')).trim();
    if (!text) throw new HttpError(400, 'Chị chưa nhập nội dung.');
    if (text.length > MAX_TEXT) throw new HttpError(413, 'Nội dung quá dài, chị chia nhỏ ra giúp em.');
    const r = redact(text); // che dữ liệu nhạy cảm TRƯỚC khi gửi cho AI
    input = { text: r.text, redacted: r.found };
    kind = 'text';
  }

  const store = getStore();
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

  let ai = null;
  let mode = 'gemini';
  const notices = [];
  if (input.redacted && input.redacted.length) notices.push(`Đã che dữ liệu nhạy cảm trước khi gửi AI: ${input.redacted.join(', ')}.`);
  const canAI = Boolean(process.env.GEMINI_API_KEY);
  if (canAI) {
    try {
      ai = await extractWithGemini(ctx, input);
    } catch (e) {
      if (kind === 'audio') throw new HttpError(502, `Không xử lý được ghi âm: ${e.message} Chị gõ/dán chữ vào ô bên dưới giúp em.`);
      notices.push(`AI tạm lỗi (${e.message}). Em đã tách bằng quy tắc đơn giản — chị kiểm tra kỹ hơn.`);
    }
  } else if (kind === 'audio') {
    throw new HttpError(500, 'Chưa cấu hình GEMINI_API_KEY nên chưa xử lý được giọng nói. Chị gõ/dán chữ giúp em.');
  } else {
    notices.push('Chưa có GEMINI_API_KEY: em tách bằng quy tắc đơn giản.');
  }
  let items;
  let transcript = '';
  if (ai) {
    items = Array.isArray(ai.viec) ? ai.viec : [];
    transcript = redact(nfc(ai.ban_chep_loi || '')).text;
  } else {
    mode = 'don_gian';
    items = heuristicItems(input.text, ctx, ctx.dict);
  }
  const drafts = postProcess(items, ctx, sourceLabel(kind));
  if (!drafts.length) notices.push('Em không tìm thấy việc nào trong nội dung này.');
  res.status(200).json({ che_do: mode, ban_chep_loi: transcript, thong_bao: notices, drafts });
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

  const store = getStore();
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
  const store = getStore();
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
  const store = getStore();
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
  const store = getStore();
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
  const store = getStore();
  await store.ensureTabs();
  const n = await store.writeDict(rows);
  await store.appendLog([{ thoi_gian: nowVN().stamp, loai: 'Sửa từ điển', truong: `${n} dòng`, ai: '', chi: '', trich: '' }]);
  res.status(200).json({ ok: true, so_dong: n });
}

const PUBLIC = { 'cau-hinh': actConfig, 'dang-nhap': actLogin, 'dang-nhap-chuyen-trang': actLoginRedirect };
const PRIVATE = {
  'tai-du-lieu': actLoad, tach: actExtract, luu: actSave, 'cap-nhat': actUpdate, top3: actTop3, 'cai-dat': actSettings, 'tu-dien': actDict,
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (isMock()) {
    process.env.DP_ALLOWED_EMAIL = process.env.DP_ALLOWED_EMAIL || 'thu@local';
    process.env.DP_SESSION_SECRET = process.env.DP_SESSION_SECRET || 'chi-dung-de-thu-tren-may-local-0123456789';
  }
  const action = String((req.query && req.query.action) || '');
  try {
    if (PUBLIC[action]) { await PUBLIC[action](req, res); return; }
    const fn = PRIVATE[action];
    if (!fn) throw new HttpError(404, 'Không có chức năng này.');
    const email = session.fromRequest(req);
    if (!email) throw new HttpError(401, 'Chưa đăng nhập hoặc phiên đã hết hạn.');
    await fn(req, res, email);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('[dieu-phoi]', action, e);
    if (!res.headersSent) res.status(status).json({ error: e.message || 'Lỗi không xác định.' });
  }
};
