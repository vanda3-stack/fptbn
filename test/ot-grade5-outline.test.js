'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom'),JSZip=require('../public/ot/jszip.min'),C=require('../public/ot/core');
const answers=[0,1,0,1,1,0],columns=['Nên làm','Không nên làm'];
const source=(table='Hành động\tNên làm\tKhông nên làm\n'+answers.map((a,i)=>`${i+1}. Hành động minh họa ${i+1}\t${a===0?'X':''}\t${a===1?'X':''}`).join('\n'))=>`Phần A. TRẮC NGHIỆM\nCâu 1: Câu hỏi minh họa?\nA. Một\nB. Hai\nC. Ba\nD. Bốn\nPhần B. TỰ LUẬN\nCâu 1: Đánh dấu X vào ô phù hợp.\nGợi ý trả lời:\n${table}\nCâu 2: Kể ba việc.\nGợi ý trả lời:\nViệc thứ nhất.\nViệc thứ hai.\nViệc thứ ba.\nPhần III. ĐÁP ÁN TRẮC NGHIỆM\n1\nC\nHẾT`;
test('Grade 5 section headings, binary columns, and three short-answer ideas retain canonical answers',()=>{
 for(const headings of [s=>s,s=>s.replace('Phần A.','Phần I.').replace('Phần B.','Phần II.')]){
  const c=C.validateContent(C.parseOutline(headings(source())));assert.equal(c.questions[0].a,2);assert.equal(c.essays.length,2);assert.deepEqual(c.essays[0].rows.map(r=>r.answer),answers);assert.equal(c.essays[1].ideas.length,3);
 }
 for(const table of ['Hành động\tNên làm\tKhông nên làm\n1. A\tX\tX','Hành động\tNên làm\tKhông nên làm\n1. A\t\t','Hành động\nNên làm\nKhông nên làm\n1. A\nX'])assert.throws(()=>C.parseOutline(source(table)),/dấu X|3 cột/);
 const c=C.parseOutline(source());c.essays[0].rows[0].answer=1;assert.throws(()=>C.validateContent(c),/không khớp/);
});
test('DOCX teacher reader preserves empty cells, offers editable row keys, and cannot publish ambiguous tables',async()=>{
 const p=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>',cells=source().split('\n'),table=cells.slice(cells.indexOf('Hành động\tNên làm\tKhông nên làm'),cells.indexOf('Câu 2: Kể ba việc.'));
 const xml='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+cells.slice(0,cells.indexOf(table[0])).map(p).join('')+'<w:tbl>'+table.map(row=>'<w:tr>'+row.split('\t').map(c=>'<w:tc>'+p(c)+'</w:tc>').join('')+'</w:tr>').join('')+'</w:tbl>'+cells.slice(cells.indexOf('Câu 2: Kể ba việc.')).map(p).join('')+'</w:body></w:document>';
 const zip=new JSZip();zip.file('word/document.xml',xml);const bytes=await zip.generateAsync({type:'nodebuffer'});
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://fptbnmonitor.online/giaovien',runScripts:'outside-only'}),w=dom.window;let writes=0;
 try{w.JSZip=JSZip;w.fetch=async()=>{writes++;throw Error('Unexpected write');};w.eval(fs.readFileSync('public/ot/core.js','utf8'));w.eval(fs.readFileSync('public/ot/teacher.js','utf8')+';window.fixture={editor,readFile,get:()=>content,processText};');w.fixture.editor();await w.fixture.readFile({name:'grade5.docx',size:bytes.length,arrayBuffer:async()=>bytes});
 assert.deepEqual(Array.from(w.document.querySelectorAll('[data-table-answer]'),x=>Number(x.value)),answers);assert.equal(w.document.querySelectorAll('[data-idea]').length,3);
 const input=w.document.querySelector('[data-table-answer="0:0"]');input.value='1';input.dispatchEvent(new w.Event('change'));assert.equal(w.fixture.get().essays[0].rows[0].answer,1);w.OTCore.validateContent(w.fixture.get());
 w.fixture.processText(source('Hành động\tNên làm\tKhông nên làm\nA\tX\tX'));assert.equal(w.fixture.get(),null);assert.equal(w.document.querySelector('#publish'),null);assert.equal(writes,0);
 }finally{w.close();}
});
test('Student table supports correction, retained drafts, retry ID, question navigation and short-answer modes',async()=>{
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://fptbnmonitor.online/review',runScripts:'outside-only'}),w=dom.window,requests=[];let offline=true;
 try{
  w.confirm=()=>true;w.alert=()=>{};
  for(const f of ['core.js','blank-hints.js'])w.eval(fs.readFileSync('public/ot/'+f,'utf8'));
  w.contentFixture=C.parseOutline(source());
  w.eval(fs.readFileSync('public/ot/student.js','utf8')+fs.readFileSync('public/ot/essay-student.js','utf8')+"token='test';pack={id:'test',content:contentFixture};resetEssay();essay();window.fixture={moveEssay,checkClassification,draft:classificationDraft};");
  assert.equal(w.document.querySelectorAll('.classification-choice input').length,0);assert(!w.document.querySelector('[aria-label="Đáp án đúng"]'));
  w.document.querySelector('#tableFlip').click();assert.equal(w.document.querySelectorAll('[aria-label="Đáp án đúng"]').length,6);
  w.document.querySelector('#tablePractice').click();assert.equal(w.document.querySelectorAll('[aria-label="Đáp án đúng"]').length,0);assert.equal(w.document.querySelectorAll('[data-action-row]').length,12);
  await w.fixture.checkClassification();assert.match(w.document.querySelector('#tableNotice').textContent,/tất cả hành động/);assert.equal(requests.length,0);
  answers.forEach((a,i)=>{const el=w.document.querySelector(`[data-action-row="${i}"][value="${i===5?1:a}"]`);el.checked=true;el.dispatchEvent(new w.Event('change'));});
  w.fixture.moveEssay(1);assert(w.document.querySelector('#essayTab-writing'));w.fixture.moveEssay(0);assert.equal(w.document.querySelectorAll('[data-action-row]:checked').length,6);
  w.fetch=async(url,opts)=>{const b=JSON.parse(opts.body);requests.push(b);if(offline){offline=false;throw Error('Mất mạng');}return {ok:true,json:async()=>({success:true,result:{score:5,total:6,detail:{answers:b.answers,checks:[true,true,true,true,true,false],completion:{completed:true}}}})};};
  await w.fixture.checkClassification();assert.match(w.document.querySelector('#tableNotice').textContent,/Mất mạng/);await w.fixture.checkClassification();assert.deepEqual(requests[0],requests[1]);assert.equal(requests[0].kind,'writing');assert.match(w.document.querySelector('.essay-feedback').textContent,/5\/6/);assert.equal(w.document.querySelectorAll('.classification-feedback.error').length,1);
  await w.fixture.checkClassification();assert.equal(requests.length,2);const old=requests[0].id;w.document.querySelector('#tableAgain').click();assert.notEqual(w.fixture.draft().id,old);assert.equal(w.document.querySelectorAll('[data-action-row]:checked').length,0);
 }finally{w.close();}
});
