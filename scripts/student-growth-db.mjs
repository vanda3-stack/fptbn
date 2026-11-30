import {createRequire} from 'node:module';
import {readFile,appendFile,chmod} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {initializeSchema,MySqlStore} from '../lib/student-growth/database.mjs';
const require=createRequire(import.meta.url),envFile=fileURLToPath(new URL('../.env',import.meta.url));
require('dotenv').config({path:envFile,quiet:true});
const flags=new Set(process.argv.slice(2));
if(!flags.has('--init')&&!flags.has('--check'))throw new Error('Dùng --init [--configure] hoặc --check.');
const db=require('../config/database');
try {
  // Check existing roster columns without reading pupil data.
  await db.query(`SELECT s.id,s.student_code,s.full_name,s.is_active,c.id,c.class_code,c.is_active,
    sy.name,sy.is_current FROM students s JOIN student_enrollments se ON se.student_id=s.id
    JOIN classes c ON c.id=se.class_id JOIN school_years sy ON sy.id=c.school_year_id LIMIT 0`);
  if(flags.has('--init'))await initializeSchema(db);
  if(flags.has('--configure')) {
    if(process.env.SG_ADMIN_TOKEN&&process.env.SG_ADMIN_TOKEN.length<32)throw Object.assign(new Error(),{code:'SG_ADMIN_TOKEN_TOO_SHORT'});
    if(!process.env.SG_ADMIN_TOKEN) {
      let contents='';try{contents=await readFile(envFile,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
      if(/^\s*(?:export\s+)?SG_ADMIN_TOKEN\s*=/m.test(contents))throw Object.assign(new Error(),{code:'SG_ADMIN_TOKEN_EMPTY_EDIT_ENV'});
      const token=randomBytes(32).toString('hex');
      await appendFile(envFile,`${contents.endsWith('\n')?'':'\n'}SG_ADMIN_TOKEN=${token}\n`,{mode:0o600});
      await chmod(envFile,0o600);process.env.SG_ADMIN_TOKEN=token;
      console.log('Đã tạo SG_ADMIN_TOKEN trong .env. Mã không được in ra console; mở .env trên VPS để lấy mã đăng nhập.');
    } else console.log('Giữ nguyên SG_ADMIN_TOKEN đã cấu hình.');
  }
  const ready=await new MySqlStore(db).ready();
  console.log(JSON.stringify({storage:'MySQL',databaseReady:ready,adminConfigured:(process.env.SG_ADMIN_TOKEN||'').length>=32,source:'FPTBN Monitor existing roster'}));
  if(!ready)process.exitCode=1;
} catch(error) {
  console.error('Chưa hoàn tất khởi tạo/kiểm tra Student Growth. Mã lỗi:',error.code||'DATABASE_SETUP_FAILED');process.exitCode=1;
} finally {await db.end();}
