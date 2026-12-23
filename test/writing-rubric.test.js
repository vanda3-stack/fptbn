'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const Core=require('../public/ot/core');
const {prepare,build,comparable}=require('../lib/writing-rubric');
const grade=require('../lib/practice-essay-grading');
const completion=require('../lib/ot-completion');
const report=require('../lib/ot-report-scores');
function essay(ideas,q='Em hãy trình bày cách thực hiện.'){
 const templates=ideas.map(s=>Core.cloze(s));
 return {q,ideas,templates,keywords:templates.map(Core.blanks)};
}
const mark=(e,text)=>grade(e,{text},'writing');
const search=essay(['Nhập từ khóa vào ô tìm kiếm rồi nhấn Enter.']);
test('Whole-answer practice splits new outlines, normalizes punctuation, equivalents, Unicode and minor slips',()=>{
 const r=build(search);assert.equal(r.groups[0].criteria.length,2);
 assert.equal(mark(search,'Gõ từ khoá vào thanh tìm kiếm, sau đó bấm phím Enter!'.normalize('NFD')).points,10);
 assert.equal(mark(search,'1. Nhập từ khóa vào ô tìm kiếm.\n2. ẤN ENTER').points,10);
 assert.equal(mark(search,'Nhấn Enter. Nhấn Enter.').points,5);
 assert.equal(mark(search,'Nhập từ khóa vào ô tìm kiếm rồi không nhấn Enter').points,5);
 assert.equal(mark(search,'Từ khóa, ô, Enter').points,0);
 assert.equal(mark(essay(['Sử dụng Internet.']),'Dùng Interent').points,10);
 const other=essay(['Mở trình duyệt và truy cập máy tìm kiếm Google.']);
 assert.equal(mark(other,'Mở Chrome sau đó vào trang Google').points,10);
 assert.equal(mark(other,'Mở trình duyệt').points,5);
 assert.equal(grade(search,{text:'Nhấn Enter'},'speech').method,'keywords_v2');
});
test('Conflicting components score zero while independent credit persists in reports',()=>{
 const e=essay(['Không chia sẻ mật khẩu cho người khác.']);
 assert.equal(mark(e,'Nên chia sẻ mật khẩu cho người khác').points,0);
 assert.equal(mark(e,'Đừng chia sẻ mật khẩu cho người khác').points,10);
 for(const [question,text,points] of [
  [e,'Không chia sẻ mật khẩu cho người khác. Chia sẻ mật khẩu cho người khác.',0],
  [search,'Nhấn Enter. Không nhấn Enter.',0],
  [search,'Nhập từ khóa vào ô tìm kiếm. Nhấn Enter. Không nhấn Enter.',5]
 ]){
  const grading=mark(question,text);assert.equal(grading.points,points);
  assert.equal(grading.pending,false);assert.equal(grading.needs_review,false);
  assert.equal(grading.feedback[0].components.at(-1).status,'unclear');
  assert.equal(completion('writing',{grading},question).completed,false);
  const student={student_code:'S',class_code:'C'};
  const result=report([student],{questions:[],essays:[question]},[{...student,kind:'writing',essay_index:0,detail_json:JSON.stringify({grading})}]);
  assert.equal(result[0].part3_essay_score,points);
 }
});
test('Social-network practice accepts equivalent study examples, lowercase and loose punctuation on old and new outlines',()=>{
 const e=essay(['Kết nối, giữ liên lạc với mọi người; chia sẻ và trao đổi thông tin.',
  'Ví dụ: Các bạn sử dụng nhóm học tập trên zalo để trao đổi bài tập.'],
  'Em hãy nêu mục đích sử dụng mạng xã hội và ví dụ về việc sử dụng mạng xã hội hỗ trợ học tập.');
 const purpose='Kết nối giữ liên lạc chia sẻ và trao đổi thông tin .';
 const example='Ví dụ : Các bạn sử dụng nhóm học tập trên zalo để trao đổi học tập .';
 const text=purpose+'\n'+example;
 for(const item of [e,{...e,writingRubric:build(e)}]){
  for(const s of [text,text.toLowerCase().replaceAll('.',''),text.toUpperCase().replaceAll(' ','   '),
   text.toLowerCase().replace('lạc','lạc,,,').replace('zalo','zalo,'),
   purpose+' Em dùng Facebook để thảo luận bài học.']){
   const g=mark(item,s);
   assert.deepEqual(g.idea_points,[5,5],s);assert.equal(g.points,10);assert.equal(g.pending,false);
   assert.equal(completion('writing',{grading:g},item).completed,true);
  }
  assert.equal(mark(item,purpose).points,5);
  assert.equal(mark(item,'Chia sẻ và trao đổi thông tin. '+example).points,7.5);
  assert.equal(mark(item,purpose+' Ví dụ: Nhóm học tập trên Zalo để chơi game.').points,5);
  assert.equal(mark(item,purpose+' Ví dụ: Không dùng Zalo để trao đổi bài tập.').points,5);
  assert.equal(mark(item,'Ví dụ: Em chơi bóng.').points,0);
 }
});
test('Punctuation in prose is optional. Decimal values, negations and teacher choices remain significant',()=>{
 const e=essay(['Sử dụng máy tính.','Không chia sẻ mật khẩu.']);
 assert.equal(mark(e,'sử, dụng    máy tính, không chia sẻ mật khẩu').points,10);
 assert.equal(mark(e,'sử dụng máy tính, chia sẻ mật khẩu').points,5);
 assert.equal(mark(essay(['Kết quả là 2,5.']),'kết quả là 25').points,0);
 const custom=essay(['Kết nối, giữ liên lạc với mọi người.'],'Mạng xã hội dùng để làm gì?');
 custom.writingCriteria=['Kết nối, giữ liên lạc với mọi người'];
 assert.equal(mark(custom,'kết nối giữ liên lạc').points,0);
});
test('Separate example evidence, alternative examples and equations keep their meaning',()=>{
 const e=essay(['Internet là hệ thống mạng liên kết các mạng máy tính trên khắp thế giới.',
 'Ví dụ: Em sử dụng Internet để tìm tài liệu ôn tập môn Tin học.'],'Internet là gì? Nêu ví dụ sử dụng Internet phục vụ học tập.');
 assert.equal(mark(e,'Internet là mạng lưới kết nối các mạng máy tính trên toàn cầu. Em xem bài giảng trực tuyến.').points,10);
 assert.equal(mark(e,'Ví dụ: Em làm dự án nhóm qua thư điện tử.').pending,false);
 assert.equal(mark(e,e.ideas[0]+' Ví dụ: Em đi chơi.').points,5);
 const types=essay(['Kiểu số, kiểu xâu và kiểu lôgic.','Ví dụ: “Xin chào” thuộc kiểu xâu.'],'Kể tên ba kiểu dữ liệu và lấy ví dụ.');
 assert.equal(mark(types,types.ideas[1]).points,5);
 const formula=essay(['S = a × b.']);
 assert.equal(mark(formula,'S = a * b').points,10);
 for(const s of ['S=a+b','S=a/b','S=a*b+1'])assert.equal(mark(formula,s).points,0);
 const cell=essay(['Ví dụ: Ô D7 nằm ở cột D, hàng 7 trong trang tính.'],'Nêu ví dụ địa chỉ ô tính và vị trí.');
 assert.equal(mark(cell,'Ô C5 ở cột C hàng 5').points,10);
 assert.equal(mark(cell,'Ô C5 ở cột C hàng 4').points,0);
});
test('Lists allow independent order, respect explicit sequence, propagate partial points and 80% pass',()=>{
 const a='Mở tệp; nhập số; kiểm tra; tính tổng; lưu tệp.';
 const e=essay([a]),t='Lưu file. Kiểm tra. Nhập số. Mở tệp.';
 const g=mark(e,t);assert.equal(g.points,8);
 assert.equal(completion('writing',{grading:g},e).completed,true);
 assert.equal(mark({...e,q:'Nêu theo đúng thứ tự.'},t).points,2);
 assert.equal(mark(e,'lưu tệp. lưu tệp.').points,2);
});
test('Only validated teacher overrides persist. A derived rubric alone never changes pack identity',()=>{
 const e=structuredClone(search),content={essays:[e]};
 const key=comparable(content);
 e.writingRubric={version:1,groups:[]};prepare(content);
 assert.equal(comparable(content),key);assert.equal(e.writingRubric.groups.length,1);
 e.writingCriteria=['Gõ từ khóa ~ Nhập cụm từ\nNhấn Enter ~ Chọn tìm'];
 prepare(content);assert.notEqual(comparable(content),key);
 assert.equal(mark(e,'Nhập cụm từ, chọn tìm').points,10);
 for(const bad of [['a ~ '],['a\na'],['b'.repeat(4001)],['a','b'],[{}]]){
  assert.throws(()=>prepare({essays:[{...e,writingCriteria:bad}]}));
 }
 assert.equal(build({type:'classification'}),null);
});
test('Teacher preview updates on edit, escapes text and resets a stale override',async t=>{
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://example.test/',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 w.OTCore=Core;
 w.fetch=async(url,opt)=>{
  assert.equal(url,'/api/ot/teacher/writing-rubrics');
  const rubrics=JSON.parse(opt.body).essays.map(build);
  return {ok:true,json:async()=>({success:true,rubrics})};
 };
 w.eval(fs.readFileSync('public/ot/teacher.js','utf8')+";token='fixture';window.show=editor;window.read=()=>content;");
 w.show({content:{essays:[search],questions:[]},classes:[],title:'T',year_id:1},true);
 const field=s=>w.document.querySelector(s);
 await new Promise(r=>setTimeout(r,40));
 assert.equal(w.document.querySelectorAll('[data-rubric] li').length,2);
 field('[data-use]').click();assert.equal(field('[data-custom]').value.split('\n').length,2);
 field('[data-custom]').value='<img src=x> ~ phương án khác';field('[data-custom]').oninput();
 await new Promise(r=>setTimeout(r,380));
 assert.equal(field('[data-rubric] img'),null);
 assert.match(field('[data-rubric]').textContent,/phương án khác/);
 field('[data-idea]').value='Bước A; bước B; bước C';field('[data-idea]').oninput();
 await new Promise(r=>setTimeout(r,380));
 assert.equal(w.document.querySelectorAll('[data-rubric] li').length,3);
 assert.equal(field('[data-custom]').value,'');
 Core.validateContent(w.read());
});
test('Student writing result renders each missing part, scores and a fresh retry without leaking HTML',async t=>{
 const dom=new JSDOM('<span id="identity"></span><button id="logout"></button><main id="app"></main>',{url:'https://example.test/review',runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,sent=[];
 w.example=structuredClone(search);
 w.OTCore=Core;
 w.eval(fs.readFileSync('public/ot/student.js','utf8')+'\n'+fs.readFileSync('public/ot/essay-student.js','utf8')+
  "\ntoken='fixture';pack={id:'test',content:{essays:[example]}};resetEssay();essay();window.check=checkEssay;");
 w.fetch=async(url,opts)=>{
  const b=JSON.parse(opts.body);sent.push(b);
  const grading=mark(search,b.text);
  return {ok:true,json:async()=>({success:true,result:{detail:{grading,text:b.text}}})};
 };
 const el=s=>w.document.querySelector(s);
 el('#essayTab-writing').click();el('#essayReady').click();
 assert.equal(el('#essayText').getAttribute('autocapitalize'),'off');
 el('#essayText').value='Nhập từ khóa vào ô tìm kiếm. Nhấn Enter. Không nhấn Enter <img src=x>';
 await w.check();
 assert.equal(el('.essay-result-columns img'),null);
 assert.doesNotMatch(el('#app').textContent,/Cần xác nhận|Chưa có điểm tổng/);
 assert.match(el('.play-final-score').textContent,/Điểm: 5/);
 assert.match(el('.essay-feedback').textContent,/0\/5 đ/);
 assert.match(el('.essay-feedback').textContent,/5\/5 đ/);
 assert.equal(el('#essayResultNext'),null);
 el('#essayResultAgain').click();
 el('#essayText').value='Gõ từ khóa vào ô tìm kiếm rồi bấm Enter.';
 await w.check();assert.ok(el('#essayResultNext'));
 assert.equal(sent.length,2);assert.notEqual(sent[0].id,sent[1].id);
});
