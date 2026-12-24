// การ์ด "เสร็จสิ้นแล้ว" เคยรวมค่าซ่อมของงานที่ยังไม่เสร็จด้วย
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadApp } = require('./load-app.cjs');

const { RepairsManagementView } = loadApp('src/components/repairs/repairs-management-view.tsx', {
  '@/components/repairs/repair-work-order-modal': { RepairWorkOrderModal: () => null, formatRepairDate: () => '', repairReporter: () => ({ name: '', phone: '' }) },
}, '2026-12-24T05:00:00Z');
const repair = (id, status, cost) => ({
  id, status, cost, roomNumber: '101', category: 'air', title: 'แอร์', description: '', priority: 'normal', reportedAt: '2026-12-24',
});
const render = (repairs) =>
  renderToStaticMarkup(React.createElement(RepairsManagementView, { repairs, rooms: [] })).replace(/<!-- -->/g, '');

test('an unfinished repair counts as an estimate, not as a finished repair cost', () => {
  const html = render([repair('E1', 'pending', 300)]);
  assert.match(html, /ค่าซ่อมรวม ฿0</);
  assert.match(html, /ประมาณการงานที่ยังไม่เสร็จ ฿300</);
});

test('finished and unfinished costs are kept apart', () => {
  const html = render([repair('E1', 'completed', 1200), repair('E2', 'in_progress', 300), repair('E3', 'pending', 50)]);
  assert.match(html, /ค่าซ่อมรวม ฿1,200</);
  assert.match(html, /ประมาณการงานที่ยังไม่เสร็จ ฿350</);
  assert.doesNotMatch(render([repair('E1', 'completed', 1200)]), /ประมาณการงาน/);
});
