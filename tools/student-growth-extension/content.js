(()=>{'use strict';
const api=globalThis.browser||chrome;
const roster={'9A3':[{id:'A',name:'HS A (demo)',goal:'Hạn chế nói chuyện riêng'},{id:'B',name:'HS B (demo)',goal:'Hoàn thành nhiệm vụ'},{id:'C',name:'HS C (demo)',goal:'Hợp tác trong giờ học'}],'7A1':[{id:'D',name:'HS D (demo)',goal:'Tập trung học tập'}],'8A2':[{id:'E',name:'HS E (demo)',goal:'Thực hiện yêu cầu của GV'}]};
const el=(tag,text,cls)=>{let e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e};
let records={}, hidden=false, timer, host, shadow, panel, notice, activeKey=null, dismissed=new Set(), listSignature=null;
const css=`:host{font:14px Arial,sans-serif;color:#172b42}button,select,textarea{font:inherit}button{cursor:pointer;border:1px solid #d6e0ea;border-radius:8px;background:white;color:#172b42;padding:8px 12px}button.primary{background:#e86c18;color:white;border:0}button:hover{filter:brightness(.96)}.panel{position:fixed;right:18px;top:70px;width:min(430px,calc(100vw - 36px));max-height:82vh;overflow:auto;background:white;border:1px solid #d6e0ea;border-radius:16px;box-shadow:0 14px 50px #172b4240;z-index:2147483647;padding:20px;box-sizing:border-box}.bar{position:fixed;right:18px;bottom:20px;z-index:2147483646;background:#17324d;color:white;border-radius:12px;padding:12px;box-shadow:0 4px 18px #0003;max-width:320px}.bar button{margin:5px 3px 0}.muted{color:#64748b;font-size:12px;margin:8px 0}.item{border:1px solid #dce5ed;padding:12px;border-radius:10px;margin:10px 0}.item select,.item textarea{display:block;width:100%;box-sizing:border-box;margin-top:8px;border:1px solid #ccd7e2;border-radius:8px;padding:8px;background:white;color:#172b42}h2{font-size:20px;margin:0 0 8px}.head{display:flex;justify-content:space-between;align-items:center;gap:8px}.actions{display:flex;gap:8px;flex-wrap:wrap}.status{color:#a34b14;margin:8px 0}.tag{color:#b45010;font-size:11px;font-weight:bold}`;
function mount(){if(host?.isConnected)return;host=el('div');host.id='sg-growth-host';shadow=host.attachShadow({mode:'open'});let st=el('style',css);shadow.append(st);document.body.append(host);}
function parse(){return SGScheduleReader.parse();}
function btn(label,fn,cls){let b=el('button',label,cls);b.type='button';b.addEventListener('click',e=>{e.stopPropagation();e.preventDefault();fn()});return b;}
function close(){panel?.remove();panel=null;activeKey=null;listSignature=null;}
function open(s){mount();close();activeKey=s.key;panel=el('section','','panel');panel.setAttribute('aria-label','Đánh giá học sinh demo');let head=el('div','','head');head.append(el('h2','Đánh giá nhanh'),btn('Đóng',close));panel.append(head,el('div','DEMO • Không gửi dữ liệu lên FSP','tag'),el('div',`${s.cls} · ${s.subject} · Tiết ${s.slot} · ${s.date} · ${s.start}–${s.end}`,'muted'));
let inputs=[];for(const pupil of roster[s.cls]){let item=el('div','','item'),select=el('select'),note=el('textarea');item.append(el('strong',pupil.name),el('div',pupil.goal,'muted'));for(let [v,t] of [['9','Chưa quan sát'],['2','Tiến bộ rõ'],['1','Tiến bộ nhẹ'],['0','Chưa thay đổi'],['-1','Cần hỗ trợ thêm']]){let o=el('option',t);o.value=v;select.append(o)}let old=records[s.key]?.ratings?.find(r=>r.id===pupil.id);select.value=old?.rating??'9';note.placeholder='Nhận xét bổ sung (không bắt buộc)';note.maxLength=500;note.rows=2;note.value=old?.note||'';item.append(select,note);panel.append(item);inputs.push({pupil,select,note});}
let status=el('div','','status'), actions=el('div','','actions');let save=btn('Xác nhận và lưu',async()=>{save.disabled=true;try{let latest=(await api.storage.local.get('sgRecords')).sgRecords||{};latest[s.key]={class:s.cls,subject:s.subject,date:s.date,slot:s.slot,savedAt:new Date().toISOString(),ratings:inputs.map(({pupil,select,note})=>({id:pupil.id,rating:select.value,note:note.value}))};await api.storage.local.set({sgRecords:latest});records=latest;status.textContent='Đã lưu trên trình duyệt. Không gửi lên FSP.';scan();}catch(e){status.textContent='Lỗi lưu: '+e.message}finally{save.disabled=false}},'primary');actions.append(btn('Tất cả tiến bộ nhẹ',()=>inputs.forEach(x=>x.select.value='1')),save);panel.append(actions,status);shadow.append(panel);}
function info(s){return `${s.cls} · ${s.subject} · Tiết ${s.slot} · ${s.date.split('-').reverse().join('-')} · ${s.start}–${s.end}`;}
function details(s){
  mount();close();activeKey=s.key;
  panel=el('section','','panel');panel.setAttribute('aria-label','Thông tin tiết học');
  const head=el('div','','head');head.append(el('h2','Tiết học trên FSP'),btn('Đóng',close));
  panel.append(head,el('p',info(s)),el('p',`Phòng: ${s.room||'Chưa hiển thị'} · Sĩ số: ${s.students??'Chưa hiển thị'}`));
  if(s.campus)panel.append(el('p',s.campus,'muted'));
  panel.append(el('p','Đọc từ thời khóa biểu đang mở trong tài khoản FSP của bạn.','muted'));
  if(roster[s.cls])panel.append(btn('Mở phiếu đánh giá demo',()=>open(s)));
  else panel.append(el('p','Chưa thiết lập học sinh cần theo dõi cho lớp này.','muted'));
  panel.append(btn('Xem tất cả tiết',showTimetable));shadow.append(panel);
  SGGrowthConnection.render(panel,s).catch(()=>{});
}
function showTimetable(){
  const slots=parse();mount();close();activeKey='timetable';
  listSignature=JSON.stringify(slots.map(({node,...s})=>s));
  panel=el('section','','panel');panel.setAttribute('aria-label','Các tiết đã đọc từ FSP');
  const head=el('div','','head');head.append(el('h2',`Đã đọc ${slots.length} tiết`),btn('Đóng',close));
  panel.append(head,el('p','Theo tuần và cơ sở đang chọn trên FSP. Đổi tuần để đọc lịch của tuần khác.','muted'));
  if(!slots.length)panel.append(el('p','Chưa tìm thấy tiết học. Hãy đợi FSP tải xong hoặc chọn tuần có lịch dạy.'));
  for(const s of slots){const item=el('div','','item');item.append(el('strong',`${s.cls} · ${s.subject}`),el('div',`${s.date.split('-').reverse().join('-')} · Tiết ${s.slot} · ${s.start}–${s.end}`,'muted'),el('div',`Phòng: ${s.room||'—'} · Sĩ số: ${s.students??'—'}`),btn('Xem tiết',()=>details(s)));panel.append(item);}
  shadow.append(panel);
}
function scan(){
  mount();const slots=parse(),tracked=slots.filter(s=>roster[s.cls]);
  const slotsSignature=JSON.stringify(slots.map(({node,...s})=>s));
  if(activeKey==='timetable'&&listSignature!==slotsSignature)showTimetable();
  else if(activeKey&&activeKey!=='timetable'&&!slots.some(s=>s.key===activeKey))close();
  for(const s of slots){
    let b=s.node.querySelector('.sg-growth-button');
    if(hidden){b?.remove();continue;}
    const label=roster[s.cls]?'Xem tiết · Có phiếu demo':'Xem tiết · Growth';
    const signature=JSON.stringify([s.key,s.room,s.students]);
    if(b?.dataset.signature!==signature){
      b?.remove();b=btn(label,()=>details(s));b.className='sg-growth-button';b.dataset.signature=signature;
      b.style.cssText='display:block;margin:6px auto;padding:5px 7px;border:1px solid #e8a46b;border-radius:6px;background:#fff5e9;color:#a14a0a;font:600 11px Arial;cursor:pointer;white-space:normal';
      s.node.append(b);
    }
  }
  if(!document.querySelector(SGScheduleReader.rootSelector)){notice?.remove();notice=null;close();return;}
  if(!notice){notice=el('div','','bar');shadow.append(notice);}
  const now=Date.now();const next=tracked.find(s=>{const start=Date.parse(s.date+'T'+s.start+':00+07:00'),end=Date.parse(s.date+'T'+s.end+':00+07:00');return !records[s.key]&&!dismissed.has(s.key)&&((now>=start-300000&&now<start)||(now>=end&&now<end+1800000));});
  const signature=JSON.stringify([hidden,slotsSignature,next?.key,records[next?.key]?.savedAt]);
  if(notice.dataset.sig===signature)return;
  notice.dataset.sig=signature;
  notice.replaceChildren(el('strong','Student Growth · Thời khóa biểu'),el('div',hidden?'Đang ẩn thông tin':slots.length?`Đã đọc ${slots.length} tiết từ FSP`:'Chưa thấy tiết học trong tuần đang chọn'));
  if(!hidden){notice.append(btn(`Xem ${slots.length} tiết`,showTimetable),btn('Gửi lịch đến quản trị',async()=>{const message=el('p','Đang gửi lịch…');notice.append(message);try{const result=await SGGrowthConnection.sync(parse());message.textContent=`Đã gửi ${result.saved} tiết đến database VPS.${result.skipped?` Bỏ qua ${result.skipped} tiết chưa được Admin phân lớp giảng dạy.`:""}`;}catch(e){message.textContent=e.message;}}));if(next)notice.append(el('div',`${next.cls} · Tiết ${next.slot} · Nhắc đánh giá demo`),btn('Mở phiếu demo',()=>open(next)),btn('Bỏ qua nhắc',()=>{dismissed.add(next.key);scan();}));}
  notice.append(btn(hidden?'Hiện lại':'Ẩn khi trình chiếu',()=>{hidden=!hidden;if(hidden)close();scan();}));
}
function schedule(){clearTimeout(timer);timer=setTimeout(scan,180)}
api.storage.local.get('sgRecords').then(x=>{records=x.sgRecords||{};scan();new MutationObserver(m=>{if(m.some(x=>!x.target.closest?.('.sg-growth-button')&&x.target!==host))schedule()}).observe(document.body,{childList:true,subtree:true,characterData:true});setInterval(scan,15000);window.addEventListener('hashchange',schedule);api.storage.onChanged.addListener((c,a)=>{if(a==='local'&&c.sgRecords){records=c.sgRecords.newValue||{};scan()}});});
})();
