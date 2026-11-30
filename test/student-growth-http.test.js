'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const express=require('express');const mount=require('../lib/student-growth');
test('mounted page/API stay under /student-growth, with no collision with Monitor API',async()=>{
  const app=express();mount(app,{env:{SG_PUBLIC_ORIGIN:'http://127.0.0.1'}});app.use(express.json());app.get('/api/status',(req,res)=>res.json({status:'monitor'}));
  const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port;
  try{
    for(const p of ['/student-growth','/student-growth/']){const r=await fetch(base+p);assert.equal(r.status,200);assert.match(await r.text(),/Nhìn thấy từng bước tiến/);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);}
    const health=await fetch(base+'/student-growth/api/health');assert.equal(health.status,200);assert.equal((await health.json()).configured,false);
    assert.equal((await fetch(base+'/student-growth/api/students')).status,503);assert.equal((await fetch(base+'/student-growth/app.js')).status,200);
    assert.equal((await (await fetch(base+'/api/status')).json()).status,'monitor');
    const cors=await fetch(base+'/student-growth/api/session',{method:'OPTIONS',headers:{Origin:'https://attacker.test','Access-Control-Request-Headers':'Authorization'}});assert.equal(cors.status,403);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
test('mounted authenticated writes consume JSON once and preflight permits only configured extension',async()=>{
  const token='admin-fixture-'.repeat(5),origin='chrome-extension://approved-fixture';
  const app=express(),store={tables:{HocSinh:[],GiaoVien:[],TietHoc:[],DanhGia:[]},async rows(tab){return structuredClone(this.tables[tab]);},async roster(){return[{monitor_student_id:101,monitor_class_id:11,ma_hs:'TEST-HTTP',ho_ten:'HS HTTP',lop:'7A1'}];},async append(tab,rows){this.tables[tab].push(...structuredClone(rows));}};
  mount(app,{env:{SG_PUBLIC_ORIGIN:'https://fptbnmonitor.online',SG_ADMIN_TOKEN:token,SG_EXTENSION_ORIGINS:origin},store});app.use(express.json());
  const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port+'/student-growth/api';
  try{
    const preflight=await fetch(base+'/students',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Headers':'Authorization, Content-Type'}});assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
    const body={monitor_student_id:101,monitor_class_id:11,ma_hs:'TEST-HTTP',ho_ten:'HS HTTP',lop:'7A1',noi_dung:'Minh họa',muc_tieu:'Hoàn thành',uu_tien:'Thông thường',trang_thai:'Đang theo dõi',requestId:crypto.randomUUID()};
    const r=await fetch(base+'/students',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:'https://fptbnmonitor.online'},body:JSON.stringify(body)});assert.equal(r.status,200);assert.equal((await r.json()).student.ma_hs,'TEST-HTTP');assert.equal(store.tables.HocSinh.length,1);
    const list=await fetch(base+'/students',{headers:{Authorization:'Bearer '+token}});assert.equal((await list.json()).students.length,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
