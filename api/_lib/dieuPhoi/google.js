// Kết nối Google: (1) tài khoản dịch vụ để đọc/ghi Google Sheet,
// (2) kiểm tra mã đăng nhập Google của chị.
const crypto = require('crypto');

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

let saCache = null;
function serviceAccount() {
  if (saCache) return saCache;
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Chưa cấu hình GOOGLE_SERVICE_ACCOUNT_JSON trong Vercel.');
  let sa;
  try { sa = JSON.parse(raw); } catch (e) { throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON không phải JSON hợp lệ (dán nguyên nội dung file .json).'); }
  if (!sa.client_email || !sa.private_key) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON thiếu client_email hoặc private_key.');
  sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  saCache = sa;
  return sa;
}

let tokenCache = null;
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.exp - 120 > now) return tokenCache.token;
  const sa = serviceAccount();
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const sig = b64url(crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claim}`), sa.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claim}.${sig}` }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Không lấy được quyền truy cập Google Sheet: ${data.error_description || data.error || res.status}`);
  tokenCache = { token: data.access_token, exp: now + (data.expires_in || 3600) };
  return tokenCache.token;
}

/** Kiểm tra mã đăng nhập (ID token) Google, trả về email đã xác minh. */
async function verifyGoogleIdToken(idToken, clientId) {
  if (!idToken) throw new Error('Thiếu mã đăng nhập Google.');
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  const info = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Mã đăng nhập Google không hợp lệ hoặc đã hết hạn.');
  if (info.aud !== clientId) throw new Error('Mã đăng nhập không dành cho app này.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) throw new Error('Nguồn đăng nhập không hợp lệ.');
  if (Number(info.exp) * 1000 < Date.now()) throw new Error('Mã đăng nhập đã hết hạn.');
  if (!(info.email_verified === true || info.email_verified === 'true')) throw new Error('Email Google chưa được xác minh.');
  return String(info.email || '').toLowerCase();
}

module.exports = { accessToken, verifyGoogleIdToken, serviceAccountEmail: () => serviceAccount().client_email };
