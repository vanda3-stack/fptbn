'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),express=require('express');const auth=require('../lib/admin-auth');
test('Student Growth access configuration requires an active Monitor admin session',async()=>{
 let active=true;const tokens=new Map([['fixture-admin',{adminId:1,createdAt:Date.now()}]]),queries=[];
 const db={query:async(sql,args)=>{queries.push({sql,args});if(sql.startsWith('SELECT id FROM admins'))return [active?[{id:1}]:[]];if(sql.startsWith('SELECT version'))return [[{version:2}]];if(sql.includes('LEFT JOIN sg_access'))return [[{id:7,email:'teacher@fe.edu.vn',full_name:'GV fixture',is_active:1}]];if(sql.includes('FROM classes'))return [[{id:11,class_code:'7A1',grade_level:7}]];throw Error('Unexpected query');}};
 const app=express();require('../lib/student-growth-admin')(app,{db,adminAuth:auth({db,adminTokens:tokens})});const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port+'/api/admin/student-growth/access';
 try{for(const token of ['','teacher-token'])assert.equal((await fetch(base,{headers:{Authorization:'Bearer '+token}})).status,401);
  const response=await fetch(base,{headers:{Authorization:'Bearer fixture-admin'}});assert.equal(response.status,200);const data=await response.json();assert.equal(data.teachers[0].email,'teacher@fe.edu.vn');assert.equal(data.teachers[0].version,0);
  const invalid=await fetch(base,{method:'POST',headers:{Authorization:'Bearer fixture-admin','Content-Type':'application/json'},body:JSON.stringify({teacherId:7,version:0,homeroomIds:[11],subjectIds:[],leadGrades:[99]})});assert.equal(invalid.status,400);
  active=false;assert.equal((await fetch(base,{headers:{Authorization:'Bearer fixture-admin'}})).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
