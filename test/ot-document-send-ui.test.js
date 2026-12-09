'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync('public/ot/teacher.js','utf8');
function client({accept=true,reply,error}={}){
 const dom=new JSDOM('<div id="identity"></div><button id="logout"></button><main id="app"></main>',{url:'https://school.example/GV.html',runScripts:'outside-only'}),w=dom.window,calls=[],prompts=[];
 w.alert=m=>{throw Error(m)};w.confirm=m=>{prompts.push(m);return accept};
 w.fetch=async(path,options)=>{calls.push({path,options});return {ok:!error,status:error?409:200,json:async()=>error?{success:false,message:error}:{success:true,...reply,revision:2,document_url:JSON.parse(options.body).document_url,published_at:JSON.parse(options.body).document_url?100:null}}};
 w.eval(source+";window.editor=editor;window.sendDocument=sendDocument;classes=[{id:5,class_code:'8A1',school_year_id:2,school_year:'2026-2027'}]");
 const pack={id:'midterm',title:'Giữa kỳ 1 - Tin học 8',year_id:2,classes:[5],revision:1,document_url:'https://example.com/midterm.pdf',published_document_url:'https://example.com/midterm.pdf',document_published_at:1,content:null};
 return {w,pack,calls,prompts,close:()=>w.close()};
}
test('Editor sends a cleared link, updates state, and allows a new link afterwards',async t=>{
 const c=client();t.after(c.close);c.w.editor(c.pack);
 const input=c.w.document.querySelector('#documentUrl'),button=c.w.document.querySelector('#sendDocument'),notice=c.w.document.querySelector('#documentNotice');
 assert(c.w.document.querySelector('#app').textContent.includes('Để trống và bấm “Gửi đến HS”'));
 input.value='  ';button.click();await new Promise(setImmediate);
 assert.equal(JSON.parse(c.calls[0].options.body).document_url,'');assert(c.prompts[0].includes('Gỡ đề cương bản in'));assert(notice.textContent.includes('Đã gỡ'));assert.equal(button.disabled,false);assert.equal(c.pack.document_url,'');assert.equal(c.pack.document_published_at,null);
 input.value='https://example.com/final.pdf';button.click();await new Promise(setImmediate);
 assert.equal(JSON.parse(c.calls[1].options.body).expected_revision,2);assert.equal(c.pack.document_url,input.value);assert(notice.textContent.includes('Đã gửi đến HS'));
});
test('Cancellation and unsafe links leave the publication unchanged',async t=>{
 const c=client({accept:false});t.after(c.close);const button={disabled:false},notice={};
 await c.w.sendDocument(c.pack,'',button,notice);assert.equal(c.calls.length,0);assert.equal(c.pack.revision,1);
 for(const url of ['javascript:alert(1)','https://user:pass@example.com']){await c.w.sendDocument(c.pack,url,button,notice);assert(notice.textContent.includes('hợp lệ'))}
 assert.equal(c.calls.length,0);assert.equal(button.disabled,false);
});
test('Failed removal preserves link and revision and restores the send button',async t=>{
 const c=client({error:'Đề cương đã thay đổi.'});t.after(c.close);const button={disabled:false},notice={};
 await c.w.sendDocument(c.pack,'',button,notice);assert.equal(notice.textContent,'Đề cương đã thay đổi.');assert.equal(c.pack.revision,1);assert.equal(c.pack.document_url,'https://example.com/midterm.pdf');assert.equal(button.disabled,false);
});
