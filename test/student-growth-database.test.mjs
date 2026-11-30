import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MySqlStore,DDL,initializeSchema} from '../lib/student-growth/database.mjs';
test('migration is additive and runtime rejects writes outside a transaction',async()=>{
 const sql=[];const db={query:async text=>{sql.push(text);return text.startsWith('SHOW COLUMNS')?[[{Field:'web_enabled'}]]:[[]];}};await initializeSchema(db);
 assert.equal(DDL.length,10);assert.ok(sql.every(s=>/^CREATE TABLE IF NOT EXISTS sg_|^INSERT IGNORE INTO sg_|^SHOW COLUMNS FROM sg_access|^SELECT teacher_id,homeroom_json/.test(s)));assert.ok(DDL.every(s=>s.includes('InnoDB')));
 await assert.rejects(new MySqlStore(db).append('HocSinh',[]),/TRANSACTION_REQUIRED/);assert.equal(await new MySqlStore().ready(),false);
});
test('transaction locks a shared database row, rolls back on failure and releases its connection',async()=>{
 const calls=[];const c={beginTransaction:async()=>calls.push('begin'),query:async sql=>{calls.push(sql);return [[{id:1}]];},commit:async()=>calls.push('commit'),rollback:async()=>calls.push('rollback'),release:()=>calls.push('release')};const store=new MySqlStore({getConnection:async()=>c});
 await assert.rejects(store.transaction(async()=>{calls.push('mutate');throw new Error('fixture failure');}),/fixture failure/);
 assert.deepEqual(calls,['begin','SELECT id FROM sg_write_lock WHERE id=1 FOR UPDATE','mutate','rollback','release']);calls.length=0;
 assert.equal(await store.transaction(async()=>42),42);assert.deepEqual(calls,['begin','SELECT id FROM sg_write_lock WHERE id=1 FOR UPDATE','commit','release']);
});
test('SQL roster search uses bound literal input and source current-year restrictions',async()=>{
 let query,args;const store=new MySqlStore({query:async(q,a)=>{query=q;args=a;return [[]];}});await store.roster({query:"x%' OR 1=1 --",offset:30});
 assert.match(query,/sy\.is_current=1/);assert.match(query,/s\.is_active=1/);assert.match(query,/LOCATE\(\?,s\.full_name\)/);assert.equal(query.includes("OR 1=1 --"),false);assert.deepEqual(args,["x%' OR 1=1 --","x%' OR 1=1 --","x%' OR 1=1 --",30]);await assert.rejects(store.rows('__proto__'),/INVALID_TABLE/);
});
test('database rows preserve history-size reads and stringify observation ratings for clients',async()=>{
 const values=Array.from({length:10005},(_,i)=>({id:'a'+i,muc_do:2}));let sql;const store=new MySqlStore({query:async q=>{sql=q;return [values];}});const rows=await store.rows('DanhGia');assert.equal(rows.length,10005);assert.equal(rows[0].muc_do,'2');assert.equal(/LIMIT/.test(sql),false);
});
test('web-access migration preserves existing GVCN/THCS-lead grants and does not re-enable revoked grants',async()=>{
 const updates=[];let column=false,migrated=false;
 const db={query:async(sql,args)=>{if(sql.startsWith('SHOW COLUMNS'))return [column?[{Field:'web_enabled'}]:[]];if(sql.startsWith('ALTER TABLE'))column=true;if(sql.startsWith('SELECT teacher_id,homeroom_json'))return [migrated?[]:[{teacher_id:1,homeroom_json:'[11]',lead_grades_json:'[]'},{teacher_id:2,homeroom_json:'[]',lead_grades_json:'[6,7,8,9]'},{teacher_id:3,homeroom_json:'[]',lead_grades_json:'[]'}]];if(sql.startsWith('UPDATE sg_access SET web_enabled')){updates.push(args);if(updates.length===3)migrated=true;}return [[]];}};
 await initializeSchema(db);assert.deepEqual(updates,[[1,1],[1,2],[0,3]]);await initializeSchema(db);assert.equal(updates.length,3);
});
