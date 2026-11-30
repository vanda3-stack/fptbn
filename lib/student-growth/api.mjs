import {sha256,latest} from './utils.mjs';
import {STATES,PRIORITIES} from './schema.mjs';
import analytics from '../../public/student-growth/analytics.js';
export class ApiError extends Error {constructor(status,message){super(message);this.status=status;}}
const must=(condition,status,message)=>{if(!condition)throw new ApiError(status,message);};
const str=(value,max=500)=>{must(typeof value==='string'&&value.trim().length<=max,400,'Trường dữ liệu không hợp lệ.');return value.trim();};
const tokenText=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const email=value=>{const result=str(value,200).toLowerCase();must(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result),400,'Email không hợp lệ.');return result;};
const publicTeacher=({token_sha256,...teacher})=>teacher;
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(`${value}T00:00:00Z`))&&new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)===value;
export function createApi(env,store) {
  // In-memory fixtures use a local queue; MySQL serializes writers in a transaction.
  let writing=Promise.resolve();
  const exclusive=fn=>{const operation=writing.then(fn,fn);writing=operation.catch(()=>{});return operation;};
  async function identify(request,source=store){
    const token=request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]||'';
    must(token.length>=32&&token.length<=256,401,'Nhập mã truy cập hợp lệ.');
    const hash=await sha256(token);
    if(env.ADMIN_TOKEN&&hash===await sha256(env.ADMIN_TOKEN))return {role:'admin',id:'admin'};
    const teacher=latest(await source.rows('GiaoVien')).find(t=>t.token_sha256===hash&&t.trang_thai==='Hoạt động');
    must(teacher,401,'Mã truy cập không đúng hoặc đã bị thu hồi.');
    return {role:'teacher',id:teacher.id,email:teacher.email,classes:teacher.lop_duoc_phep.split(',').map(c=>c.trim()).filter(Boolean)};
  }
  const allowed=(user,cls)=>user.role==='admin'||user.classes.includes(cls);
  async function route(request){
    const path=new URL(request.url).pathname;
    const databaseReady=!!store&&(!store.ready||await store.ready());
    const configured=!!(databaseReady&&env.ADMIN_TOKEN?.length>=32);
    if(path==='/api/health'&&request.method==='GET')return {configured,databaseReady,storage:'MySQL',version:'2.2.0'};
    must(configured,503,'Student Growth chưa sẵn sàng. Cần khởi tạo database và mã quản trị trên VPS.');
    const user=await identify(request);
    const admin=()=>must(user.role==='admin',403,'Chỉ quản trị viên được thực hiện thao tác này.');
    if(path==='/api/session'&&request.method==='GET')return {role:user.role,classes:user.classes||[],email:user.email||''};
    if(path==='/api/students'&&request.method==='GET')return {students:latest(await store.rows('HocSinh')).filter(s=>allowed(user,s.lop)&&(user.role==='admin'||(s.trang_thai==='Đang theo dõi'&&s.source_active!==false)))};
    if(path==='/api/roster'&&request.method==='GET'){
      admin();const params=new URL(request.url).searchParams,query=str(params.get('q')||'',120),offset=Number(params.get('offset')||0);
      must(query.length>=2&&Number.isSafeInteger(offset)&&offset>=0&&offset<=100000,400,'Nhập ít nhất 2 ký tự tên, mã học sinh hoặc lớp.');
      const rows=await store.roster({query,offset});return {students:rows.slice(0,30),hasMore:rows.length>30};
    }
    if(path==='/api/teachers'&&request.method==='GET'){admin();return {teachers:latest(await store.rows('GiaoVien')).map(publicTeacher)};}
    if(path==='/api/schedules'&&request.method==='GET')return {schedules:latest(await store.rows('TietHoc')).filter(s=>user.role==='admin'||s.giao_vien===user.id)};
    if(path==='/api/observations'&&request.method==='GET'){admin();return {observations:latest(await store.rows('DanhGia'))};}
    if(path==='/api/reports'&&request.method==='GET'){
      admin();const params=new URL(request.url).searchParams;
      const to=params.get('to')||analytics.vietnamDate();
      must(analytics.validDate(to),400,'Ngày kết thúc không hợp lệ.');
      const from=params.get('from')||analytics.shift(to,-13);
      must(analytics.validDate(from)&&analytics.validDate(to)&&from<=to&&Date.parse(to)-Date.parse(from)<366*86400000,400,'Khoảng ngày không hợp lệ hoặc vượt quá 366 ngày.');
      const [students,teachers,schedules,observations]=await Promise.all(['HocSinh','GiaoVien','TietHoc','DanhGia'].map(t=>store.rows(t)));
      return analytics.report({students,teachers:teachers.map(publicTeacher),schedules,observations},{from,to,cls:params.get('class')||'',status:params.get('status')||'',query:params.get('q')||''});
    }
    must(request.method==='POST',405,'Phương thức không hỗ trợ.');
    must(request.headers.get('Content-Type')?.startsWith('application/json'),415,'Chỉ nhận dữ liệu JSON.');
    const raw=await request.text();must(raw.length<=150000,413,'Dữ liệu quá lớn.');
    let data;try{data=JSON.parse(raw);}catch{throw new ApiError(400,'JSON không hợp lệ.');}
    must(data&&typeof data==='object'&&!Array.isArray(data),400,'Dữ liệu không hợp lệ.');
    const requestId=str(data.requestId||'',80);must(/^[\w-]{16,80}$/.test(requestId),400,'Thiếu mã yêu cầu.');
    const mutate=async(store)=>{
      // Recheck revocation/class changes after acquiring the shared database lock.
      const user=await identify(request,store);
      const admin=()=>must(user.role==='admin',403,'Chỉ quản trị viên được thực hiện thao tác này.');
      const stamp=new Date().toISOString();
      if(path==='/api/students'){
        admin();const all=await store.rows('HocSinh');
        const duplicate=store.findRequest?(await store.findRequest('HocSinh',requestId,'admin'))[0]:all.find(s=>s.yeu_cau_id===requestId);if(duplicate)return {student:duplicate};
        const current=latest(all);const old=data.id?current.find(s=>s.id===data.id):null;
        must(!data.id||old,404,'Không tìm thấy học sinh.');
        must(!old||Number(data.phien_ban)===Number(old.phien_ban),409,'Hồ sơ đã thay đổi. Hãy tải lại trước khi lưu.');
        const sourceId=Number(data.monitor_student_id),classId=Number(data.monitor_class_id);
        must(Number.isSafeInteger(sourceId)&&sourceId>0&&Number.isSafeInteger(classId)&&classId>0,400,'Chọn học sinh từ danh sách FPTBN Monitor.');
        must(!old||Number(old.monitor_student_id)===sourceId,409,'Không thể đổi học sinh của một hồ sơ đang có.');
        const matched=(await store.roster({studentId:sourceId,classId}))[0];
        const archive=old&&Number(old.monitor_class_id)===classId&&data.trang_thai!=='Đang theo dõi';
        const source=matched||(archive?old:null);
        must(source,409,'Học sinh hoặc lớp đã thay đổi, bị khóa hoặc không thuộc năm học hiện tại. Hãy tìm và chọn lại.');
        must(!current.some(s=>Number(s.monitor_student_id)===sourceId&&s.id!==old?.id),409,'Học sinh đã có hồ sơ theo dõi. Hãy mở hồ sơ hiện có.');
        const student={id:old?.id||crypto.randomUUID(),monitor_student_id:sourceId,monitor_class_id:classId,ma_hs:str(source.ma_hs,100),ho_ten:str(source.ho_ten,255),lop:str(source.lop,100),noi_dung:str(data.noi_dung,1000),muc_tieu:str(data.muc_tieu,1000),uu_tien:str(data.uu_tien,40),trang_thai:str(data.trang_thai,40),gv_phu_trach:data.gv_phu_trach?email(data.gv_phu_trach):'',ngay_xem_lai:str(data.ngay_xem_lai||'',10),cap_nhat_luc:stamp,phien_ban:Number(old?.phien_ban||0)+1,yeu_cau_id:requestId};
        must(student.ma_hs&&student.ho_ten&&student.lop,400,'Cần mã học sinh, họ tên và lớp.');
        must(STATES.includes(student.trang_thai)&&PRIORITIES.includes(student.uu_tien),400,'Trạng thái hoặc ưu tiên không hợp lệ.');
        must(!student.ngay_xem_lai||validDate(student.ngay_xem_lai),400,'Ngày xem lại không hợp lệ.');
        must(!current.some(s=>s.ma_hs===student.ma_hs&&s.id!==student.id),409,'Mã học sinh đã tồn tại.');
        await store.append('HocSinh',[student]);return {student};
      }
      if(path==='/api/teachers'){
        admin();const all=await store.rows('GiaoVien');
        const duplicate=store.findRequest?(await store.findRequest('GiaoVien',requestId,'admin')).length:all.some(t=>t.yeu_cau_id===requestId);
        must(!duplicate,409,'Yêu cầu đã thực hiện. Mã kết nối không thể xem lại; hãy tạo mã mới nếu cần.');
        const teachers=latest(all),old=data.id?teachers.find(t=>t.id===data.id):null;
        must(!data.id||old,404,'Không tìm thấy giáo viên.');
        must(!old||Number(data.phien_ban)===Number(old.phien_ban),409,'Thông tin đã thay đổi. Hãy tải lại.');
        const classes=[...new Set(str(data.lop_duoc_phep,1000).split(',').map(c=>c.trim()).filter(Boolean))];
        must(classes.length>0&&classes.length<=100,400,'Nhập ít nhất một lớp được phép.');
        const token=tokenText();const teacher={id:old?.id||crypto.randomUUID(),email:email(data.email),ho_ten:str(data.ho_ten,120),lop_duoc_phep:classes.join(','),token_sha256:await sha256(token),trang_thai:data.trang_thai==='Đã thu hồi'?'Đã thu hồi':'Hoạt động',cap_nhat_luc:stamp,phien_ban:Number(old?.phien_ban||0)+1,yeu_cau_id:requestId};
        must(teacher.ho_ten,400,'Nhập tên giáo viên.');
        must(!teachers.some(t=>t.email===teacher.email&&t.id!==teacher.id),409,'Email giáo viên đã tồn tại.');
        await store.append('GiaoVien',[teacher]);return {teacher:publicTeacher(teacher),token:teacher.trang_thai==='Hoạt động'?token:null};
      }
      if(path==='/api/schedules'){
        must(user.role==='teacher',403,'Dùng mã kết nối của giáo viên để gửi thời khóa biểu.');
        must(Array.isArray(data.slots)&&data.slots.length>0&&data.slots.length<=200,400,'Mỗi lần gửi từ 1 đến 200 tiết.');
        const rows=[];
        for(const slot of data.slots){
          const cls=str(slot.cls,100);must(allowed(user,cls),403,'Có lớp chưa được quản trị viên cấp quyền.');
          const date=str(slot.date,10),start=str(slot.start,5),end=str(slot.end,5),period=str(String(slot.slot),20),subject=str(slot.subject,200),campus=str(slot.campus||'',160);
          must(validDate(date)&&/^\d+$/.test(period)&&subject&&/^([01]\d|2[0-3]):[0-5]\d$/.test(start)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(end)&&start<end,400,'Ngày, tiết hoặc giờ tiết học không hợp lệ.');
          const id=await sha256(JSON.stringify([user.id,campus,date,period,cls,subject]));
          rows.push({id,giao_vien:user.id,lop:cls,mon:subject,ngay:date,tiet:period,bat_dau:start,ket_thuc:end,phong:str(slot.room||'',80),si_so:Number.isInteger(slot.students)&&slot.students>=0&&slot.students<=1000?slot.students:'',co_so:campus,cap_nhat_luc:stamp,yeu_cau_id:requestId});
        }
        const replay=store.findRequest?await store.findRequest('TietHoc',requestId,user.id):(await store.rows('TietHoc')).filter(s=>s.giao_vien===user.id&&s.yeu_cau_id===requestId);if(replay.length)return {saved:replay.length};
        await store.append('TietHoc',rows);return {saved:rows.length};
      }
      if(path==='/api/observations'){
        must(user.role==='teacher',403,'Dùng tài khoản giáo viên để đánh giá.');
        const students=latest(await store.rows('HocSinh')),schedules=latest(await store.rows('TietHoc'));
        const student=students.find(s=>s.id===data.hoc_sinh_id),slot=schedules.find(s=>s.id===data.tiet_id&&s.giao_vien===user.id);
        must(student&&student.source_active!==false&&slot&&student.lop===slot.lop&&allowed(user,student.lop)&&student.trang_thai==='Đang theo dõi',403,'Học sinh hoặc tiết học ngoài phạm vi được cấp.');
        must(['-1','0','1','2','9'].includes(String(data.muc_do)),400,'Mức đánh giá không hợp lệ.');
        const old=store.findRequest?(await store.findRequest('DanhGia',requestId,user.id))[0]:(await store.rows('DanhGia')).find(o=>o.giao_vien===user.id&&o.yeu_cau_id===requestId);if(old)return {observation:old};
        const observation={id:await sha256(`${user.id}:${student.id}:${slot.id}`),hoc_sinh_id:student.id,giao_vien:user.id,tiet_id:slot.id,muc_do:String(data.muc_do),nhan_xet:str(data.nhan_xet||'',1000),cap_nhat_luc:stamp,yeu_cau_id:requestId};
        await store.append('DanhGia',[observation]);return {observation};
      }
      throw new ApiError(404,'Không tìm thấy chức năng.');
    };
    return store.transaction?store.transaction(mutate):exclusive(()=>mutate(store));
  }
  return async request=>{
    const origin=request.headers.get('Origin');
    const permitted=!origin||origin===new URL(request.url).origin||origin==='https://fsp.fpt.edu.vn'||(env.EXTENSION_ORIGINS||'').split(',').includes(origin);
    const cors=origin&&permitted?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};
    const headers={...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
    if(!permitted)return new Response(JSON.stringify({error:'Nguồn yêu cầu không được phép.'}),{status:403,headers});
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
    try{return new Response(JSON.stringify(await route(request)),{headers});}
    catch(error){const known=error instanceof ApiError,duplicate=error.code==='ER_DUP_ENTRY';return new Response(JSON.stringify({error:known?error.message:duplicate?'Dữ liệu đã tồn tại hoặc vừa được cập nhật. Hãy tải lại.':'Không thể truy cập database Student Growth. Hãy thử lại hoặc liên hệ quản trị.'}),{status:known?error.status:duplicate?409:503,headers});}
  };
}
