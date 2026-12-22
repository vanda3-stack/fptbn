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
