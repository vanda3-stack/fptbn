'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const express = require('express'), http = require('node:http'), {Server} = require('socket.io');
const names = require('../lib/parent-username');

function roster() {
    return [
        {id:1,student_code:'FBN00001',full_name:'Đỗ Anh Văn',class_code:'9A3'},
        {id:2,student_code:'FBN00002',full_name:'Đinh An Văn',class_code:'9A3'},
        {id:3,student_code:'FBN00003',full_name:'Đỗ Anh Văn',class_code:'9A4'}
    ];
}

async function fixture(t) {
    const students=roster(), overrides=new Map(), locks=new Set(), writes=[];
    const db={async query(sql,args=[]) {
        if (sql.includes('FROM admins')) return [[{id:8}]];
        if (sql.includes('FROM fptbn_parent_locks')) return [locks.has(args[0])?[{}]:[]];
        if (sql.includes('FROM classes c')) {
            assert.match(sql,/LEFT JOIN fptbn_parent_usernames/);
            assert.match(sql,/sy.is_current=1 AND c.is_active=1 AND s.is_active=1/);
            return [students.map(s=>({...s, custom_username:overrides.get(s.id)}))
                .filter(s=>!args.length || args[0].endsWith(s.class_code.toLowerCase()) || args[1]===s.custom_username)];
        }
        if (sql.startsWith('CREATE TABLE')) return [[]];
        writes.push(sql);
        if (sql.startsWith('INSERT INTO fptbn_parent_usernames')) {
            assert.equal(args[3],8);
            if (overrides.has(args[0]) || [...overrides.values()].includes(args[1])) throw Object.assign(Error(),{code:'ER_DUP_ENTRY'});
            overrides.set(args[0],args[1]);
        } else if (sql.startsWith('UPDATE fptbn_parent_usernames')) {
            if (overrides.get(args[3])!==args[4]) return [{affectedRows:0}];
            overrides.set(args[3],args[0]);
        } else if (sql.startsWith('DELETE FROM fptbn_parent_usernames')) {
            if (overrides.get(args[0])!==args[1]) return [{affectedRows:0}];
            overrides.delete(args[0]);
        } else throw Error('Unexpected query');
        return [{affectedRows:1}];
    }};
    const app=express(),server=http.createServer(app),io=new Server(server);
    app.use(express.json());
    const adminAuth=require('../lib/admin-auth')({db,adminTokens:new Map([['admin-test',{adminId:8,createdAt:Date.now()}]])});
    const family=require('../lib/ot-family')(app,{io,db,adminAuth,
        lookup:async code=>students.find(s=>s.student_code===code),
        attentionHistory:()=>require('../lib/family-attention-history')()});
    t.after(async()=>{family.close();await new Promise(resolve=>io.close(resolve));});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const request=async(path,body,key='admin-test')=>{
        const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
            method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
            body:body?JSON.stringify(body):undefined});
        return {status:res.status,...await res.json()};
    };
    const list=async()=> (await request('admin/parents/usernames')).rows;
    const save=(id,username,previous='',key)=>request('admin/parents/usernames/'+id,
        {username,previous,base:'VANDA9A3'},key);
    const login=username=>request('ot/parent/login',{username},'');
    return {list,save,login,request,locks,writes,students};
}

test('admin usernames match PH login, use unique fallbacks, and reset without changing student records',async t=>{
    const {list,save,login,request,students,locks}=await fixture(t);
    const rows=await list();
    assert.deepEqual(rows.map(r=>r.username),['VANDA9A3-00001','VANDA9A3-00002','VANDA9A4']);
    assert.deepEqual(rows.map(r=>r.status),['duplicate','duplicate','default']);
    for (const row of rows) assert.equal((await login(row.username)).student.full_name,row.full_name);
    const saved=await save(1,'Văn riêng 01');
    assert.equal(saved.username,'VANRIENG01');
    assert.equal((await request('admin/parents/sessions')).rows.length,2);
    assert.equal((await login('VANDA9A3')).status,409);
    assert.equal((await login('vanda9a3-00001')).status,401);
    assert.equal((await login('vanrieng01-00001')).status,401);
    assert.equal((await login('vanda9a3-00002')).student.full_name,students[1].full_name);
    assert.equal((await login('VănRiêng01')).student.full_name,students[0].full_name);
    locks.add(1);assert.equal((await login('vanrieng01')).status,403);locks.clear();
    assert.equal((await save(1,'van01','VANRIENG01')).username,'VAN01');
    assert.equal((await login('vanrieng01')).status,401);
    assert.equal((await save(1,null,'VAN01')).username,'VANDA9A3-00001');
    assert.equal((await login('van01')).status,401);
    assert.equal((await login('VANDA9A3-00001')).student.full_name,students[0].full_name);
    assert.deepEqual(students,roster());
});

test('admin rejects non-admin edits, reserved login syntax, stale writes and normalized collisions',async t=>{
    const {save,request,writes}=await fixture(t);
    assert.equal((await request('admin/parents/usernames',null,'guest')).status,401);
    assert.equal((await save(1,'abcd9','','guest')).status,401);
    for (const invalid of ['','a1','fbn00001ph','van9-00002','1234','test','a9@test','x'.repeat(40)+'1']) {
        assert.equal((await save(1,invalid)).status,400);
    }
    assert.equal((await save(1,'Văn ĐA 9A4')).status,409);
    assert.equal((await save(1,'VANDA9A3')).status,409);
    assert.equal(writes.length,0);
    assert.equal((await save(1,'van9a3x')).status,200);
    assert.equal((await save(2,'VĂN 9A3X')).status,409);
    assert.equal((await save(1,'vanda9a3y')).status,409);
    assert.equal(writes.length,1);
});

test('a new enrolment cannot silently claim a previously customized parent username',async t=>{
    const {save,login,students,list}=await fixture(t);
    assert.equal((await save(1,'an9a4')).status,200);
    students[2].full_name='An';
    assert.equal((await login('AN9A4')).status,409);
    assert.equal((await login('AN9A4-00003')).student.full_name,'An');
    const rows=await list();
    assert.equal(rows.find(r=>r.student_id===1).username,'');
    students.push({...students[1],class_code:'9A2'});
    assert.equal((await list()).find(r=>r.student_id===2).status,'enrolment');
    assert.equal((await save(2,'an9a3')).status,409);
});
