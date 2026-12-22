'use strict';

function fold(value) {
  return String(value ?? '').toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

function usernameFor(child) {
  const words = fold(child.full_name).match(/[a-z]+/g);
  if (!words) return '';
  const given = words.pop();
  return given + words.map(word => word[0]).join('') + fold(child.class_code).replace(/\s/g, '');
}

function parseUsername(value) {
  if (typeof value !== 'string' || value.length > 100) return null;
  const normalized = fold(value).replace(/\s/g, '');
  if (/^fbn\d{1,5}ph$/.test(normalized)) return null;
  const match = /^([a-z]+[a-z0-9_]*\d[a-z0-9_]*)(?:-(\d{5}))?$/.exec(normalized);
  return match && {name: match[1], digits: match[2]};
}

async function resolveChild(db, lookup, {name, digits}) {
  // Only look up active enrolments whose class is a suffix. Compare the
  // complete username in JS, including for overlapping class codes (1A1, 11A1).
  const [rows] = await db.query(`
    SELECT s.id,s.student_code,s.full_name,c.class_code
    FROM classes c JOIN school_years sy ON sy.id=c.school_year_id
    JOIN student_enrollments se ON se.class_id=c.id
    JOIN students s ON s.id=se.student_id
    WHERE sy.is_current=1 AND c.is_active=1 AND s.is_active=1
      AND RIGHT(?,CHAR_LENGTH(REPLACE(c.class_code,' ','')))=LOWER(REPLACE(c.class_code,' ',''))`, [name]);
  const matches = rows.filter(row => usernameFor(row) === name);
  if (matches.length > 1 && !digits) return {duplicate: true};
  const candidates = digits ? matches.filter(row => row.student_code === 'FBN' + digits) : matches;
  if (candidates.length !== 1) return {};
  // Reuse the student lookup: no ambiguous enrolments and no stale identity.
  const child = await lookup(candidates[0].student_code);
  if (child.id !== candidates[0].id || usernameFor(child) !== name) return {};
  return {child};
}

module.exports = {usernameFor, parseUsername, resolveChild};
