'use strict';

const RETAIN_MS = 60 * 60 * 1000;

// A transport drop cannot tell us whether the browser is suspended or closed.
module.exports = function classroomPresence(students, notify, {schedule = setTimeout, cancel = clearTimeout, now = Date.now} = {}) {
    const pending = new Map();
    const rooms = new Map();

    // Keep one entry per absent student for this lesson. A brief teacher
    // reconnect may reuse the lesson, while End class clears it immediately.
    function openRoster(code, socketId, login) {
        let room = rooms.get(code);
        if (!room || (!room.viewers.size && room.lastTeacher !== login.teacherId)) {
            room = {viewers:new Map(), exits:new Map(), started:now()};
            rooms.set(code,room);
        }
        if (room.timer) cancel(room.timer);
        room.timer = null;
        room.viewers.set(socketId,login);
        room.lastTeacher = login.teacherId;
    }
    function closeRoster(code, socketId, ended = false) {
        const room = rooms.get(code);
        if (!room || !room.viewers.delete(socketId) || room.viewers.size) return;
        if (ended) { rooms.delete(code); return; }
        room.timer = schedule(() => {
            if (rooms.get(code) === room && !room.viewers.size) rooms.delete(code);
        }, 120000);
        room.timer.unref?.();
    }
    function recent(code, login) {
        const room = rooms.get(code);
        return room && [...room.viewers.values()].includes(login) ? room.exits : new Map();
    }
    function joined(code, studentId) {
        rooms.get(code)?.exits.delete(Number(studentId));
    }
    function record(student, cause) {
        const room = rooms.get(student.classCode);
        if (!room || (student.pausedAt && student.pausedAt < room.started)) return;
        const id = Number(student.studentId);
        const entry = {leftAt:now(), leaveReason:cause, device:student.device || ''};
        if (student.classCode === 'EXAM' || student.classCode === 'CLB') {
            Object.assign(entry, {id, full_name:student.name, student_code:student.studentCode,
                original_class:student.originalClassCode || ''});
        }
        room.exits.set(id,entry);
    }
    function leave(id, student, cause) {
        remove(id);
        record(student,cause);
        notify(cause === 'logout' ? 'student-left' : 'student-removed', id, student);
    }

    function remove(id) {
        if (pending.has(id)) cancel(pending.get(id));
        pending.delete(id);
        return students.delete(id);
    }

    return {
        remove, openRoster, closeRoster, recent, joined,
        pageExit(id, token) {
            const student = students.get(id);
            // Both must still belong to the page that sent the beacon.
            if (!student || typeof token !== 'string' || !token || token !== student.resumeToken) return false;
            leave(id,student,'page');
            return true;
        },
        disconnect(id, reason) {
            const student = students.get(id);
            if (!student || pending.has(id)) return;
            if (reason === 'client namespace disconnect') {
                leave(id,student,'logout');
                return;
            }
            student.pausedAt = now();
            student.connectionPaused = true;
            student.screenReady = false;
            const timer = schedule(() => {
                if (students.get(id) !== student) return;
                leave(id,student,'timeout');
            }, RETAIN_MS);
            pending.set(id, timer);
            timer.unref?.();
            notify('student-connection-paused', id, student);
        }
    };
};
