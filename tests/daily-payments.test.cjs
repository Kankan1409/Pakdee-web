const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const ex = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/daily-payments.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
  { exports: ex, require: () => ({}) }
);
const { dailyRoomAmounts, dailyCheckoutAmounts } = ex;

// ค่าห้อง 500 (1 คืน) · จอง 200 · มัดจำคีย์การ์ด 500
const booked = { totalRoomPrice: 500, dailyRate: 500, nights: 1, bookingFee: 200, bookingFeePaidAt: '2026-12-04T01:00:00Z', keyDeposit: 500 };
const checkedIn = { ...booked, checkInPaidAt: '2026-12-04T07:00:00Z' };

test('check-in collects the room price minus the booking fee', () => {
  const a = dailyRoomAmounts(booked);
  assert.equal(a.roomTotal, 500);
  assert.equal(a.feePaid, 200);
  assert.equal(a.roomRemaining, 300);
});

test('booking fee not paid yet = nothing deducted; fee never above the room price', () => {
  assert.equal(dailyRoomAmounts({ ...booked, bookingFeePaidAt: undefined }).roomRemaining, 500);
  assert.equal(dailyRoomAmounts({ ...booked, bookingFee: 900 }).roomRemaining, 0);
});

test('checkout with no extras: room already paid, full deposit back', () => {
  const c = dailyCheckoutAmounts(checkedIn, 0);
  assert.equal(c.roomDue, 0);
  assert.equal(c.collect, 0);
  assert.equal(c.refund, 500);
});

test('extras are taken from the deposit first, the rest is collected', () => {
  const small = dailyCheckoutAmounts(checkedIn, 100);
  assert.deepEqual([small.covered, small.refund, small.collect], [100, 400, 0]);
  const big = dailyCheckoutAmounts(checkedIn, 700);
  assert.deepEqual([big.covered, big.refund, big.collect], [500, 0, 200]);
});

test('books balance: income − refund = room price + extras', () => {
  for (const extras of [0, 100, 500, 700]) {
    const c = dailyCheckoutAmounts(checkedIn, extras);
    const income = 200 /* booking */ + (300 + 500) /* check-in */ + c.collect;
    assert.equal(income - c.refund, 500 + extras, `extras ${extras}`);
  }
});

test('old bookings (no check-in payment) keep the old checkout: whole room + extras at checkout', () => {
  const old = { totalRoomPrice: 650, dailyRate: 650, nights: 1, keyDeposit: 500, roomDeposit: 500 };
  const c = dailyCheckoutAmounts(old, 50);
  assert.equal(c.paidAtCheckIn, false);
  assert.equal(c.collect, 700);
  assert.equal(c.refund, 1000);
});
