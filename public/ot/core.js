(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.OTCore=factory()})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const norm=s=>String(s||'').normalize('NFC').toLocaleLowerCase('vi').replace(/[.,;:!?()]/g,' ').replace(/\s+/g,' ').trim();
function cloze(idea,level=2){
 if(idea.includes('[['))return idea;
 const words=idea.trim().split(/\s+/), groups=[];for(let i=0;i<words.length;i+=2)groups.push(words.slice(i,i+2).join(' '));
 const ratio=[.35,.55,.8][Math.max(0,Math.min(2,level-1))],count=Math.min(groups.length,Math.max(2,Math.ceil(groups.length*ratio))),chosen=new Set();
 for(let i=0;i<count;i++)chosen.add(Math.floor((i+.5)*groups.length/count));
 return groups.map((s,i)=>chosen.has(i)?'[['+s+']]':s).join(' ');
}
function blanks(template){return [...template.matchAll(/\[\[([^\[\]]+)\]\]/g)].map(m=>m[1])}
function plain(template){return template.replace(/\[\[([^\[\]]+)\]\]/g,'$1')}
function checkBlanks(templates,answers){const expected=templates.flatMap(blanks);return expected.map((s,i)=>norm(s)===norm(answers[i]))}
function keywordCheck(essay,texts){return essay.ideas.map((idea,i)=>{let text=norm(texts[i]),keys=(essay.keywords?.[i]||[]).map(norm).filter(Boolean);return {matched:keys.length>0&&keys.every(k=>k.split('~').filter(x=>norm(x)).some(x=>(' '+text+' ').includes(' '+norm(x)+' '))),keys}})}
function parseAnswerKeys(text){
 const keys={},lines=text.split('\n').map(s=>s.trim()).filter(Boolean),rest=[];
 const values=line=>line.split(/[\s|;,]+/).filter(Boolean);
 const numbers=line=>/^\d+(?:[\s|;,]+\d+)*$/.test(line||'');
 const letters=line=>/^[ABCD](?:[\s|;,]+[ABCD])*$/.test(line||'');
 const add=(number,letter)=>{number=Number(number);if(keys[number]!==undefined)throw Error('Bảng đáp án trùng số câu '+number);keys[number]=letter.charCodeAt(0)-65;};
 // Word tables are extracted in row order: all question numbers, then all
 // answers beneath them. Consume the complete block before inline pairs so
 // the last number cannot accidentally take the first answer in that row.
 for(let i=0;i<lines.length;){
  if(numbers(lines[i])){
   let j=i,ns=[],answers=[];
   while(j<lines.length&&numbers(lines[j]))ns.push(...values(lines[j++]));
   while(j<lines.length&&letters(lines[j]))answers.push(...values(lines[j++]));
   if(answers.length){
    if(ns.length!==answers.length)throw Error('Bảng đáp án không khớp: '+ns.length+' số câu nhưng có '+answers.length+' đáp án. Kiểm tra các ô trong bảng.');
    ns.forEach((n,k)=>add(n,answers[k]));i=j;continue;
   }
  }
  rest.push(lines[i++]);
 }
 for(const m of rest.join('\n').matchAll(/(\d+)\s*[.:\-]?\s*([ABCD])\b/g))add(m[1],m[2]);
 return keys;
}
function classificationFields(rows,columns){
 const ideas=rows.map(r=>r.text+' — '+columns[r.answer]);
 return {ideas,templates:ideas.map(s=>cloze(s)),keywords:ideas.map(s=>blanks(cloze(s)))};
}
function parseClassification(answer,number){
 const lines=answer.split('\n').filter(s=>s.trim()),header=lines[0]?.split('\t').map(s=>s.trim());
 const labels=['hành động','nên làm','không nên làm'];
 if(!header||header.length!==3||header.some((s,i)=>norm(s)!==labels[i])){
  if(/hành động[\s\S]*nên làm[\s\S]*không nên làm/i.test(answer))throw Error('Câu '+number+': bảng đánh dấu X cần giữ đủ 3 cột. Hãy tải file .docx hoặc dán bảng có các cột ngăn bằng phím Tab.');
  return null;
 }
 const rows=lines.slice(1).map((line,i)=>{
  const cells=line.split('\t').map(s=>s.trim());
  if(cells.length!==3||!cells[0]||cells.slice(1).some(s=>s&&!/^[xX×✓✔]$/.test(s))||cells.slice(1).filter(Boolean).length!==1)throw Error('Câu '+number+', hàng '+(i+1)+': cần đúng một dấu X trong hai cột Nên làm/Không nên làm.');
  return {text:cells[0].replace(/^\d+[.)]\s*/,''),answer:cells[1]?0:1};
 });
 if(!rows.length)throw Error('Câu '+number+': bảng chưa có hành động.');
 const columns=header.slice(1);
 return {type:'classification',columns,rows,...classificationFields(rows,columns)};
}
function parseOutline(text){
 text=text.normalize('NFC').replace(/\r/g,'');
 const find=re=>{const m=re.exec(text);return m?{start:m.index,end:m.index+m[0].length}:null};
 const a=find(/^\s*(?:A\.\s*(?:PHẦN\s+)?TRẮC NGHIỆM|PHẦN\s+(?:A|I|1)[.:]\s*TRẮC NGHIỆM)[^\n]*/im),
 b=find(/^\s*(?:B\.\s*(?:PHẦN\s+)?TỰ LUẬN|PHẦN\s+(?:B|II|2)[.:]\s*TỰ LUẬN)[^\n]*/im),
 c=find(/^\s*(?:C\.\s*ĐÁP ÁN|PHẦN\s+(?:C|III|3)[.:]\s*ĐÁP ÁN)[^\n]*/im);
 if(!a||!b||!c||b.start<a.end||c.start<b.end)throw Error('Cần đủ các phần A. PHẦN TRẮC NGHIỆM / B. PHẦN TỰ LUẬN / C. ĐÁP ÁN hoặc Phần A. TRẮC NGHIỆM / Phần B. TỰ LUẬN / Phần III. ĐÁP ÁN.');
 const keys=parseAnswerKeys(text.slice(c.end)),questions=[],seen=new Set(),questionNumbers=[];
 for(const m of text.slice(a.end,b.start).matchAll(/Câu\s+(\d+)\s*:\s*([\s\S]*?)(?=Câu\s+\d+\s*:|$)/gi)){
  if(seen.has(m[1]))throw Error('Trùng câu '+m[1]);seen.add(m[1]);questionNumbers.push(Number(m[1]));
  const raw=m[2],ms=[...raw.matchAll(/(?:^|\n)\s*([ABCD])\.\s*/g)];
  if(ms.length!==4||ms.map(x=>x[1]).join('')!=='ABCD')throw Error('Câu '+m[1]+' chưa đủ phương án A–D.');
  questions.push({q:raw.slice(0,ms[0].index).trim(),o:ms.map((x,i)=>raw.slice(x.index+x[0].length,ms[i+1]?.index??raw.length).trim()),a:keys[Number(m[1])]??-1});
 }
 const essays=[];
 for(const m of text.slice(b.end,c.start).matchAll(/Câu\s+(\d+)\s*:\s*([\s\S]*?)(?=Câu\s+\d+\s*:|$)/gi)){
  if(Number(m[1])!==essays.length+1)throw Error('Số thứ tự câu tự luận thiếu hoặc trùng.');
  const p=m[2].split(/Gợi ý trả lời\s*:/i);
  if(p.length!==2)throw Error('Tự luận '+m[1]+' thiếu Gợi ý trả lời.');
  const table=parseClassification(p[1],m[1]);
  if(table){essays.push({q:p[0].trim(),...table});continue;}
  let ideas=p[1].split(/(?:•|\n\s*[-–]\s+)/).map(x=>x.trim()).filter(Boolean);
  if(ideas.length===1)ideas=p[1].split('\n').map(x=>x.trim()).filter(Boolean);
  essays.push({q:p[0].trim(),ideas,templates:ideas.map(x=>cloze(x)),keywords:ideas.map(x=>blanks(cloze(x)))});
 }
 if(!questions.length)throw Error('Chưa tìm thấy câu trắc nghiệm.');
 if(questionNumbers.some((n,i)=>n!==i+1))throw Error('Số thứ tự câu trắc nghiệm thiếu hoặc không liên tục. Kiểm tra lại file Word trước khi lưu.');
 return {questions,essays};
}
function validateContent(c){if(!c||!Array.isArray(c.questions)||!Array.isArray(c.essays)||c.questions.length+c.essays.length===0||c.questions.length>200||c.essays.length>50)throw Error('Bộ ôn phải có câu hỏi, tối đa 200 trắc nghiệm và 50 tự luận.');const text=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n;for(let q of c.questions){if(!text(q.q,3000)||!Array.isArray(q.o)||q.o.length!==4||q.o.some(o=>!text(o,1500))||!Number.isInteger(q.a)||q.a<0||q.a>3)throw Error('Trắc nghiệm thiếu nội dung hoặc đáp án.')}for(let e of c.essays){if(e.type!==undefined&&e.type!=='classification')throw Error('Dạng câu tự luận chưa được hỗ trợ.');if(e.type==='classification'){if(!Array.isArray(e.columns)||e.columns.length!==2||e.columns.some((s,i)=>norm(s)!==['nên làm','không nên làm'][i])||!Array.isArray(e.rows)||!e.rows.length||e.rows.length>20||e.rows.some(r=>!r||!text(r.text,3000)||![0,1].includes(r.answer)))throw Error('Bảng đánh dấu X thiếu hành động hoặc đáp án.');const canonical=classificationFields(e.rows,e.columns);if(JSON.stringify(e.ideas)!==JSON.stringify(canonical.ideas))throw Error('Đáp án bảng đánh dấu X không khớp từng hàng.');}if(!text(e.q,3000)||!Array.isArray(e.ideas)||!e.ideas.length||e.ideas.length>20||e.ideas.some(s=>!text(s,3000))||!Array.isArray(e.templates)||e.templates.length!==e.ideas.length||!Array.isArray(e.keywords)||e.keywords.length!==e.ideas.length)throw Error('Tự luận thiếu ý, mẫu điền hoặc từ khóa.');e.templates.forEach((t,i)=>{if(!text(t,5000)||norm(plain(t))!==norm(e.ideas[i])||!blanks(t).length||plain(t).includes('[[')||plain(t).includes(']]'))throw Error('Mẫu điền cần giữ nguyên nội dung ý '+(i+1)+' và dùng [[cụm từ]].');if(!Array.isArray(e.keywords[i])||e.keywords[i].length>40||!e.keywords[i].length||e.keywords[i].some(k=>!text(k,200)))throw Error('Mỗi ý cần ít nhất một từ khóa đối chiếu.');})}return c}
return {norm,cloze,blanks,plain,checkBlanks,keywordCheck,parseOutline,validateContent,classificationFields};
});
