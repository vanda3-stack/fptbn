'use strict';
// Synthetic identities and counts, used only by local/automated UI fixtures.
module.exports=function report(){
    const start=Date.parse('2026-12-16T00:00:00+07:00'),at=start+8*3600000;
    return {success:true,generated_at:new Date(at+3600000).toISOString(),tracking_since:new Date(start).toISOString(),
        filters:{from:'2026-12-16',to:'2026-12-16',start,end:start+86400000,year:2,grade:null,classId:null,teacherId:null,page:1},
        year:{id:2,name:'2026-2027'},years:[{id:2,name:'2026-2027'}],classes:[{id:13,class_code:'9A3'},{id:14,class_code:'8A1'}],
        teacher_options:[{id:7,full_name:'Giáo viên minh họa A'},{id:8,full_name:'Giáo viên minh họa B'}],
        summary:{teachers:2,students:60,sessions:51,classes:2,student_visits:151,teaching_ms:14400000,peak_students:30,open_sessions:1},
        teachers:[{teacher_id:7,teacher_name:'Giáo viên minh họa A',active_days:1,sessions:30,classes:2,students:45,student_visits:90,teaching_ms:7200000,last_used_at_ms:at},
            {teacher_id:8,teacher_name:'Giáo viên minh họa B',active_days:1,sessions:21,classes:1,students:30,student_visits:61,teaching_ms:7200000,last_used_at_ms:at}],
        daily:[{day_index:Math.floor((start+25200000)/86400000),sessions:51,teachers:2,student_visits:151}],
        sessions:Array.from({length:50},(_,i)=>({id:'fixture-'+i,teacher_id:7,teacher_name:'Giáo viên minh họa A',class_code:'9A3',started_at_ms:at,ended_at_ms:at+2700000,unique_students:27,roster_size:30,peak_students:25,teaching_ms:2700000,end_reason:'ended'})),
        page_size:50,warnings:[],definitions:['Dữ liệu minh họa dùng để kiểm thử giao diện; không phải số liệu thực tế.','Mỗi HS được đếm một lần trong một buổi; CSV chi tiết gồm trang đang xem.']};
};
