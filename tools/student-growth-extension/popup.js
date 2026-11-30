'use strict';
const api=globalThis.browser||chrome,status=document.getElementById('status'),connection=document.getElementById('connection');
async function read(){return (await api.storage.local.get('sgRecords')).sgRecords||{};}
async function refresh(){status.textContent=Object.keys(await read()).length+' phiếu demo đã lưu cục bộ.';}
async function send(message){const response=await chrome.runtime.sendMessage(message);if(!response?.ok)throw new Error(response?.error||'Chưa liên lạc được với tiện ích.');return response.result;}
async function connectionStatus(){try{const result=await send({type:'SG_STATUS'});connection.textContent=result.configured?`Đã kết nối: ${result.origin}`:'Chưa kết nối máy chủ. Vẫn có thể xem các tiết trên FSP.';document.getElementById('disconnect').hidden=!result.configured;document.getElementById('connectForm').hidden=result.configured;}catch(e){connection.textContent=e.message;}}
document.getElementById('connectForm').onsubmit=async event=>{
  event.preventDefault();const button=event.target.querySelector('button');
  try{
    const address=SGServerAddress.normalize(document.getElementById('origin').value.trim());
    const granted=await chrome.permissions.request({origins:[`${address.origin}/*`]});if(!granted)throw new Error('Chưa cấp quyền kết nối máy chủ này.');
    button.disabled=true;const result=await send({type:'SG_FE_LOGIN',origin:address.baseUrl,email:document.getElementById('email').value.trim(),password:document.getElementById('password').value});document.getElementById('password').value='';await connectionStatus();connection.textContent=`Đã kết nối cho ${result.email}. Lớp được phép: ${result.classes.join(', ')}. Tải lại trang FSP để dùng.`;
  }catch(e){connection.textContent=e.message;}finally{button.disabled=false;}
};
document.getElementById('disconnect').onclick=async()=>{try{await send({type:'SG_DISCONNECT'});await connectionStatus();}catch(e){connection.textContent=e.message;}};
document.getElementById('export').onclick=async()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(await read(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='student-growth-demo.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
document.getElementById('clear').onclick=async()=>{if(confirm('Xóa toàn bộ phiếu demo trên trình duyệt này?')){await api.storage.local.remove('sgRecords');await refresh();}};
document.getElementById('extensionId').textContent=`Mã tiện ích: ${chrome.runtime.id}`;
refresh();connectionStatus();
