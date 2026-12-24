// PK-26: รายการในบิลหาย / ไปโผล่บิลอื่น หลังรีเฟรชแล้วออกบิลใหม่
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync('src/lib/supabase-relational.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/** ฐานข้อมูลปลอม: ส่งแถวได้สูงสุด 1,000 แถวต่อครั้งเหมือน Supabase */
function createDb() {
  const tables = {};
  const table = (name) => (tables[name] ||= new Map());
  const db = { table, failUpsert: null, failDelete: false };
  db.supabase = {
    from(name) {
      let mode = 'select';
      let range = [0, Infinity];
      const filters = [];
      const orders = [];
      const run = () => {
        let rows = [...table(name).values()].filter((r) => filters.every((f) => f(r)));
        if (mode === 'delete') {
          if (db.failDelete) return { data: null, error: { message: 'delete failed' } };
          rows.forEach((r) => table(name).delete(r.id));
          return { data: null, error: null };
        }
        for (const col of orders) rows.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1));
        rows = rows.slice(range[0], range[1] + 1).slice(0, 1000).map((r) => ({ ...r }));
        return { data: rows, error: null };
      };
      const query = {
        select: () => query,
        delete: () => ((mode = 'delete'), query),
        in: (col, values) => (filters.push((r) => values.includes(r[col])), query),
        order: (col) => (orders.push(col), query),
        limit: () => query,
        range: (from, to) => ((range = [from, to]), query),
        then: (ok, fail) => Promise.resolve().then(run).then(ok, fail),
        async upsert(rows) {
          if (db.failUpsert === name) return { error: { message: 'network down' } };
          rows.forEach((r) => table(name).set(r.id, { ...table(name).get(r.id), ...r }));
          return { error: null };
        },
      };
      return query;
    },
  };
  table('properties').set('P0001', { id: 'P0001', name: 'A' });
  table('properties').set('P0002', { id: 'P0002', name: 'B' });
  return db;
}

/** เปิดหน้าเว็บใหม่ด้วยบัญชีที่ดูแลสาขา branch (ตัวนับรหัสในเบราว์เซอร์เริ่มใหม่ทุกครั้ง) */
async function openPage(db, branch = 'P0001', { browser = true } = {}) {
  const exports = {};
  const warnings = [];
  const mocks = {
    '@/lib/supabase': { supabase: db.supabase },
    '@/lib/branch-ownership': {
      accountBranchIds: (props) => new Set(props.map((p) => p.id).filter((id) => id === branch)),
      getSessionUser: () => null,
    },
    '@/lib/db-registry': { MAIN_DB_KEY: 'main', currentDbKey: () => 'main' },
    '@/lib/invoice-dates': require('./load-invoice-dates.cjs'),
    '@/types/dormitory': { tenantTypeOf: () => 'monthly' },
  };
  const localStorage = { getItem: () => null, setItem() {} };
  vm.runInNewContext(source, {
    exports,
    require: (name) => mocks[name],
    console: { log() {}, warn() {}, error() {} },
    process: { env: {} },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    ...(browser ? { localStorage, window: { localStorage, dispatchEvent: (e) => warnings.push(e.detail.message) } } : {}),
  });
  const load = async () => (await exports.loadFromRelationalTables({})).data;
  const memory = await load();
  return {
    warnings,
    invoices: memory.invoices,
    reload: async () => (await load()).invoices,
    save: (invoices) => exports.syncKeyToRelationalTable('invoices', invoices, { ...memory, rooms: [], tenants: [] }),
  };
}

const item = (name, amount) => ({ name, amount });
const bill = (id, items, extra = {}) => ({
  id,
  propertyId: 'P0001',
  invoiceNumber: `INV-${id}`,
  roomNumber: '101',
  tenantName: 'ผู้เช่า',
  billingDate: '2026-12-25',
  dueDate: '2026-12-31',
  status: 'unpaid',
  items,
  totalAmount: items.reduce((sum, it) => sum + it.amount, 0),
  ...extra,
});
const amountsOf = (invoices, id) => Array.from(invoices.find((i) => i.id === id).items, (it) => it.amount);
const itemIds = (db) => [...db.table('invoice_items').keys()].sort();
/** บิลที่บันทึกไว้ด้วยโค้ดเก่า (รหัสรายการ M0001, M0002, …) */
function seedLegacyBill(db, id, amounts, firstItem = 1) {
  db.table('invoices').set(id, {
    id, property_id: 'P0001', invoice_number: `INV-${id}`, billing_month: '2026-11', due_date: '2026-12-05',
    total_amount: amounts.reduce((a, b) => a + b, 0), status: 'unpaid',
  });
  amounts.forEach((amount, i) => {
    const itemId = `M${String(firstItem + i).padStart(4, '0')}`;
    db.table('invoice_items').set(itemId, { id: itemId, invoice_id: id, name: `รายการ ${i + 1}`, amount });
  });
}

test('PK-26: a new move-in bill keeps both lines, and the old bill keeps its own, after a refresh', async () => {
  const db = createDb();
  seedLegacyBill(db, 'I0001', [200]);
  const page = await openPage(db);
  await page.save([bill('I0002', [item('ค่าเช่าล่วงหน้า', 3000), item('เงินประกัน', 6000)]), ...page.invoices]);

  const after = (await openPage(db)).invoices;
  assert.deepEqual(amountsOf(after, 'I0002'), [3000, 6000]);
  assert.deepEqual(amountsOf(after, 'I0001'), [200]);
  assert.deepEqual(page.warnings, []);
});

test('PK-26: a booking-fee receipt created after opening the page keeps its line', async () => {
  const db = createDb();
  const first = await openPage(db);
  await first.save([bill('I0001', [item('ค่าเช่า', 3000), item('ค่าไฟ', 100)])]);
  const second = await openPage(db);
  await second.save([bill('I0002', [item('ค่าจอง', 200)]), ...second.invoices]);

  const after = (await openPage(db)).invoices;
  assert.deepEqual(amountsOf(after, 'I0002'), [200]);
  assert.deepEqual(amountsOf(after, 'I0001'), [3000, 100]);
});

test('PK-26: a bill of another account in the same database keeps its lines', async () => {
  const db = createDb();
  await (await openPage(db, 'P0001')).save([bill('I0001', [item('ค่าจอง', 200)])]);
  await (await openPage(db, 'P0002')).save([bill('I0002', [item('ค่าเช่า', 4000)], { propertyId: 'P0002' })]);

  assert.deepEqual(amountsOf((await openPage(db, 'P0001')).invoices, 'I0001'), [200]);
  assert.deepEqual(amountsOf((await openPage(db, 'P0002')).invoices, 'I0002'), [4000]);
});

test('items copied from another bill do not take over that bill\'s rows', async () => {
  const db = createDb();
  seedLegacyBill(db, 'I0001', [500]);
  const page = await openPage(db);
  await page.save([bill('I0002', [item('ค่าเช่า', 3000), page.invoices[0].items[0]]), ...page.invoices]);

  const after = (await openPage(db)).invoices;
  assert.deepEqual(amountsOf(after, 'I0001'), [500]);
  assert.deepEqual(amountsOf(after, 'I0002'), [3000, 500]);
});

test('recalculating a bill with fewer lines removes the old lines', async () => {
  const db = createDb();
  const page = await openPage(db);
  await page.save([bill('I0001', [item('ค่าเช่า', 3000), item('ค่าทีวี', 150)])]);
  await page.save([bill('I0001', [item('ค่าเช่า', 3000)])]);
  assert.deepEqual(itemIds(db), ['I0001-1']);
  assert.deepEqual(amountsOf(await page.reload(), 'I0001'), [3000]);
});

test('old item ids are replaced on the next save, and never shown twice if the cleanup fails', async () => {
  const db = createDb();
  seedLegacyBill(db, 'I0001', [3000, 100]);
  const page = await openPage(db);
  db.failDelete = true;
  await page.save(page.invoices);
  assert.equal(page.warnings.length, 1);
  assert.deepEqual(amountsOf(await page.reload(), 'I0001'), [3000, 100]);

  db.failDelete = false;
  await page.save(page.invoices);
  assert.deepEqual(itemIds(db), ['I0001-1', 'I0001-2']);
});

test('lines are never deleted for a bill with no lines in memory, another account\'s bill, or from the server', async () => {
  const db = createDb();
  seedLegacyBill(db, 'I0001', [3000, 100]);
  const page = await openPage(db);
  await page.save([{ ...page.invoices[0], items: [] }]);
  assert.deepEqual(itemIds(db), ['M0001', 'M0002']);

  const other = await openPage(db, 'P0002');
  await other.save([bill('I0001', [item('ค่าเช่า', 3000)])]);
  assert.ok(db.table('invoice_items').has('M0002'));

  const server = await openPage(db, 'P0001', { browser: false });
  await server.save([bill('I0001', [item('ค่าเช่า', 3000)])]);
  assert.ok(db.table('invoice_items').has('M0002'));
});

test('a failed save is reported and leaves the existing lines alone', async () => {
  for (const table of ['invoices', 'invoice_items']) {
    const db = createDb();
    seedLegacyBill(db, 'I0001', [3000, 100]);
    const page = await openPage(db);
    db.failUpsert = table;
    await page.save([bill('I0001', [item('ค่าเช่า', 3000)])]);
    assert.equal(page.warnings.length, 1, table);
    assert.match(page.warnings[0], /ไม่สำเร็จ/);
    assert.deepEqual(itemIds(db), ['M0001', 'M0002']);
  }
});

test('a total that differs from the lines is reported once; deposit deductions are not a mismatch', async () => {
  const page = await openPage(createDb());
  const checkout = bill('I0001', [item('ค่าเสียหาย', 5000), item('หักจากเงินประกัน', -3000.1)]);
  await page.save([checkout]);
  assert.deepEqual(page.warnings, []);

  const broken = bill('I0002', [item('เงินประกัน', 6000)], { totalAmount: 9000 });
  await page.save([broken, checkout]);
  await page.save([broken, checkout]);
  assert.equal(page.warnings.length, 1);
  assert.match(page.warnings[0], /INV-I0002/);
});

test('more than 1,000 lines are all loaded, in bill order, and none is lost on save', async () => {
  const db = createDb();
  const amounts = Array.from({ length: 12 }, (_, i) => i + 1);
  const bills = Array.from({ length: 150 }, (_, n) =>
    bill(`I${String(n + 1).padStart(4, '0')}`, amounts.map((a) => item(`รายการ ${a}`, a)))
  );
  await (await openPage(db)).save(bills);
  const page = await openPage(db);
  await page.save(page.invoices);
  assert.equal(db.table('invoice_items').size, 1800);
  for (const b of await page.reload()) assert.deepEqual(Array.from(b.items, (it) => it.amount), amounts);
});
