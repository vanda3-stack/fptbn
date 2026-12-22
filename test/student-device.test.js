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

function roster({exam = false, token = 'valid', exits = new Map()} = {}) {
    const source = fs.readFileSync('server.js', 'utf8');
    const start = source.indexOf('app.get("/api/teacher/class-roster"');
    const end = source.indexOf('app.get("/api/teacher/classes"', start);
    let handler, result, code = 200;
    const context = {app: {get: (_path, fn) => handler = fn},
        classroomPresence: {recent:()=>exits}, teacherLoginTokens: new Map([['valid', {}]]), normalizeClassCode: value => value,
        students: new Map([
            ['exam', {studentId: 1, studentCode: 'FBN12345', name: 'HS', classCode: 'EXAM', device: 'iPad'}],
            ['exam-paused', {studentId: 2, classCode: 'EXAM', device: 'iPhone', connectionPaused: true}],
            ['class', {studentId: 1, classCode: '9A3', device: 'iPad', connectionPaused: true}],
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
