'use strict';

const {randomUUID} = require('node:crypto');
const {parseRange} = require('./admin-analytics');
const GRACE_MS = 120000;
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const bad = message => Object.assign(Error(message), {status: 400});

// Capture identities synchronously with the classroom mutation, before any DB await.
// Retained/disconnected student sockets and mixed EXAM/CLB rooms are excluded.
function snapshot({students, teachersByClass, sockets}) {
    const rooms = [];
    for (const [code, socketId] of teachersByClass) {
        const peer = sockets.get(socketId), info = peer?.data?.usageClass;
        if (!peer?.connected || peer.data.role !== 'teacher' || peer.data.classCode !== code ||
            !positive(peer.data.teacherId) || !positive(info?.id) || !positive(info?.school_year_id)) continue;
        const members = new Set();
        for (const [id, student] of students) {
            const child = sockets.get(id);
            if (student.classCode === code && positive(student.studentId) && child?.connected &&
                child.data.role === 'student' && child.data.classCode === code) members.add(Number(student.studentId));
        }
        rooms.push({code, classId: Number(info.id), yearId: Number(info.school_year_id),
            grade: Number(info.grade_level), teacherId: Number(peer.data.teacherId),
            roster: Number(info.enrolled_students) || 0, students: [...members]});
    }
    return rooms;
}

function filters(query, now) {
    const range = parseRange(query, now);
    for (const key of ['classId', 'teacherId']) {
        const value = query[key];
        if (value != null && value !== '' && !positive(value)) throw bad('Bộ lọc lớp hoặc giáo viên không hợp lệ.');
        range[key] = value == null || value === '' ? null : Number(value);
    }
    const page = query.page == null || query.page === '' ? 1 : Number(query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw bad('Trang báo cáo không hợp lệ.');
    return {...range, page};
}

function createService({db, now = Date.now, getRooms = () => [], schedule = setTimeout}) {
    const current = new Map(), dirty = new Set();
    let schemaPromise, writing, timer, lastError = null;
    async function schema() {
        if (!schemaPromise) schemaPromise = (async () => {
            await db.query(`CREATE TABLE IF NOT EXISTS fptbn_class_sessions (
                id CHAR(36) PRIMARY KEY, teacher_id INT NOT NULL, class_id INT NOT NULL,
                school_year_id INT NOT NULL, class_code VARCHAR(80) NOT NULL, grade_level INT NOT NULL,
                roster_size INT NOT NULL, started_at_ms BIGINT NOT NULL, last_seen_at_ms BIGINT NOT NULL,
                ended_at_ms BIGINT NULL, end_reason VARCHAR(24) NULL, teaching_ms BIGINT NOT NULL DEFAULT 0,
                unique_students INT NOT NULL DEFAULT 0, peak_students INT NOT NULL DEFAULT 0,
                INDEX usage_period(school_year_id,started_at_ms), INDEX usage_teacher(teacher_id,started_at_ms)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
            await db.query(`CREATE TABLE IF NOT EXISTS fptbn_class_members (
                session_id CHAR(36) NOT NULL, student_id INT NOT NULL,
                PRIMARY KEY(session_id,student_id), INDEX usage_student(student_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
            await db.query(`CREATE TABLE IF NOT EXISTS fptbn_class_usage_meta (
                id TINYINT PRIMARY KEY, started_at_ms BIGINT NOT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
            await db.query('INSERT IGNORE INTO fptbn_class_usage_meta (id,started_at_ms) VALUES (1,?)', [now()]);
            // This application runs one Node process. A restart never extends an old
            // classroom to the next login or counts service downtime as teaching.
            await db.query("UPDATE fptbn_class_sessions SET ended_at_ms=last_seen_at_ms,end_reason='server_restart' WHERE ended_at_ms IS NULL");
        })().catch(error => {schemaPromise = null; throw error;});
        return schemaPromise;
    }
    function accrue(session, at) {
        // A stalled event loop is not evidence of a continuously running class.
        if (session.offlineAt === null) {
            session.teachingMs += Math.max(0, Math.min(30000, at - session.sampledAt));
            session.lastSeen = at;
        }
        session.sampledAt = at;
    }
    function close(session, at, reason) {
        session.endedAt = at; session.reason = reason;
        current.delete(session.code); dirty.add(session);
    }
    function sample(rooms = getRooms(), at = now()) {
        const online = new Map(rooms.map(room => [room.code, room]));
        for (const session of current.values()) {
            const room = online.get(session.code);
            accrue(session, at);
            if (!room || room.teacherId !== session.teacherId || room.classId !== session.classId || room.yearId !== session.yearId) {
                if (session.offlineAt === null) session.offlineAt = at;
                if (room || at - session.offlineAt >= GRACE_MS) close(session, session.offlineAt, room ? 'teacher_changed' : 'disconnected');
            } else if (session.offlineAt !== null && at - session.offlineAt >= GRACE_MS) {
                close(session, session.offlineAt, 'disconnected');
            }
            dirty.add(session);
        }
        for (const room of online.values()) {
            if (![room.classId, room.yearId, room.teacherId].every(positive)) continue;
            let session = current.get(room.code);
            if (!session) {
                session = {...room, id: randomUUID(), startedAt: at, sampledAt: at, lastSeen: at,
                    offlineAt: null, endedAt: null, reason: null, teachingMs: 0, members: new Set(), peak: 0};
                current.set(room.code, session);
            }
            session.offlineAt = null; session.lastSeen = at;
            const ids = new Set(room.students.filter(positive).map(Number));
            for (const id of ids) session.members.add(id);
            session.peak = Math.max(session.peak, ids.size);
            dirty.add(session);
        }
        requestFlush();
    }
    function finish(code, at = now()) {
        const session = current.get(code);
        if (session) {
            accrue(session, at);
            close(session, session.offlineAt ?? at, 'ended');
            requestFlush();
        }
    }
    function requestFlush() {
        if (timer || writing || !dirty.size) return;
        timer = schedule(() => {timer = null; void flush().catch(() => {});}, 1000);
        timer?.unref?.();
    }
    async function flush() {
        if (writing) {await writing; if (dirty.size) return flush(); return;}
        writing = (async () => {
            await schema();
            while (dirty.size) {
                const batch = [...dirty].map(s => ({...s, members: [...s.members]}));
                dirty.clear();
                let connection;
                try {
                    connection = await db.getConnection();
                    await connection.beginTransaction();
                    for (const s of batch) {
                        await connection.query(`INSERT INTO fptbn_class_sessions
                            (id,teacher_id,class_id,school_year_id,class_code,grade_level,roster_size,
                            started_at_ms,last_seen_at_ms,ended_at_ms,end_reason,teaching_ms,unique_students,peak_students)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE
                            last_seen_at_ms=VALUES(last_seen_at_ms),ended_at_ms=VALUES(ended_at_ms),
                            end_reason=VALUES(end_reason),teaching_ms=VALUES(teaching_ms),
                            unique_students=VALUES(unique_students),peak_students=VALUES(peak_students)`,
                        [s.id,s.teacherId,s.classId,s.yearId,s.code,s.grade,s.roster,s.startedAt,s.lastSeen,
                            s.endedAt,s.reason,s.teachingMs,s.members.length,s.peak]);
                        if (s.members.length) await connection.query('INSERT IGNORE INTO fptbn_class_members (session_id,student_id) VALUES ?',
                            [s.members.map(id => [s.id, id])]);
                    }
                    await connection.commit();
                } catch (error) {
                    if (connection) await connection.rollback().catch(() => {});
                    // Keep the newer in-memory version if another event arrived during IO.
                    for (const saved of batch) if (![...dirty].some(s => s.id === saved.id)) {
                        const latest = current.get(saved.code);
                        dirty.add(latest?.id === saved.id ? latest : {...saved, members: new Set(saved.members)});
                    }
                    throw error;
                } finally {connection?.release();}
            }
            lastError = null;
        })();
        try {await writing;}
        catch (error) {lastError = error.code || 'WRITE_ERROR'; throw error;}
        finally {writing = null;}
    }
    async function report(query = {}, {allSessions = false} = {}) {
        const range = filters(query, now());
        await flush(); // A failed source is an error, never a plausible zero report.
        const reader = await db.getConnection();
        try {
            await reader.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await reader.beginTransaction();
            const [years] = await reader.query('/* usage:years */ SELECT id,name,is_current FROM school_years ORDER BY id DESC');
            const yearId = range.year ?? Number(years.find(y => Number(y.is_current) === 1)?.id);
            const year = years.find(y => Number(y.id) === yearId);
            if (!year) throw bad('Không tìm thấy năm học.');
            const where = 's.school_year_id=? AND s.started_at_ms>=? AND s.started_at_ms<?' +
                (range.grade === null ? '' : ' AND s.grade_level=?') +
                (range.classId === null ? '' : ' AND s.class_id=?') +
                (range.teacherId === null ? '' : ' AND s.teacher_id=?');
            const args = [yearId, range.start, range.end, ...[range.grade,range.classId,range.teacherId].filter(v => v !== null)];
            const [metadata] = await reader.query('/* usage:meta */ SELECT started_at_ms FROM fptbn_class_usage_meta WHERE id=1');
            const [summaryRows] = await reader.query(`/* usage:summary */ SELECT COUNT(*) sessions,
                COUNT(DISTINCT s.teacher_id) teachers,COUNT(DISTINCT s.class_id) classes,
                COALESCE(SUM(s.unique_students),0) student_visits,COALESCE(SUM(s.teaching_ms),0) teaching_ms,
                COALESCE(MAX(s.peak_students),0) peak_students,COALESCE(SUM(s.ended_at_ms IS NULL),0) open_sessions
                FROM fptbn_class_sessions s WHERE ${where}`, args);
            const [studentRows] = await reader.query(`/* usage:students */ SELECT COUNT(DISTINCT m.student_id) students
                FROM fptbn_class_members m JOIN fptbn_class_sessions s ON s.id=m.session_id WHERE ${where}`, args);
            const [teachers] = await reader.query(`/* usage:teachers */ SELECT s.teacher_id,t.full_name teacher_name,
                COUNT(*) sessions,COUNT(DISTINCT s.class_id) classes,
                COUNT(DISTINCT FLOOR((s.started_at_ms+25200000)/86400000)) active_days,
                SUM(s.unique_students) student_visits,SUM(s.teaching_ms) teaching_ms,MAX(s.started_at_ms) last_used_at_ms
                FROM fptbn_class_sessions s LEFT JOIN teachers t ON t.id=s.teacher_id WHERE ${where}
                GROUP BY s.teacher_id,t.full_name ORDER BY sessions DESC,s.teacher_id`, args);
            const [teacherMembers] = await reader.query(`/* usage:teacher-members */ SELECT s.teacher_id,COUNT(DISTINCT m.student_id) students
                FROM fptbn_class_members m JOIN fptbn_class_sessions s ON s.id=m.session_id WHERE ${where} GROUP BY s.teacher_id`, args);
            const teacherStudents = new Map(teacherMembers.map(row => [Number(row.teacher_id),Number(row.students)]));
            const [daily] = await reader.query(`/* usage:daily */ SELECT FLOOR((s.started_at_ms+25200000)/86400000) day_index,
                COUNT(*) sessions,COUNT(DISTINCT s.teacher_id) teachers,SUM(s.unique_students) student_visits
                FROM fptbn_class_sessions s WHERE ${where} GROUP BY day_index ORDER BY day_index`, args);
            const [sessions] = await reader.query(`/* usage:sessions */ SELECT s.*,t.full_name teacher_name
                FROM fptbn_class_sessions s LEFT JOIN teachers t ON t.id=s.teacher_id WHERE ${where}
                ORDER BY s.started_at_ms DESC,s.id${allSessions ? '' : ' LIMIT 50 OFFSET ?'}`, allSessions ? args : [...args,(range.page-1)*50]);
            const [classes] = await reader.query(`/* usage:class-options */ SELECT id,class_code,grade_level FROM classes
                WHERE school_year_id=?${range.grade === null ? '' : ' AND grade_level=?'} ORDER BY grade_level,class_code`,
            [yearId,...(range.grade === null ? [] : [range.grade])]);
            const [teacherOptions] = await reader.query('/* usage:teacher-options */ SELECT id,full_name FROM teachers ORDER BY full_name,id');
            const numeric = row => Object.fromEntries(Object.entries(row).map(([k,v]) =>
                [k, /^(id|teacher_id|class_id|school_year_id|grade_level|roster_size|.*_ms|sessions|teachers|classes|students|student_visits|peak_students|unique_students|open_sessions|active_days|day_index)$/.test(k) && k !== 'id' && v !== null ? Number(v) : v]));
            if (range.classId !== null && !classes.some(c => Number(c.id) === range.classId)) throw bad('Lớp không thuộc năm học hoặc khối đã chọn.');
            if (range.teacherId !== null && !teacherOptions.some(t => Number(t.id) === range.teacherId)) throw bad('Không tìm thấy giáo viên đã chọn.');
            const result = {success: true, generated_at: new Date(now()).toISOString(),
                tracking_since: metadata[0] ? new Date(Number(metadata[0].started_at_ms)).toISOString() : null,
                filters: {...range,year:yearId}, year, years, classes, teacher_options: teacherOptions,
                summary: numeric({...summaryRows[0],students:Number(studentRows[0]?.students)||0}),
                teachers: teachers.map(row => numeric({...row,students:teacherStudents.get(Number(row.teacher_id)) || 0})), daily: daily.map(numeric), sessions: sessions.map(numeric), page_size: 50,
                warnings: lastError ? ['Lịch sử buổi học có thể thiếu do lỗi ghi dữ liệu.'] : [],
                definitions: [
                    'Chỉ tính lớp hành chính có GV mở lớp; phòng ghép EXAM/CLB, đăng nhập đơn thuần và ôn tập tại nhà không thuộc báo cáo buổi học.',
                    'Mỗi buổi bắt đầu khi GV mở lớp. Cùng GV kết nối lại trong dưới 2 phút tiếp tục buổi cũ; kết thúc lớp, đổi GV hoặc mất kết nối từ 2 phút tạo buổi mới.',
                    'Buổi được chọn theo ngày bắt đầu (giờ Việt Nam). HS tham gia được đếm một lần trong kỳ; lượt HS là tổng số HS khác nhau của từng buổi.',
                    'Thời lượng là thời gian máy chủ ghi nhận GV kết nối, không gồm khoảng mất kết nối; cập nhật ít nhất mỗi 15 giây, mỗi khoảng ghi nhận tối đa 30 giây. Tính toàn buổi đến lúc tổng hợp, không phải thời gian HS tập trung học.',
                    'HS đông nhất cùng lúc là mức cao nhất trong một lớp, chỉ tính socket đang kết nối. Sĩ số là ảnh chụp HS có tài khoản hoạt động, xếp lớp khi mở buổi.',
                    'Khởi động lại máy chủ chốt buổi cũ tại lần ghi nhận cuối, không cộng thời gian tắt máy. Không có dữ liệu buổi học trước ngày bắt đầu thu thập.',
                    'Bảng chi tiết hiển thị 50 buổi mỗi trang; CSV xuất toàn bộ buổi trong phạm vi đã lọc. Bản in gồm trang chi tiết đang xem. Số ngày sử dụng là số ngày GV có mở buổi. Chỉ admin được xem và xuất báo cáo.'
                ]};
            await reader.commit();
            return result;
        } catch (error) {
            await reader.rollback().catch(() => {});
            throw error;
        } finally {reader.release();}
    }
    return {sample, finish, flush, report, state: () => ({pending:dirty.size, error:lastError})};
}

function csv(data) {
    const rows = [['Báo cáo sử dụng lớp học FPTBN Monitor']];
    rows.push(['Phạm vi',data.year.name,data.filters.from,data.filters.to], ['Tổng hợp lúc',data.generated_at],
        ['Bắt đầu thu thập',data.tracking_since || 'Chưa có'],['Chi tiết CSV','Toàn bộ buổi trong phạm vi đã lọc'],
        ['Khối',data.filters.grade ?? 'Tất cả'],
        ['Lớp',data.classes.find(c=>Number(c.id)===data.filters.classId)?.class_code ?? 'Tất cả'],
        ['Giáo viên',data.teacher_options.find(t=>Number(t.id)===data.filters.teacherId)?.full_name ?? 'Tất cả']);
    const labels = {teachers:'GV đã mở lớp',students:'HS tham gia',sessions:'Buổi học',classes:'Lớp được sử dụng',
        student_visits:'Lượt HS tham gia',teaching_ms:'Thời lượng ghi nhận (phút)',peak_students:'HS đồng thời cao nhất / lớp',open_sessions:'Buổi chưa chốt'};
    for (const [key,value] of Object.entries(data.summary)) rows.push(['Tổng',labels[key] || key,key === 'teaching_ms' ? Math.round(value/60000*100)/100 : value]);
    const stamp = ms => ms == null ? '' : new Date(Number(ms)+25200000).toISOString().slice(0,19).replace('T',' ');
    rows.push([],['Theo GV','Giáo viên','Ngày sử dụng','Buổi học','Số lớp','HS khác nhau','Lượt HS','Phút ghi nhận','Lần mở gần nhất']);
    for (const t of data.teachers) rows.push(['GV',t.teacher_name || 'GV #'+t.teacher_id,t.active_days,t.sessions,t.classes,t.students,t.student_visits,Math.round(t.teaching_ms/60000*100)/100,stamp(t.last_used_at_ms)]);
    rows.push([],['Theo ngày','Ngày','Buổi học','GV mở lớp','Lượt HS']);
    for (const d of data.daily) rows.push(['Ngày',new Date(d.day_index*86400000).toISOString().slice(0,10),d.sessions,d.teachers,d.student_visits]);
    rows.push([],['Chi tiết buổi','Giáo viên','Lớp','Bắt đầu (giờ VN)','Kết thúc (giờ VN)','HS tham gia','Sĩ số đầu buổi','HS đồng thời cao nhất','Phút ghi nhận','Trạng thái']);
    for (const s of data.sessions) rows.push(['Buổi',s.teacher_name || 'GV #'+s.teacher_id,s.class_code,stamp(s.started_at_ms),stamp(s.ended_at_ms),s.unique_students,s.roster_size,s.peak_students,Math.round(s.teaching_ms/60000*100)/100,s.end_reason || 'Chưa chốt']);
    for (const line of [...data.definitions,...data.warnings]) rows.push(['Chú thích',line]);
    const cell = value => {let s=String(value??'');if (/^[\s]*[=+\-@]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
}
function mountRoutes(app,{service,admin}) {
    const wrap = fn => async (req,res) => {
        res.set('Cache-Control','no-store');
        try {await fn(req,res);} catch (error) {
            res.status(error.status || 503).json({success:false,message:error.status ? error.message : 'Chưa tổng hợp được lịch sử buổi học. Vui lòng tải lại; không sử dụng số liệu cũ để xuất báo cáo.'});
        }
    };
    app.get('/api/admin/analytics/classrooms',admin,wrap(async(req,res)=>res.json(await service.report(req.query))));
    app.get('/api/admin/analytics/classrooms/export.csv',admin,wrap(async(req,res)=>{
        const data=await service.report(req.query,{allSessions:true});
        res.set('Content-Type','text/csv; charset=utf-8');
        res.set('Content-Disposition','attachment; filename="FPTBN-buoi-hoc-'+data.filters.from+'-'+data.filters.to+'.csv"');
        res.send(csv(data));
    }));
}
module.exports={GRACE_MS,snapshot,filters,createService,csv,mountRoutes};
