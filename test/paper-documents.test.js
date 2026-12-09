'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {sourceURL,previewURL,downloadURL}=require('../public/portal/paper-documents');
test('Document preview rejects executable URLs and credential-bearing links',()=>{for(const url of ['javascript:alert(1)','data:text/html,abc','https://name:pass@example.com',''])assert.equal(sourceURL(url),null);assert.equal(previewURL('https://example.com/outline.pdf?x=1'),'https://example.com/outline.pdf?x=1')});
test('Drive and Docs material links render as embedded previews with Drive resource key retained',()=>{assert.equal(previewURL('https://drive.google.com/file/d/abc_123/view?usp=sharing&resourcekey=key'),'https://drive.google.com/file/d/abc_123/preview?resourcekey=key');assert.equal(previewURL('https://drive.google.com/open?id=abc_123'),'https://drive.google.com/file/d/abc_123/preview');assert.equal(previewURL('https://docs.google.com/document/d/abc_123/edit'),'https://docs.google.com/document/d/abc_123/preview')});
test('All learning sections remain on homepage and paper links select the document tab after login',()=>{const nodes={},handlers={},dispatched=[];const node=id=>nodes[id]||={hidden:false,handlers:{},setAttribute(){},addEventListener:(k,fn)=>node(id).handlers[k]=fn,append(){},focus(){}};class E{constructor(type,opts){this.type=type;this.detail=opts?.detail}}const context={URLSearchParams,location:{search:''},Event:E,CustomEvent:E,window:{addEventListener:(k,fn)=>handlers[k]=fn,dispatchEvent:e=>dispatched.push(e)},document:{getElementById:node}};vm.runInNewContext(fs.readFileSync('public/portal/student-tabs.js','utf8'),context);assert.equal(nodes.studentTabs.hidden,true);nodes.paperTab.handlers.click();assert.equal(nodes.paperPanel.hidden,true);handlers['student-portal-access']({detail:true});assert.equal(nodes.studentTabs.hidden,false);handlers['portal-open-paper']({detail:{packId:'outline-1'}});assert.equal(nodes.paperPanel.hidden,false);for(const id of ['classPanel','reviewPanel','examPanel'])assert.equal(nodes[id].hidden,true);assert.equal(dispatched.at(-1).type,'paper-tab-show');assert.equal(dispatched.at(-1).detail.packId,'outline-1');handlers['student-portal-access']({detail:false});assert.equal(nodes.studentTabs.hidden,true);assert.equal(nodes.paperPanel.hidden,true)});

test('Download links use file download or PDF export endpoints without changing the embedded preview',()=>{const drive=new URL(downloadURL('https://drive.google.com/file/d/abc_123/view?resourcekey=key'));assert.equal(drive.pathname,'/uc');assert.equal(drive.searchParams.get('export'),'download');assert.equal(drive.searchParams.get('id'),'abc_123');assert.equal(drive.searchParams.get('resourcekey'),'key');assert.equal(downloadURL('https://docs.google.com/document/d/abc_123/edit'),'https://docs.google.com/document/d/abc_123/export?format=pdf');assert.equal(downloadURL('https://docs.google.com/presentation/d/abc_123/edit'),'https://docs.google.com/presentation/d/abc_123/export/pdf');assert.equal(downloadURL('https://example.com/outline.pdf'),'https://example.com/outline.pdf');assert.equal(downloadURL('javascript:alert(1)'),null);assert.equal(previewURL('https://drive.google.com/file/d/abc_123/view'),'https://drive.google.com/file/d/abc_123/preview')});

function documentClient({code='20310',identity=null,stored=null,respond}={}){
 const handlers={},calls=[],host={innerHTML:'',querySelector:()=>({})},input={value:code};let poll;
 const ctx={URL,sessionStorage:{getItem:key=>key==='ot-student-info'?JSON.stringify(stored?.student||null):stored?.token||''},document:{hidden:false,getElementById:id=>id==='paperPanel'?host:input},FPTBNFamilySession:{identity:()=>identity},addEventListener:(key,fn)=>handlers[key]=fn,setInterval:fn=>poll=fn,fetch:async(path,options)=>{calls.push({path,options});return respond(path,options,calls.length)}};
 vm.runInNewContext(fs.readFileSync('public/portal/paper-documents.js','utf8'),ctx);
 return {host,input,calls,fire:async(key,detail)=>{handlers[key]({detail});await new Promise(setImmediate)},poll:async()=>{poll();await new Promise(setImmediate)}};
}
const paperReply=(data,status=200)=>({ok:status<400,status,json:async()=>data});
const exampleDocument={id:'paper',title:'Giữa kỳ 1 - Tin học 9',document_url:'https://example.com/tin9.pdf'};
test('Paper tab loads on first visit with numeric homepage code before family login finishes',async()=>{
 const c=documentClient({respond:(path,options)=>path.endsWith('/login')?(assert.equal(JSON.parse(options.body).student_code,'FBN20310'),paperReply({success:true,token:'fresh',student:{student_code:'FBN20310'}})):paperReply({success:true,documents:[exampleDocument]})});
 await c.fire('paper-tab-show');assert(c.host.innerHTML.includes('ĐỀ CƯƠNG GIỮA KỲ 1 TIN 9'));assert(c.host.innerHTML.includes('Tải về'));assert(c.host.innerHTML.includes('<iframe'));assert(c.host.innerHTML.includes('src="https://example.com/tin9.pdf"'));assert.equal(c.calls[1].options.headers.Authorization,'Bearer fresh');
});
test('Expired paper session renews once and renders documents instead of remaining blank after server restart',async()=>{
 const c=documentClient({identity:{token:'expired',student:{student_code:'FBN20310'}},respond:(path,options)=>path.endsWith('/login')?paperReply({success:true,token:'renewed',student:{student_code:'FBN20310'}}):options.headers.Authorization==='Bearer expired'?paperReply({success:false,message:'Hết hạn'},401):paperReply({success:true,documents:[exampleDocument]})});
 await c.fire('paper-tab-show');assert(c.host.innerHTML.includes('Tải về'));assert.equal(c.calls.length,3);await c.fire('paper-tab-show');assert.equal(c.calls.length,4);assert.equal(c.calls[3].options.headers.Authorization,'Bearer renewed');
});
test('Paper tab ignores another student token and refreshes newly published documents while open',async()=>{
 let published=false;const c=documentClient({stored:{token:'other',student:{student_code:'FBN99999'}},respond:path=>path.endsWith('/login')?paperReply({success:true,token:'correct',student:{student_code:'FBN20310'}}):paperReply({success:true,documents:published?[exampleDocument]:[]})});
 await c.fire('paper-tab-show');assert.equal(c.calls[0].path,'/api/ot/login');assert(c.host.innerHTML.includes('Chưa có đề cương'));published=true;await c.poll();assert(c.host.innerHTML.includes('Tải về'));
});
test('An outstanding paper request cannot repopulate documents after logout',async()=>{
 let finish;const c=documentClient({identity:{token:'active',student:{student_code:'FBN20310'}},respond:()=>new Promise(resolve=>finish=resolve)});
 await c.fire('paper-tab-show');await c.fire('student-portal-access',false);finish(paperReply({success:true,documents:[exampleDocument]}));await new Promise(setImmediate);assert.equal(c.host.innerHTML,'');
});

test('An open student paper tab removes an unpublished outline on its next refresh',async()=>{
 let published=true;const c=documentClient({identity:{token:'active',student:{student_code:'FBN20310'}},respond:()=>paperReply({success:true,documents:published?[exampleDocument]:[]})});
 await c.fire('paper-tab-show');assert(c.host.innerHTML.includes('<iframe'));
 published=false;await c.poll();assert(c.host.innerHTML.includes('Chưa có đề cương'));assert(!c.host.innerHTML.includes('<iframe'));assert(!c.host.innerHTML.includes(exampleDocument.document_url));
});
