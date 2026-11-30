'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),express=require('express');const auth=require('../lib/admin-auth');
test('Student Growth access configuration requires an active Monitor admin session',async()=>{
 let active=true;const tokens=new Map([['fixture-admin',{adminId:1,createdAt:Date.now()}]]),queries=[];
 const db={query:async(sql,args)=>{queries.push({sql,args});if(sql.startsWith('SELECT id FROM admins'))return [active?[{id:1}]:[]];if(sql.startsWith('SELECT version'))return [[{version:3}]];if(sql.includes('LEFT JOIN sg_access'))return [[{id:7,email:'teacher@fe.edu.vn',full_name:'GV fixture',is_active:1}]];if(sql.includes('FROM classes'))return [[{id:11,class_code:'7A1',grade_level:7}]];throw Error('Unexpected query');}};
 const app=express();require('../lib/student-growth-admin')(app,{db,adminAuth:auth({db,adminTokens:tokens})});const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port+'/api/admin/student-growth/access';
 try{for(const token of ['','teacher-token'])assert.equal((await fetch(base,{headers:{Authorization:'Bearer '+token}})).status,401);
  const response=await fetch(base,{headers:{Authorization:'Bearer fixture-admin'}});assert.equal(response.status,200);const data=await response.json();assert.equal(data.teachers[0].email,'teacher@fe.edu.vn');assert.equal(data.teachers[0].version,0);
  const invalid=await fetch(base,{method:'POST',headers:{Authorization:'Bearer fixture-admin','Content-Type':'application/json'},body:JSON.stringify({teacherId:7,version:0,homeroomIds:[11],subjectIds:[],leadGrades:[99]})});assert.equal(invalid.status,400);
  active=false;assert.equal((await fetch(base,{headers:{Authorization:'Bearer fixture-admin'}})).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('integrated teacher save validates web role and uses one transaction for identity and grants',async()=>{
 const saved=[],store={ready:async()=>true,transaction:async fn=>fn({saveAccess:async(data,id)=>{saved.push({data,id});return{version:data.version+1};}})};
 const app=express(),admin=(req,res,next)=>{if(req.headers.authorization!=='Bearer admin-fixture')return res.status(401).json({error:'login'});req.adminId=1;next();};
 const service=require('../lib/student-growth-admin')(app,{providedStore:store,adminAuth:admin});app.use(express.json());app.post('/api/admin/teachers/:id/update',admin,service.updateTeacher);
 const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port;
 const body={email:'teacher@fe.edu.vn',full_name:'Giáo viên sửa',student_growth:{version:0,homeroomIds:[11],subjectIds:[12],leadGrades:[],webEnabled:true}};
 const send=(data,auth=true)=>fetch(base+'/api/admin/teachers/7/update',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer admin-fixture'}:{})},body:JSON.stringify(data)});
 try{assert.equal((await send(body,false)).status,401);const result=await send(body);assert.equal(result.status,200);assert.equal((await result.json()).version,1);assert.equal(saved.length,1);assert.equal(saved[0].data.account.name,'Giáo viên sửa');assert.equal(saved[0].data.webEnabled,true);assert.equal(saved[0].id,1);
  assert.equal((await send({...body,student_growth:{...body.student_growth,homeroomIds:[]}})).status,400);assert.equal(saved.length,1);
  assert.equal((await send({...body,student_growth:{...body.student_growth,homeroomIds:[],leadGrades:[6,7,8,9]}})).status,200);assert.equal(saved.length,2);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
