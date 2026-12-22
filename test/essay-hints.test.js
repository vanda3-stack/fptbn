'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

function setup(t){
 const dom=new JSDOM('<button id="logout"></button><main id="app"></main>',{
  runScripts:'outside-only',url:'https://example.test/portal/review',pretendToBeVisual:true
 });
 const w=dom.window, $=s=>w.document.querySelector(s);
 t.after(()=>w.close());
 w.confirm=()=>true;
 // jsdom does not implement the native dialog methods.
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 let timer,delay;
 w.setTimeout=(callback,ms)=>{timer=callback;delay=ms;return 1};
 w.clearTimeout=()=>{timer=null};
 const ideas=['Ý thứ nhất','Ví dụ <b>không phải HTML</b>','Ý cuối'];
 w.fixture={id:5,content:{essays:[
  {q:'Câu một',ideas},{q:'Câu hai',ideas:['Câu hai có đáp án khác']},
  {type:'classification',q:'Chọn hành động',columns:['Nên','Không nên'],rows:[{text:'A',answer:0}]}
 ]}};
 w.eval(fs.readFileSync('public/ot/student.js','utf8')+'\n'+fs.readFileSync('public/ot/essay-student.js','utf8')+
  "\npack=fixture;token='fixture';api=async(path,body)=>{window.submitted=body;return {result:{detail:{keyword_matches:[]}}}};resetEssay();essay();");
 const click=s=>$(s).click();
 const start=()=>{click('#essayTab-writing');click('#essayReady')};
 return {w,$,ideas,click,start,expire(){assert.equal(delay,3000);timer()}};
}

test('two tabs, reversible flashcard and one three-second full-answer hint per written attempt',async t=>{
 const {w,$,ideas,click,start,expire}=setup(t);
 assert.equal(w.document.querySelectorAll('[role=tab]').length,2);
 assert.equal($('#essayTab-cloze'),null);
 assert.ok($('#essayFlip svg'));
 click('#essayFlip');assert.equal($('#essayFlip li').textContent,ideas[0]);
 click('#essayFlip');assert.equal($('#essayFlip li'),null);
 start();
 assert.ok($('#essayTab-learn').disabled);
 const field=$('#essayText');
 field.value='Bài đang viết';field.setSelectionRange(3,3);
 assert.equal($('#essayHint').textContent,'Gợi ý · Còn 1/1');
 click('#essayHint');click('#essayHint');
 assert.equal(w.document.querySelectorAll('dialog').length,1);
 assert.deepEqual(Array.from(w.document.querySelectorAll('dialog li'),x=>x.textContent),ideas);
 assert.equal($('dialog b'),null);
 assert.ok(field.readOnly);click('#essayCheck');assert.equal(w.submitted,undefined);
 expire();
 assert.equal($('dialog'),null);assert.equal(field.readOnly,false);
 assert.equal(field.value,'Bài đang viết');assert.equal(field.selectionStart,3);
 assert.equal($('#essayHint').textContent,'Đã hết gợi ý · 0/1');
 assert.ok($('#essayHint').disabled);click('#essayHint');assert.equal($('dialog'),null);
 await $('#essayCheck').onclick();
 assert.equal(w.submitted.kind,'writing');assert.equal(w.submitted.text,field.value);
 click('#essayResultAgain');assert.equal($('#essayHint').disabled,false);assert.match($('#essayHint').textContent,/1\/1/);
 assert.equal($('#essayText').value,'');
});
test('hints survive question changes, hiding the portal, clearing text and blank submission',async t=>{
 const {w,$,click,start,expire}=setup(t);
 start();$('#essayText').value='Nháp';
 click('#essayHint');
 w.dispatchEvent(new w.CustomEvent('ot-portal-visibility',{detail:false}));
 assert.equal($('dialog'),null);
 click('[data-essay-question="1"]');assert.match($('#essayHint').textContent,/1\/1/);
 click('#essayHint');assert.equal($('dialog li').textContent,'Câu hai có đáp án khác');expire();
 click('[data-essay-question="2"]');assert.ok($('#tablePractice'));assert.equal($('#essayHint'),null);
 click('[data-table-question="0"]');
 assert.equal($('#essayText').value,'Nháp');assert.match($('#essayHint').textContent,/0\/1/);
 click('#essayAgain');assert.equal($('#essayText').value,'');
 await $('#essayCheck').onclick();assert.match($('#essayHint').textContent,/0\/1/);
 assert.ok($('#essayHint').disabled);
 assert.equal(w.submitted,undefined);
});
