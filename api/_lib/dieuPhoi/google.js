// Kết nối Google: tài khoản dịch vụ để đọc/ghi Google Sheet (file khóa lấy từ ketNoi.js).
const crypto = require('crypto');

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

// Bộ nhớ đệm mã truy cập theo từng tài khoản dịch vụ (đổi file khóa => mã mới).
const tokenCache = new Map();
/** Lấy mã truy cập Google Sheet bằng tài khoản dịch vụ sa = { client_email, private_key }. */
async function accessToken(sa) {
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('Chưa kết nối Google Sheet: cần tải file khóa .json trong app.');
  const now = Math.floor(Date.now() / 1000);
  const hit = tokenCache.get(sa.client_email + sa.private_key.length);
  if (hit && hit.exp - 120 > now) return hit.token;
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
  tokenCache.set(sa.client_email + sa.private_key.length, { token: data.access_token, exp: now + (data.expires_in || 3600) });
  return data.access_token;
}

module.exports = { accessToken };
