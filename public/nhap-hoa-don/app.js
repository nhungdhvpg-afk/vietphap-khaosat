/* Nhập hóa đơn đầu vào HIS – PKĐK Việt Pháp.
 * Toàn bộ tính toán chạy trong trình duyệt. Chỉ gửi file hóa đơn / ảnh HIS lên
 * server của app (api/_lib/nhapHoaDon.js) để Claude đọc chữ — khóa Claude nằm
 * trên Vercel, không nằm trong trang. Danh mục HIS / MISA, thư viện quy đổi và
 * lịch sử chấm lưu trong trình duyệt của máy Dược (localStorage), không lên GitHub.
 */
"use strict";

// ================= CÀI ĐẶT =================
const MAC_DINH = {
  mst: "2401001759", thapPhan: "2", muc: "medium",
  cot: "ma,ten,dvt,so_dk,so_lo,han_dung,sl,dg_truoc,thanh_tien",
};
function caiDat() {
  try { return Object.assign({}, MAC_DINH, JSON.parse(localStorage.getItem("vp_cai_dat") || "{}")); }
  catch { return { ...MAC_DINH }; }
}
const $ = (id) => document.getElementById(id);
const DM_TRONG = { his: [], ncc: [], hang_misa: [], cap_nhat: "chưa có" };
let DM = DM_TRONG;

// ================= TIỆN ÍCH CHỮ / SỐ =================
function boDau(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}
function chuanHoa(s) {
  let t = boDau(s);
  t = t.replace(/(\d)\s*[.,\-]\s*0\b(?!\s*(mg|ml|g|mcg|%|cm|mm|kg|l)\b)/g, "$1/0"); // Vicryl 4.0 -> 4/0
  t = t.replace(/(\d),(\d)/g, "$1.$2");
  t = t.replace(/[^a-z0-9/.%]+/g, " ").replace(/\s+/g, " ").trim();
  return t;
}
let TRONG_SO = new Map(), TRONG_SO_MAC_DINH = 1;
const TU_BO = new Set(["so", "hop", "h", "chai", "lo", "tuyp", "goi", "vi", "x", "va", "cua", "loai", "dung", "trong", "cho", "san", "xuat", "hang", "moi", "100", "tiet", "trung", "viet", "nam", "the", "co", "khong", "thu", "tien", "khuyen", "mai", "cty", "cong", "ty"]);
function tachTu(s) {
  return chuanHoa(s).replace(/\bkhong (\S+)/g, "khong_$1").split(" ").filter((w) => w && (w.length > 1 || /\d/.test(w)) && !TU_BO.has(w));
}
function bigram(s) {
  const t = chuanHoa(s).replace(/ /g, ""); const m = new Map();
  for (let i = 0; i < t.length - 1; i++) { const g = t.substr(i, 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function giongNhau(a, b) {
  const A = tachTu(a), B = new Set(tachTu(b));
  if (!A.length || !B.size) return 0;
  // chữ càng hiếm trong danh mục (vd "vicryl") càng có trọng lượng; chữ phổ biến (vd "chỉ") nhẹ hơn
  const w = (x) => (TRONG_SO.get(x) || TRONG_SO_MAC_DINH) * (/\d/.test(x) ? 1.3 : 1);
  let chung = 0, tongA = 0, tongB = 0;
  const SA = new Set(A);
  SA.forEach((x) => { tongA += w(x); if (B.has(x)) chung += w(x); });
  B.forEach((x) => { tongB += w(x); });
  const tu = (2 * chung) / (tongA + tongB);
  const ga = bigram(a), gb = bigram(b); let c = 0, na = 0, nb = 0;
  ga.forEach((v, k) => { na += v; if (gb.has(k)) c += Math.min(v, gb.get(k)); });
  gb.forEach((v) => (nb += v));
  const ky = na + nb ? (2 * c) / (na + nb) : 0;
  // tên bên b (danh mục HIS, thường ngắn) nằm gọn trong tên bên a (hóa đơn, thường dài)
  let bao = 0;
  if (B.size >= 2) {
    let co = 0, dem = 0; B.forEach((x) => { if (SA.has(x)) { co += w(x); dem++; } });
    if (dem >= 2 || dem === B.size) bao = co / tongB;
  }
  // mọi chữ (không kể số) của tên HIS đều có trong tên hóa đơn, vd "Kim châm cứu số 10"
  const chuB = [...B].filter((x) => !/\d/.test(x));
  const duChu = chuB.length >= 2 && chuB.every((x) => SA.has(x));
  const dTu = 0.65 * tu + 0.35 * ky, dBao = bao >= 0.8 ? 0.9 * bao : duChu ? 0.5 + 0.3 * bao : 0;
  let diem = Math.max(dTu, dBao);
  // số (hàm lượng, cỡ chỉ, kích thước…) của hai bên khác nhau thì khó là cùng một mặt hàng
  const soA = A.filter((x) => /\d/.test(x)), soB = [...B].filter((x) => /\d/.test(x));
  const loai = (x) => (/^\d+\/\d+$/.test(x) ? "co" : (x.match(/^[\d.]+([a-z%]+)$/) || [])[1] || "");
  const loaiChung = new Set(soA.map(loai).filter((k) => k && soB.some((y) => loai(y) === k)));
  if ([...loaiChung].some((k) => !soA.some((x) => loai(x) === k && B.has(x)))) diem *= 0.4; // vd Vicryl 4/0 ≠ 6/0, 500mg ≠ 250mg
  else if (soA.length && soB.length && !soA.some((x) => B.has(x))) diem *= dBao > dTu ? 0.8 : 0.55;
  return diem;
}
function soVN(v, tp) {
  if (v === null || v === undefined || v === "" || isNaN(v)) return "";
  const d = tp === undefined ? (Number.isInteger(+v) ? 0 : 4) : tp;
  return (+v).toLocaleString("vi-VN", { minimumFractionDigits: 0, maximumFractionDigits: d });
}
function lamTron(v, d) { const k = Math.pow(10, d); return Math.round((+v + Number.EPSILON) * k) / k; }
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function chiSo(s) { return String(s || "").replace(/\D/g, "").replace(/^0+/, ""); }
function ngayChuan(s) {
  const m = String(s || "").match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (!m) return String(s || "").trim();
  return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3]}`;
}
const DONG_NGHIA = { chiec: "cai", gram: "gam", g: "gam", gr: "gam", kg: "kg", lit: "lit", l: "lit", ml: "ml", test: "test", tests: "test", t: "test", "vien nang": "vien", vi: "vi", tube: "tuyp", tuyp: "tuyp", tuip: "tuyp", ong: "ong", lo: "lo", chai: "chai", hop: "hop", h: "hop", goi: "goi", soi: "soi", cai: "cai", vien: "vien", mieng: "mieng", cuon: "cuon", bo: "bo", tui: "tui", cay: "cay", doi: "doi", to: "to", quyen: "quyen", can: "can", mau: "mau", ca: "ca" };
function dvtChuan(s) { const t = boDau(s).trim().replace(/\s+/g, " "); return DONG_NGHIA[t] || t; }

// ================= THƯ VIỆN QUY ĐỔI ĐÃ HỌC =================
function thuVien() { try { return JSON.parse(localStorage.getItem("vp_thu_vien") || "{}"); } catch { return {}; } }
function luuThuVien(tv) { localStorage.setItem("vp_thu_vien", JSON.stringify(tv)); }
function khoaHoc(ncc, ten, dvt) { return [chuanHoa(ncc).slice(0, 40), chuanHoa(ten), dvtChuan(dvt)].join("|"); }

// ================= TÌM MẶT HÀNG HIS =================
let HIS = [], HIS_THEO_MA = new Map();
function datDanhMuc(dm) {
  DM = dm && dm.his ? dm : DM_TRONG;
  HIS = DM.his.map((h) => ({ ...h, _n: chuanHoa(h.ten) }));
  HIS_THEO_MA = new Map(HIS.map((h) => [h.ma, h]));
  // trọng số theo độ hiếm của từng chữ trong danh mục HIS
  TRONG_SO = new Map();
  const df = new Map(); const N = HIS.length || 1;
  HIS.forEach((h) => new Set(tachTu(h.ten)).forEach((x) => df.set(x, (df.get(x) || 0) + 1)));
  df.forEach((n, x) => TRONG_SO.set(x, Math.log(1 + N / n)));
  TRONG_SO_MAC_DINH = Math.log(1 + N / 1);
  if (danhSachHIS) { danhSachHIS.remove(); danhSachHIS = null; }
  $("ttDanhMuc").textContent = DM.his.length ? `Danh mục HIS: ${DM.his.length} mặt hàng · cập nhật ${DM.cap_nhat}` : "⚠ Chưa có danh mục";
  $("canhBaoDanhMuc").style.display = DM.his.length ? "none" : "block";
}
function docDanhMucDaLuu() { try { return JSON.parse(localStorage.getItem("vp_danh_muc") || "null"); } catch { return null; } }
function timHIS(ten, soLuongKetQua = 5) {
  const kq = [];
  for (const h of HIS) {
    const d = giongNhau(ten, h.ten);
    if (d > 0.2) kq.push({ h, d });
  }
  kq.sort((a, b) => b.d - a.d);
  return kq.slice(0, soLuongKetQua);
}
function timNCC(ten) {
  let tot = null;
  for (const n of DM.ncc) {
    const d = giongNhau(ten, n.ten);
    if (!tot || d > tot.d) tot = { n, d };
  }
  return tot && tot.d >= 0.6 ? tot.n : null;
}
function lanMuaTruoc(ncc, ten) {
  let tot = null;
  for (const h of DM.hang_misa) {
    const d = giongNhau(ten, h.ten) + (ncc && giongNhau(ncc, h.ncc) > 0.6 ? 0.1 : 0);
    if (d > 0.6 && (!tot || d > tot.d)) tot = { ...h, d };
  }
  return tot;
}

// ================= QUY ĐỔI ĐƠN VỊ =================
const DV_NHO = "vien|vien nang|ong|lo|goi|soi|cai|chiec|test|ml|gam|g|mieng|tui|tuyp|cuon|cay|vi|doi|to|chai|bo|kim|que|mau";
function phanTichQuyCach(chuoi, dvtNho) {
  // trả về hệ số: 1 [dvt hóa đơn] = N [dvtNho], hoặc null
  const t = boDau(chuoi).replace(/,/g, ".");
  const nho = dvtChuan(dvtNho);
  const kq = [];
  // "10 vỉ x 10 viên", "hộp 3 vỉ x 10 viên nang", "H/10 vỉ x 10 viên"
  let m = t.match(/(\d+(?:\.\d+)?)\s*(vi|tui|hop nho|lo)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*([a-z ]+)/);
  if (m && dvtChuan(m[4].trim().split(" ")[0]) === nho) kq.push(+m[1] * +m[3]);
  if (m && dvtChuan(m[2]) === nho) kq.push(+m[1]);
  // "100 cái/hộp", "50Test/Hộp", "36 sợi/hộp", "25 test/h"
  const re1 = new RegExp("(\\d+(?:\\.\\d+)?)\\s*(" + DV_NHO + ")\\s*/\\s*(hop|h|lo|chai|tui|goi|bich|thung|vi|can|cuon)\\b", "g");
  while ((m = re1.exec(t))) if (dvtChuan(m[2]) === nho) kq.push(+m[1]);
  // "hộp/12 sợi", "H/30 ống", "hộp 100 cái", "lọ 100 viên", "chai 500ml"
  const re2 = new RegExp("\\b(hop|h|lo|chai|tui|goi|bich|thung|vi|can|cuon)\\s*/?\\s*(\\d+(?:\\.\\d+)?)\\s*(" + DV_NHO + ")\\b", "g");
  while ((m = re2.exec(t))) if (dvtChuan(m[3]) === nho) kq.push(+m[2]);
  return kq.length ? kq[0] : null;
}
function laDVTLon(dvt) { return ["hop", "thung", "vi", "bich", "kit", "loc", "ket"].includes(dvtChuan(dvt)); }
function trungVi(a) { if (!a || !a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }

function deXuatQuyDoi(dong, his, ncc) {
  // trả về {heSo, nguon, chacChan}
  const tv = thuVien()[khoaHoc(ncc, dong.ten_hang, dong.dvt)];
  if (tv && his && tv.ma === his.ma && tv.he_so) return { heSo: tv.he_so, nguon: "Đã học lần trước", chacChan: true };
  if (!his) return { heSo: dong.he_so_goi_y || 1, nguon: dong.he_so_goi_y ? "AI gợi ý" : "", chacChan: false };
  if (dvtChuan(dong.dvt) === dvtChuan(his.dvt)) return { heSo: 1, nguon: "Cùng đơn vị", chacChan: true };
  const tuQC = phanTichQuyCach(dong.ten_hang + " " + (dong.quy_cach || ""), his.dvt) || phanTichQuyCach(his.ten, his.dvt);
  const vat = dong.thue_suat || 0;
  const giaHIS = trungVi(his.gia);
  const dg = dong.don_gia || (dong.thanh_tien && dong.so_luong ? dong.thanh_tien / dong.so_luong : null);
  let tuGia = null;
  if (giaHIS && dg) {
    const r = (dg * (1 + vat / 100)) / giaHIS;
    const tron = Math.round(r);
    if (tron >= 2 && Math.abs(r - tron) / tron < 0.06) tuGia = tron;
  }
  if (tuQC) return { heSo: tuQC, nguon: "Theo quy cách ghi trên tên hàng" + (tuGia && tuGia !== tuQC ? ` (giá cũ gợi ý ${tuGia})` : ""), chacChan: !tuGia || tuGia === tuQC };
  if (dong.he_so_goi_y && dvtChuan(dong.dvt_nho_nhat_goi_y) === dvtChuan(his.dvt))
    return { heSo: dong.he_so_goi_y, nguon: "AI gợi ý theo quy cách", chacChan: tuGia === dong.he_so_goi_y };
  if (tuGia) return { heSo: tuGia, nguon: "Ước tính theo giá nhập cũ", chacChan: false };
  return { heSo: 1, nguon: "Chưa rõ quy cách – cần nhập hệ số", chacChan: false };
}

// ================= GỌI CLAUDE =================
const GIOI_HAN_GUI = 4.2 * 1024 * 1024; // Vercel nhận tối đa ~4,5MB mỗi lần gửi
async function goiClaude(noiDung, loai) {
  const body = JSON.stringify({ loai, noi_dung: noiDung, muc: caiDat().muc || "medium" });
  if (body.length > GIOI_HAN_GUI) throw new Error(loai === "hoa_don"
    ? "File hóa đơn quá lớn (trên khoảng 3MB). Hãy in lại PDF nhỏ hơn, hoặc chụp ảnh hóa đơn rồi đưa ảnh lên."
    : "Các ảnh chụp HIS quá lớn. Hãy dán ít ảnh hơn mỗi lần chấm (hoặc chụp vùng nhỏ hơn).");
  let res;
  try {
    res = await fetch("/api/cham-cong-whoami?module=nhap-hoa-don", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, await authHeader()), body });
  } catch (e) {
    throw new Error("Không kết nối được tới máy chủ. Kiểm tra mạng Internet rồi thử lại.");
  }
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error("Phiên đăng nhập đã hết. Tải lại trang và đăng nhập lại.");
  if (res.status === 413) throw new Error("File quá lớn để gửi. Hãy dùng file nhỏ hơn.");
  if (res.status === 504) throw new Error("AI đọc quá lâu, máy chủ đã dừng chờ. Bấm thử lại; nếu hóa đơn rất dài hãy tách thành từng phần.");
  if (!res.ok) throw new Error(j.error || "Lỗi máy chủ (" + res.status + "). Thử lại sau.");
  return j.ket_qua;
}

function fileSangBase64(file) {
  return new Promise((ok, loi) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => loi(new Error("Không đọc được file " + file.name));
    r.readAsDataURL(file);
  });
}
async function khoiNoiDung(file) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: await fileSangBase64(file) } };
  }
  let f = file;
  if (file.size > 4.5 * 1024 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) f = await nenAnh(file);
  return { type: "image", source: { type: "base64", media_type: f.type, data: await fileSangBase64(f) } };
}
function nenAnh(file) {
  return new Promise((ok, loi) => {
    const img = new Image();
    img.onload = () => {
      const tile = Math.min(1, 3000 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * tile); c.height = Math.round(img.height * tile);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => ok(new File([b], "anh.jpg", { type: "image/jpeg" })), "image/jpeg", 0.92);
    };
    img.onerror = () => loi(new Error("Không mở được ảnh " + file.name));
    img.src = URL.createObjectURL(file);
  });
}

// Khuôn dữ liệu và lời dặn cho AI nằm ở server: api/_lib/nhapHoaDon.js

// ================= TRẠNG THÁI =================
let danhSachHIS = null;
let fileHD = null;
let anhHIS = [];
let HD = null;        // kết quả đọc hóa đơn
let DONG = [];        // dòng đã xử lý (trước gộp)
let PHIEU = [];       // các phiếu theo mức thuế: [{vat, dong:[...]}]

// ================= GIAO DIỆN: FILE =================
function ganVungTha(vung, input, khiCo) {
  vung.addEventListener("click", () => input.click());
  vung.addEventListener("dragover", (e) => { e.preventDefault(); vung.classList.add("keo"); });
  vung.addEventListener("dragleave", () => vung.classList.remove("keo"));
  vung.addEventListener("drop", (e) => { e.preventDefault(); vung.classList.remove("keo"); khiCo([...e.dataTransfer.files]); });
  input.addEventListener("change", () => { khiCo([...input.files]); input.value = ""; });
}
ganVungTha($("thaHD"), $("fileHD"), (fs) => {
  const f = fs.find((x) => /pdf|image/.test(x.type) || /\.pdf$/i.test(x.name));
  if (!f) return alert("Hãy chọn file PDF hoặc ảnh hóa đơn.");
  fileHD = f; veFileHD();
});
function veFileHD() {
  $("dsHD").innerHTML = fileHD ? `<div class="f">📄 ${esc(fileHD.name)} <span class="x" onclick="fileHD=null;veFileHD()">✕</span></div>` : "";
  $("nutDoc").disabled = !fileHD;
}
ganVungTha($("thaHIS"), $("fileHIS"), (fs) => themAnhHIS(fs.filter((x) => /image/.test(x.type))));
document.addEventListener("paste", (e) => {
  const fs = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith("image/")).map((i) => i.getAsFile());
  if (!fs.length) return;
  if ($("vungKQ").classList.contains("an")) { fileHD = new File([fs[0]], "anh-hoa-don.png", { type: fs[0].type }); veFileHD(); }
  else themAnhHIS(fs.map((f, i) => new File([f], `anh-HIS-${anhHIS.length + i + 1}.png`, { type: f.type })));
});
function themAnhHIS(fs) { anhHIS.push(...fs); veAnhHIS(); }
function veAnhHIS() {
  $("dsHIS").innerHTML = anhHIS.map((f, i) => `<div class="f"><img src="${URL.createObjectURL(f)}"> Ảnh ${i + 1} <span class="x" onclick="anhHIS.splice(${i},1);veAnhHIS()">✕</span></div>`).join("");
  $("nutCham").disabled = !anhHIS.length || !PHIEU.length;
}

// ================= BƯỚC 1: ĐỌC HÓA ĐƠN =================
async function docHoaDon() {
  if (!fileHD) return;
  $("nutDoc").disabled = true; $("chayDoc").classList.add("hien");
  try {
    const khoi = await khoiNoiDung(fileHD);
    HD = await goiClaude([khoi, { type: "text", text: "Đọc hóa đơn này và trả về đúng khuôn JSON." }], "hoa_don");
    xuLyHoaDon();
    $("vungKQ").classList.remove("an");
    $("kqCham").innerHTML = ""; anhHIS = []; veAnhHIS();
    $("vungKQ").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    alert(e.message);
  } finally {
    $("nutDoc").disabled = false; $("chayDoc").classList.remove("hien");
  }
}

function xuLyHoaDon() {
  const ncc = HD.nguoi_ban_ten;
  DONG = HD.dong.map((d, i) => {
    const dong = { ...d, _i: i };
    if (dong.thue_suat === null || dong.thue_suat === undefined) dong.thue_suat = HD.thue_suat_chung ?? 0;
    if ((dong.thanh_tien === null || dong.thanh_tien === undefined) && dong.don_gia) dong.thanh_tien = lamTron(dong.so_luong * dong.don_gia, 0);
    if (dong.thanh_tien === null || dong.thanh_tien === undefined) dong.thanh_tien = 0;
    dong.ung_vien = timHIS(dong.ten_hang.replace(/\(?\s*h[aà]ng\s+khuy[eế]n\s+m[aạ]i[^)]*\)?/i, ""));
    const tv = thuVien()[khoaHoc(ncc, d.ten_hang, d.dvt)];
    let his = null;
    if (tv && HIS_THEO_MA.has(tv.ma)) his = HIS_THEO_MA.get(tv.ma);
    else if (dong.ung_vien[0] && dong.ung_vien[0].d >= 0.35) his = dong.ung_vien[0].h; // dưới 0,75 phải xác nhận
    dong.his = his;
    dong.khop = tv && his ? "hoc" : dong.ung_vien[0] ? dong.ung_vien[0].d : 0;
    const qd = deXuatQuyDoi(dong, his, ncc);
    dong.he_so = qd.heSo; dong.nguon_hs = qd.nguon; dong.xac_nhan = qd.chacChan && (dong.khop === "hoc" || dong.khop >= 0.75);
    dong.mua_truoc = lanMuaTruoc(ncc, d.ten_hang);
    if (his && laDVTLon(his.dvt)) dong.xac_nhan = false;
    dong._tu_dong = dong.xac_nhan; // tự xác nhận – sẽ bỏ nếu giá lệch nhiều sau khi gộp khuyến mại
    return dong;
  });
  veThongTinChung();
  tinhLai();
}

function veThongTinChung() {
  const n = timNCC(HD.nguoi_ban_ten);
  const o = (nhan, gt) => `<div class="o"><label>${nhan}</label><div>${gt || '<span class="mo">—</span>'}</div></div>`;
  $("ttChung").innerHTML = [
    o("Nhà cung cấp (Đơn vị giao)", esc(HD.nguoi_ban_ten) + "<br>" + (n ? `<span class="nhan n-luc">NCC quen · ${n.so_dong} dòng hàng năm nay</span>` : `<span class="nhan n-vang">NCC mới – chưa mua năm nay</span>`)),
    o("MST nhà cung cấp", esc(HD.nguoi_ban_mst)),
    o("Ký hiệu", esc(HD.ky_hieu)),
    o("Số hóa đơn (Số HĐ trên HIS)", HD.so_hoa_don ? `<span style="font-size:17px">${esc(HD.so_hoa_don)}</span>` : '<span class="nhan n-do">Chưa cấp số</span>'),
    o("Ngày hóa đơn (Ngày HĐ trên HIS)", `<span style="font-size:17px">${esc(ngayChuan(HD.ngay_hoa_don))}</span>`),
    o("Người mua / MST", esc(HD.nguoi_mua_ten) + " · " + esc(HD.nguoi_mua_mst)),
    o("Cộng tiền hàng (chưa VAT)", soVN(HD.tong_tien_hang)),
    o("Tiền thuế GTGT", soVN(HD.tien_thue)),
    o("Tổng thanh toán", `<span style="font-size:17px">${soVN(HD.tong_thanh_toan)}</span>`),
  ].join("");
}

function kiemTraHoaDon() {
  const kq = []; const cd = caiDat();
  const them = (loai, s) => kq.push({ loai, s });
  if (!HD.so_hoa_don || !chiSo(HD.so_hoa_don)) them("loi", "Hóa đơn <b>chưa có số</b> (Chưa cấp số). Đề nghị NCC gửi bản hóa đơn đã cấp số trước khi nhập HIS.");
  if (cd.mst && chiSo(HD.nguoi_mua_mst) !== chiSo(cd.mst)) them("loi", `MST người mua trên hóa đơn (${esc(HD.nguoi_mua_mst) || "trống"}) khác MST Việt Pháp (${esc(cd.mst)}).`);
  if (!timNCC(HD.nguoi_ban_ten)) them("canh", "Nhà cung cấp chưa có trong sổ mua hàng năm nay – kiểm tra kỹ tên Đơn vị giao trên HIS.");
  // từng dòng: SL x ĐG = TT
  HD.dong.forEach((d, i) => {
    if (d.don_gia && d.thanh_tien && Math.abs(d.so_luong * d.don_gia - d.thanh_tien - (d.chiet_khau ? -d.chiet_khau : 0)) > Math.max(2, d.thanh_tien * 0.0005) && !d.chiet_khau)
      them("canh", `Dòng ${i + 1}: Số lượng × Đơn giá (${soVN(d.so_luong * d.don_gia, 0)}) khác Thành tiền (${soVN(d.thanh_tien)}). Xem lại hóa đơn gốc.`);
    if (d.chiet_khau) them("canh", `Dòng ${i + 1} có chiết khấu ${soVN(d.chiet_khau)} – dùng Thành tiền sau chiết khấu để nhập.`);
  });
  const tong = HD.dong.reduce((s, d) => s + (d.thanh_tien || 0), 0);
  if (HD.tong_tien_hang !== null && Math.abs(tong - HD.tong_tien_hang + (HD.chiet_khau_tong || 0)) > HD.dong.length + 1)
    them("loi", `Tổng các dòng (${soVN(tong, 0)}) không khớp Cộng tiền hàng (${soVN(HD.tong_tien_hang)}). AI có thể đọc sót – kiểm tra lại.`);
  else them("dat", `Tổng các dòng khớp Cộng tiền hàng: ${soVN(tong, 0)} đ (${HD.dong.length} dòng).`);
  const mucThue = [...new Set(DONG.map((d) => d.thue_suat))];
  if (mucThue.length > 1) them("canh", `Hóa đơn có ${mucThue.length} mức thuế (${mucThue.map((x) => x + "%").join(", ")}). HIS chỉ có 1 ô Thuế cho mỗi phiếu → <b>nhập thành ${mucThue.length} phiếu</b>, mỗi phiếu một mức thuế.`);
  const km = DONG.filter((d) => d.khuyen_mai);
  if (km.length) them("canh", `Có ${km.length} dòng hàng khuyến mại. ${$("gopKM").checked ? "Đã gộp số lượng vào dòng cùng mặt hàng (giữ nguyên thành tiền)." : "Đang để thành dòng riêng giá 0."}`);
  const chuaCo = PHIEU.flatMap((p) => p.dong).filter((d) => !d.his);
  if (chuaCo.length) them("loi", `<b>${chuaCo.length} mặt hàng chưa có trong danh mục HIS</b>: ${chuaCo.map((d) => esc(d.ten_hang)).join("; ")}. Tạo mới trong thư viện HIS trước (file Excel có sheet "Tao moi HIS"), rồi chọn lại mã.`);
  const dvtLon = PHIEU.flatMap((p) => p.dong).filter((d) => d.his && laDVTLon(d.his.dvt));
  if (dvtLon.length) them("loi", `${dvtLon.length} mặt hàng trên HIS đang để ĐVT là <b>${[...new Set(dvtLon.map((d) => d.his.dvt))].join(", ")}</b> – chưa phải đơn vị nhỏ nhất: ${dvtLon.map((d) => esc(d.his.ten)).join("; ")}. Theo nguyên tắc phải tạo mã HIS với đơn vị nhỏ nhất (Cái, Viên…) rồi nhập theo mã đó.`);
  const chuaXN = PHIEU.flatMap((p) => p.dong).filter((d) => d.his && !d.xac_nhan);
  if (chuaXN.length) them("canh", `${chuaXN.length} dòng cần xác nhận mã HIS / hệ số quy đổi (dòng nền vàng).`);
  if (HD.ghi_chu) them("canh", "AI ghi chú: " + esc(HD.ghi_chu));
  return kq;
}

// ================= TÍNH TOÁN + GỘP =================
function tinhDong(d) {
  const tp = +caiDat().thapPhan;
  d.sl_nho = lamTron(d.so_luong * (+d.he_so || 1), 4);
  d.dg_truoc = d.sl_nho ? lamTron(d.thanh_tien / d.sl_nho, tp) : 0;
  d.dg_sau = lamTron(d.dg_truoc * (1 + (d.thue_suat || 0) / 100), tp);
  d.tt_sau = lamTron(d.thanh_tien * (1 + (d.thue_suat || 0) / 100), 0);
  const giaCu = d.his && d.his.gia.length ? d.his.gia : null;
  d.lech = null;
  if (giaCu && d.dg_sau) {
    const gan = giaCu.reduce((a, b) => (Math.abs(b - d.dg_sau) < Math.abs(a - d.dg_sau) ? b : a));
    d.gia_cu = gan; d.lech = (d.dg_sau - gan) / gan;
  }
}
function tinhLai() {
  DONG.forEach(tinhDong);
  // gộp khuyến mại
  let ds = DONG.map((d) => ({ ...d, _goc: [d._i], sl_km: 0 }));
  if ($("gopKM").checked) {
    const giu = [];
    for (const d of ds) {
      if (d.khuyen_mai && !d.thanh_tien) {
        const cha = giu.find((x) => !x.khuyen_mai && ((x.his && d.his && x.his.ma === d.his.ma) || giongNhau(x.ten_hang, d.ten_hang) > 0.8) && x.thue_suat === d.thue_suat);
        if (cha) {
          const hs = (+d.he_so || 1) / (+cha.he_so || 1);
          cha.so_luong = lamTron(cha.so_luong + d.so_luong * hs, 4);
          cha.sl_km += d.so_luong; cha._goc.push(d._i);
          continue;
        }
      }
      giu.push(d);
    }
    ds = giu;
  }
  ds.forEach(tinhDong);
  ds.forEach((d) => {
    const g = DONG[d._i];
    if (g._tu_dong && d.lech !== null && Math.abs(d.lech) > 0.25) g.xac_nhan = false;
    g._tu_dong = false;
  });
  const nhom = new Map();
  ds.forEach((d) => { if (!nhom.has(d.thue_suat)) nhom.set(d.thue_suat, []); nhom.get(d.thue_suat).push(d); });
  PHIEU = [...nhom.entries()].map(([vat, dong], i) => ({ vat, dong, ten: `Phiếu ${i + 1} – thuế ${vat}%` }));
  veBang();
  const kt = kiemTraHoaDon();
  $("dsKiemTra").innerHTML = kt.map((k) => `<li class="${k.loai}">${k.loai === "dat" ? "✔" : k.loai === "loi" ? "✘" : "⚠"} ${k.s}</li>`).join("");
  const opt = PHIEU.map((p, i) => `<option value="${i}">${p.ten} (${p.dong.length} dòng)</option>`).join("");
  $("chonPhieuCopy").innerHTML = opt; $("phieuCham").innerHTML = opt;
  $("chonPhieuCopy").classList.toggle("an", PHIEU.length < 2); $("nhanPhieuCham").classList.toggle("an", PHIEU.length < 2);
  veAnhHIS();
}

// ================= VẼ BẢNG =================
function veBang() {
  if (!danhSachHIS) {
    danhSachHIS = document.createElement("datalist"); danhSachHIS.id = "dlHIS";
    danhSachHIS.innerHTML = HIS.map((h) => `<option value="${esc(h.ma)}">${esc(h.ten)} · ${esc(h.dvt)}</option>`).join("");
    document.body.appendChild(danhSachHIS);
  }
  const tp = +caiDat().thapPhan;
  let html = `<tr><th>#</th><th>Tên hàng trên hóa đơn</th><th>ĐVT HĐ</th><th>SL HĐ</th><th>Đơn giá HĐ</th><th>Thành tiền (chưa VAT)</th><th>VAT</th><th>Lô / HSD</th>
    <th class="his">Mã HIS</th><th class="his">Tên trên HIS</th><th class="his">ĐVT nhỏ nhất</th><th class="his">Hệ số</th><th class="his">SL nhỏ nhất</th><th class="his">Đơn giá chưa VAT</th><th class="his">Đơn giá gồm VAT</th><th>So giá nhập cũ</th><th>Xác nhận</th></tr>`;
  PHIEU.forEach((p, ip) => {
    if (PHIEU.length > 1) html += `<tr><td colspan="17" style="background:#dfe9f5;font-weight:700">${p.ten}</td></tr>`;
    p.dong.forEach((d, i) => {
      const goc = DONG[d._i];
      const lechLon = d.lech !== null && Math.abs(d.lech) > 0.25;
      const lop = !d.his || lechLon || laDVTLon(d.his.dvt) ? "r-do" : !d.xac_nhan ? "r-vang" : "";
      const uv = goc.ung_vien.map((u) => `<option value="${esc(u.h.ma)}" ${d.his && d.his.ma === u.h.ma ? "selected" : ""}>${esc(u.h.ma)} · ${esc(u.h.ten)} (${esc(u.h.dvt)}) ${Math.round(u.d * 100)}%</option>`).join("");
      const daCoTrongUV = d.his && goc.ung_vien.some((u) => u.h.ma === d.his.ma);
      html += `<tr class="${lop}">
        <td>${i + 1}</td>
        <td>${esc(d.ten_hang)}${d.sl_km ? `<br><span class="nhan n-xanh">+ ${soVN(d.sl_km)} ${esc(d.dvt)} khuyến mại</span>` : d.khuyen_mai ? '<br><span class="nhan n-xanh">Khuyến mại</span>' : ""}
          ${goc.mua_truoc ? `<div class="mo">Lần trước (${esc(goc.mua_truoc.ngay)}): ${soVN(goc.mua_truoc.gia)}đ/${esc(goc.mua_truoc.dvt)}</div>` : ""}</td>
        <td>${esc(d.dvt)}</td><td class="so">${soVN(goc.so_luong)}</td><td class="so">${soVN(d.don_gia)}</td><td class="so">${soVN(d.thanh_tien)}</td><td class="so">${d.thue_suat}%</td>
        <td>${esc(d.so_lo)}${d.han_dung ? "<br>" + esc(d.han_dung) : ""}</td>
        <td class="his" style="min-width:190px">
          <select onchange="doiMa(${d._i}, this.value)">
            ${uv}${d.his && !daCoTrongUV ? `<option value="${esc(d.his.ma)}" selected>${esc(d.his.ma)} · ${esc(d.his.ten)}</option>` : ""}
            <option value="" ${!d.his ? "selected" : ""}>— Chưa có trong HIS / chọn khác —</option>
          </select>
          <input list="dlHIS" placeholder="Gõ mã hoặc tìm tên…" style="margin-top:3px" onchange="doiMa(${d._i}, this.value)">
        </td>
        <td class="his">${d.his ? esc(d.his.ten) : '<span class="nhan n-do">Chưa có – cần tạo mới</span>'}</td>
        <td class="his">${d.his ? `<b>${esc(d.his.dvt)}</b>${laDVTLon(d.his.dvt) ? '<br><span class="nhan n-do">Chưa phải ĐV nhỏ nhất</span>' : ""}` : esc(goc.dvt_nho_nhat_goi_y)}</td>
        <td class="his"><input class="hs" type="number" min="0" step="any" value="${goc.he_so}" onchange="doiHeSo(${d._i}, this.value)"><div class="mo">${esc(goc.nguon_hs)}</div></td>
        <td class="his so"><b>${soVN(d.sl_nho)}</b></td>
        <td class="his so"><b>${soVN(d.dg_truoc, tp)}</b></td>
        <td class="his so">${soVN(d.dg_sau, tp)}</td>
        <td class="so">${d.lech === null ? '<span class="mo">chưa có</span>' : `${soVN(d.gia_cu, 2)}<br><span class="${Math.abs(d.lech) > 0.25 ? "sai" : "mo"}">${d.lech > 0 ? "+" : ""}${Math.round(d.lech * 100)}%</span>`}</td>
        <td style="text-align:center"><input type="checkbox" style="width:auto" ${goc.xac_nhan ? "checked" : ""} ${d.his ? "" : "disabled"} onchange="xacNhan(${d._i}, this.checked)"></td>
      </tr>`;
    });
  });
  $("bangHang").innerHTML = html;
}
function doiMa(i, ma) {
  const d = DONG[i];
  ma = (ma || "").trim();
  if (ma && !HIS_THEO_MA.has(ma)) return alert("Không thấy mã " + ma + " trong danh mục HIS.");
  d.his = ma ? HIS_THEO_MA.get(ma) : null;
  const qd = deXuatQuyDoi(d, d.his, HD.nguoi_ban_ten);
  d.he_so = qd.heSo; d.nguon_hs = qd.nguon; d.xac_nhan = false;
  tinhLai();
}
function doiHeSo(i, v) { const d = DONG[i]; d.he_so = +v || 1; d.nguon_hs = "Nhân viên nhập"; d.xac_nhan = false; tinhLai(); }
function xacNhan(i, co) {
  const d = DONG[i]; d.xac_nhan = co;
  if (co && d.his) {
    const tv = thuVien();
    tv[khoaHoc(HD.nguoi_ban_ten, d.ten_hang, d.dvt)] = { ma: d.his.ma, he_so: +d.he_so, ten: d.ten_hang, dvt: d.dvt, ncc: HD.nguoi_ban_ten, ngay: new Date().toLocaleDateString("vi-VN") };
    luuThuVien(tv);
  }
  tinhLai();
}

// ================= COPY / EXCEL =================
const TEN_COT = { ma: "Mã số", ten: "Tên thuốc - vật tư", dvt: "ĐVT", so_dk: "Số ĐK", so_lo: "Lô SX", han_dung: "HSD", sl: "Số lượng", dg_truoc: "Đơn giá (chưa VAT)", dg_sau: "Đơn giá (gồm VAT)", thanh_tien: "Thành tiền (chưa VAT)", thanh_tien_sau: "Thành tiền (gồm VAT)", vat: "VAT %" };
function giaTriCot(d, k) {
  switch (k) {
    case "ma": return d.his ? d.his.ma : "";
    case "ten": return d.his ? d.his.ten : d.ten_hang;
    case "dvt": return d.his ? d.his.dvt : DONG[d._i].dvt_nho_nhat_goi_y;
    case "so_dk": return d.so_dk || ""; case "so_lo": return d.so_lo || ""; case "han_dung": return d.han_dung || "";
    case "sl": return d.sl_nho; case "dg_truoc": return d.dg_truoc; case "dg_sau": return d.dg_sau;
    case "thanh_tien": return d.thanh_tien; case "thanh_tien_sau": return d.tt_sau; case "vat": return d.thue_suat;
    default: return "";
  }
}
function canhBaoTruocXuat() {
  const ds = PHIEU.flatMap((p) => p.dong);
  const thieu = ds.filter((d) => !d.his).length, chua = ds.filter((d) => d.his && !d.xac_nhan).length;
  if (thieu || chua) return confirm(`Còn ${thieu} mặt hàng chưa có mã HIS và ${chua} dòng chưa xác nhận.\nVẫn tiếp tục?`);
  return true;
}
function saoChep() {
  if (!canhBaoTruocXuat()) return;
  const p = PHIEU[+$("chonPhieuCopy").value || 0];
  const cot = caiDat().cot.split(",").map((s) => s.trim()).filter(Boolean);
  const tp = +caiDat().thapPhan;
  const dongTxt = p.dong.map((d) => cot.map((k) => {
    const v = giaTriCot(d, k);
    return typeof v === "number" ? String(k === "dg_truoc" || k === "dg_sau" ? lamTron(v, tp) : v).replace(".", ",") : String(v).replace(/\t|\n/g, " ");
  }).join("\t")).join("\r\n");
  navigator.clipboard.writeText(dongTxt).then(
    () => { $("ttCopy").textContent = `Đã copy ${p.dong.length} dòng (${cot.map((k) => TEN_COT[k] || k).join(" | ")}). Sang HIS bấm vào ô đầu tiên rồi Ctrl+V.`; },
    () => alert("Không copy được. Hãy dùng nút Xuất Excel.")
  );
}

function xuatExcel() {
  if (!canhBaoTruocXuat()) return;
  const sheets = [];
  PHIEU.forEach((p, i) => {
    const r = [
      ["PHIẾU NHẬP HÓA ĐƠN HIS" + (PHIEU.length > 1 ? ` – ${p.ten}` : "")],
      ["Đơn vị giao", HD.nguoi_ban_ten], ["MST NCC", HD.nguoi_ban_mst], ["Ký hiệu", HD.ky_hieu],
      ["Số HĐ", HD.so_hoa_don], ["Ngày HĐ", ngayChuan(HD.ngay_hoa_don)], ["Thuế (%)", p.vat],
      ["Tổng tiền phiếu (chưa VAT)", p.dong.reduce((s, d) => s + d.thanh_tien, 0)],
      ["Tổng tiền phiếu (gồm VAT)", p.dong.reduce((s, d) => s + d.tt_sau, 0)],
      ["Tổng thanh toán cả hóa đơn", HD.tong_thanh_toan],
      [],
      ["STT", "Mã số HIS", "Tên thuốc - vật tư (HIS)", "ĐVT nhỏ nhất", "Số ĐK", "Lô SX", "HSD", "Số lượng (nhỏ nhất)", "Đơn giá chưa VAT", "Đơn giá gồm VAT", "Thành tiền chưa VAT", "Thành tiền gồm VAT", "VAT %",
        "Tên trên hóa đơn", "ĐVT hóa đơn", "SL hóa đơn", "Đơn giá hóa đơn", "Hệ số quy đổi", "Khuyến mại gộp", "Ghi chú"],
    ];
    p.dong.forEach((d, j) => r.push([j + 1, giaTriCot(d, "ma"), giaTriCot(d, "ten"), giaTriCot(d, "dvt"), d.so_dk, d.so_lo, d.han_dung, d.sl_nho, d.dg_truoc, d.dg_sau, d.thanh_tien, d.tt_sau, d.thue_suat,
      d.ten_hang, d.dvt, DONG[d._i].so_luong, d.don_gia, +DONG[d._i].he_so, d.sl_km || "", !d.his ? "CHƯA CÓ TRONG HIS – TẠO MỚI" : !DONG[d._i].xac_nhan ? "Chưa xác nhận" : ""]));
    sheets.push({ ten: PHIEU.length > 1 ? `Nhap HIS ${i + 1} (${p.vat}%)` : "Nhap HIS", dong: r, rong: [5, 12, 40, 10, 12, 12, 12, 12, 14, 14, 15, 15, 7, 45, 9, 9, 13, 9, 9, 28], dauBang: 12 });
  });
  const moi = PHIEU.flatMap((p) => p.dong).filter((d) => !d.his);
  if (moi.length) {
    const r = [["MẶT HÀNG CẦN TẠO MỚI TRONG DANH MỤC HIS"], [], ["STT", "Tên hàng (theo hóa đơn)", "Quy cách", "ĐVT nhỏ nhất (gợi ý)", "Hệ số (1 ĐVT HĐ = ? ĐVT nhỏ)", "ĐVT hóa đơn", "Nước SX", "Số ĐK", "Nhà cung cấp", "Đơn giá chưa VAT / ĐVT nhỏ"]];
    moi.forEach((d, j) => r.push([j + 1, d.ten_hang, d.quy_cach, d.dvt_nho_nhat_goi_y, +DONG[d._i].he_so, d.dvt, d.nuoc_sx, d.so_dk, HD.nguoi_ban_ten, d.dg_truoc]));
    sheets.push({ ten: "Tao moi HIS", dong: r, rong: [5, 50, 22, 14, 14, 10, 12, 14, 40, 16], dauBang: 3 });
  }
  const r2 = [["DỮ LIỆU GỐC TRÊN HÓA ĐƠN"], [], ["STT", "Tên hàng", "ĐVT", "Số lượng", "Đơn giá", "Thành tiền", "Thuế suất", "Tiền thuế", "Số lô", "Hạn dùng", "Khuyến mại"]];
  HD.dong.forEach((d, j) => r2.push([j + 1, d.ten_hang, d.dvt, d.so_luong, d.don_gia, d.thanh_tien, d.thue_suat, d.tien_thue, d.so_lo, d.han_dung, d.khuyen_mai ? "Có" : ""]));
  r2.push([], ["", "Cộng tiền hàng", "", "", "", HD.tong_tien_hang], ["", "Tiền thuế", "", "", "", HD.tien_thue], ["", "Tổng thanh toán", "", "", "", HD.tong_thanh_toan]);
  sheets.push({ ten: "Hoa don goc", dong: r2, rong: [5, 50, 9, 10, 13, 14, 9, 12, 12, 12, 10], dauBang: 3 });
  const ten = `NhapHIS_${(HD.nguoi_ban_ten || "NCC").replace(/^C[ôo]ng ty\s+(TNHH|CP|cổ phần)?\s*/i, "").slice(0, 25)}_${HD.so_hoa_don || "chuacapso"}.xlsx`.replace(/[\\/:*?"<>|]/g, "");
  taiXuong(taoXLSX(sheets), ten);
}

// ---- Tạo file .xlsx không cần thư viện ngoài ----
function taoXLSX(sheets) {
  const enc = new TextEncoder();
  const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  const tenCot = (n) => { let s = ""; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const files = [];
  sheets.forEach((sh, si) => {
    let xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${sh.dauBang}" topLeftCell="A${sh.dauBang + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`;
    sh.rong.forEach((w, i) => (xml += `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`));
    xml += `</cols><sheetData>`;
    sh.dong.forEach((r, ri) => {
      xml += `<row r="${ri + 1}">`;
      r.forEach((v, ci) => {
        if (v === null || v === undefined || v === "") return;
        const ref = tenCot(ci) + (ri + 1);
        const s = ri === 0 ? 1 : ri + 1 === sh.dauBang ? 2 : typeof v === "number" ? 3 : 0;
        if (typeof v === "number" && isFinite(v)) xml += `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
        else xml += `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      });
      xml += `</row>`;
    });
    xml += `</sheetData></worksheet>`;
    files.push([`xl/worksheets/sheet${si + 1}.xml`, xml]);
  });
  files.push(["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`]);
  files.push(["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.ten.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`]);
  files.push(["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
  files.push(["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.####"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE8F5"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" fontId="2" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  return nenZip(files.map(([ten, nd]) => [ten, enc.encode(nd)]));
}
const BANG_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = BANG_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function nenZip(files) {
  const enc = new TextEncoder(); const phan = []; const muc = []; let off = 0;
  for (const [ten, du] of files) {
    const tb = enc.encode(ten), crc = crc32(du);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint32(14, crc, true); h.setUint32(18, du.length, true); h.setUint32(22, du.length, true); h.setUint16(26, tb.length, true);
    phan.push(new Uint8Array(h.buffer), tb, du);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, du.length, true); c.setUint32(24, du.length, true); c.setUint16(28, tb.length, true); c.setUint32(42, off, true);
    muc.push(new Uint8Array(c.buffer), tb);
    off += 30 + tb.length + du.length;
  }
  const kichCD = muc.reduce((s, a) => s + a.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, kichCD, true); e.setUint32(16, off, true);
  return new Blob([...phan, ...muc, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
function taiXuong(blob, ten) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = ten; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ================= BƯỚC 4: CHẤM ĐIỂM =================
function gan(a, b, tuyet, tuongDoi) { if (a === null || a === undefined || b === null || b === undefined || isNaN(a) || isNaN(b)) return false; return Math.abs(a - b) <= Math.max(tuyet, Math.abs(b) * tuongDoi); }
async function chamDiem() {
  const p = PHIEU[+$("phieuCham").value || 0];
  if (!p || !anhHIS.length) return;
  $("nutCham").disabled = true; $("chayCham").classList.add("hien");
  try {
    const noiDung = [];
    for (const f of anhHIS) noiDung.push(await khoiNoiDung(f));
    noiDung.push({ type: "text", text: `Đây là ${anhHIS.length} ảnh chụp màn hình HIS của cùng một phiếu nhập. Chép lại đúng khuôn JSON.` });
    const S = await goiClaude(noiDung, "man_hinh_his");
    veKetQuaCham(soSanh(p, S), S, p);
  } catch (e) { alert(e.message); }
  finally { $("nutCham").disabled = false; $("chayCham").classList.remove("hien"); }
}

function soSanh(p, S) {
  const muc = []; // {nhom, ten, dung, mongDoi, thucTe, khongThay}
  const them = (nhom, ten, dung, mongDoi, thucTe, khongThay = false) => muc.push({ nhom, ten, dung, mongDoi, thucTe, khongThay });
  const tp = +caiDat().thapPhan;
  // ---- Đầu phiếu ----
  them("Đầu phiếu", "Số HĐ", !!HD.so_hoa_don && chiSo(S.so_hd) === chiSo(HD.so_hoa_don), HD.so_hoa_don, S.so_hd, !S.so_hd);
  them("Đầu phiếu", "Ngày HĐ", ngayChuan(S.ngay_hd) === ngayChuan(HD.ngay_hoa_don), ngayChuan(HD.ngay_hoa_don), S.ngay_hd, !S.ngay_hd);
  them("Đầu phiếu", "Đơn vị giao", giongNhau(S.don_vi_giao, HD.nguoi_ban_ten) >= 0.6 || chuanHoa(HD.nguoi_ban_ten).includes(chuanHoa(S.don_vi_giao).replace(/\s*\.+$/, "")) && chuanHoa(S.don_vi_giao).length > 10, HD.nguoi_ban_ten, S.don_vi_giao, !S.don_vi_giao);
  them("Đầu phiếu", "Thuế (%)", S.thue_suat !== null && +S.thue_suat === +p.vat, p.vat + "%", S.thue_suat === null ? "" : S.thue_suat + "%", S.thue_suat === null);
  if (S.tong_tien !== null && S.tong_tien !== undefined && S.tong_tien !== 0) {
    const t1 = p.dong.reduce((s, d) => s + d.thanh_tien, 0), t2 = p.dong.reduce((s, d) => s + d.tt_sau, 0);
    them("Đầu phiếu", "Tổng tiền", gan(S.tong_tien, t1, 2, 0.0002) || gan(S.tong_tien, t2, 2, 0.0002), `${soVN(t1)} (chưa VAT) hoặc ${soVN(t2)} (gồm VAT)`, soVN(S.tong_tien));
  }
  // ---- Ghép dòng ----
  const conLai = S.dong.map((d, i) => ({ ...d, _i: i }));
  const ghep = p.dong.map((d) => {
    let k = -1;
    if (d.his) k = conLai.findIndex((s) => s.ma_so && s.ma_so.trim().toLowerCase() === d.his.ma.toLowerCase());
    if (k < 0) {
      let tot = -1, dt = 0.5;
      conLai.forEach((s, j) => { const g = giongNhau(s.ten, d.his ? d.his.ten : d.ten_hang); if (g > dt) { dt = g; tot = j; } });
      k = tot;
    }
    return { d, s: k >= 0 ? conLai.splice(k, 1)[0] : null };
  });
  ghep.forEach(({ d, s }, i) => {
    const nhom = `Dòng ${i + 1}: ${d.his ? d.his.ten : d.ten_hang}`;
    if (!s) { them(nhom, "Có trên HIS", false, "Có dòng này", "Không thấy trên ảnh"); return; }
    if (d.his) them(nhom, "Mã số", (s.ma_so || "").trim().toLowerCase() === d.his.ma.toLowerCase(), d.his.ma, s.ma_so, !s.ma_so);
    const dvtMong = d.his ? d.his.dvt : DONG[d._i].dvt_nho_nhat_goi_y;
    them(nhom, "ĐVT nhỏ nhất", dvtChuan(s.dvt) === dvtChuan(dvtMong), dvtMong, s.dvt, !s.dvt);
    them(nhom, "Số lượng (đơn vị nhỏ nhất)", gan(s.so_luong, d.sl_nho, 0.001, 0), soVN(d.sl_nho), soVN(s.so_luong), s.so_luong === null);
    const mot = 1 / Math.pow(10, tp);
    const dgDung = gan(s.don_gia, d.dg_truoc, mot * 1.01 + 0.011, 0.00002) || gan(s.don_gia, d.dg_sau, mot * 1.01 + 0.011, 0.00002);
    them(nhom, "Đơn giá", dgDung, `${soVN(d.dg_truoc, tp)} (chưa VAT) / ${soVN(d.dg_sau, tp)} (gồm VAT)`, soVN(s.don_gia, 4), s.don_gia === null);
    if (s.thanh_tien !== null && s.thanh_tien !== undefined)
      them(nhom, "Thành tiền", gan(s.thanh_tien, d.thanh_tien, 2, 0.0001) || gan(s.thanh_tien, d.tt_sau, 2, 0.0001), `${soVN(d.thanh_tien)} (chưa VAT) / ${soVN(d.tt_sau)} (gồm VAT)`, soVN(s.thanh_tien));
    if (d.so_lo) them(nhom, "Lô SX", chuanHoa(s.so_lo).replace(/ /g, "") === chuanHoa(d.so_lo).replace(/ /g, ""), d.so_lo, s.so_lo, !s.so_lo);
    if (d.han_dung) them(nhom, "HSD", ngayChuan(s.han_dung) === ngayChuan(d.han_dung) || chiSo(s.han_dung) === chiSo(d.han_dung), d.han_dung, s.han_dung, !s.han_dung);
  });
  conLai.forEach((s) => them("Dòng thừa", s.ten || s.ma_so, false, "Không có trên hóa đơn", `${s.ma_so} · ${s.ten} · SL ${soVN(s.so_luong)}`));
  return muc;
}

function veKetQuaCham(muc, S, p) {
  const tinh = muc.filter((m) => !m.khongThay);
  const dung = tinh.filter((m) => m.dung).length;
  const diem = tinh.length ? Math.round((dung / tinh.length) * 1000) / 10 : 0;
  const khongThay = muc.filter((m) => m.khongThay);
  const sai = tinh.filter((m) => !m.dung);
  const datHet = sai.length === 0 && khongThay.length === 0;
  let html = `<div class="ket-qua">
    <div class="diem ${datHet ? "ok" : "sai"}">${diem}%</div>
    <div><div style="font-size:16px;font-weight:700" class="${datHet ? "ok" : "sai"}">${datHet ? "✔ Đã nhập chính xác 100%" : sai.length ? `✘ Có ${sai.length} chỗ sai` : "⚠ Chưa kiểm tra đủ"}</div>
    <div class="mo">${dung}/${tinh.length} ô đúng${khongThay.length ? ` · ${khongThay.length} ô không nhìn thấy trên ảnh (chụp thêm ảnh có các cột đó)` : ""}</div></div></div>`;
  if (sai.length) html += `<ul class="kt">${sai.map((m) => `<li class="loi">✘ <b>${esc(m.nhom)}</b> – ${esc(m.ten)}: cần <b>${esc(m.mongDoi)}</b>, trên HIS đang là <b>${esc(m.thucTe || "(trống)")}</b></li>`).join("")}</ul>`;
  if (khongThay.length) html += `<ul class="kt">${khongThay.map((m) => `<li class="canh">⚠ <b>${esc(m.nhom)}</b> – ${esc(m.ten)}: không nhìn thấy trên ảnh (cần ${esc(m.mongDoi)})</li>`).join("")}</ul>`;
  if (S.ghi_chu) html += `<div class="mo" style="margin-top:6px">AI ghi chú về ảnh: ${esc(S.ghi_chu)}</div>`;
  html += `<details style="margin-top:10px"><summary>Xem bảng đối chiếu đầy đủ</summary><div class="cuon"><table><tr><th>Phần</th><th>Ô</th><th>Phải là</th><th>Trên HIS</th><th>Kết quả</th></tr>${muc.map((m) => `<tr><td>${esc(m.nhom)}</td><td>${esc(m.ten)}</td><td>${esc(m.mongDoi)}</td><td>${esc(m.thucTe)}</td><td>${m.khongThay ? '<span class="nhan n-vang">Không thấy</span>' : m.dung ? '<span class="nhan n-luc">Đúng</span>' : '<span class="nhan n-do">Sai</span>'}</td></tr>`).join("")}</table></div></details>`;
  $("kqCham").innerHTML = html;
  // lưu lịch sử
  const ls = JSON.parse(localStorage.getItem("vp_lich_su") || "[]");
  ls.unshift({ luc: new Date().toLocaleString("vi-VN"), nv: $("tenNV").value.trim(), ncc: HD.nguoi_ban_ten, so: HD.so_hoa_don, ngay: ngayChuan(HD.ngay_hoa_don), phieu: p.ten, so_dong: p.dong.length, diem, sai: sai.length, khong_thay: khongThay.length, chi_tiet: sai.map((m) => `${m.nhom} – ${m.ten}: cần ${m.mongDoi}, HIS ${m.thucTe || "trống"}`).join(" | ") });
  localStorage.setItem("vp_lich_su", JSON.stringify(ls.slice(0, 2000)));
}

// ================= CÀI ĐẶT / LỊCH SỬ =================
function moCaiDat() {
  const cd = caiDat();
  $("cdMST").value = cd.mst;
  $("cdThapPhan").value = cd.thapPhan; $("cdCot").value = cd.cot; $("cdMuc").value = cd.muc;
  $("soHoc").textContent = Object.keys(thuVien()).length;
  $("hopCaiDat").showModal();
}
function luuCaiDat() {
  const cd = { mst: $("cdMST").value.trim(), thapPhan: $("cdThapPhan").value, cot: $("cdCot").value.trim() || MAC_DINH.cot, muc: $("cdMuc").value };
  localStorage.setItem("vp_cai_dat", JSON.stringify(cd));
  $("hopCaiDat").close();
  if (HD) tinhLai();
}
function xuatThuVien() { taiXuong(new Blob([JSON.stringify(thuVien(), null, 1)], { type: "application/json" }), `thu_vien_quy_doi_${new Date().toISOString().slice(0, 10)}.json`); }
$("fileThuVien").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const moi = JSON.parse(await f.text());
    const tv = Object.assign(thuVien(), moi); luuThuVien(tv);
    $("soHoc").textContent = Object.keys(tv).length; alert(`Đã nạp. Thư viện có ${Object.keys(tv).length} mặt hàng.`);
  } catch { alert("File thư viện không đúng định dạng."); }
  e.target.value = "";
});
function lichSu() { try { return JSON.parse(localStorage.getItem("vp_lich_su") || "[]"); } catch { return []; } }
function moLichSu() {
  const ls = lichSu();
  $("bangLichSu").innerHTML = `<tr><th>Lúc chấm</th><th>Nhân viên</th><th>Nhà cung cấp</th><th>Số HĐ</th><th>Phiếu</th><th>Số dòng</th><th>Điểm</th><th>Lỗi</th></tr>` +
    (ls.length ? ls.map((x) => `<tr><td>${esc(x.luc)}</td><td>${esc(x.nv)}</td><td>${esc(x.ncc)}</td><td>${esc(x.so)}</td><td>${esc(x.phieu)}</td><td class="so">${x.so_dong}</td><td class="so ${x.diem === 100 && !x.khong_thay ? "ok" : "sai"}"><b>${x.diem}%</b></td><td style="font-size:12px">${esc(x.chi_tiet)}</td></tr>`).join("") : `<tr><td colspan="8" class="mo">Chưa có lần chấm nào.</td></tr>`);
  $("hopLichSu").showModal();
}
function xuatLichSu() {
  const r = [["LỊCH SỬ CHẤM ĐIỂM NHẬP HÓA ĐƠN HIS"], ["Lúc chấm", "Nhân viên", "Nhà cung cấp", "Số HĐ", "Ngày HĐ", "Phiếu", "Số dòng", "Điểm (%)", "Số chỗ sai", "Ô không thấy", "Chi tiết lỗi"]];
  lichSu().forEach((x) => r.push([x.luc, x.nv, x.ncc, x.so, x.ngay, x.phieu, x.so_dong, x.diem, x.sai, x.khong_thay, x.chi_tiet]));
  taiXuong(taoXLSX([{ ten: "Lich su", dong: r, rong: [18, 18, 40, 12, 12, 20, 8, 9, 9, 9, 80], dauBang: 2 }]), `lich_su_cham_diem_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
function xoaLichSu() { if (confirm("Xóa toàn bộ lịch sử chấm điểm trên máy này? Nên Xuất Excel lưu lại trước.")) { localStorage.removeItem("vp_lich_su"); moLichSu(); } }

// ================= KHỞI ĐỘNG =================
$("tenNV").value = localStorage.getItem("vp_ten_nv") || "";
$("tenNV").addEventListener("change", () => localStorage.setItem("vp_ten_nv", $("tenNV").value.trim()));
