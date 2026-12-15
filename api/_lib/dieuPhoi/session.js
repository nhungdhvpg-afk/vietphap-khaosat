// Phiên đăng nhập của app: sau khi Supabase xác minh đúng tài khoản CEO của chị,
// máy chủ cấp một "vé" có chữ ký (HMAC), hạn 60 ngày, lưu ở máy của chị.
const crypto = require('crypto');

const DAYS = 60;

function secret() { return require('./ketNoi').sessionSecret(); }

function b64url(s) { return Buffer.from(s).toString('base64url'); }

function sign(email) {
  const payload = b64url(JSON.stringify({ e: email, x: Date.now() + DAYS * 86400000 }));
  const mac = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

/** Kiểm tra vé; owner = email chủ app hiện hành (vé của email khác bị từ chối). */
function verify(token, owner) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  const a = Buffer.from(mac || '');
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (e) { return null; }
  if (!data || !data.e || Date.now() > data.x) return null;
  if (owner && data.e !== owner) return null; // đổi chủ app => vé cũ mất hiệu lực
  return data.e;
}

function fromRequest(req, owner) {
  const h = req.headers.authorization || '';
  return verify(h.replace(/^Bearer\s+/i, '').trim(), owner);
}

module.exports = { sign, verify, fromRequest };
