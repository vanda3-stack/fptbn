import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../lib/student-growth/api.mjs';
import {sha256,SheetsStore} from '../lib/student-growth/sheets.mjs';
import {SCHEMA} from '../lib/student-growth/schema.mjs';
const adminToken='admin-test-'.repeat(6),teacherToken='teacher-test-'.repeat(6);
const env={SHEET_ID:'test-only',GOOGLE_SERVICE_ACCOUNT_JSON:'test-only',ADMIN_TOKEN:adminToken};
const id=()=>crypto.randomUUID();
function memory(){return {tables:Object.fromEntries(Object.keys(SCHEMA).map(t=>[t,[]])),async rows(t){return structuredClone(this.tables[t]);},async append(t,rows){this.tables[t].push(...structuredClone(rows));}};}
async function fixture(){const store=memory();store.tables.GiaoVien=[{id:'teacher-a',email:'teacher@example.test',ho_ten:'GV minh họa',lop_duoc_phep:'7A1',token_sha256:await sha256(teacherToken),trang_thai:'Hoạt động'}];return {store,api:createApi(env,store)};}
async function call(api,path,token=adminToken,body,origin){return api(new Request(`https://growth.example.test/api/${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{}),...(origin?{Origin:origin}:{})},...(body?{body:JSON.stringify(body)}:{})}));}
const pupil=(extra={})=>({ma_hs:'TEST-01',ho_ten:'HS minh họa',lop:'7A1',noi_dung:'Hỗ trợ học tập',muc_tieu:'Hoàn thành bài',uu_tien:'Thông thường',trang_thai:'Đang theo dõi',requestId:id(),...extra});
test('unconfigured server refuses reads and writes without contacting Sheets',async()=>{const store=memory();const api=createApi({},store);assert.equal((await call(api,'students')).status,503);assert.equal((await call(api,'health')).status,200);assert.equal((await (await call(api,'health')).json()).configured,false);});
test('anonymous access and untrusted origins are denied',async()=>{const {api}=await fixture();assert.equal((await call(api,'students','')).status,401);assert.equal((await call(api,'students',adminToken,undefined,'https://attacker.example')).status,403);});
test('teachers see only active students in their assigned classes',async()=>{const {api,store}=await fixture();store.tables.HocSinh=[{id:'a',lop:'7A1',trang_thai:'Đang theo dõi'},{id:'b',lop:'7A4',trang_thai:'Đang theo dõi'},{id:'c',lop:'7A1',trang_thai:'Tạm dừng'}];const response=await call(api,'students',teacherToken);assert.equal(response.status,200);assert.deepEqual((await response.json()).students.map(s=>s.id),['a']);assert.equal((await call(api,'students',teacherToken,pupil())).status,403);assert.equal((await call(api,'teachers',teacherToken)).status,403);});
test('student save is idempotent and stale edits cannot overwrite a newer version',async()=>{const {api,store}=await fixture();const body=pupil();const first=await (await call(api,'students',adminToken,body)).json();assert.equal((await call(api,'students',adminToken,body)).status,200);assert.equal(store.tables.HocSinh.length,1);const updated={...body,id:first.student.id,phien_ban:1,noi_dung:'Đã cập nhật',requestId:id()};assert.equal((await call(api,'students',adminToken,updated)).status,200);assert.equal((await call(api,'students',adminToken,{...updated,requestId:id()})).status,409);assert.equal(store.tables.HocSinh.length,2);});
test('duplicate student code is rejected and invalid status does not write',async()=>{const {api,store}=await fixture();assert.equal((await call(api,'students',adminToken,pupil())).status,200);assert.equal((await call(api,'students',adminToken,pupil())).status,409);assert.equal((await call(api,'students',adminToken,pupil({ma_hs:'TEST-02',trang_thai:'Invalid'}))).status,400);assert.equal(store.tables.HocSinh.length,1);});
test('concurrent requests in one process serialize duplicate checks',async()=>{const {api,store}=await fixture();const results=await Promise.all([call(api,'students',adminToken,pupil()),call(api,'students',adminToken,pupil())]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(store.tables.HocSinh.length,1);});
test('teacher token is stored hashed, not returned on later reads, and can be revoked',async()=>{const {api,store}=await fixture();const r=await call(api,'teachers',adminToken,{email:'second@example.test',ho_ten:'GV minh họa B',lop_duoc_phep:'7A4',requestId:id()});const created=await r.json();assert.equal(created.token.length,64);assert.equal(store.tables.GiaoVien.at(-1).token_sha256,await sha256(created.token));assert.equal(created.teacher.token_sha256,undefined);const listing=await (await call(api,'teachers')).json();assert.equal(JSON.stringify(listing).includes('token_sha256'),false);const revoke=await call(api,'teachers',adminToken,{...created.teacher,trang_thai:'Đã thu hồi',requestId:id()});assert.equal(revoke.status,200);assert.equal((await call(api,'session',created.token)).status,401);});
test('schedule imports enforce classes and cannot impersonate another teacher',async()=>{const {api,store}=await fixture();const body={requestId:id(),slots:[{cls:'7A1',date:'2026-11-30',slot:'2',start:'08:50',end:'09:35',subject:'Môn minh họa',room:'A',students:24}]};assert.equal((await call(api,'schedules',teacherToken,{...body,slots:[{...body.slots[0],cls:'7A4'}]})).status,403);assert.equal(store.tables.TietHoc.length,0);assert.equal((await call(api,'schedules',teacherToken,body)).status,200);assert.equal(store.tables.TietHoc[0].giao_vien,'teacher-a');await call(api,'schedules',teacherToken,body);assert.equal(store.tables.TietHoc.length,1);});
test('observations require a matching teacher-owned slot and authorized student',async()=>{const {api,store}=await fixture();store.tables.HocSinh=[{id:'student-a',lop:'7A1',trang_thai:'Đang theo dõi'}];store.tables.TietHoc=[{id:'slot-a',giao_vien:'teacher-a',lop:'7A1'},{id:'slot-b',giao_vien:'teacher-b',lop:'7A1'}];const body={hoc_sinh_id:'student-a',tiet_id:'slot-b',muc_do:'1',nhan_xet:'Minh họa',requestId:id()};assert.equal((await call(api,'observations',teacherToken,body)).status,403);assert.equal((await call(api,'observations',teacherToken,{...body,tiet_id:'slot-a'})).status,200);assert.equal(store.tables.DanhGia.length,1);});
test('Sheets writes use RAW so notes beginning with = remain text',async()=>{let captured;const store=new SheetsStore({SHEET_ID:'test'},async(url,options)=>{captured={url,options};return Response.json({updates:{updatedRows:1}});});store.token=async()=>'test-token';await store.append('HocSinh',[{id:'a',noi_dung:'=IMPORTXML("https://example.test")'}]);assert.match(captured.url,/valueInputOption=RAW/);assert.equal(JSON.parse(captured.options.body).values[0][4],'=IMPORTXML("https://example.test")');});
test('reports require admin, compare observations and never return teacher secrets',async()=>{
  const {api,store}=await fixture();
  store.tables.HocSinh=[{id:'a',lop:'7A1',ho_ten:'HS A',trang_thai:'Đang theo dõi'}];
  const dates=['2026-11-04','2026-11-05','2026-11-18','2026-11-19'];
  store.tables.TietHoc=dates.map((ngay,i)=>({id:'s'+i,ngay,lop:'7A1',giao_vien:'teacher-a'}));
  store.tables.DanhGia=dates.map((_,i)=>({id:'o'+i,hoc_sinh_id:'a',tiet_id:'s'+i,giao_vien:'teacher-a',muc_do:i<2?'0':'2'}));
  assert.equal((await call(api,'reports',teacherToken)).status,403);
  const response=await call(api,'reports?from=2026-11-17&to=2026-11-30');assert.equal(response.status,200);const data=await response.json();
  assert.equal(data.summary.improving,1);assert.equal(data.items[0].current.count,2);assert.equal(JSON.stringify(data).includes('token_sha256'),false);
  assert.equal((await call(api,'reports?to=invalid')).status,400);
  assert.equal((await call(api,'reports?from=2026-02-30&to=2026-11-30')).status,400);
});
test('later observation replaces a score for one student and lesson',async()=>{
  const {api,store}=await fixture();store.tables.HocSinh=[{id:'a',lop:'7A1',trang_thai:'Đang theo dõi'}];store.tables.TietHoc=[{id:'s',giao_vien:'teacher-a',lop:'7A1'}];
  for(const muc_do of ['0','2'])assert.equal((await call(api,'observations',teacherToken,{hoc_sinh_id:'a',tiet_id:'s',muc_do,requestId:id()})).status,200);
  const result=await (await call(api,'observations')).json();assert.equal(result.observations.length,1);assert.equal(result.observations[0].muc_do,'2');assert.equal(store.tables.DanhGia.length,2);
});
test('Sheets reads retain populated history beyond 10,000 rows',async()=>{
  let requested;const history=Array.from({length:10005},(_,i)=>['row-'+i]);
  const store=new SheetsStore({SHEET_ID:'test-only'},async url=>{requested=decodeURIComponent(url);return Response.json({values:[SCHEMA.DanhGia,...history]});});store.token=async()=>'test-token';
  const rows=await store.rows('DanhGia');assert.equal(rows.length,10005);assert.match(requested,/DanhGia!A1:H$/);assert.equal(rows.at(-1).id,'row-10004');
});
