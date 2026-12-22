'use strict';

const RETAIN_MS = 60 * 60 * 1000;
const PAPER_TTL_MS = 35000; // Two missed 15s reports, plus network jitter.
// A closed transport can be the last signal from a browser that was killed.
// Allow transient reconnects and the independent paper check-in to arrive.
const CLOSED_GRACE_MS = 40000;

// A transport drop cannot tell us whether the browser is suspended or closed.
module.exports = function classroomPresence(students, notify, {schedule = setTimeout, cancel = clearTimeout, now = Date.now} = {}) {
    const pending = new Map();
    const paperReports = new WeakMap();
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
    function isViewer(code, login) {
        const room = rooms.get(code);
        return Boolean(room && [...room.viewers.values()].includes(login));
    }
    function recent(code, login) {
        return isViewer(code, login) ? rooms.get(code).exits : new Map();
    }
    function joined(code, studentId) {
        rooms.get(code)?.exits.delete(Number(studentId));
    }
    function record(socketId, student, cause) {
        const room = rooms.get(student.classCode);
        if (!room || (student.pausedAt && student.pausedAt < room.started)) return;
        const id = Number(student.studentId);
        const entry = {leftAt:now(), leaveReason:cause, leftSocketId:socketId, device:student.device || ''};
        if (student.classCode === 'EXAM' || student.classCode === 'CLB') {
            Object.assign(entry, {id, full_name:student.name, student_code:student.studentCode,
                original_class:student.originalClassCode || ''});
        }
        room.exits.set(id,entry);
        return entry;
    }
    function leave(id, student, cause) {
        remove(id);
        const exit = record(id,student,cause);
        notify(cause === 'logout' ? 'student-left' : 'student-removed', id,
            exit ? {...student, leftAt:exit.leftAt, leaveReason:cause} : student);
    }

    function remove(id) {
        const report = paperReports.get(students.get(id));
        if (report?.timer) cancel(report.timer);
        if (pending.has(id)) cancel(pending.get(id));
        pending.delete(id);
        return students.delete(id);
    }

    return {
        remove, openRoster, closeRoster, recent, joined, isViewer,
        // HTTP proves only that the visible paper tab checked in. It cannot
        // restore a transport, enable video, or create a classroom session.
        paperReport(id, token, active, sequence, hidden) {
            const student = students.get(id);
            if (!student || !token || token !== student.resumeToken || typeof active !== 'boolean'
                || !Number.isSafeInteger(sequence) || sequence < 1) return null;
            const previous = paperReports.get(student);
            if (previous && sequence <= previous.sequence) return null;
            if (previous?.timer) cancel(previous.timer);
            const report = {sequence};
            paperReports.set(student, report);
            // An iPad can put Safari in the background without dropping its
            // socket. Keep the session so returning does not require login.
            const wasHidden = Boolean(student.hiddenAt);
            if (student.device === 'iPad' && !student.screenReady && typeof hidden === 'boolean') {
                if (hidden) student.hiddenAt ??= now();
                else delete student.hiddenAt;
            }
            if (student.hiddenAt) active = false;
            const update = (value, visibilityChanged = false) => {
                if (students.get(id) !== student || paperReports.get(student) !== report) return;
                if (!visibilityChanged && Boolean(student.paperActive) === value) return;
                if (student.connectionPaused && student.paperActive && !value) student.pausedAt = now();
                student.paperActive = value;
                if (student.hiddenAt) {
                    notify('student-connection-paused', id, {...student, connectionPaused:true, pausedAt:student.hiddenAt});
                } else if (visibilityChanged && !student.connectionPaused) {
                    notify('student-joined', id, student);
                } else {
                    notify('student-paper', id, student);
                }
            };
            if (active) {
                report.timer = schedule(() => update(false), PAPER_TTL_MS);
                report.timer.unref?.();
                pending.get(id)?.refresh?.();
            }
            update(active, wasHidden !== Boolean(student.hiddenAt));
            return {reconnect:student.connectionPaused === true};
        },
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
            student.pausedAt = student.hiddenAt || now();
            student.connectionPaused = true;
            student.screenReady = false;
            const timer = schedule(() => {
                if (students.get(id) !== student) return;
                leave(id,student,'timeout');
            }, reason === 'transport close' ? CLOSED_GRACE_MS : RETAIN_MS);
            pending.set(id, timer);
            timer.unref?.();
            notify('student-connection-paused', id, student);
        }
    };
};
