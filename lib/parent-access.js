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
    const {roster, directory, owners, parseUsername} = require('./parent-username');
    let namesSetup, revision = 0;
    function ensureNames() {
        if (!namesSetup) namesSetup = db.query(`CREATE TABLE IF NOT EXISTS fptbn_parent_usernames (
            student_id INT PRIMARY KEY, username VARCHAR(40) NOT NULL UNIQUE,
            updated_at_ms BIGINT NOT NULL, admin_id INT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => {namesSetup=null; throw error;});
        return namesSetup;
    }
    app.get(prefix + '/usernames', admin, route(async (req,res) => {
        await ensureNames();
        const rows = directory(await roster(db));
        const priority = {duplicate:0,invalid:1,enrolment:2,custom:3,default:4};
        rows.sort((a,b) => priority[a.status]-priority[b.status] ||
            a.class_code.localeCompare(b.class_code,'vi',{numeric:true}) ||
            a.base.localeCompare(b.base) || a.student_code.localeCompare(b.student_code));
        res.json({success:true,rows});
    }));
    app.post(prefix + '/usernames/:id', admin, route(async (req,res) => {
        const id = Number(req.params.id), {username,previous} = req.body || {};
        const fail = (status,message) => res.status(status).json({success:false,message});
        const stale = () => fail(409,'Dữ liệu vừa thay đổi. Hãy đóng cửa sổ và làm mới danh sách.');
        const conflict = () => fail(409,'Tên này đã được dùng hoặc trùng tên mặc định của học sinh khác. Hãy chọn tên khác.');
        if (!Number.isSafeInteger(id) || id < 1 || typeof previous !== 'string') return fail(400,'Thiếu thông tin học sinh.');
        // Only an explicit null resets a name. Blank input is never a reset.
        const parsed = parseUsername(username);
        if (username !== null && (!parsed || parsed.digits || !/^[a-z][a-z0-9]{2,39}$/.test(parsed.name))) {
            return fail(400,'Dùng 3–40 chữ cái và chữ số, bắt đầu bằng chữ cái và có ít nhất một chữ số.');
        }
        await ensureNames();
        const all = await roster(db), target = all.filter(r=>Number(r.id)===id);
        if (!target.length) return fail(404,'Không tìm thấy học sinh đang học.');
        if (target.length > 1) return fail(409,'Cần kiểm tra lại lớp của học sinh trước khi sửa.');
        const row = target[0], next = parsed?.name || '';
        if (row.custom.toUpperCase() !== previous || req.body.base !== row.base.toUpperCase()) return stale();
        if (next && next === row.base) return fail(409,'Đây là tên mặc định. Dùng nút Khôi phục để bỏ tên riêng.');
        if (next === row.custom) return fail(400,'Tên đăng nhập chưa thay đổi.');
        if (next && owners(all).has(next)) return conflict();
        // Compare the last saved value on writes. Never use an upsert on a table with two unique keys.
        let result;
        try {
            if (!next) {
                [result] = await db.query('DELETE FROM fptbn_parent_usernames WHERE student_id=? AND username=?',[id,row.custom]);
            } else if (row.custom) {
                [result] = await db.query('UPDATE fptbn_parent_usernames SET username=?,updated_at_ms=?,admin_id=? WHERE student_id=? AND username=?',
                    [next,Date.now(),req.adminId,id,row.custom]);
            } else {
                [result] = await db.query('INSERT INTO fptbn_parent_usernames (student_id,username,updated_at_ms,admin_id) VALUES (?,?,?,?)',
                    [id,next,Date.now(),req.adminId]);
            }
        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') return conflict();
            throw error;
        }
        if (result.affectedRows !== 1) return stale();
        revision++;
        const tokens = [];
        for (const [token,session] of sessions) if (session.studentId === id) tokens.push(token);
        revoke(tokens,'Tên đăng nhập PH đã thay đổi. Vui lòng đăng nhập lại bằng tên mới.');
        row.custom = next;
        const updated = directory(all).find(r=>Number(r.student_id)===id);
        res.json({success:true,username:updated.username});
    }));
    return {isLocked, lockMessage, ensureNames, nameRevision:()=>revision};
};
