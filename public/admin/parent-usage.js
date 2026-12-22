'use strict';
(() => {
    const panel = document.getElementById('parentUsage');
    if (!panel) return;
    const find = selector => panel.querySelector(selector);
    const form = find('form'), {from, to, classId, keyword, view, download} = form.elements;
    const status = find('[role=status]'), metrics = find('.analytics-metrics'), table = find('.table-wrapper');
    const body = find('tbody'), pages = find('.usage-pages'), [prev, next] = pages.querySelectorAll('button');
    const date = ms => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
    const clock = new Intl.DateTimeFormat('vi-VN', {timeZone:'Asia/Ho_Chi_Minh', dateStyle:'short', timeStyle:'medium'});
    const normalize = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
    const values = r => [r.full_name, r.student_code, r.class_code, r.open_count, r.view_count,
        r.last_view_at ? clock.format(r.last_view_at) : 'Chưa ghi nhận'];
    const pageSize = 25;
    let rows = null, filtered = [], generation = 0, page = 0;
    function defaults() {
        const now = Date.now();
        from.max = to.max = to.value = date(now);
        from.value = date(now - 29 * 86400000);
    }
    function clear(message) {
        generation++;
        rows = null; filtered = [];
        body.replaceChildren(); metrics.replaceChildren();
        table.hidden = metrics.hidden = pages.hidden = download.disabled = true;
        status.textContent = message;
    }
    function showPage(index) {
        page = index;
        const start = page * pageSize;
        body.replaceChildren();
        for (const row of filtered.slice(start, start + pageSize)) {
            const tr = body.insertRow();
            for (const value of values(row)) tr.insertCell().textContent = value;
        }
        table.hidden = !filtered.length;
        pages.hidden = filtered.length <= pageSize;
        prev.disabled = !page;
        next.disabled = start + pageSize >= filtered.length;
        pages.querySelector('span').textContent = 'Trang ' + (page + 1) + ' / ' + Math.ceil(filtered.length / pageSize);
    }
    function filter() {
        if (!rows) return;
        const search = normalize(keyword.value);
        filtered = rows.filter(r => (!classId.value || String(r.class_id) === classId.value)
            && (!view.value || (r.view_count > 0) === (view.value === 'yes'))
            && normalize(r.full_name + ' ' + r.student_code).includes(search));
        const distinct = list => new Set(list.map(r => r.student_id)).size;
        const total = field => filtered.reduce((sum, r) => sum + r[field], 0);
        metrics.replaceChildren();
        for (const [title, value] of [
            ['HS trong kết quả', distinct(filtered)], ['HS có PH theo dõi', distinct(filtered.filter(r => r.view_count))],
            ['Phiên mở trang PH', total('open_count')], ['Phiên theo dõi', total('view_count')]
        ]) {
            const card = document.createElement('article');
            card.className = 'analytics-metric';
            const label = document.createElement('span'), count = document.createElement('strong');
            label.textContent = title; count.textContent = value.toLocaleString('vi-VN');
            card.append(label, count); metrics.append(card);
        }
        metrics.hidden = false;
        download.disabled = !filtered.length;
        status.textContent = !rows.length ? 'Chưa ghi nhận phiên PH trong khoảng ngày này.'
            : !filtered.length ? 'Không tìm thấy học sinh phù hợp.' : 'Sắp xếp theo hoạt động gần nhất của trang PH.';
        showPage(0);
    }
    async function load() {
        clear('Đang tải thống kê phụ huynh…');
        const request = generation, token = sessionStorage.getItem('fptbnAdminToken');
        const query = new URLSearchParams({from:from.value, to:to.value});
        try {
            const response = await fetch('/api/admin/analytics/parents?' + query, {cache:'no-store'});
            const data = await response.json();
            if (request !== generation || token !== sessionStorage.getItem('fptbnAdminToken')) return;
            if (!response.ok || !data.success || !Array.isArray(data.rows)) {
                status.textContent = data.message || 'Chưa tải được báo cáo. Vui lòng thử lại.';
                return;
            }
            rows = data.rows;
            const selected = classId.value;
            const classes = new Map(rows.map(r => [String(r.class_id), r.class_code]));
            classId.replaceChildren(new Option('Tất cả lớp', ''));
            for (const [id, label] of [...classes].sort((a,b) => a[1].localeCompare(b[1], 'vi', {numeric:true}))) {
                classId.add(new Option(label, id));
            }
            if (classes.has(selected)) classId.value = selected;
            filter();
        } catch {
            if (request === generation) clear('Không tải được báo cáo. Thầy cô vui lòng thử lại.');
        }
    }
    download.onclick = () => {
        if (!filtered.length) return;
        const cell = value => {
            const raw = String(value);
            return '"' + (/^\s*[=+@-]/.test(raw) ? "'" : '') + raw.replace(/"/g, '""') + '"';
        };
        const header = [...panel.querySelectorAll('th')].map(th => th.textContent);
        const csv = [header, ...filtered.map(values)].map(row => row.map(cell).join(',')).join('\r\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], {type:'text/csv;charset=utf-8'}));
        link.download = 'phu-huynh-' + from.value + '-' + to.value + '.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
    defaults();
    prev.onclick = () => showPage(page - 1);
    next.onclick = () => showPage(page + 1);
    keyword.oninput = classId.onchange = view.onchange = filter;
    from.oninput = to.oninput = () => clear('Bấm Cập nhật để xem khoảng ngày đã chọn.');
    form.onsubmit = e => {e.preventDefault(); load();};
    panel.ontoggle = () => {if (panel.open && form.checkValidity()) load();};
    window.addEventListener('fptbn-admin-logout', () => {
        clear(''); panel.open = false; form.reset(); defaults();
        classId.replaceChildren(new Option('Tất cả lớp', ''));
    });
})();
