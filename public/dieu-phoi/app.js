/* App "Điều phối CEO" — giao diện (chạy trên trình duyệt).
 * Không chứa API key nào. Mọi dữ liệu đi qua /api/dieu-phoi (máy chủ). */
(function () {
  'use strict';

  var API = '/api/dieu-phoi';
  var MAX_REC_SEC = 120;
  var S = {
    token: localStorage.getItem('dp_token') || '',
    view: 'home',
    data: null,
    drafts: null,
    extractInfo: null,
    inputText: '',
    filter: { trang_thai: 'mo', tru_cot: '', q: '', allInUrgent: false },
    busy: false,
  };

  // ------------------------------------------------------------ tiện ích
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function lvlClass(l) { return l === 'Cao' ? 'b-cao' : l === 'TB' ? 'b-tb' : 'b-thap'; }
  function toast(msg, ms) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 2600);
  }
  function vnNow() {
    var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    return parts.replace(/^24/, '00');
  }
  function toMin(hhmm) { var p = String(hhmm).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }

  function api(action, opts) {
    opts = opts || {};
    var headers = opts.headers || {};
    if (S.token) headers.Authorization = 'Bearer ' + S.token;
    var body;
    if (opts.raw) { body = opts.raw; } else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
    return fetch(API + '?action=' + encodeURIComponent(action), { method: opts.method || (body ? 'POST' : 'GET'), headers: headers, body: body })
      .then(function (r) {
        return r.json().catch(function () { return { error: 'Máy chủ trả lời không đọc được (mã ' + r.status + ').' }; }).then(function (j) {
          if (r.status === 401 && action !== 'dang-nhap') { logout(true); throw new Error(j.error || 'Phiên đăng nhập đã hết hạn.'); }
          if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
          return j;
        });
      });
  }

  // ------------------------------------------------------------ đăng nhập
  function logout(silent) {
    localStorage.removeItem('dp_token');
    S.token = '';
    S.data = null;
    if (!silent) toast('Đã đăng xuất');
    renderLogin();
  }

  function renderLogin(errMsg) {
    $('#app').innerHTML =
      '<div class="login"><img src="/dieu-phoi/icon-192.png" alt=""><h2>Điều phối CEO</h2>' +
      '<p class="muted">Phòng khám Đa khoa Việt Pháp — chỉ tài khoản Google của chị được vào.</p>' +
      '<div id="loginMsg"></div><div id="gbtn" style="display:flex;justify-content:center;margin:16px 0"></div>' +
      '<div id="gbtn2" style="display:flex;justify-content:center"></div>' +
      '<p class="muted" style="margin-top:14px"><a href="#" id="altLogin">Nút trên không chạy (iPhone)? Bấm vào đây để đăng nhập kiểu chuyển trang</a></p></div>';
    if (errMsg) $('#loginMsg').innerHTML = '<div class="banner err">' + esc(errMsg) + '</div>';
    api('cau-hinh').then(function (cfg) {
      if (cfg.thieu_cau_hinh && cfg.thieu_cau_hinh.length) {
        $('#loginMsg').innerHTML += '<div class="banner warn">Máy chủ còn thiếu cấu hình: <b>' + esc(cfg.thieu_cau_hinh.join(', ')) + '</b>. Xem file HUONG_DAN_DIEU_PHOI.md.</div>';
      }
      if (cfg.mock) {
        $('#gbtn').innerHTML = '<button class="btn btn-p" id="mockLogin">Vào bản thử (dữ liệu giả)</button>';
        $('#mockLogin').onclick = function () { doLogin('mock'); };
        $('#altLogin').parentNode.remove();
        return;
      }
      if (!cfg.googleClientId) return;
      loadGis(function () {
        google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: function (r) { doLogin(r.credential); }, auto_select: true, ux_mode: 'popup' });
        google.accounts.id.renderButton($('#gbtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'vi' });
        $('#altLogin').onclick = function (e) {
          e.preventDefault();
          google.accounts.id.initialize({ client_id: cfg.googleClientId, ux_mode: 'redirect', login_uri: location.origin + API + '?action=dang-nhap-chuyen-trang' });
          $('#gbtn').innerHTML = '';
          google.accounts.id.renderButton($('#gbtn2'), { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'vi' });
          $('#altLogin').parentNode.innerHTML = 'Bấm nút "Tiếp tục với Google" ở trên.';
        };
      });
    }).catch(function (e) { $('#loginMsg').innerHTML = '<div class="banner err">' + esc(e.message) + '</div>'; });
  }

  function loadGis(cb) {
    if (window.google && google.accounts) { cb(); return; }
    var s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = cb;
    s.onerror = function () { $('#loginMsg').innerHTML = '<div class="banner err">Không tải được nút đăng nhập Google. Kiểm tra mạng.</div>'; };
    document.head.appendChild(s);
  }

  function doLogin(credential) {
    api('dang-nhap', { body: { credential: credential } }).then(function (j) {
      S.token = j.token;
      localStorage.setItem('dp_token', j.token);
      boot();
    }).catch(function (e) { renderLogin(e.message); });
  }

  // ------------------------------------------------------------ dữ liệu
  function load() {
    return api('tai-du-lieu').then(function (d) { S.data = d; return d; });
  }

  function boot() {
    if (!S.token) { renderLogin(); return; }
    $('#app').innerHTML = '<div class="login"><span class="spin"></span> Đang tải việc từ Google Sheet…</div>';
    load().then(render).catch(function (e) {
      if (!S.token) return;
      $('#app').innerHTML = '<div class="wrap"><div class="banner err">' + esc(e.message) + '</div><button class="btn" id="retry">Thử lại</button> <button class="btn" id="out">Đăng xuất</button></div>';
      $('#retry').onclick = boot;
      $('#out').onclick = function () { logout(); };
    });
  }

  function taskByMa(ma) { return (S.data.tasks || []).find(function (t) { return t.ma === ma; }); }
  function openTasks() { return S.data.tasks.filter(function (t) { return t.trang_thai !== 'Xong'; }); }

  // Khung giờ hiện tại theo Cài đặt
  function khungList() {
    var st = S.data.settings, out = [];
    [1, 2, 3, 4].forEach(function (i) {
      var v = st['khung_' + i] || '';
      var m = v.match(/^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*\|?\s*(.*)$/);
      if (m) out.push({ i: i, from: m[1], to: m[2], text: m[3] });
    });
    return out;
  }
  function currentKhung() {
    var now = toMin(vnNow());
    return khungList().find(function (k) { return now >= toMin(k.from) && now < toMin(k.to); }) || null;
  }
  function urgentOnlyNow() {
    var k = currentKhung();
    return Boolean(k && String(k.i) === String(S.data.settings.khung_chi_viec_khan || ''));
  }

  // ------------------------------------------------------------ khung giao diện
  function render() {
    var d = S.data;
    var oldBar = $('.sticky-save'); if (oldBar) oldBar.remove();
    var k = currentKhung();
    var html = '<header class="top"><img src="/dieu-phoi/icon-192.png" alt=""><div><div class="t">Điều phối CEO</div>' +
      '<div class="s">' + esc(d.hom_nay_vn) + ' · ' + esc(vnNow()) + (k ? ' · ' + esc(k.text) : '') + '</div></div><div class="sp"></div>' +
      '<button class="btn btn-sm" id="reload" title="Tải lại">↻</button></header><div class="wrap" id="main"></div>' +
      '<nav class="bottom">' + navBtn('home', '★', 'Hôm nay') + navBtn('nhap', '🎙', 'Nhập việc') + navBtn('ds', '☰', 'Danh sách') + navBtn('caidat', '⚙', 'Cài đặt') + '</nav>';
    $('#app').innerHTML = html;
    $all('nav.bottom button').forEach(function (b) { b.onclick = function () { S.view = b.dataset.v; render(); window.scrollTo(0, 0); }; });
    $('#reload').onclick = function () { load().then(render).then(function () { toast('Đã tải lại'); }).catch(function (e) { toast(e.message, 4000); }); };
    var main = $('#main');
    if (d.mock) main.innerHTML = '<div class="banner mock">BẢN THỬ — dữ liệu giả lập, không ghi vào Google Sheet thật.</div>';
    var box = document.createElement('div');
    main.appendChild(box);
    if (S.view === 'home') renderHome(box);
    else if (S.view === 'nhap') renderInput(box);
    else if (S.view === 'ds') renderList(box);
    else renderSettings(box);
  }
  function navBtn(v, icon, label) {
    return '<button data-v="' + v + '" class="' + (S.view === v ? 'on' : '') + '"><span class="i">' + icon + '</span>' + label + '</button>';
  }

  // ------------------------------------------------------------ thẻ việc
  function hanHtml(t) {
    if (!t.han) return 'Chưa có hạn';
    var cls = t._so_ngay !== null && t._so_ngay < 0 ? 'overdue' : '';
    var s = '<span class="' + cls + '">Hạn ' + esc(fmt(t.han)) + (t.gio ? ' ' + esc(t.gio) : '') + '</span>';
    if (t.tags && t.tags.han_de_xuat) s += ' <span class="badge">Hạn đề xuất</span>';
    if (t.tags && t.tags.can_xac_nhan_cv) s += ' <span class="badge b-cao">Cần xác nhận hạn trên CV</span>';
    return s;
  }

  function taskCard(t, opts) {
    opts = opts || {};
    var stored = t.uu_tien && t.uu_tien !== t._muc ? ' <span class="muted">(Sheet ghi: ' + esc(t.uu_tien) + ')</span>' : '';
    var h = '<div class="card' + (opts.top3 ? ' top3' : '') + '" data-ma="' + esc(t.ma) + '" data-row="' + esc(t._row) + '">' +
      '<div class="row between"><div class="row"><span class="badge b-ma">' + esc(t.ma || ('Dòng ' + t._row)) + '</span>' +
      '<span class="badge ' + lvlClass(t._muc) + '">' + esc(t._muc) + '</span>' + stored + '</div>' +
      '<span class="badge">' + esc(t.trang_thai) + '</span></div>' +
      '<div class="viec">' + esc(t.viec) + '</div>' +
      '<div class="meta">' + esc(t.nguoi || '—') + ' · ' + hanHtml(t) + ' · ' + esc(t.tru_cot || '') + (t.mang ? ' · ' + esc(t.mang) : '') + '</div>' +
      (t.can_chi ? '<div class="meta"><b>Cần chị:</b> ' + esc(t.can_chi) + '</div>' : '') +
      '<div class="lydo">' + esc(t._ly_do) + '</div>';
    if (t.trang_thai !== 'Xong') {
      h += '<div class="row" style="margin-top:8px"><button class="btn btn-sm btn-p act-xong">✓ Xong</button>' +
        '<select class="act-tt" style="width:auto;flex:1;min-width:130px;padding:6px 8px;font-size:13.5px">' +
        S.data.enums.trang_thai.map(function (s) { return '<option' + (s === t.trang_thai ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
        '</select><button class="btn btn-sm act-sua">Sửa</button></div>';
    }
    return h + '</div>';
  }

  function bindTaskActions(root) {
    $all('.act-xong', root).forEach(function (b) {
      b.onclick = function () {
        var c = b.closest('.card');
        var t = findCardTask(c);
        if (!confirm('Đánh dấu XONG: ' + t.viec + '?')) return;
        updateTask(t, { trang_thai: 'Xong' }, 'Đã chuyển ' + (t.ma || '') + ' sang Xong');
      };
    });
    $all('.act-tt', root).forEach(function (sel) {
      sel.onchange = function () {
        var t = findCardTask(sel.closest('.card'));
        updateTask(t, { trang_thai: sel.value }, 'Đã đổi trạng thái');
      };
    });
    $all('.act-sua', root).forEach(function (b) {
      b.onclick = function () { openEdit(findCardTask(b.closest('.card'))); };
    });
  }
  function findCardTask(c) {
    var ma = c.dataset.ma, row = +c.dataset.row;
    return S.data.tasks.find(function (t) { return ma ? t.ma === ma : t._row === row; });
  }
  function updateTask(t, fields, okMsg) {
    api('cap-nhat', { body: { ma: t.ma, row: t._row, viec: t.viec, fields: fields } })
      .then(function (j) { (j.canh_bao || []).forEach(function (w) { toast(w, 4000); }); toast(okMsg); return load(); })
      .then(render)
      .catch(function (e) { toast(e.message, 4500); load().then(render); });
  }

  function openEdit(t) {
    var e = S.data.enums;
    var ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML = '<div class="sheet"><div class="row between"><b>Sửa ' + esc(t.ma) + '</b><button class="btn btn-sm" data-x>Đóng</button></div>' +
      '<label class="f">Việc cần làm tiếp theo</label><textarea data-k="viec">' + esc(t.viec) + '</textarea>' +
      '<div class="grid2"><div><label class="f">Người phụ trách</label><input type="text" data-k="nguoi" list="dlNguoi" value="' + esc(t.nguoi) + '"></div>' +
      '<div><label class="f">Hạn</label><input type="date" data-k="han" value="' + esc(t.han) + '"></div>' +
      '<div><label class="f">Ưu tiên</label><select data-k="uu_tien">' + opts(e.uu_tien, t.uu_tien) + '</select></div>' +
      '<div><label class="f">Trụ cột</label><select data-k="tru_cot">' + opts(e.tru_cot, t.tru_cot) + '</select></div></div>' +
      '<label class="f">Hiện trạng</label><input type="text" data-k="hien_trang" value="' + esc(t.hien_trang) + '">' +
      '<label class="f">Cần chị cung cấp/quyết định</label><input type="text" data-k="can_chi" value="' + esc(t.can_chi) + '">' +
      '<label class="f">Ghi chú</label><input type="text" data-k="ghi_chu" value="' + esc(t.ghi_chu) + '">' +
      datalistNguoi() +
      '<p class="muted">Đổi hạn ở đây = chị đã xác nhận hạn, app sẽ bỏ nhãn "Hạn đề xuất".</p>' +
      '<button class="btn btn-p btn-block" data-save>Lưu thay đổi</button></div>';
    document.body.appendChild(ov);
    ov.querySelector('[data-x]').onclick = function () { ov.remove(); };
    ov.onclick = function (ev) { if (ev.target === ov) ov.remove(); };
    ov.querySelector('[data-save]').onclick = function () {
      var f = {};
      $all('[data-k]', ov).forEach(function (el) {
        var k = el.dataset.k, v = el.value.trim();
        if (String(t[k] || '') !== v) f[k] = v;
      });
      if (!Object.keys(f).length) { ov.remove(); return; }
      ov.remove();
      updateTask(t, f, 'Đã lưu ' + t.ma);
    };
  }
  function opts(list, cur) {
    return list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
  }
  function datalistNguoi() {
    return '<datalist id="dlNguoi">' + [S.data.settings.nguoi_mac_dinh || 'Chị'].concat(S.data.nguoi || []).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
  }

  // ------------------------------------------------------------ HÔM NAY
  function renderHome(box) {
    var d = S.data;
    var open = openTasks();
    var overdue = open.filter(function (t) { return t._so_ngay !== null && t._so_ngay < 0; }).length;
    var soon = open.filter(function (t) { return t._so_ngay === 0 || t._so_ngay === 1; }).length;
    var waiting = open.filter(function (t) { return t.trang_thai === 'Chờ chị'; }).length;
    var k = currentKhung();
    var tips = { 1: 'Giờ cao điểm: chỉ xử lý việc khẩn.', 2: 'Giờ tập trung: làm 1 việc Cao khó nhất trong Top 3.', 3: 'Giờ họp/việc vặt: xử lý nhóm "Làm nhanh".', 4: 'Rà lại ngày: chốt việc hạn mai, đổi Top 3 cho ngày mai.' };
    var h = '';
    if (k) h += '<div class="banner info"><b>' + esc(k.from + '–' + k.to) + ':</b> ' + esc(k.text) + (tips[k.i] ? '<br>' + esc(tips[k.i]) : '') + '</div>';
    h += '<div class="row">' +
      '<div class="stat"><b class="' + (overdue ? 'overdue' : '') + '">' + overdue + '</b><span>Quá hạn</span></div>' +
      '<div class="stat"><b>' + soon + '</b><span>Hạn hôm nay/mai</span></div>' +
      '<div class="stat"><b>' + waiting + '</b><span>Chờ chị duyệt</span></div></div>';
    h += '<div class="row between"><h2>Top 3 hôm nay</h2><button class="btn btn-sm" id="doiTop3">Đổi</button></div>';
    var list = (d.top3.ma || []).map(taskByMa).filter(Boolean);
    if (!list.length) h += '<div class="card muted">Chưa có việc nào đang mở. Bấm "Nhập việc" để thêm.</div>';
    h += '<div id="top3">' + list.map(function (t) { return taskCard(t, { top3: true }); }).join('') + '</div>';
    if (list.length && !list.some(function (t) { return t.tru_cot === '3. Tăng trưởng'; })) {
      h += '<div class="banner warn">Top 3 chưa có việc Tăng trưởng nào — chị cân nhắc thêm 1 việc doanh thu.</div>';
    }
    h += '<p class="muted center">' + (d.top3.tu_chon ? 'Chị đã tự chọn Top 3 hôm nay.' : 'App tự chọn theo quy tắc: quá hạn/pháp lý trước, cố có ít nhất 1 việc Tăng trưởng.') + '</p>';
    h += '<button class="btn btn-gold btn-block" id="goNhap" style="margin-top:6px">🎙 Nhập việc mới</button>';
    box.innerHTML = h;
    bindTaskActions(box);
    $('#goNhap').onclick = function () { S.view = 'nhap'; render(); };
    $('#doiTop3').onclick = pickTop3;
  }

  function pickTop3() {
    var chosen = (S.data.top3.ma || []).slice();
    var suggested = chosen.join(',');
    var list = openTasks().filter(function (t) { return t.ma && t.trang_thai !== 'Chờ bên ngoài'; });
    var ov = document.createElement('div');
    ov.className = 'overlay';
    function draw() {
      ov.innerHTML = '<div class="sheet"><div class="row between"><b>Chọn tối đa 3 việc (' + chosen.length + '/3)</b><button class="btn btn-sm" data-x>Đóng</button></div>' +
        '<div class="chips" style="flex-direction:column">' + list.map(function (t) {
          return '<button class="chip' + (chosen.indexOf(t.ma) >= 0 ? ' on' : '') + '" data-ma="' + esc(t.ma) + '">' + esc(t.ma) + ' · ' + esc(t.viec) +
            '<small>' + esc(t._ly_do) + '</small></button>';
        }).join('') + '</div><div class="row"><button class="btn" data-auto>Để app tự chọn</button><button class="btn btn-p" style="flex:1" data-save>Lưu Top 3</button></div></div>';
      $all('.chip', ov).forEach(function (c) {
        c.onclick = function () {
          var i = chosen.indexOf(c.dataset.ma);
          if (i >= 0) chosen.splice(i, 1);
          else if (chosen.length < 3) chosen.push(c.dataset.ma);
          else toast('Tối đa 3 việc');
          draw();
        };
      });
      ov.querySelector('[data-x]').onclick = function () { ov.remove(); };
      ov.querySelector('[data-auto]').onclick = function () { save([]); };
      ov.querySelector('[data-save]').onclick = function () { save(chosen); };
    }
    function save(codes) {
      ov.remove();
      api('top3', { body: { ma: codes, goi_y: suggested } }).then(load).then(render).then(function () { toast('Đã lưu Top 3'); })
        .catch(function (e) { toast(e.message, 4000); });
    }
    draw();
    document.body.appendChild(ov);
  }

  // ------------------------------------------------------------ NHẬP VIỆC
  var REC = { rec: null, stream: null, chunks: [], t0: 0, timer: null };

  function renderInput(box) {
    var h = '<h2>Nói hoặc gõ việc cần làm</h2>' +
      '<p class="muted">Nói dồn nhiều việc một lần cũng được. Ví dụ: "Mai nhắc Hoàng đối chiếu công nợ Metalab, hỏi lại chị Thanh danh sách hồ sơ sai quý 3, với gọi Hùng chốt lịch."</p>' +
      '<button class="rec" id="recBtn"><span class="i">🎙</span><span id="recLbl">Bấm để nói</span></button>' +
      '<p class="center muted" id="recInfo">Tối đa ' + (MAX_REC_SEC / 60) + ' phút. Bấm lần nữa để dừng và gửi.</p>' +
      '<label class="f">Hoặc gõ / dán chữ (đoạn chat Zalo, ghi chú…)</label>' +
      '<textarea id="txt" rows="4" placeholder="Gõ hoặc dán vào đây…">' + esc(S.inputText) + '</textarea>' +
      '<button class="btn btn-p btn-block" id="tachBtn" style="margin-top:8px">Tách việc</button>' +
      '<div id="drafts"></div>';
    box.innerHTML = h;
    $('#txt').oninput = function () { S.inputText = this.value; };
    $('#tachBtn').onclick = function () {
      var text = $('#txt').value.trim();
      if (!text) { toast('Chị chưa nhập nội dung'); return; }
      extract({ body: { text: text } });
    };
    $('#recBtn').onclick = toggleRec;
    if (!window.MediaRecorder || !navigator.mediaDevices) {
      $('#recBtn').disabled = true;
      $('#recInfo').textContent = 'Trình duyệt này chưa ghi âm được — chị dùng ô gõ/dán bên dưới.';
    }
    renderDrafts();
  }

  function setBusy(on, msg) {
    S.busy = on;
    var b = $('#tachBtn');
    if (b) { b.disabled = on; b.innerHTML = on ? '<span class="spin"></span> ' + esc(msg || 'Đang xử lý…') : 'Tách việc'; }
    var r = $('#recBtn');
    if (r && !REC.rec) r.disabled = on;
  }

  function extract(opts) {
    if (S.drafts && S.drafts.length && !confirm('Danh sách nháp hiện tại chưa lưu sẽ bị thay. Tiếp tục?')) return;
    setBusy(true, opts.raw ? 'Đang nghe và tách việc…' : 'Đang tách việc…');
    api('tach', opts).then(function (j) {
      S.drafts = j.drafts.map(function (d) { d.bo = false; d.quyet_dinh = ''; d.mo_ho_da_chon = ''; return d; });
      S.extractInfo = { che_do: j.che_do, ban_chep_loi: j.ban_chep_loi, thong_bao: j.thong_bao };
      setBusy(false);
      renderDrafts();
      var el = $('#drafts'); if (el) el.scrollIntoView({ behavior: 'smooth' });
    }).catch(function (e) {
      setBusy(false);
      toast(e.message, 6000);
      var el = $('#drafts'); if (el) el.innerHTML = '<div class="banner err">' + esc(e.message) + '</div>';
    });
  }

  // ----- ghi âm: ghi bằng MediaRecorder, đổi sang WAV 16 kHz mono trước khi gửi
  function toggleRec() {
    if (REC.rec) { REC.rec.stop(); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      REC.stream = stream;
      REC.chunks = [];
      var rec;
      try { rec = new MediaRecorder(stream); } catch (e) { toast('Không ghi âm được: ' + e.message, 5000); return; }
      REC.rec = rec;
      rec.ondataavailable = function (e) { if (e.data && e.data.size) REC.chunks.push(e.data); };
      rec.onstop = onRecStop;
      rec.start();
      REC.t0 = Date.now();
      $('#recBtn').classList.add('on');
      $('#recLbl').textContent = 'Đang nghe… 0:00';
      REC.timer = setInterval(function () {
        var s = Math.floor((Date.now() - REC.t0) / 1000);
        var l = $('#recLbl'); if (l) l.textContent = 'Đang nghe… ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
        if (s >= MAX_REC_SEC && REC.rec && REC.rec.state === 'recording') REC.rec.stop();
      }, 250);
    }).catch(function () { toast('Chị cho phép app dùng micro trong cài đặt trình duyệt giúp em.', 5000); });
  }

  function onRecStop() {
    clearInterval(REC.timer);
    var type = (REC.rec && REC.rec.mimeType) || 'audio/mp4';
    var blob = new Blob(REC.chunks, { type: type });
    if (REC.stream) REC.stream.getTracks().forEach(function (t) { t.stop(); });
    REC.rec = null; REC.stream = null; REC.chunks = [];
    var btn = $('#recBtn'); if (btn) btn.classList.remove('on');
    var l = $('#recLbl'); if (l) l.textContent = 'Bấm để nói';
    if (blob.size < 1000) { toast('Ghi âm quá ngắn'); return; }
    setBusy(true, 'Đang chuẩn bị ghi âm…');
    toWav16k(blob).then(function (wav) {
      if (wav.size > 4.2 * 1024 * 1024) throw new Error('quá dài');
      return { data: wav, type: 'audio/wav' };
    }).catch(function () {
      return { data: blob, type: type.split(';')[0] }; // gửi nguyên bản nếu không đổi được
    }).then(function (a) {
      setBusy(false);
      extract({ raw: a.data, headers: { 'Content-Type': 'application/octet-stream', 'X-Audio-Type': a.type } });
    });
  }

  function toWav16k(blob) {
    return blob.arrayBuffer().then(function (ab) {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC();
      return new Promise(function (res, rej) { ctx.decodeAudioData(ab, res, rej); }).then(function (buf) {
        if (ctx.close) ctx.close();
        var rate = 16000, src = buf.sampleRate, n = buf.length, ch = buf.numberOfChannels;
        var mono = new Float32Array(n);
        for (var c = 0; c < ch; c++) { var d = buf.getChannelData(c); for (var i = 0; i < n; i++) mono[i] += d[i] / ch; }
        var ratio = src / rate, outLen = Math.floor(n / ratio);
        var pcm = new Int16Array(outLen);
        for (var o = 0; o < outLen; o++) {
          var a = Math.floor(o * ratio), b = Math.min(n, Math.floor((o + 1) * ratio)), sum = 0, cnt = 0;
          for (var j = a; j < b; j++) { sum += mono[j]; cnt++; }
          var v = cnt ? sum / cnt : mono[a] || 0;
          v = Math.max(-1, Math.min(1, v));
          pcm[o] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        var header = new ArrayBuffer(44), dv = new DataView(header);
        function w(off, s) { for (var k = 0; k < s.length; k++) dv.setUint8(off + k, s.charCodeAt(k)); }
        w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt ');
        dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true);
        dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, pcm.byteLength, true);
        return new Blob([header, pcm.buffer], { type: 'audio/wav' });
      });
    });
  }

  // ----- danh sách nháp
  function renderDrafts() {
    var el = $('#drafts');
    if (!el) return;
    var old = $('.sticky-save'); if (old) old.remove();
    if (!S.drafts) { el.innerHTML = ''; return; }
    var info = S.extractInfo || {};
    var h = '<h2>Danh sách nháp (' + S.drafts.length + ' việc) — chị duyệt rồi bấm "Lưu tất cả"</h2>';
    (info.thong_bao || []).forEach(function (m) { h += '<div class="banner warn">' + esc(m) + '</div>'; });
    if (info.ban_chep_loi) h += '<details><summary>Xem lời chị vừa nói (bản chép)</summary><div class="card muted">' + esc(info.ban_chep_loi) + '</div></details>';
    h += S.drafts.map(draftCard).join('');
    h += '<div style="height:70px"></div>';
    el.innerHTML = h + datalistNguoi() + '<datalist id="dlMang">' + Array.from(new Set(S.data.tasks.map(function (t) { return t.mang; }).filter(Boolean))).map(function (m) { return '<option value="' + esc(m) + '">'; }).join('') + '</datalist>';
    var bar = document.createElement('div');
    bar.className = 'sticky-save';
    bar.innerHTML = '<div class="inner row"><button class="btn" id="huyNhap">Hủy nháp</button><button class="btn btn-p" style="flex:1" id="luuAll">Lưu tất cả</button></div>';
    document.body.appendChild(bar);
    bindDrafts(el);
    refreshSaveBtn();
    $('#huyNhap').onclick = function () { if (confirm('Bỏ toàn bộ danh sách nháp?')) { S.drafts = null; S.extractInfo = null; renderDrafts(); } };
    $('#luuAll').onclick = saveAll;
  }

  function draftCard(d, i) {
    var e = S.data.enums;
    var h = '<div class="card draft' + (d.bo ? ' off' : '') + '" data-i="' + i + '">' +
      '<div class="row between"><div class="row"><b>Việc ' + (i + 1) + '</b><span class="badge ' + lvlClass(d.uu_tien) + '">' + esc(d.uu_tien) + '</span></div>' +
      '<button class="btn btn-sm ' + (d.bo ? '' : 'btn-red') + '" data-bo>' + (d.bo ? 'Lấy lại' : '✕ Bỏ việc này') + '</button></div>';
    if (d.bo) return h + '<div class="viec">' + esc(d.viec) + '</div></div>';
    if (d.mo_ho) {
      h += '<div class="ask"><b>"' + esc(d.mo_ho.ten) + '" là ai?</b> (bắt buộc chọn)<div class="chips">' +
        d.mo_ho.lua_chon.map(function (o) {
          return '<button class="chip' + (d.mo_ho_da_chon === o.ten ? ' on' : '') + '" data-pick="' + esc(o.ten) + '">' + esc(o.ten) + (o.mo_ta ? '<small>' + esc(o.mo_ta) + '</small>' : '') + '</button>';
        }).join('') + '</div></div>';
    }
    if (d.trung) {
      h += '<div class="dup"><b>Có thể trùng ' + esc(d.trung.ma) + ':</b> ' + esc(d.trung.viec) + ' <span class="muted">(' + esc(d.trung.nguoi || '') + ' · ' + esc(d.trung.trang_thai) + ')</span>' +
        '<div class="chips"><button class="chip' + (d.quyet_dinh === 'cap_nhat' ? ' on' : '') + '" data-dup="cap_nhat">Cập nhật ' + esc(d.trung.ma) + '</button>' +
        '<button class="chip' + (d.quyet_dinh === 'them' ? ' on' : '') + '" data-dup="them">Thêm việc mới</button></div></div>';
    }
    h += '<label class="f">Việc cần làm tiếp theo</label><textarea data-k="viec" rows="2">' + esc(d.viec) + '</textarea>' +
      '<div class="grid2">' +
      '<div><label class="f">Người phụ trách</label><input type="text" data-k="nguoi" list="dlNguoi" value="' + esc(d.nguoi) + '"></div>' +
      '<div><label class="f">Hạn ' + (d.tags.han_de_xuat ? '<span class="badge">Hạn đề xuất</span>' : '') + '</label><input type="date" data-k="han" value="' + esc(d.han) + '">' +
      '<div class="meta">' + (d.han ? esc(fmt(d.han)) : 'Để trống') + (d.tags.can_xac_nhan_cv ? ' · <span class="overdue">Cần xác nhận hạn trên công văn</span>' : '') + '</div></div>' +
      '<div><label class="f">Ưu tiên</label><select data-k="uu_tien">' + opts(e.uu_tien, d.uu_tien) + '</select></div>' +
      '<div><label class="f">Trụ cột</label><select data-k="tru_cot">' + opts(e.tru_cot, d.tru_cot) + '</select></div>' +
      '<div><label class="f">Mảng/Dự án</label><input type="text" data-k="mang" list="dlMang" value="' + esc(d.mang) + '"></div>' +
      '<div><label class="f">Trạng thái</label><select data-k="trang_thai">' + opts(e.trang_thai.filter(function (s) { return s !== 'Xong'; }), d.trang_thai) + '</select></div>' +
      '</div>' +
      '<details><summary>Thêm chi tiết</summary>' +
      '<div class="grid2"><div><label class="f">Giờ (nếu có)</label><input type="time" data-k="gio" value="' + esc(d.gio) + '"></div>' +
      '<div><label class="f">&nbsp;</label><label class="row"><input type="checkbox" data-tag="lam_nhanh"' + (d.tags.lam_nhanh ? ' checked' : '') + '> Làm nhanh (dưới 5 phút)</label></div></div>' +
      '<label class="f">Hiện trạng</label><input type="text" data-k="hien_trang" value="' + esc(d.hien_trang) + '">' +
      '<label class="f">Cần chị cung cấp/quyết định</label><input type="text" data-k="can_chi" value="' + esc(d.can_chi) + '">' +
      '<label class="f">Ghi chú</label><input type="text" data-k="ghi_chu" value="' + esc(d.ghi_chu) + '"></details>' +
      '<div class="lydo">' + esc(d.ly_do) + '</div>';
    if (d.canh_bao && d.canh_bao.length) h += '<ul class="warnlist">' + d.canh_bao.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
    if (d.trich_doan) h += '<div class="src">Gốc: "' + esc(d.trich_doan) + '"</div>';
    return h + '</div>';
  }

  function bindDrafts(root) {
    $all('.draft', root).forEach(function (card) {
      var d = S.drafts[+card.dataset.i];
      card.querySelector('[data-bo]').onclick = function () { d.bo = !d.bo; renderDrafts(); };
      $all('[data-k]', card).forEach(function (el) {
        el.oninput = el.onchange = function () {
          var k = el.dataset.k;
          d[k] = el.value;
          if (k === 'han') { d.tags.han_de_xuat = false; d.tags.can_xac_nhan_cv = false; }
          if (k === 'uu_tien') renderDrafts();
        };
        if (el.dataset.k === 'han') el.addEventListener('change', function () { renderDrafts(); });
      });
      $all('[data-tag]', card).forEach(function (el) { el.onchange = function () { d.tags[el.dataset.tag] = el.checked; }; });
      $all('[data-pick]', card).forEach(function (b) {
        b.onclick = function () { pickAmbiguous(d, b.dataset.pick); renderDrafts(); };
      });
      $all('[data-dup]', card).forEach(function (b) {
        b.onclick = function () { d.quyet_dinh = b.dataset.dup; renderDrafts(); };
      });
    });
  }

  /** Chọn người cho tên dễ nhầm: thay tên trong câu và (nếu là người được giao) điền Người phụ trách. */
  function pickAmbiguous(d, ten) {
    var prev = d.mo_ho_da_chon;
    var key = d.mo_ho.ten;
    var from = prev || key;
    var re = new RegExp('(^|[^\\p{L}\\p{N}])' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'u');
    if (re.test(d.viec)) d.viec = d.viec.replace(re, '$1' + ten);
    else d.viec = d.viec + ' (' + ten + ')';
    d.mo_ho_da_chon = ten;
    if (d.mo_ho.vai_tro === 'nguoi_phu_trach' && (S.data.nguoi || []).indexOf(ten) >= 0) d.nguoi = ten;
  }

  function draftProblems() {
    var probs = [];
    (S.drafts || []).forEach(function (d, i) {
      if (d.bo) return;
      if (d.mo_ho && !d.mo_ho_da_chon) probs.push('Việc ' + (i + 1) + ': chọn "' + d.mo_ho.ten + '" là ai');
      if (d.trung && !d.quyet_dinh) probs.push('Việc ' + (i + 1) + ': chọn cập nhật ' + d.trung.ma + ' hay thêm mới');
      if (!String(d.viec || '').trim()) probs.push('Việc ' + (i + 1) + ': chưa có nội dung');
      if (d.mo_ho && d.mo_ho.vai_tro === 'nguoi_phu_trach' && !String(d.nguoi || '').trim()) probs.push('Việc ' + (i + 1) + ': chưa có người phụ trách');
    });
    return probs;
  }

  function refreshSaveBtn() {
    var b = $('#luuAll');
    if (!b) return;
    var probs = draftProblems();
    var n = (S.drafts || []).filter(function (d) { return !d.bo; }).length;
    b.disabled = probs.length > 0 || S.busy;
    b.textContent = probs.length ? 'Còn ' + probs.length + ' chỗ cần chọn' : 'Lưu tất cả (' + n + ' việc)';
    b.title = probs.join('\n');
  }

  function saveAll() {
    var probs = draftProblems();
    if (probs.length) { toast(probs[0], 4000); return; }
    var keep = S.drafts.filter(function (d) { return !d.bo; });
    var bo = S.drafts.filter(function (d) { return d.bo; }).map(function (d) { return { viec: d.viec, trich_doan: d.trich_doan }; });
    var b = $('#luuAll');
    b.disabled = true; b.innerHTML = '<span class="spin"></span> Đang ghi vào Google Sheet…';
    api('luu', { body: { drafts: keep, bo: bo } }).then(function (j) {
      var msg = [];
      if (j.them.length) msg.push('Đã thêm ' + j.them.join(', '));
      if (j.cap_nhat.length) msg.push('Đã cập nhật ' + j.cap_nhat.join(', '));
      if (!msg.length) msg.push('Đã ghi nhận');
      (j.canh_bao || []).forEach(function (w) { toast(w, 5000); });
      S.drafts = null; S.extractInfo = null; S.inputText = '';
      var bar = $('.sticky-save'); if (bar) bar.remove();
      toast(msg.join(' · '), 4000);
      return load().then(function () { S.view = 'ds'; render(); });
    }).catch(function (e) { toast(e.message, 6000); refreshSaveBtn(); });
  }

  document.addEventListener('input', function (e) { if (e.target.closest && e.target.closest('.draft')) refreshSaveBtn(); });

  // ------------------------------------------------------------ DANH SÁCH
  function renderList(box) {
    var d = S.data, f = S.filter;
    var urgentNow = urgentOnlyNow() && !f.allInUrgent;
    var h = '<div class="grid2">' +
      '<div><label class="f">Trạng thái</label><select id="fTT"><option value="mo">Đang mở (chưa xong)</option><option value="">Tất cả</option>' + opts(d.enums.trang_thai, '') + '</select></div>' +
      '<div><label class="f">Trụ cột</label><select id="fTC"><option value="">Tất cả</option>' + opts(d.enums.tru_cot, '') + '</select></div></div>' +
      '<label class="f">Tìm</label><input type="search" id="fQ" placeholder="Tên việc, người, mã…" value="' + esc(f.q) + '">';
    if (urgentNow) h += '<div class="banner info">Đang giờ cao điểm: chỉ hiện việc khẩn. <a href="#" id="showAll">Xem tất cả</a></div>';
    var list = d.tasks.filter(function (t) {
      if (f.trang_thai === 'mo' && t.trang_thai === 'Xong') return false;
      if (f.trang_thai && f.trang_thai !== 'mo' && t.trang_thai !== f.trang_thai) return false;
      if (f.tru_cot && t.tru_cot !== f.tru_cot) return false;
      if (urgentNow && t._nhom > 2) return false;
      if (f.q) {
        var q = f.q.toLowerCase();
        if ([t.ma, t.viec, t.nguoi, t.mang, t.ghi_chu].join(' ').toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    h += '<p class="muted">' + list.length + ' việc · sắp xếp theo quy tắc ưu tiên</p>';
    var group = null;
    list.forEach(function (t) {
      var g = t.trang_thai === 'Xong' ? 'xong' : t._nhom;
      if (g !== group) { group = g; h += '<h3>' + esc(g === 'xong' ? 'Đã xong' : d.nhom[g]) + '</h3>'; }
      h += taskCard(t);
    });
    if (!list.length) h += '<div class="card muted">Không có việc nào.</div>';
    box.innerHTML = h;
    $('#fTT').value = f.trang_thai; $('#fTC').value = f.tru_cot;
    $('#fTT').onchange = function () { f.trang_thai = this.value; render(); };
    $('#fTC').onchange = function () { f.tru_cot = this.value; render(); };
    var timer;
    $('#fQ').oninput = function () { var v = this.value; clearTimeout(timer); timer = setTimeout(function () { f.q = v; render(); var q = $('#fQ'); q.focus(); q.setSelectionRange(v.length, v.length); }, 350); };
    if ($('#showAll')) $('#showAll').onclick = function (e) { e.preventDefault(); f.allInUrgent = true; render(); };
    bindTaskActions(box);
  }

  // ------------------------------------------------------------ CÀI ĐẶT + TỪ ĐIỂN
  var dictFilter = 'Người nội bộ';
  var dictWork = null;

  function renderSettings(box) {
    var d = S.data;
    if (!dictWork) dictWork = d.dict.map(function (r) { return Object.assign({}, r); });
    var h = '<h2>Cài đặt</h2><p class="muted">Các mục [GIẢ ĐỊNH] là em tự đặt theo câu trả lời của chị — chị sửa thoải mái. Lưu ở tab App_CaiDat.</p><div class="card">';
    d.settings_meta.forEach(function (m) {
      if (m.type === 'hidden') return;
      var v = d.settings[m.key] == null ? '' : d.settings[m.key];
      h += '<label class="f">' + esc(m.label) + '</label>';
      if (m.type === 'select') h += '<select data-s="' + m.key + '">' + m.options.map(function (o) { return '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(o || '(không dùng)') + '</option>'; }).join('') + '</select>';
      else h += '<input type="' + (m.type === 'number' ? 'number' : 'text') + '" data-s="' + m.key + '" value="' + esc(v) + '">';
      if (m.mo_ta) h += '<div class="meta">' + esc(m.mo_ta) + '</div>';
    });
    h += '<button class="btn btn-p btn-block" id="saveSet" style="margin-top:12px">Lưu cài đặt</button></div>';

    h += '<h2>Từ điển riêng</h2><p class="muted">Tên người, viết tắt, địa danh giúp app nghe/hiểu đúng. "Tên dễ nhầm": cột 1 là tên gọi tắt (Hùng), cột 2 là người cụ thể, cột 3 là từ khóa phân biệt — câu không có từ khóa thì app bắt chị chọn.</p>' +
      '<div class="chips">' + d.dict_types.map(function (t) { return '<button class="chip' + (t === dictFilter ? ' on' : '') + '" data-dt="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>' +
      '<div class="card"><div class="dict-row muted" style="font-size:12px;font-weight:700"><span>Tên</span><span>' + (dictFilter === 'Tên dễ nhầm' ? 'Người cụ thể' : 'Ý nghĩa/Vai trò') + '</span><span class="kw">' + (dictFilter === 'Tên dễ nhầm' ? 'Từ khóa phân biệt' : 'Cách gọi khác (cách nhau dấu phẩy)') + '</span><span></span></div>';
    dictWork.forEach(function (r, i) {
      if (r.loai !== dictFilter || r._xoa) return;
      h += '<div class="dict-row" data-di="' + i + '"><input data-f="ten" value="' + esc(r.ten) + '"><input data-f="y_nghia" value="' + esc(r.y_nghia) + '">' +
        '<input class="kw" data-f="tu_khoa" value="' + esc(r.tu_khoa) + '"><button class="btn btn-sm btn-red" data-del title="Xóa dòng">✕</button></div>';
    });
    h += '<div class="row" style="margin-top:8px"><button class="btn btn-sm" id="addDict">+ Thêm dòng</button><div style="flex:1"></div><button class="btn btn-p" id="saveDict">Lưu từ điển</button></div></div>';

    h += '<h2>Tài khoản</h2><div class="card"><div>Đăng nhập: <b>' + esc(d.email) + '</b></div><div class="meta">Tab dữ liệu: ' + esc(d.sheet_tab) + '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn" id="logoutBtn">Đăng xuất</button></div></div>' +
      '<p class="muted center">App không tự gửi tin nhắn, không tự thanh toán, không xóa dòng trên Sheet.</p>';
    box.innerHTML = h;

    $('#saveSet').onclick = function () {
      var vals = {};
      $all('[data-s]', box).forEach(function (el) { vals[el.dataset.s] = el.value; });
      this.disabled = true;
      api('cai-dat', { body: { settings: vals } }).then(load).then(function () { toast('Đã lưu cài đặt'); render(); })
        .catch(function (e) { toast(e.message, 5000); render(); });
    };
    $all('[data-dt]', box).forEach(function (b) { b.onclick = function () { dictFilter = b.dataset.dt; render(); }; });
    $all('.dict-row[data-di]', box).forEach(function (row) {
      var r = dictWork[+row.dataset.di];
      $all('input', row).forEach(function (inp) { inp.oninput = function () { r[inp.dataset.f] = inp.value; }; });
      row.querySelector('[data-del]').onclick = function () { r._xoa = true; render(); };
    });
    $('#addDict').onclick = function () { dictWork.push({ loai: dictFilter, ten: '', y_nghia: '', tu_khoa: '', ghi_chu: '' }); render(); };
    $('#saveDict').onclick = function () {
      var rows = dictWork.filter(function (r) { return !r._xoa && String(r.ten).trim(); });
      this.disabled = true;
      api('tu-dien', { body: { rows: rows } }).then(function (j) { toast('Đã lưu ' + j.so_dong + ' dòng từ điển'); dictWork = null; return load(); }).then(render)
        .catch(function (e) { toast(e.message, 5000); render(); });
    };
    $('#logoutBtn').onclick = function () { logout(); };
  }

  // ------------------------------------------------------------ khởi động
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/dieu-phoi/sw.js', { scope: '/dieu-phoi/' }).catch(function () { /* không bắt buộc */ });
  }
  window.addEventListener('beforeunload', function (e) {
    if (S.drafts && S.drafts.length) { e.preventDefault(); e.returnValue = ''; }
  });
  boot();
})();
