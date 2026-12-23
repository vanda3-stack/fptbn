'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const express=require('express');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'../public');
const html=fs.readFileSync(path.join(root,'fanroc/index.html'),'utf8');
const script=fs.readFileSync(path.join(root,'fanroc/app.js'),'utf8');

function open(profile){
  const dom=new JSDOM(html,{url:'https://fptbnmonitor.online/fanroc/',runScripts:'outside-only'});
  const w=dom.window;
  for(const [key,value] of Object.entries(profile)) Object.defineProperty(w.navigator,key,{value,configurable:true});
  w.matchMedia=()=>({matches:true});
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.eval(script);
  return dom;
}
const profiles=[
  ['Mac Intel','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)','MacIntel',0,'macos'],
  ['Mac client hints','Mozilla/5.0','',0,'macos','macOS'],
  ['Windows','Mozilla/5.0 (Windows NT 10.0; Win64; x64)','Win32',0,'windows'],
  ['Windows touch','Mozilla/5.0 (Windows NT 10.0; Win64; x64)','Win32',10,'windows'],
  ['iPad desktop mode','Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)','MacIntel',5,null],
  ['iPhone','Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)','iPhone',5,null],
  ['Android','Mozilla/5.0 (Linux; Android 14)','Linux armv8l',5,null],
  ['Linux','Mozilla/5.0 (X11; Linux x86_64)','Linux x86_64',0,null],
];
for(const [name,userAgent,platform,maxTouchPoints,expected,hint] of profiles){
  test(`FANROC prioritizes appropriate installer: ${name}`,()=>{
    const dom=open({userAgent,platform,maxTouchPoints,...(hint?{userAgentData:{platform:hint}}:{})});
    try{
      const d=dom.window.document;
      const first=d.querySelector('.download-grid').firstElementChild;
      if(expected){
        assert.equal(first.id,'card-'+expected);
        assert.equal(d.querySelector('[role=tab]').id,'tab-'+expected);
        assert.equal(d.querySelector('[role=tab][aria-selected=true]').id,'tab-'+expected);
        assert.equal(d.querySelector('#recommended-'+expected).hidden,false);
        assert.equal(d.querySelector('#quick-download').href,'https://github.com/ThingEdu/thingbot-sim/releases/download/fanroc-v0.9.8/'+(expected==='macos'?'TiFa_0.9.8_universal.dmg':'TiFa_0.9.8_x64-setup.exe'));
        // Keyboard navigation follows the reordered, visible tab sequence.
        d.querySelector('[role=tab]').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
        assert.equal(d.querySelectorAll('[role=tab]')[1].getAttribute('aria-selected'),'true');
        d.querySelector('[data-install='+expected+']').click();
        assert.equal(d.querySelector('#install-'+expected).hidden,false);
      }else{
        assert.equal(d.querySelectorAll('.is-recommended').length,0);
        assert.equal(d.querySelector('#quick-download').getAttribute('href'),'#tai-phan-mem');
        assert.equal(d.querySelector('#mobile-notice').hidden,name==='Linux');
      }
      d.querySelector('#error-search').value='zz-no-such-error';
      d.querySelector('#error-search').dispatchEvent(new dom.window.Event('input'));
      assert.equal(d.querySelector('#error-empty').hidden,false);
    }finally{dom.window.close();}
  });
}

test('FANROC static route redirects /fanroc, serves assets and retains all local links under /fanroc/',async()=>{
  const app=express();
  app.use(express.static(root));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    const redirect=await fetch(base+'/fanroc',{redirect:'manual'});
    assert.equal(redirect.status,301);
    assert.equal(redirect.headers.get('location'),'/fanroc/');
    const page=await fetch(base+'/fanroc/');
    assert.equal(page.status,200);
    const dom=new JSDOM(await page.text(),{url:base+'/fanroc/'});
    try{
      const d=dom.window.document;
      assert.equal(d.querySelector('link[rel=canonical]').href,'https://fptbnmonitor.online/fanroc');
      assert.equal(d.querySelector('.school-logo').alt,'FPT Schools');
      const downloads=[...d.querySelectorAll('a[href*="/releases/download/"]')];
      assert.equal(downloads.length,3);
      for(const a of downloads) assert.match(a.href,/\/fanroc-v0\.9\.8\/TiFa_0\.9\.8_(x64-setup\.exe|x64_en-US\.msi|universal\.dmg)$/);
      const urls=new Set([...d.querySelectorAll('[src],link[href],a[href]')].map(n=>n.getAttribute('src')||n.getAttribute('href')).filter(u=>u&&!u.startsWith('#')&&!/^[a-z][a-z\d+.-]*:/i.test(u)));
      for(const url of urls){
        const r=await fetch(new URL(url,base+'/fanroc/'));
        assert.equal(r.status,200,url);
        assert.ok((await r.arrayBuffer()).byteLength>0,url);
      }
    }finally{dom.window.close();}
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('FANROC links open the correct competition guide and match issues are searchable',()=>{
  const dom=open({userAgent:'Android',platform:'Linux',maxTouchPoints:5});
  try{
    const w=dom.window,d=w.document;
    for(const id of ['to-chuc-thi','thi-lan','thi-online']){
      const guide=d.getElementById(id);
      assert.equal(guide.open,false);
      d.querySelector('.match-links a[href="#'+id+'"]').click();
      assert.equal(guide.open,true);
      guide.open=false;
    }
    w.history.replaceState(null,'','#thi-online');
    w.dispatchEvent(new w.Event('hashchange'));
    assert.equal(d.getElementById('thi-online').open,true);
    assert.match(d.getElementById('thi-online').textContent,/6 ký tự/);
    assert.match(d.getElementById('thi-online').textContent,/không tính vào giải/);
    assert.match(d.getElementById('thi-lan').textContent,/địa chỉ IP/);
    assert.ok(d.querySelector('#to-chuc-thi a[href="https://tifa.thing.io.vn/giai/"]'));
    d.querySelector('[data-error-filter="match"]').click();
    const input=d.getElementById('error-search');
    input.value='phong lan';
    input.dispatchEvent(new w.Event('input'));
    const results=d.querySelectorAll('[data-error-group]:not([hidden])');
    assert.equal(results.length,1);
    assert.equal(results[0].dataset.errorGroup,'match');
  }finally{dom.window.close();}
});

test('FANROC practice guide and landing page point to the same TiFa installers',()=>{
  const landing=new JSDOM(html);
  const guide=new JSDOM(fs.readFileSync(path.join(root,'fanroc/huong-dan.html'),'utf8'));
  try{
    const urls=dom=>[...new Set([...dom.window.document.querySelectorAll('a[href*="/releases/"]')].map(a=>a.href))].sort();
    assert.deepEqual(urls(guide),urls(landing));
    assert.ok(urls(landing).includes('https://github.com/ThingEdu/thingbot-sim/releases/tag/fanroc-v0.9.8'));
  }finally{landing.window.close();guide.window.close();}
});
