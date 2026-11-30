'use strict';
importScripts('server-address.js');
const CONFIG_KEY='sgServerConfig';
async function readConfig(){return (await chrome.storage.local.get(CONFIG_KEY))[CONFIG_KEY]||null;}
async function remote(config,path,body,anonymous=false){
  if(!config?.origin||(!anonymous&&!config?.token))throw new Error('Chưa kết nối máy chủ. Mở biểu tượng tiện ích để thiết lập.');
  if(!await chrome.permissions.contains({origins:[`${config.origin}/*`]}))throw new Error('Chưa cấp quyền truy cập máy chủ. Mở tiện ích và kết nối lại.');
  const response=await fetch(`${SGServerAddress.normalize(config.baseUrl||config.origin).baseUrl}/api/${path}`,{method:body?'POST':'GET',headers:{...(!anonymous?{Authorization:`Bearer ${config.token}`}:{ }),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
  let result;try{result=await response.json();}catch{throw new Error('Máy chủ chưa sẵn sàng hoặc yêu cầu đăng nhập riêng.');}
  if(!response.ok){const e=new Error(result.error||'Không thể kết nối máy chủ.');e.status=response.status;throw e;}return result;
}
function cleanSlots(slots){if(!Array.isArray(slots)||slots.length>200)throw new Error('Danh sách tiết không hợp lệ.');return slots.map(({cls,subject,date,slot,start,end,room,students,campus})=>({cls,subject,date,slot,start,end,room,students,campus}));}
async function handle(message,sender){
  if(sender.id!==chrome.runtime.id)throw new Error('Nguồn yêu cầu không hợp lệ.');
  const popup=sender.url===chrome.runtime.getURL('popup.html');
  const fsp=sender.tab&&sender.url?.startsWith('https://fsp.fpt.edu.vn/');
  if(!popup&&!fsp)throw new Error('Chỉ dùng trong tiện ích hoặc trên FSP.');
  if(message.type==='SG_FE_LOGIN'){
    if(!popup)throw new Error('Mở biểu tượng tiện ích để đăng nhập.');
    const address=SGServerAddress.normalize(message.origin);
    if(address.origin!=='https://fptbnmonitor.online')throw new Error('Đăng nhập FE chỉ gửi đến https://fptbnmonitor.online.');
    if(typeof message.email!=='string'||!/^\S+@fe\.edu\.vn$/i.test(message.email.trim())||typeof message.password!=='string'||message.password.length>1000)throw new Error('Nhập email FE và mật khẩu Monitor.');
    const result=await remote(address,'auth/login',{email:message.email.trim(),password:message.password,client:'extension'},true);
    await chrome.storage.local.set({[CONFIG_KEY]:{...address,token:result.token}});
    return {configured:true,origin:address.baseUrl,email:result.email,classes:result.classes};
  }
  if(message.type==='SG_CONFIGURE'){
    if(!popup)throw new Error('Mở biểu tượng tiện ích để thiết lập.');
    const address=SGServerAddress.normalize(message.origin);
    if(typeof message.token!=='string'||message.token.length<32||message.token.length>256)throw new Error('Mã kết nối không hợp lệ.');
    const config={...address,token:message.token};const user=await remote(config,'session');
    if(user.role!=='teacher')throw new Error('Hãy dùng mã giáo viên, không dùng mã quản trị.');
    await chrome.storage.local.set({[CONFIG_KEY]:config});return {configured:true,origin:config.baseUrl,classes:user.classes,email:user.email};
  }
  if(message.type==='SG_DISCONNECT'){if(!popup)throw new Error('Mở tiện ích để ngắt kết nối.');const saved=await readConfig();try{if(saved)await remote(saved,'auth/logout',{});}catch{}await chrome.storage.local.remove(CONFIG_KEY);return {configured:false};}
  const config=await readConfig();
  if(message.type==='SG_STATUS')return {configured:!!config,origin:config?SGServerAddress.normalize(config.baseUrl||config.origin).baseUrl:''};
  if(message.type==='SG_STUDENTS'){if(typeof message.cls!=='string'||message.cls.length>100)throw new Error('Thiếu lớp cần đánh giá.');return remote(config,'extension/students?class='+encodeURIComponent(message.cls));}
  if(message.type==='SG_SYNC'){const slots=cleanSlots(message.slots),session=await remote(config,'session'),allowed=slots.filter(s=>session.classes.includes(s.cls));if(!allowed.length)throw new Error('Admin chưa phân lớp giảng dạy trong những tiết này.');const result=await remote(config,'schedules',{requestId:message.requestId,slots:allowed});return {...result,skipped:slots.length-allowed.length};}
  if(message.type==='SG_OBSERVE'){
    const [slot]=cleanSlots([message.slot]);await remote(config,'schedules',{requestId:message.requestId,slots:[slot]});
    const {schedules}=await remote(config,'schedules?own=1');const match=schedules.find(s=>s.lop===slot.cls&&s.mon===slot.subject&&s.ngay===slot.date&&String(s.tiet)===String(slot.slot)&&s.co_so===(slot.campus||''));
    if(!match)throw new Error('Chưa xác nhận được tiết học trên máy chủ.');
    return remote(config,'observations',{requestId:message.requestId,hoc_sinh_id:message.studentId,tiet_id:match.id,muc_do:message.rating,nhan_xet:message.note});
  }
  throw new Error('Chức năng không hợp lệ.');
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!message||!['SG_FE_LOGIN','SG_CONFIGURE','SG_DISCONNECT','SG_STATUS','SG_STUDENTS','SG_SYNC','SG_OBSERVE'].includes(message.type))return;
  handle(message,sender).then(result=>respond({ok:true,result}),error=>respond({ok:false,error:error.message,status:error.status}));return true;
});
