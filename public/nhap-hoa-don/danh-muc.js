/* Nhập hóa đơn HIS — đăng nhập + cập nhật danh mục từ 3 file Excel.
 * Nạp SAU app.js. Danh mục đọc ngay trong trình duyệt bằng SheetJS và lưu vào
 * localStorage của máy đang dùng ("vp_danh_muc") — giá nhập, nhà cung cấp
 * KHÔNG được gửi lên server hay GitHub.
 *
 * 3 file (tên không cần chính xác, chỉ cần chứa cụm từ):
 *  - "bảng kê"        Bảng kê nhập (xuất từ HIS)        -> mã HIS, tên, ĐVT nhỏ nhất, đơn giá đã nhập
 *  - "nhập xuất tồn"  Báo cáo nhập xuất tồn (HIS)       -> bổ sung mã/tên/ĐVT/giá mua
 *  - "mua hàng"       Sổ chi tiết mua hàng (MISA)       -> nhà cung cấp quen, tên hàng + ĐVT theo hóa đơn, đơn giá
 */
"use strict";

// ================= ĐĂNG NHẬP (dùng chung tài khoản với Bảng chấm công) =================
const cauHinhApp = window.APP_CONFIG || {};
const supa = (() => {
  try { return window.supabase.createClient(cauHinhApp.SUPABASE_URL, cauHinhApp.SUPABASE_ANON_KEY); }
  catch { return null; } // thiếu / sai cấu hình Supabase -> báo lỗi trên màn đăng nhập
})();

async function authHeader() {
  if (!supa) return {};
  const { data } = await supa.auth.getSession();
  const token = data && data.session ? data.session.access_token : null;
  return token ? { Authorization: "Bearer " + token } : {};
}
function loiDangNhap(s) { const el = $("loiDangNhap"); el.textContent = s || ""; el.style.display = s ? "block" : "none"; }

async function vaoApp() {
  const res = await fetch("/api/cham-cong-whoami", { headers: await authHeader() });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    loiDangNhap(res.status === 403 ? "Tài khoản này chưa được cấp quyền dùng phần Nhập hóa đơn. Nhờ CEO cấp quyền." : (j.error || "Không vào được, thử lại."));
    await supa.auth.signOut();
    return;
  }
  $("manDangNhap").classList.add("an");
  $("manChinh").classList.remove("an");
  $("nutDangXuat").classList.remove("an");
  $("nutCaiDat").classList.remove("an");
  $("tenTK").textContent = (j.me && j.me.email) || "";
  datDanhMuc(docDanhMucDaLuu());
  await layKhoChung();
}

// ===== DỮ LIỆU ĐỐI CHIẾU DÙNG CHUNG (lưu trên máy chủ, mọi máy đăng nhập là có) =====
async function goiKho(body) {
  const res = await fetch("/api/cham-cong-whoami?module=nhap-hoa-don", {
    method: "POST", headers: { "Content-Type": "application/json", ...(await authHeader()) }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || "Lỗi máy chủ");
  return j;
}
async function layKhoChung() {
  try {
    const { kho } = await goiKho({ loai: "lay_kho" });
    if (kho && kho.dm && kho.dm.his && kho.dm.his.length) {
      localStorage.setItem("vp_danh_muc", JSON.stringify(kho.dm));
      luuThuVien({ ...(kho.thu_vien || {}), ...thuVien() });
      datDanhMuc(kho.dm);
      if (HD) xuLyHoaDon();
    } else if (DM.his.length) {
      luuKhoChung(); // máy này đã có dữ liệu mà máy chủ chưa có → đưa lên làm dữ liệu chung
    }
  } catch (e) { console.warn("Không lấy được dữ liệu chung:", e.message); }
}
let henLuuKho = null;
function luuKhoChung() {
  clearTimeout(henLuuKho);
  henLuuKho = setTimeout(async () => {
    if (!DM.his.length) return;
    try { await goiKho({ loai: "luu_kho", kho: { dm: DM, thu_vien: thuVien() } }); }
    catch (e) { baoNhanh("Chưa lưu được lên máy chủ: " + e.message); }
  }, 800);
}

$("nutDangNhap").addEventListener("click", async () => {
  const email = $("dnEmail").value.trim(), mk = $("dnMatKhau").value;
  loiDangNhap("");
  if (!supa) return loiDangNhap("Chưa cấu hình Supabase (public/config.js).");
  if (!email || !mk) return loiDangNhap("Nhập email và mật khẩu.");
  const { error } = await supa.auth.signInWithPassword({ email, password: mk });
  if (error) return loiDangNhap("Sai email hoặc mật khẩu.");
  await vaoApp();
});
$("dnMatKhau").addEventListener("keydown", (e) => { if (e.key === "Enter") $("nutDangNhap").click(); });
$("nutDangXuat").addEventListener("click", async () => { if (supa) await supa.auth.signOut(); location.reload(); });

// ================= ĐỌC 3 FILE EXCEL -> DANH MỤC =================
function chu(v) { return String(v ?? "").replace(/\s+/g, " ").trim(); }
function soExcel(v) {
  // '1.079.999,55' -> 1079999.55 ; số thật giữ nguyên
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  let t = String(v).trim().replace(/\s/g, "");
  if (!/^-?[\d.,]+$/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = parseFloat(t);
  return isNaN(n) ? null : n;
}
function ngayISO(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  const t = chu(v); const m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t;
}
async function docDongExcel(file) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
}
function timFile(files, tuKhoa) {
  const k = tuKhoa.replace(/ /g, "");
  return files.find((f) => !f.name.startsWith("~$") && boDau(f.name).replace(/[^a-z0-9]/g, "").includes(k)) || null;
}
function docHIS(rows, tenFile, cotGia) {
  const hdr = rows.findIndex((r) => r && r.some((c) => boDau(chu(c)).startsWith("ma")) && r.some((c) => boDau(chu(c)).startsWith("ten")));
  if (hdr < 0) throw new Error(`Không thấy dòng tiêu đề (Mã, Tên, ĐVT) trong file ${tenFile}.`);
  const h = rows[hdr].map((c) => boDau(chu(c)));
  const iMa = h.findIndex((c) => c.startsWith("ma")), iTen = h.findIndex((c) => c.startsWith("ten"));
  const iDvt = h.findIndex((c) => c === "dvt" || c.startsWith("don vi"));
  if (iDvt < 0) throw new Error(`Không thấy cột ĐVT / Đơn vị trong file ${tenFile}.`);
  let iGia = h.findIndex((c) => cotGia.includes(c)); if (iGia < 0) iGia = iDvt + 1;
  const ra = [];
  for (const r of rows.slice(hdr + 1)) {
    if (!r || r.length <= iDvt) continue;
    const ma = chu(r[iMa]), ten = chu(r[iTen]), dvt = chu(r[iDvt]);
    if (!ma || !ten || !dvt) continue;
    ra.push({ ma, ten, dvt, gia: soExcel(r[iGia]) });
  }
  return ra;
}
function docMISA(rows) {
  const hdr = rows.findIndex((r) => r && r.some((c) => chu(c) === "Tên hàng"));
  if (hdr < 0) throw new Error('Không thấy cột "Tên hàng" trong Sổ chi tiết mua hàng (MISA).');
  const h = rows[hdr].map(chu);
  return rows.slice(hdr + 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r ? r[i] : null]))).filter((d) => chu(d["Tên hàng"]));
}

async function capNhatDanhMuc(fileList) {
  const files = [...fileList];
  const fBK = timFile(files, "bang ke"), fNXT = timFile(files, "nhap xuat ton"), fMISA = timFile(files, "mua hang");
  const thieu = [["Bảng kê nhập", fBK], ["Báo cáo nhập xuất tồn", fNXT], ["Sổ chi tiết mua hàng (MISA)", fMISA]].filter(([, f]) => !f).map(([t]) => t);
  if (!fBK && !fNXT) throw new Error("Cần ít nhất file Bảng kê nhập hoặc Báo cáo nhập xuất tồn (tên file phải chứa chữ \"bảng kê\" / \"nhập xuất tồn\").");

  const his = new Map();
  const nguon = [];
  if (fBK) nguon.push(...docHIS(await docDongExcel(fBK), fBK.name, ["dg", "don gia"]));
  if (fNXT) nguon.push(...docHIS(await docDongExcel(fNXT), fNXT.name, ["don gia", "gia mua"]));
  for (const x of nguon) {
    if (!his.has(x.ma)) his.set(x.ma, { ma: x.ma, ten: x.ten, dvt: x.dvt, gia: [] });
    const m = his.get(x.ma);
    if (x.ten.length > m.ten.length) m.ten = x.ten;
    const g = x.gia ? Math.round(x.gia * 10000) / 10000 : null;
    if (g && g > 0 && !m.gia.includes(g)) m.gia.push(g);
  }
  his.forEach((m) => { m.gia = m.gia.sort((a, b) => a - b).slice(-6); });

  const ncc = new Map(), hang = new Map();
  if (fMISA) {
    for (const d of docMISA(await docDongExcel(fMISA))) {
      const tk = chu(d["TK Nợ"]);
      if (!/^(156|152|153)/.test(tk)) continue; // chỉ thuốc, vật tư, hàng hóa
      const tenNCC = chu(d["Tên nhà cung cấp"]), ngay = ngayISO(d["Ngày hóa đơn"]);
      if (tenNCC) {
        const n = ncc.get(tenNCC) || { ten: tenNCC, so_dong: 0, lan_cuoi: "" };
        n.so_dong++; if (ngay > n.lan_cuoi) n.lan_cuoi = ngay; ncc.set(tenNCC, n);
      }
      const k = [chu(d["Tên hàng"]), chu(d["ĐVT"]), tenNCC].join("|");
      const h = hang.get(k) || { ten: chu(d["Tên hàng"]), dvt: chu(d["ĐVT"]), ncc: tenNCC, gia: null, ngay: "", lan: 0 };
      h.lan++;
      if (ngay >= h.ngay) { h.ngay = ngay; h.gia = soExcel(d["Đơn giá"]); }
      hang.set(k, h);
    }
  }
  const dm = {
    ts: Date.now(),
    cap_nhat: new Date().toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    his: [...his.values()].sort((a, b) => a.ten.localeCompare(b.ten, "vi")),
    ncc: [...ncc.values()].sort((a, b) => b.so_dong - a.so_dong),
    hang_misa: [...hang.values()],
  };
  // giữ lại những gì app đã tự học (mã mới tạo, giá đã nhập) mà file Excel chưa có
  const maMoi = new Set(dm.his.map((h) => h.ma));
  const cu = new Map((DM.his || []).map((h) => [h.ma, h]));
  dm.his.forEach((h) => { const c = cu.get(h.ma); if (c) h.gia = [...new Set([...h.gia, ...(c.gia || [])])].slice(0, 8); });
  (DM.his || []).forEach((h) => { if (h.tu_hoc && !maMoi.has(h.ma)) dm.his.push(h); });
  (DM.ncc || []).forEach((n) => { if (n.tu_hoc && !dm.ncc.some((x) => x.ten === n.ten)) dm.ncc.push(n); });
  if (!dm.his.length) throw new Error("Không đọc được mặt hàng nào từ file HIS. Kiểm tra lại file xuất từ HIS.");
  localStorage.setItem("vp_danh_muc", JSON.stringify(dm));
  datDanhMuc(dm);
  luuKhoChung();
  return { dm, thieu };
}

$("fileDanhMuc").addEventListener("change", async (e) => {
  const fs = e.target.files; if (!fs.length) return;
  $("ttCapNhat").textContent = "Đang đọc file…";
  try {
    const { dm, thieu } = await capNhatDanhMuc(fs);
    $("ttCapNhat").innerHTML = `✔ Đã cập nhật: <b>${dm.his.length}</b> mặt hàng HIS, <b>${dm.ncc.length}</b> nhà cung cấp, <b>${dm.hang_misa.length}</b> dòng hàng MISA.` +
      (thieu.length ? `<br><span class="sai">Thiếu file: ${thieu.join(", ")} – phần tương ứng sẽ không được đối chiếu.</span>` : "");
    if (HD) xuLyHoaDon();
  } catch (err) {
    $("ttCapNhat").innerHTML = `<span class="sai">✘ ${esc(err.message || String(err))}</span>`;
  }
  e.target.value = "";
});

// ================= KHỞI ĐỘNG =================
(async () => {
  if (!supa) { loiDangNhap("Chưa cấu hình Supabase (public/config.js)."); return; }
  const { data } = await supa.auth.getSession();
  if (data && data.session) await vaoApp();
})();
