'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const mount=require('../lib/ot-pack-management');
const content={questions:[{q:'Q',o:['A','B','C','D'],a:0}],essays:[]};
const body={title:'Đề cương',year_id:2,classes:[5],content,open:true,document_url:'https://example.com/file.pdf',expected_revision:1};
const row={id:'old',teacher_id:7,title:'Đề cương',year_id:2,classes_json:'[5]',content_json:JSON.stringify(content),revision:1};
function setup({record=row,denied=false,failPublication=false}={}){const routes={},calls=[];const conn={query:async(s,a)=>{calls.push([s,a]);if(failPublication&&s.startsWith('DELETE FROM ot_pack_documents'))throw Error('publication failed');if(s.startsWith('SELECT p.*'))return [record&&(!s.includes('AND p.teacher_id=?')||record.teacher_id===a[1])?[record]:[]];return [[]]},beginTransaction:async()=>calls.push(['BEGIN']),commit:async()=>calls.push(['COMMIT']),rollback:async()=>calls.push(['ROLLBACK']),release(){}};mount({r:{post:(p,...h)=>routes['POST '+p]=h.at(-1),put:(p,...h)=>routes['PUT '+p]=h.at(-1),delete:(p,...h)=>routes['DELETE '+p]=h.at(-1),get:(p,...h)=>routes['GET '+p]=h.at(-1)},db:{getConnection:async()=>conn,query:async()=>[[{id:5}]]},teacher(){},packFor:async()=>{if(denied)throw Object.assign(Error('Denied'),{status:403});return record},wrap:f=>f,bad:(message,status)=>Object.assign(Error(message),{status}),Core:{validateContent:c=>assert(Array.isArray(c.questions)&&Array.isArray(c.essays))}});return {routes,calls}}
const req=b=>({teacherId:7,params:{id:'old'},body:b});
test('Document links accept HTTP(S), allow removal and reject executable URLs or credentials',()=>{assert.equal(mount.documentURL(''),'');assert.equal(mount.documentURL('  \t\n '),'');assert.equal(mount.documentURL(undefined),'');assert.equal(mount.documentURL(' https://example.com/a.pdf '),'https://example.com/a.pdf');for(const url of ['javascript:alert(1)','data:text/html,a','ftp://example.com/a','https://user:pass@example.com','not-a-url'])assert.throws(()=>mount.documentURL(url),e=>e.status===400)});
test('New outline saves the printable document link in the same transaction',async()=>{const f=setup();await f.routes['POST /teacher/packs'](req(body),{json(){}});assert(f.calls.some(([s,a])=>s.startsWith('INSERT INTO ot_pack_meta')&&a[3]===body.document_url));assert.equal(f.calls.at(-1)[0],'COMMIT')});
test('Changing content creates a new version and never overwrites previous content or attempts',async()=>{const f=setup();let result;await f.routes['PUT /teacher/packs/:id'](req({...body,content:{...content,questions:[{...content.questions[0],q:'New'}]}}),{json:d=>result=d});assert.equal(result.new_version,true);assert.notEqual(result.id,'old');assert(f.calls.some(([s,a])=>s.startsWith('INSERT INTO ot_pack_meta')&&a[4]===result.id));assert(!f.calls.some(([s])=>s.includes('SET content_json')||s.startsWith('DELETE')))});
test('Changing document link only keeps the pack identity and student progress',async()=>{const f=setup();let result;await f.routes['PUT /teacher/packs/:id'](req({...body,document_url:'https://example.com/new.pdf'}),{json:d=>result=d});assert.equal(result.id,'old');assert.equal(result.new_version,false);assert(!f.calls.some(([s])=>s.startsWith('INSERT INTO ot_packs')));assert(f.calls.some(([s,a])=>s.startsWith('INSERT INTO ot_pack_meta')&&a[2]===2))});
test('Stale edits cannot overwrite newer versions',async()=>{const f=setup({record:{...row,revision:2}});await assert.rejects(()=>f.routes['PUT /teacher/packs/:id'](req(body),{json(){}}),e=>e.status===409);assert(!f.calls.some(([s])=>s.startsWith('UPDATE')||s.startsWith('INSERT')));assert.equal(f.calls.at(-1)[0],'ROLLBACK')});
test('Another teacher cannot update or delete an outline',async()=>{for(const method of ['PUT','DELETE']){const f=setup({denied:true});await assert.rejects(()=>f.routes[method+' /teacher/packs/:id'](req(body),{json(){}}),e=>e.status===403);assert.equal(f.calls.length,0)}});
test('Deletion retires the outline family without removing results, attempts or exam snapshots',async()=>{const f=setup();await f.routes['DELETE /teacher/packs/:id'](req({}),{json(){}});assert(f.calls.some(([s])=>s.includes('SET m.deleted_at=?')));assert(f.calls.some(([s])=>s.includes('SET p.is_open=0')));assert(!f.calls.some(([s])=>s.startsWith('DELETE FROM')));assert.equal(f.calls.at(-1)[0],'COMMIT')});
test('Send-to-students saves link and publication atomically even when review is closed',async()=>{const f=setup({record:{...row,is_open:0}});let result;await f.routes['POST /teacher/packs/:id/document'](req({document_url:'https://example.com/print.pdf',expected_revision:1}),{json:d=>result=d});assert.equal(result.revision,2);assert.deepEqual(result.classes,[5]);assert(f.calls.some(([s,a])=>s.startsWith('INSERT INTO ot_pack_documents')&&a[2]==='https://example.com/print.pdf'));assert(!f.calls.some(([s])=>s.includes('SET is_open')));assert.equal(f.calls.at(-1)[0],'COMMIT')});
test('Sending rejects missing, deleted, superseded and stale outlines',async()=>{for(const record of [null,{...row,deleted_at:1},{...row,superseded_by:'new'},{...row,revision:9}]){const f=setup({record});await assert.rejects(()=>f.routes['POST /teacher/packs/:id/document'](req({document_url:'https://example.com/p.pdf',expected_revision:1}),{json(){}}),e=>[404,409].includes(e.status));assert(!f.calls.some(([s])=>s.startsWith('INSERT')))}});
test('Sending rejects unsafe URL before touching publication data',async()=>{const f=setup();await assert.rejects(()=>f.routes['POST /teacher/packs/:id/document'](req({document_url:'javascript:alert(1)',expected_revision:1}),{json(){}}),e=>e.status===400);assert.equal(f.calls.length,0)});
test('Published document listing is class-scoped, independent from opening practice, without answers',async()=>{const routes={},queries=[];mount({r:{post(){},put(){},delete(){},get:(p,...h)=>routes[p]=h.at(-1)},db:{query:async(s,a)=>{queries.push([s,a]);return [[{id:'mine',title:'Mine',classes_json:'[5]',document_url:'https://example.com/a.pdf',published_at:1},{id:'other',title:'Other',classes_json:'[9]',document_url:'https://example.com/b.pdf',published_at:2}]]}},student(){},teacher(){},wrap:f=>f,bad:Error});let data;await routes['/documents']({student:{school_year_id:2,class_id:5}},{json:d=>data=d});assert.equal(data.documents.length,1);assert.equal(data.documents[0].id,'mine');assert.equal(data.documents[0].classes_json,undefined);assert.equal(queries[0][1][0],2);assert(!queries[0][0].includes('is_open'));assert(queries[0][0].includes('deleted_at IS NULL'));assert(queries[0][0].includes('superseded_by IS NULL'))});

test('Sending an empty or whitespace-only link clears metadata and unpublishes only the owned outline family',async()=>{
 for(const document_url of ['', ' \t\n ']){
  const f=setup({record:{...row,root_id:'family',is_open:0}});let result;
  await f.routes['POST /teacher/packs/:id/document'](req({document_url,expected_revision:1}),{json:d=>result=d});
  assert.equal(result.document_url,'');assert.equal(result.published_at,null);assert.equal(result.revision,2);assert.deepEqual(result.classes,[5]);
  assert(f.calls.some(([s,a])=>s.startsWith('INSERT INTO ot_pack_meta')&&a[1]==='family'&&a[2]===2&&a[3]===''));
  assert.deepEqual(f.calls.find(([s])=>s.startsWith('DELETE FROM')),['DELETE FROM ot_pack_documents WHERE root_id=? AND teacher_id=?',['family',7]]);
  assert(!f.calls.some(([s])=>s.startsWith('UPDATE ot_packs')||s.startsWith('INSERT INTO ot_packs')||s.includes('ot_attempts')));
  assert.equal(f.calls.at(-1)[0],'COMMIT');
 }
});
test('An omitted or invalid document field cannot accidentally remove a published document',async()=>{
 for(const document_url of [undefined,null,false,123,{},'javascript:alert(1)']){
  const f=setup();await assert.rejects(()=>f.routes['POST /teacher/packs/:id/document'](req({document_url,expected_revision:1}),{json(){}}),e=>e.status===400);assert.equal(f.calls.length,0);
 }
});
test('Removing a document enforces ownership, lifecycle and revision checks before writes',async()=>{
 for(const record of [null,{...row,teacher_id:8},{...row,deleted_at:1},{...row,superseded_by:'new'},{...row,revision:2}]){
  const f=setup({record});await assert.rejects(()=>f.routes['POST /teacher/packs/:id/document'](req({document_url:'',expected_revision:1}),{json(){}}),e=>[404,409].includes(e.status));
  assert(!f.calls.some(([s])=>s.startsWith('INSERT')||s.startsWith('DELETE')));assert.equal(f.calls.at(-1)[0],'ROLLBACK');
 }
});
test('Publication removal failure rolls back the transaction',async()=>{
 const f=setup({failPublication:true});await assert.rejects(()=>f.routes['POST /teacher/packs/:id/document'](req({document_url:'',expected_revision:1}),{json(){}}),/publication failed/);
 assert.equal(f.calls.at(-1)[0],'ROLLBACK');assert(!f.calls.some(([s])=>s==='COMMIT'));
});
test('Cleared publication disappears from student documents and can be sent again',async()=>{
 const routes={};let record={...row,root_id:'family'},published={root:'family',teacher:7,url:body.document_url};
 const conn={async beginTransaction(){},async commit(){},async rollback(){},release(){},async query(sql,args){
  if(sql.startsWith('SELECT p.*'))return [[record]];
  if(sql.startsWith('INSERT INTO ot_pack_meta')){record={...record,revision:args[2],document_url:args[3]};return [[]]}
  if(sql.startsWith('DELETE FROM ot_pack_documents')){if(published?.root===args[0]&&published.teacher===args[1])published=null;return [[]]}
  if(sql.startsWith('INSERT INTO ot_pack_documents')){published={root:args[0],teacher:args[1],url:args[2]};return [[]]}
  throw Error('Unexpected SQL: '+sql);
 }};
 mount({r:{post:(p,...h)=>routes['POST '+p]=h.at(-1),put(){},delete(){},get:(p,...h)=>routes['GET '+p]=h.at(-1)},db:{getConnection:async()=>conn,query:async()=>[published?[{...record,document_url:published.url,published_at:1}]:[]]},teacher(){},student(){},wrap:f=>f,bad:(message,status)=>Object.assign(Error(message),{status})});
 const list=async()=>{let data;await routes['GET /documents']({student:{school_year_id:2,class_id:5}},{json:d=>data=d});return data.documents};
 assert.equal((await list()).length,1);
 for(let revision=1;revision<=2;revision++){await routes['POST /teacher/packs/:id/document'](req({document_url:'',expected_revision:revision}),{json(){}});assert.deepEqual(await list(),[])}
 await routes['POST /teacher/packs/:id/document'](req({document_url:'https://example.com/final.pdf',expected_revision:3}),{json(){}});
 assert.equal((await list())[0].document_url,'https://example.com/final.pdf');
});
test('Pack writes compile teacher criteria server-side, preserve old identities and isolate later edits',async()=>{
 const e={q:'Em cần làm gì?',ideas:['Nhập tên rồi nhấn Enter.'],templates:['Nhập tên rồi [[nhấn Enter]].'],keywords:[['Enter']]};
 const original={...content,essays:[e]},record={...row,content_json:JSON.stringify(original)};
 const f=setup({record});let result;
 const input={...body,content:structuredClone(original)};
 input.content.essays[0].writingRubric={version:1,groups:[]};
 await f.routes['POST /teacher/packs'](req(input),{json(){}});
 const saved=JSON.parse(f.calls.find(([sql])=>sql.startsWith('INSERT INTO ot_packs'))[1][5]);
 assert.equal(saved.essays[0].writingRubric.groups[0].criteria.length,2);
 await f.routes['PUT /teacher/packs/:id'](req(input),{json:x=>result=x});
 assert.equal(result.id,'old');assert.equal(result.new_version,false);
 input.content.essays[0].writingCriteria=['Gõ tên ~ Nhập tên\nNhấn Enter ~ Xác nhận'];
 await f.routes['PUT /teacher/packs/:id'](req(input),{json:x=>result=x});
 assert.equal(result.new_version,true);assert.notEqual(result.id,'old');
 const inserted=f.calls.filter(([sql])=>sql.startsWith('INSERT INTO ot_packs'));
 assert.equal(inserted.length,2);
 const latest=JSON.parse(inserted[1][1][5]);
 assert.deepEqual(latest.essays[0].writingRubric.groups[0].criteria[1].alternatives,['Xác nhận']);
});
