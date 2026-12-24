// ปิดงานซ่อม → ค่าซ่อมลงเป็นรายจ่ายให้อัตโนมัติ ไม่ซ้ำ และแก้ตามใบงาน
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

async function openApp(repairs, expenses = []) {
  const db = { fail: false };
  const query = {
    then: (ok, fail) =>
      Promise.resolve(db.fail ? { data: null, error: { message: 'network down' } } : { data: [{ id: 'x' }], error: null }).then(ok, fail),
  };
  for (const m of ['select', 'order', 'limit', 'range', 'in', 'eq', 'or', 'not', 'insert', 'delete', 'update', 'upsert', 'maybeSingle']) {
    query[m] = () => query;
  }
  const { DatabaseService } = loadApp('src/lib/database.service.ts', { '@/lib/supabase': { supabase: { from: () => query } } }, '2026-12-23T23:30:00Z');
  await DatabaseService.persistBatch({ pakdee_dev_repairs: repairs, pakdee_dev_expenses: expenses });
  const amounts = async () => Array.from(await DatabaseService.getExpenses('P0001'), (e) => e.amount);
  return { db, service: DatabaseService, amounts };
}
const repair = (extra = {}) => ({
  id: 'F0001', propertyId: 'P0001', roomNumber: '101', category: 'air', title: 'แอร์ไม่เย็น', description: '', priority: 'normal',
  status: 'in_progress', cost: 300, technicianName: 'ช่างเอก', reportedAt: '2026-12-20', ...extra,
});

test('closing a repair records its cost once, on the Thai date', async () => {
  const { service } = await openApp([repair()]);
  await service.updateRepair('F0001', { status: 'completed', cost: 450 });
  await service.updateRepair('F0001', { workNotes: 'เปลี่ยนน้ำยา', cost: 450 });
  await service.updateRepairStatus('F0001', 'completed');

  const expenses = await service.getExpenses('P0001');
  assert.equal(expenses.length, 1);
  assert.equal(expenses[0].category, 'repairs');
  assert.equal(expenses[0].amount, 450);
  assert.equal(expenses[0].date, '2026-12-24');
  assert.equal(expenses[0].paidTo, 'ช่างเอก');
  assert.match(expenses[0].title, /101.*แอร์ไม่เย็น/);
});

test('nothing is recorded while the repair is open or free', async () => {
  const { service, amounts } = await openApp([repair(), repair({ id: 'F0002', cost: 0 })]);
  await service.updateRepair('F0001', { cost: 900 });
  await service.updateRepairStatus('F0002', 'completed');
  assert.deepEqual(await amounts(), []);
});

test('the expense follows a changed cost, a cost added late, and a reopened repair', async () => {
  const { service, amounts } = await openApp([repair({ cost: 0 })]);
  await service.updateRepairStatus('F0001', 'completed');
  await service.updateRepair('F0001', { cost: 500 });
  assert.deepEqual(await amounts(), [500]);
  await service.updateRepair('F0001', { cost: 350 });
  assert.deepEqual(await amounts(), [350]);
  await service.updateRepairStatus('F0001', 'in_progress');
  assert.deepEqual(await amounts(), []);
});

test('an expense the user deleted is not recorded again, and other expenses are left alone', async () => {
  const other = { id: 'E0009', propertyId: 'P0001', category: 'repairs', title: 'ซื้ออะไหล่', amount: 80, date: '2026-12-01', paidTo: 'ร้าน', notes: 'ใบแจ้งซ่อม F00010' };
  const { service, amounts } = await openApp([repair()], [other]);
  await service.updateRepairStatus('F0001', 'completed');
  assert.deepEqual(await amounts(), [300, 80]);
  const [own] = await service.getExpenses('P0001');
  await service.deleteExpense(own.id, 'P0001');
  await service.updateRepair('F0001', { workNotes: 'ตรวจซ้ำ', cost: 300 });
  assert.deepEqual(await amounts(), [80]);
});

test('a failed save records nothing, and trying again records the cost once', async () => {
  const { db, service, amounts } = await openApp([repair()]);
  db.fail = true;
  await assert.rejects(service.updateRepair('F0001', { status: 'completed' }));
  assert.deepEqual(await amounts(), []);
  db.fail = false;
  await service.updateRepair('F0001', { status: 'completed' });
  assert.deepEqual(await amounts(), [300]);
});
