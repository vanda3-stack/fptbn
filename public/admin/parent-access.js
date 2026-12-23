'use strict';
(() => {
    const root = document.getElementById('page-parents');
    if (!root) return;
    const find = s => root.querySelector(s), form = find('form');
    const {keyword,gradeClass,state,day} = form.elements;
    const message = find('[role=status]'), time = find('.ph-feedback small'), metrics = find('.analytics-metrics');
    const table = find('.ph-list'), body = find('tbody'), pages = find('.usage-pages');
    const [previous,next] = pages.querySelectorAll('button');
    const modes = {
        sessions: {
            headers:['Học sinh','Lớp','Thiết bị PH','Đăng nhập','Trạng thái','Thao tác'],
            labels:{live:'Có tín hiệu HS',waiting:'Chờ học sinh',paused:'Tạm dừng trên lớp',offline:'Đã ngắt kết nối'},
            note:'Tự cập nhật mỗi 10 giây. Phiên còn hiệu lực tối đa 8 giờ, kể cả khi đã đóng tab. Ngắt phiên chỉ yêu cầu đăng nhập lại. Loại thiết bị do trình duyệt cung cấp.'
        },
        history: {
            headers:['Học sinh','Lớp','Thời điểm đăng nhập'],
            labels:{},
            note:'Ghi nhận một lần khi trang PH kết nối thành công trong mỗi phiên. Thời gian theo giờ Việt Nam. Xem Thống kê & xuất CSV để tổng hợp nhiều ngày.'
        },
        access: {
            headers:['Học sinh','Lớp','Quyền PH','Thời điểm khóa','Thao tác'],
            labels:{allowed:'Được đăng nhập',locked:'Đã khóa'},
            note:'Khóa PH sẽ ngắt tất cả phiên phụ huynh của học sinh và chặn đăng nhập mới cho đến khi mở khóa. Học sinh vẫn được học và làm bài bình thường.'
        }
    };
    const stamp = ms => new Date(Number(ms)).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour12:false});
    const today = () => new Date(Date.now()+7*3600000).toISOString().slice(0,10);
    const token = () => sessionStorage.getItem('fptbnAdminToken');
    const visible = () => root.classList.contains('active') && token() && !document.hidden;
    const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim();
    const size = 25;
    let mode='sessions', generation=0, rows=[], filtered=[], page=0, busy=false, saving=false, timer;
    function node(tag,text,css) {
        const el=document.createElement(tag);
        if (text!=null) el.textContent=text;
        if (css) el.className=css;
        return el;
    }
    function clear() {
        generation++; busy=saving=false; rows=[]; filtered=[]; page=0;
        table.hidden=metrics.hidden=pages.hidden=true;
        body.replaceChildren(); metrics.replaceChildren(); message.textContent=time.textContent='';
    }
    function show(index) {
        page=Math.max(0,Math.min(index,Math.ceil(filtered.length/size)-1));
        body.replaceChildren();
        table.hidden=!filtered.length;
        for (const r of filtered.slice(page*size,(page+1)*size)) {
            const tr=body.insertRow();
            function add(value,detail) {
                const td=tr.insertCell(), box=node('div');
                td.dataset.label=modes[mode].headers[td.cellIndex];
                box.append(value instanceof Node ? value : document.createTextNode(value));
                if (detail) box.append(node('small',detail));
                td.append(box);
            }
            add(node('strong',r.full_name),r.student_code);
            add(r.class_code || '—');
            if (mode==='history') {add(stamp(r.login_at));continue;}
            if (mode==='sessions') {
                add(r.device,r.connections>1?r.connections+' kết nối':'');
                add(stamp(r.login_at),'Hết hạn ' + stamp(r.expires_at));
            }
            add(node('span',modes[mode].labels[r.status],'ph-badge '+r.status),
                r.disconnected_at?'Từ '+stamp(r.disconnected_at):'');
            if (mode==='access') add(r.locked_at_ms?stamp(r.locked_at_ms):'—');
            const label = mode==='sessions'?'Ngắt phiên':r.locked_at_ms?'Mở khóa PH':'Khóa PH';
            const button=node('button',label,'ph-action'+(r.locked_at_ms?' unlock':''));
            button.type='button';button.disabled=saving;
            button.setAttribute('aria-label',label+' · '+r.full_name+' '+r.student_code);
            button.onclick=()=>change(r);
            add(button);
        }
        pages.hidden=filtered.length<=size;
        previous.disabled=page===0; next.disabled=(page+1)*size>=filtered.length;
        pages.querySelector('span').textContent='Trang '+(page+1)+' / '+Math.ceil(filtered.length/size);
    }
    function filter(index=0) {
        const q=fold(keyword.value);
        filtered=rows.filter(r=>(!state.value || r.status===state.value)
            && (!gradeClass.value || r.class_code===gradeClass.value)
            && fold(r.full_name+' '+r.student_code).includes(q));
        const count=key=>filtered.filter(r=>r.status===key).length;
        if (mode==='sessions') {
            metrics.replaceChildren();
            const online=filtered.filter(r=>r.connections);
            for (const [label,value] of [['Phiên đang kết nối',online.length],['HS có PH kết nối',new Set(online.map(r=>r.student_id)).size],
                ['Phiên có tín hiệu HS',count('live')],['Phiên đã ngắt kết nối',count('offline')]]) {
                const card=node('article',null,'analytics-metric');
                card.append(node('span',label),node('strong',value));metrics.append(card);
            }
            metrics.hidden=false;
        }
        message.textContent=filtered.length ? filtered.length+' kết quả' : rows.length?'Không có kết quả phù hợp.'
            : mode==='sessions'?'Không có phiên PH còn hiệu lực.':mode==='history'?'Chưa ghi nhận lượt đăng nhập trong ngày này.':'Chưa có học sinh.';
        show(index);
    }
    async function request(path,options={}) {
        const response=await fetch('/api/admin/'+path,{cache:'no-store',...options});
        const data=await response.json();
        if (!response.ok || !data.success) throw Error(data.message || 'Không thực hiện được yêu cầu.');
        return data;
    }
    async function load(notice='') {
        if (!visible() || busy) return;
        const version=++generation, auth=token();
        busy=true;
        if (!rows.length) message.textContent='Đang tải…';
        try {
            const path=mode==='history'?'analytics/parent-logins?date='+encodeURIComponent(day.value):'parents/'+mode;
            const data=await request(path);
            if (generation!==version || auth!==token()) return;
            rows=data.rows;
            if (mode==='access') for (const r of rows) r.status=r.locked_at_ms?'locked':'allowed';
            const selected=gradeClass.value;
            const classes=new Set(rows.map(r=>r.class_code).filter(Boolean));
            if (selected) classes.add(selected);
            gradeClass.replaceChildren(new Option('Tất cả lớp',''));
            for (const c of [...classes].sort((a,b)=>a.localeCompare(b,'vi',{numeric:true}))) gradeClass.add(new Option(c,c));
            gradeClass.value=selected;
            filter(page);
            time.textContent='Cập nhật '+stamp(data.now || Date.now());
            if (notice) message.textContent=notice;
        } catch {
            if (generation===version) {clear();message.textContent='Chưa tải được danh sách. Hãy bấm Làm mới để thử lại.';}
        } finally {if (generation===version) busy=false;}
    }
    async function change(row) {
        if (saving || !visible()) return;
        const single=mode==='sessions', lock=!row.locked_at_ms;
        const who=row.full_name+' ('+row.student_code+' · '+(row.class_code || 'chưa có lớp')+')';
        const question=single?'Ngắt phiên PH của '+who+' trên '+row.device+' đăng nhập lúc '+stamp(row.login_at)+'? PH có thể đăng nhập lại.'
            : lock?'Khóa đăng nhập PH của '+who+'? Tất cả phiên PH của học sinh này sẽ bị ngắt. Học sinh vẫn được học bình thường.'
            :'Cho phép PH của '+who+' đăng nhập lại?';
        if (!window.confirm(question)) return;
        const version=++generation, auth=token();
        saving=busy=true;
        table.querySelectorAll('button').forEach(button=>button.disabled=true);
        let notice;
        try {
            const path=single?'sessions/'+row.id+'/revoke':'access/'+row.student_id;
            await request('parents/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(single?{}:{locked:lock})});
            notice=(single?'Đã ngắt phiên PH của ':lock?'Đã khóa đăng nhập PH của ':'Đã mở khóa PH của ')+who+'.';
        } catch (error) {notice=error.message || 'Chưa xác nhận được thay đổi.';}
        if (version!==generation || auth!==token()) return;
        saving=busy=false;
        await load(notice);
    }
    function select(key) {
        clear();mode=key;
        for (const b of root.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
        day.parentElement.hidden=mode!=='history';
        day.required=mode==='history'; day.max=today(); day.value ||= day.max;
        state.parentElement.hidden=mode==='history';
        state.replaceChildren(new Option('Tất cả',''));
        for (const [value,label] of Object.entries(modes[mode].labels)) state.add(new Option(label,value));
        gradeClass.replaceChildren(new Option('Tất cả lớp',''));
        find('thead tr').replaceChildren(...modes[mode].headers.map(h=>node('th',h)));
        find('.ph-note').textContent=modes[mode].note;
        load();
    }
    for (const b of root.querySelectorAll('[data-mode]')) b.onclick=()=>select(b.dataset.mode);
    previous.onclick=()=>show(page-1);next.onclick=()=>show(page+1);
    keyword.oninput=state.onchange=gradeClass.onchange=()=>filter();
    day.onchange=()=>{clear();if (form.checkValidity()) load();};
    form.onsubmit=e=>{e.preventDefault();load();};
    find('#parentSummary').onclick=()=>{
        document.querySelector('.menu-item[data-page="analytics"]').click();
        const details=document.getElementById('parentUsage');
        if (details.open) details.querySelector('form').requestSubmit();
        details.open=true;details.scrollIntoView({block:'nearest'});
    };
    function leave() {
        clearInterval(timer);clear();form.reset();day.value='';
        gradeClass.replaceChildren(new Option('Tất cả lớp',''));
    }
    for (const item of document.querySelectorAll('.menu-item')) item.addEventListener('click',()=>{
        leave();
        if (item.dataset.page!=='parents') return;
        select('sessions');
        timer=setInterval(()=>{if(mode==='sessions')load();},10000);
    });
    document.addEventListener('visibilitychange',()=>{if(visible()&&form.checkValidity())load();});
    window.addEventListener('fptbn-admin-logout',leave);
})();
