import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {initializeSchema,MySqlStore} from '../lib/student-growth/database.mjs';
const require=createRequire(import.meta.url);require('dotenv').config({path:fileURLToPath(new URL('../.env',import.meta.url)),quiet:true});
const flags=new Set(process.argv.slice(2));if(!flags.has('--init')&&!flags.has('--check'))throw new Error('Dùng --init hoặc --check.');
const db=require('../config/database');
try{
 await db.query(`SELECT s.id,s.student_code,s.full_name,s.is_active,c.id,c.class_code,c.is_active,c.grade_level,
 sy.name,sy.is_current FROM students s JOIN student_enrollments se ON se.student_id=s.id JOIN classes c ON c.id=se.class_id JOIN school_years sy ON sy.id=c.school_year_id LIMIT 0`);
 await db.query('SELECT id,email,full_name,password_hash,is_active FROM teachers LIMIT 0');
 if(flags.has('--init'))await initializeSchema(db);
 const ready=await new MySqlStore(db).ready();console.log(JSON.stringify({storage:'MySQL',databaseReady:ready,auth:'FE Monitor',permissions:'Admin / Student Growth'}));
 if(!ready)process.exitCode=1;
}catch(error){console.error('Chưa hoàn tất cập nhật Student Growth. Mã lỗi:',error.code||'DATABASE_SETUP_FAILED');process.exitCode=1;}
finally{await db.end();}
