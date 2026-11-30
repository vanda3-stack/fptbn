'use strict';
const A = globalThis.StudentGrowthAnalytics;
const $ = id => document.getElementById(id);
const state = {page:'dashboard', token:sessionStorage.getItem('sgSessionToken')||sessionStorage.getItem('fptbnAdminToken')||'', session:null, demo:false, configured:false, loaded:false, students:[], teachers:[], schedules:[], observations:[], editing:null, epoch:0, report:null};
const pages = {
  dashboard:['Nhìn thấy từng bước tiến','Theo dõi học sinh cần chú ý từ những ghi nhận trong mỗi tiết học.','Học sinh cần đồng hành'],
  students:['Học sinh cần chú ý','Mục tiêu hỗ trợ, người phụ trách và diễn biến của từng học sinh.','Danh sách học sinh'],
  classes:['Tiến bộ ở từng lớp','Nhìn rõ lớp cần thêm hỗ trợ và lớp đang có chuyển biến tích cực.','So sánh theo lớp'],
  observations:['Lịch sử ghi nhận','Minh chứng từ từng tiết học, môn học và giáo viên.','Ghi nhận trong giai đoạn'],
  schedules:['Tiết học từ FSP','Thời khóa biểu do extension Chrome gửi từ FSP của từng giáo viên.','Tiết học đã đồng bộ'],
  teachers:['Giáo viên & phân quyền','Cấp mã kết nối riêng và giới hạn lớp mỗi giáo viên được truy cập.','Kết nối giáo viên']
};
let rosterGeneration=0,rosterOffset=0,rosterQuery='';
async function searchRoster(more=false) {
  const query=$('rosterQuery').value.trim();if(query.length<2){$('rosterStatus').textContent='Nhập ít nhất 2 ký tự để tìm tên, mã học sinh hoặc lớp.';return;}
  const generation=++rosterGeneration,epoch=state.epoch;if(!more){rosterOffset=0;rosterQuery=query;$('rosterResults').replaceChildren();}else if(query!==rosterQuery){return searchRoster(false);}
  $('rosterStatus').textContent='Đang tìm trong danh sách học sinh của trường…';$('rosterSearch').disabled=true;$('rosterMore').disabled=true;
  try {
    const result=state.demo?{students:[{monitor_student_id:106,monitor_class_id:1,ma_hs:'DEMO-06',ho_ten:'Học sinh minh họa F',lop:'7A1',school_year_name:'Minh họa'}],hasMore:false}:await api(`roster?q=${encodeURIComponent(query)}&offset=${rosterOffset}`);
    if(generation!==rosterGeneration||epoch!==state.epoch||!$('studentDialog').open)return;
    for(const pupil of result.students){
      const tracked=state.students.find(s=>Number(s.monitor_student_id)===Number(pupil.monitor_student_id));
      const choice=button(`${pupil.ho_ten} · ${pupil.ma_hs} · ${pupil.lop}${tracked?' · Đã có hồ sơ':''}`,()=>{
        if(tracked&&tracked.id!==state.editing?.id){editStudent(tracked);return;}
        if(state.editing&&Number(state.editing.monitor_student_id)!==Number(pupil.monitor_student_id)){$('rosterStatus').textContent='Hồ sơ này thuộc học sinh khác. Đóng và chọn Thêm hồ sơ theo dõi để tạo hồ sơ mới.';return;}
        for(const key of ['monitor_student_id','monitor_class_id','ma_hs','ho_ten','lop'])$('studentForm').elements.namedItem(key).value=pupil[key];
        $('rosterStatus').textContent=`Đã chọn ${pupil.ho_ten}, lớp ${pupil.lop}. Hãy bổ sung nội dung và mục tiêu hỗ trợ.`;
        $('rosterResults').replaceChildren();$('rosterMore').classList.add('hidden');
      },'rosterchoice');$('rosterResults').append(choice);
    }
    rosterOffset+=result.students.length;$('rosterMore').classList.toggle('hidden',!result.hasMore);
    $('rosterStatus').textContent=result.students.length?`Đã tìm thấy ${rosterOffset} kết quả${result.hasMore?', có thể xem thêm':''}. Chọn học sinh để tiếp tục.`:'Không tìm thấy học sinh đang hoạt động trong năm học hiện tại. Thử mã học sinh hoặc lớp.';
  } catch(e){if(generation===rosterGeneration&&epoch===state.epoch)$('rosterStatus').textContent=e.message;}
  finally{if(generation===rosterGeneration){$('rosterSearch').disabled=false;$('rosterMore').disabled=false;}}
}
const ready = () => state.loaded || state.demo;
function node(tag, text, cls) {const e=document.createElement(tag); if(text!==undefined)e.textContent=text; if(cls)e.className=cls; return e;}
function notify(text, type='') {$('notice').textContent=text; $('notice').className=`notice ${type}`;}
function button(text, action, cls='editbutton') {const b=node('button',text,cls); b.type='button'; b.onclick=action; return b;}
function badge(text, cls='') {return node('span',text,`badge ${cls}`);}
const pct = value => value===null || value===undefined ? '—' : `${Math.round(value)}%`;
const score = value => value===null || value===undefined ? '—' : value.toFixed(2).replace('.',',');
const shortDate = value => A.validDate(value) ? value.split('-').reverse().join('/') : '—';
function formatDate(value) {const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}):'—';}
async function api(path, body) {
  const response=await fetch(`/student-growth/api/${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${state.token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(25000)});
  let data;try{data=await response.json();}catch{throw new Error('Máy chủ trả về dữ liệu không hợp lệ.');}
  if(!response.ok){const error=new Error(data.error||'Không thể thực hiện yêu cầu.');error.status=response.status;throw error;}return data;
}
function clearData() {for(const key of ['students','teachers','schedules','observations'])state[key]=[];state.loaded=false;state.report=null;}
function resetPeriod(days=14) {const to=A.vietnamDate();$('toDate').value=to;$('fromDate').value=A.shift(to,1-days);}
function options() {return {from:$('fromDate').value,to:$('toDate').value,cls:$('classFilter').value,status:$('statusFilter').value,query:$('search').value.trim()};}
function trendBadge(trend) {return badge(A.trendLabels[trend],trend);}
function getReport() {return A.report(state,options());}
function visibleItems(report) {const trend=$('trendFilter').value;return report.items.filter(r=>!trend||(trend==='overdue'?r.overdue:r.trend===trend));}
function stats(report) {
  const s=report.summary;
  const cards=[['Học sinh trong bộ lọc',s.students,`${s.active} đang theo dõi`,''],['Có tiến bộ',s.improving,'Đủ dữ liệu để so sánh','improving'],['Cần hỗ trợ thêm',s.declining,`${s.overdue} quá ngày xem lại`,'declining'],['Chưa đủ dữ liệu',s.insufficient,`${s.count} ghi nhận hợp lệ trong kỳ`,'insufficient']];
  $('stats').replaceChildren(...cards.map(([title,value,description,cls])=>{const a=node('article',undefined,cls);a.append(node('span',title),node('strong',ready()?value:'—'),node('small',description));return a;}));
}
function bars(target, entries, total) {
  const elements=entries.map(([label,value,cls])=>{const row=node('div',undefined,'barrow');const title=node('div',undefined,'barlabel');title.append(node('span',label),node('strong',value));const track=node('progress',undefined,`bartrack ${cls}`);track.max=Math.max(total,1);track.value=value;track.setAttribute('aria-label',`${label}: ${value} trên ${total}`);row.append(title,track);return row;});
  if(!total)elements.push(node('p','Chưa có ghi nhận phù hợp trong giai đoạn này.','subtext'));
  $(target).replaceChildren(...elements);
}
function charts(report) {
  const s=report.summary;
  bars('trendChart',Object.entries(A.trendLabels).map(([key,label])=>[label,s[key],key]),s.students);
  bars('distributionChart',['2','1','0','-1','9'].map(key=>[A.labels[key],s.distribution[key],`rating${key.replace('-','n')}`]),s.total);
}
function table(headers, rows) {
  const t=node('table'),head=node('thead'),tr=node('tr');headers.forEach(h=>{const th=node('th',h);th.scope='col';tr.append(th);});head.append(tr);t.append(head);const body=node('tbody');rows.forEach(cells=>{const tr=node('tr');cells.forEach(c=>{const td=node('td');td.append(c instanceof Node?c:document.createTextNode(String(c??'—')));tr.append(td);});body.append(tr);});t.append(body);return t;
}
function stacked(main, sub, cls='') {const div=node('div',undefined,cls);div.append(node('div',main,'studentname'));if(sub)div.append(node('div',sub,'subtext'));return div;}
function empty(text) {const d=node('div',undefined,'empty');d.append(node('span','◎','emptyicon'),node('h3',ready()?'Chưa có dữ liệu phù hợp':'Bắt đầu đồng hành cùng học sinh'),node('p',text||(ready()?'Thử đổi khoảng ngày, lớp hoặc trạng thái hồ sơ.':'Đăng nhập để đọc dữ liệu thật hoặc mở minh họa để xem báo cáo.')));return d;}
function render() {
  const info=pages[state.page],studentPage=['dashboard','students'].includes(state.page);
  $('pageTitle').textContent=info[0];$('pageDescription').textContent=info[1];$('listTitle').textContent=info[2];$('breadcrumb').textContent=info[0];
  $('addButton').textContent=state.page==='teachers'?'Cấp kết nối':'Thêm hồ sơ theo dõi';$('addButton').classList.toggle('hidden',!studentPage&&state.page!=='teachers');$('addButton').disabled=!ready();
  $('demoButton').textContent=state.demo?'Thoát minh họa':'Xem minh họa';$('loginButton').classList.toggle('hidden',!!state.token);$('logoutButton').classList.toggle('hidden',!state.token);
  $('exportButton').disabled=!ready();$('exportButton').classList.toggle('hidden',!['dashboard','students','classes'].includes(state.page));
  $('connection').textContent=state.demo?'Dữ liệu minh họa':state.loaded?'Đã kết nối dữ liệu':state.configured?'Chờ đăng nhập':'Chưa cấu hình dữ liệu';$('connection').classList.toggle('connected',state.loaded&&!state.demo);
  document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('active',b.dataset.page===state.page);if(b.dataset.page===state.page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  const cls=$('classFilter').value,classes=[...new Set([...state.students,...state.schedules].map(r=>r.lop))].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}));
  $('classFilter').replaceChildren(new Option('Tất cả lớp',''),...classes.map(c=>new Option(c,c)));if(classes.includes(cls))$('classFilter').value=cls;
  $('classFilter').classList.toggle('hidden',state.page==='teachers');$('statusFilter').classList.toggle('hidden',['teachers','schedules'].includes(state.page));$('trendFilter').classList.toggle('hidden',!studentPage);
  $('dashboardPanel').classList.toggle('hidden',state.page!=='dashboard');$('periodPreset').closest('section').classList.toggle('hidden',state.page==='teachers');
  let report;try{report=getReport();}catch(e){notify(e.message,'error');return;}state.report=report;
  $('comparisonText').textContent=`So với ${shortDate(report.previous.from)} – ${shortDate(report.previous.to)} · ${report.days} ngày mỗi giai đoạn`;
  const canEdit=state.demo||state.session?.role==='admin'||state.session?.editClassIds?.length;
  $('addButton').classList.toggle('hidden',!studentPage||!canEdit);
  $('adminAccessLink').classList.toggle('hidden',state.session?.role!=='admin');
  const labels={homeroom:'GVCN',grade_lead:'Khối trưởng THCS',subject:'GVBM'};$('roleInfo').textContent=state.session?`${state.session.name||state.session.email||'Admin'} · ${state.session.role==='admin'?'Quản trị':state.session.roles.map(r=>labels[r]).join(', ')}`:'';
  document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('hidden',!state.demo&&state.loaded&&!state.session?.canReview&&['dashboard','classes','observations'].includes(b.dataset.page));});
  stats(report);charts(report);$('stats').classList.toggle('hidden',['teachers','schedules'].includes(state.page));
  $('qualityNotice').classList.toggle('hidden',!report.unmatched);$('qualityNotice').textContent=`Có ${report.unmatched} ghi nhận không khớp tiết học hoặc mức đánh giá, chưa được tính vào báo cáo. Người phụ trách cần kiểm tra dữ liệu nguồn.`;
  let rows=[],headers=[];
  const query=$('search').value.toLocaleLowerCase('vi');
  if(studentPage) {
    headers=['Học sinh / lớp','Mục tiêu hỗ trợ','Tiến bộ','Ghi nhận trong kỳ','Xem lại',''];
    rows=visibleItems(report).map(r=>{const s=r.student,name=stacked(s.ho_ten,`${s.ma_hs} · ${s.lop}`),target=stacked(s.muc_tieu||'Chưa thiết lập mục tiêu',s.noi_dung,'description');const progress=node('div');progress.append(trendBadge(r.trend),node('div',r.delta===null?'Cần ≥2 ngày có ghi nhận mỗi kỳ':`Điểm TB: ${score(r.before.average)} → ${score(r.current.average)}`,'subtext'));const counts=stacked(`${r.current.count} hợp lệ`,`${pct(r.current.positiveRate)} ghi nhận tiến bộ · ${r.current.distribution['9']} chưa quan sát`);const review=stacked(shortDate(s.ngay_xem_lai),s.gv_phu_trach||'Chưa giao người phụ trách');if(r.overdue)review.append(badge('Quá ngày xem lại','declining'));const actions=node('div',undefined,'rowactions');actions.append(button('Chi tiết',()=>detail(r)));if(state.demo||s.can_edit)actions.append(button('Sửa hồ sơ',()=>editStudent(s)));if(s.uu_tien==='Cần hỗ trợ sớm')name.append(badge(s.uu_tien,'orange'));name.append(node('div',s.trang_thai,'subtext'));if(s.source_active===false)name.append(badge('Cần kiểm tra lại lớp / hồ sơ nguồn','orange'));return [name,target,progress,counts,review,actions];});
  }
  if(state.page==='classes') {
    headers=['Lớp','Học sinh','Có tiến bộ','Chưa thay đổi rõ','Cần hỗ trợ thêm','Chưa đủ dữ liệu','Ghi nhận hợp lệ',''];
    rows=report.classes.map(c=>[c.lop,c.students,c.improving,c.unchanged,c.declining,c.insufficient,c.count,button('Xem học sinh',()=>{$('classFilter').value=c.lop;state.page='students';render();})]);
  }
  if(state.page==='observations') {
    headers=['Học sinh / lớp','Tiết học','Mức độ','Nhận xét','Giáo viên','Cập nhật'];
    rows=report.items.flatMap(r=>r.currentRows.map(o=>({r,o}))).sort((a,b)=>b.o.ngay.localeCompare(a.o.ngay)||Number(b.o.tiet)-Number(a.o.tiet)).map(({r,o})=>[stacked(r.student.ho_ten,`${r.student.ma_hs} · ${o.lop}`),stacked(shortDate(o.ngay),`${o.mon} · Tiết ${o.tiet}`),badge(A.labels[o.muc_do],`rating${o.muc_do.replace('-','n')}`),node('div',o.nhan_xet||'Chưa có nhận xét','description'),o.teacher,formatDate(o.cap_nhat_luc)]);
  }
  if(state.page==='schedules') {
    headers=['Ngày / giờ','Lớp','Môn / tiết','Phòng / sĩ số','Giáo viên'];
    rows=state.schedules.filter(s=>s.ngay>=report.from&&s.ngay<=report.to&&(!options().cls||s.lop===options().cls)&&(!query||[s.lop,s.mon,s.ngay,state.teachers.find(t=>t.id===s.giao_vien)?.ho_ten].join(' ').toLocaleLowerCase('vi').includes(query))).sort((a,b)=>b.ngay.localeCompare(a.ngay)||Number(a.tiet)-Number(b.tiet)).map(s=>[stacked(shortDate(s.ngay),`${s.bat_dau}–${s.ket_thuc}`),s.lop,stacked(s.mon,`Tiết ${s.tiet}`),stacked(s.phong||'—',`Sĩ số: ${s.si_so||'—'}`),state.teachers.find(t=>t.id===s.giao_vien)?.ho_ten||'Giáo viên đã đồng bộ']);
  }
  if(state.page==='teachers') {
    headers=['Giáo viên','Lớp được phép','Trạng thái','Cập nhật',''];
    rows=state.teachers.filter(r=>!query||[r.ho_ten,r.email,r.lop_duoc_phep].join(' ').toLocaleLowerCase('vi').includes(query)).map(r=>[stacked(r.ho_ten,r.email,'teacherline'),r.lop_duoc_phep,badge(r.trang_thai,r.trang_thai==='Hoạt động'?'green':'gray'),formatDate(r.cap_nhat_luc),button('Quản lý',()=>editTeacher(r))]);
  }
  $('resultCount').textContent=ready()?`${rows.length} kết quả${state.demo?' · Minh họa':''}${studentPage&&$('trendFilter').value?' · Lọc xu hướng trong danh sách':''}`:'Chưa tải dữ liệu';
  $('content').replaceChildren(rows.length?table(headers,rows):empty());
}
function detail(r) {
  const s=r.student;$('detailTitle').textContent=`${s.ho_ten} · ${s.lop}`;
  const wrap=node('div');wrap.append(node('p',`${s.ma_hs} · ${s.trang_thai} · ${s.uu_tien}`),trendBadge(r.trend));
  const target=node('section',undefined,'detailtarget');target.append(node('h3','Nội dung & mục tiêu hỗ trợ'),node('p',s.noi_dung||'Chưa có nội dung cần chú ý.'),node('strong','Mục tiêu'),node('p',s.muc_tieu||'Chưa thiết lập.'),node('p',`Phụ trách: ${s.gv_phu_trach||'Chưa phân công'} · Xem lại: ${shortDate(s.ngay_xem_lai)}`));wrap.append(target);
  const metrics=node('div',undefined,'detailmetrics');
  for(const [label,value] of [['Điểm TB trước',score(r.before.average)],['Điểm TB hiện tại',score(r.current.average)],['Ghi nhận tiến bộ',pct(r.current.positiveRate)],['Bao phủ tiết đã đồng bộ',pct(r.coverage)]]){const box=node('div');box.append(node('small',label),node('strong',value));metrics.append(box);}wrap.append(metrics);
  wrap.append(node('p',`${r.before.count} ghi nhận hợp lệ / ${r.before.days} ngày ở kỳ trước; ${r.current.count} ghi nhận hợp lệ / ${r.current.days} ngày ở kỳ hiện tại. ${r.current.distribution['9']} lượt chưa quan sát. Bao phủ ${r.observed}/${r.expected} tiết đã đồng bộ trong kỳ.`, 'detailnote'));
  wrap.append(node('h3','Diễn biến theo ngày'));
  const daily=new Map();r.currentRows.forEach(o=>{if(!daily.has(o.ngay))daily.set(o.ngay,[]);daily.get(o.ngay).push(o);});
  const chart=node('div',undefined,'dailychart');
  [...daily.keys()].sort().forEach(day=>{const p=A.period(daily.get(day)),item=node('div',undefined,'dailyitem');item.append(node('strong',shortDate(day)),node('div',`TB ${score(p.average)} · ${p.count} hợp lệ`),node('small',`${p.distribution['9']} chưa quan sát`));chart.append(item);});
  wrap.append(daily.size?chart:node('p','Chưa có ghi nhận trong giai đoạn này.'));
  wrap.append(node('h3','Lịch sử ghi nhận trong giai đoạn'));
  const history=node('div',undefined,'tablewrap');history.append(r.currentRows.length?table(['Ngày / tiết','Môn / giáo viên','Đánh giá','Nhận xét','Cập nhật'],r.currentRows.map(o=>[`${shortDate(o.ngay)} · ${o.tiet}`,stacked(o.mon,o.teacher),badge(A.labels[o.muc_do],`rating${o.muc_do.replace('-','n')}`),node('div',o.nhan_xet||'—','description'),formatDate(o.cap_nhat_luc)])):empty('Thay đổi khoảng ngày để xem các ghi nhận khác.'));wrap.append(history);
  wrap.append(node('p',`Toàn bộ lịch sử hiện có: ${r.history.length} ghi nhận. Đổi giai đoạn báo cáo để xem chi tiết các kỳ khác.`, 'detailnote'));
  $('detailContent').replaceChildren(wrap);$('detailDialog').showModal();
}
async function refresh() {
  if(state.demo||!state.token){render();return false;}
  const epoch=state.epoch;$('refreshButton').disabled=true;
  try {
    const result=await api('dashboard');
    if(epoch!==state.epoch)return false;
    Object.assign(state,result,{loaded:true});if(state.session&&!state.session.canReview&&['dashboard','classes','observations'].includes(state.page))state.page='students';notify('Đã tải dữ liệu mới nhất. Báo cáo tính theo ngày tiết học.','good');$('updated').textContent=`Làm mới: ${formatDate(new Date().toISOString())}`;render();return true;
  } catch(e) {if(epoch===state.epoch){if([401,403].includes(e.status)){clearData();state.session=null;if(e.status===401){state.token='';sessionStorage.removeItem('sgSessionToken');}render();}notify(`${e.message}${state.loaded?' Đang hiển thị bản dữ liệu trước lần làm mới này.':''}`,'error');}return false;}
  finally {if(epoch===state.epoch)$('refreshButton').disabled=false;}
}
function editStudent(record) {state.editing=record||null;const form=$('studentForm');form.reset();delete form.dataset.pending;delete form.dataset.request;$('studentError').textContent='';$('studentDialogTitle').textContent=record?'Chỉnh sửa hồ sơ':'Thêm hồ sơ theo dõi';if(record)for(const [k,v] of Object.entries(record)){const field=form.elements.namedItem(k);if(field)field.value=v;}if(state.session?.role==='teacher'){form.elements.namedItem('gv_phu_trach').value=state.session.email;form.elements.namedItem('gv_phu_trach').readOnly=true;}else form.elements.namedItem('gv_phu_trach').readOnly=false;$('rosterSearch').disabled=false;$('rosterMore').disabled=false;$('rosterQuery').value=record?.ma_hs||'';$('rosterResults').replaceChildren();$('rosterMore').classList.add('hidden');$('rosterStatus').textContent=record?'Thông tin tên, mã và lớp lấy từ FPTBN Monitor. Tìm lại mã học sinh để cập nhật lớp khi cần.':'Tìm và chọn học sinh đã có trong FPTBN Monitor, sau đó nhập mục tiêu hỗ trợ.';rosterGeneration++;if(!$('studentDialog').open)$('studentDialog').showModal();}
function editTeacher(record) {if(state.demo){notify('Kết nối dữ liệu thật để cấp mã giáo viên. Minh họa không tạo mã truy cập.');return;}state.editing=record||null;const form=$('teacherForm');form.reset();delete form.dataset.pending;delete form.dataset.request;$('teacherError').textContent='';$('teacherDialogTitle').textContent=record?'Quản lý kết nối giáo viên':'Cấp kết nối giáo viên';if(record)for(const [k,v] of Object.entries(record)){const field=form.elements.namedItem(k);if(field)field.value=v;}$('teacherDialog').showModal();}
async function saveForm(event,kind) {
  event.preventDefault();const form=event.target,submit=form.querySelector('[type="submit"]'),error=$(kind==='students'?'studentError':'teacherError'),epoch=state.epoch;
  const body=Object.fromEntries(new FormData(form));if(state.editing)Object.assign(body,{id:state.editing.id,phien_ban:state.editing.phien_ban});
  if(kind==='students'&&!(Number(body.monitor_student_id)>0&&Number(body.monitor_class_id)>0)){error.textContent='Tìm và chọn học sinh trong FPTBN Monitor trước khi lưu.';return;}
  const fingerprint=JSON.stringify(body);if(form.dataset.pending!==fingerprint){form.dataset.pending=fingerprint;form.dataset.request=crypto.randomUUID();}body.requestId=form.dataset.request;submit.disabled=true;error.textContent='';
  try {
    if(state.demo){state.students=state.students.filter(s=>s.id!==body.id).concat({...body,id:body.id||crypto.randomUUID(),phien_ban:Number(body.phien_ban||0)+1});$('studentDialog').close();notify('Đã đổi dữ liệu minh họa trong bộ nhớ, chưa lưu dữ liệu thật.','demo-strip');render();return;}
    const result=await api(kind,body);if(epoch!==state.epoch)return;$(kind==='students'?'studentDialog':'teacherDialog').close();await refresh();
    if(result.token&&epoch===state.epoch){$('serverAddress').value=location.origin+'/student-growth';$('teacherToken').value=result.token;$('copyToken').textContent='Sao chép thông tin';$('tokenDialog').showModal();}
  } catch(e) {if(epoch===state.epoch)error.textContent=e.message;}
  finally {submit.disabled=false;}
}
function demoData() {
  const today=A.vietnamDate(),students=[
    ['a','7A1','Học sinh minh họa A','Hoàn thành nhiệm vụ trong tiết học.','Cần hỗ trợ sớm'],
    ['b','7A1','Học sinh minh họa B','Chủ động hỏi khi gặp khó khăn.','Thông thường'],
    ['c','8A2','Học sinh minh họa C','Chuẩn bị đủ học liệu trước giờ học.','Cần hỗ trợ sớm'],
    ['d','8A2','Học sinh minh họa D','Tập trung trong hoạt động nhóm.','Thông thường'],
    ['e','9A3','Học sinh minh họa E','Tham gia thảo luận cùng nhóm.','Thông thường']
  ].map(([id,lop,ho_ten,muc_tieu,uu_tien],i)=>({id,lop,ho_ten,muc_tieu,uu_tien,ma_hs:`DEMO-0${i+1}`,monitor_student_id:i+1,monitor_class_id:i+1,noi_dung:'Hồ sơ giả lập để thử báo cáo, không phải học sinh thật.',trang_thai:'Đang theo dõi',gv_phu_trach:'giaovien@example.test',ngay_xem_lai:A.shift(today,i===2?-2:7),phien_ban:1}));
  const schedules=[],observations=[];
  const profiles={a:[0,0,1,2],b:[0,0,0,0],c:[1,1,-1,-1],d:[9,9,9,1],e:[1,1,2,2]};
  students.forEach(s=>[-20,-17,-6,-1].forEach((offset,i)=>{const ngay=A.shift(today,offset),slot=`${s.lop}-${i}`;if(!schedules.some(x=>x.id===slot))schedules.push({id:slot,lop:s.lop,ngay,tiet:'2',mon:'Môn học minh họa',giao_vien:'demo-teacher',bat_dau:'08:30',ket_thuc:'09:15',phong:'Phòng minh họa',si_so:25});observations.push({id:`${s.id}-${i}`,hoc_sinh_id:s.id,tiet_id:slot,giao_vien:'demo-teacher',muc_do:String(profiles[s.id][i]),nhan_xet:i>1?'Minh chứng trong kỳ hiện tại (minh họa).':'Minh chứng kỳ trước (minh họa).',cap_nhat_luc:ngay+'T03:00:00Z'});}));
  return {students,schedules,observations,teachers:[{id:'demo-teacher',ho_ten:'Giáo viên minh họa',email:'giaovien@example.test',lop_duoc_phep:'7A1,8A2,9A3',trang_thai:'Hoạt động'}]};
}
$('studentForm').onsubmit=e=>saveForm(e,'students');$('teacherForm').onsubmit=e=>saveForm(e,'teachers');
$('rosterSearch').onclick=()=>searchRoster();$('rosterMore').onclick=()=>searchRoster(true);
$('rosterQuery').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();searchRoster();}};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$('tokenDialog').addEventListener('close',()=>{$('teacherToken').value='';});
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{state.page=b.dataset.page;$('search').value='';$('trendFilter').value='';render();});
['search','classFilter','statusFilter','trendFilter'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',render));
$('periodPreset').onchange=()=>{if($('periodPreset').value!=='custom'){resetPeriod(Number($('periodPreset').value));render();}};
['fromDate','toDate'].forEach(id=>$(id).onchange=()=>{$('periodPreset').value='custom';});$('applyPeriod').onclick=render;
$('addButton').onclick=()=>state.page==='teachers'?editTeacher():editStudent();$('refreshButton').onclick=refresh;
$('loginButton').onclick=()=>{$('loginError').textContent='';$('loginDialog').showModal();};
$('loginForm').onsubmit=async event=>{event.preventDefault();const submit=event.target.querySelector('[type="submit"]');submit.disabled=true;state.epoch++;try{const result=await api('auth/login',{email:$('feEmail').value.trim(),password:$('fePassword').value,client:'web'});state.token=result.token;state.session=result;sessionStorage.setItem('sgSessionToken',state.token);state.demo=false;clearData();$('loginDialog').close();$('fePassword').value='';await refresh();render();}catch(e){state.token='';sessionStorage.removeItem('sgSessionToken');$('loginError').textContent=e.message;}finally{submit.disabled=false;}};
$('logoutButton').onclick=()=>{if(state.token)void api('auth/logout',{}).catch(()=>{});state.epoch++;sessionStorage.removeItem('sgSessionToken');sessionStorage.removeItem('sgAdminToken');state.token='';state.session=null;state.demo=false;clearData();document.querySelectorAll('dialog[open]').forEach(d=>d.close());$('detailContent').replaceChildren();$('updated').textContent='Chưa đồng bộ';$('refreshButton').disabled=false;render();notify('Đã đăng xuất. Dữ liệu học sinh đã được ẩn.');};
$('copyToken').onclick=async()=>{try{await navigator.clipboard.writeText(`Máy chủ: ${$('serverAddress').value}\nMã kết nối: ${$('teacherToken').value}`);$('copyToken').textContent='Đã sao chép';}catch{$('teacherToken').select();}};
$('demoButton').onclick=()=>{if(state.token){notify('Đăng xuất trước khi mở minh họa.');return;}state.epoch++;state.demo=!state.demo;clearData();if(state.demo){Object.assign(state,demoData());resetPeriod();$('periodPreset').value='14';}render();notify(state.demo?'ĐANG XEM MINH HỌA · Tên học sinh và mọi ghi nhận đều là dữ liệu giả lập, chỉ lưu trong bộ nhớ.':'Đã thoát minh họa. Đăng nhập để xem dữ liệu thật.',state.demo?'demo-strip':'');};
$('exportButton').onclick=()=>{if(!ready()||!state.report)return;let report;try{report=getReport();}catch(e){notify(e.message,'error');return;}report.items=visibleItems(report);const url=URL.createObjectURL(new Blob([A.csv(report)],{type:'text/csv;charset=utf-8'})),a=node('a');a.href=url;a.download=`student-growth-${state.demo?'MINH-HOA-':''}${report.from}_${report.to}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
async function start(){resetPeriod();render();try{const response=await fetch('/student-growth/api/health',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error();const h=await response.json();state.configured=h.configured;if(!state.demo)notify(h.configured?'Đăng nhập bằng email FE. Quyền truy cập do Admin phân theo lớp và khối.':'Chưa cấu hình nguồn dữ liệu. Bạn có thể xem minh họa; dữ liệu thật cần khởi tạo database trên VPS.');render();if(state.token)await refresh();}catch{if(!state.demo)notify('Chưa kết nối được máy chủ. Có thể mở minh họa để xem giao diện.','error');}}
start();
