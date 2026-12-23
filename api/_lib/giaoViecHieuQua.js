// Tính các chỉ số màn hình "Hiệu quả" của module Giao việc. Hàm thuần (không
// đụng CSDL) để dễ kiểm tra. Mọi mốc ngày tính theo giờ Việt Nam.
const DAY = 24 * 60 * 60 * 1000;
const STALE_DAYS = 3;

/** Ngày YYYY-MM-DD theo giờ Việt Nam (UTC+7, không có giờ mùa hè). */
function vnDate(t) {
  return new Date(new Date(t).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 00:00 giờ VN của ngày đầu kỳ (kỳ gồm cả hôm nay). */
function periodStart(days, now = Date.now()) {
  return new Date(Date.parse(vnDate(now) + 'T00:00:00+07:00') - (days - 1) * DAY);
}

function median(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * tasks: mọi việc (cả đã xóa). helpEvents: mọi lần bật "Cần hỗ trợ"
 * ({task_id, at}). events: sự kiện trong kỳ ({task_id, actor, at}).
 */
function tinhHieuQua({ staff, tasks, helpEvents, events, days, now = Date.now() }) {
  const today = vnDate(now);
  const from = periodStart(days, now).getTime();
  const inPeriod = (t) => !!t && new Date(t).getTime() >= from;

  const firstHelp = new Map();
  for (const e of helpEvents) {
    const cur = firstHelp.get(e.task_id);
    if (!cur || new Date(e.at) < new Date(cur)) firstHelp.set(e.task_id, e.at);
  }

  return staff.filter((s) => s.role === 'staff').map((s) => {
    const all = tasks.filter((t) => t.owner === s.id);
    const mine = all.filter((t) => !t.deleted);
    const own = events.filter((e) => e.actor === s.id);

    // Đúng hạn: việc có hạn đã xong trong kỳ + việc đang quá hạn (dù hạn từ
    // trước kỳ, để việc trễ lâu không "biến mất" khỏi chỉ số).
    const judged = mine.filter((t) => t.deadline && (t.status === 'done' ? inPeriod(t.completed) : t.deadline < today));
    const onTime = judged.filter((t) => t.status === 'done' && vnDate(t.completed) <= t.deadline);
    const late = judged.filter((t) => !onTime.includes(t));

    const startHours = mine.filter((t) => inPeriod(t.started))
      .map((t) => (new Date(t.started) - new Date(t.created)) / 3600000);

    const flagged = mine.filter((t) => t.deadline && inPeriod(firstHelp.get(t.id)));

    const recent = new Set(own.filter((e) => now - new Date(e.at) <= STALE_DAYS * DAY).map((e) => e.task_id));
    const open = mine.filter((t) => t.status !== 'done');

    return {
      id: s.id,
      onTime: onTime.length,
      judged: judged.length,
      startHours: median(startHours),
      helpEarly: flagged.filter((t) => vnDate(firstHelp.get(t.id)) < t.deadline).length,
      helpTotal: flagged.length,
      lateSilent: late.filter((t) => !firstHelp.has(t.id)).length,
      updateDays: new Set(own.map((e) => vnDate(e.at))).size,
      stale: open.filter((t) => now - new Date(t.created) > STALE_DAYS * DAY && !recent.has(t.id)).length,
      open: open.length,
      selfAssigned: mine.filter((t) => t.self_assigned && inPeriod(t.created)).length,
      created: mine.filter((t) => inPeriod(t.created)).length,
      deleted: all.filter((t) => t.deleted && inPeriod(t.deleted_at)).length,
    };
  });
}

module.exports = { tinhHieuQua, periodStart, vnDate };
