import {SCHEMA} from './schema.mjs';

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
];

export async function initializeSchema(db) {
  // Additive and rerunnable. Never alters or clears existing Monitor tables.
  for (const sql of DDL) await db.query(sql);
  await db.query('INSERT IGNORE INTO sg_write_lock (id) VALUES (1)');
  await db.query('INSERT IGNORE INTO sg_schema_versions (version) VALUES (1)');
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
  async roster({query, offset = 0, studentId, classId} = {}) {
    const conditions = ['s.is_active=1','c.is_active=1','sy.is_current=1'], args = [];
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
  async append(tab, records) {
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
      const actor = ['HocSinh','GiaoVien'].includes(tab) ? 'admin' : record.giao_vien;
      await this.connection.query('INSERT INTO sg_revisions (kind,record_id,actor_id,request_id,record_json,created_at) VALUES (?,?,?,?,?,?)', [tab, record.id, actor, record.yeu_cau_id, JSON.stringify(record), record.cap_nhat_luc]);
    }
  }
}

export class MySqlStore extends TransactionStore {
  constructor(db) {super(db);this.db=db;}
  async ready() {
    if (!this.db) return false;
    try {
      const [rows] = await this.db.query('SELECT version FROM sg_schema_versions WHERE version=1');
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
