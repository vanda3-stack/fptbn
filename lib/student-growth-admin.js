'use strict';
const express=require('express');
module.exports=function mount(app,{db,adminAuth}){
  const store=import('./student-growth/database.mjs').then(({MySqlStore})=>new MySqlStore(db));
  const router=express.Router();router.use(adminAuth,express.json({limit:'64kb'}));
  const handle=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{
    const source=await store;if(!await source.ready())return res.status(503).json({error:'Chạy cập nhật database Student Growth trước khi phân quyền.'});await fn(req,res,source);
  }catch{res.status(503).json({error:'Chưa đọc/lưu được phân quyền Student Growth. Hãy thử lại.'});}};
  router.get('/access',handle(async(req,res,source)=>res.json({teachers:await source.accessList(),classes:await source.classes()})));
  router.post('/access',handle(async(req,res,source)=>{
    const b=req.body||{},ids=value=>Array.isArray(value)&&value.length<=300&&value.every(x=>Number.isSafeInteger(x)&&x>0);
    if(!Number.isSafeInteger(b.teacherId)||b.teacherId<=0||!Number.isSafeInteger(b.version)||b.version<0||!ids(b.homeroomIds)||!ids(b.subjectIds)||!ids(b.leadGrades)||b.leadGrades.some(g=>g<6||g>12))return res.status(400).json({error:'Phân quyền không hợp lệ. Chọn giáo viên, lớp và khối trong danh sách.'});
    const data={teacherId:b.teacherId,version:b.version,homeroomIds:[...new Set(b.homeroomIds)],subjectIds:[...new Set(b.subjectIds)],leadGrades:[...new Set(b.leadGrades)]};
    const result=await source.transaction(tx=>tx.saveAccess(data,req.adminId));
    if(result.error)return res.status(result.error==='version'?409:400).json({error:result.error==='version'?'Phân quyền vừa thay đổi. Tải lại trước khi lưu.':'Giáo viên/lớp không còn hoạt động hoặc không thuộc năm học hiện tại.'});res.json({success:true,version:result.version});
  }));
  app.use('/api/admin/student-growth',router);
};
