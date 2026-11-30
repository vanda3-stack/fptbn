'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'../public/student-growth');
async function fixture({token='',fetcher}={}) {
  const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://fptbnmonitor.online/student-growth',runScripts:'outside-only'}),w=dom.window;
  w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
  w.AbortSignal=AbortSignal;w.fetch=fetcher|| (async()=>Response.json({configured:false}));if(token)w.sessionStorage.setItem('sgSessionToken',token);
  w.eval(fs.readFileSync(path.join(root,'analytics.js'),'utf8'));w.eval(fs.readFileSync(path.join(root,'app.js'),'utf8'));
  await new Promise(resolve=>setTimeout(resolve,10));return {dom,w,$:id=>w.document.getElementById(id)};
}
test('demo renders all trend groups, class drilldown and lesson evidence',async()=>{const {dom,w,$}=await fixture();try{
  $('demoButton').click();assert.match($('notice').textContent,/MINH HỌA/);assert.equal($('content').querySelectorAll('tbody tr').length,5);assert.match($('content').textContent,/Có tiến bộ/);assert.match($('content').textContent,/Chưa đủ dữ liệu/);
  [...$('content').querySelectorAll('button')].find(b=>b.textContent==='Chi tiết').click();assert.ok($('detailDialog').hasAttribute('open'));assert.match($('detailContent').textContent,/Điểm TB trước/);assert.match($('detailContent').textContent,/Minh chứng trong kỳ hiện tại/);
  $('detailDialog').close();w.document.querySelector('[data-page="classes"]').click();assert.equal($('content').querySelectorAll('tbody tr').length,3);$('content').querySelector('button').click();assert.equal($('classFilter').value,'7A1');assert.equal($('content').querySelectorAll('tbody tr').length,2);
  $('demoButton').click();assert.equal($('content').querySelectorAll('tbody tr').length,0);assert.equal($('exportButton').disabled,true);
}finally{dom.window.close();}});
test('student text is rendered safely, filtering/export are scoped, and bad dates are explained',async()=>{const {dom,w,$}=await fixture();try{
  $('demoButton').click();$('addButton').click();const form=$('studentForm');form.elements.namedItem('monitor_student_id').value='106';form.elements.namedItem('monitor_class_id').value='1';for(const [key,value]of Object.entries({ho_ten:'<img src=x onerror=alert(1)>',ma_hs:'DEMO-X',lop:'7A1',muc_tieu:'Mục tiêu <script>alert(1)</script>'}))form.elements.namedItem(key).value=value;
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal($('content').querySelectorAll('img,script').length,0);assert.match($('content').textContent,/<img src=x/);
  $('search').value='DEMO-X';$('search').dispatchEvent(new w.Event('input'));assert.equal($('content').querySelectorAll('tbody tr').length,1);
  let exported;w.Blob=class{constructor(parts){exported=parts.join('');}};w.URL.createObjectURL=()=> 'blob:fixture';w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=()=>{};$('exportButton').click();assert.match(exported,/DEMO-X/);assert.equal(exported.includes('DEMO-01'),false);
  $('fromDate').value='2026-12-31';$('toDate').value='2026-01-01';$('applyPeriod').click();assert.match($('notice').textContent,/Khoảng ngày không hợp lệ/);
}finally{dom.window.close();}});
test('logout invalidates in-flight refreshes and clears personal details',async()=>{
  let release,startedResolve;const started=new Promise(resolve=>{startedResolve=resolve;});
  const response=body=>Response.json(body);const fetcher=async url=>{if(url.endsWith('/health'))return response({configured:true});if(url.endsWith('/session'))return response({role:'admin'});if(url.endsWith('/dashboard')){startedResolve();return new Promise(resolve=>{release=()=>resolve(response({students:[{id:'secret',ma_hs:'secret',ho_ten:'Private pupil',lop:'7A1',trang_thai:'Đang theo dõi'}]}));});}return response({teachers:[],schedules:[],observations:[]});};
  const {dom,$}=await fixture({token:'a'.repeat(64),fetcher});try{await started;$('logoutButton').click();release();await new Promise(resolve=>setTimeout(resolve,10));assert.equal($('content').textContent.includes('Private pupil'),false);assert.equal($('loginButton').classList.contains('hidden'),false);}finally{dom.window.close();}
});
test('roster picker selects an existing pupil and keeps identity fields read-only',async()=>{
 const {dom,w,$}=await fixture();try{
  $('demoButton').click();$('addButton').click();$('rosterQuery').value='DEMO';$('rosterSearch').click();await new Promise(resolve=>setTimeout(resolve,5));
  const choice=$('rosterResults').querySelector('button');assert.ok(choice);choice.click();const form=$('studentForm');
  assert.equal(form.elements.namedItem('monitor_student_id').value,'106');assert.equal(form.elements.namedItem('ho_ten').value,'Học sinh minh họa F');assert.equal(form.elements.namedItem('ho_ten').readOnly,true);assert.equal(form.elements.namedItem('lop').value,'7A1');
  form.elements.namedItem('muc_tieu').value='Mục tiêu hỗ trợ';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.match($('content').textContent,/Học sinh minh họa F/);
 }finally{dom.window.close();}
});
test('FE sign-in shows homeroom permissions and grade leads cannot edit from the UI',async()=>{
 let mode='homeroom',submitted;
 const session=()=>({role:'teacher',roles:[mode],name:'GV FE',email:'teacher@fe.edu.vn',editClassIds:mode==='homeroom'?[11]:[],canReview:true});
 const fetcher=async(url,options)=>{if(url.endsWith('/health'))return Response.json({configured:true});if(url.endsWith('/auth/login')){submitted=JSON.parse(options.body);return Response.json({token:'f'.repeat(64),...session()});}if(url.endsWith('/dashboard'))return Response.json({session:session(),students:[{id:'p',monitor_student_id:1,monitor_class_id:11,ma_hs:'HS1',ho_ten:'HS FE',lop:'7A1',trang_thai:'Đang theo dõi',can_edit:mode==='homeroom'}],teachers:[],schedules:[],observations:[]});return Response.json({ok:true});};
 const {dom,w,$}=await fixture({fetcher});try{
  $('loginButton').click();$('feEmail').value='teacher@fe.edu.vn';$('fePassword').value='fixture-password';$('loginForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(submitted.email,'teacher@fe.edu.vn');assert.equal($('fePassword').value,'');assert.equal($('addButton').classList.contains('hidden'),false);assert.match($('roleInfo').textContent,/GVCN/);assert.match($('content').textContent,/Sửa hồ sơ/);
  mode='grade_lead';$('refreshButton').click();await new Promise(resolve=>setTimeout(resolve,10));assert.equal($('addButton').classList.contains('hidden'),true);assert.equal($('content').textContent.includes('Sửa hồ sơ'),false);assert.match($('roleInfo').textContent,/Khối trưởng/);
 }finally{dom.window.close();}
});
