'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom'),JSZip=require('../public/ot/jszip.min'),Core=require('../public/ot/core');
const keys=Array.from({length:30},(_,i)=>'DCAB'[i%4]);
const question=n=>`Câu ${n}: Câu hỏi minh họa ${n}?\nA. Phương án một.\nB. Phương án hai.\nC. Phương án ba.\nD. Phương án bốn.`;
const source=key=>`A. PHẦN TRẮC NGHIỆM\n${keys.map((_,i)=>question(i+1)).join('\n')}\nB. PHẦN TỰ LUẬN\n${[1,2,3].map(n=>`Câu ${n}: Tự luận minh họa ${n}?\nGợi ý trả lời:\n1. Giữ nội dung gốc.\n2. Kiểm tra kết quả.`).join('\n')}\nC. ĐÁP ÁN PHẦN TRẮC NGHIỆM\n${key}\nHẾT`;
const grid=separator=>Array.from({length:3},(_,g)=>[keys.slice(g*10,g*10+10).map((_,i)=>g*10+i+1).join(separator),keys.slice(g*10,g*10+10).join(separator)].join('\n')).join('\n');
test('Word answer grids map every numbered column to its answer, including the final column',()=>{
 for(const separator of ['\n','\t',' ',' | ']){
  const content=Core.parseOutline(source(grid(separator)));Core.validateContent(content);
  assert.deepEqual(content.questions.map(q=>'ABCD'[q.a]),keys);assert.equal(content.essays.length,3);
 }
});
test('inline and vertical answer pairs remain compatible with row-based grids',()=>{
 for(const key of [keys.map((a,i)=>`${i+1}. ${a}`).join('\n'),keys.map((a,i)=>`${i+1}\n${a}`).join('\n')])assert.deepEqual(Core.parseOutline(source(key)).questions.map(q=>'ABCD'[q.a]),keys);
 const mixed=grid('\t').split('\n').slice(0,2).join('\n')+'\n'+keys.slice(10).map((a,i)=>`${i+11}: ${a}`).join('\n');assert.deepEqual(Core.parseOutline(source(mixed)).questions.map(q=>'ABCD'[q.a]),keys);
});
test('incomplete answer rows and duplicate numbers are rejected instead of shifting answers',()=>{
 assert.throws(()=>Core.parseOutline(source('1\t2\t3\nA\tB')),/3 số câu nhưng có 2 đáp án/);
 assert.throws(()=>Core.parseOutline(source('1\n2\nA\nB\n1. C')),/trùng số câu 1/);
});
test('genuinely missing answers remain unset and cannot be saved',()=>{
 const c=Core.parseOutline(source('1. D'));assert.equal(c.questions[0].a,3);assert.equal(c.questions[1].a,-1);assert.throws(()=>Core.validateContent(c),/thiếu nội dung hoặc đáp án/);
});
test('actual teacher DOCX reader populates all review selectors from a 6-row answer table without publishing',async()=>{
 const xmlEscape=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
 const paragraph=s=>`<w:p><w:r><w:t>${xmlEscape(s)}</w:t></w:r></w:p>`;
 const before=source('').split('C. ĐÁP ÁN PHẦN TRẮC NGHIỆM')[0]+'C. ĐÁP ÁN PHẦN TRẮC NGHIỆM';
 const rows=grid('\t').split('\n').map(line=>'<w:tr>'+line.split('\t').map(s=>'<w:tc>'+paragraph(s)+'</w:tc>').join('')+'</w:tr>').join('');
 const xml=`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${before.split('\n').map(paragraph).join('')}<w:tbl>${rows}</w:tbl></w:body></w:document>`;
 const zip=new JSZip();zip.file('word/document.xml',xml);const bytes=await zip.generateAsync({type:'nodebuffer'});
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://fptbnmonitor.online/giaovien',runScripts:'outside-only'}),w=dom.window;let requests=0;
 try{
  w.JSZip=JSZip;w.fetch=async()=>{requests++;throw Error('unexpected network write');};
  w.eval(fs.readFileSync(require.resolve('../public/ot/core'),'utf8'));w.eval(fs.readFileSync(require.resolve('../public/ot/teacher'),'utf8')+';window.fixture={editor,readFile};');w.fixture.editor();
  await w.fixture.readFile({name:'fixture.docx',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  const selectors=Array.from(w.document.querySelectorAll('[data-key]'));assert.equal(selectors.length,30);assert.deepEqual(selectors.map(x=>'ABCD'[Number(x.value)]),keys);
  assert.match(w.document.getElementById('notice').textContent,/Đã đọc đủ đáp án/);assert.equal(w.document.querySelectorAll('[data-eq]').length,3);assert.ok(w.document.getElementById('publish'));assert.equal(requests,0);
 }finally{w.close();}
});
