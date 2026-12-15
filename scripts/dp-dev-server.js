// Máy chủ thử trên máy tính cho app Điều phối CEO (KHÔNG dùng trên Vercel).
// Chạy:  DP_MOCK=1 node scripts/dp-dev-server.js   rồi mở http://localhost:3005/dieu-phoi/
// DP_MOCK=1 => dùng dữ liệu giả trong bộ nhớ, không đụng Google Sheet thật.
const http = require('http');
const fs = require('fs');
const path = require('path');
const handler = require('../api/dieu-phoi');

const PORT = Number(process.env.PORT || 3005);
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

function shim(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { res.end(b); return res; };
  return res;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/dieu-phoi') {
    req.query = Object.fromEntries(url.searchParams);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const buf = Buffer.concat(chunks);
    const ct = String(req.headers['content-type'] || '');
    if (ct.startsWith('application/json')) req.body = buf.length ? JSON.parse(buf.toString('utf8')) : {};
    else if (ct.startsWith('application/x-www-form-urlencoded')) req.body = Object.fromEntries(new URLSearchParams(buf.toString('utf8')));
    else req.body = buf;
    await handler(req, shim(res));
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; res.end('Not found'); return; }
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Điều phối CEO (bản thử): http://localhost:${PORT}/dieu-phoi/`));
