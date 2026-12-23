'use strict';
// The source is always the version of the outline owned by the teacher.
const {profileFor}=require('./outline-essay-grading');
const clean=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim().replace(/[.;。]+$/u,'').trim();
const withoutPrefix=s=>clean(s.replace(/^ví dụ(?: về [^:]{1,48})?\s*:\s*/iu,''));
const isExample=s=>/^ví dụ(?:\s|:)/iu.test(s);
const lines=s=>s.split(/\r?\n/).map(clean).filter(Boolean);
function split(q,source){
 const a=withoutPrefix(source);
 if(!a)return [source];
 if(isExample(source)){
  // Do not break up a condition, an address, a number or a quoted example.
  return a.split(/;\s*(?=(?:nhập|sửa|thay|đổi|cách sửa|khắc phục)\s)/iu);
 }
 if(/(?:^|\s)(?:nếu|trừ khi|khi và chỉ khi)\s|[“”"=<>]/iu.test(a)&&!/^đầu vào\s*:/iu.test(a))return [a];
 if(a.includes(';'))return a.split(/;\s*/u);
 if(/đầu vào và (?:kết quả )?đầu ra/iu.test(a))return a.replace(/^cần chỉ rõ /iu,'').split(/ và /iu);
 if(/(?:^|\s)(?:không|đừng|chưa|cấm|tránh) /iu.test(a)){
  if(/, không /iu.test(a))return a.split(/, /iu);
  if(/hay không và /iu.test(a))return a.split(/ và (?=phát hiện )/iu);
  return [a];
 }
 if(/, được (?:lưu trữ|xử lí|xử lý)/iu.test(a))return a.split(/, (?=được )/iu);
 if(/(?:kể|liệt kê|nêu (?:hai|ba|bốn|năm|sáu|[2-9])|gồm|bao gồm|những|các )/iu.test(q)&&/, (?!\d)/.test(a)&&!/ (?:hoặc|để|thì) /iu.test(a)){
  return a.split(/, | và /iu);
 }
 if(/ là (?:một )?(?:quá trình|việc) /iu.test(a)&&a.includes(', ')&&a.includes(' và ')){
  return a.split(/ là (?:một )?(?:quá trình|việc) /iu).at(-1).split(/, | và /iu);
 }
 // Only split at grammatical boundaries, retaining the verb and its object together.
 const parts=a.split(/ (?=(?:rồi |sau đó |tiếp theo |và (?:nhấn|bấm|lưu|phát hiện|chọn|truy cập|mở|nhập|kiểm tra|thực hiện|xác nhận|tìm kiếm|sao chép|xóa|gửi) |dựa vào |dựa trên |thông qua |để (?:truyền|trao đổi|chia sẻ|thực hiện|kết nối) |trên khắp |trên toàn thế giới|trong phạm vi ))/iu);
 if(parts[0].includes(' là ')){
  const helpful=parts[0].indexOf(' giúp ');
  if(helpful>0)parts.splice(0,1,parts[0].slice(0,helpful),parts[0].slice(helpful+1));
  const at=parts[0].search(/ (?:liên kết|kết nối) (?:các|nhiều|những) /iu);
  if(at>0)parts.splice(0,1,parts[0].slice(0,at),parts[0].slice(at+1));
 }
 return parts.map(x=>x.replace(/^(?:rồi|sau đó|tiếp theo|và) /iu,'').trim());
}

function build(e){
 if(e.type==='classification')return null;
 const profile=profileFor(e);
 if(profile){
  const fingerprint=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]/g,'');
  return {version:1,profile:profile.id,groups:e.ideas.map(s=>{
   const item=profile.ideas.find(a=>fingerprint(a.answer)===fingerprint(s));
   return {criteria:(item?.components||[{label:s}]).map(c=>({label:c.label}))};
  })};
 }
 const edits=e.writingCriteria;
 if(edits!==undefined&&(!Array.isArray(edits)||edits.length!==e.ideas.length))throw Error('Tiêu chí viết chưa khớp số ý.');
 const groups=e.ideas.map((raw,i)=>{
  const source=clean(raw),override=edits?.[i]??'';
  if(typeof override!=='string'||override.length>4000)throw Error('Tiêu chí mỗi ý tối đa 4.000 ký tự.');
  const manual=!!override.trim();
  let parts=manual?lines(override):split(e.q,source).map(clean).filter(Boolean);
  if(!manual&&(!parts.length||parts.length>16))parts=[source];
  if(!parts.length||parts.length>16)throw Error('Mỗi ý cần từ 1 đến 16 tiêu chí.');
  const criteria=parts.map(part=>{
   const variants=manual?part.split('~').map(clean):[part];
   if(variants.length>8||variants.some(s=>!/[\p{L}\p{N}+*/=<>×÷]/u.test(s)))throw Error('Tiêu chí cần có nội dung và tối đa 8 cách diễn đạt.');
   return {label:variants[0],alternatives:variants.slice(1)};
  });
  if(manual&&new Set(criteria.map(c=>c.label.toLowerCase())).size!==criteria.length)throw Error('Có tiêu chí trùng trong cùng một ý.');
  return {example:isExample(source),manual,criteria};
 });
 return {version:1,groups};
}

function prepare(content){
 for(const e of content.essays){
  delete e.writingRubric;
  if(e.type==='classification'){delete e.writingCriteria;continue;}
  if(e.writingCriteria!==undefined&&Array.isArray(e.writingCriteria)&&e.writingCriteria.every(x=>x==null||x===''))delete e.writingCriteria;
  e.writingRubric=build(e);
 }
 return content;
}
// Derived data must not trigger a new revision when only the title or link changes.
function comparable(content){
 return JSON.stringify(content,(key,value)=>key==='writingRubric'?undefined:value);
}
module.exports={build,prepare,comparable};
