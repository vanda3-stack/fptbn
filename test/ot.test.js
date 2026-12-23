'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Module=require('module'),crypto=require('crypto');
const C=require('../public/ot/core');
const idea='Tính toán nhanh, bền bỉ và chính xác với dữ liệu đầu vào.';
const content={questions:[{q:'Dữ liệu được biểu diễn bằng gì?',o:['Âm thanh','Chữ','Ảnh','Dãy bit'],a:3}],essays:[{q:'Nêu khả năng của máy tính.',ideas:[idea],templates:[C.cloze(idea)],keywords:[['tính toán','chính xác']]}]};
test('cloze uses multiple gaps, increases difficulty and preserves canonical text',()=>{let counts=[1,2,3].map(l=>C.blanks(C.cloze(idea,l)).length);assert(counts[0]>=2);assert(counts[2]>counts[0]);for(let l of [1,2,3])assert.equal(C.plain(C.cloze(idea,l)),idea);assert.deepEqual(C.checkBlanks(['[[Tính toán]] [[chính xác]]'],[' TÍNH  TOÁN ','chính xác.']),[true,true]);assert.deepEqual(C.keywordCheck(content.essays[0],['Diễn đạt khác']),[{matched:false,keys:['tính toán','chính xác']}])});
test('validation catches incorrect keys and changed cloze answers',()=>{assert.equal(C.validateContent(content),content);let c=structuredClone(content);c.questions[0].a=-1;assert.throws(()=>C.validateContent(c));c=structuredClone(content);c.essays[0].templates=['[[Bịa đáp án]]'];assert.throws(()=>C.validateContent(c))});
test('parse Word-derived text including answer table cells',()=>{let raw='A. PHẦN TRẮC NGHIỆM\nCâu 1: Dữ liệu?\nA. Âm thanh.\nB. Chữ.\nC. Ảnh.\nD. Dãy bit.\nB. PHẦN TỰ LUẬN\nCâu 1: Khả năng?\nGợi ý trả lời:\n• '+idea+'\nC. ĐÁP ÁN PHẦN TRẮC NGHIỆM\n1\nD\n';let p=C.parseOutline(raw);assert.equal(p.questions[0].a,3);assert.equal(p.essays[0].ideas.length,1);C.validateContent(p);assert.throws(()=>C.parseOutline('Thiếu các phần'))});
function harness(){let routes={},middleware=[],currentClass=10,currentYear=2,active=true,attempts=new Map(),queries=[];let pack={id:crypto.randomUUID(),teacher_id:7,title:'Tin 9',year_id:2,classes_json:'[10]',content_json:JSON.stringify(content),is_open:1};let db={query:async(sql,args=[])=>{queries.push([sql,args]);if(sql.startsWith('CREATE'))return [[]];if(sql.startsWith('SELECT id FROM teachers'))return [[{id:7}]];if(sql.startsWith('SELECT s.id,s.student_code'))return [active?[{id:1,student_code:'FBN12345',full_name:'Test',class_id:currentClass,class_code:'9A3',school_year_id:currentYear}]:[]];if(sql.startsWith('SELECT p.*,m.document_url,m.root_id,m.revision'))return [args[0]===pack.id?[pack]:[]];if(sql.startsWith('INSERT IGNORE')){if(!attempts.has(args[0]))attempts.set(args[0],{student_id:args[1],pack_id:args[6],kind:args[7],score:args[9],total:args[10],detail_json:args[11]});return [{affectedRows:1}]}if(sql.startsWith('SELECT student_id,pack_id'))return [[attempts.get(args[0])].filter(Boolean)];if(sql.startsWith('UPDATE')){pack.is_open=args[0];return [{}]}throw Error('Unexpected SQL '+sql)}};
let router={use:(path,...handlers)=>{if(typeof path==='function')middleware.push(path)}};for(let m of ['get','post','patch','put','delete'])router[m]=(path,...handlers)=>routes[m+' '+path]=handlers;
let old=Module._load;Module._load=function(name,...rest){return name==='express'?{Router:()=>router}:old.call(this,name,...rest)};let mounted;try{mounted=require('../lib/ot')({use(){}},{db,teacherTokens:new Map([['teacher',{teacherId:7,createdAt:Date.now()}],['other',{teacherId:8,createdAt:Date.now()}]])})}finally{Module._load=old}
async function request(method,path,body={},token='',params={}){let req={body,headers:{authorization:'Bearer '+token},params},status=200,result;let res={set(){return this},status(n){status=n;return this},json(v){result=v;return this}};let handlers=[...middleware,...routes[method+' '+path]];async function next(){let h=handlers.shift();if(h)await h(req,res,next)}await next();while(!result)await new Promise(resolve=>setImmediate(resolve));return {status,body:result}}
return {request,pack,attempts,close:mounted.close,setClass:n=>currentClass=n,setYear:n=>currentYear=n,setActive:n=>active=n}}
test('server enforces identity, class, year, teacher ownership, canonical scoring and idempotency',async()=>{let h=harness();try{let login=await h.request('post','/login',{student_code:'FBN12345'});assert(login.body.token);let t=login.body.token,params={id:h.pack.id};let a=await h.request('get','/packs/:id',{},t,params);assert.equal(a.status,200);h.setClass(11);assert.equal((await h.request('get','/packs/:id',{},t,params)).status,403);h.setClass(10);h.setYear(3);assert.equal((await h.request('get','/packs/:id',{},t,params)).status,403);h.setYear(2);h.setActive(false);assert.equal((await h.request('get','/packs/:id',{},t,params)).status,403);h.setActive(true);assert.equal((await h.request('get','/packs/:id',{},'',params)).status,401);assert.equal((await h.request('patch','/teacher/packs/:id',{open:false},'other',params)).status,403);
 let id=crypto.randomUUID();let b={id,kind:'quiz',answers:[0],score:999};a=await h.request('post','/packs/:id/attempts',b,t,params);assert.equal(a.body.result.score,0);b.answers=[3];a=await h.request('post','/packs/:id/attempts',b,t,params);assert.equal(a.body.result.score,0);assert.equal(h.attempts.size,1);assert.equal((await h.request('post','/packs/:id/attempts',{id:crypto.randomUUID(),kind:'quiz',answers:[]},t,params)).status,400);
 let templates=content.essays[0].ideas.map(s=>C.cloze(s,3));a=await h.request('post','/packs/:id/attempts',{id:crypto.randomUUID(),kind:'cloze',essay:0,level:3,answers:templates.flatMap(C.blanks)},t,params);assert.equal(a.body.result.score,a.body.result.total);
 a=await h.request('post','/packs/:id/attempts',{id:crypto.randomUUID(),kind:'writing',essay:0,texts:['Tính toán nhanh và chính xác']},t,params);assert.equal(a.body.result.score,null);assert.equal(a.body.result.detail.keyword_matches[0].matched,true);
 await h.request('patch','/teacher/packs/:id',{open:false},'teacher',params);assert.equal((await h.request('get','/packs/:id',{},t,params)).status,403)
 }finally{h.close()}});
test('Whole-answer practice persists server-computed points and completion, ignores client grades, retry keeps original result',async()=>{
 const h=harness();try{
  const essay={q:'Q',ideas:['a','b','c','d','e'],keywords:[['lưu tệp ~ lưu file'],['máy tính'],['internet'],['dữ liệu'],['an toàn']]};
  h.pack.content_json=JSON.stringify({questions:content.questions,essays:[essay]});
  const login=await h.request('post','/login',{student_code:'FBN12345'}),t=login.body.token,params={id:h.pack.id},id=crypto.randomUUID();
  let a=await h.request('post','/packs/:id/attempts',{id,kind:'writing',essay:0,text:'Lưu file máy tính internet dữ liệu',grading:{points:999}},t,params);
  assert.equal(a.status,200);assert.equal(a.body.result.detail.grading.points,8);assert.equal(a.body.result.detail.grading.maximum,10);assert.equal(a.body.result.detail.completion.completed,true);assert.equal(JSON.parse(h.attempts.get(id).detail_json).grading.points,8);
  a=await h.request('post','/packs/:id/attempts',{id,kind:'writing',essay:0,text:'Sai hết'},t,params);assert.equal(a.body.result.detail.grading.points,8);assert.equal(h.attempts.size,1);
 }finally{h.close()}
});
test('Outline-based grading is computed by the server, saved, idempotent and excludes pending work from completion',async()=>{
 const h=harness();try{
  const profile=require('../lib/outline-rubrics')[2],ideas=profile.ideas.map(x=>x.answer),e={q:profile.question,ideas,templates:ideas.map(s=>C.cloze(s)),keywords:ideas.map(()=>['từ khóa cũ không khớp'])};
  h.pack.content_json=JSON.stringify({questions:content.questions,essays:[e]});
  const login=await h.request('post','/login',{student_code:'FBN12345'}),t=login.body.token,params={id:h.pack.id},id=crypto.randomUUID();
  let a=await h.request('post','/packs/:id/attempts',{id,kind:'writing',essay:0,text:ideas.join('\n'),grading:{points:999}},t,params);
  assert.equal(a.status,200);assert.equal(a.body.result.detail.grading.points,10);assert.equal(a.body.result.detail.assessment,'outline_rubric');assert.equal(a.body.result.detail.completion.completed,true);
  assert.equal(JSON.parse(h.attempts.get(id).detail_json).grading.points,10);
  a=await h.request('post','/packs/:id/attempts',{id,kind:'writing',essay:0,text:'Bài khác'},t,params);assert.equal(a.body.result.detail.grading.points,10);assert.equal(h.attempts.size,1);
  const writingId=crypto.randomUUID(),text=ideas.join('\n').toLowerCase().replace(/[.,]/gu,'  ')+' . có thể xúc phạm người khác.';
  a=await h.request('post','/packs/:id/attempts',{id:writingId,kind:'writing',essay:0,text},t,params);
  const saved=JSON.parse(h.attempts.get(writingId).detail_json);
  assert.equal(saved.text,text);assert.equal(saved.grading.points,9.5);
  assert.deepEqual(saved.grading.idea_points,[2,2,2,1.5,2]);
  assert.equal(saved.assessment,'outline_rubric');assert.equal(saved.completion.completed,true);
  assert.equal(saved.completion.pending,false);
  a=await h.request('post','/packs/:id/attempts',{id:crypto.randomUUID(),kind:'speech',essay:0,text:ideas.join('\n')+' Có thể xúc phạm người khác.'},t,params);
  assert.equal(a.body.result.detail.grading.points,null);assert.equal(a.body.result.detail.completion.completed,false);assert.equal(a.body.result.detail.completion.pending,true);
 }finally{h.close()}
});
test('Action tables are graded on the server, reject incomplete and wrong-mode submissions, and retain retries and report scores',async()=>{
 const h=harness();try{
  const rows=[0,1,0,1,1,0].map((answer,i)=>({text:'Hành động minh họa '+(i+1),answer})),columns=['Nên làm','Không nên làm'];
  const e={q:'Đánh dấu X',type:'classification',rows,columns,...C.classificationFields(rows,columns)};
  C.validateContent({questions:content.questions,essays:[e]});h.pack.content_json=JSON.stringify({questions:content.questions,essays:[e]});
  const {body:login}=await h.request('post','/login',{student_code:'FBN12345'}),t=login.token,params={id:h.pack.id};
  for(const body of [{kind:'cloze',answers:rows.map(r=>r.answer)},{kind:'speech',text:e.ideas.join('\n')},{kind:'writing',text:e.ideas.join('\n')},{kind:'writing',answers:[0]},{kind:'writing',answers:[0,1,0,1,1,2]},{kind:'writing',answers:[0,1,0,1,1,null]}]){
   assert.equal((await h.request('post','/packs/:id/attempts',{id:crypto.randomUUID(),essay:0,...body},t,params)).status,400);
  }
  assert.equal(h.attempts.size,0);
  const id=crypto.randomUUID(),body={id,essay:0,kind:'writing',answers:[0,1,0,1,1,1],score:999,grading:{points:999}};
  const a=await h.request('post','/packs/:id/attempts',body,t,params);assert.equal(a.status,200);assert.equal(a.body.result.score,5);assert.equal(a.body.result.total,6);assert.equal(a.body.result.detail.checks[5],false);assert.equal(a.body.result.detail.grading.points,50/6);assert.equal(a.body.result.detail.completion.completed,true);
  assert.deepEqual((await h.request('post','/packs/:id/attempts',{...body,answers:[1,0,1,0,0,0]},t,params)).body.result,a.body.result);
  const detail=JSON.stringify(a.body.result.detail),report=require('../lib/ot-report-scores')([{student_code:'TEST',class_code:'5TEST'}],{questions:[],essays:[e]},[{student_code:'TEST',class_code:'5TEST',essay_index:0,kind:'writing',detail_json:detail}]);
  assert.equal(report[0].question_scores[0].score,50/6);assert.equal(report[0].question_scores[0].attempts,1);
 }finally{h.close()}
});
test('Teacher preview is authenticated and matches server scoring of existing Word uploads',async()=>{
 const h=harness();
 try{
  const ideas=['Nhập từ khóa vào ô tìm kiếm rồi nhấn Enter.'],templates=ideas.map(s=>C.cloze(s));
  const e={q:'Nêu cách tìm kiếm.',ideas,templates,keywords:templates.map(C.blanks)};
  const path='/teacher/writing-rubrics',body={essays:[e]};
  assert.equal((await h.request('post',path,body)).status,401);
  const preview=await h.request('post',path,body,'teacher');
  assert.equal(preview.status,200);assert.equal(preview.body.rubrics[0].groups[0].criteria.length,2);
  assert.equal((await h.request('post',path,{essays:[{...e,writingCriteria:['~']}]},'teacher')).status,400);
  h.pack.content_json=JSON.stringify({questions:[],essays:[e]});
  const login=await h.request('post','/login',{student_code:'FBN12345'});
  const token=login.body.token,params={id:h.pack.id};
  const b={id:crypto.randomUUID(),kind:'writing',essay:0,text:'Bấm Enter',grading:{points:10},writingRubric:{groups:[]}};
  const res=await h.request('post','/packs/:id/attempts',b,token,params);
  const d=res.body.result.detail;
  assert.equal(d.grading.points,5);assert.equal(d.completion.completed,false);
  assert.equal(d.grading.feedback[0].components[1].points,5);
  assert.equal(d.grading.feedback[0].components[1].label,preview.body.rubrics[0].groups[0].criteria[1].label);
  for(const text of ['Nhập từ khóa vào ô tìm kiếm rồi nhấn Enter','Bài khác']){
   const retry=await h.request('post','/packs/:id/attempts',{...b,text},token,params);
   assert.deepEqual(retry.body.result.detail,d);
  }
 }finally{h.close();}
});
