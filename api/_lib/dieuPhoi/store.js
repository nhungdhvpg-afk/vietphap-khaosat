// Đọc/ghi Google Sheet. Chỉ một kho dữ liệu: Sheet của chị.
// - Tab chính "Bảng điều phối CEO": tiêu đề dòng 3, dữ liệu từ dòng 4, cột A–M.
//   KHÔNG xóa dòng; xong thì đổi Trạng thái = "Xong".
// - Tab riêng của app: App_CaiDat, App_TuDien, App_NhatKy.
const D = require('./defaults');
const { parseSheetDate, parseSheetDateTime } = require('./dates');
const { parseNote, buildNote } = require('./rules');
const { fold, nfc } = require('./text');

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

function q(tab) { return `'${String(tab).replace(/'/g, "''")}'`; }

// ---------- Backend thật: Google Sheets API ----------
function sheetsBackend(spreadsheetId, getToken) {
  async function call(method, path, body) {
    const token = await getToken();
    const res = await fetch(`${SHEETS_API}/${encodeURIComponent(spreadsheetId)}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (data.error && data.error.message) || res.status;
      if (res.status === 403) throw new Error(`Không có quyền với Google Sheet. Chị đã chia sẻ Sheet (quyền Người chỉnh sửa) cho email tài khoản dịch vụ chưa? (${msg})`);
      if (res.status === 404) throw new Error('Không tìm thấy Google Sheet. Kiểm tra DP_SHEET_ID.');
      throw new Error(`Google Sheet báo lỗi: ${msg}`);
    }
    return data;
  }
  const enc = (r) => encodeURIComponent(r);
  return {
    async titles() {
      const d = await call('GET', '?fields=sheets.properties.title');
      return (d.sheets || []).map((s) => s.properties.title);
    },
    async addSheet(title) {
      await call('POST', ':batchUpdate', { requests: [{ addSheet: { properties: { title } } }] });
    },
    async read(range) {
      const d = await call('GET', `/values/${enc(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
      return d.values || [];
    },
    async write(range, values, mode) {
      await call('PUT', `/values/${enc(range)}?valueInputOption=${mode || 'RAW'}`, { range, majorDimension: 'ROWS', values });
    },
    async batchWrite(data, mode) {
      await call('POST', '/values:batchUpdate', { valueInputOption: mode || 'RAW', data: data.map((x) => ({ range: x.range, majorDimension: 'ROWS', values: x.values })) });
    },
    async append(range, values, mode) {
      await call('POST', `/values/${enc(range)}:append?valueInputOption=${mode || 'RAW'}&insertDataOption=OVERWRITE`, { range, majorDimension: 'ROWS', values });
    },
    async clear(range) {
      await call('POST', `/values/${enc(range)}:clear`, {});
    },
  };
}

// ---------- Backend giả lập (chỉ dùng để thử trên máy, không bao giờ chạy trên Vercel) ----------
function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function parseRange(range) {
  const m = range.match(/^'((?:[^']|'')+)'!([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/);
  if (!m) throw new Error(`Range lạ: ${range}`);
  return { tab: m[1].replace(/''/g, "'"), c1: colIndex(m[2]), r1: m[3] ? +m[3] : 1, c2: m[4] ? colIndex(m[4]) : colIndex(m[2]), r2: m[5] ? +m[5] : (m[4] ? Infinity : (m[3] ? +m[3] : Infinity)) };
}
function userEntered(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/);
  if (m) {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0) - Date.UTC(1899, 11, 30);
    return ms / 86400000;
  }
  return v;
}
function memoryBackend(initial) {
  const tabs = initial || {};
  function grid(tab) { if (!tabs[tab]) throw new Error(`Không có tab ${tab}`); return tabs[tab]; }
  function put(range, values, mode) {
    const r = parseRange(range);
    const g = grid(r.tab);
    values.forEach((row, i) => {
      const y = r.r1 - 1 + i;
      while (g.length <= y) g.push([]);
      row.forEach((v, j) => {
        const x = r.c1 + j;
        while (g[y].length <= x) g[y].push('');
        g[y][x] = mode === 'USER_ENTERED' ? userEntered(v) : v;
      });
    });
  }
  return {
    tabs,
    async titles() { return Object.keys(tabs); },
    async addSheet(title) { tabs[title] = []; },
    async read(range) {
      const r = parseRange(range);
      const g = grid(r.tab);
      const out = [];
      for (let y = r.r1 - 1; y < Math.min(g.length, r.r2); y += 1) {
        const row = (g[y] || []).slice(r.c1, r.c2 + 1);
        while (row.length && (row[row.length - 1] === '' || row[row.length - 1] == null)) row.pop();
        out.push(row);
      }
      while (out.length && out[out.length - 1].length === 0) out.pop();
      return out;
    },
    async write(range, values, mode) { put(range, values, mode); },
    async batchWrite(data, mode) { data.forEach((x) => put(x.range, x.values, mode)); },
    async append(range, values, mode) { put(range, values, mode); },
    async clear(range) {
      const r = parseRange(range);
      const g = grid(r.tab);
      for (let y = r.r1 - 1; y < Math.min(g.length, r.r2); y += 1) {
        for (let x = r.c1; x <= r.c2; x += 1) if (g[y] && x < g[y].length) g[y][x] = '';
      }
    },
  };
}

// ---------- Chuyển đổi dòng <-> việc ----------
function cellText(v) {
  if (v === null || v === undefined) return '';
  return nfc(String(v)).trim();
}

/** Chống công thức/tự đổi kiểu khi ghi bằng USER_ENTERED. */
function esc(v) {
  const s = v == null ? '' : String(v);
  if (!s) return '';
  if (/^[=+\-@']/.test(s) || /^[\d\s.,/:()%-]+$/.test(s)) return `'${s}`;
  return s;
}

function rowToTask(r, rowNumber) {
  const parsedNote = parseNote(cellText(r[12]));
  return {
    _row: rowNumber,
    ma: cellText(r[0]),
    mang: cellText(r[1]),
    tru_cot: cellText(r[2]),
    hien_trang: cellText(r[3]),
    viec: cellText(r[4]),
    can_chi: cellText(r[5]),
    uu_tien: cellText(r[6]),
    han: parseSheetDate(r[7]),
    han_goc: typeof r[7] === 'number' ? '' : cellText(r[7]),
    trang_thai: cellText(r[8]) || 'Chưa làm',
    nguoi: cellText(r[9]),
    nguon: cellText(r[10]),
    ngay_cap_nhat: parseSheetDateTime(r[11]),
    ghi_chu: parsedNote.note,
    gio: parsedNote.gio,
    tags: parsedNote.tags,
  };
}

function taskToRow(t, stamp) {
  return [
    esc(t.ma), esc(t.mang), esc(t.tru_cot), esc(t.hien_trang), esc(t.viec), esc(t.can_chi), esc(t.uu_tien),
    t.han || '', esc(t.trang_thai), esc(t.nguoi), esc(t.nguon), stamp, esc(buildNote(t.tags, t.gio, t.ghi_chu)),
  ];
}

const COL_LETTER = { ma: 'A', mang: 'B', tru_cot: 'C', hien_trang: 'D', viec: 'E', can_chi: 'F', uu_tien: 'G', han: 'H', trang_thai: 'I', nguoi: 'J', nguon: 'K', ngay_cap_nhat: 'L', ghi_chu: 'M' };

function nextCodes(tasks, n) {
  let max = 0;
  let width = 2;
  tasks.forEach((t) => {
    const m = String(t.ma).match(/^CV(\d+)$/i);
    if (m) { max = Math.max(max, +m[1]); width = Math.max(width, m[1].length); }
  });
  return Array.from({ length: n }, (_, i) => `CV${String(max + i + 1).padStart(width, '0')}`);
}

// ---------- Store ----------
function createStore(backend, mainTab) {
  const MAIN = mainTab || D.MAIN_TAB_DEFAULT;

  async function ensureTabs() {
    const titles = await backend.titles();
    if (!titles.includes(MAIN)) throw new Error(`Không thấy tab "${MAIN}" trong Google Sheet.`);
    if (!titles.includes(D.TAB_SETTINGS)) {
      await backend.addSheet(D.TAB_SETTINGS);
      await backend.write(`${q(D.TAB_SETTINGS)}!A1:C${D.SETTINGS.length + 1}`,
        [['Khóa', 'Giá trị', 'Mô tả']].concat(D.SETTINGS.map((s) => [s.key, s.value, `${s.label}${s.mo_ta ? ` — ${s.mo_ta}` : ''}`])), 'RAW');
    }
    if (!titles.includes(D.TAB_DICT)) {
      await backend.addSheet(D.TAB_DICT);
      const rows = D.defaultDictRows();
      await backend.write(`${q(D.TAB_DICT)}!A1:E${rows.length + 1}`,
        [['Loại', 'Tên', 'Ý nghĩa/Vai trò', 'Từ khóa/Cách gọi khác', 'Ghi chú']].concat(rows.map((r) => [r.loai, r.ten, r.y_nghia, r.tu_khoa, r.ghi_chu])), 'RAW');
    }
    if (!titles.includes(D.TAB_LOG)) {
      await backend.addSheet(D.TAB_LOG);
      await backend.write(`${q(D.TAB_LOG)}!A1:G1`, [['Thời gian', 'Loại', 'Mã', 'Trường', 'Giá trị AI đề xuất', 'Giá trị chị chọn', 'Trích đoạn gốc']], 'RAW');
    }
  }

  async function readTasks() {
    const rows = await backend.read(`${q(MAIN)}!A${D.HEADER_ROW}:M`);
    const header = rows[0] || [];
    if (fold(cellText(header[0])) !== 'ma' || !/viec/.test(fold(cellText(header[4])))) {
      throw new Error(`Tab "${MAIN}" không có tiêu đề đúng ở dòng ${D.HEADER_ROW} (cột A phải là "Mã", cột E là "Việc cần làm tiếp theo").`);
    }
    const tasks = [];
    let lastRow = D.HEADER_ROW;
    rows.slice(1).forEach((r, i) => {
      const rowNumber = D.FIRST_DATA_ROW + i;
      if (!r.some((c) => cellText(c) !== '')) return;
      lastRow = rowNumber;
      const t = rowToTask(r, rowNumber);
      if (t.ma || t.viec) tasks.push(t);
    });
    return { tasks, lastRow };
  }

  async function appendTasks(newTasks, stamp) {
    const { tasks, lastRow } = await readTasks();
    const codes = nextCodes(tasks, newTasks.length);
    const rows = newTasks.map((t, i) => taskToRow({ ...t, ma: codes[i] }, stamp));
    if (rows.length) {
      await backend.append(`${q(MAIN)}!A${lastRow + 1}:M${lastRow + rows.length}`, rows, 'USER_ENTERED');
    }
    return codes;
  }

  /** Cập nhật vài ô của một việc. Tìm lại dòng theo Mã ngay trước khi ghi
   * (phòng khi chị chèn/xóa dòng trên Sheet). */
  async function updateTask(ref, fields, stamp) {
    const { tasks } = await readTasks();
    let t = null;
    if (ref.ma) t = tasks.find((x) => x.ma === ref.ma);
    else if (ref.row) t = tasks.find((x) => x._row === ref.row && x.viec === ref.viec);
    if (!t) throw new Error(`Không tìm thấy việc ${ref.ma || `ở dòng ${ref.row}`} trên Sheet (có thể vừa bị sửa). Chị tải lại trang.`);
    const merged = { ...t, ...fields };
    if (fields.tags || fields.ghi_chu !== undefined || fields.gio !== undefined) {
      merged.tags = { ...(t.tags || {}), ...(fields.tags || {}) };
    }
    const data = [];
    Object.keys(fields).forEach((k) => {
      if (k === 'tags' || k === 'gio') return;
      if (!COL_LETTER[k] || k === 'ma' || k === 'ngay_cap_nhat') return;
      const v = k === 'han' ? (merged.han || '') : esc(merged[k]);
      data.push({ range: `${q(MAIN)}!${COL_LETTER[k]}${t._row}`, values: [[v]] });
    });
    if (fields.tags || fields.ghi_chu !== undefined || fields.gio !== undefined) {
      data.push({ range: `${q(MAIN)}!M${t._row}`, values: [[esc(buildNote(merged.tags, merged.gio, merged.ghi_chu))]] });
    }
    data.push({ range: `${q(MAIN)}!L${t._row}`, values: [[stamp]] });
    await backend.batchWrite(data, 'USER_ENTERED');
    return { before: t, after: merged };
  }

  async function readSettings() {
    const rows = await backend.read(`${q(D.TAB_SETTINGS)}!A2:C`);
    const out = D.defaultSettings();
    const present = new Set();
    rows.forEach((r) => {
      const k = cellText(r[0]);
      if (!k) return;
      present.add(k);
      out[k] = cellText(r[1]);
    });
    const missing = D.SETTINGS.filter((s) => !present.has(s.key));
    if (missing.length) {
      const start = rows.length + 2;
      await backend.write(`${q(D.TAB_SETTINGS)}!A${start}:C${start + missing.length - 1}`,
        missing.map((s) => [s.key, s.value, `${s.label}${s.mo_ta ? ` — ${s.mo_ta}` : ''}`]), 'RAW');
    }
    return out;
  }

  async function writeSettings(values) {
    const rows = await backend.read(`${q(D.TAB_SETTINGS)}!A2:C`);
    const known = new Set(D.SETTINGS.map((s) => s.key));
    const data = [];
    Object.entries(values || {}).forEach(([k, v]) => {
      if (!known.has(k)) return;
      const idx = rows.findIndex((r) => cellText(r[0]) === k);
      if (idx >= 0) data.push({ range: `${q(D.TAB_SETTINGS)}!B${idx + 2}`, values: [[String(v == null ? '' : v)]] });
    });
    if (data.length) await backend.batchWrite(data, 'RAW');
  }

  async function readDict() {
    const rows = await backend.read(`${q(D.TAB_DICT)}!A2:E`);
    return rows.map((r) => ({ loai: cellText(r[0]), ten: cellText(r[1]), y_nghia: cellText(r[2]), tu_khoa: cellText(r[3]), ghi_chu: cellText(r[4]) }))
      .filter((r) => r.loai && r.ten);
  }

  async function writeDict(list) {
    const rows = (list || []).filter((r) => r && r.loai && r.ten)
      .map((r) => [cellText(r.loai), cellText(r.ten), cellText(r.y_nghia), cellText(r.tu_khoa), cellText(r.ghi_chu)]);
    const old = await backend.read(`${q(D.TAB_DICT)}!A2:E`);
    if (old.length) await backend.clear(`${q(D.TAB_DICT)}!A2:E${old.length + 1}`);
    if (rows.length) await backend.write(`${q(D.TAB_DICT)}!A2:E${rows.length + 1}`, rows, 'RAW');
    return rows.length;
  }

  async function appendLog(entries) {
    if (!entries || !entries.length) return;
    const rows = await backend.read(`${q(D.TAB_LOG)}!A1:A`);
    const start = rows.length + 1;
    await backend.append(`${q(D.TAB_LOG)}!A${start}:G${start + entries.length - 1}`,
      entries.map((e) => [e.thoi_gian, e.loai, e.ma || '', e.truong || '', String(e.ai == null ? '' : e.ai), String(e.chi == null ? '' : e.chi), String(e.trich || '').slice(0, 300)]), 'RAW');
  }

  return { ensureTabs, readTasks, appendTasks, updateTask, readSettings, writeSettings, readDict, writeDict, appendLog, MAIN };
}

module.exports = { createStore, sheetsBackend, memoryBackend, esc, nextCodes, rowToTask, taskToRow };
