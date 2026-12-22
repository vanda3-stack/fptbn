'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const analytics = require('../lib/admin-analytics');

test('parent metrics use the child and class only, admin auth and a Vietnam day range', async t => {
    const app = require('express')(), writes = [];
    const db = {async query(sql,args) {
        if (sql.startsWith('SELECT id FROM admins')) return [[{id:1}]];
        if (sql.startsWith('INSERT INTO fptbn_activity_events')) writes.push(args.slice(1));
        if (sql.includes('analytics:parents')) {
            assert.match(sql,/actor_role IN \('parent_open','parent_view'\)/);
            assert.deepEqual(args,[Date.UTC(2026,11,21,17),Date.UTC(2026,11,22,17)]);
            return [[{student_id:1,open_count:'2',view_count:'1',last_view_at:'1000',last_activity_at:'2000'}]];
        }
        return [[]];
    }};
    const now = Date.UTC(2026,11,22);
    const service = analytics.createService({db,now:()=>now});
    const admin = require('../lib/admin-auth')({db,adminTokens:new Map([['test-only',{adminId:1,createdAt:Date.now()}]])});
    analytics.mountRoutes(app,{service,admin});
    const server = app.listen(0,'127.0.0.1');
    t.after(()=>server.close());
    await new Promise(resolve=>server.once('listening',resolve));
    for (const role of ['parent_open','parent_view','unknown']) await service.record({role,id:1,classId:2,token:'omit'});
    assert.deepEqual(writes,[['parent_open',1,2,now],['parent_view',1,2,now]]);
    const url = 'http://127.0.0.1:'+server.address().port+'/api/admin/analytics/parents';
    const auth = {headers:{Authorization:'Bearer test-only'}};
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url+'?from=bad',auth)).status,400);
    const res = await fetch(url+'?from=2026-12-22&to=2026-12-22',auth);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.deepEqual((await res.json()).rows,[{student_id:1,open_count:2,view_count:1,last_view_at:1000,last_activity_at:2000}]);
});
