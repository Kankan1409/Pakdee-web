// log ลูกค้าในหน้าผู้ดูแลระบบ: แยกทีละบัญชี ไม่ปนกัน + รู้ว่าทำที่หน้าไหน + ฐานที่ยังไม่รัน SQL ก็ไม่ทำ log หาย
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app.cjs');

const NOW = '2026-12-25T05:00:00.000Z';
const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://main.supabase.test',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'a',
  NEXT_PUBLIC_EXTRA_DATABASES: JSON.stringify([{ key: 'db2', url: 'https://db2.supabase.test', anonKey: 'b' }]),
};
const plain = (v) => JSON.parse(JSON.stringify(v));

const profiles = [
  { id: 'U1', phone: '0811111111', role: 'owner', data_db: null },
  { id: 'U2', phone: '0822222222', role: 'owner', data_db: 'main' },
  { id: 'U3', phone: '0833333333', role: 'owner', data_db: 'db2' },
  { id: 'U4', phone: '0844444444', role: 'owner', data_db: 'released:db2' },
  { id: 'S1', phone: '0899999999', role: 'manager', assigned_branch_ids: ['all', 'owner:U1', 'pwd:x'] },
];
// รหัสสาขาซ้ำกันได้คนละฐาน (P1 ของ U1 ใน main / P1 ของ U3 ใน db2)
const branches = {
  main: [
    { id: 'P1', name: 'หอหนึ่ง', owner_id: 'U1' },
    { id: 'P2', name: 'หอสอง', owner_id: 'U2' },
    { id: 'P9', name: 'หอเก่า', owner_id: null, owner_phone: '081-111-1111' },
  ],
  db2: [{ id: 'P1', name: 'หอสาม', owner_id: 'U3' }],
};
const row = (id, over) => ({ id, created_at: `2026-12-20T00:00:${String(id).padStart(2, '0')}Z`, user_id: null, property_id: null, entity: 'ROOM', description: '', ...over });
const mainRows = [
  row(1, { user_id: 'U1', property_id: 'P1' }),
  row(2, { user_id: 'S1', property_id: 'P1' }), // ผู้ดูแลของ U1
  row(3, { property_id: 'P9' }), // ระบบ/LINE สาขาเก่าผูกด้วยเบอร์
  row(4, { user_id: 'U2', property_id: 'P2' }),
  row(5, { user_id: 'U2', property_id: 'P1' }), // U2 ทำ แต่สาขาบันทึกผิดเป็นของ U1 → ของ U2
  row(6, { property_id: 'P7' }), // สาขาถูกลบ ไม่รู้เจ้าของ
];

/** ฐานจำลองที่ทำตามตัวกรอง or(...in...) จริง */
function client(logs, { hasColumns = true, props = branches, propsError = null } = {}) {
  return (key) => ({
    from: (table) => {
      const filters = [];
      let max = Infinity;
      let error = null;
      const q = {
        select: () => q,
        order: () => q,
        gte: (k, v) => (filters.push((r) => r[k] >= v), q),
        lte: (k, v) => (filters.push((r) => r[k] <= v), q),
        limit: (n) => ((max = n), q),
        or: (text) => {
          if (!hasColumns && text.includes('account_id')) error = { message: 'column audit_logs.account_id does not exist' };
          const parts = [...text.matchAll(/(\w+)\.in\.\(([^)]*)\)/g)].map((m) => [m[1], m[2].split(',').map((s) => s.slice(1, -1))]);
          assert.ok(parts.length > 0);
          filters.push((r) => parts.some(([k, ids]) => ids.includes(r[k])));
          return q;
        },
        then: (ok, bad) => {
          if (table === 'properties') return Promise.resolve({ data: propsError ? null : props[key], error: propsError }).then(ok, bad);
          const data = (logs[key] || []).filter((r) => filters.every((f) => f(r))).slice(0, max);
          return Promise.resolve(error ? { data: null, error } : { data, error: null }).then(ok, bad);
        },
      };
      return q;
    },
  });
}
const lib = () => loadApp('src/lib/customer-logs.ts', {}, NOW, env);
const read = (accountId, logs, opts, range) =>
  lib().readCustomerLogs({ accountId, profiles, range, dbKeys: ['main', 'db2'], client: client(logs, opts) });
const ids = (r) => plain(r.logs.map((l) => l.id));

for (const hasColumns of [true, false]) {
  test(`one account at a time, never mixed (${hasColumns ? 'after' : 'before'} the SQL)`, async () => {
    const logs = { main: hasColumns ? mainRows.map((r) => ({ account_id: null, page: null, ...r })) : mainRows, db2: [row(8, { user_id: 'U3', property_id: 'P1' })] };
    assert.deepEqual(ids(await read('U1', logs, { hasColumns })), [3, 2, 1]);
    assert.deepEqual(ids(await read('U2', logs, { hasColumns })), [5, 4]);
    const u3 = await read('U3', logs, { hasColumns });
    assert.deepEqual(ids(u3), [8]);
    assert.equal(u3.logs[0].branch_name, 'หอสาม');
    assert.deepEqual(ids(await read('__unknown', logs, { hasColumns })), [6]);
    assert.deepEqual(plain((await read('U1', logs, { hasColumns })).needsColumnsDbs), hasColumns ? [] : ['main']);
  });
}

test('account_id keeps the owner after the branch is deleted', async () => {
  const r = await read('U1', { main: [row(1, { account_id: 'U1', page: 'repairs', property_id: 'P7' })] });
  assert.deepEqual(ids(r), [1]);
  assert.equal(r.logs[0].page, 'repairs');
  assert.equal(r.logs[0].page_guessed, false);
});

test('unknown, empty or staff account id returns nothing instead of everyone', async () => {
  for (const id of ['', 'U99', 'S1']) assert.equal((await read(id, { main: mainRows })).ok, false);
});

test('released account reads no database', async () => {
  const r = await read('U4', { main: mainRows, db2: mainRows });
  assert.equal(r.released, true);
  assert.deepEqual(ids(r), []);
});

test('branches unreadable: report the error, do not guess the owner', async () => {
  const r = await read('__unknown', { main: mainRows }, { propsError: { message: 'timeout' } });
  assert.deepEqual(ids(r), []);
  assert.equal(r.errors.length, 2);
});

test('hits the fetch limit: says the list is cut', async () => {
  const many = Array.from({ length: 1200 }, (_, i) => row(i, { user_id: 'U1' }));
  const r = await read('U1', { main: many });
  assert.equal(r.logs.length, 1000);
  assert.equal(r.truncated, true);
});

test('old logs: page guessed from the text, not only the category', () => {
  const { guessAuditPage: g } = loadApp('src/lib/audit-pages.ts', {}, NOW, env);
  assert.equal(g('ROOM', 'บันทึกการจองรายวันห้อง 101 (ก)'), 'daily');
  assert.equal(g('TENANT', 'เช็กเอาต์ผู้เข้าพักรายวันห้อง 101'), 'daily');
  assert.equal(g('ROOM', 'ตั้งประเภทการเช่าห้อง 101 เป็นรายวัน'), 'room-grid');
  assert.equal(g('ROOM', 'ส่งบรอดแคสต์ LINE: แจ้งน้ำไม่ไหล (3 ห้อง)'), 'broadcast');
  assert.equal(g('ROOM', 'สรุปย้ายออกห้อง 101 และส่งต่อแผนกแม่บ้าน'), 'checkout');
  assert.equal(g('SETTINGS', 'ลบสาขา หอหนึ่ง (P1)'), 'branches');
  assert.equal(g('SETTINGS', 'แก้ไขตั้งค่าหอพักสาขา หอหนึ่ง: ค่าไฟ'), 'settings');
});

/** เขียน log ด้วยผู้ใช้/หน้าที่กำหนด แล้วคืนแถวที่ลงฐาน */
async function write({ user = null, page = '', entry = {}, hasColumns = true }) {
  const inserted = [];
  const supabase = {
    from: (t) =>
      t === 'properties'
        ? { select: () => ({ eq: (_k, id) => ({ maybeSingle: async () => ({ data: branches.main.find((b) => b.id === id) || null }) }) }) }
        : {
            insert: async (r) => {
              if (!hasColumns && 'account_id' in r) return { error: { message: "Could not find the 'account_id' column of 'audit_logs' in the schema cache" } };
              inserted.push(r);
              return { error: null };
            },
          },
  };
  const pages = loadApp('src/lib/audit-pages.ts', {}, NOW, env);
  const ownership = loadApp('src/lib/branch-ownership.ts', {}, NOW, env);
  const mocks = {
    '@/lib/supabase': { supabase },
    '@/lib/audit-pages': { ...pages, getAuditPage: () => pages.normalizeAuditPage(page) },
    '@/lib/branch-ownership': { ...ownership, getSessionUser: () => user },
  };
  // window = ฝั่งเบราว์เซอร์ (มีคนล็อกอิน)
  const src = loadApp('src/lib/audit-log.ts', mocks, NOW, env, user ? { window: {} } : {});
  await src.writeAuditLog({ propertyId: 'P1', action: 'UPDATE', entity: 'ROOM', description: 'x', ...entry });
  return inserted;
}

test('staff: log belongs to the owner, page = the page that is open', async () => {
  const [r] = await write({ user: { id: 'S1', name: 'เอ', role: 'manager', ownerId: 'U1' }, page: 'cleaning' });
  assert.equal(r.account_id, 'U1');
  assert.equal(r.user_id, 'S1');
  assert.equal(r.page, 'cleaning');
  assert.equal(r.user_role, 'manager');
});

test('dev inside a customer account: customer log, but marked as the dev', async () => {
  const [r] = await write({ user: { id: 'U2', name: 'บี', role: 'owner', impersonatedBy: 'นัท' }, page: 'tenant-new' });
  assert.equal(r.account_id, 'U2');
  assert.equal(r.user_role, 'dev');
  assert.equal(r.user_role_title, 'ผู้ดูแลระบบ นัท ทำแทน');
  assert.equal(r.page, 'tenants');
});

test('LINE / server logs: owner comes from the branch, page from the text', async () => {
  const [r] = await write({ entry: { entity: 'REPAIR' } });
  assert.equal(r.account_id, 'U1');
  assert.equal(r.page, 'repairs');
  assert.equal(r.user_role, 'system');
});

test('columns missing: the log is still written the old way', async () => {
  const rows = await write({ hasColumns: false });
  assert.equal(rows.length, 1);
  assert.ok(!('account_id' in rows[0]) && !('page' in rows[0]));
  assert.equal(rows[0].description, 'x');
});
