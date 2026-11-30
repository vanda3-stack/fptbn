(function (root) {
  'use strict';
  const DAY = 86400000;
  const labels = {'-1': 'Cần hỗ trợ thêm', '0': 'Chưa thay đổi', '1': 'Tiến bộ nhẹ', '2': 'Tiến bộ rõ', '9': 'Chưa quan sát'};
  const trendLabels = {improving: 'Có tiến bộ', unchanged: 'Chưa thay đổi rõ', declining: 'Cần hỗ trợ thêm', insufficient: 'Chưa đủ dữ liệu'};
  function validDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
  }
  const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
  function vietnamDate(value = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date(value));
    return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key).value).join('-');
  }
  const latest = rows => [...new Map(rows.map(r => [r.id, r])).values()];
  function period(rows) {
    const valid = rows.filter(r => [-1, 0, 1, 2].includes(Number(r.muc_do)) && String(r.muc_do).trim() !== '');
    const distribution = {'-1': 0, '0': 0, '1': 0, '2': 0, '9': 0};
    for (const r of rows) if (Object.hasOwn(distribution, r.muc_do)) distribution[r.muc_do]++;
    return {
      total: rows.length, count: valid.length, days: new Set(valid.map(r => r.ngay)).size,
      average: valid.length ? valid.reduce((a, r) => a + Number(r.muc_do), 0) / valid.length : null,
      positiveRate: valid.length ? valid.filter(r => Number(r.muc_do) > 0).length / valid.length * 100 : null,
      distribution
    };
  }
  function report({students = [], teachers = [], schedules = [], observations = []}, {from, to, cls = '', status = '', query = ''}) {
    if (!validDate(from) || !validDate(to) || from > to) throw new Error('Khoảng ngày không hợp lệ.');
    const length = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    if (length > 366) throw new Error('Chọn tối đa 366 ngày cho mỗi giai đoạn.');
    const previous = {from: shift(from, -length), to: shift(from, -1)};
    const slots = new Map(latest(schedules).map(s => [s.id, s]));
    const teacherMap = new Map(latest(teachers).map(t => [t.id, t]));
    const pupils = latest(students).filter(s => (!cls || s.lop === cls) && (!status || s.trang_thai === status) && (!query || [s.ho_ten, s.ma_hs, s.lop, s.noi_dung, s.muc_tieu, s.gv_phu_trach].join(' ').toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi'))));
    const grouped = new Map();
    let unmatched = 0;
    for (const r of latest(observations)) {
      const slot = slots.get(r.tiet_id);
      // Only a matched lesson gives a reliable observation date. Edits do not move it to today.
      if (!slot || !validDate(slot.ngay) || slot.giao_vien !== r.giao_vien || !Object.hasOwn(labels, r.muc_do)) { unmatched++; continue; }
      const row = {...r, ngay: slot.ngay, tiet: slot.tiet, mon: slot.mon, lop: slot.lop, teacher: teacherMap.get(r.giao_vien)?.ho_ten || 'Giáo viên đã ghi nhận'};
      if (!grouped.has(r.hoc_sinh_id)) grouped.set(r.hoc_sinh_id, []);
      grouped.get(r.hoc_sinh_id).push(row);
    }
    const eligibleByClass = new Map();
    for (const slot of slots.values()) {
      if (slot.ngay < from || slot.ngay > to) continue;
      if (!eligibleByClass.has(slot.lop)) eligibleByClass.set(slot.lop, new Set());
      eligibleByClass.get(slot.lop).add(slot.id);
    }
    const items = pupils.map(student => {
      const history = (grouped.get(student.id) || []).sort((a, b) => b.ngay.localeCompare(a.ngay) || Number(b.tiet) - Number(a.tiet) || String(b.cap_nhat_luc).localeCompare(String(a.cap_nhat_luc)));
      const currentRows = history.filter(r => r.ngay >= from && r.ngay <= to);
      const previousRows = history.filter(r => r.ngay >= previous.from && r.ngay <= previous.to);
      const current = period(currentRows), before = period(previousRows);
      const enough = current.count >= 2 && before.count >= 2 && current.days >= 2 && before.days >= 2;
      const delta = enough ? current.average - before.average : null;
      const trend = !enough ? 'insufficient' : delta >= 0.5 ? 'improving' : delta <= -0.5 ? 'declining' : 'unchanged';
      // Coverage uses unique teacher/lesson opportunities in the student's current class.
      const eligibleIds = eligibleByClass.get(student.lop) || new Set();
      const observed = new Set(currentRows.filter(r => eligibleIds.has(r.tiet_id)).map(r => r.tiet_id)).size;
      return {student, current, before, delta, trend, history, currentRows, expected: eligibleIds.size, observed,
        coverage: eligibleIds.size ? observed / eligibleIds.size * 100 : null,
        overdue: student.trang_thai === 'Đang theo dõi' && validDate(student.ngay_xem_lai) && student.ngay_xem_lai < vietnamDate()};
    });
    const sum = rows => ({students: rows.length, active: rows.filter(r => r.student.trang_thai === 'Đang theo dõi').length,
      improving: rows.filter(r => r.trend === 'improving').length, unchanged: rows.filter(r => r.trend === 'unchanged').length,
      declining: rows.filter(r => r.trend === 'declining').length, insufficient: rows.filter(r => r.trend === 'insufficient').length,
      overdue: rows.filter(r => r.overdue).length, ...period(rows.flatMap(r => r.currentRows))});
    const classes = [...new Set(items.map(r => r.student.lop))].sort((a, b) => a.localeCompare(b, 'vi', {numeric: true})).map(lop => ({lop, ...sum(items.filter(r => r.student.lop === lop))}));
    return {from, to, previous, days: length, items, classes, summary: sum(items), unmatched};
  }
  function csv(report) {
    const cell = value => '"' + String(value ?? '').replace(/^(?:\s*[=+\-@]|[\t\r\n])/, "'$&").replaceAll('"', '""') + '"';
    const rows = [['Mã HS', 'Họ tên', 'Lớp', 'Trạng thái hồ sơ', 'Từ ngày', 'Đến ngày', 'Kết luận', 'Ghi nhận hợp lệ', 'Chưa quan sát', 'Điểm TB trước', 'Điểm TB hiện tại', 'Chênh lệch', 'Tỷ lệ ghi nhận tiến bộ (%)', 'Ngày xem lại']];
    for (const r of report.items) rows.push([r.student.ma_hs, r.student.ho_ten, r.student.lop, r.student.trang_thai, report.from, report.to, trendLabels[r.trend], r.current.count, r.current.distribution['9'], r.before.average?.toFixed(2), r.current.average?.toFixed(2), r.delta?.toFixed(2), r.current.positiveRate?.toFixed(1), r.student.ngay_xem_lai]);
    return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
  }
  const api = {report, period, labels, trendLabels, validDate, shift, vietnamDate, csv};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StudentGrowthAnalytics = api;
})(globalThis);
