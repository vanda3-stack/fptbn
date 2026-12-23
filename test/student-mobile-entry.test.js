const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup({capture = 'unsupported', duplicate = false, userAgent = ''} = {}) {
    const elements = {}, handlers = {}, sent = [], events = [], alerts = [], lifecycle = {};
    const element = id => elements[id] ||= {value: '', textContent: '', disabled: false, style: {},
        addEventListener(type, fn) {this[type] = fn;}, focus() {}};
    let captures = 0;
    const track = {getSettings: () => ({displaySurface: 'monitor'}), addEventListener() {}};
    const stream = {active: true, getVideoTracks: () => [track], getTracks: () => [track]};
    const socket = {connected: true, on(name, fn) {handlers[name] = fn;}, emit(name, data) {sent.push({name, data});}};
    function listen(name,fn){
        const previous=lifecycle[name];
        lifecycle[name]=previous ? (...args)=>{previous(...args);fn(...args);} : fn;
    }
    const context = {performance, setInterval() {}, queueMicrotask, io: () => socket, navigator: capture === 'unsupported' ? {maxTouchPoints: 5} : {userAgent, maxTouchPoints: 5, mediaDevices: {getDisplayMedia() {}}},
        FPTBNScreenCapture: {async capture() {captures++; if (capture === 'not-supported') throw Object.assign(new Error('Unsupported'), {name: 'NotSupportedError'}); if (capture === 'denied') throw Object.assign(new Error('Permission denied'), {name: 'NotAllowedError'}); return stream;}},
        document: {getElementById: element, addEventListener:listen},
        window: {addEventListener:listen, dispatchEvent(event) {events.push(event);}},
        CustomEvent: class {constructor(type, options) {this.type = type; this.detail = options.detail;}},
        console: {log() {}, error() {}, warn() {}}, alert(message) {alerts.push(message);},
        fetch: async url => ({ok: true, json: async () => url.endsWith('/session-check') ? {success: true, alreadyActive: duplicate} : {success: true, student: {id: 1, student_code: 'FBN12345', full_name: 'HS', class_id: 1, class_code: '9A3', school_year: '2026-2027'}}})};
    vm.createContext(context);
    vm.runInContext(fs.readFileSync('public/js/student.js', 'utf8'), context);
    element('studentCode').value = 'FBN12345';
    return {context, element, handlers, sent, events, alerts, lifecycle, socket, get captures() {return captures;}};
}

test('unsupported mobile browser enters class and gets tabs without advertising a live student screen', async () => {
    const h = setup();
    assert.equal(h.element('shareButton').textContent, 'Vào lớp học →');
    await h.element('shareButton').click();
    assert.equal(h.captures, 0);
    assert(h.sent.some(event => event.name === 'student-join'));
    assert.equal(h.element('joinPage').style.display, 'none');
    assert.equal(h.element('classroom').style.display, 'block');
    h.handlers['class-info']({classCode: '9A3', teacherOnline: true});
    assert(h.events.some(event => event.type === 'student-portal-access' && event.detail === true));
    assert(!h.sent.some(event => event.name === 'screen-ready'));
    assert.match(h.element('studentStatus').textContent, /Chưa chia sẻ màn hình/);
});

test('desktop still captures a full screen and registers it as ready after room confirmation', async () => {
    const h = setup({capture: 'supported'});
    await h.element('shareButton').click();
    assert.equal(h.captures, 1);
    h.handlers['class-info']({classCode: '9A3'});
    assert(h.sent.some(event => event.name === 'screen-ready'));
    assert(h.events.some(event => event.type === 'student-portal-access' && event.detail === true));
});

test('desktop permission rejection and duplicate sessions cannot enter class through the mobile fallback', async () => {
    for (const options of [{capture: 'denied'}, {duplicate: true}]) {
        const h = setup(options);
        await h.element('shareButton').click();
        assert(!h.sent.some(event => event.name === 'student-join'));
        assert(!h.events.some(event => event.detail === true));
        assert.equal(h.element('shareButton').disabled, false);
    }
});


test('a browser exposing an unavailable capture API can still enter without a student screen', async () => {
    const h = setup({capture: 'not-supported'});
    await h.element('shareButton').click();
    assert.equal(h.captures, 1);
    h.handlers['class-info']({classCode: '9A3'});
    assert(h.sent.some(event => event.name === 'student-join'));
    assert(!h.sent.some(event => event.name === 'screen-ready'));
    assert(h.events.some(event => event.type === 'student-portal-access' && event.detail === true));
});


test('view-only tablets rejoin after a transport reconnect and resend device hints', async () => {
 const h=setup();await h.element('shareButton').click();
 h.handlers.connect();
 const joins=h.sent.filter(event=>event.name==='student-join');
 assert.equal(joins.length,2);
 assert.equal(joins[0].data.device.maxTouchPoints,5);
 assert.equal(joins[1].data.device.maxTouchPoints,5);
 assert.equal(h.captures,0);
});

test('teacher outage preserves the student screen and portal, and a shared network reconnect resumes automatically',async()=>{
 const h=setup({capture:'supported'});await h.element('shareButton').click();
 h.context.Event=class {constructor(type){this.type=type;}};
 const token='a'.repeat(64);h.handlers['class-info']({classCode:'9A3',teacherOnline:true,resumeToken:token});
 const stream=vm.runInContext('screenStream',h.context);
 h.handlers['teacher-offline']();
 assert.equal(vm.runInContext('joinedClass',h.context),true);
 assert.equal(vm.runInContext('screenStream',h.context),stream);
 assert.equal(h.events.filter(e=>e.type==='student-portal-access'&&e.detail===false).length,0);
 h.socket.connected=false;h.handlers.disconnect('transport close');h.socket.connected=true;h.handlers.connect();
 assert.equal(h.sent.filter(e=>e.name==='student-join').at(-1).data.resumeToken,token);
 h.handlers['class-info']({classCode:'9A3',teacherOnline:false,resumeToken:token});
 h.handlers['teacher-online']();
 assert.match(h.element('studentStatus').textContent,/GV đang trực tuyến/);
 assert.equal(h.captures,1);assert.equal(h.alerts.length,0);
});


test('first login waits for socket startup and then proceeds without a server-error alert',async()=>{
 const h=setup();let waited=0;
 vm.runInContext('socket.connected=false',h.context);
 h.context.FPTBNConnection={waitForSocket:async()=>{waited++;vm.runInContext('socket.connected=true',h.context)},json:async(url,opts)=>(await h.context.fetch(url,opts)).json()};
 await h.element('shareButton').click();
 assert.equal(waited,1);assert(h.sent.some(e=>e.name==='student-join'));assert.equal(h.alerts.length,0);
});

test('a delayed desktop login requests a fresh click before capture when activation has expired',async()=>{
 const h=setup({capture:'supported'});let next;
 h.context.navigator.userActivation={isActive:false};
 h.context.document.createElement=()=>({remove(){}});
 h.element('status').append=b=>next=b;
 // Use the actual status element id from the student document.
 vm.runInContext('statusBox.append=b=>globalThis.continueCapture=b',h.context);
 const pending=h.element('shareButton').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.captures,0);assert(h.context.continueCapture);
 h.context.continueCapture.onclick();await pending;
 assert.equal(h.captures,1);assert(h.sent.some(e=>e.name==='student-join'));assert.equal(h.alerts.length,0);
});

test('iPad returns to the existing classroom and reconnects on visibility restore', async () => {
    const h = setup();
    await h.element('shareButton').click();
    h.socket.connected = false;
    h.handlers.disconnect('ping timeout');
    let attempts = 0;
    h.socket.connect = () => {attempts++;h.socket.connected = true;h.handlers.connect();};
    h.context.document.hidden = true;
    h.lifecycle.visibilitychange();
    assert.equal(attempts, 0);
    h.context.document.hidden = false;
    h.lifecycle.visibilitychange();
    assert.equal(attempts, 1);
    assert.equal(h.sent.filter(event => event.name === 'student-join').length, 2);
    assert.equal(h.element('classroom').style.display, 'block');
    assert.equal(h.alerts.length, 0);
});

test('an iPad, iPhone or Android tablet that declines capture can still enter class without a live screen', async () => {
    for (const userAgent of ['Mozilla/5.0 (Macintosh) Safari', 'Mozilla/5.0 (iPhone) Safari', 'Mozilla/5.0 (Linux; Android 15) Chrome']) {
        const h = setup({capture: 'denied', userAgent});
        await h.element('shareButton').click();
        assert.equal(h.captures, 1);
        assert(h.sent.some(event => event.name === 'student-join'));
        h.handlers['class-info']({classCode: '9A3'});
        assert(!h.sent.some(event => event.name === 'screen-ready'));
        assert.match(h.element('studentStatus').textContent, /Chưa chia sẻ màn hình/);
        assert.equal(h.alerts.length, 0);
    }
});
