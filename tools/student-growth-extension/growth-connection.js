(() => {
  'use strict';
  async function send(message) {
    const response=await chrome.runtime.sendMessage(message);
    if(!response?.ok)throw new Error(response?.error||'Chưa liên lạc được với tiện ích.');
    return response.result;
  }
  const dataSlot=({cls,subject,date,slot,start,end,room,students,campus})=>({cls,subject,date,slot,start,end,room,students,campus});
  globalThis.SGGrowthConnection={
    status:()=>send({type:'SG_STATUS'}),
    students:()=>send({type:'SG_STUDENTS'}),
    sync:slots=>send({type:'SG_SYNC',requestId:crypto.randomUUID(),slots:slots.map(dataSlot)}),
    observe:(slot,studentId,rating,note,requestId)=>send({type:'SG_OBSERVE',slot:dataSlot(slot),studentId,rating,note,requestId}),
    async render(container,slot) {
      const element=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
      const status=await this.status();if(!status.configured)return false;
      const section=element('div');container.append(section);section.append(element('p','Đang tải học sinh cần quan tâm…'));
      try{
        const {students}=await this.students();if(!container.isConnected)return true;
        section.replaceChildren(element('h3','Học sinh cần quan tâm'));
        const pupils=students.filter(s=>s.lop===slot.cls);
        if(!pupils.length)section.append(element('p','Không có học sinh đang theo dõi trong lớp được cấp quyền.'));
        for(const pupil of pupils){
          const item=element('div');item.className='item';item.append(element('strong',pupil.ho_ten),element('p',pupil.noi_dung||'Chưa có nội dung cần quan tâm'),element('p',`Mục tiêu: ${pupil.muc_tieu||'Chưa thiết lập'}`));
          const rating=element('select');rating.setAttribute('aria-label',`Đánh giá ${pupil.ho_ten}`);
          for(const [value,text]of [['9','Chưa quan sát'],['2','Tiến bộ rõ'],['1','Tiến bộ nhẹ'],['0','Chưa thay đổi'],['-1','Cần hỗ trợ thêm']]){const option=element('option',text);option.value=value;rating.append(option);}
          const note=element('textarea');note.placeholder='Nhận xét trong tiết học';note.maxLength=1000;note.rows=2;note.setAttribute('aria-label',`Nhận xét ${pupil.ho_ten}`);
          const save=element('button','Lưu ghi nhận vào database VPS'),result=element('p');save.type='button';
          let requestId=crypto.randomUUID(),signature;
          save.onclick=async event=>{event.preventDefault();event.stopPropagation();const next=JSON.stringify([rating.value,note.value]);if(signature!==next){signature=next;requestId=crypto.randomUUID();}save.disabled=true;result.textContent='Đang lưu…';try{await this.observe(slot,pupil.id,rating.value,note.value,requestId);result.textContent='Đã lưu trên máy chủ trong database VPS.';requestId=crypto.randomUUID();}catch(e){result.textContent=`${e.message} Chưa xác nhận lưu thành công.`;}finally{save.disabled=false;}};
          item.append(rating,note,save,result);section.append(item);
        }
      }catch(e){section.replaceChildren(element('p',e.message));}
      return true;
    }
  };
})();
