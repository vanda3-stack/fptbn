'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');const {JSDOM}=require('jsdom');
test('open extension form receives newly tracked pupils and preserves unsaved ratings/notes',async()=>{
 const dom=new JSDOM('<div id="panel"></div>',{url:'https://fsp.fpt.edu.vn/',runScripts:'outside-only'}),w=dom.window;let timer,denied=false;const records=[{id:'a',ho_ten:'HS A',lop:'7A1',muc_tieu:'Mục tiêu A'}];
 w.setTimeout=fn=>{timer=fn;return 1;};w.clearTimeout=()=>{};
 w.chrome={runtime:{sendMessage:async message=>{if(message.type==='SG_STATUS')return {ok:true,result:{configured:true}};assert.equal(message.cls,'7A1');return denied?{ok:false,status:403,error:'Đã thu hồi quyền'}:{ok:true,result:{students:structuredClone(records)}};}}};
 w.eval(fs.readFileSync(path.join(__dirname,'../tools/student-growth-extension/growth-connection.js'),'utf8'));
 try{await w.SGGrowthConnection.render(w.document.getElementById('panel'),{cls:'7A1'});const original=w.document.querySelector('textarea');original.value='Nhận xét chưa lưu';w.document.querySelector('select').value='1';
  records.push({id:'b',ho_ten:'HS B vừa thêm từ GVCN',lop:'7A1'});await timer();assert.equal(w.document.querySelectorAll('textarea').length,2);assert.equal(original.value,'Nhận xét chưa lưu');assert.equal(w.document.querySelector('select').value,'1');assert.match(w.document.body.textContent,/HS B vừa thêm/);
  denied=true;await timer();assert.equal(w.document.querySelectorAll('textarea').length,0);assert.match(w.document.body.textContent,/Đã thu hồi quyền/);
 }finally{dom.window.close();}
});
