// Cấu hình kết nối của app Điều phối CEO, để chị KHÔNG phải vào Vercel nhập biến.
//
// - File khóa Google (tài khoản dịch vụ) chị tải lên ngay trong app, được MÃ HÓA
//   (AES-256-GCM) rồi cất trong Supabase Storage, bucket RIÊNG TƯ "dieu-phoi"
//   (chỉ máy chủ đọc được bằng khóa service_role; repo công khai nên không để trong code).
// - Khóa mã hóa và khóa ký phiên đăng nhập đều được suy ra từ SUPABASE_SERVICE_ROLE_KEY
//   (đã có sẵn trên Vercel) — không cần thêm biến nào.
// - Biến môi trường (nếu sau này có đặt) luôn được ưu tiên hơn cấu hình trong kho.
const crypto = require('crypto');
const D = require('./defaults');

const BUCKET = 'dieu-phoi';
const FILE = 'ket-noi.json';

function masterSecret() {
  const s = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!s) throw new Error('Máy chủ thiếu SUPABASE_SERVICE_ROLE_KEY.');
  return s;
}

function deriveKey(label) {
  return crypto.createHmac('sha256', masterSecret()).update(`dieu-phoi:${label}`).digest();
}

function encrypt(obj, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function decrypt(box, key) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  const out = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]);
  return JSON.parse(out.toString('utf8'));
}

/** Kiểm tra nội dung file khóa .json chị tải lên. */
function parseServiceAccount(input) {
  let sa = input;
  if (typeof sa === 'string') {
    try { sa = JSON.parse(sa); } catch (e) { throw new Error('File chọn không phải file khóa .json của Google.'); }
  }
  if (!sa || typeof sa !== 'object' || sa.type !== 'service_account' || !sa.client_email || !sa.private_key) {
    throw new Error('File này không phải file khóa tài khoản dịch vụ Google (cần file .json tải ở mục Keys).');
  }
  return {
    type: 'service_account',
    project_id: String(sa.project_id || ''),
    client_email: String(sa.client_email),
    private_key: String(sa.private_key).replace(/\\n/g, '\n'),
  };
}

/** Lấy mã Sheet từ link hoặc mã. */
function parseSheetId(v) {
  const s = String(v || '').trim();
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return '';
}

// Kho lưu: mặc định là Supabase Storage; bài kiểm tra thay bằng kho trong bộ nhớ.
function supabaseVault() {
  const { getSupabaseAdmin } = require('../supabaseAdmin');
  return {
    async read() {
      const db = getSupabaseAdmin();
      const { data, error } = await db.storage.from(BUCKET).download(FILE);
      if (error || !data) return null;
      return JSON.parse(Buffer.from(await data.arrayBuffer()).toString('utf8'));
    },
    async write(obj) {
      const db = getSupabaseAdmin();
      const body = Buffer.from(JSON.stringify(obj), 'utf8');
      let { error } = await db.storage.from(BUCKET).upload(FILE, body, { contentType: 'application/json', upsert: true });
      if (error) {
        await db.storage.createBucket(BUCKET, { public: false }).catch(() => {});
        ({ error } = await db.storage.from(BUCKET).upload(FILE, body, { contentType: 'application/json', upsert: true }));
      }
      if (error) throw new Error('Không cất được cấu hình lên máy chủ: ' + (error.message || error));
    },
  };
}

let vault = null;
function setVault(v) { vault = v; cache = null; }
function getVault() { return vault || (vault = supabaseVault()); }

let cache = null; // { at, value }
const CACHE_MS = 5 * 60 * 1000;

/** Cấu hình hiện hành: { chu_app, sheet_id, sa, nguon } — sa = null nếu chưa kết nối. */
async function load() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  let stored = null;
  try {
    const box = await getVault().read();
    if (box) stored = decrypt(box, deriveKey('ket-noi'));
  } catch (e) {
    console.error('[dieu-phoi] doc cau hinh loi', String((e && e.message) || e).slice(0, 200));
  }
  stored = stored || {};
  let sa = stored.sa || null;
  let nguon = sa ? 'app' : '';
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try { sa = parseServiceAccount(process.env.GOOGLE_SERVICE_ACCOUNT_JSON); nguon = 'vercel'; } catch (e) { /* giữ cấu hình trong kho */ }
  }
  const value = {
    chu_app: String(process.env.DP_ALLOWED_EMAIL || stored.chu_app || '').trim().toLowerCase(),
    sheet_id: parseSheetId(process.env.DP_SHEET_ID) || stored.sheet_id || D.SHEET_ID_MAC_DINH,
    sa,
    nguon,
    cap_nhat: stored.cap_nhat || '',
  };
  cache = { at: Date.now(), value };
  return value;
}

async function save({ chu_app, sheet_id, sa, cap_nhat }) {
  await getVault().write(encrypt({ chu_app, sheet_id, sa, cap_nhat }, deriveKey('ket-noi')));
  cache = null;
}

/** Khóa ký "vé" đăng nhập: DP_SESSION_SECRET nếu có, không thì suy ra từ khóa Supabase. */
function sessionSecret() {
  const s = process.env.DP_SESSION_SECRET;
  if (s && s.length >= 32) return s;
  return deriveKey('phien-dang-nhap').toString('base64');
}

module.exports = { load, save, parseServiceAccount, parseSheetId, sessionSecret, setVault, encrypt, decrypt, deriveKey };
