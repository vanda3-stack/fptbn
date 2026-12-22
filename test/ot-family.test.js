'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),express=require('express'),{Server}=require('socket.io');
const {io:client}=require(require('node:path').join(require.resolve('socket.io'), '../../client-dist/socket.io.js'));
function event(socket,name,predicate=()=>true){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.off(name,done);reject(Error('Timeout: '+name))},2000);function done(data){if(!predicate(data))return;socket.off(name,done);clearTimeout(timer);resolve(data)}socket.on(name,done)})}
const pause=()=>new Promise(r=>setTimeout(r,60));
test('family API and signaling bind parents to their child and revoke ended shares',async()=>{
 const app=express(),server=http.createServer(app),io=new Server(server);app.use(express.json());
 const children={FBN001:{id:1,student_code:'FBN001',full_name:'HS A',class_code:'9A3'},FBN002:{id:2,student_code:'FBN002',full_name:'HS B',class_code:'9A2'}};
 const db={query:async()=>[Object.values(children)]};
 const lookup=async code=>{if(!children[code])throw Object.assign(Error('Mã HS không hợp lệ'),{status:403});return children[code]};
 const mounted=require('../lib/ot-family')(app,{db,io,lookup,authenticateStudent:t=>lookup(t)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,sockets=[];
 const post=async(path,body,token)=>{const r=await fetch(url+'/api/ot/parent/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(token||'')},body:JSON.stringify(body)});return {status:r.status,body:await r.json()}};
 async function connect(role,token){const s=client(url+'/ot-family',{auth:{role,token},transports:['websocket'],autoConnect:false,reconnection:false});sockets.push(s);const ready=event(s,'ready');s.connect();await ready;return s}
 try{
  assert.equal((await post('login',{username:'FBN001PH'})).status,400);
  assert.equal((await post('login',{username:'ah9A2'})).status,401);
  const a=await post('login',{username:'aH9a3'}),b=await post('login',{username:'bh9A2'});assert.equal(a.status,200);assert.equal(b.status,200);
  const invalid=client(url+'/ot-family',{auth:{role:'parent',token:'invalid'},transports:['websocket'],autoConnect:false,reconnection:false});sockets.push(invalid);const denied=event(invalid,'connect_error');invalid.connect();assert.match((await denied).message,/hết hạn/);
  const sa=await connect('student','FBN001'),sb=await connect('student','FBN002'),pa=await connect('parent',a.body.token),pb=await connect('parent',b.body.token);
  const states=[];pa.on('status',s=>states.push(s));const started=await new Promise(r=>sa.emit('start',r));await pause();assert.equal(states.at(-1).shareId,started.shareId);
  let previewsA=0,previewsB=0;pa.on('preview',()=>previewsA++);pb.on('preview',()=>previewsB++);
  const image='data:image/jpeg;base64,YQ==';
  sa.emit('preview',{shareId:started.shareId,image});await pause();assert.equal(previewsA,0);
  let receivedA=0,receivedB=0;pa.on('signal',()=>receivedA++);pb.on('signal',()=>receivedB++);
  let offers=0,otherOffers=0;sa.on('signal',()=>offers++);sb.on('signal',()=>otherOffers++);
  pa.emit('signal',{peer:sa.id,shareId:started.shareId,kind:'offer',data:{type:'offer',sdp:'before watch'}});await pause();assert.equal(offers,0);
  const watching=event(pa,'watch');pa.emit('watch');const w=await watching;assert.equal(w.peer,sa.id);
  const needed=event(sa,'preview-needed',d=>d.count===1);pa.emit('request-preview',true);assert.equal((await needed).count,1);
  const receivedImage=event(pa,'preview');sa.emit('preview',{shareId:started.shareId,image});assert.equal((await receivedImage).image,image);await pause();assert.equal(previewsA,1);assert.equal(previewsB,0);
  sb.emit('preview',{shareId:started.shareId,image});await pause();assert.equal(previewsA,1);
  pa.emit('signal',{peer:sb.id,shareId:started.shareId,kind:'offer',data:{type:'offer',sdp:'other child'}});
  const delivered=event(sa,'signal');pa.emit('signal',{peer:sa.id,shareId:started.shareId,kind:'offer',data:{type:'offer',sdp:'correct child'}});assert.equal((await delivered).data.sdp,'correct child');await pause();assert.equal(otherOffers,0);
  const answered=event(pa,'signal');sa.emit('signal',{peer:pa.id,shareId:started.shareId,kind:'answer',data:{type:'answer',sdp:'student screen'}});assert.equal((await answered).data.sdp,'student screen');assert.equal(receivedA,1);assert.equal(receivedB,0);
  pb.emit('signal',{peer:sa.id,shareId:started.shareId,kind:'offer',data:{sdp:'attack'}});await pause();assert.equal(offers,1);
  const stoppedScreen=event(pa,'study-status',d=>d.screen?.state==='stopped');
  sa.emit('stop');const stopped=await stoppedScreen;await pause();assert.equal(states.at(-1).sharing,false);
  assert.equal(stopped.mode,'active');assert.equal(typeof stopped.screen.since,'number');
  sa.emit('signal',{peer:pa.id,shareId:started.shareId,kind:'answer',data:{sdp:'old'}});await pause();assert.equal(receivedA,1);
  const again=await new Promise(r=>sa.emit('start',r));assert.notEqual(again.shareId,started.shareId);
  const sa2=await connect('student','FBN001');await pause();assert.equal(states.at(-1).shareId,again.shareId);
  const replaced=event(sa,'share-replaced'),newShare=await new Promise(r=>sa2.emit('start',r));await replaced;await pause();assert.equal(states.at(-1).shareId,newShare.shareId);
  sa.disconnect();await pause();assert.equal(states.at(-1).sharing,true);
  const activeWatch=event(pa,'watch');pa.emit('watch');await activeWatch;pa.emit('request-preview',true);await pause();
  sa2.emit('preview',{shareId:again.shareId,image});await pause();assert.equal(previewsA,1);
  const newImage=event(pa,'preview');sa2.emit('preview',{shareId:newShare.shareId,image});await newImage;assert.equal(previewsA,2);
  const left=event(sa2,'peer-left');pa.emit('unwatch');await left;
  const disconnected=event(pa,'disconnect');await post('logout',{},a.body.token);await disconnected;
  const secondStates=[];pb.on('status',s=>secondStates.push(s));await new Promise(r=>sb.emit('start',r));await pause();sb.disconnect();await pause();assert.equal(secondStates.at(-1).sharing,false);
 }finally{for(const s of sockets)s.disconnect();mounted.close();await new Promise(r=>io.close(r));server.close()}
});

test('teacher presence revokes active parent viewing and denies signaling and previews until the class is free', async () => {
 const app=express(),server=http.createServer(app),io=new Server(server);app.use(express.json());
 const child={id:1,student_code:'FBN12345',full_name:'HS',class_code:'9A3'};
 let teacherPresent=false;
 const mounted=require('../lib/ot-family')(app,{io,db:{query:async()=>[[child]]},lookup:async code=>{assert.equal(code,child.student_code);return child},authenticateStudent:async()=>child,isParentViewingBlocked:()=>teacherPresent});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,sockets=[];
 async function connect(role,token){const s=client(url+'/ot-family',{auth:{role,token},transports:['websocket'],autoConnect:false,reconnection:false});sockets.push(s);const ready=event(s,'ready');s.connect();await ready;return s}
 try{
  const response=await fetch(url+'/api/ot/parent/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'hs9a3'})});
  const login=await response.json(),student=await connect('student','student'),parent=await connect('parent',login.token);
  const started=await new Promise(r=>student.emit('start',r));
  const watching=event(parent,'watch');parent.emit('watch');await watching;
  let offers=0,images=0,watches=0;student.on('signal',()=>offers++);parent.on('preview',()=>images++);parent.on('watch',()=>watches++);
  const denied=event(parent,'status',d=>d.blocked===true),closePeer=event(student,'parent-access',d=>d.blocked===true);
  teacherPresent=true;mounted.refreshAccess();
  const state=await denied;await closePeer;assert.equal(state.sharing,false);assert.equal(state.shareId,null);assert.match(state.message,/đang học trên lớp/);
  parent.emit('watch');parent.emit('request-preview',true);
  parent.emit('signal',{peer:student.id,shareId:started.shareId,kind:'offer',data:{sdp:'blocked'}});
  student.emit('preview',{shareId:started.shareId,image:'data:image/jpeg;base64,YQ=='});
  await pause();assert.equal(offers,0);assert.equal(images,0);assert.equal(watches,0);
  const resumed=event(parent,'status',d=>d.blocked===false&&d.sharing===true);
  teacherPresent=false;mounted.refreshAccess();await resumed;
  // Old viewing authorization was cleared even though the original capture remains available.
  parent.emit('signal',{peer:student.id,shareId:started.shareId,kind:'offer',data:{sdp:'not reauthorized'}});await pause();assert.equal(offers,0);
  const watchingAgain=event(parent,'watch');parent.emit('watch');await watchingAgain;
  const offered=event(student,'signal');parent.emit('signal',{peer:student.id,shareId:started.shareId,kind:'offer',data:{sdp:'resumed'}});assert.equal((await offered).data.sdp,'resumed');
 }finally{for(const s of sockets)s.disconnect();mounted.close();await new Promise(r=>io.close(r));server.close()}
});

test('every child including 20310 has two viewer slots; rejecting a third does not evict viewers and logout frees a slot', async () => {
 const app=express(),server=http.createServer(app),io=new Server(server);app.use(express.json());
 const lookup=async code=>({id:code==='FBN20310'?1:2,student_code:code,full_name:code==='FBN20310'?'Demo':'HS',class_code:'9A3'});
 const mounted=require('../lib/ot-family')(app,{io,db:{query:async()=>[[await lookup('FBN20310'),await lookup('FBN12345')]]},lookup,authenticateStudent:lookup,attentionHistory:()=>require('../lib/family-attention-history')()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port,sockets=[];
 const login=async username=>{const r=await fetch(url+'/api/ot/parent/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username})});assert.equal(r.status,200);return (await r.json()).token};
 const open=token=>{const s=client(url+'/ot-family',{auth:{role:'parent',token},transports:['websocket'],autoConnect:false,reconnection:false});sockets.push(s);return s};
 try{
  for(const code of ['FBN20310','FBN12345']) {
   const tokens=[],active=[];
   for(let i=0;i<3;i++) {
    const token=await login(code==='FBN20310'?'demo9A3':'hs9A3'),s=open(token);tokens.push(token);
    const result=event(s,i<2?'ready':'family-error');s.connect();const message=await result;
    if(i===2)assert.match(message,/hai thiết bị/);else active.push(s);
   }
   await pause();assert(active.every(s=>s.connected));
   const disconnected=event(active[0],'disconnect');
   await fetch(url+'/api/ot/parent/logout',{method:'POST',headers:{Authorization:'Bearer '+tokens[0]}});await disconnected;
   const replacement=open(tokens[2]),ready=event(replacement,'ready');replacement.connect();await ready;
   assert(active[1].connected);assert(replacement.connected);
  }
 }finally{for(const s of sockets)s.disconnect();mounted.close();await new Promise(r=>io.close(r));server.close()}
});

test('Vietnamese parent usernames use current class, disambiguate names and reject stale matches', async t => {
 const app=express(), server=http.createServer(app), io=new Server(server);
 app.use(express.json());
 const first={id:1,student_code:'FBN00001',full_name:'Đỗ Anh Văn',class_code:'9A3'};
 const second={...first,id:2,student_code:'FBN00002',full_name:'Đinh An Văn'};
 const rows=[first,{...second,class_code:'9A4'}];
 const db={query:async(sql,args)=>{
  assert.match(sql,/sy.is_current=1/);assert.match(sql,/c.is_active=1/);assert.match(sql,/s.is_active=1/);
  return [rows.filter(row=>args[0].endsWith(row.class_code.toLowerCase()))];
 }};
 let stale=false;
 const lookup=async code=>stale?{...first,class_code:'9A4'}:rows.find(row=>row.student_code===code);
 const family=require('../lib/ot-family')(app,{db,io,lookup,attentionHistory:()=>require('../lib/family-attention-history')()});
 t.after(()=>{family.close();io.close();server.close()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 async function login(username){
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/ot/parent/login',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username})});
  const body=await res.json();
  if(!res.ok){assert.equal(body.token,undefined);assert.equal(body.student,undefined)}
  return {status:res.status,body};
 }
 assert.equal((await login(' Văn ĐA 9a3 ')).body.student.full_name,first.full_name);
 assert.equal((await login('vanda9A4')).body.student.full_name,second.full_name);
 assert.equal((await login('FBN00001PH')).status,400);
 assert.equal((await login('vanda9A5')).status,401);
 stale=true;assert.equal((await login('vanda9A3')).status,401);stale=false;
 rows[1]=second;
 assert.equal((await login('vanda9A3')).status,409);
 assert.equal((await login('vanda9A3-00003')).status,401);
 assert.equal((await login('vanda9A3-00002')).body.student.full_name,second.full_name);
 for(let i=0;i<10;i++)assert.equal((await login('invalid9A1')).status,401);
 assert.equal((await login('INVALID9a1')).status,429);
 assert.equal((await login('vanda9a3-00001')).body.student.full_name,first.full_name);
});

test('in-class family viewing is per capture, per verified account, and never overrides an exam', async t=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const source=fs.readFileSync('server.js','utf8');
 const start=source.indexOf('isParentViewingBlocked: (child, shareInClass)');
 const end=source.indexOf('\n});',start);
 const teachersByClass=new Map([['9A1','teacher']]),examTeachers=new Set(),students=new Map();
 const {isParentViewingBlocked}=vm.runInNewContext('({'+source.slice(start,end)+'})',{
  teachersByClass,examTeachers,students,normalizeClassCode:s=>s,classroomAccessModule:require('../lib/classroom-access')
 });
 const target={id:1,student_code:'FBN20000',full_name:'Alpha',class_code:'9A1'};
 const other={id:2,student_code:'FBN20001',full_name:'Bravo',class_code:'9A1'};
 assert.equal(isParentViewingBlocked(other,true),true);
 students.set('club',{studentId:target.id,classCode:'CLB'});
 assert.equal(isParentViewingBlocked(target,true),true);
 students.clear();
 const app=express(),server=http.createServer(app),io=new Server(server);app.use(express.json());
 const rows=[target,other],lookup=async code=>rows.find(r=>r.student_code===code);
 const family=require('../lib/ot-family')(app,{db:{query:async()=>[rows]},io,lookup,authenticateStudent:lookup,
  isParentViewingBlocked,attentionHistory:()=>require('../lib/family-attention-history')()});
 const sockets=[];
 t.after(async()=>{for(const s of sockets)s.disconnect();family.close();await new Promise(r=>io.close(r));server.close()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port;
 async function connect(role,token,eligible){
  const s=client(url+'/ot-family',{auth:{role,token},transports:['websocket'],autoConnect:false,reconnection:false});
  sockets.push(s);const ready=event(s,'ready');s.connect();assert.equal(Boolean((await ready).canShareInClass),eligible);return s;
 }
 for(const child of [other,target]){
  const response=await fetch(url+'/api/ot/parent/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:child.full_name+'9A1'})});
  assert.equal(response.status,200);
  const parent=await connect('parent',(await response.json()).token,false);
  const publisher=await connect('student',child.student_code,child===target);
  const initial=child===other?event(parent,'status',d=>d.blocked):null;
  await new Promise(r=>publisher.emit('start',{shareInClass:true},r));
  if(child===other){assert.equal((await initial).sharing,false);continue}
  const visible=event(parent,'watch');parent.emit('watch');await visible;
  const deny=event(parent,'status',d=>d.blocked&&!d.sharing);
  examTeachers.add('proctor');students.set('id',{studentId:child.id,classCode:'EXAM'});family.refreshAccess();
  await deny;
  const resume=event(parent,'status',d=>!d.blocked&&d.sharing);
  examTeachers.clear();students.clear();family.refreshAccess();await resume;
  const blocked=event(publisher,'parent-access',d=>d.blocked);
  await new Promise(r=>publisher.emit('start',r));await blocked;
  const normal=event(parent,'status',d=>!d.blocked&&d.sharing);
  teachersByClass.clear();family.refreshAccess();await normal;
 }
});
