'use strict';
(()=>{
 const $=id=>document.getElementById(id);if(!$('growthAccessForm'))return;
 const state={teachers:[],classes:[],teacher:null,epoch:0};
 const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
 function message(text){$('growthAccessMessage').textContent=text;}
 async function api(body){const r=await fetch('/api/admin/student-growth/access',{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||d.message||'Không thể đọc/lưu phân quyền.');return d;}
 function checks(target,items,selected){$(target).replaceChildren(...items.map(([id,label])=>{const l=node('label'),i=node('input');i.type='checkbox';i.value=id;i.checked=selected.includes(Number(id));l.append(i,node('span',label));return l;}));}
 function render(){const t=state.teacher;const classes=state.classes.map(c=>[c.id,`${c.class_code} · Khối ${c.grade_level}`]);checks('growthHomeroom',classes,t?.homeroomIds||[]);checks('growthSubject',classes,t?.subjectIds||[]);checks('growthLead',[6,7,8,9,10,11,12].map(g=>[g,`Khối ${g}`]),t?.leadGrades||[]);$('growthAccessSave').disabled=!t;$('growthSelected').textContent=t?`${t.name} · ${t.email} · Phiên bản ${t.version}`:'Chọn giáo viên để phân quyền.';}
 async function load(){const epoch=++state.epoch;$('growthAccessSave').disabled=true;message('Đang tải giáo viên và lớp của năm học hiện tại…');try{const d=await api();if(epoch!==state.epoch)return;state.teachers=d.teachers;state.classes=d.classes;const selected=$('growthTeacher').value;$('growthTeacher').replaceChildren(new Option('Chọn giáo viên FE…',''),...state.teachers.filter(t=>t.active&&/@fe\.edu\.vn$/i.test(t.email)).map(t=>new Option(`${t.name} — ${t.email}`,String(t.id))));$('growthTeacher').value=selected;state.teacher=state.teachers.find(t=>String(t.id)===selected)||null;render();message('Phân quyền có hiệu lực ngay ở website và lần đồng bộ tiếp theo của extension.');}catch(e){message(e.message);}}
 $('growthTeacher').onchange=()=>{state.teacher=state.teachers.find(t=>String(t.id)===$('growthTeacher').value)||null;render();};
 $('growthAccessReload').onclick=load;
 $('growthAllSecondary').onclick=()=>document.querySelectorAll('#growthLead input').forEach(i=>{i.checked=true;});
 $('growthAccessForm').onsubmit=async e=>{e.preventDefault();if(!state.teacher)return;const selected=id=>Array.from($(id).querySelectorAll('input:checked'),i=>Number(i.value));const t=state.teacher,epoch=state.epoch;const body={teacherId:t.id,version:t.version,homeroomIds:selected('growthHomeroom'),subjectIds:selected('growthSubject'),leadGrades:selected('growthLead')};$('growthAccessSave').disabled=true;try{await api(body);if(epoch!==state.epoch)return;await load();message('Đã lưu phân quyền. Thu hồi toàn bộ bằng cách bỏ chọn cả ba nhóm quyền rồi lưu.');}catch(error){if(epoch===state.epoch){message(error.message);$('growthAccessSave').disabled=false;}}};
 document.querySelector('[data-page="growth"]').addEventListener('click',load);
 window.addEventListener('fptbn-admin-ready',()=>{if($('page-growth').classList.contains('active'))void load();});
 window.addEventListener('fptbn-admin-logout',()=>{state.epoch++;state.teachers=[];state.classes=[];state.teacher=null;$('growthTeacher').replaceChildren();render();message('Đăng nhập quản trị để phân quyền.');});
})();
