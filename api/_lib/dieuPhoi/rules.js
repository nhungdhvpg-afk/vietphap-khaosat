// Quy tắc ưu tiên, hạn đề xuất, lý do xếp mức, Top 3, phát hiện việc trùng.
// Tất cả do code quyết định (không phó mặc cho AI) để kết quả ổn định.
const { hasWord, tokens, nfc } = require('./text');
const { addDays, diffDays, fmtVN, weekdayName } = require('./dates');
const { TAGS } = require('./defaults');

const KW = {
  legal: ['BHXH', 'BHYT', 'xuất toán', 'Sở Y tế', 'SYT', 'công văn', 'CV số', 'UBND', 'Sở KH&CN', 'Sở Khoa học', 'thanh tra', 'kiểm tra của Sở',
    'giấy phép', 'ĐKHN', 'đăng ký hành nghề', 'an toàn bức xạ', 'bức xạ', 'BAĐT', 'bệnh án điện tử', 'hạn nộp', 'giám định', 'quyết toán BHYT', 'hồ sơ sai'],
  stop: ['ngừng khám', 'hỏng', 'sập', 'lỗi HIS', 'HIS lỗi', 'không vào được', 'mất mạng', 'mất điện', 'không in được', 'treo máy'],
  money: ['lương', 'công nợ', 'đến hạn thanh toán', 'nợ NCC'],
  b2bMeeting: ['lịch hẹn khách', 'hẹn khách B2B', 'lịch khám đoàn', 'khám đoàn'],
  revenue: ['B2B', 'gói khám', 'KSK', 'khám sức khỏe', 'hợp đồng khám', 'báo giá', 'doanh nghiệp', 'KCN', 'khu công nghiệp', 'Hội Doanh nghiệp',
    'Sản', 'Nhi', 'YHCT', 'fanpage', 'Zalo OA', 'Google Maps', 'marketing', 'khách hàng mới', 'doanh thu'],
  slow: ['website', 'cẩm nang', 'mô tả công việc', 'cải tiến quy trình', 'đào tạo', 'làm dần'],
  quick: ['nhắc', 'gọi', 'nhắn', 'hỏi', 'ký', 'duyệt', 'chuyển tiếp', 'xác nhận', 'báo'],
};

function hasAny(text, list) {
  return list.some((k) => hasWord(text, k));
}

function textOf(t) {
  return nfc([t.mang, t.hien_trang, t.viec, t.can_chi, t.ghi_chu].filter(Boolean).join(' · '));
}

function intSetting(settings, key, dflt) {
  const n = parseInt(settings && settings[key], 10);
  return Number.isFinite(n) ? n : dflt;
}

/** Các cờ dùng để xếp hạng. */
function flagsOf(t, todayIso) {
  const text = textOf(t);
  const days = t.han ? diffDays(todayIso, t.han) : null;
  return {
    days,
    legal: t.tru_cot === '2. Uy tín – Pháp lý' || t.loai_doi_tuong === 'CQNN' || hasAny(text, KW.legal),
    stop: hasAny(text, KW.stop),
    money: t.loai_doi_tuong === 'Công nợ' || hasAny(text, KW.money),
    b2bMeeting: hasAny(text, KW.b2bMeeting),
    revenue: t.tru_cot === '3. Tăng trưởng' || hasAny(text, KW.revenue),
    blocking: t.trang_thai === 'Chờ chị' || Boolean(t.can_chi && String(t.can_chi).trim()),
    quick: Boolean(t.tags && t.tags.lam_nhanh),
    slow: hasAny(text, KW.slow),
  };
}

/** Mức theo quy tắc: Cao (hạn ≤ ngưỡng, pháp lý, ngừng khám, doanh thu, lương/công nợ, lịch B2B), TB (trong tuần), Thấp (làm dần). */
function ruleLevel(f, settings) {
  const nguong = intSetting(settings, 'nguong_cao_ngay', 3);
  // Lương/công nợ/lịch B2B: không được trễ => Cao khi chưa có hạn hoặc hạn trong 7 ngày.
  const moneySoon = (f.money || f.b2bMeeting) && (f.days === null || f.days <= 7);
  const hard = (f.days !== null && f.days <= nguong) || f.legal || f.stop || moneySoon;
  if (hard) return { level: 'Cao', hard: true };
  if (f.slow) return { level: 'Thấp', hard: false }; // "làm dần": website, cẩm nang, mô tả công việc...
  if (f.revenue) return { level: 'Cao', hard: false };
  if (f.days !== null && f.days <= 7) return { level: 'TB', hard: false };
  return { level: null, hard: false };
}

/** Mức hiển thị: lý do "cứng" luôn thắng; còn lại tôn trọng mức chị đã ghi. */
function displayLevel(t, f, settings) {
  const r = ruleLevel(f, settings);
  if (r.hard) return 'Cao';
  if (['Cao', 'TB', 'Thấp'].includes(t.uu_tien)) return t.uu_tien;
  return r.level || 'TB';
}

function dayText(days, iso) {
  if (days === null) return '';
  if (days < 0) return `Quá hạn ${-days} ngày (${fmtVN(iso)})`;
  if (days === 0) return 'Hạn hôm nay';
  if (days === 1) return `Hạn ngày mai (${fmtVN(iso)})`;
  return `Còn ${days} ngày (${weekdayName(iso)} ${fmtVN(iso)})`;
}

function reasonOf(t, f, level) {
  const parts = [];
  const d = dayText(f.days, t.han);
  if (d) parts.push(d);
  if (f.legal) parts.push('Pháp lý/BHYT/CQNN – không được trễ');
  if (f.stop) parts.push('Nguy cơ ngừng khám');
  if (f.money) parts.push('Lương/công nợ – không được trễ');
  if (f.b2bMeeting) parts.push('Lịch hẹn khách B2B');
  if (f.revenue && !f.slow) parts.push('Tác động doanh thu trực tiếp');
  if (f.blocking) parts.push('Đang chờ chị quyết định');
  if (f.quick) parts.push('Dưới 5 phút');
  if (f.slow && level === 'Thấp') parts.push('Việc làm dần');
  if (!parts.length) parts.push(level === 'Thấp' ? 'Không gấp, chưa có hạn' : 'Việc nội bộ trong tuần');
  return `${level}: ${parts.join(' · ')}`;
}

/** Nhóm (1 = khẩn nhất). */
function groupOf(f) {
  if (f.days !== null && f.days <= 1) return 1;
  if (f.legal || f.stop) return 2;
  if (f.revenue && !f.slow) return 3;
  if (f.blocking) return 4;
  if (f.quick) return 5;
  return 6;
}

const GROUP_NAMES = {
  1: 'Quá hạn / hạn hôm nay, ngày mai',
  2: 'Pháp lý – BHYT – nguy cơ ngừng khám',
  3: 'Doanh thu (B2B, gói khám, Sản/Nhi/YHCT)',
  4: 'Đang chờ chị duyệt',
  5: 'Làm nhanh (dưới 5 phút)',
  6: 'Còn lại',
};

const LEVEL_RANK = { Cao: 0, TB: 1, 'Thấp': 2 };

/** Gắn thông tin xếp hạng cho một việc (không sửa dữ liệu gốc). */
function annotate(t, todayIso, settings) {
  const f = flagsOf(t, todayIso);
  const level = displayLevel(t, f, settings);
  return {
    ...t,
    _muc: level,
    _ly_do: reasonOf(t, f, level),
    _nhom: groupOf(f),
    _so_ngay: f.days,
    _co: f,
  };
}

function compare(a, b) {
  if (a._nhom !== b._nhom) return a._nhom - b._nhom;
  const ah = a.han || '9999-99-99';
  const bh = b.han || '9999-99-99';
  if (ah !== bh) return ah < bh ? -1 : 1;
  if (a._muc !== b._muc) return LEVEL_RANK[a._muc] - LEVEL_RANK[b._muc];
  return String(a.ma).localeCompare(String(b.ma), 'vi', { numeric: true });
}

function sortTasks(list, todayIso, settings) {
  return list.map((t) => annotate(t, todayIso, settings)).sort(compare);
}

function isOpen(t) { return t.trang_thai !== 'Xong'; }

/**
 * Top 3 hôm nay: lấy theo thứ tự ưu tiên, bỏ việc "Chờ bên ngoài"/"Định kỳ";
 * cố gắng có ít nhất 1 việc Tăng trưởng. Nếu chị đã tự chọn hôm nay thì dùng lựa chọn đó.
 */
function top3(sortedOpen, todayIso, chosenSetting) {
  const candidates = sortedOpen.filter((t) => isOpen(t) && t.trang_thai !== 'Chờ bên ngoài' && t.trang_thai !== 'Định kỳ');
  const chosen = parseChosen(chosenSetting, todayIso);
  if (chosen) {
    const picked = chosen.map((ma) => candidates.find((t) => t.ma === ma)).filter(Boolean);
    if (picked.length) {
      const rest = candidates.filter((t) => !picked.includes(t)).slice(0, Math.max(0, 3 - picked.length));
      return { list: picked.concat(rest).slice(0, 3), tu_chon: true };
    }
  }
  const list = candidates.slice(0, 3);
  const isGrowth = (t) => t.tru_cot === '3. Tăng trưởng';
  if (list.length === 3 && !list.some(isGrowth)) {
    const g = candidates.find(isGrowth);
    if (g) list[2] = g;
  }
  return { list, tu_chon: false };
}

function parseChosen(v, todayIso) {
  const s = String(v || '');
  const [d, codes] = s.split('|');
  if (!codes || d !== fmtVN(todayIso)) return null;
  return codes.split(',').map((x) => x.trim()).filter(Boolean);
}

/** Hạn đề xuất khi chị không nói hạn. Trả về { han, tags } */
function suggestDeadline(level, loai, todayIso, settings) {
  const hoursToDays = (h) => Math.max(1, Math.ceil(h / 24));
  if (loai === 'CQNN') {
    return { han: addDays(todayIso, hoursToDays(intSetting(settings, 'han_cqnn_gio', 24))), tags: { han_de_xuat: true, can_xac_nhan_cv: true } };
  }
  if (loai === 'Khách hàng/Đối tác' || loai === 'Công nợ') {
    return { han: addDays(todayIso, hoursToDays(intSetting(settings, 'han_doi_tac_gio', 24))), tags: { han_de_xuat: true } };
  }
  if (level === 'Cao') return { han: addDays(todayIso, intSetting(settings, 'han_noi_bo_cao_ngay', 3)), tags: { han_de_xuat: true } };
  if (level === 'TB') return { han: addDays(todayIso, intSetting(settings, 'han_noi_bo_tb_ngay', 7)), tags: { han_de_xuat: true } };
  return { han: '', tags: {} };
}

/** Tìm việc đang mở có nội dung gần giống. */
function findDuplicate(draft, openTasks) {
  const a = new Set(tokens(`${draft.viec} ${draft.mang || ''}`));
  if (a.size < 2) return null;
  let best = null;
  openTasks.forEach((t) => {
    if (!isOpen(t)) return;
    const b = new Set(tokens(`${t.viec} ${t.mang || ''}`));
    if (!b.size) return;
    let inter = 0;
    a.forEach((w) => { if (b.has(w)) inter += 1; });
    let score = inter / Math.min(a.size, b.size);
    if (draft.nguoi && t.nguoi && draft.nguoi === t.nguoi) score += 0.1;
    if (inter >= 2 && score >= 0.6 && (!best || score > best.diem)) {
      best = { ma: t.ma, viec: t.viec, nguoi: t.nguoi, trang_thai: t.trang_thai, han: t.han, diem: Math.round(Math.min(1, score) * 100) / 100 };
    }
  });
  return best;
}

// ---- Nhãn trong cột Ghi chú ----
function parseNote(m) {
  let note = nfc(m || '');
  const tags = {};
  Object.entries(TAGS).forEach(([k, label]) => {
    if (note.includes(label)) {
      tags[k] = true;
      note = note.split(label).join('');
    }
  });
  let gio = '';
  note = note.replace(/\[Giờ (\d{2}:\d{2})\]/, (x, g) => { gio = g; return ''; });
  return { tags, gio, note: note.replace(/\s{2,}/g, ' ').trim() };
}

function buildNote(tags, gio, note) {
  const parts = [];
  Object.entries(TAGS).forEach(([k, label]) => { if (tags && tags[k]) parts.push(label); });
  if (gio) parts.push(`[Giờ ${gio}]`);
  if (note && String(note).trim()) parts.push(String(note).trim());
  return parts.join(' ');
}

module.exports = {
  KW, hasAny, flagsOf, ruleLevel, displayLevel, reasonOf, annotate, sortTasks, top3, isOpen,
  suggestDeadline, findDuplicate, parseNote, buildNote, GROUP_NAMES, groupOf,
};
