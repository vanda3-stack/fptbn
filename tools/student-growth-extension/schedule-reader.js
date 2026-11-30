/* Read only the timetable currently rendered by the signed-in FSP account. */
(() => {
  'use strict';
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const rootSelector = 'app-schedules-by-day-range-lecturer';
  const text = element => element?.textContent?.trim().replace(/\s+/g, ' ') || '';
  function parse(rootDocument = document) {
    const result = [];
    for (const root of rootDocument.querySelectorAll(rootSelector)) {
      const dates = {};
      for (const day of days) {
        const header = root.querySelector(`.cdk-column-${day}[role="columnheader"], mat-header-cell.cdk-column-${day}, th.cdk-column-${day}`);
        const match = text(header).match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
        if (match) dates[day] = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
      }
      const campus = text(root.querySelector('app-campuses-selection .mat-mdc-select-min-line, app-campuses-selection .mat-select-value-text'));
      for (const node of root.querySelectorAll('app-schedules-lecturer-slot-detail')) {
        const cell = node.closest('mat-cell, td, [role="cell"]');
        const row = node.closest('mat-row, tr, [role="row"]');
        const day = days.find(value => cell?.classList.contains(`cdk-column-${value}`));
        const slot = text(row?.querySelector('.cdk-column-Slot-Day')).match(/^(\d+)\s*\((\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})\)/);
        const lines = [...node.querySelectorAll('ul > li')].map(text);
        const field = label => lines.find(line => new RegExp(`^${label}\\s*:`, 'i').test(line))?.replace(/^[^:]+:\s*/, '') || '';
        const cls = field('Class');
        const subject = lines.find(line => line && !/^(Room|Class|Students)\s*:/i.test(line)) || '';
        if (!cls || !slot || !dates[day]) continue;
        const count = field('Students');
        const date = dates[day];
        const key = JSON.stringify([campus, date, slot[1], cls, subject]);
        result.push({node, cls, subject, date, day, campus, slot: slot[1], start: slot[2].padStart(5, '0'), end: slot[3].padStart(5, '0'), room: field('Room'), students: /^\d+$/.test(count) ? Number(count) : null, key});
      }
    }
    return result.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.cls.localeCompare(b.cls));
  }
  globalThis.SGScheduleReader = {parse, rootSelector};
})();
