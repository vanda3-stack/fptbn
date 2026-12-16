'use strict';
(() => {
    const mount = document.getElementById('classroomUsageMount');
    if (!mount) return;
    mount.innerHTML = `<section class="usage-workspace" aria-label="Báo cáo sử dụng lớp học">
        <div class="analytics-heading"><div><h3>Giáo viên & buổi học</h3><p>Theo dõi việc mở lớp và số học sinh thực tế tham gia từng buổi.</p></div></div>
        <form id="usageFilters" class="analytics-filters">
            <label>Từ ngày<input name="from" type="date" required></label>
            <label>Đến ngày<input name="to" type="date" required></label>
            <label>Năm học<select name="year"><option value="">Năm hiện tại</option></select></label>
            <label>Khối<select name="grade"><option value="">Tất cả khối</option>${Array.from({length:10},(_,i)=>`<option value="${i+3}">Khối ${i+3}</option>`).join('')}</select></label>
            <label>Lớp<select name="classId"><option value="">Tất cả lớp</option></select></label>
            <label>Giáo viên<select name="teacherId"><option value="">Tất cả giáo viên</option></select></label>
            <button class="btn btn-primary" id="usageLoad" type="submit">Xem báo cáo</button>
            <button class="btn btn-light" id="usageExport" type="button" disabled>Xuất CSV</button>
            <button class="btn btn-light" id="usagePrint" type="button" disabled>In / Lưu PDF</button>
        </form>
        <p id="usageStatus" role="status" aria-live="polite"></p>
        <div id="usageReport" hidden></div>
        <div id="usagePages" class="usage-pages" hidden><button class="btn btn-light" type="button" id="usagePrevious">Trang trước</button><span id="usagePageLabel"></span><button class="btn btn-light" type="button" id="usageNext">Trang tiếp</button></div>
    </section>`;
    const form = document.getElementById('usageFilters'), report = document.getElementById('usageReport');
    const status = document.getElementById('usageStatus'), exportButton = document.getElementById('usageExport');
    const printButton = document.getElementById('usagePrint'), loadButton = document.getElementById('usageLoad');
    const pages = document.getElementById('usagePages'), previous = document.getElementById('usagePrevious'), next = document.getElementById('usageNext');
    const field = name => form.elements.namedItem(name);
    const day = ms => new Date(ms+25200000).toISOString().slice(0,10);
    const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const number = value => Number(value||0).toLocaleString('vi-VN',{maximumFractionDigits:1});
    const stamp = value => value == null ? '—' : new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(Number(value)));
    const state = reason => ({ended:'Đã kết thúc',disconnected:'Mất kết nối',teacher_changed:'Đổi giáo viên',server_restart:'Máy chủ khởi động lại'}[reason] || 'Chưa chốt');
    field('to').value = day(Date.now()); field('from').value = day(Date.now()-29*86400000);
    field('from').max = field('to').max = day(Date.now());
    let busy = false, generation = 0, lastQuery = null, page = 1, totalPages = 1, loaded = false;
    function controls() {
        loadButton.disabled = busy; exportButton.disabled = printButton.disabled = busy || !lastQuery;
        form.querySelectorAll('input,select').forEach(el=>{el.disabled=busy;});
        previous.disabled = busy || !lastQuery || page <= 1; next.disabled = busy || !lastQuery || page >= totalPages;
    }
    function invalidate(message) {
        generation++; lastQuery = null; loaded = false; report.hidden = true; report.replaceChildren(); pages.hidden = true;
        status.textContent = message; controls();
    }
    function options(name, rows, text, selected, first) {
        const el = field(name); el.replaceChildren();
        if (first) {const option=document.createElement('option');option.value='';option.textContent=first;el.append(option);}
        for (const row of rows) {const option=document.createElement('option');option.value=row.id;option.textContent=text(row);el.append(option);}
        el.value = selected == null ? '' : String(selected);
    }
    const card = (label,value,note,unit='') => `<article class="analytics-metric"><span>${label}</span><strong>${number(value)}${unit}</strong><small>${note}</small></article>`;
    function table(headers, rows) {
        return `<div class="table-wrapper"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}">Chưa có buổi học trong phạm vi đã chọn.</td></tr>`}</tbody></table></div>`;
    }
    function show(data) {
        const m=data.summary;
        options('year',data.years,row=>row.name,data.filters.year);
        options('classId',data.classes,row=>row.class_code,data.filters.classId,'Tất cả lớp');
        options('teacherId',data.teacher_options,row=>row.full_name,data.filters.teacherId,'Tất cả giáo viên');
        const selectedTeacher = data.teacher_options.find(t=>Number(t.id)===data.filters.teacherId);
        const selectedClass = data.classes.find(c=>Number(c.id)===data.filters.classId);
        const scope = [data.year.name,data.filters.grade?'Khối '+data.filters.grade:'Tất cả khối',selectedClass?.class_code,selectedTeacher?.full_name].filter(Boolean).join(' · ');
        const days=new Map(data.daily.map(d=>[Number(d.day_index),d])), daily=[];
        for (let at=data.filters.start;at<data.filters.end;at+=86400000) daily.push({date:day(at),...(days.get(Math.floor((at+25200000)/86400000))||{sessions:0,teachers:0,student_visits:0})});
        const chartRows=daily.map(d=>`<tr><td>${esc(d.date)}</td><td>${number(d.sessions)}</td><td>${number(d.teachers)}</td><td>${number(d.student_visits)}</td></tr>`);
        const max=Math.max(1,...daily.map(d=>Number(d.student_visits))), width=920/Math.max(1,daily.length);
        const bars=daily.map((d,i)=>`<rect x="${20+i*width}" y="${145-Number(d.student_visits)/max*120}" width="${Math.max(1,width*.75)}" height="${Number(d.student_visits)/max*120}" fill="#66a8ff"><title>${esc(d.date)}: ${number(d.student_visits)} lượt HS · ${number(d.sessions)} buổi</title></rect>`).join('');
        report.innerHTML = `<div class="report-stamp"><strong>${esc(scope)}</strong><span>${esc(data.filters.from)} → ${esc(data.filters.to)} · Giờ Việt Nam</span><small>Tổng hợp lúc ${stamp(Date.parse(data.generated_at))} · Bắt đầu thu thập ${stamp(data.tracking_since?Date.parse(data.tracking_since):null)}</small></div>`+
            (data.warnings.length?`<div class="analytics-warnings">${data.warnings.map(esc).join('<br>')}</div>`:'')+
            `<div class="analytics-metrics">${[
                card('GV đã mở lớp',m.teachers,'Mỗi tài khoản GV tính một lần'),
                card('HS tham gia',m.students,'Mỗi mã HS tính một lần trong kỳ'),
                card('Buổi học',m.sessions,number(m.classes)+' lớp được sử dụng'),
                card('Lượt HS tham gia',m.student_visits,'Một HS trong một buổi tính một lượt'),
                card('Thời lượng ghi nhận',m.teaching_ms/3600000,'Thời gian GV kết nối; không phải thời gian HS tập trung',' giờ'),
                card('HS đông nhất cùng lúc / lớp',m.peak_students,'Chỉ tính HS đang kết nối'),
                card('HS trung bình / buổi',m.sessions?m.student_visits/m.sessions:0,'Lượt HS tham gia / số buổi'),
                card('Buổi chưa chốt',m.open_sessions,'Gồm buổi đang mở hoặc đang chờ kết nối lại')
            ].join('')}</div>
            <section class="analytics-card usage-evidence"><h3>Số liệu dùng trong báo cáo</h3><p>Trong khoảng ${esc(data.filters.from)}–${esc(data.filters.to)}, FPTBN Monitor được <strong>${number(m.teachers)} giáo viên</strong> mở tại <strong>${number(m.classes)} lớp</strong>, ghi nhận <strong>${number(m.sessions)} buổi học</strong>, <strong>${number(m.students)} học sinh</strong> với <strong>${number(m.student_visits)} lượt tham gia</strong>. Một lớp ghi nhận đông nhất <strong>${number(m.peak_students)} học sinh kết nối cùng lúc</strong>.</p><small>Phạm vi: ${esc(scope)}. Chỉ sử dụng số liệu từ thời điểm bắt đầu thu thập.</small></section>
            <section class="analytics-card"><div class="analytics-heading"><h3>Mức sử dụng theo ngày</h3><span>Lượt HS tham gia · ${number(daily.length)} ngày</span></div><svg class="activity-chart" viewBox="0 0 960 180" role="img" aria-label="Lượt học sinh tham gia theo ngày">${bars}<text x="20" y="175">${esc(data.filters.from)}</text><text x="940" y="175" text-anchor="end">${esc(data.filters.to)}</text></svg><details><summary>Xem số liệu theo ngày</summary>${table(['Ngày','Buổi học','GV mở lớp','Lượt HS'],chartRows)}</details></section>
            <section class="analytics-card"><div class="analytics-heading"><h3>Sử dụng theo giáo viên</h3><span>Toàn bộ phạm vi đã lọc</span></div>${table(['Giáo viên','Ngày sử dụng','Buổi học','Số lớp','HS khác nhau','Lượt HS','Giờ ghi nhận','Lần mở gần nhất'],data.teachers.map(t=>`<tr><td>${esc(t.teacher_name||'GV #'+t.teacher_id)}</td><td>${number(t.active_days)}</td><td>${number(t.sessions)}</td><td>${number(t.classes)}</td><td>${number(t.students)}</td><td>${number(t.student_visits)}</td><td>${number(t.teaching_ms/3600000)}</td><td>${stamp(t.last_used_at_ms)}</td></tr>`))}</section>
            <section class="analytics-card"><div class="analytics-heading"><h3>Chi tiết từng buổi học</h3><span>Trang ${page} · ${data.page_size} buổi/trang · ${number(m.sessions)} buổi tổng cộng</span></div>${table(['Bắt đầu','Giáo viên','Lớp','HS / sĩ số đầu buổi','HS cùng lúc cao nhất','Phút ghi nhận','Kết thúc','Trạng thái'],data.sessions.map(s=>`<tr><td>${stamp(s.started_at_ms)}</td><td>${esc(s.teacher_name||'GV #'+s.teacher_id)}</td><td>${esc(s.class_code)}</td><td>${number(s.unique_students)} / ${number(s.roster_size)}</td><td>${number(s.peak_students)}</td><td>${number(s.teaching_ms/60000)}</td><td>${stamp(s.ended_at_ms)}</td><td>${state(s.end_reason)}</td></tr>`))}</section>
            <details class="analytics-card report-definitions"><summary>Cách tính & phạm vi dữ liệu</summary><ul>${data.definitions.map(d=>`<li>${esc(d)}</li>`).join('')}</ul></details>`;
        report.hidden=false; totalPages=Math.max(1,Math.ceil(m.sessions/data.page_size));
        document.getElementById('usagePageLabel').textContent=`Trang ${page} / ${totalPages}`;
        pages.hidden=totalPages<=1;
    }
    async function load(targetPage=1) {
        if (busy || !form.reportValidity()) return;
        page=targetPage; const version=++generation, token=sessionStorage.getItem('fptbnAdminToken');
        const params=new URLSearchParams(new FormData(form)); params.set('page',page);
        busy=true; lastQuery=null; report.hidden=true; pages.hidden=true; controls(); status.textContent='Đang tổng hợp lịch sử buổi học…';
        try {
            const response=await fetch('/api/admin/analytics/classrooms?'+params,{cache:'no-store'}),data=await response.json();
            if (version!==generation || token!==sessionStorage.getItem('fptbnAdminToken')) return;
            if (!response.ok || !data.success) throw Error(data.message||'Chưa tải được báo cáo.');
            show(data); lastQuery=new URLSearchParams({...Object.fromEntries(params),year:data.filters.year}).toString(); loaded=true;
            status.textContent='Đã tổng hợp. CSV xuất toàn bộ buổi đã lọc; bản in gồm các bảng tổng hợp và trang chi tiết đang xem.';
        } catch (error) {if (version===generation) invalidate(error.message||'Chưa tải được báo cáo.');}
        finally {busy=false;controls();}
    }
    form.addEventListener('submit',event=>{event.preventDefault();void load();});
    form.addEventListener('change',event=>{
        if (['year','grade'].includes(event.target.name)) field('classId').value='';
        invalidate('Bộ lọc đã đổi. Bấm Xem báo cáo để cập nhật.');
    });
    previous.addEventListener('click',()=>void load(page-1)); next.addEventListener('click',()=>void load(page+1));
    exportButton.addEventListener('click',async()=>{
        if (busy || !lastQuery) return;
        busy=true;controls();const token=sessionStorage.getItem('fptbnAdminToken'),version=generation;
        try {
            const response=await fetch('/api/admin/analytics/classrooms/export.csv?'+lastQuery,{cache:'no-store'});
            if (!response.ok) {let data;try{data=await response.json();}catch{}throw Error(data?.message||'Chưa xuất được báo cáo.');}
            const blob=await response.blob();
            if (version!==generation || token!==sessionStorage.getItem('fptbnAdminToken')) return;
            const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='FPTBN-buoi-hoc-'+field('from').value+'-'+field('to').value+'.csv';document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);
            status.textContent='Đã xuất CSV tổng hợp và toàn bộ buổi đã lọc. Số liệu được tổng hợp lại tại thời điểm xuất.';
        } catch (error) {if(version===generation)invalidate(error.message||'Chưa xuất được báo cáo.');}
        finally {busy=false;controls();}
    });
    printButton.addEventListener('click',()=>{
        if (!lastQuery || busy) return;
        const definitions=report.querySelector('.report-definitions'),wasOpen=definitions.open;
        definitions.open=true;
        document.body.classList.add('printing-classroom-usage');
        try {window.print();} finally {document.body.classList.remove('printing-classroom-usage');definitions.open=wasOpen;}
    });
    document.querySelector('[data-page="analytics"]').addEventListener('click',()=>{if(!loaded)void load();});
    window.addEventListener('fptbn-admin-logout',()=>{
        invalidate('');
        options('year',[],()=>'',null,'Năm hiện tại'); options('classId',[],()=>'',null,'Tất cả lớp'); options('teacherId',[],()=>'',null,'Tất cả giáo viên');
    });
    controls();
})();
