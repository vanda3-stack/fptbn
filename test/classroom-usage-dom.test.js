'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const reportFixture=require('./fixtures/classroom-usage-report');
const settle=()=>new Promise(setImmediate);
function fixture(t){
    const dom=new JSDOM(fs.readFileSync('public/admin/index.html','utf8'),{url:'https://fptbnmonitor.online/admin/',runScripts:'outside-only'});t.after(()=>dom.window.close());
    const w=dom.window;w.sessionStorage.setItem('fptbnAdminToken','fixture-admin');
    const calls=[];let fail=false,exportFail=false,downloaded=0,printed=0,hold;
    w.URL.createObjectURL=()=> 'blob:fixture';w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=()=>downloaded++;
    w.print=()=>{assert.ok(w.document.body.classList.contains('printing-classroom-usage'));assert.equal(w.document.querySelector('#usageReport .report-definitions').open,true);printed++;};
    w.fetch=async url=>{
        calls.push(url);if(hold)return hold();
        if(url.includes('export.csv'))return{ok:!exportFail,blob:async()=>new w.Blob(['csv']),json:async()=>({success:false,message:'Lỗi xuất thử nghiệm'})};
        const data=reportFixture(),params=new URL(url,w.location).searchParams;
        for(const key of ['year','grade','classId','teacherId','page'])if(params.get(key))data.filters[key]=Number(params.get(key));
        if(data.filters.page===2)data.sessions=data.sessions.slice(0,1);
        return{ok:!fail,json:async()=>fail?{success:false,message:'Lỗi nguồn dữ liệu thử nghiệm'}:data};
    };
    w.eval(fs.readFileSync('public/admin/classroom-usage.js','utf8'));
    const doc=w.document,open=()=>doc.querySelector('[data-page="analytics"]').click();
    return{w,doc,calls,open,fail:value=>{fail=value;},exportFail:value=>{exportFail=value;},hold:fn=>{hold=fn;},downloads:()=>downloaded,prints:()=>printed};
}
test('classroom UI shows full aggregates, teacher/session counts, bounded pagination and CSV/PDF controls',async t=>{
    const h=fixture(t);h.open();await settle();
    assert.equal(h.doc.getElementById('usageReport').hidden,false);assert.equal(h.doc.querySelectorAll('#usageReport .analytics-metric').length,8);
    assert.match(h.doc.querySelector('.usage-evidence').textContent,/51 buổi học/);assert.match(h.doc.getElementById('usageReport').textContent,/27 \/ 30/);
    assert.equal(h.doc.getElementById('usagePrevious').disabled,true);h.doc.getElementById('usageNext').click();await settle();
    assert.ok(h.calls.at(-1).includes('page=2'));assert.match(h.doc.getElementById('usagePageLabel').textContent,/2 \/ 2/);assert.equal(h.doc.getElementById('usageNext').disabled,true);
    h.doc.getElementById('usageExport').click();await settle();assert.equal(h.downloads(),1);assert.ok(h.calls.at(-1).includes('year=2'));assert.ok(h.calls.at(-1).includes('page=2'));
    h.doc.getElementById('usagePrint').click();assert.equal(h.prints(),1);assert.equal(h.doc.body.classList.contains('printing-classroom-usage'),false);
});
test('filter changes and failures invalidate displayed/exportable results; source errors never look like zeros',async t=>{
    const h=fixture(t);h.open();await settle();const form=h.doc.getElementById('usageFilters');
    form.elements.namedItem('teacherId').value='7';form.dispatchEvent(new h.w.Event('change',{bubbles:true}));
    assert.equal(h.doc.getElementById('usageExport').disabled,true);assert.equal(h.doc.getElementById('usagePrint').disabled,true);assert.equal(h.doc.getElementById('usageReport').hidden,true);
    form.dispatchEvent(new h.w.Event('submit',{cancelable:true}));await settle();assert.ok(h.calls.at(-1).includes('teacherId=7'));
    h.fail(true);form.dispatchEvent(new h.w.Event('submit',{cancelable:true}));await settle();
    assert.equal(h.doc.getElementById('usageReport').children.length,0);assert.equal(h.doc.getElementById('usageExport').disabled,true);assert.match(h.doc.getElementById('usageStatus').textContent,/Lỗi nguồn/);
    h.fail(false);form.dispatchEvent(new h.w.Event('submit',{cancelable:true}));await settle();
    h.exportFail(true);h.doc.getElementById('usageExport').click();await settle();assert.equal(h.downloads(),0);assert.equal(h.doc.getElementById('usagePrint').disabled,true);
});
test('logout clears teacher options and reports; late responses from an old admin session never restore private data',async t=>{
    const h=fixture(t);let release;h.hold(()=>new Promise(resolve=>{release=resolve;}));h.open();
    h.w.dispatchEvent(new h.w.Event('fptbn-admin-logout'));h.w.sessionStorage.setItem('fptbnAdminToken','new-admin');
    release({ok:true,json:async()=>reportFixture()});await settle();
    assert.equal(h.doc.getElementById('usageReport').children.length,0);assert.equal(h.doc.getElementById('usageFilters').elements.namedItem('teacherId').options.length,1);
    assert.equal(h.doc.getElementById('usageExport').disabled,true);
});
test('teacher and class labels are rendered as text in reports/options, including printable evidence',async t=>{
    const h=fixture(t),data=reportFixture();data.teacher_options[0].full_name='<img src=x onerror=alert(1)>';data.sessions[0].teacher_name='<script>bad()</script>';data.teachers[0].teacher_name='<img src=x>';
    h.w.fetch=async()=>({ok:true,json:async()=>data});h.open();await settle();
    assert.equal(h.doc.querySelector('#usageReport img'),null);assert.equal(h.doc.querySelector('#usageReport script'),null);assert.equal(h.doc.querySelector('#usageFilters select img'),null);
    assert.match(h.doc.getElementById('usageReport').textContent,/<script>bad/);
});
