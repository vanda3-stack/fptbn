'use strict';
(()=>{
 const $=id=>document.getElementById(id);if(!$('teacherGrowthFields'))return;
 const state={ready:false,profiles:new Map(),classes:[],epoch:0,editing:null,editorVersion:0,needsReload:false};
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const notice=text=>{$('teacherGrowthMessage').textContent=text;};
 function profile(id){return state.profiles.get(Number(id));}
 function labels(ids){const set=new Set(ids);return state.classes.filter(c=>set.has(Number(c.id))).map(c=>c.class_code);}
 const effectiveHome=p=>p?labels(p.homeroomIds):[];
 async function request(){
  const response=await fetch('/api/admin/student-growth/access',{headers:{Authorization:'Bearer '+(sessionStorage.getItem('fptbnAdminToken')||''),Accept:'application/json'},cache:'no-store'});
  return parse(response);
 }
 async function parse(response){
  let data;try{data=await response.json();}catch{throw Error(`Máy chủ trả về HTTP ${response.status}, chưa xác nhận lưu. Tải lại phân quyền trước khi thử lại.`);}
  if(!response.ok||data.success===false)throw Error(data.error||data.message||`Không thể xử lý phân quyền (HTTP ${response.status}).`);return data;
 }
 async function load(){
  const epoch=++state.epoch,token=sessionStorage.getItem('fptbnAdminToken');state.ready=false;$('teacherHomeroomFilter').disabled=true;
  try{const data=await request();if(epoch!==state.epoch||sessionStorage.getItem('fptbnAdminToken')!==token)return false;
   state.classes=data.classes;state.profiles=new Map(data.teachers.map(p=>[Number(p.id),p]));state.ready=true;$('teacherHomeroomFilter').disabled=false;$('teacherGrowthLoadStatus').textContent='Quyền Student Growth được quản lý ngay trong hồ sơ giáo viên.';return true;
  }catch(e){if(epoch===state.epoch)$('teacherGrowthLoadStatus').textContent=e.message;return false;}
 }
 function cells(teacher){
  const p=profile(teacher.id),tds=[node('td'),node('td'),node('td')];
  if(!state.ready||!p){tds.forEach(td=>td.append(node('span','Chưa tải quyền','teacher-growth-muted')));return tds.map(e=>e.outerHTML).join('');}
  const home=effectiveHome(p),taught=labels(p.subjectIds),leader=p.leadGrades.some(g=>g>=6&&g<=9);
  tds[0].append(node('span',home.length?home.join(', '):'Không',home.length?'badge badge-active':'teacher-growth-muted'));
  tds[1].className='teacher-growth-class-cell';if(taught.length<=4)tds[1].textContent=taught.join(', ')||'Chưa phân lớp';else{const details=node('details'),summary=node('summary',`${taught.slice(0,3).join(', ')} · ${taught.length} lớp`);details.append(summary,node('p',taught.join(', ')));tds[1].append(details);}
  const enabled=p.active&&p.webEnabled&&(home.length||leader);tds[2].append(node('span',!p.active?'Tài khoản khóa':enabled?'Được đăng nhập':'Chưa cấp',enabled?'badge badge-active':'badge badge-locked'));if(leader)tds[2].append(node('div','Khối trưởng THCS','teacher-growth-muted'));
  return tds.map(e=>e.outerHTML).join('');
 }
 function matches(teacher,filter){if(!filter)return true;const p=profile(teacher.id);if(!state.ready||!p)return false;const home=effectiveHome(p).length>0;return filter==='yes'?home:filter==='no'?!home:filter==='lead'?p.leadGrades.some(g=>g>=6&&g<=9):filter==='web'?p.active&&p.webEnabled&&(home||p.leadGrades.some(g=>g>=6&&g<=9)):false;}
 function searchable(teacher){const p=profile(teacher.id);return p?[...labels(p.homeroomIds),...labels(p.subjectIds)].join(' '):'';}
 function checklist(target,selected){const wanted=new Set(selected);$(target).replaceChildren(...state.classes.map(c=>{const label=node('label'),input=node('input');input.type='checkbox';input.value=String(c.id);input.checked=wanted.has(Number(c.id));label.dataset.grade=String(c.grade_level);label.dataset.code=c.class_code.toLocaleLowerCase('vi');label.append(input,node('span',`${c.class_code} · Khối ${c.grade_level}`));return label;}));}
 function filterClasses(){const band=$('teacherGrowthBand').value,q=$('teacherGrowthClassSearch').value.trim().toLocaleLowerCase('vi');document.querySelectorAll('#teacherGrowthHomeList label,#teacherGrowthSubjectList label').forEach(l=>{const g=Number(l.dataset.grade),visible=band==='all'||(band==='secondary'&&g>=6&&g<=12)||(band==='thcs'&&g>=6&&g<=9)||(band==='thpt'&&g>=10&&g<=12);l.hidden=!visible||!!q&&!l.dataset.code.includes(q);});}
 function controls(){const can=state.ready&&state.editing&&Number(state.editing.is_active)===1;document.querySelectorAll('#teacherGrowthFields input,#teacherGrowthFields select,#teacherGrowthFields button[data-band]').forEach(e=>{e.disabled=!can;});$('teacherGrowthHomeBox').hidden=!$('teacherIsHomeroom').checked;$('teacherWebEnabled').disabled=!can||!($('teacherIsHomeroom').checked||$('teacherIsThcsLead').checked);if($('teacherWebEnabled').disabled)$('teacherWebEnabled').checked=false;}
 function edit(teacher){
  state.editing=teacher||null;state.needsReload=false;const p=teacher?profile(teacher.id):null;state.editorVersion=p?.version||0;
  $('teacherIsHomeroom').checked=!!effectiveHome(p).length;$('teacherIsThcsLead').checked=!!p?.leadGrades.some(g=>g>=6&&g<=9);$('teacherWebEnabled').checked=!!p?.webEnabled;
  checklist('teacherGrowthHomeList',p?.homeroomIds||[]);checklist('teacherGrowthSubjectList',p?.subjectIds||[]);$('teacherGrowthBand').value='secondary';$('teacherGrowthClassSearch').value='';filterClasses();controls();
  notice(!teacher?'Lưu tài khoản mới trước, sau đó mở Sửa giáo viên để phân lớp và cấp quyền.':!state.ready?'Chưa tải được phân quyền. Bấm Tải lại phân quyền trước khi lưu.':Number(teacher.is_active)!==1?'Tài khoản đang khóa. Quyền đăng nhập không có hiệu lực.':'Bấm Lưu giáo viên để lưu tài khoản và phân quyền trong cùng một giao dịch.');
 }
 function payload(id){
  if(state.editing&&Number(state.editing.is_active)!==1)return undefined;
  if(!state.ready||state.needsReload||!profile(id))throw Error('Tải lại phân quyền trước khi lưu giáo viên.');
  const selected=target=>Array.from($(target).querySelectorAll('input:checked'),i=>Number(i.value));
  const home=$('teacherIsHomeroom').checked?selected('teacherGrowthHomeList'):[],lead=$('teacherIsThcsLead').checked?[6,7,8,9]:[];
  if($('teacherIsHomeroom').checked&&!home.length)throw Error('Chọn ít nhất một lớp chủ nhiệm cho GVCN.');
  if($('teacherWebEnabled').checked&&!home.length&&!lead.length)throw Error('Quyền website chỉ cấp cho GVCN hoặc khối trưởng THCS.');
  return {version:state.editorVersion,homeroomIds:home,subjectIds:selected('teacherGrowthSubjectList'),leadGrades:lead,webEnabled:$('teacherWebEnabled').checked};
 }
 async function verify(id,expected,version,email,name){
  if(!expected)return;const epoch=state.epoch,token=sessionStorage.getItem('fptbnAdminToken');state.needsReload=true;let data;
  try{data=await request();}catch(e){throw Error('Chưa xác nhận được dữ liệu sau khi lưu. Bấm Tải lại phân quyền để kiểm tra. '+e.message);}
  if(epoch!==state.epoch||sessionStorage.getItem('fptbnAdminToken')!==token)throw Error('Phiên quản trị đã thay đổi. Đăng nhập lại trước khi tiếp tục.');
  const actual=data.teachers.find(t=>Number(t.id)===Number(id));const same=(a,b)=>JSON.stringify([...a].sort((x,y)=>x-y))===JSON.stringify([...b].sort((x,y)=>x-y));
  if(!actual||actual.version!==version||actual.email!==email||actual.name!==name||actual.webEnabled!==expected.webEnabled||!same(actual.homeroomIds,expected.homeroomIds)||!same(actual.subjectIds,expected.subjectIds)||!same(actual.leadGrades,expected.leadGrades))throw Error('Dữ liệu vừa thay đổi hoặc chưa khớp bản lưu. Bấm Tải lại phân quyền để kiểm tra.');
  state.classes=data.classes;state.profiles=new Map(data.teachers.map(p=>[Number(p.id),p]));state.ready=true;state.needsReload=false;
 }
 $('teacherIsHomeroom').onchange=()=>{if(!$('teacherIsHomeroom').checked)document.querySelectorAll('#teacherGrowthHomeList input').forEach(i=>{i.checked=false;});controls();};$('teacherIsThcsLead').onchange=controls;
 $('teacherGrowthBand').onchange=filterClasses;$('teacherGrowthClassSearch').oninput=filterClasses;
 document.querySelectorAll('#teacherGrowthFields button[data-band]').forEach(button=>button.onclick=()=>{const band=button.dataset.band;document.querySelectorAll('#teacherGrowthSubjectList label').forEach(label=>{const g=Number(label.dataset.grade),input=label.querySelector('input');if(band==='clear')input.checked=false;else if((band==='thcs'&&g>=6&&g<=9)||(band==='thpt'&&g>=10&&g<=12))input.checked=true;});});
 $('teacherGrowthReload').onclick=async()=>{const teacher=state.editing;if(await load()){const p=teacher?profile(teacher.id):null;if(p){$('modalTeacherEmail').value=p.email;$('modalTeacherName').value=p.name;}edit(p?{...teacher,email:p.email,full_name:p.name,is_active:p.active?1:0}:teacher);if(typeof applyTeacherFilters==='function')applyTeacherFilters();}};
 window.addEventListener('fptbn-admin-logout',()=>{state.epoch++;state.ready=false;state.profiles.clear();state.classes=[];edit(null);});
 window.StudentGrowthTeachers={load,edit,payload,verify,parse,cells,matches,searchable,unknownSave:()=>{state.needsReload=true;notice('Chưa xác nhận được dữ liệu. Bấm Tải lại phân quyền để kiểm tra trước khi lưu tiếp.');}};
})();
