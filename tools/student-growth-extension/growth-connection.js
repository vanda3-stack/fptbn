(()=>{
 'use strict';
 async function send(message){const r=await chrome.runtime.sendMessage(message);if(!r?.ok){const e=new Error(r?.error||'Chưa liên lạc được với tiện ích.');e.status=r?.status;throw e;}return r.result;}
 const dataSlot=({cls,subject,date,slot,start,end,room,students,campus})=>({cls,subject,date,slot,start,end,room,students,campus});
 const element=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
 globalThis.SGGrowthConnection={
  status:()=>send({type:'SG_STATUS'}),students:cls=>send({type:'SG_STUDENTS',cls}),
  sync:slots=>send({type:'SG_SYNC',requestId:crypto.randomUUID(),slots:slots.map(dataSlot)}),
  observe:(slot,studentId,rating,note,requestId)=>send({type:'SG_OBSERVE',slot:dataSlot(slot),studentId,rating,note,requestId}),
  async render(container,slot){
   const state=await this.status();if(!state.configured)return false;
   const section=element('section'),heading=element('h3','Học sinh cần chú ý'),status=element('p','Đang tải danh sách từ GVCN…'),list=element('div');section.append(heading,status,list);container.append(section);
   const entries=new Map();let timer,stopped=false;
   const stop=()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
   const visible=()=>{if(!document.hidden){clearTimeout(timer);void refresh();}};
   let loading=false;
   const refresh=async()=>{
    if(stopped||!container.isConnected||!section.isConnected){stop();return;}if(loading)return;loading=true;
    try{
     const {students}=await this.students(slot.cls);if(!section.isConnected){stop();return;}
     const ids=new Set(students.map(s=>s.id));for(const [id,item]of entries)if(!ids.has(id)){item.root.remove();entries.delete(id);}
     for(const pupil of students){
      let item=entries.get(pupil.id);
      if(!item){
       const root=element('div');root.className='item';const name=element('strong'),concern=element('p'),goal=element('p'),rating=element('select'),note=element('textarea'),save=element('button','Lưu ghi nhận'),result=element('p');
       rating.setAttribute('aria-label',`Đánh giá ${pupil.ho_ten}`);for(const [v,text]of [['9','Chưa quan sát'],['2','Tiến bộ rõ'],['1','Tiến bộ nhẹ'],['0','Chưa thay đổi'],['-1','Cần hỗ trợ thêm']]){const o=element('option',text);o.value=v;rating.append(o);}
       note.rows=2;note.maxLength=1000;note.placeholder='Minh chứng hoặc nhận xét trong tiết';note.setAttribute('aria-label',`Nhận xét ${pupil.ho_ten}`);save.type='button';let requestId=crypto.randomUUID(),signature;
       save.onclick=async e=>{e.preventDefault();e.stopPropagation();const next=JSON.stringify([rating.value,note.value]);if(next!==signature){signature=next;requestId=crypto.randomUUID();}save.disabled=true;result.textContent='Đang lưu…';try{await this.observe(slot,pupil.id,rating.value,note.value,requestId);result.textContent='Đã lưu. GVCN và khối trưởng được phân quyền có thể xem ghi nhận này.';requestId=crypto.randomUUID();}catch(error){result.textContent=error.message+' Chưa xác nhận lưu thành công.';}finally{save.disabled=false;}};
       root.append(name,concern,goal,rating,note,save,result);list.append(root);item={root,name,concern,goal};entries.set(pupil.id,item);
      }
      item.name.textContent=pupil.ho_ten;item.concern.textContent=pupil.noi_dung||'Chưa có nội dung cần chú ý';item.goal.textContent='Mục tiêu: '+(pupil.muc_tieu||'Chưa thiết lập');
     }
     status.textContent=students.length?`${students.length} học sinh · Tự cập nhật danh sách khoảng 20 giây khi phiếu đang mở.`:'Chưa có học sinh đang theo dõi trong lớp này.';
    }catch(e){status.textContent=e.message;if([401,403].includes(e.status)){list.replaceChildren();entries.clear();}}
    finally{loading=false;if(!stopped&&section.isConnected)timer=setTimeout(refresh,20000);else stop();}
   };
   document.addEventListener('visibilitychange',visible);await refresh();return true;
  }
 };
})();
