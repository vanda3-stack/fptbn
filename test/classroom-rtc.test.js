'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const {JSDOM} = require('jsdom');
const read = name => fs.readFileSync('public/js/' + name + '.js', 'utf8');

function clock() {
    let id = 0, now = 0;
    const tasks = new Map();
    return {
        setTimeout(fn, delay) {const key = ++id; tasks.set(key, {fn, at: now + delay}); return key;},
        clearTimeout(key) {tasks.delete(key);},
        setInterval(fn, delay) {const key = ++id; tasks.set(key, {fn, at: now + delay, delay}); return key;},
        clearInterval(key) {tasks.delete(key);},
        async advance(ms) {
            const end = now + ms;
            for (let i = 0; i < 10000; i++) {
                const next = [...tasks].filter(([, task]) => task.at <= end).sort((a,b) => a[1].at-b[1].at)[0];
                if (!next) break;
                const [key, task] = next; now = task.at;
                if (task.delay) task.at += task.delay; else tasks.delete(key);
                await task.fn(); await Promise.resolve();
            }
            now = end;
        },
        tasks
    };
}
function peerClass() {
    return class Peer {
        constructor() {this.connectionState = 'new';this.signalingState = 'stable';this.iceConnectionState = 'new';this.candidates = [];this.frames = 0;this.senders = [];}
        addTransceiver() {}
        addTrack(track) {this.senders.push({track});}
        async createOffer() {return {type:'offer',sdp:'synthetic offer'};}
        async createAnswer() {return {type:'answer',sdp:'synthetic answer'};}
        async setLocalDescription(sdp) {this.localDescription=sdp;this.signalingState=sdp.type==='offer'?'have-local-offer':'stable';}
        async setRemoteDescription(sdp) {if (this.remoteGate) await this.remoteGate;this.remoteDescription=sdp;this.signalingState=sdp.type==='offer'?'have-remote-offer':'stable';}
        async addIceCandidate(candidate) {assert.notEqual(this.connectionState,'closed');this.candidates.push(candidate);}
        async getStats() {return new Map([['v',{type:'inbound-rtp',kind:'video',framesDecoded:this.frames}]]);}
        close() {this.connectionState='closed';this.closed=true;}
    };
}
function fixture(role, exam=false) {
    const page=role==='teacher'?'x.html':exam?'exam.html':'index.html';
    const dom = new JSDOM(fs.readFileSync('public/'+page,'utf8'), {url:'http://localhost/',runScripts:'outside-only'});
    const w=dom.window, timers=clock(), listeners=new Map(), sent=[];
    w.console={log(){},warn(){},error(){}};
    Object.assign(w,timers);
    w.HTMLMediaElement.prototype.play=()=>Promise.resolve();
    w.HTMLMediaElement.prototype.pause=()=>{};
    w.RTCPeerConnection=peerClass();
    w.FPTBN_EXAM_MODE=exam;
    w.io=options=>{assert.equal(options.tryAllTransports,true);return {connected:true,id:role,on:(event,fn)=>listeners.set(event,fn),emit:(event,data)=>sent.push({event,data})};};
    w.eval(read('classroom-rtc'));
    w.eval(read(role)+ (role==='teacher'?`
        window.api={connectToStudent,sendTeacherScreen,scheduleStudentRetry,closeStudentPeer,closeTeacherPeer,stopTeacherShare,
        studentPeers,teacherPeers,studentNames,studentRetryTimers,studentRetryCounts,studentConnectTimeouts,
        setStream:s=>teacherStream=s};`:`
        window.api={answerStudentScreen,answerTeacherScreen,answerExamStudentScreen,closeStudentPeer,closeTeacherPeer,
        examStudentPeers,pendingIce,getStudentPeer:()=>studentPeer,getTeacherPeer:()=>teacherPeer,setStream:s=>screenStream=s};`));
    return {w,api:w.api,listeners,sent,timers,close:()=>dom.window.close()};
}
const capture=()=>({active:true,getTracks:()=>[{stop(){}}],getVideoTracks:()=>[{stop(){}}]});
const offer=(id,from='t')=>({from,type:'student-screen',negotiationId:id,sdp:{type:'offer',sdp:id}});

test('duplicate ready/list messages keep one peer and one offer, including while connected',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');
        await Promise.all([f.api.connectToStudent('s'),f.api.connectToStudent('s')]);
        const peer=f.api.studentPeers.get('s');
        assert.equal(f.sent.filter(x=>x.event==='webrtc-offer').length,1);
        peer.connectionState='connected';peer.onconnectionstatechange();
        await f.listeners.get('student-screen-ready')({id:'s',name:'HS'});
        assert.equal(f.api.studentPeers.get('s'),peer);assert(!peer.closed);
    } finally {f.close();}
});

test('ontrack and connected with zero decoded frames stay pending and still retry',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');f.listeners.get('student-screen-ready')({id:'s',name:'HS'});
        await new Promise(setImmediate);
        const peer=f.api.studentPeers.get('s');
        peer.ontrack({streams:[{}]});peer.connectionState='connected';peer.onconnectionstatechange();
        assert.equal(peer.screenHasFrame,false);assert.equal(f.api.studentConnectTimeouts.size,1);
        assert.match(f.w.document.getElementById('status-s').textContent,/chờ hình/);
        await f.timers.advance(16000);
        assert.notEqual(f.api.studentPeers.get('s'),peer);
    } finally {f.close();}
});

test('first decoded frame marks viewing; a static screen does not trigger a false restart',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');f.listeners.get('student-screen-ready')({id:'s',name:'HS'});
        await new Promise(setImmediate);
        const peer=f.api.studentPeers.get('s');peer.ontrack({streams:[{}]});peer.frames=1;
        await f.timers.advance(1000);
        assert.equal(peer.screenHasFrame,true);assert.equal(f.api.studentConnectTimeouts.size,0);
        assert.match(f.w.document.getElementById('status-s').textContent,/Đang xem/);
        await f.timers.advance(90000);
        assert.equal(f.api.studentPeers.get('s'),peer);
    } finally {f.close();}
});

test('brief network interruption recovers without destroying peer; prolonged interruption retries',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');await f.api.connectToStudent('s');
        const p=f.api.studentPeers.get('s');p.connectionState='disconnected';p.onconnectionstatechange();
        await f.timers.advance(4000);p.connectionState='connected';p.onconnectionstatechange();
        await f.timers.advance(4000);assert.equal(f.api.studentPeers.get('s'),p);
        p.connectionState='disconnected';p.onconnectionstatechange();
        await f.timers.advance(8000);assert.notEqual(f.api.studentPeers.get('s'),p);
    } finally {f.close();}
});

test('retry continues slowly after three failures and stops when sharing ends',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');await f.api.connectToStudent('s');
        f.api.studentRetryCounts.set('s',3);f.api.scheduleStudentRetry('s',1);
        const first=f.api.studentPeers.get('s');await f.timers.advance(19999);assert.equal(f.api.studentPeers.get('s'),first);
        await f.timers.advance(5001);assert.notEqual(f.api.studentPeers.get('s'),first);
        f.listeners.get('student-screen-stopped')({id:'s'});await f.timers.advance(90000);
        assert(!f.api.studentPeers.has('s'));assert(!f.api.studentRetryTimers.has('s'));
    } finally {f.close();}
});

test('teacher outgoing video retries independently of Socket.IO and stops with capture',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');f.api.setStream(capture());await f.api.sendTeacherScreen('s');
        const p=f.api.teacherPeers.get('s');await f.api.sendTeacherScreen('s');assert.equal(f.api.teacherPeers.get('s'),p);
        p.connectionState='failed';p.onconnectionstatechange();await f.timers.advance(1000);
        const next=f.api.teacherPeers.get('s');assert.notEqual(next,p);assert(p.closed);
        f.listeners.get('webrtc-retry')({from:'s',type:'teacher-screen',negotiationId:p.negotiationId});assert(!next.retryTimer);
        f.listeners.get('webrtc-retry')({from:'s',type:'teacher-screen',negotiationId:next.negotiationId});assert(next.retryTimer);
        f.api.stopTeacherShare();await f.timers.advance(90000);assert.equal(f.api.teacherPeers.size,0);
    } finally {f.close();}
});

test('student preserves ICE preceding an offer and rejects stale negotiation packets',async()=>{
    for(const exam of [false,true]) {
        const f=fixture('student',exam);try {
            f.api.setStream(capture());
            await f.listeners.get('webrtc-ice')({...offer('old'),candidate:{id:'old'}});
            await f.listeners.get('webrtc-ice')({...offer('new'),candidate:{id:'early'}});
            await f.api.answerStudentScreen(offer('new'));
            const p=exam?f.api.examStudentPeers.get('t'):f.api.getStudentPeer();
            assert.deepEqual(p.candidates.map(x=>x.id),['early']);
            await f.listeners.get('webrtc-ice')({...offer('old'),candidate:{id:'late-old'}});
            assert.equal(p.candidates.length,1);
        } finally {f.close();}
    }
});

test('overlapping student answers cannot send an old answer on a replacement peer',async()=>{
    const f=fixture('student');try {
        f.api.setStream(capture());let release;
        const base=f.w.RTCPeerConnection;let calls=0;
        f.w.RTCPeerConnection=class extends base {constructor(){super();if(++calls===1)this.remoteGate=new Promise(r=>release=r);}};
        const old=f.api.answerStudentScreen(offer('old'));await Promise.resolve();
        await f.api.answerStudentScreen(offer('new'));release();await old;
        const answers=f.sent.filter(x=>x.event==='webrtc-answer');assert.equal(answers.length,1);assert.equal(answers[0].data.negotiationId,'new');
    } finally {f.close();}
});

test('EXAM proctors retain separate peers when one teacher retries',async()=>{
    const f=fixture('student',true);try {
        f.api.setStream(capture());await f.api.answerStudentScreen(offer('a','t1'));await f.api.answerStudentScreen(offer('b','t2'));
        const second=f.api.examStudentPeers.get('t2');await f.api.answerStudentScreen(offer('c','t1'));
        assert.equal(f.api.examStudentPeers.get('t2'),second);assert(!second.closed);
    } finally {f.close();}
});

test('student requests recovery when teacher transport connects but no frame is decoded',async()=>{
    const f=fixture('student');try {
        const existingTimers=[...f.timers.tasks.keys()];
        await f.api.answerTeacherScreen({...offer('v'),type:'teacher-screen'});
        const p=f.api.getTeacherPeer();p.ontrack({streams:[{}]});p.connectionState='connected';p.onconnectionstatechange();
        assert.equal(f.w.document.getElementById('waitingTeacher').style.display,'block');
        await f.timers.advance(15000);
        const request=f.sent.find(x=>x.event==='webrtc-retry');assert.equal(request.data.negotiationId,'v');
        p.frames=1;await f.timers.advance(1000);assert.equal(f.w.document.getElementById('waitingTeacher').style.display,'none');
        f.api.closeTeacherPeer();assert.deepEqual([...f.timers.tasks.keys()],existingTimers);
    } finally {f.close();}
});

test('server relays negotiation ids and restricts retry requests to a student and teacher in the same class',()=>{
    const source=fs.readFileSync('server.js','utf8'),events=new Map(),sent=[];
    const target={data:{role:'teacher',classCode:'8A3'},emit:(event,data)=>sent.push({event,data})};
    const socket={id:'s',data:{role:'student',classCode:'8A3'},on:(name,fn)=>events.set(name,fn)};
    const start=source.indexOf('function canSignalTarget('),end=source.indexOf('// TEACHER REQUESTS STUDENT STREAM QUALITY',start);
    vm.runInNewContext(source.slice(start,end),{socket,io:{sockets:{sockets:new Map([['t',target]])}},normalizeClassCode:x=>x,console:{warn(){}}});
    for(const event of ['webrtc-offer','webrtc-answer','webrtc-ice']) {
        events.get(event)({target:'t',type:'student-screen',negotiationId:'attempt',sdp:{},candidate:{}});
        assert.equal(sent.at(-1).data.negotiationId,'attempt');
    }
    const request={target:'t',type:'teacher-screen',negotiationId:'retry'};
    events.get('webrtc-retry')(request);assert.equal(sent.at(-1).event,'webrtc-retry');const n=sent.length;
    target.data.classCode='9A2';events.get('webrtc-retry')(request);assert.equal(sent.length,n);
    target.data.classCode='8A3';socket.data.role='teacher';events.get('webrtc-retry')(request);assert.equal(sent.length,n);
});


test('teacher receiver ignores stale answers and ICE from a replaced attempt',async()=>{
    const f=fixture('teacher');try {
        f.api.studentNames.set('s','HS');await f.api.connectToStudent('s');
        const old=f.api.studentPeers.get('s');await f.api.connectToStudent('s',true);
        const peer=f.api.studentPeers.get('s');
        await f.listeners.get('webrtc-answer')({from:'s',type:'student-screen',negotiationId:old.negotiationId,sdp:{type:'answer'}});
        assert.equal(peer.remoteDescription,undefined);
        await f.listeners.get('webrtc-ice')({from:'s',type:'student-screen',negotiationId:old.negotiationId,candidate:{id:'stale'}});
        assert.equal(peer.candidates.length,0);
        await f.listeners.get('webrtc-answer')({from:'s',type:'student-screen',negotiationId:peer.negotiationId,sdp:{type:'answer'}});
        assert.equal(peer.remoteDescription.type,'answer');
    } finally {f.close();}
});

test('a buffered frame during a disconnected state cannot cancel network recovery',async()=>{
    const f=fixture('teacher');try {
        f.listeners.get('student-screen-ready')({id:'s',name:'HS'});await new Promise(setImmediate);
        const peer=f.api.studentPeers.get('s');peer.ontrack({streams:[{}]});
        peer.connectionState='disconnected';peer.onconnectionstatechange();peer.frames=1;
        await f.timers.advance(1000);assert.equal(peer.screenHasFrame,false);assert(f.api.studentRetryTimers.has('s'));
    } finally {f.close();}
});

test('teacher video without any remote track still triggers student recovery requests',async()=>{
    const f=fixture('student');try {
        await f.api.answerTeacherScreen({...offer('no-track'),type:'teacher-screen'});
        const peer=f.api.getTeacherPeer();peer.connectionState='connected';peer.onconnectionstatechange();
        await f.timers.advance(30000);
        assert.equal(f.sent.filter(x=>x.event==='webrtc-retry').length,2);
    } finally {f.close();}
});
