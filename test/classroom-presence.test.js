'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const presence = require('../lib/classroom-presence');

function setup() {
    const student = {screenReady: true};
    const students = new Map([['old', student]]);
    const events = [], timers = new Map();
    const tracker = presence(students, (event, id) => events.push([event, id]), {
        schedule(fn, delay) {const timer = {};timers.set(timer, {fn, delay});return timer;},
        cancel(timer) {timers.delete(timer);}
    });
    return {student, students, events, timers, tracker};
}

test('Safari suspension retains attendance and a replacement connection cancels cleanup', () => {
    const {student, students, events, timers, tracker} = setup();
    tracker.disconnect('old', 'ping timeout');
    assert.equal(students.get('old'), student);
    assert.equal(student.connectionPaused, true);
    assert.equal(student.screenReady, false);
    assert.deepEqual(events, [['student-connection-paused', 'old']]);
    const [{fn, delay}] = timers.values();
    assert.equal(delay, 60 * 60 * 1000);
    tracker.remove('old');
    students.set('new', {screenReady: false});
    assert.equal(timers.size, 0);
    fn(); // A stale cleanup cannot remove a replacement or issue an alert.
    assert.equal(students.size, 1);
    assert(students.has('new'));
    assert.equal(events.length, 1);
});

test('unconfirmed closure expires quietly; explicit logout sends a leave alert', () => {
    const suspended = setup();
    suspended.tracker.disconnect('old', 'transport close');
    const [{fn}] = suspended.timers.values();
    fn();
    assert.equal(suspended.students.size, 0);
    assert.deepEqual(suspended.events, [['student-connection-paused', 'old'], ['student-removed', 'old']]);
    const explicit = setup();
    explicit.tracker.disconnect('old', 'client namespace disconnect');
    assert.equal(explicit.students.size, 0);
    assert.deepEqual(explicit.events, [['student-left', 'old']]);
    assert.equal(explicit.timers.size, 0);
});

function lesson(classCode = '9A3') {
    const env = setup();
    const login = {teacherId:7};
    Object.assign(env.student, {classCode, studentId:42, resumeToken:'private', device:'iPad'});
    env.tracker.openRoster(classCode, 'teacher', login);
    return {...env, login, exits:()=>env.tracker.recent(classCode, login)};
}

test('page exit requires the original socket and token, even after a transport close', () => {
    const {tracker, students, events, timers, exits} = lesson();
    tracker.disconnect('old', 'transport close');
    const [{fn}] = timers.values();
    for (const token of [undefined, '', 'incorrect', ['private']]) {
        assert.equal(tracker.pageExit('old', token), false);
    }
    assert.equal(exits().size, 0);
    assert(students.has('old'));
    assert.equal(tracker.pageExit('old', 'private'), true);
    assert.equal(timers.size, 0);
    assert.equal(students.size, 0);
    assert.equal(exits().get(42).leaveReason, 'page');
    assert.equal(exits().get(42).device, 'iPad');
    assert(exits().get(42).leftAt > 0);
    assert(!('resumeToken' in exits().get(42)));
    students.set('new', {studentId:42, classCode:'9A3', resumeToken:'private'});
    tracker.joined('9A3', '42');
    assert.equal(tracker.pageExit('old', 'private'), false);
    fn();
    assert.equal(exits().size, 0);
    assert(students.has('new'));
    assert.deepEqual(events.map(e=>e[0]), ['student-connection-paused','student-removed']);
});

test('recent departures belong only to the active lesson and its authenticated viewers', () => {
    const {tracker, login, exits} = lesson();
    tracker.disconnect('old', 'client namespace disconnect');
    assert.equal(exits().get(42).leaveReason, 'logout');
    assert.equal(tracker.recent('9A3', {...login}).size, 0);
    assert.equal(tracker.recent('9A4', login).size, 0);
    tracker.closeRoster('9A3', 'teacher');
    assert.equal(exits().size, 0);
    tracker.openRoster('9A3', 'reconnected', login);
    assert.equal(exits().size, 1);
    tracker.closeRoster('9A3', 'reconnected', true);
    tracker.openRoster('9A3', 'next', login);
    assert.equal(exits().size, 0);
});

test('a temporary disconnect becomes a timeout only when the retention period expires', () => {
    const {tracker, timers, exits} = lesson();
    tracker.disconnect('old', 'ping timeout');
    assert.equal(exits().size, 0);
    const [{fn}] = timers.values();
    fn();
    assert.equal(exits().get(42).leaveReason, 'timeout');
});

test('exam exits stay visible to other active proctors until the last one ends the lesson', () => {
    const {student, tracker, exits} = lesson('EXAM');
    const other = {teacherId:8};
    Object.assign(student, {name:'HS', originalClassCode:'9A3', studentCode:'FBN00042'});
    tracker.openRoster('EXAM', 'second', other);
    tracker.pageExit('old', 'private');
    tracker.closeRoster('EXAM','teacher',true);
    assert.equal(exits().size, 0);
    const exit = tracker.recent('EXAM', other).get(42);
    assert.equal(exit.original_class, '9A3');
    assert.equal(exit.student_code, 'FBN00042');
    assert.equal(exit.id, 42);
    assert(!('resumeToken' in exit));
    tracker.closeRoster('EXAM','second',true);
    tracker.openRoster('EXAM','third',other);
    assert.equal(tracker.recent('EXAM', other).size, 0);
});

test('paper tab check-ins expire independently of the paused socket and never restore video', () => {
    const {tracker, timers, student, events, exits} = lesson();
    tracker.disconnect('old','transport close');
    assert.equal(tracker.paperReport('old', 'wrong', true, 1), null);
    assert.equal(tracker.paperReport('old', 'private', 'true', 1), null);
    assert.equal(tracker.paperReport('other', 'private', true, 1), null);
    assert.deepEqual(tracker.paperReport('old','private',true,1), {reconnect:true});
    assert.equal(student.paperActive, true);
    assert.equal(student.connectionPaused, true);
    assert.equal(student.screenReady, false);
    const expiry = () => [...timers.values()].find(t => t.delay === 35000).fn;
    const stale = expiry();
    tracker.paperReport('old','private',true,2);
    stale();
    assert.equal(student.paperActive, true);
    assert.equal(events.filter(([name])=>name==='student-paper').length, 1);
    expiry()();
    assert.equal(student.paperActive, false);
    assert.equal(student.connectionPaused, true);
    assert.equal(exits().size, 0);
    assert.equal(events.at(-1)[0], 'student-paper');
});

test('hidden, reordered or late paper reports cannot resurrect a closed or replaced tab', () => {
    const {tracker, student, timers, events, exits} = lesson();
    assert.deepEqual(tracker.paperReport('old','private',true,1), {reconnect:false});
    const [{fn}] = timers.values();
    tracker.paperReport('old','private',false,3);
    assert.equal(timers.size, 0);
    assert.equal(tracker.paperReport('old','private',true,2), null);
    assert.equal(student.paperActive, false);
    tracker.paperReport('old','private',true,4);
    tracker.pageExit('old','private');
    assert.equal(timers.size, 0);
    fn();
    assert.equal(tracker.paperReport('old','private',true,5), null);
    assert.equal(events.at(-1)[0], 'student-removed');
    assert.equal(exits().get(42).leaveReason, 'page');
});

test('socket plus beacon on page exit produce one removal and one dated roster entry', () => {
    const {tracker, exits, events, timers} = lesson();
    tracker.paperReport('old','private',true,1);
    assert.equal(tracker.pageExit('old','private'), true);
    tracker.disconnect('old','server namespace disconnect');
    assert.equal(tracker.pageExit('old','private'), false);
    assert.equal(timers.size, 0);
    assert.equal(exits().size, 1);
    assert.equal(exits().get(42).leftSocketId, 'old');
    assert.equal(exits().get(42).leaveReason, 'page');
    assert.equal(events.filter(([event])=>event==='student-removed').length, 1);
});

test('silent transport close allows recovery, then records a timeout instead of a confirmed page exit', () => {
    const {tracker, exits, students, timers} = lesson();
    tracker.disconnect('old','transport close');
    const [{fn, delay}] = timers.values();
    assert.equal(delay,40000);
    assert(students.has('old'));
    assert.equal(exits().size,0);
    fn();
    assert(!students.has('old'));
    assert.equal(exits().get(42).leaveReason,'timeout');
    assert.equal(exits().get(42).leftSocketId,'old');
});

test('a suspended paper viewer refreshes the cleanup timer until the page actually closes', () => {
    const {tracker, exits, timers} = lesson();
    tracker.disconnect('old','transport close');
    const [cleanup] = timers.keys();
    let refreshed = 0;
    cleanup.refresh = () => { refreshed++; };
    tracker.paperReport('old','private',true,1);
    tracker.paperReport('old','private',true,2);
    tracker.paperReport('old','private',false,3);
    assert.equal(refreshed,2);
    assert.equal(exits().size,0);
    tracker.pageExit('old','private');
    assert.equal(timers.size,0);
    assert.equal(exits().get(42).leaveReason,'page');
});

test('iPad backgrounding pauses the card without ending the lesson and foregrounding restores it', () => {
    const {tracker, student, students, events, exits} = lesson();
    student.screenReady = false;
    tracker.paperReport('old','private',true,1,false);
    tracker.paperReport('old','private',false,2,true);
    assert(student.hiddenAt > 0);
    assert.equal(student.paperActive,false);
    assert.equal(students.size,1);
    assert.equal(exits().size,0);
    assert.equal(events.at(-1)[0],'student-connection-paused');
    const at = student.hiddenAt;
    tracker.paperReport('old','private',false,3,true);
    assert.equal(student.hiddenAt,at);
    assert.equal(tracker.paperReport('old','wrong',true,4,false),null);
    assert.equal(student.hiddenAt,at);
    tracker.paperReport('old','private',true,5,false);
    assert.equal(student.hiddenAt,undefined);
    assert.equal(student.paperActive,true);
    assert.equal(events.at(-1)[0],'student-joined');
    assert.equal(tracker.paperReport('old','private',false,4,true),null);
    assert.equal(student.hiddenAt,undefined);
    assert.equal(events.filter(([name])=>name==='student-joined').length,1);
});

test('a hidden desktop or actively sharing device keeps its classroom card', () => {
    for(const [device, screenReady] of [['',false],['iPad',true]]) {
        const {tracker, student, events} = lesson();
        Object.assign(student,{device,screenReady});
        tracker.paperReport('old','private',false,1,true);
        assert.equal(student.hiddenAt,undefined);
        assert.equal(events.length,0);
    }
});
