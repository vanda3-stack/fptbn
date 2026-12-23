'use strict';
const grade=require('./exam-essay-grading');
const outline=require('./outline-essay-grading');
// Restore clause boundaries only for an exact sequence of words. A missing
// comma can otherwise extend a negation to the next independent action.
// Keep decimal separators and never change the submitted text or quote the key.
function formatKey(s){
 return s.normalize('NFC').toLowerCase().replace(/(?<!\d)[.,]|[.,](?!\d)/gu,' ').replace(/\s+/gu,' ').trim();
}
function gradeWriting(essay,detail){
 const score=require('./writing-score');
 const reference=essay.ideas.join('\n'),lines=new Map(essay.ideas.map(a=>[formatKey(a),a]));
 const raw=detail.text;
 const text=formatKey(raw)===formatKey(reference)?reference:raw.split('\n').map(s=>lines.get(formatKey(s))||s).join('\n');
 const profile=outline(essay,{text});
 const result=profile?score.finalize(profile.rubric,profile.feedback):score(essay,text);
 if(text!==raw){
  for(const f of result.feedback)for(const c of f.components){
   c.evidence=c.evidence.filter(s=>raw.includes(s));
  }
 }
 return result;
}
module.exports=function(essay,detail,kind){
 if(!Array.isArray(essay?.ideas)||!essay.ideas.length)return null;
 const wholeAnswer=typeof detail.text==='string'&&essay.type!=='classification';
 if(wholeAnswer&&(kind==='writing'||kind===undefined)&&
    (essay.writingRubric||Array.isArray(essay.templates)||(kind==='writing'&&outline.profileFor(essay)))){
  return gradeWriting(essay,detail);
 }
 const rubric=outline(essay,detail);
 if(rubric)return rubric;
 const texts=typeof detail.text==='string'?essay.ideas.map(()=>detail.text):detail.texts;
 if(!Array.isArray(texts)||texts.length!==essay.ideas.length)return null;
 // Each practice idea is worth 0.5; keep legacy per-idea inputs separate.
 const result=grade({essay_grading_version:2,mcq_points:10-essay.ideas.length*.5,
  essays:essay.ideas.map((idea,i)=>({ideas:[idea],keywords:essay.keywords?.[i]?[essay.keywords[i]]:undefined}))},{essays:texts});
 if(!result)return null;
 return {method:result.method,points:result.marks.reduce((n,x)=>n+x,0)*20/essay.ideas.length,maximum:10,
  idea_points:result.marks.map(x=>x*20/essay.ideas.length),checks:result.details.map(d=>d.checks[0]),needs_review:result.details.some(d=>d.needs_review)};
};
