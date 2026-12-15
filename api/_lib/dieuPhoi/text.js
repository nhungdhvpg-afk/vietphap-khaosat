// Tiện ích xử lý chữ tiếng Việt.

function nfc(s) {
  return String(s == null ? '' : s).normalize('NFC');
}

/** Bỏ dấu tiếng Việt, chuyển chữ thường — dùng để so khớp gần đúng. */
function fold(s) {
  return nfc(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tạo regex khớp nguyên từ/cụm từ (không khớp giữa chữ). */
function wordRe(word, caseSensitive, global) {
  const flags = (caseSensitive ? '' : 'i') + 'u' + (global ? 'g' : '');
  return new RegExp('(^|[^\\p{L}\\p{N}])(' + escapeRe(nfc(word)) + ')(?=$|[^\\p{L}\\p{N}])', flags);
}

/** Tên riêng viết hoa chữ đầu thì so khớp phân biệt hoa/thường
 * (tránh nhầm "Đồng" với "đồng" tiền, "Thanh" với "thanh toán"). */
function isProperName(word) {
  const first = nfc(word).trim().charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
}

function hasWord(text, word, caseSensitive) {
  if (!word || !String(word).trim()) return false;
  const cs = caseSensitive === undefined ? isProperName(word) : caseSensitive;
  return wordRe(String(word).trim(), cs).test(nfc(text));
}

/** Vị trí (index) xuất hiện đầu tiên của từ, -1 nếu không có. */
function wordIndex(text, word, caseSensitive) {
  if (!word || !String(word).trim()) return -1;
  const cs = caseSensitive === undefined ? isProperName(word) : caseSensitive;
  const m = wordRe(String(word).trim(), cs).exec(nfc(text));
  return m ? m.index + m[1].length : -1;
}

function splitList(s) {
  return nfc(s).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
}

function capitalizeFirst(s) {
  const t = nfc(s).trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/** Tách thành các "từ có nghĩa" (đã bỏ dấu, bỏ từ nối) để so sánh việc trùng. */
const STOP = new Set(('nhac goi hoi lai voi va cho cua cac chi anh em lam viec can de nay do the nhe a a nhe roi thi la '
  + 'mot hai ba nhung duoc khong co trong ngay mai hom nay tuan thang sau toi xem ve ben phai').split(' '));
function tokens(s) {
  return fold(s).split(/[^a-z0-9]+/).filter((w) => w && w.length > 1 && !STOP.has(w));
}

module.exports = { nfc, fold, escapeRe, wordRe, isProperName, hasWord, wordIndex, splitList, capitalizeFirst, tokens };
