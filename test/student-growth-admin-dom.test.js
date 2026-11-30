'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {JSDOM}=require('jsdom');
async function fixture(){
 const root=path.join(__dirname,'../public/admin'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),dom=new JSDOM(html,{url:'https://fptbnmonitor.online/admin',runScripts:'outside-only'}),w=dom.window;w.sessionStorage.setItem('fptbnAdminToken','fixture-admin');
 const account={id:7,email:'teacher@fe.edu.vn',full_name:'GV FE',is_active:1,created_at:'2026-01-01'},profile={id:7,name:'GV FE',email:account.email,active:true,version:0,homeroomIds:[],subjectIds:[],leadGrades:[],webEnabled:false};const data={success:true,teachers:[profile],classes:[{id:11,class_code:'7A1',grade_level:7},{id:12,class_code:'10A1',grade_level:10}]};
 let posts=[],lostResponse=false;
 w.fetch=async(url,options={})=>{if(options.method==='POST'){const body=JSON.parse(options.body);posts.push({url,body});Object.assign(account,{email:body.email,full_name:body.full_name});Object.assign(profile,body.student_growth,{name:body.full_name,email:body.email,version:profile.version+1});if(lostResponse)throw Error('fixture network interruption');return Response.json({success:true,version:profile.version});}return Response.json(url==='/api/admin/teachers'?{success:true,teachers:[account]}:data);};
 const inline=Array.from(w.document.querySelectorAll('script:not([src])')).map(s=>s.textContent).join('\n');
 const a=inline.slice(inline.indexOf('async function loadTeachers()'),inline.indexOf('const teacherExcelFile'));
 const b=inline.slice(inline.indexOf('function renderTeachers(list)'),inline.indexOf('function openAddTeacher()'));
 const c=inline.slice(inline.indexOf('function openEditTeacher(id)'),inline.indexOf('function confirmTeacherStatus'));
 w.eval(`var teachers=[];function escapeHtml(v){var e=document.createElement('div');e.textContent=v||'';return e.innerHTML;}function formatDate(v){return v||'';}function clearTeacherMessage(){document.getElementById('teacherModalMessage').textContent='';}function showToast(){}\n${a}\n${b}\n${c}`);
 w.eval(fs.readFileSync(path.join(root,'teacher-growth-access.js'),'utf8'));await w.loadTeachers();return{dom,w,$:id=>w.document.getElementById(id),posts,profile,lose:()=>{lostResponse=true;}};
}
test('teacher table has GVCN/teaching/web columns and saves account plus rights on the existing POST route',async()=>{
 const {dom,w,$,posts,profile}=await fixture();try{
  assert.match($('teacherTableBody').parentElement.textContent,/Lớp giảng dạy/);assert.equal($('teacherTableBody').querySelector('tr').children.length,9);
  w.openEditTeacher(7);$('teacherIsHomeroom').checked=true;$('teacherIsHomeroom').dispatchEvent(new w.Event('change'));$('teacherGrowthHomeList').querySelector('input[value="11"]').checked=true;$('teacherWebEnabled').checked=true;
  w.document.querySelector('button[data-band="thpt"]').click();$('modalTeacherName').value='GV cập nhật';await w.saveTeacher();
  assert.equal(posts.length,1);assert.equal(posts[0].url,'/api/admin/teachers/7/update');assert.equal(posts[0].body.full_name,'GV cập nhật');assert.deepEqual(posts[0].body.student_growth.homeroomIds,[11]);assert.deepEqual(posts[0].body.student_growth.subjectIds,[12]);assert.equal(posts[0].body.student_growth.webEnabled,true);assert.equal(profile.version,1);assert.match($('teacherTableBody').textContent,/7A1/);assert.match($('teacherTableBody').textContent,/10A1/);
  $('teacherHomeroomFilter').value='yes';$('teacherHomeroomFilter').dispatchEvent(new w.Event('change'));assert.equal($('teacherTableBody').querySelectorAll('tr').length,1);$('teacherHomeroomFilter').value='no';$('teacherHomeroomFilter').dispatchEvent(new w.Event('change'));assert.match($('teacherTableBody').textContent,/Chưa có giáo viên/);
 }finally{dom.window.close();}
});
test('an unconfirmed save cannot be resent until the admin explicitly reloads grant state',async()=>{
 const {dom,w,$,posts,lose}=await fixture();try{w.openEditTeacher(7);$('teacherIsThcsLead').checked=true;$('teacherIsThcsLead').dispatchEvent(new w.Event('change'));$('teacherWebEnabled').checked=true;lose();await w.saveTeacher();assert.equal(posts.length,1);await w.saveTeacher();assert.equal(posts.length,1);assert.match($('teacherModalMessage').textContent,/Tải lại phân quyền/);assert.equal($('teacherModal').classList.contains('show'),true);
 }finally{dom.window.close();}
});
