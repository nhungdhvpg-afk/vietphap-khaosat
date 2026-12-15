// Dựng từ điển riêng (đọc từ tab App_TuDien) thành cấu trúc dễ tra cứu,
// và nhận diện người được nhắc tới trong một đoạn câu.
const { hasWord, wordIndex, splitList, nfc } = require('./text');

function buildDict(rows) {
  const people = [];
  const ambiguous = new Map(); // "Hùng" -> [{ ten, tu_khoa[] }]
  const terms = [];
  (rows || []).forEach((r) => {
    const loai = nfc(r.loai).trim();
    const ten = nfc(r.ten).trim();
    if (!ten) return;
    if (loai === 'Người nội bộ' || loai === 'Người ngoài') {
      const aliases = [ten, ...splitList(r.tu_khoa)];
      // "BS Mai Thúy" -> thêm "Mai Thúy"; "Anh Đạt" -> thêm "Đạt"
      const bare = ten.replace(/^(BS|Bác sĩ|DS|Dược sĩ|Anh|Chị|Em|Cô|Chú)\s+/iu, '').replace(/\s*\(.*\)\s*$/, '').trim();
      if (bare && bare !== ten) aliases.push(bare);
      people.push({ ten, vai_tro: nfc(r.y_nghia).trim(), ngoai: loai === 'Người ngoài', aliases: Array.from(new Set(aliases)) });
    } else if (loai === 'Tên dễ nhầm') {
      if (!ambiguous.has(ten)) ambiguous.set(ten, []);
      ambiguous.get(ten).push({ ten: nfc(r.y_nghia).trim(), tu_khoa: splitList(r.tu_khoa) });
    } else {
      terms.push({ loai, ten, y_nghia: nfc(r.y_nghia).trim() });
    }
  });
  // Tên gọi tắt dễ nhầm không được dùng làm cách gọi của riêng một người.
  people.forEach((p) => { p.aliases = p.aliases.filter((a) => !ambiguous.has(a)); });
  return { people, ambiguous, terms };
}

function findPerson(dict, ten) {
  if (!ten) return null;
  const t = nfc(ten).trim();
  return dict.people.find((p) => p.ten === t)
    || dict.people.find((p) => p.aliases.some((a) => a.toLowerCase() === t.toLowerCase()))
    || null;
}

const ASSIGN_BEFORE = /(nhắc|giao|bảo|nhờ|để|cho|yêu cầu|đề nghị|phân công|đôn đốc|kêu)\s+(?:anh|chị|em|cô|chú|bác sĩ|BS|bs|DS|dược sĩ|bạn)?\s*$/iu;

/**
 * Liệt kê người được nhắc tới trong đoạn câu.
 * Trả về [{ ten, person|null, index, giao_viec: bool, mo_ho: null|{ ten, lua_chon[] } }]
 */
function mentions(dict, segment) {
  const text = nfc(segment);
  const out = [];
  const taken = []; // [start, end) đã thuộc về một tên dài hơn

  // 1) Người có tên/cách gọi rõ ràng (ưu tiên tên dài trước)
  const aliasList = [];
  dict.people.forEach((p) => p.aliases.forEach((a) => aliasList.push({ a, p })));
  aliasList.sort((x, y) => y.a.length - x.a.length);
  aliasList.forEach(({ a, p }) => {
    const idx = wordIndex(text, a);
    if (idx < 0) return;
    if (taken.some(([s, e]) => idx < e && idx + a.length > s)) return;
    taken.push([idx, idx + a.length]);
    if (out.some((m) => m.person === p)) return;
    out.push({ ten: p.ten, person: p, index: idx, giao_viec: ASSIGN_BEFORE.test(text.slice(0, idx)), mo_ho: null });
  });

  // 2) Tên dễ nhầm
  dict.ambiguous.forEach((options, key) => {
    const idx = wordIndex(text, key);
    if (idx < 0) return;
    if (taken.some(([s, e]) => idx >= s && idx < e)) return; // nằm trong tên đầy đủ, vd "Hùng Dược"
    const matched = options.filter((o) => {
      const person = findPerson(dict, o.ten);
      const fullNames = [o.ten, ...(person ? person.aliases : [])].filter((n) => n !== key);
      return fullNames.some((n) => hasWord(text, n)) || o.tu_khoa.some((k) => hasWord(text, k, false));
    });
    const giao = ASSIGN_BEFORE.test(text.slice(0, idx));
    if (matched.length === 1) {
      const person = findPerson(dict, matched[0].ten);
      out.push({ ten: matched[0].ten, person, index: idx, giao_viec: giao, mo_ho: null, tu_ten_tat: key });
    } else {
      out.push({
        ten: key,
        person: null,
        index: idx,
        giao_viec: giao,
        mo_ho: {
          ten: key,
          vai_tro: giao ? 'nguoi_phu_trach' : 'lien_quan',
          lua_chon: options.map((o) => {
            const person = findPerson(dict, o.ten);
            return { ten: o.ten, mo_ta: person && person.vai_tro ? person.vai_tro : o.tu_khoa.join(', ') };
          }),
        },
      });
    }
  });
  out.sort((a, b) => a.index - b.index);
  return out;
}

module.exports = { buildDict, findPerson, mentions };
