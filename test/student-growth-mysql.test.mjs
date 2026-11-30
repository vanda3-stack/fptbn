import {test} from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {MySqlStore,initializeSchema} from '../lib/student-growth/database.mjs';
import {createApi} from '../lib/student-growth/api.mjs';
const enabled=process.env.SG_TEST_DB_HOST;
test('real MySQL: persistence, roster linkage, transactions and concurrent APIs', {skip:!enabled}, async t=>{
 const database=process.env.SG_TEST_DB_NAME;
 assert.equal(database,'fptbn_growth_test','refuse any database other than the disposable CI database');
 assert.ok(['127.0.0.1','localhost'].includes(enabled),'only use a dedicated local test service');
 const db=mysql.createPool({host:enabled,port:Number(process.env.SG_TEST_DB_PORT||3306),user:process.env.SG_TEST_DB_USER,password:process.env.SG_TEST_DB_PASSWORD,database,connectionLimit:5,charset:'utf8mb4'});
 t.after(()=>db.end());
 for(const name of ['sg_access_audit','sg_sessions','sg_access','teachers','sg_revisions','sg_observations','sg_schedules','sg_students','sg_teachers','sg_write_lock','sg_schema_versions','student_enrollments','classes','students','school_years'])await db.query('DROP TABLE IF EXISTS '+name);
 await db.query('CREATE TABLE school_years (id INT PRIMARY KEY,name VARCHAR(100),is_current TINYINT) ENGINE=InnoDB');
 await db.query('CREATE TABLE classes (id INT PRIMARY KEY,class_code VARCHAR(100),school_year_id INT,is_active TINYINT,grade_level INT) ENGINE=InnoDB');
 await db.query('CREATE TABLE students (id INT PRIMARY KEY,student_code VARCHAR(100),full_name VARCHAR(255),is_active TINYINT,password_hash VARCHAR(100)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 await db.query('CREATE TABLE student_enrollments (student_id INT,class_id INT) ENGINE=InnoDB');
 await db.query("INSERT INTO school_years VALUES (1,'2026-2027',1),(2,'2025-2026',0)");
 await db.query("INSERT INTO classes VALUES (11,'7A1',1,1,7),(12,'7A2',1,1,7),(13,'6A1',2,1,6)");
 for(let i=1;i<=35;i++){await db.query('INSERT INTO students VALUES (?,?,?,?,?)',[i,'TEST-'+String(i).padStart(3,'0'),'Học sinh minh họa '+i,1,'not-returned']);await db.query('INSERT INTO student_enrollments VALUES (?,11)',[i]);}
 await db.query('INSERT INTO student_enrollments VALUES (1,13)');
 await db.query('CREATE TABLE teachers (id INT PRIMARY KEY,email VARCHAR(200),full_name VARCHAR(255),password_hash VARCHAR(255),is_active TINYINT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 await db.query("INSERT INTO teachers VALUES (7,'home@fe.edu.vn','GVCN thử nghiệm','fixture-password',1),(8,'subject@fe.edu.vn','GVBM thử nghiệm','fixture-password',1),(9,'lead@fe.edu.vn','Khối trưởng thử nghiệm','fixture-password',1)");
 await initializeSchema(db);await initializeSchema(db);
 const env={LEGACY_AUTH:true,ADMIN_TOKEN:'admin-test-'.repeat(6)},store=new MySqlStore(db),api=createApi(env,store),api2=createApi(env,new MySqlStore(db));
 const call=(path,body,token=env.ADMIN_TOKEN,target=api)=>target(new Request('https://fptbnmonitor.online/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}));
 const pupil=(source=1,extra={})=>({monitor_student_id:source,monitor_class_id:11,noi_dung:'Cần hỗ trợ',muc_tieu:'Hoàn thành bài',uu_tien:'Thông thường',trang_thai:'Đang theo dõi',requestId:crypto.randomUUID(),...extra});
 let student,teacherToken,teacherId,slot;
 await t.test('roster reuses current-year pupils, paginates, and never exposes passwords',async()=>{
  const first=await (await call('roster?q=7A1')).json();assert.equal(first.students.length,30);assert.equal(first.hasMore,true);assert.equal(JSON.stringify(first).includes('password_hash'),false);assert.ok(first.students.every(s=>s.lop==='7A1'));
  const second=await (await call('roster?q=7A1&offset=30')).json();assert.equal(second.students.length,5);assert.equal((await (await call('roster?q=6A1')).json()).students.length,0);assert.equal((await (await call('roster?q=%25%25')).json()).students.length,0);
 });
 await t.test('tracking stores a source link and preserves all existing roster rows',async()=>{
  const r=await call('students',pupil(1,{ho_ten:'forged',lop:'wrong'}));assert.equal(r.status,200);student=(await r.json()).student;assert.equal(student.ho_ten,'Học sinh minh họa 1');assert.equal(student.lop,'7A1');
  const [[counts]]=await db.query('SELECT COUNT(*) AS n FROM students');assert.equal(counts.n,35);assert.equal((await call('students',pupil())).status,409);
  await db.query('UPDATE students SET full_name=? WHERE id=1',['Học sinh đổi tên trong Monitor']);const list=await (await call('students')).json();assert.equal(list.students[0].ho_ten,'Học sinh đổi tên trong Monitor');
 });
 await t.test('two API instances serialize duplicates and retain an old retry after later edits',async()=>{
  const results=await Promise.all([call('students',pupil(20)),call('students',pupil(20),env.ADMIN_TOKEN,api2)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const body=pupil(21);const first=(await (await call('students',body)).json()).student;assert.equal((await call('students',{...pupil(21),id:first.id,phien_ban:1,muc_tieu:'Mục tiêu mới'})).status,200);
  const replay=await (await call('students',body)).json();assert.equal(replay.student.id,first.id);assert.equal(replay.student.phien_ban,1);const [[rows]]=await db.query("SELECT COUNT(*) AS n FROM sg_revisions WHERE kind='HocSinh' AND record_id=?",[first.id]);assert.equal(rows.n,2);
 });
 await t.test('teacher schedule, observations and revisions persist after recreating the API',async()=>{
  const r=await call('teachers',{email:'teacher@example.test',ho_ten:'GV minh họa',lop_duoc_phep:'7A1',requestId:crypto.randomUUID()});const created=await r.json();teacherToken=created.token;teacherId=created.teacher.id;assert.equal(teacherToken.length,64);
  const payload={requestId:crypto.randomUUID(),slots:[{cls:'7A1',date:'2026-11-30',slot:2,start:'08:50',end:'09:35',subject:'Tin học'}]};assert.equal((await call('schedules',payload,teacherToken)).status,200);slot=(await (await call('schedules',undefined,teacherToken)).json()).schedules[0];
  for(const muc_do of ['0','2'])assert.equal((await call('observations',{hoc_sinh_id:student.id,tiet_id:slot.id,muc_do,nhan_xet:'=literal text',requestId:crypto.randomUUID()},teacherToken)).status,200);
  const fresh=createApi(env,new MySqlStore(db));const list=await (await call('observations',undefined,env.ADMIN_TOKEN,fresh)).json();assert.equal(list.observations.length,1);assert.equal(list.observations[0].muc_do,'2');assert.equal(list.observations[0].nhan_xet,'=literal text');
  const [[n]]=await db.query("SELECT COUNT(*) AS n FROM sg_revisions WHERE kind='DanhGia'");assert.equal(n.n,2);
 });
 await t.test('a failed batch rolls back current rows and revision rows together',async()=>{
  const before=await db.query('SELECT COUNT(*) AS n FROM sg_revisions');const source=(await store.rows('HocSinh'))[0];
  await assert.rejects(store.transaction(async tx=>{await tx.append('HocSinh',[{...source,muc_tieu:'Should roll back',yeu_cau_id:crypto.randomUUID(),cap_nhat_luc:new Date().toISOString()}]);throw new Error('fixture rollback');}));
  const after=await db.query('SELECT COUNT(*) AS n FROM sg_revisions');assert.equal(after[0][0].n,before[0][0].n);assert.equal((await store.rows('HocSinh'))[0].muc_tieu,source.muc_tieu);
 });
 await t.test('moved or inactive source pupil is hidden from teacher observations until class is updated',async()=>{
  await db.query('UPDATE student_enrollments SET class_id=12 WHERE student_id=1 AND class_id=11');
  const pupils=(await (await call('students',undefined,teacherToken)).json()).students;assert.equal(pupils.some(s=>s.id===student.id),false);
  assert.equal((await call('observations',{hoc_sinh_id:student.id,tiet_id:slot.id,muc_do:'2',requestId:crypto.randomUUID()},teacherToken)).status,403);
  const updated=await call('students',{...pupil(),id:student.id,phien_ban:1,monitor_class_id:12});assert.equal(updated.status,200);assert.equal((await updated.json()).student.lop,'7A2');
 });
 await t.test('revoked teachers fail even when a write was waiting for the shared lock',async()=>{
  const held=await db.getConnection();await held.beginTransaction();await held.query('SELECT id FROM sg_write_lock WHERE id=1 FOR UPDATE');
  let signal;const reached=new Promise(resolve=>{signal=resolve;});const waitingStore=new MySqlStore(db);
  waitingStore.transaction=fn=>{signal();return MySqlStore.prototype.transaction.call(waitingStore,fn);};
  const response=call('schedules',{requestId:crypto.randomUUID(),slots:[{cls:'7A1',date:'2026-12-01',slot:2,start:'08:50',end:'09:35',subject:'Tin học'}]},teacherToken,createApi(env,waitingStore));
  await reached;
  const teacher=(await store.rows('GiaoVien')).find(t=>t.id===teacherId);
  // Write the revocation under the same lock, then let the queued request proceed.
  await held.query("UPDATE sg_teachers SET trang_thai='Đã thu hồi' WHERE id=?",[teacher.id]);await held.commit();held.release();assert.equal((await response).status,401);
 });
 await t.test('FE login, scoped grants and immediate website-to-extension updates',async()=>{
  for(const [teacherId,homeroomIds,subjectIds,leadGrades]of [[7,[11],[],[]],[8,[],[11],[]],[9,[],[],[6,7,8,9,10,11,12]]]){
   assert.equal((await store.transaction(tx=>tx.saveAccess({teacherId,version:0,homeroomIds,subjectIds,leadGrades},1))).version,1);
  }
  const fe=createApi({},new MySqlStore(db));
  const login=async email=>{const r=await call('auth/login',{email,password:'fixture-password'},'',fe);assert.equal(r.status,200);return (await r.json()).token;};
  assert.equal((await call('auth/login',{email:'home@other.test',password:'fixture-password'},'',fe)).status,400);
  assert.equal((await call('auth/login',{email:'home@fe.edu.vn',password:'wrong'},'',fe)).status,401);
  const home=await login('home@fe.edu.vn'),subject=await login('subject@fe.edu.vn'),lead=await login('lead@fe.edu.vn');
  assert.equal((await call('students',pupil(30),lead,fe)).status,403);
  assert.equal((await (await call('roster?q=7A2',undefined,home,fe)).json()).students.length,0);
  assert.equal((await call('students',{...pupil(1),id:student.id,phien_ban:2,monitor_class_id:12},home,fe)).status,403);
  const created=await call('students',pupil(30),home,fe);assert.equal(created.status,200);const profile=(await created.json()).student;assert.equal(profile.gv_phu_trach,'home@fe.edu.vn');
  const extension=await (await call('extension/students?class=7A1',undefined,subject,fe)).json();assert.ok(extension.students.some(s=>s.id===profile.id));
  assert.equal((await call('extension/students?class=7A2',undefined,subject,fe)).status,403);
  const payload={requestId:crypto.randomUUID(),slots:[{cls:'7A1',date:'2026-11-30',slot:5,start:'10:00',end:'10:45',subject:'Tin học'}]};assert.equal((await call('schedules',payload,subject,fe)).status,200);
  const own=(await (await call('schedules?own=1',undefined,subject,fe)).json()).schedules[0];
  const rating={hoc_sinh_id:profile.id,tiet_id:own.id,muc_do:'2',nhan_xet:'Đã chủ động làm bài',requestId:crypto.randomUUID()};assert.equal((await call('observations',rating,subject,fe)).status,200);
  const dashboard=await (await call('dashboard',undefined,home,fe)).json();assert.ok(dashboard.observations.some(o=>o.hoc_sinh_id===profile.id));assert.ok(dashboard.students.every(s=>Number(s.monitor_class_id)===11));
  const leadData=await (await call('dashboard',undefined,lead,fe)).json();assert.ok(leadData.students.some(s=>Number(s.monitor_class_id)===12));assert.ok(leadData.students.every(s=>s.can_edit===false));assert.equal(JSON.stringify(leadData).includes('token_sha256'),false);
  const rights=await store.transaction(tx=>tx.saveAccess({teacherId:8,version:1,homeroomIds:[],subjectIds:[],leadGrades:[]},1));assert.equal(rights.version,2);
  assert.equal((await call('extension/students?class=7A1',undefined,subject,fe)).status,403);
  await db.query('UPDATE teachers SET password_hash=? WHERE id=7',['changed-fixture']);assert.equal((await call('session',undefined,home,fe)).status,401);
  assert.equal((await call('auth/logout',{},lead,fe)).status,200);assert.equal((await call('session',undefined,lead,fe)).status,401);
 });

});
