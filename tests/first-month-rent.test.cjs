// ค่าเช่าเดือนแรกจ่ายล่วงหน้าตอนทำสัญญาแล้ว บิลรอบแรกต้องไม่เก็บซ้ำ
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

const { prepaidCharges, recurringItem } = loadApp('src/lib/first-month-rent.ts', {}, '2026-12-24T05:00:00Z');
const room = { roomNumber: '101', tenantName: 'ก' };
const moveIn = (extra = {}) => ({
  id: 'I0001', invoiceNumber: 'INV-M-20261223-101-001', roomNumber: '101', tenantName: 'ก', billingDate: '2026-12-23', billingMonth: '2026-12',
  status: 'paid', items: [{ name: 'ค่าเช่าห้องพักล่วงหน้า (เดือนแรก)', amount: 3000 }, { name: 'เงินประกันมัดจำความเสียหาย', amount: 6000 }], ...extra,
});
const contract = (startDate, extra = {}) => ({ roomNumber: '101', tenantName: 'ก', startDate, ...extra });
const prepaid = (month, bills = [moveIn()], contracts = [contract('2026-12-23')], who = room) =>
  [...prepaidCharges(month, who, bills, contracts)].sort();

test('the first month is not charged again, the next month is', () => {
  assert.deepEqual(prepaid('2026-12'), ['rent']);
  assert.deepEqual(prepaid('2027-01'), []);
  assert.deepEqual(prepaid('2026-11'), []);
});

test('a 12-month stay pays rent 12 times', () => {
  const months = ['2026-12', ...Array.from({ length: 11 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`)];
  const monthly = months.map((m) => recurringItem('ค่าเช่า', 3000, prepaid(m).includes('rent')).amount);
  assert.equal(3000 + monthly.reduce((a, b) => a + b, 0), 36000);
});

test('only services paid at move-in are skipped', () => {
  const items = [
    ...moveIn().items,
    { name: 'ค่าบริการเช่าทีวีเดือนแรก', amount: 300 },
    { name: 'ค่าส่วนกลาง เดือนแรก', amount: 100 },
    { name: 'ค่าอุปกรณ์ & ครุภัณฑ์แรกเข้า', amount: 500 },
  ];
  assert.deepEqual(prepaid('2026-12', [moveIn({ items })]), ['common', 'rent', 'tv']);
  assert.deepEqual(prepaid('2026-12', [moveIn({ items: [{ name: 'เงินประกันมัดจำความเสียหาย', amount: 6000 }] })]), []);
});

test('the contract start decides the month, also when signed earlier or renewed later', () => {
  const january = [contract('2027-01-01')];
  assert.deepEqual(prepaid('2026-12', [moveIn()], january), ['rent']);
  assert.deepEqual(prepaid('2027-01', [moveIn()], january), ['rent']);
  assert.deepEqual(prepaid('2027-02', [moveIn()], january), []);

  const renewed = [contract('2027-12-23'), contract('2026-12-23', { status: 'superseded' })];
  assert.deepEqual(prepaid('2026-12', [moveIn()], renewed), ['rent']);
  assert.deepEqual(prepaid('2027-12', [moveIn()], renewed), []);
  assert.deepEqual(prepaid('2026-12', [moveIn()], []), ['rent']);
});

test('unpaid or cancelled move-in bills, other tenants and other rooms do not count', () => {
  assert.deepEqual(prepaid('2026-12', [moveIn({ status: 'cancelled' })]), []);
  assert.deepEqual(prepaid('2026-12', [moveIn({ status: 'unpaid' })]), []);
  assert.deepEqual(prepaid('2026-12', [moveIn({ tenantName: 'ข' })]), []);
  assert.deepEqual(prepaid('2026-12', undefined, undefined, { ...room, roomNumber: '102' }), []);
});

test('a prepaid line stays on the bill at 0 baht', () => {
  const paid = recurringItem('ค่าเช่าห้องพัก ธันวาคม 2569 (ห้อง 101)', 3000, true);
  assert.equal(paid.amount, 0);
  assert.match(paid.name, /ค่าเช่าห้องพัก ธันวาคม 2569.*จ่ายแล้วตอนทำสัญญา/);
  assert.equal(recurringItem('ค่าเช่า', 3000, false).amount, 3000);
});
