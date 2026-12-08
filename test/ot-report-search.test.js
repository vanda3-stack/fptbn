'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const students=[
 {student_code:'TEST-A01',full_name:'Đặng Minh An',class_code:'6A3',quiz_attempts:0,essay_questions:0},
 {student_code:'TEST-B02',full_name:'Đỗ Đức Bình',class_code:'6A3',quiz_attempts:2,essay_questions:0},
 {student_code:'TEST-B03',full_name:'Đinh Hữu Cường',class_code:'6A4',quiz_attempts:10,essay_questions:0}
];
function harness(){
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://example.test/GV.html',runScripts:'dangerously'}),w=dom.window;
 const calls=[],blobs=[];
 w.alert=message=>assert.fail(message);
 w.fetch=async url=>{calls.push(url);return {ok:true,status:200,json:async()=>({success:true,title:'Cuối kỳ 1',rows:students,token:null})}};
 w.URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:test'};w.URL.revokeObjectURL=()=>{};w.Blob=Blob;
 w.HTMLAnchorElement.prototype.click=function(){};w.setTimeout=()=>{};
 for(const file of ['public/ot/teacher.js','public/ot/report-ui.js']){const script=w.document.createElement('script');script.textContent=fs.readFileSync(file,'utf8');w.document.body.appendChild(script)}
 const $=s=>w.document.querySelector(s);
 const input=value=>{const el=$('#reportSearch');el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}))};
 const choose=async value=>{const el=$('#reportClass');el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));await new Promise(resolve=>setImmediate(resolve))};
 const codes=()=>Array.from(w.document.querySelectorAll('.gvcn-teacher-code'),el=>el.textContent.split(' · ')[0]);
 return {dom,w,$,input,choose,codes,calls,blobs};
}
test('search matches Vietnamese names without accents, partial codes and case, normalizes whitespace, keeps typing focus',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.w.report('one');
 const input=h.$('#reportSearch');input.focus();
 h.input('  DANG  minh an ');assert.deepEqual(h.codes(),['TEST-A01']);assert.equal(h.w.document.activeElement,input);assert.equal(h.$('#reportSearch'),input);
 h.input('đỗ ĐỨC');assert.deepEqual(h.codes(),['TEST-B02']);
 h.input('Đặng Minh An');assert.deepEqual(h.codes(),['TEST-A01']);
 h.input('test-b');assert.deepEqual(h.codes(),['TEST-B02','TEST-B03']);
 h.input('a01');assert.deepEqual(h.codes(),['TEST-A01']);
 h.input('  ');assert.equal(h.codes().length,3);
 h.input('6A3');assert.equal(h.codes().length,0);
});
test('class and search intersect, summary and real CSV export follow results, sharing panel stays intact while typing',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.w.report('one');await h.choose('6A3');
 h.$('#reportShareResult').textContent='Link lớp hiện có';const calls=h.calls.length;
 h.input('test-b');assert.deepEqual(h.codes(),['TEST-B02']);assert.deepEqual(Array.from(h.w.document.querySelectorAll('.report-summary b'),e=>e.textContent),['1','0','1']);
 assert.equal(h.calls.length,calls);assert.equal(h.$('#reportShareResult').textContent,'Link lớp hiện có');assert.equal(h.$('#reportShare').disabled,false);
 h.$('#reportCSV').click();const csv=await h.blobs.at(-1).text();assert(csv.includes('TEST-B02'));assert(!csv.includes('TEST-A01'));assert(!csv.includes('TEST-B03'));
 await h.choose('6A4');assert.equal(h.$('#reportSearch').value,'test-b');assert.deepEqual(h.codes(),['TEST-B03']);
 h.input('minh an');assert.equal(h.codes().length,0);assert.match(h.$('#reportResults').textContent,/Không tìm thấy học sinh/);
 h.input('');assert.deepEqual(h.codes(),['TEST-B03']);await h.choose('');assert.equal(h.codes().length,3);assert.equal(h.$('#reportShare').disabled,true);
});
test('opening another report resets search and class; search input is escaped when redrawing',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.w.report('one');h.input('\"><img src=x onerror=alert(1)>');await h.choose('6A3');
 assert.equal(h.$('#reportSearch').value,'\"><img src=x onerror=alert(1)>');assert.equal(h.$('#app img'),null);
 await h.w.report('two');assert.equal(h.$('#reportSearch').value,'');assert.equal(h.$('#reportClass').value,'');assert.equal(h.codes().length,3);
});
