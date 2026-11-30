import {test} from 'node:test';import assert from 'node:assert/strict';
import {createApi} from '../lib/student-growth/api.mjs';import {sha256} from '../lib/student-growth/utils.mjs';
async function fixture(){
 const tokens={home:'h'.repeat(64),lead:'l'.repeat(64),subject:'s'.repeat(64),admin:'a'.repeat(64)};
 const users={home:{role:'teacher',id:'t-home',email:'home@fe.edu.vn',roles:['homeroom'],webEnabled:true,homeroomIds:[11],subjectIds:[],reviewIds:[11],readIds:[11],subjectClasses:[]},lead:{role:'teacher',id:'t-lead',email:'lead@fe.edu.vn',roles:['grade_lead'],webEnabled:true,leadGrades:[6,7,8,9],homeroomIds:[],subjectIds:[],reviewIds:[11,12],readIds:[11,12],subjectClasses:[]},subject:{role:'teacher',id:'t-subject',email:'subject@fe.edu.vn',roles:['subject'],webEnabled:false,homeroomIds:[],subjectIds:[11],reviewIds:[],readIds:[11],subjectClasses:['7A1']}};
 const sources=[{monitor_student_id:101,monitor_class_id:11,ma_hs:'HS-1',ho_ten:'HS lớp chủ nhiệm',lop:'7A1'},{monitor_student_id:102,monitor_class_id:12,ma_hs:'HS-2',ho_ten:'HS lớp khác',lop:'8A1'}];
 const tables={HocSinh:sources.map((s,i)=>({...s,id:'p'+i,noi_dung:'Nội dung',muc_tieu:'Mục tiêu',trang_thai:'Đang theo dõi',source_active:true,phien_ban:1})),GiaoVien:[{id:'t-subject',ho_ten:'GVBM',email:'subject@fe.edu.vn',token_sha256:'private-hash'},{id:'other',ho_ten:'Ngoài phạm vi',email:'other@fe.edu.vn'}],TietHoc:[{id:'s1',giao_vien:'t-subject',lop:'7A1',ngay:'2026-11-30'},{id:'s2',giao_vien:'other',lop:'8A1',ngay:'2026-11-30'}],DanhGia:[{id:'o1',hoc_sinh_id:'p0',giao_vien:'t-subject',tiet_id:'s1',muc_do:'2'},{id:'o2',hoc_sinh_id:'p1',giao_vien:'other',tiet_id:'s2',muc_do:'-1'}]};
 const hashes=Object.fromEntries(await Promise.all(Object.entries(tokens).map(async([k,v])=>[await sha256(v),k])));
 const store={login:async()=>null,rows:async tab=>structuredClone(tables[tab]),identity:async hash=>structuredClone(users[hashes[hash]]||null),roster:async({studentId,classId,classIds})=>sources.filter(s=>(!studentId||(s.monitor_student_id===studentId&&s.monitor_class_id===classId))&&(!classIds||classIds.includes(s.monitor_class_id))),transaction:async fn=>fn(store),append:async(tab,rows)=>tables[tab].push(...structuredClone(rows))};
 const api=createApi({},store,{resolveAdmin:async token=>token===tokens.admin?{id:1}:null});
 const call=(path,who='home',body)=>api(new Request('https://fptbnmonitor.online/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+tokens[who],...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 return{call,users,tables};
}
test('GVCN only receives pupils and observations in assigned homeroom; khối trưởng sees aggregate',async()=>{
 const {call}=await fixture();const home=await (await call('dashboard')).json();assert.deepEqual(home.students.map(s=>s.id),['p0']);assert.deepEqual(home.observations.map(o=>o.id),['o1']);assert.equal(home.students[0].can_edit,true);assert.equal(home.teachers.some(t=>t.id==='other'),false);
 const lead=await (await call('dashboard','lead')).json();assert.equal(lead.students.length,2);assert.ok(lead.students.every(s=>s.can_edit===false));assert.equal(JSON.stringify(lead).includes('private-hash'),false);
});
test('grade lead cannot create or edit profiles; GVCN cannot cross the assigned class boundary',async()=>{
 const {call}=await fixture();const body={monitor_student_id:102,monitor_class_id:12,requestId:crypto.randomUUID()};assert.equal((await call('students','lead',body)).status,403);assert.equal((await call('students','home',body)).status,403);assert.equal((await call('students','home',{...body,id:'p1',phien_ban:1})).status,403);
 const roster=await (await call('roster?q=HS')).json();assert.deepEqual(roster.students.map(s=>s.monitor_class_id),[11]);assert.equal((await call('roster?q=HS','lead')).status,403);
});
test('subject teacher extension sees active pupils in its taught class and own observations',async()=>{
 const {call,tables}=await fixture();const list=await (await call('extension/students?class=7A1','subject')).json();assert.deepEqual(list.students.map(s=>s.id),['p0']);assert.equal((await call('extension/students?class=8A1','subject')).status,403);assert.equal((await call('reports','subject')).status,403);
 tables.HocSinh.push({...tables.HocSinh[0],id:'p-new',monitor_student_id:103});assert.equal((await (await call('extension/students?class=7A1','subject')).json()).students.length,2);
 tables.HocSinh[0].trang_thai='Tạm dừng';assert.deepEqual((await (await call('extension/students?class=7A1','subject')).json()).students.map(s=>s.id),['p-new']);
});
test('access removal takes effect on the next authenticated request without changing the token',async()=>{
 const {call,users}=await fixture();assert.equal((await call('dashboard')).status,200);users.home.roles=[];assert.equal((await call('dashboard')).status,403);users.home=null;assert.equal((await call('session')).status,401);
});
test('subject-only sessions cannot enter the website even when obtained through the extension',async()=>{
 const {call,users}=await fixture();assert.equal((await call('dashboard','subject')).status,403);assert.equal((await call('students','subject')).status,403);assert.equal((await call('extension/students?class=7A1','subject')).status,200);
 users.home.webEnabled=false;assert.equal((await call('dashboard','home')).status,403);assert.equal((await call('students','home',{monitor_student_id:103,monitor_class_id:11,requestId:crypto.randomUUID()})).status,403);
 assert.equal((await call('dashboard','lead')).status,200);
});
