// Ngày giờ theo giờ Việt Nam (UTC+7, không có giờ mùa hè).
// Bên trong app dùng chuỗi ISO "yyyy-mm-dd"; hiển thị dd/mm/yyyy.
const { fold } = require('./text');

const VN_OFFSET_MS = 7 * 3600 * 1000;

function pad(n) { return String(n).padStart(2, '0'); }

function isoFromParts(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function nowVN(now) {
  const t = new Date((now ? now.getTime() : Date.now()) + VN_OFFSET_MS);
  return {
    iso: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`,
    hhmm: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`,
    stamp: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`,
  };
}

function todayVN(now) { return nowVN(now).iso; }

function toUTC(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDays(iso, n) {
  const t = new Date(toUTC(iso) + n * 86400000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function diffDays(fromIso, toIso) {
  return Math.round((toUTC(toIso) - toUTC(fromIso)) / 86400000);
}

/** 0 = Chủ nhật, 1 = Thứ Hai ... 6 = Thứ Bảy */
function weekday(iso) { return new Date(toUTC(iso)).getUTCDay(); }

const WD_NAMES = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
function weekdayName(iso) { return WD_NAMES[weekday(iso)]; }

function fmtVN(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function lastDayOfMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/** Đọc giá trị ngày từ Sheet: số serial của Google Sheets, dd/mm/yyyy,
 * d/m/yy, yyyy-mm-dd, dd-mm-yyyy, dd.mm.yyyy. Trả về ISO hoặc ''. */
function parseSheetDate(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' && isFinite(v)) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoFromParts(+m[1], +m[2], +m[3]) || '';
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return isoFromParts(y, +m[2], +m[1]) || '';
  }
  return '';
}

/** Đọc ngày giờ (cột Ngày cập nhật) để hiển thị. */
function parseSheetDateTime(v) {
  if (typeof v === 'number' && isFinite(v)) {
    const ms = Date.UTC(1899, 11, 30) + Math.round(v * 86400000);
    const t = new Date(ms);
    const d = `${pad(t.getUTCDate())}/${pad(t.getUTCMonth() + 1)}/${t.getUTCFullYear()}`;
    const frac = v - Math.floor(v);
    return frac > 0 ? `${d} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}` : d;
  }
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
  return s;
}

const WD_WORDS = [
  [/\b(chu nhat|cn)\b/, 0],
  [/\bthu (hai|2)\b/, 1],
  [/\bthu (ba|3)\b/, 2],
  [/\bthu (tu|4)\b/, 3],
  [/\bthu (nam|5)\b/, 4],
  [/\bthu (sau|6)\b/, 5],
  [/\bthu (bay|7)\b/, 6],
];

function mondayOf(iso) {
  const wd = weekday(iso);
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}

/** Lấy giờ trong cụm từ: "9h", "14h30", "14:30", "2 giờ chiều". */
function parseTime(f) {
  const m = f.match(/\b(\d{1,2})\s*(?:h|gio|:)\s*(\d{2})?\b/);
  if (!m) return '';
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  if (/\b(chieu|toi)\b/.test(f) && h < 12) h += 12;
  if (h > 23 || mi > 59) return '';
  return `${pad(h)}:${pad(mi)}`;
}

/**
 * Hiểu cụm từ thời gian tiếng Việt theo ngày hôm nay (giờ VN).
 * Trả về { iso, gio } hoặc null nếu không hiểu được.
 * settings: { cuoi_tuan_la, dau_thang_ngay }
 */
function parsePhrase(phrase, todayIso, settings) {
  const st = settings || {};
  const f = fold(phrase);
  if (!f) return null;
  const gio = parseTime(f);
  const [ty, tm] = todayIso.split('-').map(Number);
  const weekendWd = st.cuoi_tuan_la === 'Chủ nhật' ? 0 : 6;
  const nextWeek = /\b(tuan sau|tuan toi)\b/.test(f);
  let iso = null;
  let m;

  if ((m = f.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/))) {
    const d = +m[1];
    const mo = +m[2];
    let y = m[3] ? +m[3] : ty;
    if (y < 100) y += 2000;
    iso = isoFromParts(y, mo, d);
    if (iso && !m[3] && diffDays(todayIso, iso) < -60) iso = isoFromParts(y + 1, mo, d);
  } else if ((m = f.match(/\bngay (\d{1,2})\b/))) {
    const d = +m[1];
    iso = isoFromParts(ty, tm, d);
    if (!iso || diffDays(todayIso, iso) < 0) {
      const ny = tm === 12 ? ty + 1 : ty;
      const nm = tm === 12 ? 1 : tm + 1;
      iso = isoFromParts(ny, nm, d);
    }
  } else if ((m = f.match(/\b(\d{1,2}) (ngay|tuan) (nua|toi)\b/))) {
    iso = addDays(todayIso, +m[1] * (m[2] === 'tuan' ? 7 : 1));
  } else if (/\b(ngay kia|ngay mot)\b/.test(f)) {
    iso = addDays(todayIso, 2);
  } else if (/\b(ngay mai|mai)\b/.test(f)) {
    iso = addDays(todayIso, 1);
  } else if (/\bcuoi thang sau\b/.test(f)) {
    const ny = tm === 12 ? ty + 1 : ty;
    const nm = tm === 12 ? 1 : tm + 1;
    iso = isoFromParts(ny, nm, lastDayOfMonth(ny, nm));
  } else if (/\bcuoi thang\b/.test(f)) {
    iso = isoFromParts(ty, tm, lastDayOfMonth(ty, tm));
  } else if (/\bdau thang sau\b/.test(f) || /\bdau thang toi\b/.test(f)) {
    const ny = tm === 12 ? ty + 1 : ty;
    const nm = tm === 12 ? 1 : tm + 1;
    iso = isoFromParts(ny, nm, Math.min(28, Math.max(1, Number(st.dau_thang_ngay) || 5)));
  } else if (/\bgiua thang\b/.test(f)) {
    iso = isoFromParts(ty, tm, 15);
    if (diffDays(todayIso, iso) < 0) iso = isoFromParts(tm === 12 ? ty + 1 : ty, tm === 12 ? 1 : tm + 1, 15);
  } else if (/\b(cuoi tuan|trong tuan)\b/.test(f)) {
    const base = nextWeek ? addDays(mondayOf(todayIso), 7) : mondayOf(todayIso);
    iso = addDays(base, weekendWd === 0 ? 6 : 5);
    if (diffDays(todayIso, iso) < 0) iso = todayIso;
  } else {
    let wdTarget = null;
    for (const [re, wd] of WD_WORDS) {
      if (re.test(f)) { wdTarget = wd; break; }
    }
    if (wdTarget !== null) {
      if (nextWeek) {
        const mon = addDays(mondayOf(todayIso), 7);
        iso = addDays(mon, wdTarget === 0 ? 6 : wdTarget - 1);
      } else {
        const delta = (wdTarget - weekday(todayIso) + 7) % 7;
        iso = addDays(todayIso, delta);
      }
    } else if (/\b(dau tuan sau|tuan sau|tuan toi)\b/.test(f)) {
      iso = addDays(mondayOf(todayIso), 7);
    } else if (/\b(hom nay|sang nay|chieu nay|toi nay|trong ngay)\b/.test(f)) {
      iso = todayIso;
    }
  }
  if (!iso) return gio ? { iso: todayIso, gio } : null;
  return { iso, gio };
}

/** Tìm cụm từ thời gian trong một đoạn câu (dùng khi tách việc không có AI). */
const PHRASE_RE = /(sáng mai|chiều mai|tối mai|ngày mai|ngày kia|ngày mốt|hôm nay|chiều nay|sáng nay|tối nay|cuối tuần sau|cuối tuần|trong tuần|đầu tuần sau|tuần sau|tuần tới|cuối tháng sau|cuối tháng|đầu tháng sau|giữa tháng|(?:thứ\s*(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ nhật)(?:\s*tuần\s*(?:sau|tới))?|ngày\s*\d{1,2}(?:[/.-]\d{1,2}(?:[/.-]\d{2,4})?)?|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{1,2}\s*(?:ngày|tuần)\s*(?:nữa|tới)|\bmai\b)(\s*(?:lúc\s*)?\d{1,2}\s*(?:h|giờ|:)\s*\d{0,2}(?:\s*(?:sáng|chiều|tối))?)?/iu;

function findPhrase(text) {
  // \b trong JS không hiểu chữ có dấu, nên kiểm tra biên từ thủ công cho "mai".
  const m = PHRASE_RE.exec(text);
  if (!m) return null;
  const before = text.charAt(m.index - 1);
  if (before && /[\p{L}\p{N}]/u.test(before)) return null;
  // "Mai Thúy" là tên người, không phải "ngày mai".
  if (/^mai$/i.test(m[1]) && /^\s*Thúy/u.test(text.slice(m.index + m[0].length))) return null;
  return { text: m[0].trim(), index: m.index, length: m[0].length };
}

module.exports = {
  nowVN, todayVN, addDays, diffDays, weekday, weekdayName, fmtVN, isoFromParts,
  parseSheetDate, parseSheetDateTime, parsePhrase, findPhrase, mondayOf,
};
