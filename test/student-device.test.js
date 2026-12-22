const test = require('node:test'), assert = require('node:assert/strict');
const identify = require('../lib/student-device');
const vm = require('node:vm'), fs = require('node:fs');

test('device labels distinguish iPad desktop mode, phones and Android tablets without guessing unknown devices', () => {
    for (const [ua, points, label] of [
        ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', 5, 'iPad'],
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit Safari/605.1', 5, 'iPad'],
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit Safari/605.1', 0, ''],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', 5, 'iPhone'],
        ['Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537', 5, 'Điện thoại Android'],
        ['Mozilla/5.0 (Linux; Android 15; Tablet) Chrome/140 Safari/537', 10, 'Máy tính bảng Android'],
        ['Mozilla/5.0 (Windows NT 10.0) Chrome/140', 10, ''],
        ['', 0, ''],
        ['unknown', 5, ''],
    ]) assert.equal(identify({'user-agent': ua}, {maxTouchPoints: points}), label);
    assert.equal(identify({'user-agent': 'Macintosh'}, {maxTouchPoints: '5'}), '');
    assert.equal(identify({'user-agent': 'Macintosh'}, {maxTouchPoints: 9999}), '');
});

function roster({exam = false, token = 'valid', paper = false, viewer = true, exits = new Map()} = {}) {
    const source = fs.readFileSync('server.js', 'utf8');
    const start = source.indexOf('app.get("/api/teacher/class-roster"');
    const end = source.indexOf('app.get("/api/teacher/classes"', start);
    let handler, result, code = 200;
    const context = {app: {get: (_path, fn) => handler = fn},
        classroomPresence: {recent:()=>exits, isViewer:()=>viewer}, teacherLoginTokens: new Map([['valid', {}]]), normalizeClassCode: value => value,
        students: new Map([
            ['exam', {studentId: 1, studentCode: 'FBN12345', name: 'HS', classCode: 'EXAM', device: 'iPad'}],
            ['exam-paused', {studentId: 2, classCode: 'EXAM', device: 'iPhone', connectionPaused: true}],
            ['class', {studentId: 1, pausedAt:123456789, paperActive:paper, classCode: '9A3', device: 'iPad', connectionPaused: true}],
            ['other', {studentId: 2, classCode: '9A4', device: 'iPhone'}],
        ]),
        db: {execute: async sql => sql.startsWith('SELECT c.id') ? [[{id: 1}]] : [[{id: 1, full_name: 'HS'}, {id: 2, full_name: 'HS ngoại tuyến'}]]},
        console};
    const listStart = source.indexOf('function getStudentList(');
    const listEnd = source.indexOf('// =====================================================\n// SOCKET.IO', listStart);
    vm.runInNewContext(source.slice(listStart, listEnd) + source.slice(start, end), context);
    const response = {status(value) {code = value; return this;}, json(value) {result = value;}};
    return handler({headers: {'x-teacher-token': token}, query: {classCode: exam ? 'EXAM' : '9A3'}}, response).then(() => ({result, code}));
}

test('class roster keeps paused devices without counting them as online', async () => {
    const {result} = await roster();
    assert.equal(result.students[0].device, 'iPad');
    assert.equal(result.students[0].online, false);
    assert.equal(result.students[0].connectionPaused, true);
    assert.equal(result.students[0].pausedAt,123456789);
    assert.equal(result.students[0].pausedSocketId,'class');
    assert.equal(result.students[1].device, '');
    assert.equal(result.students[1].online, false);
});

test('exam roster includes device hints and still requires a teacher session', async () => {
    const {result} = await roster({exam: true});
    assert.equal(result.students[0].device, 'iPad');
    assert.equal(result.students[0].online, true);
    assert.equal(result.students[1].online, false);
    assert.equal(result.students[1].connectionPaused, true);
    assert.equal((await roster({token: ''})).code, 401);
});

test('roster returns the latest departure only for absent students and does not duplicate mixed-room entries', async () => {
    const exit = {leftAt:123456789, leaveReason:'page', device:'iPhone'};
    const exits = new Map([[1, exit], [2, exit], [3, {...exit, id:3, full_name:'HS 3'}]]);
    const {result} = await roster({exits});
    assert.equal(result.students.length, 2);
    assert.equal(result.students[0].leftAt, undefined);
    assert.equal(result.students[0].connectionPaused, true);
    assert.equal(result.students[1].leftAt, exit.leftAt);
    assert.equal(result.students[1].online, false);
    assert.equal(result.students[1].device, 'iPhone');
    const exam = (await roster({exam:true, exits})).result;
    assert.deepEqual(Array.from(exam.students, s=>s.id), [1,2,3]);
    assert.equal(exam.students[2].leaveReason, 'page');
    assert.equal((await roster({exits, token:'invalid'})).code, 401);
});

test('a visible paper tab counts once without implying that screen sharing works', async () => {
    const {result} = await roster({paper:true});
    const student = result.students[0];
    assert.equal(student.paperActive, true);
    assert.equal(student.online, true);
    assert.equal(student.connectionPaused, false);
    assert.equal(student.screenReady, false);
    const other = (await roster({paper:true, viewer:false})).result.students[0];
    assert.equal(other.paperActive, false);
    assert.equal(other.online, false);
    assert.equal(other.connectionPaused, true);
    assert.equal(other.pausedSocketId, undefined);
});

test('paper activity respects classroom ownership, room type and teacher tab permissions', () => {
    const source = fs.readFileSync('server.js', 'utf8');
    const start = source.indexOf('app.post("/api/student/paper-presence"');
    const end = source.indexOf('app.post("/api/student/page-exit"', start);
    const student = {studentId:1, classCode:'9A3', resumeToken:'private'};
    const students = new Map([['student', student]]);
    const classroomPresence = require('../lib/classroom-presence')(students, () => {});
    let handler, allowed = false;
    vm.runInNewContext(source.slice(start,end), {app:{post:(url,fn)=>handler=fn},students,classroomPresence,
        studentTabAccess:{view:()=>({tabs:{print:allowed}})}});
    const report = (sequence, resumeToken='private') => handler({
        body:{socketId:'student', resumeToken, active:true, sequence}
    }, {sendStatus:code=>assert.equal(code,204), json:body=>assert.deepEqual(body,{reconnect:false})});
    report(1);
    assert(!student.paperActive);
    allowed = true;
    report(2, 'wrong');
    assert(!student.paperActive);
    for (const room of ['CLB','EXAM']) {
        student.classCode = room;
        report(3);
        assert(!student.paperActive);
    }
    student.classCode = '9A3';
    report(4);
    assert.equal(student.paperActive, true);
    allowed = false;
    report(5);
    assert.equal(student.paperActive, false);
});

test('teacher grid removes paused cards immediately, keeps only visible papers and restores one card on return', t => {
    const {JSDOM} = require('jsdom');
    const dom = new JSDOM(fs.readFileSync('public/x.html','utf8'), {runScripts:'outside-only'});
    t.after(()=>dom.window.close());
    const handlers = new Map();
    dom.window.io = () => ({on:(name, fn)=>handlers.set(name,fn), connected:true});
    dom.window.console.log = () => {};
    dom.window.eval(fs.readFileSync('public/js/teacher.js','utf8'));
    const {document} = dom.window;
    const count = () => document.getElementById('count').textContent;
    const cards = () => document.querySelectorAll('#students .student').length;
    const tablet = {id:'old', studentId:1, device:'iPad', name:'HS', screenReady:false};
    handlers.get('student-joined')(tablet);
    handlers.get('student-connection-paused')({...tablet, connectionPaused:true});
    assert.equal(cards(),0);
    assert.equal(count(),'0 học sinh');
    handlers.get('student-list')([{...tablet, connectionPaused:true}]);
    assert.equal(cards(),0);
    assert(!document.querySelector('.waiting-connection'));
    handlers.get('student-joined')(tablet);
    assert.equal(cards(),1);
    assert.equal(count(),'1 học sinh');
    handlers.get('student-connection-paused')({...tablet, connectionPaused:true});
    assert.equal(cards(),0);
    const visible = {...tablet, paperActive:true, connectionPaused:true};
    handlers.get('student-paper')(visible);
    assert.equal(count(),'1 học sinh');
    assert(document.querySelector('.paper-active'));
    handlers.get('student-list')([visible]);
    assert.equal(cards(),1);
    assert.match(document.querySelector('.student-activity').textContent,/Đề cương để in/);
    handlers.get('student-paper')({...visible, paperActive:false});
    assert.equal(cards(),0);
    assert.equal(count(),'0 học sinh');
    handlers.get('student-joined')({...tablet, id:'new', replacesId:'old'});
    assert.equal(cards(),1);
    assert.equal(count(),'1 học sinh');
    assert(!document.getElementById('student-old'));
    handlers.get('student-removed')({id:'new'});
    assert.equal(cards(),0);
    assert.equal(count(),'0 học sinh');
});
