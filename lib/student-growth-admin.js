'use strict';
const express=require('express');
class InputError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(condition,status,message)=>{if(!condition)throw new InputError(status,message);};
function accessData(b,teacherId){
 const ids=v=>Array.isArray(v)&&v.length<=300&&v.every(x=>Number.isSafeInteger(x)&&x>0);
 fail(Number.isSafeInteger(teacherId)&&teacherId>0&&Number.isSafeInteger(b.version)&&b.version>=0&&ids(b.homeroomIds)&&ids(b.subjectIds)&&ids(b.leadGrades)&&b.leadGrades.every(g=>g>=6&&g<=9)&&(b.webEnabled===undefined||typeof b.webEnabled==='boolean'),400,'Chọn đúng giáo viên, lớp và quyền Student Growth trong biểu mẫu.');
 const data={teacherId,version:b.version,homeroomIds:[...new Set(b.homeroomIds)],subjectIds:[...new Set(b.subjectIds)],leadGrades:[...new Set(b.leadGrades)]};
 data.webEnabled=b.webEnabled===undefined?(data.homeroomIds.length>0||data.leadGrades.length>0):b.webEnabled;
 fail(!data.webEnabled||data.homeroomIds.length||data.leadGrades.length,400,'Quyền vào website chỉ cấp cho GVCN hoặc khối trưởng THCS.');return data;
}
module.exports=function mount(app,{db,adminAuth,providedStore}){
 const store=providedStore?Promise.resolve(providedStore):import('./student-growth/database.mjs').then(({MySqlStore})=>new MySqlStore(db));
 const handle=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{
  fail(req.adminId,401,'Phiên quản trị hết hạn. Đăng nhập lại trang Admin.');
  const source=await store;fail(await source.ready(),503,'Database Student Growth cần cập nhật. Chạy lệnh khởi tạo của bản mới rồi tải lại.');await fn(req,res,source);
 }catch(e){
  const known=e instanceof InputError,duplicate=e.code==='ER_DUP_ENTRY';
  const codes={ER_NO_SUCH_TABLE:'SCHEMA_MISSING',ER_BAD_FIELD_ERROR:'SCHEMA_OUTDATED',ER_TABLEACCESS_DENIED_ERROR:'DATABASE_PERMISSION',ER_LOCK_WAIT_TIMEOUT:'DATABASE_BUSY',ER_LOCK_DEADLOCK:'DATABASE_BUSY'};
  const code=known?'VALIDATION':duplicate?'DUPLICATE_ACCOUNT':codes[e.code]||'DATABASE_SAVE_FAILED';
  const message=known?e.message:duplicate?'Email hoặc tài khoản đã tồn tại. Tải lại danh sách trước khi lưu.':`Chưa xác nhận lưu thành công (${code}). Tải lại phân quyền trước khi thử lại.`;
  res.status(known?e.status:duplicate?409:503).json({success:false,error:message,message,code});
 }};
 async function save(source,data,adminId){
  const result=await source.transaction(tx=>tx.saveAccess(data,adminId));
  const errors={version:[409,'Phân quyền vừa thay đổi. Tải lại phân quyền trước khi lưu.'],teacher:[400,'Giáo viên không còn hoạt động hoặc email FE không hợp lệ.'],class:[400,'Có lớp không còn hoạt động trong năm học hiện tại. Tải lại danh sách lớp.'],email:[409,'Email đã được sử dụng bởi giáo viên khác.'],web_role:[400,'Quyền website chỉ dành cho GVCN hoặc khối trưởng THCS.']};
  if(result.error){const [status,message]=errors[result.error]||[400,'Không thể lưu phân quyền.'];throw new InputError(status,message);}return result;
 }
 const router=express.Router();router.use(adminAuth,express.json({limit:'64kb'}));
 router.get('/access',handle(async(req,res,source)=>res.json({success:true,teachers:await source.accessList(),classes:await source.classes()})));
 router.post('/access',handle(async(req,res,source)=>{const b=req.body||{};const result=await save(source,accessData(b,b.teacherId),req.adminId);res.json({success:true,version:result.version});}));
 app.use('/api/admin/student-growth',router);
 const updateTeacher=handle(async(req,res,source)=>{
  const b=req.body||{},data=accessData(b.student_growth||{},Number(req.params.id));
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'',name=typeof b.full_name==='string'?b.full_name.trim():'';
  fail(/^[^\s@]+@fe\.edu\.vn$/i.test(email)&&email.length<=200&&name.length>0&&name.length<=255,400,'Nhập email @fe.edu.vn và họ tên giáo viên hợp lệ.');
  data.account={email,name};const result=await save(source,data,req.adminId);
  res.json({success:true,message:'Đã lưu tài khoản và phân quyền Student Growth.',version:result.version});
 });
 return {updateTeacher};
};
