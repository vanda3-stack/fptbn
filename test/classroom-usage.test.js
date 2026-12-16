'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {snapshot,filters,createService,csv,mountRoutes,GRACE_MS}=require('../lib/classroom-usage');
const NOW=Date.parse('2026-12-16T08:00:00+07:00');
const room=(students=[],extra={})=>({code:'9A3',classId:13,yearId:2,grade:9,teacherId:7,roster:30,students,...extra});
function fixture(){
    let clock=NOW,fail=false,rows=new Map(),members=new Set(),started=null;
    const calls=[];
    const query=async(sql,args=[])=>{
        calls.push({sql,args});
        if(sql.startsWith('INSERT IGNORE INTO fptbn_class_usage_meta'))started??=args[0];
        if(sql.startsWith('UPDATE fptbn_class_sessions'))for(const row of rows.values())if(row.ended_at_ms===null){row.ended_at_ms=row.last_seen_at_ms;row.end_reason='server_restart';}
        const tag=sql.match(/usage:([\w-]+)/)?.[1];
        if(fail&&tag)throw Error('fixture database unavailable');
        const data={years:[{id:2,name:'2026-2027',is_current:1}],meta:[{started_at_ms:started}],
            summary:[{sessions:'2',teachers:'1',classes:'1',student_visits:'4',teaching_ms:'60000',peak_students:'2',open_sessions:'0'}],
            students:[{students:3}],teachers:[{teacher_id:7,teacher_name:'GV thử nghiệm',sessions:'2',classes:'1',active_days:'1',student_visits:'4',teaching_ms:'60000',last_used_at_ms:NOW}],
            'teacher-members':[{teacher_id:7,students:3}],daily:[],sessions:[],
            'class-options':[{id:13,class_code:'9A3',grade_level:9}], 'teacher-options':[{id:7,full_name:'GV thử nghiệm'}]};
        return [tag?data[tag]:[]];
    };
    const db={query,getConnection:async()=>{
        let stagedRows,stagedMembers;
        return {
            beginTransaction:async()=>{stagedRows=new Map([...rows].map(([k,v])=>[k,{...v}]));stagedMembers=new Set(members);},
            query:async(sql,args=[])=>{
                if(sql.startsWith('INSERT INTO fptbn_class_sessions')){
                    calls.push({sql,args});const keys=['id','teacher_id','class_id','school_year_id','class_code','grade_level','roster_size','started_at_ms','last_seen_at_ms','ended_at_ms','end_reason','teaching_ms','unique_students','peak_students'];
                    stagedRows.set(args[0],Object.fromEntries(keys.map((k,i)=>[k,args[i]])));return [[]];
                }
                if(sql.startsWith('INSERT IGNORE INTO fptbn_class_members')){
                    if(fail)throw Error('fixture write failure');
                    for(const pair of args[0])stagedMembers.add(pair.join(':'));return [[]];
                }
                return query(sql,args);
            },
            commit:async()=>{rows=stagedRows;members=stagedMembers;},rollback:async()=>{},release(){}
        };
    }};
    const service=createService({db,now:()=>clock,schedule:()=>({unref(){}})});
    return {db,service,calls,time:ms=>{clock=NOW+ms;},fail:value=>{fail=value;},rows:()=>[...rows.values()],members:()=>members};
}

test('snapshots count distinct connected students in the correct classroom, excluding retained sockets and virtual rooms',()=>{
    const sockets=new Map([
        ['t',{connected:true,data:{role:'teacher',classCode:'9A3',teacherId:7,usageClass:{id:13,school_year_id:2,grade_level:9,enrolled_students:30}}}],
        ['s1',{connected:true,data:{role:'student',classCode:'9A3'}}],['s2',{connected:true,data:{role:'student',classCode:'9A3'}}],
        ['paused',{connected:false,data:{role:'student',classCode:'9A3'}}],['wrong',{connected:true,data:{role:'student',classCode:'EXAM'}}],
        ['virtual',{connected:true,data:{role:'teacher',classCode:'CLB',teacherId:8,usageClass:{id:0}}}]
    ]);
    const result=snapshot({sockets,teachersByClass:new Map([['9A3','t'],['CLB','virtual'],['8A1','missing']]),students:new Map([
        ['s1',{studentId:1,classCode:'9A3'}],['s2',{studentId:1,classCode:'9A3'}],['paused',{studentId:2,classCode:'9A3'}],['wrong',{studentId:3,classCode:'9A3'}]
    ])});
    assert.deepEqual(result,[room([1])]);
});

test('rejoins never inflate attendance; simultaneous peak differs from total distinct participants and survives explicit end',async()=>{
    const h=fixture();h.service.sample([room([1,1])]);await h.service.flush();const id=h.rows()[0].id;
    h.time(10000);h.service.sample([room([1,2])]);
    h.time(20000);h.service.sample([room([2])]);
    h.time(30000);h.service.sample([room([1,3])]);
    h.time(40000);h.service.finish('9A3');await h.service.flush();
    assert.equal(h.rows().length,1);assert.equal(h.rows()[0].id,id);assert.equal(h.rows()[0].unique_students,3);
    assert.equal(h.rows()[0].peak_students,2);assert.equal(h.rows()[0].teaching_ms,40000);assert.equal(h.rows()[0].ended_at_ms,NOW+40000);assert.equal(h.rows()[0].end_reason,'ended');assert.equal(h.members().size,3);
    h.time(45000);h.service.sample([room([1])]);await h.service.flush();assert.equal(h.rows().length,2,'explicit end always starts a new session');
});

test('teacher reconnect grace preserves the session without counting offline time; long outages and teacher changes create new sessions',async()=>{
    const h=fixture();h.service.sample([room([1])]);
    h.time(15000);h.service.sample([]);await h.service.flush();const id=h.rows()[0].id;
    h.time(45000);h.service.sample([room([1,2])]);
    h.time(60000);h.service.sample([]);
    h.time(60000+GRACE_MS);h.service.sample([]);await h.service.flush();
    assert.equal(h.rows().length,1);assert.equal(h.rows()[0].id,id);assert.equal(h.rows()[0].teaching_ms,30000);assert.equal(h.rows()[0].ended_at_ms,NOW+60000);
    h.time(190000);h.service.sample([room([1])]);
    h.time(200000);h.service.sample([room([1,2],{teacherId:8})]);await h.service.flush();
    assert.equal(h.rows().length,3);assert.equal(h.rows()[1].end_reason,'teacher_changed');assert.equal(h.rows()[2].teacher_id,8);
});

test('a reconnect at the grace boundary starts a new session even without an intervening timer; event-loop stalls cannot inflate teaching time',async()=>{
    const h=fixture();h.service.sample([room()]);h.time(5000);h.service.sample([]);
    h.time(5000+GRACE_MS);h.service.sample([room([1])]);
    h.time(900000);h.service.sample([room([2])]);await h.service.flush();
    assert.equal(h.rows().length,2);assert.equal(h.rows()[0].ended_at_ms,NOW+5000);assert.equal(h.rows()[1].teaching_ms,30000);
});

test('failed writes roll back the whole attendance snapshot, retain newer membership and retry without duplicates',async()=>{
    const h=fixture();h.service.sample([room([1])]);h.fail(true);await assert.rejects(h.service.flush());
    assert.equal(h.rows().length,0);assert.equal(h.members().size,0);assert.equal(h.service.state().pending,1);
    h.time(10000);h.service.sample([room([1,2])]);h.service.finish('9A3');
    h.time(15000);h.service.sample([room([3],{teacherId:8})]);h.fail(false);await h.service.flush();
    assert.equal(h.rows().length,2);assert.equal(h.rows()[0].unique_students,2);assert.equal(h.rows()[0].end_reason,'ended');assert.equal(h.rows()[1].unique_students,1);assert.equal(h.members().size,3);assert.equal(h.service.state().pending,0);
});

test('restart closes persisted sessions at their last observation and retains accumulated totals',async()=>{
    const h=fixture();h.service.sample([room([1,2])]);h.time(15000);h.service.sample([room([1])]);await h.service.flush();
    const restarted=createService({db:h.db,now:()=>NOW+3600000,schedule:()=>({unref(){}})});await restarted.flush();
    assert.equal(h.rows()[0].end_reason,'server_restart');assert.equal(h.rows()[0].ended_at_ms,NOW+15000);assert.equal(h.rows()[0].teaching_ms,15000);assert.equal(h.rows()[0].unique_students,2);
});

test('filters bind year/grade/class/teacher, page only details, retain full aggregates and exclude credentials/student identities from exports',async()=>{
    const h=fixture();const data=await h.service.report({from:'2026-12-16',to:'2026-12-16',year:'2',grade:'9',classId:'13',teacherId:'7',page:'2'});
    assert.equal(data.summary.teaching_ms,60000);assert.equal(data.teachers[0].students,3);
    assert.equal(data.filters.start,Date.parse('2026-12-15T17:00:00Z'));assert.equal(data.filters.end,Date.parse('2026-12-16T17:00:00Z'));
    const q=h.calls.find(c=>c.sql.includes('usage:sessions'));assert.deepEqual(q.args,[2,data.filters.start,data.filters.end,9,13,7,50]);
    assert.match(q.sql,/s\.grade_level=\?.*s\.class_id=\?.*s\.teacher_id=\?/);
    assert.ok(h.calls.some(c=>c.sql==='SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'));
    const exported=csv({...data,teachers:[{...data.teachers[0],teacher_name:'=HYPERLINK("bad")'}]});assert.match(exported,/'=HYPERLINK/);assert.match(exported,/Buổi học/);assert.doesNotMatch(exported,/student_id|password|token/);
    for(const query of [{classId:'1 OR 1=1'},{teacherId:'-1'},{page:'0'},{page:'1.5'},{page:'10001'}])assert.throws(()=>filters(query,NOW),{status:400});
    await assert.rejects(()=>h.service.report({classId:999}),{status:400});
    await h.service.report({page:2},{allSessions:true});
    const full=h.calls.filter(c=>c.sql.includes('usage:sessions')).at(-1);assert.doesNotMatch(full.sql,/LIMIT|OFFSET/);assert.equal(full.args.length,3);
});

test('only authenticated admin sessions can read/export and DB errors cannot masquerade as successful empty reports',async t=>{
    const h=fixture(),app=express();let active=true;
    const admin=require('../lib/admin-auth')({adminTokens:new Map([['admin',{adminId:1,createdAt:Date.now()}],['expired',{adminId:1,createdAt:0}]]),db:{query:async()=>[active?[{id:1}]:[]]}});
    mountRoutes(app,{service:h.service,admin});const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
    const get=(path,token='')=>fetch('http://127.0.0.1:'+server.address().port+path,{headers:{Authorization:'Bearer '+token}});
    for(const path of ['/api/admin/analytics/classrooms','/api/admin/analytics/classrooms/export.csv'])for(const token of ['','teacher','expired'])assert.equal((await get(path,token)).status,401);
    active=false;assert.equal((await get('/api/admin/analytics/classrooms','admin')).status,403);active=true;
    const good=await get('/api/admin/analytics/classrooms','admin');assert.equal(good.status,200);assert.equal(good.headers.get('cache-control'),'no-store');assert.equal((await good.json()).summary.sessions,2);
    h.fail(true);const failed=await get('/api/admin/analytics/classrooms/export.csv','admin');assert.equal(failed.status,503);assert.match(failed.headers.get('content-type'),/json/);assert.doesNotMatch(await failed.text(),/fixture database/);
});
