// วันที่ออกบิลเคยเป็นวันที่ 25 เสมอ · วันที่ออก (billingDate) กับรอบบิล (billingMonth) ต้องแยกกัน
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');
const dates = require('./load-invoice-dates.cjs');

/** ฐานปลอม: เก็บแถวที่บันทึก และใส่ created_at ตอนเพิ่มแถวครั้งแรกเหมือนฐานจริง */
function createDb(now) {
  const tables = { properties: [{ id: 'P0001', name: 'A' }] };
  const from = (name) => {
    const rows = (tables[name] ||= []);
    const query = {
      then: (ok, fail) => Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(ok, fail),
      async upsert(input) {
        for (const row of [].concat(input)) {
          const old = rows.find((r) => r.id === row.id);
          if (old) Object.assign(old, row);
          else rows.push({ created_at: now, ...row });
        }
        return { error: null };
      },
    };
    for (const m of ['select', 'order', 'limit', 'range', 'in', 'eq', 'not', 'insert', 'delete']) query[m] = () => query;
    return query;
  };
  return { tables, supabase: { from } };
}
const relational = (db, now) => loadApp('src/lib/supabase-relational.ts', { '@/lib/supabase': { supabase: db.supabase } }, now);
const freshDevice = async (db) => (await relational(db, '2027-02-01T00:00:00Z').loadFromRelationalTables({})).data.invoices;

test('thaiDate gives the Thai day, also before 7 a.m.', () => {
  assert.equal(dates.thaiDate('2026-12-23T23:30:00Z'), '2026-12-24');
  assert.equal(dates.thaiDate('2026-12-23T16:59:00Z'), '2026-12-23');
  assert.equal(dates.thaiDate('not a date'), '');
});

test('invoiceMonth prefers the bill month and falls back to the issue date', () => {
  assert.equal(dates.invoiceMonth({ billingMonth: '2026-12', billingDate: '2027-01-02' }), '2026-12');
  assert.equal(dates.invoiceMonth({ billingDate: '2026-12-24' }), '2026-12');
  assert.equal(dates.invoiceMonth({}), '');
  const keys = [{ billingMonth: '2027-01', billingDate: '2026-12-30' }, { billingMonth: '2026-12', billingDate: '2027-01-02' }];
  assert.ok(dates.invoiceDateKey(keys[0]) > dates.invoiceDateKey(keys[1]));
});

test('a device that has just logged in shows the real issue date, and saving keeps the bill month', async () => {
  const now = '2027-01-01T22:30:00Z'; // 2 ม.ค. 05:30 น. เวลาไทย
  const db = createDb(now);
  await relational(db, now).syncInvoicesToSupabase([{
    id: 'I0001', propertyId: 'P0001', invoiceNumber: 'INV-202612-101-001', roomNumber: '101', tenantName: 'ก',
    billingDate: '2027-01-02', billingMonth: '2026-12', dueDate: '2027-01-05', status: 'unpaid',
    items: [{ name: 'ค่าเช่า', amount: 3000 }], totalAmount: 3000,
  }]);

  const invoices = await freshDevice(db);
  assert.equal(invoices[0].billingDate, '2027-01-02');
  assert.equal(invoices[0].billingMonth, '2026-12');

  await relational(db, now).syncInvoicesToSupabase(invoices);
  assert.equal(db.tables.invoices[0].billing_month, '2026-12');
});

test('a monthly bill is issued today, and recalculating it keeps the first issue date', async () => {
  const data = {
    roomNumber: '101', roomId: 'R0001', tenantName: 'ก', tenantPhone: '-', propertyId: 'P0001',
    billingMonth: '2026-12', dueDate: '2027-01-05', totalAmount: 3000, items: [{ name: 'ค่าเช่า', amount: 3000 }],
  };
  const now = '2026-12-22T23:30:00Z'; // 23 ธ.ค. 06:30 น. เวลาไทย
  const { DatabaseService } = loadApp('src/lib/database.service.ts', { '@/lib/supabase': { supabase: createDb(now).supabase } }, now);
  await DatabaseService.createInvoice(data);
  const [bill] = DatabaseService.getAllRawInvoices();
  assert.equal(bill.billingDate, '2026-12-23');
  assert.equal(bill.billingMonth, '2026-12');

  bill.billingDate = '2026-12-20'; // ออกครั้งแรกวันที่ 20 แล้วคำนวณใหม่วันนี้
  await DatabaseService.createInvoice({ ...data, totalAmount: 3100, items: [{ name: 'ค่าเช่า', amount: 3100 }] });
  const after = DatabaseService.getAllRawInvoices();
  assert.equal(after.length, 1);
  assert.equal(after[0].totalAmount, 3100);
  assert.equal(after[0].billingDate, '2026-12-20');
});
