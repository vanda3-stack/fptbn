'use strict';
const {build}=require('./writing-rubric');
// Canonicalize only equivalent phrases. Keep Vietnamese accents, numbers,
// comparison signs and arithmetic operators. Never evaluate user expressions.
const equivalents=[
 [/không phải là|không phải/gu,'không'],
 [/từ khoá/gu,'từ khóa'],[/xử lý/gu,'xử lí'],[/quản lý/gu,'quản lí'],
 [/ký tự/gu,'kí tự'],[/lô gic|logic/gu,'lôgic'],[/font chữ/gu,'phông chữ'],
 [/(?:trên )?(?:khắp|toàn) thế giới|trên toàn cầu/gu,'toàn cầu'],
 [/mạng lưới/gu,'hệ thống mạng'],[/liên kết (?:những |các |nhiều )?mạng/gu,'kết nối mạng'],
 [/kết nối (?:nhiều |những |các )mạng/gu,'kết nối mạng'],
 [/khởi động trình duyệt/gu,'mở trình duyệt'],
 [/truy cập (?:máy tìm kiếm |trang |website )?google(?! chrome)|vào (?:trang )?google(?! chrome)/gu,'truy cập google'],
 [/tìm tài liệu|tìm kiếm tài liệu/gu,'tìm tài liệu'],
 [/luyện tập làm bài tập|luyện làm bài tập/gu,'làm bài tập'],
 [/sử dụng|dùng/gu,'dùng'],
 [/xem video bài giảng|xem bài giảng/gu,'xem bài giảng'],
 [/trao đổi thông tin|trao đổi dữ liệu/gu,'trao đổi thông tin'],
 [/truy cập các trang web|vào các trang web|vào trang web/gu,'truy cập trang web'],
 [/tính toán với tốc độ cao|tính toán rất nhanh/gu,'tính toán nhanh'],
 [/nhiều dữ liệu|lượng dữ liệu lớn|lượng thông tin lớn/gu,'nhiều dữ liệu'],
 [/độ chính xác cao|không có sai sót/gu,'chính xác'],
 [/máy tính điện tử/gu,'máy tính'],[/trình duyệt web/gu,'trình duyệt'],
 [/bấm phím|bấm|ấn phím|nhấn phím|ấn/gu,'nhấn'],[/gõ|điền(?= từ khóa)/gu,'nhập'],
 [/thanh tìm kiếm|khung tìm kiếm/gu,'ô tìm kiếm'],[/tra cứu thông tin|tìm kiếm thông tin/gu,'tìm thông tin'],[/tra cứu/gu,'tìm'],
 [/dựa trên|dùng từ khóa/gu,m=>m==='dựa trên'?'dựa vào':'dựa vào từ khóa'],
 [/lưu lại/gu,'lưu'],[/thay đổi|chỉnh sửa/gu,'đổi'],[/tệp tin|file/gu,'tệp'],
 [/chọn lựa|lựa chọn/gu,'chọn'],[/truy cập vào/gu,'truy cập'],
 [/đừng|chớ|tuyệt đối không|không nên|không được|không cần/gu,'không'],
 [/không gian/gu,'không_gian'],[/hay không/gu,'hay_không'],
 [/không chỉ/gu,'không_chỉ'],[/độ lớn chữ|kích thước chữ/gu,'cỡ chữ'],
 [/google chrome/gu,'chrome'],[/lên mạng/gu,'dùng internet']
].map(([r,v])=>[new RegExp('(?<![\\p{L}\\p{N}_])(?:'+r.source+')(?![\\p{L}\\p{N}_])','gu'),v]);
const negative=new Set(['không','chưa','chẳng','cấm','tránh']);
const filler=new Set(['em','tôi','chúng','mình','các','những','một','hãy','rồi','sau','đó','tiếp','theo','và','để','giúp','có','thể','được','cho','là','thì','rằng','của','nên','rất']);
function tokens(s){
 let a=s.normalize('NFC').toLowerCase().replace(/[×⋅]/gu,'*').replace(/÷/gu,'/').replace(/−/gu,'-')
  .replace(/(^|\n)\s*(?:[-•–]|\d+[.)])\s+/gu,'$1')
  .replace(/(?<!\d)[.,]|[.,](?!\d)/gu,' ').replace(/\s+/gu,' ').trim();
 for(const [r,v] of equivalents)a=a.replace(r,v);
 return a.match(/\d+[.,]\d+|[\p{L}\p{N}_]+|[=+*/<>%^-]/gu)||[];
}
function core(t){
 // Preserve formula identifiers and operators, including names matching common Vietnamese words.
 const a=t.filter((s,i)=>!filler.has(s)||[t[i-1],t[i+1]].some(x=>x&&/^[=+*/<>%^-]$/u.test(x)));
 return a.length?a:t;
}
function similar(a,b){
 if(a===b)return true;
 // One inserted, omitted or swapped character in a long word only.
 if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1||!/^[\p{L}]+$/u.test(a+b))return false;
 if(a.length===b.length&&a.normalize('NFD').replace(/\p{M}/gu,'')===b.normalize('NFD').replace(/\p{M}/gu,''))return true;
 if(a.length<b.length)[a,b]=[b,a];
 let i=0;while(i<b.length&&a[i]===b[i])i++;
 return a.length===b.length?a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2):a.slice(i+1)===b.slice(i);
}
function alternativeExample(q,s){
 const input=s.join(' ');
 if(/mạng xã hội/iu.test(q)&&/học tập/iu.test(q)){
  const platform=/(?:^| )(?:zalo|facebook|messenger|mạng xã hội)(?: |$)/u;
  const activity=/(?:^| )(?:(?:trao đổi|thảo luận|chia sẻ|gửi) (?:về )?(?:việc học tập|học tập|bài tập|bài học|tài liệu học tập|tài liệu ôn tập)|hỏi bài|giải bài tập)(?: |$)/u;
  return platform.test(input)&&activity.test(input)||null;
 }
 if(/internet/iu.test(q)&&/phục vụ học tập/iu.test(q))
  return /học (?:trực tuyến|online)|xem (?:video )?bài giảng|(?:tìm|đọc|tra cứu) (?:thông tin )?(?:tài liệu|kiến thức|bài học)|làm bài tập (?:trực tuyến|online)/u.test(input)||null;
 if(/trình duyệt/iu.test(q))
  return /(?:chrome|firefox|safari|cốc cốc|edge)/u.test(input)&&/truy cập|duyệt web|tìm thông tin|xem video|đọc báo|mở trang/u.test(input)||null;
 if(/địa chỉ ô/iu.test(q)){
  const m=input.match(/(?:^| )([a-z]{1,3})([1-9]\d*) (?:nằm |ở |thuộc |tại |là )*cột ([a-z]{1,3}) (?:và )?hàng (\d+)(?: |$)/u);
  if(m)return m[1]===m[3]&&m[2]===m[4];
 }
 if(/chia sẻ thiết bị/iu.test(q))return /dùng chung|cùng dùng|chia sẻ/u.test(input)&&/máy in|máy quét/u.test(input)||null;
 return null;
}
function indexText(text){
 const words=[],positions=new Map(),segments=[];
 // Boundaries delimit the scope of a negation, but may be crossed by an exact phrase.
 const clauses=text.split(/(?:[.!?;](?!\d)|\n|\s+nhưng\s+|\s+tuy nhiên\s+)+/iu);
 for(const segment of clauses.flatMap(s=>s.includes(',')&&tokens(s).some(t=>negative.has(t))?s.split(/,(?!\d)/u):[s])){
  const original=segment.trim();
  if(!original)continue;
  const all=tokens(original);
  if(!all.length)continue;
  const list=core(all),start=words.length;

  segments.push({all,original,start});
  for(const value of list){
   if(!positions.has(value))positions.set(value,[]);
   positions.get(value).push(words.length);
   words.push({value,original,start});
  }
 }
 return {words,positions,segments};
}
const optionalWords=new Set(['vào','cần','phím','bằng','cách','giữa','nhiều','này','đó','cũng','đang','sẽ','với','trên','mọi','tới']);
function findHits(needle,index){
 const {words,positions}=index,hits=[];
 if(!needle.length||needle.length>words.length)return hits;
 let starts=positions.get(needle[0])||[];
 if(!starts.length&&needle[0].length>=5){
  for(const [word,at] of positions)if(similar(needle[0],word))starts.push(...at);
 }
 for(const begin of starts){
  if(begin+needle.length>words.length)continue;
  let typos=0,k=begin,gaps=0;
  const strict=needle.some(w=>/[0-9=+*/<>%^-]/u.test(w));
  let matched=true;
  for(const value of needle){
   if(k>=words.length){matched=false;break;}
   let here=words[k].value;
   if(here!==value&&!strict&&k>begin&&gaps<2&&needle.length>=3&&
      words[k+1]?.value===value&&optionalWords.has(here)){
    gaps++;here=words[++k].value;
   }
   if(here!==value&&(strict||needle.length<2||!similar(here,value)||++typos>1)){
    matched=false;break;
   }
   k++;
  }
  if(!matched)continue;
  // A shorter correct formula is not evidence for a longer, different formula.
  if(strict&&needle.some(w=>/^[=+*/<>%^-]$/u.test(w))&&/^[=+*/<>%^-]$/u.test(words[k]?.value||''))continue;
  const prefix=words.slice(Math.max(words[begin].start,begin-5),begin).map(t=>t.value);
  const after=words[k]?.start===words[k-1].start?words[k]?.value:null;
  const neg=prefix.filter(t=>negative.has(t)).length;
  const reversed=neg>0||after==='sai'||(after==='không'&&words[k+1]?.value==='đúng');
  const uncertain=neg>1||neg&&needle.some(t=>negative.has(t))||prefix.includes('nếu');
  const evidence=[...new Set(words.slice(begin,k).map(w=>w.original))].join(' … ').slice(0,180);
  hits.push({begin,end:k,status:uncertain?'review':reversed?'incorrect':'correct',evidence});
  if(hits.length>=24)break;
 }
 return hits;
}
function judge(c,group,index,used,q){
 const variants=[c.label,...(c.alternatives||[])];
 if(!group.manual&&/mạng xã hội/iu.test(q)&&/giữ liên lạc với mọi người$/iu.test(c.label)){
  variants.push(c.label.replace(/ với mọi người$/iu,''));
 }
 if(!group.manual&&/^mở trình duyệt(?: web)?$/iu.test(c.label))variants.push('Mở Chrome','Mở Firefox','Mở Safari','Mở Edge');
 if(!group.manual&&group.example&&/mạng xã hội/iu.test(q)&&/học tập/iu.test(q)&&/trao đổi bài tập$/iu.test(c.label)){
  variants.push(c.label.replace(/trao đổi bài tập$/iu,'trao đổi học tập'));
 }
 const options=variants.map(x=>core(tokens(x)));
 const hits=options.flatMap(t=>findHits(t,index));
 for(const t of options){
  if(t.length<2||!negative.has(t[0]))continue;
  for(const h of findHits(t.slice(1),index)){
   if(h.status==='correct')hits.push({...h,status:'incorrect'});
  }
 }
 if(!hits.length){
  for(const needle of options){
   // An omitted or inserted negative must not earn credit.
   if(needle.length>1&&needle.length<48){
    for(const i of index.positions.get(needle[0])||[]){
     const span=index.words.slice(i,i+needle.length+1).map(t=>t.value);
     if(span.some(t=>negative.has(t))&&span.filter(t=>!negative.has(t)).join(' ')===needle.join(' ')){
      hits.push({begin:i,end:i+span.length,status:'incorrect',evidence:index.words[i].original.slice(0,180)});break;
     }
    }
   }
  }
 }
 if(!group.manual&&group.example&&group.criteria.length===1){
  for(const {all,original,start} of index.segments){
   const ok=alternativeExample(q,all);
   if(ok!==null)hits.push({begin:start,end:start+core(all).length,status:ok&&!all.some(w=>negative.has(w))?'correct':'incorrect',evidence:original.slice(0,180)});
  }
 }
 const good=hits.find(h=>h.status==='correct'&&!used.has(h.begin+':'+h.end)&&
  (group.example||!index.examples.some(ex=>ex.begin<=h.begin&&ex.end>=h.end)));
 const bad=hits.find(h=>h.status==='incorrect');
 const unsure=hits.find(h=>h.status==='review');
 const status=unsure||good&&bad?'review':good?'correct':bad?'incorrect':'missing';
 if(good)used.add(good.begin+':'+good.end);
 return {label:c.label,status,evidence:[...new Set([good,bad,unsure].filter(Boolean).map(h=>h.evidence))],position:good?.begin};
}

module.exports=function score(essay,text){
 const rubric=essay.writingRubric?.version===1?essay.writingRubric:build(essay);
 const index=indexText(text),used=new Set();
 // A phrase inside the worked example cannot independently satisfy a list item.
 index.examples=[];
 for(const group of rubric.groups)if(group.example){
  for(const c of group.criteria){
   const phrase=core(tokens(c.label));
   if(phrase.length>=4)index.examples.push(...findHits(phrase,index).filter(h=>h.status==='correct'));
  }
 }
 const ordered=/theo (?:đúng )?(?:trình tự|thứ tự)|đúng trình tự/iu.test(essay.q);
 let previous=-1;
 const feedback=rubric.groups.map(group=>{
  const components=group.criteria.map(c=>{
   const result=judge(c,group,index,used,essay.q);
   if(ordered&&result.status==='correct'&&!group.example){
    if(result.position<previous)result.status='out_of_order';
    previous=Math.max(previous,result.position);
   }
   delete result.position;
   return result;
  });
  // A negated definition can invalidate dependent clauses even if they match literally.
  if(components.length>1&&['incorrect','review'].includes(components[0].status)&&/ là /iu.test(group.criteria[0].label)){
   for(const c of components.slice(1))if(c.status==='correct')c.status='review';
  }
  return {components};
 });
 return finalize('writing_auto_v1',feedback);
};

// Only whole-answer writing uses immediate credit. Spoken responses and
// mock exams keep the shared outline grader's review policy.
function finalize(rubric,groups){
 const unit=10/groups.length;
 const feedback=groups.map(group=>{
  const maximum=unit/group.components.length;
  const components=group.components.map(c=>{
   const status=c.status==='review'?(c.evidence.length?'unclear':'missing'):c.status;
   return {...c,status,maximum,points:status==='correct'?maximum:0};
  });
  const fraction=components.filter(c=>c.status==='correct').length/components.length;
  const status=fraction===1?'correct':fraction?'partial':components.find(c=>c.status!=='missing')?.status||'missing';
  return {status,fraction,components};
 });
 const fractions=feedback.map(f=>f.fraction),idea_points=fractions.map(f=>unit*f);
 const points=Math.round(1e9*idea_points.reduce((a,b)=>a+b,0))/1e9;
 return {method:'outline_rules_v1',rubric,points,maximum:10,idea_points,fractions,
  checks:fractions.map(f=>f===1),feedback,needs_review:false,pending:false};
}
module.exports.finalize=finalize;
