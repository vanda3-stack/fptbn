import {SCHEMA} from './schema.mjs';
import {sha256} from './utils.mjs';
import {timingSafeEqual} from 'node:crypto';

export const TABLES = Object.freeze({HocSinh:'sg_students', GiaoVien:'sg_teachers', TietHoc:'sg_schedules', DanhGia:'sg_observations'});
const metadata = `cap_nhat_luc VARCHAR(24) NOT NULL, yeu_cau_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL`;
const options = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
export const DDL = [
  `CREATE TABLE IF NOT EXISTS sg_schema_versions (version INT PRIMARY KEY) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_write_lock (id TINYINT PRIMARY KEY) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_students (
    id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    ma_hs VARCHAR(100) NOT NULL, ho_ten VARCHAR(255) NOT NULL, lop VARCHAR(100) NOT NULL,
    noi_dung TEXT NOT NULL, muc_tieu TEXT NOT NULL, uu_tien VARCHAR(40) NOT NULL,
    trang_thai VARCHAR(40) NOT NULL, gv_phu_trach VARCHAR(200) NOT NULL,
    ngay_xem_lai VARCHAR(10) NOT NULL, phien_ban INT UNSIGNED NOT NULL, ${metadata},
    monitor_student_id BIGINT UNSIGNED NOT NULL, monitor_class_id BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY sg_student_source (monitor_student_id),
    INDEX sg_student_code (ma_hs), INDEX sg_student_class (lop,trang_thai), INDEX sg_student_review (ngay_xem_lai)
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_teachers (
    id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    email VARCHAR(200) NOT NULL, ho_ten VARCHAR(255) NOT NULL, lop_duoc_phep TEXT NOT NULL,
    token_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    trang_thai VARCHAR(40) NOT NULL, phien_ban INT UNSIGNED NOT NULL, ${metadata},
    UNIQUE KEY sg_teacher_email (email), INDEX sg_teacher_token (token_sha256)
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_schedules (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    giao_vien VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    lop VARCHAR(100) NOT NULL, mon VARCHAR(200) NOT NULL, ngay VARCHAR(10) NOT NULL, tiet VARCHAR(20) NOT NULL,
    bat_dau VARCHAR(5) NOT NULL, ket_thuc VARCHAR(5) NOT NULL, phong VARCHAR(80) NOT NULL,
    si_so SMALLINT UNSIGNED NULL, co_so VARCHAR(160) NOT NULL, ${metadata},
    INDEX sg_schedule_class (lop,ngay), INDEX sg_schedule_teacher (giao_vien,ngay),
    CONSTRAINT sg_schedule_teacher_fk FOREIGN KEY (giao_vien) REFERENCES sg_teachers(id)
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_observations (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    hoc_sinh_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    giao_vien VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    tiet_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    muc_do TINYINT NOT NULL, nhan_xet TEXT NOT NULL, ${metadata},
    UNIQUE KEY sg_one_observation (hoc_sinh_id,giao_vien,tiet_id),
    INDEX sg_observation_lesson (tiet_id),
    CONSTRAINT sg_observation_student_fk FOREIGN KEY (hoc_sinh_id) REFERENCES sg_students(id),
    CONSTRAINT sg_observation_teacher_fk FOREIGN KEY (giao_vien) REFERENCES sg_teachers(id),
    CONSTRAINT sg_observation_lesson_fk FOREIGN KEY (tiet_id) REFERENCES sg_schedules(id)
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_revisions (
    seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kind VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    record_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    actor_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    record_json LONGTEXT NOT NULL, created_at VARCHAR(24) NOT NULL,
    UNIQUE KEY sg_revision_request (kind,actor_id,request_id,record_id),
    INDEX sg_revision_record (kind,record_id,seq)
  ) ${options}`
  ,`CREATE TABLE IF NOT EXISTS sg_access (
    teacher_id BIGINT UNSIGNED PRIMARY KEY,homeroom_json TEXT NOT NULL,subject_json TEXT NOT NULL,
    lead_grades_json TEXT NOT NULL,web_enabled TINYINT NULL DEFAULT NULL,phien_ban INT UNSIGNED NOT NULL,cap_nhat_luc VARCHAR(24) NOT NULL,
    updated_by VARCHAR(36) NOT NULL
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_sessions (
    token_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    teacher_id BIGINT UNSIGNED NOT NULL,sg_teacher_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    credential_tag CHAR(64) NOT NULL,expires_at_ms BIGINT NOT NULL,client VARCHAR(12) NOT NULL,
    INDEX sg_session_teacher(teacher_id),INDEX sg_session_expiry(expires_at_ms)
  ) ${options}`,
  `CREATE TABLE IF NOT EXISTS sg_access_audit (
    id VARCHAR(36) PRIMARY KEY,teacher_id BIGINT UNSIGNED NOT NULL,admin_id VARCHAR(36) NOT NULL,
    before_json LONGTEXT NOT NULL,after_json LONGTEXT NOT NULL,created_at VARCHAR(24) NOT NULL
  ) ${options}`
];

export async function initializeSchema(db) {
  // Additive and rerunnable. Never alters or clears existing Monitor tables.
  for (const sql of DDL) await db.query(sql);
  const [webColumn]=await db.query("SHOW COLUMNS FROM sg_access LIKE 'web_enabled'");
  if(!webColumn.length)await db.query('ALTER TABLE sg_access ADD COLUMN web_enabled TINYINT NULL DEFAULT NULL');
  const [unmigrated]=await db.query('SELECT teacher_id,homeroom_json,lead_grades_json FROM sg_access WHERE web_enabled IS NULL');
  for(const row of unmigrated){
    const enabled=JSON.parse(row.homeroom_json).length>0||JSON.parse(row.lead_grades_json).some(g=>g>=6&&g<=9);
    await db.query('UPDATE sg_access SET web_enabled=? WHERE teacher_id=? AND web_enabled IS NULL',[enabled?1:0,row.teacher_id]);
  }
  await db.query('INSERT IGNORE INTO sg_write_lock (id) VALUES (1)');
  await db.query('INSERT IGNORE INTO sg_schema_versions (version) VALUES (1)');
  await db.query('INSERT IGNORE INTO sg_schema_versions (version) VALUES (2)');
  await db.query('INSERT IGNORE INTO sg_schema_versions (version) VALUES (3)');
}

function columnsFor(tab) {
  if (!Object.hasOwn(TABLES, tab)) throw new Error('INVALID_TABLE');
  return SCHEMA[tab];
}
class TransactionStore {
  constructor(connection) {this.connection = connection;}
  async rows(tab) {
    const columns = columnsFor(tab);
    const sql = tab === 'HocSinh' ? `SELECT ${columns.map(c=>'p.`'+c+'`').join(',')},
      s.student_code AS source_code, s.full_name AS source_name, c.class_code AS source_class,
      CASE WHEN s.is_active=1 AND c.is_active=1 AND sy.is_current=1 AND EXISTS
        (SELECT 1 FROM student_enrollments se WHERE se.student_id=p.monitor_student_id AND se.class_id=p.monitor_class_id)
        THEN 1 ELSE 0 END AS source_active
      FROM sg_students p LEFT JOIN students s ON s.id=p.monitor_student_id
      LEFT JOIN classes c ON c.id=p.monitor_class_id LEFT JOIN school_years sy ON sy.id=c.school_year_id ORDER BY p.id`
      : `SELECT ${columns.map(c=>'`'+c+'`').join(',')} FROM ${TABLES[tab]} ORDER BY id`;
    const [rows] = await this.connection.query(sql);
    return rows.map(row => {
      const result = Object.fromEntries(columns.map(key => [key, row[key] == null ? '' : key === 'muc_do' ? String(row[key]) : row[key]]));
      if (tab === 'HocSinh') Object.assign(result, {ma_hs:row.source_code ?? result.ma_hs, ho_ten:row.source_name ?? result.ho_ten, lop:row.source_class ?? result.lop, source_active:Number(row.source_active) === 1});
      return result;
    });
  }
  async roster({query, offset = 0, studentId, classId, classIds} = {}) {
    const conditions = ['s.is_active=1','c.is_active=1','sy.is_current=1'], args = [];
    if(classIds){if(!classIds.length)return [];conditions.push(`c.id IN (${classIds.map(()=>'?').join(',')})`);args.push(...classIds);}
    if (studentId !== undefined) {conditions.push('s.id=?','c.id=?');args.push(studentId,classId);}
    else {
      // LOCATE treats %, _ and backslashes as literal input, not SQL wildcards.
      conditions.push('(LOCATE(?,s.student_code)>0 OR LOCATE(?,s.full_name)>0 OR LOCATE(?,c.class_code)>0)');args.push(query,query,query);
    }
    const [rows] = await this.connection.query(`SELECT DISTINCT s.id AS monitor_student_id,c.id AS monitor_class_id,
      s.student_code AS ma_hs,s.full_name AS ho_ten,c.class_code AS lop,sy.name AS school_year_name
      FROM students s JOIN student_enrollments se ON se.student_id=s.id JOIN classes c ON c.id=se.class_id
      JOIN school_years sy ON sy.id=c.school_year_id WHERE ${conditions.join(' AND ')}
      ORDER BY c.class_code,s.full_name,s.id LIMIT 31 OFFSET ?`, [...args,offset]);
    return rows;
  }
  async findRequest(tab, requestId, actorId) {
    columnsFor(tab);
    const [rows] = await this.connection.query('SELECT record_json FROM sg_revisions WHERE kind=? AND actor_id=? AND request_id=? ORDER BY seq', [tab, actorId, requestId]);
    return rows.map(row => JSON.parse(row.record_json));
  }
  async append(tab, records, {actorId} = {}) {
    const columns = columnsFor(tab), table = TABLES[tab];
    for (const record of records) {
      const values = columns.map(key => key === 'si_so' && record[key] === '' ? null : record[key] ?? '');
      const [existing] = await this.connection.query(`SELECT id FROM ${table} WHERE id=? FOR UPDATE`, [record.id]);
      if (existing.length) {
        const mutable = columns.filter(c => c !== 'id');
        await this.connection.query(`UPDATE ${table} SET ${mutable.map(c=>'`'+c+'`=?').join(',')} WHERE id=?`, [...mutable.map(c=>values[columns.indexOf(c)]), record.id]);
      } else {
        await this.connection.query(`INSERT INTO ${table} (${columns.map(c=>'`'+c+'`').join(',')}) VALUES (${columns.map(()=>'?').join(',')})`, values);
      }
      const actor = actorId || (['HocSinh','GiaoVien'].includes(tab) ? 'admin' : record.giao_vien);
      await this.connection.query('INSERT INTO sg_revisions (kind,record_id,actor_id,request_id,record_json,created_at) VALUES (?,?,?,?,?,?)', [tab, record.id, actor, record.yeu_cau_id, JSON.stringify(record), record.cap_nhat_luc]);
    }
  }
  async classes() {
    const [rows]=await this.connection.query('SELECT c.id,c.class_code,c.grade_level,c.school_year_id,sy.name AS school_year_name FROM classes c JOIN school_years sy ON sy.id=c.school_year_id WHERE c.is_active=1 AND sy.is_current=1 ORDER BY c.grade_level,c.class_code,c.id');return rows;
  }
  async permissions(teacherId) {
    const [rows]=await this.connection.query('SELECT * FROM sg_access WHERE teacher_id=?',[teacherId]);
    const p=rows[0],classes=await this.classes();
    const home=p?JSON.parse(p.homeroom_json):[],subject=p?JSON.parse(p.subject_json):[],grades=p?JSON.parse(p.lead_grades_json).filter(g=>g>=6&&g<=9):[];
    const ids=values=>classes.filter(c=>values.includes(Number(c.id))).map(c=>Number(c.id));
    const homeroomIds=ids(home),subjectIds=ids(subject),leadIds=classes.filter(c=>grades.includes(Number(c.grade_level))).map(c=>Number(c.id));
    const reviewIds=[...new Set([...homeroomIds,...leadIds])],readIds=[...new Set([...reviewIds,...subjectIds])];
    return {homeroomIds,subjectIds,leadGrades:grades,reviewIds,readIds,webEnabled:Number(p?.web_enabled)===1&&(homeroomIds.length>0||leadIds.length>0),classes:classes.filter(c=>readIds.includes(Number(c.id))),subjectClasses:classes.filter(c=>subjectIds.includes(Number(c.id))).map(c=>c.class_code),roles:[...(homeroomIds.length?['homeroom']:[]),...(leadIds.length?['grade_lead']:[]),...(subjectIds.length?['subject']:[])]};
  }
  async identity(tokenHash) {
    const [rows]=await this.connection.query(`SELECT a.*,t.email,t.full_name,t.password_hash FROM sg_sessions a JOIN teachers t ON t.id=a.teacher_id WHERE a.token_sha256=? AND a.expires_at_ms>? AND t.is_active=1`,[tokenHash,Date.now()]);
    const s=rows[0];if(!s||!/^[^\s@]+@fe\.edu\.vn$/i.test(s.email)||s.credential_tag!==await sha256(`${tokenHash}:${s.password_hash}`))return null;
    return {role:'teacher',id:s.sg_teacher_id,monitorTeacherId:Number(s.teacher_id),email:s.email,name:s.full_name,client:s.client,...await this.permissions(s.teacher_id)};
  }
  async login(email,password,{token,client}) {
    const [rows]=await this.connection.query('SELECT id,email,full_name,password_hash FROM teachers WHERE email=? AND is_active=1 LIMIT 1',[email]);
    const teacher=rows[0],actual=Buffer.from(String(teacher?.password_hash||'')),given=Buffer.from(password);
    if(!teacher||!actual.length||actual.length!==given.length||!timingSafeEqual(actual,given))return null;
    const rights=await this.permissions(teacher.id);if(!rights.roles.length)return {unassigned:true};
    if(client==='web'&&!rights.webEnabled)return {webDenied:true};
    if(client==='extension'&&!rights.subjectIds.length)return {extensionDenied:true};
    const [prior]=await this.connection.query('SELECT id FROM sg_teachers WHERE email=? FOR UPDATE',[teacher.email]);const id=prior[0]?.id||`mt-${teacher.id}`;
    const stamp=new Date().toISOString(),hash=await sha256(token);
    await this.connection.query(`INSERT INTO sg_teachers (id,email,ho_ten,lop_duoc_phep,token_sha256,trang_thai,phien_ban,cap_nhat_luc,yeu_cau_id) VALUES (?,?,?,?,?,'Hoạt động',1,?,?) ON DUPLICATE KEY UPDATE email=VALUES(email),ho_ten=VALUES(ho_ten)`,[id,teacher.email,teacher.full_name,'','',stamp,crypto.randomUUID()]);
    await this.connection.query('DELETE FROM sg_sessions WHERE expires_at_ms<=?',[Date.now()]);
    await this.connection.query('INSERT INTO sg_sessions (token_sha256,teacher_id,sg_teacher_id,credential_tag,expires_at_ms,client) VALUES (?,?,?,?,?,?)',[hash,teacher.id,id,await sha256(`${hash}:${teacher.password_hash}`),Date.now()+(client==='extension'?7*24:8)*3600000,client]);
    return {role:'teacher',id,monitorTeacherId:Number(teacher.id),email:teacher.email,name:teacher.full_name,client,...rights};
  }
  async logout(hash) {await this.connection.query('DELETE FROM sg_sessions WHERE token_sha256=?',[hash]);}
  async accessList() {
    const [rows]=await this.connection.query(`SELECT t.id,t.email,t.full_name,t.is_active,a.homeroom_json,a.subject_json,a.lead_grades_json,a.web_enabled,a.phien_ban,a.cap_nhat_luc FROM teachers t LEFT JOIN sg_access a ON a.teacher_id=t.id ORDER BY t.full_name,t.id`);
    return rows.map(r=>({id:Number(r.id),email:r.email,name:r.full_name,active:Number(r.is_active)===1,homeroomIds:JSON.parse(r.homeroom_json||'[]'),subjectIds:JSON.parse(r.subject_json||'[]'),leadGrades:JSON.parse(r.lead_grades_json||'[]'),webEnabled:Number(r.web_enabled)===1,version:Number(r.phien_ban||0),updatedAt:r.cap_nhat_luc||''}));
  }
  async saveAccess(data,adminId) {
    const [teachers]=await this.connection.query('SELECT id,email FROM teachers WHERE id=? AND is_active=1',[data.teacherId]);
    if(!teachers[0]||!/^[^\s@]+@fe\.edu\.vn$/i.test(teachers[0].email))return {error:'teacher'};
    const [rows]=await this.connection.query('SELECT * FROM sg_access WHERE teacher_id=? FOR UPDATE',[data.teacherId]);const old=rows[0];
    if(Number(old?.phien_ban||0)!==data.version)return {error:'version'};
    const active=new Set((await this.classes()).map(c=>Number(c.id)));
    if([...data.homeroomIds,...data.subjectIds].some(id=>!active.has(id)))return {error:'class'};
    const webEnabled=data.webEnabled===undefined?(data.homeroomIds.length>0||data.leadGrades.some(g=>g>=6&&g<=9)):data.webEnabled;
    if(webEnabled&&!data.homeroomIds.length&&!data.leadGrades.some(g=>g>=6&&g<=9))return {error:'web_role'};
    if(data.account){
      const [duplicate]=await this.connection.query('SELECT id FROM teachers WHERE email=? AND id<>? LIMIT 1',[data.account.email,data.teacherId]);
      if(duplicate.length)return {error:'email'};
      await this.connection.query('UPDATE teachers SET email=?,full_name=?,updated_at=NOW() WHERE id=?',[data.account.email,data.account.name,data.teacherId]);
      await this.connection.query('UPDATE sg_teachers SET email=?,ho_ten=? WHERE email=?',[data.account.email,data.account.name,teachers[0].email]);
    }
    const stamp=new Date().toISOString(),version=data.version+1;
    await this.connection.query(`INSERT INTO sg_access (teacher_id,homeroom_json,subject_json,lead_grades_json,web_enabled,phien_ban,cap_nhat_luc,updated_by) VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE homeroom_json=VALUES(homeroom_json),subject_json=VALUES(subject_json),lead_grades_json=VALUES(lead_grades_json),web_enabled=VALUES(web_enabled),phien_ban=VALUES(phien_ban),cap_nhat_luc=VALUES(cap_nhat_luc),updated_by=VALUES(updated_by)`,[data.teacherId,JSON.stringify(data.homeroomIds),JSON.stringify(data.subjectIds),JSON.stringify(data.leadGrades),webEnabled?1:0,version,stamp,String(adminId)]);
    await this.connection.query('INSERT INTO sg_access_audit (id,teacher_id,admin_id,before_json,after_json,created_at) VALUES (?,?,?,?,?,?)',[crypto.randomUUID(),data.teacherId,String(adminId),JSON.stringify(old||{}),JSON.stringify(data),stamp]);return {version};
  }
}

export class MySqlStore extends TransactionStore {
  constructor(db) {super(db);this.db=db;}
  async ready() {
    if (!this.db) return false;
    try {
      const [rows] = await this.db.query('SELECT version FROM sg_schema_versions WHERE version=3');
      return rows.length === 1;
    } catch {return false;}
  }
  async append() {throw new Error('TRANSACTION_REQUIRED');}
  async transaction(fn) {
    const connection = await this.db.getConnection();
    try {
      await connection.beginTransaction();
      // The database row, shared by all Node processes, serializes checks and writes.
      // A locking read is not a repeatable-read snapshot; subsequent reads see the preceding commit.
      const [lock] = await connection.query('SELECT id FROM sg_write_lock WHERE id=1 FOR UPDATE');
      if (lock.length !== 1) throw new Error('SCHEMA_NOT_INITIALIZED');
      const result = await fn(new TransactionStore(connection));
      await connection.commit();
      return result;
    } catch (error) {
      try {await connection.rollback();} catch {connection.destroy();throw error;}
      throw error;
    } finally {connection.release();}
  }
}
