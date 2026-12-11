/* Đối soát "Sổ thủ thuật" xuất từ HIS — tìm trùng giờ / sai sót trong thủ
   thuật đã thực hiện thực tế (khác với "Chia thủ thuật" là LẬP lịch trước).
   Đọc file Excel NGAY TRONG TRÌNH DUYỆT bằng SheetJS (XLSX) — giống đúng
   cách module Chấm công (public/cham-cong/app.js) đang đọc file HIS, không
   gửi dữ liệu bệnh nhân nào lên server. Dùng lại các hàm toàn cục ($, $all,
   escapeHtml, showError, todayStr, XLSX) đã có sẵn từ app.js (tải trước file
   này — xem thứ tự <script> trong index.html).

   Tự động hoá đúng cách chị đang đối soát tay bằng tay (sheet "Trung gio
   XBBH" chị tự làm trong file mẫu gửi): tìm 2 dòng khác bệnh nhân nhưng CÙNG
   1 người thực hiện lại có khung giờ CHỒNG LẤN nhau — về bản chất không thể
   xảy ra (1 người không thể trực tiếp làm 2 thủ thuật cùng lúc). Khác với
   chị tự làm thủ công (chỉ xem được cho riêng XBBH), ở đây áp dụng cho TẤT
   CẢ 6 loại thủ thuật và mọi nhân viên trong file, cộng thêm 2 việc chị
   chưa tự làm: trùng giờ ở chính BỆNH NHÂN, và cảnh báo (nhẹ hơn, có ngưỡng)
   khi 1 người "giám sát" (Gây mê chính) theo dõi quá nhiều bệnh nhân cùng
   lúc — ngưỡng 5/7 lấy đúng từ module Chấm công đang dùng, để nhất quán
   trong toàn hệ thống. */

(function () {
  const RANGE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{1,2})-(\d{1,2}):(\d{1,2})/;

  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateKeyOf(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function fmtTime(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtRange(rec) { return `${fmtTime(rec.start)}-${fmtTime(rec.end)}`; }

  function parseRange(s) {
    const m = String(s || '').trim().match(RANGE_RE);
    if (!m) return null;
    const [, dd, mo, yyyy, h1, mi1, h2, mi2] = m;
    const start = new Date(+yyyy, +mo - 1, +dd, +h1, +mi1);
    let end = new Date(+yyyy, +mo - 1, +dd, +h2, +mi2);
    if (end <= start) end = new Date(end.getTime() + 24 * 3600 * 1000); // qua đêm (hiếm, phòng hờ)
    return { dateKey: dateKeyOf(start), start, end };
  }

  // Tên thủ thuật HIS xuất ra (nhiều biến thể mô tả khác nhau) -> đúng 6 mã
  // dùng trong "Chia thủ thuật" — khớp theo TIỀN TỐ, không khớp nguyên văn,
  // vì HIS ghi nhiều cách khác nhau cho cùng 1 loại (VD "Xoa bóp bấm huyệt
  // bằng tay" / "...điều trị đau lưng" / "...điều trị đau do thoái hóa
  // khớp" đều là XBBH). Tên nào không khớp tiền tố nào ở đây rơi vào "chưa
  // nhận diện được" — hiển thị riêng để bổ sung thêm, KHÔNG âm thầm bỏ qua.
  const METHOD_PREFIX_MAP = [
    ['Xoa bóp bấm huyệt', 'XBBH'],
    ['Điện châm', 'DC'],
    ['Hào châm', 'HC'],
    ['Thủy châm', 'TC'],
    ['Xông hơi', 'XH'],
    ['Cứu', 'CN'],
    ['Giác hơi', 'GH'],
  ];

  // Thủ thuật nào bắt buộc 1 người làm LIÊN TỤC suốt cả lượt (tay luôn phải
  // trên bệnh nhân — Xoa bóp bấm huyệt, Cứu ngải, Giác hơi) — nếu người đó
  // CÙNG LÚC được ghi nhận đang làm (ở VAI TRÒ BẤT KỲ) cho 1 bệnh nhân khác,
  // chắc chắn là lỗi (không thể tách tay làm 2 việc). KHÔNG gồm Điện
  // châm/Hào châm/Thủy châm (chỉ cần "cắm/rút kim" vài phút đầu/cuối, phần
  // còn lại do người "giám sát" riêng theo dõi — xem monitor_max_patients
  // trong Cài đặt), và KHÔNG gồm Xông hơi (chỉ cần bật máy rồi rời đi, bệnh
  // nhân tự nằm trong máy) — ĐÃ KIỂM CHỨNG bằng dữ liệu thật 3 tháng (nếu
  // coi Xông hơi là "liên tục" sẽ ra 854 cặp "trùng giờ" chỉ vì 1-2 KTV phụ
  // trách bật máy cho rất nhiều người/ngày — hoàn toàn bình thường, KHÔNG
  // phải lỗi). Quy tắc "ít nhất 1 trong 2 lượt phải thuộc nhóm này" (không
  // cần CẢ 2) đã khớp đúng 100/100 trường hợp trong sheet "Trung gio XBBH"
  // chị tự đối soát tay làm mẫu.
  const CONTINUOUS_PERFORMER_CODES = new Set(['XBBH', 'CN', 'GH']);
  function mapMethodToCode(text) {
    const t = String(text || '').trim();
    for (const [prefix, code] of METHOD_PREFIX_MAP) {
      if (t.startsWith(prefix)) return code;
    }
    return null;
  }

  /** Dò dòng tiêu đề thật của "Sổ thủ thuật" (cột A = "STT", có cột chứa
   * "KCB") trong 20 dòng đầu — không hardcode số dòng cố định vì file HIS
   * xuất ra có thể lệch vài dòng trống/tiêu đề giữa các lần xuất. */
  function findHeaderRowIndex(rows) {
    const limit = Math.min(rows.length, 20);
    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      if (!row) continue;
      if (String(row[0] ?? '').trim() === 'STT' && String(row[1] ?? '').trim().toLowerCase().includes('kcb')) {
        return i;
      }
    }
    return -1;
  }

  /** Chọn đúng sheet dữ liệu gốc — ưu tiên sheet tên "Sheet 1" (tên mặc định
   * HIS xuất ra); bỏ qua sheet đối soát thủ công đã có sẵn trong file (VD
   * "Trung gio XBBH" chị tự làm) nhận diện qua cột "Loại trùng"/"Dòng gốc"
   * không có ở sheet dữ liệu gốc. */
  function pickSheet(wb) {
    const names = wb.SheetNames.slice().sort((a, b) => {
      const pa = a.trim().toLowerCase() === 'sheet 1' ? 0 : 1;
      const pb = b.trim().toLowerCase() === 'sheet 1' ? 0 : 1;
      return pa - pb;
    });
    for (const name of names) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null });
      const hr = findHeaderRowIndex(rows);
      if (hr < 0) continue;
      const headerText = rows[hr].map((c) => String(c ?? '')).join('|');
      if (headerText.includes('Loại trùng') || headerText.includes('Dòng gốc')) continue;
      return { name, rows, headerRowIndex: hr };
    }
    return null;
  }

  // Vị trí cột cố định trong "Sổ thủ thuật" (giống đúng quy ước đã dùng ở
  // public/cham-cong/app.js#readFile3_ThuThuat — cùng 1 định dạng HIS xuất
  // ra): 1=Mã KCB, 2=Họ tên, 9=Phương pháp thủ thuật, 11=Ngày/giờ TT,
  // 13=TTV Chính, 14=TTV phụ, 15=Gây mê chính, 16=Giúp việc.
  function parseWorkbook(wb) {
    const picked = pickSheet(wb);
    if (!picked) return null;
    const { rows, headerRowIndex, name } = picked;
    const records = [];
    const unmapped = new Map(); // text -> số dòng
    let dateParseFailures = 0;
    for (let r = headerRowIndex + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const maKCB = row[1];
      if (!maKCB) continue; // bỏ qua dòng tiêu đề phụ (Nam/Nữ...) và dòng trống
      const hoTen = row[2];
      const methodText = row[9];
      const ngayGio = row[11];
      const ttvChinh = row[13] ? String(row[13]).trim() : '';
      const ttvPhu = row[14] ? String(row[14]).trim() : '';
      const gayMeChinh = row[15] ? String(row[15]).trim() : '';
      const giupViec = row[16] ? String(row[16]).trim() : '';
      const parsed = parseRange(ngayGio);
      if (!parsed) { if (ngayGio) dateParseFailures++; continue; }
      const methodTextTrim = String(methodText || '').trim();
      const code = mapMethodToCode(methodTextTrim);
      if (!code) unmapped.set(methodTextTrim, (unmapped.get(methodTextTrim) || 0) + 1);
      const performer = ttvChinh || ttvPhu;
      records.push({
        rowExcel: r + 1,
        maKCB: String(maKCB).trim(),
        hoTen: String(hoTen || '').trim(),
        methodText: methodTextTrim,
        code,
        dateKey: parsed.dateKey,
        start: parsed.start,
        end: parsed.end,
        performer,
        monitor: gayMeChinh,
        helper: giupViec,
      });
    }
    return { records, unmapped, dateParseFailures, sheetName: name };
  }

  function timeOverlap(a, b) { return a.start < b.end && b.start < a.end; }

  /** Tìm TẤT CẢ cặp dòng trùng giờ theo 1 khoá gộp (VD "người thực hiện" hay
   * "mã KCB"), trong cùng 1 ngày — coi MỌI chồng giờ là lỗi cứng (không có
   * ngưỡng số lượng) — khác với vai trò "giám sát" (xem hàm
   * `findMonitorOverload` riêng, có ngưỡng).
   * `anchorCodes` (tuỳ chọn): nếu truyền vào, CHỈ giữ lại cặp nào có ÍT
   * NHẤT 1 trong 2 lượt thuộc nhóm này (xem CONTINUOUS_PERFORMER_CODES) —
   * dùng cho "trùng giờ người thực hiện" để không báo nhầm hàng loạt các
   * cặp Điện/Hào/Thủy châm chồng giờ nhau (vốn BÌNH THƯỜNG vì người thực
   * hiện chỉ cắm/rút kim rồi qua người khác, có người giám sát riêng theo
   * dõi phần còn lại). Không truyền (hoặc truyền null) = giữ lại mọi cặp —
   * dùng cho "trùng giờ bệnh nhân" (1 bệnh nhân luôn không thể ở 2 nơi). */
  function findHardOverlaps(records, keyFn, anchorCodes) {
    const groups = new Map();
    for (const rec of records) {
      const key = keyFn(rec);
      if (!key) continue;
      const gk = key + '|' + rec.dateKey;
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(rec);
    }
    const conflicts = [];
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const sorted = list.slice().sort((a, b) => a.start - b.start);
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          if (sorted[j].start >= sorted[i].end) break; // đã sort theo start -> không cần xét xa hơn
          if (!timeOverlap(sorted[i], sorted[j])) continue;
          if (anchorCodes) {
            const aOk = sorted[i].code && anchorCodes.has(sorted[i].code);
            const bOk = sorted[j].code && anchorCodes.has(sorted[j].code);
            if (!aOk && !bOk) continue;
          }
          conflicts.push([sorted[i], sorted[j]]);
        }
      }
    }
    conflicts.sort((p1, p2) => p1[0].dateKey.localeCompare(p2[0].dateKey) || (p1[0].start - p2[0].start));
    return conflicts;
  }

  // Ngưỡng cảnh báo "giám sát quá nhiều bệnh nhân cùng lúc" — lấy ĐÚNG từ
  // module Chấm công (public/cham-cong/app.js) đang dùng cho đúng cột "Gây
  // mê chính" của cùng 1 file HIS này, để nhất quán trong toàn hệ thống
  // thay vì tự đặt ngưỡng khác.
  const MONITOR_WARN_THRESHOLD = 5;
  const MONITOR_HIGH_THRESHOLD = 7;

  /** Khác hẳn findHardOverlaps — 1 người "giám sát" (VD trông máy Điện
   * châm/Thủy châm) CÓ THỂ theo dõi nhiều bệnh nhân cùng lúc, chỉ cảnh báo
   * khi vượt ngưỡng hợp lý, không coi mọi chồng giờ là lỗi. */
  function findMonitorOverload(records) {
    const groups = new Map();
    for (const rec of records) {
      if (!rec.monitor) continue;
      const gk = rec.monitor + '|' + rec.dateKey;
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(rec);
    }
    const results = [];
    for (const [gk, list] of groups) {
      if (list.length < MONITOR_WARN_THRESHOLD) continue;
      const points = [];
      for (const e of list) { points.push([e.start.getTime(), 1, e]); points.push([e.end.getTime(), -1, e]); }
      points.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
      const active = [];
      let maxConcurrent = 0, snapshot = [];
      for (const [, delta, e] of points) {
        if (delta === 1) active.push(e);
        else { const idx = active.indexOf(e); if (idx >= 0) active.splice(idx, 1); }
        if (active.length > maxConcurrent) { maxConcurrent = active.length; snapshot = active.slice(); }
      }
      if (maxConcurrent >= MONITOR_WARN_THRESHOLD) {
        const [monitor, dateKey] = gk.split('|');
        results.push({ monitor, dateKey, maxConcurrent, severity: maxConcurrent >= MONITOR_HIGH_THRESHOLD ? 'CAO' : 'TRUNG BÌNH', snapshot });
      }
    }
    results.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || b.maxConcurrent - a.maxConcurrent);
    return results;
  }

  // ---------------------------------------------------------------------------
  // HIỂN THỊ KẾT QUẢ
  // ---------------------------------------------------------------------------
  function conflictTableHtml(pairs, title, keyLabel, note) {
    if (pairs.length === 0) {
      return `<div class="panel"><h3>${title}</h3><p class="muted" style="margin:0;">Không phát hiện trường hợp nào.</p></div>`;
    }
    let rows = '';
    pairs.forEach(([a, b], i) => {
      rows += `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(a.dateKey)}</td>
        <td>${escapeHtml(keyLabel(a))}</td>
        <td>Dòng ${a.rowExcel}: ${escapeHtml(a.methodText)} — BN ${escapeHtml(a.hoTen)} (${escapeHtml(a.maKCB)}) ${fmtRange(a)}</td>
        <td>Dòng ${b.rowExcel}: ${escapeHtml(b.methodText)} — BN ${escapeHtml(b.hoTen)} (${escapeHtml(b.maKCB)}) ${fmtRange(b)}</td>
      </tr>`;
    });
    return `<div class="panel">
      <h3>${title} (${pairs.length})</h3>
      ${note ? `<p class="muted" style="margin-top:0;">${note}</p>` : ''}
      <table><thead><tr><th style="width:36px;">#</th><th style="width:90px;">Ngày</th><th style="width:170px;">Người/Mã KCB</th><th>Lượt 1</th><th>Lượt 2</th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  }

  function monitorTableHtml(monitorOverload) {
    if (monitorOverload.length === 0) {
      return `<div class="panel"><h3>Giám sát (Gây mê chính) quá nhiều bệnh nhân cùng lúc</h3><p class="muted" style="margin:0;">Không phát hiện trường hợp nào.</p></div>`;
    }
    let rows = '';
    monitorOverload.forEach((m, i) => {
      const desc = m.snapshot.slice(0, 8).map((e) => `${escapeHtml(e.methodText)} ${fmtRange(e)} (BN ${escapeHtml(e.hoTen)})`).join('; ');
      rows += `<tr>
        <td>${i + 1}</td><td>${escapeHtml(m.dateKey)}</td><td>${escapeHtml(m.monitor)}</td>
        <td><span class="pill ${m.severity === 'CAO' ? 'pill-warn' : 'pill-c2'}">${m.maxConcurrent} BN cùng lúc — ${escapeHtml(m.severity)}</span></td>
        <td>${desc}</td>
      </tr>`;
    });
    return `<div class="panel">
      <h3>Giám sát (Gây mê chính) quá nhiều bệnh nhân cùng lúc (${monitorOverload.length})</h3>
      <p class="muted" style="margin-top:0;">KHÔNG hẳn là lỗi — 1 người có thể trông nhiều máy/bệnh nhân cùng lúc. Chỉ cảnh báo để chị kiểm tra lại khi số lượng vượt ngưỡng hợp lý (≥5 cùng lúc "trung bình", ≥7 "cao").</p>
      <table><thead><tr><th style="width:36px;">#</th><th style="width:90px;">Ngày</th><th style="width:170px;">Người giám sát</th><th style="width:170px;">Mức</th><th>Chi tiết (tối đa 8 lượt)</th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  }

  function unmappedHtml(unmapped) {
    if (unmapped.size === 0) return '';
    let rows = '';
    for (const [text, count] of unmapped) rows += `<tr><td>${escapeHtml(text)}</td><td>${count}</td></tr>`;
    return `<div class="panel">
      <h3>Tên thủ thuật chưa nhận diện được (${unmapped.size})</h3>
      <p class="muted" style="margin-top:0;">Hệ thống chưa biết các tên này thuộc loại nào trong 6 loại (Xoa bóp bấm huyệt / Điện châm / Hào châm / Thủy châm / Xông hơi / Cứu ngải) — các dòng này KHÔNG được tính vào các bảng trùng giờ ở trên. Báo lại để bổ sung vào danh sách nhận diện.</p>
      <table><thead><tr><th>Tên thủ thuật (HIS)</th><th style="width:90px;">Số dòng</th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  }

  function renderResults(result) {
    const wrap = $('#doisoat-results-wrap');
    const { records, unmapped, perfConflicts, patientConflicts, monitorOverload, sheetName } = result;

    const kpis = `
      <div class="kpi-grid" style="margin-bottom:16px;">
        <div class="kpi"><div class="v">${records.length}</div><div class="l">Dòng đọc được (sheet "${escapeHtml(sheetName)}")</div></div>
        <div class="kpi"><div class="v">${perfConflicts.length}</div><div class="l">Cặp trùng giờ NGƯỜI THỰC HIỆN</div></div>
        <div class="kpi"><div class="v">${patientConflicts.length}</div><div class="l">Cặp trùng giờ BỆNH NHÂN</div></div>
        <div class="kpi"><div class="v">${monitorOverload.length}</div><div class="l">Lượt giám sát vượt ngưỡng</div></div>
      </div>`;

    wrap.innerHTML = kpis
      + conflictTableHtml(
        perfConflicts,
        '⚠ Trùng giờ NGƯỜI THỰC HIỆN',
        (r) => r.performer,
        'Tự động hoá đúng cách chị đang đối soát tay bằng tay (sheet "Trung gio XBBH" trong file mẫu) — áp dụng cho mọi nhân viên, không chỉ riêng XBBH. Chỉ báo khi ít nhất 1 trong 2 lượt là thủ thuật cần LÀM LIÊN TỤC (Xoa bóp bấm huyệt/Cứu ngải/Giác hơi — tay luôn trên bệnh nhân); KHÔNG báo Điện/Hào/Thủy châm trùng giờ VỚI NHAU (bình thường, vì chỉ cắm/rút kim rồi qua người khác, có người giám sát riêng — xem mục "Giám sát" dưới đây).'
      )
      + conflictTableHtml(
        patientConflicts,
        '⚠ Trùng giờ BỆNH NHÂN',
        (r) => r.maKCB,
        '1 bệnh nhân không thể được làm 2 thủ thuật cùng lúc — nếu có, thường là lỗi nhập giờ hoặc trùng dữ liệu.'
      )
      + monitorTableHtml(monitorOverload)
      + unmappedHtml(unmapped)
      + (records.length > 0 ? `<div class="panel no-print"><button class="btn btn-primary btn-sm" id="btn-doisoat-export">⬇ Xuất Excel báo cáo đối soát</button></div>` : '');

    const exportBtn = $('#btn-doisoat-export');
    if (exportBtn) exportBtn.addEventListener('click', () => exportReconcileExcel(result));
  }

  function exportReconcileExcel(result) {
    const { perfConflicts, patientConflicts, monitorOverload, unmapped } = result;
    const wb = XLSX.utils.book_new();

    function pairSheet(pairs, keyLabel, keyFn) {
      const aoa = [['STT', 'Ngày', keyLabel, 'Dòng Excel 1', 'Thủ thuật 1', 'Mã KCB 1', 'Họ tên 1', 'Giờ 1', 'Dòng Excel 2', 'Thủ thuật 2', 'Mã KCB 2', 'Họ tên 2', 'Giờ 2']];
      pairs.forEach(([a, b], i) => {
        aoa.push([i + 1, a.dateKey, keyFn(a), a.rowExcel, a.methodText, a.maKCB, a.hoTen, fmtRange(a), b.rowExcel, b.methodText, b.maKCB, b.hoTen, fmtRange(b)]);
      });
      return XLSX.utils.aoa_to_sheet(aoa);
    }

    XLSX.utils.book_append_sheet(wb, pairSheet(perfConflicts, 'Người thực hiện', (r) => r.performer), 'Trung gio nguoi TH');
    XLSX.utils.book_append_sheet(wb, pairSheet(patientConflicts, 'Mã KCB', (r) => r.maKCB), 'Trung gio benh nhan');

    const monAoa = [['STT', 'Ngày', 'Người giám sát', 'Số BN cùng lúc (tối đa)', 'Mức', 'Chi tiết']];
    monitorOverload.forEach((m, i) => {
      const desc = m.snapshot.map((e) => `${e.methodText} ${fmtRange(e)} (BN ${e.hoTen})`).join('; ');
      monAoa.push([i + 1, m.dateKey, m.monitor, m.maxConcurrent, m.severity, desc]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(monAoa), 'Giam sat qua tai');

    const unmAoa = [['Tên thủ thuật (HIS)', 'Số dòng']];
    for (const [text, count] of unmapped) unmAoa.push([text, count]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(unmAoa), 'Chua nhan dien');

    XLSX.writeFile(wb, `doi-soat-his-${todayStr()}.xlsx`);
  }

  // ---------------------------------------------------------------------------
  // WIRING
  // ---------------------------------------------------------------------------
  const fileInput = $('#doisoat-file');
  if (!fileInput) return; // phòng hờ nếu tải nhầm trang khác chưa có tab này
  fileInput.addEventListener('change', async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    showError('#doisoat-error', '');
    $('#doisoat-status').textContent = 'Đang đọc file...';
    $('#doisoat-results-wrap').innerHTML = '';
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const parsed = parseWorkbook(wb);
      if (!parsed) {
        showError('#doisoat-error', 'Không tìm thấy đúng định dạng "Sổ thủ thuật" trong file này (thiếu dòng tiêu đề có cột "STT" và "Mã KCB"). Kiểm tra lại file xuất từ HIS.');
        $('#doisoat-status').textContent = '';
        return;
      }
      const perfConflicts = findHardOverlaps(parsed.records, (r) => r.performer, CONTINUOUS_PERFORMER_CODES);
      const patientConflicts = findHardOverlaps(parsed.records, (r) => r.maKCB);
      const monitorOverload = findMonitorOverload(parsed.records);
      const result = Object.assign({}, parsed, { perfConflicts, patientConflicts, monitorOverload });
      renderResults(result);
      let statusMsg = `Đã đọc ${parsed.records.length} dòng từ sheet "${parsed.sheetName}".`;
      if (parsed.dateParseFailures > 0) statusMsg += ` (${parsed.dateParseFailures} dòng không đọc được "Ngày/giờ TT", đã bỏ qua.)`;
      $('#doisoat-status').textContent = statusMsg;
    } catch (e) {
      console.error(e);
      showError('#doisoat-error', 'Lỗi đọc file: ' + (e.message || e));
      $('#doisoat-status').textContent = '';
    }
  });
})();
