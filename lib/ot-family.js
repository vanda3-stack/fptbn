'use strict';
const crypto=require('node:crypto');
const {isConnectionTestStudent}=require('./classroom-access');
const {parseUsername,resolveChild}=require('./parent-username');
module.exports=function mountFamily(app,{db,io,lookup,authenticateStudent,isParentViewingBlocked=()=>false,attentionHistory,adminAuth,recordParentActivity}){
 const sessions=new Map(),students=new Map(),limits=new Map(),accessState=new Map(),ns=io.of('/ot-family');
 const rtcConfig={iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}]};
 // Match the existing classroom TURN service; environment variables may override it.
 rtcConfig.iceServers.push({urls:(process.env.OT_TURN_URLS||'turn:103.82.26.166:3478?transport=udp,turn:103.82.26.166:3478?transport=tcp').split(','),username:process.env.OT_TURN_USERNAME||'fptbn',credential:process.env.OT_TURN_PASSWORD||'FPTBN2026Turn'});
 const fail=(res,status,message)=>res.status(status).json({success:false,message});
 const bearer=req=>String(req.headers.authorization||'').replace(/^Bearer /,'');
 const identifyDevice=require('./student-device');
 function revoke(tokens,message){
  if(!tokens.length)return;
  const removed=new Set(tokens);
  for(const token of removed)sessions.delete(token);
  for(const socket of ns.sockets.values()){
   if(socket.data.role!=='parent'||!removed.has(socket.data.token))continue;
   if(message)socket.emit('family-error',message);
   socket.disconnect(true);
  }
  attention.clearIfUnobserved();
 }
 const access=adminAuth?require('./parent-access')(app,{db,admin:adminAuth,sessions,ns,revoke,blocked}):null;
 async function parent(t,connecting=false){
  const session=sessions.get(t);if(!session||session.expires<=Date.now())throw Error('Phiên PH hết hạn. Vui lòng đăng nhập lại.');
  const child=await lookup(session.code);
  // Recheck when a PH socket opens, including reconnects racing an administrative lock.
  if(connecting&&access&&await access.isLocked(child.id))throw Error(access.lockMessage);
  if(Number(child.id)!==session.studentId||sessions.get(t)!==session||session.expires<=Date.now())throw Error('Phiên PH hết hạn. Vui lòng đăng nhập lại.');
  return child;
 }
 app.post('/api/ot/parent/login',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const username=parseUsername(req.body?.username);
  const ip=req.ip||req.socket.remoteAddress;
  // Families can share one IP. Limit failed lookups per name and across names.
  const buckets=[];
  for(const [key,max] of [['ip:'+ip,40],['name:'+ip+':'+(username?.name||'invalid'),10]]){
   let bucket=limits.get(key);
   if(!bucket||bucket.until<=Date.now()){
    if(!bucket&&limits.size>=10000)return fail(res,503,'Máy chủ đang bận.');
    bucket={count:0,until:Date.now()+60000};
    limits.set(key,bucket);
   }
   if(bucket.count>=max)return fail(res,429,'Vui lòng chờ một phút rồi thử lại.');
   buckets.push(bucket);
  }
  for(const bucket of buckets)bucket.count++;
  if(!username)return fail(res,400,'Hãy dùng tên của con, chữ đầu của họ và tên đệm, rồi thêm lớp. Ví dụ: VANDA9A3.');
  try{
   const revision=access?.nameRevision();
   if(access)await access.ensureNames();
   const {child,duplicate}=await resolveChild(db,lookup,username,Boolean(access));
   if(duplicate)return fail(res,409,'Trùng tài khoản. Thêm dấu gạch ngang và 5 số mã học sinh vào cuối, ví dụ: VANDA9A3-12345.');
   if(!child)return fail(res,401,'Tên đăng nhập không khớp. Hãy kiểm tra tên và lớp của con hoặc dùng tên riêng do giáo viên cung cấp.');
   for(const bucket of buckets)bucket.count--;
   if(access&&await access.isLocked(child.id))return fail(res,403,access.lockMessage);
   if(revision!==access?.nameRevision())return fail(res,409,'Danh sách đăng nhập vừa thay đổi. Vui lòng thử lại.');
   if(sessions.size>=5000)return fail(res,503,'Máy chủ đang bận.');
   const token=crypto.randomBytes(32).toString('hex'),createdAt=Date.now();
   sessions.set(token,{id:crypto.randomUUID(),studentId:Number(child.id),code:child.student_code,
    name:child.full_name,classCode:child.class_code,device:identifyDevice(req.headers)||'Máy tính / khác',
    createdAt,expires:createdAt+8*3600000,attentionSnapshot:attention.captureHistory(child)});
   res.json({success:true,token,student:{full_name:child.full_name,class_code:child.class_code}});
  }catch(e){if(e.status)return fail(res,401,'Tài khoản không hợp lệ hoặc chưa có lớp hiện tại.');console.error('OT parent login:',e.code||e.message);fail(res,503,'Chưa thể đăng nhập. Vui lòng thử lại.')}
 });
 app.post('/api/ot/parent/logout',(req,res)=>{revoke([bearer(req)]);res.set('Cache-Control','no-store').json({success:true})});
 ns.use(async(socket,next)=>{try{
  const {role,token}=socket.handshake.auth||{};if(!['student','parent'].includes(role))throw Error('Vai trò không hợp lệ.');
  const child=await(role==='student'?authenticateStudent(token):parent(token,true));
  socket.data={role,token,child,device:role==='student'?require('./student-device')(socket.handshake.headers,socket.handshake.auth?.device):'',share:null,attentionSnapshot:role==='parent'?sessions.get(token)?.attentionSnapshot:null};next();
 }catch(e){next(Error(e.message||'Không thể xác thực.'))}});
 function parents(id){return [...ns.sockets.values()].filter(s=>s.data.role==='parent'&&s.data.child.id===id)}
 const blockedMessage='Con đang học trên lớp, chức năng theo dõi của PH tạm dừng.';
 function blocked(child){
  const publisher=students.get(child.id);
  return Boolean(isParentViewingBlocked(child,publisher?.data.shareInClass===true));
 }
 function status(id){const publisher=students.get(id),viewers=parents(id),child=publisher?.data.child||viewers[0]?.data.child;
  const denied=child?blocked(child):false,share=denied?null:publisher?.data.share||null;
  for(const p of viewers)p.emit('status',{sharing:!!share,shareId:share,blocked:denied,message:denied?blockedMessage:'',studentName:p.data.child.full_name,classCode:p.data.child.class_code});
  publisher?.emit('viewers',{count:denied?0:viewers.filter(p=>p.data.watching===share&&share).length});
 }
 const injectedHistories=new Map();
 const historyForChild=child=>{
  if(typeof attentionHistory==='function')return attentionHistory(child);
  if(attentionHistory){
   if(!injectedHistories.has(child.student_code))injectedHistories.set(child.student_code,injectedHistories.size===0?attentionHistory:require('./family-attention-history')());
   return injectedHistories.get(child.student_code);
  }
  return require('./family-attention-history')(require('node:path').join(__dirname,'../data/attention',crypto.createHash('sha256').update(child.student_code).digest('hex')+'.json'));
 };
 // Count a login once across socket reconnects. Never persist a parent token or a screen.
 function recordOnce(parent,role){
  const {token,child}=parent.data,session=sessions.get(token);
  if(!recordParentActivity||!session||session.expires<=Date.now()||session.code!==child.student_code||session[role])return;
  session[role]=true;
  void recordParentActivity({role,id:child.id,classId:child.class_id});
 }
 function sendStatus(parent,data){
  const session=sessions.get(parent.data.token);
  parent.data.liveStudy=Boolean(data.connected&&['active','away'].includes(data.mode));
  if(!recordParentActivity||!session||session.parent_view||!parent.data.liveStudy){
   parent.emit('study-status',data);return;
  }
  // Only a rendered, live status counts as monitoring. Waiting and blocked pages never qualify.
  parent.timeout(10000).emit('study-status',data,(error,rendered)=>{
   if(!error&&rendered===true&&!blocked(parent.data.child))recordOnce(parent,'parent_view');
  });
 }
 const attention=require('./family-demo-attention')({parents,blocked,sendStatus,historyForChild,hasObservers:child=>[...sessions.values()].some(session=>session.code===child.student_code&&session.expires>Date.now())});
 app.post('/api/ot/demo-attention',async(req,res)=>{
  const body=req.body||{};
  if(!['visible','hidden','left','page-exit'].includes(body.visibility)||typeof body.token!=='string'||typeof body.socketId!=='string')return res.sendStatus(400);
  try{const child=await authenticateStudent(body.token);res.set('Cache-Control','no-store').sendStatus(attention.reportHttp(body,child)?204:403)}catch{res.sendStatus(403)}
 });
 const attentionTimer=setInterval(()=>attention.tick(),1000);attentionTimer.unref();
 function previewNeeded(id){const publisher=students.get(id);publisher?.emit('preview-needed',{count:blocked(publisher.data.child)?0:parents(id).filter(p=>p.data.preview&&p.data.watching===publisher.data.share).length})}
 function refreshAccess(){
  attention.refresh();
  const children=new Map([...ns.sockets.values()].map(s=>[s.data.child.id,s.data.child]));
  for(const [id,child]of children){const denied=blocked(child),publisher=students.get(id);
   if(denied){for(const p of parents(id)){p.data.watching=null;p.data.preview=false}}
   if(accessState.get(id)!==denied){publisher?.emit('parent-access',{blocked:denied,message:denied?blockedMessage:''});accessState.set(id,denied)}
   status(id);previewNeeded(id);
  }
  for(const id of accessState.keys())if(!children.has(id))accessState.delete(id);
 }
 function stop(s,reason='stopped'){const wasSharing=!!s.data.share;s.data.share=null;if(students.get(s.data.child.id)!==s)return;students.delete(s.data.child.id);if(wasSharing)attention.sharing(s,reason);for(const p of parents(s.data.child.id)){p.data.watching=null;p.data.preview=false}status(s.data.child.id);s.emit('preview-needed',{count:0})}
 ns.on('connection',s=>{
  const {role,child}=s.data;
  // The admin may revoke a session while the async student lookup is in flight.
  if(role==='parent'&&!sessions.has(s.data.token)){s.emit('family-error','Phiên PH hết hạn. Vui lòng đăng nhập lại.');s.disconnect(true);return}
  if(role==='parent'&&parents(child.id).length>2){s.emit('family-error','Tối đa hai thiết bị PH cùng theo dõi.');s.disconnect(true);return}
  const canShareInClass=role==='student' && isConnectionTestStudent(child);
  s.emit('ready',{rtcConfig,demoAttention:true,...(canShareInClass?{canShareInClass:true}:{})});s.emit('parent-access',{blocked:blocked(child),message:blocked(child)?blockedMessage:''});status(child.id);
  let count=0,until=Date.now()+10000;
  s.use((_packet,next)=>{if(Date.now()>until){count=0;until=Date.now()+10000}if(++count>250){s.disconnect(true);return}next()});
  if(role==='parent'){
   const session=sessions.get(s.data.token);
   session.device=identifyDevice(s.handshake.headers,s.handshake.auth?.device)||session.device;
   session.classCode=child.class_code;session.name=child.full_name;
   s.on('disconnect',()=>{session.disconnectedAt=Date.now()});
   recordOnce(s,'parent_open');
  }
  attention.connect(s);
  s.on('start',(options,ack)=>{
   if(role!=='student')return;
   if(typeof options==='function')ack=options;
   const existing=students.get(child.id);
   if(existing){stop(existing);if(existing!==s)existing.emit('share-replaced')}
   s.data.shareInClass=canShareInClass && options?.shareInClass===true;
   students.set(child.id,s);
   s.data.share=crypto.randomUUID();
   s.data.lastPreview=0;
   if(canShareInClass){
    const denied=blocked(child);
    accessState.set(child.id,denied);
    s.emit('parent-access',{blocked:denied,message:denied?blockedMessage:''});
   }
   attention.sharing(s,'live');
   status(child.id);
   if(typeof ack==='function')ack({shareId:s.data.share});
  });
  s.on('stop',()=>{if(role==='student')stop(s)});
  // Same direction as the classroom: the viewer offers recvonly video,
  // the student answers with tracks from the screen they have already shared.
  s.on('watch',()=>{if(role!=='parent')return;if(blocked(child))return status(child.id);const publisher=students.get(child.id);if(!publisher?.data.share)return status(child.id);s.data.watching=publisher.data.share;s.data.preview=false;s.emit('watch',{peer:publisher.id,shareId:publisher.data.share});status(child.id);previewNeeded(child.id)});
  s.on('request-preview',enabled=>{if(role!=='parent'||blocked(child))return;const publisher=students.get(child.id);if(!publisher?.data.share||s.data.watching!==publisher.data.share)return;s.data.preview=enabled===true;previewNeeded(child.id)});
  s.on('preview',frame=>{
   if(blocked(child)||role!=='student'||students.get(child.id)!==s||!s.data.share||frame?.shareId!==s.data.share||typeof frame.image!=='string'||frame.image.length>80000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(frame.image))return;
   const viewers=parents(child.id).filter(p=>p.data.preview&&p.data.watching===s.data.share);if(!viewers.length)return;
   const now=Date.now();if(now-s.data.lastPreview<1500)return;s.data.lastPreview=now;
   for(const p of viewers)p.emit('preview',{shareId:s.data.share,image:frame.image});
  });
  s.on('signal',message=>{
   if(blocked(child)||!message||typeof message.peer!=='string')return;
   const target=ns.sockets.get(message.peer),publisher=students.get(child.id);
   if(!target||target.data.child.id!==child.id||target.data.role===role||!publisher?.data.share||message.shareId!==publisher.data.share)return;
   if((role==='student'&&publisher!==s)||(role==='parent'&&publisher!==target))return;
   const viewer=role==='parent'?s:target;if(viewer.data.watching!==message.shareId)return;
   const {kind,data}=message;
   if(!['offer','answer','candidate'].includes(kind)||(kind==='offer'&&role!=='parent')||(kind==='answer'&&role!=='student'))return;
   if(JSON.stringify(data||{}).length>64000)return;
   target.emit('signal',{peer:s.id,shareId:message.shareId,kind,data});
  });
  s.on('unwatch',()=>{if(role!=='parent')return;s.data.watching=null;s.data.preview=false;students.get(child.id)?.emit('peer-left',{peer:s.id});status(child.id);previewNeeded(child.id)});
  s.on('disconnect',()=>{if(role==='student')stop(s,'disconnected');else if(role==='parent'){students.get(child.id)?.emit('peer-left',{peer:s.id});status(child.id);previewNeeded(child.id)}});
 });
 const timer=setInterval(async()=>{
  refreshAccess();
  for(const [t,s]of sessions)if(s.expires<=Date.now())sessions.delete(t);
  attention.clearIfUnobserved();
  for(const [ip,b]of limits)if(b.until<Date.now())limits.delete(ip);
  for(const s of ns.sockets.values())try{await(s.data.role==='student'?authenticateStudent(s.data.token):parent(s.data.token))}catch{s.emit('family-error','Phiên đăng nhập hết hạn hoặc tài khoản đã thay đổi.');s.disconnect(true)}
 },30000);timer.unref();
 return {refreshAccess,revokeStudent(token){attention.logout(token);for(const s of ns.sockets.values())if(s.data.role==='student'&&s.data.token===token)s.disconnect(true)},close(){clearInterval(attentionTimer);attention.close();clearInterval(timer);for(const s of ns.sockets.values())s.disconnect(true);sessions.clear()}};
};
