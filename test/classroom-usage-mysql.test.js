'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),mysql=require('mysql2/promise');
const {createService}=require('../lib/classroom-usage');
test('real MySQL: classroom persistence, unique identities, scoped aggregates, pagination and restart recovery',
    {skip:!process.env.USAGE_TEST_DB_HOST},async t=>{
        assert.equal(process.env.USAGE_TEST_DB_NAME,'fptbn_usage_test','only a disposable test database may be used');
        assert.ok(['localhost','127.0.0.1'].includes(process.env.USAGE_TEST_DB_HOST));
        const db=mysql.createPool({host:process.env.USAGE_TEST_DB_HOST,port:Number(process.env.USAGE_TEST_DB_PORT||3306),
            user:process.env.USAGE_TEST_DB_USER,password:process.env.USAGE_TEST_DB_PASSWORD,database:process.env.USAGE_TEST_DB_NAME,connectionLimit:4});
        t.after(()=>db.end());
        for(const name of ['fptbn_class_members','fptbn_class_sessions','fptbn_class_usage_meta','teachers','classes','school_years'])await db.query('DROP TABLE IF EXISTS '+name);
        await db.query('CREATE TABLE school_years (id INT PRIMARY KEY,name VARCHAR(100),is_current TINYINT) ENGINE=InnoDB');
        await db.query('CREATE TABLE classes (id INT PRIMARY KEY,class_code VARCHAR(100),school_year_id INT,grade_level INT) ENGINE=InnoDB');
        await db.query('CREATE TABLE teachers (id INT PRIMARY KEY,full_name VARCHAR(255)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
        await db.query("INSERT INTO school_years VALUES (2,'2026-2027',1),(1,'2025-2026',0)");
        await db.query("INSERT INTO classes VALUES (13,'9A3',2,9),(14,'8A1',2,8),(15,'9A3',1,9)");
        await db.query("INSERT INTO teachers VALUES (7,'GV minh họa A'),(8,'GV minh họa B')");
        const start=Date.parse('2026-12-16T08:00:00+07:00');let clock=start;
        const options={db,now:()=>clock,schedule:()=>({unref(){}})},service=createService(options);
        const room=(students,extra={})=>({code:'9A3',classId:13,yearId:2,grade:9,teacherId:7,roster:30,students,...extra});
        service.sample([room([1,2])]);clock+=15000;service.sample([room([1,2])]);clock+=15000;service.finish('9A3');
        clock=start+60000;service.sample([room([2,3],{teacherId:8})]);clock+=30000;service.finish('9A3');
        clock=start+120000;service.sample([room([4],{code:'8A1',classId:14,grade:8})]);clock+=15000;service.finish('8A1');
        const data=await service.report({from:'2026-12-16',to:'2026-12-16'});
        assert.deepEqual(data.summary,{sessions:3,teachers:2,classes:2,student_visits:5,teaching_ms:75000,peak_students:2,open_sessions:0,students:4});
        assert.equal(data.teachers[0].teacher_id,7);assert.equal(data.teachers[0].students,3);assert.equal(data.teachers[0].active_days,1);
        assert.equal(data.daily[0].student_visits,5);assert.equal(data.sessions.length,3);
        const onlyClass=await service.report({classId:13});assert.equal(onlyClass.summary.students,3);assert.equal(onlyClass.summary.student_visits,4);
        const filtered=await service.report({grade:9,teacherId:7,classId:13});assert.equal(filtered.summary.sessions,1);assert.equal(filtered.summary.students,2);
        assert.equal((await service.report({year:1})).summary.sessions,0);
        assert.equal((await service.report({page:2})).sessions.length,0);
        assert.equal((await service.report({from:'2026-12-15',to:'2026-12-15'})).summary.sessions,0);
        await assert.rejects(()=>service.report({year:1,classId:13}),{status:400});
        clock+=1000;service.sample([room([1])]);clock+=15000;service.sample([room([1])]);await service.flush();
        const restarted=createService(options),after=await restarted.report({});
        assert.equal(after.summary.sessions,4);assert.equal(after.summary.open_sessions,0);
        assert.equal(after.sessions[0].end_reason,'server_restart');assert.equal(after.sessions[0].teaching_ms,15000);
        assert.equal(after.tracking_since,data.tracking_since);
    });
