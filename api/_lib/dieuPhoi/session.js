// Phiên đăng nhập của app: sau khi Google xác minh đúng email của chị,
// máy chủ cấp một "vé" có chữ ký (HMAC), hạn 60 ngày, lưu ở máy của chị.
const crypto = require('crypto');

const DAYS = 60;

function secret() {
  const s = process.env.DP_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Chưa cấu hình DP_SESSION_SECRET (chuỗi ngẫu nhiên tối thiểu 32 ký tự).');
  return s;
}

function b64url(s) { return Buffer.from(s).toString('base64url'); }

function sign(email) {
  const payload = b64url(JSON.stringify({ e: email, x: Date.now() + DAYS * 86400000 }));
  const mac = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

function verify(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  const a = Buffer.from(mac || '');
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!data || !data.e || Date.now() > data.x) return null;
  if (data.e !== allowedEmail()) return null; // đổi email cho phép => vé cũ mất hiệu lực
  return data.e;
}

function allowedEmail() {
  return String(process.env.DP_ALLOWED_EMAIL || '').trim().toLowerCase();
}

function fromRequest(req) {
  const h = req.headers.authorization || '';
  return verify(h.replace(/^Bearer\s+/i, '').trim());
}

module.exports = { sign, verify, fromRequest, allowedEmail };
