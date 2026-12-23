'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),http=require('node:http');
const express=require('express'),{Server}=require('socket.io');
const {io:client}=require(require('node:path').join(require.resolve('socket.io'),'../../client-dist/socket.io.js'));
const analytics=require('../lib/admin-analytics');
function event(socket,name) {
    return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Timeout '+name)),3000);
        socket.once(name,value=>{clearTimeout(timer);resolve(value);});
    });
}
async function setup(t) {
    const child={id:7,student_code:'FBN00007',full_name:'Đỗ An',class_code:'9A1',class_id:3};
    const app=express(),server=http.createServer(app),io=new Server(server),sockets=[];
    const locks=new Map(),events=[];
    const db={async query(sql,args=[]) {
        if (sql.includes('FROM admins')) return [[{id:1}]];
        if (sql.startsWith('SELECT student_id FROM fptbn_parent_locks')) return [locks.has(args[0])?[{student_id:args[0]}]:[]];
        if (sql.startsWith('INSERT INTO fptbn_parent_locks')) locks.set(args[0],args[1]);
        if (sql.startsWith('DELETE FROM fptbn_parent_locks')) locks.delete(args[0]);
        if (sql.includes('LEFT JOIN fptbn_parent_locks')) return [[{...child,locked_at_ms:locks.get(7)||null}]];
        if (sql.includes('FROM school_years')||sql.includes('student_enrollments')) return [[child]];
        if (sql.includes('SELECT id FROM students')) return [args[0]===7?[child]:[]];
        if (sql.startsWith('INSERT INTO fptbn_activity_events')) events.push(args);
        if (sql.includes('analytics:parent-logins')) {
            assert.match(sql,/actor_role='parent_open'/);
            return [events.filter(e=>e[1]==='parent_open'&&e[4]>=args[0]&&e[4]<args[1]).map(e=>({login_at:e[4]}))];
        }
        return [[]];
    }};
    app.use(express.json());
    const adminAuth=require('../lib/admin-auth')({db,adminTokens:new Map([['qa',{adminId:1,createdAt:Date.now()}]])});
    const service=analytics.createService({db});
    analytics.mountRoutes(app,{service,admin:adminAuth});
    let blocked=false;
    const family=require('../lib/ot-family')(app,{db,io,adminAuth,recordParentActivity:service.record,
        attentionHistory:require('../lib/family-attention-history')(),isParentViewingBlocked:()=>blocked,
        lookup:async()=>child,authenticateStudent:async()=>child});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    t.after(async()=>{for(const s of sockets)s.disconnect();family.close();await new Promise(resolve=>io.close(resolve));});
    const request=(path,body,key='qa')=>fetch(origin+'/api/'+path,{method:body?'POST':'GET',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const login=()=>request('ot/parent/login',{username:'and9a1'},'');
    async function connect(token,name='ready',role='parent') {
        const s=client(origin+'/ot-family',{auth:{role,token},transports:['websocket'],autoConnect:false,reconnection:false});
        s.on('study-status',(_,ack)=>ack?.(true));sockets.push(s);const result=event(s,name);s.connect();await result;return s;
    }
    const sessions=async()=> (await (await request('admin/parents/sessions')).json()).rows;
    return {request,login,connect,sessions,block(value){blocked=value;family.refreshAccess();}};
}

test('only an admin can revoke one parent session without disconnecting siblings or the student',async t=>{
    const {request,login,connect,sessions,block}=await setup(t);
    const student=await connect('student','ready','student');
    const a=(await (await login()).json()).token,pa=await connect(a);
    const [row]=await sessions();
    assert.equal(row.status,'live');
    assert(!JSON.stringify(row).includes(a));assert(!JSON.stringify(row).includes(pa.id));
    const b=(await (await login()).json()).token,pb=await connect(b);
    const path='admin/parents/sessions/'+row.id+'/revoke';
    for(const route of ['parents/sessions','parents/access','analytics/parent-logins']) {
        assert.equal((await request('admin/'+route,null,a)).status,401);
    }
    assert.equal((await request(path,{},a)).status,401);
    assert.equal((await request('admin/parents/access/7',{locked:true},a)).status,401);
    assert.equal((await sessions()).length,2);
    block(true);assert((await sessions()).every(s=>s.status==='paused'));block(false);
    const revoked=event(pa,'family-error');
    assert.equal((await request(path,{})).status,200);assert.match(await revoked,/kết thúc/);
    assert.equal((await request(path,{})).status,404);
    await connect(a,'connect_error');
    assert(pb.connected&&student.connected);
    assert.equal((await sessions()).length,1);
    pb.disconnect();
    for(let i=0;i<25&&(await sessions())[0].connections;i++)await new Promise(r=>setTimeout(r,15));
    assert.equal((await sessions())[0].status,'offline');
    await connect(b);
    const history=await request('admin/analytics/parent-logins');
    assert.equal(history.headers.get('cache-control'),'no-store');
    assert.equal((await history.json()).rows.length,2);
    assert.equal((await request('admin/analytics/parent-logins?date=invalid')).status,400);
});

test('parent lock ends all parent sessions, including offline tokens, and unlock requires new login',async t=>{
    const {request,login,connect,sessions}=await setup(t);
    const path='admin/parents/access/7';
    const student=await connect('student','ready','student');
    const a=(await (await login()).json()).token,b=(await (await login()).json()).token;
    const parent=await connect(a),revoked=event(parent,'family-error');
    assert.equal((await request(path,{locked:'false'})).status,400);
    assert.equal((await request('admin/parents/access/999',{locked:true})).status,404);
    assert.equal((await request(path,{locked:true})).status,200);
    assert.match(await revoked,/khóa/);
    assert.equal((await login()).status,403);
    assert.deepEqual(await sessions(),[]);
    assert((await (await request('admin/parents/access')).json()).rows[0].locked_at_ms);
    assert.equal((await request(path,{locked:false})).status,200);
    await connect(a,'connect_error');await connect(b,'connect_error');
    assert.equal((await login()).status,200);
    assert(student.connected);
});
