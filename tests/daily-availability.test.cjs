// จองรายวันล่วงหน้า: ห้องต้องว่างจนถึงวันเช็คอิน จองซ้อนวันไม่ได้ และยกเลิกได้โดยค่าจองไม่คืน
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

const TODAY = '2026-12-24';
const lib = loadApp('src/lib/daily-availability.ts', {}, '2026-12-24T03:00:00Z');
const room = (extra = {}) => ({ id: 'R0001', propertyId: 'P0001', roomNumber: '101', status: 'vacant', ...extra });
const booking = (extra = {}) => ({
  id: 'b1', propertyId: 'P0001', roomNumber: '101', guestName: 'คุณเอ', status: 'confirmed',
  checkInDate: '2027-01-20', checkOutDate: '2027-01-22', ...extra,
});
const statusOf = (r, bookings, today = TODAY) => lib.roomsWithBookings([r], bookings, today)[0].status;
const problem = (r, bookings, from, to) => lib.roomBookingProblem(r, bookings, from, to, TODAY);

test('an advance booking leaves the room vacant until its check-in day', () => {
  assert.equal(statusOf(room(), [booking()]), 'vacant');
  assert.equal(statusOf(room(), [booking()], '2027-01-19'), 'vacant');
  assert.equal(statusOf(room(), [booking()], '2027-01-20'), 'daily');
  // ลูกค้าไม่มา: ห้องยังขึ้นจองจนกว่าจะเช็คอินหรือยกเลิก
  assert.equal(statusOf(room(), [booking()], '2027-01-25'), 'daily');
});

test('rooms locked by the old behaviour become vacant again, real guests stay', () => {
  const locked = room({ status: 'daily', currentTenant: { fullName: 'คุณเอ', tenantType: 'daily' } });
  const freed = lib.roomsWithBookings([locked], [booking()], TODAY)[0];
  assert.equal(freed.status, 'vacant');
  assert.equal(freed.currentTenant, undefined);
  assert.equal(statusOf(locked, [booking({ status: 'cancelled' })]), 'vacant');
  assert.equal(statusOf(locked, [booking({ id: 'b2', status: 'checked_in', checkInDate: '2026-12-23', checkOutDate: '2026-12-25' }), booking()]), 'daily');
  assert.equal(statusOf(locked, []), 'daily');
  for (const status of ['cleaning', 'occupied', 'maintenance']) {
    assert.equal(statusOf(room({ status }), [booking({ checkInDate: TODAY })]), status);
  }
});

test('stays may touch on the same day but not overlap', () => {
  const b = [booking()];
  assert.equal(problem(room(), b, '2027-01-18', '2027-01-20'), null);
  assert.equal(problem(room(), b, '2027-01-22', '2027-01-23'), null);
  assert.match(problem(room(), b, '2027-01-19', '2027-01-21'), /มีคนจองแล้ว/);
  assert.match(problem(room(), b, '2027-01-10', '2027-01-30'), /มีคนจองแล้ว/);
  assert.equal(problem(room(), [booking({ status: 'cancelled' })], '2027-01-20', '2027-01-22'), null);
  assert.equal(problem(room({ roomNumber: '102' }), b, '2027-01-20', '2027-01-22'), null);
});

test('today needs a ready room; later dates do not', () => {
  const staying = booking({ id: 'b2', status: 'checked_in', checkInDate: '2026-12-20', checkOutDate: '2026-12-23' });
  assert.match(problem(room({ status: 'daily' }), [staying], TODAY, '2026-12-25'), /มีผู้เข้าพักอยู่/);
  assert.equal(problem(room({ status: 'daily' }), [staying], '2026-12-25', '2026-12-26'), null);
  assert.match(problem(room({ status: 'cleaning' }), [], TODAY, '2026-12-25'), /ทำความสะอาด/);
  assert.equal(problem(room({ status: 'cleaning' }), [], '2026-12-25', '2026-12-26'), null);
  assert.match(problem(room({ status: 'occupied' }), [], '2027-01-01', '2027-01-02'), /รายเดือน/);
  assert.match(problem(room({ status: 'maintenance' }), [], '2027-01-01', '2027-01-02'), /ซ่อม/);
});

test('check-in waits for the day, the previous guest and the cleaning', () => {
  const due = booking({ checkInDate: TODAY, checkOutDate: '2026-12-26' });
  const check = (r, b, all) => lib.checkInProblem(r, b, all || [b], TODAY);
  assert.equal(check(room(), due), null);
  assert.match(check(room(), booking()), /ยังไม่ถึงวันเช็คอิน/);
  assert.match(check(room({ status: 'daily' }), due, [due, booking({ id: 'b2', status: 'checked_in' })]), /ยังไม่เช็คเอาท์/);
  assert.match(check(room({ status: 'cleaning' }), due), /ทำความสะอาด/);
  assert.match(check(room({ status: 'occupied' }), due), /รายเดือน/);
  assert.match(check(room(), booking({ status: 'cancelled' })), /ยกเลิก/);
});

test('the guest staying now is never mixed up with the next booking', () => {
  const next = booking();
  const staying = booking({ id: 'b2', status: 'checked_in', checkInDate: '2026-12-23', checkOutDate: '2026-12-25' });
  const r = room({ status: 'daily' });
  assert.equal(lib.currentBooking(r, [next, staying], TODAY).id, 'b2');
  assert.equal(lib.currentBooking(r, [next], TODAY), undefined);
  assert.deepEqual(Array.from(lib.upcomingBookings([next, staying], '101', TODAY), (b) => b.id), ['b1']);
});

async function openDb({ rooms, bookings, tenants = [], invoices = [], serverRows = [] }) {
  const db = { fail: false };
  const query = {
    then: (ok, fail) => Promise.resolve(db.fail ? { data: null, error: { message: 'down' } } : { data: serverRows, error: null }).then(ok, fail),
  };
  for (const m of ['select', 'order', 'limit', 'range', 'in', 'eq', 'or', 'not', 'insert', 'delete', 'update', 'upsert', 'maybeSingle']) query[m] = () => query;
  const { DatabaseService } = loadApp('src/lib/database.service.ts', { '@/lib/supabase': { supabase: { from: () => query } } }, '2026-12-24T03:00:00Z');
  await DatabaseService.persistBatch({
    pakdee_dev_rooms: rooms, pakdee_dev_daily_bookings: bookings, pakdee_dev_tenants: tenants, pakdee_dev_invoices: invoices,
  });
  return { db, service: DatabaseService };
}
const roomIn = async (service, number = '101') => (await service.getRooms('P0001')).find((r) => r.roomNumber === number);

test('booking in advance does not change the saved room; check-in does and links the guest', async () => {
  const guest = { id: 'T0001', propertyId: 'P0001', tenantType: 'daily', fullName: 'คุณเอ', phone: '0812345678' };
  const { service } = await openDb({ rooms: [room()], bookings: [], tenants: [guest] });
  await service.addDailyBooking(booking({ tenantId: 'T0001' }), 'P0001');
  assert.equal((await roomIn(service)).status, 'vacant');
  await service.updateDailyBooking('b1', { status: 'checked_in' });
  assert.equal((await roomIn(service)).status, 'daily');
  assert.equal((await service.getTenants('P0001')).find((t) => t.id === 'T0001').roomNumber, '101');
});

test('cancelling keeps the booking and the fee receipt, frees an old locked room, and only works before check-in', async () => {
  const receipt = { id: 'I0001', propertyId: 'P0001', invoiceNumber: 'INV-DBK-1', roomNumber: '101', tenantName: 'คุณเอ (รายวัน)', status: 'paid', totalAmount: 200, billingDate: TODAY, dueDate: TODAY, items: [{ name: 'ค่าจอง', amount: 200 }] };
  const { service } = await openDb({
    rooms: [room({ status: 'daily' }), room({ id: 'R0002', roomNumber: '102', status: 'daily' }), room({ id: 'R0009', propertyId: 'P0002', status: 'daily' })],
    bookings: [
      booking({ bookingFee: 200, bookingFeePaidAt: '2026-12-24T01:00:00Z' }),
      booking({ id: 'b2', roomNumber: '102', status: 'checked_in' }),
    ],
    invoices: [receipt],
  });
  assert.equal(await service.cancelDailyBooking('b1'), true);
  assert.equal(await service.cancelDailyBooking('b1'), false);
  assert.equal(await service.cancelDailyBooking('b2'), false);
  const saved = await service.getDailyBookings('P0001');
  assert.deepEqual(Array.from(saved, (b) => b.status), ['cancelled', 'checked_in']);
  assert.equal((await roomIn(service)).status, 'vacant');
  assert.equal((await roomIn(service, '102')).status, 'daily');
  assert.equal((await service.getRooms('P0002'))[0].status, 'daily');
  const invoices = await service.getInvoices('P0001');
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0].status, 'paid');
  assert.equal(invoices[0].totalAmount, 200);
});

test('saving looks at the bookings on the server, and falls back quietly when it cannot', async () => {
  const { db, service } = await openDb({
    rooms: [room()], bookings: [],
    serverRows: [{ id: 'D0001', room_number: '101', status: 'confirmed', check_in_date: '2027-01-20', check_out_date: '2027-01-22' }],
  });
  const latest = await service.fetchRoomBookings('101', 'P0001');
  assert.equal(lib.overlappingBooking(latest, '101', '2027-01-21', '2027-01-23', TODAY).id, 'D0001');
  db.fail = true;
  assert.equal((await service.fetchRoomBookings('101', 'P0001')).length, 0);
});
