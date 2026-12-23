/* Bảng giao việc — Việt Pháp. Giao diện giữ theo bản thử giao-viec.html; dữ
   liệu và phân quyền nằm ở máy chủ (api/giao-viec.js). Trang này không chứa
   mã đăng nhập và không gọi thẳng Supabase. */
const STATUS = {todo:"Chưa làm", doing:"Đang làm", wait:"Đang chờ", done:"Xong"};
const MODE_OK = "Dữ liệu dùng chung: mọi thay đổi được lưu và hiện cho quản lý.";
const REFRESH_MS = 30000;

let me = null;
let staff = [];
let tasks = [];
let pending = 0;          // số thao tác ghi chưa xong
let writeSeq = 0;         // tăng mỗi lần ghi, để bỏ kết quả tải lại đã cũ
let queue = Promise.resolve();
let tab = "team";         // quản lý: "mine" = việc của tôi, "team" = việc nhân viên
let renderLater = false; // danh sách cần vẽ lại nhưng đang hoãn
let renderTimer = 0;

const $ = id => document.getElementById(id);
const esc = s => String(s??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const today = () => fmtDate(new Date());
const isOver = t => t.deadline && t.deadline < today() && t.status !== "done";
const isUrgent = t => !!t.urged_at && t.status !== "done";
const PAGE_TITLE = document.title;
const person = id => staff.find(s=>s.id===id);
const isManager = () => !!me && me.role==="manager";
const isMineTab = () => isManager() && tab==="mine";
const partsOf = t => tasks.filter(x=>x.parent_id===t.id);
/** Tiến độ hiển thị: việc chính có gắn người thì lấy trung bình các phần. */
function progressOf(t, parts){
  if(!parts.length) return t.progress;
  return t.status==="done" ? 100 : Math.round(parts.reduce((s,p)=>s+p.progress,0)/parts.length);
}
function setMode(text){ $("mode").textContent = text; }

async function api(query, body){
  let res;
  try{
    res = await fetch("/api/giao-viec"+query, body
      ? {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)}
      : {});
  }catch(e){ throw new Error("Mất kết nối mạng."); }
  const data = await res.json().catch(()=>({}));
  if(!res.ok){
    const err = new Error(data.error || "Lỗi máy chủ ("+res.status+").");
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---- Đăng nhập -------------------------------------------------------------
function showLogin(msg){
  me = null; staff = []; tasks = [];
  // Xóa dữ liệu của người trước khỏi trang (máy dùng chung).
  document.title = PAGE_TITLE;
  ["list","urgentBox","weekBox","eff","report","codeOut","staffList"].forEach(id=>{ $(id).innerHTML = ""; });
  $("report").classList.add("hidden");
  $("copyBtn").classList.add("hidden");
  $("app").classList.add("hidden");
  $("login").classList.remove("hidden");
  $("code").value = "";
  $("loginErr").textContent = msg || "";
}

function showApp(){
  const isM = isManager();
  $("login").classList.add("hidden");
  $("app").classList.remove("hidden");
  $("whoami").textContent = me.name + (isM ? " (quản lý)" : " · " + me.dept);
  tab = "team";
  $("tabs").classList.toggle("hidden", !isM);
  applyTab();
  $("ownerLabel").textContent = isM ? "Giao cho" : "Người thực hiện";
  $("viewStaff").value = "";
  fillStaffOptions();
  if(isM) renderStaff();
}

function applyTab(){
  const team = isManager() && tab==="team";
  document.querySelectorAll("#tabs button").forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.tab===tab)));
  ["reportBox","effBox","staffBox","filterBox"].forEach(id=>$(id).classList.toggle("hidden", !team));
  $("ownerField").classList.toggle("hidden", isMineTab());
  $("addTitle").textContent = team ? "Giao việc mới" : isManager() ? "Lập kế hoạch của tôi" : "Lập kế hoạch cá nhân";
  $("addBtn").textContent = team ? "Giao việc" : "Thêm vào kế hoạch";
  $("addErr").textContent = "";
}

/** Nạp lại các ô chọn tên theo danh sách mới nhất, giữ nguyên lựa chọn đang có. */
function fillStaffOptions(){
  const isM = isManager();
  const all = staff.filter(s=>s.role==="staff");
  const opt = s=>`<option value="${esc(s.id)}">${esc(s.name)}${s.active?"":" (đã nghỉ)"}</option>`;
  const fill = (id, first, list)=>{
    const old = $(id).value;
    $(id).innerHTML = first + list.map(opt).join("");
    if(list.some(s=>s.id===old)) $(id).value = old;
  };
  // Quản lý phải tự chọn tên, tránh giao việc nhầm cho người đầu danh sách.
  fill("nOwner", isM ? `<option value="">— Chọn nhân viên —</option>` : "", all.filter(s=>s.active));
  fill("viewStaff", `<option value="">Tất cả nhân viên</option>`, all);
}

async function login(){
  const btn = $("loginBtn");
  if(btn.disabled) return;
  btn.disabled = true;
  $("loginErr").textContent = "";
  try{
    await api("", {action:"login", payload:{code:$("code").value}});
    await start();
  }catch(e){ $("loginErr").textContent = e.message; }
  btn.disabled = false;
}

async function logout(){
  try{ await api("", {action:"logout"}); }
  catch(e){
    if(e.status!==401){ setMode("Chưa thoát được: "+e.message+" Thử lại."); return; }
  }
  showLogin();
}

// ---- Dữ liệu ---------------------------------------------------------------
async function start(){
  const d = await api("");
  me = d.me; staff = d.staff; tasks = d.tasks;
  showApp();
  setMode(MODE_OK);
  render();
}

function onError(e){
  if(e.status===401){ showLogin("Phiên đăng nhập đã hết hạn. Nhập lại mã."); return; }
  setMode("Lỗi: "+e.message);
}

async function refresh(){
  if(!me || pending) return;
  const seq = writeSeq, who = me.id;
  try{
    const d = await api("");
    if(!me || me.id!==who || seq!==writeSeq) return;
    if(JSON.stringify(staff)!==JSON.stringify(d.staff)){
      staff = d.staff;
      fillStaffOptions();
      if(isManager() && !$("staffList").contains(document.activeElement)) renderStaff();
    }
    tasks = d.tasks;
    setMode(MODE_OK);
    softRender();
  }catch(e){ if(me && me.id===who) onError(e); }
}

/** Ghi lần lượt từng thao tác, để thao tác trước không đè lên thao tác sau. */
function send(body){
  pending++; writeSeq++;
  const p = queue.then(()=>api("", body));
  queue = p.catch(()=>{}).then(()=>{ pending--; });
  return p;
}

function update(id, field, value){
  const i = tasks.findIndex(x=>x.id===id);
  if(i<0) return;
  tasks[i] = {...tasks[i], [field]:value};
  if(field==="status" && value==="done") tasks[i].progress = 100;
  softRender();
  send({action:"update", payload:{id, field, value}}).then(d=>{
    if(!me) return;
    setMode(MODE_OK);
    // Còn thao tác khác đang chờ thì để lần ghi cuối cập nhật.
    const j = tasks.findIndex(x=>x.id===id);
    if(pending<=1 && j>=0){ tasks[j] = {...tasks[j], ...d.task}; softRender(); }
  }).catch(writeFailed);
}

function writeFailed(e){
  if(!me) return;
  if(e.status===401){ onError(e); return; }
  // Tải lại để màn hình khớp với dữ liệu thật, rồi mới báo lỗi.
  queue.then(refresh).then(()=>{ if(me) setMode("Không lưu được thay đổi: "+e.message); });
}

// ---- Hiển thị --------------------------------------------------------------
/** Đang gõ ghi chú / kéo tiến độ / chờ xác nhận xóa thì hoãn vẽ lại danh sách. */
function busy(){
  const a = document.activeElement;
  return !!document.querySelector('#list [data-armed="1"], #list .attach') || (a && $("list").contains(a));
}
/** Việc đang hiển thị theo thẻ. "Việc của tôi" gồm cả các phần đã gắn cho nhân viên. */
function shown(){
  if(!isManager()) return tasks;
  if(isMineTab()){
    const mine = new Set(tasks.filter(t=>t.owner===me.id).map(t=>t.id));
    return tasks.filter(t=>mine.has(t.id) || mine.has(t.parent_id));
  }
  const who = $("viewStaff").value;
  return tasks.filter(t=>who ? t.owner===who : t.owner!==me.id);
}
function softRender(){
  if(!me) return;
  renderUrgent(); renderStats(); renderWeek(shown());
  renderLater = true;
  renderSoon();
}
/** Chờ một nhịp rồi mới vẽ: rời ô ghi chú bằng cách bấm thẳng vào nút/ô khác
 * thì cú bấm đó phải xong trước, nếu không nó rơi vào phần tử đã bị thay. */
function renderSoon(){
  clearTimeout(renderTimer);
  renderTimer = setTimeout(()=>{ if(renderLater && me && !busy()) renderList(); }, 300);
}
function render(){ renderUrgent(); renderStats(); renderWeek(shown()); renderList(); }
$("list").addEventListener("focusout", renderSoon);

/** Báo đỏ đầu trang cho nhân viên: các việc bị nhắc gấp chưa bấm "Đã nhận". */
function renderUrgent(){
  const list = isManager() ? [] : tasks.filter(t=>isUrgent(t) && !t.urge_ack_at);
  document.title = (list.length ? `(${list.length}) VIỆC GẤP · ` : "") + PAGE_TITLE;
  $("urgentBox").classList.toggle("hidden", !list.length);
  const html = !list.length ? "" : `<h2>CẦN XỬ LÝ GẤP: ${list.length} việc</h2>` + list.map(t=>`<div class="item" data-uid="${esc(t.id)}">
    <div class="title"><strong>${esc(t.title)}</strong></div>
    <div class="meta">Hạn: ${esc(t.deadline||"—")} · Quản lý nhắc lúc ${fmtTime(t.urged_at)}</div>
    ${t.detail?`<div class="detail"><b>Yêu cầu chi tiết</b>${esc(t.detail)}</div>`:""}
    <button class="urgent" data-ack style="margin-top:8px">Đã nhận, xử lý ngay</button>
  </div>`).join("");
  // Chỉ thay khi khác, để cú bấm không rơi vào nút vừa bị vẽ lại.
  if($("urgentBox")._html!==html || !$("urgentBox").innerHTML){ $("urgentBox")._html = html; $("urgentBox").innerHTML = html; }
}
function fmtTime(iso){
  const d = new Date(iso), p = n=>String(n).padStart(2,"0");
  return `${p(d.getHours())}:${p(d.getMinutes())} ngày ${p(d.getDate())}/${p(d.getMonth()+1)}`;
}

function renderStats(){
  const all = shown();
  // Thẻ "Việc của tôi": đếm theo việc chính, riêng "Cần hỗ trợ" tính cả phần của nhân viên.
  stats(isMineTab() ? all.filter(t=>t.owner===me.id) : all);
  $("sHelp").textContent = all.filter(t=>t.help && t.status!=="done").length;
}
function stats(list){
  $("sTotal").textContent = list.length;
  $("sDoing").textContent = list.filter(t=>t.status==="doing").length;
  $("sOver").textContent = list.filter(isOver).length;
}

function taskHTML(t, isM){
  const urgent = isUrgent(t);
  const mine = isM && t.owner===me.id;
  const parts = mine ? partsOf(t) : [];
  const pct = progressOf(t, parts), left = parts.filter(p=>p.status!=="done").length;
  const parentTitle = isM ? tasks.find(x=>x.id===t.parent_id)?.title : t.parent?.title;
  const cls = ["task", isOver(t)?"over":"", t.help?"help":"", t.status==="done"?"done":"", urgent?"urgent":""].join(" ");
  const opts = Object.entries(STATUS).map(([k,v])=>`<option value="${k}" ${t.status===k?"selected":""}>${v}</option>`).join("");
  return `<div class="${cls}" data-id="${esc(t.id)}">
    <div class="top">
      <div>
        <div class="title">${esc(t.title)}</div>
        <div class="meta">${isM && !mine?"Giao cho: "+esc(person(t.owner)?.name)+" · ":""}Hạn: ${esc(t.deadline||"—")} ${t.priority==="high"?"· Ưu tiên cao":""}${isM && !mine && t.self_assigned?" · Tự lập":""}</div>
        ${parentTitle?`<div class="meta">Thuộc việc ${isM?"của tôi":"chung"}: <strong>${esc(parentTitle)}</strong>${isM?"":" · Tiến độ chung "+t.parent.progress+"%"}</div>`:""}
        ${urgent?`<div class="meta">Nhắc gấp lúc ${fmtTime(t.urged_at)} · ${t.urge_ack_at?"Đã nhận lúc "+fmtTime(t.urge_ack_at):"<strong>Chưa xác nhận</strong>"}</div>`:""}
      </div>
      <div>
        ${urgent?'<span class="tag urgent">GẤP</span> ':""}
        ${isOver(t)?'<span class="tag over">Quá hạn</span> ':""}
        ${t.help?'<span class="tag help">Cần hỗ trợ</span>':""}
        ${parts.length && !left && t.status!=="done"?'<span class="tag ok">Các phần đã xong, chờ chốt</span>':""}
        ${left && t.status==="done"?`<span class="tag help">Còn ${left} phần chưa xong</span>`:""}
      </div>
    </div>
    ${isM
      ? `<label class="field">${mine?"Nội dung chi tiết (chỉ mình tôi thấy)":"Yêu cầu chi tiết"}<textarea rows="2" maxlength="4000" data-f="detail" placeholder="${mine?"Kế hoạch, các bước cần làm...":"Chỉ đạo cụ thể cho việc này..."}">${esc(t.detail)}</textarea></label>`
      : t.detail ? `<div class="detail"><b>Yêu cầu chi tiết</b>${esc(t.detail)}</div>` : ""}
    <div class="grid">
      <label>Trạng thái<select data-f="status">${opts}</select></label>
      ${parts.length ? `<label><span>Tiến độ chung: ${pct}% (tự tính từ ${parts.length} phần)</span><progress max="100" value="${pct}"></progress></label>` : `<label><span>Tiến độ: <span data-pv>${t.progress}</span>%</span><input type="range" min="0" max="100" step="5" value="${t.progress}" data-f="progress"></label>`}
      <label>Ghi chú đã làm<input type="text" maxlength="2000" value="${esc(t.note)}" data-f="note" placeholder="Đã làm đến đâu..."></label>
      <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" data-f="help" ${t.help?"checked":""}> Cần hỗ trợ</label>
    </div>
    ${parts.length ? `<div class="parts"><h3>Nhân sự cùng làm: xong ${parts.length-left}/${parts.length} phần</h3>${parts.map(partHTML).join("")}</div>` : ""}
    <div class="row" style="margin-top:8px;justify-content:flex-end">
      ${mine && t.status!=="done" ? `<button data-attach>+ Gắn nhân sự</button>` : ""}
      ${isM && !mine && t.status!=="done" ? (urgent
        ? `<button data-copy>Chép tin nhắn Zalo</button><button data-urge="off">Bỏ nhắc</button><button class="urgent" data-urge="on">Nhắc lại</button>`
        : `<button class="urgent" data-urge="on">Nhắc gấp</button>`) : ""}
      <button class="danger" data-del>Xóa việc</button></div>
  </div>`;
}

/** 1 phần việc của nhân viên, nằm trong thẻ việc chính của quản lý. */
function partHTML(p){
  const urgent = isUrgent(p);
  return `<div class="part${isOver(p)?" over":""}${urgent?" urgent":""}" data-id="${esc(p.id)}">
    <div class="top row" style="justify-content:space-between">
      <div><strong>${esc(person(p.owner)?.name)}</strong>: ${esc(p.title)}</div>
      <div>${urgent?'<span class="tag urgent">GẤP</span> ':""}${isOver(p)?'<span class="tag over">Quá hạn</span> ':""}${p.help?'<span class="tag help">Cần hỗ trợ</span> ':""}<span class="tag${p.status==="done"?" ok":""}">${STATUS[p.status]}</span></div>
    </div>
    <div class="meta">Hạn: ${esc(p.deadline||"—")} · Tiến độ ${p.progress}%${urgent?` · Nhắc lúc ${fmtTime(p.urged_at)}, ${p.urge_ack_at?"đã nhận lúc "+fmtTime(p.urge_ack_at):"chưa xác nhận"}`:""}</div>
    <progress max="100" value="${p.progress}"></progress>
    ${p.detail?`<div class="meta">Yêu cầu: ${esc(p.detail)}</div>`:""}
    ${p.note?`<div class="meta">Đã làm: ${esc(p.note)}</div>`:""}
    <div class="row" style="justify-content:flex-end;margin-top:6px">
      ${p.status!=="done"?`${urgent?`<button data-copy>Chép tin nhắn Zalo</button><button data-urge="off">Bỏ nhắc</button>`:""}<button class="urgent" data-urge="on">${urgent?"Nhắc lại":"Nhắc gấp"}</button>`:""}
      <button class="danger" data-del="Gỡ">Gỡ</button>
    </div>
  </div>`;
}

function attachHTML(t){
  const opts = staff.filter(s=>s.role==="staff" && s.active).map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
  return `<div class="grid" style="margin-top:0">
      <label>Nhân sự<select data-a="owner"><option value="">— Chọn nhân viên —</option>${opts}</select></label>
      <label>Phần việc giao<input type="text" maxlength="500" data-a="title" value="${esc(t.title)}"></label>
      <label>Hạn chót<input type="date" data-a="deadline" value="${esc(t.deadline||"")}"></label>
    </div>
    <label class="field">Yêu cầu chi tiết (nhân viên sẽ thấy)<textarea rows="2" maxlength="4000" data-a="detail"></textarea></label>
    <div class="row" style="margin-top:8px"><button class="primary" data-attach-save>Giao phần việc</button><button data-attach-cancel>Hủy</button><span class="err" data-a-err></span></div>`;
}

function renderList(){
  renderLater = false;
  const isM = isManager();
  if(isMineTab()){
    // Việc đã xong xuống cuối.
    const mine = tasks.filter(t=>t.owner===me.id).sort((a,b)=>(a.status==="done")-(b.status==="done"));
    $("list").innerHTML = `<div class="person"><h2>Việc của tôi · ${mine.length} việc</h2>${mine.map(t=>taskHTML(t,true)).join("")
      || '<div class="card meta">Chưa có việc nào. Thêm việc ở ô "Lập kế hoạch của tôi" phía trên, rồi gắn nhân sự nếu cần người cùng làm.</div>'}</div>`;
    return;
  }
  if(!isM && !tasks.length){ $("list").innerHTML = `<div class="card meta">Chưa có việc nào.</div>`; return; }
  const who = $("viewStaff").value;
  const groups = isM ? staff.filter(s=>s.role==="staff" && (!who || s.id===who)) : [me];
  $("list").innerHTML = groups.map(s=>{
    const items = tasks.filter(t=>t.owner===s.id).sort((a,b)=>isUrgent(b)-isUrgent(a));
    if(isM && !items.length && !s.active) return "";
    const head = isM ? `<h2>${esc(s.name)} · ${esc(s.dept)}${s.active?"":" (đã nghỉ)"} · ${items.length} việc</h2>` : `<h2>Việc của tôi</h2>`;
    return `<div class="person">${head}${items.map(t=>taskHTML(t,isM)).join("") || '<div class="meta">Chưa có việc.</div>'}</div>`;
  }).join("");
}

function renderWeek(list){
  const isM = isManager();
  const open = list.filter(t=>t.status!=="done");
  const days = [];
  for(let i=0;i<7;i++){ const d = new Date(); d.setDate(d.getDate()+i); days.push(fmtDate(d)); }
  const rows = days.map(day=>{
    const items = open.filter(t=>t.deadline===day);
    const body = items.length
      ? items.map(t=>`<div class="meta">• ${esc(t.title)}${isM?" ("+esc(person(t.owner)?.name)+")":""}</div>`).join("")
      : `<div class="meta">Không có việc đến hạn</div>`;
    return `<div style="margin-bottom:8px"><strong>${day}${day===today()?" (hôm nay)":""}</strong>${body}</div>`;
  }).join("");
  $("weekBox").classList.remove("hidden");
  $("weekBox").innerHTML = `<h2 style="font-size:15px;margin:0 0 8px">Lịch 7 ngày tới${isM?"":" của tôi"}</h2>${rows}<div class="meta">Quá hạn: ${open.filter(isOver).length} · Chưa có hạn: ${open.filter(t=>!t.deadline).length}</div>`;
}

// ---- Hiệu quả (chỉ quản lý) ------------------------------------------------
function fmtHours(h){
  if(h===null) return "—";
  if(h<1) return "Dưới 1 giờ";
  return h<48 ? Math.round(h)+" giờ" : (h/24).toFixed(1).replace(".",",")+" ngày";
}
function ratio(a,b){ return b ? `${a}/${b} (${Math.round(a/b*100)}%)` : "—"; }

async function loadEff(){
  $("effErr").textContent = "";
  $("effBtn").disabled = true;
  try{
    const d = await api("?view=efficiency&days="+$("effDays").value);
    if(!isManager()) return;
    const byId = new Map(d.rows.map(r=>[r.id,r]));
    const rows = staff.filter(s=>byId.has(s.id)).map(s=>{
      const r = byId.get(s.id);
      return `<tr>
        <td><b>${esc(s.name)}</b><span class="meta">${esc(s.dept)}</span></td>
        <td><b>${ratio(r.onTime,r.judged)}</b></td>
        <td><b>${fmtHours(r.startHours)}</b></td>
        <td><b>${ratio(r.helpEarly,r.helpTotal)}</b><span class="meta">Trễ mà không báo: ${r.lateSilent}</span></td>
        <td><b>${r.updateDays} ngày</b><span class="meta">Im trên 3 ngày: ${r.stale}/${r.open} việc mở</span></td>
        <td><b>${r.selfAssigned}/${r.created}</b><span class="meta">Đã xóa: ${r.deleted}</span></td>
      </tr>`;
    }).join("");
    $("eff").innerHTML = `<table>
      <thead><tr><th>Nhân viên</th><th>Đúng hạn</th><th>Thời gian bắt đầu</th><th>Báo vướng sớm</th><th>Cập nhật đều</th><th>Việc tự lập</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="meta">Đúng hạn: trên số việc có hạn đã xong trong kỳ và việc đang quá hạn. Thời gian bắt đầu: trung vị từ lúc tạo việc đến lúc bắt tay làm. Báo vướng sớm: bật "Cần hỗ trợ" trước ngày hạn. Cập nhật đều: số ngày trong kỳ có tự cập nhật. Dấu "—" là chưa có dữ liệu.</p>`;
  }catch(e){
    if(e.status===401) onError(e); else $("effErr").textContent = e.message;
  }finally{ $("effBtn").disabled = false; }
}

// ---- Sự kiện ---------------------------------------------------------------
$("list").addEventListener("change", e=>{
  const el = e.target;
  const row = el.closest("[data-id]");
  if(!row || !el.dataset.f) return;
  const f = el.dataset.f;
  // Chọn xong thì nhả ô ra để thẻ việc được vẽ lại ngay (nhãn, màu viền).
  if(f==="status" || f==="help") el.blur();
  update(row.dataset.id, f, f==="help" ? el.checked : f==="progress" ? Number(el.value) : el.value);
});
$("list").addEventListener("input", e=>{
  if(e.target.dataset.f==="progress") e.target.closest("label").querySelector("[data-pv]").textContent = e.target.value;
});

/** Bấm 2 lần trong 4 giây mới thực hiện. Trả về true ở lần bấm thứ hai. */
function confirmTwice(btn, askText, normalText){
  const reset = ()=>{ btn.dataset.armed=""; btn.textContent = normalText; };
  if(btn.dataset.armed==="1"){ clearTimeout(btn._t); reset(); return true; }
  btn.dataset.armed = "1";
  btn.textContent = askText;
  btn._t = setTimeout(()=>{ reset(); renderSoon(); }, 4000);
  return false;
}

$("tabs").addEventListener("click", e=>{
  const b = e.target.closest("[data-tab]");
  if(!b) return;
  tab = b.dataset.tab;
  applyTab();
  render();
});

// Gắn nhân sự vào việc của quản lý.
$("list").addEventListener("click", async e=>{
  const btn = e.target.closest("[data-attach],[data-attach-save],[data-attach-cancel]");
  if(!btn) return;
  const card = btn.closest("[data-id]"), id = card.dataset.id;
  const old = $("list").querySelector(".attach");
  if("attach" in btn.dataset){
    if(old) old.remove();
    const box = document.createElement("div");
    box.className = "attach";
    box.innerHTML = attachHTML(tasks.find(t=>t.id===id));
    card.appendChild(box);
    box.querySelector("select").focus();
    return;
  }
  if("attachCancel" in btn.dataset){ old.remove(); renderSoon(); return; }
  const box = btn.closest(".attach"), v = f=>box.querySelector(`[data-a="${f}"]`).value;
  const err = box.querySelector("[data-a-err]");
  if(!v("owner") || !v("title").trim()){ err.textContent = v("owner") ? "Nhập phần việc giao." : "Chọn nhân viên."; return; }
  btn.disabled = true;
  try{
    const main = tasks.find(t=>t.id===id);
    const d = await send({action:"create", payload:{parent_id:id, owner:v("owner"), title:v("title"),
      deadline:v("deadline"), detail:v("detail"), priority:main?.priority}});
    if(!me) return;
    tasks.push(d.task);
    box.remove();
    setMode(MODE_OK);
    softRender();
  }catch(x){
    btn.disabled = false;
    if(x.status===401) onError(x); else err.textContent = "Chưa giao được: "+x.message;
  }
});

/** Nhắc gấp / bỏ nhắc / xác nhận đã nhận. */
function taskAction(action, id, extra){
  return send({action, payload:{id, ...extra}}).then(d=>{
    if(!me) return;
    const i = tasks.findIndex(x=>x.id===id);
    if(i>=0) tasks[i] = {...tasks[i], ...d.task};
    setMode(MODE_OK);
    softRender();
  }).catch(writeFailed);
}
$("urgentBox").addEventListener("click", e=>{
  const btn = e.target.closest("[data-ack]");
  if(!btn) return;
  btn.disabled = true;
  taskAction("ack", btn.closest("[data-uid]").dataset.uid).then(()=>{ btn.disabled = false; });
});
function zaloText(t){
  return [`[VIỆC GẤP] ${person(t.owner)?.name}: ${t.title}`, `Hạn: ${t.deadline||"chưa đặt"}`,
    t.detail && `Yêu cầu: ${t.detail}`, `Vào xác nhận và cập nhật: ${location.origin}/giao-viec`].filter(Boolean).join("\n");
}
$("list").addEventListener("click", e=>{
  const btn = e.target.closest("[data-urge],[data-copy]");
  if(!btn) return;
  const id = btn.closest("[data-id]").dataset.id;
  if(btn.dataset.urge){
    btn.disabled = true;
    btn.blur();
    taskAction("urge", id, {on:btn.dataset.urge==="on"}).then(()=>{ btn.disabled = false; });
    return;
  }
  const t = tasks.find(x=>x.id===id);
  Promise.resolve().then(()=>navigator.clipboard.writeText(zaloText(t)))
    .then(()=>{ btn.textContent = "Đã chép"; }, ()=>setMode("Trình duyệt không cho chép tự động."));
});

$("list").addEventListener("click", e=>{
  const btn = e.target.closest("[data-del]");
  if(!btn) return;
  const label = btn.dataset.del || "Xóa việc";
  if(!confirmTwice(btn, "Bấm lại để "+(btn.dataset.del ? "gỡ" : "xóa"), label)) return;
  const id = btn.closest("[data-id]").dataset.id;
  btn.blur();
  tasks = tasks.filter(x=>x.id!==id);
  softRender();
  send({action:"delete", payload:{id}}).then(()=>{ if(me) setMode(MODE_OK); }).catch(writeFailed);
});

$("loginBtn").onclick = login;
$("code").addEventListener("keydown", e=>{ if(e.key==="Enter") login(); });
$("logout").onclick = logout;
$("effBtn").onclick = loadEff;

$("addBtn").onclick = async ()=>{
  const title = $("nTitle").value.trim();
  if(!title){ $("addErr").textContent = "Nhập nội dung việc."; return; }
  const owner = isMineTab() ? me.id : $("nOwner").value;
  if(!owner){ $("addErr").textContent = "Chọn người được giao việc."; return; }
  $("addErr").textContent = "";
  $("addBtn").disabled = true;
  try{
    const d = await send({action:"create", payload:{
      title, detail:$("nDetail").value, owner, deadline:$("nDeadline").value, priority:$("nPriority").value
    }});
    if(me){ tasks.push(d.task); $("nTitle").value = ""; $("nDetail").value = ""; softRender(); }
  }catch(e){
    if(e.status===401) onError(e); else $("addErr").textContent = "Chưa lưu được: "+e.message;
  }
  $("addBtn").disabled = false;
};

// ---- Quản lý nhân viên ------------------------------------------------------
function renderStaff(){
  const list = staff.filter(s=>s.role==="staff");
  $("deptList").innerHTML = [...new Set(list.map(s=>s.dept))].map(d=>`<option value="${esc(d)}">`).join("");
  $("staffList").innerHTML = `<table>
    <thead><tr><th>Tên</th><th>Bộ phận</th><th></th></tr></thead>
    <tbody>${list.map(s=>`<tr data-sid="${esc(s.id)}">
      <td><input type="text" maxlength="60" data-sf="name" aria-label="Tên" value="${esc(s.name)}"></td>
      <td><input type="text" maxlength="60" data-sf="dept" list="deptList" aria-label="Bộ phận" value="${esc(s.dept)}"></td>
      <td><div class="row">${s.active
        ? `<button data-act="code">Cấp mã mới</button><button class="danger" data-act="off">Cho nghỉ</button>`
        : `<span class="tag">Đã nghỉ</span><button data-act="on">Mở lại</button>`}</div></td>
    </tr>`).join("")}</tbody></table>`;
}

function showCode(name, code){
  $("codeOut").innerHTML = `Mã đăng nhập của <strong>${esc(name)}</strong>: <code>${esc(code)}</code><div class="meta">Chép lại ngay và gửi riêng cho người đó, mã này không xem lại được.</div>`;
}

/** Gửi thao tác nhân sự; trả về null nếu lỗi (đã báo trên màn hình). */
async function staffAction(action, payload){
  $("staffErr").textContent = "";
  try{
    const d = await send({action, payload});
    if(!me) return null;
    if(d.staff){
      const i = staff.findIndex(s=>s.id===d.staff.id);
      if(i>=0) staff[i] = d.staff; else staff.push(d.staff);
      fillStaffOptions(); softRender();
    }
    return d;
  }catch(e){
    if(e.status===401) onError(e); else $("staffErr").textContent = e.message;
    return null;
  }
}

$("sAdd").onclick = async ()=>{
  const name = $("sName").value.trim(), dept = $("sDept").value.trim();
  if(!name || !dept){ $("staffErr").textContent = "Nhập tên và bộ phận."; return; }
  $("sAdd").disabled = true;
  const d = await staffAction("add_staff", {name, dept});
  if(d){
    $("sName").value = ""; $("sDept").value = "";
    renderStaff();
    showCode(d.staff.name, d.code);
  }
  $("sAdd").disabled = false;
};

$("staffList").addEventListener("change", async e=>{
  const el = e.target, row = el.closest("[data-sid]");
  if(!row || !el.dataset.sf) return;
  const f = el.dataset.sf, id = row.dataset.sid;
  const d = await staffAction("update_staff", {id, field:f, value:el.value});
  const s = person(id);
  if(s) el.value = d ? d.staff[f] : s[f]; // lỗi thì trả lại giá trị cũ
});

$("staffList").addEventListener("click", async e=>{
  const btn = e.target.closest("[data-act]");
  if(!btn) return;
  const s = person(btn.closest("[data-sid]").dataset.sid);
  if(!s) return;
  const act = btn.dataset.act;
  if(act==="code"){
    if(!confirmTwice(btn, "Bấm lại: mã cũ sẽ hết dùng", "Cấp mã mới")) return;
    const d = await staffAction("issue_code", {id:s.id});
    if(d) showCode(s.name, d.code);
    return;
  }
  if(act==="off" && !confirmTwice(btn, "Bấm lại để cho nghỉ", "Cho nghỉ")) return;
  if(await staffAction("update_staff", {id:s.id, field:"active", value:act==="on"})) renderStaff();
});

$("viewStaff").onchange = render;
$("goStaff").onclick = ()=>{ $("staffBox").scrollIntoView({behavior:"smooth"}); $("sName").focus({preventScroll:true}); };

$("reportBtn").onclick = ()=>{
  const lines = [`BÁO CÁO GIAO VIỆC — ${today()}`, ""];
  staff.filter(s=>s.role==="staff").forEach(s=>{
    const items = tasks.filter(t=>t.owner===s.id);
    if(!s.active && !items.length) return;
    lines.push(`${s.name} (${s.dept}):`);
    if(!items.length) lines.push("  - Chưa có việc");
    items.forEach(t=>{
      lines.push(`  - ${t.title} | ${STATUS[t.status]} | ${t.progress}% | hạn ${t.deadline||"—"}${isUrgent(t)?" | GẤP":""}${isOver(t)?" | QUÁ HẠN":""}${t.help?" | CẦN HỖ TRỢ":""}${t.note?" | "+t.note:""}`);
    });
    lines.push("");
  });
  $("report").textContent = lines.join("\n");
  $("report").classList.remove("hidden");
  $("copyBtn").classList.remove("hidden");
  $("copyBtn").textContent = "Sao chép";
};
$("copyBtn").onclick = ()=>{
  navigator.clipboard?.writeText($("report").textContent).then(()=>{ $("copyBtn").textContent="Đã chép"; }).catch(()=>{});
};

// Nhân viên để tab chạy nền vẫn nhận được báo gấp trên tên tab.
setInterval(()=>{ if(!document.hidden || !isManager()) refresh(); }, REFRESH_MS);
document.addEventListener("visibilitychange", ()=>{ if(!document.hidden) refresh(); });

start().catch(e=>showLogin(e.status===401 ? "" : e.message));
