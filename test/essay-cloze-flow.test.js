'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const hints = require('../public/ot/blank-hints');
const core = require('../public/ot/core');
const studentSource = fs.readFileSync(path.join(__dirname, '../public/ot/essay-student.js'), 'utf8');

test('Điền từ: gợi ý số từ không phải điều kiện chặn nộp bài', () => {
  assert.equal(hints.info('thông tin chính xác', 'thông tin rất chính xác').required, 4);
  assert.equal(hints.info('thông tin chính xác', 'thông tin rất chính xác').entered, 5);
  assert.doesNotMatch(studentSource, /OTBlankHints\.mismatch\s*\(/);
  assert.doesNotMatch(studentSource, /data-essay-blank/);
});
test('Viết lại câu thay cho điền từ, buộc nhập nội dung', () => {
  assert.match(studentSource, /Em hãy viết câu trả lời trước khi kiểm tra/);
  assert.match(studentSource, /!d\.text\.trim\(\)/);
});
test('Điền từ: đối chiếu theo nội dung, bỏ qua khác biệt hoa thường và dấu câu', () => {
  assert.deepEqual(core.checkBlanks(['[[Thông tin chính xác]]'], ['thông tin chính xác!']), [true]);
  assert.deepEqual(core.checkBlanks(['[[Thông tin chính xác]]'], ['thông tin sai']), [false]);
});
test('Điền từ: thứ tự ô trống và kết quả đúng sai bảo toàn', () => {
  const templates=['A [[máy tính]] và [[Internet]].', 'B [[thông tin]].'];
  assert.deepEqual(templates.flatMap(core.blanks), ['máy tính', 'Internet', 'thông tin']);
  assert.deepEqual(core.checkBlanks(templates, ['máy tính', 'internet', 'thông tin']), [true,true,true]);
});
test('Viết lại câu gửi API và hiển thị từng tiêu chí', () => {
  assert.match(studentSource, /await api\('\/packs\/'\+pack\.id\+'\/attempts',body\)/);
  assert.match(studentSource, /Đối chiếu từng ý/);
  assert.match(studentSource, /f\.components\.map/);
});
