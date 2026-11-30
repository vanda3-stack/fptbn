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
export function createApi(env,store,{resolveAdmin}={}) {
  const legacy=env.LEGACY_AUTH===true||!store?.identity;
  // In-memory fixtures use a local queue; MySQL serializes writers in a transaction.
  let writing=Promise.resolve();
  const exclusive=fn=>{const operation=writing.then(fn,fn);writing=operation.catch(()=>{});return operation;};
  async function identify(request,source=store){
    const token=request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]||'';
    must(token.length>=32&&token.length<=256,401,'Nhập mã truy cập hợp lệ.');
    const hash=await sha256(token);
    if(resolveAdmin){const admin=await resolveAdmin(token);if(admin)return {role:'admin',id:'admin',adminId:admin.id};}
    if(!legacy){const user=await source.identity(hash);must(user,401,'Phiên đăng nhập hết hạn hoặc tài khoản không còn hoạt động.');must(user.roles.length,403,'Admin chưa phân quyền Student Growth cho tài khoản này.');return user;}
    if(env.ADMIN_TOKEN&&hash===await sha256(env.ADMIN_TOKEN))return {role:'admin',id:'admin'};
    const teacher=latest(await source.rows('GiaoVien')).find(t=>t.token_sha256===hash&&t.trang_thai==='Hoạt động');
    must(teacher,401,'Mã truy cập không đúng hoặc đã bị thu hồi.');
    return {role:'teacher',id:teacher.id,email:teacher.email,classes:teacher.lop_duoc_phep.split(',').map(c=>c.trim()).filter(Boolean)};
  }
  const allowed=(user,cls)=>user.role==='admin'||(user.subjectClasses||user.classes||[]).includes(cls);
  const editable=(user,student)=>user.role==='admin'||(user.homeroomIds||[]).includes(Number(student.monitor_class_id));
  const reviewable=(user,student)=>user.role==='admin'||(user.reviewIds||[]).includes(Number(student.monitor_class_id));
  const visible=(user,student)=>reviewable(user,student)||((user.subjectIds||[]).includes(Number(student.monitor_class_id))&&student.trang_thai==='Đang theo dõi'&&student.source_active!==false)||(legacy&&allowed(user,student.lop)&&(student.trang_thai==='Đang theo dõi'&&student.source_active!==false));
  const webAllowed=user=>user.role==='admin'||(user.webEnabled===true&&(user.homeroomIds?.length>0||(user.roles?.includes('grade_lead')&&user.leadGrades?.some(g=>g>=6&&g<=9))));
  const session=user=>({role:user.role,id:user.id,roles:user.roles||[],email:user.email||'',name:user.name||'',classes:user.subjectClasses||user.classes||[],editClassIds:user.homeroomIds||[],readClassIds:user.readIds||[],webEnabled:webAllowed(user),canReview:user.role==='admin'||!!user.reviewIds?.length});
  async function dataset(user){
    const [all,teachers,schedules,observations]=await Promise.all(['HocSinh','GiaoVien','TietHoc','DanhGia'].map(t=>store.rows(t)));
    const students=latest(all).filter(s=>(user.role==='admin'||user.reviewIds?.length)?reviewable(user,s):visible(user,s)).map(s=>({...s,can_edit:editable(user,s)})),pupils=new Map(students.map(s=>[s.id,s]));
    const notes=latest(observations).filter(o=>pupils.has(o.hoc_sinh_id)&&(reviewable(user,pupils.get(o.hoc_sinh_id))||o.giao_vien===user.id));
    const lessonIds=new Set(notes.map(o=>o.tiet_id)),classes=new Set(students.map(s=>s.lop));
    const lessons=latest(schedules).filter(s=>user.role==='admin'||s.giao_vien===user.id||lessonIds.has(s.id)||(classes.has(s.lop)&&students.some(p=>reviewable(user,p)&&p.lop===s.lop)));
    const actorIds=new Set(notes.map(o=>o.giao_vien));
    return {students,teachers:latest(teachers).filter(t=>user.role==='admin'||actorIds.has(t.id)||t.id===user.id).map(t=>({id:t.id,ho_ten:t.ho_ten,email:t.email})),schedules:lessons,observations:notes};
  }
  async function readData(request){
    must(request.headers.get('Content-Type')?.startsWith('application/json'),415,'Chỉ nhận dữ liệu JSON.');
    const raw=await request.text();must(raw.length<=150000,413,'Dữ liệu quá lớn.');let data;try{data=JSON.parse(raw);}catch{throw new ApiError(400,'JSON không hợp lệ.');}
    must(data&&typeof data==='object'&&!Array.isArray(data),400,'Dữ liệu không hợp lệ.');return data;
  }
  async function route(request){
    const path=new URL(request.url).pathname;
    const databaseReady=!!store&&(!store.ready||await store.ready());
    const configured=!!(databaseReady&&(store.login||env.ADMIN_TOKEN?.length>=32));
    if(path==='/api/health'&&request.method==='GET')return {configured,databaseReady,storage:'MySQL',version:'3.1.0',auth:'FE Monitor'};
    must(configured,503,'Student Growth chưa sẵn sàng. Cần chạy khởi tạo/cập nhật database trên VPS.');
    if(path==='/api/auth/login'&&request.method==='POST'){
      const data=await readData(request),mail=str(data.email||'',200).toLowerCase(),password=data.password;
      must(/^[^\s@]+@fe\.edu\.vn$/i.test(mail)&&typeof password==='string'&&password.length>0&&password.length<=1000,400,'Nhập email @fe.edu.vn và mật khẩu tài khoản Monitor.');
      const token=tokenText(),client=data.client==='extension'?'extension':'web';
      const user=await store.transaction(tx=>tx.login(mail,password,{token,client}));
      must(user,401,'Email hoặc mật khẩu không đúng, hoặc tài khoản đã bị khóa.');must(!user.webDenied,403,'Website Student Growth chỉ dành cho GVCN hoặc khối trưởng THCS được Admin cấp quyền đăng nhập.');must(!user.extensionDenied,403,'Admin chưa phân lớp giảng dạy để dùng extension.');must(!user.unassigned,403,'Admin chưa phân quyền Student Growth cho tài khoản này.');return {token,...session(user)};
    }
    const user=await identify(request);
    const extensionPath=path==='/api/session'||path==='/api/auth/logout'||path==='/api/extension/students'||(path==='/api/schedules'&&(request.method==='POST'||new URL(request.url).searchParams.get('own')==='1'))||(path==='/api/observations'&&request.method==='POST');
    if(!legacy&&!extensionPath)must(webAllowed(user),403,'Website Student Growth chỉ dành cho GVCN hoặc khối trưởng THCS được Admin cấp quyền đăng nhập.');
    const admin=()=>must(user.role==='admin',403,'Chỉ quản trị viên được thực hiện thao tác này.');
    if(path==='/api/session'&&request.method==='GET')return session(user);
    if(path==='/api/auth/logout'&&request.method==='POST'){if(store.logout)await store.logout(await sha256(request.headers.get('Authorization').slice(7)));return {ok:true};}
    if(path==='/api/dashboard'&&request.method==='GET')return {...await dataset(user),session:session(user)};
    if(path==='/api/students'&&request.method==='GET')return {students:(await dataset(user)).students};
    if(path==='/api/extension/students'&&request.method==='GET'){
      const cls=new URL(request.url).searchParams.get('class');must(cls&&allowed(user,cls),403,'Bạn chưa được Admin phân lớp giảng dạy này.');
      const ids=new Set(user.subjectIds||[]);return {students:latest(await store.rows('HocSinh')).filter(s=>s.lop===cls&&s.source_active!==false&&s.trang_thai==='Đang theo dõi'&&(user.role==='admin'||legacy||ids.has(Number(s.monitor_class_id))))};
    }
    if(path==='/api/roster'&&request.method==='GET'){
      must(user.role==='admin'||user.homeroomIds?.length,403,'Chỉ GVCN được thêm học sinh trong lớp chủ nhiệm.');
      const params=new URL(request.url).searchParams,query=str(params.get('q')||'',120),offset=Number(params.get('offset')||0);
      must(query.length>=2&&Number.isSafeInteger(offset)&&offset>=0&&offset<=100000,400,'Nhập ít nhất 2 ký tự tên, mã học sinh hoặc lớp.');
      const rows=await store.roster({query,offset,...(user.role==='admin'?{}:{classIds:user.homeroomIds})});return {students:rows.slice(0,30),hasMore:rows.length>30};
    }
    if(path==='/api/teachers'&&request.method==='GET'){if(legacy){admin();return {teachers:latest(await store.rows('GiaoVien')).map(publicTeacher)};}return {teachers:(await dataset(user)).teachers};}
    if(path==='/api/schedules'&&request.method==='GET'){if(new URL(request.url).searchParams.get('own')==='1')return {schedules:latest(await store.rows('TietHoc')).filter(s=>s.giao_vien===user.id)};if(legacy)return {schedules:latest(await store.rows('TietHoc')).filter(s=>user.role==='admin'||s.giao_vien===user.id)};return {schedules:(await dataset(user)).schedules};}
    if(path==='/api/observations'&&request.method==='GET'){if(legacy)admin();return {observations:(await dataset(user)).observations};}
    if(path==='/api/reports'&&request.method==='GET'){
      must(user.role==='admin'||user.reviewIds?.length,403,'Chỉ GVCN hoặc khối trưởng được xem báo cáo tiến bộ.');const params=new URL(request.url).searchParams;
      const to=params.get('to')||analytics.vietnamDate();must(analytics.validDate(to),400,'Ngày kết thúc không hợp lệ.');const from=params.get('from')||analytics.shift(to,-13);
      must(analytics.validDate(from)&&analytics.validDate(to)&&from<=to&&Date.parse(to)-Date.parse(from)<366*86400000,400,'Khoảng ngày không hợp lệ hoặc vượt quá 366 ngày.');
      const data=await dataset(user);data.students=data.students.filter(s=>reviewable(user,s));return analytics.report(data,{from,to,cls:params.get('class')||'',status:params.get('status')||'',query:params.get('q')||''});
    }
    must(request.method==='POST',405,'Phương thức không hỗ trợ.');
    const data=await readData(request);
    const requestId=str(data.requestId||'',80);must(/^[\w-]{16,80}$/.test(requestId),400,'Thiếu mã yêu cầu.');
    const mutate=async(store)=>{
      // Recheck revocation/class changes after acquiring the shared database lock.
      const user=await identify(request,store);
      if(!legacy&&!extensionPath)must(webAllowed(user),403,'Quyền đăng nhập website đã bị thu hồi hoặc chưa được cấp cho GVCN.');
      const admin=()=>must(user.role==='admin',403,'Chỉ quản trị viên được thực hiện thao tác này.');
      const stamp=new Date().toISOString();
      if(path==='/api/students'){
        must(user.role==='admin'||user.homeroomIds?.length,403,'Chỉ GVCN được quản lý hồ sơ lớp chủ nhiệm.');const all=await store.rows('HocSinh');
        const duplicate=store.findRequest?(await store.findRequest('HocSinh',requestId,user.id))[0]:all.find(s=>s.yeu_cau_id===requestId);if(duplicate){must(editable(user,duplicate),403,'Hồ sơ ngoài lớp chủ nhiệm được phân công.');return {student:duplicate};}
        const current=latest(all);const old=data.id?current.find(s=>s.id===data.id):null;
        must(!data.id||old,404,'Không tìm thấy học sinh.');
        must(!old||editable(user,old),403,'Bạn không có quyền sửa hồ sơ lớp này.');
        must(!old||Number(data.phien_ban)===Number(old.phien_ban),409,'Hồ sơ đã thay đổi. Hãy tải lại trước khi lưu.');
        const sourceId=Number(data.monitor_student_id),classId=Number(data.monitor_class_id);
        must(user.role==='admin'||user.homeroomIds.includes(classId),403,'Học sinh ngoài lớp chủ nhiệm được phân công.');
        must(Number.isSafeInteger(sourceId)&&sourceId>0&&Number.isSafeInteger(classId)&&classId>0,400,'Chọn học sinh từ danh sách FPTBN Monitor.');
        must(!old||Number(old.monitor_student_id)===sourceId,409,'Không thể đổi học sinh của một hồ sơ đang có.');
        const matched=(await store.roster({studentId:sourceId,classId}))[0];
        const archive=old&&Number(old.monitor_class_id)===classId&&data.trang_thai!=='Đang theo dõi';
        const source=matched||(archive?old:null);
        must(source,409,'Học sinh hoặc lớp đã thay đổi, bị khóa hoặc không thuộc năm học hiện tại. Hãy tìm và chọn lại.');
        must(!current.some(s=>Number(s.monitor_student_id)===sourceId&&s.id!==old?.id),409,'Học sinh đã có hồ sơ theo dõi. Hãy mở hồ sơ hiện có.');
        const student={id:old?.id||crypto.randomUUID(),monitor_student_id:sourceId,monitor_class_id:classId,ma_hs:str(source.ma_hs,100),ho_ten:str(source.ho_ten,255),lop:str(source.lop,100),noi_dung:str(data.noi_dung,1000),muc_tieu:str(data.muc_tieu,1000),uu_tien:str(data.uu_tien,40),trang_thai:str(data.trang_thai,40),gv_phu_trach:user.role==='admin'?(data.gv_phu_trach?email(data.gv_phu_trach):''):user.email,ngay_xem_lai:str(data.ngay_xem_lai||'',10),cap_nhat_luc:stamp,phien_ban:Number(old?.phien_ban||0)+1,yeu_cau_id:requestId};
        must(student.ma_hs&&student.ho_ten&&student.lop,400,'Cần mã học sinh, họ tên và lớp.');
        must(STATES.includes(student.trang_thai)&&PRIORITIES.includes(student.uu_tien),400,'Trạng thái hoặc ưu tiên không hợp lệ.');
        must(!student.ngay_xem_lai||validDate(student.ngay_xem_lai),400,'Ngày xem lại không hợp lệ.');
        must(!current.some(s=>s.ma_hs===student.ma_hs&&s.id!==student.id),409,'Mã học sinh đã tồn tại.');
        await store.append('HocSinh',[student],{actorId:user.id});return {student};
      }
      if(path==='/api/teachers'){
        must(legacy,410,'Phân quyền giáo viên tại trang Admin → Student Growth.');admin();const all=await store.rows('GiaoVien');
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
        must(student&&student.source_active!==false&&slot&&student.lop===slot.lop&&allowed(user,student.lop)&&student.trang_thai==='Đang theo dõi'&&(legacy||user.subjectIds?.includes(Number(student.monitor_class_id))),403,'Học sinh hoặc tiết học ngoài phạm vi được cấp.');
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
    const permitted=!origin||origin===new URL(request.url).origin||origin==='https://fsp.fpt.edu.vn'||/^chrome-extension:\/\/[a-p]{32}$/.test(origin)||(env.EXTENSION_ORIGINS||'').split(',').includes(origin);
    const cors=origin&&permitted?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};
    const headers={...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
    if(!permitted)return new Response(JSON.stringify({error:'Nguồn yêu cầu không được phép.'}),{status:403,headers});
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}});
    try{return new Response(JSON.stringify(await route(request)),{headers});}
    catch(error){const known=error instanceof ApiError,duplicate=error.code==='ER_DUP_ENTRY';return new Response(JSON.stringify({error:known?error.message:duplicate?'Dữ liệu đã tồn tại hoặc vừa được cập nhật. Hãy tải lại.':'Không thể truy cập database Student Growth. Hãy thử lại hoặc liên hệ quản trị.'}),{status:known?error.status:duplicate?409:503,headers});}
  };
}
