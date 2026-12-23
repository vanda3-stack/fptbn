'use strict';

// Parent credentials and Socket.IO IDs never leave the family service.
module.exports = function mountParentAccess(app, {db, admin, sessions, ns, revoke, blocked}) {
    let setup;
    function schema() {
        if (!setup) setup = db.query(`CREATE TABLE IF NOT EXISTS fptbn_parent_locks (
            student_id INT PRIMARY KEY, locked_at_ms BIGINT NOT NULL, admin_id INT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { setup = null; throw error; });
        return setup;
    }
    async function isLocked(id) {
        await schema();
        const [rows] = await db.query('SELECT student_id FROM fptbn_parent_locks WHERE student_id=?', [id]);
        return rows.length > 0;
    }
    const route = fn => async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try { await fn(req, res); }
        catch { res.status(503).json({success:false, message:'Chưa thực hiện được yêu cầu. Vui lòng tải lại danh sách.'}); }
    };
    const prefix = '/api/admin/parents';
    app.get(prefix + '/sessions', admin, route((req, res) => {
        const now = Date.now(), connections = new Map(), rows = [];
        for (const socket of ns.sockets.values()) {
            const {role, token, child, liveStudy} = socket.data;
            if (role !== 'parent' || !socket.connected) continue;
            const row = connections.get(token) || {connections:0, status:'waiting'};
            row.connections++;
            if (blocked(child)) row.status = 'paused';
            else if (liveStudy) row.status = 'live';
            connections.set(token, row);
        }
        for (const [token, session] of sessions) {
            if (session.expires <= now) continue;
            const connected = connections.get(token);
            rows.push({
                id:session.id, student_id:session.studentId, student_code:session.code,
                full_name:session.name, class_code:session.classCode, device:session.device,
                login_at:session.createdAt, expires_at:session.expires, connections:connected?.connections || 0,
                status:connected?.status || 'offline', disconnected_at:connected ? null : session.disconnectedAt || null
            });
        }
        rows.sort((a,b) => Number(!a.connections) - Number(!b.connections) || b.login_at - a.login_at);
        res.json({success:true, rows, now});
    }));
    app.post(prefix + '/sessions/:id/revoke', admin, route((req,res) => {
        for (const [token, session] of sessions) {
            if (session.id !== req.params.id || session.expires <= Date.now()) continue;
            revoke([token], 'Quản trị viên đã kết thúc phiên theo dõi này. Vui lòng đăng nhập lại.');
            return res.json({success:true});
        }
        res.status(404).json({success:false,message:'Phiên đã kết thúc hoặc không còn tồn tại.'});
    }));
    app.get(prefix + '/access', admin, route(async (req,res) => {
        await schema();
        // Include old locks so a change of class or an inactive enrolment cannot hide one.
        const [rows] = await db.query(`SELECT s.id AS student_id, s.student_code, s.full_name,
            MIN(c.class_code) AS class_code, l.locked_at_ms
            FROM students s
            LEFT JOIN fptbn_parent_locks l ON l.student_id=s.id
            LEFT JOIN student_enrollments se ON se.student_id=s.id
            LEFT JOIN classes c ON c.id=se.class_id AND c.is_active=1
                AND c.school_year_id IN (SELECT id FROM school_years WHERE is_current=1)
            WHERE l.student_id IS NOT NULL OR (s.is_active=1 AND c.id IS NOT NULL)
            GROUP BY s.id,s.student_code,s.full_name,l.locked_at_ms
            ORDER BY l.locked_at_ms DESC,class_code,s.full_name`);
        res.json({success:true, rows});
    }));
    const lockMessage = 'Quyền đăng nhập trang PH của học sinh này đã bị khóa. Vui lòng liên hệ nhà trường.';
    app.post(prefix + '/access/:id', admin, route(async (req,res) => {
        const id = Number(req.params.id), locked = req.body?.locked;
        if (!Number.isSafeInteger(id) || id < 1 || typeof locked !== 'boolean') {
            return res.status(400).json({success:false,message:'Yêu cầu thay đổi quyền không hợp lệ.'});
        }
        await schema();
        const [students] = await db.query('SELECT id FROM students WHERE id=?', [id]);
        if (!students.length) return res.status(404).json({success:false,message:'Không tìm thấy học sinh.'});
        if (locked) {
            await db.query(`INSERT INTO fptbn_parent_locks (student_id,locked_at_ms,admin_id)
                VALUES (?,?,?) ON DUPLICATE KEY UPDATE student_id=student_id`, [id, Date.now(), req.adminId]);
            const tokens = [];
            for (const [token, session] of sessions) if (session.studentId === id) tokens.push(token);
            revoke(tokens, lockMessage);
        } else {
            await db.query('DELETE FROM fptbn_parent_locks WHERE student_id=?', [id]);
        }
        res.json({success:true, locked});
    }));
    return {isLocked, lockMessage};
};
