// ย้ายออก / เช็คเอาท์รายวัน ต้องไม่รับเลขมิเตอร์ต่ำกว่าเดิม
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadApp } = require('./load-app.cjs');

const NOW = '2026-12-24T05:00:00Z';
const { isMeterDecreased, meterDecreaseMessage } = loadApp('src/lib/meter-check.ts', {}, NOW);

test('only a number below the previous reading is rejected', () => {
  assert.equal(isMeterDecreased(100, 50), true);
  assert.equal(isMeterDecreased(100, 99.9), true);
  assert.equal(isMeterDecreased(0, -1), true);
  assert.equal(isMeterDecreased(100, 100), false);
  assert.equal(isMeterDecreased(100, 150), false);
  assert.equal(isMeterDecreased(100, ''), false);
  assert.equal(isMeterDecreased(100, undefined), false);
});

test('the message names each meter that is too low', () => {
  assert.equal(meterDecreaseMessage({ prev: 100, curr: 100 }, { prev: 10, curr: 12 }), '');
  const both = meterDecreaseMessage({ prev: 100, curr: 50 }, { prev: 10, curr: 4 });
  assert.match(both, /มิเตอร์ไฟ 50 ต่ำกว่าเลขเดิม 100/);
  assert.match(both, /มิเตอร์น้ำ 4 ต่ำกว่าเลขเดิม 10/);
  assert.doesNotMatch(meterDecreaseMessage({ prev: 100, curr: 150 }, { prev: 10, curr: 4 }), /มิเตอร์ไฟ/);
});

test('the warning under the field shows only when the number is too low', () => {
  const { MeterDecreaseWarning } = loadApp('src/components/meter/meter-decrease-warning.tsx', {}, NOW);
  const html = (props) => renderToStaticMarkup(React.createElement(MeterDecreaseWarning, props));
  assert.match(html({ prev: 100, curr: 50 }), /เลขต่ำกว่าเดิม \(100\)/);
  assert.equal(html({ prev: 100, curr: 100 }), '');
  assert.equal(html({ prev: 100, curr: '' }), '');
});
