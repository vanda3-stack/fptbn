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

// Use the same active enrolments and normalized keys in Admin and on the PH page.
async function roster(db, name, withAliases = true) {
  const alias = withAliases ? 'u.username AS custom_username' : 'NULL AS custom_username';
  const join = withAliases ? 'LEFT JOIN fptbn_parent_usernames u ON u.student_id=s.id' : '';
  const filter = name ? `AND (RIGHT(?,CHAR_LENGTH(REPLACE(c.class_code,' ','')))=LOWER(REPLACE(c.class_code,' ',''))
    ${withAliases ? 'OR u.username=?' : ''})` : '';
  const [rows] = await db.query(`
    SELECT s.id,s.student_code,s.full_name,c.class_code,${alias}
    FROM classes c JOIN school_years sy ON sy.id=c.school_year_id
    JOIN student_enrollments se ON se.class_id=c.id
    JOIN students s ON s.id=se.student_id
    ${join}
    WHERE sy.is_current=1 AND c.is_active=1 AND s.is_active=1 ${filter}`,
    !name ? [] : withAliases ? [name,name] : [name]);
  return rows.map(row => ({...row, base:usernameFor(row), custom:row.custom_username || ''}));
}

// Reserve every natural name even after a rename. Never route an ambiguous old
// name to another family just because one child has received a new username.
function owners(rows) {
  const keys = new Map();
  for (const row of rows) {
    for (const key of new Set([row.base, row.custom])) {
      if (!key) continue;
      if (!keys.has(key)) keys.set(key, []);
      keys.get(key).push(row);
    }
  }
  return keys;
}

function directory(rows) {
  const keys = owners(rows);
  const enrolments = new Map();
  for (const row of rows) enrolments.set(row.id, (enrolments.get(row.id) || 0) + 1);
  return rows.map(row => {
    const key = row.custom || row.base;
    const duplicate = (keys.get(key)?.length || 0) > 1;
    const invalid = enrolments.get(row.id) > 1;
    const fallback = !row.custom && /^FBN\d{5}$/.test(row.student_code) ? key + '-' + row.student_code.slice(3) : '';
    const login = invalid || !key || !parseUsername(key) ? '' : duplicate ? fallback : key;
    return {student_id:row.id, student_code:row.student_code, full_name:row.full_name, class_code:row.class_code,
      base:row.base.toUpperCase(), custom:row.custom.toUpperCase(), username:login.toUpperCase(),
      status:invalid ? 'enrolment' : duplicate ? 'duplicate' : !login ? 'invalid' : row.custom ? 'custom' : 'default'};
  });
}

async function resolveChild(db, lookup, {name, digits}, withAliases = false) {
  const rows = await roster(db, name, withAliases);
  const matches = owners(rows).get(name) || [];
  if (matches.length > 1 && !digits) return {duplicate:true};
  const candidates = matches.filter(row => (row.custom || row.base) === name &&
    (!digits || (!row.custom && row.student_code === 'FBN' + digits)));
  if (candidates.length !== 1) return {};
  const candidate = candidates[0], child = await lookup(candidate.student_code);
  if (child.id !== candidate.id || usernameFor(child) !== candidate.base) return {};
  return {child};
}

module.exports = {usernameFor, parseUsername, resolveChild, roster, directory, owners};
