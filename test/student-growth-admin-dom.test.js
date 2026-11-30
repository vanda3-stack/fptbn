'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {JSDOM}=require('jsdom');
test('admin edits all three grant groups and sends a versioned update',async()=>{
 const root=path.join(__dirname,'../public/admin'),dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://fptbnmonitor.online/admin',runScripts:'outside-only'}),w=dom.window;let sent;
 const data={teachers:[{id:7,name:'GV FE',email:'teacher@fe.edu.vn',active:true,version:0,homeroomIds:[],subjectIds:[],leadGrades:[]}],classes:[{id:11,class_code:'7A1',grade_level:7}]};
 w.fetch=async(url,options)=>{if(options.method==='POST'){sent=JSON.parse(options.body);data.teachers[0].version++;return Response.json({success:true});}return Response.json(data);};
 try{w.eval(fs.readFileSync(path.join(root,'student-growth-access.js'),'utf8'));w.document.querySelector('[data-page="growth"]').click();await new Promise(resolve=>setTimeout(resolve,5));const $=id=>w.document.getElementById(id);$('growthTeacher').value='7';$('growthTeacher').dispatchEvent(new w.Event('change'));$('growthHomeroom').querySelector('input').checked=true;$('growthSubject').querySelector('input').checked=true;$('growthAllSecondary').click();$('growthAccessForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await new Promise(resolve=>setTimeout(resolve,5));assert.equal(sent.teacherId,7);assert.deepEqual(sent.homeroomIds,[11]);assert.deepEqual(sent.subjectIds,[11]);assert.deepEqual(sent.leadGrades,[6,7,8,9,10,11,12]);assert.equal(sent.version,0);w.dispatchEvent(new w.Event('fptbn-admin-logout'));assert.equal($('growthTeacher').options.length,0);
 }finally{dom.window.close();}
});
