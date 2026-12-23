'use strict';
// Binary action tables retain their columns and are graded by the server.
function classificationDraft(){const key=essayIndex+':classification';return essayDrafts[key]||(essayDrafts[key]={id:crypto.randomUUID(),answers:[],practice:false,result:null});}
function classificationEssay(){
 globalThis.OTStudy?.start('essay:'+pack.id);globalThis.OTSpeech?.cancel();
 const e=pack.content.essays[essayIndex],d=classificationDraft();if(essayWritingLocked)d.practice=true;
 $('#app').innerHTML=`<div class="essay-top"><button id="tableBack">← Bộ ôn tập</button><span>Câu ${essayIndex+1} / ${pack.content.essays.length}</span></div><section class="card"><span class="tag">ÔN TẬP · ĐÁNH DẤU X</span><h1>${E(e.q)}</h1><div class="toolbar"><button id="tableLearn" ${essayWritingLocked?'disabled':''} aria-pressed="${!d.practice}">1. Học đáp án</button><button id="tablePractice" aria-pressed="${d.practice}">2. Đánh dấu X</button></div><p>${d.practice?'Chọn một ô cho mỗi hành động, rồi bấm Kiểm tra đáp án.':'Tự suy nghĩ, sau đó bấm Xem đáp án để đối chiếu.'}</p><style>.classification-wrap{overflow-x:auto}.classification-table{width:100%;border-collapse:collapse;table-layout:fixed}.classification-table th,.classification-table td{border:1px solid #68809a;padding:8px;overflow-wrap:anywhere}.classification-table th:first-child{width:52%}.classification-choice{text-align:center}.classification-choice label{display:flex;min-height:44px;align-items:center;justify-content:center;cursor:pointer}.classification-choice input{width:22px;height:22px;margin:0}.classification-feedback{margin:6px 0;font-weight:bold}@media(max-width:500px){.classification-table{font-size:14px}.classification-table th,.classification-table td{padding:5px}}</style><div class="classification-wrap"><table class="classification-table"><thead><tr><th scope="col">Hành động</th>${e.columns.map(c=>`<th scope="col">${E(c)}</th>`).join('')}</tr></thead><tbody>${e.rows.map((r,i)=>`<tr><th scope="row">${i+1}. ${E(r.text)}${d.result?`<p class="classification-feedback ${d.result.detail.checks[i]?'success':'error'}">${d.result.detail.checks[i]?'✓ Đúng':'△ Chưa đúng · Đáp án: '+E(e.columns[r.answer])}</p>`:''}</th>${e.columns.map((c,j)=>`<td class="classification-choice">${d.practice?`<label><input type="radio" name="action-${i}" data-action-row="${i}" value="${j}" aria-label="Hành động ${i+1}: ${E(r.text)} — ${E(c)}" ${d.answers[i]===j?'checked':''} ${d.result||busy?'disabled':''}></label>`:essayFlipped[essayIndex]&&r.answer===j?'<span aria-label="Đáp án đúng">X</span>':''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${d.result?`<div class="essay-feedback" role="status"><h2>Đúng ${d.result.score}/${d.result.total} hành động · ${(10*d.result.score/d.result.total).toLocaleString('vi-VN',{maximumFractionDigits:2})}/10 điểm</h2><p>${d.result.detail.completion.completed?'✓ Đã ghi nhận một lượt ôn hoàn thành.':'Đã lưu lượt luyện. Em xem các hàng chưa đúng rồi luyện lại.'}</p></div>`:''}<div class="toolbar">${!d.practice?'<button id="tableFlip">'+(essayFlipped[essayIndex]?'Ẩn đáp án':'Xem đáp án')+'</button>':d.result?'<button id="tableAgain" class="primary">Luyện lại</button>':'<button id="tableCheck" class="primary">Kiểm tra đáp án</button>'}</div><p id="tableNotice" class="error" role="status">${E(essayNotice)}</p></section><div class="essay-bottom" style="justify-content:center;gap:8px;flex-wrap:wrap">${pack.content.essays.map((_,i)=>`<button data-table-question="${i}" class="${i===essayIndex?'primary':''}">Câu ${i+1}</button>`).join('')}</div>`;
 $('#tableBack').onclick=()=>{if(busy)return;if(d.practice&&!d.result&&d.answers.length&&!confirm('Rời câu đang làm để về bộ ôn tập?'))return;essayWritingLocked=false;packHome();};
 $('#tableLearn').onclick=()=>{if(busy||essayWritingLocked)return;d.practice=false;essayNotice='';classificationEssay();};
 $('#tablePractice').onclick=()=>{if(busy)return;d.practice=true;essayFlipped[essayIndex]=false;essayNotice='';classificationEssay();};
 document.querySelectorAll('[data-table-question]').forEach(b=>b.onclick=()=>moveEssay(Number(b.dataset.tableQuestion)));
 document.querySelectorAll('[data-action-row]').forEach(x=>x.onchange=()=>{d.answers[Number(x.dataset.actionRow)]=Number(x.value);$('#tableNotice').textContent='';});
 if($('#tableFlip'))$('#tableFlip').onclick=()=>{essayFlipped[essayIndex]=!essayFlipped[essayIndex];classificationEssay();};
 if($('#tableAgain'))$('#tableAgain').onclick=()=>{if(busy)return;delete essayDrafts[essayIndex+':classification'];classificationDraft().practice=true;essayNotice='';classificationEssay();};
 if($('#tableCheck'))$('#tableCheck').onclick=checkClassification;
 if(busy)document.querySelectorAll('#app button,#app input').forEach(x=>x.disabled=true);
}
async function checkClassification(){
 if(busy)return;const d=classificationDraft(),e=pack.content.essays[essayIndex];if(d.result)return;
 if(e.rows.some((_,i)=>![0,1].includes(d.answers[i]))){essayNotice='Em hãy chọn một ô cho tất cả hành động trước khi kiểm tra.';classificationEssay();return;}
 busy=true;essayNotice='';classificationEssay();
 try{const data=await api('/packs/'+pack.id+'/attempts',{id:d.id,kind:'writing',essay:essayIndex,answers:d.answers});d.result=data.result;d.answers=data.result.detail.answers;}
 catch(err){essayNotice=err.message;}
 finally{busy=false;if(token)classificationEssay();}
}
// A writing attempt owns its draft and hint count, even when another question is open.
let essayView='learn',essayDrafts={},essayNotice='',essayFlipped={},essayWritingLocked=false;
const essayHintLimit=1,essayHintDuration=3000;
let openEssayHint=null;

function resetEssay(){
 closeEssayHint(false);
 globalThis.OTSpeech?.cancel();
 essayWritingLocked=false;essayDrafts={};essayView='learn';essayNotice='';essayFlipped={};
}
function essayDraft(){
 const key=essayIndex+':writing';
 return essayDrafts[key]||(essayDrafts[key]={id:crypto.randomUUID(),text:'',result:null,saved:false,hintsUsed:0});
}
function captureEssay(){
 if(essayView==='practice' && $('#essayText'))essayDraft().text=$('#essayText').value;
}
function moveEssay(n){
 if(busy||openEssayHint)return;
 globalThis.OTSpeech?.cancel();captureEssay();essayIndex=n;essayNotice='';essay();
}
function answerList(e){
 return '<ol class="essay-answer">'+e.ideas.map(s=>'<li>'+E(s)+'</li>').join('')+'</ol>';
}
function flipCard(e){
 const back=!!essayFlipped[essayIndex];
 const icon='<svg class="flip-icon" aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="15" y="10" width="34" height="44" rx="6" fill="#203e67"/><path d="M9 26C-3 43 40 48 57 35Q65 28 54 23M44 33l13 2-4 12" stroke="#ffbb62"/><path d="M24 21h16M24 28h11"/></svg>';
 return `<button type="button" id="essayFlip" class="essay-flip ${back?'is-back':''}" aria-expanded="${back}">
   ${back?answerList(e):''}
   <span class="flip-call">${icon}<strong>${back?'Lật lại để tự nhớ':'Bấm để lật thẻ'}</strong></span>
   ${back?'':'<span class="flip-sub">Xem đáp án</span>'}
 </button>`;
}
function hintLabel(d){
 const left=essayHintLimit-d.hintsUsed;
 return left?'Gợi ý · Còn '+left+'/'+essayHintLimit:'Đã hết gợi ý · 0/'+essayHintLimit;
}
function closeEssayHint(restoreFocus=true){
 const hint=openEssayHint;
 if(!hint)return;
 openEssayHint=null;
 clearTimeout(hint.timeout);clearInterval(hint.tick);
 const {dialog,field,button,draft}=hint;
 if(dialog.open)dialog.close();
 dialog.remove();
 field.readOnly=false;
 button.disabled=draft.hintsUsed>=essayHintLimit;
 if(restoreFocus && field.isConnected && !document.hidden){
  field.focus({preventScroll:true});
  field.setSelectionRange(hint.start,hint.end,hint.direction);
  field.scrollTop=hint.scroll;
 }
}
function showEssayHint(d,e){
 const field=$('#essayText'),button=$('#essayHint');
 if(busy||openEssayHint||d.result||!field||!button||button.disabled||d.hintsUsed>=essayHintLimit)return;
 if(globalThis.OTSpeech?.active){
  $('#essayNotice').textContent='Em hãy dừng đọc trước khi xem gợi ý.';
  return;
 }
 $('#essayNotice').textContent='';
 captureEssay();
 const dialog=document.createElement('dialog');
 dialog.className='essay-hint-dialog';
 dialog.setAttribute('aria-labelledby','essayHintTitle');
 dialog.innerHTML=`<div class="hint-head"><strong id="essayHintTitle">Đáp án câu ${essayIndex+1}</strong><span id="hintTime">3 giây</span></div>
  <div class="hint-track" aria-hidden="true"><div></div></div>${answerList(e)}`;
 dialog.oncopy=dialog.oncut=event=>event.preventDefault();
 dialog.oncancel=event=>{event.preventDefault();closeEssayHint()};
 field.readOnly=true;
 button.disabled=true;
 const hint={dialog,field,button,draft:d,start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,scroll:field.scrollTop};
 document.body.append(dialog);
 dialog.showModal();
 openEssayHint=hint;
 d.hintsUsed++;
 button.textContent=hintLabel(d);
 const deadline=performance.now()+essayHintDuration;
 hint.tick=setInterval(()=>{
  const seconds=Math.ceil((deadline-performance.now())/1000);
  if(seconds<=0)return closeEssayHint();
  dialog.querySelector('#hintTime').textContent=seconds+' giây';
 },1000);
 hint.timeout=setTimeout(()=>closeEssayHint(),essayHintDuration);
}
globalThis.document?.addEventListener?.('visibilitychange',()=>{if(document.hidden)closeEssayHint(false)});
globalThis.addEventListener?.('pagehide',()=>closeEssayHint(false));
globalThis.addEventListener?.('ot-portal-visibility',event=>{if(!event.detail)closeEssayHint(false)});

function writingForm(d){
 if(d.result)return '';
 return `<div class="writing-tools">
   <button type="button" id="essayHint" aria-haspopup="dialog" ${d.hintsUsed>=essayHintLimit?'disabled':''}>${hintLabel(d)}</button>
   <span>Mỗi lượt viết chỉ được xem đáp án ${essayHintLimit} lần trong 3 giây.</span>
  </div>
  ${globalThis.OTSpeech?.markup()||''}
  <label class="visually-hidden" for="essayText">Câu trả lời của em</label>
  <textarea class="essay-text" id="essayText" autocapitalize="off" maxlength="12000" placeholder="Em cứ viết những ý mình nhớ trước nhé…">${E(d.text)}</textarea>
  <div class="essay-actions">
   <button class="primary" id="essayCheck">Kiểm tra đáp án</button>
   <button id="essayAgain">Xóa nội dung</button>
  </div>`;
}
function essay(){
 closeEssayHint(false);
 const e=pack.content.essays[essayIndex];
 if(e.type==='classification'){classificationEssay();return;}
 globalThis.OTStudy?.start('essay:'+pack.id);
 const learn=essayView==='learn',d=essayDraft();
 if(!learn&&d.saved){essayResultScreen();return;}
 $('#app').innerHTML=`<div class="essay-top"><button id="essayBack">← Bộ ôn tập</button><span>Câu ${essayIndex+1} / ${pack.content.essays.length}</span></div>
  <section class="card essay-question">
   <span class="tag">ÔN TẬP TỰ LUẬN</span>
   <div class="essay-switch" role="tablist" aria-label="Cách ôn tự luận">
    <button id="essayTab-learn" role="tab" aria-selected="${learn}" class="${learn?'active':''}" ${essayWritingLocked?'disabled':''}>1. Lật thẻ</button>
    <button id="essayTab-writing" role="tab" aria-selected="${!learn}" class="${learn?'':'active'}">2. Viết lại câu</button>
   </div>
   <p class="essay-instruction">${learn?'Em thử trả lời trong đầu trước khi lật thẻ nhé!':'Em có thể viết thường toàn bộ câu trả lời. Dấu chấm, dấu phẩy và khoảng trắng thừa trong câu văn không làm mất điểm.'}</p>
   <h1>${E(e.q)}</h1>
  </section>
  <section class="card essay-body">
   ${learn?flipCard(e):writingForm(d)}
   <p id="essayNotice" class="error" role="status">${E(essayNotice)}</p>
  </section>
  <div class="essay-bottom" style="justify-content:center;gap:8px;flex-wrap:wrap">${pack.content.essays.map((_,i)=>`<button data-essay-question="${i}" class="${i===essayIndex?'primary':''}" aria-current="${i===essayIndex?'step':'false'}">Câu ${i+1}</button>`).join('')}</div>`;
 $('#essayBack').onclick=()=>{
  if(busy||openEssayHint)return;
  if(essayWritingLocked&&!confirm('Kết thúc lượt viết để về bộ ôn tập?'))return;
  essayWritingLocked=false;globalThis.OTSpeech?.cancel();captureEssay();packHome();
 };
 document.querySelectorAll('[data-essay-question]').forEach(button=>button.onclick=()=>moveEssay(Number(button.dataset.essayQuestion)));
 $('#essayTab-writing').onclick=()=>{if(!busy&&!essayWritingLocked)confirmEssayWriting()};
 if(learn){
  $('#essayFlip').onclick=()=>{
   essayFlipped[essayIndex]=!essayFlipped[essayIndex];
   essay();
   $('#essayFlip').focus({preventScroll:true});
  };
 }else{
  globalThis.OTSpeech?.mount(d);
  const field=$('#essayText');
  field.oninput=()=>{d.text=field.value;$('#essayNotice').textContent=''};
  for(const type of ['copy','cut','paste','drop'])field['on'+type]=event=>event.preventDefault();
  field.onbeforeinput=event=>{if(['insertFromPaste','insertFromDrop'].includes(event.inputType))event.preventDefault()};
  $('#essayHint').onclick=()=>showEssayHint(d,e);
  $('#essayCheck').onclick=checkEssay;
  $('#essayAgain').onclick=()=>{
   if(busy||openEssayHint)return;
   if(field.value&&!confirm('Xóa nội dung đang viết? Số lượt gợi ý còn lại sẽ được giữ nguyên.'))return;
   globalThis.OTSpeech?.cancel();
   d.text='';d.voice=false;essayNotice='';essay();$('#essayText').focus();
  };
 }
 if(busy)document.querySelectorAll('#app button,#app input,#app textarea,#app select').forEach(x=>x.disabled=true);
}
function essayFeedback(d,e){
 const matches=d.result.detail.keyword_matches||[],g=d.result.detail.grading|| (e.ideas.length&&matches.length===e.ideas.length?{points:10*matches.filter(x=>x.matched).length/e.ideas.length,maximum:10,idea_points:matches.map(x=>x.matched?10/e.ideas.length:0)}:null),point=n=>Number(n).toLocaleString('vi-VN',{maximumFractionDigits:2});
 if(g?.method==='outline_rules_v1'){
  const labels={correct:'Đạt',partial:'Đạt một phần',incorrect:'Có nội dung trái với đáp án',missing:'Chưa nhận diện được ý',unclear:'Ý chưa rõ hoặc mâu thuẫn',out_of_order:'Chưa đúng thứ tự',review:'Cần xác nhận'};
  return `<div class="essay-feedback" role="status"><h3>Kết quả chấm theo đề cương</h3><p><strong>${g.points===null?'Cần xác nhận · Chưa có điểm tổng':`Điểm: ${point(g.points)} / ${point(g.maximum)}`}</strong> · Mỗi ý tối đa ${point(10/e.ideas.length)} điểm; tính theo các nội dung thành phần.</p><ol class="essay-answer">${e.ideas.map((s,i)=>{const f=g.feedback[i];return `<li>${E(s)} <span class="essay-match">${E(labels[f.status])}${g.idea_points[i]===null?'':` · ${point(g.idea_points[i])} điểm`}</span><ul>${f.components.map(c=>`<li>${E(c.label)} · ${E(labels[c.status])}${c.maximum!=null&&c.points!=null?' · '+point(c.points)+'/'+point(c.maximum)+' đ':''}${c.evidence.length?`<small> · Trong bài: “${E(c.evidence.join(' / '))}”</small>`:''}</li>`).join('')}</ul></li>`}).join('')}</ol><p class="muted">${g.pending?'Có cách diễn đạt, ví dụ khác hoặc nội dung mâu thuẫn cần GV xác nhận; chưa tính điểm tổng hoặc lượt hoàn thành.':'Em hãy so sánh bài viết với từng ý trong đáp án. Hệ thống có thể chưa nhận ra một số cách diễn đạt khác.'}</p></div>`;
 }
 return `<div class="essay-feedback" role="status"><h3>${g?'Điểm câu tự luận vừa làm':d.voice?'Đối chiếu bài nói với đáp án mẫu':'Đối chiếu với đáp án mẫu'}</h3>${g?`<p><strong>Điểm: ${point(g.points)} / ${point(g.maximum)}</strong> · Mỗi câu tối đa 10 điểm, chia đều theo số ý.</p>`:''}<p>Nhận diện từ khóa tương ứng: ${matches.filter(x=>x.matched).length}/${e.ideas.length} ý. Đây không phải tỷ lệ học thuộc.</p><ol class="essay-answer">${e.ideas.map((s,i)=>`<li>${E(s)} <span class="essay-match">${g?`${matches[i]?.matched?'Đạt':'Chưa khớp'} · ${point(g.idea_points[i])} điểm`:matches[i]?.matched?'Có từ khóa tương ứng':'Cần tự đối chiếu thêm'}</span></li>`).join('')}</ol>${g?.needs_review?'<p>Bài có từ phủ định. Em đối chiếu lại nội dung với đáp án hoặc nhờ GV kiểm tra.</p>':''}<p class="muted">${g?'Điểm ôn tập được tính bằng đối chiếu từ khóa và các cách diễn đạt GV đã khai báo, chưa đánh giá được đầy đủ ý nghĩa câu trả lời.':'Dấu đối chiếu chỉ dựa trên từ khóa để tham khảo, không phải điểm chấm nội dung. Em có thể diễn đạt đúng bằng từ khác.'}</p></div>`;
}
async function checkEssay(){
 if(busy||openEssayHint||globalThis.OTSpeech?.active)return;
 globalThis.OTSpeech?.cancel();captureEssay();
 const d=essayDraft();
 if(d.saved)return;
 if(!d.text.trim()){essayNotice='Em hãy viết câu trả lời trước khi kiểm tra.';essay();return}
 const body={id:d.id,essay:essayIndex,kind:d.voice?'speech':'writing',text:d.text.trim()};
 busy=true;essayNotice='';essay();
 try{
  const data=await api('/packs/'+pack.id+'/attempts',body);
  d.result=data.result;
  if(data.result.detail.text)d.text=data.result.detail.text;
  d.saved=true;
 }catch(err){essayNotice=err.message}
 finally{busy=false;if(token)essay()}
}

function confirmEssayWriting(){
 captureEssay();globalThis.OTSpeech?.cancel();
 $('#app').innerHTML=`<section class="card" style="max-width:640px;margin:32px auto;text-align:center">
  <h2>Em đã sẵn sàng viết lại câu chưa?</h2>
  <p>Khi bắt đầu viết, em sẽ không quay lại phần lật thẻ trong lượt này. Mỗi câu có ${essayHintLimit} lượt gợi ý. Đáp án sẽ hiện trong 3 giây.</p>
  <div class="toolbar" style="justify-content:center"><button id="essayReady" class="primary">Bắt đầu viết</button><button id="essayNotReady">Ôn thêm</button></div>
 </section>`;
 $('#essayReady').onclick=()=>{essayWritingLocked=true;essayView='practice';essayNotice='';essay()};
 $('#essayNotReady').onclick=()=>essay();
}
function essayResultScreen(){
 const d=essayDraft(),e=pack.content.essays[essayIndex],g=d.result.detail.grading,m=d.result.detail.keyword_matches||[];
 const points=g?.points===null?null:g?10*g.points/g.maximum:e.ideas.length?10*m.filter(x=>x.matched).length/e.ideas.length:0;
 const passed=points!==null&&points+1e-9>=8;
 $('#app').innerHTML=`<section class="card" style="max-width:1200px;margin:24px auto"><div style="text-align:center"><span class="tag">ĐÃ GHI NHẬN LƯỢT ÔN · CÂU ${essayIndex+1}</span><h1>Kết quả tự viết câu ${essayIndex+1}</h1><div class="play-final-score">${points===null?'Cần xác nhận':'Điểm: '+points.toLocaleString('vi-VN',{maximumFractionDigits:2})}${points===null?'':'<small> / 10 điểm</small>'}</div></div><style>.essay-result-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px}.essay-result-columns>section{min-width:0;padding:18px;border:1px solid #29445f;border-radius:12px}.essay-result-columns p{overflow-wrap:anywhere}@media(max-width:700px){.essay-result-columns{grid-template-columns:1fr}}</style><div class="essay-result-columns"><section><h3>Bài em vừa viết</h3><p style="white-space:pre-wrap">${E(d.text||d.result.detail.text||'')}</p></section><section><h3>Đối chiếu từng ý</h3>${g?.method==='outline_rules_v1'?essayFeedback(d,e):`<ol class="essay-answer">${e.ideas.map((idea,i)=>`<li style="margin:12px 0"><strong class="${m[i]?.matched?'success':'error'}">${m[i]?.matched?'✓ Ý đạt':'△ Ý chưa đạt / chưa khớp'}</strong><p>${E(idea)}</p></li>`).join('')}</ol>`}</section></div><p class="muted">${g?.method==='outline_rules_v1'?'Mỗi phần đúng được cộng điểm riêng. Phần chưa khớp hoặc mâu thuẫn được 0 điểm.':'Điểm tự động theo từ khóa. Ý chưa khớp cần đối chiếu lại nội dung; em có thể nhờ GV kiểm tra nếu diễn đạt khác đáp án.'}</p>${points===null?'<p>Em hãy nhờ giáo viên xem lại phần cần xác nhận hoặc thử viết rõ hơn.</p>':passed?`<p class="success"  style="text-align:center;font-weight:bold">Chúc mừng em đã nhớ câu ${essayIndex+1}!</p>`:'<p>Em hãy đọc lại các ý chưa đạt, ghi nhớ nội dung rồi viết lại câu này.</p>'}<div class="toolbar" style="justify-content:center"><button id="essayResultAgain">Viết lại câu này</button>${passed?`<button id="essayResultNext" class="primary">${essayIndex<pack.content.essays.length-1?'Câu tiếp →':'Hoàn tất'}</button>`:''}</div></section>`;
 $('#essayResultAgain').onclick=()=>{delete essayDrafts[essayIndex+':writing'];essay()};
 if(passed)$('#essayResultNext').onclick=()=>{if(essayIndex<pack.content.essays.length-1){essayIndex++;essayWritingLocked=false;essayView='learn';essayNotice='';essayFlipped[essayIndex]=false;essay()}else{essayWritingLocked=false;packHome()}};
}
