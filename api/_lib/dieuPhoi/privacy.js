// Che dữ liệu nhạy cảm TRƯỚC khi lưu (và trước khi gửi chữ cho AI):
// số thẻ BHYT / mã BHXH, số tài khoản, số định danh dài, chẩn đoán,
// tên bệnh nhân. Trả về chữ đã che và danh sách loại đã phát hiện.

const DEPT_WORDS = new Set(['Nhi', 'Sản', 'Nội', 'Ngoại', 'YHCT', 'BHYT', 'BHXH', 'Cấp', 'Cứu', 'KCN', 'Việt', 'Pháp', 'Mãn', 'Tính']);

const RULES = [
  {
    kind: 'số thẻ BHYT',
    re: /\b[A-Z]{2}\s?\d\s?\d{2}\s?\d{10}\b/g,
    replace: () => '[đã che số thẻ]',
  },
  {
    kind: 'số thẻ BHYT/mã BHXH',
    re: /((?:số|mã)\s*thẻ(?:\s*BHYT)?|thẻ\s*BHYT|mã\s*(?:số\s*)?BHXH|mã\s*số\s*bảo\s*hiểm)(\s*[:：]?\s*)([A-Z]{0,2}[\d][\d\s.-]{5,20}\d)/giu,
    replace: (m, label, sep) => `${label}${sep}[đã che]`,
  },
  {
    kind: 'số tài khoản',
    re: /(số\s*tài\s*khoản|\bSTK\b|tài\s*khoản(?:\s*ngân\s*hàng)?|\bTK\b)(\s*[:：]?\s*(?:[A-Za-zÀ-ỹ]+\s*)?)(\d[\d\s.-]{4,22}\d)/giu,
    replace: (m, label, sep) => `${label}${sep}[đã che]`,
  },
  {
    kind: 'số định danh/tài khoản dài',
    re: /(?<![\d])\d[\d .-]{10,24}\d(?![\d])/g,
    test: (s) => s.replace(/\D/g, '').length >= 12,
    replace: () => '[đã che số]',
  },
  {
    kind: 'chẩn đoán',
    re: /(chẩn\s*đoán|\bDx\b|mã\s*ICD(?:-?10)?|\bICD(?:-?10)?\b)(\s*[:：]?\s*)([^,.;\n]+)/giu,
    replace: (m, label, sep) => `${label}${sep}[đã che]`,
  },
  {
    kind: 'tên bệnh nhân',
    re: /((?:bệnh\s*nhân|người\s*bệnh|(?<![\p{L}])BN|(?<![\p{L}])bn)\s+)(\p{Lu}\p{Ll}*(?:\s+\p{Lu}\p{Ll}*){0,4})/gu,
    test: (s, groups) => groups[1].trim().split(/\s+/).some((w) => !DEPT_WORDS.has(w)),
    replace: (m, label) => `${label}[đã che tên]`,
  },
];

function redact(input) {
  let text = String(input == null ? '' : input);
  const found = new Set();
  for (const rule of RULES) {
    text = text.replace(rule.re, (...args) => {
      const m = args[0];
      const groups = args.slice(1, -2);
      if (rule.test && !rule.test(m, groups)) return m;
      found.add(rule.kind);
      return rule.replace(m, ...groups);
    });
  }
  return { text, found: Array.from(found) };
}

/** Che tất cả trường chữ của một object, gom cảnh báo. */
function redactFields(obj, keys) {
  const found = new Set();
  const out = { ...obj };
  keys.forEach((k) => {
    if (typeof out[k] === 'string' && out[k]) {
      const r = redact(out[k]);
      out[k] = r.text;
      r.found.forEach((f) => found.add(f));
    }
  });
  return { obj: out, found: Array.from(found) };
}

module.exports = { redact, redactFields };
